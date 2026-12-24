/* =====================================================================
   طبقة المزامنة — Firestore
   نفس عقد store-local: read() متزامنة من كاش، write(db)، subscribe(fn)، hydrate().
   كولكشنز منفصلة: items / stock / orders / invoices / notifications / shifts
   وثيقة meta/app فيها locked و next_inv_seq و users.
   ===================================================================== */
(function () {
  'use strict';

  var cfg = window.__FIREBASE_CONFIG__;
  if (!cfg || typeof firebase === 'undefined' || !firebase.initializeApp) {
    console.error('Firestore config/SDK missing');
    return;
  }
  var CUST = !!window.__CUSTOMER_MODE__;
  var app;
  if (CUST) {
    app = (firebase.apps || []).filter(function (a) { return a.name === 'customer'; })[0];
    if (!app) app = firebase.initializeApp(cfg, 'customer');
  } else {
    if (!firebase.apps || !firebase.apps.length) firebase.initializeApp(cfg);
    app = firebase.app();
  }

  var auth = firebase.auth(app);
  var db = firebase.firestore(app);

  try { db.settings({ ignoreUndefinedProperties: true }); } catch (e) {}
  var persistenceReady = db.enablePersistence({ synchronizeTabs: true }).catch(function (err) {
    console.warn('[store] persistence:', err && err.code);
  });

  var COLLS = CUST ? ['items', 'stock', 'orders'] : ['items', 'stock', 'orders', 'invoices', 'notifications', 'shifts', 'staff'];
  var cache = { items: {}, stock: {}, orders: {}, invoices: {}, notifications: {}, shifts: {}, staff: {}, meta: {} };
  var listeners = [];
  var loaded = { meta: false };
  COLLS.forEach(function (c) { loaded[c] = false; });
  var readyResolve, ready = new Promise(function (r) { readyResolve = r; });
  var numbering = false;

  /* ---------- مفاتيح الوثائق ---------- */
  function docId(coll, o) {
    if (coll === 'items') return String(o.item_code);
    if (coll === 'stock') return String(o.item_code) + '__' + String(o.branch_id) + '__' + String(o.batch_no || '');
    if (coll === 'orders') return 'o-' + String(o.order_no);
    if (coll === 'invoices') return String(o.invoice_no);
    if (coll === 'notifications') return String(o.id);
    if (coll === 'shifts') return String(o.shift_id);
    if (coll === 'staff') return String(o.user_id);
    return null;
  }

  /* ---------- تجميع العقد من الكولكشنز ---------- */
  function clone(o) { try { return JSON.parse(JSON.stringify(o)); } catch (e) { return o; } }
  function values(map) { return Object.keys(map).map(function (k) { return clone(map[k]); }); }
  function assemble() {
    var meta = cache.meta || {};
    var out = {
      items: values(cache.items),
      stock: values(cache.stock),
      orders: values(cache.orders).sort(function (a, b) { return Number(b.order_no) - Number(a.order_no); }),
      invoices: values(cache.invoices).sort(function (a, b) { return String(b.created_at || '').localeCompare(String(a.created_at || '')); }),
      notifications: values(cache.notifications).sort(function (a, b) { return String(b.created_at || '').localeCompare(String(a.created_at || '')); }),
      shifts: values(cache.shifts),
      users: (Object.keys(cache.staff || {}).length ? values(cache.staff) : (meta.users || [])),
      locked: meta.locked || { 1: false, 2: false },
      next_inv_seq: Number(meta.next_inv_seq || 1001)
    };
    return out;
  }
  function hydrate() {
    var snap = assemble();
    cache.view = snap;
    listeners.forEach(function (f) { try { f(snap); } catch (e) {} });
  }

  /* ---------- مستمعو اللقطات (تبدأ بعد الدخول) ---------- */
  var unsubs = [];
  function stopListeners() {
    unsubs.forEach(function (f) { try { f(); } catch (e) {} });
    unsubs = [];
    COLLS.forEach(function (c) { loaded[c] = false; });
    loaded.meta = false;
  }
  function startListeners() {
    COLLS.forEach(function (coll) {
      var ref = db.collection(coll);
      if (CUST && coll === 'orders') {
        var uid = auth.currentUser && auth.currentUser.uid;
        if (!uid) { loaded.orders = true; maybeReady(); return; }
        ref = ref.where('customer_uid', '==', uid);
      }
      var un = ref.onSnapshot(function (qs) {
        var next = {};
        qs.forEach(function (d) { next[d.id] = d.data(); });
        cache[coll] = next;
        loaded[coll] = true;
        hydrate();
        maybeReady();
      }, function (err) { console.warn('[store] snapshot ' + coll, err && err.code); });
      unsubs.push(un);
    });
    unsubs.push(db.collection('meta').doc('app').onSnapshot(function (d) {
      cache.meta = d.exists ? d.data() : {};
      loaded.meta = true;
      hydrate();
      maybeReady();
    }, function (err) { console.warn('[store] snapshot meta', err && err.code); }));
  }

  var migrated = false;
  function migrateUsers() {
    if (migrated || CUST) return;
    migrated = true;
    var legacy = (cache.meta && cache.meta.users) || [];
    if (!legacy.length || Object.keys(cache.staff || {}).length) return;
    var batch = db.batch();
    legacy.forEach(function (u) {
      if (!u || !u.user_id) return;
      batch.set(db.collection('staff').doc(String(u.user_id)), strip(u), { merge: true });
    });
    batch.commit().then(function () { console.log('[store] users → staff migrated'); })
      .catch(function (e) { console.warn('[store] migrate users', e && e.code); });
  }
  function maybeReady() {
    var ok = COLLS.every(function (c) { return loaded[c]; }) && loaded.meta;
    if (ok) { readyResolve(true); migrateUsers(); }
  }

  /* ---------- العقد العام ---------- */
  function read() {
    if (cache.view) return cache.view;
    cache.view = assemble();
    return cache.view;
  }
  function subscribe(fn) { if (typeof fn === 'function' && listeners.indexOf(fn) < 0) listeners.push(fn); }

  function strip(o) {
    var c = {};
    Object.keys(o || {}).forEach(function (k) {
      if (k.charAt(0) === '_') return;
      if (o[k] === undefined) return;
      c[k] = o[k];
    });
    return c;
  }

  function commitOps(ops) {
    var chain = Promise.resolve();
    for (var i = 0; i < ops.length; i += 400) {
      chain = chain.then(function (chunk) {
        return function () {
          var batch = db.batch();
          chunk.forEach(function (op) { op(batch); });
          return batch.commit();
        };
      }(ops.slice(i, i + 400)));
    }
    return chain;
  }

  /* ---------- كتابة الفروق ---------- */
  function write(newDb) {
    var ops = [];
    var prevCount = 0;
    COLLS.forEach(function (coll) {
      var arr = (Array.isArray(newDb[coll]) ? newDb[coll] : []).filter(function (o) { return !o._placeholder; });
      var nextIds = {};
      arr.forEach(function (o) {
        var id = docId(coll, o);
        if (!id) return;
        nextIds[id] = true;
        var prev = cache[coll][id];
        var data = strip(o);
        if (!prev || JSON.stringify(prev) !== JSON.stringify(data)) {
          ops.push(function (b) { b.set(db.collection(coll).doc(id), data, { merge: true }); });
        }
      });
      // ملاحظة: مفيش حذف تلقائي. الحذف بيحصل بدالة صريحة (deleteDoc) عشان
      // أي snapshot ناقص من جهاز لسه بيحمّل ما يمسحش بيانات السيرفر.
      prevCount += arr.length;
    });

    var usersArr = Array.isArray(newDb.users) ? newDb.users : [];
    if (usersArr.length) {
      usersArr.forEach(function (u) {
        var uid2 = String(u.user_id || '');
        if (!uid2) return;
        var prevU = cache.staff[uid2];
        var dataU = strip(u);
        if (!prevU || JSON.stringify(prevU) !== JSON.stringify(dataU)) {
          ops.push(function (b) { b.set(db.collection('staff').doc(uid2), dataU, { merge: true }); });
        }
      });
      var mapU = {};
      usersArr.forEach(function (u) { if (u.user_id) mapU[String(u.user_id)] = strip(u); });
      cache.staff = mapU;
    }

    var meta = {
      locked: newDb.locked || { 1: false, 2: false },
      next_inv_seq: Number(newDb.next_inv_seq || 1001)
    };
    if (JSON.stringify(cache.meta || {}) !== JSON.stringify(meta)) {
      ops.push(function (b) { b.set(db.collection('meta').doc('app'), meta, { merge: true }); });
    }

    // تحديث الكاش محليًا فورًا (الشاشة ما تستناش الشبكة)
    COLLS.forEach(function (coll) {
      var arr = (Array.isArray(newDb[coll]) ? newDb[coll] : []).filter(function (o) { return !o._placeholder; });
      var map = {};
      arr.forEach(function (o) { var id = docId(coll, o); if (id) map[id] = strip(o); });
      cache[coll] = map;
    });
    cache.meta = meta;
    cache.view = null;
    hydrate();
    backup(newDb);

    return commitOps(ops).then(function () { return assignNumbers(); }).catch(function (err) {
      console.warn('[store] write', err && err.code, err && err.message);
      if (Store.onError) Store.onError('تعذرت المزامنة مع السيرفر — البيانات محفوظة محليًا وستُرسل عند رجوع الشبكة');
      return assignNumbers();
    });
  }

  /* ---------- ترقيم الفواتير عبر transaction ---------- */
  function pendingInvoices(snap) {
    return (snap.invoices || []).filter(function (i) { return i.pending_number; })
      .sort(function (a, b) { return String(a.created_at || '').localeCompare(String(b.created_at || '')); });
  }

  function assignNumbers() {
    if (numbering) return Promise.resolve();
    var pend = pendingInvoices(read());
    if (!pend.length) return Promise.resolve();
    if (!navigator.onLine) return Promise.resolve();
    numbering = true;
    var metaRef = db.collection('meta').doc('app');
    return db.runTransaction(function (tx) {
      return tx.get(metaRef).then(function (snap) {
        var seq = Number((snap.exists && snap.data().next_inv_seq) || 1001);
        pend.forEach(function (inv) {
          var no = 'F-' + String(seq).padStart(6, '0');
          seq += 1;
          var data = strip(inv);
          data.invoice_no = no;
          data.pending_number = false;
          data.numbered_at = new Date().toISOString();
          tx.set(db.collection('invoices').doc(no), data, { merge: true });
          tx.delete(db.collection('invoices').doc(String(inv.invoice_no)));
        });
        tx.set(metaRef, { next_inv_seq: seq }, { merge: true });
      });
    }).then(function () {
      numbering = false;
      hydrate();
      return true;
    }).catch(function (err) {
      numbering = false;
      console.warn('[store] numbering', err && err.code);
      return false;
    });
  }

  /* ---------- نسخة احتياطية محلية متجددة ---------- */
  var BK_KEY = 'meshaal_backup_v1';
  var lastBackup = 0;
  function backup(snap) {
    var now = Date.now();
    if (now - lastBackup < 4000) return;
    lastBackup = now;
    try {
      var prev = JSON.parse(localStorage.getItem(BK_KEY) || '[]');
      prev.unshift({ at: new Date().toISOString(), data: snap });
      localStorage.setItem(BK_KEY, JSON.stringify(prev.slice(0, 3)));
    } catch (e) {
      try { localStorage.setItem(BK_KEY, JSON.stringify([{ at: new Date().toISOString(), data: snap }])); } catch (e2) {}
    }
  }
  function exportBackup() { return JSON.stringify(read(), null, 2); }

  window.addEventListener('online', function () { assignNumbers(); });

  var Store = {
    key: 'meshaal_contract_v1',
    backend: 'firestore',
    read: read,
    write: write,
    subscribe: subscribe,
    hydrate: function (s) { cache.view = s || null; hydrate(); },
    onError: null,
    ready: ready,
    readyState: function () { return COLLS.every(function (c) { return loaded[c]; }) && loaded.meta; },
    assignNumbers: assignNumbers,
    deleteDoc: function (coll, id) { return db.collection(coll).doc(id).delete(); },
    exportBackup: exportBackup,
    db: db,
    auth: auth
  };
  window.Store = Store;

  /* ---------- طبقة المصادقة ---------- */
  window.Auth = {
    signIn: function (email, pass) { return auth.signInWithEmailAndPassword(email, pass); },
    signOut: function () { return auth.signOut(); },
    currentUser: function () { return auth.currentUser; },
    onChange: function (fn) { return auth.onAuthStateChanged(fn); }
  };

  /* ---------- الدخول: إيميل/باسورد مع حفظ الجلسة على الجهاز ---------- */
  var persistenceSet = auth.setPersistence(firebase.auth.Auth.Persistence.LOCAL).catch(function (e) {
    console.warn('[auth] persistence', e && e.code);
  });

  var started = false, lastUid = null;
  function onUser(u) {
    Store.user = u || null;
    var uidNow = u ? u.uid : null;
    if (uidNow !== lastUid) { lastUid = uidNow; if (started) { started = false; stopListeners(); } }
    if (u && !started) {
      started = true;
      startListeners();
      if (!CUST) {
        // تحميل مضمون لقائمة الموظفين (مستقلة عن ترتيب المستمعين)
        db.collection('staff').get().then(function (qs) {
          var m = {};
          qs.forEach(function (d) { m[d.id] = d.data(); });
          if (Object.keys(m).length) { cache.staff = m; loaded.staff = true; hydrate(); maybeReady(); }
        }).catch(function (e) { console.warn('[store] staff fetch', e && e.code); });
      }
    }
    if (!u) readyResolve(false);
    if (typeof Store.onAuth === 'function') { try { Store.onAuth(u); } catch (e) {} }
  }
  auth.onAuthStateChanged(onUser);

  Store.signIn = function (email, pass) {
    return persistenceSet.then(function () { return auth.signInWithEmailAndPassword(email, pass); });
  };
  Store.signOut = function () { started = false; return auth.signOut(); };
  Store.signInAnon = function () {
    return persistenceSet.then(function () { return auth.signInAnonymously(); });
  };
  Store.user = null;
})();
