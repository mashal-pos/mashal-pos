/* اختبار الـWorker محليًا على node:sqlite (بدون حساب Cloudflare) */
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import worker from './worker.js';

const db = new DatabaseSync(':memory:');
db.exec(fs.readFileSync('schema.sql', 'utf8'));
db.exec(fs.readFileSync('seed.sql', 'utf8'));

/* D1 adapter */
function stmt(sql) {
  let params = [];
  const api = {
    bind: (...p) => { params = p; return api; },
    first: () => db.prepare(sql).get(...params) || null,
    all: () => ({ results: db.prepare(sql).all(...params) }),
    run: () => { db.prepare(sql).run(...params); return { success: true }; }
  };
  return api;
}
const env = { DB: { prepare: stmt }, TOKEN_SECRET: 'test-secret' };

async function call(path, opts = {}) {
  const req = new Request('https://x' + path, {
    method: opts.method || 'GET',
    headers: { 'content-type': 'application/json', ...(opts.token ? { authorization: 'Bearer ' + opts.token } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined
  });
  const res = await worker.fetch(req, env);
  const txt = await res.text();
  let body; try { body = JSON.parse(txt); } catch { body = txt; }
  return { status: res.status, body };
}

/* كلمات سر تجريبية لكل دور */
import crypto from 'node:crypto';
function hash(pass, salt) {
  const h = crypto.pbkdf2Sync(pass, Buffer.from(salt, 'hex'), 100000, 32, 'sha256').toString('hex');
  return salt + ':' + h;
}
const roles = [['U-01','manager'],['U-02','pharmacist'],['U-03','cashier'],['U-05','storekeeper']];
const tokens = {};
for (const [id, role] of roles) {
  const salt = crypto.randomBytes(16).toString('hex');
  db.prepare('UPDATE staff SET pass_hash = ?, username = ? WHERE user_id = ?').run(hash('pass-' + role, salt), id.toLowerCase(), id);
  const r = await call('/api/login', { method: 'POST', body: { username: id.toLowerCase(), password: 'pass-' + role } });
  if (r.status !== 200) { console.log('LOGIN FAIL', id, r.body); process.exit(1); }
  tokens[role] = r.body.token;
}
console.log('logins OK:', Object.keys(tokens).join(', '));

const out = [];
async function t(name, fn) { const r = await fn(); out.push({ name, ...r }); }

await t('cashier يقرأ بياناته', async () => {
  const r = await call('/api/sync', { token: tokens.cashier });
  return { status: r.status, invoices: r.body.data?.invoices?.length, prescriptions: r.body.data?.prescriptions ? r.body.data.prescriptions.length : 'محجوبة', items: r.body.data?.items?.length };
});
await t('صيدلي يقرأ الوصفات', async () => {
  const r = await call('/api/sync', { token: tokens.pharmacist });
  return { status: r.status, prescriptions: r.body.data?.prescriptions?.length };
});
await t('كاشير يحاول تعديل سعر (لازم يترفض)', async () => {
  const r = await call('/api/op', { token: tokens.cashier, method: 'POST', body: { action: 'items.price', item: { item_code: '000123', name_ar: 'x', sell_price: 1 } } });
  return { status: r.status, error: r.body.error };
});
await t('مدير يعدّل سعر (لازم ينجح)', async () => {
  const r = await call('/api/op', { token: tokens.manager, method: 'POST', body: { action: 'items.price', item: { item_code: '000123', name_ar: 'أموكسيسيلين 500', sell_price: 139 } } });
  const row = db.prepare('SELECT sell_price FROM items WHERE item_code = ?').get('000123');
  return { status: r.status, newPrice: row.sell_price };
});
await t('كاشير يحذف فاتورة (لازم يترفض)', async () => {
  const r = await call('/api/op', { token: tokens.cashier, method: 'POST', body: { action: 'invoices.delete', invoice_no: 'F-001001' } });
  const still = db.prepare('SELECT COUNT(*) c FROM invoices WHERE invoice_no = ?').get('F-001001').c;
  return { status: r.status, invoiceStillThere: still === 1 };
});
await t('كاشير يبيع فاتورة (لازم ينجح)', async () => {
  const r = await call('/api/op', { token: tokens.cashier, method: 'POST', body: { action: 'invoices.write', invoice: { invoice_no: 'T-0001', branch_id: 1, created_at: '2026-12-24 12:00', subtotal: 48, discount: 0, total: 48, lines: [{ item_code: '000124', qty: 1, unit_price: 48 }] } } });
  const row = db.prepare('SELECT total FROM invoices WHERE invoice_no = ?').get('T-0001');
  const st = db.prepare('SELECT qty FROM stock WHERE item_code = ? AND branch_id = 1').get('000124');
  return { status: r.status, invoice: row?.total, stockAfter: st?.qty };
});
await t('تصدير نسخة: كاشير مرفوض / مدير مسموح', async () => {
  const a = await call('/api/export', { token: tokens.cashier });
  const b = await call('/api/export', { token: tokens.manager });
  return { cashier: a.status, manager: b.status, tables: b.body ? Object.keys(b.body).length : 0 };
});
await t('سجل التدقيق فيه المحاولات المرفوضة', async () => {
  const rows = db.prepare('SELECT action, role, allowed FROM audit WHERE allowed = 0').all();
  return { denied: rows.length, sample: rows.slice(0, 3) };
});

console.log(JSON.stringify(out, null, 2));
