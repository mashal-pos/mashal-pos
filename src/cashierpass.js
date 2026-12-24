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
  /* الحسابات المشتركة: cashier1 للفرع الأول وcashier2 للفرع الثاني.
     بنعدّل الحسابات الموجودة بالاسم — مفيش إنشاء ولا تغيير أسماء. */
  function targets() {
    var map = window.__API_CASHIER_USERS__ || { '1': 'cashier1', '2': 'cashier2' };
    var rows = staffRows();
    var out = [];
    [1, 2].forEach(function (br) {
      var uname = String(map[String(br)] || ('cashier' + br));
      var hit = rows.filter(function (s) { return String(s.username || '').toLowerCase() === uname.toLowerCase(); })[0];
      if (!hit) {
        hit = rows.filter(function (s) { return String(s.role) === 'cashier' && Number(s.branch_id || 1) === br; })[0];
      }
      out.push({ row: hit || null, username: hit ? String(hit.username || uname) : uname, branch: br, missing: !hit });
    });
    return out;
  }

  function save() {
    var list = targets().filter(function (t) { return !!t.row; });
    if (!list.length) { status('مش لاقي حسابات الكاشير في البيانات.', 'err'); return; }
    var p1 = $('posCPNew') ? $('posCPNew').value : '';
    var p2 = $('posCPNew2') ? $('posCPNew2').value : '';
    if (!p1 || p1.length < 6) { status('كلمة السر الجديدة قصيرة — ٦ حروف أو أرقام على الأقل.', 'err'); return; }
    if (p1 !== p2) { status('كلمتين السر مش زي بعض.', 'err'); return; }
    var btn = $('posCPSave');
    if (btn) { btn.disabled = true; btn.textContent = 'بيتم الحفظ...'; }
    status('بيتم الحفظ...');
    var done = [];
    var chain = Promise.resolve();
    list.forEach(function (t) {
      if (!t.row) return;
      chain = chain.then(function () {
        var payload = {
          staff: {
            user_id: t.row.user_id, name: t.row.name, role: t.row.role || 'cashier',
            branch_id: t.row.branch_id || t.branch,
            username: t.row.username, active: 1, password: p1
          }
        };
        return Promise.resolve(window.Store.op('staff.write', payload)).then(function (r) {
          if (r && r.ok === false) throw new Error((r.error || 'مرفوض') + ' — ' + t.username);
          done.push('فرع ' + t.branch + ' (' + t.row.username + ')');
        });
      });
    });
    chain.then(function () {
      if (btn) { btn.disabled = false; btn.textContent = 'حفظ كلمة السر'; }
      if ($('posCPNew')) $('posCPNew').value = '';
      if ($('posCPNew2')) $('posCPNew2').value = '';
      status('اتحفظت للفرعين: ' + done.join('، ') + ' ✓ — كل أجهزة الكاشير اللي داخلة هتخرج، ويدخلوا بالكلمة الجديدة ويختاروا فرعهم.', 'ok');
    }).catch(function (e) {
      if (btn) { btn.disabled = false; btn.textContent = 'حفظ كلمة السر'; }
      status('الحفظ فشل: ' + (e && e.message ? e.message : e), 'err');
    });
  }

  function label(t) {
    if (!t) return 'مش موجود';
    if (!t.row) return t.username + ' — لسه بتتحمّل';
    return t.username + ' — ' + (t.row.name || '');
  }

  /* البيانات بتوصل من المزامنة بعد الرسم — نحدّث الأسماء لما توصل */
  function refreshLabels() {
    var card = $(CARD);
    if (!card) return;
    var list = targets();
    var a = $('posCPName1'), b = $('posCPName2');
    if (a) a.textContent = label(list[0]);
    if (b) b.textContent = label(list[1]);
    var btn = $('posCPSave');
    if (btn) btn.disabled = !(list[0] && list[0].row) && !(list[1] && list[1].row);
  }

  function mount() {
    var scr = $('scr-reports');
    if (!scr || $(CARD)) return;
    var list = targets();
    var card = document.createElement('div');
    card.className = 'card';
    card.id = CARD;
    card.innerHTML =
      '<div class="card-title"><span>كلمة سر الكاشير</span></div>' +
      '<div class="row-meta" style="margin-bottom:6px;">الكاشير بيدخل بكلمة سر واحدة ويختار فرعه من شاشة الدخول. من هنا تحدد كلمة السر المشتركة للفرعين أو تغيّرها — من غير ما حد يشوفها.</div>' +
      '<div class="perm-row" style="margin-bottom:4px;"><span>حساب الفرع الأول</span><span class="pill st-4" id="posCPName1">' +
      esc(label(list[0])) + '</span></div>' +
      '<div class="perm-row" style="margin-bottom:6px;"><span>حساب الفرع الثاني</span><span class="pill st-4" id="posCPName2">' +
      esc(label(list[1])) + '</span></div>' +
      '<label class="fld-label">كلمة السر الجديدة</label>' +
      '<input class="fld-input" id="posCPNew" type="password" autocomplete="new-password" placeholder="٦ حروف على الأقل" />' +
      '<label class="fld-label" style="margin-top:6px;">تأكيد كلمة السر</label>' +
      '<input class="fld-input" id="posCPNew2" type="password" autocomplete="new-password" placeholder="اكتبها تاني" />' +
      '<button type="button" class="btn-main btn-green" id="posCPSave" style="margin-top:8px;">حفظ كلمة السر</button>' +
      '<div id="posCPStatus" class="row-meta" style="margin-top:6px;min-height:16px;"></div>';
    scr.appendChild(card);
    $('posCPSave').addEventListener('click', save);
    refreshLabels();
    try { if (window.Store && Store.subscribe) Store.subscribe(refreshLabels); } catch (e) {}
    setTimeout(refreshLabels, 1500);
    setTimeout(refreshLabels, 4000);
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

  window.POSCashierPass = { mount: mount, targets: targets };
})();
