/* =====================================================================
   المخازن: الشجرة لحد الدرج + التحويلات + كشكول النواقص + الصلاحية
   شاشة المدير — إضافة فقط بكلاسات محمد.
   ===================================================================== */
(function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return (Number(n) || 0).toFixed(2); }
  function num(n) { return Number(n) || 0; }
  function norm(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/[\u064B-\u0652\u0670]/g, '')
      .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();
  }
  function db() { try { return Store.read() || {}; } catch (e) { return {}; } }
  function toast(msg, ok) {
    var t = document.createElement('div');
    t.textContent = msg;
    t.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:' + (ok === false ? '#B42318' : '#091326') +
      ';color:#fff;padding:10px 18px;border-radius:10px;font-size:13px;font-weight:800;z-index:99999;';
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, 3200);
  }
  function branches() {
    var d = db(), ids = {};
    (d.stock || []).forEach(function (s) { ids[String(s.branch_id || 1)] = 1; });
    (d.branches || []).forEach(function (b) { ids[String(b.branch_id || b.id)] = 1; });
    if (!Object.keys(ids).length) { ids['1'] = 1; ids['2'] = 1; }
    return Object.keys(ids).sort(function (a, b) { return Number(a) - Number(b); });
  }
  function branchName(id) {
    var d = db(), list = d.branches || [];
    var b = list.filter(function (x) { return String(x.branch_id || x.id) === String(id); })[0];
    if (b) return b.name || b.name_ar || ('فرع ' + id);
    return String(id) === '1' ? 'المخزن الرئيسي' : ('فرع ' + id);
  }
  function itemName(code) {
    var it = (db().items || []).filter(function (x) { return String(x.item_code) === String(code); })[0];
    return it ? it.name_ar : code;
  }
  function itemOf(code) { return (db().items || []).filter(function (x) { return String(x.item_code) === String(code); })[0]; }
  function daysLeft(ds) {
    if (!ds) return null;
    var t = Date.parse(String(ds).length <= 10 ? ds + 'T00:00:00' : ds);
    if (isNaN(t)) return null;
    return Math.round((t - Date.now()) / 86400000);
  }

  /* ---------------- الشجرة ---------------- */
  function renderTree() {
    var box = $('posWh-tree'); if (!box) return;
    var d = db(), stock = (d.stock || []).slice();
    var html = '';
    branches().forEach(function (bid) {
      var rows = stock.filter(function (s) { return String(s.branch_id || 1) === String(bid); });
      var qty = 0, val = 0;
      rows.forEach(function (s) { qty += num(s.qty); val += num(s.qty) * num((itemOf(s.item_code) || {}).cost_price); });
      html += '<div style="margin:10px 0 4px;font-weight:900;font-size:13px;">🏬 ' + esc(branchName(bid)) +
        ' <span class="row-meta">(' + rows.length + ' تشغيلة • ' + money(qty) + ' وحدة • ' + money(val) + ' ج.م)</span></div>';
      if (!rows.length) { html += '<div class="row-meta" style="margin-inline-start:14px;">مفيش رصيد.</div>'; return; }
      var shelves = {};
      rows.forEach(function (s) { var k = s.shelf || 'بدون رف'; (shelves[k] = shelves[k] || []).push(s); });
      Object.keys(shelves).sort().forEach(function (sh) {
        var shQty = 0; shelves[sh].forEach(function (s) { shQty += num(s.qty); });
        html += '<div style="margin-inline-start:12px;font-weight:800;font-size:12px;">📦 ' + esc(sh) + ' <span class="row-meta">(' + money(shQty) + ')</span></div>';
        var drawers = {};
        shelves[sh].forEach(function (s) { var k = s.drawer || 'بدون درج'; (drawers[k] = drawers[k] || []).push(s); });
        Object.keys(drawers).sort().forEach(function (dr) {
          html += '<div style="margin-inline-start:26px;font-weight:700;font-size:11.5px;color:#374151;">🗄️ ' + esc(dr) + '</div>';
          drawers[dr].sort(function (a, b) { return String(a.expiry_date || '').localeCompare(String(b.expiry_date || '')); }).forEach(function (s) {
            var dl = daysLeft(s.expiry_date);
            var col = dl === null ? '#6B7280' : (dl <= 30 ? '#B42318' : (dl <= 90 ? '#B54708' : '#0B7A3B'));
            html += '<div class="perm-row" style="margin-inline-start:38px;font-size:11.5px;">' +
              '<span>' + esc(itemName(s.item_code)) + ' <span class="row-meta">' + esc(s.item_code) + ' • ' + esc(s.batch_no || '—') + '</span></span>' +
              '<span>' + money(s.qty) + ' • <span style="color:' + col + ';font-weight:800;">' + esc(s.expiry_date || '—') + '</span>' +
              ' <button type="button" class="wh-loc" data-loc="' + esc(s.item_code) + '|' + esc(s.branch_id || 1) + '|' + esc(s.batch_no || '') + '" style="border:1px solid #091326;background:#fff;color:#091326;border-radius:6px;padding:2px 7px;font-size:10px;font-weight:800;cursor:pointer;">تحديد الموقع</button></span></div>';
          });
        });
      });
    });
    box.innerHTML = html;
    [].slice.call(box.querySelectorAll('[data-loc]')).forEach(function (b) {
      b.addEventListener('click', function () { setLocation(b.getAttribute('data-loc')); });
    });
  }

  function setLocation(key) {
    if (window.POSPerms2 && !POSPerms2.require('stock_location')) return;
    var p = key.split('|'), code = p[0], bid = p[1], batch = p[2];
    var s = (db().stock || []).filter(function (x) {
      return String(x.item_code) === code && String(x.branch_id || 1) === String(bid) && String(x.batch_no || '') === String(batch);
    })[0];
    if (!s) return toast('التشغيلة مش موجودة', false);
    var shelf = prompt('الرف (مثال: رف أ - أدوية):', s.shelf || '');
    if (shelf === null) return;
    var drawer = prompt('الدرج (مثال: درج 3):', s.drawer || '');
    if (drawer === null) return;
    var id = s._id || (code + '__' + bid + '__' + batch);
    Store.db.collection('stock').doc(id).set({ shelf: shelf.trim(), drawer: drawer.trim() }, { merge: true }).then(function () {
      var d = db();
      (d.stock || []).forEach(function (x) {
        if (String(x.item_code) === code && String(x.branch_id || 1) === String(bid) && String(x.batch_no || '') === String(batch)) {
          x.shelf = shelf.trim(); x.drawer = drawer.trim();
        }
      });
      Store.write(d);
      toast('تم تحديد الموقع');
      renderTree();
    }).catch(function (e) { toast('تعذر الحفظ: ' + ((e && e.code) || 'خطأ'), false); });
  }

  /* ---------------- التحويلات ---------------- */
  function fillItemList() {
    var dl = $('posWhItems'); if (!dl) return;
    dl.innerHTML = (db().items || []).map(function (it) {
      return '<option value="' + esc(it.item_code) + '">' + esc(it.name_ar) + '</option>';
    }).join('');
  }
  function fillBatches() {
    var sel = $('posWhBatch'); if (!sel) return;
    var from = ($('posWhFrom') || {}).value || '1';
    var code = ($('posWhCode') || {}).value || '';
    var rows = (db().stock || []).filter(function (s) { return String(s.branch_id || 1) === String(from) && String(s.item_code) === String(code) && num(s.qty) > 0; });
    sel.innerHTML = '<option value="">كل التشغيلات (الأقرب صلاحية أولًا)</option>' + rows.map(function (s) {
      return '<option value="' + esc(s.batch_no || '') + '">' + esc(s.batch_no || 'بدون') + ' — ' + money(s.qty) + ' — ' + esc(s.expiry_date || '—') + '</option>';
    }).join('');
  }
  function resolveCode(v) {
    var nv = norm(v), d = db();
    var it = (d.items || []).filter(function (x) { return norm(x.item_code) === nv || norm(x.barcode) === nv; })[0];
    if (it) return it.item_code;
    it = (d.items || []).filter(function (x) { return norm(x.name_ar).indexOf(nv) >= 0 && nv; })[0];
    return it ? it.item_code : '';
  }
  function doTransfer() {
    if (window.POSPerms2 && !POSPerms2.require('stock_transfer')) return;
    var from = ($('posWhFrom') || {}).value || '1';
    var to = ($('posWhTo') || {}).value || '2';
    var raw = ($('posWhCode') || {}).value || '';
    var code = resolveCode(raw) || raw.trim();
    var batch = ($('posWhBatch') || {}).value || '';
    var qty = num(($('posWhQty') || {}).value);
    var why = (($('posWhWhy') || {}).value || '').trim();
    if (!code || !itemOf(code)) return toast('اكتب كود صنف صحيح', false);
    if (String(from) === String(to)) return toast('اختار مخزنين مختلفين', false);
    if (!(qty > 0)) return toast('الكمية لازم تكون أكبر من صفر', false);
    var d = db(), src = (d.stock || []).filter(function (s) {
      return String(s.item_code) === code && String(s.branch_id || 1) === String(from) && (!batch || String(s.batch_no || '') === String(batch)) && num(s.qty) > 0;
    }).sort(function (a, b) { return String(a.expiry_date || '9999').localeCompare(String(b.expiry_date || '9999')); });
    var avail = 0; src.forEach(function (s) { avail += num(s.qty); });
    if (avail < qty) return toast('المتاح في المصدر ' + money(avail) + ' فقط', false);
    var left = qty, moves = [];
    src.forEach(function (s) {
      if (left <= 0) return;
      var take = Math.min(num(s.qty), left);
      s.qty = num(s.qty) - take; left -= take;
      moves.push({ batch_no: s.batch_no || '', expiry_date: s.expiry_date || '', qty: take, shelf: s.shelf, drawer: s.drawer });
    });
    moves.forEach(function (m) {
      var dst = (d.stock || []).filter(function (s) {
        return String(s.item_code) === code && String(s.branch_id || 1) === String(to) && String(s.batch_no || '') === String(m.batch_no);
      })[0];
      if (dst) dst.qty = num(dst.qty) + m.qty;
      else (d.stock = d.stock || []).push({ item_code: code, branch_id: Number(to) || to, batch_no: m.batch_no || 'TRF', qty: m.qty, reserved: 0, expiry_date: m.expiry_date || '' });
    });
    var no = 'TR-' + Date.now().toString().slice(-8);
    var rec = {
      transfer_no: no, item_code: code, item_name: itemName(code), qty: qty,
      from_branch: Number(from) || from, to_branch: Number(to) || to, batch_no: batch || 'متعدد',
      reason: why, created_at: new Date().toISOString().slice(0, 16).replace('T', ' '),
      user_id: (window.POSUser && POSUser.activeId()) || '', moves: moves
    };
    Store.write(d).then(function () {
      return Store.db.collection('transfers').doc(no).set(rec);
    }).then(function () {
      var dd = db();
      dd.notifications = dd.notifications || [];
      dd.notifications.unshift({
        id: 'N-TRF-' + Date.now(), title: 'تحويل مخزون: ' + itemName(code) + ' (' + money(qty) + ')',
        reason: branchName(from) + ' → ' + branchName(to) + (why ? ' — ' + why : ''), branch_id: Number(to) || to,
        user_id: rec.user_id, created_at: rec.created_at, type: 'transfer'
      });
      dd.notifications = dd.notifications.slice(0, 60);
      Store.write(dd);
      toast('تم التحويل ' + no);
      renderTree(); renderShortage();
      $('posWhQty').value = '';
    }).catch(function (e) { toast('تعذر التحويل: ' + ((e && e.code) || 'خطأ'), false); });
  }

  /* ---------------- كشكول النواقص ---------------- */
  function consumption() {
    var d = db(), since = Date.now() - 30 * 86400000, map = {};
    (d.invoices || []).forEach(function (inv) {
      var t = Date.parse(String(inv.created_at || '').replace(' ', 'T'));
      if (!isNaN(t) && t < since) return;
      (inv.lines || []).forEach(function (l) { map[String(l.item_code)] = (map[String(l.item_code)] || 0) + num(l.qty); });
    });
    return map;
  }
  function renderShortage() {
    var box = $('posWh-short'); if (!box) return;
    var d = db(), use = consumption(), rows = [];
    (d.items || []).forEach(function (it) {
      var code = String(it.item_code), qty = 0;
      (d.stock || []).forEach(function (s) { if (String(s.item_code) === code) qty += num(s.qty); });
      var sold = use[code] || 0, rate = sold / 30;
      var cover = rate > 0 ? qty / rate : null;
      var minStock = num(it.min_stock);
      var suggest = 0;
      if (rate > 0) suggest = Math.max(0, Math.ceil(rate * 30 + minStock - qty));
      else if (qty <= minStock) suggest = Math.max(1, minStock - qty);
      var urgent = qty <= minStock || (cover !== null && cover <= 14);
      if (!urgent && suggest <= 0) return;
      rows.push({ code: code, name: it.name_ar, qty: qty, sold: sold, rate: rate, cover: cover, min: minStock, suggest: suggest });
    });
    rows.sort(function (a, b) {
      var ca = a.cover === null ? 9999 : a.cover, cb = b.cover === null ? 9999 : b.cover;
      return ca - cb || b.suggest - a.suggest;
    });
    if (!rows.length) { box.innerHTML = '<div class="row-meta" style="color:#0B7A3B;font-weight:800;">مفيش نواقص — كل الأصناف فوق حد الطلب.</div>'; return; }
    box.innerHTML = '<table style="width:100%;font-size:12px;"><thead><tr><th align="right">الصنف</th><th align="right">الرصيد</th><th align="right">مبيعات ٣٠ يوم</th><th align="right">معدل يومي</th><th align="right">التغطية</th><th align="right">حد الطلب</th><th align="right">المقترح طلبه</th></tr></thead><tbody>' +
      rows.map(function (r) {
        var col = (r.cover !== null && r.cover <= 7) || r.qty <= 0 ? '#B42318' : '#B54708';
        return '<tr><td>' + esc(r.name) + ' <span class="row-meta">' + esc(r.code) + '</span></td><td>' + money(r.qty) + '</td><td>' + money(r.sold) +
          '</td><td>' + r.rate.toFixed(2) + '</td><td style="color:' + col + ';font-weight:800;">' + (r.cover === null ? '—' : Math.floor(r.cover) + ' يوم') +
          '</td><td>' + money(r.min) + '</td><td style="font-weight:900;">' + r.suggest + '</td></tr>';
      }).join('') + '</tbody></table>' +
      '<div class="row-meta" style="margin-top:6px;">المقترح = معدل الاستهلاك اليومي × ٣٠ يوم + حد الطلب − الرصيد الحالي.</div>';
  }

  /* ---------------- الصلاحية والتشغيلات ---------------- */
  function renderExpiry() {
    var box = $('posWh-exp'); if (!box) return;
    var d = db(), buckets = { 'منتهي': [], '≤ ٣٠ يوم': [], '≤ ٩٠ يوم': [], '> ٩٠ يوم': [], 'بدون صلاحية': [] };
    (d.stock || []).forEach(function (s) {
      if (num(s.qty) <= 0) return;
      var dl = daysLeft(s.expiry_date);
      var k = dl === null ? 'بدون صلاحية' : (dl < 0 ? 'منتهي' : (dl <= 30 ? '≤ ٣٠ يوم' : (dl <= 90 ? '≤ ٩٠ يوم' : '> ٩٠ يوم')));
      buckets[k].push(s);
    });
    var html = '';
    Object.keys(buckets).forEach(function (k) {
      var rows = buckets[k];
      var val = 0; rows.forEach(function (s) { val += num(s.qty) * num((itemOf(s.item_code) || {}).cost_price); });
      html += '<div style="margin:8px 0 3px;font-weight:900;font-size:12.5px;">' + esc(k) + ' <span class="row-meta">(' + rows.length + ' تشغيلة • ' + money(val) + ' ج.م بالتكلفة)</span></div>';
      if (!rows.length) return;
      html += '<table style="width:100%;font-size:11.5px;"><tbody>' + rows.sort(function (a, b) { return String(a.expiry_date || '').localeCompare(String(b.expiry_date || '')); }).slice(0, 40).map(function (s) {
        return '<tr><td>' + esc(itemName(s.item_code)) + ' <span class="row-meta">' + esc(s.item_code) + '</span></td><td>' + esc(branchName(s.branch_id)) + '</td><td>' +
          esc(s.batch_no || '—') + '</td><td>' + esc(s.expiry_date || '—') + '</td><td>' + money(s.qty) + '</td></tr>';
      }).join('') + '</tbody></table>';
    });
    box.innerHTML = html || '<div class="row-meta">مفيش تشغيلات.</div>';
  }

  /* ---------------- التركيب ---------------- */
  function tab(which) {
    ['tree', 'trf', 'short', 'exp'].forEach(function (k) {
      var el = $('posWh-' + k); if (el) el.style.display = (k === which ? '' : 'none');
    });
    [].slice.call(document.querySelectorAll('#posWhTabs .chip')).forEach(function (c) {
      c.classList.toggle('active', c.getAttribute('data-wht') === which);
    });
    if (which === 'tree') renderTree();
    if (which === 'short') renderShortage();
    if (which === 'exp') renderExpiry();
    if (which === 'trf') { fillItemList(); fillBatches(); }
  }

  function mount() {
    var scr = $('scr-inventory'); if (!scr || $('posWhCard')) return;
    var card = document.createElement('div');
    card.className = 'card'; card.id = 'posWhCard';
    var bs = branches().map(function (b) { return '<option value="' + esc(b) + '">' + esc(branchName(b)) + '</option>'; }).join('');
    card.innerHTML = '<div class="card-title">المخازن</div>' +
      '<div class="chip-row" id="posWhTabs">' +
      '<button type="button" class="chip active" data-wht="tree">شجرة المخازن</button>' +
      '<button type="button" class="chip" data-wht="trf">تحويل بين المخازن</button>' +
      '<button type="button" class="chip" data-wht="short">كشكول النواقص</button>' +
      '<button type="button" class="chip" data-wht="exp">الصلاحية والتشغيلات</button></div>' +
      '<div id="posWh-tree"></div>' +
      '<div id="posWh-trf" style="display:none;">' +
      '<div class="row-meta" style="margin-bottom:6px;">التحويل بيخصم من المصدر ويضيف في الوجهة بنفس التشغيلة والصلاحية، ويسجل حركة وإشعار.</div>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
      '<div><div class="fld-label">من مخزن</div><select class="fld-input" id="posWhFrom">' + bs + '</select></div>' +
      '<div><div class="fld-label">إلى مخزن</div><select class="fld-input" id="posWhTo">' + bs + '</select></div></div>' +
      '<div class="fld-label" style="margin-top:6px;">الصنف (كود أو باركود أو اسم)</div>' +
      '<input class="fld-input" id="posWhCode" list="posWhItems" placeholder="اكتب كود/اسم الصنف..." /><datalist id="posWhItems"></datalist>' +
      '<div class="fld-label" style="margin-top:6px;">التشغيلة</div><select class="fld-input" id="posWhBatch"></select>' +
      '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:6px;">' +
      '<div><div class="fld-label">الكمية</div><input class="fld-input" id="posWhQty" type="number" min="1" step="any" /></div>' +
      '<div><div class="fld-label">السبب</div><input class="fld-input" id="posWhWhy" placeholder="نقل / طلب فرع / تلف..." /></div></div>' +
      '<button type="button" class="btn-main btn-green" id="posWhDo" style="margin-top:8px;">تنفيذ التحويل</button>' +
      '<div id="posWhLast" style="margin-top:8px;"></div></div>' +
      '<div id="posWh-short" style="display:none;"></div>' +
      '<div id="posWh-exp" style="display:none;"></div>';
    scr.appendChild(card);
    [].slice.call(card.querySelectorAll('#posWhTabs .chip')).forEach(function (c) {
      c.addEventListener('click', function () { tab(c.getAttribute('data-wht')); });
    });
    $('posWhFrom').addEventListener('change', fillBatches);
    $('posWhCode').addEventListener('change', fillBatches);
    $('posWhCode').addEventListener('input', function () { fillBatches(); });
    $('posWhDo').addEventListener('click', doTransfer);
    tab('tree');
  }

  function boot() { mount(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  setTimeout(mount, 800); setTimeout(mount, 2500);
  window.POSWarehouse = { mount: mount, tab: tab, transfer: doTransfer, renderTree: renderTree };
})();
