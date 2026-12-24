/* =====================================================================
   قواعد واجهة الكاشير بعد قرارات محمد:
   - مفيش بيع آجل: خيار «أجل (معطّل)» بيتشال من «نوع الفاتورة» خالص.
   إضافة فقط — مفيش تعديل على تصميم محمد.
   ===================================================================== */
(function () {
  'use strict';
  if (window.__DATA_MODE__ !== 'api') return;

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
