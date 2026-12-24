/* =====================================================================
   كارت الصنف الكامل — شاشة المدير (المخزون). إضافة فقط بكلاسات محمد.
   ===================================================================== */
(function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return (Number(n) || 0).toFixed(2); }
  function num(n) { return Number(n) || 0; }
  function norm(s) {
    return String(s == null ? '' : s).toLowerCase()
      .replace(/[\u064B-\u0652\u0670]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
      .replace(/\s+/g, ' ').trim();
  }
  function db() { try { return Store.read() || {}; } catch (e) { return {}; } }
  var extra = { returns: [], transfers: [] };
  function loadExtra(cb) {
    if (!window.Store || !Store.db) return;
    var done = 0, total = 2;
    function fin() { if (++done >= total && cb) cb(); }
    ['returns', 'transfers'].forEach(function (c) {
      Store.db.collection(c).get().then(function (qs) {
        extra[c] = []; qs.forEach(function (d) { var v = d.data(); v.id = d.id; extra[c].push(v); });
        fin();
      }).catch(function () { fin(); });
    });
  }
  function branchName(id) {
    var d = db(), list = d.branches || (d.meta && d.meta.branches) || [];
    var b = (list || []).filter(function (x) { return String(x.branch_id || x.id) === String(id); })[0];
    if (b) return b.name || b.name_ar || ('فرع ' + id);
    return String(id) === '1' ? 'المخزن الرئيسي' : ('فرع ' + id);
  }
  function daysLeft(dateStr) {
    if (!dateStr) return null;
    var t = Date.parse(String(dateStr).length <= 10 ? dateStr + 'T00:00:00' : dateStr);
    if (isNaN(t)) return null;
    return Math.round((t - Date.now()) / 86400000);
  }
  function expColor(days) {
    if (days === null) return '#6B7280';
    if (days < 0) return '#B42318';
    if (days <= 30) return '#B42318';
    if (days <= 90) return '#B54708';
    return '#0B7A3B';
  }
  function expText(days) {
    if (days === null) return 'بدون صلاحية';
    if (days < 0) return 'منتهي (' + Math.abs(days) + ' يوم)';
    return days + ' يوم';
  }
  function branchLabelForStock(s) { return branchName(s.branch_id); }

  function findItems(q) {
    var nq = norm(q);
    if (!nq) return [];
    return (db().items || []).filter(function (it) {
      return norm(it.item_code) === nq || norm(it.barcode) === nq || norm(it.name_ar).indexOf(nq) >= 0 ||
        norm(it.name_en).indexOf(nq) >= 0 || norm(it.active_ing).indexOf(nq) >= 0;
    }).slice(0, 8);
  }

  function stockOf(code) {
    return (db().stock || []).filter(function (s) { return String(s.item_code) === String(code); });
  }

  function salesStats(code) {
    var d = db(), since = Date.now() - 30 * 86400000, qty = 0, invoices = 0;
    (d.invoices || []).forEach(function (inv) {
      var t = Date.parse(String(inv.created_at || '').replace(' ', 'T'));
      if (!isNaN(t) && t < since) return;
      var hit = 0;
      (inv.lines || []).forEach(function (l) {
        if (String(l.item_code) === String(code)) { qty += num(l.qty); hit += num(l.total != null ? l.total : num(l.qty) * num(l.unit_price)); }
      });
      if (hit) invoices++;
    });
    var rate = qty / 30;
    return { qty: qty, invoices: invoices, rate: rate };
  }

  function movements(code) {
    var d = db(), out = [];
    (d.invoices || []).forEach(function (inv) {
      (inv.lines || []).forEach(function (l) {
        if (String(l.item_code) === String(code)) {
          out.push({ at: inv.created_at, kind: 'بيع', ref: inv.invoice_no, qty: -num(l.qty), branch: inv.branch_id, who: inv.user_id || '' });
        }
      });
    });
    (extra.returns || []).forEach(function (r) {
      (r.lines || []).forEach(function (l) {
        if (String(l.item_code) === String(code)) out.push({ at: r.created_at, kind: 'مرتجع', ref: r.return_no, qty: num(l.qty), branch: r.branch_id, who: r.user_id || '' });
      });
    });
    (extra.transfers || []).forEach(function (tr) {
      if (String(tr.item_code) === String(code)) {
        out.push({ at: tr.created_at, kind: 'تحويل صادر', ref: tr.transfer_no, qty: -num(tr.qty), branch: tr.from_branch, who: tr.user_id || '' });
        out.push({ at: tr.created_at, kind: 'تحويل وارد', ref: tr.transfer_no, qty: num(tr.qty), branch: tr.to_branch, who: tr.user_id || '' });
      }
    });
    return out.sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')); }).slice(0, 20);
  }

  function renderItem(code) {
    var body = $('posIcBody'); if (!body) return;
    var it = (db().items || []).filter(function (x) { return String(x.item_code) === String(code); })[0];
    if (!it) { body.innerHTML = '<div class="row-meta">الصنف مش موجود.</div>'; return; }
    var st = stockOf(code), total = 0, totalValue = 0;
    st.forEach(function (s) { total += num(s.qty); totalValue += num(s.qty) * num(it.cost_price); });
    var stats = salesStats(code), cover = stats.rate > 0 ? (total / stats.rate) : null;
    var kv = [
      ['الكود', it.item_code], ['الباركود', it.barcode || '—'], ['الاسم', it.name_ar], ['English', it.name_en || '—'],
      ['المادة الفعالة', it.active_ing || '—'], ['الشكل', (it.form || '—') + ' / ' + (it.strength || '—')], ['العبوة', it.pack_size || '—'],
      ['التصنيف', it.cat || '—'], ['الوحدة', it.unit || '—'], ['سعر الشراء', money(it.cost_price)], ['سعر البيع', money(it.sell_price)],
      ['سعر الشريط', it.strip_price ? money(it.strip_price) : '—'], ['شرائط بالعلبة', it.strips_per_box || 0],
      ['حد الطلب', it.min_stock || 0], ['روشتة', it.requires_rx || 'لا'], ['مخدر', it.controlled || 'لا']
    ];
    var html = '<div class="card-title" style="margin-bottom:6px;">' + esc(it.name_ar) + ' <span class="row-meta">' + esc(it.item_code) + '</span></div>';
    html += '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:6px 12px;margin-bottom:10px;">' +
      kv.map(function (p) { return '<div><div class="k-lbl">' + esc(p[0]) + '</div><div class="k-val">' + esc(p[1]) + '</div></div>'; }).join('') + '</div>';
    html += '<div class="perm-row" style="font-weight:800;">الرصيد الكلي: ' + money(total) + ' • قيمته بالتكلفة: ' + money(totalValue) +
      ' • مبيعات ٣٠ يوم: ' + money(stats.qty) + ' (' + stats.invoices + ' فاتورة)' +
      ' • معدل يومي: ' + stats.rate.toFixed(2) + ' • التغطية: ' + (cover === null ? '—' : Math.floor(cover) + ' يوم') + '</div>';
    html += '<div class="card-title" style="margin:10px 0 4px;">الأرصدة والتشغيلات</div>';
    if (!st.length) html += '<div class="row-meta">مفيش رصيد مسجل.</div>';
    else html += '<table style="width:100%;font-size:12px;"><thead><tr><th align="right">الفرع</th><th align="right">التشغيلة</th><th align="right">الصلاحية</th><th align="right">الباقي</th><th align="right">محجوز</th><th align="right">الموقع</th></tr></thead><tbody>' +
      st.map(function (s) {
        var d = daysLeft(s.expiry_date);
        return '<tr><td>' + esc(branchLabelForStock(s)) + '</td><td>' + esc(s.batch_no || '—') + '</td><td style="color:' + expColor(d) + ';font-weight:800;">' +
          esc(s.expiry_date || '—') + ' <span class="row-meta">' + expText(d) + '</span></td><td>' + money(s.qty) + '</td><td>' + money(s.reserved) + '</td><td>' +
          esc((s.shelf ? s.shelf : '—') + (s.drawer ? ' / ' + s.drawer : '')) + '</td></tr>';
      }).join('') + '</tbody></table>';
    var mv = movements(code);
    html += '<div class="card-title" style="margin:10px 0 4px;">آخر الحركة</div>';
    if (!mv.length) html += '<div class="row-meta">مفيش حركة مسجلة.</div>';
    else html += '<table style="width:100%;font-size:12px;"><thead><tr><th align="right">التاريخ</th><th align="right">النوع</th><th align="right">المستند</th><th align="right">الكمية</th><th align="right">الفرع</th></tr></thead><tbody>' +
      mv.map(function (m) {
        return '<tr><td>' + esc(m.at || '') + '</td><td>' + esc(m.kind) + '</td><td>' + esc(m.ref || '') + '</td><td style="font-weight:800;color:' + (m.qty < 0 ? '#B42318' : '#0B7A3B') + ';">' +
          (m.qty > 0 ? '+' : '') + money(m.qty) + '</td><td>' + esc(branchName(m.branch)) + '</td></tr>';
      }).join('') + '</tbody></table>';
    body.innerHTML = html;
  }

  function search() {
    var q = ($('posIcSearch') || {}).value || '';
    var list = $('posIcList'); if (!list) return;
    var hits = findItems(q);
    if (!q.trim()) { list.innerHTML = ''; $('posIcBody').innerHTML = ''; return; }
    if (!hits.length) { list.innerHTML = '<div class="row-meta">مفيش نتائج.</div>'; $('posIcBody').innerHTML = ''; return; }
    list.innerHTML = '<div class="chip-row">' + hits.map(function (it) {
      return '<button type="button" class="chip" data-ic="' + esc(it.item_code) + '">' + esc(it.name_ar) + ' — ' + esc(it.item_code) + '</button>';
    }).join('') + '</div>';
    [].slice.call(list.querySelectorAll('[data-ic]')).forEach(function (b) {
      b.addEventListener('click', function () { renderItem(b.getAttribute('data-ic')); });
    });
    if (hits.length === 1) renderItem(hits[0].item_code);
    else $('posIcBody').innerHTML = '';
  }

  function mount() {
    var scr = $('scr-inventory'); if (!scr || $('posIcCard')) return;
    var card = document.createElement('div');
    card.className = 'card'; card.id = 'posIcCard';
    card.innerHTML = '<div class="card-title">كارت الصنف</div>' +
      '<div class="row-meta" style="margin-bottom:6px;">اكتب الكود أو الباركود أو الاسم — يظهر كارت كامل بالأرصدة والتشغيلات والصلاحية والحركة والاستهلاك.</div>' +
      '<input class="fld-input" id="posIcSearch" placeholder="كود / باركود / اسم الصنف..." />' +
      '<div id="posIcList" style="margin-top:8px;"></div><div id="posIcBody" style="margin-top:8px;"></div>';
    scr.appendChild(card);
    $('posIcSearch').addEventListener('input', search);
    $('posIcSearch').addEventListener('keydown', function (e) { if (e.key === 'Enter') { e.preventDefault(); search(); } });
  }

  function boot() { mount(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
  setTimeout(mount, 800); setTimeout(mount, 2500);
  if (window.Store && Store.subscribe) Store.subscribe(function () { /* تحديث تلقائي عند تغيّر البيانات */ });
  loadExtra(function () {});
  window.POSItemCard = { show: function (c) { loadExtra(function () { renderItem(c); }); }, mount: mount };
})();
