/* =====================================================================
   Store فوق الـAPI (Cloudflare Worker + D1) — بديل متوافق لواجهة Store
   بيتفعّل بس لما __DATA_MODE__ = 'api'. في وضع Firebase ما بيعملش حاجة.
   ===================================================================== */
(function () {
  'use strict';
  if (window.__DATA_MODE__ !== 'api') return;
  var COLLS = ['items', 'stock', 'invoices', 'orders', 'prescriptions', 'returns', 'deficits', 'notifications', 'shifts', 'staff', 'customers', 'meta'];
  var view = { items: [], stock: [], invoices: [], orders: [], prescriptions: [], returns: [], deficits: [], notifications: [], shifts: [], staff: [], customers: [], meta: {} };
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
      // توافق مع الشاشات اللي بتقرأ الحقول مسطحة (الصيدلي/الكاشير)
      users: (view.staff || []).slice(),
      locked: (view.meta && view.meta.locked) || { 1: false, 2: false },
      next_inv_seq: Number((view.meta && view.meta.next_inv_seq) || 1001),
      next_order_seq: Number((view.meta && view.meta.next_order_seq) || 1047),
      allow_negative: !(view.meta && String(view.meta.allow_negative) === '0')
    };
  }
  function notify() { listeners.forEach(function (f) { try { f(assemble()); } catch (e) {} }); }

  function load() {
    return DA.getAll().then(function (data) {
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
    });
  }

  /* ---------- فرق الكتابة: كل مستند متغير → عملية على السيرفر ---------- */
  function opFor(coll, doc, isDelete) {
    if (coll === 'items') return DA.op('items.write', { item: doc, delete: !!isDelete });
    if (coll === 'stock') return DA.op('stock.write', { stock: {
      id: idOf('stock', doc), item_code: doc.item_code, branch_id: doc.branch_id, batch_no: doc.batch_no,
      set_qty: Number(doc.qty) || 0, shelf: doc.shelf, drawer: doc.drawer, expiry_date: doc.expiry_date
    } });
    if (coll === 'shifts') return DA.op('shifts.write', { shift: doc.closed_at
      ? { mode: 'close', shift_id: doc.shift_id, expected_cash: doc.expected_cash, counted_cash: doc.counted_cash, note: doc.handover_note || doc.note || '' }
      : { mode: 'open', opening_cash: doc.opening_cash, shift_id: doc.shift_id, branch_id: doc.branch_id } });
    if (coll === 'notifications') {
      if (!doc.title && !doc.reason) return null;   // إشعار فاضي ما يتبعتش
      return DA.op('notifications.write', { notification: {
        title: doc.title, reason: doc.reason, type: doc.type, user_id: doc.user_id, branch_id: doc.branch_id
      } });
    }
    if (coll === 'meta') return DA.op('meta.write', { meta: doc });
    if (coll === 'invoices') return DA.op('invoices.write', { invoice: doc });
    if (coll === 'orders') return DA.op('orders.write', { order: doc });
    if (coll === 'returns') return DA.op('returns.write', { ret: doc });
    if (coll === 'staff') return DA.op('staff.write', { staff: doc });
    if (coll === 'customers') return DA.op('customers.write', { customer: doc });
    /* النواقص بيسجلها السيرفر جوه invoices.write — ممنوع أي كتابة نقص من الشاشة */
    /* الوصفات: الوركر مفيهوش prescriptions.write — الصورة بتروح مع الطلب نفسه
       (orders.write ومعاه body.rx) عشان مايحصلش استبدال لسطر الطلب بمحتوى فاضي */
    if (coll === 'prescriptions') return null;
    return null;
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
    op: function (action, payload) { return DA.op(action, payload); },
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
        /* المدير: الفرع الأول → manager، الفرع الثاني → cashier2 */
        var mbr = (typeof window.__loginBranch === 'function') ? window.__loginBranch() : 1;
        var mmap = window.__API_BRANCH_USERS__ || {};
        u = mmap[String(mbr)] || window.__API_USER__ || '';
      } else {
        /* الصيدلي: بيكتب اسم المستخدم بنفسه في تصميم محمد */
        u = email || window.__API_USER__ || '';
        if (window.__apiUserName) { var typed = window.__apiUserName(); if (typed) u = typed; }
      }
      return DA.login(u, pass).then(function (r) {
        return load().then(function () {
          try { if (typeof window.Store.onAuth === 'function') window.Store.onAuth(DA.me()); } catch (e) {}
          return r;
        });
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
