/* =====================================================================
   إدخال طلب / وصفة يدويًا — للمدير والصيدلي
   بديل تطبيق العملاء: نفس الحقول والحالات والبيانات.
   إضافة فقط بكلاسات محمد — مفيش تعديل على التصميم.
   ===================================================================== */
(function () {
  'use strict';
  var MODAL = 'posManualOrder';
  var kind = 'order';
  var lines = [];
  var rxData = '';

  function $(id) { return document.getElementById(id); }
  function db() { try { return (window.Store && Store.read()) || {}; } catch (e) { return {}; } }
  function items() { return (db().items || []).filter(function (i) { return !i.hidden; }); }
  function money(n) { return (Number(n) || 0).toFixed(2); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function nextOrderNo() {
    /* وضع API: الرقم من meta + أكبر طلب موجود، والسيرفر بيقدّم العدّاد بنفسه */
    if (window.__DATA_MODE__ === 'api') {
      var d = db() || {};
      var floor = (d.orders || []).reduce(function (m, o) { return Math.max(m, Number(o.order_no) || 0); }, 1046) + 1;
      var seq = Math.max(floor, Number(((d.meta || {}).next_order_seq) || 0));
      return Promise.resolve(seq);
    }
    var metaRef = Store.db.collection('meta').doc('app');
    var floor = (db().orders || []).reduce(function (m, o) { return Math.max(m, Number(o.order_no) || 0); }, 1046) + 1;
    return Store.db.runTransaction(function (tx) {
      return tx.get(metaRef).then(function (snap) {
        var stored = Number((snap.exists && snap.data().next_order_seq) || 0);
        var seq = Math.max(floor, stored);
        tx.set(metaRef, { next_order_seq: seq + 1 }, { merge: true });
        return seq;
      });
    });
  }

  function toast(msg, ok) {
    var t = document.createElement('div');
    t.textContent = msg;
    t.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:' + (ok === false ? '#B42318' : '#091326') +
      ';color:#fff;padding:10px 18px;border-radius:10px;font-size:13px;font-weight:800;z-index:99999;';
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 3200);
  }

  function close() { var m = $(MODAL); if (m) m.remove(); }

  function renderLines() {
    var box = $('moLines'); if (!box) return;
    if (!lines.length) { box.innerHTML = '<div style="font-size:11.5px;color:#777;font-weight:700;">مفيش أصناف لسه.</div>'; return; }
    box.innerHTML = lines.map(function (l, i) {
      return '<div class="perm-row"><span>' + esc(l.name) + '</span>' +
        '<span>' + money(l.price) + ' × ' + l.qty + ' = ' + money(l.price * l.qty) +
        ' <button type="button" data-rm="' + i + '" style="border:0;background:none;color:#B42318;font-weight:800;cursor:pointer;">✕</button></span></div>';
    }).join('') + '<div class="perm-row"><span style="font-weight:800;">الإجمالي</span><span style="font-weight:800;">' +
      money(lines.reduce(function (a, l) { return a + l.price * l.qty; }, 0)) + ' ج.م</span></div>';
    [].slice.call(box.querySelectorAll('[data-rm]')).forEach(function (b) {
      b.addEventListener('click', function () { lines.splice(Number(b.getAttribute('data-rm')), 1); renderLines(); });
    });
  }

  function open(k) {
    kind = k; lines = []; rxData = '';
    close();
    var list = items();
    var m = document.createElement('div');
    m.id = MODAL;
    m.style.cssText = 'position:fixed;inset:0;background:rgba(4,10,22,.72);z-index:99998;display:flex;align-items:center;justify-content:center;padding:16px;';
    var card = document.createElement('div');
    card.className = 'card';
    card.style.cssText = 'width:100%;max-width:520px;max-height:88vh;overflow:auto;background:#fff;border-radius:14px;padding:14px;';
    card.innerHTML =
      '<div class="card-title"><span>' + (k === 'rx' ? 'وصفة جديدة' : 'طلب جديد') + '</span></div>' +
      '<label class="fld-label">اسم العميل</label><input class="fld-input" id="moName" placeholder="اسم العميل" />' +
      '<label class="fld-label">الموبايل</label><input class="fld-input" id="moPhone" placeholder="01xxxxxxxxx" />' +
      (k === 'order' ? '<label class="fld-label">العنوان (لو توصيل)</label><input class="fld-input" id="moAddr" placeholder="العنوان" />' : '') +
      '<label class="fld-label">الفرع</label><select class="fld-input" id="moBranch"><option value="1">الفرع الأول</option><option value="2">الفرع الثاني</option></select>' +
      (k === 'order'
        ? '<label class="fld-label">أضف صنف</label><select class="fld-input" id="moItem">' +
          list.map(function (i) { return '<option value="' + esc(i.item_code) + '">' + esc(i.name_ar || i.item_code) + ' — ' + money(i.sell_price) + '</option>'; }).join('') +
          '</select>' +
          '<div style="display:flex;gap:8px;align-items:center;margin-top:6px;"><input class="fld-input" id="moQty" type="number" min="1" value="1" style="width:90px;" />' +
          '<button type="button" class="btn-main btn-outline" id="moAdd" style="flex:1;">أضف للطلب</button></div>' +
          '<div id="moLines" style="margin-top:8px;"></div>'
        : ((window.__DATA_MODE__ === 'api')
            ? '<label class="fld-label">ملاحظة</label><input class="fld-input" id="moRxNote" placeholder="ملاحظة للصيدلي (اختياري)" />'
            : '<label class="fld-label">صورة الوصفة</label><input type="file" accept="image/*" id="moRxFile" class="fld-input" />' +
              '<div id="moRxPrev" style="margin-top:8px;"></div>' +
              '<label class="fld-label">ملاحظة</label><input class="fld-input" id="moRxNote" placeholder="ملاحظة للصيدلي (اختياري)" />')) +
      '<div id="moErr" style="color:#B42318;font-size:12px;font-weight:800;margin-top:8px;min-height:16px;"></div>' +
      '<div style="display:flex;gap:8px;margin-top:10px;">' +
      '<button type="button" class="btn-main btn-green" id="moSave" style="flex:1;">حفظ ' + (k === 'rx' ? 'الوصفة' : 'الطلب') + '</button>' +
      '<button type="button" class="btn-main btn-outline" id="moCancel" style="flex:1;">إلغاء</button></div>';
    m.appendChild(card);
    m.addEventListener('click', function (e) { if (e.target === m) close(); });
    document.body.appendChild(m);

    $('moCancel').addEventListener('click', close);
    if (k === 'order') {
      $('moAdd').addEventListener('click', function () {
        var code = $('moItem').value;
        var it = items().filter(function (i) { return String(i.item_code) === String(code); })[0];
        var q = Math.max(1, Number($('moQty').value) || 1);
        if (!it) return;
        lines.push({ item_code: it.item_code, name: it.name_ar || it.item_code, price: Number(it.sell_price) || 0, qty: q });
        renderLines();
      });
      renderLines();
    } else {
      var rxFileEl = $('moRxFile');
      if (rxFileEl) rxFileEl.addEventListener('change', function () {
        var f = this.files && this.files[0]; if (!f) return;
        var fr = new FileReader();
        fr.onload = function () {
          rxData = String(fr.result || '');
          $('moRxPrev').innerHTML = '<img src="' + rxData + '" style="width:100%;max-height:200px;object-fit:contain;border:1px solid #ddd;border-radius:10px;" />';
        };
        fr.readAsDataURL(f);
      });
    }
    $('moSave').addEventListener('click', save);
  }

  function save() {
    var name = ($('moName').value || '').trim();
    var phone = ($('moPhone').value || '').trim();
    var branch = Number($('moBranch').value || 1);
    var addr = $('moAddr') ? ($('moAddr').value || '').trim() : '—';
    var err = $('moErr');
    if (!name) { err.textContent = 'اكتب اسم العميل'; return; }
    if (kind === 'order' && !lines.length) { err.textContent = 'ضيف صنف واحد على الأقل'; return; }
    var total = lines.reduce(function (a, l) { return a + l.price * l.qty; }, 0);
    $('moSave').disabled = true;
    err.textContent = 'بيسجّل…';
    nextOrderNo().then(function (no) {
      var now = new Date().toISOString();
      var order = {
        order_no: Number(no), customer_name: name, phone: phone, address: addr,
        branch_id: branch, mode: kind === 'rx' ? 'rx' : 'pickup',
        lines: lines.map(function (l) { return { item_code: l.item_code, price: l.price, qty: l.qty }; }),
        total: kind === 'rx' ? 0 : Number(total.toFixed(2)),
        status: 1, stock_state: 'pending', customer_uid: null,
        has_rx: kind === 'rx', rx_note: kind === 'rx' ? (($('moRxNote') || {}).value || '').trim() : '',
        source: 'manual', created_by: (window.POSUser && POSUser.activeId()) || '',
        created_at: now, updated_at: now, cancel_reason: ''
      };
      /* وضع API: الطلب والوصفة في نداء واحد — الوركر بيحفظ الوصفة مع الطلب */
      if (window.__DATA_MODE__ === 'api' && window.Store && Store.op) {
        var payload = { order: order };
        /* محمد ألغى صور الوصفات: الوصفة بتتسجل كطلب عادي بالملاحظة بس */
        if (kind === 'rx' && order.rx_note) {
          payload.rx = { note: order.rx_note, image: '', customer_uid: '', source: 'manual' };
        }
        return Promise.resolve(Store.op('orders.write', payload)).then(function (r) {
          if (r && r.ok === false) throw new Error(r.error || 'مرفوض');
          return Store.op('notifications.write', {
            notification: {
              title: (kind === 'rx' ? 'وصفة جديدة #' : 'طلب جديد #') + no,
              reason: 'تسجيل يدوي — ' + name,
              type: kind === 'rx' ? 'rx' : 'order', branch_id: branch
            }
          }).catch(function () {});
        }).then(function () {
          return (Store.reload ? Promise.resolve(Store.reload()) : Promise.resolve());
        });
      }

      var chain = Promise.resolve();
      if (kind === 'rx') {
        chain = Store.db.collection('prescriptions').doc('rx-' + no).set({
          order_no: Number(no), branch_id: branch, note: order.rx_note,
          customer_uid: null, image: rxData, created_at: now, source: 'manual'
        });
      }
      return chain.then(function () { return Store.db.collection('orders').doc('o-' + no).set(order); })
        .then(function () {
          return Store.db.collection('notifications').doc('n-' + no + '-m').set({
            id: 'n-' + no + '-m', type: kind === 'rx' ? 'rx' : 'order', order_no: Number(no), branch_id: branch,
            title: (kind === 'rx' ? 'وصفة جديدة #' : 'طلب جديد #') + no,
            body: 'تسجيل يدوي من ' + (kind === 'rx' ? 'الصيدلي/المدير' : 'المدير') + ' — ' + name,
            created_at: now, read: false
          }).catch(function () {});
        });
    }).then(function (res) {
      toast('تم تسجيل ' + (kind === 'rx' ? 'الوصفة' : 'الطلب') + ' بنجاح');
      close();
      setTimeout(function () { try { location.reload(); } catch (e) {} }, 1200);
    }).catch(function (e) {
      $('moSave').disabled = false;
      err.textContent = 'تعذر الحفظ: ' + ((e && e.code) || (e && e.message) || 'خطأ');
    });
  }

  function mkBtn(label, cls, fn) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn-main ' + cls;
    b.style.cssText = 'margin:6px 4px;';
    b.textContent = label;
    b.addEventListener('click', fn);
    return b;
  }

  function ensure() {
    var host = document.getElementById('scr-orders');
    if (host && !document.getElementById('posManualBtns')) {
      var row = document.createElement('div');
      row.id = 'posManualBtns';
      row.style.cssText = 'display:flex;gap:8px;margin:6px 0;';
      var b1 = mkBtn('➕ طلب جديد', 'btn-navy', function () { open('order'); });
      var b2 = mkBtn('📄 وصفة جديدة', 'btn-outline', function () { open('rx'); });
      b1.style.flex = '1'; b2.style.flex = '1';
      row.appendChild(b1); row.appendChild(b2);
      var ol = document.getElementById('ordersList');
      if (ol && ol.parentNode === host) host.insertBefore(row, ol); else host.appendChild(row);
    }
    var ph = document.getElementById('pharmAdd');
    if (ph && !document.getElementById('pharmManualBtns')) {
      var r2 = document.createElement('div');
      r2.id = 'pharmManualBtns';
      r2.style.cssText = 'display:flex;gap:8px;margin:8px 0;';
      r2.appendChild(mkBtn('➕ طلب جديد', 'btn-navy', function () { open('order'); }));
      r2.appendChild(mkBtn('📄 وصفة جديدة', 'btn-outline', function () { open('rx'); }));
      ph.appendChild(r2);
    }
  }

  window.POSManualOrder = { open: open, ensure: ensure };
  setInterval(ensure, 900);
  if (document.readyState !== 'loading') ensure(); else document.addEventListener('DOMContentLoaded', ensure);
})();
