/* =====================================================================
   وضع API: مفيش خانة «اسم المستخدم» خالص.
   الحساب بيتحدد من تاب الفرع اللي في شاشة الدخول:
   شاشة المدير: الفرع الأول → manager، الفرع الثاني → cashier2
   شاشة الكاشير: الفرع الأول → cashier1، الفرع الثاني → cashier2
   (اختيار الفرع على شاشة الكاشير في branchlogin.js)
   ===================================================================== */
(function () {
  'use strict';
  if (window.__DATA_MODE__ !== 'api') return;
  if (window.__API_PAGE__ !== 'manager') return;

  var KEY = 'meshaal_manager_login_branch';

  function activeTab() {
    var t = document.querySelector('[data-login-branch].active') ||
            document.querySelector('[data-login-branch]');
    var n = t ? Number(t.getAttribute('data-login-branch')) : 0;
    return n === 2 ? 2 : 1;
  }

  /* نحفظ اختيار المدير عشان يفضل ثابت، ونرجّع التاب المختار */
  function remember() {
    var n = activeTab();
    try { localStorage.setItem(KEY, String(n)); } catch (e) {}
    return n;
  }

  window.__loginBranch = function () {
    var n = activeTab();
    if (n) return remember();
    try { return Number(localStorage.getItem(KEY) || 1) === 2 ? 2 : 1; } catch (e) { return 1; }
  };

  function wire() {
    var tabs = document.querySelectorAll('[data-login-branch]');
    if (!tabs || !tabs.length) return false;
    [].slice.call(tabs).forEach(function (b) {
      if (b.__apiBranchWired) return;
      b.__apiBranchWired = true;
      b.addEventListener('click', function () { setTimeout(remember, 0); });
    });
    /* استرجاع آخر اختيار لو التاب لسه على الافتراضي */
    try {
      var saved = Number(localStorage.getItem(KEY) || 0);
      if (saved === 2) {
        var b2 = document.querySelector('[data-login-branch="2"]');
        if (b2 && !b2.classList.contains('active')) b2.click();
      }
    } catch (e) {}
    /* تنظيف أي اسم مستخدم قديم اتخزن من النسخة القديمة */
    try { localStorage.removeItem('mashal_api_user_name'); } catch (e) {}
    return true;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
  var tries = 0;
  var iv = setInterval(function () {
    tries++;
    if (wire() || tries > 40) clearInterval(iv);
  }, 400);
})();
