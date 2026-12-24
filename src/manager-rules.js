/* =====================================================================
   قواعد واجهة المدير بعد قرارات محمد:
   - مفيش موظفين: شاشة «الأدوار والصلاحيات» بتتشال من القايمة (مخفية).
   إضافة فقط — مفيش أي تعديل على تصميم محمد.
   ===================================================================== */
(function () {
  'use strict';

  function hidePerms() {
    if (document.getElementById('posHidePermsCss')) return;
    var st = document.createElement('style');
    st.id = 'posHidePermsCss';
    st.textContent = '[data-nav="perms"],#scr-perms{display:none !important;}';
    document.head.appendChild(st);

    // لو المستخدم واقف على الشاشة دي وقت التحميل، رجّعه للرئيسية
    var scr = document.getElementById('scr-perms');
    if (scr && scr.classList.contains('active')) {
      var home = document.querySelector('[data-nav="home"]');
      if (home) home.click();
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', hidePerms);
  else hidePerms();
  var tries = 0;
  var iv = setInterval(function () {
    tries++;
    hidePerms();
    if (document.getElementById('posHidePermsCss') || tries > 40) clearInterval(iv);
  }, 400);

  window.POSManagerRules = { hidePerms: hidePerms };
})();
