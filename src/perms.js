/* =====================================================================
   طبقة الصلاحيات — منع فعلي على الشاشات
   القواعد زي ما هي معروضة في شاشة محمد:
     تعديل الأسعار      → manager
     حذف الفواتير        → manager
     عرض صورة الوصفة     → manager + pharmacist
   المستخدم الحالي بيتحدد من localStorage (meshaal_active_user = user_id)
   وبيرجع لصف db.users اللي فيه role.
   ===================================================================== */
(function () {
  'use strict';
  var KEY = 'meshaal_active_user';

  var RULES = {
    price_edit: ['manager'],
    invoice_delete: ['manager'],
    rx_view: ['manager', 'pharmacist'],
    backup: ['manager']
  };

  function users() {
    try {
      var d = window.Store && Store.read ? Store.read() : null;
      return (d && d.users) || [];
    } catch (e) { return []; }
  }
  function activeId() {
    try { return localStorage.getItem(KEY) || ''; } catch (e) { return ''; }
  }
  function setActive(id) {
    try { localStorage.setItem(KEY, String(id || '')); } catch (e) {}
  }
  function current() {
    var id = activeId();
    if (!id) return null;
    return users().filter(function (u) { return String(u.user_id) === id; })[0] || null;
  }
  function role() { var u = current(); return u ? String(u.role || '') : ''; }
  function isManagerApp() {
    return !!document.getElementById('btnSavePerms') || !!document.getElementById('permMatrixCard');
  }
  function can(action) {
    var allowed = RULES[action];
    if (!allowed) return true;
    var r = role();
    if (!r) return isManagerApp();     // تطبيق المدير داخل بحساب الموظفين → مدير؛ الكاشير لازم يختار مستخدم
    return allowed.indexOf(r) >= 0;
  }
  function denyMessage(action) {
    var label = { price_edit: 'تعديل الأسعار', invoice_delete: 'حذف الفواتير', rx_view: 'عرض صورة الوصفة', backup: 'النسخ الاحتياطي والاستيراد' }[action] || 'العملية';
    return 'مش مسموح لك بـ' + label + ' — الصلاحية دي للمدير بس.';
  }
  function guard(action, fn) {
    if (can(action)) return fn();
    if (window.POSBridge && POSBridge.toast) POSBridge.toast(denyMessage(action));
    else alert(denyMessage(action));
    return false;
  }

  window.POSPerms = {
    RULES: RULES, users: users, current: current, role: role, setActive: setActive,
    activeId: activeId, can: can, guard: guard, denyMessage: denyMessage
  };
})();
