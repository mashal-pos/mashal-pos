/* =====================================================================
   Cloudflare Worker — API صيدليات د. هاني مشعل (D1)
   الصلاحيات بتتحقق هنا على السيرفر (مش في الواجهة).
   ===================================================================== */

const ALLOWED_ORIGINS = ['https://mashal-pos.pages.dev', 'https://api-test.mashal-pos.pages.dev'];
const corsFor = (req, env) => {
  const o = req.headers.get('Origin') || '';
  const extra = String((env && env.EXTRA_ORIGINS) || '').split(',').map(x => x.trim()).filter(Boolean);
  const list = ALLOWED_ORIGINS.concat(extra);
  return {
    'Access-Control-Allow-Origin': list.indexOf(o) >= 0 ? o : list[0],
    'Access-Control-Allow-Headers': 'content-type, authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin'
  };
};
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json; charset=utf-8' } });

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
  'items.delete': ['manager'],
  'invoices.delete': ['manager'],
  'invoices.write': ['manager', 'cashier'],
  'returns.write': ['manager', 'cashier'],
  'prescriptions.read': ['manager', 'pharmacist'],
  'deficits.settle': ['manager'],
  'staff.write': ['manager'],
  'export': ['manager'],
  'orders.write': ['manager', 'pharmacist', 'cashier'],
  'stock.write': ['manager', 'storekeeper'],
  'shifts.write': ['manager', 'cashier'],
  'notifications.write': ['manager', 'cashier', 'pharmacist', 'storekeeper'],
  'meta.write': ['manager'],
  'customers.write': ['manager', 'cashier', 'pharmacist']
};
const allowed = (role, action) => (RULES[action] || []).indexOf(role) >= 0;

async function audit(env, user, action, detail, ok, branch) {
  try {
    await env.DB.prepare('INSERT INTO audit (ts,user_id,role,branch_id,action,detail,allowed) VALUES (?,?,?,?,?,?,?)')
      .bind(new Date().toISOString(), user ? user.sub : '', user ? user.role : '', branch || 0, action, String(detail || '').slice(0, 300), ok ? 1 : 0).run();
  } catch (e) {}
}

const EXPORT_TABLES = ['items', 'stock', 'invoices', 'orders', 'prescriptions', 'returns', 'deficits', 'notifications', 'shifts', 'staff', 'meta', 'customers'];

async function buildExport(env) {
  const out = {};
  for (const t of EXPORT_TABLES) {
    const cols = t === 'staff' ? 'user_id,name,username,role,branch_id,active' : '*';
    out[t] = (await env.DB.prepare('SELECT ' + cols + ' FROM ' + t).all()).results || [];
  }
  return out;
}

async function runBackup(env) {
  const data = await buildExport(env);
  const payload = JSON.stringify(data);
  if (payload.length > 900000) return { ok: false, error: 'النسخة أكبر من الحد المسموح — استخدم التصدير اليدوي' };
  const id = new Date().toISOString().slice(0, 10);
  await env.DB.prepare('INSERT INTO backups (id, created_at, bytes, payload) VALUES (?,?,?,?) ON CONFLICT(id) DO UPDATE SET created_at=excluded.created_at, bytes=excluded.bytes, payload=excluded.payload')
    .bind(id, new Date().toISOString(), payload.length, payload).run();
  await env.DB.prepare('DELETE FROM backups WHERE id NOT IN (SELECT id FROM backups ORDER BY created_at DESC LIMIT 7)').run();
  return { ok: true, id: id, bytes: payload.length };
}

async function handle(req, env) {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204 });
    const secret = env.TOKEN_SECRET || 'change-me';
    const path = url.pathname.replace(/\/+$/, '');

    /* الصحة */
    if (path === '/api/health') {
      let db = 'down';
      try { const r = await env.DB.prepare('SELECT 1 AS ok').first(); db = r && Number(r.ok) === 1 ? 'up' : 'down'; } catch (e) {}
      return json({ ok: db === 'up', db, ts: new Date().toISOString(), version: env.WORKER_VERSION || 'v4-2026-12-24' });
    }

    /* تسجيل الدخول — مع حد للمحاولات وقفل مؤقت */
    if (path === '/api/login' && req.method === 'POST') {
      const ip = req.headers.get('cf-connecting-ip') || 'unknown';
      const nowMs = Date.now();
      const uname = String((await req.clone().json().catch(() => ({}))).username || '').trim().toLowerCase();
      /* حد لكل IP: 20 محاولة فاشلة في الساعة */
      const ipc = await env.DB.prepare('SELECT COUNT(*) AS c FROM login_attempts WHERE ip = ? AND ok = 0 AND ts > ?')
        .bind(ip, new Date(nowMs - 3600 * 1000).toISOString()).first();
      if (ipc && Number(ipc.c) >= 20) {
        await audit(env, null, 'login_rate_limited', ip, false, 0);
        return json({ error: 'محاولات دخول كتير من الشبكة دي — استنى ساعة' }, 429);
      }
      const { username, password } = await req.json();
      const row = await env.DB.prepare('SELECT * FROM staff WHERE username = ? AND active = 1').bind(String(username || '').trim().toLowerCase()).first();
      if (row && row.locked_until && new Date(row.locked_until).getTime() > nowMs) {
        await audit(env, { sub: row.user_id, role: row.role }, 'login_locked', row.name, false, row.branch_id);
        return json({ error: 'الحساب مقفول مؤقتًا بعد محاولات فاشلة — جرّب بعد شوية', locked_until: row.locked_until }, 423);
      }
      const badPass = async () => {
        await env.DB.prepare('INSERT INTO login_attempts (ip,username,ts,ok) VALUES (?,?,?,0)').bind(ip, uname, new Date().toISOString()).run();
        if (row) {
          const fc = Number(row.failed_count || 0) + 1;
          const lock = fc >= 5 ? new Date(nowMs + 15 * 60 * 1000).toISOString() : null;
          await env.DB.prepare('UPDATE staff SET failed_count = ?, locked_until = ? WHERE user_id = ?')
            .bind(lock ? 0 : fc, lock, row.user_id).run();
          if (lock) await audit(env, { sub: row.user_id, role: row.role }, 'login_lockout', row.name, false, row.branch_id);
        }
        await audit(env, row ? { sub: row.user_id, role: row.role } : null, 'login', uname, false, row ? row.branch_id : 0);
        return json({ error: 'بيانات الدخول غلط' }, 401);
      };
      if (!row || !row.pass_hash) return badPass();
      const [salt, hash] = String(row.pass_hash).split(':');
      const calc = await hashPass(String(password || ''), salt);
      if (calc.hash !== hash) return badPass();
      const jti = 'J-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2, 10);
      const exp = nowMs + 12 * 3600 * 1000;
      const token = await sign({ sub: row.user_id, name: row.name, role: row.role, branch: row.branch_id, jti, exp }, secret);
      await env.DB.prepare('INSERT INTO sessions (jti,user_id,created_at,expires_at,revoked) VALUES (?,?,?,?,0)')
        .bind(jti, row.user_id, new Date(nowMs).toISOString(), new Date(exp).toISOString()).run();
      await env.DB.prepare('UPDATE staff SET failed_count = 0, locked_until = NULL WHERE user_id = ?').bind(row.user_id).run();
      await env.DB.prepare('INSERT INTO login_attempts (ip,username,ts,ok) VALUES (?,?,?,1)').bind(ip, uname, new Date().toISOString()).run();
      try { await env.DB.prepare('DELETE FROM login_attempts WHERE ts < ?').bind(new Date(nowMs - 7 * 24 * 3600 * 1000).toISOString()).run(); } catch (e) {}
      await audit(env, { sub: row.user_id, role: row.role }, 'login', row.name, true, row.branch_id);
      return json({ token, user: { id: row.user_id, name: row.name, role: row.role, branch_id: row.branch_id }, expires_at: new Date(exp).toISOString() });
    }

    const user = await verify((req.headers.get('authorization') || '').replace('Bearer ', ''), secret);
    if (!user) return json({ error: 'محتاج تسجيل دخول' }, 401);
    const sess = await env.DB.prepare('SELECT revoked FROM sessions WHERE jti = ?').bind(String(user.jti || '')).first();
    if (!sess || Number(sess.revoked) === 1) return json({ error: 'الجلسة انتهت — سجّل دخول تاني', session: 'revoked' }, 401);

    /* تسجيل الخروج — يلغي التوكن الحالي */
    if (path === '/api/logout' && req.method === 'POST') {
      await env.DB.prepare('UPDATE sessions SET revoked = 1 WHERE jti = ?').bind(String(user.jti)).run();
      await audit(env, user, 'logout', '', true, user.branch);
      return json({ ok: true });
    }

    /* تغيير كلمة السر — يلغي كل الجلسات القديمة */
    if (path === '/api/password' && req.method === 'POST') {
      const b = await req.json();
      const me = await env.DB.prepare('SELECT * FROM staff WHERE user_id = ?').bind(user.sub).first();
      if (!me || !me.pass_hash) return json({ error: 'الحساب مش موجود' }, 404);
      const [salt0, hash0] = String(me.pass_hash).split(':');
      const chk = await hashPass(String(b.old_password || ''), salt0);
      if (chk.hash !== hash0) { await audit(env, user, 'password', 'كلمة السر القديمة غلط', false, user.branch); return json({ error: 'كلمة السر القديمة غلط' }, 401); }
      const np = String(b.new_password || '');
      if (np.length < 6) return json({ error: 'كلمة السر الجديدة قصيرة (٦ حروف على الأقل)' }, 400);
      const h = await hashPass(np);
      await env.DB.prepare('UPDATE staff SET pass_hash = ?, failed_count = 0, locked_until = NULL WHERE user_id = ?').bind(h.salt + ':' + h.hash, user.sub).run();
      await env.DB.prepare('UPDATE sessions SET revoked = 1 WHERE user_id = ?').bind(user.sub).run();
      await audit(env, user, 'password', 'تم تغيير كلمة السر', true, user.branch);
      return json({ ok: true, re_login: true });
    }

    /* مزامنة كل البيانات (مقيدة بالفرع والصلاحية) */
    if (path === '/api/sync' && req.method === 'GET') {
      const branch = user.role === 'manager' ? null : user.branch;
      const q = async (sql, ...b) => (await env.DB.prepare(sql).bind(...b).all()).results || [];
      const seeCost = ['manager', 'storekeeper', 'accountant'].indexOf(user.role) >= 0;
      const itemCols = seeCost ? '*' : 'item_code,barcode,name_ar,name_en,active_ing,form,strength,pack_size,cat,unit,sell_price,min_stock,strips_per_box,strip_price,requires_rx,controlled,hidden,updated_at';
      const data = {
        items: await q('SELECT ' + itemCols + ' FROM items'),
        stock: branch ? await q('SELECT * FROM stock WHERE branch_id = ?', branch) : await q('SELECT * FROM stock'),
        orders: branch ? await q('SELECT * FROM orders WHERE branch_id = ?', branch) : await q('SELECT * FROM orders'),
        invoices: branch ? await q('SELECT * FROM invoices WHERE branch_id = ?', branch) : await q('SELECT * FROM invoices'),
        customers: branch ? await q('SELECT * FROM customers WHERE branch_id = ? OR branch_id IS NULL', branch) : await q('SELECT * FROM customers'),
        notifications: branch ? await q('SELECT * FROM notifications WHERE branch_id = ? OR branch_id IS NULL ORDER BY created_at DESC LIMIT 60', branch) : await q('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 60'),
        shifts: branch ? await q('SELECT * FROM shifts WHERE branch_id = ?', branch) : await q('SELECT * FROM shifts'),
        returns: branch ? await q('SELECT * FROM returns WHERE branch_id = ?', branch) : await q('SELECT * FROM returns'),
        deficits: branch ? await q('SELECT * FROM deficits WHERE settled = 0 AND branch_id = ?', branch) : await q('SELECT * FROM deficits WHERE settled = 0'),
        meta: Object.fromEntries((await q('SELECT k, v FROM meta')).map(r => [r.k, r.v]))
      };
      if (user.role === 'manager') {
        data.staff = await q('SELECT user_id,name,username,role,branch_id,active FROM staff');
      }
      if (allowed(user.role, 'prescriptions.read')) {
        data.prescriptions = branch
          ? await q("SELECT order_no, branch_id, note, created_at, (CASE WHEN image IS NOT NULL AND image <> '' THEN 1 ELSE 0 END) AS has_image FROM prescriptions WHERE branch_id = ? ORDER BY created_at DESC LIMIT 50", branch)
          : await q("SELECT order_no, branch_id, note, created_at, (CASE WHEN image IS NOT NULL AND image <> '' THEN 1 ELSE 0 END) AS has_image FROM prescriptions ORDER BY created_at DESC LIMIT 50");
      }
      return json({ user, data });
    }

    /* صورة الوصفة عند الطلب فقط */
    if (path === '/api/rx-image' && req.method === 'GET') {
      if (!allowed(user.role, 'prescriptions.read')) return json({ error: 'مش مسموح لك بالعملية دي' }, 403);
      const no = String(url.searchParams.get('order_no') || '');
      const rx = await env.DB.prepare('SELECT order_no, branch_id, image FROM prescriptions WHERE order_no = ?').bind(no).first();
      if (!rx) return json({ error: 'الوصفة مش موجودة' }, 404);
      if (user.role !== 'manager' && Number(rx.branch_id) !== Number(user.branch)) return json({ error: 'مش مسموح لك بالعملية دي' }, 403);
      await audit(env, user, 'prescriptions.read', no, true, rx.branch_id);
      return json({ order_no: rx.order_no, image: rx.image || '' });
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
        /* إعدادات النظام: قفل الكاشير ومنع البيع بالسالب */
        const metaRows = (await db.prepare('SELECT k, v FROM meta').all()).results || [];
        const M = {}; for (const mr of metaRows) M[mr.k] = mr.v;
        const lockVal = M['cashier_lock'] !== undefined ? M['cashier_lock'] : M['cashier_lock:' + user.sub];
        let locked = false;
        if (lockVal !== undefined && lockVal !== null && lockVal !== '') {
          const lv = String(lockVal);
          if (lv === '1' || lv === 'true') locked = true;
          else {
            try {
              const pv = JSON.parse(lv);
              if (Array.isArray(pv) && pv.indexOf(user.sub) >= 0) locked = true;
              else if (pv && typeof pv === 'object' && (pv[user.sub] || (Array.isArray(pv.locked) && pv.locked.indexOf(user.sub) >= 0))) locked = true;
            } catch (e) { if (lv === user.sub) locked = true; }
          }
        }
        if (M['cashier_lock:' + user.sub] === '1') locked = true;
        if (user.role === 'cashier' && locked) {
          await audit(env, user, action, 'مرفوض: الكاشير مقفول', false, br);
          return json({ error: 'الكاشير مقفول — كلّم المدير قبل ما تبيع', locked: true }, 403);
        }
        if (String(M['allow_negative']) !== '1') {
          for (const l of (i.lines || [])) {
            const srow = await db.prepare('SELECT COALESCE(SUM(qty),0) AS q FROM stock WHERE item_code = ? AND branch_id = ?').bind(l.item_code, br).first();
            const avail = srow ? Number(srow.q) : 0;
            if (avail < Number(l.qty)) {
              const msg = 'الرصيد مش كافي: ' + (l.name_ar || l.item_code) + ' — المتاح ' + avail + ' والمطلوب ' + l.qty;
              await audit(env, user, action, 'مرفوض: ' + msg, false, br);
              return json({ error: msg, item_code: l.item_code, available: avail, requested: Number(l.qty) }, 400);
            }
          }
        }
        /* حماية من الدهس: ممنوع استبدال فاتورة موجودة بمحتوى مختلف */
        const existing = await db.prepare('SELECT invoice_no, total, lines_json FROM invoices WHERE invoice_no = ?').bind(String(i.invoice_no)).first();
        if (existing && body.allow_overwrite !== true && (Number(existing.total) !== Number(i.total) || String(existing.lines_json || '') !== JSON.stringify(i.lines || []))) {
          await audit(env, user, action, 'مرفوض: رقم الفاتورة ' + i.invoice_no + ' مستخدم بالفعل', false, br);
          return json({ error: 'رقم الفاتورة ' + i.invoice_no + ' مستخدم بالفعل — اتطلب رقم جديد من السيرفر', exists: true, invoice_no: i.invoice_no }, 409);
        }
        await db.prepare('INSERT OR REPLACE INTO invoices (invoice_no,branch_id,user_id,created_at,subtotal,discount,total,payment_method,delivery,customer_id,lines_json,pending_number,customer_name,phone) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
          .bind(i.invoice_no, i.branch_id, i.user_id || user.sub, i.created_at, i.subtotal, i.discount, i.total, i.payment_method || 'cash', i.delivery || 'لا', String(i.customer_id || ''), JSON.stringify(i.lines || []), i.pending_number ? 1 : 0, i.customer_name || '', i.phone || '').run();
        for (const l of (i.lines || [])) {
          await db.prepare('UPDATE stock SET qty = qty - ? WHERE item_code = ? AND branch_id = ? AND batch_no = (SELECT batch_no FROM stock WHERE item_code = ? AND branch_id = ? ORDER BY expiry_date LIMIT 1)')
            .bind(l.qty, l.item_code, i.branch_id, l.item_code, i.branch_id).run();
        }
        /* السيرفر بيقدّم عدّاد الفواتير بنفسه عشان مفيش رقم يتكرر */
        const mm = /^F-(\d+)$/.exec(String(i.invoice_no || ''));
        let nextSeq = null;
        if (mm) {
          const n = parseInt(mm[1], 10);
          const cur = await db.prepare("SELECT v FROM meta WHERE k = 'next_inv_seq'").first();
          const cv = cur ? parseInt(cur.v, 10) : 0;
          if (n >= cv) {
            nextSeq = n + 1;
            await db.prepare("INSERT INTO meta (k,v) VALUES ('next_inv_seq',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(String(nextSeq)).run();
          }
        }
        return json({ ok: true, invoice_no: i.invoice_no, next_inv_seq: nextSeq });
      }
      if (action === 'items.price' || action === 'items.write') {
        const it = body.item;
        await db.prepare('INSERT INTO items (item_code,barcode,name_ar,name_en,active_ing,form,strength,pack_size,cat,unit,cost_price,sell_price,min_stock,strips_per_box,strip_price,requires_rx,controlled,hidden,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(item_code) DO UPDATE SET barcode=excluded.barcode,name_ar=excluded.name_ar,sell_price=excluded.sell_price,cost_price=excluded.cost_price,hidden=excluded.hidden,updated_at=excluded.updated_at')
          .bind(it.item_code, it.barcode || '', it.name_ar, it.name_en || '', it.active_ing || '', it.form || '', it.strength || '', it.pack_size || '', it.cat || 'أدوية', it.unit || 'علبة', it.cost_price || 0, it.sell_price || 0, it.min_stock || 0, it.strips_per_box || 0, it.strip_price || 0, it.requires_rx || 'لا', it.controlled || 'لا', it.hidden ? 1 : 0, new Date().toISOString()).run();
        return json({ ok: true });
      }
      if (action === 'items.delete') {
        const code = String(body.item_code || (body.item && body.item.item_code) || '').trim();
        if (!code) return json({ error: 'محتاج كود الصنف' }, 400);
        const it = await db.prepare('SELECT * FROM items WHERE item_code = ?').bind(code).first();
        if (!it) return json({ error: 'الصنف مش موجود' }, 404);
        if (body.mode === 'hide' || body.hide === true) {
          await db.prepare('UPDATE items SET hidden = 1, updated_at = ? WHERE item_code = ?').bind(new Date().toISOString(), code).run();
          await audit(env, user, action, 'إخفاء ' + code, true, 0);
          return json({ ok: true, item_code: code, hidden: true });
        }
        const refs = {};
        for (const tbl of ['invoices', 'orders', 'returns']) {
          const r = await db.prepare('SELECT COUNT(*) AS c FROM ' + tbl + ' WHERE lines_json LIKE ?').bind('%"' + code + '"%').first();
          refs[tbl] = r ? Number(r.c) : 0;
        }
        const rd2 = await db.prepare('SELECT COUNT(*) AS c FROM deficits WHERE item_code = ?').bind(code).first();
        refs.deficits = rd2 ? Number(rd2.c) : 0;
        const stockRows = (await db.prepare('SELECT branch_id, batch_no, qty FROM stock WHERE item_code = ?').bind(code).all()).results || [];
        const used = Object.keys(refs).filter(k => refs[k] > 0);
        const withQty = stockRows.filter(r => Number(r.qty) !== 0);
        if (used.length || withQty.length) {
          const why = [];
          if (used.length) why.push('مستخدم في: ' + used.join(', '));
          if (withQty.length) why.push('عليه رصيد ' + withQty.map(r => r.qty + ' (فرع ' + r.branch_id + ')').join('، '));
          await audit(env, user, action, 'مرفوض: ' + code + ' — ' + why.join(' | '), false, 0);
          return json({ error: 'مينفعش يتمسح نهائي: ' + why.join(' — ') + '. استخدم الإخفاء بدل الحذف.', item_code: code, refs: refs, stock: stockRows, can_hide: true }, 409);
        }
        await db.prepare('DELETE FROM stock WHERE item_code = ?').bind(code).run();
        await db.prepare('DELETE FROM items WHERE item_code = ?').bind(code).run();
        await audit(env, user, action, 'حذف نهائي ' + code + ' (' + (it.name_ar || '') + ')', true, 0);
        return json({ ok: true, item_code: code, deleted: true, stock_rows_removed: stockRows.length });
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
        const om = /^(\d+)$/.exec(String(o.order_no));
        if (om) {
          const n = parseInt(om[1], 10);
          const cur = await db.prepare("SELECT v FROM meta WHERE k = 'next_order_seq'").first();
          const cv = cur ? parseInt(cur.v, 10) : 0;
          if (n >= cv) await db.prepare("INSERT INTO meta (k,v) VALUES ('next_order_seq',?) ON CONFLICT(k) DO UPDATE SET v=excluded.v").bind(String(n + 1)).run();
        }
        return json({ ok: true, order_no: o.order_no, branch_id: br });
      }
      if (action === 'staff.write') {
        const s = body.staff || {};
        if (!s.user_id || !s.name || !s.role) return json({ error: 'بيانات الموظف ناقصة (user_id/name/role)' }, 400);
        let ph = null;
        if (s.password) { const h = await hashPass(String(s.password)); ph = h.salt + ':' + h.hash; }
        await db.prepare('INSERT INTO staff (user_id,name,username,pass_hash,role,branch_id,active) VALUES (?,?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET name=excluded.name, username=excluded.username, role=excluded.role, branch_id=excluded.branch_id, active=excluded.active, pass_hash=COALESCE(excluded.pass_hash, staff.pass_hash), failed_count=CASE WHEN excluded.pass_hash IS NOT NULL THEN 0 ELSE staff.failed_count END, locked_until=CASE WHEN excluded.pass_hash IS NOT NULL THEN NULL ELSE staff.locked_until END')
          .bind(s.user_id, s.name, String(s.username || s.user_id).toLowerCase(), ph, s.role, s.branch_id || 1, s.active === 0 ? 0 : 1).run();
        if (ph) await db.prepare('UPDATE sessions SET revoked = 1 WHERE user_id = ?').bind(s.user_id).run();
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
        const code = String(st.item_code);
        const batchIn = String(st.batch_no == null ? '' : st.batch_no).trim();
        const expIn = String(st.expiry_date == null ? '' : st.expiry_date).trim();
        let id = st.id ? String(st.id) : '';
        let cur = id ? await db.prepare('SELECT * FROM stock WHERE id = ?').bind(id).first() : null;
        /* ممنوع صف مخزون من غير تشغيلة: لازم ندمج مع تشغيلة موجودة أو نطلب رقم تشغيلة */
        if (!cur) {
          if (batchIn) {
            const same = await db.prepare('SELECT * FROM stock WHERE item_code = ? AND branch_id = ? AND lower(trim(batch_no)) = lower(?)')
              .bind(code, br, batchIn).first();
            if (same) { cur = same; id = same.id; }
            else id = code + '__' + br + '__' + batchIn;
          } else {
            const rows = ((await db.prepare('SELECT * FROM stock WHERE item_code = ? AND branch_id = ?').bind(code, br).all()) || {}).results || [];
            let target = null;
            if (rows.length === 1) target = rows[0];
            else if (expIn) target = rows.filter(function (r) { return String(r.expiry_date || '').slice(0, 10) === expIn.slice(0, 10); })[0] || null;
            if (target) { cur = target; id = target.id; }
            else if (rows.length === 0) {
              if (!expIn) return json({ error: 'محتاج رقم التشغيلة (batch_no) أو تاريخ انتهاء للدفعة الجديدة' }, 400);
              id = code + '__' + br + '__' + ('EXP-' + expIn.slice(0, 10));
            } else {
              return json({ error: 'الصنف ده ليه أكتر من تشغيلة — لازم تحدد رقم التشغيلة' }, 400);
            }
          }
        }
        let qty = cur ? Number(cur.qty) : 0;
        if (st.set_qty !== undefined && st.set_qty !== null && st.set_qty !== '') qty = Number(st.set_qty);
        else if (st.delta !== undefined && st.delta !== null && st.delta !== '') qty = qty + Number(st.delta);
        else if (st.qty !== undefined && st.qty !== null && st.qty !== '') qty = Number(st.qty);
        const shelf = st.shelf !== undefined ? st.shelf : (cur ? cur.shelf : '');
        const drawer = st.drawer !== undefined ? st.drawer : (cur ? cur.drawer : '');
        let expiry = st.expiry_date !== undefined ? st.expiry_date : (cur ? cur.expiry_date : '');
        /* لو الصف القديم بلا صلاحية والجديد فيه صلاحية: نكمّلها (كانت بتفضل NULL) */
        if ((expiry === null || expiry === '' || expiry === undefined) && expIn) expiry = expIn;
        const batchOut = cur && cur.batch_no ? cur.batch_no : batchIn;
        await db.prepare('INSERT INTO stock (id,item_code,branch_id,batch_no,qty,reserved,expiry_date,shelf,drawer,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET qty=excluded.qty, shelf=excluded.shelf, drawer=excluded.drawer, expiry_date=excluded.expiry_date, batch_no=excluded.batch_no, updated_at=excluded.updated_at')
          .bind(id, code, br, batchOut, qty, cur ? cur.reserved : 0, expiry, shelf, drawer, now).run();
        return json({ ok: true, id: id, item_code: code, branch_id: br, batch_no: batchOut, qty: qty, before: cur ? cur.qty : null, merged: !!cur, shelf: shelf, drawer: drawer });
      }
      if (action === 'shifts.write') {
        const sh = body.shift || {};
        const br = user.role === 'manager' ? (sh.branch_id || user.branch) : user.branch;
        const now = new Date().toISOString();
        const mode = sh.mode || ((sh.closed_at || sh.counted_cash !== undefined) ? 'close' : 'open');
        const cairo = (ms) => new Date(Number(ms) + 2 * 3600 * 1000).toISOString().slice(0, 16).replace('T', ' ');
        if (mode === 'open') {
          const openRow = await db.prepare("SELECT * FROM shifts WHERE branch_id = ? AND (closed_at IS NULL OR closed_at = '') ORDER BY opened_at DESC LIMIT 1").bind(br).first();
          if (openRow && !sh.force) {
            return json({ ok: true, mode: 'open', duplicate: true, shift_id: openRow.shift_id, branch_id: br, opened_at: openRow.opened_at, opening_cash: Number(openRow.opening_cash || 0) });
          }
          const id = sh.shift_id || ('S-' + Date.now().toString(36).toUpperCase());
          const openedAt = sh.opened_at || cairo(Date.now());
          await db.prepare('INSERT INTO shifts (shift_id,branch_id,opened_at,opening_cash) VALUES (?,?,?,?) ON CONFLICT(shift_id) DO UPDATE SET opening_cash=excluded.opening_cash')
            .bind(id, br, openedAt, Number(sh.opening_cash || 0)).run();
          return json({ ok: true, mode: 'open', shift_id: id, branch_id: br, opened_at: openedAt, opening_cash: Number(sh.opening_cash || 0) });
        }
        if (!sh.shift_id) return json({ error: 'محتاج رقم الوردية' }, 400);
        let cur = await db.prepare('SELECT * FROM shifts WHERE shift_id = ?').bind(sh.shift_id).first();
        if (!cur) cur = await db.prepare("SELECT * FROM shifts WHERE branch_id = ? AND (closed_at IS NULL OR closed_at = '') ORDER BY opened_at DESC LIMIT 1").bind(br).first();
        if (!cur) return json({ error: 'الوردية مش موجودة' }, 404);
        if (user.role !== 'manager' && Number(cur.branch_id) !== Number(user.branch)) return json({ error: 'مش مسموح لك بالعملية دي' }, 403);
        const counted = Number(sh.counted_cash !== undefined ? sh.counted_cash : (cur.counted_cash || 0));
        const expected = Number(sh.expected_cash !== undefined ? sh.expected_cash : (cur.expected_cash || 0));
        const diff = Number((counted - expected).toFixed(2));
        const note = sh.note || sh.reason || '';
        const closedAt = sh.closed_at || cairo(Date.now());
        await db.prepare('UPDATE shifts SET closed_at=?, expected_cash=?, counted_cash=?, difference=?, note=? WHERE shift_id=?')
          .bind(closedAt, expected, counted, diff, note, cur.shift_id).run();
        return json({ ok: true, mode: 'close', shift_id: cur.shift_id, branch_id: cur.branch_id, opened_at: cur.opened_at, closed_at: closedAt, expected_cash: expected, counted_cash: counted, difference: diff, note: note });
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
      if (action === 'customers.write') {
        const c = body.customer || {};
        if (!c.name) return json({ error: 'محتاج اسم العميل' }, 400);
        const br = user.role === 'manager' ? (c.branch_id || user.branch) : user.branch;
        const now = new Date().toISOString();
        const id = c.customer_id || ('C-' + Date.now().toString(36).toUpperCase());
        const cur = await db.prepare('SELECT * FROM customers WHERE customer_id = ?').bind(id).first();
        await db.prepare('INSERT INTO customers (customer_id,name,phone,address,branch_id,note,balance,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(customer_id) DO UPDATE SET name=excluded.name, phone=excluded.phone, address=excluded.address, note=excluded.note, balance=excluded.balance, updated_at=excluded.updated_at')
          .bind(id, c.name, c.phone || '', c.address || '', br, c.note || '', Number(c.balance || 0), c.created_at || now, now).run();
        return json({ ok: true, customer_id: id, branch_id: br, created: !cur });
      }
      return json({ ok: true, action, noop: true });
    }

    /* نسخ احتياطية دورية (مدير فقط) */
    if (path === '/api/backups' && req.method === 'GET') {
      if (!allowed(user.role, 'export')) return json({ error: 'التصدير للمدير فقط' }, 403);
      const rows = (await env.DB.prepare('SELECT id, created_at, bytes FROM backups ORDER BY created_at DESC').all()).results || [];
      return json({ count: rows.length, backups: rows });
    }
    if (path === '/api/backup' && req.method === 'GET') {
      if (!allowed(user.role, 'export')) return json({ error: 'التصدير للمدير فقط' }, 403);
      const id = String(url.searchParams.get('id') || '');
      const row = await env.DB.prepare('SELECT id, created_at, bytes, payload FROM backups WHERE id = ?').bind(id).first();
      if (!row) return json({ error: 'النسخة مش موجودة' }, 404);
      await audit(env, user, 'backup_download', row.id, true, 0);
      return new Response(row.payload, { status: 200, headers: { 'content-type': 'application/json; charset=utf-8', 'content-disposition': 'attachment; filename="backup-' + row.id + '.json"' } });
    }
    if (path === '/api/backup/run' && req.method === 'POST') {
      if (!allowed(user.role, 'export')) return json({ error: 'التصدير للمدير فقط' }, 403);
      const r = await runBackup(env);
      await audit(env, user, 'backup_run', String(r.id || r.error || ''), !!r.ok, 0);
      return json(r, r.ok ? 200 : 500);
    }

    /* تصدير نسخة (مدير فقط) */
    if (path === '/api/export' && req.method === 'GET') {
      const ok = allowed(user.role, 'export');
      await audit(env, user, 'export', '', ok, 0);
      if (!ok) return json({ error: 'التصدير للمدير فقط' }, 403);
      return json(await buildExport(env));
    }

    return json({ error: 'not found', path }, 404);
}

export default {
  async scheduled(event, env, ctx) {
    const r = await runBackup(env);
    console.log('scheduled backup', JSON.stringify(r));
  },
  async fetch(req, env) {
    let res;
    try { res = await handle(req, env); }
    catch (e) { res = json({ error: 'خطأ في السيرفر', detail: String((e && e.message) || e).slice(0, 200) }, 500); }
    const h = new Headers(res.headers);
    const c = corsFor(req, env);
    for (const k of Object.keys(c)) h.set(k, c[k]);
    return new Response(res.body, { status: res.status, headers: h });
  }
};
