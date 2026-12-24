/* =====================================================================
   النواقص (البيع بدون رصيد) + تسويتها — شاشة المدير (المخزون)
   إضافة فقط بكلاسات محمد.
   ===================================================================== */
(function () {
  'use strict';
  var CARD = 'posDeficitCard';
  var cache = [];

  function $(id) { return document.getElementById(id); }
  function money(n) { return (Number(n) || 0).toFixed(2); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function itemName(code) {
    try { var d = Store.read(); var it = (d.items || []).filter(function (x) { return String(x.item_code) === String(code); })[0]; return it ? (it.name_ar || code) : code; } catch (e) { return code; }
  }
  function toast(msg, ok) {
    var t = document.createElement('div');
    t.textContent = msg;
    t.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:' + (ok === false ? '#B42318' : '#091326') +
      ';color:#fff;padding:10px 18px;border-radius:10px;font-size:13px;font-weight:800;z-index:99999;';
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, 3200);
  }

  function render() {
    var box = $('posDeficitList'); if (!box) return;
    var open = cache.filter(function (d) { return d.settled !== true; });
    if (!open.length) { box.innerHTML = '<div style="font-size:11.5px;font-weight:700;color:#0B7A3B;">مفيش نواقص مفتوحة.</div>'; return; }
    box.innerHTML = open.map(function (d) {
      return '<div class="perm-row" style="align-items:center;">' +
        '<span style="font-weight:800;">' + esc(itemName(d.item_code)) + ' — فرع ' + esc(d.branch_id) + '</span>' +
        '<span>ناقص ' + money(d.qty_short) + ' • ' + esc(d.last_invoice || '') +
        ' <button type="button" class="btn-main btn-green" data-settle="' + esc(d.id) + '" style="padding:4px 10px;font-size:11px;margin-inline-start:6px;">تسوية</button></span></div>';
    }).join('');
    [].slice.call(box.querySelectorAll('[data-settle]')).forEach(function (b) {
      b.addEventListener('click', function () { settle(b.getAttribute('data-settle')); });
    });
  }

  function load() {
    if (!window.Store || !Store.db) return;
    Store.db.collection('deficits').get().then(function (qs) {
      cache = [];
      qs.forEach(function (d) { var v = d.data(); v.id = d.id; cache.push(v); });
      render();
    }).catch(function () {});
  }

  function settle(id) {
    if (window.POSPerms2 && !POSPerms2.require('deficit_settle')) return;
    var d = cache.filter(function (x) { return x.id === id; })[0];
    if (!d) return;
    var why = prompt('سبب التسوية (مطلوب):', '');
    if (!why || !why.trim()) return;

    /* وضع API: التسوية لازم تروح للسيرفر — ده الـendpoint الوحيد المدعوم */
    if (window.__DATA_MODE__ === 'api' && window.Store && Store.op) {
      Promise.resolve(Store.op('deficits.settle', { deficit: { id: id, reason: why.trim() } }))
        .then(function (r) {
          if (r && r.ok === false) { toast('تعذر التسوية: ' + (r.error || ''), false); return; }
          toast('تمت التسوية');
          return (Store.reload ? Promise.resolve(Store.reload()) : Promise.resolve()).then(function () { load(); });
        })
        .catch(function (e) { toast('تعذر التسوية: ' + (e && e.message ? e.message : e), false); });
      return;
    }

    Store.db.collection('deficits').doc(id).set({
      settled: true, settled_at: new Date().toISOString(), settle_reason: why.trim(),
      settled_by: (window.POSUser && POSUser.activeId()) || ''
    }, { merge: true }).then(function () {
      var db = Store.read();
      db.notifications = db.notifications || [];
      db.notifications.unshift({
        id: 'N-SET-' + Date.now(),
        title: 'تسوية نقص: ' + itemName(d.item_code) + ' (' + money(d.qty_short) + ')',
        reason: why.trim(), branch_id: d.branch_id || 1,
        user_id: (window.POSUser && POSUser.activeId()) || '', created_at: new Date().toISOString().slice(0, 16).replace('T', ' '), type: 'deficit'
      });
      db.notifications = db.notifications.slice(0, 60);
      Store.write(db);
      toast('تمت التسوية');
      load();
    }).catch(function (e) { toast('تعذر التسوية: ' + ((e && e.code) || 'خطأ'), false); });
  }

  function build() {
    var host = document.getElementById('scr-inventory');
    if (!host || document.getElementById(CARD)) return;
    var card = document.createElement('div');
    card.className = 'card'; card.id = CARD;
    card.innerHTML = '<div class="card-title"><span>النواقص (بيع بدون رصيد)</span></div>' +
      '<div style="font-size:11px;font-weight:700;color:#555;margin-bottom:6px;">أي صنف اتباع وهو ناقص بيتسجل هنا لحد ما المدير يسوّيه.</div>' +
      '<div id="posDeficitList" style="font-size:11.5px;">بيحمّل…</div>' +
      '<button type="button" class="btn-main btn-outline" id="posDeficitRefresh" style="width:100%;margin-top:8px;">تحديث</button>';
    host.appendChild(card);
    $('posDeficitRefresh').addEventListener('click', load);
    load();
    setInterval(load, 15000);
  }

  window.POSDeficits = { build: build, load: load };
  setInterval(build, 900);
  if (document.readyState !== 'loading') build(); else document.addEventListener('DOMContentLoaded', build);
})();
