/* =====================================================================
   قواعد واجهة الكاشير بعد قرارات محمد:
   - مفيش بيع آجل: خيار «أجل (معطّل)» بيتشال من «نوع الفاتورة» خالص.
   إضافة فقط — مفيش تعديل على تصميم محمد.
   ===================================================================== */
(function () {
  'use strict';
  if (window.__DATA_MODE__ !== 'api') return;

  /* الهيدر على الموبايل: اسم الفرع كان بيطلع فوق اسم الصيدلية على عرض ٣٩٠px */
  function mobileHeader() {
    if (document.getElementById('posMobileHeaderCss')) return;
    var st = document.createElement('style');
    st.id = 'posMobileHeaderCss';
    st.textContent = [
      '@media (max-width: 480px) {',
      '  .top-system-bar { height: auto !important; min-height: 48px; flex-wrap: wrap; row-gap: 6px;',
      '    padding: 6px 10px !important; align-items: center; justify-content: center; }',
      '  .sys-brand { flex: 1 1 100%; min-width: 0; text-align: center; }',
      '  .sys-brand-title { display: block; font-size: 13.5px !important; line-height: 1.35; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '  .sys-brand-sub { display: block; font-size: 10px !important; line-height: 1.3; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
      '  .sys-controls { flex: 1 1 100%; justify-content: center; flex-wrap: wrap; gap: 6px; }',
      '  .status-pill, .branch-pill { height: auto !important; min-height: 0 !important; padding: 4px 10px !important; font-size: 11px !important; line-height: 1.4; }',
      '  /* سطر «الصيدلي … الوردية» كان بيركب على أزرار التابات */',
      '  .tabs-status-row { flex-wrap: wrap !important; align-items: flex-start !important; row-gap: 4px; }',
      '  .tabs-group { flex: 1 1 auto; min-width: 0; flex-wrap: wrap; }',
      '  .tab-btn { font-size: 11px !important; padding: 5px 8px !important; }',
      '  .shift-status { flex: 1 1 100%; padding: 2px 0 0 !important; font-size: 11px !important; white-space: normal; line-height: 1.5; }',
      '}'
    ].join('\n');
    document.head.appendChild(st);
  }
  mobileHeader();


  function hideCredit() {
    if (document.getElementById('posHideCreditCss')) return;
    var st = document.createElement('style');
    st.id = 'posHideCreditCss';
    /* label الخيار اللي جواه input قيمته credit */
    st.textContent = 'label.radio-opt:has(input[value="credit"]){display:none !important;}';
    document.head.appendChild(st);

    /* احتياطي لو :has مش مدعوم */
    try {
      [].slice.call(document.querySelectorAll('label.radio-opt')).forEach(function (l) {
        var i = l.querySelector('input[value="credit"]');
        if (i) l.style.display = 'none';
      });
    } catch (e) {}
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hideCredit);
  else hideCredit();
  var tries = 0;
  var iv = setInterval(function () {
    tries++;
    hideCredit();
    if (tries > 40) clearInterval(iv);
  }, 400);
})();
