/* =====================================================================
   دفتر المخدرات — تقرير المدير
   فلترة بالفترة والفرع، جدول كامل، طباعة A4 بترقيم صفحات، وتصدير CSV.
   البيانات من الوركر (/api/narcotics) — المدير بس، الكاشير بياخد 403.
   ===================================================================== */
(function () {
  'use strict';
  if (window.__DATA_MODE__ !== 'api') return;
  if (window.__API_PAGE__ !== 'manager') return;

  var CARD_ID = 'posNxRepCard';
  var PER_PAGE = 22;
  var rows = [];
  var lastMeta = { from: '', to: '', branch_id: 0, count: 0, total_qty: 0 };

  function $(id) { return document.getElementById(id); }
  function num(v) { var n = Number(String(v == null ? '' : v).replace(/,/g, '')); return isFinite(n) ? n : 0; }
  function money(v) { return num(v).toFixed(2); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]; }); }
  /* تاريخ النهارده بتوقيت القاهرة — toISOString بياخد UTC فبعد منتصف الليل بيرجع اليوم اللي فات */
  function today() {
    try {
      var d = new Date();
      var c = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
      if (/^\d{4}-\d{2}-\d{2}$/.test(c)) return c;
    } catch (e) {}
    return new Date().toISOString().slice(0, 10);
  }
  function base() { return window.__API_BASE__ || ''; }
  function token() { try { return localStorage.getItem('mashal_api_token') || ''; } catch (e) { return ''; } }
  function branchName(b) { return Number(b) === 2 ? 'فرع ٢ (2)' : Number(b) === 1 ? 'المخزن الرئيسي (1)' : 'كل الفروع'; }
  function toast(msg, ok) {
    var t = document.createElement('div');
    t.textContent = msg;
    t.style.cssText = 'position:fixed;bottom:18px;left:50%;transform:translateX(-50%);z-index:99999;padding:11px 16px;border-radius:10px;font-size:14px;font-weight:700;color:#fff;background:' + (ok === false ? '#b91c1c' : '#0B6B47') + ';box-shadow:0 10px 30px rgba(0,0,0,.25);';
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 3200);
  }

  var HEAD = ['التاريخ', 'رقم الفاتورة', 'الصنف', 'الكمية', 'المريض', 'الطبيب', 'رقم الروشتة', 'الكاشير'];

  function rowCells(e, withBranch) {
    var cells = [e.entry_date || '', e.invoice_no || '', (e.item_name || '') + (e.batch_no ? ' (' + e.batch_no + ')' : ''), num(e.qty).toFixed(2), e.patient_name || '', e.doctor_name || '', e.rx_no || '', e.cashier || ''];
    if (withBranch) cells.push(branchName(e.branch_id));
    return cells;
  }

  function load() {
    var from = ($('posNxRepFrom') || {}).value || '';
    var to = ($('posNxRepTo') || {}).value || '';
    var br = Number(($('posNxRepBranch') || {}).value || 0);
    var msg = $('posNxRepMsg');
    if (!token()) {
      rows = []; render();
      if (msg) { msg.style.color = '#4b5563'; msg.textContent = 'سجّل دخول الأول — التقرير بيحمّل تلقائي بعد الدخول'; }
      return;
    }
    if (msg) { msg.style.color = '#4b5563'; msg.textContent = 'بيحمّل...'; }
    var q = '/api/narcotics?from=' + encodeURIComponent(from) + '&to=' + encodeURIComponent(to) + '&branch_id=' + (br || 0) + '&_=' + Date.now();
    fetch(base() + q, { cache: 'no-store', headers: { authorization: 'Bearer ' + token() } })
      .then(function (r) { return r.text().then(function (t) { var j = null; try { j = t ? JSON.parse(t) : null; } catch (e) {} if (!r.ok) { var er = new Error((j && j.error) || ('HTTP ' + r.status)); er.status = r.status; throw er; } return j || {}; }); })
      .then(function (j) {
        rows = Array.isArray(j.entries) ? j.entries : [];
        lastMeta = { from: from, to: to, branch_id: br, count: rows.length, total_qty: num(j.total_qty) };
        render();
        if (msg) { msg.style.color = '#0B6B47'; msg.textContent = 'الأسطر: ' + rows.length + ' — إجمالي الكمية: ' + num(j.total_qty).toFixed(2); }
      })
      .catch(function (e) {
        rows = []; lastMeta = { from: from, to: to, branch_id: br, count: 0, total_qty: 0 };
        render();
        if (msg) { msg.style.color = '#b91c1c'; msg.textContent = e && e.status === 403 ? 'التقرير ده للمدير بس' : 'تعذر التحميل: ' + ((e && e.message) || e); }
      });
  }

  /* على الموبايل الجدول بيتضغط: بيانات الصرف (مريض/طبيب/روشتة) في خانة واحدة
     بدل ما الجدول يتعدى الشاشة ويتقطع */
  function compact() { try { return window.innerWidth <= 480; } catch (e) { return false; } }

  function render() {
    var body = $('posNxRepBody');
    if (!body) return;
    if (!rows.length) { body.innerHTML = '<div style="padding:14px;color:#6b7280;font-size:13px;">مفيش أسطر في الفترة دي.</div>'; return; }
    var withBranch = !Number(lastMeta.branch_id);
    var html;
    if (compact()) {
      html = '<div style="overflow-x:auto;"><table style="width:100%;font-size:11px;table-layout:fixed;border-collapse:collapse;">'
        + '<thead><tr><th style="width:22%">التاريخ</th><th style="width:20%">الفاتورة</th><th style="width:26%">الصنف</th><th style="width:10%">كمية</th><th style="width:22%">الصرف</th></tr></thead><tbody>'
        + rows.map(function (e) {
          return '<tr>'
            + '<td style="border:1px solid #e3e9f2;padding:4px 3px;">' + esc(String(e.entry_date || '').slice(5)) + '</td>'
            + '<td style="border:1px solid #e3e9f2;padding:4px 3px;direction:ltr;font-size:10px;">' + esc(e.invoice_no || '') + '</td>'
            + '<td style="border:1px solid #e3e9f2;padding:4px 3px;">' + esc(e.item_name || '') + '</td>'
            + '<td style="border:1px solid #e3e9f2;padding:4px 3px;">' + num(e.qty).toFixed(2) + '</td>'
            + '<td style="border:1px solid #e3e9f2;padding:4px 3px;font-size:10px;line-height:1.5;">'
              + esc(e.patient_name || '—') + '<br>' + esc(e.doctor_name || '—') + '<br>' + esc(e.rx_no || '—') + '</td>'
            + '</tr>';
        }).join('')
        + '</tbody></table></div>';
    } else {
      var head = HEAD.slice(); if (withBranch) head.push('الفرع');
      html = '<div style="overflow:auto;"><table class="tbl" style="width:100%;font-size:12.5px;"><thead><tr>'
        + head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>'
        + rows.map(function (e) { return '<tr>' + rowCells(e, withBranch).map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('')
        + '</tbody></table></div>';
    }
    body.innerHTML = html
      + '<div style="margin-top:8px;font-weight:800;font-size:13px;">إجمالي الكمية: ' + num(lastMeta.total_qty).toFixed(2) + ' · عدد الأسطر: ' + rows.length + '</div>';
  }

  function csvText() {
    var withBranch = !Number(lastMeta.branch_id);
    var head = HEAD.slice(); if (withBranch) head.push('الفرع');
    var lines = [head];
    rows.forEach(function (e) { lines.push(rowCells(e, withBranch)); });
    return '\ufeff' + lines.map(function (r) {
      return r.map(function (c) { var s = String(c == null ? '' : c); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',');
    }).join('\r\n');
  }

  /* BOM كبايتات صريحة (EF BB BF) — مش حرف في نص، عشان Excel على ويندوز يفتح العربي صح */
  function csvBlob() {
    var txt = csvText();
    if (txt.charAt(0) === '\ufeff') txt = txt.slice(1);
    var body = new TextEncoder().encode(txt);
    var out = new Uint8Array(3 + body.length);
    out[0] = 0xEF; out[1] = 0xBB; out[2] = 0xBF;
    out.set(body, 3);
    return new Blob([out], { type: 'text/csv;charset=utf-8;' });
  }

  function exportCsv() {
    if (!rows.length) { toast('مفيش أسطر تتصدر', false); return; }
    var blob = csvBlob();
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'narcotics-' + (lastMeta.from || 'all') + '_' + (lastMeta.to || today()) + '.csv';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
    toast('اتصدّر CSV');
  }

  function pageHTML(chunk, i, pages, withBranch) {
    var head = HEAD.slice(); if (withBranch) head.push('الفرع');
    return '<section class="pg">'
      + '<div class="hd"><div class="t">صيدليات د. هاني مشعل — دفتر المخدرات</div>'
      + '<div class="s">الفترة: ' + esc(lastMeta.from || 'من البداية') + ' → ' + esc(lastMeta.to || today()) + ' • ' + esc(branchName(lastMeta.branch_id)) + ' • طُبع: ' + esc(new Date().toLocaleString('ar-EG')) + '</div></div>'
      + '<table><thead><tr>' + head.map(function (h) { return '<th>' + esc(h) + '</th>'; }).join('') + '</tr></thead><tbody>'
      + chunk.map(function (e) { return '<tr>' + rowCells(e, withBranch).map(function (c) { return '<td>' + esc(c) + '</td>'; }).join('') + '</tr>'; }).join('')
      + '</tbody></table>'
      + '<div class="ft">صفحة ' + (i + 1) + ' من ' + pages + ' • عدد الأسطر في التقرير: ' + rows.length + ' • إجمالي الكمية: ' + num(lastMeta.total_qty).toFixed(2) + '</div>'
      + '</section>';
  }

  function printReport() {
    if (!rows.length) { toast('مفيش أسطر للطباعة', false); return; }
    var withBranch = !Number(lastMeta.branch_id);
    var chunks = [];
    for (var i = 0; i < rows.length; i += PER_PAGE) chunks.push(rows.slice(i, i + PER_PAGE));
    var pages = chunks.length;
    var w = window.open('', '_blank');
    if (!w) { alert('المتصفح منع نافذة الطباعة'); return; }
    w.document.write('<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>دفتر المخدرات</title><style>'
      + '@page{size:A4 portrait;margin:12mm 10mm;}'
      + 'body{font-family:Tahoma,Arial,sans-serif;color:#091326;margin:0;padding:0;}'
      + '.pg{page-break-after:always;padding:2px;} .pg:last-child{page-break-after:auto;}'
      + '.hd{border-bottom:2px solid #091326;padding-bottom:6px;margin-bottom:8px;}'
      + '.hd .t{font-size:16px;font-weight:800;} .hd .s{font-size:11px;color:#555;margin-top:3px;font-weight:700;}'
      + 'table{width:100%;border-collapse:collapse;font-size:10.5px;}'
      + 'th,td{border:1px solid #9aa3af;padding:4px 3px;text-align:right;}'
      + 'th{background:#eef2f7;font-weight:800;} tbody tr:nth-child(even){background:#fafbfc;}'
      + '.ft{margin-top:8px;font-size:10px;color:#555;font-weight:700;display:flex;justify-content:space-between;}'
      + '@media screen{body{padding:14px;} .pg{box-shadow:0 2px 10px rgba(0,0,0,.12);margin-bottom:16px;padding:14px;}}'
      + '</style></head><body>'
      + chunks.map(function (c, i) { return pageHTML(c, i, pages, withBranch); }).join('')
      + '<button onclick="window.print()" style="padding:9px 16px;font-size:13px;font-weight:800;border-radius:8px;border:0;background:#091326;color:#fff;cursor:pointer;margin:4px 0 12px;">طباعة</button>'
      + '</body></html>');
    w.document.close();
  }

  function mount() {
    var scr = document.getElementById('scr-reports') || document.getElementById('scr-inventory');
    if (!scr || document.getElementById(CARD_ID)) return;
    var card = document.createElement('div');
    card.className = 'card'; card.id = CARD_ID;
    card.style.maxWidth = '100%'; card.style.boxSizing = 'border-box'; card.style.overflowX = 'hidden';
    card.innerHTML = '<div class="card-title">دفتر المخدرات</div>'
      + '<div class="pos-nx-dates" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;min-width:0;">'
      + '<div style="min-width:0;"><div class="fld-label">من تاريخ</div><input class="fld-input" id="posNxRepFrom" type="date" value="' + today() + '" style="width:100%;max-width:100%;box-sizing:border-box;" /></div>'
      + '<div style="min-width:0;"><div class="fld-label">إلى تاريخ</div><input class="fld-input" id="posNxRepTo" type="date" value="' + today() + '" style="width:100%;max-width:100%;box-sizing:border-box;" /></div></div>'
      + '<div class="fld-label" style="margin-top:6px;">الفرع</div>'
      + '<select class="fld-input" id="posNxRepBranch"><option value="">كل الفروع</option><option value="1">المخزن الرئيسي (1)</option><option value="2">فرع ٢ (2)</option></select>'
      + '<div style="display:flex;gap:8px;margin:8px 0;">'
      + '<button type="button" class="btn-main" id="posNxRepGo" style="background:#2374B8;color:#fff;">تحديث</button>'
      + '<button type="button" class="btn-main" id="posNxRepPrint" style="background:#091326;">طباعة A4</button>'
      + '<button type="button" class="btn-main" id="posNxRepCsv" style="background:#0B6B47;">تصدير CSV</button></div>'
      + '<div id="posNxRepMsg" style="font-size:12.5px;font-weight:700;margin-bottom:6px;"></div>'
      + '<div id="posNxRepBody"></div>';
    scr.appendChild(card);
    $('posNxRepGo').addEventListener('click', load);
    $('posNxRepPrint').addEventListener('click', printReport);
    $('posNxRepCsv').addEventListener('click', exportCsv);
    load();
  }

  /* الكارت بيتركب قبل الدخول أحيانًا، فبنعيد التحميل أول ما التوكن يبقى موجود */
  var lastTok = '';
  var tries = 0;
  var iv = setInterval(function () {
    tries++;
    mount();
    var t = token();
    if (t && t !== lastTok) { lastTok = t; setTimeout(load, 200); }
    if (tries > 120 && document.getElementById(CARD_ID)) clearInterval(iv);
  }, 500);
  if (token()) { lastTok = token(); }
  document.addEventListener('click', function () { setTimeout(mount, 300); }, true);
  window.POSNarcoticsReport = { load: load, rows: function () { return rows.slice(); }, csv: csvText, csvBlob: csvBlob, print: printReport };
})();
