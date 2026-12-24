/* =====================================================================
   طبقة عرض عربية — صفحة المدير (إضافة فقط، مفيش تغيير في تصميم محمد)
   - أسماء الحقول الخام (branch_id / shift_id / opening_cash ...) → عربي
   - التواريخ الخام (2026-12-24T09:09:06.297Z) → تاريخ ووقت مقروء
   - «السبب: null» → السطر يتخفي
   - كارت الوردية: بيانات الفرع المختار وحالة صحيحة (مفتوحة/مغلقة/مفيش وردية)
   - بعد الخروج: رسالة «انتهت الجلسة» بدل أصفار
   ===================================================================== */
(function () {
  'use strict';

  var ROLE_AR = { manager: 'مدير', admin: 'مدير', pharmacist: 'صيدلي', cashier: 'كاشير', storekeeper: 'أمين مخزن', accountant: 'محاسب', delegate: 'مندوب' };
  var FIELDS = [
    [/shift_id\s*:\s*/g, 'رقم الوردية: '],
    [/branch_id\s*:\s*/g, 'الفرع: '],
    [/opening_cash\s*:\s*/g, 'نقدية افتتاحية: '],
    [/expected_cash\s*:\s*/g, 'المتوقع في الدرج: '],
    [/counted_cash\s*:\s*/g, 'النقدية المعدودة: '],
    [/counted_cash/g, 'النقدية المعدودة'],
    [/difference\s*:\s*/g, 'الفرق: '],
    [/difference/g, 'الفرق'],
    [/user_id\s*:\s*/g, 'المستخدم: '],
    [/shift_id/g, 'رقم الوردية'],
    [/branch_id/g, 'الفرع']
  ];
  var ROLES_RE = /\b(manager|pharmacist|cashier|storekeeper|accountant|delegate|admin)\b/g;
  var ISO = /(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?/g;

  function two(n) { return (n < 10 ? '0' : '') + n; }
  function localize(m, y, mo, d, hh, mm) {
    if (hh == null) return d + '/' + mo + '/' + y;
    var zoned = /Z$/.test(m) || /[+-]\d{2}:?\d{2}$/.test(m);
    var dt = new Date(zoned ? m : (y + '-' + mo + '-' + d + 'T' + hh + ':' + mm + ':00'));
    if (isNaN(dt.getTime())) return d + '/' + mo + '/' + y;
    var h = dt.getHours(), suf = h < 12 ? 'ص' : 'م', h12 = h % 12; if (!h12) h12 = 12;
    return two(dt.getDate()) + '/' + two(dt.getMonth() + 1) + '/' + dt.getFullYear() + ' — ' + two(h12) + ':' + two(dt.getMinutes()) + ' ' + suf;
  }

  function skip(tag) {
    return tag === 'SCRIPT' || tag === 'STYLE' || tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || tag === 'OPTION';
  }

  function translate(root) {
    if (!root) return;
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        var p = n.parentNode;
        if (!p || skip((p.nodeName || '').toUpperCase())) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var nodes = [], n;
    while ((n = walker.nextNode())) nodes.push(n);
    nodes.forEach(function (t) {
      var v = t.nodeValue;
      if (!v || !v.trim()) return;
      var out = v;
      FIELDS.forEach(function (p) { out = out.replace(p[0], p[1]); });
      out = out.replace(ISO, localize);
      out = out.replace(ROLES_RE, function (k) { return ROLE_AR[k] || k; });
      /* قيمة فاضية في السيرفر بتطلع null — بنكتب «غير مسجل» بدل ما تبان كأنها خطأ */
      out = out.replace(/\bnull\b|\bundefined\b/g, 'غير مسجل');
      if (out !== v) t.nodeValue = out;
    });
    [].slice.call(root.querySelectorAll('.row-meta')).forEach(function (el) {
      if (/^السبب:\s*(—|-|null|undefined)?\s*$/.test((el.textContent || '').trim())) {
        if (el.style.display !== 'none') el.style.display = 'none';
      }
    });
  }

  /* ---------- كارت الوردية ---------- */
  function data() { try { return (window.Store && Store.read()) || {}; } catch (e) { return {}; } }
  function shiftsOf(branch) {
    return (data().shifts || []).filter(function (s) { return Number(s.branch_id) === Number(branch); });
  }
  function setTxt(el, s) { if (el && el.textContent !== s) el.textContent = s; }
  function setFirstText(el, s) {
    if (!el) return;
    var first = el.firstChild;
    if (first && first.nodeType === 3) { if (first.nodeValue !== s) first.nodeValue = s; }
    else el.insertBefore(document.createTextNode(s), el.firstChild);
  }
  function fixShiftCard() {
    var box = document.getElementById('shiftContent');
    if (!box) return;
    var hero = box.querySelector('.hero-kpi');
    if (!hero) return;
    var act = document.querySelector('.seg-btn.active[data-shift-branch]');
    var br = act ? (Number(act.getAttribute('data-shift-branch')) || 1) : 1;
    var list = shiftsOf(br);
    var open = list.filter(function (s) { return !s.closed_at || String(s.closed_at) === 'null'; })[0];
    var last = list.slice().sort(function (a, b) { return String(b.opened_at || '').localeCompare(String(a.opened_at || '')); })[0];
    var sh = open || last;
    var lbls = hero.querySelectorAll('.lbl span');
    var foots = hero.querySelectorAll('.foot span');
    var val = hero.querySelector('.val');
    if (!sh) {
      setTxt(lbls[0], 'مفيش وردية مسجلة للفرع ده');
      setTxt(lbls[1], 'الفرع: ' + br);
      setFirstText(val, '0.00 ');
      setTxt(foots[0], 'نقدية افتتاحية: 0.00');
      setTxt(foots[1], '—');
      return;
    }
    setTxt(lbls[0], 'رقم الوردية: ' + (sh.shift_id || '—'));
    setTxt(lbls[1], 'الفرع: ' + br);
    setFirstText(val, Number(sh.expected_cash || 0).toFixed(2) + ' ');
    setTxt(foots[0], 'نقدية افتتاحية: ' + Number(sh.opening_cash || 0).toFixed(2));
    setTxt(foots[1], (sh.closed_at && String(sh.closed_at) !== 'null') ? 'مغلقة' : 'مفتوحة');
  }

  /* ---------- الجلسة ---------- */
  function me() { try { return (window.DA && DA.me) ? DA.me() : null; } catch (e) { return null; } }
  function sessionNote() {
    var u = me();
    if (u) {
      try { localStorage.removeItem('pos_logged_out'); } catch (e) {}
      var old = document.getElementById('posSessionNote');
      if (old) old.remove();
      return;
    }
    var out = false;
    try { out = localStorage.getItem('pos_logged_out') === '1'; } catch (e) {}
    if (!out) return;
    var ls = document.getElementById('loginScreen');
    if (!ls || document.getElementById('posSessionNote')) return;
    var note = document.createElement('div');
    note.id = 'posSessionNote';
    note.style.cssText = 'margin:12px 18px 0;padding:10px 12px;border-radius:12px;background:#FFF4E5;color:#8A5A00;font-size:12.5px;font-weight:800;text-align:center;';
    note.textContent = 'انتهت الجلسة — سجّل الدخول من جديد. مفيش بيانات معروضة لحد ما تدخل.';
    ls.appendChild(note);
  }
  function dashKpis() {
    if (me()) return;
    ['kpiSalesToday', 'kpiSalesAll', 'kpiInvCount', 'kpiTotalInvs', 'kpiPendingCount', 'kpiExpCount', 'kpiNotifCount'].forEach(function (id) {
      var el = document.getElementById(id);
      if (el && /^[\d.,]/.test((el.textContent || '').trim())) el.textContent = '—';
    });
  }

  /* ---------- تشغيل ---------- */
  var busy = false;
  function run() {
    if (busy) return;
    busy = true;
    try {
      translate(document.body);
      fixShiftCard();
      sessionNote();
      dashKpis();
    } catch (e) {}
    setTimeout(function () { busy = false; }, 30);
  }
  window.__posfixRun = run;
  var timer = null;
  function schedule() {
    if (timer) return;
    timer = setTimeout(function () { timer = null; run(); }, 120);
  }
  function init() {
    try { new MutationObserver(schedule).observe(document.body, { childList: true, subtree: true }); } catch (e) {}
    run();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  [400, 1200, 2600, 5000].forEach(function (ms) { setTimeout(run, ms); });
  if (window.Store && Store.subscribe) Store.subscribe(function () { schedule(); });
})();
