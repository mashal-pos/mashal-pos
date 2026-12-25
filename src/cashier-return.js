/* =====================================================================
   مرتجع من شاشة الكاشير — إضافة فقط (مفيش تعديل على تصميم محمد)
   الكاشير يعمل مرتجع لفاتورة من غير ما ينده المدير، وبحد أقصى الفاتورة الأصلية.
   السيرفر بيرفض أي كمية أكبر من المتبقي في الفاتورة (cf/worker.js — returns.write)
   ===================================================================== */
(function () {
  'use strict';
  if (window.__DATA_MODE__ !== 'api') return;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return (Number(n) || 0).toFixed(2); }
  function num(n) { return Number(n) || 0; }
  function db() { try { return Store.read() || {}; } catch (e) { return {}; } }
  function branch() {
    try { if (typeof state !== 'undefined' && state && state.branch) return Number(state.branch) || 1; } catch (e) {}
    return 1;
  }
  function toast(m, ok) { try { if (typeof notify === 'function') return notify(m); } catch (e) {} }
  function itemName(code) {
    var it = (db().items || []).filter(function (x) { return String(x.item_code) === String(code); })[0];
    return it ? it.name_ar : code;
  }
  function findInvoice(no) {
    var q = String(no || '').trim().toUpperCase();
    if (!q) return null;
    var list = (db().invoices || []);
    return list.filter(function (i) { return String(i.invoice_no || '').toUpperCase() === q; })[0] ||
      list.filter(function (i) { return String(i.invoice_no || '').toUpperCase().indexOf(q) >= 0; })[0] || null;
  }
  function alreadyReturned(invoiceNo) {
    var out = {};
    (db().returns || []).forEach(function (r) {
      if (String(r.invoice_no) !== String(invoiceNo)) return;
      var lines = r.lines || [];
      if (typeof r.lines_json === 'string') { try { lines = JSON.parse(r.lines_json); } catch (e) { lines = []; } }
      (lines || []).forEach(function (l) { out[String(l.item_code)] = (out[String(l.item_code)] || 0) + num(l.qty); });
    });
    return out;
  }
  function invoiceLines(inv) {
    var lines = inv.lines || [];
    if ((!lines || !lines.length) && typeof inv.lines_json === 'string') { try { lines = JSON.parse(inv.lines_json); } catch (e) { lines = []; } }
    return lines || [];
  }

  function renderInvoice(no) {
    var box = $('posCRetBody');
    if (!box) return;
    var inv = findInvoice(no);
    if (!inv) {
      box.innerHTML = '<div style="color:#B42318;font-weight:800;font-size:12px;">مفيش فاتورة بالرقم ده على الجهاز.</div>';
      return;
    }
    var used = alreadyReturned(inv.invoice_no);
    var lines = invoiceLines(inv);
    var rows = lines.map(function (l, i) {
      var left = num(l.qty) - num(used[String(l.item_code)]);
      if (left < 0) left = 0;
      return '<div class="perm-row" style="align-items:center;gap:6px;">' +
        '<span style="flex:1;font-size:12px;">' + esc(itemName(l.item_code)) + '<div style="font-size:10.5px;color:#5A7891;">' + money(l.unit_price) + ' ج.م × ' + num(l.qty) + ' — متبقي للإرجاع ' + left + '</div></span>' +
        '<input class="f-input" data-creq="' + i + '" type="number" step="any" min="0" max="' + left + '" value="0" style="width:80px;height:32px;text-align:center;" ' + (left <= 0 ? 'disabled' : '') + ' />' +
        '</div>';
    }).join('');
    box.innerHTML = '<div style="font-size:12px;font-weight:900;margin-bottom:6px;">فاتورة ' + esc(inv.invoice_no) + ' — ' + money(inv.total) + ' ج.م</div>' +
      rows +
      '<label class="field-label" style="display:block;margin-top:8px;">سبب المرتجع (إلزامي)</label>' +
      '<input class="f-input" id="posCRetWhy" placeholder="مثال: العميل رجّع الدوا / غلط في الصنف" style="width:100%;" />' +
      '<div id="posCRetErr" style="color:#B42318;font-size:12px;font-weight:800;min-height:16px;margin-top:6px;"></div>' +
      '<button type="button" class="modal-btn" id="posCRetSave" style="margin-top:6px;">تسجيل المرتجع وإرجاع الرصيد</button>';
  }

  function save(no) {
    var inv = findInvoice(no);
    if (!inv) return;
    var lines = invoiceLines(inv), picked = [], total = 0;
    lines.forEach(function (l, i) {
      var el = document.querySelector('[data-creq="' + i + '"]');
      var q = el ? num(el.value) : 0;
      if (q > 0) {
        picked.push({ item_code: l.item_code, qty: q, unit_price: num(l.unit_price) });
        total += q * num(l.unit_price);
      }
    });
    var err = $('posCRetErr');
    if (!picked.length) { if (err) err.textContent = 'اكتب كمية في سطر واحد على الأقل'; return; }
    var why = (($('posCRetWhy') || {}).value || '').trim();
    if (!why) { if (err) err.textContent = 'السبب إلزامي'; return; }
    var btn = $('posCRetSave');
    if (btn) { btn.disabled = true; btn.textContent = 'جارٍ التسجيل…'; }
    var ret = {
      return_no: 'R-' + branch() + '-' + Date.now().toString(36).toUpperCase(),
      invoice_no: inv.invoice_no,
      branch_id: branch(),
      lines: picked,
      total: +total.toFixed(2),
      reason: why
    };
    Store.op('returns.write', { ret: ret }).then(function () {
      try { if (typeof closeModal === 'function') closeModal(); } catch (e) {}
      toast('تم تسجيل المرتجع — ' + money(total) + ' ج.م');
      return Store.reload();
    }).then(function () {
      try { if (typeof render === 'function') render(); } catch (e) {}
    }).catch(function (e) {
      if (btn) { btn.disabled = false; btn.textContent = 'تسجيل المرتجع وإرجاع الرصيد'; }
      if (err) err.textContent = 'تعذر تسجيل المرتجع: ' + ((e && e.message) || e);
    });
  }

  function openReturn() {
    var html = '<div style="font-size:12px;color:#425B76;margin-bottom:8px;">اكتب رقم الفاتورة (أو جزء منه) واضغط «جيب الفاتورة».</div>' +
      '<div style="display:flex;gap:6px;">' +
      '<input class="f-input" id="posCRetNo" placeholder="F-001009" style="flex:1;" />' +
      '<button type="button" class="modal-btn" id="posCRetFind" style="min-width:120px;">جيب الفاتورة</button></div>' +
      '<div id="posCRetBody" style="margin-top:8px;"></div>';
    if (typeof window.openModal === 'function') window.openModal('مرتجع فاتورة — فرع ' + branch(), html);
    else {
      var ov = document.createElement('div');
      ov.className = 'modal-ov open';
      ov.innerHTML = '<div class="modal-card"><div class="card-title">مرتجع فاتورة</div>' + html + '</div>';
      document.body.appendChild(ov);
    }
  }

  /* التفويض: المودال بيتعاد بناؤه فالمعالجات لازم تكون على document */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t) return;
    if (t.id === 'posCRetBtn') { e.preventDefault(); openReturn(); return; }
    if (t.id === 'posCRetFind') {
      e.preventDefault();
      renderInvoice((($('posCRetNo') || {}).value || ''));
      return;
    }
    if (t.id === 'posCRetSave') { e.preventDefault(); save((($('posCRetNo') || {}).value || '')); return; }
  }, true);

  /* زرار «مرتجع» في نفس شريط أدوات الكاشير (بكلاسات محمد) */
  function addButton() {
    var bar = document.querySelector('.scan-toolbar');
    if (!bar || document.getElementById('posCRetBtn')) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'req-approve-btn';
    b.id = 'posCRetBtn';
    b.style.background = 'linear-gradient(180deg,#8A5A00,#6B4500)';
    b.style.borderColor = '#C9A45C';
    b.title = 'مرتجع فاتورة (بحد أقصى الفاتورة الأصلية)';
    b.innerHTML = '<span>↩ مرتجع</span>';
    bar.appendChild(b);
  }
  addButton();
  setTimeout(addButton, 900); setTimeout(addButton, 2600);
  try { if (window.Store && Store.subscribe) Store.subscribe(addButton); } catch (e) {}

  window.POSCashierReturn = { open: openReturn, find: findInvoice };
})();
