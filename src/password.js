/* =====================================================================
   تغيير كلمة سر المدير — POST /api/password
   محمد عايز يحدد كلمة السر بنفسه ومحدش يشوفها.
   إضافة فقط بكلاسات محمد — مفيش تعديل على التصميم.
   ===================================================================== */
(function () {
  'use strict';
  if (window.__DATA_MODE__ !== 'api') return;
  var CARD = 'posMyPassCard';

  function $(id) { return document.getElementById(id); }
  function base() { return String(window.__API_BASE__ || '').replace(/\/+$/, ''); }
  function token() { try { return localStorage.getItem('mashal_api_token') || ''; } catch (e) { return ''; } }
  function status(msg, kind) {
    var s = $('posMyPassStatus');
    if (!s) return;
    s.textContent = msg || '';
    s.style.color = kind === 'err' ? '#B42318' : (kind === 'ok' ? '#0B7A3B' : '#6B7280');
  }

  function save() {
    var cur = $('posMyPassOld') ? $('posMyPassOld').value : '';
    var p1 = $('posMyPassNew') ? $('posMyPassNew').value : '';
    var p2 = $('posMyPassNew2') ? $('posMyPassNew2').value : '';
    if (!cur) { status('اكتب كلمة السر الحالية.', 'err'); return; }
    if (!p1 || p1.length < 6) { status('كلمة السر الجديدة قصيرة — ٦ حروف أو أرقام على الأقل.', 'err'); return; }
    if (p1 !== p2) { status('كلمتين السر الجداد مش زي بعض.', 'err'); return; }
    var btn = $('posMyPassSave');
    if (btn) { btn.disabled = true; btn.textContent = 'بيتم الحفظ...'; }
    status('بيتم الحفظ...');
    fetch(base() + '/api/password', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token() },
      body: JSON.stringify({ old_password: cur, new_password: p1 })
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) { return { s: r.status, j: j }; });
    }).then(function (res) {
      if (btn) { btn.disabled = false; btn.textContent = 'حفظ كلمة السر'; }
      if (res.s === 200 && res.j && res.j.ok) {
        if ($('posMyPassOld')) $('posMyPassOld').value = '';
        if ($('posMyPassNew')) $('posMyPassNew').value = '';
        if ($('posMyPassNew2')) $('posMyPassNew2').value = '';
        status('اتغيرت ✓ — كل الأجهزة اللي داخلة بحسابك (وده الجهاز) هتخرج، وادخل بالكلمة الجديدة.', 'ok');
        setTimeout(function () {
          try { if (window.Store && Store.signOut) Store.signOut(); } catch (e) {}
        }, 2500);
        return;
      }
      var msg = (res.j && res.j.error) ? res.j.error : ('السيرفر رجّع خطأ (' + res.s + ')');
      status(msg, 'err');
    }).catch(function (e) {
      if (btn) { btn.disabled = false; btn.textContent = 'حفظ كلمة السر'; }
      status('تعذر الحفظ: ' + (e && e.message ? e.message : e), 'err');
    });
  }

  function mount() {
    var scr = $('scr-reports');
    if (!scr || $(CARD)) return;
    var card = document.createElement('div');
    card.className = 'card';
    card.id = CARD;
    card.innerHTML =
      '<div class="card-title"><span>تغيير كلمة سر المدير</span></div>' +
      '<div class="row-meta" style="margin-bottom:6px;">كلمة سر حسابك انت. محدش بيشوفها غيرك.</div>' +
      '<label class="fld-label">كلمة السر الحالية</label>' +
      '<input class="fld-input" id="posMyPassOld" type="password" autocomplete="current-password" placeholder="كلمة السر الحالية" />' +
      '<label class="fld-label" style="margin-top:6px;">كلمة السر الجديدة</label>' +
      '<input class="fld-input" id="posMyPassNew" type="password" autocomplete="new-password" placeholder="٦ حروف على الأقل" />' +
      '<label class="fld-label" style="margin-top:6px;">تأكيد كلمة السر الجديدة</label>' +
      '<input class="fld-input" id="posMyPassNew2" type="password" autocomplete="new-password" placeholder="اكتبها تاني" />' +
      '<button type="button" class="btn-main btn-navy" id="posMyPassSave" style="margin-top:8px;">حفظ كلمة السر</button>' +
      '<div id="posMyPassStatus" class="row-meta" style="margin-top:6px;min-height:16px;"></div>';
    scr.appendChild(card);
    $('posMyPassSave').addEventListener('click', save);
  }

  function boot() {
    var tries = 0;
    var iv = setInterval(function () {
      tries++;
      mount();
      if ($(CARD) || tries > 40) clearInterval(iv);
    }, 400);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
