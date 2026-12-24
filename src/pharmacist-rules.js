/* =====================================================================
   شاشة الصيدلي — قرار محمد: ألغى صور الوصفات.
   بنشيل زرار/صورة الوصفة من تفاصيل الطلب. الطلب بيفضل زي ما هو.
   إضافة فقط — مفيش تعديل على التصميم.
   ===================================================================== */
(function () {
  'use strict';
  if (window.__DATA_MODE__ !== 'api') return;

  function css() {
    if (document.getElementById('posNoRxCss')) return;
    var st = document.createElement('style');
    st.id = 'posNoRxCss';
    st.textContent = '#rxBox,img.rx,.rx{display:none !important;}';
    document.head.appendChild(st);
  }

  function strip() {
    /* شيل عنوان «صورة الوصفة» وأي صورة وصفة ظاهرة */
    try {
      [].slice.call(document.querySelectorAll('.sec-title')).forEach(function (t) {
        if ((t.textContent || '').trim() === 'صورة الوصفة') t.style.display = 'none';
      });
      [].slice.call(document.querySelectorAll('img.rx')).forEach(function (i) { i.style.display = 'none'; });
      var box = document.getElementById('rxBox'); if (box) box.style.display = 'none';
    } catch (e) {}
  }

  /* رسالة خطأ الدخول: السيرفر بيرجّع رسالة عربية واضحة — نوصلها للمستخدم
     بدل «تعذر الدخول: » فاضية (بنلف الخطأ في shape اللي الشاشة بتقراه) */
  function wrapSignIn() {
    try {
      if (!window.Store || !Store.signIn || Store.signIn.__posWrapped) return;
      var orig = Store.signIn;
      var wrapped = function (u, p) {
        return orig.call(Store, u, p).catch(function (e) {
          if (e && !e.code && e.message) {
            var msg = String(e.message);
            if (/failed to fetch|networkerror|load failed/i.test(msg)) msg = 'لا يوجد اتصال بالإنترنت — اتأكد من الشبكة وجرّب تاني';
            var err = new Error(msg); err.code = msg; throw err;
          }
          throw e;
        });
      };
      wrapped.__posWrapped = true;
      Store.signIn = wrapped;
    } catch (e) {}
  }
  wrapSignIn();
  setTimeout(wrapSignIn, 600);

  css();
  strip();
  var obs = new MutationObserver(function () { strip(); });
  try { obs.observe(document.body, { childList: true, subtree: true }); } catch (e) {}
  var tries = 0;
  var iv = setInterval(function () { tries++; css(); strip(); if (tries > 60) clearInterval(iv); }, 500);
})();
