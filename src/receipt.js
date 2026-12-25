/* =====================================================================
   قالب الإيصال الحراري (80mm) + الطباعة
   مشترك بين الكاشير والمدير — من غير أي تعديل على تصميم محمد.
   الاستخدام: POSReceipt.printInvoice(inv) / POSReceipt.printZ(data)
   ===================================================================== */
(function () {
  'use strict';

  var STYLE_ID = 'pos-print-style';
  var BOX_ID = 'posReceiptPrint';

  var PAPER_KEY = 'pos_paper_size';
  function paper() {
    try { var v = localStorage.getItem(PAPER_KEY) || '80'; return ['58', '80', 'a4'].indexOf(v) >= 0 ? v : '80'; } catch (e) { return '80'; }
  }
  function setPaper(v) {
    v = String(v);
    if (['58', '80', 'a4'].indexOf(v) < 0) v = '80';
    try { localStorage.setItem(PAPER_KEY, v); } catch (e) {}
    ensureStyle();
    return v;
  }
  /* مقاس الورق: ٥٨ مم و٨٠ مم حراري وA4 */
  function paperCss() {
    var p = paper();
    if (p === '58') return { page: '58mm auto', width: '58mm', font: '10px', margin: '1.5mm' };
    if (p === 'a4') return { page: 'A4', width: '100%', font: '12px', margin: '10mm' };
    return { page: '80mm auto', width: '80mm', font: '11.5px', margin: '2mm' };
  }
  function ensureStyle() {
    var st = document.getElementById(STYLE_ID);
    if (!st) {
      st = document.createElement('style');
      st.id = STYLE_ID;
      document.head.appendChild(st);
    }
    var c = paperCss();
    st.textContent = [
      '@media print {',
      '  body > *:not(#' + BOX_ID + ') { display: none !important; }',
      '  #' + BOX_ID + ' { display: block !important; width: ' + c.width + ' !important; max-width: ' + c.width + ' !important; box-sizing: border-box; padding: 0; margin: 0 auto; background: #fff; font-size: ' + c.font + '; }',
      '  #' + BOX_ID + ' * { color: #000 !important; }',
      '  @page { size: ' + c.page + '; margin: ' + c.margin + '; }',
      '}'
    ].join('\n');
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

  function itemName(code) {
    try {
      var d = window.Store && Store.read ? Store.read() : null;
      var it = ((d && d.items) || []).filter(function (x) { return String(x.item_code) === String(code); })[0];
      return it ? (it.name_ar || it.name_en || code) : String(code);
    } catch (e) { return String(code); }
  }

  var BRANCH = { 1: 'الفرع الأول — شبرا الخيمة', 2: 'الفرع الثاني' };
  function branchName(id) { return BRANCH[Number(id)] || ('فرع ' + (id || '')); }

  function head(title) {
    return '' +
      '<div style="text-align:center;font-weight:900;font-size:14px;letter-spacing:0;">صيدليات دكتور هاني مشعل</div>' +
      '<div style="text-align:center;font-size:10px;margin-top:2px;">' + esc(title) + '</div>' +
      '<div style="border-top:1px dashed #000;margin:6px 0;"></div>';
  }
  function row(k, v, ltr) {
    return '<div style="display:flex;justify-content:space-between;gap:6px;font-size:11px;line-height:1.7;">' +
      '<span style="flex:0 0 auto;">' + esc(k) + '</span>' +
      '<span dir="' + (ltr ? 'ltr' : 'auto') + '" style="font-weight:700;text-align:left;unicode-bidi:isolate;">' + esc(v) + '</span></div>';
  }
  function sep() { return '<div style="border-top:1px dashed #000;margin:6px 0;"></div>'; }

  /* ---------- إيصال فاتورة ---------- */
  function invoiceHTML(inv, opts) {
    opts = opts || {};
    var lines = (inv.lines || []).map(function (l) {
      var price = Number(l.unit_price != null ? l.unit_price : l.price) || 0;
      var qty = Number(l.qty) || 0;
      var tot = Number(l.line_total != null ? l.line_total : price * qty) || 0;
      return '<div style="font-size:11px;margin-top:4px;">' +
        '<div style="font-weight:700;">' + esc(l.name || l.name_ar || itemName(l.item_code)) + '</div>' +
        '<div style="display:flex;justify-content:space-between;">' +
        '<span>' + money(price) + ' × ' + qty + ' = ' + money(tot) + ' ج.م</span>' +
        '</div></div>';
    }).join('') || '<div style="font-size:11px;">لا توجد أصناف</div>';

    var sub = Number(inv.subtotal != null ? inv.subtotal : inv.total) || 0;
    var disc = Number(inv.discount) || 0;
    var total = Number(inv.total) || 0;
    var pay = inv.payment_method === 'cash' ? 'كاش' : (inv.payment_method || 'كاش');
    if (String(inv.delivery || '') === 'نعم') pay += ' — توصيل';

    return '' +
      head(branchName(inv.branch_id)) +
      row('رقم الفاتورة', inv.invoice_no || '', true) +
      row('التاريخ', dt(inv.created_at), true) +
      row('الكاشير', opts.cashier || inv.cashier_name || 'كاشير الفرع') +
      sep() + lines + sep() +
      row('الإجمالي قبل الخصم', money(sub) + ' ج.م') +
      (disc > 0 ? row('الخصم', '- ' + money(disc) + ' ج.م') : '') +
      '<div style="display:flex;justify-content:space-between;font-size:13px;font-weight:900;margin-top:4px;">' +
      '<span>الإجمالي</span><span>' + money(total) + ' ج.م</span></div>' +
      sep() +
      row('طريقة الدفع', pay) +
      '<div style="text-align:center;font-size:10px;margin-top:8px;">شكرًا لتعاملكم معنا — ألف سلامة</div>';
  }

  /* ---------- تقرير إغلاق الوردية (Z) ---------- */
  function zHTML(d) {
    d = d || {};
    return '' +
      head('تقرير إغلاق الوردية (Z)') +
      row('الفرع', branchName(d.branch_id)) +
      row('رقم الوردية', d.shift_id || '', true) +
      row('فتح الوردية', dt(d.opened_at), true) +
      row('إغلاق الوردية', dt(d.closed_at || new Date().toISOString()), true) +
      sep() +
      row('رصيد افتتاحي', money(d.opening_cash) + ' ج.م') +
      row('عدد الفواتير', String(Number(d.invoices_count) || 0)) +
      row('إجمالي المبيعات', money(d.sales) + ' ج.م') +
      (Number(d.discount) > 0 ? row('إجمالي الخصومات', money(d.discount) + ' ج.م') : '') +
      sep() +
      row('النقدية المتوقعة', money(d.expected_cash) + ' ج.م') +
      (d.counted_cash != null ? row('النقدية المعدودة', money(d.counted_cash) + ' ج.م') : '') +
      (d.counted_cash != null ? '<div style="display:flex;justify-content:space-between;font-size:13px;font-weight:900;margin-top:4px;"><span>الفرق</span><span>' + money(d.difference) + ' ج.م</span></div>' : '') +
      sep() +
      '<div style="text-align:center;font-size:10px;margin-top:6px;">توقيع الكاشير: ________________</div>' +
      '<div style="text-align:center;font-size:10px;margin-top:10px;">توقيع المدير: ________________</div>';
  }

  /* ---------- الطباعة ---------- */
  function render(inner) {
    var box = ensureBox();
    box.innerHTML = '<div dir="rtl" style="width:100%;box-sizing:border-box;font-family:\'Noto Kufi Arabic\',Tahoma,Arial,sans-serif;">' + inner + '</div>';
    box.style.display = 'block';
    return box;
  }

  function printHTML(inner) {
    var box = render(inner);
    var cleaned = false;
    function cleanup() {
      if (cleaned) return;
      cleaned = true;
      box.style.display = 'none';
    }
    try { window.addEventListener('afterprint', cleanup, { once: true }); } catch (e) {}
    setTimeout(function () { window.print(); setTimeout(cleanup, 1200); }, 60);
  }

  function printInvoice(inv, opts) { printHTML(invoiceHTML(inv, opts)); }
  function printZ(data) { printHTML(zHTML(data)); }

  window.POSReceipt = {
    paper: paper,
    setPaper: setPaper,
    invoiceHTML: invoiceHTML,
    zHTML: zHTML,
    printHTML: printHTML,
    render: render,
    printInvoice: printInvoice,
    printZ: printZ,
    money: money,
    dt: dt,
    itemName: itemName,
    branchName: branchName
  };
})();
