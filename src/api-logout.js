/* =====================================================================
   وضع API: زر الخروج (⇄) لازم يلغي الجلسة على السيرفر ويمسح التوكن
   ===================================================================== */
(function () {
  'use strict';
  if (window.__DATA_MODE__ !== 'api') return;
  function wire() {
    var btn = document.getElementById('btnLogout');
    if (!btn || btn.__apiLogout) return;
    btn.addEventListener('click', function () {
      try {
        if (window.Store && Store.signOut) {
          Store.signOut().then(function () {
            try { localStorage.removeItem('mashal_api_token'); } catch (e) {}
            try { localStorage.setItem('pos_logged_out', '1'); } catch (e) {}
            location.reload();
          });
        }
      } catch (e) { try { location.reload(); } catch (e2) {} }
    }, true);
    btn.__apiLogout = true;
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire); else wire();
  setTimeout(wire, 800); setTimeout(wire, 2500);
})();
