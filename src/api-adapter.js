/* =====================================================================
   طبقة البيانات الموحّدة (Adapter) — الواجهة بتتكلم مع DA بس
   التنفيذ الحالي: Firebase. التنفيذ الجديد: Cloudflare Worker + D1.
   ===================================================================== */
(function () {
  'use strict';
  var BASE = window.__API_BASE__ || '';
  var TOKEN_KEY = 'mashal_api_token';
  var USER_KEY = 'mashal_api_user';
  var COLLS = ['items', 'stock', 'invoices', 'orders', 'prescriptions', 'returns', 'deficits', 'notifications', 'shifts', 'staff', 'customers', 'suppliers', 'purchases', 'purchase_returns', 'meta'];

  /* العمليات المدعومة على السيرفر (الـWorker) */
  var CAPS = {
    'items.write': true, 'items.price': true,
    'invoices.write': true, 'invoices.delete': true,
    'orders.write': true, 'returns.write': true,
    'staff.write': true, 'deficits.settle': true,
    'stock.write': true, 'notifications.write': true, 'shifts.write': true, 'meta.write': true,
    'suppliers.write': true, 'purchases.write': true, 'purchases.return': true, 'stocktakes.write': true, 'narcotics.write': true
  };

  function token() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }
  function setToken(t) { try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch (e) {} }
  function user() { try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch (e) { return null; } }
  function setUser(u) { try { u ? localStorage.setItem(USER_KEY, JSON.stringify(u)) : localStorage.removeItem(USER_KEY); } catch (e) {} }

  function req(path, opts) {
    opts = opts || {};
    var headers = { 'content-type': 'application/json' };
    if (token()) headers.authorization = 'Bearer ' + token();
    return fetch(BASE + path, {
      method: opts.method || 'GET',
      headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (r) {
      return r.text().then(function (txt) {
        var body = null;
        try { body = txt ? JSON.parse(txt) : null; } catch (e) { body = { raw: txt }; }
        if (!r.ok) {
          if (r.status === 401 && token() && !opts.skipAuthReset) {
            // التوكن باطل: امسحه وروّح لشاشة الدخول بدل ما نعرض أصفار
            setToken(''); setUser(null);
            try { window.__apiAuthLost = true; if (window.Store) window.Store.authLost = true; } catch (e) {}
            setTimeout(function () { try { location.reload(); } catch (e) {} }, 200);
          }
          var err = new Error((body && (body.error || body.message)) || ('HTTP ' + r.status));
          err.status = r.status; err.body = body;
          throw err;
        }
        return body;
      });
    });
  }

  /* ---------- Firebase (التنفيذ الحالي) ---------- */
  var firebaseImpl = {
    mode: 'firebase',
    getAll: function () { return Promise.resolve(window.Store ? Store.read() : {}); },
    getOne: function (coll, id) {
      var d = window.Store ? Store.read() : {};
      return Promise.resolve((d[coll] || []).filter(function (x) { return String(x.id || x.item_code || x.invoice_no || x.order_no) === String(id); })[0] || null);
    },
    write: function (db) { return Promise.resolve(window.Store ? Store.write(db) : null); },
    op: function (action, payload) {
      // في وضع Firebase العمليات بتتنفذ محليًا وبعدين Store.write
      return Promise.reject(new Error('op غير مدعوم في وضع Firebase — استخدم write'));
    },
    login: function (email, pass) { return window.Auth ? Auth.signIn(email, pass) : Promise.reject(new Error('لا يوجد Auth')); },
    logout: function () { return window.Auth ? Auth.signOut() : Promise.resolve(); },
    exportAll: function () { return window.Store && Store.exportBackup ? Store.exportBackup() : Promise.resolve(null); },
    supports: function (action) { return action ? true : true; }
  };

  /* ---------- Cloudflare API (التنفيذ الجديد) ---------- */
  var apiImpl = {
    mode: 'api',
    login: function (username, password) {
      return req('/api/login', { method: 'POST', body: { username: username, password: password }, skipAuthReset: true })
        .then(function (r) { setToken(r.token); setUser(r.user || null); return r; });
    },
    logout: function () {
      var hadToken = !!token();
      // إبلاغ السيرفر الأول (لو مدعوم)، وبعدين مسح التوكن محليًا في كل الحالات
      var call = hadToken ? req('/api/logout', { method: 'POST', body: {} }).catch(function () { return null; }) : Promise.resolve(null);
      return call.then(function () { setToken(''); setUser(null); return { ok: true }; });
    },
    me: function () { return user(); },
    getAll: function () {
      return req('/api/sync').then(function (resp) {
        var data = (resp && resp.data) ? resp.data : resp;   // الـWorker بيرجع {user, data:{...}}
        var out = {};
        COLLS.forEach(function (c) {
          var raw = data[c];
          var rows = Array.isArray(raw) ? raw
            : (raw && typeof raw === 'object' ? Object.keys(raw).map(function (k) { return { k: k, v: raw[k] }; }) : []);
          out[c] = rows.map(function (r) {
            var o = {};
            Object.keys(r).forEach(function (k) { o[k] = r[k]; });
            // lines_json جاي نص من D1 — لازم يتفكك عشان شاشة المرتجع والتقارير
            if ((c === 'invoices' || c === 'orders') && typeof o.lines_json === 'string' && o.lines_json) {
              try { o.lines = JSON.parse(o.lines_json); } catch (e) { o.lines = []; }
            }
            if (Array.isArray(o.lines) === false && o.lines_json) o.lines = [];
            if (c === 'items' && o.item_code) o._id = o.item_code;
            if (c === 'stock' && o.id) o._id = o.id;
            if (c === 'meta') o = { k: r.k, v: r.v };
            return o;
          });
        });
        if (!out.meta || !out.meta.length) out.meta = [];
        return out;
      });
    },
    getOne: function (coll, id) {
      return apiImpl.getAll().then(function (d) {
        return (d[coll] || []).filter(function (x) { return String(x._id || x.id || x.item_code) === String(id); })[0] || null;
      });
    },
    write: function (db) { return Promise.reject(new Error('write ممنوع في وضع API — استخدم op')); },
    op: function (action, payload, opts) {
      if (!CAPS[action]) return Promise.reject(new Error('العملية ' + action + ' مش مدعومة على السيرفر بعد'));
      // الـWorker بيقرأ حقول العملية على المستوى الأعلى: {action:'invoices.write', invoice:{...}}
      var body = { action: action };
      if (payload && typeof payload === 'object') { Object.keys(payload).forEach(function (k) { body[k] = payload[k]; }); }
      // مفتاح منع التكرار: بيتبعت مع عناصر الطابور بس
      if (opts && opts.idem) body.idem = String(opts.idem);
      return req('/api/op', { method: 'POST', body: body });
    },
    exportAll: function () { return req('/api/export'); },
    supports: function (action) { return !!CAPS[action]; }
  };

  var impl = (window.__DATA_MODE__ === 'api') ? apiImpl : firebaseImpl;

  window.DA = {
    mode: impl.mode,
    getAll: function () { return impl.getAll(); },
    getOne: function (c, i) { return impl.getOne(c, i); },
    write: function (db) { return impl.write(db); },
    op: function (a, p, o) { return impl.op(a, p, o); },
    login: function (u, p) { return impl.login(u, p); },
    logout: function () { return impl.logout(); },
    me: function () { return impl.me ? impl.me() : null; },
    exportAll: function () { return impl.exportAll(); },
    supports: function (a) { return impl.supports(a); },
    COLLS: COLLS
  };
})();
