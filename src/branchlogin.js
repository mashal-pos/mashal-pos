/* =====================================================================
   اختيار الفرع في شاشة دخول الكاشير
   قرار محمد: فرعين، والحساب المشترك بيتحدد حسب الفرع المختار في الدخول:
   الفرع الأول → cashier1، الفرع الثاني → cashier2، ونفس كلمة السر.
   بستخدم نفس كلاسات التابات بتاعة شاشة دخول المدير (seg-ctrl/seg-btn).
   ===================================================================== */
(function () {
  'use strict';
  if (window.__DATA_MODE__ !== 'api') return;
  if (window.__API_PAGE__ !== 'cashier') return;

  var KEY = 'meshaal_login_branch';
  var TABS_ID = 'posLoginBranchTabs';

  function savedBranch() {
    try {
      var v = Number(localStorage.getItem(KEY) || 0);
      return (v === 2) ? 2 : 1;
    } catch (e) { return 1; }
  }
  function setBranch(n) {
    try { localStorage.setItem(KEY, String(n)); } catch (e) {}
    var box = document.getElementById(TABS_ID);
    if (!box) return;
    [].slice.call(box.querySelectorAll('[data-login-branch]')).forEach(function (b) {
      var on = Number(b.getAttribute('data-login-branch')) === n;
      b.classList.toggle('active', on);
      /* تلوين واضح للتاب المختار (شاشة الكاشير مفيهاش ستايل seg-btn) */
      b.style.background = on ? '#091326' : '#fff';
      b.style.color = on ? '#fff' : '#091326';
      b.style.border = '1.5px solid #091326';
      b.style.fontWeight = '800';
      b.style.cursor = 'pointer';
    });
  }
  window.__cashierBranch = function () { return savedBranch(); };

  function makeTabs() {
    var box = document.createElement('div');
    box.id = TABS_ID;
    box.className = 'seg-ctrl';
    box.style.cssText = 'display:flex;gap:6px;margin:0 auto 8px;width:260px;max-width:100%;';
    [[1, 'الفرع الأول (1)'], [2, 'الفرع الثاني (2)']].forEach(function (p) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'seg-btn';
      b.setAttribute('data-login-branch', String(p[0]));
      b.textContent = p[1];
      b.style.cssText = 'flex:1;white-space:nowrap;font-size:12.5px;padding:7px 4px;border-radius:8px;';
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        setBranch(p[0]);
      });
      box.appendChild(b);
    });
    return box;
  }

  function mount() {
    var pass = document.getElementById('authPass');
    if (!pass) return false;
    var host = pass.parentElement;
    if (!host) return false;
    if (document.getElementById(TABS_ID)) { setBranch(savedBranch()); return true; }
    var tabs = makeTabs();
    host.insertBefore(tabs, pass);
    setBranch(savedBranch());
    return true;
  }

  /* بعد الدخول: الفرع في الشاشة لازم يطابق فرع الحساب اللي دخل */
  function alignBranch() {
    var tok = '';
    try { tok = localStorage.getItem('mashal_api_token') || ''; } catch (e) {}
    if (!tok) return;
    var want = savedBranch();
    var codeEl = document.getElementById('warehouseCode');
    var btn = document.getElementById('branchSwitchBtn');
    var shown = codeEl ? Number(String(codeEl.textContent).trim()) : want;
    if (btn && shown !== want) {
      try { btn.click(); } catch (e) {}
    }
    /* الزرار شغال: src/branchswitch.js بيبدّل الفرع فعلاً من غير خروج */
    if (btn) { btn.style.pointerEvents = 'auto'; btn.style.opacity = '1'; btn.title = 'بدّل الفرع من غير خروج'; }
  }

  /* ---------- قبل الدخول: مفيش أرقام مخزون من نسخة محفوظة ----------
     جدول «البدائل» في التصميم بيترسم من CATALOG التجريبي قبل المزامنة،
     فبنخفيه لحد ما الدخول يتم والمزامنة تجيب الأرقام الحقيقية. */
  function mask() {
    if (!document.getElementById('posUnauthCss')) {
      var st = document.createElement('style');
      st.id = 'posUnauthCss';
      st.textContent = 'html.pos-unauth #altGrid{visibility:hidden !important;}';
      document.head.appendChild(st);
    }
    var ov = document.getElementById('lockOverlay');
    var locked = ov ? ov.classList.contains('show') : false;
    document.documentElement.classList.toggle('pos-unauth', locked);
  }

  var tries = 0;
  var iv = setInterval(function () {
    tries++;
    mount();
    alignBranch();
    mask();
    if (tries > 240) clearInterval(iv);
  }, 500);

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();

  window.POSBranchLogin = { branch: savedBranch, set: setBranch, align: alignBranch, mask: mask };
})();
