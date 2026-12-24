/* =====================================================================
   الحسابات والآجل وحد الائتمان — شاشة المدير (التقارير)
   العملاء في مجموعة customers، الحركات في credit_tx
   ===================================================================== */
(function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return (Number(n) || 0).toFixed(2); }
  function num(n) { return Number(n) || 0; }
  function db() { try { return Store.read() || {}; } catch (e) { return {}; } }
  function toast(msg, ok) {
    if (window.POSBridge && POSBridge.toast) return POSBridge.toast(msg);
    var t = document.createElement('div');
    t.textContent = msg;
    t.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:' + (ok === false ? '#B42318' : '#091326') +
      ';color:#fff;padding:10px 18px;border-radius:10px;font-size:13px;font-weight:800;z-index:99999;';
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, 3200);
  }
  function stamp() { return new Date().toISOString().slice(0, 16).replace('T', ' '); }
  function customers() { return (db().customers || []).slice(); }
  function custById(id) { return customers().filter(function (c) { return String(c.customer_id) === String(id); })[0]; }

  function check(customerId, amount) {
    var c = custById(customerId);
    if (!c) return { ok: false, reason: 'العميل مش موجود' };
    var limit = num(c.credit_limit), bal = num(c.balance), amt = num(amount);
    if (!(limit > 0)) return { ok: false, reason: 'مفيش حد ائتمان متحدد للعميل' };
    var remaining = limit - bal;
    if (amt > remaining) return { ok: false, reason: 'المبلغ أكبر من المتاح (' + money(Math.max(0, remaining)) + ')', remaining: remaining };
    return { ok: true, remaining: remaining - amt };
  }

  function render() {
    var box = $('posAccBody'); if (!box) return;
    var list = customers().sort(function (a, b) { return num(b.balance) - num(a.balance); });
    if (!list.length) { box.innerHTML = '<div class="row-meta">مفيش عملاء على الحساب. ضيف عميل من الفورم تحت.</div>'; return; }
    box.innerHTML = '<table style="width:100%;font-size:11.5px;"><thead><tr><th align="right">العميل</th><th align="right">الموبايل</th><th align="right">حد الائتمان</th><th align="right">المستحق</th><th align="right">المتاح</th><th align="right">إجراء</th></tr></thead><tbody>' +
      list.map(function (c) {
        var limit = num(c.credit_limit), bal = num(c.balance), rem = limit - bal;
        var col = rem <= 0 ? '#B42318' : (rem < limit * 0.2 ? '#B54708' : '#0B7A3B');
        return '<tr><td style="font-weight:800;">' + esc(c.name) + '</td><td>' + esc(c.phone || '—') + '</td><td>' + money(limit) + '</td><td style="font-weight:800;">' + money(bal) +
          '</td><td style="color:' + col + ';font-weight:800;">' + money(rem) + '</td><td><button type="button" class="acc-btn" data-pay="' + esc(c.customer_id) + '">دفعة</button> ' +
          '<button type="button" class="acc-btn" data-chg="' + esc(c.customer_id) + '">آجل</button> ' +
          '<button type="button" class="acc-btn" data-st="' + esc(c.customer_id) + '">كشف حساب</button></td></tr>';
      }).join('') + '</tbody></table>';
    [].slice.call(box.querySelectorAll('[data-pay]')).forEach(function (b) { b.addEventListener('click', function () { payment(b.getAttribute('data-pay')); }); });
    [].slice.call(box.querySelectorAll('[data-chg]')).forEach(function (b) { b.addEventListener('click', function () { charge(b.getAttribute('data-chg')); }); });
    [].slice.call(box.querySelectorAll('[data-st]')).forEach(function (b) { b.addEventListener('click', function () { statement(b.getAttribute('data-st')); }); });
  }

  function saveCustomer(c) {
    var d = db();
    d.customers = d.customers || [];
    var ex = d.customers.filter(function (x) { return String(x.customer_id) === String(c.customer_id); })[0];
    if (ex) { Object.keys(c).forEach(function (k) { ex[k] = c[k]; }); }
    else d.customers.push(c);
    return Store.write(d).then(function () {
      return Store.db.collection('customers').doc(c.customer_id).set(c, { merge: true });
    });
  }

  function addCustomer() {
    var name = (($('posAccName') || {}).value || '').trim();
    var phone = (($('posAccPhone') || {}).value || '').trim();
    var limit = num(($('posAccLimit') || {}).value);
    if (!name) return toast('اكتب اسم العميل', false);
    if (!(limit > 0)) return toast('حد الائتمان لازم يكون أكبر من صفر', false);
    var id = 'C-' + Date.now().toString(36).slice(-6).toUpperCase();
    saveCustomer({ customer_id: id, name: name, phone: phone, credit_limit: limit, balance: 0, created_at: stamp(), active: true })
      .then(function () {
        toast('تم إضافة العميل ' + name);
        ['posAccName', 'posAccPhone', 'posAccLimit'].forEach(function (i) { if ($(i)) $(i).value = ''; });
        render();
      }).catch(function (e) { toast('تعذر الحفظ: ' + ((e && e.code) || 'خطأ'), false); });
  }

  function logTx(rec) {
    return Store.db.collection('credit_tx').doc(rec.tx_id).set(rec).catch(function () {});
  }

  function payment(id) {
    var c = custById(id); if (!c) return;
    var raw = prompt('قيمة الدفعة من ' + c.name + ' (المستحق ' + money(c.balance) + '):', '');
    if (raw === null) return;
    var amt = num(raw);
    if (!(amt > 0)) return toast('قيمة غير صحيحة', false);
    var why = prompt('طريقة/ملاحظة الدفعة (نقدي/فودافون كاش/تحويل):', 'نقدي') || '';
    c.balance = +(num(c.balance) - amt).toFixed(2);
    saveCustomer(c).then(function () {
      return logTx({ tx_id: 'CT-' + Date.now(), customer_id: id, type: 'payment', amount: amt, note: why, at: stamp() });
    }).then(function () {
      var d = db(); d.notifications = d.notifications || [];
      d.notifications.unshift({ id: 'N-ACC-' + Date.now(), title: 'دفعة من ' + c.name + ' (' + money(amt) + ')', reason: why || 'دفعة', branch_id: 1, user_id: '', created_at: stamp(), type: 'credit' });
      d.notifications = d.notifications.slice(0, 60); Store.write(d);
      toast('تم تسجيل الدفعة — المستحق بقى ' + money(c.balance));
      render();
    }).catch(function (e) { toast('تعذر التسجيل: ' + ((e && e.code) || 'خطأ'), false); });
  }

  function charge(id) {
    var c = custById(id); if (!c) return;
    var raw = prompt('قيمة الآجل على ' + c.name + ' (المتاح ' + money(num(c.credit_limit) - num(c.balance)) + '):', '');
    if (raw === null) return;
    var amt = num(raw);
    if (!(amt > 0)) return toast('قيمة غير صحيحة', false);
    var chk = check(id, amt);
    if (!chk.ok) return toast('مرفوض: ' + chk.reason, false);
    var inv = prompt('رقم الفاتورة المرتبطة (اختياري):', '') || '';
    c.balance = +(num(c.balance) + amt).toFixed(2);
    saveCustomer(c).then(function () {
      return logTx({ tx_id: 'CT-' + Date.now(), customer_id: id, type: 'charge', amount: amt, invoice_no: inv, at: stamp() });
    }).then(function () {
      toast('تم تسجيل آجل ' + money(amt) + ' — المستحق ' + money(c.balance));
      render();
    }).catch(function (e) { toast('تعذر التسجيل: ' + ((e && e.code) || 'خطأ'), false); });
  }


  function statement(id) {
    var c = custById(id); if (!c) return;
    var box = $('posAccStmt'); if (!box) return;
    box.innerHTML = '<div class="row-meta">جاري تحميل الحركات...</div>';
    Store.db.collection('credit_tx').where('customer_id', '==', String(id)).get().then(function (qs) {
      var rows = [];
      qs.forEach(function (d) { var v = d.data(); rows.push(v); });
      rows.sort(function (a, b) { return String(a.at || '').localeCompare(String(b.at || '')); });
      var charge = 0, pay = 0;
      rows.forEach(function (r) { if (r.type === 'charge') charge += num(r.amount); else pay += num(r.amount); });
      var html = '<div class="card-title" style="margin:10px 0 4px;">كشف حساب — ' + esc(c.name) + '</div>' +
        '<div class="perm-row" style="font-weight:800;">حد الائتمان ' + money(c.credit_limit) + ' • إجمالي الآجل ' + money(charge) +
        ' • إجمالي المدفوع ' + money(pay) + ' • المستحق ' + money(num(c.balance)) + '</div>';
      if (!rows.length) html += '<div class="row-meta">مفيش حركات مسجلة على العميل.</div>';
      else html += '<table style="width:100%;font-size:11.5px;margin-top:6px;"><thead><tr><th align="right">التاريخ</th><th align="right">النوع</th><th align="right">المبلغ</th><th align="right">المستند/ملاحظة</th></tr></thead><tbody>' +
        rows.map(function (r) {
          var isChg = r.type === 'charge';
          return '<tr><td>' + esc(r.at || '') + '</td><td>' + (isChg ? 'آجل' : 'دفعة') + '</td><td style="font-weight:800;color:' + (isChg ? '#B42318' : '#0B7A3B') + ';">' +
            money(r.amount) + '</td><td>' + esc(r.invoice_no || r.note || '') + '</td></tr>';
        }).join('') + '</tbody></table>';
      html += '<button type="button" class="btn-main btn-green" id="posAccStmtPrint" style="margin-top:8px;">طباعة كشف الحساب</button>';
      box.innerHTML = html;
      if ($('posAccStmtPrint')) $('posAccStmtPrint').addEventListener('click', function () { printStatement(c, rows, charge, pay); });
    }).catch(function (e) { box.innerHTML = '<div class="row-meta">تعذر تحميل الحركات: ' + esc((e && e.code) || 'خطأ') + '</div>'; });
  }

  function printStatement(c, rows, charge, pay) {
    var w = window.open('', '_blank');
    if (!w) return toast('المتصفح منع فتح نافذة الطباعة', false);
    var body = rows.map(function (r) {
      var isChg = r.type === 'charge';
      return '<tr><td>' + esc(r.at || '') + '</td><td>' + (isChg ? 'آجل' : 'دفعة') + '</td><td>' + money(r.amount) + '</td><td>' + esc(r.invoice_no || r.note || '') + '</td></tr>';
    }).join('');
    w.document.write('<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>كشف حساب ' + esc(c.name) + '</title>' +
      '<style>body{font-family:Tahoma,Arial,sans-serif;padding:18px;color:#091326;}h1{font-size:18px;margin:0 0 4px;}table{width:100%;border-collapse:collapse;font-size:12px;}th,td{border:1px solid #ccc;padding:5px;text-align:right;}th{background:#F3F4F6;}.sum{margin:10px 0;font-weight:800;font-size:13px;}@media print{button{display:none;}}</style></head><body>' +
      '<h1>صيدليات د. هاني مشعل — كشف حساب عميل</h1>' +
      '<div class="sum">العميل: ' + esc(c.name) + ' • الموبايل: ' + esc(c.phone || '—') + ' • التاريخ: ' + stamp() + '</div>' +
      '<div class="sum">حد الائتمان: ' + money(c.credit_limit) + ' • إجمالي الآجل: ' + money(charge) + ' • إجمالي المدفوع: ' + money(pay) + ' • المستحق: ' + money(num(c.balance)) + '</div>' +
      '<table><thead><tr><th>التاريخ</th><th>النوع</th><th>المبلغ</th><th>المستند/ملاحظة</th></tr></thead><tbody>' + body + '</tbody></table>' +
      '<p style="font-size:11px;color:#555;margin-top:14px;">هذا الكشف صادر من نظام صيدليات د. هاني مشعل.</p>' +
      '<button onclick="window.print()">طباعة</button></body></html>');
    w.document.close();
  }

  function mount() {
    var scr = $('scr-reports'); if (!scr || $('posAccCard')) return;
    var card = document.createElement('div');
    card.className = 'card'; card.id = 'posAccCard';
    card.innerHTML = '<div class="card-title">الحسابات والآجل</div>' +
      '<div class="row-meta" style="margin-bottom:6px;">حد ائتمان لكل عميل، المستحق والمتاح، ودفعات. البيع الآجل بيتوقف لو عدّى الحد.</div>' +
      '<div id="posAccBody"></div>' +
      '<div id="posAccStmt"></div>' +
      '<div class="fld-label" style="margin-top:10px;">عميل جديد</div>' +
      '<input class="fld-input" id="posAccName" placeholder="اسم العميل" />' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:6px;">' +
      '<input class="fld-input" id="posAccPhone" placeholder="الموبايل" />' +
      '<input class="fld-input" id="posAccLimit" type="number" step="any" placeholder="حد الائتمان" /></div>' +
      '<button type="button" class="btn-main btn-green" id="posAccAdd" style="margin-top:8px;">إضافة عميل</button>';
    scr.appendChild(card);
    var st = document.createElement('style');
    st.textContent = '#posAccBody{overflow-x:auto;}#posAccBody table{min-width:420px;}#posAccBody th,#posAccBody td{white-space:nowrap;padding:3px 4px;}.acc-btn{border:1px solid #091326;background:#fff;color:#091326;border-radius:6px;padding:2px 7px;font-size:10.5px;font-weight:800;cursor:pointer;}';
    document.head.appendChild(st);
    $('posAccAdd').addEventListener('click', addCustomer);
    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  setTimeout(mount, 800); setTimeout(mount, 2500);
  window.POSCredit = { check: check, mount: mount, render: render, add: addCustomer };
})();
