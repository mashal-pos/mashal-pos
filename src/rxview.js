/* =====================================================================
   عرض صورة الوصفة في تفاصيل الطلب (المدير) — مقيّد بالصلاحية
   الوصفة بقت في مجموعة مستقلة: prescriptions/rx-<order_no>
   ===================================================================== */
(function () {
  'use strict';
  var BOX = 'posRxCard';

  function orders() {
    try { var d = window.Store && Store.read ? Store.read() : null; return (d && d.orders) || []; } catch (e) { return []; }
  }
  function currentNo() {
    var el = document.querySelector('#orderDetailBox .card-title span');
    if (!el) return 0;
    var m = /(\d+)/.exec(el.textContent || '');
    return m ? Number(m[1]) : 0;
  }
  function hasRx(no) {
    var o = orders().filter(function (x) { return Number(x.order_no) === Number(no); })[0];
    return !!(o && o.has_rx);
  }
  function modal(html) {
    var old = document.getElementById('posRxModal');
    if (old) old.remove();
    var m = document.createElement('div');
    m.id = 'posRxModal';
    m.style.cssText = 'position:fixed;inset:0;background:rgba(4,10,22,.78);z-index:99999;display:flex;align-items:center;justify-content:center;padding:16px;';
    m.addEventListener('click', function (e) { if (e.target === m) m.remove(); });
    var c = document.createElement('div');
    c.style.cssText = 'background:#fff;border-radius:14px;padding:12px;max-width:92vw;max-height:88vh;overflow:auto;';
    c.innerHTML = html;
    m.appendChild(c);
    document.body.appendChild(m);
    return m;
  }

  function open(no) {
    if (window.POSPerms && !POSPerms.can('rx_view')) {
      if (window.POSUser && POSUser.logBlocked) POSUser.logBlocked('عرض صورة الوصفة', 'طلب #' + no);
      else alert('مش مسموح لك بعرض صورة الوصفة.');
      return;
    }
    var loading = modal('<div style="font-size:13px;font-weight:800;">بجيب الوصفة…</div>');
    try {
      window.Store.db.collection('prescriptions').doc('rx-' + no).get().then(function (snap) {
        loading.remove();
        if (!snap.exists || !snap.data().image) { modal('<div style="font-size:13px;font-weight:800;">مفيش صورة وصفة محفوظة للطلب #' + no + '.</div>'); return; }
        var d = snap.data();
        modal('<div style="font-size:13px;font-weight:800;margin-bottom:8px;">وصفة الطلب #' + no + (d.note ? ' — ' + d.note : '') + '</div>' +
          '<img src="' + d.image + '" style="max-width:80vw;max-height:70vh;border-radius:10px;border:1px solid #ddd;" />' +
          '<div style="margin-top:8px;"><button type="button" class="btn-main btn-outline" onclick="document.getElementById(\'posRxModal\').remove()">إغلاق</button></div>');
      }).catch(function (e) {
        loading.remove();
        modal('<div style="font-size:13px;font-weight:800;color:#B42318;">تعذر جلب الوصفة: ' + ((e && e.code) || 'خطأ') + '</div>');
      });
    } catch (e) {
      loading.remove();
      modal('<div style="font-size:13px;font-weight:800;color:#B42318;">تعذر جلب الوصفة.</div>');
    }
  }

  function ensure() {
    var box = document.getElementById('orderDetailBox');
    if (!box) return;
    var no = currentNo();
    if (!no || !hasRx(no)) {
      var old = document.getElementById(BOX);
      if (old) old.remove();
      return;
    }
    if (document.getElementById(BOX)) return;
    var card = document.createElement('div');
    card.className = 'card';
    card.id = BOX;
    card.innerHTML = '<div class="card-title"><span>صورة الوصفة</span></div>' +
      '<div style="font-size:11.5px;font-weight:700;color:#555;margin-bottom:6px;">الوصفة متاحة للمدير والصيدلي فقط.</div>';
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn-main btn-navy';
    b.style.cssText = 'width:100%;';
    b.id = 'posRxOpen';
    b.textContent = '📄 عرض صورة الوصفة';
    b.addEventListener('click', function () { open(no); });
    card.appendChild(b);
    box.appendChild(card);
  }

  window.POSRx = { open: open, ensure: ensure };
  setInterval(ensure, 900);
})();
