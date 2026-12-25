/* =====================================================================
   التقارير الكاملة — فترة/فرع/نوع + طباعة A4
   ===================================================================== */
(function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }; }); }
  function money(n) { return (Number(n) || 0).toFixed(2); }
  function num(n) { return Number(n) || 0; }
  function db() { try { return Store.read() || {}; } catch (e) { return {}; } }
  function two(n) { return (n < 10 ? '0' : '') + n; }
  function today() { var d = new Date(); return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()); }
  /* تاريخ مقروء بدل 2026-12-24T09:09:06.297Z */
  function fmtDate(v) {
    var s0 = String(v || '').trim();
    if (!s0) return '';
    var d = /Z$|[+-]\d{2}:?\d{2}$/.test(s0) ? new Date(s0) : new Date(s0.replace(' ', 'T'));
    if (isNaN(d.getTime())) return s0;
    var h = d.getHours(), suf = h < 12 ? 'ص' : 'م', h12 = h % 12; if (!h12) h12 = 12;
    return two(d.getDate()) + '/' + two(d.getMonth() + 1) + '/' + d.getFullYear() + ' — ' + two(h12) + ':' + two(d.getMinutes()) + ' ' + suf;
  }
  /* هل الستور جاب بيانات فعلًا؟ (قبل كده الأرقام بتطلع أصفار كأنها تقرير) */
  function loaded(d) {
    return !!((d.items || []).length || (d.invoices || []).length || (d.returns || []).length || (d.stock || []).length);
  }
  function itemName(code) {
    var it = (db().items || []).filter(function (x) { return String(x.item_code) === String(code); })[0];
    return it ? it.name_ar : code;
  }
  function itemCost(code) {
    var it = (db().items || []).filter(function (x) { return String(x.item_code) === String(code); })[0];
    return it ? num(it.cost_price) : 0;
  }
  function inRange(row) {
    var from = ($('posRepFrom') || {}).value || '', to = ($('posRepTo') || {}).value || '';
    var at = String(row.created_at || '').slice(0, 10);
    if (from && at < from) return false;
    if (to && at > to) return false;
    var br = ($('posRepBranch') || {}).value || '';
    if (br && String(row.branch_id) !== String(br)) return false;
    return true;
  }
  function type() {
    var a = document.querySelector('#posRepTabs .chip.active');
    return a ? a.getAttribute('data-rep') : 'sales';
  }

  /* حساب واحد للأرباح والمبيعات — بيستخدمه التاب والـKPI بتاع شاشة محمد */
  function stats(from, to, branch) {
    var d = db();
    function lineVal(l) { return num(l.line_total != null ? l.line_total : num(l.qty) * num(l.unit_price)); }
    function lineCost(l, code) { return num(l.unit_cost != null ? l.unit_cost : itemCost(code)); }
    function pass(row) {
      var at = String(row.created_at || '').slice(0, 10);
      if (from && at < from) return false;
      if (to && at > to) return false;
      if (branch && String(row.branch_id) !== String(branch)) return false;
      return true;
    }
    var map = {}, sales = 0, invCount = 0;
    (d.invoices || []).filter(pass).forEach(function (i) {
      invCount++;
      sales += num(i.total);
      var lines = i.lines || [];
      var sub = lines.reduce(function (a, l) { return a + lineVal(l); }, 0);
      var disc = num(i.discount);
      lines.forEach(function (l) {
        var k = String(l.item_code);
        var val = lineVal(l);
        var share = sub > 0 ? (val / sub) * disc : 0;
        map[k] = map[k] || { code: k, qty: 0, val: 0, cost: 0, retQty: 0, retVal: 0 };
        map[k].qty += num(l.qty);
        map[k].val += (val - share);
        map[k].cost += num(l.qty) * lineCost(l, k);
      });
    });
    var retTotal = 0;
    (d.returns || []).filter(pass).forEach(function (r) {
      retTotal += num(r.total);
      (r.lines || []).forEach(function (l) {
        var k = String(l.item_code);
        if (!map[k]) return;
        map[k].retQty += num(l.qty);
        map[k].retVal += num(l.qty) * num(l.price);
      });
    });
    var arr = Object.keys(map).map(function (k) { return map[k]; }).map(function (m) {
      var netQty = +(m.qty - m.retQty).toFixed(4);
      var unitCost = m.qty > 0 ? (m.cost / m.qty) : itemCost(m.code);
      var netVal = +(m.val - m.retVal).toFixed(2);
      var netCost = +(netQty * unitCost).toFixed(2);
      return { code: m.code, qty: netQty, val: netVal, cost: netCost, profit: +(netVal - netCost).toFixed(2) };
    }).filter(function (m) { return m.qty !== 0 || m.val !== 0; })
      .sort(function (a, b) { return b.val - a.val; });
    var profit = arr.reduce(function (a, r) { return a + r.profit; }, 0);
    return { arr: arr, sales: +sales.toFixed(2), invoices: invCount, returns: +retTotal.toFixed(2), profit: +profit.toFixed(2) };
  }

  window.POSProfit = {
    stats: function (from, to, branch) { return stats(from || '', to || '', branch || ''); },
    today: function () { var t = today(); return stats(t, t, ''); }
  };

  function build() {
    var t = type(), d = db(), head = [], rows = [], totals = null;
    var body = $('posRepBody');
    if (body && !loaded(d)) {
      body.innerHTML = '<div class="row-meta">جارٍ تحميل البيانات…</div>';
      return;
    }
    if (t === 'sales') {
      var inv = (d.invoices || []).filter(inRange);
      var canDel = false;
      try { canDel = !!(window.DA && DA.me && DA.me() && DA.me().role === 'manager'); } catch (e) {}
      head = ['التاريخ', 'الفاتورة', 'الفرع', 'الكاشير', 'الصافي', 'الخصم', 'الإجمالي', 'الدفع'];
      if (canDel) head = head.concat(['حذف']);
      inv.forEach(function (i) {
        var row = [fmtDate(i.created_at), i.invoice_no, i.branch_id, i.user_id || '', money(i.subtotal), money(i.discount), money(i.total), i.payment_method === 'credit' ? 'آجل' : 'نقدي'];
        if (canDel) row.push('<button type="button" class="chip" data-delinv="' + esc(i.invoice_no) + '" style="color:#B42318;border-color:#E7B4B4;">حذف</button>');
        rows.push(row);
      });
      var net = inv.reduce(function (a, i) { return a + num(i.total); }, 0);
      var disc = inv.reduce(function (a, i) { return a + num(i.discount); }, 0);
      var ret = (d.returns || []).filter(inRange).reduce(function (a, r) { return a + num(r.total); }, 0);
      totals = [['عدد الفواتير', inv.length], ['إجمالي المبيعات', money(net)], ['إجمالي الخصم', money(disc)], ['المرتجعات', money(ret)], ['الصافي بعد المرتجع', money(net - ret)]];
    } else if (t === 'items' || t === 'profit') {
      /* الأرقام بتتحسب زي D1 بالظبط:
         - المبيعات = مجموع سطور الفاتورة ناقص الخصم (الخصم بيتوزع على السطور بنسبة قيمتها)
         - التكلفة = تكلفة وقت البيع لو الفاتورة محفوظة بيها (unit_cost)، وإلا سعر الشراء الحالي
         - المرتجعات بتتخصم كمية وقيمة وتكلفة */
      var res = stats(
        ($('posRepFrom') || {}).value || '',
        ($('posRepTo') || {}).value || '',
        ($('posRepBranch') || {}).value || ''
      );
      var arr = res.arr;
      if (t === 'items') {
        head = ['الصنف', 'الكود', 'الكمية', 'القيمة'];
        arr.forEach(function (r) { rows.push([itemName(r.code), r.code, money(r.qty), money(r.val)]); });
        totals = [['عدد الأصناف المبيعة', arr.length], ['إجمالي القيمة', money(arr.reduce(function (a, r) { return a + r.val; }, 0))]];
      } else {
        head = ['الصنف', 'الكود', 'الكمية', 'المبيعات', 'التكلفة', 'الربح', 'هامش %'];
        arr.forEach(function (r) {
          rows.push([itemName(r.code), r.code, money(r.qty), money(r.val), money(r.cost), money(r.profit), r.val ? ((r.profit / r.val) * 100).toFixed(1) : '0']);
        });
        totals = [['إجمالي الربح', money(res.profit)], ['إجمالي المبيعات', money(arr.reduce(function (a, r) { return a + r.val; }, 0))]];
      }
    } else if (t === 'returns') {
      var rl = (d.returns || []).filter(inRange);
      head = ['التاريخ', 'المرتجع', 'الفاتورة', 'الفرع', 'القيمة', 'السبب'];
      rl.forEach(function (r) { rows.push([fmtDate(r.created_at), r.return_no, r.invoice_no, r.branch_id, money(r.total), r.reason || '']); });
      totals = [['عدد المرتجعات', rl.length], ['إجمالي القيمة', money(rl.reduce(function (a, r) { return a + num(r.total); }, 0))]];
    } else if (t === 'stock') {
      head = ['الصنف', 'الكود', 'الفرع', 'التشغيلة', 'الصلاحية', 'الرصيد', 'التكلفة', 'قيمة الرصيد'];
      var st = (d.stock || []).filter(function (s) {
        var br = ($('posRepBranch') || {}).value || '';
        return !br || String(s.branch_id) === String(br);
      });
      var val = 0;
      st.sort(function (a, b) { return String(a.item_code).localeCompare(String(b.item_code)); }).forEach(function (s) {
        var v = num(s.qty) * itemCost(s.item_code); val += v;
        rows.push([itemName(s.item_code), s.item_code, s.branch_id, s.batch_no || '', fmtDate(s.expiry_date), money(s.qty), money(itemCost(s.item_code)), money(v)]);
      });
      totals = [['عدد التشغيلات', st.length], ['قيمة المخزون بالتكلفة', money(val)]];
    }
    /* الإحصاءات جريد مرن (٢×٢ على الموبايل) بدل سطر واحد بيتكسر */
    var html = '<div class="pos-totals">' +
      totals.map(function (p) { return '<div class="pos-tot"><span class="k">' + esc(p[0]) + '</span><span class="v">' + esc(p[1]) + '</span></div>'; }).join('') + '</div>';
    if (!rows.length) html += '<div class="row-meta">مفيش بيانات في الفترة دي.</div>';
    else html += '<div style="overflow-x:auto;"><table style="width:100%;font-size:11.5px;"><thead><tr>' +
      head.map(function (h) { return '<th align="right">' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td style="white-space:nowrap;">' + (/^<button /.test(String(c)) ? c : esc(c)) + '</td>'; }).join('') + '</tr>'; }).join('') +
      '</tbody></table></div>';
    if (t === 'profit') {
      html += '<div class="row-meta" style="margin-top:6px;">الربح = المبيعات بعد الخصم − التكلفة، بعد خصم المرتجعات. التكلفة هي تكلفة وقت البيع لو محفوظة مع الفاتورة، وإلا سعر الشراء الحالي.</div>';
    }
    html += '<button type="button" class="btn-main btn-green" id="posRepPrint" style="margin-top:8px;">طباعة التقرير A4</button>';
    $('posRepBody').innerHTML = html;
    $('posRepPrint').addEventListener('click', function () { printReport(head, rows, totals); });
    [].slice.call($('posRepBody').querySelectorAll('[data-delinv]')).forEach(function (b) {
      b.addEventListener('click', function () { askDelete(b.getAttribute('data-delinv')); });
    });
  }

  /* حذف فاتورة — للمدير بس، بسبب إلزامي وتأكيد */
  function askDelete(invoiceNo) {
    var doIt = function (reason) {
      var r = String(reason || '').trim();
      if (!r) { alert('السبب إلزامي لحذف الفاتورة'); return; }
      if (!confirm('تأكيد حذف الفاتورة ' + invoiceNo + '؟ الحذف بيتسجل في سجل العمليات.')) return;
      Store.deleteDoc('invoices', invoiceNo).then(function () {
        try { if (window.POSBridge && POSBridge.toast) POSBridge.toast('تم حذف الفاتورة ' + invoiceNo); } catch (e) {}
        return Store.reload();
      }).then(function () { build(); }).catch(function (e) {
        alert('تعذر حذف الفاتورة: ' + ((e && e.message) || e));
      });
    };
    if (typeof window.askReason === 'function') {
      try { window.askReason('سبب حذف الفاتورة ' + invoiceNo, doIt); return; } catch (e) {}
    }
    doIt(prompt('سبب حذف الفاتورة ' + invoiceNo + ':') || '');
  }

  function printReport(head, rows, totals) {
    var w = window.open('', '_blank');
    if (!w) return alert('المتصفح منع نافذة الطباعة');
    var from = ($('posRepFrom') || {}).value || '', to = ($('posRepTo') || {}).value || '';
    var br = ($('posRepBranch') || {}).value || '';
    var title = { sales: 'تقرير المبيعات', items: 'تقرير الأصناف', profit: 'تقرير الأرباح', returns: 'تقرير المرتجعات', stock: 'تقرير المخزون' }[type()] || 'تقرير';
    w.document.write('<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>' + esc(title) + '</title><style>' +
      '@page{size:A4;margin:12mm;}body{font-family:Tahoma,Arial,sans-serif;color:#091326;padding:6px;}' +
      'h1{font-size:17px;margin:0 0 2px;}h2{font-size:12px;margin:0 0 10px;color:#555;font-weight:700;}' +
      'table{width:100%;border-collapse:collapse;font-size:11px;}th,td{border:1px solid #bbb;padding:4px;text-align:right;}th{background:#F3F4F6;}' +
      '.tot{margin:10px 0;font-size:12px;font-weight:800;}.tot span{margin-inline-end:14px;}@media print{button{display:none;}}</style></head><body>' +
      '<h1>صيدليات د. هاني مشعل — ' + esc(title) + '</h1>' +
      '<h2>الفترة: ' + esc(from || 'من البداية') + ' → ' + esc(to || today()) + ' • الفرع: ' + esc(br || 'كل الفروع') + ' • طُبع: ' + new Date().toLocaleString('ar-EG') + '</h2>' +
      '<div class="tot">' + totals.map(function (p) { return '<span>' + esc(p[0]) + ': ' + esc(p[1]) + '</span>'; }).join('') + '</div>' +
      '<table><thead><tr>' + head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>' +
      rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('') +
      '</tbody></table><button onclick="window.print()">طباعة</button></body></html>');
    w.document.close();
  }

  function mount() {
    var scr = $('scr-reports'); if (!scr || $('posRepCard')) return;
    var card = document.createElement('div');
    card.className = 'card'; card.id = 'posRepCard';
    card.innerHTML = '<div class="card-title">التقارير الكاملة</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px;">' +
      '<div><div class="fld-label">من تاريخ</div><input class="fld-input" id="posRepFrom" type="date" value="' + today() + '" /></div>' +
      '<div><div class="fld-label">إلى تاريخ</div><input class="fld-input" id="posRepTo" type="date" value="' + today() + '" /></div></div>' +
      '<div class="fld-label">الفرع</div><select class="fld-input" id="posRepBranch"><option value="">كل الفروع</option><option value="1">المخزن الرئيسي</option><option value="2">فرع ٢</option></select>' +
      '<div class="chip-row" id="posRepTabs" style="margin-top:8px;">' +
      '<button type="button" class="chip active" data-rep="sales">المبيعات</button>' +
      '<button type="button" class="chip" data-rep="items">الأصناف</button>' +
      '<button type="button" class="chip" data-rep="profit">الأرباح</button>' +
      '<button type="button" class="chip" data-rep="returns">المرتجعات</button>' +
      '<button type="button" class="chip" data-rep="stock">المخزون</button></div>' +
      '<div id="posRepBody" style="margin-top:8px;"></div>';
    scr.appendChild(card);
    [].slice.call(card.querySelectorAll('#posRepTabs .chip')).forEach(function (c) {
      c.addEventListener('click', function () {
        [].slice.call(card.querySelectorAll('#posRepTabs .chip')).forEach(function (x) { x.classList.remove('active'); });
        c.classList.add('active');
        build();
      });
    });
    ['posRepFrom', 'posRepTo', 'posRepBranch'].forEach(function (id) { $(id).addEventListener('change', build); });
    build();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  setTimeout(mount, 800); setTimeout(mount, 2500);
  /* التقرير لازم يتحدث لما البيانات توصل (كان بيفضل أصفار من أول تحميل) */
  try { if (window.Store && Store.subscribe) Store.subscribe(function () { if ($('posRepCard')) build(); }); } catch (e) {}
  try { if (window.Store && Store.ready && Store.ready.then) Store.ready.then(function () { if ($('posRepCard')) build(); }); } catch (e) {}
  window.POSReports = { mount: mount, build: build };
})();
