/* =====================================================================
   وضع API: اسم المستخدم لازم يتبعت للسيرفر — نضيف خانة صغيرة فوق كلمة السر
   (إضافة فقط، بتشتغل في وضع API بس)
   ===================================================================== */
(function () {
  'use strict';
  if (window.__DATA_MODE__ !== 'api') return;
  var KEY = 'mashal_api_user_name';

  function $(id) { return document.getElementById(id); }

  function mount() {
    var pass = document.getElementById('authPass') || document.getElementById('loginPass');
    if (!pass || $('apiUser')) return;
    var wrap = pass.parentElement || pass;
    var box = document.createElement('div');
    box.style.cssText = 'display:flex;flex-direction:column;gap:6px;margin-bottom:8px;';
    box.innerHTML = '<label style="font-size:12px;font-weight:800;color:#091326;">اسم المستخدم (API)</label>' +
      '<input id="apiUser" class="f-input" type="text" placeholder="u-01" style="padding:10px;border-radius:8px;border:1px solid #cfd6e4;font-size:14px;" />';
    wrap.parentNode.insertBefore(box, wrap);
    var saved = '';
    try { saved = localStorage.getItem(KEY) || ''; } catch (e) {}
    $('apiUser').value = saved || window.__API_USER__ || '';
    $('apiUser').addEventListener('input', function () {
      try { localStorage.setItem(KEY, $('apiUser').value.trim()); } catch (e) {}
    });
  }

  window.__apiUserName = function () {
    var el = $('apiUser');
    var v = el ? el.value.trim() : '';
    if (!v) { try { v = localStorage.getItem(KEY) || ''; } catch (e) {} }
    return v || window.__API_USER__ || '';
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  setTimeout(mount, 500); setTimeout(mount, 1500); setTimeout(mount, 3000);
})();
