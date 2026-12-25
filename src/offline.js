/* =====================================================================
   وضع أوفلاين — كاش محلي + طابور عمليات + مزامنة عند رجوع النت
   بيشتغل على الصفحات التلاتة، وبيتعاون مع api-store (Store.offline).
   ===================================================================== */
(function () {
  'use strict';
  if (window.__DATA_MODE__ !== 'api') return;

  var CACHE_KEY = 'pos_cache_v1';       // آخر مزامنة ناجحة
  var OUTBOX_KEY = 'pos_outbox_v1';     // عمليات لسه ما اترفعتش
  var SEQ_KEY = 'pos_offline_seq_v1';   // عدّاد أرقام الفواتير الأوفلاين

  function readJSON(k, def) {
    try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : def; } catch (e) { return def; }
  }
  function writeJSON(k, v) {
    try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; }
  }
  function nowISO() { return new Date().toISOString(); }
  function uid() {
    return 'Q-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2, 8).toUpperCase();
  }

  var Off = {
    /* ---------- الكاش ---------- */
    saveCache: function (data) {
      if (!data) return;
      var payload = { at: nowISO(), user: null, data: null };
      try { payload.user = JSON.parse(localStorage.getItem('mashal_api_user') || 'null'); } catch (e) {}
      payload.data = data;
      writeJSON(CACHE_KEY, payload);
    },
    loadCache: function () {
      var c = readJSON(CACHE_KEY, null);
      return c && c.data ? c.data : null;
    },
    cacheAge: function () {
      var c = readJSON(CACHE_KEY, null);
      if (!c || !c.at) return null;
      return Math.round((Date.now() - new Date(c.at).getTime()) / 60000);
    },

    /* ---------- الطابور ---------- */
    queue: function () { return readJSON(OUTBOX_KEY, []) || []; },
    size: function () { return Off.queue().length; },
    enqueue: function (action, payload) {
      var q = Off.queue();
      /* idem: مفتاح ثابت لكل عنصر من لحظة إضافته — السيرفر بيرفض أي عنصر اتسجل بنفس المفتاح */
      var item = { id: uid(), idem: 'I-' + Date.now().toString(36).toUpperCase() + '-' + Math.random().toString(36).slice(2, 10).toUpperCase(), action: action, payload: payload, ts: nowISO(), tries: 0 };
      q.push(item);
      writeJSON(OUTBOX_KEY, q);
      try { window.dispatchEvent(new CustomEvent('pos-outbox', { detail: { size: q.length } })); } catch (e) {}
      return item;
    },
    remove: function (id) {
      var q = Off.queue().filter(function (x) { return x.id !== id; });
      writeJSON(OUTBOX_KEY, q);
      try { window.dispatchEvent(new CustomEvent('pos-outbox', { detail: { size: q.length } })); } catch (e) {}
    },
    update: function (id, patch) {
      var q = Off.queue().map(function (x) { return x.id === id ? Object.assign({}, x, patch) : x; });
      writeJSON(OUTBOX_KEY, q);
    },

    /* ---------- رقم فاتورة أوفلاين ----------
       نطاق محجوز لكل فرع: F-9<branch><6 أرقام> — مستحيل يتعارض مع أرقام السيرفر
       (F-00xxxx) ولا مع فرع تاني، ومحتاجش أي تدخل يدوي. */
    nextOfflineInvoiceNo: function (branch) {
      var b = Number(branch) === 2 ? 2 : 1;
      var all = readJSON(SEQ_KEY, {}) || {};
      var cur = Number(all[String(b)] || 0) + 1;
      all[String(b)] = cur;
      writeJSON(SEQ_KEY, all);
      return 'F-9' + b + String(cur).padStart(6, '0');
    },
    offlineSeq: function (branch) {
      var all = readJSON(SEQ_KEY, {}) || {};
      return Number(all[String(branch)] || 0);
    },

    /* ---------- رفع الطابور ---------- */
    flushing: false,
    flush: function (store) {
      var S = store || window.Store;
      if (Off.flushing || !S || !S.op) return Promise.resolve({ done: 0 });
      if (typeof navigator !== 'undefined' && navigator.onLine === false) return Promise.resolve({ done: 0, offline: true });
      /* مفيش جلسة → ما نرفعش باسم مجهول؛ نستنى الدخول */
      var tk = '';
      try { tk = localStorage.getItem('mashal_api_token') || ''; } catch (e) {}
      if (!tk) return Promise.resolve({ done: 0, noAuth: true });
      var q = Off.queue();
      if (!q.length) return Promise.resolve({ done: 0 });
      Off.flushing = true;
      var done = 0, failed = 0;

      function step(i) {
        if (i >= q.length) return Promise.resolve();
        var item = q[i];
        return Promise.resolve(S.op(item.action, item.payload, { fromQueue: true, idem: item.idem || item.id })).then(function () {
          Off.remove(item.id);
          done++;
        }).catch(function (e) {
          /* رقم فاتورة مستخدم على السيرفر: نعيد الترقيم بنطاق الأوفلاين ونحاول تاني */
          if (item.action === 'invoices.write' && e && e.status === 409 && item.payload && item.payload.invoice) {
            var inv = item.payload.invoice;
            var nb = Number(inv.branch_id) || 1;
            var oldNo = inv.invoice_no;
            inv.invoice_no = Off.nextOfflineInvoiceNo(nb);
            Off.update(item.id, { payload: item.payload });
            Off.logConflict(item, { message: 'رقم ' + oldNo + ' كان مستخدم — اتحوّل لـ' + inv.invoice_no });
            return Promise.resolve(S.op(item.action, item.payload, { fromQueue: true, idem: item.idem || item.id })).then(function () {
              Off.remove(item.id);
              done++;
            });
          }
          var status = e && e.status;
          // رفض منطقي من السيرفر (بيانات غلط) → مانعلقش الطابور، بنسجله ونكمّل
          if (status && status >= 400 && status < 500 && status !== 401) {
            Off.remove(item.id);
            failed++;
            try {
              Off.logConflict(item, e);
            } catch (e2) {}
          } else {
            // مشكلة شبكة/سيرفر → نوقف ونحاول بعدين
            Off.update(item.id, { tries: (item.tries || 0) + 1, last_error: String(e && e.message || e) });
            throw e;
          }
        }).then(function () { return step(i + 1); });
      }

      return step(0).catch(function () { /* اتنقل للشبكة */ }).then(function () {
        Off.flushing = false;
        if (done) {
          try { window.dispatchEvent(new CustomEvent('pos-synced', { detail: { done: done } })); } catch (e) {}
          if (S.reload) return Promise.resolve(S.reload()).then(function () { return { done: done, failed: failed }; });
        }
        return { done: done, failed: failed, left: Off.size() };
      });
    },

    logConflict: function (item, err) {
      var arr = readJSON('pos_conflicts_v1', []) || [];
      arr.unshift({ id: item.id, action: item.action, payload: item.payload, error: String(err && err.message || err), at: nowISO() });
      writeJSON('pos_conflicts_v1', arr.slice(0, 50));
    },
    conflicts: function () { return readJSON('pos_conflicts_v1', []) || []; },

    /* ---------- الحالة ---------- */
    isOnline: function () { return (typeof navigator === 'undefined') ? true : navigator.onLine !== false; }
  };

  window.POSOffline = Off;

  /* مزامنة تلقائية أول ما النت يرجع */
  window.addEventListener('online', function () {
    setTimeout(function () {
      var S = window.Store;
      if (S && S.offline && S.reload) {
        Promise.resolve(S.reload()).then(function () { return Off.flush(S); }).catch(function () {});
      } else {
        Off.flush(S);
      }
    }, 1200);
  });
  setInterval(function () {
    if (Off.size() && Off.isOnline()) Off.flush();
  }, 30000);
})();
