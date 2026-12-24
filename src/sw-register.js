/* تسجيل الـService Worker + مؤشر أوفلاين بسيط */
(function () {
  'use strict';
  if (!('serviceWorker' in navigator)) return;
  window.addEventListener('load', function () {
    navigator.serviceWorker.register('/sw.js').then(function (reg) {
      try { reg.update(); } catch (e) {}
    }).catch(function () {});
  });

  /* مؤشر حالة الاتصال في شريط الحالة بتاع التصميم */
  function paint() {
    var on = navigator.onLine !== false;
    var pills = document.querySelectorAll('.status-pill');
    [].slice.call(pills).forEach(function (p) {
      var t = p.textContent || '';
      if (t.indexOf('متصل') >= 0 || t.indexOf('أوفلاين') >= 0) {
        p.textContent = on ? '📡 متصل لحظيًا' : '📴 أوفلاين — البيع محفوظ على الجهاز';
        p.style.color = on ? '' : '#B42318';
        p.style.fontWeight = '800';
      }
    });
    var q = (window.POSOffline && POSOffline.size) ? POSOffline.size() : 0;
    if (!on && q) {
      [].slice.call(pills).forEach(function (p) {
        if ((p.textContent || '').indexOf('أوفلاين') >= 0) p.textContent = '📴 أوفلاين — ' + q + ' عملية مستنية الرفع';
      });
    }
  }
  window.addEventListener('online', function () { setTimeout(paint, 500); });
  window.addEventListener('offline', paint);
  window.addEventListener('pos-outbox', paint);
  window.addEventListener('pos-synced', paint);
  setInterval(paint, 5000);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', paint); else paint();
})();
