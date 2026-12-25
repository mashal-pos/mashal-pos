/* =====================================================================
   دفتر المخدرات — تسجيل الصرف باسم المريض والطبيب (شاشة الكاشير)
   إضافة فقط (مفيش تعديل على تصميم محمد)
   السيرفر: narcotics.write — السجل غير قابل للتعديل من الشاشة
   ===================================================================== */
(function () {
  'use strict';
  if (window.__DATA_MODE__ !== 'api') return;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function num(n) { return Number(n) || 0; }
  function db() { try { return Store.read() || {}; } catch (e) { return {}; } }
  function branch() {
    try { if (typeof state !== 'undefined' && state && state.branch) return Number(state.branch) || 1; } catch (e) {}
    return 1;
  }
  function toast(m) { try { if (typeof notify === 'function') return notify(m); } catch (e) {} }
  function cart() { try { return (typeof current === 'function') ? current() : null; } catch (e) { return null; } }
  function catalog() { try { return (typeof CATALOG !== 'undefined' && CATALOG) ? CATALOG : []; } catch (e) { return []; } }

  /* الأصناف المراقبة في السلة */
  function controlledInCart() {
    var b = cart();
    if (!b || !b.items || !b.items.length) return [];
    var cat = catalog(), items = db().items || [], out = [];
    b.items.forEach(function (it) {
      var d = cat.filter(function (x) { return x.id === it.id; })[0];
      if (!d) return;
      var row = items.filter(function (x) { return String(x.item_code) === String(d.code); })[0];
      if (!row) return;
      if (String(row.controlled || '') !== 'نعم') return;
      out.push({ item_code: d.code, name: d.ar, qty: num(it.qty) });
    });
    return out;
  }

  function ask(list, onOk) {
    var ov = document.createElement('div');
    ov.id = 'posNxOv';
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(9,19,26,0.86);z-index:9500;display:flex;align-items:center;justify-content:center;padding:14px;';
    ov.innerHTML =
      '<div style="background:#F7F9FC;border-radius:14px;max-width:440px;width:100%;max-height:92vh;overflow:auto;padding:14px;direction:rtl;font-family:\'Noto Kufi Arabic\',Tahoma,Arial,sans-serif;">' +
      '<div style="font-size:16px;font-weight:900;color:#B42318;text-align:center;">دفتر المخدرات — لازم بيانات الصرف</div>' +
      '<div style="font-size:12px;color:#425B76;text-align:center;margin:4px 0 10px;">' + esc(list.map(function (x) { return x.name + ' × ' + x.qty; }).join(' • ')) + '</div>' +
      '<label class="field-label" style="display:block;">اسم المريض (إلزامي)</label><input class="f-input" id="posNxPatient" style="width:100%;" />' +
      '<label class="field-label" style="display:block;margin-top:6px;">تليفون المريض</label><input class="f-input" id="posNxPhone" style="width:100%;" />' +
      '<label class="field-label" style="display:block;margin-top:6px;">اسم الطبيب (إلزامي)</label><input class="f-input" id="posNxDoctor" style="width:100%;" />' +
      '<label class="field-label" style="display:block;margin-top:6px;">رقم الروشتة</label><input class="f-input" id="posNxRx" style="width:100%;" />' +
      '<div id="posNxErr" style="color:#B42318;font-size:12px;font-weight:800;min-height:16px;margin-top:6px;"></div>' +
      '<div style="display:flex;gap:8px;margin-top:6px;">' +
      '<button type="button" id="posNxOk" style="flex:1;height:42px;border:0;border-radius:10px;background:#0B6B47;color:#fff;font-size:14px;font-weight:900;">تسجيل وصرف</button>' +
      '<button type="button" id="posNxBack" style="flex:1;height:42px;border:1px solid #C7D2DE;border-radius:10px;background:#fff;color:#091326;font-size:14px;font-weight:900;">رجوع للسلة</button>' +
      '</div></div>';
    document.body.appendChild(ov);
    $('posNxOk').onclick = function () {
      var p = (($('posNxPatient') || {}).value || '').trim();
      var d = (($('posNxDoctor') || {}).value || '').trim();
      var err = $('posNxErr');
      if (!p) { if (err) err.textContent = 'اسم المريض إلزامي'; return; }
      if (!d) { if (err) err.textContent = 'اسم الطبيب إلزامي'; return; }
      var data = { patient_name: p, patient_phone: (($('posNxPhone') || {}).value || '').trim(), doctor_name: d, rx_no: (($('posNxRx') || {}).value || '').trim() };
      ov.remove();
      onOk(data);
    };
    $('posNxBack').onclick = function () { ov.remove(); };
  }

  function invoiceNumbers(b) {
    return (db().invoices || []).filter(function (i) { return Number(i.branch_id) === b; })
      .map(function (i) { return String(i.invoice_no || ''); });
  }

  /* بنستنى الفاتورة تتسجل فعلًا، وبعدين نكتب السطر برقمها الحقيقي.
     لو الفاتورة ما اتسجلتش، الدفتر ما يتكتبش خالص. */
  function post(list, data, invoiceNo) {
    var b = branch();
    var entries = list.map(function (x) {
      return {
        entry_id: 'NX-' + Date.now().toString(36).toUpperCase() + '-' + String(x.item_code) + '-' + Math.floor(Math.random() * 9999),
        item_code: x.item_code, qty: x.qty, branch_id: b,
        patient_name: data.patient_name, patient_phone: data.patient_phone, doctor_name: data.doctor_name, rx_no: data.rx_no,
        invoice_no: invoiceNo || '', entry_date: new Date().toISOString().slice(0, 10)
      };
    });
    Store.op('narcotics.write', { narcotic: { branch_id: b, entries: entries } })
      .then(function () { toast('اتسجل في دفتر المخدرات ✓'); })
      .catch(function (e) { toast('تعذر تسجيل دفتر المخدرات: ' + ((e && e.message) || e)); });
  }

  function wrap() {
    if (typeof window.handleAction === 'function' && !window.handleAction.__nx) {
      var o = window.handleAction;
      var w = function (act) {
        if (act === 'save') {
          var list = controlledInCart();
          if (list.length) {
            var self = this, args = arguments;
            var before = invoiceNumbers(branch());
            ask(list, function (data) {
              o.apply(self, args);
              /* ندوّر على رقم فاتورة جديد ظهر بعد الحفظ (مش رقم قديم من الكاش المحلي) */
              var tries = 0;
              var wait = setInterval(function () {
                tries++;
                var now = invoiceNumbers(branch());
                var fresh = now.filter(function (n) { return n && before.indexOf(n) < 0; });
                if (fresh.length) {
                  clearInterval(wait);
                  post(list, data, fresh[0]);
                  return;
                }
                if (tries >= 14) {   /* ~7 ثواني */
                  clearInterval(wait);
                  toast('الفاتورة ما اتسجلتش — دفتر المخدرات ما اتسجلش', false);
                }
              }, 500);
            });
            return;
          }
        }
        return o.apply(this, arguments);
      };
      w.__nx = true;
      window.handleAction = w;
    }
  }
  wrap();
  setTimeout(wrap, 700); setTimeout(wrap, 2200);
  window.POSNarcotics = { controlledInCart: controlledInCart };
})();
