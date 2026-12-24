/* =====================================================================
   ملصقات الباركود — EAN-13 مرسوم SVG وطباعة شبكة ملصقات
   ===================================================================== */
(function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return (Number(n) || 0).toFixed(2); }
  function num(n) { return Number(n) || 0; }
  function db() { try { return Store.read() || {}; } catch (e) { return {}; } }
  function norm(s) { return String(s == null ? '' : s).toLowerCase().replace(/[\u064B-\u0652]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه'); }

  /* EAN-13: L/G/R patterns */
  var L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
  var G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
  var R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
  var PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];

  function digits(code) {
    var d = String(code || '').replace(/\D/g, '');
    if (d.length === 12) {
      var s = 0;
      for (var i = 0; i < 12; i++) s += Number(d[i]) * (i % 2 === 0 ? 1 : 3);
      d = d + String((10 - (s % 10)) % 10);
    }
    return d.length === 13 ? d : null;
  }

  function ean13SVG(code, opts) {
    var d = digits(code); if (!d) return '';
    var o = opts || {}, h = o.height || 42, mw = o.module || 1.6, quiet = 8;
    var bits = '101';
    var par = PARITY[Number(d[0])];
    for (var i = 1; i <= 6; i++) bits += (par[i - 1] === 'L' ? L : G)[Number(d[i])];
    bits += '01010';
    for (var j = 7; j <= 12; j++) bits += R[Number(d[j])];
    bits += '101';
    var w = bits.length * mw + quiet * 2;
    var bars = '';
    for (var k = 0; k < bits.length; k++) {
      if (bits[k] === '1') bars += '<rect x="' + (quiet + k * mw).toFixed(2) + '" y="0" width="' + mw + '" height="' + h + '" fill="#000"/>';
    }
    return '<svg width="' + w + '" height="' + (h + 12) + '" viewBox="0 0 ' + w + ' ' + (h + 12) + '" xmlns="http://www.w3.org/2000/svg">' + bars +
      '<text x="' + (w / 2) + '" y="' + (h + 10) + '" text-anchor="middle" font-family="monospace" font-size="9">' + d + '</text></svg>';
  }

  function findItems(q) {
    var nq = norm(q).trim(); if (!nq) return [];
    return (db().items || []).filter(function (it) {
      return norm(it.item_code) === nq || String(it.barcode || '') === nq || norm(it.name_ar).indexOf(nq) >= 0;
    }).slice(0, 10);
  }

  function renderPick() {
    var box = $('posLblList'); if (!box) return;
    var q = ($('posLblSearch') || {}).value || '';
    var hits = findItems(q);
    if (!q.trim()) { box.innerHTML = ''; return; }
    if (!hits.length) { box.innerHTML = '<div class="row-meta">مفيش نتائج.</div>'; return; }
    box.innerHTML = '<div class="chip-row">' + hits.map(function (it) {
      return '<button type="button" class="chip" data-lbl="' + esc(it.item_code) + '">' + esc(it.name_ar) + ' — ' + esc(it.barcode || it.item_code) + '</button>';
    }).join('') + '</div>';
    [].slice.call(box.querySelectorAll('[data-lbl]')).forEach(function (b) {
      b.addEventListener('click', function () {
        $('posLblCode').value = b.getAttribute('data-lbl');
        preview();
      });
    });
  }

  function preview() {
    var box = $('posLblPreview'); if (!box) return;
    var code = ($('posLblCode') || {}).value || '';
    var it = (db().items || []).filter(function (x) { return String(x.item_code) === String(code); })[0];
    if (!it) { box.innerHTML = '<div class="row-meta">اختار صنف الأول.</div>'; return; }
    var bc = it.barcode || it.item_code;
    box.innerHTML = '<div class="row-meta" style="margin-bottom:4px;">معاينة الملصق: ' + esc(it.name_ar) + '</div>' +
      '<div style="display:inline-block;border:1px dashed #ccc;padding:6px;border-radius:6px;background:#fff;">' +
      '<div style="font-size:11px;font-weight:800;">' + esc(it.name_ar) + '</div>' + ean13SVG(bc, { height: 36, module: 1.4 }) +
      '<div style="font-size:11px;font-weight:900;">' + money(it.sell_price) + ' ج.م</div></div>';
  }

  function print() {
    var code = ($('posLblCode') || {}).value || '';
    var it = (db().items || []).filter(function (x) { return String(x.item_code) === String(code); })[0];
    if (!it) return alert('اختار صنف');
    var count = Math.max(1, Math.min(200, num(($('posLblCount') || {}).value) || 1));
    var withPrice = ($('posLblPrice') || {}).checked;
    var bc = it.barcode || it.item_code;
    var one = '<div class="lbl"><div class="nm">' + esc(it.name_ar) + '</div>' + ean13SVG(bc, { height: 34, module: 1.25 }) + (withPrice ? '<div class="pr">' + money(it.sell_price) + ' ج.م</div>' : '') + '</div>';
    var cells = '';
    for (var i = 0; i < count; i++) cells += one;
    var w = window.open('', '_blank');
    if (!w) return alert('المتصفح منع نافذة الطباعة');
    w.document.write('<!doctype html><html dir="rtl" lang="ar"><head><meta charset="utf-8"><title>ملصقات ' + esc(it.name_ar) + '</title><style>' +
      '@page{size:A4;margin:8mm;}body{font-family:Tahoma,Arial,sans-serif;margin:0;}' +
      '.grid{display:grid;grid-template-columns:repeat(3,1fr);gap:3mm;}' +
      '.lbl{border:1px dashed #bbb;padding:2mm;text-align:center;break-inside:avoid;}' +
      '.nm{font-size:9pt;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}.pr{font-size:11pt;font-weight:900;}' +
      'svg{max-width:100%;height:auto;}@media print{.lbl{border:none;}}</style></head><body><div class="grid">' + cells + '</div>' +
      '<script>setTimeout(function(){window.print();},400);<\/script></body></html>');
    w.document.close();
  }

  function mount() {
    var scr = $('scr-inventory'); if (!scr || $('posLblCard')) return;
    var card = document.createElement('div');
    card.className = 'card'; card.id = 'posLblCard';
    card.innerHTML = '<div class="card-title">ملصقات الباركود</div>' +
      '<div class="row-meta" style="margin-bottom:6px;">اختار الصنف وعدد الملصقات واطبعها على شبكة A4 (٣ أعمدة). الباركود EAN-13 بيتولد من باركود الصنف.</div>' +
      '<input class="fld-input" id="posLblSearch" placeholder="ابحث بالكود أو الاسم..." />' +
      '<div id="posLblList" style="margin-top:6px;"></div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;">' +
      '<input class="fld-input" id="posLblCode" placeholder="كود الصنف" />' +
      '<input class="fld-input" id="posLblCount" type="number" min="1" max="200" value="12" placeholder="عدد الملصقات" /></div>' +
      '<label class="row-meta" style="display:block;margin-top:6px;"><input type="checkbox" id="posLblPrice" checked /> طباعة السعر على الملصق</label>' +
      '<button type="button" class="btn-main btn-green" id="posLblGo" style="margin-top:8px;">طباعة الملصقات</button>' +
      '<div id="posLblPreview" style="margin-top:8px;"></div>';
    scr.appendChild(card);
    $('posLblSearch').addEventListener('input', renderPick);
    $('posLblCode').addEventListener('change', preview);
    $('posLblGo').addEventListener('click', print);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  setTimeout(mount, 800); setTimeout(mount, 2500);
  window.POSLabels = { mount: mount, svg: ean13SVG, print: print };
})();
