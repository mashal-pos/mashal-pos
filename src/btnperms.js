/* =====================================================================
   الصلاحيات على مستوى كل زرار — المدير يحدد مين يقدر يعمل كل عملية
   القواعد بتتخزن في meta.perms وبتتنفذ جوه الكود (مش مجرد إخفاء أزرار).
   ===================================================================== */
(function () {
  'use strict';
  var ROLES = [['manager', 'مدير'], ['pharmacist', 'صيدلي'], ['cashier', 'كاشير'], ['storekeeper', 'أمين مخزن']];
  var ACTIONS = [
    ['price_edit', 'تعديل سعر الصنف', ['manager']],
    ['item_delete', 'إخفاء/حذف صنف', ['manager']],
    ['invoice_delete', 'حذف فاتورة', ['manager']],
    ['discount', 'خصم على الفاتورة', ['manager', 'cashier']],
    ['sell_no_stock', 'بيع بدون رصيد', ['manager', 'pharmacist']],
    ['rx_view', 'عرض صورة الوصفة', ['manager', 'pharmacist']],
    ['returns_create', 'عمل مرتجع', ['manager', 'pharmacist']],
    ['deficit_settle', 'تسوية نقص', ['manager']],
    ['stock_transfer', 'تحويل بين المخازن', ['manager', 'storekeeper']],
    ['stock_location', 'تحديد رف/درج', ['manager', 'storekeeper']],
    ['shift_close', 'إغلاق الوردية وتسليم الدرج', ['manager']],
    ['import_items', 'استيراد أصناف', ['manager']],
    ['backup', 'نسخة احتياطية واسترجاع', ['manager']],
    ['report_export', 'تصدير التقارير', ['manager']],
    ['manual_order', 'إدخال طلب/وصفة يدوي', ['manager', 'pharmacist']]
  ];
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function db() { try { return Store.read() || {}; } catch (e) { return {}; } }
  function toast(msg, ok) {
    if (window.POSBridge && POSBridge.toast) return POSBridge.toast(msg);
    var t = document.createElement('div');
    t.textContent = msg;
    t.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:' + (ok === false ? '#B42318' : '#091326') +
      ';color:#fff;padding:10px 18px;border-radius:10px;font-size:13px;font-weight:800;z-index:99999;';
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, 3200);
  }
  function rules() {
    var d = db(), saved = (d.meta && d.meta.perms) || {};
    var out = {};
    ACTIONS.forEach(function (a) { out[a[0]] = (saved[a[0]] && saved[a[0]].length !== undefined) ? saved[a[0]].slice() : a[2].slice(); });
    return out;
  }
  function role() {
    if (window.POSPerms && POSPerms.current) { var u = POSPerms.current(); if (u) return String(u.role || ''); }
    if (window.POSUser && POSUser.role) { try { return String(POSUser.role() || ''); } catch (e) {} }
    return '';
  }
  function can(action) {
    var r = role();
    var allowed = rules()[action] || [];
    if (!r) return allowed.indexOf('manager') >= 0;   // بدون مستخدم محدد: المدير بس
    return allowed.indexOf(r) >= 0;
  }
  function label(action) {
    var a = ACTIONS.filter(function (x) { return x[0] === action; })[0];
    return a ? a[1] : action;
  }
  function require(action) {
    if (can(action)) return true;
    toast('مش مسموح لك بـ«' + label(action) + '» — راجع المدير لو محتاج الصلاحية.', false);
    return false;
  }

  /* ---- شاشة المصفوفة (المدير) ---- */
  function renderMatrix() {
    var box = $('posPermsBody'); if (!box) return;
    var r = rules();
    var html = '<table style="width:100%;font-size:11.5px;"><thead><tr><th align="right">العملية</th>' +
      ROLES.map(function (x) { return '<th align="center">' + esc(x[1]) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      ACTIONS.map(function (a) {
        return '<tr><td style="font-weight:700;">' + esc(a[1]) + '</td>' + ROLES.map(function (x) {
          var on = (r[a[0]] || []).indexOf(x[0]) >= 0;
          return '<td align="center"><input type="checkbox" data-perm="' + esc(a[0]) + '" data-role="' + esc(x[0]) + '"' + (on ? ' checked' : '') + ' /></td>';
        }).join('') + '</tr>';
      }).join('') + '</tbody></table>' +
      '<div class="row-meta" style="margin-top:6px;">لو شلت الصلاحية من كل الأدوار، العملية تبقى للمدير بس.</div>';
    box.innerHTML = html;
  }
  function save() {
    var d = db(), perms = {};
    [].slice.call(document.querySelectorAll('#posPermsBody input[data-perm]')).forEach(function (c) {
      var a = c.getAttribute('data-perm'), r = c.getAttribute('data-role');
      perms[a] = perms[a] || [];
      if (c.checked) perms[a].push(r);
    });
    Object.keys(perms).forEach(function (a) { if (!perms[a].length) perms[a] = ['manager']; });
    d.meta = d.meta || {};
    d.meta.perms = perms;
    Store.write(d).then(function () {
      Store.db.collection('meta').doc('app').set({ perms: perms }, { merge: true }).catch(function () {});
      toast('تم حفظ الصلاحيات');
    }).catch(function (e) { toast('تعذر الحفظ: ' + ((e && e.code) || 'خطأ'), false); });
  }

  function mount() {
    var scr = $('scr-perms') || $('scr-roles'); if (!scr || $('posPermsCard')) return;
    var card = document.createElement('div');
    card.className = 'card'; card.id = 'posPermsCard';
    card.innerHTML = '<div class="card-title">الصلاحيات على مستوى كل زرار</div>' +
      '<div class="row-meta" style="margin-bottom:6px;">حدد مين يقدر ينفذ كل عملية. التنفيذ بيتحقق منه في الكود نفسه، مش إخفاء زرار بس.</div>' +
      '<div id="posPermsBody"></div>' +
      '<button type="button" class="btn-main btn-green" id="posPermsSave" style="margin-top:8px;">حفظ الصلاحيات</button>';
    scr.appendChild(card);
    renderMatrix();
    $('posPermsSave').addEventListener('click', save);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  setTimeout(mount, 800); setTimeout(mount, 2500);

  window.POSPerms2 = { can: can, require: require, rules: rules, ACTIONS: ACTIONS, ROLES: ROLES, mount: mount, save: save };
})();
