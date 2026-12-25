/* =====================================================================
   فتح/قفل الوردية — شاشة الكاشير (إضافة فقط، مفيش تغيير في تصميم محمد)
   المشكلة: زرار «الوردية» كان بيبني فورم إغلاق دايمًا بقيم افتراضية،
   ومفيش أي مكان يفتح وردية — فالسيرفر كان بيرفض البيع.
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
  function toast(m) { try { if (typeof notify === 'function') return notify(m); } catch (e) {} }
  function openShift() {
    var b = branch();
    return (db().shifts || []).filter(function (s) {
      return Number(s.branch_id) === b && (!s.closed_at || String(s.closed_at) === 'null');
    })[0] || null;
  }
  /* وقت موحّد: الوردية بتتخزن بتوقيت القاهرة «YYYY-MM-DD HH:mm»،
     والفواتير بتتخزن ISO بـUTC — مقارنة النص كانت بتعدّي أي فاتورة في نفس اليوم. */
  function ts(v) {
    var s = String(v || '').trim();
    if (!s) return 0;
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s)) s = s.replace(' ', 'T') + ':00+02:00';
    var t = Date.parse(s);
    return isFinite(t) ? t : 0;
  }
  function cashSales(sh) {
    var d = db(), startMs = ts(sh && sh.opened_at), cash = 0, count = 0;
    (d.invoices || []).forEach(function (inv) {
      if (String(inv.branch_id) !== String(sh.branch_id)) return;
      if (startMs && ts(inv.created_at) < startMs - 60000) return;
      if (String(inv.payment_method || 'cash').toLowerCase().indexOf('cash') < 0 && String(inv.payment_method || '') !== 'نقدي') return;
      cash += num(inv.total); count++;
    });
    return { cash: cash, count: count };
  }
  function newShiftId(b) { return 'SH-' + b + '-' + Date.now().toString(36).toUpperCase(); }

  function modal(title, html) {
    if (typeof window.openModal === 'function') return window.openModal(title, html);
    /* احتياطي لو الدالة مش متاحة */
    var ov = document.createElement('div');
    ov.className = 'modal-ov open';
    ov.id = 'posShiftOv';
    ov.innerHTML = '<div class="modal-card"><div class="card-title">' + esc(title) + '</div>' + html + '</div>';
    document.body.appendChild(ov);
  }
  function closeModal() { try { if (typeof window.closeModal === 'function') window.closeModal(); } catch (e) {} var o = $('posShiftOv'); if (o) o.remove(); }

  function openForm() {
    var b = branch();
    modal('فتح وردية — فرع ' + b,
      '<div style="font-size:12.5px;color:#425B76;margin-bottom:8px;">مفيش وردية مفتوحة للفرع ده. اكتب النقدية الافتتاحية في الدرج وافتح الوردية.</div>' +
      '<label class="field-label" style="display:block;">النقدية الافتتاحية (ج.م)</label>' +
      '<input type="number" step="0.01" id="posShiftOpenCash" class="f-input" style="width:100%;" value="0" />' +
      '<div id="posShiftOpenErr" style="color:#B42318;font-size:12px;font-weight:800;min-height:16px;margin-top:6px;"></div>' +
      '<button type="button" class="modal-btn" id="posShiftOpenBtn" style="margin-top:6px;">فتح الوردية</button>');
    /* المعالج مربوط بالتفويض (مش على الزرار) عشان المودال بيتعاد بناؤه */
  }

  function doOpen(b) {
    var btn = $('posShiftOpenBtn');
    var cash = num(($('posShiftOpenCash') || {}).value);
    if (cash < 0) { var e0 = $('posShiftOpenErr'); if (e0) e0.textContent = 'النقدية الافتتاحية مش ممكن تكون بالسالب'; return; }
    if (btn) { btn.disabled = true; btn.textContent = 'جارٍ الفتح…'; }
    Store.op('shifts.write', { shift: { mode: 'open', shift_id: newShiftId(b), branch_id: b, opening_cash: cash } })
      .then(function (r) { return Store.reload().then(function () { return r; }); })
      .then(function (r) {
        closeModal();
        toast('تم فتح وردية ' + ((r && r.shift_id) || '') + ' — نقدية افتتاحية ' + money(cash) + ' ج.م');
        try { if (typeof render === 'function') render(); } catch (e) {}
      })
      .catch(function (e) {
        if (btn) { btn.disabled = false; btn.textContent = 'فتح الوردية'; }
        var box = $('posShiftOpenErr'); if (box) box.textContent = 'تعذر فتح الوردية: ' + ((e && e.message) || e);
      });
  }

  function closeForm(sh) {
    var s = cashSales(sh), exp = num(sh.opening_cash) + s.cash;
    modal('قفل الوردية — فرع ' + sh.branch_id + ' (' + sh.shift_id + ')',
      '<p><strong>رقم الوردية:</strong> ' + esc(sh.shift_id) + '</p>' +
      '<p style="margin-top:4px;"><strong>فتح:</strong> ' + esc(sh.opened_at || '') + '</p>' +
      '<p style="margin-top:4px;"><strong>نقدية افتتاحية:</strong> ' + money(sh.opening_cash) + ' ج.م</p>' +
      '<p style="margin-top:4px;"><strong>مبيعات نقدية:</strong> ' + money(s.cash) + ' ج.م (' + s.count + ' فاتورة)</p>' +
      '<p style="margin-top:4px;"><strong>المتوقع في الدرج:</strong> ' + money(exp) + ' ج.م</p>' +
      '<label class="field-label" style="margin-top:8px;display:block;">العد الفعلي (counted_cash):</label>' +
      '<input type="number" step="0.01" id="posShiftCounted" class="f-input" style="width:100%;" value="' + money(exp) + '" />' +
      '<div id="posShiftCloseErr" style="color:#B42318;font-size:12px;font-weight:800;min-height:16px;margin-top:6px;"></div>' +
      '<button type="button" class="modal-btn" id="posShiftCloseBtn" style="margin-top:6px;">اعتماد الجرد وإغلاق الوردية</button>');
  }

  function doClose(sh, exp) {
    var btn = $('posShiftCloseBtn');
    var counted = num(($('posShiftCounted') || {}).value);
    if (btn) { btn.disabled = true; btn.textContent = 'جارٍ القفل…'; }
    Store.op('shifts.write', { shift: { mode: 'close', shift_id: sh.shift_id, expected_cash: exp, counted_cash: counted, note: '' } })
      .then(function (r) { return Store.reload().then(function () { return r; }); })
      .then(function (r) {
        closeModal();
        toast('تم قفل الوردية — الفرق ' + money(num(r && r.difference)) + ' ج.م');
        try { if (typeof render === 'function') render(); } catch (e) {}
      })
      .catch(function (e) {
        if (btn) { btn.disabled = false; btn.textContent = 'اعتماد الجرد وإغلاق الوردية'; }
        var box = $('posShiftCloseErr'); if (box) box.textContent = 'تعذر القفل: ' + ((e && e.message) || e);
      });
  }

  function openShiftUI() {
    var sh = openShift();
    if (sh) closeForm(sh); else openForm();
  }

  /* نمسك الزرار قبل هاندلر محمد (اللي بيبني فورم إغلاق دايمًا) */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (t && t.id === 'posShiftOpenBtn') { e.preventDefault(); doOpen(branch()); return; }
    if (t && t.id === 'posShiftCloseBtn') {
      e.preventDefault();
      var sh = openShift();
      if (sh) {
        var s2 = cashSales(sh);
        doClose(sh, num(sh.opening_cash) + s2.cash);
      }
      return;
    }
    while (t && t !== document) {
      if (t.id === 'btnShiftModal') {
        e.preventDefault();
        e.stopPropagation();
        if (e.stopImmediatePropagation) e.stopImmediatePropagation();
        openShiftUI();
        return;
      }
      t = t.parentNode;
    }
  }, true);

  /* زرار إضافي في نفس المكان اللي بيبان فيه حالة الوردية (لو موجود) */
  /* التصميم بيحط في #shiftInvCount رقم ثابت من القالب (shiftInvoices: 2) وبيزيده محليًا.
     بنكتب العدّاد الحقيقي من فواتير الوردية المفتوحة، وبنراقب الـspan نفسه
     عشان أي render من التصميم يرجّع الرقم الثابت ما يفضلش على الشاشة. */
  function syncCount() {
    var sp = document.getElementById('shiftInvCount');
    if (!sp) return;
    var sh = openShift();
    var real = String(sh ? cashSales(sh).count : 0);
    if (sp.textContent !== real) sp.textContent = real;
  }
  var mo = null;
  function observeSpan() {
    var el = document.getElementById('shiftStatus');
    if (!el || el.__posShiftObs) return;
    el.__posShiftObs = true;
    try {
      mo = new MutationObserver(function () { syncCount(); });
      mo.observe(el, { childList: true, characterData: true, subtree: true });
    } catch (e) {}
  }

  function tagStatus() {
    observeSpan();
    var el = $('shiftStatus');
    if (!el) return;
    var sh = openShift();
    el.title = sh ? ('وردية مفتوحة: ' + sh.shift_id) : 'مفيش وردية مفتوحة — اضغط «الوردية» لفتحها';
    /* النص كان ثابت «الوردية: مفتوحة» — بقى بيتغير مع الحالة الحقيقية والعدّاد من الوردية نفسها */
    /* مهم: التصميم بيحدّث <span id="shiftInvCount"> جوه السطر ده في كل render().
       لو شيلناه (textContent) الـrender بيرمي والكاشير مايقدرش يضيف صنف للسلة.
       فبنبني السطر بـinnerHTML مع الحفاظ على الـspan في الحالتين. */
    var who = el.dataset.pharm || 'الكاشير';
    var cnt = sh ? cashSales(sh).count : 0;
    var html = sh
      ? ('الصيدلي: ' + who + ' • الوردية: مفتوحة (<span id="shiftInvCount">' + cnt + '</span> فاتورة)')
      : ('الصيدلي: ' + who + ' • مفيش وردية مفتوحة — اضغط «الوردية» لفتحها (<span id="shiftInvCount">0</span>)');
    if (el.dataset.posShiftTxt !== html) {
      el.dataset.posShiftTxt = html;
      el.innerHTML = html;
    }
    syncCount();
  }
  function keepPharmName() {
    var el = $('shiftStatus');
    if (!el || el.dataset.pharm) return;
    var t = (el.textContent || '');
    var m = t.match(/الصيدلي:\s*([^•]+)/);
    if (m && m[1]) el.dataset.pharm = m[1].trim();
  }
  keepPharmName();
  setTimeout(function () { keepPharmName(); tagStatus(); }, 1200);
  setTimeout(function () { keepPharmName(); tagStatus(); }, 3000);
  try { if (window.Store && Store.subscribe) Store.subscribe(tagStatus); } catch (e) {}
  /* الـrender بتاع التصميم بيرجّع الرقم الثابت، فبنصحّحه بعد كل رسم */
  setInterval(tagStatus, 800);

  window.POSShiftUI = { open: openShiftUI, current: openShift };
})();
