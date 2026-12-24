/* =====================================================================
   اختيار المستخدم على جهاز الكاشير + تسجيل المحاولات الممنوعة
   إضافة فقط بكلاسات محمد — مفيش تعديل على التصميم.
   ===================================================================== */
(function () {
  'use strict';
  var ROLE_AR = {
    manager: 'مدير', pharmacist: 'صيدلي', cashier: 'كاشير',
    storekeeper: 'أمين مخزن', accountant: 'محاسب', delegate: 'مندوب'
  };
  var MODAL_ID = 'posUserModal';
  var CHIP_ID = 'posUserChip';

  function users() {
    try { var d = window.Store && Store.read ? Store.read() : null; return (d && d.users) || []; } catch (e) { return []; }
  }
  function roleAr(r) { return ROLE_AR[String(r)] || String(r || ''); }
  function activeId() { try { return localStorage.getItem('meshaal_active_user') || ''; } catch (e) { return ''; } }
  function setActive(id) { try { localStorage.setItem('meshaal_active_user', String(id || '')); } catch (e) {} }
  function current() {
    var id = activeId(); if (!id) return null;
    return users().filter(function (u) { return String(u.user_id) === id; })[0] || null;
  }

  function toast(msg) {
    var t = document.createElement('div');
    t.textContent = msg;
    t.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:#091326;color:#fff;' +
      'padding:10px 18px;border-radius:10px;font-size:13px;font-weight:800;z-index:99999;box-shadow:0 6px 20px rgba(0,0,0,.3);';
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 3200);
  }

  /* تسجيل أي محاولة ممنوعة في الإشعارات (بالسبب والوقت والفرع) */
  function logBlocked(action, detail) {
    var u = current();
    var name = u ? u.name : 'غير محدد';
    var role = u ? roleAr(u.role) : '—';
    try {
      var db = window.Store && Store.read ? Store.read() : null;
      if (db) {
        if (!Array.isArray(db.notifications)) db.notifications = [];
        db.notifications.unshift({
          id: 'N-' + Date.now(),
          title: 'محاولة غير مسموحة: ' + action,
          reason: (detail ? detail + ' • ' : '') + 'المستخدم: ' + name + ' (' + role + ') • الوقت: ' + new Date().toISOString().slice(0, 16).replace('T', ' '),
          branch_id: (u && u.branch_id) || 1,
          user_id: u ? u.user_id : '',
          created_at: new Date().toISOString().slice(0, 16).replace('T', ' '),
          type: 'denied'
        });
        db.notifications = db.notifications.slice(0, 60);
        window.Store.write(db);
      }
    } catch (e) {}
    toast('مش مسموح لك بـ' + action + ' — الصلاحية دي للمدير.');
  }

  function closeModal() {
    var m = document.getElementById(MODAL_ID);
    if (m) m.remove();
  }

  function openModal(force) {
    if (document.getElementById(MODAL_ID)) return;
    var list = users();
    var m = document.createElement('div');
    m.id = MODAL_ID;
    m.style.cssText = 'position:fixed;inset:0;background:rgba(4,10,22,.72);z-index:99998;display:flex;align-items:center;justify-content:center;padding:18px;';
    var card = document.createElement('div');
    card.className = 'card';
    card.style.cssText = 'width:100%;max-width:420px;max-height:80vh;overflow:auto;background:#fff;border-radius:14px;padding:14px;';
    card.innerHTML = '<div class="card-title"><span>مين اللي على الجهاز؟</span></div>' +
      '<div style="font-size:11.5px;font-weight:700;color:#555;margin-bottom:8px;">اختر اسمك — الصلاحيات بتتطبق على اختيارك.</div>';
    if (!list.length) {
      var e = document.createElement('div');
      e.style.cssText = 'font-size:12px;font-weight:800;color:#B42318;';
      e.textContent = 'مفيش مستخدمين في البيانات. لازم المدير يضيف الموظفين الأول.';
      card.appendChild(e);
    }
    list.forEach(function (u) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn-main ' + (String(u.user_id) === activeId() ? 'btn-green' : 'btn-outline');
      b.style.cssText = 'margin:5px 0;width:100%;';
      b.textContent = u.name + ' — ' + roleAr(u.role);
      b.addEventListener('click', function () {
        setActive(u.user_id);
        closeModal();
        renderChip();
        toast('أهلاً ' + u.name + ' — الصلاحيات: ' + roleAr(u.role));
      });
      card.appendChild(b);
    });
    if (!force) {
      var skip = document.createElement('button');
      skip.type = 'button';
      skip.className = 'btn-main btn-outline';
      skip.style.cssText = 'margin:8px 0 0;width:100%;';
      skip.textContent = 'لاحقًا';
      skip.addEventListener('click', closeModal);
      card.appendChild(skip);
    }
    m.appendChild(card);
    document.body.appendChild(m);
  }

  function renderChip() {
    var bar = document.querySelector('.top-system-bar');
    if (!bar) return;
    var u = current();
    var chip = document.getElementById(CHIP_ID);
    if (!chip) {
      chip = document.createElement('button');
      chip.type = 'button';
      chip.id = CHIP_ID;
      chip.style.cssText = 'background:rgba(255,255,255,.12);color:#fff;border:1px solid rgba(255,255,255,.25);' +
        'border-radius:999px;padding:5px 12px;font-size:11.5px;font-weight:800;cursor:pointer;';
      chip.addEventListener('click', function () { openModal(true); });
      bar.appendChild(chip);
    }
    chip.textContent = u ? (u.name + ' • ' + roleAr(u.role)) : 'اختر المستخدم (اختياري)';
  }

  function ensure() {
    renderChip();                               // الاختيار اختياري — مش بيمنع البيع
  }

  window.POSUser = {
    current: current, setActive: setActive, activeId: activeId, users: users,
    roleAr: roleAr, logBlocked: logBlocked, toast: toast, open: openModal, ensure: ensure
  };

  var tries = 0;
  var iv = setInterval(function () {
    tries++;
    if (document.querySelector('.top-system-bar')) { ensure(); clearInterval(iv); }
    else if (tries > 40) clearInterval(iv);
  }, 400);
})();
