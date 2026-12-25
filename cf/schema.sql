-- ============ D1 schema — صيدليات د. هاني مشعل ============
DROP TABLE IF EXISTS items;
CREATE TABLE items (
  item_code TEXT PRIMARY KEY,
  barcode TEXT, name_ar TEXT NOT NULL, name_en TEXT, active_ing TEXT,
  form TEXT, strength TEXT, pack_size TEXT, cat TEXT, unit TEXT,
  cost_price REAL DEFAULT 0, sell_price REAL DEFAULT 0,
  min_stock REAL DEFAULT 0, strips_per_box INTEGER DEFAULT 0, strip_price REAL DEFAULT 0,
  requires_rx TEXT DEFAULT 'لا', controlled TEXT DEFAULT 'لا', hidden INTEGER DEFAULT 0,
  updated_at TEXT
);

DROP TABLE IF EXISTS stock;
CREATE TABLE stock (
  id TEXT PRIMARY KEY,           -- item_code__branch__batch
  item_code TEXT NOT NULL, branch_id INTEGER NOT NULL, batch_no TEXT,
  qty REAL DEFAULT 0, reserved REAL DEFAULT 0, expiry_date TEXT,
  shelf TEXT, drawer TEXT,        -- موقع الصنف: رف/درج
  updated_at TEXT
);
CREATE INDEX idx_stock_item ON stock(item_code, branch_id);

DROP TABLE IF EXISTS invoices;
CREATE TABLE invoices (
  invoice_no TEXT PRIMARY KEY, branch_id INTEGER NOT NULL, user_id TEXT,
  created_at TEXT, subtotal REAL, discount REAL, total REAL,
  payment_method TEXT, delivery TEXT, customer_id TEXT, lines_json TEXT,
  pending_number INTEGER DEFAULT 0
);
CREATE INDEX idx_inv_branch_date ON invoices(branch_id, created_at);

DROP TABLE IF EXISTS orders;
CREATE TABLE orders (
  order_no INTEGER PRIMARY KEY, customer_name TEXT, phone TEXT, address TEXT,
  branch_id INTEGER, mode TEXT, total REAL, status INTEGER,
  lines_json TEXT, has_rx INTEGER DEFAULT 0, rx_note TEXT, source TEXT,
  created_by TEXT, created_at TEXT, updated_at TEXT, cancel_reason TEXT, stock_state TEXT
);

DROP TABLE IF EXISTS prescriptions;
CREATE TABLE prescriptions (
  order_no INTEGER PRIMARY KEY, branch_id INTEGER, note TEXT,
  image TEXT, customer_uid TEXT, created_at TEXT, source TEXT
);

DROP TABLE IF EXISTS returns;
CREATE TABLE returns (
  return_no TEXT PRIMARY KEY, invoice_no TEXT, branch_id INTEGER,
  lines_json TEXT, total REAL, reason TEXT, created_by TEXT, created_at TEXT
);

DROP TABLE IF EXISTS deficits;
CREATE TABLE deficits (
  id TEXT PRIMARY KEY, item_code TEXT, branch_id INTEGER, qty_short REAL,
  last_invoice TEXT, settled INTEGER DEFAULT 0, settle_reason TEXT,
  settled_by TEXT, settled_at TEXT, updated_at TEXT
);

DROP TABLE IF EXISTS notifications;
CREATE TABLE notifications (
  id TEXT PRIMARY KEY, title TEXT, reason TEXT, branch_id INTEGER,
  user_id TEXT, created_at TEXT, type TEXT, read INTEGER DEFAULT 0,
  link TEXT                        -- لينك التقرير (بيتضاف تلقائي على القواعد القديمة)
);

DROP TABLE IF EXISTS shifts;
CREATE TABLE shifts (
  shift_id TEXT PRIMARY KEY, branch_id INTEGER, opened_at TEXT, closed_at TEXT,
  opening_cash REAL, expected_cash REAL, counted_cash REAL, difference REAL,
  note TEXT                        -- سبب الفرق عند تسليم الدرج
);

DROP TABLE IF EXISTS staff;
CREATE TABLE staff (
  user_id TEXT PRIMARY KEY, name TEXT NOT NULL, username TEXT UNIQUE,
  pass_hash TEXT, role TEXT NOT NULL, branch_id INTEGER, active INTEGER DEFAULT 1
);

DROP TABLE IF EXISTS meta;
CREATE TABLE meta (k TEXT PRIMARY KEY, v TEXT);

DROP TABLE IF EXISTS audit;
CREATE TABLE audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, ts TEXT, user_id TEXT, role TEXT,
  branch_id INTEGER, action TEXT, detail TEXT, allowed INTEGER
);
CREATE INDEX idx_audit_ts ON audit(ts);

CREATE TABLE IF NOT EXISTS backups (id TEXT PRIMARY KEY, created_at TEXT, bytes INTEGER, payload TEXT);

/* ---------- تقارير الورديات (تقرير نهاية الشيفت) ---------- */
CREATE TABLE IF NOT EXISTS shift_reports (
  report_id TEXT PRIMARY KEY,      -- R-<shift_id>
  shift_id TEXT, branch_id INTEGER, kind TEXT DEFAULT 'shift',
  opened_at TEXT, closed_at TEXT,
  payload TEXT,                    -- لقطة التقرير JSON
  created_at TEXT,
  email_state TEXT DEFAULT 'none', -- none|queued|sent|failed|held|no_service|no_recipients
  email_to TEXT, email_sent_at TEXT, email_error TEXT
);
CREATE INDEX IF NOT EXISTS idx_sr_created ON shift_reports(created_at);
