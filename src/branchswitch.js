/* =====================================================================
   تبديل الفرع من غير خروج — شاشة الكاشير
   الزرار اللي في الهيدر (#branchSwitchBtn) كان بيغيّر شكل الشاشة بس،
   والحقيقة إن الفرع جاي من حساب الدخول. هنا بقى بيبدّل الفرع فعلاً:
   بيطلب من الوركر توكن جديد لنفس الحساب على الفرع التاني (/api/switch-branch)،
   وبعدين بيعيد تحميل الشاشة على الفرع الجديد — من غير خروج ولا كتابة كلمة سر.
   قواعد:
   - مفيش تبديل وفي وردية مفتوحة (الوركر بيرفض بـ 409) — عشان الدرج ما يختلطش.
   - تأكيد على خطوتين (زرار الفرع ← «أيوه بدّل»)، من غير confirm() بتاعة المتصفح.
   ===================================================================== */
(function () {
  'use strict';
  if (window.__DATA_MODE__ !== 'api') return;
  if (window.__API_PAGE__ !== 'cashier') return;

  var TOKEN_KEY = 'mashal_api_token';
  var USER_KEY = 'mashal_api_user';
  var LOGIN_BRANCH_KEY = 'meshaal_login_branch';
  var OV_ID = 'posBrOv';
  var busy = false;

  function base() { return window.__API_BASE__ || ''; }
  function token() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }
  function user() { try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch (e) { return null; } }
  function myBranch() {
    var u = user();
    if (u && Number(u.branch_id)) return Number(u.branch_id);
    var code = document.getElementById('warehouseCode');
    var n = code ? Number(String(code.textContent).trim()) : 1;
    return n === 2 ? 2 : 1;
  }
  function branchName(n) { return n === 2 ? 'الفرع الثاني (2)' : 'الفرع الأول (1)'; }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }

  function close() { var o = document.getElementById(OV_ID); if (o) o.remove(); }

  function open() {
    if (busy) return;
    if (!token()) { alert('لازم تسجّل دخول الأول'); return; }
    close();
    var cur = myBranch();
    var other = cur === 1 ? 2 : 1;
    var ov = document.createElement('div');
    ov.id = OV_ID;
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(9,19,38,.55);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px;';
    ov.innerHTML = ''
      + '<div style="background:#fff;border-radius:14px;max-width:420px;width:100%;padding:18px;font-family:inherit;direction:rtl;box-shadow:0 18px 50px rgba(0,0,0,.28)">'
      + '  <div style="font-size:17px;font-weight:800;color:#091326;margin-bottom:4px">تبديل الفرع</div>'
      + '  <div style="font-size:13px;color:#4b5563;line-height:1.7;margin-bottom:14px">إنت دلوقتي على <b>' + esc(branchName(cur)) + '</b>. التبديل بيفتح الكاشير على الفرع التاني بنفس الحساب، من غير خروج.</div>'
      + '  <div style="display:flex;gap:8px;margin-bottom:10px">'
      + '    <button type="button" id="posBrGo" style="flex:1;background:#091326;color:#fff;border:0;border-radius:10px;padding:12px;font-size:14.5px;font-weight:800;cursor:pointer">انتقل إلى ' + esc(branchName(other)) + '</button>'
      + '    <button type="button" id="posBrCancel" style="flex:0 0 96px;background:#fff;color:#091326;border:1.5px solid #cbd5e1;border-radius:10px;padding:12px;font-size:14px;font-weight:700;cursor:pointer">إلغاء</button>'
      + '  </div>'
      + '  <div id="posBrMsg" style="font-size:12.5px;color:#b91c1c;line-height:1.6;min-height:0"></div>'
      + '</div>';
    document.body.appendChild(ov);
    var msg = ov.querySelector('#posBrMsg');
    ov.querySelector('#posBrCancel').addEventListener('click', close);
    ov.addEventListener('click', function (e) { if (e.target === ov) close(); });

    ov.querySelector('#posBrGo').addEventListener('click', function () {
      var go = ov.querySelector('#posBrGo');
      if (go.getAttribute('data-step') !== '2') {
        /* خطوة التأكيد التانية */
        go.setAttribute('data-step', '2');
        go.textContent = 'أيوه، بدّل الفرع';
        go.style.background = '#b45309';
        msg.style.color = '#92400e';
        msg.textContent = 'اتأكد: هتقفل الكاشير على ' + branchName(cur) + ' وتفتحه على ' + branchName(other) + '.';
        return;
      }
      busy = true;
      go.disabled = true;
      go.textContent = 'بيبدّل...';
      msg.style.color = '#4b5563';
      msg.textContent = '';
      fetch(base() + '/api/switch-branch', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: 'Bearer ' + token() },
        body: JSON.stringify({ branch_id: other })
      }).then(function (r) {
        return r.text().then(function (t) {
          var j = null;
          try { j = t ? JSON.parse(t) : null; } catch (e) { j = null; }
          if (!r.ok) {
            var e = new Error((j && j.error) || ('HTTP ' + r.status));
            e.status = r.status; e.body = j;
            throw e;
          }
          return j;
        });
      }).then(function (j) {
        try {
          localStorage.setItem(TOKEN_KEY, j.token);
          localStorage.setItem(USER_KEY, JSON.stringify(j.user));
          localStorage.setItem(LOGIN_BRANCH_KEY, String(j.branch_id));
        } catch (e) {}
        /* الشاشة كلها بتتبني من التوكن — إعادة تحميل أضمن من تعديل يدوي */
        try { if (window.Store) window.Store.branchSwitched = true; } catch (e) {}
        location.reload();
      }).catch(function (err) {
        busy = false;
        go.disabled = false;
        go.setAttribute('data-step', '1');
        go.textContent = 'انتقل إلى ' + branchName(other);
        go.style.background = '#091326';
        msg.style.color = '#b91c1c';
        if (err && err.status === 409) {
          msg.textContent = (err.body && err.body.error) || 'في وردية مفتوحة — اقفلها الأول.';
        } else if (err && err.status === 401) {
          msg.textContent = 'الجلسة انتهت — سجّل دخول تاني.';
        } else {
          msg.textContent = 'مش قادر أبدّل الفرع دلوقتي: ' + ((err && err.message) || 'حاول تاني');
        }
      });
    });
  }



  /* ---------- حارس سطر الوردية ----------
     التصميم بيقرا #shiftInvCount في كل render()؛ لو أي سكربت شاله، الـrender بيرمي
     والسلة بتتجمد. بنرجّعه فورًا لو اختفى. */
  function guardShiftSpan() {
    var el = document.getElementById('shiftStatus');
    if (!el) return;
    if (document.getElementById('shiftInvCount')) return;
    var sp = document.createElement('span');
    sp.id = 'shiftInvCount';
    sp.textContent = '0';
    el.appendChild(sp);
  }
  var sv = 0;
  var siv = setInterval(function () { sv++; guardShiftSpan(); if (sv > 600) clearInterval(siv); }, 400);
  guardShiftSpan();

  /* ---------- إصلاح قفل شاشة الدخول ----------
     onAuth في التصميم بينده refreshFromStore() قبل syncOverlay()،
     ولو refreshFromStore وقع (عنصر ناقص) الغلاف بيفضل مقفول والكاشير ما بيدخلش.
     بنلفّها: ننده الأصل جوه try، وبعدها نشيل الغلاف لو فيه مستخدم داخل. */
  function wrapOnAuth() {
    var S = window.Store;
    if (!S || typeof S.onAuth !== 'function' || S.onAuth.__guarded) return;
    var orig = S.onAuth;
    S.onAuth = function (u) {
      try { orig(u); } catch (e) { try { console.error('onAuth', e && e.message); } catch (e2) {} }
      try {
        var ov = document.getElementById('lockOverlay');
        var me = null;
        try { me = S.auth && S.auth.currentUser ? S.auth.currentUser() : null; } catch (e) {}
        if (ov && me) ov.classList.remove('show');
      } catch (e) {}
    };
    S.onAuth.__guarded = true;
  }
  var gw = 0;
  var giv = setInterval(function () { gw++; wrapOnAuth(); if (gw > 60 || (window.Store && window.Store.onAuth && window.Store.onAuth.__guarded)) clearInterval(giv); }, 200);
  wrapOnAuth();


  /* ---------- إدخال الصنف للسلة ----------
     التصميم بيدوّر على الباركود في d.code بس (اللي هو كود الصنف)، فمسح الباركود
     الحقيقي زي 000126 مكانش بيلاقي حاجة. هنا بندوّر على الباركود في بيانات المخزن. */
  /* بنلاقي قيمة الصنف من قائمة الأدوية اللي التصميم نفسه بناها (value = معرّف الصنف) */
  function drugIdFor(item) {
    var d = document.getElementById('drugDropdown');
    if (!d) return '';
    var opts = [].slice.call(d.options || []);
    var byCode = null, byName = null;
    for (var i = 0; i < opts.length; i++) {
      var o = opts[i];
      if (!o || !o.value) continue;
      var txt = String(o.textContent || '');
      if (txt.indexOf(item.item_code) >= 0) byCode = o.value;
      if (item.name_ar && txt.indexOf(String(item.name_ar)) >= 0) byName = o.value;
    }
    return byCode || byName || '';
  }
  document.addEventListener('keydown', function (e) {
    var t = e.target;
    if (!t || t.id !== 'scanInput') return;
    if (e.key !== 'Enter') return;
    var q = String(t.value || '').trim().toLowerCase();
    if (!q) return;
    var items = [];
    try { items = (window.Store && Store.read().items) || []; } catch (er) { items = []; }
    var hit = null;
    for (var i = 0; i < items.length; i++) {
      var bc = String(items[i].barcode || '').trim().toLowerCase();
      if (bc && bc === q) { hit = items[i]; break; }
    }
    if (!hit) return;                       /* مش باركود معروف → التصميم يتصرف */
    var drugId = drugIdFor(hit);
    if (!drugId) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.stopImmediatePropagation) e.stopImmediatePropagation();
    try { addDrug(drugId); } catch (er) { try { console.error('scan', er && er.message); } catch (e2) {} }
    t.value = '';
  }, true);

  /* الضغط على كارت الصنف نفسه (مش زرار «إضافة للفاتورة» بس) يضيفه */
  document.addEventListener('click', function (e) {
    var card = e.target && e.target.closest ? e.target.closest('.alt-card') : null;
    if (!card) return;
    if (e.target.closest && e.target.closest('.alt-add-btn')) return;
    var btn = card.querySelector('.alt-add-btn');
    if (!btn) return;
    var id = btn.getAttribute('data-alt-id');
    if (!id) return;
    e.preventDefault();
    try { addDrug(id); } catch (er) {}
  }, true);

  /* الزرار بتاع التصميم بيقلب state.branch محليًا — بنمسك الضغطة قبل ما توصل له.
     الضغطات البرمجية (btn.click() من branchlogin) بتعدي عادي عشان الشاشة تتظبط. */
  document.addEventListener('click', function (e) {
    var t = e.target && e.target.closest ? e.target.closest('#branchSwitchBtn') : null;
    if (!t) return;
    if (!e.isTrusted) return;
    e.preventDefault();
    e.stopPropagation();
    open();
  }, true);

  /* الزرار مايبقاش مقفول بعد الدخول */
  var tries = 0;
  var iv = setInterval(function () {
    tries++;
    var b = document.getElementById('branchSwitchBtn');
    if (b) {
      b.style.pointerEvents = 'auto';
      b.style.opacity = '1';
      b.title = 'بدّل الفرع من غير خروج';
    }
    if (tries > 40 || (b && token())) clearInterval(iv);
  }, 500);
})();
