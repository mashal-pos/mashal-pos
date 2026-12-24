/* =====================================================================
   كلمة سر الكاشير — شاشة المدير
   قرار محمد: مفيش موظفين ومفيش شاشة صلاحيات، وفي نفس الوقت الكاشير
   بيدخل بحساب مشترك واحد. الكارت ده بيخلي المدير يحدد/يغيّر كلمة السر
   بتاعته من غير شاشة الموظفين.
   إضافة فقط بكلاسات محمد — مفيش تعديل على التصميم.
   ===================================================================== */
(function () {
  'use strict';
  var CARD = 'posCashierPassCard';

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function status(msg, kind) {
    var s = $('posCPStatus');
    if (!s) return;
    s.textContent = msg || '';
    s.style.color = kind === 'err' ? '#B42318' : (kind === 'ok' ? '#0B7A3B' : '#6B7280');
  }
  function staffRows() {
    try {
      var d = window.Store && Store.read ? Store.read() : null;
      return (d && d.staff) || [];
    } catch (e) { return []; }
  }
  function target() {
    var uname = String(window.__API_USER__ || '').toLowerCase();
    var rows = staffRows();
    var byName = rows.filter(function (s) { return String(s.username || '').toLowerCase() === uname; })[0];
    if (byName) return byName;
    var cashiers = rows.filter(function (s) { return String(s.role) === 'cashier'; });
    return cashiers[0] || null;
  }

  function save() {
    var t = target();
    if (!t) { status('مش لاقي حساب الكاشير في البيانات.', 'err'); return; }
    var p1 = $('posCPNew') ? $('posCPNew').value : '';
    var p2 = $('posCPNew2') ? $('posCPNew2').value : '';
    if (!p1 || p1.length < 6) { status('كلمة السر لازم ٦ حروف/أرقام على الأقل.', 'err'); return; }
    if (p1 !== p2) { status('كلمتين السر مش زي بعض.', 'err'); return; }
    var btn = $('posCPSave');
    if (btn) { btn.disabled = true; btn.textContent = 'بيتم الحفظ...'; }
    status('بيتم الحفظ...');
    var payload = {
      staff: {
        user_id: t.user_id, name: t.name, role: t.role, branch_id: t.branch_id,
        username: t.username || String(window.__API_USER__ || ''), active: 1, password: p1
      }
    };
    Promise.resolve(window.Store.op('staff.write', payload)).then(function (r) {
      if (btn) { btn.disabled = false; btn.textContent = 'حفظ كلمة السر'; }
      if (r && r.ok === false) { status('السيرفر رفض الحفظ: ' + (r.error || ''), 'err'); return; }
      if ($('posCPNew')) $('posCPNew').value = '';
      if ($('posCPNew2')) $('posCPNew2').value = '';
      status('اتحفظت — الكاشير بيدخل بيها من شاشة الكاشير. أي جلسة قديمة اتقفلت.', 'ok');
    }).catch(function (e) {
      if (btn) { btn.disabled = false; btn.textContent = 'حفظ كلمة السر'; }
      status('الحفظ فشل: ' + (e && e.message ? e.message : e), 'err');
    });
  }

  function mount() {
    var scr = $('scr-reports');
    if (!scr || $(CARD)) return;
    var t = target();
    var card = document.createElement('div');
    card.className = 'card';
    card.id = CARD;
    card.innerHTML =
      '<div class="card-title"><span>كلمة سر الكاشير</span></div>' +
      '<div class="row-meta" style="margin-bottom:6px;">الكاشير بيدخل بحساب مشترك واحد من غير ما يختار اسم. من هنا تحدد كلمة السر بتاعته أو تغيّرها.</div>' +
      '<div class="perm-row" style="margin-bottom:6px;"><span>الحساب المشترك</span><span class="pill st-4">' +
      esc(t ? (t.name + ' — ' + (t.username || t.user_id)) : 'مش موجود') + '</span></div>' +
      '<label class="fld-label">كلمة السر الجديدة</label>' +
      '<input class="fld-input" id="posCPNew" type="password" autocomplete="new-password" placeholder="٦ حروف على الأقل" />' +
      '<label class="fld-label" style="margin-top:6px;">تأكيد كلمة السر</label>' +
      '<input class="fld-input" id="posCPNew2" type="password" autocomplete="new-password" placeholder="اكتبها تاني" />' +
      '<button type="button" class="btn-main btn-green" id="posCPSave" style="margin-top:8px;">حفظ كلمة السر</button>' +
      '<div id="posCPStatus" class="row-meta" style="margin-top:6px;min-height:16px;"></div>';
    scr.appendChild(card);
    $('posCPSave').addEventListener('click', save);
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

  window.POSCashierPass = { mount: mount, target: target };
})();
