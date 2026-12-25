/* =====================================================================
   الجرد — كارت جوه تبويب المخزون (المدير)
   إضافة فقط (مفيش تعديل على تصميم محمد)
   السيرفر: stocktakes.write — الاعتماد بيعدّل رصيد التشغيلات ويسجل إشعار
   ===================================================================== */
(function () {
  'use strict';
  if (window.__DATA_MODE__ !== 'api') return;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return (Number(n) || 0).toFixed(2); }
  function num(n) { return Number(n) || 0; }
  function db() { try { return Store.read() || {}; } catch (e) { return {}; } }
  function toast(m, ok) {
    if (window.POSBridge && POSBridge.toast) return POSBridge.toast(m);
    var t = document.createElement('div');
    t.textContent = m;
    t.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:' + (ok === false ? '#B42318' : '#091326') + ';color:#fff;padding:10px 18px;border-radius:10px;font-size:13px;font-weight:800;z-index:99999;';
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, 3200);
  }
  function itemName(code) {
    var it = (db().items || []).filter(function (x) { return String(x.item_code) === String(code); })[0];
    return it ? it.name_ar : code;
  }
  var branchSel = 1, filter = '';

  function rows() {
    var out = (db().stock || []).filter(function (s) { return Number(s.branch_id) === Number(branchSel); });
    if (filter) {
      var q = filter.toLowerCase();
      out = out.filter(function (s) {
        return String(s.item_code).toLowerCase().indexOf(q) >= 0 || String(itemName(s.item_code)).toLowerCase().indexOf(q) >= 0 || String(s.batch_no || '').toLowerCase().indexOf(q) >= 0;
      });
    }
    return out.sort(function (a, b) { return String(itemName(a.item_code)).localeCompare(String(itemName(b.item_code))) || String(a.expiry_date || '').localeCompare(String(b.expiry_date || '')); });
  }

  function bodyHTML() {
    var list = rows();
    var html = '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
      '<div><div class="fld-label">الفرع</div><select class="fld-input" id="posStBranch">' +
      [1, 2].map(function (b) { return '<option value="' + b + '"' + (Number(branchSel) === b ? ' selected' : '') + '>' + (b === 1 ? 'المخزن الرئيسي (1)' : 'فرع ٢ (2)') + '</option>'; }).join('') +
      '</select></div>' +
      '<div><div class="fld-label">بحث (صنف / كود / تشغيلة)</div><input class="fld-input" id="posStFilter" value="' + esc(filter) + '" /></div></div>' +
      '<div class="row-meta" style="margin:8px 0;">' + list.length + ' تشغيلة — اكتب الرصيد الفعلي في الخانة، وسيبها فاضية لو مش هتعدّها.</div>';
    if (!list.length) {
      html += '<div class="row-meta">مفيش تشغيلات على الفرع ده.</div>';
    } else {
      html += '<div style="overflow-x:auto;max-height:420px;overflow-y:auto;"><table style="width:100%;font-size:11.5px;"><thead><tr>' +
        ['الصنف', 'التشغيلة', 'الصلاحية', 'رصيد النظام', 'الرصيد الفعلي', 'الفرق'].map(function (h) { return '<th align="right">' + h + '</th>'; }).join('') +
        '</tr></thead><tbody>' + list.map(function (s, i) {
          return '<tr><td>' + esc(itemName(s.item_code)) + '</td><td>' + esc(s.batch_no || '—') + '</td><td>' + esc(String(s.expiry_date || '').slice(0, 10)) + '</td>' +
            '<td>' + money(s.qty) + '</td>' +
            '<td><input class="fld-input" style="width:90px;height:30px;" type="number" step="any" min="0" data-stcount="' + i + '" data-stid="' + esc(s.id) + '" data-stcode="' + esc(s.item_code) + '" data-stbatch="' + esc(s.batch_no || '') + '" data-stexp="' + esc(String(s.expiry_date || '').slice(0, 10)) + '" data-stsys="' + num(s.qty) + '" value="" /></td>' +
            '<td data-stdiff="' + i + '">—</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    html += '<div class="perm-row" style="font-weight:900;margin-top:8px;" id="posStSummary">فروق: 0 صنف — قيمة الفرق: 0.00 ج.م</div>' +
      '<input class="fld-input" id="posStNote" placeholder="ملاحظة الجرد (اختياري)" style="margin-top:6px;" />' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;">' +
      '<button type="button" class="btn-main btn-outline" id="posStDraft" style="margin:0;">حفظ مسودة</button>' +
      '<button type="button" class="btn-main btn-green" id="posStApprove" style="margin:0;">اعتماد الجرد وتعديل المخزون</button></div>';
    return html;
  }

  function collect() {
    var lines = [];
    [].slice.call(document.querySelectorAll('[data-stcount]')).forEach(function (el) {
      var v = el.value;
      if (v === '' || v === null) return;
      lines.push({
        id: el.getAttribute('data-stid'),
        item_code: el.getAttribute('data-stcode'),
        batch_no: el.getAttribute('data-stbatch'),
        expiry_date: el.getAttribute('data-stexp'),
        system_qty: num(el.getAttribute('data-stsys')),
        counted_qty: num(v)
      });
    });
    return lines;
  }

  /* سعر تقدير الوحدة: تكلفة التشغيلة → سعر شراء الصنف → سعر البيع (تقديري) */
  function unitValue(line, cost, byCode, tally) {
    var v = num(cost[line.id]);
    if (v > 0) return v;
    var it = byCode[line.item_code];
    if (it) {
      var pc = num(it.cost_price);
      if (pc > 0) { tally.cost++; return pc; }
      var sp = num(it.sell_price);
      if (sp > 0) { tally.sell++; return sp; }
    }
    tally.none++;
    return 0;
  }

  /* على الموبايل الجدول بيتزق بدل ما يتعصر — سكرول أفقي بعرض أدنى */
  function tableCss() {
    if (document.getElementById('posStTableCss')) return;
    var st = document.createElement('style');
    st.id = 'posStTableCss';
    st.textContent = '#posStBody{overflow-x:auto;}'
      + '@media (max-width:480px){#posStBody table{font-size:11px;} #posStBody th,#posStBody td{padding:4px 3px;}'
      + ' #posStBody input[data-stcount]{width:74px !important;}}';
    document.head.appendChild(st);
  }

  function summary() {
    var lines = collect(), n = 0, val = 0;
    var cost = {}, byCode = {}, tally = { cost: 0, sell: 0, none: 0 };
    (db().stock || []).forEach(function (s) { cost[s.id] = num(s.cost_price); });
    (db().items || []).forEach(function (i) { byCode[i.item_code] = i; });
    lines.forEach(function (l) {
      var d = num(l.counted_qty) - num(l.system_qty);
      if (Math.abs(d) > 1e-9) { n++; val += d * unitValue(l, cost, byCode, tally); }
    });
    var note = '';
    if (tally.sell) note += ' — تقديرية: ' + tally.sell + ' صنف على سعر البيع';
    if (tally.cost) note += (note ? ' · ' : ' — ') + tally.cost + ' صنف على سعر شراء الصنف';
    if (tally.none) note += (note ? ' · ' : ' — ') + tally.none + ' صنف من غير سعر';
    var el = $('posStSummary');
    if (el) el.textContent = 'فروق: ' + n + ' صنف — قيمة الفرق: ' + money(val) + ' ج.م' + note;
    [].slice.call(document.querySelectorAll('[data-stdiff]')).forEach(function (cell) {
      var i = cell.getAttribute('data-stdiff');
      var inp = document.querySelector('[data-stcount="' + i + '"]');
      if (!inp) return;
      if (inp.value === '') { cell.textContent = '—'; cell.style.color = ''; return; }
      var d = num(inp.value) - num(inp.getAttribute('data-stsys'));
      cell.textContent = (d > 0 ? '+' : '') + money(d);
      cell.style.color = Math.abs(d) < 1e-9 ? '#0B6B47' : (d > 0 ? '#2374B8' : '#B42318');
    });
  }

  function save(approve) {
    var lines = collect();
    if (!lines.length) { toast('اكتب رصيد فعلي في صنف واحد على الأقل', false); return; }
    var btn = approve ? $('posStApprove') : $('posStDraft');
    if (btn) btn.disabled = true;
    Store.op('stocktakes.write', { stocktake: {
      stocktake_id: 'ST-' + branchSel + '-' + Date.now().toString(36).toUpperCase(),
      branch_id: branchSel,
      status: approve ? 'approved' : 'draft',
      note: (($('posStNote') || {}).value || ''),
      lines: lines
    } }).then(function (r) {
      toast(approve ? ('تم اعتماد الجرد — ' + num(r && r.adjusted) + ' صنف اتعدل') : 'تم حفظ المسودة');
      return Store.reload();
    }).then(function () { render(); }).catch(function (e) {
      if (btn) btn.disabled = false;
      toast('تعذر الحفظ: ' + ((e && e.message) || e), false);
    });
  }

  function render() {
    var body = $('posStBody');
    if (!body) return;
    tableCss();
    body.innerHTML = bodyHTML();
    var b = $('posStBranch'); if (b) b.onchange = function () { branchSel = Number(b.value) || 1; render(); };
    var f = $('posStFilter');
    if (f) f.oninput = function () { filter = f.value; var pos = f.selectionStart; render(); var nf = $('posStFilter'); if (nf) { nf.focus(); try { nf.setSelectionRange(pos, pos); } catch (e) {} } };
    [].slice.call(document.querySelectorAll('[data-stcount]')).forEach(function (el) { el.oninput = summary; });
    var d = $('posStDraft'); if (d) d.onclick = function () { save(false); };
    var a = $('posStApprove');
    if (a) a.onclick = function () {
      /* تأكيد بخطوتين بدل نافذة confirm (أسهل على الموبايل) */
      if (a.dataset.armed !== '1') {
        a.dataset.armed = '1';
        a.textContent = 'اضغط تاني للتأكيد — هيعدّل المخزون';
        a.style.background = '#B42318';
        setTimeout(function () { if (a && a.dataset.armed === '1') { a.dataset.armed = ''; a.textContent = 'اعتماد الجرد وتعديل المخزون'; a.style.background = ''; } }, 6000);
        return;
      }
      save(true);
    };
    summary();
  }

  function mount() {
    var scr = document.getElementById('scr-inventory');
    if (!scr || document.getElementById('posStCard')) return;
    var card = document.createElement('div');
    card.className = 'card';
    card.id = 'posStCard';
    card.innerHTML = '<div class="card-title">الجرد</div><div id="posStBody"></div>';
    scr.appendChild(card);
    render();
  }

  mount();
  setTimeout(mount, 900); setTimeout(mount, 2600);
  try { if (window.Store && Store.subscribe) Store.subscribe(function () { if ($('posStCard')) render(); }); } catch (e) {}
  window.POSStocktake = { mount: mount, render: render };
})();
