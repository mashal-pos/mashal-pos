/* =====================================================================
   البيع الآجل في الكاشير — عميل على الحساب + حد الائتمان
   ما بيلمسش تصميم محمد: بيضيف سطر واحد فوق زر الحفظ وبيلف دالة الحفظ.
   ===================================================================== */
(function () {
  'use strict';
  var custs = [];
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return (Number(n) || 0).toFixed(2); }
  function num(n) { return Number(n) || 0; }
  function notify(msg) {
    if (window.__bridge && window.__bridge.notify) return window.__bridge.notify(msg);
    if (window.POSBridge && POSBridge.toast) return POSBridge.toast(msg);
    var t = document.createElement('div');
    t.textContent = msg;
    t.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#091326;color:#fff;padding:10px 18px;border-radius:10px;font-size:13px;font-weight:800;z-index:99999;';
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, 3200);
  }
  function stamp() { return new Date().toISOString().slice(0, 16).replace('T', ' '); }
  function store() { return window.Store; }

  function loadCustomers(cb) {
    var S = store();
    if (!S || !S.db) return;
    S.db.collection('customers').get().then(function (qs) {
      custs = [];
      qs.forEach(function (d) { var v = d.data(); v.customer_id = v.customer_id || d.id; custs.push(v); });
      fill();
      if (cb) cb();
    }).catch(function () { fill(); if (cb) cb(); });
  }
  function custById(id) { return custs.filter(function (c) { return String(c.customer_id) === String(id); })[0]; }

  function fill() {
    var sel = $('posCreditCust'); if (!sel) return;
    var cur = sel.value;
    sel.innerHTML = '<option value="">— نقدي —</option>' + custs.map(function (c) {
      return '<option value="' + esc(c.customer_id) + '">' + esc(c.name) + ' — متاح ' + money(num(c.credit_limit) - num(c.balance)) + '</option>';
    }).join('');
    if (cur) sel.value = cur;
    updateHint();
  }
  function updateHint() {
    var sel = $('posCreditCust'), hint = $('posCreditHint'); if (!sel || !hint) return;
    var c = sel.value ? custById(sel.value) : null;
    if (!c) { hint.textContent = 'الدفع نقدي'; hint.style.color = '#6B7280'; return; }
    var rem = num(c.credit_limit) - num(c.balance);
    hint.textContent = 'آجل على ' + c.name + ' — المستحق ' + money(c.balance) + ' • المتاح ' + money(rem);
    hint.style.color = rem <= 0 ? '#B42318' : '#0B7A3B';
  }

  function cartTotal() {
    var el = $('sumAfter');
    var t = el ? parseFloat(el.textContent) : NaN;
    return isNaN(t) ? 0 : t;
  }

  function applyCredit(inv, cust) {
    var S = store();
    if (!S || !inv) return;
    S.__creditBusy = true;
    if ($('posCreditCust')) { $('posCreditCust').value = ''; updateHint(); }
    var total = num(inv.total);
    var patch = { payment_method: 'credit', credit_customer_id: cust.customer_id, credit_customer_name: cust.name };
    // 1) الفاتورة في الذاكرة
    var db = S.read();
    (db.invoices || []).forEach(function (i) {
      if (String(i.invoice_no) === String(inv.invoice_no)) { i.payment_method = 'credit'; i.credit_customer_id = cust.customer_id; i.credit_customer_name = cust.name; }
    });
    cust.balance = +(num(cust.balance) + total).toFixed(2);
    (db.customers || []).forEach(function (c) { if (String(c.customer_id) === String(cust.customer_id)) c.balance = cust.balance; });
    db.notifications = db.notifications || [];
    db.notifications.unshift({
      id: 'N-CR-' + Date.now(), title: 'بيع آجل: ' + cust.name + ' (' + money(total) + ')',
      reason: 'فاتورة ' + inv.invoice_no + ' — المستحق بقى ' + money(cust.balance), branch_id: inv.branch_id || 1,
      user_id: inv.user_id || '', created_at: stamp(), type: 'credit'
    });
    db.notifications = db.notifications.slice(0, 60);
    S.write(db);
    // 2) Firestore مباشرة (الفاتورة + العميل + حركة الائتمان)
    try {
      if (inv.local_id) {
        S.db.collection('invoices').where('local_id', '==', String(inv.local_id)).get().then(function (qs) {
          qs.forEach(function (d) { S.db.collection('invoices').doc(d.id).set(patch, { merge: true }).catch(function () {}); });
        }).catch(function () { S.db.collection('invoices').doc(String(inv.invoice_no)).set(patch, { merge: true }).catch(function () {}); });
      } else {
        S.db.collection('invoices').doc(String(inv.invoice_no)).set(patch, { merge: true }).catch(function () {});
      }
      S.db.collection('customers').doc(String(cust.customer_id)).set({ balance: cust.balance }, { merge: true }).catch(function () {});
      S.db.collection('credit_tx').doc('CT-' + Date.now()).set({
        tx_id: 'CT-' + Date.now(), customer_id: cust.customer_id, type: 'charge', amount: total,
        invoice_no: inv.invoice_no, branch_id: inv.branch_id || 1, at: stamp(), user_id: inv.user_id || ''
      }).catch(function () {});
    } catch (e) {}
    S.__creditBusy = false;
    loadCustomers();
  }

  function creditSel() {
    var sel = $('posCreditCust');
    return sel && sel.value ? custById(sel.value) : null;
  }

  /* اعتراض الحفظ: (١) منع لو عدّى الحد قبل أي كتابة، (٢) لصق الآجل بعد الحفظ */
  function wrapStore() {
    var S = store();
    if (!S || !S.write || S.__creditWrapped) return;
    var origWrite = S.write;
    S.write = function (newDb) {
      if (S.__creditBusy) return origWrite.apply(this, arguments);
      var c = creditSel();
      if (!c) return origWrite.apply(this, arguments);
      // الفاتورة الجديدة بتيجي أول عنصر في المصفوفة اللي بتتكتب
      var inv = null;
      try {
        var arr = (newDb && newDb.invoices) || [];
        var today = new Date().toISOString().slice(0, 10);
        for (var i = 0; i < arr.length; i++) {
          if (String(arr[i].created_at || '').slice(0, 10) === today) { inv = arr[i]; break; }
        }
        if (!inv && arr.length) inv = arr[0];
      } catch (e) {}
      var r = origWrite.apply(this, arguments);
      if (!inv) return r;
      var done = function () { applyCredit(inv, c); };
      if (r && typeof r.then === 'function') { r.then(done, done); } else { setTimeout(done, 800); }
      return r;
    };
    S.__creditWrapped = true;
  }

  function guardClick() {
    var saveBtn = document.querySelector('[data-action="save"]');
    if (!saveBtn || saveBtn.__creditGuard) return;
    saveBtn.addEventListener('click', function (ev) {
      var c = creditSel();
      if (!c) return;
      var total = cartTotal();
      var rem = num(c.credit_limit) - num(c.balance);
      if (total > rem + 1e-9) {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        notify('مرفوض: ' + c.name + ' متبقي له ' + money(Math.max(0, rem)) + ' والمطلوب ' + money(total));
      }
    }, true);
    saveBtn.__creditGuard = true;
  }

  function mount() {
    var saveBtn = document.querySelector('[data-action="save"]');
    if (!saveBtn || $('posCreditBox')) { wrapStore(); guardClick(); return; }
    var box = document.createElement('div');
    box.id = 'posCreditBox';
    box.style.cssText = 'margin:6px 0 2px;';
    box.innerHTML = '<select id="posCreditCust" class="fld-input" style="width:100%;font-size:12px;padding:6px;border-radius:8px;">' +
      '<option value="">— نقدي —</option></select>' +
      '<div id="posCreditHint" style="font-size:10.5px;font-weight:800;margin-top:3px;color:#6B7280;">الدفع نقدي</div>';
    saveBtn.parentNode.insertBefore(box, saveBtn);
    $('posCreditCust').addEventListener('change', updateHint);
    $('posCreditCust').addEventListener('focus', function () { loadCustomers(); });
    loadCustomers();
    wrapStore();
    guardClick();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  setTimeout(mount, 1200); setTimeout(mount, 3000); setTimeout(function(){ wrapStore(); guardClick(); }, 5000); setTimeout(function(){ wrapStore(); guardClick(); }, 9000);
  window.POSCreditPay = { mount: mount, load: loadCustomers, customers: function () { return custs; } };
})();
