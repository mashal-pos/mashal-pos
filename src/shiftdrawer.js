/* =====================================================================
   تسليم الدرج وإغلاق الوردية — شاشة الوردية (المدير)
   المتوقع = نقدية افتتاحية + مبيعات نقدية − مرتجعات نقدية (خلال الوردية)
   ===================================================================== */
(function () {
  'use strict';
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return (Number(n) || 0).toFixed(2); }
  function num(n) { return Number(n) || 0; }
  function db() { try { return Store.read() || {}; } catch (e) { return {}; } }
  function toast(msg, ok) {
    if (window.POSBridge && POSBridge.toast) return POSBridge.toast(msg);
    var t = document.createElement('div');
    t.textContent = msg;
    t.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:' + (ok === false ? '#B42318' : '#091326') +
      ';color:#fff;padding:10px 18px;border-radius:10px;font-size:13px;font-weight:800;z-index:99999;';
    document.body.appendChild(t); setTimeout(function () { t.remove(); }, 3200);
  }
  function branchNow() {
    var b = (window.POSBridge && POSBridge.branch) ? POSBridge.branch() : null;
    if (b) return b;
    try { var m = document.querySelector('.seg-btn.active[data-shift-branch]'); if (m) return Number(m.getAttribute('data-shift-branch')); } catch (e) {}
    return 1;
  }
  function openShift() {
    var d = db(), b = branchNow();
    return (d.shifts || []).filter(function (s) { return Number(s.branch_id) === Number(b) && !s.closed_at; })[0] || null;
  }
  function cashSales(shift) {
    var d = db(), start = String((shift && shift.opened_at) || '').slice(0, 16), cash = 0, rets = 0, count = 0;
    (d.invoices || []).forEach(function (inv) {
      if (String(inv.branch_id) !== String(shift.branch_id)) return;
      var at = String(inv.created_at || '').slice(0, 16);
      if (start && at < start) return;
      if (String(inv.payment_method || 'cash').toLowerCase().indexOf('cash') < 0 && String(inv.payment_method || '') !== 'نقدي') return;
      cash += num(inv.total); count++;
    });
    (d.returns || []).forEach(function (r) {
      if (String(r.branch_id) !== String(shift.branch_id)) return;
      var at = String(r.created_at || '').slice(0, 16);
      if (start && at < start) return;
      rets += num(r.total || r.refund_total || 0);
    });
    return { cash: cash, returns: rets, count: count };
  }
  function expected(shift) {
    var s = cashSales(shift);
    return num(shift.opening_cash) + s.cash - s.returns;
  }
  var lastState = null;
  function afterRender() { setTimeout(wireOpen, 0); }
  function render(force) {
    var box = $('posShiftBody'); if (!box) return;
    var d = db(), shift = openShift(), html = '';
    /* إعادة الرسم بس لما حالة الوردية تتغير (عشان ما نمسحش اللي المستخدم بيكتبه) */
    var st = shift ? ('open:' + shift.shift_id + ':' + (shift.closed_at || '')) : 'none';
    if (!force && st === lastState) return;
    lastState = st;
    if (!shift) {
      html += '<div class="row-meta">مفيش وردية مفتوحة للفرع ده. اكتب النقدية الافتتاحية وافتح وردية.</div>' +
        '<div class="fld-label" style="margin-top:6px;">النقدية الافتتاحية (ج.م)</div>' +
        '<input class="fld-input" id="posShiftOpenCash" type="number" step="any" value="0" />' +
        '<div class="row-meta" id="posShiftOpenErr" style="color:#B42318;font-weight:800;min-height:16px;"></div>' +
        '<button type="button" class="btn-main btn-green" id="posShiftOpen" style="margin-top:4px;">فتح وردية للفرع ده</button>';
    } else {
      var s = cashSales(shift), exp = expected(shift);
      html += '<div class="perm-row" style="font-weight:800;">وردية ' + esc(shift.shift_id) + ' — فتح ' + esc(shift.opened_at) +
        ' — كاشير ' + esc(shift.user_id || '—') + '</div>' +
        '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:6px 12px;margin:8px 0;">' +
        [['نقدية افتتاحية', money(shift.opening_cash)], ['مبيعات نقدية', money(s.cash) + ' (' + s.count + ' فاتورة)'],
         ['مرتجعات نقدية', money(s.returns)], ['المتوقع في الدرج', money(exp)]].map(function (p) {
          return '<div><div class="k-lbl">' + esc(p[0]) + '</div><div class="k-val">' + esc(p[1]) + '</div></div>';
        }).join('') + '</div>' +
        '<div class="fld-label">النقدية المعدودة فعليًا</div><input class="fld-input" id="posShiftCounted" type="number" step="any" placeholder="0.00" />' +
        '<div class="fld-label" style="margin-top:6px;">تسليم لـ (الوردية الجاية)</div><select class="fld-input" id="posShiftTo">' +
        '<option value="">— من غير تسليم —</option>' +
        (d.staff || d.users || []).map(function (u) { return '<option value="' + esc(u.user_id) + '">' + esc(u.name || u.user_id) + ' — ' + esc(u.role || '') + '</option>'; }).join('') +
        '</select>' +
        '<div class="fld-label" style="margin-top:6px;">ملاحظة التسليم</div><input class="fld-input" id="posShiftNote" placeholder="مثال: تسليم درج لوردية مسائية" />' +
        '<div class="perm-row" id="posShiftDiff" style="font-weight:900;margin-top:8px;">الفرق: —</div>' +
        '<button type="button" class="btn-main btn-green" id="posShiftClose" style="margin-top:8px;">إغلاق الوردية وتسليم الدرج</button>';
    }
    var hist = (d.shifts || []).filter(function (x) { return x.closed_at; }).sort(function (a, b) { return String(b.closed_at).localeCompare(String(a.closed_at)); }).slice(0, 8);
    if (hist.length) {
      html += '<div class="card-title" style="margin:12px 0 4px;">آخر الورديات المقفولة</div>' +
        '<table style="width:100%;font-size:11.5px;"><thead><tr><th align="right">الوردية</th><th align="right">الفرع</th><th align="right">فتح</th><th align="right">قفل</th><th align="right">متوقع</th><th align="right">معدود</th><th align="right">الفرق</th></tr></thead><tbody>' +
        hist.map(function (s) {
          var diff = num(s.difference);
          return '<tr><td>' + esc(s.shift_id) + '</td><td>' + esc(s.branch_id) + '</td><td>' + esc(s.opened_at || '') + '</td><td>' + esc(s.closed_at || '') +
            '</td><td>' + money(s.expected_cash) + '</td><td>' + money(s.counted_cash) + '</td><td style="font-weight:800;color:' + (diff === 0 ? '#0B7A3B' : '#B42318') + ';">' + money(diff) + '</td></tr>';
        }).join('') + '</tbody></table>';
    }
    box.innerHTML = html;
    afterRender();
    var cnt = $('posShiftCounted');
    if (cnt) {
      cnt.addEventListener('input', function () {
        var exp = expected(shift), diff = num(cnt.value) - exp;
        var el = $('posShiftDiff');
        el.textContent = 'الفرق: ' + money(diff) + (diff === 0 ? ' (مطابق)' : (diff > 0 ? ' (زيادة)' : ' (عجز)'));
        el.style.color = diff === 0 ? '#0B7A3B' : '#B42318';
      });
    }
    if ($('posShiftClose')) $('posShiftClose').addEventListener('click', function () { closeShift(shift); });
  }
  function closeShift(shift) {
    if (window.POSPerms2 && !POSPerms2.require('shift_close')) return;
    var counted = num(($('posShiftCounted') || {}).value);
    var to = ($('posShiftTo') || {}).value || '';
    var note = (($('posShiftNote') || {}).value || '').trim();
    if (!(counted >= 0) || ($('posShiftCounted') || {}).value === '') return toast('اكتب النقدية المعدودة', false);
    if (!confirm('إغلاق الوردية ' + shift.shift_id + ' بالمعدود ' + money(counted) + '؟')) return;
    var d = db(), exp = expected(shift), now = new Date().toISOString().slice(0, 16).replace('T', ' ');
    (d.shifts || []).forEach(function (s) {
      if (String(s.shift_id) === String(shift.shift_id)) {
        s.closed_at = now; s.counted_cash = counted; s.expected_cash = exp; s.difference = counted - exp;
        s.handover_to = to; s.handover_note = note; s.closed_by = (window.POSPerms && POSPerms.activeId && POSPerms.activeId()) || '';
      }
    });
    var next = to ? {
      shift_id: 'SH-' + (100 + (d.shifts || []).length + 1), branch_id: shift.branch_id, user_id: to,
      opened_at: now, opening_cash: counted, expected_cash: counted, counted_cash: 0, difference: 0, handover_from: shift.shift_id
    } : null;
    if (next) d.shifts.push(next);
    var closePayload = {
      closed_at: now, counted_cash: counted, expected_cash: exp, difference: counted - exp, handover_to: to, handover_note: note
    };
    var doClose = (window.__DATA_MODE__ === 'api' && Store.op)
      ? Store.op('shifts.write', { shift: { mode: 'close', shift_id: shift.shift_id, counted_cash: counted, expected_cash: exp, note: note } })
      : Store.write(d).then(function () {
          return Store.db.collection('shifts').doc(shift.shift_id).set(closePayload, { merge: true });
        });
    doClose.then(function () {
      if (next) return Store.db.collection('shifts').doc(next.shift_id).set(next);
    }).then(function () {
      var dd = db();
      dd.notifications = dd.notifications || [];
      dd.notifications.unshift({
        id: 'N-SH-' + Date.now(), title: 'إغلاق وردية ' + shift.shift_id + ' — فرق ' + money(counted - exp),
        reason: (note || 'تسليم درج') + (to ? (' إلى ' + to) : ''), branch_id: shift.branch_id,
        user_id: (window.POSPerms && POSPerms.activeId && POSPerms.activeId()) || '', created_at: now, type: 'shift'
      });
      dd.notifications = dd.notifications.slice(0, 60);
      Store.write(dd);
      toast('اتقفلت الوردية — الفرق ' + money(counted - exp) + (next ? ' — وفتحت ' + next.shift_id : ''));
      render();
    }).catch(function (e) { toast('تعذر الإغلاق: ' + ((e && e.code) || 'خطأ'), false); });
  }
  function wireOpen() {
    var btn = $('posShiftOpen');
    if (!btn || btn.__wired) return;
    btn.__wired = true;
    btn.onclick = function () {
      var b = branchNow();
      var cash = Number(($('posShiftOpenCash') || {}).value) || 0;
      if (cash < 0) { var e0 = $('posShiftOpenErr'); if (e0) e0.textContent = 'النقدية الافتتاحية مش ممكن تكون بالسالب'; return; }
      btn.disabled = true; btn.textContent = 'جارٍ الفتح…';
      var id = 'SH-' + b + '-' + Date.now().toString(36).toUpperCase();
      Store.op('shifts.write', { shift: { mode: 'open', shift_id: id, branch_id: b, opening_cash: cash } })
        .then(function (r) { return Store.reload().then(function () { return r; }); })
        .then(function (r) {
          toast('تم فتح وردية ' + ((r && r.shift_id) || id) + ' — نقدية افتتاحية ' + money(cash) + ' ج.م');
          lastState = null; render(true);
        })
        .catch(function (e) {
          btn.disabled = false; btn.textContent = 'فتح وردية للفرع ده';
          var box = $('posShiftOpenErr'); if (box) box.textContent = 'تعذر فتح الوردية: ' + ((e && e.message) || e);
        });
    };
  }

  function mount() {
    var scr = $('scr-shifts'); if (!scr || $('posShiftCard')) return;
    var card = document.createElement('div');
    card.className = 'card'; card.id = 'posShiftCard';
    card.innerHTML = '<div class="card-title">تسليم الدرج</div>' +
      '<div class="row-meta" style="margin-bottom:6px;">المتوقع = افتتاحية + مبيعات نقدية − مرتجعات نقدية. الفرق بيتسجل في الوردية والإشعارات.</div>' +
      '<div id="posShiftBody"></div>';
    scr.appendChild(card);
    render();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  /* البيانات بتيجي من السيرفر بعد أول رسم — لازم الشاشة تتحدث (كانت بتفضل «مفيش وردية») */
  try { if (window.Store && Store.subscribe) Store.subscribe(function () { if ($('posShiftBody')) render(true); }); } catch (e) {}
  try { if (window.Store && Store.ready && Store.ready.then) Store.ready.then(function () { if ($('posShiftBody')) render(true); }); } catch (e) {}
  setTimeout(mount, 800); setTimeout(mount, 2500);
  window.POSShift = { mount: mount, render: render, expected: expected, close: closeShift };
})();
