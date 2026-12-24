/* =====================================================================
   استيراد الأصناف من ملف CSV — شاشة المدير (المخزون)
   إضافة فقط بكلاسات محمد — مفيش تعديل على التصميم.
   الأعمدة المتوقعة (أي ترتيب، بالاسم في أول صف):
   item_code,barcode,name_ar,name_en,active_ing,form,strength,pack_size,cat,unit,
   cost_price,sell_price,min_stock,qty,batch_no,expiry_date
   ===================================================================== */
(function () {
  'use strict';
  var CARD = 'posImportCard';

  function $(id) { return document.getElementById(id); }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function num(v) {
    var x = String(v == null ? '' : v)
      .replace(/[\u0660-\u0669]/g, function (d) { return String(d.charCodeAt(0) - 0x0660); })
      .replace(/[\u06F0-\u06F9]/g, function (d) { return String(d.charCodeAt(0) - 0x06F0); })
      .replace(/[\u066B\u066C]/g, function (d) { return d === '\u066B' ? '.' : ''; })
      .replace(/[^\d.\-]/g, '');
    var n = Number(x);
    return isNaN(n) ? 0 : n;
  }
  function txt(v) { return String(v == null ? '' : v).trim(); }

  function parseCSV(text) {
    var rows = [], row = [], cell = '', q = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
        else if (c === '"') { q = false; }
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === ',' || c === ';' || c === '\t') { row.push(cell); cell = ''; }
      else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else if (c === '\r') { /* skip */ }
      else cell += c;
    }
    if (cell.length || row.length) { row.push(cell); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (x) { return txt(x) !== ''; }); });
  }

  function norm(h) {
    return String(h == null ? '' : h)
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
      .replace(/[_\-\/\\.]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim().toLowerCase();
  }

  var ALIASES = {
    item_code: ['item code', 'code', 'كود', 'الكود', 'كود الصنف', 'كود صنف', 'رقم الصنف', 'كودالدواء'],
    barcode: ['barcode', 'bar code', 'الباركود', 'باركود', 'البار كود'],
    name_ar: ['name ar', 'name', 'اسم', 'الاسم', 'اسم الصنف', 'الاسم التجاري', 'اسم الدواء', 'الصنف'],
    name_en: ['name en', 'english name', 'الاسم الانجليزي', 'الاسم بالانجليزي'],
    active_ing: ['active ing', 'active', 'الماده الفعاله', 'ماده فعاله', 'الماده'],
    form: ['form', 'الشكل', 'شكل الدواء'],
    strength: ['strength', 'التركيز', 'تركيز'],
    pack_size: ['pack size', 'العبوه', 'العبوة', 'حجم العبوه'],
    cat: ['cat', 'category', 'القسم', 'التصنيف', 'المجموعه'],
    unit: ['unit', 'الوحده', 'وحده البيع'],
    cost_price: ['cost price', 'cost', 'سعر الشراء', 'سعر التكلفه', 'التكلفه'],
    sell_price: ['sell price', 'price', 'سعر البيع', 'سعر الجمهور', 'سعر البيع للجمهور', 'البيع'],
    min_stock: ['min stock', 'حد الطلب', 'الحد الادني', 'حد اعاده الطلب'],
    strips_per_box: ['strips per box', 'strips', 'عدد الشرائط', 'الشرائط في العلبه', 'عدد الشرائط في العلبه'],
    strip_price: ['strip price', 'سعر الشريط', 'سعر الشريط للجمهور'],
    qty: ['qty', 'quantity', 'الرصيد', 'الكميه', 'الكميه المتاحه', 'الرصيد المتاح', 'المخزون'],
    batch_no: ['batch no', 'batch', 'التشغيله', 'رقم التشغيله', 'الباتش'],
    expiry_date: ['expiry date', 'expiry', 'exp', 'الانتهاء', 'تاريخ الانتهاء', 'الصلاحيه'],
    requires_rx: ['requires rx', 'وصفه', 'يحتاج وصفه'],
    controlled: ['controlled', 'جدول', 'دواء جدول']
  };

  function mapHeader(head) {
    var found = {}, missing = [];
    Object.keys(ALIASES).forEach(function (field) {
      var i = head.findIndex(function (h) { return ALIASES[field].indexOf(h) >= 0; });
      if (i >= 0) found[field] = i; else missing.push(field);
    });
    return { found: found, missing: missing };
  }

  function findHeader(rows) {
    var best = null;
    for (var i = 0; i < Math.min(rows.length, 30); i++) {
      var head = rows[i].map(norm);
      var m = mapHeader(head);
      var score = Object.keys(m.found).length;
      if (score >= 3 && (!best || score > best.score)) best = { idx: i, score: score, map: m, head: head };
    }
    if (!best) {
      var head0 = (rows[0] || []).map(norm);
      best = { idx: 0, score: Object.keys(mapHeader(head0).found).length, map: mapHeader(head0), head: head0 };
    }
    return best;
  }

  function toRecords(rows, startIdx, mapOverride) {
    if (!rows.length) return { records: [], map: null };
    var start = (startIdx == null) ? 0 : startIdx;
    var head = (rows[start] || []).map(norm);
    var map = mapOverride || mapHeader(head);
    if (mapOverride) {
      // دمج أي أعمدة اتحددت يدويًا
      map = { found: Object.assign({}, mapHeader(head).found, mapOverride.found || {}), missing: [] };
      Object.keys(ALIASES).forEach(function (f) { if (map.found[f] == null) map.missing.push(f); });
    }
    var f = map.found;
    var pick = function (r, field) { return f[field] != null ? txt(r[f[field]]) : ''; };
    var out = [];
    for (var i = start + 1; i < rows.length; i++) {
      var r = rows[i];
      var code = pick(r, 'item_code');
      var name = pick(r, 'name_ar');
      if (!code && !name) continue;
      out.push({
        item_code: code || ('IMP-' + (1000 + i)),
        barcode: pick(r, 'barcode'),
        name_ar: name || code,
        name_en: pick(r, 'name_en'),
        active_ing: pick(r, 'active_ing'),
        form: pick(r, 'form'),
        strength: pick(r, 'strength'),
        pack_size: pick(r, 'pack_size'),
        cat: pick(r, 'cat') || 'أدوية',
        unit: pick(r, 'unit') || 'علبة',
        cost_price: num(pick(r, 'cost_price')),
        sell_price: num(pick(r, 'sell_price')),
        min_stock: num(pick(r, 'min_stock')),
        strips_per_box: num(pick(r, 'strips_per_box')),
        strip_price: num(pick(r, 'strip_price')),
        qty: num(pick(r, 'qty')),
        batch_no: pick(r, 'batch_no') || 'B1',
        expiry_date: pick(r, 'expiry_date'),
        requires_rx: pick(r, 'requires_rx') || 'لا',
        controlled: pick(r, 'controlled') || 'لا'
      });
    }
    return { records: out, map: map };
  }

  var LABEL = {
    item_code: 'الكود', barcode: 'الباركود', name_ar: 'الاسم', name_en: 'الاسم الإنجليزي',
    active_ing: 'المادة الفعالة', form: 'الشكل', strength: 'التركيز', pack_size: 'العبوة',
    cat: 'القسم', unit: 'الوحدة', cost_price: 'سعر الشراء', sell_price: 'سعر البيع',
    min_stock: 'حد الطلب', qty: 'الرصيد', batch_no: 'التشغيلة', expiry_date: 'الانتهاء',
    requires_rx: 'يحتاج وصفة', controlled: 'جدول',
    strips_per_box: 'عدد الشرائط', strip_price: 'سعر الشريط'
  };

  function status(msg, kind) {
    var s = $('posImportStatus'); if (!s) return;
    s.textContent = msg;
    s.style.color = kind === 'err' ? '#B42318' : (kind === 'ok' ? '#0B7A3B' : '#333');
  }

  function preview(records, map, rows, startIdx, sheetName) {
    var box = $('posImportPreview'); if (!box) return;
    var withStock = records.filter(function (r) { return r.qty > 0; }).length;
    box.innerHTML = '<div class="card" style="margin-top:8px;">' +
      '<div class="card-title"><span>معاينة الاستيراد</span></div>' +
      '<div class="perm-row"><span>أصناف في الملف</span><span class="pill st-5">' + records.length + '</span></div>' +
      '<div class="perm-row"><span>أصناف برصيد افتتاحي</span><span class="pill st-5">' + withStock + '</span></div>' +
      '<div class="perm-row"><span>أول صنف</span><span>' + records[0].item_code + ' — ' + records[0].name_ar + '</span></div>' +
      (map ? '<div class="perm-row"><span>أعمدة اتقرأت</span><span style="font-size:10.5px;font-weight:700;">' + Object.keys(map.found).map(function (k) { return LABEL[k] || k; }).join('، ') + '</span></div>' : '') +
      (map && map.missing.length ? '<div class="perm-row"><span>أعمدة مش موجودة (اتخطت)</span><span style="font-size:10.5px;font-weight:700;color:#B42318;">' + map.missing.map(function (k) { return LABEL[k] || k; }).join('، ') + '</span></div>' : '') +
      '<div style="font-size:11px;font-weight:800;color:#B42318;margin:6px 0;">الاستيراد بيضيف أصناف جديدة ويحدّث اللي بنفس الكود — مابيمسحش أي صنف موجود.</div>' +
      '</div>';
    var ok = document.createElement('button');
    ok.type = 'button'; ok.className = 'btn-main btn-green'; ok.style.cssText = 'margin:6px 0;width:100%;';
    ok.textContent = 'تأكيد استيراد ' + records.length + ' صنف';
    ok.addEventListener('click', function () { apply(records); });
    if (rows) {
      var mapBtn = document.createElement('button');
      mapBtn.type = 'button'; mapBtn.className = 'btn-main btn-outline'; mapBtn.style.cssText = 'margin:6px 0;width:100%;';
      mapBtn.textContent = 'تعديل خريطة الأعمدة';
      mapBtn.addEventListener('click', function () { showMapping(rows, startIdx, sheetName); });
      box.appendChild(mapBtn);
    }
    var cancel = document.createElement('button');
    cancel.type = 'button'; cancel.className = 'btn-main btn-outline'; cancel.style.cssText = 'margin:6px 0;width:100%;';
    cancel.textContent = 'إلغاء';
    cancel.addEventListener('click', function () { box.innerHTML = ''; status('اتلغى الاستيراد — مفيش تغيير.', 'ok'); });
    box.appendChild(ok); box.appendChild(cancel);
    status('الملف اتقرأ. راجع الأرقام وبعدين أكّد.', 'ok');
  }

  function apply(records) {
    if (window.POSPerms2 && !POSPerms2.require('import_items')) return;
    try {
      var db = window.Store.read();
      var items = (db.items || []).slice();
      var stock = (db.stock || []).slice();
      var added = 0, updated = 0, stockAdded = 0;
      records.forEach(function (r) {
        var i = items.findIndex(function (x) { return String(x.item_code) === String(r.item_code); });
        var doc = {
          item_code: r.item_code, barcode: r.barcode || r.item_code, name_ar: r.name_ar,
          name_en: r.name_en, active_ing: r.active_ing, form: r.form, strength: r.strength,
          pack_size: r.pack_size, cat: r.cat, unit: r.unit, cost_price: r.cost_price,
          sell_price: r.sell_price, min_stock: r.min_stock,
          strips_per_box: r.strips_per_box || 0,
          strip_price: r.strip_price || (r.strips_per_box > 0 ? +(Number(r.sell_price || 0) / r.strips_per_box).toFixed(2) : 0),
          requires_rx: r.requires_rx,
          controlled: r.controlled, hidden: false
        };
        if (i >= 0) { items[i] = Object.assign({}, items[i], doc); updated++; }
        else { items.push(doc); added++; }
        if (r.qty > 0) {
          var sid = r.item_code + '__1__' + r.batch_no;
          var s = stock.findIndex(function (x) { return String(x.item_code) === String(r.item_code) && Number(x.branch_id) === 1 && String(x.batch_no) === String(r.batch_no); });
          var sdoc = { item_code: r.item_code, branch_id: 1, batch_no: r.batch_no, qty: r.qty, reserved: 0, expiry_date: r.expiry_date || '' };
          if (s >= 0) stock[s] = Object.assign({}, stock[s], sdoc);
          else { stock.push(sdoc); stockAdded++; }
        }
      });
      db.items = items; db.stock = stock;
      $('posImportPreview').innerHTML = '';
      status('جاري رفع ' + records.length + ' صنف للسيرفر…', 'ok');
      var res = window.Store.write(db);
      Promise.resolve(res).then(function (r) {
        var pend = (window.Store.pending ? window.Store.pending().length : 0);
        status('تم الاستيراد: ' + added + ' جديد، ' + updated + ' محدّث، ' + stockAdded + ' رصيد افتتاحي.' +
          (pend ? (' — في ' + pend + ' عملية لسه ما وصلتش للسيرفر') : ' — اترفع للسيرفر ✓'), pend ? 'err' : 'ok');
        setTimeout(function () { try { location.reload(); } catch (e) {} }, 2500);
      });
    } catch (e) {
      status('الاستيراد فشل: ' + (e && e.message ? e.message : e), 'err');
    }
  }

  var xlsxPromise = null;
  function loadXLSX() {
    if (typeof XLSX !== 'undefined') return Promise.resolve(true);
    if (xlsxPromise) return xlsxPromise;
    xlsxPromise = new Promise(function (resolve, reject) {
      var sc = document.createElement('script');
      sc.src = 'xlsx.js';
      sc.onload = function () { resolve(true); };
      sc.onerror = function () { xlsxPromise = null; reject(new Error('تحميل قارئ Excel فشل')); };
      document.head.appendChild(sc);
    });
    return xlsxPromise;
  }

  function handle(file) {
    var isXlsx = /\.(xlsx|xlsm|xls)$/i.test(file.name || '');
    var fr = new FileReader();
    fr.onload = function () {
      var candidates = [];
      try {
        if (isXlsx) {
          if (typeof XLSX === 'undefined') {
            status('بحمّل قارئ Excel… اختار الملف تاني بعد لحظة.', 'err');
            loadXLSX().then(function () { status('قارئ Excel جاهز — اختار الملف تاني.', 'ok'); })
              .catch(function (e) { status(e.message, 'err'); });
            return;
          }
          var wb = XLSX.read(new Uint8Array(fr.result), { type: 'array' });
          wb.SheetNames.forEach(function (nm) {
            var rows = XLSX.utils.sheet_to_json(wb.Sheets[nm], { header: 1, blankrows: false, raw: true });
            if (rows && rows.length) candidates.push({ name: nm, rows: rows });
          });
        } else {
          candidates.push({ name: 'CSV', rows: parseCSV(String(fr.result || '')) });
        }
      } catch (e) { status('الملف مش مقروء: ' + (e && e.message ? e.message : e), 'err'); return; }
      if (!candidates.length) { status('الملف فاضي.', 'err'); return; }

      var chosen = null;
      candidates.forEach(function (c) {
        var h = findHeader(c.rows);
        if (!chosen || h.score > chosen.h.score) chosen = { c: c, h: h };
      });
      if (!chosen || chosen.h.score < 2) {
        status('مش لاقي صف أعمدة مفهوم. هعرض الأعمدة عشان تحدد بنفسك.', 'err');
        var first = candidates[0];
        showMapping(first.rows, 0, first.name);
        return;
      }
      var res = toRecords(chosen.c.rows, chosen.h.idx, null);
      if (!res.records.length) { status('صف الأعمدة اتلقى بس مفيش صفوف بيانات.', 'err'); return; }
      preview(res.records, res.map, chosen.c.rows, chosen.h.idx, chosen.c.name);
    };
    fr.onerror = function () { status('مش قادر أقرأ الملف.', 'err'); };
    if (isXlsx) fr.readAsArrayBuffer(file); else fr.readAsText(file);
  }

  /* ---------- خريطة الأعمدة اليدوية ---------- */
  var FIELDS = ['item_code', 'name_ar', 'barcode', 'name_en', 'active_ing', 'form', 'strength', 'pack_size',
    'cat', 'unit', 'cost_price', 'sell_price', 'min_stock', 'qty', 'batch_no', 'expiry_date',
    'strips_per_box', 'strip_price'];

  function showMapping(rows, startIdx, sheetName) {
    var box = $('posImportPreview'); if (!box) return;
    var head = (rows[startIdx] || []).map(function (h, i) { return txt(h) || ('عمود ' + (i + 1)); });
    var auto = mapHeader(head.map(norm)).found;
    box.innerHTML = '<div class="card" style="margin-top:8px;">' +
      '<div class="card-title"><span>خريطة الأعمدة' + (sheetName ? ' — ' + esc(sheetName) : '') + '</span></div>' +
      '<div style="font-size:11px;font-weight:700;color:#555;margin-bottom:6px;">حدد أي عمود في ملفك يقابل أي حقل عندنا. اللي مش هتحدده بيتساب فاضي.</div>' +
      FIELDS.map(function (f) {
        return '<div class="perm-row" style="align-items:center;"><span style="min-width:110px;font-size:11.5px;font-weight:800;">' + (LABEL[f] || f) + '</span>' +
          '<select class="fld-input" data-map="' + f + '" style="max-width:190px;height:34px;font-size:11.5px;">' +
          '<option value="">— مش موجود —</option>' +
          head.map(function (h, i) { return '<option value="' + i + '"' + (auto[f] === i ? ' selected' : '') + '>' + esc(h) + '</option>'; }).join('') +
          '</select></div>';
      }).join('') +
      '<button type="button" class="btn-main btn-green" id="moMapGo" style="width:100%;margin-top:8px;">كمّل بالخريطة دي</button>' +
      '</div>';
    $('moMapGo').addEventListener('click', function () {
      var found = {};
      [].slice.call(box.querySelectorAll('[data-map]')).forEach(function (sel) {
        if (sel.value !== '') found[sel.getAttribute('data-map')] = Number(sel.value);
      });
      if (found.item_code == null && found.name_ar == null) { status('لازم تحدد عمود الكود أو الاسم على الأقل.', 'err'); return; }
      var res = toRecords(rows, startIdx, { found: found });
      if (!res.records.length) { status('مفيش صفوف بيانات بعد الأعمدة.', 'err'); return; }
      preview(res.records, res.map, rows, startIdx, sheetName);
    });
  }

  function build() {
    var host = document.getElementById('scr-inventory');
    if (!host || document.getElementById(CARD)) return;
    var card = document.createElement('div');
    card.className = 'card'; card.id = CARD;
    card.innerHTML = '<div class="card-title"><span>استيراد الأصناف من ملف</span></div>' +
      '<div style="font-size:11px;font-weight:700;color:#555;margin-bottom:6px;">ملف Excel (xlsx/xls) أو CSV. الأعمدة: كود، باركود، اسم، مادة فعالة، سعر بيع، سعر شراء، رصيد، تشغيلة، انتهاء — أي ترتيب، أول صف أسماء الأعمدة.</div>';
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'btn-main btn-navy'; b.style.cssText = 'width:100%;';
    b.textContent = '⬆️ اختيار ملف الأصناف';
    var f = document.createElement('input');
    f.type = 'file'; f.accept = '.csv,.txt,.xlsx,.xls,.xlsm'; f.style.display = 'none'; f.id = 'posImportFile';
    f.addEventListener('change', function () { if (f.files && f.files[0]) handle(f.files[0]); f.value = ''; });
    b.addEventListener('click', function () { loadXLSX().catch(function () {}); f.click(); });
    var st = document.createElement('div');
    st.id = 'posImportStatus';
    st.style.cssText = 'font-size:11.5px;font-weight:800;margin-top:6px;min-height:14px;';
    var pv = document.createElement('div'); pv.id = 'posImportPreview';
    card.appendChild(b); card.appendChild(f); card.appendChild(st); card.appendChild(pv);
    host.appendChild(card);
  }

  window.POSItemsImport = { build: build, parseCSV: parseCSV, toRecords: toRecords };
  setInterval(build, 900);
})();
