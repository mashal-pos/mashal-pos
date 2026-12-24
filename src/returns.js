/* =====================================================================
   المرتجعات — شاشة المدير (كارت في التقارير)
   إرجاع كامل أو جزئي لفاتورة: بيرجّع الرصيد للمخزون ويسجل مرتجع.
   إضافة فقط بكلاسات محمد.
   ===================================================================== */
(function () {
  'use strict';
  var CARD = 'posReturnCard';
  var current = null;

  function $(id) { return document.getElementById(id); }
  function money(n) { return (Number(n) || 0).toFixed(2); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function toast(msg, ok) {
    var t = document.createElement('div');
    t.textContent = msg;
    t.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:' + (ok === false ? '#B42318' : '#091326') +
      ';color:#fff;padding:10px 18px;border-radius:10px;font-size:13px;font-weight:800;z-index:99999;';
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, 3200);
  }
  function itemName(code) {
    try { var d = Store.read(); var it = (d.items || []).filter(function (x) { return String(x.item_code) === String(code); })[0]; return it ? (it.name_ar || code) : code; } catch (e) { return code; }
  }

  function findInvoice(no) {
    var d = Store.read();
    var q = String(no || '').trim().toUpperCase();
    return (d.invoices || []).filter(function (i) {
      return String(i.invoice_no || '').toUpperCase() === q || String(i.invoice_no || '').toUpperCase().indexOf(q) >= 0;
    })[0];
  }

  function renderInvoice(inv) {
    var box = $('posReturnBody'); if (!box) return;
    if (!inv) { box.innerHTML = '<div style="font-size:11.5px;color:#B42318;font-weight:800;">مفيش فاتورة بالرقم ده.</div>'; return; }
    box.innerHTML = '<div class="perm-row"><span>فاتورة ' + esc(inv.invoice_no) + ' — ' + esc(inv.created_at || '') + '</span><span>' + money(inv.total) + ' ج.م</span></div>' +
      (inv.lines || []).map(function (l, i) {
        return '<div class="perm-row" style="align-items:center;"><span>' + esc(itemName(l.item_code)) + ' — ' + money(l.unit_price != null ? l.unit_price : l.price) + '</span>' +
          '<span>متبقي للإرجاع <b>' + (Number(l.qty) || 0) + '</b> <input class="fld-input" data-ret="' + i + '" type="number" min="0" max="' + (Number(l.qty) || 0) + '" value="0" style="width:80px;height:32px;font-size:12px;" /></span></div>';
      }).join('') +
      '<label class="fld-label">سبب الإرجاع</label><input class="fld-input" id="posRetWhy" placeholder="سبب الإرجاع (مطلوب)" />' +
      '<button type="button" class="btn-main btn-green" id="posRetGo" style="width:100%;margin-top:8px;">تأكيد المرتجع وإرجاع الرصيد</button>';
    $('posRetGo').addEventListener('click', function () { submit(inv); });
  }

  function submit(inv) {
    if (window.POSPerms2 && !POSPerms2.require('returns_create')) return;
    var why = ($('posRetWhy').value || '').trim();
    if (!why) { toast('اكتب سبب الإرجاع', false); return; }
    var picked = [];
    [].slice.call(document.querySelectorAll('[data-ret]')).forEach(function (inp) {
      var i = Number(inp.getAttribute('data-ret'));
      var q = Math.min(Number(inp.value) || 0, Number((inv.lines[i] || {}).qty) || 0);
      if (q > 0) picked.push({ line: inv.lines[i], qty: q });
    });
    if (!picked.length) { toast('حدد كمية للإرجاع', false); return; }
    var total = picked.reduce(function (a, p) {
      var price = Number(p.line.unit_price != null ? p.line.unit_price : p.line.price) || 0;
      return a + price * p.qty;
    }, 0);
    var retNo = 'R-' + Date.now().toString(36).slice(-6).toUpperCase();
    var db = Store.read();
    // إرجاع الرصيد
    var stock = (db.stock || []).slice();
    picked.forEach(function (p) {
      var code = p.line.item_code, branch = Number(inv.branch_id) || 1;
      var row = stock.filter(function (s) { return String(s.item_code) === String(code) && Number(s.branch_id) === branch; })
        .sort(function (a, b) { return String(a.expiry_date || '').localeCompare(String(b.expiry_date || '')); })[0];
      if (row) row.qty = +(Number(row.qty || 0) + p.qty).toFixed(4);
      else stock.push({ item_code: code, branch_id: branch, batch_no: 'RET', qty: p.qty, reserved: 0, expiry_date: '' });
    });
    db.stock = stock;
    db.returns = db.returns || [];
    db.returns.unshift({
      return_no: retNo, invoice_no: inv.invoice_no, branch_id: Number(inv.branch_id) || 1,
      lines: picked.map(function (p) { return { item_code: p.line.item_code, qty: p.qty, price: Number(p.line.unit_price != null ? p.line.unit_price : p.line.price) || 0 }; }),
      total: +total.toFixed(2), reason: why, created_at: new Date().toISOString().slice(0, 16).replace('T', ' '),
      created_by: (window.POSUser && POSUser.activeId()) || ''
    });
    db.notifications = db.notifications || [];
    db.notifications.unshift({
      id: 'N-RET-' + Date.now(), title: 'مرتجع ' + retNo + ' على فاتورة ' + inv.invoice_no + ' (' + money(total) + ' ج.م)',
      reason: why, branch_id: Number(inv.branch_id) || 1, user_id: (window.POSUser && POSUser.activeId()) || '',
      created_at: new Date().toISOString().slice(0, 16).replace('T', ' '), type: 'return'
    });
    db.notifications = db.notifications.slice(0, 60);
    Store.write(db);
    if (Store.db) {
      try {
        Store.db.collection('returns').doc(retNo).set({
          return_no: retNo, invoice_no: inv.invoice_no, branch_id: Number(inv.branch_id) || 1,
          lines: picked.map(function (p) { return { item_code: p.line.item_code, qty: p.qty }; }),
          total: +total.toFixed(2), reason: why, created_at: new Date().toISOString()
        }).catch(function () {});
      } catch (e) {}
    }
    toast('تم تسجيل المرتجع ' + retNo + ' وإرجاع الرصيد');
    current = null;
    $('posReturnBody').innerHTML = '<div style="font-size:11.5px;font-weight:800;color:#0B7A3B;">تم تسجيل المرتجع ' + retNo + ' (' + money(total) + ' ج.م) وإرجاع الرصيد.</div>';
  }

  function build() {
    var host = document.getElementById('scr-reports');
    if (!host || document.getElementById(CARD)) return;
    var card = document.createElement('div');
    card.className = 'card'; card.id = CARD;
    card.innerHTML = '<div class="card-title"><span>المرتجعات</span></div>' +
      '<div style="font-size:11px;font-weight:700;color:#555;margin-bottom:6px;">اكتب رقم الفاتورة (أو جزء منه) واضغط «جيب الفاتورة»، حدد الكميات المرتجعة والسبب.</div>' +
      '<div style="display:flex;gap:8px;"><input class="fld-input" id="posRetNo" placeholder="رقم الفاتورة (F-...)" style="flex:1;" />' +
      '<button type="button" class="btn-main btn-outline" id="posRetFind">جيب الفاتورة</button></div>' +
      '<div id="posReturnBody" style="margin-top:8px;"></div>';
    host.appendChild(card);
    $('posRetFind').addEventListener('click', function () {
      var inv = findInvoice($('posRetNo').value);
      current = inv;
      renderInvoice(inv);
    });
  }

  window.POSReturns = { build: build, findInvoice: findInvoice };
  setInterval(build, 900);
  if (document.readyState !== 'loading') build(); else document.addEventListener('DOMContentLoaded', build);
})();
