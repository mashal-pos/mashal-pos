/* =====================================================================
   استرجاع كلمة السر — طلب من شاشة الدخول + إدارة الطلبات عند المدير
   إضافة فقط (مفيش تعديل على تصميم محمد)
   السيرفر: /api/password-request (بدون تسجيل دخول) · /api/password-requests · /api/password-reset
   ===================================================================== */
(function () {
  'use strict';
  if (window.__DATA_MODE__ !== 'api') return;

  var BASE = window.__API_BASE__ || '';
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function toast(m, ok) {
    if (window.POSBridge && POSBridge.toast) return POSBridge.toast(m);
    try { if (typeof notify === 'function') return notify(m); } catch (e) {}
    var t = document.createElement('div');
    t.textContent = m;
    t.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:' + (ok === false ? '#B42318' : '#091326') + ';color:#fff;padding:10px 18px;border-radius:10px;font-size:13px;font-weight:800;z-index:99999;';
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, 3200);
  }
  function token() { try { return localStorage.getItem('mashal_api_token') || ''; } catch (e) { return ''; } }
  function api(path, opts) {
    opts = opts || {};
    var h = { 'content-type': 'application/json' };
    if (opts.auth && token()) h.authorization = 'Bearer ' + token();
    return fetch(BASE + path, { method: opts.method || 'GET', headers: h, body: opts.body ? JSON.stringify(opts.body) : undefined })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) { var e = new Error(j.error || ('HTTP ' + r.status)); e.status = r.status; throw e; } return j; }); });
  }
  function modal(title, html) {
    if (typeof window.openModal === 'function') return window.openModal(title, html);
    var ov = document.createElement('div');
    ov.className = 'modal-ov open';
    ov.innerHTML = '<div class="modal-card"><div class="card-title">' + esc(title) + '</div>' + html + '</div>';
    document.body.appendChild(ov);
  }
  function closeModal() { try { if (typeof window.closeModal === 'function') window.closeModal(); } catch (e) {} }

  /* ---------- طلب استرجاع (من شاشة الدخول) ---------- */
  function defaultUser() {
    try {
      if (window.__API_PAGE__ === 'cashier') {
        var br = (typeof window.__cashierBranch === 'function') ? window.__cashierBranch() : 1;
        var cmap = window.__API_BRANCH_USERS__ || window.__API_CASHIER_USERS__ || {};
        return cmap[String(br)] || 'cashier1';
      }
      var mbr = (typeof window.__loginBranch === 'function') ? window.__loginBranch() : 1;
      var mmap = window.__API_BRANCH_USERS__ || {};
      return mmap[String(mbr)] || 'manager';
    } catch (e) { return 'manager'; }
  }
  function openRequest() {
    modal('استرجاع كلمة السر',
      '<div style="font-size:12px;color:#425B76;margin-bottom:8px;">الطلب بيوصل للمدير جوه البرنامج، وهو اللي يعمل كلمة سر مؤقتة يسلمهالك.</div>' +
      '<label class="field-label" style="display:block;">اسم المستخدم</label>' +
      '<input class="f-input" id="posPwUser" style="width:100%;" value="' + esc(defaultUser()) + '" />' +
      '<label class="field-label" style="display:block;margin-top:6px;">ملاحظة (اختياري)</label>' +
      '<input class="f-input" id="posPwNote" style="width:100%;" placeholder="مثال: كاشير فرع 1 — نسيت كلمة السر" />' +
      '<div id="posPwMsg" style="font-size:12px;font-weight:800;min-height:18px;margin-top:6px;"></div>' +
      '<button type="button" class="modal-btn" id="posPwSend" style="margin-top:4px;">إرسال الطلب للمدير</button>');
  }
  function sendRequest() {
    var u = (($('posPwUser') || {}).value || '').trim();
    var note = (($('posPwNote') || {}).value || '').trim();
    var msg = $('posPwMsg'), btn = $('posPwSend');
    if (!u) { if (msg) msg.textContent = 'اكتب اسم المستخدم'; return; }
    if (btn) { btn.disabled = true; btn.textContent = 'جارٍ الإرسال…'; }
    api('/api/password-request', { method: 'POST', body: { username: u, note: note } })
      .then(function () {
        if (msg) { msg.style.color = '#0B6B47'; msg.textContent = 'تم إرسال الطلب — المدير هيعمل كلمة سر مؤقتة.'; }
        if (btn) { btn.disabled = true; btn.textContent = 'تم الإرسال ✓'; }
      })
      .catch(function (e) {
        if (msg) { msg.style.color = '#B42318'; msg.textContent = 'تعذر الإرسال: ' + ((e && e.message) || e); }
        if (btn) { btn.disabled = false; btn.textContent = 'إرسال الطلب للمدير'; }
      });
  }

  /* ---------- كارت المدير ---------- */
  function renderCard() {
    var box = $('posPwList');
    if (!box) return;
    box.innerHTML = '<div class="row-meta">جارٍ التحميل…</div>';
    api('/api/password-requests', { auth: true }).then(function (j) {
      var rows = j.requests || [];
      if (!rows.length) { box.innerHTML = '<div class="row-meta">مفيش طلبات استرجاع جديدة.</div>'; return; }
      box.innerHTML = rows.map(function (r) {
        return '<div class="perm-row" style="align-items:center;gap:6px;">' +
          '<span style="flex:1;font-size:12px;"><b>' + esc(r.username) + '</b>' +
          (r.note ? '<div class="row-meta">' + esc(r.note) + '</div>' : '') +
          '<div class="row-meta">' + esc(String(r.created_at || '').slice(0, 16).replace('T', ' ')) + '</div></span>' +
          '<button type="button" class="chip" data-pwreset="' + esc(r.request_id) + '">كلمة سر مؤقتة</button></div>';
      }).join('');
    }).catch(function (e) {
      box.innerHTML = '<div class="row-meta">تعذر تحميل الطلبات: ' + esc((e && e.message) || e) + '</div>';
    });
  }
  function mount() {
    var scr = document.getElementById('scr-notifications');
    if (!scr || document.getElementById('posPwCard')) return;
    var card = document.createElement('div');
    card.className = 'card';
    card.id = 'posPwCard';
    card.innerHTML = '<div class="card-title">طلبات استرجاع كلمة السر</div>' +
      '<div class="row-meta" style="margin-bottom:6px;">لما حد ينسى كلمة السر، الطلب بيظهر هنا. الزرار بيعمل كلمة سر مؤقتة تتسلم له مرة واحدة.</div>' +
      '<div id="posPwList"></div>' +
      '<button type="button" class="chip" id="posPwRefresh" style="margin-top:8px;">تحديث</button>';
    scr.appendChild(card);
    renderCard();
  }

  /* ---------- تفويض الأحداث ---------- */
  document.addEventListener('click', function (e) {
    var t = e.target;
    if (!t) return;
    if (t.id === 'posForgotPw') { e.preventDefault(); openRequest(); return; }
    if (t.id === 'posPwSend') { e.preventDefault(); sendRequest(); return; }
    if (t.id === 'posPwRefresh') { e.preventDefault(); renderCard(); return; }
    if (t.getAttribute && t.getAttribute('data-pwreset')) {
      e.preventDefault();
      var rid = t.getAttribute('data-pwreset');
      t.disabled = true; t.textContent = '…';
      api('/api/password-reset', { method: 'POST', auth: true, body: { request_id: rid } }).then(function (j) {
        var box = document.getElementById('posPwOut');
        if (!box) {
          box = document.createElement('div');
          box.id = 'posPwOut';
          box.style.cssText = 'margin-top:8px;padding:10px;border:1px solid #BFE5D3;background:#E9F7F0;border-radius:10px;font-size:12.5px;font-weight:800;color:#0B6B47;';
          var card = document.getElementById('posPwCard');
          if (card) card.appendChild(box);
        }
        box.innerHTML = 'الحساب: ' + esc(j.username) + ' — كلمة السر المؤقتة: <span style="font-family:monospace;font-size:15px;letter-spacing:2px;">' + esc(j.temp_password) + '</span>' +
          '<div style="font-weight:600;color:#425B76;margin-top:4px;">سلّمها له مرة واحدة. كل الجلسات القديمة اتقفلت.</div>';
        renderCard();
      }).catch(function (err) {
        t.disabled = false; t.textContent = 'كلمة سر مؤقتة';
        toast('تعذر العملية: ' + ((err && err.message) || err), false);
      });
      return;
    }
    /* لينك «نسيت كلمة السر» في شاشة الدخول */
    var el = t;
    while (el && el !== document) {
      var txt = (el.textContent || '').trim();
      if (txt && txt.length < 40 && txt.indexOf('نسيت') === 0) {
        var ls = document.getElementById('loginScreen');
        if (ls && !ls.classList.contains('hidden')) { e.preventDefault(); e.stopPropagation(); if (e.stopImmediatePropagation) e.stopImmediatePropagation(); openRequest(); return; }
      }
      el = el.parentNode;
    }
  }, true);

  mount();
  setTimeout(mount, 1200); setTimeout(mount, 3000);
  window.POSPasswordReset = { open: openRequest, mount: mount, refresh: renderCard };
})();
