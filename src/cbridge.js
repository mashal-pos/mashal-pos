/* =====================================================================
   جسر الربط الموحّد — واجهة الكاشير
   كل الكتابة والقراءة بتمر من Store (localStorage دلوقتي، Supabase بعدين).
   مفيش أي تعديل على HTML/CSS التصميم.
   ===================================================================== */
(function () {
  'use strict';

  var KEY = 'meshaal_contract_v1';

  var Store = window.Store;
  if (!Store) throw new Error('Store layer missing');
  Store.onError = notify;

  /* ---------- تمرير قراءة/كتابة الكاشير على الـ Store ---------- */
  var _hisReadDB = readDB;
  var _hisSaveDB = saveDB;
  readDB = function () {
    var d = Store.read();
    if (d && Array.isArray(d.invoices)) return d;
    return _hisReadDB();
  };

  /* ---------- وضع API: ممنوع نبعث لقطة محلية للسيرفر ----------
     بناخد صورة (ids) قبل أي تعديل، وبعد الحفظ بنبعت السجلات الجديدة بس
     عن طريق op، وبعدها reload من السيرفر. ده بيمنع إن فاتورة قديمة
     من الملف المحلي ترجع تكتب فوق شغل حقيقي على السيرفر. */
  var __snap = null;
  function snapOf(d) {
    var s = { invoices: {}, orders: {}, notifications: {}, shifts: {}, returns: {} };
    ['invoices', 'orders', 'notifications', 'shifts', 'returns'].forEach(function (c) {
      (d[c] || []).forEach(function (o) {
        if (!o) return;
        var id = (c === 'invoices') ? o.invoice_no : (c === 'orders' ? o.order_no : (c === 'shifts' ? o.shift_id : o.id));
        if (id == null) return;
        s[c][String(id)] = JSON.parse(JSON.stringify(o));
      });
    });
    return s;
  }
  function isApi() { return window.__DATA_MODE__ === 'api' && typeof Store.op === 'function'; }

  saveDB = function (db) {
    if (!isApi()) { Store.write(db); return; }
    var snap = __snap || { invoices: {}, orders: {}, notifications: {}, shifts: {}, returns: {} };
    var jobs = [];
    (db.invoices || []).forEach(function (inv) {
      if (!inv || inv.invoice_no == null) return;
      if (!snap.invoices[String(inv.invoice_no)]) jobs.push(['invoices.write', { invoice: inv }]);
    });
    (db.orders || []).forEach(function (o) {
      if (!o || o.order_no == null) return;
      if (!snap.orders[String(o.order_no)]) jobs.push(['orders.write', { order: o }]);
    });
    (db.notifications || []).forEach(function (n) {
      if (!n || n.id == null) return;
      if (!snap.notifications[String(n.id)]) jobs.push(['notifications.write', { notification: n }]);
    });
    (db.shifts || []).forEach(function (sh) {
      if (!sh || sh.shift_id == null) return;
      var before = snap.shifts[String(sh.shift_id)];
      if (!before || JSON.stringify(before) !== JSON.stringify(sh)) jobs.push(['shifts.write', { shift: sh }]);
    });
    /* المخزون مش بنبعته من الكاشير: السيرفر بيخصمه مع الفاتورة نفسها */
    if (!jobs.length) return Promise.resolve({ ok: true, ops: 0 });
    return Promise.all(jobs.map(function (j) {
      return Promise.resolve(Store.op(j[0], j[1])).catch(function (e) { notify('تعذر حفظ ' + j[0] + ': ' + (e && e.message ? e.message : e)); });
    })).then(function () {
      if (Store.offline) { __snap = null; return null; }
      return (Store.reload ? Promise.resolve(Store.reload()) : Promise.resolve()).then(function () { __snap = null; });
    });
  };

  /* ---------- أدوات العقد ---------- */
  function blankDB() {
    var d = _hisReadDB();
    if (!Array.isArray(d.items)) d.items = [];
    if (!Array.isArray(d.stock)) d.stock = [];
    if (!Array.isArray(d.orders)) d.orders = [];
    if (!Array.isArray(d.notifications)) d.notifications = [];
    if (!Array.isArray(d.shifts)) d.shifts = [];
    if (!d.locked) d.locked = { 1: false, 2: false };
    if (!d.next_inv_seq) d.next_inv_seq = 1001;
    return d;
  }
  function getDB() {
    var d = Store.read() || blankDB();
    __snap = snapOf(d);
    return d;
  }
  function freeQty(db, code, branch) {
    var rows = (db.stock || []).filter(function (s) { return s.item_code === code && Number(s.branch_id) === Number(branch); });
    var t = 0;
    rows.forEach(function (s) { t += Math.max(0, Number(s.qty || 0) - Number(s.reserved || 0)); });
    return t;
  }
  function firstExpiry(db, code, branch) {
    var rows = (db.stock || []).filter(function (s) {
      return s.item_code === code && Number(s.branch_id) === Number(branch) && Number(s.qty || 0) > 0;
    }).sort(function (a, b) { return String(a.expiry_date || '').localeCompare(String(b.expiry_date || '')); });
    return rows.length ? (rows[0].expiry_date || '') : '';
  }
  function fefoRows(db, code, branch) {
    return (db.stock || []).filter(function (s) {
      return s.item_code === code && Number(s.branch_id) === Number(branch) && (Number(s.qty || 0) - Number(s.reserved || 0)) > 0;
    }).sort(function (a, b) { return String(a.expiry_date || '').localeCompare(String(b.expiry_date || '')); });
  }
  function allocateFEFO(db, code, branch, qty) {
    var rows = fefoRows(db, code, branch);
    var left = Number(qty), alloc = [];
    for (var i = 0; i < rows.length && left > 0; i++) {
      var r = rows[i];
      var free = Number(r.qty || 0) - Number(r.reserved || 0);
      var take = Math.min(free, left);
      if (take > 0) { alloc.push({ item_code: code, batch_no: r.batch_no || '', qty: take }); left = +(left - take).toFixed(4); }
    }
    return { alloc: alloc, missing: left };
  }
  function applyAlloc(db, alloc, mode) {
    alloc.forEach(function (a) {
      var row = (db.stock || []).find(function (s) {
        return s.item_code === a.item_code && Number(s.branch_id) === Number(state.branch) && String(s.batch_no || '') === String(a.batch_no || '');
      });
      if (!row) return;
      if (mode === 'deduct') { row.qty = +(Number(row.qty || 0) - a.qty).toFixed(4); }
      else if (mode === 'reserve') { row.reserved = +(Number(row.reserved || 0) + a.qty).toFixed(4); }
    });
  }

  /* ---------- مصدر واحد للأصناف: db.items ---------- */
  var MGR_PREFIX = 'm:';
  function syncCatalog() {
    var db = Store.read();
    if (!db || !Array.isArray(db.items) || !db.items.length) return false;
    var mapped = db.items.filter(function (it) { return it.hidden !== true; }).map(function (it) {
      var code = String(it.item_code);
      return {
        id: MGR_PREFIX + code,
        code: code,
        barcode: String(it.barcode || ''),
        ar: it.name_ar || code,
        en: it.name_en || '',
        active: it.active_ing || '',
        form: it.form || '',
        pack: it.pack_size || '',
        cat: '',
        strips: Number(it.strips_per_box) || 0,
        stripPrice: Number(it.strip_price) || 0,
        price: Number(it.sell_price) || 0,
        cost: Number(it.cost_price) || 0,
        b1: freeQty(db, code, 1),
        b2: freeQty(db, code, 2),
        reorder: Number(it.min_stock) || 0,
        exp: firstExpiry(db, code, state.branch) || '—',
        rx: it.requires_rx === 'نعم'
      };
    });
    CATALOG.length = 0;
    mapped.forEach(function (m) { CATALOG.push(m); });
    return true;
  }

  initDropdown = function () {
    var dd = document.getElementById('drugDropdown');
    // لو القائمة المعروضة مطابقة للبيانات بالفعل: ما نعيدش بناء العنصر (يمنع أي فرق رسم بكسلي)
    var want = [{ v: '', t: 'قائمة الأدوية (' + CATALOG.length + ')' }];
    CATALOG.forEach(function (d) { want.push({ v: d.id, t: d.ar + ' — ' + Number(d.price).toFixed(2) + ' ج.م' }); });
    var same = dd.options.length === want.length;
    if (same) {
      for (var i = 0; i < want.length; i++) {
        if (dd.options[i].value !== want[i].v || dd.options[i].textContent !== want[i].t) { same = false; break; }
      }
    }
    if (same) return;
    dd.innerHTML = '<option value="">قائمة الأدوية (' + CATALOG.length + ')</option>';
    CATALOG.forEach(function (d) {
      var opt = document.createElement('option');
      opt.value = d.id;
      opt.textContent = d.ar + ' — ' + Number(d.price).toFixed(2) + ' ج.م';
      dd.appendChild(opt);
    });
  };

  function dropMissingCartItems() {
    var b = current();
    var before = b.items.length;
    b.items = b.items.filter(function (it) { return !!CATALOG.find(function (d) { return d.id === it.id; }); });
    return before !== b.items.length;
  }

  function refreshFromStore() {
    var changed = syncCatalog();
    dropMissingCartItems();
    if (changed) initDropdown();
    render();
  }

  /* ---------- حفظ البيع: فاتورة + مخزون FEFO + طلب توصيل ---------- */
  var STATUS = {
    1: 'بانتظار التأكيد', 2: 'تمت المراجعة والتجهيز', 3: 'مع المندوب', 4: 'في الطريق',
    5: 'تم التسليم', 6: 'ملغي', 7: 'مؤجل', 8: 'معدّل'
  };

  function cartLines() {
    var out = [];
    current().items.forEach(function (it) {
      var d = CATALOG.find(function (x) { return x.id === it.id; });
      if (!d) return;
      var up = unitPrice(d, it.unit);
      var strips = Number(d.strips) || 0;
      var boxQty = (it.unit === 'شريط' && strips > 0) ? +(it.qty / strips).toFixed(4) : it.qty;
      /* تكلفة الوحدة وقت البيع — بتتحفظ مع الفاتورة عشان تقرير الأرباح يفضل صح
         حتى لو سعر الشراء اتغير بعد كده */
      var uc = Number(d.cost) || 0;
      if (it.unit === 'شريط' && strips > 0) uc = uc / strips;
      out.push({
        item_code: d.code, name: d.ar, unit: it.unit, qty: it.qty, box_qty: boxQty, strips: strips,
        unit_price: +up.toFixed(2), unit_cost: +Number(uc).toFixed(2), line_total: +(up * it.qty).toFixed(2)
      });
    });
    return out;
  }

  function deliveryRequested() {
    var el = document.getElementById('deliveryCheck');
    return !!(el && el.checked);
  }

  function askDeliveryInfo(cb) {
    var c = current().customer || { name: 'عميل نقدي' };
    openModal('بيانات توصيل الطلب', `
      <label class="field-label">اسم العميل:</label>
      <input id="dlvName" class="f-input" style="width:100%;margin:6px 0 8px;" value="${(c.name || '').replace(/"/g, '&quot;')}" />
      <label class="field-label">الموبايل:</label>
      <input id="dlvPhone" class="f-input" style="width:100%;margin:6px 0 8px;" placeholder="01xxxxxxxxx" value="${(c.phone || '').replace(/"/g, '&quot;')}" />
      <label class="field-label">العنوان:</label>
      <input id="dlvAddr" class="f-input" style="width:100%;margin:6px 0 8px;" placeholder="العنوان بالتفصيل" value="${(c.address || '').replace(/"/g, '&quot;')}" />
      <button type="button" class="modal-btn" id="dlvOk" style="width:100%;">تأكيد وحفظ الطلب</button>
    `);
    document.getElementById('dlvOk').onclick = function () {
      var nm = document.getElementById('dlvName').value.trim();
      var ph = document.getElementById('dlvPhone').value.trim();
      var ad = document.getElementById('dlvAddr').value.trim();
      if (!nm || !ph) { notify('اسم العميل والموبايل مطلوبين للتوصيل'); return; }
      current().customer = Object.assign({}, current().customer, { name: nm, phone: ph, address: ad });
      closeModal();
      cb();
    };
  }

  function doSave(delivery) {
    var b = current();
    if (Store.readyState && !Store.readyState()) {
      notify('بيانات المخزون لسه بتتحمّل من السيرفر — استنى لحظة وجرّب تاني');
      return;
    }
    var db = getDB();
    if (db.locked && db.locked[state.branch]) { notify('الكاشير مقفول من تطبيق المدير'); return; }

    var lines = cartLines();
    if (!lines.length) { notify('لا توجد أصناف صالحة في الفاتورة'); return; }

    // البيع بدون رصيد: مسموح إلا لو المدير قافله
    var allowNeg = !(db.allow_negative === false);
    var shorts = [];
    for (var i = 0; i < lines.length; i++) {
      var free = freeQty(db, lines[i].item_code, state.branch);
      var needQty = (lines[i].box_qty != null ? lines[i].box_qty : lines[i].qty);
      if (needQty > free + 1e-9) {
        if (!allowNeg) {
          notify('الرصيد المتاح من ' + lines[i].name + ' هو ' + free + ' فقط');
          return;
        }
        shorts.push({ code: lines[i].item_code, name: lines[i].name, qty: +(needQty - free).toFixed(4) });
      }
    }

    // تخصيص الدفعات بالصلاحية الأقرب
    var allocations = [], blocked = false;
    lines.forEach(function (l) {
      var r = allocateFEFO(db, l.item_code, state.branch, (l.box_qty != null ? l.box_qty : l.qty));
      if (r.missing > 0) blocked = true;
      allocations.push({ line: l, alloc: r.alloc });
    });
    if (blocked && !allowNeg) { notify('الرصيد المتاح لا يكفي على مستوى الدفعات'); return; }

    var subtotal = +lines.reduce(function (a, l) { return a + l.line_total; }, 0).toFixed(2);
    var total = +(parseFloat(document.getElementById('sumAfter').textContent) || subtotal).toFixed(2);
    var discount = Math.max(0, +(subtotal - total).toFixed(2));
    var localId = 'L' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
    var seq = Number(db.next_inv_seq || 1001);
    var invoice_no = 'F-' + String(seq).padStart(6, '0');
    /* أوفلاين: نطاق محجوز لكل فرع عشان مفيش تعارض مع أرقام السيرفر */
    var offlineNow = Store.offline || (window.POSOffline && POSOffline.isOnline && !POSOffline.isOnline());
    if (offlineNow && window.POSOffline) {
      invoice_no = POSOffline.nextOfflineInvoiceNo(state.branch);
    }
    var isFs = Store.backend === 'firestore';
    if (isFs) { invoice_no = 'P-' + localId.slice(-6); }
    else { db.next_inv_seq = seq + 1; }

    allocations.forEach(function (a) { applyAlloc(db, a.alloc, delivery ? 'reserve' : 'deduct'); });

    db.invoices = db.invoices || [];
    db.invoices.unshift({
      invoice_no: invoice_no,
      branch_id: state.branch,
      user_id: state.branch === 1 ? 'U-03' : 'U-04',
      created_at: stampNow(),
      lines: lines.map(function (l) { return { item_code: l.item_code, qty: l.qty, unit_price: l.unit_price, line_total: l.line_total }; }),
      subtotal: subtotal,
      discount: discount,
      total: total,
      payment_method: 'cash',
      delivery: delivery ? 'نعم' : 'لا',
      customer_id: b.customer ? b.customer.code : 1,
      local_id: localId,
      pending_number: isFs
    });
    var lastInvoice = db.invoices[0];

    var orderNo = null;
    if (delivery) {
      var maxNo = (db.orders || []).reduce(function (m, o) { return Math.max(m, Number(o.order_no) || 0); }, 1046);
      orderNo = maxNo + 1;
      db.orders = db.orders || [];
      db.orders.unshift({
        order_no: orderNo,
        customer_name: (b.customer && b.customer.name) || 'عميل نقدي',
        phone: (b.customer && b.customer.phone) || '',
        address: (b.customer && b.customer.address) || '',
        branch_id: state.branch,
        lines: lines.map(function (l) { return { item_code: l.item_code, qty: l.qty, price: l.unit_price }; }),
        total: total,
        status: 1,
        created_at: stampNow(),
        updated_at: stampNow(),
        cancel_reason: '',
        invoice_no: invoice_no,
        stock_state: 'reserved',
        batch_alloc: allocations.reduce(function (acc, a) { return acc.concat(a.alloc); }, [])
      });
    }

    var sh = (db.shifts || []).find(function (s) { return Number(s.branch_id) === Number(state.branch); });
    if (sh && !delivery) sh.expected_cash = +(Number(sh.expected_cash || 0) + total).toFixed(2);

    db.notifications = db.notifications || [];
    db.notifications.unshift({
      id: 'N-' + Date.now(),
      title: delivery ? ('طلب توصيل جديد #' + orderNo + ' (' + total.toFixed(2) + ' ج.م)') : ('حفظ فاتورة ' + invoice_no + ' (' + total.toFixed(2) + ' ج.م)'),
      reason: delivery ? 'طلب توصيل منزلي من الكاشير — بانتظار تأكيد المدير' : 'بيع نقدي (cash) من الكاشير',
      branch_id: state.branch, user_id: state.branch === 1 ? 'U-03' : 'U-04',
      created_at: stampNow(), type: delivery ? 'order' : 'invoice'
    });
    db.notifications = db.notifications.slice(0, 60);

    Store.write(db);

    // تسجيل النواقص (بيع بدون رصيد) — للمدير عشان يسوّيها
    if (shorts.length && Store.db && window.firebase) {
      shorts.forEach(function (sh1) {
        try {
          var id = String(sh1.code) + '__' + state.branch;
          Store.db.collection('deficits').doc(id).set({
            item_code: sh1.code, branch_id: state.branch,
            qty_short: firebase.firestore.FieldValue.increment(sh1.qty),
            last_invoice: invoice_no, updated_at: stampNow(), settled: false
          }, { merge: true }).catch(function () {});
        } catch (e) {}
      });
      db.notifications.unshift({
        id: 'N-DEF-' + Date.now(),
        title: 'بيع بدون رصيد: ' + shorts.map(function (x) { return x.name + ' ناقص ' + x.qty; }).join(' • '),
        reason: 'فاتورة ' + invoice_no + ' — محتاج تسوية من المدير',
        branch_id: state.branch, user_id: state.branch === 1 ? 'U-03' : 'U-04',
        created_at: stampNow(), type: 'deficit'
      });
      db.notifications = db.notifications.slice(0, 60);
      Store.write(db);
    }

    b.salesToday += total;
    b.shiftInvoices += 1;
    b.items = []; b.paid = 0; b.discPct = 0; b.discVal = 0; b.extra = 0; b.notes = '';
    var dc = document.getElementById('deliveryCheck'); if (dc) dc.checked = false;

    refreshFromStore();
    notify(delivery
      ? ('تم إنشاء طلب التوصيل #' + orderNo + ' وحفظ الفاتورة ' + invoice_no + (Store.offline ? ' — محفوظة على الجهاز وهتترفع أول ما النت يرجع' : ''))
      : ('تم حفظ الفاتورة ' + invoice_no + (Store.offline ? ' — محفوظة على الجهاز وهتترفع أول ما النت يرجع' : ' ومزامنتها مع المدير ✓')));
    if (delivery) { showOrderStatus(orderNo); showReceipt(lastInvoice, orderNo); }
    else { showReceipt(lastInvoice); }
  }

  function bridgeSave() {
    var b = current();
    if (!b.items.length) { notify('لا توجد أصناف لحفظ الفاتورة'); return; }
    var db = getDB();
    var openShift = (db.shifts || []).filter(function (s) {
      return Number(s.branch_id) === Number(state.branch) && (!s.closed_at || String(s.closed_at) === 'null');
    })[0];
    if (!openShift) { notify('مفيش وردية مفتوحة للفرع ده — افتح وردية الأول'); return; }
    if (deliveryRequested()) {
      var c = current().customer || {};
      if (!c.phone || !c.address) { askDeliveryInfo(function () { doSave(true); }); return; }
      doSave(true);
      return;
    }
    doSave(false);
  }

  /* ---------- عرض حالة الطلبات في الكاشير ---------- */
  function statusPill(st) {
    var colors = { 1: '#2374B8', 2: '#8A5A00', 3: '#1F5B94', 4: '#1F5B94', 5: '#0B6B47', 6: '#B42318', 7: '#8A5A00', 8: '#425B76' };
    return '<span style="display:inline-block;padding:2px 8px;border-radius:999px;font-size:11px;font-weight:800;color:#fff;background:' + (colors[st] || '#425B76') + ';">' + st + ' · ' + (STATUS[st] || '') + '</span>';
  }

  function ordersSectionHTML(db) {
    var rows = (db.orders || []).filter(function (o) { return Number(o.branch_id) === Number(state.branch); }).slice(0, 10);
    if (!rows.length) return '<div style="font-size:12px;color:#5A7891;padding:6px 0;">لا توجد طلبات توصيل على هذا الفرع بعد</div>';
    return rows.map(function (o) {
      return '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:6px 0;border-bottom:1px solid #E2ECF3;">' +
        '<span style="font-size:12px;font-weight:700;">#' + o.order_no + ' — ' + (o.customer_name || '') + '<br><small style="color:#5A7891;">' + Number(o.total).toFixed(2) + ' ج.م • ' + (o.updated_at || o.created_at || '') + '</small></span>' +
        statusPill(Number(o.status)) + '</div>';
    }).join('');
  }

  function showOrderStatus(orderNo) {
    var db = getDB();
    var o = (db.orders || []).find(function (x) { return Number(x.order_no) === Number(orderNo); });
    var head = o
      ? ('<div style="background:#F4FAFE;border:1.5px solid #B6D4E8;border-radius:8px;padding:10px;margin-bottom:10px;">' +
        '<div style="font-weight:900;font-size:13px;">طلب #' + o.order_no + ' — ' + (o.customer_name || '') + '</div>' +
        '<div style="font-size:12px;color:#425B76;margin-top:3px;">' + Number(o.total).toFixed(2) + ' ج.م • فرع ' + o.branch_id + '</div>' +
        '<div style="margin-top:6px;">' + statusPill(Number(o.status)) + '</div></div>')
      : '';
    openModal('طلبات التوصيل وحالتها — فرع ' + state.branch,
      head + '<div style="font-size:11.5px;color:#5A7891;margin-bottom:4px;">الحالة تتحدّث لحظيًا من تطبيق المدير.</div>' + ordersSectionHTML(db));
  }

  /* ---------- تقرير المبيعات + الطلبات ---------- */
  function bridgeReport() {
    _hisHandleAction('salesReport');
    var db = Store.read();
    if (!db) return;
    var body = document.getElementById('modalBody');
    if (!body) return;
    body.insertAdjacentHTML('beforeend',
      '<div style="margin-top:12px;border-right:4px solid #36A0DC;padding-right:8px;font-weight:900;font-size:12.5px;color:#1D3F7C;">طلبات التوصيل وحالتها</div>' +
      ordersSectionHTML(db) +
      '<button type="button" class="modal-btn" id="posPrintZ" style="margin-top:12px;">طباعة تقرير إغلاق الوردية (Z)</button>');
    var zbtn = document.getElementById('posPrintZ');
    if (zbtn) zbtn.onclick = function () { if (window.POSReceipt) POSReceipt.printZ(zData()); };
  }

  /* ---------- الإيصال الحراري (80 مم) ---------- */
  function showReceipt(inv, orderNo) {
    if (!window.POSReceipt || !inv) return;
    var html = POSReceipt.invoiceHTML(inv);
    var extra = orderNo ? ('<div style="font-size:11.5px;color:#425B76;margin:6px 0;">طلب توصيل #' + orderNo + ' — الإيصال مطبوع قبل التسليم.</div>') : '';
    openModal('معاينة الإيصال', extra +
      '<div class="receipt-paper">' + html + '</div>' +
      '<div style="display:flex;gap:6px;justify-content:center;margin:8px 0;">' +
      [['58', '٥٨ مم'], ['80', '٨٠ مم'], ['a4', 'A4']].map(function (x) {
        return '<button type="button" class="chip" data-paper="' + x[0] + '" style="' + (POSReceipt.paper() === x[0] ? 'font-weight:900;' : '') + '">' + x[1] + '</button>';
      }).join('') + '</div>' +
      '<button type="button" class="modal-btn" id="posPrintReceipt">طباعة الإيصال</button>');
    [].slice.call(document.querySelectorAll('[data-paper]')).forEach(function (b) {
      b.onclick = function () {
        POSReceipt.setPaper(b.getAttribute('data-paper'));
        [].slice.call(document.querySelectorAll('[data-paper]')).forEach(function (x) { x.style.fontWeight = (x === b) ? '900' : ''; });
      };
    });
    var btn = document.getElementById('posPrintReceipt');
    if (btn) btn.onclick = function () { POSReceipt.printInvoice(inv); };
  }

  function cartInvoice() {
    var lines = cartLines();
    var subtotal = +lines.reduce(function (a, l) { return a + l.line_total; }, 0).toFixed(2);
    var afterEl = document.getElementById('sumAfter');
    var total = +(parseFloat(afterEl ? afterEl.textContent : subtotal) || subtotal).toFixed(2);
    return {
      invoice_no: 'مسودة (لم تُحفظ)',
      branch_id: state.branch,
      created_at: new Date().toISOString(),
      lines: lines.map(function (l) { return { item_code: l.item_code, qty: l.qty, unit_price: l.unit_price, line_total: l.line_total }; }),
      subtotal: subtotal,
      discount: Math.max(0, +(subtotal - total).toFixed(2)),
      total: total,
      payment_method: 'cash',
      delivery: deliveryRequested() ? 'نعم' : 'لا'
    };
  }

  function zData() {
    var db = getDB();
    var sh = (db.shifts || []).filter(function (s) { return Number(s.branch_id) === Number(state.branch); })[0] || {};
    var since = String(sh.opened_at || '');
    var invs = (db.invoices || []).filter(function (i) {
      return Number(i.branch_id) === Number(state.branch) && (!since || String(i.created_at || '') >= since);
    });
    var sales = invs.reduce(function (t, i) { return t + (Number(i.total) || 0); }, 0);
    var disc = invs.reduce(function (t, i) { return t + (Number(i.discount) || 0); }, 0);
    return {
      branch_id: state.branch,
      shift_id: sh.shift_id || ('SH-10' + state.branch),
      opened_at: sh.opened_at,
      closed_at: sh.closed_at || new Date().toISOString(),
      opening_cash: Number(sh.opening_cash || 0),
      invoices_count: invs.length,
      sales: +sales.toFixed(2),
      discount: +disc.toFixed(2),
      expected_cash: Number(sh.expected_cash || 0),
      counted_cash: (sh.counted_cash != null ? Number(sh.counted_cash) : null),
      difference: Number(sh.difference || 0)
    };
  }

  /* أي زرار طباعة في التصميم الأصلي يطبع الإيصال الحقيقي مش الصفحة */
  document.addEventListener('click', function (ev) {
    var t = ev.target;
    if (t && t.id === 'btnDoPrint') {
      ev.preventDefault(); ev.stopPropagation();
      var paper = document.querySelector('.receipt-paper');
      if (window.POSReceipt && paper) POSReceipt.printHTML(paper.innerHTML);
      try { closeModal(); } catch (e) {}
    }
  }, true);

  /* ---------- تعويض الإجراءات ---------- */
  var _hisHandleAction = handleAction;
  handleAction = function (act) {
    if (act === 'save') { bridgeSave(); return; }
    if (act === 'salesReport') { bridgeReport(); return; }
    if (act === 'print') { showReceipt(cartInvoice()); return; }
    _hisHandleAction(act);
  };

  /* ---------- البحث بكل الطرق + الإدخال اليدوي/قارئ USB ---------- */
  function arNorm(x) {
    return String(x == null ? '' : x)
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
      .replace(/\s+/g, ' ').trim().toLowerCase();
  }
  function findItem(q) {
    var d = getDB();
    var nq = arNorm(q);
    if (!nq) return null;
    var list = (d.items || []);
    var exact = list.filter(function (i) {
      return String(i.barcode) === q || String(i.item_code) === q;
    })[0];
    if (exact) return exact;
    var words = nq.split(' ').filter(Boolean);
    var hits = list.filter(function (i) {
      var hay = arNorm([i.name_ar, i.name_en, i.active_ing, i.form, i.pack_size, i.barcode, i.item_code].join(' '));
      return words.every(function (w) { return hay.indexOf(w) >= 0; });
    });
    return hits.length ? hits[0] : null;
  }
  document.addEventListener('keydown', function (ev) {
    var t = ev.target;
    if (!t || t.id !== 'scanInput' || ev.key !== 'Enter') return;
    var q = String(t.value || '').trim();
    if (!q) return;
    var hit = findItem(q);
    if (!hit) return;                                   // سيب معالج محمد يقول "مش موجود"
    if (hit.hidden === true) {
      ev.stopImmediatePropagation(); t.value = '';
      notify('الصنف ' + (hit.name_ar || hit.item_code) + ' مخفي من البيع');
      return;
    }
    if (String(hit.item_code) === q) return;             // كود الصنف زي ما هو
    ev.stopImmediatePropagation();
    t.value = String(hit.item_code);
    t.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
  }, true);

  /* ---------- سعر الشريط: تغليف دالة السعر الأصلية ---------- */
  if (typeof window.unitPrice === 'function') {
    var _hisUnitPrice = window.unitPrice;
    window.unitPrice = function (d, unit) {
      if (unit === 'شريط' && Number(d.stripPrice) > 0) return +Number(d.stripPrice).toFixed(2);
      return _hisUnitPrice(d, unit);
    };
  }

  /* ---------- إظهار سعر الشريط في صف الفاتورة ---------- */
  function repaintRow(sel) {
    try {
      var tr = sel.closest('tr'); if (!tr) return;
      var nameEl = tr.querySelector('.item-ar'); if (!nameEl) return;
      var nm = (nameEl.textContent || '').trim();
      var d = CATALOG.filter(function (x) { return x.ar === nm; })[0];
      if (!d) return;
      var up = unitPrice(d, sel.value);
      var cells = tr.querySelectorAll('td');
      if (cells.length >= 7) {
        var qtyEl = tr.querySelector('.qty-val');
        var q = qtyEl ? Number(qtyEl.textContent) || 0 : 0;
        cells[5].textContent = (up * q).toFixed(2);
        cells[6].textContent = (up * q).toFixed(2);
      }
      var sum = 0;
      [].slice.call(document.querySelectorAll('tbody tr')).forEach(function (r) {
        var s2 = r.querySelector('.unit-select');
        var n2 = r.querySelector('.item-ar');
        var q2 = r.querySelector('.qty-val');
        if (!s2 || !n2 || !q2) return;
        var dd = CATALOG.filter(function (x) { return x.ar === (n2.textContent || '').trim(); })[0];
        if (dd) sum += unitPrice(dd, s2.value) * (Number(q2.textContent) || 0);
      });
      var after = document.getElementById('sumAfter');
      if (after) after.textContent = sum.toFixed(2);
    } catch (e) {}
  }
  document.addEventListener('change', function (ev) {
    var sel = ev.target;
    if (!sel || !sel.classList || !sel.classList.contains('unit-select')) return;
    setTimeout(function () { repaintRow(sel); }, 80);
  }, true);

  /* ---------- اختصارات الكاشير ---------- */
  document.addEventListener('keydown', function (ev) {
    var tag = (ev.target && ev.target.tagName) || '';
    var typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    var k = ev.key;
    if (k === 'F2') { ev.preventDefault(); var si = document.getElementById('scanInput'); if (si) si.focus(); return; }
    if (k === 'Escape') {
      var mc = document.getElementById('modalCloseBtn');
      if (mc && document.getElementById('modalBackdrop')) { ev.preventDefault(); mc.click(); }
      return;
    }
    if (typing) return;
    if (k === 'F4') { ev.preventDefault(); handleAction('new'); return; }
    if (k === 'F9') { ev.preventDefault(); handleAction('save'); return; }
    if (k === 'F7') { ev.preventDefault(); handleAction('print'); return; }
    if (k === 'F8') { ev.preventDefault(); handleAction('salesReport'); return; }
    if (k === 'F3') { ev.preventDefault(); handleAction('options'); return; }
  }, false);

  /* ---------- زرار مسح الباركود بالكاميرا ---------- */
  function ensureScanBtn() {
    var inp = document.getElementById('scanInput');
    if (!inp || document.getElementById('posScanBtn')) return;
    var b = document.createElement('button');
    b.type = 'button';
    b.id = 'posScanBtn';
    b.className = 'chip';
    b.textContent = '📷 كاميرا';
    b.style.cssText = 'flex:0 0 auto;margin-inline-start:6px;white-space:nowrap;';
    b.onclick = function () {
      if (!window.POSBarcode) { notify('ماسح الكاميرا غير محمّل على النسخة دي'); return; }
      POSBarcode.scan(function (code) {
        var list = (typeof CATALOG !== 'undefined' && CATALOG) ? CATALOG : [];
        var hit = list.filter(function (x) { return String(x.barcode) === String(code); })[0];
        inp.value = hit ? hit.code : String(code);
        inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 13, which: 13, bubbles: true }));
      });
    };
    inp.parentNode.insertBefore(b, inp.nextSibling);
  }

  /* ---------- تشغيل ---------- */
  function boot() {
    syncCatalog();
    initDropdown();
    dropMissingCartItems();
    render();
    ensureScanBtn();
  }

  Store.subscribe(function () {
    refreshFromStore();
    var body = document.getElementById('modalBody');
    var back = document.getElementById('modalBackdrop');
    if (body && back && back.classList.contains('open') && body.innerHTML.indexOf('طلبات التوصيل') > -1) {
      body.innerHTML = ordersSectionHTML(Store.read() || getDB());
    }
  });


  /* ---------- الدخول بكلمة سر واحدة (نفس شكل شاشة القفل) ---------- */
  var POS_EMAIL = 'pos@mashal-pos.app';
  var overlayEl = document.getElementById('lockOverlay');
  var authSigned = false, mgrLocked = false;
  var authOn = !!(Store.signIn);

  function syncOverlay() {
    if (!overlayEl) return;
    overlayEl.classList.toggle('show', authOn ? (!authSigned || mgrLocked) : mgrLocked);
  }
  function authStyle() {
    if (document.getElementById('posAuthStyle')) return;
    var st = document.createElement('style');
    st.id = 'posAuthStyle';
    /* شاشة الدخول معتمة تمامًا: مفيش أصناف ولا أسعار ولا وردية تبان قبل الدخول */
    st.textContent = '.lock-overlay{background:#091326 !important;}';
    document.head.appendChild(st);
  }
  function buildLoginUI() {
    if (!overlayEl || overlayEl.dataset.auth === '1') return;
    overlayEl.dataset.auth = '1';
    authStyle();
    overlayEl.innerHTML =
      '<div style="font-size:48px;">🔒</div>' +
      '<h2>تسجيل الدخول — صيدليات د. هاني مشعل</h2>' +
      '<p style="font-size:14px;color:#CBE0EE;">اكتب كلمة السر للدخول إلى برنامج الكاشير.</p>' +
      '<input class="f-input" id="authPass" type="password" placeholder="كلمة السر" style="width:260px;height:38px;text-align:center;margin-top:6px;" />' +
      '<button type="button" class="modal-btn" id="authBtn" style="min-width:170px;">دخول</button>' +
      '<button type="button" id="posForgotPw" style="background:none;border:0;color:#F5DF9D;font-size:12.5px;font-weight:800;text-decoration:underline;cursor:pointer;margin-top:4px;">نسيت كلمة السر؟</button>' +
      '<div id="authErr" style="color:#FFB4B4;font-size:12.5px;font-weight:700;min-height:18px;"></div>';
    document.getElementById('authBtn').onclick = tryLogin;
    document.getElementById('authPass').addEventListener('keydown', function (e) { if (e.key === 'Enter') tryLogin(); });
  }
  function authError(e) {
    var code = (e && e.code) || '';
    var msg = String((e && e.message) || '').trim();
    if (code === 'auth/wrong-password' || code === 'auth/invalid-credential' || code === 'auth/invalid-login-credentials') return 'كلمة السر غير صحيحة';
    if (code === 'auth/user-not-found') return 'الإيميل غير موجود';
    if (code === 'auth/invalid-email') return 'الإيميل غير صحيح';
    if (code === 'auth/network-request-failed') return 'لا يوجد اتصال بالإنترنت';
    if (code === 'auth/too-many-requests') return 'محاولات كثيرة — جرّب بعد شوية';
    /* وضع API: السيرفر بيرجّع رسالة عربية واضحة (بيانات الدخول غلط / الحساب مقفول ...) */
    if (!code) {
      if (!msg || /failed to fetch|networkerror|load failed/i.test(msg)) return 'لا يوجد اتصال بالإنترنت — اتأكد من الشبكة وجرّب تاني';
      if (/^HTTP \d+$/.test(msg)) return 'تعذر الدخول: السيرفر مردّش — جرّب تاني';
      return 'تعذر الدخول: ' + msg;
    }
    return 'تعذر الدخول: ' + code;
  }
  function tryLogin() {
    var inp = document.getElementById('authPass');
    var err = document.getElementById('authErr');
    if (!inp || !err) return;
    if (!inp.value) { err.textContent = 'اكتب كلمة السر'; return; }
    err.style.color = '#CBE0EE';
    err.textContent = 'جارٍ الدخول...';
    Store.signIn(POS_EMAIL, inp.value).then(function () {
      err.textContent = '';
      inp.value = '';
    }).catch(function (e) {
      err.style.color = '#FFB4B4';
      err.textContent = authError(e);
    });
  }
  if (authOn) {
    buildLoginUI();
    Store.onAuth = function (u) {
      authSigned = !!u;
      if (u) { refreshFromStore(); }
      syncOverlay();
    };
    var _ams = applyManagerSync;
    applyManagerSync = function () {
      var d = readDB();
      mgrLocked = !!(d && d.locked && d.locked[state.branch]);
      syncOverlay();
    };
    syncOverlay();
  }

  window.__bridge = {
    Store: Store, syncCatalog: syncCatalog, bridgeSave: bridgeSave, doSave: doSave,
    showOrderStatus: showOrderStatus, getDB: getDB, freeQty: freeQty, refreshFromStore: refreshFromStore
  };

  boot();
})();
