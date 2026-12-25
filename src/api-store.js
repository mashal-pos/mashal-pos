/* =====================================================================
   Store فوق الـAPI (Cloudflare Worker + D1) — بديل متوافق لواجهة Store
   بيتفعّل بس لما __DATA_MODE__ = 'api'. في وضع Firebase ما بيعملش حاجة.
   ===================================================================== */
(function () {
  'use strict';
  if (window.__DATA_MODE__ !== 'api') return;
  var COLLS = ['items', 'stock', 'invoices', 'orders', 'prescriptions', 'returns', 'deficits', 'notifications', 'shifts', 'staff', 'customers', 'suppliers', 'purchases', 'purchase_returns', 'meta'];
  var view = { items: [], stock: [], invoices: [], orders: [], prescriptions: [], returns: [], deficits: [], notifications: [], shifts: [], staff: [], customers: [], suppliers: [], purchases: [], purchase_returns: [], meta: {} };
  var listeners = [], readyResolve, ready = new Promise(function (r) { readyResolve = r; });
  var pending = [];   // عمليات مش مدعومة على السيرفر بعد

  function idOf(coll, o) {
    if (!o) return '';
    if (coll === 'items') return String(o.item_code || o._id || '');
    if (coll === 'stock') return String(o._id || o.id || (o.item_code + '__' + o.branch_id + '__' + (o.batch_no || '')));
    if (coll === 'invoices') return String(o.invoice_no || o._id || '');
    if (coll === 'orders') return 'o-' + String(o.order_no);
    if (coll === 'prescriptions') return 'rx-' + String(o.order_no);
    if (coll === 'returns') return String(o.return_no || o._id || '');
    if (coll === 'deficits') return String(o._id || o.id || (o.item_code + '__' + o.branch_id));
    if (coll === 'notifications') return String(o.id || o._id || '');
    if (coll === 'shifts') return String(o.shift_id || o._id || '');
    if (coll === 'staff') return String(o.user_id || o._id || '');
    return String(o._id || o.id || '');
  }

  function assemble() {
    return {
      items: view.items.slice(),
      stock: view.stock.slice(),
      invoices: view.invoices.slice().sort(function (a, b) { return String(b.created_at || '').localeCompare(String(a.created_at || '')); }),
      orders: view.orders.slice().sort(function (a, b) { return Number(b.order_no || 0) - Number(a.order_no || 0); }),
      prescriptions: view.prescriptions.slice(),
      returns: view.returns.slice(),
      deficits: view.deficits.slice(),
      notifications: view.notifications.slice().sort(function (a, b) { return String(b.created_at || '').localeCompare(String(a.created_at || '')); }),
      // الورديات المفتوحة الأول: الكاشير بياخد أول وردية للفرع، فلو رجّعنا مقفولة الأول يمنع البيع
      shifts: view.shifts.slice().sort(function (a, b) { return (a && a.closed_at ? 1 : 0) - (b && b.closed_at ? 1 : 0); }),
      staff: view.staff.slice(),
      meta: view.meta || {},
      customers: (view.customers || []).slice(),
      suppliers: (view.suppliers || []).slice(),
      purchases: (view.purchases || []).slice(),
      purchase_returns: (view.purchase_returns || []).slice(),
      // توافق مع الشاشات اللي بتقرأ الحقول مسطحة (الصيدلي/الكاشير)
      users: (view.staff || []).slice(),
      locked: (view.meta && view.meta.locked) || { 1: false, 2: false },
      next_inv_seq: Number((view.meta && view.meta.next_inv_seq) || 1001),
      next_order_seq: Number((view.meta && view.meta.next_order_seq) || 1047),
      allow_negative: !(view.meta && String(view.meta.allow_negative) === '0')
    };
  }
  function notify() { listeners.forEach(function (f) { try { f(assemble()); } catch (e) {} }); }

  function applyData(data) {
      COLLS.forEach(function (c) {
        if (c === 'meta') {
          var m = {};
          (data.meta || []).forEach(function (row) { if (row && row.k) m[row.k] = row.v; });
          view.meta = m;
        } else {
          view[c] = (data[c] || []).slice();
          /* محمد ألغى صور الوصفات — مفيش تحميل صور خالص */
          if (c === 'prescriptions') {
            view[c].forEach(function (r) { if (r) r.image = ''; });
          }
        }
      });
      notify();
      readyResolve(assemble());
      return assemble();
  }

  function rawSnapshot() {
    var out = {};
    COLLS.forEach(function (c) {
      if (c === 'meta') {
        out.meta = Object.keys(view.meta || {}).map(function (k) { return { k: k, v: view.meta[k] }; });
      } else {
        out[c] = (view[c] || []).slice();
      }
    });
    return out;
  }

  function saveOfflineCache() {
    try { if (window.POSOffline && POSOffline.saveCache) POSOffline.saveCache(rawSnapshot()); } catch (e) {}
  }

  function load() {
    return DA.getAll().then(function (data) {
      StoreApi.offline = false;
      var r = applyData(data);
      saveOfflineCache();
      return r;
    }).catch(function (e) {
      /* أوفلاين: نشتغل من آخر نسخة محفوظة */
      var cached = (window.POSOffline && POSOffline.loadCache) ? POSOffline.loadCache() : null;
      if (cached) {
        StoreApi.offline = true;
        var r = applyData(cached);
        try { notify(); } catch (e2) {}
        /* استكمال الجلسة أوفلاين: مفيش تسجيل دخول جديد، بنكمّل بالجلسة المحفوظة
           (الشاشات بتحط onAuth بعد ما الستور بيبدأ، فبنحاول كذا مرة) */
        try {
          var me = DA.me();
          if (me) {
            var tries = 0;
            var iv = setInterval(function () {
              tries++;
              try {
                if (typeof StoreApi.onAuth === 'function') { StoreApi.onAuth(me); clearInterval(iv); }
              } catch (e4) {}
              if (tries > 20) clearInterval(iv);
            }, 250);
          }
        } catch (e3) {}
        return r;
      }
      throw e;
    });
  }

  /* ---------- فرق الكتابة: كل مستند متغير → عملية على السيرفر ---------- */
  function opFor(coll, doc, isDelete) {
    var op = function (a, p) { return StoreApi.op(a, p); };
    if (coll === 'items') return op('items.write', { item: doc, delete: !!isDelete });
    /* ممنوع نبعت id مخترع: لو الصف مش جاي من السيرفر (مفيش _id) نسيبه فاضي
       والسيرفر يدمج مع نفس التشغيلة — ده اللي كان بيعمل صف مخزون فاضي */
    if (coll === 'stock') return op('stock.write', { stock: {
      id: doc._id || '', item_code: doc.item_code, branch_id: doc.branch_id, batch_no: doc.batch_no,
      set_qty: Number(doc.qty) || 0, shelf: doc.shelf, drawer: doc.drawer, expiry_date: doc.expiry_date
    } });
    if (coll === 'shifts') return op('shifts.write', { shift: doc.closed_at
      ? { mode: 'close', shift_id: doc.shift_id, expected_cash: doc.expected_cash, counted_cash: doc.counted_cash, note: doc.handover_note || doc.note || '' }
      : { mode: 'open', opening_cash: doc.opening_cash, shift_id: doc.shift_id, branch_id: doc.branch_id } });
    if (coll === 'notifications') {
      if (!doc.title && !doc.reason) return null;   // إشعار فاضي ما يتبعتش
      return op('notifications.write', { notification: {
        title: doc.title, reason: doc.reason, type: doc.type, user_id: doc.user_id, branch_id: doc.branch_id
      } });
    }
    if (coll === 'meta') return op('meta.write', { meta: doc });
    if (coll === 'invoices') return op('invoices.write', { invoice: doc });
    if (coll === 'orders') return op('orders.write', { order: doc });
    if (coll === 'returns') return op('returns.write', { ret: doc });
    if (coll === 'staff') return op('staff.write', { staff: doc });
    if (coll === 'customers') return op('customers.write', { customer: doc });
    if (coll === 'suppliers') return op('suppliers.write', { supplier: doc });
    if (coll === 'purchases') return op('purchases.write', { purchase: doc });
    /* النواقص بيسجلها السيرفر جوه invoices.write — ممنوع أي كتابة نقص من الشاشة */
    /* الوصفات: الوركر مفيهوش prescriptions.write — الصورة بتروح مع الطلب نفسه
       (orders.write ومعاه body.rx) عشان مايحصلش استبدال لسطر الطلب بمحتوى فاضي */
    if (coll === 'prescriptions') return null;
    return null;
  }

  /* ---------- تطبيق عملية محليًا (للأوفلاين وللحفظ الفوري) ---------- */
  function upsert(coll, row, key) {
    if (!row) return;
    var arr = view[coll] = view[coll] || [];
    var k = String(row[key]);
    var i = arr.findIndex(function (x) { return String(x[key]) === k; });
    if (i >= 0) arr[i] = Object.assign({}, arr[i], row);
    else arr.push(row);
  }

  function applyLocal(action, payload) {
    if (!payload) return;
    try {
      if (action === 'invoices.write' && payload.invoice) upsert('invoices', payload.invoice, 'invoice_no');
      else if (action === 'returns.write' && payload.ret) upsert('returns', payload.ret, 'return_no');
      else if (action === 'orders.write' && payload.order) upsert('orders', payload.order, 'order_no');
      else if (action === 'items.write' && payload.item) upsert('items', payload.item, 'item_code');
      else if (action === 'customers.write' && payload.customer) upsert('customers', payload.customer, 'customer_id');
      else if (action === 'notifications.write' && payload.notification) {
        var n = payload.notification;
        view.notifications = view.notifications || [];
        view.notifications.unshift(Object.assign({ id: 'N-L' + Date.now(), created_at: new Date().toISOString() }, n));
      } else if (action === 'shifts.write' && payload.shift) {
        var sh = payload.shift;
        var arr = view.shifts = view.shifts || [];
        if (sh.mode === 'open') {
          if (!arr.filter(function (x) { return String(x.shift_id) === String(sh.shift_id); }).length) {
            arr.push({ shift_id: sh.shift_id, branch_id: sh.branch_id, opened_at: new Date().toISOString().slice(0, 16).replace('T', ' '), opening_cash: sh.opening_cash || 0, expected_cash: 0 });
          }
        } else {
          var row = arr.filter(function (x) { return String(x.shift_id) === String(sh.shift_id); })[0];
          if (row) {
            row.closed_at = new Date().toISOString().slice(0, 16).replace('T', ' ');
            if (sh.counted_cash != null) row.counted_cash = sh.counted_cash;
            if (sh.expected_cash != null) row.expected_cash = sh.expected_cash;
            if (sh.note) row.handover_note = sh.note;
          }
        }
      } else if (action === 'stock.write' && payload.stock) {
        var st = payload.stock;
        var sarr = view.stock = view.stock || [];
        var hit = sarr.filter(function (x) { return String(x.item_code) === String(st.item_code) && Number(x.branch_id) === Number(st.branch_id) && String(x.batch_no || '') === String(st.batch_no || ''); })[0];
        if (hit && st.set_qty != null) hit.qty = Number(st.set_qty);
      }
    } catch (e) {}
    notify();
    saveOfflineCache();
  }

  function write(newDb) {
    var ops = [];
    // حماية الترقيم: ما ينفعش العدّاد المحلي يقل عن عدّاد السيرفر (كان بيدهس فواتير)
    try {
      if (newDb && newDb.meta && view.meta) {
        ['next_inv_seq', 'next_order_seq'].forEach(function (k) {
          var srv = Number(view.meta[k] || 0), loc = Number(newDb.meta[k] || 0);
          if (srv && (!loc || loc < srv)) newDb.meta[k] = srv;
        });
      }
    } catch (e) {}
    // حماية من دهس رقم فاتورة موجود: لو الرقم مستخدم، خد الرقم اللي بعده
    try {
      if (newDb && Array.isArray(newDb.invoices)) {
        var used = {};
        (view.invoices || []).forEach(function (i) { used[String(i.invoice_no)] = 1; });
        var maxNo = 0;
        Object.keys(used).forEach(function (n) { var m = /^F-(\d+)$/.exec(n); if (m) maxNo = Math.max(maxNo, Number(m[1])); });
        newDb.invoices.forEach(function (inv) {
          if (!inv || !inv.invoice_no) return;
          if (used[String(inv.invoice_no)]) {
            maxNo = Math.max(maxNo + 1, Number((view.meta || {}).next_inv_seq || 0) || 0);
            inv.invoice_no = 'F-' + String(maxNo).padStart(6, '0');
            used[inv.invoice_no] = 1;
          }
        });
        if (maxNo) { newDb.meta = newDb.meta || {}; newDb.meta.next_inv_seq = maxNo + 1; }
      }
    } catch (e) {}
    COLLS.forEach(function (coll) {
      if (coll === 'meta') return;
      var next = (newDb[coll] || []).filter(function (o) { return o && !o._placeholder; });
      var prev = view[coll] || [];
      var prevById = {};
      prev.forEach(function (o) { prevById[idOf(coll, o)] = o; });
      next.forEach(function (o) {
        var id = idOf(coll, o);
        // وردية: ما نفتحش وردية جديدة لو فيه واحدة مفتوحة لنفس الفرع
        if (coll === 'shifts' && o && !o.closed_at && !(o.__synced)) {
          var openSame = (view.shifts || []).filter(function (x) {
            return String(x.branch_id) === String(o.branch_id) && !x.closed_at && String(x.shift_id) !== String(o.shift_id);
          })[0];
          if (openSame) { pending.push({ coll: coll, skippedOpen: o.shift_id }); return; }
        }
        var old = prevById[id];
        if (!old || JSON.stringify(old) !== JSON.stringify(o)) {
          var p = opFor(coll, o, false);
          if (p) ops.push(p); else pending.push({ coll: coll, doc: o });
        }
        delete prevById[id];
      });
      // ملاحظة أمان: مفيش حذف تلقائي من فرق الكتابة (كان بيمسح فواتير بالغلط).
      // الحذف بيحصل بس عن طريق Store.deleteDoc صراحةً.
      Object.keys(prevById).forEach(function (id) {
        pending.push({ coll: coll, skippedDelete: id });
      });
    });
    // تحديث محلي فوري
    COLLS.forEach(function (c) { if (c !== 'meta' && newDb[c]) view[c] = newDb[c].slice(); });
    if (newDb.meta) view.meta = newDb.meta;
    notify();
    if (!ops.length) return Promise.resolve({ ok: true, ops: 0, pending: pending.length });
    return Promise.all(ops.map(function (p) { return p.catch(function (e) { pending.push({ error: String(e && e.message || e) }); }); }))
      .then(function () { return { ok: true, ops: ops.length, pending: pending.length }; });
  }

  function deleteDoc(coll, id) {
    if (coll === 'invoices') return DA.op('invoices.delete', { invoice_no: id });
    return Promise.reject(new Error('الحذف في ' + coll + ' مش مدعوم على السيرفر بعد'));
  }

  var dbShim = {
    collection: function (coll) {
      return {
        get: function () { return Promise.resolve({ forEach: function (f) { (view[coll] || []).forEach(function (o) { f({ id: idOf(coll, o), data: function () { return o; } }); }); } }); },
        doc: function (id) {
          return {
            set: function (patch, opt) {
              var arr = view[coll] = view[coll] || [];
              var row = arr.filter(function (o) { return idOf(coll, o) === String(id); })[0];
              if (row) Object.keys(patch).forEach(function (k) { row[k] = patch[k]; });
              else { var n = {}; Object.keys(patch).forEach(function (k) { n[k] = patch[k]; }); n._id = id; arr.push(n); }
              var p = opFor(coll, row || patch, false);
              return p || Promise.resolve({ ok: true, local: true });
            },
            update: function (patch) { return this.set(patch, { merge: true }); },
            delete: function () { return deleteDoc(coll, id); },
            get: function () { var r = (view[coll] || []).filter(function (o) { return idOf(coll, o) === String(id); })[0]; return Promise.resolve({ exists: !!r, data: function () { return r; } }); }
          };
        }
      };
    }
  };

  var StoreApi = {
    key: 'meshaal_api_v1',
    isApi: true,
    backend: 'api',
    read: function () { return assemble(); },
    write: write,
    subscribe: function (fn) { if (typeof fn === 'function' && listeners.indexOf(fn) < 0) listeners.push(fn); },
    ready: ready,
    readyState: function () { return view.items.length >= 0; },
    assignNumbers: function () { return Promise.resolve(); },
    deleteDoc: deleteDoc,
    op: function (action, payload, opts) {
      var O = window.POSOffline;
      /* رفع من الطابور: ممنوع يرجع للطابور تاني — لازم يحاول يبعت فعلًا */
      if (opts && opts.fromQueue) {
        /* الرفع بتوكن الجلسة الحالية: منعملش العملية باسم مستخدم قديم من وقت الإضافة */
        try {
          if (payload && payload.invoice) {
            delete payload.invoice.user_id;
            var raw = String(payload.invoice.invoice_no || '').trim().toUpperCase();
            var mm = /^F-(\d+)$/.exec(raw);
            if (mm && mm[1].length <= 6) payload.invoice.invoice_no = 'F-' + mm[1].padStart(6, '0');
            else if (raw) payload.invoice.invoice_no = raw;
          }
        } catch (e) {}
        return DA.op(action, payload, { idem: opts.idem }).then(function (r) {
          applyLocal(action, payload);
          return r;
        });
      }
      /* أوفلاين: الطابور المحلي */
      if (StoreApi.offline && O) {
        O.enqueue(action, payload);
        applyLocal(action, payload);
        return Promise.resolve({ ok: true, queued: true });
      }
      return DA.op(action, payload).then(function (r) {
        applyLocal(action, payload);
        return r;
      }).catch(function (e) {
        var status = e && e.status;
        /* نفس البيع اتسجل قبل كده برقم تاني: نعتبره نجح ونشيله من الطابور */
        if (action === 'invoices.write' && status === 409 && e.body && e.body.duplicate_sale) {
          return { ok: true, duplicate: true, invoice_no: e.body.invoice_no };
        }
        /* رقم فاتورة قديم من كاش محلي قديم: ناخد الرقم من السيرفر ونجرّب مرة واحدة */
        if (action === 'invoices.write' && status === 409 && e.body && e.body.exists && e.body.next_inv_seq) {
          var nxt = Number(e.body.next_inv_seq);
          if (isFinite(nxt) && nxt > 0 && payload && payload.invoice) {
            payload.invoice.invoice_no = 'F-' + String(nxt).padStart(6, '0');
            return DA.op(action, payload).then(function (r2) {
              applyLocal(action, payload);
              return r2;
            });
          }
        }
        /* فشل شبكة (مفيش status) → نحول أوفلاين ونكمّل في الطابور */
        if (!status && O) {
          StoreApi.offline = true;
          O.enqueue(action, payload);
          applyLocal(action, payload);
          return { ok: true, queued: true, offline: true };
        }
        throw e;
      });
    },
    flush: function () { return (window.POSOffline ? POSOffline.flush(StoreApi) : Promise.resolve({ done: 0 })); },
    offline: false,
    outbox: function () { return window.POSOffline ? POSOffline.size() : 0; },
    exportBackup: function () { return DA.exportAll(); },
    reload: load,
    signIn: function (email, pass) {
      var u = '';
      /* شاشة الكاشير: حساب مشترك واحد ثابت — مفيش اختيار موظف ومفيش اسم مستخدم */
      if (window.__API_PAGE__ === 'cashier') {
        /* الكاشير: الحساب حسب الفرع المختار في تاب الدخول */
        var br = (typeof window.__cashierBranch === 'function') ? window.__cashierBranch() : 1;
        var cmap = window.__API_BRANCH_USERS__ || window.__API_CASHIER_USERS__ || {};
        u = cmap[String(br)] || window.__API_USER__ || '';
      } else if (window.__API_PAGE__ === 'manager') {
        /* المدير: الاسم اللي المستخدم كتبه هو اللي يتبعت؛ الخانة الفاضية تاخد الافتراضي */
        var typedM = '';
        try { if (typeof window.__apiUserName === 'function') typedM = String(window.__apiUserName() || '').trim(); } catch (e) {}
        if (!typedM) { var ui = document.getElementById('loginUser'); if (ui) typedM = String(ui.value || '').trim(); }
        if (!typedM) { var em = String(email || '').trim(); if (em && em.indexOf('@') < 0) typedM = em; }
        if (typedM) {
          u = typedM;
        } else {
          var mbr = (typeof window.__loginBranch === 'function') ? window.__loginBranch() : 1;
          var mmap = window.__API_BRANCH_USERS__ || {};
          u = mmap[String(mbr)] || window.__API_USER__ || '';
        }
      } else {
        /* الصيدلي: بيكتب اسم المستخدم بنفسه في تصميم محمد */
        u = email || window.__API_USER__ || '';
        if (window.__apiUserName) { var typed = window.__apiUserName(); if (typed) u = typed; }
      }
      return DA.login(u, pass).catch(function (e) {
        /* رسالة السيرفر العربي بتتبعت في code عشان شاشة الدخول تعرضها زي ما هي */
        try {
          var msg = String((e && e.message) || '').trim();
          if (e && msg && !/^HTTP \d+$/.test(msg) && /[\u0600-\u06FF]/.test(msg)) e.code = msg;
        } catch (e2) {}
        throw e;
      }).then(function (r) {
        /* الدخول نفسه نجح → الشاشة تتفتح فورًا، حتى لو المزامنة وقعت
           (الكاشير ما يتقفلش بره بسبب سيرفر أو شبكة) */
        try { if (typeof window.Store.onAuth === 'function') window.Store.onAuth(DA.me()); } catch (e) {}
        return load().catch(function () { return null; }).then(function () { return r; });
      });
    },
    signOut: function () { return DA.logout(); },
    pending: function () { return pending.slice(); },
    db: dbShim,
    auth: { currentUser: function () { return DA.me(); } }
  };

  window.__StoreApi = StoreApi;
  window.Store = StoreApi;

  /* تسجيل دخول بالـAPI */
  window.Auth = window.Auth || {};
  window.Auth.signIn = function (email, pass) { return DA.login(email, pass); };
  window.Auth.signOut = function () { return DA.logout(); };
  window.Auth.currentUser = function () { return DA.me(); };

  if (DA.me()) load();
})();
