/* =====================================================================
   مقارنة الفرعين — كارت جوه تبويب التقارير
   نفس معادلات التقارير بالظبط: بيستخدم window.POSProfit.stats
   (نفس دالة الأرباح/المبيعات/المرتجعات) — مفيش أي حساب جديد.
   تصميم محمد: الكحلي والذهبي، ومضغوط على الموبايل.
   ===================================================================== */
(function () {
  'use strict';
  if (window.__DATA_MODE__ !== 'api') return;
  var CARD = 'posCmpCard';
  var NAVY = '#091326';
  var GOLD = '#D2AB66';

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return (Number(n) || 0).toFixed(2); }

  function read(branch) {
    var from = ($('posRepFrom') || {}).value || '';
    var to = ($('posRepTo') || {}).value || '';
    var s = { arr: [], sales: 0, invoices: 0, profit: 0 };
    try { s = window.POSProfit.stats(from, to, String(branch)); } catch (e) {}
    var items = (s.arr || []).reduce(function (a, r) { return a + (Number(r.qty) || 0); }, 0);
    var avg = s.invoices > 0 ? (s.sales / s.invoices) : 0;
    return { sales: s.sales, invoices: s.invoices, profit: s.profit, items: +items.toFixed(2), avg: +avg.toFixed(2) };
  }

  function bar(value, max, color) {
    var pct = max > 0 ? Math.max(2, Math.round((Math.abs(value) / max) * 100)) : 0;
    return '<div style="height:8px;background:#EEF2F7;border-radius:999px;overflow:hidden;">' +
      '<div style="height:8px;width:' + pct + '%;background:' + color + ';border-radius:999px;"></div></div>';
  }

  function metric(label, a, b, fmt) {
    var max = Math.max(Math.abs(a), Math.abs(b), 0.0001);
    var f = fmt || money;
    return '<div style="margin-bottom:9px;">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;font-size:11.5px;font-weight:800;color:' + NAVY + ';margin-bottom:3px;">' +
        '<span>' + esc(label) + '</span>' +
        '<span style="color:' + (a >= b ? NAVY : GOLD) + ';font-size:10.5px;">' +
          (a === b ? 'تعادل' : ((a > b ? 'الفرع الأول أعلى' : 'الفرع الثاني أعلى') + ' بـ' + esc(f(Math.abs(a - b))))) +
        '</span>' +
      '</div>' +
      '<div style="display:flex;align-items:center;gap:6px;margin-bottom:3px;">' +
        '<span style="font-size:10px;font-weight:800;color:' + NAVY + ';min-width:38px;">فرع ١</span>' +
        '<div style="flex:1;">' + bar(a, max, NAVY) + '</div>' +
        '<span style="font-size:11px;font-weight:800;color:' + NAVY + ';min-width:58px;text-align:left;">' + esc(f(a)) + '</span>' +
      '</div>' +
      '<div style="display:flex;align-items:center;gap:6px;">' +
        '<span style="font-size:10px;font-weight:800;color:' + GOLD + ';min-width:38px;">فرع ٢</span>' +
        '<div style="flex:1;">' + bar(b, max, GOLD) + '</div>' +
        '<span style="font-size:11px;font-weight:800;color:' + GOLD + ';min-width:58px;text-align:left;">' + esc(f(b)) + '</span>' +
      '</div>' +
      '</div>';
  }

  function render() {
    var box = $('posCmpBody');
    if (!box || !window.POSProfit) return;
    var b1 = read(1), b2 = read(2);
    box.innerHTML =
      metric('المبيعات', b1.sales, b2.sales) +
      metric('عدد الفواتير', b1.invoices, b2.invoices, function (v) { return String(Number(v) || 0); }) +
      metric('الربح', b1.profit, b2.profit) +
      metric('الأصناف المباعة', b1.items, b2.items, function (v) { return String(Number(v) || 0); }) +
      metric('متوسط الفاتورة', b1.avg, b2.avg) +
      '<div class="row-meta" style="margin-top:2px;">نفس أرقام التقارير بالظبط (بعد الخصم والمرتجعات وتكلفة وقت البيع) — والفلتر اللي فوق هو اللي بيحدد الفترة.</div>';
  }

  function mount() {
    var scr = $('scr-reports');
    if (!scr || $(CARD)) return;
    var card = document.createElement('div');
    card.className = 'card';
    card.id = CARD;
    card.innerHTML =
      '<div class="card-title"><span>مقارنة الفرعين</span></div>' +
      '<div class="row-meta" style="margin-bottom:8px;">الفرع الأول والفرع الثاني جنب بعض من نفس بيانات المزامنة.</div>' +
      '<div id="posCmpBody"></div>';
    var rep = $('posRepCard');
    if (rep && rep.parentNode) rep.parentNode.insertBefore(card, rep.nextSibling);
    else scr.appendChild(card);
    render();
    ['posRepFrom', 'posRepTo', 'posRepBranch'].forEach(function (id) {
      var el = $(id);
      if (el && !el.__cmpWired) {
        el.__cmpWired = true;
        el.addEventListener('change', function () { setTimeout(render, 30); });
      }
    });
    try { if (window.Store && Store.subscribe) Store.subscribe(function () { setTimeout(render, 150); }); } catch (e) {}
  }

  function boot() {
    var tries = 0;
    var iv = setInterval(function () {
      tries++;
      mount();
      if ($(CARD) || tries > 40) clearInterval(iv);
    }, 400);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  window.POSBranchCompare = { render: render, read: read };
})();
