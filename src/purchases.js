/* =====================================================================
   المشتريات والموردين — كارت جوه تبويب المخزون (المدير)
   إضافة فقط — مفيش أي تغيير في تصميم محمد.
   السيرفر: suppliers.write / purchases.write / purchases.return (cf/worker.js)
   ===================================================================== */
(function () {
  'use strict';
  if (window.__DATA_MODE__ !== 'api') return;

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return (Number(n) || 0).toFixed(2); }
  function num(n) { return Number(n) || 0; }
  function db() { try { return Store.read() || {}; } catch (e) { return {}; } }
  function today() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function toast(m, ok) {
    if (window.POSBridge && POSBridge.toast) return POSBridge.toast(m);
    var t = document.createElement('div');
    t.textContent = m;
    t.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:' + (ok === false ? '#B42318' : '#091326') + ';color:#fff;padding:10px 18px;border-radius:10px;font-size:13px;font-weight:800;z-index:99999;';
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, 3200);
  }
  function items() { return (db().items || []).filter(function (i) { return i.hidden !== true; }); }
  function itemName(code) {
    var it = (db().items || []).filter(function (x) { return String(x.item_code) === String(code); })[0];
    return it ? it.name_ar : code;
  }
  function suppliers() { return (db().suppliers || []).slice().sort(function (a, b) { return String(a.name).localeCompare(String(b.name)); }); }
  function purchases() {
    return (db().purchases || []).slice().map(function (p) {
      var lines = [];
      try { lines = typeof p.lines_json === 'string' ? JSON.parse(p.lines_json) : (p.lines || []); } catch (e) { lines = []; }
      p.lines = lines || [];
      return p;
    }).sort(function (a, b) { return String(b.created_at || '').localeCompare(String(a.created_at || '')); });
  }
  function supplierName(id) {
    var s = suppliers().filter(function (x) { return String(x.supplier_id) === String(id); })[0];
    return s ? s.name : (id || '—');
  }

  /* ---------- الحالة ---------- */
  var tab = 'list';
  var draft = null;

  function blankDraft() {
    return { purchase_id: 'P-' + Date.now().toString(36).toUpperCase(), supplier_id: '', supplier_invoice_no: '', invoice_date: today(), discount: 0, on_credit: false, branch_id: 1, lines: [] };
  }

  function branchOptions(sel) {
    return [1, 2].map(function (b) {
      return '<option value="' + b + '"' + (Number(sel) === b ? ' selected' : '') + '>' + (b === 1 ? 'المخزن الرئيسي (1)' : 'فرع ٢ (2)') + '</option>';
    }).join('');
  }
  function supplierOptions(sel) {
    return '<option value="">— اختر المورد —</option>' + suppliers().map(function (s) {
      return '<option value="' + esc(s.supplier_id) + '"' + (String(sel) === String(s.supplier_id) ? ' selected' : '') + '>' + esc(s.name) + '</option>';
    }).join('');
  }
  function itemOptions(sel) {
    return '<option value="">— اختر الصنف —</option>' + items().map(function (i) {
      return '<option value="' + esc(i.item_code) + '"' + (String(sel) === String(i.item_code) ? ' selected' : '') + '>' + esc(i.name_ar) + ' — #' + esc(i.item_code) + '</option>';
    }).join('');
  }

  /* ---------- العرض ---------- */
  function tabsHTML() {
    var t = [['list', 'فواتير الشراء'], ['new', 'فاتورة شراء'], ['sup', 'الموردين'], ['ret', 'مرتجع مورد']];
    return '<div class="chip-row" style="margin:8px 0;">' + t.map(function (x) {
      return '<button type="button" class="chip ' + (tab === x[0] ? 'active' : '') + '" data-ptab="' + x[0] + '">' + x[1] + '</button>';
    }).join('') + '</div>';
  }

  function listHTML() {
    var rows = purchases();
    var from = ($('posPurFrom') || {}).value || '';
    var to = ($('posPurTo') || {}).value || '';
    var inRange = rows.filter(function (p) {
      var d = String(p.invoice_date || p.created_at || '').slice(0, 10);
      if (from && d < from) return false;
      if (to && d > to) return false;
      return true;
    });
    var total = inRange.reduce(function (a, p) { return a + num(p.total); }, 0);
    var bySup = {}, byItem = {};
    inRange.forEach(function (p) {
      bySup[p.supplier_id] = (bySup[p.supplier_id] || 0) + num(p.total);
      (p.lines || []).forEach(function (l) {
        var k = String(l.item_code);
        byItem[k] = byItem[k] || { qty: 0, val: 0 };
        byItem[k].qty += num(l.qty);
        byItem[k].val += num(l.qty) * num(l.cost_price);
      });
    });
    var topItems = Object.keys(byItem).map(function (k) { return { code: k, name: itemName(k), qty: byItem[k].qty, val: byItem[k].val }; })
      .sort(function (a, b) { return b.val - a.val; }).slice(0, 8);
    var topSup = Object.keys(bySup).map(function (k) { return { name: supplierName(k), val: bySup[k] }; })
      .sort(function (a, b) { return b.val - a.val; }).slice(0, 8);

    var html = '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
      '<div><div class="fld-label">من تاريخ</div><input class="fld-input" id="posPurFrom" type="date" value="' + esc(from) + '" /></div>' +
      '<div><div class="fld-label">إلى تاريخ</div><input class="fld-input" id="posPurTo" type="date" value="' + esc(to) + '" /></div>' +
      '</div>' +
      '<div class="perm-row" style="font-weight:900;margin:8px 0;">إجمالي المشتريات في الفترة: ' + money(total) + ' ج.م — ' + inRange.length + ' فاتورة</div>';
    if (topSup.length) {
      html += '<div class="card-title" style="margin:6px 0 4px;">مشتريات كل مورد</div>' +
        topSup.map(function (s) { return '<div class="perm-row" style="padding:3px 0;"><span>' + esc(s.name) + '</span><span>' + money(s.val) + ' ج.م</span></div>'; }).join('');
    }
    if (topItems.length) {
      html += '<div class="card-title" style="margin:10px 0 4px;">أكتر الأصناف شراءً (بالقيمة)</div>' +
        topItems.map(function (i, n) { return '<div class="perm-row" style="padding:3px 0;"><span>' + (n + 1) + '. ' + esc(i.name) + '</span><span>' + money(i.qty) + ' وحدة • ' + money(i.val) + ' ج.م</span></div>'; }).join('');
    }
    html += '<div class="card-title" style="margin:12px 0 4px;">فواتير الشراء</div>';
    if (!inRange.length) {
      html += '<div class="row-meta">مفيش فواتير شراء في الفترة دي.</div>';
    } else {
      html += '<div style="overflow-x:auto;"><table style="width:100%;font-size:11.5px;"><thead><tr>' +
        ['التاريخ', 'المورد', 'فاتورة المورد', 'الفرع', 'الصافي', 'آجل', ''].map(function (h) { return '<th align="right">' + h + '</th>'; }).join('') +
        '</tr></thead><tbody>' + inRange.slice(0, 200).map(function (p) {
          return '<tr><td style="white-space:nowrap;">' + esc(String(p.invoice_date || p.created_at || '').slice(0, 10)) + '</td>' +
            '<td>' + esc(supplierName(p.supplier_id)) + '</td>' +
            '<td>' + esc(p.supplier_invoice_no || '—') + '</td>' +
            '<td>' + esc(p.branch_id) + '</td>' +
            '<td>' + money(p.total) + '</td>' +
            '<td>' + (Number(p.on_credit) ? 'آجل' : 'نقدي') + '</td>' +
            '<td><button type="button" class="chip" data-pret="' + esc(p.purchase_id) + '">مرتجع</button></td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    return html;
  }

  function supHTML() {
    var html = '<div class="fld-label">مورد جديد / تعديل</div>' +
      '<input class="fld-input" id="posSupName" placeholder="اسم المورد" />' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:6px;">' +
      '<input class="fld-input" id="posSupPhone" placeholder="التليفون" />' +
      '<input class="fld-input" id="posSupAddr" placeholder="العنوان" /></div>' +
      '<input class="fld-input" id="posSupNotes" placeholder="ملاحظات" style="margin-top:6px;" />' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:6px;">' +
      '<input class="fld-input" id="posSupBal" type="number" step="0.01" placeholder="رصيد/حساب المورد (اختياري)" />' +
      '<button type="button" class="btn-main btn-green" id="posSupSave" style="margin:0;">حفظ المورد</button></div>' +
      '<div class="card-title" style="margin:12px 0 4px;">الموردين (' + suppliers().length + ')</div>';
    html += suppliers().length ? suppliers().map(function (s) {
      return '<div class="perm-row" style="align-items:flex-start;padding:6px 0;">' +
        '<span><b>' + esc(s.name) + '</b>' + (s.phone ? ' • ' + esc(s.phone) : '') + (s.address ? '<div class="row-meta">' + esc(s.address) + '</div>' : '') + (s.notes ? '<div class="row-meta">' + esc(s.notes) + '</div>' : '') + '</span>' +
        '<span style="white-space:nowrap;">' + money(s.balance) + ' ج.م <button type="button" class="chip" data-supedit="' + esc(s.supplier_id) + '">تعديل</button></span></div>';
    }).join('') : '<div class="row-meta">مفيش موردين لسه — ضيف أول مورد من فوق.</div>';
    return html;
  }

  function draftHTML() {
    if (!draft) draft = blankDraft();
    var d = draft;
    var sub = d.lines.reduce(function (a, l) { return a + num(l.qty) * num(l.cost_price); }, 0);
    var total = Math.max(0, sub - num(d.discount));
    var html = '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
      '<div><div class="fld-label">المورد</div><select class="fld-input" id="posPuSup">' + supplierOptions(d.supplier_id) + '</select></div>' +
      '<div><div class="fld-label">تاريخ الفاتورة</div><input class="fld-input" id="posPuDate" type="date" value="' + esc(d.invoice_date) + '" /></div>' +
      '<div><div class="fld-label">رقم فاتورة المورد</div><input class="fld-input" id="posPuInv" value="' + esc(d.supplier_invoice_no) + '" placeholder="INV-123" /></div>' +
      '<div><div class="fld-label">الفرع</div><select class="fld-input" id="posPuBranch">' + branchOptions(d.branch_id) + '</select></div>' +
      '</div>' +
      '<label style="display:flex;gap:8px;align-items:center;font-size:12.5px;font-weight:800;margin:8px 0;"><input type="checkbox" id="posPuCredit" ' + (d.on_credit ? 'checked' : '') + ' style="width:18px;height:18px;" /> شراء آجل (يتحسب على حساب المورد)</label>' +
      '<div class="card-title" style="margin:8px 0 4px;">الأصناف</div>' +
      (d.lines.length ? '<div style="overflow-x:auto;"><table style="width:100%;font-size:11.5px;"><thead><tr>' +
        ['الصنف', 'التشغيلة', 'الصلاحية', 'الكمية', 'سعر الشراء', 'الإجمالي', ''].map(function (h) { return '<th align="right">' + h + '</th>'; }).join('') +
        '</tr></thead><tbody>' + d.lines.map(function (l, i) {
          return '<tr><td>' + esc(itemName(l.item_code)) + '</td><td>' + esc(l.batch_no) + '</td><td>' + esc(l.expiry_date) + '</td>' +
            '<td>' + money(l.qty) + '</td><td>' + money(l.cost_price) + '</td><td>' + money(num(l.qty) * num(l.cost_price)) + '</td>' +
            '<td><button type="button" class="chip" data-pldel="' + i + '">✕</button></td></tr>';
        }).join('') + '</tbody></table></div>' : '<div class="row-meta">مفيش سطور — ضيف صنف.</div>') +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;">' +
      '<div><div class="fld-label">الصنف</div><select class="fld-input" id="posPlItem">' + itemOptions('') + '</select></div>' +
      '<div><div class="fld-label">رقم التشغيلة (إلزامي)</div><input class="fld-input" id="posPlBatch" placeholder="B26-41" /></div>' +
      '<div><div class="fld-label">تاريخ الانتهاء (إلزامي)</div><input class="fld-input" id="posPlExp" type="date" /></div>' +
      '<div><div class="fld-label">الكمية</div><input class="fld-input" id="posPlQty" type="number" step="any" value="1" /></div>' +
      '<div><div class="fld-label">سعر الشراء للوحدة</div><input class="fld-input" id="posPlCost" type="number" step="0.01" value="" /></div>' +
      '<button type="button" class="btn-main btn-green" id="posPlAdd" style="margin:0;align-self:end;">إضافة سطر</button></div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;">' +
      '<div><div class="fld-label">خصم الفاتورة</div><input class="fld-input" id="posPuDisc" type="number" step="0.01" value="' + num(d.discount) + '" /></div>' +
      '<div><div class="k-lbl">الإجمالي</div><div class="k-val">' + money(total) + ' ج.م</div></div></div>' +
      '<button type="button" class="btn-main btn-green" id="posPuSave" style="margin-top:8px;">حفظ فاتورة الشراء (تزيد المخزون)</button>';
    return html;
  }

  function retHTML() {
    var ps = purchases().slice(0, 60);
    var html = '<div class="fld-label">اختار فاتورة الشراء</div>' +
      '<select class="fld-input" id="posRetPur">' + '<option value="">— اختر —</option>' + ps.map(function (p) {
        return '<option value="' + esc(p.purchase_id) + '">' + esc(String(p.invoice_date || '').slice(0, 10)) + ' — ' + esc(supplierName(p.supplier_id)) + ' — ' + money(p.total) + ' ج.م</option>';
      }).join('') + '</select>' +
      '<div id="posRetBody" style="margin-top:8px;"><div class="row-meta">اختار فاتورة عشان تظهر أصنافها.</div></div>';
    return html;
  }

  function retBody(purchaseId) {
    var p = purchases().filter(function (x) { return String(x.purchase_id) === String(purchaseId); })[0];
    if (!p) return '<div class="row-meta">الفاتورة مش موجودة.</div>';
    return '<div class="row-meta">المورد: ' + esc(supplierName(p.supplier_id)) + '</div>' +
      '<div style="overflow-x:auto;margin-top:6px;"><table style="width:100%;font-size:11.5px;"><thead><tr>' +
      ['الصنف', 'التشغيلة', 'الكمية المشتراة', 'سعر الشراء', 'كمية المرتجع'].map(function (h) { return '<th align="right">' + h + '</th>'; }).join('') +
      '</tr></thead><tbody>' + (p.lines || []).map(function (l, i) {
        return '<tr><td>' + esc(itemName(l.item_code)) + '</td><td>' + esc(l.batch_no) + '</td><td>' + money(l.qty) + '</td><td>' + money(l.cost_price) + '</td>' +
          '<td><input class="fld-input" style="width:80px;height:30px;" type="number" step="any" min="0" id="posRetQ' + i + '" value="0" /></td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<input class="fld-input" id="posRetWhy" placeholder="سبب المرتجع (تلف / انتهاء صلاحية / غلط في الطلب)" style="margin-top:6px;" />' +
      '<button type="button" class="btn-main btn-green" id="posRetSave" data-pid="' + esc(p.purchase_id) + '" style="margin-top:8px;">تسجيل مرتجع المورد (يخصم من المخزون)</button>';
  }

  /* ---------- التركيب ---------- */
  function mount() {
    var scr = document.getElementById('scr-inventory');
    if (!scr || document.getElementById('posPurCard')) return;
    var card = document.createElement('div');
    card.className = 'card';
    card.id = 'posPurCard';
    card.innerHTML = '<div class="card-title">المشتريات والموردين</div><div id="posPurBody"></div>';
    scr.appendChild(card);
    render();
  }

  function render() {
    var body = $('posPurBody');
    if (!body) return;
    var inner = tabsHTML() + (tab === 'list' ? listHTML() : tab === 'sup' ? supHTML() : tab === 'ret' ? retHTML() : draftHTML());
    body.innerHTML = inner;
    wire();
  }

  function wire() {
    [].slice.call(document.querySelectorAll('[data-ptab]')).forEach(function (b) {
      b.onclick = function () { tab = b.getAttribute('data-ptab'); if (tab === 'new' && !draft) draft = blankDraft(); render(); };
    });
    ['posPurFrom', 'posPurTo'].forEach(function (id) {
      var el = $(id); if (el) el.onchange = render;
    });
    var sSave = $('posSupSave');
    if (sSave) sSave.onclick = saveSupplier;
    [].slice.call(document.querySelectorAll('[data-supedit]')).forEach(function (b) {
      b.onclick = function () {
        var s = suppliers().filter(function (x) { return String(x.supplier_id) === b.getAttribute('data-supedit'); })[0];
        if (!s) return;
        $('posSupName').value = s.name || ''; $('posSupPhone').value = s.phone || '';
        $('posSupAddr').value = s.address || ''; $('posSupNotes').value = s.notes || '';
        $('posSupBal').value = num(s.balance);
        $('posSupName').dataset.sid = s.supplier_id;
      };
    });
    var plAdd = $('posPlAdd');
    if (plAdd) plAdd.onclick = addLine;
    var puSave = $('posPuSave');
    if (puSave) puSave.onclick = savePurchase;
    [].slice.call(document.querySelectorAll('[data-pldel]')).forEach(function (b) {
      b.onclick = function () { draft.lines.splice(Number(b.getAttribute('data-pldel')), 1); render(); };
    });
    [].slice.call(document.querySelectorAll('[data-pret]')).forEach(function (b) {
      b.onclick = function () { tab = 'ret'; render(); var sel = $('posRetPur'); if (sel) { sel.value = b.getAttribute('data-pret'); showRet(); } };
    });
    var rp = $('posRetPur');
    if (rp) rp.onchange = showRet;
    var rSave = $('posRetSave');
    if (rSave) rSave.onclick = saveReturn;
    var cr = $('posPuCredit'); if (cr) cr.onchange = function () { draft.on_credit = cr.checked; };
    ['posPuSup', 'posPuDate', 'posPuInv', 'posPuBranch', 'posPuDisc'].forEach(function (id) {
      var el = $(id); if (!el) return;
      el.onchange = function () {
        if (id === 'posPuSup') draft.supplier_id = el.value;
        if (id === 'posPuDate') draft.invoice_date = el.value;
        if (id === 'posPuInv') draft.supplier_invoice_no = el.value;
        if (id === 'posPuBranch') draft.branch_id = Number(el.value) || 1;
        if (id === 'posPuDisc') { draft.discount = num(el.value); render(); }
      };
    });
  }

  function showRet() {
    var sel = $('posRetPur');
    var box = $('posRetBody');
    if (!sel || !box) return;
    box.innerHTML = sel.value ? retBody(sel.value) : '<div class="row-meta">اختار فاتورة عشان تظهر أصنافها.</div>';
    var rSave = $('posRetSave');
    if (rSave) rSave.onclick = saveReturn;
  }

  function addLine() {
    var code = ($('posPlItem') || {}).value || '';
    var batch = (($('posPlBatch') || {}).value || '').trim();
    var exp = ($('posPlExp') || {}).value || '';
    var qty = num(($('posPlQty') || {}).value);
    var cost = ($('posPlCost') || {}).value === '' ? null : num(($('posPlCost') || {}).value);
    if (!code) return toast('اختر الصنف', false);
    if (!batch) return toast('رقم التشغيلة إلزامي', false);
    if (!exp) return toast('تاريخ الانتهاء إلزامي', false);
    if (!(qty > 0)) return toast('الكمية لازم تكون أكبر من صفر', false);
    if (cost === null) {
      var it = (db().items || []).filter(function (x) { return String(x.item_code) === code; })[0];
      cost = it ? num(it.cost_price) : 0;
    }
    draft.lines.push({ item_code: code, batch_no: batch, expiry_date: exp, qty: qty, cost_price: cost });
    render();
  }

  function saveSupplier() {
    var name = (($('posSupName') || {}).value || '').trim();
    if (!name) return toast('اسم المورد مطلوب', false);
    var sup = {
      supplier_id: ($('posSupName').dataset.sid || ''),
      name: name,
      phone: ($('posSupPhone') || {}).value || '',
      address: ($('posSupAddr') || {}).value || '',
      notes: ($('posSupNotes') || {}).value || '',
      balance: num(($('posSupBal') || {}).value)
    };
    Store.op('suppliers.write', { supplier: sup }).then(function () {
      toast('تم حفظ المورد');
      return Store.reload();
    }).then(function () { $('posSupName').dataset.sid = ''; render(); }).catch(function (e) { toast('تعذر الحفظ: ' + (e.message || e), false); });
  }

  function savePurchase() {
    if (!draft) return;
    if (!draft.supplier_id) return toast('اختر المورد', false);
    if (!draft.lines.length) return toast('ضيف صنف واحد على الأقل', false);
    var btn = $('posPuSave');
    if (btn) { btn.disabled = true; btn.textContent = 'جارٍ الحفظ…'; }
    var payload = {
      purchase_id: draft.purchase_id,
      supplier_id: draft.supplier_id,
      supplier_invoice_no: draft.supplier_invoice_no || '',
      invoice_date: draft.invoice_date || today(),
      branch_id: draft.branch_id || 1,
      discount: num(draft.discount),
      on_credit: !!draft.on_credit,
      lines: draft.lines
    };
    Store.op('purchases.write', { purchase: payload }).then(function (r) {
      var t = (r && r.total != null) ? r.total : payload.lines.reduce(function (a, l) { return a + num(l.qty) * num(l.cost_price); }, 0);
      toast('تم حفظ فاتورة الشراء — ' + money(t) + ' ج.م');
      draft = null; tab = 'list';
      return Store.reload();
    }).then(function () { render(); }).catch(function (e) {
      toast('تعذر الحفظ: ' + (e.message || e), false);
      if (btn) { btn.disabled = false; btn.textContent = 'حفظ فاتورة الشراء (تزيد المخزون)'; }
    });
  }

  function saveReturn() {
    var sel = $('posRetPur');
    if (!sel || !sel.value) return toast('اختار الفاتورة', false);
    var p = purchases().filter(function (x) { return String(x.purchase_id) === String(sel.value); })[0];
    if (!p) return toast('الفاتورة مش موجودة', false);
    var lines = [];
    (p.lines || []).forEach(function (l, i) {
      var q = num(($('posRetQ' + i) || {}).value);
      if (q > 0) lines.push({ item_code: l.item_code, batch_no: l.batch_no, qty: q, cost_price: num(l.cost_price) });
    });
    if (!lines.length) return toast('اكتب كمية في سطر واحد على الأقل', false);
    Store.op('purchases.return', { ret: {
      return_id: 'PR-' + Date.now().toString(36).toUpperCase(),
      purchase_id: p.purchase_id, supplier_id: p.supplier_id, branch_id: p.branch_id,
      on_credit: !!Number(p.on_credit), reason: (($('posRetWhy') || {}).value || ''), lines: lines
    } }).then(function (r) {
      toast('تم تسجيل مرتجع المورد — ' + money(r && r.total) + ' ج.م');
      tab = 'list';
      return Store.reload();
    }).then(function () { render(); }).catch(function (e) { toast('تعذر المرتجع: ' + (e.message || e), false); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  setTimeout(mount, 900); setTimeout(mount, 2600);
  try { if (window.Store && Store.subscribe) Store.subscribe(function () { if ($('posPurCard')) render(); }); } catch (e) {}
  window.POSPurchases = { mount: mount, render: render };
})();
