/* تحويل تصدير Firebase (JSON) إلى seed.sql لـD1 */
import fs from 'node:fs';

const src = process.argv[2] || 'fb_export.json';
const out = process.argv[3] || 'seed.sql';
const db = JSON.parse(fs.readFileSync(src, 'utf8'));
const q = v => (v === undefined || v === null ? 'NULL' : (typeof v === 'number' ? v : `'${String(v).replace(/'/g, "''")}'`));
const lines = ['-- seed من تصدير Firebase', 'PRAGMA foreign_keys=OFF;'];

for (const it of db.items || []) {
  lines.push(`INSERT OR REPLACE INTO items (item_code,barcode,name_ar,name_en,active_ing,form,strength,pack_size,cat,unit,cost_price,sell_price,min_stock,strips_per_box,strip_price,requires_rx,controlled,hidden) VALUES (${[
    q(it.item_code), q(it.barcode), q(it.name_ar), q(it.name_en), q(it.active_ing), q(it.form), q(it.strength), q(it.pack_size),
    q(it.cat || 'أدوية'), q(it.unit || 'علبة'), it.cost_price || 0, it.sell_price || 0, it.min_stock || 0,
    it.strips_per_box || 0, it.strip_price || 0, q(it.requires_rx || 'لا'), q(it.controlled || 'لا'), it.hidden ? 1 : 0
  ].join(',')});`);
}

for (const s of db.stock || []) {
  const id = s._id || `${s.item_code}__${s.branch_id}__${s.batch_no || ''}`;
  lines.push(`INSERT OR REPLACE INTO stock (id,item_code,branch_id,batch_no,qty,reserved,expiry_date) VALUES (${[
    q(id), q(s.item_code), s.branch_id || 1, q(s.batch_no || ''), s.qty || 0, s.reserved || 0, q(s.expiry_date || '')
  ].join(',')});`);
}

for (const i of db.invoices || []) {
  lines.push(`INSERT OR REPLACE INTO invoices (invoice_no,branch_id,user_id,created_at,subtotal,discount,total,payment_method,delivery,customer_id,lines_json,pending_number) VALUES (${[
    q(i.invoice_no), i.branch_id || 1, q(i.user_id), q(i.created_at), i.subtotal || 0, i.discount || 0, i.total || 0,
    q(i.payment_method || 'cash'), q(i.delivery || 'لا'), q(i.customer_id), q(JSON.stringify(i.lines || [])), i.pending_number ? 1 : 0
  ].join(',')});`);
}

for (const o of db.orders || []) {
  lines.push(`INSERT OR REPLACE INTO orders (order_no,customer_name,phone,address,branch_id,mode,total,status,lines_json,has_rx,rx_note,source,created_by,created_at,updated_at,cancel_reason,stock_state) VALUES (${[
    o.order_no, q(o.customer_name), q(o.phone), q(o.address), o.branch_id || 1, q(o.mode || 'pickup'), o.total || 0, o.status || 1,
    q(JSON.stringify(o.lines || [])), o.has_rx ? 1 : 0, q(o.rx_note), q(o.source || ''), q(o.created_by), q(o.created_at), q(o.updated_at), q(o.cancel_reason), q(o.stock_state)
  ].join(',')});`);
}

for (const p of db.prescriptions || []) {
  lines.push(`INSERT OR REPLACE INTO prescriptions (order_no,branch_id,note,image,customer_uid,created_at,source) VALUES (${[
    p.order_no, p.branch_id || 1, q(p.note), q(p.image), q(p.customer_uid), q(p.created_at), q(p.source || '')
  ].join(',')});`);
}

for (const n of db.notifications || []) {
  lines.push(`INSERT OR REPLACE INTO notifications (id,title,reason,branch_id,user_id,created_at,type,read) VALUES (${[
    q(n.id || n._id), q(n.title), q(n.reason), n.branch_id || 1, q(n.user_id), q(n.created_at), q(n.type || ''), n.read ? 1 : 0
  ].join(',')});`);
}

for (const s of db.shifts || []) {
  lines.push(`INSERT OR REPLACE INTO shifts (shift_id,branch_id,opened_at,closed_at,opening_cash,expected_cash,counted_cash,difference) VALUES (${[
    q(s.shift_id), s.branch_id || 1, q(s.opened_at), q(s.closed_at), s.opening_cash || 0, s.expected_cash || 0, s.counted_cash || 0, s.difference || 0
  ].join(',')});`);
}

/* الموظفون: بدون كلمات سر — تتحدد من شاشة الإعداد أو بـsetup.mjs */
for (const u of db.staff || []) {
  lines.push(`INSERT OR REPLACE INTO staff (user_id,name,username,pass_hash,role,branch_id,active) VALUES (${[
    q(u.user_id), q(u.name), q(String(u.username || u.user_id).toLowerCase()), 'NULL', q(u.role), u.branch_id || 1, 1
  ].join(',')});`);
}

lines.push(`INSERT OR REPLACE INTO meta (k,v) VALUES ('next_inv_seq', ${q(String(db.meta?.next_inv_seq || 1001))});`);
lines.push(`INSERT OR REPLACE INTO meta (k,v) VALUES ('next_order_seq', ${q(String(Math.max(...(db.orders || []).map(o => Number(o.order_no) || 0), 1046) + 1))});`);

fs.writeFileSync(out, lines.join('\n') + '\n', 'utf8');
console.log(`wrote ${out}: ${lines.length - 2} statements`);
