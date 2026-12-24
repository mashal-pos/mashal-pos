/* =====================================================================
   Cloudflare Worker — API صيدليات د. هاني مشعل (D1)
   الصلاحيات بتتحقق هنا على السيرفر (مش في الواجهة).
   ===================================================================== */

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, authorization',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
};
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', ...CORS } });

/* ---------- تشفير كلمات السر ---------- */
async function hashPass(pass, saltHex) {
  const enc = new TextEncoder();
  const salt = saltHex ? hex2buf(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(pass), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256' }, key, 256);
  return { hash: buf2hex(new Uint8Array(bits)), salt: buf2hex(salt) };
}
const hex2buf = h => new Uint8Array(h.match(/.{1,2}/g).map(b => parseInt(b, 16)));
const buf2hex = b => [...b].map(x => x.toString(16).padStart(2, '0')).join('');

/* ---------- توكن موقّع (HMAC) ---------- */
async function sign(payload, secret) {
  const body = btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  return body + '.' + buf2hex(new Uint8Array(sig)).slice(0, 32);
}
async function verify(token, secret) {
  if (!token || token.indexOf('.') < 0) return null;
  const [body, sig] = token.split('.');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const want = buf2hex(new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)))).slice(0, 32);
  if (want !== sig) return null;
  try {
    const p = JSON.parse(decodeURIComponent(escape(atob(body))));
    if (p.exp && Date.now() > p.exp) return null;
    return p;
  } catch (e) { return null; }
}

/* ---------- قواعد الصلاحيات على السيرفر ---------- */
const RULES = {
  'items.price': ['manager'],
  'items.write': ['manager'],
  'invoices.delete': ['manager'],
  'invoices.write': ['manager', 'cashier'],
  'returns.write': ['manager'],
  'prescriptions.read': ['manager', 'pharmacist'],
  'deficits.settle': ['manager'],
  'staff.write': ['manager'],
  'export': ['manager'],
  'orders.write': ['manager', 'pharmacist', 'cashier'],
  'stock.write': ['manager', 'storekeeper'],
  'shifts.write': ['manager', 'cashier'],
  'notifications.write': ['manager', 'cashier', 'pharmacist', 'storekeeper'],
  'meta.write': ['manager']
};
const allowed = (role, action) => (RULES[action] || []).indexOf(role) >= 0;

async function audit(env, user, action, detail, ok, branch) {
  try {
    await env.DB.prepare('INSERT INTO audit (ts,user_id,role,branch_id,action,detail,allowed) VALUES (?,?,?,?,?,?,?)')
      .bind(new Date().toISOString(), user ? user.sub : '', user ? user.role : '', branch || 0, action, String(detail || '').slice(0, 300), ok ? 1 : 0).run();
  } catch (e) {}
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const secret = env.TOKEN_SECRET || 'change-me';
    const path = url.pathname.replace(/\/+$/, '');

    /* تسجيل الدخول */
    if (path === '/api/login' && req.method === 'POST') {
      const { username, password } = await req.json();
      const row = await env.DB.prepare('SELECT * FROM staff WHERE username = ? AND active = 1').bind(String(username || '')).first();
      if (!row || !row.pass_hash) return json({ error: 'بيانات الدخول غلط' }, 401);
      const [salt, hash] = String(row.pass_hash).split(':');
      const calc = await hashPass(String(password || ''), salt);
      if (calc.hash !== hash) return json({ error: 'بيانات الدخول غلط' }, 401);
      const token = await sign({ sub: row.user_id, name: row.name, role: row.role, branch: row.branch_id, exp: Date.now() + 12 * 3600 * 1000 }, secret);
      await audit(env, { sub: row.user_id, role: row.role }, 'login', row.name, true, row.branch_id);
      return json({ token, user: { id: row.user_id, name: row.name, role: row.role, branch_id: row.branch_id } });
    }

    const user = await verify((req.headers.get('authorization') || '').replace('Bearer ', ''), secret);
    if (!user) return json({ error: 'محتاج تسجيل دخول' }, 401);

    /* مزامنة كل البيانات (مقيدة بالفرع والصلاحية) */
    if (path === '/api/sync' && req.method === 'GET') {
      const branch = user.role === 'manager' ? null : user.branch;
      const q = async (sql, ...b) => (await env.DB.prepare(sql).bind(...b).all()).results || [];
      const data = {
        items: await q('SELECT * FROM items'),
        stock: branch ? await q('SELECT * FROM stock WHERE branch_id = ?', branch) : await q('SELECT * FROM stock'),
        orders: branch ? await q('SELECT * FROM orders WHERE branch_id = ?', branch) : await q('SELECT * FROM orders'),
        invoices: branch ? await q('SELECT * FROM invoices WHERE branch_id = ?', branch) : await q('SELECT * FROM invoices'),
        notifications: await q('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 60'),
        shifts: await q('SELECT * FROM shifts'),
        returns: await q('SELECT * FROM returns'),
        deficits: await q('SELECT * FROM deficits WHERE settled = 0'),
        meta: Object.fromEntries((await q('SELECT k, v FROM meta')).map(r => [r.k, r.v]))
      };
      if (allowed(user.role, 'prescriptions.read')) {
        data.prescriptions = await q('SELECT order_no, branch_id, note, image, created_at FROM prescriptions');
      }
      return json({ user, data });
    }

    /* كتابة عملية واحدة مع تحقق الصلاحية */
    if (path === '/api/op' && req.method === 'POST') {
      const body = await req.json();
      const action = String(body.action || '');
      const ok = allowed(user.role, action);
      await audit(env, user, action, body.detail || '', ok, body.branch_id || user.branch);
      if (!ok) return json({ error: 'مش مسموح لك بالعملية دي', action }, 403);
      const db = env.DB;

      if (action === 'invoices.write') {
        const i = body.invoice;
        const br = user.role === 'manager' ? i.branch_id : user.branch;   // فرع المستخدم لغير المدير
        i.branch_id = br;
        await db.prepare('INSERT OR REPLACE INTO invoices (invoice_no,branch_id,user_id,created_at,subtotal,discount,total,payment_method,delivery,customer_id,lines_json,pending_number) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
          .bind(i.invoice_no, i.branch_id, i.user_id || user.sub, i.created_at, i.subtotal, i.discount, i.total, i.payment_method || 'cash', i.delivery || 'لا', String(i.customer_id || ''), JSON.stringify(i.lines || []), i.pending_number ? 1 : 0).run();
        for (const l of (i.lines || [])) {
          await db.prepare('UPDATE stock SET qty = qty - ? WHERE item_code = ? AND branch_id = ? AND batch_no = (SELECT batch_no FROM stock WHERE item_code = ? AND branch_id = ? ORDER BY expiry_date LIMIT 1)')
            .bind(l.qty, l.item_code, i.branch_id, l.item_code, i.branch_id).run();
        }
        return json({ ok: true, invoice_no: i.invoice_no });
      }
      if (action === 'items.price' || action === 'items.write') {
        const it = body.item;
        await db.prepare('INSERT INTO items (item_code,barcode,name_ar,name_en,active_ing,form,strength,pack_size,cat,unit,cost_price,sell_price,min_stock,strips_per_box,strip_price,requires_rx,controlled,hidden,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(item_code) DO UPDATE SET barcode=excluded.barcode,name_ar=excluded.name_ar,sell_price=excluded.sell_price,cost_price=excluded.cost_price,hidden=excluded.hidden,updated_at=excluded.updated_at')
          .bind(it.item_code, it.barcode || '', it.name_ar, it.name_en || '', it.active_ing || '', it.form || '', it.strength || '', it.pack_size || '', it.cat || 'أدوية', it.unit || 'علبة', it.cost_price || 0, it.sell_price || 0, it.min_stock || 0, it.strips_per_box || 0, it.strip_price || 0, it.requires_rx || 'لا', it.controlled || 'لا', it.hidden ? 1 : 0, new Date().toISOString()).run();
        return json({ ok: true });
      }
      if (action === 'invoices.delete') {
        await db.prepare('DELETE FROM invoices WHERE invoice_no = ?').bind(body.invoice_no).run();
        return json({ ok: true });
      }
      if (action === 'returns.write') {
        const r = body.ret;
        r.branch_id = user.role === 'manager' ? r.branch_id : user.branch;   // فرع المستخدم لغير المدير
        const dup = await db.prepare('SELECT return_no FROM returns WHERE return_no = ?').bind(r.return_no).first();
        if (dup) return json({ ok: true, duplicate: true, return_no: r.return_no });   // idempotent: مابيرجعش الرصيد مرتين
        await db.prepare('INSERT INTO returns (return_no,invoice_no,branch_id,lines_json,total,reason,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)')
          .bind(r.return_no, r.invoice_no, r.branch_id, JSON.stringify(r.lines || []), r.total, r.reason, user.sub, new Date().toISOString()).run();
        for (const l of (r.lines || [])) {
          await db.prepare('UPDATE stock SET qty = qty + ? WHERE item_code = ? AND branch_id = ?').bind(l.qty, l.item_code, r.branch_id).run();
        }
        return json({ ok: true, return_no: r.return_no });
      }
      if (action === 'orders.write') {
        const o = body.order || {};
        if (o.order_no === undefined || o.order_no === null) return json({ error: 'محتاج رقم الطلب' }, 400);
        const br = user.role === 'manager' ? (o.branch_id || user.branch) : user.branch;
        const now = new Date().toISOString();
        await db.prepare('INSERT OR REPLACE INTO orders (order_no,customer_name,phone,address,branch_id,mode,total,status,lines_json,has_rx,rx_note,source,created_by,created_at,updated_at,cancel_reason,stock_state) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
          .bind(o.order_no, o.customer_name || '', o.phone || '', o.address || '', br, o.mode || 'pickup', o.total || 0, o.status || 1,
            JSON.stringify(o.lines || []), o.has_rx ? 1 : 0, o.rx_note || '', o.source || 'app', user.sub, o.created_at || now, now, o.cancel_reason || '', o.stock_state || '').run();
        if (body.rx && (body.rx.note || body.rx.image)) {
          await db.prepare('INSERT OR REPLACE INTO prescriptions (order_no,branch_id,note,image,customer_uid,created_at,source) VALUES (?,?,?,?,?,?,?)')
            .bind(o.order_no, br, body.rx.note || '', body.rx.image || '', body.rx.customer_uid || '', now, body.rx.source || 'app').run();
        }
        return json({ ok: true, order_no: o.order_no, branch_id: br });
      }
      if (action === 'staff.write') {
        const s = body.staff || {};
        if (!s.user_id || !s.name || !s.role) return json({ error: 'بيانات الموظف ناقصة (user_id/name/role)' }, 400);
        let ph = null;
        if (s.password) { const h = await hashPass(String(s.password)); ph = h.salt + ':' + h.hash; }
        await db.prepare('INSERT INTO staff (user_id,name,username,pass_hash,role,branch_id,active) VALUES (?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET name=excluded.name, username=excluded.username, role=excluded.role, branch_id=excluded.branch_id, active=excluded.active, pass_hash=COALESCE(excluded.pass_hash, staff.pass_hash)')
          .bind(s.user_id, s.name, String(s.username || s.user_id).toLowerCase(), ph, s.role, s.branch_id || 1, s.active === 0 ? 0 : 1).run();
        return json({ ok: true, user_id: s.user_id, password_set: !!ph });
      }
      if (action === 'deficits.settle') {
        const d = body.deficit || {};
        if (!d.id) return json({ error: 'محتاج id النقص' }, 400);
        const now = new Date().toISOString();
        await db.prepare('UPDATE deficits SET settled = 1, settle_reason = ?, settled_by = ?, settled_at = ?, updated_at = ? WHERE id = ?')
          .bind(d.reason || '', user.sub, now, now, d.id).run();
        return json({ ok: true, id: d.id });
      }
      if (action === 'stock.write') {
        const st = body.stock || {};
        if (!st.item_code) return json({ error: 'محتاج كود الصنف' }, 400);
        const br = user.role === 'manager' ? (st.branch_id || user.branch) : user.branch;
        const now = new Date().toISOString();
        const id = st.id || (st.item_code + '__' + br + '__' + (st.batch_no || ''));
        const cur = await db.prepare('SELECT * FROM stock WHERE id = ?').bind(id).first();
        let qty = cur ? Number(cur.qty) : 0;
        if (st.set_qty !== undefined && st.set_qty !== null && st.set_qty !== '') qty = Number(st.set_qty);
        else if (st.delta !== undefined && st.delta !== null && st.delta !== '') qty = qty + Number(st.delta);
        else if (st.qty !== undefined && st.qty !== null && st.qty !== '') qty = Number(st.qty);
        const shelf = st.shelf !== undefined ? st.shelf : (cur ? cur.shelf : '');
        const drawer = st.drawer !== undefined ? st.drawer : (cur ? cur.drawer : '');
        const expiry = st.expiry_date !== undefined ? st.expiry_date : (cur ? cur.expiry_date : '');
        await db.prepare('INSERT INTO stock (id,item_code,branch_id,batch_no,qty,reserved,expiry_date,shelf,drawer,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET qty=excluded.qty, shelf=excluded.shelf, drawer=excluded.drawer, expiry_date=excluded.expiry_date, updated_at=excluded.updated_at')
          .bind(id, st.item_code, br, st.batch_no || '', qty, cur ? cur.reserved : 0, expiry, shelf, drawer, now).run();
        return json({ ok: true, id: id, item_code: st.item_code, branch_id: br, qty: qty, before: cur ? cur.qty : null, shelf: shelf, drawer: drawer });
      }
      if (action === 'shifts.write') {
        const sh = body.shift || {};
        const br = user.role === 'manager' ? (sh.branch_id || user.branch) : user.branch;
        const now = new Date().toISOString();
        const mode = sh.mode || ((sh.closed_at || sh.counted_cash !== undefined) ? 'close' : 'open');
        if (mode === 'open') {
          const id = sh.shift_id || ('S-' + Date.now().toString(36).toUpperCase());
          await db.prepare('INSERT INTO shifts (shift_id,branch_id,opened_at,opening_cash) VALUES (?,?,?,?) ON CONFLICT(shift_id) DO UPDATE SET opening_cash=excluded.opening_cash')
            .bind(id, br, sh.opened_at || now, Number(sh.opening_cash || 0)).run();
          return json({ ok: true, mode: 'open', shift_id: id, branch_id: br, opened_at: sh.opened_at || now, opening_cash: Number(sh.opening_cash || 0) });
        }
        if (!sh.shift_id) return json({ error: 'محتاج رقم الوردية' }, 400);
        const cur = await db.prepare('SELECT * FROM shifts WHERE shift_id = ?').bind(sh.shift_id).first();
        if (!cur) return json({ error: 'الوردية مش موجودة' }, 404);
        if (user.role !== 'manager' && Number(cur.branch_id) !== Number(user.branch)) return json({ error: 'مش مسموح لك بالعملية دي' }, 403);
        const counted = Number(sh.counted_cash !== undefined ? sh.counted_cash : (cur.counted_cash || 0));
        const expected = Number(sh.expected_cash !== undefined ? sh.expected_cash : (cur.expected_cash || 0));
        const diff = Number((counted - expected).toFixed(2));
        const note = sh.note || sh.reason || '';
        await db.prepare('UPDATE shifts SET closed_at=?, expected_cash=?, counted_cash=?, difference=?, note=? WHERE shift_id=?')
          .bind(sh.closed_at || now, expected, counted, diff, note, sh.shift_id).run();
        return json({ ok: true, mode: 'close', shift_id: sh.shift_id, branch_id: cur.branch_id, expected_cash: expected, counted_cash: counted, difference: diff, note: note });
      }
      if (action === 'notifications.write') {
        const n = body.notification || {};
        const br = user.role === 'manager' ? (n.branch_id || user.branch) : user.branch;
        const now = new Date().toISOString();
        const wantRead = n.read === true || n.read === 1 || n.read === '1' || n.mark_read === true;
        if (n.id && wantRead) {
          const cur = await db.prepare('SELECT * FROM notifications WHERE id = ?').bind(n.id).first();
          if (!cur) return json({ error: 'الإشعار مش موجود' }, 404);
          if (user.role !== 'manager' && cur.user_id && cur.user_id !== user.sub) return json({ error: 'مش مسموح لك بالعملية دي' }, 403);
          await db.prepare('UPDATE notifications SET read = 1 WHERE id = ?').bind(n.id).run();
          return json({ ok: true, id: n.id, read: 1 });
        }
        const id = n.id || ('N-' + Date.now().toString(36).toUpperCase());
        await db.prepare('INSERT OR REPLACE INTO notifications (id,title,reason,branch_id,user_id,created_at,type,read) VALUES (?,?,?,?,?,?,?,?)')
          .bind(id, n.title || '', n.reason || '', br, n.user_id || '', n.created_at || now, n.type || '', n.read ? 1 : 0).run();
        return json({ ok: true, id: id, branch_id: br });
      }
      if (action === 'meta.write') {
        const m = body.meta || {};
        const pairs = Object.entries(m);
        if (!pairs.length) return json({ error: 'محتاج قيم للإعدادات' }, 400);
        for (const kv of pairs) {
          await db.prepare('INSERT INTO meta (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v')
            .bind(String(kv[0]), typeof kv[1] === 'string' ? kv[1] : JSON.stringify(kv[1])).run();
        }
        const rows = await db.prepare('SELECT k,v FROM meta').all();
        return json({ ok: true, meta: Object.fromEntries((rows.results || []).map(function (r) { return [r.k, r.v]; })) });
      }
      return json({ ok: true, action, noop: true });
    }

    /* تصدير نسخة (مدير فقط) */
    if (path === '/api/export' && req.method === 'GET') {
      const ok = allowed(user.role, 'export');
      await audit(env, user, 'export', '', ok, 0);
      if (!ok) return json({ error: 'التصدير للمدير فقط' }, 403);
      const tables = ['items', 'stock', 'invoices', 'orders', 'prescriptions', 'returns', 'deficits', 'notifications', 'shifts', 'staff', 'meta'];
      const out = {};
      for (const t of tables) {
        const cols = t === 'staff' ? 'user_id,name,username,role,branch_id,active' : '*';
        out[t] = (await env.DB.prepare('SELECT ' + cols + ' FROM ' + t).all()).results || [];
      }
      return json(out);
    }

    return json({ error: 'not found', path }, 404);
  }
};
