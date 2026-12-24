/* =====================================================================
   طباعة A4 لتقارير المدير وقائمة الطلبات
   إضافة فقط — من غير أي تعديل على تصميم محمد.
   الاستخدام: POSPrintA4.printReport() / POSPrintA4.printOrders()
   ===================================================================== */
(function () {
  'use strict';
  var STYLE_ID = 'pos-a4-style';
  var BOX_ID = 'posA4Print';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) { return (Number(n) || 0).toFixed(2); }
  function dt(s) {
    if (!s) return '';
    var d = new Date(s);
    if (isNaN(d.getTime())) return String(s).slice(0, 16).replace('T', ' ');
    var p = function (x) { return (x < 10 ? '0' : '') + x; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }
  function nowStr() { return dt(new Date().toISOString()); }
  function txt(id) { var e = document.getElementById(id); return e ? (e.innerText || '').trim() : ''; }

  function ensureStyle() {
    if (document.getElementById(STYLE_ID)) return;
    var st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = [
      '@media print {',
      '  body > *:not(#' + BOX_ID + ') { display: none !important; }',
      '  #' + BOX_ID + ' { display: block !important; width: 100% !important; background: #fff; color: #000; }',
      '  #' + BOX_ID + ' * { color: #000 !important; }',
      '  @page { size: A4; margin: 12mm; }',
      '}'
    ].join('\n');
    document.head.appendChild(st);
  }
  function ensureBox() {
    ensureStyle();
    var b = document.getElementById(BOX_ID);
    if (!b) {
      b = document.createElement('div');
      b.id = BOX_ID;
      b.setAttribute('dir', 'rtl');
      b.style.display = 'none';
      document.body.appendChild(b);
    }
    return b;
  }

  var CSS = [
    "font-family:'Cairo','Tajawal',Arial,sans-serif;",
    'direction:rtl;',
    'color:#000;'
  ].join('');
  var TBL = 'width:100%;border-collapse:collapse;font-size:11pt;';
  var TH = 'border:1px solid #999;padding:5px 7px;background:#eee;font-weight:700;text-align:right;';
  var TD = 'border:1px solid #999;padding:5px 7px;text-align:right;';

  function header(title, sub) {
    return '<div style="text-align:center;border-bottom:2px solid #000;padding-bottom:6px;margin-bottom:10px;">' +
      '<div style="font-size:18pt;font-weight:700;">صيدليات د. هاني مشعل</div>' +
      '<div style="font-size:10.5pt;">الفرع الأول — شبرا الخيمة</div>' +
      '<div style="font-size:13pt;font-weight:700;margin-top:5px;">' + esc(title) + '</div>' +
      (sub ? '<div style="font-size:10pt;margin-top:3px;">' + esc(sub) + '</div>' : '') +
      '</div>';
  }
  function footer() {
    return '<div style="margin-top:14px;border-top:1px solid #999;padding-top:5px;font-size:9pt;display:flex;justify-content:space-between;">' +
      '<span>تاريخ الطباعة: ' + esc(nowStr()) + '</span><span>صيدليات د. هاني مشعل — نظام نقاط البيع</span></div>';
  }
  function table(heads, rows) {
    var h = '<tr>' + heads.map(function (x) { return '<th style="' + TH + '">' + esc(x) + '</th>'; }).join('') + '</tr>';
    var b = rows.map(function (r) {
      return '<tr>' + r.map(function (c) { return '<td style="' + TD + '">' + esc(c) + '</td>'; }).join('') + '</tr>';
    }).join('');
    return '<table style="' + TBL + '">' + h + b + '</table>';
  }

  /* صفوف محتوى بلوك مبني في شاشة محمد — كل سطر جوه الصف = خلية */
  function blockRows(containerId) {
    var c = document.getElementById(containerId);
    if (!c) return [];
    return [].slice.call(c.children).map(function (row) {
      var sp = [].slice.call(row.querySelectorAll('span')).map(function (e) { return (e.innerText || '').trim(); }).filter(Boolean);
      if (sp.length >= 2) return sp;
      return (row.innerText || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
    }).filter(function (r) { return r.length; });
  }

  function printReport() {
    var from = (document.getElementById('repFrom') || {}).value || '';
    var to = (document.getElementById('repTo') || {}).value || '';
    var period = (from || to) ? ('من ' + (from || '—') + ' إلى ' + (to || '—')) : 'كل الفترات';
    var kpis = table(['المبيعات', 'عدد الفواتير', 'الربح'], [[txt('repSales') || '0.00', txt('repInvs') || '0', txt('repProfit') || '0.00']]);
    var br = blockRows('repBranches');
    var brHtml = br.length ? table(['الفرع', 'التفاصيل'], br.map(function (r) { return [r[0], r.slice(1).join(' · ')]; })) : '<div style="font-size:10pt;">لا توجد بيانات فروع.</div>';
    var t10 = blockRows('repTop10');
    var t10Html = t10.length ? table(['#', 'الصنف', 'التفاصيل'], t10.map(function (r, i) { return [String(i + 1), String(r[0] || '').replace(/^\s*\d+\s*[.)\-]\s*/, ''), r.slice(1).join(' · ')]; })) : '<div style="font-size:10pt;">لا توجد مبيعات في الفترة دي.</div>';

    var box = ensureBox();
    box.innerHTML = '<div style="' + CSS + '">' + header('تقرير المبيعات', period) +
      '<div style="margin-bottom:10px;">' + kpis + '</div>' +
      '<div style="font-size:12pt;font-weight:700;margin:12px 0 5px;">تفصيل الفروع</div>' + brHtml +
      '<div style="font-size:12pt;font-weight:700;margin:12px 0 5px;">أكثر 10 أصناف مبيعًا</div>' + t10Html +
      footer() + '</div>';
    window.print();
  }

  function statusMap() {
    var m = {};
    [].slice.call(document.querySelectorAll('#ordersList [class*="st-"]')).forEach(function (e) {
      var mm = /st-(\d+)/.exec(e.className || '');
      if (mm && !m[mm[1]]) m[mm[1]] = (e.innerText || '').trim();
    });
    return m;
  }

  function printOrders() {
    var db = null;
    try { db = window.Store && Store.read ? Store.read() : null; } catch (e) { db = null; }
    var list = ((db && db.orders) || []).filter(function (o) { return o && !o._placeholder; });
    var sm = statusMap();
    var rows = list.map(function (o, i) {
      return [String(i + 1), String(o.order_no || ''), o.customer_name || '', o.phone || '',
        String(o.branch_id || ''), money(o.total), sm[String(o.status)] || ('حالة ' + o.status), dt(o.created_at)];
    });
    var total = list.reduce(function (s, o) { return s + (Number(o.total) || 0); }, 0);
    var box = ensureBox();
    box.innerHTML = '<div style="' + CSS + '">' + header('قائمة الطلبات', list.length + ' طلب — إجمالي ' + money(total) + ' ج.م') +
      (rows.length ? table(['#', 'رقم الطلب', 'العميل', 'الهاتف', 'الفرع', 'الإجمالي', 'الحالة', 'التاريخ'], rows) : '<div style="font-size:10pt;">مفيش طلبات مسجلة.</div>') +
      footer() + '</div>';
    window.print();
  }

  function mkBtn(label, fn) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn-main btn-navy';
    b.style.cssText = 'margin:8px 0;width:100%;';
    b.textContent = label;
    b.addEventListener('click', function (ev) { ev.preventDefault(); ev.stopPropagation(); fn(); });
    return b;
  }

  function ensureButtons() {
    var rep = document.getElementById('scr-reports');
    if (rep && !document.getElementById('posPrintReport')) {
      var b1 = mkBtn('🖨️ طباعة التقرير (A4)', printReport);
      b1.id = 'posPrintReport';
      var anchor = rep.querySelector('.kpi-box');
      if (anchor && anchor.parentNode && anchor.parentNode.parentNode === rep) rep.insertBefore(b1, anchor.parentNode.nextSibling);
      else rep.appendChild(b1);
    }
    var ord = document.getElementById('scr-orders');
    if (ord && !document.getElementById('posPrintOrders')) {
      var b2 = mkBtn('🖨️ طباعة قائمة الطلبات (A4)', printOrders);
      b2.id = 'posPrintOrders';
      var ol = document.getElementById('ordersList');
      if (ol && ol.parentNode === ord) ord.insertBefore(b2, ol);
      else ord.appendChild(b2);
    }
  }

  window.POSPrintA4 = { printReport: printReport, printOrders: printOrders, ensureButtons: ensureButtons };
  setInterval(ensureButtons, 900);
  if (document.readyState !== 'loading') ensureButtons(); else document.addEventListener('DOMContentLoaded', ensureButtons);
})();
