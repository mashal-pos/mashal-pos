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
const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store, max-age=0' } });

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
  'suppliers.write': ['manager', 'storekeeper'],
  'purchases.write': ['manager', 'storekeeper'],
  'purchases.return': ['manager', 'storekeeper'],
  'stocktakes.write': ['manager'],
  'narcotics.write': ['manager', 'cashier', 'pharmacist'],
  'shifts.write': ['manager', 'cashier'],
  'notifications.write': ['manager', 'cashier', 'pharmacist', 'storekeeper'],
  'meta.write': ['manager'],
  'customers.write': ['manager', 'cashier', 'pharmacist'],
  'report.config': ['manager'],
  'report.send': ['manager'],
  'report.build': ['manager']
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

/* =====================================================================
   تقرير نهاية الوردية — بيتولد على السيرفر من D1 لحظة قفل الوردية.
   نفس معادلات التقارير في الواجهة (POSProfit.stats) بالحرف:
   المبيعات بعد الخصم، والربح بعد المرتجعات وبتكلفة وقت البيع.
   تقرير واحد لكل وردية، وجواه قسم لكل فرع.
   ===================================================================== */
const CAIRO_MS = 2 * 3600 * 1000;
const BRANCH_NAMES = { 1: 'المخزن الرئيسي', 2: 'فرع ٢' };
const RPT_NAVY = '#091326', RPT_GOLD = '#C9A227';
const num = (v) => { const n = Number(v); return isFinite(n) ? n : 0; };
const money = (v) => num(v).toFixed(2);
const pj = (s, d) => { try { const v = JSON.parse(s == null ? '' : s); return v == null ? d : v; } catch (e) { return d; } };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const cairoNow = () => new Date(Date.now() + CAIRO_MS).toISOString().slice(0, 16).replace('T', ' ');

function cairoToIso(local) {
  let s = String(local || '').trim().replace('T', ' ');
  if (!s) return null;
  if (s.length === 16) s += ':00';
  const d = new Date(s.replace(' ', 'T') + 'Z');
  if (isNaN(d.getTime())) return null;
  return new Date(d.getTime() - CAIRO_MS).toISOString();
}
function isoToCairo(iso) {
  const t = new Date(String(iso || '')).getTime();
  if (isNaN(t)) return String(iso || '').slice(0, 16).replace('T', ' ');
  return new Date(t + CAIRO_MS).toISOString().slice(0, 16).replace('T', ' ');
}
async function qAll(env, sql, ...b) {
  try { return ((await env.DB.prepare(sql).bind(...b).all()).results) || []; } catch (e) { return []; }
}
async function q1(env, sql, ...b) {
  try { return await env.DB.prepare(sql).bind(...b).first(); } catch (e) { return null; }
}

/* ---------- إعدادات التقرير (من جدول meta) ---------- */
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;
async function getMetaMap(env) {
  const rows = await qAll(env, 'SELECT k, v FROM meta');
  const M = {}; rows.forEach((r) => { M[r.k] = r.v; });
  return M;
}
async function reportConfig(env) {
  const M = await getMetaMap(env);
  let emails = [];
  const raw = (M['report_emails'] !== undefined && M['report_emails'] !== '') ? M['report_emails'] : (M['report_email'] || '');
  if (raw) {
    const p = pj(raw, null);
    emails = Array.isArray(p) ? p : String(raw).split(/[,;\s]+/);
  }
  emails = emails.map((x) => String(x || '').trim()).filter((x) => EMAIL_RE.test(x));
  const names = pj(M['branch_names'], null);
  return {
    emails: emails,
    enabled: String(M['report_enabled'] === undefined ? '1' : M['report_enabled']) !== '0',
    mode: M['report_mode'] === 'daily' ? 'daily' : 'close',
    time: /^\d{1,2}:\d{2}$/.test(String(M['report_time'] || '')) ? String(M['report_time']) : '00:00',
    names: (names && typeof names === 'object') ? names : BRANCH_NAMES,
    service: env.RESEND_API_KEY ? 'resend' : (env.BREVO_API_KEY ? 'brevo' : (env.REPORT_WEBHOOK_URL ? 'webhook' : '')),
    from: env.REPORT_FROM || ''
  };
}

/* ---------- نفس حساب تقرير الأرباح بالحرف ---------- */
function statsFor(invoices, returns, itemMap) {
  const map = {}, pay = {}, hourly = {};
  let sales = 0, subtotal = 0, discounts = 0, invCount = 0;
  for (const i of invoices) {
    invCount++;
    sales += num(i.total); subtotal += num(i.subtotal); discounts += num(i.discount);
    const pm = String(i.payment_method || 'cash') || 'cash';
    pay[pm] = pay[pm] || { count: 0, total: 0 }; pay[pm].count++; pay[pm].total += num(i.total);
    const hr = String(i.created_at || '').slice(11, 13);
    if (hr) { hourly[hr] = hourly[hr] || { count: 0, total: 0 }; hourly[hr].count++; hourly[hr].total += num(i.total); }
    const lines = pj(i.lines_json, []);
    const lv = (l) => num(l.line_total != null ? l.line_total : num(l.qty) * num(l.unit_price));
    const s2 = lines.reduce((a, l) => a + lv(l), 0);
    for (const l of lines) {
      const k = String(l.item_code);
      const val = lv(l);
      const share = s2 > 0 ? (val / s2) * num(i.discount) : 0;
      const it = itemMap[k];
      const cost = num(l.unit_cost != null ? l.unit_cost : (it ? it.cost_price : 0));
      map[k] = map[k] || { code: k, qty: 0, val: 0, cost: 0, retQty: 0, retVal: 0 };
      map[k].qty += num(l.qty);
      map[k].val += (val - share);
      map[k].cost += num(l.qty) * cost;
    }
  }
  let retTotal = 0, retCount = 0;
  for (const r of returns) {
    retCount++; retTotal += num(r.total);
    for (const l of pj(r.lines_json, [])) {
      const k = String(l.item_code);
      if (!map[k]) continue;
      map[k].retQty += num(l.qty);
      map[k].retVal += num(l.qty) * num(l.price);
    }
  }
  const arr = Object.keys(map).map((k) => {
    const m = map[k];
    const netQty = +(m.qty - m.retQty).toFixed(4);
    const unitCost = m.qty > 0 ? (m.cost / m.qty) : num(itemMap[m.code] ? itemMap[m.code].cost_price : 0);
    const netVal = +(m.val - m.retVal).toFixed(2);
    const netCost = +(netQty * unitCost).toFixed(2);
    return { code: m.code, name: (itemMap[m.code] && itemMap[m.code].name_ar) || m.code, qty: netQty, val: netVal, cost: netCost, profit: +(netVal - netCost).toFixed(2) };
  }).filter((m) => m.qty !== 0 || m.val !== 0).sort((a, b) => b.val - a.val);
  const profit = +arr.reduce((a, r) => a + r.profit, 0).toFixed(2);
  const itemsSold = +arr.reduce((a, r) => a + r.qty, 0).toFixed(3);
  return {
    sales: +sales.toFixed(2), subtotal: +subtotal.toFixed(2), discounts: +discounts.toFixed(2),
    invoices: invCount, avgInvoice: invCount ? +(sales / invCount).toFixed(2) : 0,
    returns: +retTotal.toFixed(2), returnsCount: retCount, net: +(sales - retTotal).toFixed(2),
    profit: profit, itemsSold: itemsSold, itemsCount: arr.length,
    payments: pay, hourly: hourly, top: arr.slice(0, 10), lines: arr
  };
}

/* ---------- بناء التقرير ---------- */
async function buildShiftReport(env, shift, kind, cfg) {
  cfg = cfg || await reportConfig(env);
  const from = String(shift.opened_at || '1970-01-01 00:00');
  const to = String(shift.closed_at || cairoNow());
  const fromIso = cairoToIso(from) || '1970-01-01T00:00:00.000Z';
  const toIso = cairoToIso(to) || new Date().toISOString();
  const expiryLimit = new Date(Date.now() + CAIRO_MS + 90 * 86400000).toISOString().slice(0, 10);

  const itemsRows = await qAll(env, 'SELECT item_code,name_ar,cost_price,min_stock FROM items');
  const itemMap = {}; itemsRows.forEach((it) => { itemMap[it.item_code] = it; });
  const staffRows = await qAll(env, 'SELECT user_id,name FROM staff');
  const staffName = {}; staffRows.forEach((s) => { staffName[s.user_id] = s.name; });

  const branches = [];
  for (const br of [1, 2]) {
    const invs = await qAll(env, 'SELECT * FROM invoices WHERE branch_id = ? AND created_at >= ? AND created_at <= ? ORDER BY created_at', br, from, to);
    const rets = await qAll(env, 'SELECT * FROM returns WHERE branch_id = ? AND created_at >= ? AND created_at <= ? ORDER BY created_at', br, from, to);
    const st = statsFor(invs, rets, itemMap);
    const short = await qAll(env, 'SELECT s.item_code, SUM(s.qty) AS qty, i.name_ar, i.min_stock FROM stock s JOIN items i ON i.item_code = s.item_code WHERE s.branch_id = ? GROUP BY s.item_code HAVING SUM(s.qty) <= i.min_stock ORDER BY (i.min_stock - SUM(s.qty)) DESC LIMIT 12', br);
    const exp = await qAll(env, "SELECT item_code, batch_no, expiry_date, qty FROM stock WHERE branch_id = ? AND qty > 0 AND expiry_date IS NOT NULL AND expiry_date <> '' AND expiry_date <= ? ORDER BY expiry_date LIMIT 10", br, expiryLimit);
    const defs = await qAll(env, 'SELECT d.item_code, d.qty_short, d.last_invoice, d.settled, i.name_ar FROM deficits d LEFT JOIN items i ON i.item_code = d.item_code WHERE d.branch_id = ? AND d.updated_at >= ? AND d.updated_at <= ? ORDER BY d.updated_at DESC LIMIT 20', br, fromIso, toIso);
    const ord = await q1(env, 'SELECT COUNT(*) AS c, COALESCE(SUM(total),0) AS t FROM orders WHERE branch_id = ? AND created_at >= ? AND created_at <= ?', br, from, to);
    const act = await qAll(env, 'SELECT user_id, role, action, COUNT(*) AS c, SUM(CASE WHEN allowed = 0 THEN 1 ELSE 0 END) AS denied, MAX(ts) AS last_ts FROM audit WHERE branch_id = ? AND ts >= ? AND ts <= ? GROUP BY user_id, action ORDER BY c DESC LIMIT 30', br, fromIso, toIso);
    const invList = invs.slice(-40).map((i) => ({ no: i.invoice_no, at: String(i.created_at || ''), by: staffName[i.user_id] || i.user_id || '', total: num(i.total), discount: num(i.discount), pay: String(i.payment_method || 'cash') }));
    const retList = rets.slice(-20).map((r) => ({ no: r.return_no, at: String(r.created_at || ''), inv: r.invoice_no || '', total: num(r.total), reason: r.reason || '' }));
    branches.push({
      branch_id: br,
      invoicesList: invList, returnsList: retList,
      name: (cfg.names && (cfg.names[br] || cfg.names[String(br)])) || BRANCH_NAMES[br] || ('فرع ' + br),
      sales: st.sales, subtotal: st.subtotal, discounts: st.discounts, invoices: st.invoices, avgInvoice: st.avgInvoice,
      returns: st.returns, returnsCount: st.returnsCount, net: st.net, profit: st.profit,
      itemsSold: st.itemsSold, itemsCount: st.itemsCount,
      payments: st.payments, hourly: st.hourly, top: st.top,
      shortages: short.map((r) => ({ code: r.item_code, name: r.name_ar || r.item_code, qty: num(r.qty), min: num(r.min_stock) })),
      expiring: exp.map((r) => ({ code: r.item_code, name: (itemMap[r.item_code] && itemMap[r.item_code].name_ar) || r.item_code, batch: r.batch_no || '', expiry: r.expiry_date || '', qty: num(r.qty) })),
      deficits: defs.map((r) => ({ code: r.item_code, name: r.name_ar || r.item_code, qty: num(r.qty_short), invoice: r.last_invoice || '', settled: Number(r.settled) === 1 })),
      orders: { count: num(ord && ord.c), total: +num(ord && ord.t).toFixed(2) },
      activity: act.map((r) => ({ user: staffName[r.user_id] || r.user_id || '—', role: r.role || '', action: r.action, count: num(r.c), denied: num(r.denied), last: isoToCairo(r.last_ts) }))
    });
  }

  const sum = (k) => +branches.reduce((a, b) => a + num(b[k]), 0).toFixed(2);
  const combined = {
    sales: sum('sales'), discounts: sum('discounts'), returns: sum('returns'), net: sum('net'),
    profit: sum('profit'), invoices: branches.reduce((a, b) => a + num(b.invoices), 0),
    itemsSold: +branches.reduce((a, b) => a + num(b.itemsSold), 0).toFixed(3),
    itemsCount: branches.reduce((a, b) => a + num(b.itemsCount), 0)
  };
  combined.avgInvoice = combined.invoices ? +(combined.sales / combined.invoices).toFixed(2) : 0;

  const bId = Number(shift.branch_id);
  const bRow = branches.filter((b) => b.branch_id === bId)[0] || branches[0];
  const cashSales = Object.keys(bRow.payments).filter((k) => /cash|نقدي/i.test(k)).reduce((a, k) => a + num(bRow.payments[k].total), 0);
  const expected = +(num(shift.opening_cash) + cashSales - num(bRow.returns)).toFixed(2);
  const drawer = {
    branch_id: bId, branch_name: bRow.name,
    opening_cash: num(shift.opening_cash),
    cash_sales: +cashSales.toFixed(2),
    cash_returns: num(bRow.returns),
    expected: expected,
    counted: num(shift.counted_cash),
    difference: +(num(shift.counted_cash) - expected).toFixed(2),
    note: shift.note || '',
    client_expected: num(shift.expected_cash)
  };

  return {
    report_id: 'R-' + (shift.shift_id || Date.now().toString(36)),
    kind: kind || 'shift',
    shift_id: shift.shift_id || '',
    branch_id: bId,
    opened_at: from, closed_at: to,
    generated_at: cairoNow(),
    branches: branches,
    combined: combined,
    drawer: drawer,
    recipients: cfg.emails || []
  };
}

/* ---------- تخزين + إشعار + لينك موقّع ---------- */
let RPT_TABLES_READY = false;
async function ensureReportTables(env) {
  if (RPT_TABLES_READY) return true;
  try {
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS shift_reports (report_id TEXT PRIMARY KEY, shift_id TEXT, branch_id INTEGER, kind TEXT DEFAULT 'shift', opened_at TEXT, closed_at TEXT, payload TEXT, created_at TEXT, email_state TEXT DEFAULT 'none', email_to TEXT, email_sent_at TEXT, email_error TEXT)").run();
    await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_sr_created ON shift_reports(created_at)').run();
  } catch (e) {}
  RPT_TABLES_READY = true;
  return true;
}
async function saveReport(env, rep) {
  await ensureReportTables(env);
  await env.DB.prepare("INSERT INTO shift_reports (report_id,shift_id,branch_id,kind,opened_at,closed_at,payload,created_at,email_state,email_to) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(report_id) DO UPDATE SET payload=excluded.payload, closed_at=excluded.closed_at, email_to=excluded.email_to, email_state=CASE WHEN shift_reports.email_state = 'sent' THEN 'sent' ELSE excluded.email_state END")
    .bind(rep.report_id, rep.shift_id || '', Number(rep.branch_id) || 0, rep.kind || 'shift', rep.opened_at || '', rep.closed_at || '', JSON.stringify(rep), new Date().toISOString(), rep.email_state || 'none', (rep.recipients || []).join(','))
    .run();
}
let NOTIF_LINK_READY = false;
async function ensureNotifLink(env) {
  if (NOTIF_LINK_READY) return true;
  try { await env.DB.prepare('ALTER TABLE notifications ADD COLUMN link TEXT').run(); } catch (e) {}
  NOTIF_LINK_READY = true;
  return true;
}
async function notifyReport(env, rep, link) {
  try {
    await ensureNotifLink(env);
    const c = rep.combined || {};
    const title = 'تقرير وردية ' + (rep.shift_id || '') + ' جاهز';
    const reason = 'مبيعات ' + money(c.sales) + ' · ربح ' + money(c.profit) + ' · ' + (rep.drawer ? rep.drawer.branch_name : '');
    await env.DB.prepare('INSERT OR REPLACE INTO notifications (id,title,reason,branch_id,user_id,created_at,type,read,link) VALUES (?,?,?,?,?,?,?,0,?)')
      .bind('N-' + rep.report_id, title, reason, Number(rep.branch_id) || 0, '', cairoNow(), 'shift_report', link || '').run();
  } catch (e) { console.error('notifyReport', e); }
}
async function hmacHex(secret, msg) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(msg));
  return buf2hex(new Uint8Array(sig)).slice(0, 32);
}
async function reportToken(secret, id) {
  const exp = Date.now() + 180 * 24 * 3600 * 1000;
  return exp + '.' + (await hmacHex(secret, id + '|' + exp));
}
async function reportTokenOk(secret, id, t) {
  const p = String(t || '').split('.');
  if (p.length !== 2) return false;
  const exp = Number(p[0]);
  if (!exp || exp < Date.now()) return false;
  return (await hmacHex(secret, id + '|' + exp)) === p[1];
}

/* ---------- صفحة التقرير (HTML جاهز للطباعة وللإيميل) ---------- */
function rptPlural(n, one, two, few, many) {
  const v = Number(n) || 0;
  if (v === 1) return one;
  if (v === 2) return two;
  if (v >= 3 && v <= 10) return few;
  return many;
}
function rptDate(v) {
  const s = String(v || '');
  if (!s) return '—';
  return '<span class="d">' + esc(s) + '</span>';
}
function rptKpi(label, value, cls) {
  return '<div class="kpi ' + (cls || '') + '"><div class="l">' + esc(label) + '</div><div class="v num">' + esc(value) + '</div></div>';
}
function rptTable(head, rows, emptyText) {
  if (!rows || !rows.length) return '<div class="muted">' + esc(emptyText || 'مفيش بيانات') + '</div>';
  return '<table><thead><tr>' + head.map((h) => '<th>' + esc(h) + '</th>').join('') + '</tr></thead><tbody>' +
    rows.map((r) => '<tr>' + r.map((c, i) => '<td' + (i ? ' class="num"' : '') + '>' + c + '</td>').join('') + '</tr>').join('') +
    '</tbody></table>';
}
function renderReportHtml(rep, opts) {
  opts = opts || {};
  const c = rep.combined || {}, d = rep.drawer || {};
  const css = [
    ':root{--navy:#091326;--gold:#C9A227;--ink:#0B1220;--mut:#6B7280;--line:#E5E7EB;--green:#0B7A3B;--red:#B42318}',
    '*{box-sizing:border-box}',
    'body{margin:0;background:#F5F6F8;color:var(--ink);font-family:Tahoma,"Segoe UI",Arial,sans-serif}',
    '.wrap{max-width:900px;margin:0 auto;padding:14px}',
    '.head{background:var(--navy);color:#fff;border-radius:14px;padding:16px;position:relative;overflow:hidden}',
    '.head:after{content:"";position:absolute;inset-inline-start:-40px;top:-40px;width:150px;height:150px;border-radius:50%;background:rgba(201,162,39,.16)}',
    '.brand{font-size:17px;font-weight:900}.brand b{color:var(--gold)}',
    '.sub{font-size:12px;opacity:.85;margin-top:4px}',
    '.head .row{display:flex;flex-wrap:wrap;gap:5px 14px;font-size:11.5px;margin-top:10px}',
    '.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(115px,1fr));gap:8px;margin:12px 0}',
    '.kpi{background:#fff;border:1px solid var(--line);border-radius:12px;padding:10px}',
    '.kpi .l{font-size:11px;color:var(--mut);font-weight:800}',
    '.kpi .v{font-size:16px;font-weight:900;margin-top:3px}',
    '.kpi.gold{border-color:rgba(201,162,39,.55);background:linear-gradient(180deg,#fffdf6,#fff)}',
    '.kpi.green .v{color:var(--green)}.kpi.red .v{color:var(--red)}',
    '.card{background:#fff;border:1px solid var(--line);border-radius:14px;padding:12px;margin:10px 0}',
    '.ct{font-size:13.5px;font-weight:900;margin-bottom:8px;display:flex;align-items:center;gap:7px}',
    '.ct i{width:8px;height:8px;border-radius:2px;background:var(--gold);display:inline-block}',
    '.ct .tag{margin-inline-start:auto;font-size:10.5px;font-weight:800;color:var(--mut)}',
    'table{width:100%;border-collapse:collapse;font-size:11.5px}',
    'th,td{padding:5px 6px;border-bottom:1px solid #EEF0F3;text-align:right}',
    'th{background:#F8F9FB;font-size:11px;color:#374151}',
    '.num{font-variant-numeric:tabular-nums;white-space:nowrap}',
    '.muted{color:var(--mut);font-size:11.5px}',
    '.d{direction:ltr;unicode-bidi:isolate;display:inline-block}',
    '.badge{display:inline-block;padding:2px 8px;border-radius:20px;font-size:10.5px;font-weight:800;background:#F3F4F6}',
    '.badge.ok{background:#E8F5EC;color:var(--green)}.badge.bad{background:#FDECEA;color:var(--red)}',
    '.bar{height:7px;border-radius:4px;background:#EEF0F3;overflow:hidden;margin-top:3px}',
    '.bar>span{display:block;height:100%;background:var(--gold)}',
    '.bar.blue>span{background:var(--navy)}',
    '.two{display:grid;grid-template-columns:1fr 1fr;gap:8px}',
    '.btn{display:inline-block;background:var(--navy);color:#fff;border:0;border-radius:10px;padding:11px 18px;font-weight:900;font-size:13px;text-decoration:none;margin:4px 0}',
    '.foot{text-align:center;color:var(--mut);font-size:10.5px;margin:14px 0 8px;line-height:1.7}',
    '@media(max-width:560px){.two{grid-template-columns:1fr}}',
    '@media print{body{background:#fff}.no-print{display:none!important}.card,.head{break-inside:avoid}@page{size:A4;margin:10mm}}'
  ].join('');

  const head = '<div class="head">' +
    '<div class="brand">صيدليات د. هاني <b>مشعل</b></div>' +
    '<div class="sub">تقرير وردية' + (rep.shift_id ? ' — ' + esc(rep.shift_id) : '') + '</div>' +
    '<div class="row"><span>الفرع اللي قفل: ' + esc(d.branch_name || ('فرع ' + rep.branch_id)) + '</span>' +
    '<span>فتح: ' + rptDate(rep.opened_at) + '</span><span>قفل: ' + rptDate(rep.closed_at) + '</span>' +
    '<span>اتولد: ' + rptDate(rep.generated_at) + '</span></div></div>';

  const total = '<div class="card"><div class="ct"><i></i>إجمالي الوردية — الفرعين</div><div class="grid">' +
    rptKpi('المبيعات', money(c.sales), 'gold') + rptKpi('عدد الفواتير', String(c.invoices || 0)) +
    rptKpi('متوسط الفاتورة', money(c.avgInvoice)) + rptKpi('الخصومات', money(c.discounts)) +
    rptKpi('المرتجعات', money(c.returns)) + rptKpi('الصافي بعد المرتجع', money(c.net)) +
    rptKpi('الربح', money(c.profit), 'green') + rptKpi('الأصناف المباعة', String(c.itemsSold || 0)) +
    '</div></div>';

  const drawer = '<div class="card"><div class="ct"><i></i>تسليم الدرج — ' + esc(d.branch_name || '') + '</div><div class="grid">' +
    rptKpi('نقدية افتتاحية', money(d.opening_cash)) + rptKpi('مبيعات نقدية', money(d.cash_sales)) +
    rptKpi('مرتجعات نقدية', money(d.cash_returns)) + rptKpi('المتوقع في الدرج', money(d.expected)) +
    rptKpi('المعدود فعليًا', money(d.counted)) +
    rptKpi('الفرق', money(d.difference), num(d.difference) === 0 ? 'green' : 'red') +
    '</div>' + (num(d.client_expected) && Math.abs(num(d.client_expected) - num(d.expected)) > 0.009
      ? '<div class="muted">ملاحظة: المتوقع المحسوب على السيرفر ' + money(d.expected) + '، واللي اتسجل من شاشة الوردية ' + money(d.client_expected) + '.</div>' : '') +
    (d.note ? '<div class="muted" style="margin-top:6px;">ملاحظة التسليم: ' + esc(d.note) + '</div>' : '') + '</div>';

  const branchCards = (rep.branches || []).map((b) => {
    const payRows = Object.keys(b.payments || {}).map((k) => [esc(k === 'cash' ? 'نقدي' : (k === 'card' ? 'فيزا' : (k === 'credit' ? 'آجل' : k))), String(b.payments[k].count), money(b.payments[k].total)]);
    const topRows = (b.top || []).map((t, i) => [String(i + 1), esc(t.name), money(t.qty), money(t.val), money(t.profit)]);
    const roleAr = { manager: 'مدير', cashier: 'كاشير', pharmacist: 'صيدلي', storekeeper: 'مخزن', accountant: 'حسابات' };
    const actAr = { 'invoices.write': 'بيعة/فاتورة', 'returns.write': 'مرتجع', 'items.write': 'تعديل صنف', 'items.price': 'تعديل سعر', 'items.delete': 'حذف/إخفاء صنف', 'stock.write': 'حركة مخزون', 'shifts.write': 'وردية/درج', 'staff.write': 'موظف', 'login': 'دخول', 'logout': 'خروج', 'export': 'تصدير', 'deficits.settle': 'تسوية نقص', 'notifications.write': 'إشعار', 'meta.write': 'إعدادات', 'customers.write': 'عميل', 'prescriptions.read': 'وصفة' };
    const actRows = (b.activity || []).slice(0, 12).map((a) => [esc(a.user), esc(roleAr[a.role] || a.role), esc(actAr[a.action] || a.action), String(a.count), a.denied ? '<span class="badge bad">' + a.denied + ' مرفوض</span>' : '—', esc(a.last)]);
    const defRows = (b.deficits || []).map((x) => [esc(x.name), esc(x.code), money(x.qty), esc(x.invoice), x.settled ? 'اتظبط' : 'لسه']);
    const shortRows = (b.shortages || []).map((s) => [esc(s.name), esc(s.code), money(s.qty), money(s.min)]);
    const expRows = (b.expiring || []).map((x) => [esc(x.name), esc(x.batch), esc(x.expiry), money(x.qty)]);
    const hours = Object.keys(b.hourly || {}).sort();
    const maxH = Math.max.apply(null, hours.map((h) => num(b.hourly[h].total)).concat([1]));
    const hourBars = hours.length ? '<div class="two" style="margin-top:8px;">' + hours.map((h) =>
      '<div><div class="muted" style="display:flex;justify-content:space-between;"><span>' + esc(h) + ':00</span><span class="num">' + money(b.hourly[h].total) + '</span></div><div class="bar' + (Number(h) % 2 ? '' : ' blue') + '"><span style="width:' + Math.max(4, (num(b.hourly[h].total) / maxH) * 100) + '%"></span></div></div>').join('') + '</div>' : '';

    const invRows = (b.invoicesList || []).map((i) => [esc(i.at.slice(11)), esc(i.no), esc(i.by), money(i.discount), money(i.total), esc(i.pay === 'cash' ? 'نقدي' : (i.pay === 'card' ? 'فيزا' : i.pay))]);
    const retRows = (b.returnsList || []).map((r) => [esc(r.at.slice(11)), esc(r.no), esc(r.inv), money(r.total), esc(r.reason)]);
    return '<div class="card"><div class="ct"><i></i>' + esc(b.name) + ' (فرع ' + esc(b.branch_id) + ')<span class="tag">' +
      (num(b.invoices) ? b.invoices + ' ' + rptPlural(b.invoices, 'فاتورة', 'فاتورتين', 'فواتير', 'فاتورة') : 'مفيش مبيعات') + '</span></div>' +
      '<div class="grid">' + rptKpi('المبيعات', money(b.sales)) + rptKpi('الفواتير', String(b.invoices)) +
      rptKpi('متوسط الفاتورة', money(b.avgInvoice)) + rptKpi('الخصومات', money(b.discounts)) +
      rptKpi('المرتجعات', money(b.returns)) + rptKpi('الصافي', money(b.net)) +
      rptKpi('الربح', money(b.profit), num(b.profit) < 0 ? 'red' : 'green') + rptKpi('الأصناف المباعة', String(b.itemsSold)) + '</div>' +
      (payRows.length ? '<div class="ct" style="margin-top:6px;font-size:12px;">طرق الدفع</div>' + rptTable(['الطريقة', 'عدد', 'الإجمالي'], payRows) : '') +
      hourBars +
      (topRows.length ? '<div class="ct" style="margin-top:8px;font-size:12px;">أكتر ١٠ أصناف مبيعًا</div>' + rptTable(['#', 'الصنف', 'الكمية', 'القيمة', 'الربح'], topRows) : '') +
      (shortRows.length ? '<div class="ct" style="margin-top:8px;font-size:12px;">نواقص المخزون (الرصيد ≤ الحد الأدنى)</div>' + rptTable(['الصنف', 'الكود', 'الرصيد', 'الحد الأدنى'], shortRows) : '') +
      (expRows.length ? '<div class="ct" style="margin-top:8px;font-size:12px;">قرب انتهاء الصلاحية (٩٠ يوم)</div>' + rptTable(['الصنف', 'التشغيلة', 'الصلاحية', 'الرصيد'], expRows) : '') +
      (defRows.length ? '<div class="ct" style="margin-top:8px;font-size:12px;">نواقص اتسجلت في الوردية</div>' + rptTable(['الصنف', 'الكود', 'النقص', 'الفاتورة', 'الحالة'], defRows) : '') +
      (invRows.length ? '<div class="ct" style="margin-top:8px;font-size:12px;">فواتير الوردية' + (num(b.invoices) > invRows.length ? ' (آخر ' + invRows.length + ' من ' + b.invoices + ')' : '') + '</div>' + rptTable(['الساعة', 'الفاتورة', 'الكاشير', 'الخصم', 'الإجمالي', 'الدفع'], invRows) : '') +
      (retRows.length ? '<div class="ct" style="margin-top:8px;font-size:12px;">مرتجعات الوردية</div>' + rptTable(['الساعة', 'المرتجع', 'الفاتورة', 'القيمة', 'السبب'], retRows) : '') +
      (actRows.length ? '<div class="ct" style="margin-top:8px;font-size:12px;">حركة المستخدمين في الوردية</div>' + rptTable(['المستخدم', 'الدور', 'العملية', 'مرات', 'مرفوض', 'آخر مرة'], actRows) : '') +
      '<div class="muted" style="margin-top:6px;">طلبات جديدة في الوردية: ' + (b.orders ? b.orders.count : 0) + ' — بإجمالي ' + money(b.orders ? b.orders.total : 0) + '</div>' +
      '</div>';
  }).join('');

  const link = opts.link || rep.link || '';
  const btn = opts.email && link
    ? '<div style="text-align:center;margin:12px 0;"><a class="btn" href="' + esc(link) + '" target="_blank">افتح التقرير على النت</a></div>'
    : (opts.email ? '' : '<div class="no-print" style="text-align:center;margin:12px 0;"><button class="btn" onclick="window.print()">طباعة التقرير A4</button></div>');

  return '<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>تقرير وردية ' + esc(rep.shift_id || '') + ' — صيدليات هاني مشعل</title><style>' + css + '</style></head><body><div class="wrap">' +
    head + total + drawer + branchCards + btn +
    '<div class="foot">تقرير اتولد تلقائي على السيرفر من قاعدة بيانات الصيدلية لحظة قفل الوردية.<br>صيدليات د. هاني مشعل — ' + esc(rep.generated_at || '') + '</div>' +
    '</div></body></html>';
}

function reportText(rep, link) {
  const c = rep.combined || {}, d = rep.drawer || {};
  const L = [];
  L.push('صيدليات د. هاني مشعل — تقرير وردية ' + (rep.shift_id || ''));
  L.push('فتح: ' + (rep.opened_at || '') + '  |  قفل: ' + (rep.closed_at || ''));
  L.push('الفرع اللي قفل: ' + (d.branch_name || ''));
  L.push('');
  L.push('الإجمالي: مبيعات ' + money(c.sales) + ' | فواتير ' + (c.invoices || 0) + ' | خصومات ' + money(c.discounts) + ' | مرتجعات ' + money(c.returns) + ' | صافي ' + money(c.net) + ' | ربح ' + money(c.profit) + ' | أصناف ' + (c.itemsSold || 0));
  L.push('الدرج: افتتاحي ' + money(d.opening_cash) + ' | نقدي ' + money(d.cash_sales) + ' | متوقع ' + money(d.expected) + ' | معدود ' + money(d.counted) + ' | فرق ' + money(d.difference));
  (rep.branches || []).forEach((b) => {
    L.push('');
    L.push('— ' + b.name + ': مبيعات ' + money(b.sales) + ' | فواتير ' + b.invoices + ' | مرتجعات ' + money(b.returns) + ' | ربح ' + money(b.profit) + ' | أصناف ' + b.itemsSold);
    (b.top || []).slice(0, 5).forEach((t, i) => L.push('   ' + (i + 1) + ') ' + t.name + ' — ' + money(t.qty) + ' × = ' + money(t.val)));
    if ((b.shortages || []).length) L.push('   نواقص: ' + b.shortages.slice(0, 5).map((s) => s.name + ' (' + money(s.qty) + ')').join('، '));
  });
  if (link) { L.push(''); L.push('التقرير كامل: ' + link); }
  return L.join('\n');
}

/* ---------- الإرسال ---------- */
async function sendReportEmail(env, rep, cfg) {
  cfg = cfg || {};
  const to = (cfg.emails || rep.recipients || []).slice(0, 10);
  if (!to.length) return { ok: false, error: 'no_recipients' };
  const link = rep.link || '';
  const subject = 'تقرير وردية ' + (rep.shift_id || '') + ' — ' + (rep.drawer ? rep.drawer.branch_name : '') + ' — ' + money((rep.combined || {}).sales);
  const html = renderReportHtml(rep, { email: true, link: link });
  const text = reportText(rep, link);
  try {
    if (env.RESEND_API_KEY) {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + env.RESEND_API_KEY, 'content-type': 'application/json' },
        body: JSON.stringify({ from: cfg.from || env.REPORT_FROM || 'صيدليات هاني مشعل <onboarding@resend.dev>', to: to, subject: subject, html: html, text: text })
      });
      const j = await r.json().catch(() => ({}));
      return r.ok ? { ok: true, id: (j && j.id) || '' } : { ok: false, error: String((j && (j.message || j.error)) || ('http ' + r.status)).slice(0, 200) };
    }
    /* قناة عامة: أي جسر إرسال خارجي (واتساب ويب على جهاز الصيدلية، تلجرام، غيره)
       بيستقبل التقرير JSON وفيه HTML جاهز — من غير أي تعديل في الكود */
    if (env.REPORT_WEBHOOK_URL) {
      const r = await fetch(env.REPORT_WEBHOOK_URL, {
        method: 'POST',
        headers: Object.assign({ 'content-type': 'application/json' }, env.REPORT_WEBHOOK_TOKEN ? { authorization: 'Bearer ' + env.REPORT_WEBHOOK_TOKEN } : {}),
        body: JSON.stringify({ channel: 'webhook', report_id: rep.report_id, shift_id: rep.shift_id || '', subject: subject, to: to, link: link, text: text, html: html, report: rep })
      });
      const t = await r.text().catch(() => '');
      return r.ok ? { ok: true, id: 'webhook' } : { ok: false, error: ('webhook ' + r.status + ' ' + t).slice(0, 200) };
    }
    if (env.BREVO_API_KEY) {
      const r = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': env.BREVO_API_KEY, 'content-type': 'application/json' },
        body: JSON.stringify({ sender: { email: env.REPORT_FROM_EMAIL || 'noreply@mashal-pos.example', name: 'صيدليات هاني مشعل' }, to: to.map((e) => ({ email: e })), subject: subject, htmlContent: html, textContent: text })
      });
      const j = await r.json().catch(() => ({}));
      return r.ok ? { ok: true, id: String((j && j.messageId) || '') } : { ok: false, error: String((j && (j.message || j.code)) || ('http ' + r.status)).slice(0, 200) };
    }
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e).slice(0, 200) };
  }
  return { ok: false, error: 'no_email_service' };
}

async function prepareShiftReport(env, shift, base) {
  const cfg = await reportConfig(env);
  if (!cfg.enabled) return null;
  const rep = await buildShiftReport(env, shift, 'shift', cfg);
  const t = await reportToken(env.TOKEN_SECRET || 'change-me', rep.report_id);
  rep.link = String(base || '').replace(/\/+$/, '') + '/api/report?id=' + encodeURIComponent(rep.report_id) + '&t=' + t;
  rep.email_state = !cfg.emails.length ? 'no_recipients' : (cfg.mode === 'daily' ? 'held' : (cfg.service ? 'queued' : 'no_service'));
  await saveReport(env, rep);
  await notifyReport(env, rep, rep.link);
  rep.wantEmail = cfg.mode === 'close' && cfg.emails.length > 0 && !!cfg.service;
  rep.cfg = cfg;
  return rep;
}
async function emailReportNow(env, rep) {
  if (!rep || !rep.wantEmail) return null;
  const r = await sendReportEmail(env, rep, rep.cfg);
  try {
    await env.DB.prepare('UPDATE shift_reports SET email_state=?, email_to=?, email_sent_at=?, email_error=? WHERE report_id=?')
      .bind(r.ok ? 'sent' : 'failed', (rep.cfg.emails || []).join(','), r.ok ? new Date().toISOString() : null, r.ok ? '' : String(r.error || '').slice(0, 200), rep.report_id).run();
  } catch (e) {}
  return r;
}
async function retryPendingEmails(env) {
  const cfg = await reportConfig(env);
  if (!cfg.service || !cfg.emails.length) return 0;
  const dueDaily = cfg.mode === 'daily' && cairoNow().slice(11, 16) >= cfg.time;
  const rows = await qAll(env, "SELECT * FROM shift_reports WHERE email_state IN ('queued','failed','no_service','held') AND created_at >= ? ORDER BY created_at DESC LIMIT 8", new Date(Date.now() - 3 * 86400000).toISOString());
  if (!rows.length) return 0;
  let n = 0;
  for (const row of rows) {
    if (row.email_state === 'held' && !dueDaily) continue;
    const rep = pj(row.payload, null);
    if (!rep) continue;
    rep.cfg = cfg; rep.wantEmail = true;
    const r = await emailReportNow(env, rep);
    if (r && r.ok) n++;
  }
  return n;
}

let PW_TABLES_READY = false;
async function ensurePwTables(env) {
  if (PW_TABLES_READY) return true;
  try {
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS password_requests (request_id TEXT PRIMARY KEY, username TEXT, note TEXT, status TEXT DEFAULT \'pending\', created_at TEXT, ip TEXT, handled_by TEXT, handled_at TEXT)').run();
  } catch (e) {}
  PW_TABLES_READY = true;
  return true;
}
function tempPassword() {
  const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  const buf = new Uint8Array(8);
  crypto.getRandomValues(buf);
  for (let i = 0; i < 8; i++) out += abc[buf[i] % abc.length];
  return out;
}

let PURCHASE_TABLES_READY = false;
async function ensurePurchaseTables(env) {
  if (PURCHASE_TABLES_READY) return true;
  try {
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS suppliers (supplier_id TEXT PRIMARY KEY, name TEXT NOT NULL, phone TEXT, address TEXT, notes TEXT, balance REAL DEFAULT 0, created_at TEXT, updated_at TEXT)').run();
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS purchases (purchase_id TEXT PRIMARY KEY, supplier_id TEXT, supplier_invoice_no TEXT, invoice_date TEXT, branch_id INTEGER, user_id TEXT, subtotal REAL, discount REAL, total REAL, lines_json TEXT, on_credit INTEGER DEFAULT 0, created_at TEXT)').run();
    await env.DB.prepare('CREATE TABLE IF NOT EXISTS purchase_returns (return_id TEXT PRIMARY KEY, purchase_id TEXT, supplier_id TEXT, branch_id INTEGER, user_id TEXT, total REAL, lines_json TEXT, reason TEXT, created_at TEXT)').run();
    await env.DB.prepare('CREATE INDEX IF NOT EXISTS idx_purchases_date ON purchases(invoice_date)').run();
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS stocktakes (stocktake_id TEXT PRIMARY KEY, branch_id INTEGER, status TEXT DEFAULT 'draft', note TEXT, lines_json TEXT, user_id TEXT, created_at TEXT, approved_at TEXT)").run();
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS op_keys (key TEXT PRIMARY KEY, action TEXT, user_id TEXT, created_at TEXT)").run();
    await env.DB.prepare("CREATE TABLE IF NOT EXISTS narcotics (entry_id TEXT PRIMARY KEY, branch_id INTEGER, entry_date TEXT, item_code TEXT, batch_no TEXT, qty REAL, patient_name TEXT, patient_phone TEXT, doctor_name TEXT, rx_no TEXT, invoice_no TEXT, note TEXT, user_id TEXT, created_at TEXT)").run();
    try { await env.DB.prepare('ALTER TABLE stock ADD COLUMN cost_price REAL DEFAULT 0').run(); } catch (e) {}
  } catch (e) {}
  PURCHASE_TABLES_READY = true;
  return true;
}

/* تثبيت صف المخزون — يستخدمه الاستلام وفاتورة الشراء ومرتجع المورد (نفس قواعد الدمج) */
async function writeStock(db, user, st) {
        if (!st.item_code) return { status: 400, body: { error: 'محتاج كود الصنف' } };
        const br = user.role === 'manager' ? (st.branch_id || user.branch) : user.branch;
        const now = new Date().toISOString();
        const code = String(st.item_code);
        const batchIn = String(st.batch_no == null ? '' : st.batch_no).trim();
        const expIn = String(st.expiry_date == null ? '' : st.expiry_date).trim();
        let id = st.id ? String(st.id) : '';
        let cur = id ? await db.prepare('SELECT * FROM stock WHERE id = ?').bind(id).first() : null;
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
              if (!expIn) return { status: 400, body: { error: 'محتاج رقم التشغيلة (batch_no) أو تاريخ انتهاء للدفعة الجديدة' } };
              id = code + '__' + br + '__' + ('EXP-' + expIn.slice(0, 10));
            } else {
              return { status: 400, body: { error: 'الصنف ده ليه أكتر من تشغيلة — لازم تحدد رقم التشغيلة' } };
            }
          }
        }
        const beforeQty = cur ? Number(cur.qty) : null;
        let qty = cur ? Number(cur.qty) : 0;
        if (st.set_qty !== undefined && st.set_qty !== null && st.set_qty !== '') qty = Number(st.set_qty);
        else if (st.delta !== undefined && st.delta !== null && st.delta !== '') qty = qty + Number(st.delta);
        else if (st.qty !== undefined && st.qty !== null && st.qty !== '') qty = Number(st.qty);
        const shelf = st.shelf !== undefined ? st.shelf : (cur ? cur.shelf : '');
        const drawer = st.drawer !== undefined ? st.drawer : (cur ? cur.drawer : '');
        let expiry = st.expiry_date !== undefined ? st.expiry_date : (cur ? cur.expiry_date : '');
        if ((expiry === null || expiry === '' || expiry === undefined) && expIn) expiry = expIn;
        const batchOut = cur && cur.batch_no ? cur.batch_no : batchIn;
        const costIn = (st.cost_price === undefined || st.cost_price === null || st.cost_price === '') ? null : Number(st.cost_price);
        await db.prepare('INSERT INTO stock (id,item_code,branch_id,batch_no,qty,reserved,expiry_date,shelf,drawer,updated_at,cost_price) VALUES (?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET qty=excluded.qty, shelf=excluded.shelf, drawer=excluded.drawer, expiry_date=excluded.expiry_date, batch_no=excluded.batch_no, updated_at=excluded.updated_at, cost_price=CASE WHEN excluded.cost_price IS NULL THEN stock.cost_price ELSE excluded.cost_price END')
          .bind(id, code, br, batchOut, qty, cur ? cur.reserved : 0, expiry, shelf, drawer, now, costIn).run();
        return { status: 200, body: { ok: true, id: id, item_code: code, branch_id: br, batch_no: batchOut, qty: qty, before: beforeQty, merged: !!cur, shelf: shelf, drawer: drawer, cost_price: costIn === null ? (cur && cur.cost_price != null ? Number(cur.cost_price) : 0) : costIn } };
}

/* مفاتيح منع التكرار لعناصر الطابور الأوفلاين — مربوطة بالطلب نفسه */
const IDEM = new WeakMap();

/* أعمدة الضريبة والفاتورة الإلكترونية — تتضاف مرة واحدة ولو موجودة بتفشل بهدوء */
async function ensureTaxColumns(env) {
  const cols = [
    'ALTER TABLE items ADD COLUMN tax_rate REAL DEFAULT 0',
    'ALTER TABLE invoices ADD COLUMN tax REAL DEFAULT 0',
    'ALTER TABLE invoices ADD COLUMN tax_base REAL DEFAULT 0',
    'ALTER TABLE invoices ADD COLUMN uuid TEXT'
  ];
  for (const c of cols) { try { await env.DB.prepare(c).run(); } catch (e) {} }
}

/* ضريبة مستخرجة من سعر البيع (الأسعار في الصيدلية شاملة الضريبة):
   tax = net × rate/(100+rate) — الإجمالي اللي بيدفعه العميل ما بيتغيّرش */
function taxSplit(net, rate) {
  const r = Number(rate) || 0;
  if (r <= 0) return { base: net, tax: 0 };
  const tax = +(net * r / (100 + r)).toFixed(2);
  return { base: +(net - tax).toFixed(2), tax: tax };
}

async function handle(req, env, ctx) {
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

    /* صفحة تقرير الوردية — لينك موقّع يتفتح من الإيميل أو الإشعار من غير تسجيل دخول */
    if (path === '/api/report' && req.method === 'GET') {
      const rid = String(url.searchParams.get('id') || '');
      const tk = String(url.searchParams.get('t') || '');
      const htmlHeaders = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' };
      await ensureReportTables(env);
      const row = await env.DB.prepare('SELECT * FROM shift_reports WHERE report_id = ?').bind(rid).first();
      if (!row) return new Response('<!doctype html><html dir="rtl" lang="ar"><body style="font-family:Tahoma;padding:24px;">التقرير مش موجود.</body></html>', { status: 404, headers: htmlHeaders });
      let okLink = tk ? await reportTokenOk(secret, rid, tk) : false;
      if (!okLink) {
        const u0 = await verify((req.headers.get('authorization') || '').replace('Bearer ', ''), secret);
        okLink = !!(u0 && u0.role === 'manager');
      }
      if (!okLink) return json({ error: 'اللينك مش صالح أو انتهت صلاحيته' }, 401);
      const rep0 = pj(row.payload, {});
      if (String(url.searchParams.get('format') || '') === 'json') {
        return json({ report: rep0, email_state: row.email_state, email_to: row.email_to, email_sent_at: row.email_sent_at, email_error: row.email_error });
      }
      return new Response(renderReportHtml(rep0, { link: rep0.link || '' }), { status: 200, headers: htmlHeaders });
    }

    /* طلب استرجاع كلمة سر — من شاشة الدخول، من غير تسجيل دخول */
    if (path === '/api/password-request' && req.method === 'POST') {
      const ip = req.headers.get('cf-connecting-ip') || 'unknown';
      const b = await req.clone().json().catch(() => ({}));
      const uname = String(b.username || '').trim().toLowerCase();
      if (!uname) return json({ error: 'اكتب اسم المستخدم' }, 400);
      await ensurePwTables(env);
      const recent = await env.DB.prepare("SELECT COUNT(*) AS c FROM password_requests WHERE ip = ? AND created_at > ?")
        .bind(ip, new Date(Date.now() - 3600 * 1000).toISOString()).first();
      if (recent && Number(recent.c) >= 5) return json({ error: 'طلبات كتير من الشبكة دي — استنى شوية' }, 429);
      const id = 'PW-' + Date.now().toString(36).toUpperCase();
      await env.DB.prepare('INSERT INTO password_requests (request_id,username,note,status,created_at,ip) VALUES (?,?,?,?,?,?)')
        .bind(id, uname, String(b.note || '').slice(0, 200), 'pending', new Date().toISOString(), ip).run();
      await audit(env, null, 'password_request', uname, true, 0);
      return json({ ok: true, request_id: id });
    }

    const user = await verify((req.headers.get('authorization') || '').replace('Bearer ', ''), secret);
    if (!user) return json({ error: 'محتاج تسجيل دخول' }, 401);
    const sess = await env.DB.prepare('SELECT revoked FROM sessions WHERE jti = ?').bind(String(user.jti || '')).first();
    if (!sess || Number(sess.revoked) === 1) return json({ error: 'الجلسة انتهت — سجّل دخول تاني', session: 'revoked' }, 401);

    /* قائمة تقارير الورديات + إعدادات التقرير (مدير فقط) */
    if (path === '/api/reports' && req.method === 'GET') {
      if (user.role !== 'manager') return json({ error: 'التقارير للمدير فقط' }, 403);
      await ensureReportTables(env);
      const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') || 15)));
      const rows = await qAll(env, 'SELECT report_id, shift_id, branch_id, kind, opened_at, closed_at, created_at, email_state, email_to, email_error, email_sent_at, payload FROM shift_reports ORDER BY created_at DESC LIMIT ' + limit);
      const out = rows.map((r) => {
        const p = pj(r.payload, {});
        const c = p.combined || {};
        return { report_id: r.report_id, shift_id: r.shift_id, branch_id: r.branch_id, opened_at: r.opened_at, closed_at: r.closed_at,
          sales: num(c.sales), profit: num(c.profit), invoices: num(c.invoices), link: p.link || '',
          email_state: r.email_state || '', email_to: r.email_to || '', email_error: r.email_error || '', email_sent_at: r.email_sent_at || '' };
      });
      return json({ count: out.length, reports: out });
    }
    /* إعدادات المنشأة للفاتورة الإلكترونية */
    if (path === '/api/entity' && (req.method === 'GET' || req.method === 'POST')) {
      if (user.role !== 'manager') return json({ error: 'إعدادات المنشأة للمدير فقط' }, 403);
      await ensureTaxColumns(env);
      const KEYS = ['entity_name', 'entity_tax_no', 'entity_cr', 'entity_address', 'entity_phone'];
      if (req.method === 'POST') {
        let b = {}; try { b = await req.json(); } catch (e) { b = {}; }
        for (const k of KEYS) {
          if (b[k] === undefined) continue;
          await env.DB.prepare('INSERT INTO meta (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').bind(k, String(b[k] == null ? '' : b[k])).run();
        }
        await audit(env, user, 'entity.write', 'تحديث بيانات المنشأة', true, 0);
      }
      const rows = (await env.DB.prepare('SELECT k, v FROM meta').all()).results || [];
      const M2 = {}; rows.forEach((r) => { M2[r.k] = r.v; });
      const out = {};
      KEYS.forEach((k) => { out[k] = M2[k] || ''; });
      return json({ ok: true, entity: out });
    }

    /* تقرير ضريبة القيمة المضافة — مدير فقط */
    if (path === '/api/tax-report' && req.method === 'GET') {
      if (user.role !== 'manager') return json({ error: 'تقرير الضريبة للمدير فقط' }, 403);
      await ensureTaxColumns(env);
      const from = String(url.searchParams.get('from') || '');
      const to = String(url.searchParams.get('to') || '');
      const brSel = Number(url.searchParams.get('branch_id') || 0);
      const okDate = (x) => /^\d{4}-\d{2}-\d{2}$/.test(x);
      let sql = 'SELECT invoice_no, branch_id, created_at, subtotal, discount, total, tax, tax_base, lines_json FROM invoices WHERE 1=1';
      const args = [];
      if (okDate(from)) { sql += ' AND date(created_at) >= date(?)'; args.push(from); }
      if (okDate(to)) { sql += ' AND date(created_at) <= date(?)'; args.push(to); }
      if (brSel === 1 || brSel === 2) { sql += ' AND branch_id = ?'; args.push(brSel); }
      const invs = (await env.DB.prepare(sql).bind(...args).all()).results || [];
      let sales = 0, base = 0, tax = 0, byRate = {};
      for (const r of invs) {
        sales += Number(r.total || 0);
        base += Number(r.tax_base || 0);
        tax += Number(r.tax || 0);
        let lines = [];
        try { lines = JSON.parse(r.lines_json || '[]'); } catch (e) { lines = []; }
        for (const l of lines) {
          const rt = Number(l.tax_rate || 0);
          if (!byRate[rt]) byRate[rt] = { rate: rt, base: 0, tax: 0, invoices: 0 };
          byRate[rt].base += Number(l.tax_base || 0);
          byRate[rt].tax += Number(l.tax || 0);
        }
        Object.keys(byRate).forEach((k) => { byRate[k].invoices = invs.length; });
      }
      let purTotal = 0, purTax = 0, purCount = 0;
      try {
        let psql = 'SELECT total, lines_json, invoice_date FROM purchases WHERE 1=1';
        const pargs = [];
        if (okDate(from)) { psql += ' AND date(invoice_date) >= date(?)'; pargs.push(from); }
        if (okDate(to)) { psql += ' AND date(invoice_date) <= date(?)'; pargs.push(to); }
        if (brSel === 1 || brSel === 2) { psql += ' AND branch_id = ?'; pargs.push(brSel); }
        const prs = (await env.DB.prepare(psql).bind(...pargs).all()).results || [];
        purCount = prs.length;
        for (const p of prs) {
          purTotal += Number(p.total || 0);
          let pl = [];
          try { pl = JSON.parse(p.lines_json || '[]'); } catch (e) { pl = []; }
          for (const l of pl) {
            const rt = Number(l.tax_rate || 0);
            if (rt > 0) purTax += Number((Number(l.qty || 0) * Number(l.cost || l.price || 0) * rt / (100 + rt)).toFixed(2));
          }
        }
      } catch (e) {}
      await audit(env, user, 'tax_report', 'من ' + (from || 'البداية') + ' إلى ' + (to || 'النهارده'), true, brSel || 0);
      return json({
        from: from, to: to, branch_id: brSel, invoices: invs.length,
        sales_total: +sales.toFixed(2), tax_base: +base.toFixed(2), tax_due: +tax.toFixed(2),
        by_rate: Object.keys(byRate).map((k) => ({ rate: Number(k), base: +byRate[k].base.toFixed(2), tax: +byRate[k].tax.toFixed(2) })),
        purchases: { count: purCount, total: +purTotal.toFixed(2), tax: +purTax.toFixed(2) }
      });
    }

    /* تصدير الفاتورة الإلكترونية — JSON أو CSV، مدير فقط، من غير أي إرسال لمنظومة الضرايب */
    if (path === '/api/einvoice/export' && req.method === 'GET') {
      if (user.role !== 'manager') return json({ error: 'تصدير الفاتورة الإلكترونية للمدير فقط' }, 403);
      await ensureTaxColumns(env);
      const from = String(url.searchParams.get('from') || '');
      const to = String(url.searchParams.get('to') || '');
      const brSel = Number(url.searchParams.get('branch_id') || 0);
      const fmt = String(url.searchParams.get('format') || 'json').toLowerCase();
      const okDate = (x) => /^\d{4}-\d{2}-\d{2}$/.test(x);
      const metaRows = (await env.DB.prepare('SELECT k, v FROM meta').all()).results || [];
      const M3 = {}; metaRows.forEach((r) => { M3[r.k] = r.v; });
      const seller = {
        name: M3['entity_name'] || 'صيدليات د. هاني مشعل',
        tax_registration: M3['entity_tax_no'] || '',
        commercial_registration: M3['entity_cr'] || '',
        address: M3['entity_address'] || ''
      };
      let sql = 'SELECT * FROM invoices WHERE 1=1';
      const args = [];
      if (okDate(from)) { sql += ' AND date(created_at) >= date(?)'; args.push(from); }
      if (okDate(to)) { sql += ' AND date(created_at) <= date(?)'; args.push(to); }
      if (brSel === 1 || brSel === 2) { sql += ' AND branch_id = ?'; args.push(brSel); }
      sql += ' ORDER BY created_at';
      const invs = (await env.DB.prepare(sql).bind(...args).all()).results || [];
      const docs = invs.map((r) => {
        let lines = [];
        try { lines = JSON.parse(r.lines_json || '[]'); } catch (e) { lines = []; }
        return {
          uuid: r.uuid || '',
          invoice_number: r.invoice_no,
          issued_at: r.created_at,
          branch_id: Number(r.branch_id || 0),
          seller: seller,
          buyer: { name: r.customer_name || '', phone: r.phone || '', id: r.customer_id || '' },
          currency: 'EGP',
          lines: lines.map((l) => ({
            item_code: l.item_code, description: l.name_ar || l.item_code, quantity: Number(l.qty || 0),
            unit_price: Number(l.price != null ? l.price : (l.sell_price != null ? l.sell_price : 0)),
            discount: Number(l.discount || 0), tax_rate: Number(l.tax_rate || 0),
            tax_base: Number(l.tax_base || 0), tax_amount: Number(l.tax || 0)
          })),
          totals: {
            subtotal: Number(r.subtotal || 0), discount: Number(r.discount || 0),
            tax_base: Number(r.tax_base || 0), tax: Number(r.tax || 0), total: Number(r.total || 0)
          },
          payment_method: r.payment_method || 'cash'
        };
      });
      await audit(env, user, 'einvoice_export', fmt + ' — ' + docs.length + ' فاتورة', true, brSel || 0);
      if (fmt === 'csv') {
        const head = ['uuid', 'invoice_number', 'issued_at', 'branch_id', 'seller_name', 'seller_tax_no', 'seller_cr', 'buyer_name', 'buyer_phone', 'currency', 'item_code', 'description', 'quantity', 'unit_price', 'discount', 'tax_rate', 'tax_base', 'tax_amount', 'subtotal', 'invoice_tax', 'total', 'payment_method'];
        const rowsOut = [head];
        docs.forEach((d) => {
          const L = d.lines.length ? d.lines : [{}];
          L.forEach((l) => {
            rowsOut.push([d.uuid, d.invoice_number, d.issued_at, d.branch_id, d.seller.name, d.seller.tax_registration, d.seller.commercial_registration, d.buyer.name, d.buyer.phone, d.currency,
              l.item_code || '', l.description || '', l.quantity || 0, l.unit_price || 0, l.discount || 0, l.tax_rate || 0, l.tax_base || 0, l.tax_amount || 0,
              d.totals.subtotal, d.totals.tax, d.totals.total, d.payment_method]);
          });
        });
        const csv = '\ufeff' + rowsOut.map((r) => r.map((c) => { const s2 = String(c == null ? '' : c); return /[",\n]/.test(s2) ? '"' + s2.replace(/"/g, '""') + '"' : s2; }).join(',')).join('\r\n');
        return new Response(csv, { status: 200, headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="einvoices-' + (from || 'all') + '_' + (to || 'now') + '.csv"' } });
      }
      return json({ ok: true, count: docs.length, from: from, to: to, branch_id: brSel, documents: docs });
    }

    /* دفتر المخدرات — تقرير للمدير فقط، بفلترة فترة وفرع */
    if (path === '/api/narcotics' && req.method === 'GET') {
      if (user.role !== 'manager') {
        await audit(env, user, 'narcotics.read', 'مرفوض', false, user.branch);
        return json({ error: 'تقرير المخدرات للمدير فقط' }, 403);
      }
      const from = String(url.searchParams.get('from') || '');
      const to = String(url.searchParams.get('to') || '');
      const brSel = Number(url.searchParams.get('branch_id') || 0);
      let sql = 'SELECT n.*, i.name_ar FROM narcotics n LEFT JOIN items i ON i.item_code = n.item_code WHERE 1=1';
      const args = [];
      if (/^\d{4}-\d{2}-\d{2}$/.test(from)) { sql += ' AND date(n.entry_date) >= date(?)'; args.push(from); }
      if (/^\d{4}-\d{2}-\d{2}$/.test(to)) { sql += ' AND date(n.entry_date) <= date(?)'; args.push(to); }
      if (brSel === 1 || brSel === 2) { sql += ' AND n.branch_id = ?'; args.push(brSel); }
      sql += ' ORDER BY n.entry_date, n.created_at';
      let rows = [];
      try { rows = (await env.DB.prepare(sql).bind(...args).all()).results || []; } catch (e) { rows = []; }
      const staffName = {};
      try { ((await env.DB.prepare('SELECT user_id,name FROM staff').all()).results || []).forEach((x) => { staffName[x.user_id] = x.name; }); } catch (e) {}
      const entries = rows.map((r) => ({
        entry_id: r.entry_id, entry_date: String(r.entry_date || '').slice(0, 10), invoice_no: r.invoice_no || '',
        item_code: r.item_code, item_name: r.name_ar || r.item_code, batch_no: r.batch_no || '', qty: Number(r.qty || 0),
        patient_name: r.patient_name || '', patient_phone: r.patient_phone || '', doctor_name: r.doctor_name || '',
        rx_no: r.rx_no || '', branch_id: Number(r.branch_id || 0), user_id: r.user_id || '', cashier: staffName[r.user_id] || r.user_id || ''
      }));
      const totalQty = entries.reduce((a, e) => a + Number(e.qty || 0), 0);
      await audit(env, user, 'narcotics.read', 'من ' + (from || 'البداية') + ' إلى ' + (to || 'النهارده') + ' فرع ' + (brSel || 'الكل') + ' — ' + entries.length + ' سطر', true, brSel || 0);
      return json({ entries, count: entries.length, total_qty: +totalQty.toFixed(3), from, to, branch_id: brSel });
    }

    if (path === '/api/report-config' && req.method === 'GET') {
      if (user.role !== 'manager') return json({ error: 'للمدير فقط' }, 403);
      const cfg = await reportConfig(env);
      return json({ config: { emails: cfg.emails, enabled: cfg.enabled, mode: cfg.mode, time: cfg.time }, service: cfg.service, from: cfg.from });
    }

    /* طلبات استرجاع كلمة السر — للمدير */
    if (path === '/api/password-requests' && req.method === 'GET') {
      if (user.role !== 'manager') return json({ error: 'للمدير فقط' }, 403);
      await ensurePwTables(env);
      const rows = ((await env.DB.prepare("SELECT * FROM password_requests WHERE status = 'pending' ORDER BY created_at DESC LIMIT 50").all()) || {}).results || [];
      return json({ count: rows.length, requests: rows });
    }
    if (path === '/api/password-reset' && req.method === 'POST') {
      if (user.role !== 'manager') return json({ error: 'للمدير فقط' }, 403);
      await ensurePwTables(env);
      const b = await req.clone().json().catch(() => ({}));
      const rid = String(b.request_id || '');
      let uname = String(b.username || '').trim().toLowerCase();
      let row = null;
      if (rid) {
        row = await env.DB.prepare('SELECT * FROM password_requests WHERE request_id = ?').bind(rid).first();
        if (!row) return json({ error: 'الطلب مش موجود' }, 404);
        uname = String(row.username || '').toLowerCase();
      }
      if (!uname) return json({ error: 'محتاج اسم المستخدم أو رقم الطلب' }, 400);
      const staff = await env.DB.prepare('SELECT * FROM staff WHERE username = ? AND active = 1').bind(uname).first();
      if (!staff) return json({ error: 'مفيش حساب بالاسم ده' }, 404);
      const tmp = tempPassword();
      const h = await hashPass(tmp);
      await env.DB.prepare('UPDATE staff SET pass_hash = ?, failed_count = 0, locked_until = NULL WHERE user_id = ?').bind(h.salt + ':' + h.hash, staff.user_id).run();
      await env.DB.prepare('UPDATE sessions SET revoked = 1 WHERE user_id = ?').bind(staff.user_id).run();
      if (row) {
        await env.DB.prepare("UPDATE password_requests SET status = 'done', handled_by = ?, handled_at = ? WHERE request_id = ?")
          .bind(user.sub, new Date().toISOString(), row.request_id).run();
      }
      await audit(env, user, 'password_reset', uname, true, staff.branch_id || 0);
      return json({ ok: true, username: uname, name: staff.name, temp_password: tmp, branch_id: staff.branch_id });
    }

    /* تسجيل الخروج — يلغي التوكن الحالي */
    if (path === '/api/logout' && req.method === 'POST') {
      await env.DB.prepare('UPDATE sessions SET revoked = 1 WHERE jti = ?').bind(String(user.jti)).run();
      await audit(env, user, 'logout', '', true, user.branch);
      return json({ ok: true });
    }

    /* تبديل الفرع من غير خروج — توكن جديد لنفس الحساب على الفرع التاني */
    if (path === '/api/switch-branch' && req.method === 'POST') {
      let sb = {};
      try { sb = await req.json(); } catch (e) { sb = {}; }
      const to = Number(sb.branch_id);
      const from = Number(user.branch) || 0;
      if (to !== 1 && to !== 2) return json({ error: 'الفرع غير معروف' }, 400);
      if (to === from) return json({ ok: true, same: true, branch_id: to, branch_name: (BRANCH_NAMES[to] || ('فرع ' + to)) });
      const openShift = await env.DB.prepare("SELECT shift_id FROM shifts WHERE branch_id = ? AND (closed_at IS NULL OR closed_at = '') ORDER BY opened_at DESC LIMIT 1").bind(from).first();
      if (openShift) return json({ error: 'في وردية مفتوحة على الفرع الحالي — اقفلها الأول وبعدين بدّل الفرع', need_close: true, shift_id: openShift.shift_id }, 409);
      const nMs = Date.now();
      const jti = 'J-' + nMs.toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2, 10);
      const exp = nMs + 12 * 3600 * 1000;
      const token = await sign({ sub: user.sub, name: user.name, role: user.role, branch: to, jti, exp }, secret);
      await env.DB.prepare('INSERT INTO sessions (jti,user_id,created_at,expires_at,revoked) VALUES (?,?,?,?,0)')
        .bind(jti, user.sub, new Date(nMs).toISOString(), new Date(exp).toISOString()).run();
      if (user.jti) await env.DB.prepare('UPDATE sessions SET revoked = 1 WHERE jti = ?').bind(String(user.jti)).run();
      await audit(env, user, 'switch_branch', 'من فرع ' + from + ' إلى فرع ' + to, true, to);
      return json({ ok: true, token, branch_id: to, branch_name: (BRANCH_NAMES[to] || ('فرع ' + to)), user: { id: user.sub, name: user.name, role: user.role, branch_id: to }, expires_at: new Date(exp).toISOString() });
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
      if (['manager', 'storekeeper', 'accountant'].indexOf(user.role) >= 0) {
        await ensurePurchaseTables(env);
        data.suppliers = await q('SELECT * FROM suppliers ORDER BY name');
        data.purchases = branch ? await q('SELECT * FROM purchases WHERE branch_id = ? ORDER BY created_at DESC LIMIT 500', branch)
                                : await q('SELECT * FROM purchases ORDER BY created_at DESC LIMIT 500');
        data.purchase_returns = branch ? await q('SELECT * FROM purchase_returns WHERE branch_id = ? ORDER BY created_at DESC LIMIT 200', branch)
                                       : await q('SELECT * FROM purchase_returns ORDER BY created_at DESC LIMIT 200');
        data.stocktakes = branch ? await q('SELECT * FROM stocktakes WHERE branch_id = ? ORDER BY created_at DESC LIMIT 30', branch)
                                  : await q('SELECT * FROM stocktakes ORDER BY created_at DESC LIMIT 30');
        data.narcotics = branch ? await q('SELECT * FROM narcotics WHERE branch_id = ? ORDER BY created_at DESC LIMIT 500', branch)
                                : await q('SELECT * FROM narcotics ORDER BY created_at DESC LIMIT 500');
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

      /* مفتاح منع التكرار: نفس عنصر الطابور ما يتنفذش مرتين مهما كان رقم الفاتورة جديد.
         بنحجز المفتاح قبل التنفيذ، وبنثبّته لو نجح، وبنشيله لو السيرفر رجّع خطأ. */
      const idem = String(body.idem || '').trim().slice(0, 80);
      if (idem) {
        try { await db.prepare("CREATE TABLE IF NOT EXISTS op_keys (key TEXT PRIMARY KEY, action TEXT, user_id TEXT, created_at TEXT)").run(); } catch (e) {}
        const seen = await db.prepare('SELECT key FROM op_keys WHERE key = ?').bind(idem).first();
        if (seen) return json({ ok: true, duplicate: true, idem: idem });
        await db.prepare('INSERT OR IGNORE INTO op_keys (key,action,user_id,created_at) VALUES (?,?,?,?)')
          .bind(idem, action, user.sub, new Date().toISOString()).run();
        IDEM.set(req, idem);
      }

      if (action === 'invoices.write') {
        const i = body.invoice;
        /* صيغة موحّدة: F- + ٦ أرقام (أرقام الأوفلاين F-9xxxxxxx تفضل زي ما هي) */
        const rawNo = String(i.invoice_no || '').trim().toUpperCase();
        const mNo = /^F-(\d+)$/.exec(rawNo);
        if (mNo && mNo[1].length <= 6) i.invoice_no = 'F-' + mNo[1].padStart(6, '0');
        else i.invoice_no = rawNo;
        /* الفاتورة بتتسجل باسم صاحب الجلسة الحالية — مش باسم محفوظ في الطابور */
        i.user_id = user.sub;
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
        /* منع نفس البيع برقم جديد: نفس الفرع + نفس الأصناف والكميات والأسعار + نفس الوقت ±٦٠ ثانية */
        const lineKey = (arr) => (Array.isArray(arr) ? arr : []).map((l) => [
          String(l && l.item_code || ''),
          Number(l && l.qty || 0),
          Number(l && (l.price != null ? l.price : (l.sell_price != null ? l.sell_price : (l.unit_price || 0)))) || 0
        ].join(':')).sort().join('|');
        const myKey = lineKey(i.lines);
        if (myKey) {
          const tNew = Date.parse(i.created_at || '') || Date.now();
          const winFrom = new Date(tNew - 60000).toISOString();
          const winTo = new Date(tNew + 60000).toISOString();
          const near = await db.prepare('SELECT invoice_no, created_at, lines_json FROM invoices WHERE branch_id = ? AND invoice_no <> ? AND created_at >= ? AND created_at <= ?')
            .bind(br, String(i.invoice_no), winFrom, winTo).all();
          for (const c of (near.results || [])) {
            let cl = [];
            try { cl = JSON.parse(c.lines_json || '[]'); } catch (e) { cl = []; }
            if (lineKey(cl) === myKey) {
              await audit(env, user, action, 'مرفوض: نفس البيع مسجل بالفعل في ' + c.invoice_no, false, br);
              return json({ error: 'الفاتورة دي مسجلة قبل كده (نفس البيع) — مش هتتكرر', duplicate_sale: true, invoice_no: c.invoice_no }, 409);
            }
          }
        }

        /* حماية من الدهس: ممنوع استبدال فاتورة موجودة بمحتوى مختلف */
        const existing = await db.prepare('SELECT invoice_no, total, lines_json FROM invoices WHERE invoice_no = ?').bind(String(i.invoice_no)).first();
        if (existing && body.allow_overwrite !== true && (Number(existing.total) !== Number(i.total) || String(existing.lines_json || '') !== JSON.stringify(i.lines || []))) {
          await audit(env, user, action, 'مرفوض: رقم الفاتورة ' + i.invoice_no + ' مستخدم بالفعل', false, br);
          /* نقترح أول رقم فاضي فعلًا: أكبر من العدّاد وأكبر من أي رقم مستخدم */
          const curSeq = await db.prepare("SELECT v FROM meta WHERE k = 'next_inv_seq'").first();
          const maxRow = await db.prepare("SELECT MAX(CAST(substr(invoice_no, 3) AS INTEGER)) AS m FROM invoices WHERE invoice_no LIKE 'F-%'").first();
          const suggested = Math.max(Number(curSeq ? curSeq.v : 0) || 0, Number(maxRow ? maxRow.m : 0) || 0) + 1;
          return json({ error: 'رقم الفاتورة ' + i.invoice_no + ' مستخدم بالفعل — اتطلب رقم جديد من السيرفر', exists: true, invoice_no: i.invoice_no, next_inv_seq: suggested }, 409);
        }
        /* الضريبة: مستخرجة من السعر (شامل) — الإجمالي اللي بيدفعه العميل زي ما هو */
        await ensureTaxColumns(env);
        const rateMap = {};
        try { ((await db.prepare('SELECT item_code, tax_rate FROM items').all()).results || []).forEach((r) => { rateMap[r.item_code] = Number(r.tax_rate || 0); }); } catch (e) {}
        let taxBase = 0, taxDue = 0;
        for (const l of (i.lines || [])) {
          const unitPrice = Number(l.price != null ? l.price : (l.sell_price != null ? l.sell_price : (l.unit_price != null ? l.unit_price : 0))) || 0;
          const lineNet = +(Number(l.qty || 0) * unitPrice - Number(l.discount || 0)).toFixed(2);
          const rate = (l.tax_rate != null && [0, 5, 14].indexOf(Number(l.tax_rate)) >= 0) ? Number(l.tax_rate) : (rateMap[l.item_code] || 0);
          const sp = taxSplit(lineNet, rate);
          l.tax_rate = rate; l.tax = sp.tax; l.tax_base = sp.base;
          taxBase += sp.base; taxDue += sp.tax;
        }
        const invUuid = i.uuid || (crypto.randomUUID ? crypto.randomUUID() : ('U-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10)));
        await db.prepare('INSERT OR REPLACE INTO invoices (invoice_no,branch_id,user_id,created_at,subtotal,discount,total,payment_method,delivery,customer_id,lines_json,pending_number,customer_name,phone,tax,tax_base,uuid) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
          .bind(i.invoice_no, i.branch_id, i.user_id || user.sub, i.created_at, i.subtotal, i.discount, i.total, i.payment_method || 'cash', i.delivery || 'لا', String(i.customer_id || ''), JSON.stringify(i.lines || []), i.pending_number ? 1 : 0, i.customer_name || '', i.phone || '', +taxDue.toFixed(2), +taxBase.toFixed(2), invUuid).run();
        for (const l of (i.lines || [])) {
          await db.prepare('UPDATE stock SET qty = qty - ? WHERE item_code = ? AND branch_id = ? AND batch_no = (SELECT batch_no FROM stock WHERE item_code = ? AND branch_id = ? ORDER BY expiry_date LIMIT 1)')
            .bind(l.qty, l.item_code, i.branch_id, l.item_code, i.branch_id).run();
        }
        /* السيرفر بيقدّم عدّاد الفواتير بنفسه عشان مفيش رقم يتكرر */
        const mm = /^F-(\d+)$/.exec(String(i.invoice_no || ''));
        let nextSeq = null;
        /* أرقام الأوفلاين (F-9…) نطاق محجوز — ممنوع تقفّز عدّاد السيرفر */
        const isOfflineNo = /^F-9\d{7}$/.test(String(i.invoice_no || ''));
        if (mm && !isOfflineNo) {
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
        await ensureTaxColumns(env);
        const rate = [0, 5, 14].indexOf(Number(it.tax_rate)) >= 0 ? Number(it.tax_rate) : 0;
        await db.prepare('INSERT INTO items (item_code,barcode,name_ar,name_en,active_ing,form,strength,pack_size,cat,unit,cost_price,sell_price,min_stock,strips_per_box,strip_price,requires_rx,controlled,hidden,updated_at,tax_rate) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(item_code) DO UPDATE SET barcode=excluded.barcode,name_ar=excluded.name_ar,sell_price=excluded.sell_price,cost_price=excluded.cost_price,hidden=excluded.hidden,updated_at=excluded.updated_at,tax_rate=excluded.tax_rate')
          .bind(it.item_code, it.barcode || '', it.name_ar, it.name_en || '', it.active_ing || '', it.form || '', it.strength || '', it.pack_size || '', it.cat || 'أدوية', it.unit || 'علبة', it.cost_price || 0, it.sell_price || 0, it.min_stock || 0, it.strips_per_box || 0, it.strip_price || 0, it.requires_rx || 'لا', it.controlled || 'لا', it.hidden ? 1 : 0, new Date().toISOString(), rate).run();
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
        const r = body.ret || {};
        r.branch_id = user.role === 'manager' ? r.branch_id : user.branch;   // فرع المستخدم لغير المدير
        if (!r.invoice_no) return json({ error: 'محتاج رقم الفاتورة' }, 400);
        if (!Array.isArray(r.lines) || !r.lines.length) return json({ error: 'مفيش أصناف في المرتجع' }, 400);
        const dup = await db.prepare('SELECT return_no FROM returns WHERE return_no = ?').bind(r.return_no).first();
        if (dup) return json({ ok: true, duplicate: true, return_no: r.return_no });   // idempotent: مابيرجعش الرصيد مرتين
        const inv = await db.prepare('SELECT * FROM invoices WHERE invoice_no = ?').bind(String(r.invoice_no)).first();
        if (!inv) return json({ error: 'الفاتورة مش موجودة' }, 404);
        if (user.role !== 'manager' && Number(inv.branch_id) !== Number(user.branch)) return json({ error: 'الفاتورة دي مش على فرعك' }, 403);
        let sold = [];
        try { sold = JSON.parse(inv.lines_json || '[]'); } catch (e) { sold = []; }
        if (!Array.isArray(sold)) sold = [];
        const prevRows = ((await db.prepare('SELECT lines_json FROM returns WHERE invoice_no = ?').bind(String(r.invoice_no)).all()) || {}).results || [];
        const already = {};
        prevRows.forEach(function (pr) {
          try { (JSON.parse(pr.lines_json || '[]') || []).forEach(function (l) { already[String(l.item_code)] = (already[String(l.item_code)] || 0) + Number(l.qty || 0); }); } catch (e) {}
        });
        /* الحد الأقصى: الكمية اللي اتباعت في الفاتورة ناقص اللي اترجع قبل كده */
        for (const l of r.lines) {
          const q = Number(l.qty);
          if (!(q > 0)) return json({ error: 'كمية المرتجع لازم تكون أكبر من صفر' }, 400);
          const line = sold.filter(function (x) { return String(x.item_code) === String(l.item_code); })[0];
          const max = line ? Number(line.qty || 0) : 0;
          const used = already[String(l.item_code)] || 0;
          if (q > max - used + 1e-9) {
            return json({ error: 'الكمية أكبر من المتبقي في الفاتورة (' + Math.max(0, max - used) + ')', item_code: l.item_code, max: Math.max(0, max - used) }, 400);
          }
        }
        await db.prepare('INSERT INTO returns (return_no,invoice_no,branch_id,lines_json,total,reason,created_by,created_at) VALUES (?,?,?,?,?,?,?,?)')
          .bind(r.return_no, r.invoice_no, r.branch_id, JSON.stringify(r.lines || []), r.total, r.reason || '', user.sub, new Date().toISOString()).run();
        /* الرصيد بيرجع لنفس التشغيلة اللي هتتباع بعد كده (الأقرب انتهاءً) — مش لكل الصفوف */
        for (const l of (r.lines || [])) {
          const row = await db.prepare("SELECT * FROM stock WHERE item_code = ? AND branch_id = ? ORDER BY (expiry_date IS NULL OR expiry_date = ''), expiry_date LIMIT 1")
            .bind(String(l.item_code), r.branch_id).first();
          if (row) {
            await db.prepare('UPDATE stock SET qty = COALESCE(qty,0) + ? WHERE id = ?').bind(Number(l.qty), row.id).run();
          } else {
            await db.prepare('INSERT INTO stock (id,item_code,branch_id,batch_no,qty,reserved,expiry_date) VALUES (?,?,?,?,?,0,?)')
              .bind(String(l.item_code) + '__' + r.branch_id + '__RET', String(l.item_code), r.branch_id, 'RET', Number(l.qty), '').run();
          }
        }
        await audit(env, user, 'returns.write', r.return_no + ' ' + r.invoice_no, true, r.branch_id);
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
      if (action === 'suppliers.write') {
        await ensurePurchaseTables(env);
        const sp = body.supplier || {};
        const name = String(sp.name || '').trim();
        if (!name) return json({ error: 'اسم المورد مطلوب' }, 400);
        const sid = String(sp.supplier_id || ('S-' + Date.now().toString(36).toUpperCase()));
        const cur = await db.prepare('SELECT * FROM suppliers WHERE supplier_id = ?').bind(sid).first();
        const now2 = new Date().toISOString();
        await db.prepare('INSERT INTO suppliers (supplier_id,name,phone,address,notes,balance,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(supplier_id) DO UPDATE SET name=excluded.name, phone=excluded.phone, address=excluded.address, notes=excluded.notes, balance=excluded.balance, updated_at=excluded.updated_at')
          .bind(sid, name, String(sp.phone || ''), String(sp.address || ''), String(sp.notes || ''), Number(sp.balance || 0), cur ? cur.created_at : now2, now2).run();
        await audit(env, user, 'suppliers.write', name, true, user.branch);
        return json({ ok: true, supplier_id: sid });
      }

      if (action === 'narcotics.write') {
        /* سطر الدفتر لازم يبقى مربوط بفاتورة مسجلة فعلًا على نفس الفرع */
        const nxInvs = {};
        for (const e0 of ((body.narcotic && body.narcotic.entries) || [])) {
          const no = String(e0 && e0.invoice_no || '').trim();
          if (!no) return json({ error: 'سطر دفتر المخدرات لازم رقم فاتورة' }, 400);
          if (nxInvs[no] === undefined) {
            const hit = await db.prepare('SELECT invoice_no FROM invoices WHERE invoice_no = ?').bind(no).first();
            nxInvs[no] = !!hit;
          }
          if (!nxInvs[no]) return json({ error: 'الفاتورة ' + no + ' مش مسجلة — الدفتر ما يتكتبش قبل الفاتورة', invoice_no: no }, 409);
        }
        await ensurePurchaseTables(env);
        const n = body.narcotic || {};
        const entries = Array.isArray(n.entries) ? n.entries : [n];
        const br = user.role === 'manager' ? (n.branch_id || user.branch) : user.branch;
        if (!entries.length) return json({ error: 'مفيش سطور' }, 400);
        for (const e of entries) {
          if (!e.item_code) return json({ error: 'سطر من غير صنف' }, 400);
          if (!(Number(e.qty) > 0)) return json({ error: 'الكمية لازم تكون أكبر من صفر' }, 400);
          if (!String(e.patient_name || '').trim()) return json({ error: 'اسم المريض إلزامي في دفتر المخدرات' }, 400);
          if (!String(e.doctor_name || '').trim()) return json({ error: 'اسم الطبيب إلزامي في دفتر المخدرات' }, 400);
        }
        const stamp = new Date().toISOString();
        let first = '';
        for (const e of entries) {
          const id = String(e.entry_id || ('NX-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2, 6).toUpperCase()));
          if (!first) first = id;
          const dup = await db.prepare('SELECT entry_id FROM narcotics WHERE entry_id = ?').bind(id).first();
          if (dup) continue;
          await db.prepare('INSERT INTO narcotics (entry_id,branch_id,entry_date,item_code,batch_no,qty,patient_name,patient_phone,doctor_name,rx_no,invoice_no,note,user_id,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
            .bind(id, br, String(e.entry_date || stamp.slice(0, 10)), String(e.item_code), String(e.batch_no || ''), Number(e.qty),
              String(e.patient_name || ''), String(e.patient_phone || ''), String(e.doctor_name || ''), String(e.rx_no || ''),
              String(e.invoice_no || ''), String(e.note || ''), user.sub, stamp).run();
        }
        await audit(env, user, 'narcotics.write', first + ' x' + entries.length, true, br);
        return json({ ok: true, entry_id: first, count: entries.length });
      }

      if (action === 'stocktakes.write') {
        await ensurePurchaseTables(env);
        if (user.role !== 'manager') return json({ error: 'الجرد للمدير فقط' }, 403);
        const t = body.stocktake || {};
        const br = Number(t.branch_id || user.branch) || 1;
        const lines = Array.isArray(t.lines) ? t.lines : [];
        const sid = String(t.stocktake_id || ('ST-' + Date.now().toString(36).toUpperCase()));
        const approve = t.status === 'approved';
        const dup = await db.prepare('SELECT * FROM stocktakes WHERE stocktake_id = ?').bind(sid).first();
        if (dup && String(dup.status) === 'approved') return json({ ok: true, stocktake_id: sid, duplicate: true });
        const now = new Date().toISOString();
        let adjusted = 0, diffValue = 0;
        if (approve) {
          for (const l of lines) {
            if (!l || !l.id) continue;
            if (l.counted_qty === undefined || l.counted_qty === null || l.counted_qty === '') continue;
            const row = await db.prepare('SELECT * FROM stock WHERE id = ? AND branch_id = ?').bind(String(l.id), br).first();
            if (!row) continue;
            const counted = Number(l.counted_qty);
            const before = Number(row.qty || 0);
            if (!isFinite(counted) || counted < 0) return json({ error: 'رصيد جرد غير صحيح للصنف ' + String(l.item_code || '') }, 400);
            if (counted !== before) {
              await db.prepare('UPDATE stock SET qty = ?, updated_at = ? WHERE id = ?').bind(counted, now, String(l.id)).run();
              adjusted++;
              /* تكلفة التشغيلة → سعر شراء الصنف → سعر البيع (تقديري) — عشان القيمة ما تطلعش صفر */
              let unitVal = Number(row.cost_price || 0);
              if (!(unitVal > 0)) {
                const it = await db.prepare('SELECT cost_price, sell_price FROM items WHERE item_code = ?').bind(String(row.item_code || '')).first();
                if (it) { const pc = Number(it.cost_price || 0); unitVal = pc > 0 ? pc : Number(it.sell_price || 0); }
              }
              diffValue += (counted - before) * unitVal;
              l.system_qty = before;
              l.diff = +(counted - before).toFixed(4);
            } else {
              l.system_qty = before;
              l.diff = 0;
            }
          }
        }
        const payload = JSON.stringify(lines.map(function (l) { return { id: l.id, item_code: l.item_code, batch_no: l.batch_no, expiry_date: l.expiry_date, system_qty: l.system_qty, counted_qty: l.counted_qty, diff: l.diff }; }));
        await db.prepare('INSERT INTO stocktakes (stocktake_id,branch_id,status,note,lines_json,user_id,created_at,approved_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(stocktake_id) DO UPDATE SET status=excluded.status, lines_json=excluded.lines_json, note=excluded.note, approved_at=excluded.approved_at')
          .bind(sid, br, approve ? 'approved' : 'draft', String(t.note || ''), payload, user.sub, now, approve ? now : '').run();
        if (approve) {
          await audit(env, user, 'stocktakes.write', sid + ' adjusted=' + adjusted, true, br);
          await db.prepare('INSERT OR REPLACE INTO notifications (id,title,reason,branch_id,user_id,created_at,type,read) VALUES (?,?,?,?,?,?,?,0)')
            .bind('N-ST-' + sid, 'اعتماد جرد فرع ' + br + ' — ' + adjusted + ' صنف اتعدل', 'فرق بقيمة ' + diffValue.toFixed(2) + ' ج.م', br, user.sub, now, 'stocktake').run();
        }
        return json({ ok: true, stocktake_id: sid, adjusted: adjusted, diff_value: +diffValue.toFixed(2), approved: approve });
      }

      if (action === 'purchases.write') {
        await ensurePurchaseTables(env);
        const p = body.purchase || {};
        const lines = Array.isArray(p.lines) ? p.lines : [];
        if (!p.supplier_id) return json({ error: 'اختر المورد' }, 400);
        if (!lines.length) return json({ error: 'الفاتورة فاضية' }, 400);
        for (const l of lines) {
          if (!l.item_code) return json({ error: 'فيه سطر من غير صنف' }, 400);
          if (!(Number(l.qty) > 0)) return json({ error: 'الكمية لازم تكون أكبر من صفر' }, 400);
          if (!String(l.batch_no || '').trim()) return json({ error: 'رقم التشغيلة مطلوب لكل سطر' }, 400);
          if (!String(l.expiry_date || '').trim()) return json({ error: 'تاريخ الانتهاء مطلوب لكل سطر' }, 400);
          if (!(Number(l.cost_price) >= 0) || String(l.cost_price) === '') return json({ error: 'سعر الشراء مطلوب لكل سطر' }, 400);
        }
        const pid = String(p.purchase_id || ('P-' + Date.now().toString(36).toUpperCase()));
        const dup = await db.prepare('SELECT * FROM purchases WHERE purchase_id = ?').bind(pid).first();
        if (dup) return json({ ok: true, purchase_id: pid, duplicate: true, total: Number(dup.total) || 0 });
        const br = user.role === 'manager' ? (p.branch_id || user.branch) : user.branch;
        const subtotal = +lines.reduce((a, l) => a + Number(l.qty) * Number(l.cost_price), 0).toFixed(2);
        const discount = +Math.max(0, Number(p.discount) || 0).toFixed(2);
        const total = +Math.max(0, subtotal - discount).toFixed(2);
        for (const l of lines) {
          const st = await writeStock(db, user, { item_code: l.item_code, branch_id: br, batch_no: l.batch_no, expiry_date: l.expiry_date, delta: Number(l.qty), cost_price: Number(l.cost_price) });
          if (st.status !== 200) return json(st.body, st.status);
        }
        const stamp = new Date().toISOString();
        await db.prepare('INSERT INTO purchases (purchase_id,supplier_id,supplier_invoice_no,invoice_date,branch_id,user_id,subtotal,discount,total,lines_json,on_credit,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
          .bind(pid, String(p.supplier_id), String(p.supplier_invoice_no || ''), String(p.invoice_date || stamp.slice(0, 10)), br, user.sub, subtotal, discount, total, JSON.stringify(lines), p.on_credit ? 1 : 0, stamp).run();
        if (p.on_credit) await db.prepare('UPDATE suppliers SET balance = COALESCE(balance,0) + ? WHERE supplier_id = ?').bind(total, String(p.supplier_id)).run();
        await audit(env, user, 'purchases.write', pid + ' ' + total, true, br);
        return json({ ok: true, purchase_id: pid, subtotal: subtotal, discount: discount, total: total });
      }

      if (action === 'purchases.return') {
        await ensurePurchaseTables(env);
        const r = body.ret || {};
        const lines = Array.isArray(r.lines) ? r.lines : [];
        if (!lines.length) return json({ error: 'مفيش أصناف في المرتجع' }, 400);
        const rid = String(r.return_id || ('PR-' + Date.now().toString(36).toUpperCase()));
        const dup = await db.prepare('SELECT * FROM purchase_returns WHERE return_id = ?').bind(rid).first();
        if (dup) return json({ ok: true, return_id: rid, duplicate: true, total: Number(dup.total) || 0 });
        const br = user.role === 'manager' ? (r.branch_id || user.branch) : user.branch;
        for (const l of lines) {
          if (!l.item_code) return json({ error: 'فيه سطر من غير صنف' }, 400);
          if (!(Number(l.qty) > 0)) return json({ error: 'الكمية لازم تكون أكبر من صفر' }, 400);
          if (!String(l.batch_no || '').trim()) return json({ error: 'رقم التشغيلة مطلوب لكل سطر' }, 400);
          const sid = String(l.item_code) + '__' + br + '__' + String(l.batch_no).trim();
          const row = await db.prepare('SELECT * FROM stock WHERE id = ?').bind(sid).first();
          if (!row) return json({ error: 'التشغيلة مش موجودة في المخزون: ' + l.batch_no }, 400);
          if (Number(row.qty) < Number(l.qty)) return json({ error: 'الكمية في التشغيلة ' + l.batch_no + ' أقل من المرتجع' }, 400);
        }
        let total = 0;
        for (const l of lines) {
          const st = await writeStock(db, user, { item_code: l.item_code, branch_id: br, batch_no: l.batch_no, delta: -Number(l.qty) });
          if (st.status !== 200) return json(st.body, st.status);
          total += Number(l.qty) * Number(l.cost_price || 0);
        }
        total = +total.toFixed(2);
        await db.prepare('INSERT INTO purchase_returns (return_id,purchase_id,supplier_id,branch_id,user_id,total,lines_json,reason,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
          .bind(rid, String(r.purchase_id || ''), String(r.supplier_id || ''), br, user.sub, total, JSON.stringify(lines), String(r.reason || ''), new Date().toISOString()).run();
        if (r.on_credit && r.supplier_id) await db.prepare('UPDATE suppliers SET balance = COALESCE(balance,0) - ? WHERE supplier_id = ?').bind(total, String(r.supplier_id)).run();
        await audit(env, user, 'purchases.return', rid + ' ' + total, true, br);
        return json({ ok: true, return_id: rid, total: total });
      }

      if (action === 'stock.write') {
        const r = await writeStock(db, user, body.stock || {});
        return json(r.body, r.status);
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
        const closedShift = { shift_id: cur.shift_id, branch_id: cur.branch_id, opened_at: cur.opened_at, closed_at: closedAt, opening_cash: num(cur.opening_cash), expected_cash: expected, counted_cash: counted, difference: diff, note: note };
        /* تقرير الوردية: يتولد على السيرفر، ويتحفظ، ويتبعت إشعار بلينك، والإيميل بعده */
        let reportOut = null;
        try {
          const rp = await prepareShiftReport(env, closedShift, url.origin);
          if (rp) {
            reportOut = { report_id: rp.report_id, link: rp.link, email_state: rp.email_state };
            if (rp.wantEmail) {
              const job = emailReportNow(env, rp).catch((e) => console.error('report email', e));
              if (ctx && ctx.waitUntil) ctx.waitUntil(job); else await job;
            }
          }
        } catch (e) { console.error('shift report', e); }
        return json({ ok: true, mode: 'close', shift_id: closedShift.shift_id, branch_id: closedShift.branch_id, opened_at: closedShift.opened_at, closed_at: closedAt, expected_cash: expected, counted_cash: counted, difference: diff, note: note, report: reportOut });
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
      if (action === 'report.config') {
        const c = body.config || {};
        let emails = Array.isArray(c.emails) ? c.emails : String(c.emails || '').split(/[,;\s]+/);
        emails = emails.map((x) => String(x || '').trim()).filter((x) => EMAIL_RE.test(x));
        const pairs = {
          report_emails: JSON.stringify(emails),
          report_enabled: (c.enabled === false || c.enabled === '0' || c.enabled === 0) ? '0' : '1',
          report_mode: c.mode === 'daily' ? 'daily' : 'close',
          report_time: /^\d{1,2}:\d{2}$/.test(String(c.time || '')) ? String(c.time) : '00:00'
        };
        for (const k of Object.keys(pairs)) {
          await db.prepare('INSERT INTO meta (k,v) VALUES (?,?) ON CONFLICT(k) DO UPDATE SET v=excluded.v').bind(k, pairs[k]).run();
        }
        return json({ ok: true, config: { emails: emails, enabled: pairs.report_enabled === '1', mode: pairs.report_mode, time: pairs.report_time } });
      }
      if (action === 'report.build') {
        const shId = String(body.shift_id || '');
        let sh = shId ? await db.prepare('SELECT * FROM shifts WHERE shift_id = ?').bind(shId).first() : null;
        if (!sh) sh = await db.prepare("SELECT * FROM shifts WHERE branch_id = ? AND (closed_at IS NULL OR closed_at = '') ORDER BY opened_at DESC LIMIT 1").bind(Number(body.branch_id) || 1).first();
        if (!sh) return json({ error: 'مفيش وردية مفتوحة للفرع ده' }, 404);
        const liveShift = { shift_id: sh.shift_id, branch_id: sh.branch_id, opened_at: sh.opened_at, closed_at: sh.closed_at || cairoNow(), opening_cash: num(sh.opening_cash), expected_cash: num(sh.expected_cash), counted_cash: num(sh.counted_cash), note: sh.note || '' };
        const rp = await prepareShiftReport(env, liveShift, url.origin);
        if (!rp) return json({ error: 'تقرير الوردية متوقف من الإعدادات' }, 400);
        if (body.send_email && rp.wantEmail) await emailReportNow(env, rp);
        return json({ ok: true, report_id: rp.report_id, link: rp.link, email_state: rp.email_state, live: !sh.closed_at });
      }
      if (action === 'report.send') {
        const rid = String(body.report_id || '');
        const row = await db.prepare('SELECT * FROM shift_reports WHERE report_id = ?').bind(rid).first();
        if (!row) return json({ error: 'التقرير مش موجود' }, 404);
        const rp = pj(row.payload, null);
        if (!rp) return json({ error: 'التقرير تالف' }, 500);
        const cfg = await reportConfig(env);
        if (!cfg.service) return json({ error: 'خدمة الإرسال مش متظبطة على السيرفر بعد' }, 400);
        if (!cfg.emails.length) return json({ error: 'مفيش عنوان إيميل محفوظ' }, 400);
        rp.cfg = cfg; rp.wantEmail = true;
        const r = await emailReportNow(env, rp);
        return json({ ok: !!(r && r.ok), email_state: (r && r.ok) ? 'sent' : 'failed', error: (r && r.error) || '', to: cfg.emails });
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
    const cron = String((event && event.cron) || '');
    if (!cron || cron === '0 2 * * *') {
      try { const r = await runBackup(env); console.log('scheduled backup', JSON.stringify(r)); } catch (e) { console.log('backup failed', String(e)); }
    }
    try { const n = await retryPendingEmails(env); if (n) console.log('shift reports emailed', n); } catch (e) { console.log('report retry failed', String(e)); }
  },
  async fetch(req, env, ctx) {
    let res;
    try { res = await handle(req, env, ctx); }
    catch (e) { res = json({ error: 'خطأ في السيرفر', detail: String((e && e.message) || e).slice(0, 200) }, 500); }
    const idemKey = IDEM.get(req);
    if (idemKey) {
      IDEM.delete(req);
      /* العملية ما تمتش → المفتاح يتشال عشان المحاولة الجاية تعدي */
      if (res.status >= 400) { try { await env.DB.prepare('DELETE FROM op_keys WHERE key = ?').bind(idemKey).run(); } catch (e) {} }
    }
    const h = new Headers(res.headers);
    const c = corsFor(req, env);
    for (const k of Object.keys(c)) h.set(k, c[k]);
    return new Response(res.body, { status: res.status, headers: h });
  }
};
