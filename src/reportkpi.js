/* =====================================================================
   أرقام شاشة التقارير بتاعة محمد (المبيعات / الفواتير / الربح)
   الشكل زي ما هو بالحرف — الرقم بس بيبقى صح:
   - بعد الخصم والمرتجعات وتكلفة وقت البيع
   - ويحترم فلتر التاريخ اللي في الشاشة
   ===================================================================== */
(function () {
  'use strict';
  if (window.__DATA_MODE__ !== 'api') return;

  function $(id) { return document.getElementById(id); }
  function money(n) { return (Number(n) || 0).toFixed(2); }

  function refresh() {
    if (!window.POSProfit) return;
    var from = ($('repFrom') || {}).value || '';
    var to = ($('repTo') || {}).value || '';
    var s;
    try { s = window.POSProfit.stats(from, to, ''); } catch (e) { return; }

    var p = $('repProfit'); if (p) p.textContent = money(s.profit);
    var v = $('repSales'); if (v) v.textContent = money(s.sales);
    var n = $('repInvs'); if (n) n.textContent = String(s.invoices);
  }

  /* نلف renderAll بتاعة محمد عشان الأرقام تتصلح بعد كل رسم */
  function wrap() {
    if (typeof window.renderAll !== 'function' || window.renderAll.__kpiWrapped) return !!window.renderAll;
    var orig = window.renderAll;
    var wrapped = function () {
      var r;
      try { r = orig.apply(this, arguments); } catch (e) { r = undefined; }
      try { refresh(); } catch (e2) {}
      return r;
    };
    wrapped.__kpiWrapped = true;
    window.renderAll = wrapped;
    return true;
  }

  function wire() {
    var ok = wrap();
    ['repFrom', 'repTo'].forEach(function (id) {
      var el = $(id);
      if (el && !el.__kpiWired) {
        el.__kpiWired = true;
        el.addEventListener('change', function () { setTimeout(refresh, 50); });
        el.addEventListener('input', function () { setTimeout(refresh, 50); });
      }
    });
    if (window.Store && Store.subscribe && !window.__kpiSub) {
      window.__kpiSub = true;
      try { Store.subscribe(function () { setTimeout(refresh, 120); }); } catch (e) {}
    }
    return ok;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
  var tries = 0;
  var iv = setInterval(function () {
    tries++;
    if (wire() || tries > 60) clearInterval(iv);
  }, 400);
  setTimeout(refresh, 2000);
  setTimeout(refresh, 5000);
})();
