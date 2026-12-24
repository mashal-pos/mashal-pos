/* =====================================================================
   جسر الربط الموحّد — تطبيق المدير والمساعد
   كل القراءة/الكتابة بتمر من Store (localStorage دلوقتي، Supabase بعدين).
   مفيش أي تعديل على HTML/CSS التصميم — كل الإضافات عناصر بتتبني بنفس الكلاسات.
   ===================================================================== */
(function () {
  'use strict';

  var KEY = 'meshaal_contract_v1';

  var Store = window.Store;
  if (!Store) throw new Error('Store layer missing');
  Store.onError = toast;

  /* ---------- تهيئة العقد لو ناقص ---------- */
  function seed(db) {
    if (!db) return defaultDB();
    var d = null;
    if (!Array.isArray(db.items) || !db.items.length) {
      d = d || defaultDB();
      db.items = d.items;
      if (!Array.isArray(db.stock) || !db.stock.length) db.stock = d.stock;
      if (!Array.isArray(db.users) || !db.users.length) db.users = d.users;
    }
    if (!Array.isArray(db.stock)) db.stock = [];
    if (!Array.isArray(db.orders)) db.orders = [];
    if (!Array.isArray(db.invoices)) db.invoices = [];
    if (!Array.isArray(db.notifications)) db.notifications = [];
    if (!Array.isArray(db.shifts) || !db.shifts.length) db.shifts = (d || defaultDB()).shifts;
    if (!db.locked) db.locked = { 1: false, 2: false };
    if (!db.next_inv_seq) db.next_inv_seq = 1001;
    return db;
  }

  /* ---------- تمرير قراءة/كتابة المدير على الـ Store ---------- */
  function withPlaceholders(d) {
    if (!d.orders || !d.orders.length) {
      d.orders = [{ _placeholder: true, order_no: 0, customer_name: '—', phone: '', address: '', branch_id: 1, lines: [], total: 0, status: 1, created_at: '', updated_at: '', cancel_reason: '' }];
    }
    if (!d.shifts || !d.shifts.length) {
      d.shifts = defaultDB().shifts.map(function (s) { s._placeholder = true; return s; });
    }
    return d;
  }
  loadDB = function () { return withPlaceholders(seed(Store.read())); };
  saveDB = function (d) { reconcile(d); Store.write(d); };

  /* ---------- تسوية مخزون الطلبات (حجز/تسليم/إلغاء) ---------- */
  function stockRow(d, code, branch, batch) {
    return (d.stock || []).find(function (s) {
      return String(s.item_code) === String(code) && Number(s.branch_id) === Number(branch) && String(s.batch_no || '') === String(batch || '');
    });
  }
  function fefoPick(d, code, branch, qty) {
    var rows = (d.stock || []).filter(function (s) {
      return String(s.item_code) === String(code) && Number(s.branch_id) === Number(branch) && (Number(s.qty || 0) - Number(s.reserved || 0)) > 0;
    }).sort(function (a, b) { return String(a.expiry_date || '').localeCompare(String(b.expiry_date || '')); });
    var left = Number(qty), alloc = [];
    for (var i = 0; i < rows.length && left > 0; i++) {
      var free = Number(rows[i].qty || 0) - Number(rows[i].reserved || 0);
      var take = Math.min(free, left);
      if (take > 0) { alloc.push({ item_code: code, batch_no: rows[i].batch_no || '', qty: take }); left = +(left - take).toFixed(4); }
    }
    return alloc;
  }
  function reconcile(d) {
    (d.orders || []).forEach(function (o) {
      if (o.stock_state !== 'reserved') return;
      var st = Number(o.status);
      var alloc = (o.batch_alloc && o.batch_alloc.length) ? o.batch_alloc : [];
      if (!alloc.length) {
        (o.lines || []).forEach(function (l) {
          alloc = alloc.concat(fefoPick(d, l.item_code, o.branch_id, l.qty));
        });
      }
      if (st === 5) {
        alloc.forEach(function (a) {
          var r = stockRow(d, a.item_code, o.branch_id, a.batch_no);
          if (!r) return;
          r.qty = +(Number(r.qty || 0) - Number(a.qty)).toFixed(4);
          r.reserved = Math.max(0, +(Number(r.reserved || 0) - Number(a.qty)).toFixed(4));
        });
        o.stock_state = 'committed';
      } else if (st === 6) {
        alloc.forEach(function (a) {
          var r = stockRow(d, a.item_code, o.branch_id, a.batch_no);
          if (!r) return;
          r.reserved = Math.max(0, +(Number(r.reserved || 0) - Number(a.qty)).toFixed(4));
        });
        o.stock_state = 'released';
      }
    });
  }

  /* ---------- واجهة المخزون: إضافة صنف / إدخال كمية / تعديل رصيد ---------- */
  function field(label, id, opts) {
    opts = opts || {};
    var input;
    if (opts.options) {
      input = '<select class="fld-input" id="' + id + '">' + opts.options.map(function (o) {
        var sel = (opts.value != null && String(o.v) === String(opts.value)) ? ' selected' : '';
        return '<option value="' + o.v + '"' + sel + '>' + o.t + '</option>';
      }).join('') + '</select>';
    } else {
      input = '<input class="fld-input" id="' + id + '" type="' + (opts.type || 'text') + '" value="' + (opts.value != null ? opts.value : '') + '" placeholder="' + (opts.ph || '') + '" ' + (opts.step ? 'step="' + opts.step + '"' : '') + ' />';
    }
    return '<div><label class="fld-label">' + label + '</label>' + input + '</div>';
  }

  function ensureFormModal() {
    if (document.getElementById('formModal')) return;
    var ov = document.createElement('div');
    ov.className = 'modal-ov';
    ov.id = 'formModal';
    ov.innerHTML =
      '<div class="modal-card" style="max-height:90%;overflow:auto;">' +
        '<div class="card-title" id="fmTitle" style="margin:0;">إجراء</div>' +
        '<div id="fmBody" style="display:flex;flex-direction:column;gap:8px;"></div>' +
        '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
          '<button type="button" class="btn-main btn-green" id="fmSave" style="min-height:42px;font-size:13.5px;">حفظ</button>' +
          '<button type="button" class="btn-main btn-outline" id="fmCancel" style="min-height:42px;font-size:13.5px;">إلغاء</button>' +
        '</div>' +
      '</div>';
    (document.querySelector('.phone-shell') || document.body).appendChild(ov);
    document.getElementById('fmCancel').onclick = function () { ov.classList.remove('open'); };
  }
  function openForm(title, bodyHTML, onSave) {
    ensureFormModal();
    document.getElementById('fmTitle').textContent = title;
    document.getElementById('fmBody').innerHTML = bodyHTML;
    document.getElementById('formModal').classList.add('open');
    document.getElementById('fmSave').onclick = onSave;
    setTimeout(suggestIngredients, 0);
  }
  function closeForm() { var m = document.getElementById('formModal'); if (m) m.classList.remove('open'); }
  function val(id) { var el = document.getElementById(id); return el ? el.value.trim() : ''; }

  function itemOptions(selected) {
    return (db.items || []).map(function (it) {
      return { v: it.item_code, t: it.name_ar + ' — #' + it.item_code + (it.barcode ? ' • ' + it.barcode : '') };
    });
  }
  function branchOptions() {
    return [{ v: '1', t: 'الفرع الأول (1)' }, { v: '2', t: 'الفرع الثاني (2)' }];
  }

  /* اقتراحات المادة الفعالة من قاعدة التعارضات (عشان الاسم يتكتب زي ما DDInter عنده) */
  function suggestIngredients() {
    var inp = document.getElementById('ai_active') || document.getElementById('ei_active');
    if (!inp || inp.getAttribute('list')) return;
    if (!document.getElementById('posIngList')) {
      var dl = document.createElement('datalist');
      dl.id = 'posIngList';
      document.body.appendChild(dl);
    }
    inp.setAttribute('list', 'posIngList');
    fetch('/interactions.json', { cache: 'force-cache' }).then(function (r) { return r.json(); }).then(function (j) {
      var dl = document.getElementById('posIngList');
      if (!dl || dl.dataset.full === '1') return;
      dl.dataset.full = '1';
      dl.innerHTML = (j.drugs || []).map(function (n) { return '<option value="' + n + '"></option>'; }).join('');
    }).catch(function () {});
  }

  function openAddItem() {
    var body =
      field('كود الصنف (item_code)', 'ai_code', { ph: '000129' }) +
      field('الباركود (barcode)', 'ai_barcode', { ph: '6221001234573' }) +
      field('الاسم التجاري (name_ar)', 'ai_ar', { ph: 'اسم الصنف' }) +
      field('الاسم الإنجليزي (name_en)', 'ai_en') +
      field('المادة الفعالة (active_ing)', 'ai_active') +
      field('الشكل (form)', 'ai_form', { ph: 'أقراص / كبسولات' }) +
      field('التركيز (strength)', 'ai_strength', { ph: '500 مجم' }) +
      field('العبوة (pack_size)', 'ai_pack', { ph: 'شريطين 20 قرص' }) +
      field('القسم (cat)', 'ai_cat', { options: [
        { v: 'أدوية', t: 'أدوية' },
        { v: 'فيتامينات ومكملات', t: 'فيتامينات ومكملات' },
        { v: 'عناية شخصية', t: 'عناية شخصية' },
        { v: 'مستحضرات تجميل', t: 'مستحضرات تجميل' },
        { v: 'أدوية أطفال', t: 'أدوية أطفال' },
        { v: 'أدوات ومستلزمات', t: 'أدوات ومستلزمات' }
      ] }) +
      field('وحدة البيع (unit)', 'ai_unit', { value: 'علبة' }) +
      field('سعر الشراء (cost_price)', 'ai_cost', { type: 'number', step: '0.01', value: '0' }) +
      field('سعر البيع (sell_price)', 'ai_sell', { type: 'number', step: '0.01', value: '0' }) +
      field('عدد الشرائط في العلبة', 'ai_strips', { type: 'number', value: '0' }) +
      field('سعر الشريط (لو فاضي = سعر العلبة ÷ عدد الشرائط)', 'ai_stripprice', { type: 'number', step: '0.01', value: '' }) +
      field('حد الطلب (min_stock)', 'ai_min', { type: 'number', value: '5' }) +
      field('يحتاج وصفة (requires_rx)', 'ai_rx', { options: [{ v: 'لا', t: 'لا' }, { v: 'نعم', t: 'نعم' }] }) +
      field('دواء جدول (controlled)', 'ai_ctrl', { options: [{ v: 'لا', t: 'لا' }, { v: 'نعم', t: 'نعم' }] }) +
      '<div class="card-title" style="margin:4px 0 0;">دفعة أولى (اختياري)</div>' +
      field('الفرع', 'ai_branch', { options: branchOptions() }) +
      field('رقم التشغيلة (batch_no)', 'ai_batch', { ph: 'B26-40' }) +
      field('تاريخ الانتهاء (expiry_date)', 'ai_exp', { type: 'date' }) +
      field('الكمية (qty)', 'ai_qty', { type: 'number', value: '0' });

    openForm('إضافة صنف جديد', body, function () {
      var code = val('ai_code') || String(1000 + (db.items || []).length + 1);
      if ((db.items || []).some(function (i) { return String(i.item_code) === code; })) { toast('كود الصنف مستخدم بالفعل'); return; }
      var ar = val('ai_ar');
      if (!ar) { toast('الاسم التجاري مطلوب'); return; }
      var item = {
        item_code: code, barcode: val('ai_barcode'), name_ar: ar, name_en: val('ai_en'),
        active_ing: val('ai_active'), form: val('ai_form'), strength: val('ai_strength'),
        pack_size: val('ai_pack'), unit: val('ai_unit') || 'علبة',
        cost_price: Number(val('ai_cost')) || 0, sell_price: Number(val('ai_sell')) || 0,
        strips_per_box: Number(val('ai_strips')) || 0,
        strip_price: Number(val('ai_stripprice')) || (Number(val('ai_strips')) > 0 ? +(Number(val('ai_sell')) / Number(val('ai_strips'))).toFixed(2) : 0),
        min_stock: Number(val('ai_min')) || 0, requires_rx: val('ai_rx') || 'لا', controlled: val('ai_ctrl') || 'لا',
        cat: val('ai_cat') || 'أدوية'
      };
      var branch = Number(val('ai_branch')) || 1;
      var batch = val('ai_batch');
      var exp = val('ai_exp');
      var qty = Number(val('ai_qty')) || 0;
      closeForm();
      askReason('سبب إضافة الصنف «' + ar + '»', function (reason) {
        db.items.push(item);
        if (qty > 0) {
          db.stock.push({ item_code: code, branch_id: branch, batch_no: batch || ('B-' + Date.now()), expiry_date: exp || '2027-12-31', qty: qty, reserved: 0 });
        }
        pushNotif('إضافة صنف جديد: ' + ar + ' (#' + code + ')', reason + (qty > 0 ? ' • دفعة أولى ' + qty : ''), branch, 'item');
        saveDB(db);
        toast('تمت إضافة الصنف ' + ar);
        renderAll();
      });
    });
  }

  function openReceive() {
    var body =
      field('الصنف (item_code)', 'rc_item', { options: itemOptions() }) +
      field('الفرع', 'rc_branch', { options: branchOptions() }) +
      field('رقم التشغيلة (batch_no)', 'rc_batch', { ph: 'B26-41' }) +
      field('تاريخ الانتهاء (expiry_date)', 'rc_exp', { type: 'date' }) +
      field('الكمية الواردة (qty)', 'rc_qty', { type: 'number', value: '0' });
    openForm('إدخال كمية / دفعة', body, function () {
      var code = val('rc_item');
      var branch = Number(val('rc_branch')) || 1;
      var batch = val('rc_batch') || ('B-' + Date.now());
      var exp = val('rc_exp');
      var qty = Number(val('rc_qty')) || 0;
      if (!code) { toast('اختر الصنف'); return; }
      if (qty <= 0) { toast('الكمية يجب أن تكون أكبر من صفر'); return; }
      if (!exp) { toast('تاريخ الانتهاء مطلوب للدفعة'); return; }
      closeForm();
      var it = (db.items || []).find(function (x) { return String(x.item_code) === code; });
      askReason('سبب إدخال كمية للصنف «' + (it ? it.name_ar : code) + '»', function (reason) {
        var row = stockRow(db, code, branch, batch);
        if (row) { row.qty = +(Number(row.qty || 0) + qty).toFixed(4); row.expiry_date = exp; }
        else { db.stock.push({ item_code: code, branch_id: branch, batch_no: batch, expiry_date: exp, qty: qty, reserved: 0 }); }
        pushNotif('إدخال كمية ' + qty + ' — ' + (it ? it.name_ar : code) + ' (دفعة ' + batch + ')', reason, branch, 'stock');
        saveDB(db);
        toast('تم إدخال ' + qty + ' وحدة');
        renderAll();
      });
    });
  }

  function openAdjust() {
    var body =
      field('الصنف (item_code)', 'ad_item', { options: itemOptions() }) +
      field('الفرع', 'ad_branch', { options: branchOptions() }) +
      field('الدفعة (batch_no)', 'ad_batch', { ph: 'اتركه فارغًا لاختيار أول دفعة' }) +
      field('الرصيد الصحيح (qty)', 'ad_qty', { type: 'number', value: '0' });
    openForm('تعديل رصيد مخزون', body, function () {
      var code = val('ad_item');
      var branch = Number(val('ad_branch')) || 1;
      var batch = val('ad_batch');
      var qty = Number(val('ad_qty'));
      if (!code) { toast('اختر الصنف'); return; }
      if (isNaN(qty) || qty < 0) { toast('اكتب رصيدًا صحيحًا'); return; }
      var rows = (db.stock || []).filter(function (s) { return String(s.item_code) === code && Number(s.branch_id) === branch; });
      var row = batch ? stockRow(db, code, branch, batch) : rows[0];
      if (!row) { toast('مفيش دفعة لهذا الصنف في الفرع — استخدم «إدخال كمية»'); return; }
      closeForm();
      var it = (db.items || []).find(function (x) { return String(x.item_code) === code; });
      askReason('سبب تعديل رصيد «' + (it ? it.name_ar : code) + '» إلى ' + qty, function (reason) {
        var old = Number(row.qty || 0);
        row.qty = +qty.toFixed(4);
        pushNotif('تعديل رصيد ' + (it ? it.name_ar : code) + ' (دفعة ' + row.batch_no + ') من ' + old + ' إلى ' + qty, reason, branch, 'stock');
        saveDB(db);
        toast('تم تعديل الرصيد');
        renderAll();
      });
    });
  }


  /* ---------- تعديل صنف / إخفاء / تفاصيل ---------- */
  function findItem(code) {
    return (db.items || []).filter(function (x) { return String(x.item_code) === String(code); })[0];
  }
  function kvLine(k, v) {
    return '<div style="display:flex;justify-content:space-between;gap:8px;align-items:center;">' +
      '<span style="font-size:12px;color:var(--muted);">' + k + '</span>' +
      '<b style="font-size:12.5px;">' + v + '</b></div>';
  }
  function money2(n) { return (Number(n) || 0).toFixed(2) + ' ج.م'; }

  function openItemDetails(code) {
    var it = findItem(code);
    if (!it) return;
    var rows = (db.stock || []).filter(function (s) { return String(s.item_code) === String(code); });
    var free = rows.reduce(function (t, s) { return t + Math.max(0, Number(s.qty || 0) - Number(s.reserved || 0)); }, 0);
    var exp = rows.filter(function (s) { return Number(s.qty || 0) > 0 && s.expiry_date; })
      .map(function (s) { return s.expiry_date; }).sort()[0] || '—';
    var body =
      kvLine('الاسم التجاري', it.name_ar || '—') +
      kvLine('الاسم الإنجليزي', it.name_en || '—') +
      kvLine('كود الصنف', it.item_code) +
      kvLine('الباركود', it.barcode || '—') +
      kvLine('القسم', it.cat || 'أدوية') +
      kvLine('وحدة البيع', it.unit || 'علبة') +
      kvLine('سعر الشراء', money2(it.cost_price)) +
      kvLine('سعر البيع', money2(it.sell_price)) +
      kvLine('الرصيد المتاح', String(free)) +
      kvLine('أقرب صلاحية', exp) +
      kvLine('الحالة', it.hidden === true ? 'مخفي من البيع' : 'ظاهر للبيع');
    openForm('تفاصيل الصنف — ' + (it.name_ar || code), body, closeForm);
    var sv = document.getElementById('fmSave'); if (sv) sv.textContent = 'تمام';
    var cv = document.getElementById('fmCancel'); if (cv) cv.textContent = 'رجوع';
  }

  function openEditItem(code) {
    var it = findItem(code);
    if (!it) return;
    var body =
      field('كود الصنف (item_code)', 'ei_code', { value: it.item_code }) +
      field('الباركود (barcode)', 'ei_barcode', { value: it.barcode || '' }) +
      field('الاسم التجاري (name_ar)', 'ei_ar', { value: it.name_ar || '' }) +
      field('الاسم الإنجليزي (name_en)', 'ei_en', { value: it.name_en || '' }) +
      field('المادة الفعالة (active_ing)', 'ei_active', { value: it.active_ing || '' }) +
      field('الشكل (form)', 'ei_form', { value: it.form || '' }) +
      field('التركيز (strength)', 'ei_strength', { value: it.strength || '' }) +
      field('العبوة (pack_size)', 'ei_pack', { value: it.pack_size || '' }) +
      field('القسم (cat)', 'ei_cat', { options: [{ v: 'أدوية', t: 'أدوية' }, { v: 'فيتامينات ومكملات', t: 'فيتامينات ومكملات' }, { v: 'عناية شخصية', t: 'عناية شخصية' }, { v: 'مستحضرات تجميل', t: 'مستحضرات تجميل' }, { v: 'أدوية أطفال', t: 'أدوية أطفال' }, { v: 'أدوات ومستلزمات', t: 'أدوات ومستلزمات' }], value: it.cat || 'أدوية' }) +
      field('وحدة البيع (unit)', 'ei_unit', { value: it.unit || 'علبة' }) +
      field('سعر الشراء (cost_price)', 'ei_cost', { type: 'number', step: '0.01', value: it.cost_price || 0 }) +
      field('سعر البيع (sell_price)', 'ei_sell', { type: 'number', step: '0.01', value: it.sell_price || 0 }) +
      field('عدد الشرائط في العلبة', 'ei_strips', { type: 'number', value: it.strips_per_box || 0 }) +
      field('سعر الشريط (لو فاضي = سعر العلبة ÷ عدد الشرائط)', 'ei_stripprice', { type: 'number', step: '0.01', value: it.strip_price || '' }) +
      field('حد الطلب (min_stock)', 'ei_min', { type: 'number', value: it.min_stock || 0 }) +
      field('يحتاج وصفة (requires_rx)', 'ei_rx', { options: [{ v: 'لا', t: 'لا' }, { v: 'نعم', t: 'نعم' }], value: it.requires_rx || 'لا' }) +
      field('دواء جدول (controlled)', 'ei_ctrl', { options: [{ v: 'لا', t: 'لا' }, { v: 'نعم', t: 'نعم' }], value: it.controlled || 'لا' });
    openForm('تعديل صنف — ' + (it.name_ar || code), body, function () {
      var ar = val('ei_ar');
      if (!ar) { toast('الاسم التجاري مطلوب'); return; }
      closeForm();
      askReason('سبب تعديل الصنف «' + ar + '»', function (reason) {
        var t = findItem(code);
        if (!t) return;
        var newCost = Number(val('ei_cost')) || 0, newSell = Number(val('ei_sell')) || 0;
        if ((newCost !== Number(t.cost_price || 0) || newSell !== Number(t.sell_price || 0))
            && window.POSPerms && !POSPerms.can('price_edit')) {
          if (window.POSUser && POSUser.logBlocked) POSUser.logBlocked('تعديل الأسعار', 'صنف #' + code);
          else toast('مش مسموح لك بتعديل الأسعار — الصلاحية دي للمدير بس.');
          return;
        }
        var before = t.name_ar + ' • ' + money2(t.sell_price) + ' • ' + (t.cat || 'أدوية');
        t.barcode = val('ei_barcode'); t.name_ar = ar; t.name_en = val('ei_en');
        t.active_ing = val('ei_active'); t.form = val('ei_form'); t.strength = val('ei_strength');
        t.pack_size = val('ei_pack'); t.cat = val('ei_cat') || t.cat || 'أدوية';
        t.unit = val('ei_unit') || 'علبة';
        t.cost_price = newCost; t.sell_price = newSell;
        t.strips_per_box = Number(val('ei_strips')) || 0;
        t.strip_price = Number(val('ei_stripprice')) || (t.strips_per_box > 0 ? +(newSell / t.strips_per_box).toFixed(2) : 0);
        t.min_stock = Number(val('ei_min')) || 0;
        t.requires_rx = val('ei_rx') || 'لا'; t.controlled = val('ei_ctrl') || 'لا';
        pushNotif('تعديل صنف: ' + ar + ' (#' + code + ')', reason + ' • قبل: ' + before + ' • بعد: ' + ar + ' • ' + money2(t.sell_price) + ' • ' + t.cat, 1, 'item');
        saveDB(db);
        toast('تم تعديل الصنف ' + ar);
        renderAll();
      });
    });
  }

  function toggleHide(code) {
    var it = findItem(code);
    if (!it) return;
    var hide = it.hidden !== true;
    var name = it.name_ar || code;
    askReason((hide ? 'سبب إخفاء' : 'سبب إظهار') + ' الصنف «' + name + '»', function (reason) {
      var t = findItem(code);
      if (!t) return;
      if (hide) t.hidden = true; else delete t.hidden;
      pushNotif((hide ? 'إخفاء صنف من البيع: ' : 'إظهار صنف للبيع: ') + name + ' (#' + code + ')', reason, 1, 'item');
      saveDB(db);
      toast(hide ? 'تم إخفاء الصنف من البيع والتطبيق' : 'الصنف ظاهر للبيع تاني');
      renderAll();
    });
  }

  var catFilter = 'الكل';
  function ensureCatChips() {
    if (document.getElementById('invCats')) return;
    var anchor = document.getElementById('invActions') || document.getElementById('invFilterBar');
    if (!anchor) return;
    var row = document.createElement('div');
    row.className = 'chip-row';
    row.id = 'invCats';
    row.style.cssText = 'margin-top:6px;flex-wrap:wrap;gap:6px;';
    var cats = ['الكل', 'أدوية', 'فيتامينات ومكملات', 'عناية شخصية', 'مستحضرات تجميل', 'أدوية أطفال', 'أدوات ومستلزمات'];
    row.innerHTML = cats.map(function (c) {
      return '<button type="button" class="chip' + (c === catFilter ? ' active' : '') + '" data-cat="' + c + '">' + c + '</button>';
    }).join('');
    anchor.parentNode.insertBefore(row, anchor.nextSibling);
    row.addEventListener('click', function (e) {
      var b = e.target.closest('[data-cat]');
      if (!b) return;
      catFilter = b.dataset.cat;
      row.querySelectorAll('[data-cat]').forEach(function (x) { x.classList.toggle('active', x.dataset.cat === catFilter); });
      renderAll();
    });
  }
  function applyCatFilter() {
    document.querySelectorAll('#invList .row-card').forEach(function (card) {
      var codeEl = card.querySelector('.row-title span');
      if (!codeEl) return;
      var code = (codeEl.textContent || '').replace('#', '').trim();
      var it = findItem(code);
      if (!it) return;
      var show = (catFilter === 'الكل') || ((it.cat || 'أدوية') === catFilter);
      card.style.display = show ? '' : 'none';
      var rb = document.getElementById('invrow-' + code);
      if (rb) rb.style.display = show ? '' : 'none';
      if (it.hidden === true && !card.querySelector('[data-hidden-badge]')) {
        var b = document.createElement('span');
        b.dataset.hiddenBadge = '1';
        b.className = 'pill';
        b.style.cssText = 'background:#B42318;color:#fff;font-size:10px;padding:2px 8px;border-radius:999px;margin-inline-start:6px;';
        b.textContent = 'مخفي';
        codeEl.parentNode.appendChild(b);
      }
      if (it.hidden === true) card.style.opacity = '0.6';
    });
  }

  /* ---------- تركيب أزرار الإجراءات في شاشة المخزون ---------- */
  function ensureActions() {
    var scr = document.getElementById('scr-inventory');
    if (!scr) return;
    if (!document.getElementById('invActions')) {
      var bar = document.getElementById('invFilterBar');
      if (!bar) return;
      var row = document.createElement('div');
      row.className = 'chip-row';
      row.id = 'invActions';
      row.style.marginTop = '6px';
      row.innerHTML =
        '<button type="button" class="chip" data-iact="add">＋ صنف جديد</button>' +
        '<button type="button" class="chip" data-iact="receive">＋ إدخال كمية</button>' +
        '<button type="button" class="chip" data-iact="adjust">تعديل رصيد</button>';
      bar.parentNode.insertBefore(row, bar.nextSibling);
      row.addEventListener('click', function (e) {
        var b = e.target.closest('[data-iact]');
        if (!b) return;
        var a = b.dataset.iact;
        if (a === 'add') openAddItem();
        else if (a === 'receive') openReceive();
        else if (a === 'adjust') openAdjust();
      });
    }
    // زر سريع لكل صنف
    document.querySelectorAll('#invList .row-card').forEach(function (card) {
      if (card.querySelector('[data-row-receive]')) return;
      var codeEl = card.querySelector('.row-title span');
      if (!codeEl) return;
      var code = (codeEl.textContent || '').replace('#', '').trim();
      card.style.cursor = 'default';
      var btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'chip';
      btn.dataset.rowReceive = code;
      btn.style.flexShrink = '0';
      btn.textContent = '＋ كمية';
      btn.onclick = function (ev) {
        ev.stopPropagation();
        openReceive();
        var sel = document.getElementById('rc_item');
        if (sel) sel.value = code;
      };
      card.appendChild(btn);
      if (!card.querySelector('[data-row-edit]')) {
        var it2 = findItem(code);
        var rowBox = document.createElement('div');
        rowBox.className = 'chip-row';
        rowBox.id = 'invrow-' + code;
        rowBox.style.cssText = 'margin:-2px 0 8px;flex-wrap:wrap;gap:6px;justify-content:flex-end;';
        var mk = function (attr, label, fn, style) {
          var b2 = document.createElement('button');
          b2.type = 'button'; b2.className = 'chip'; b2.dataset[attr] = code;
          b2.style.cssText = 'flex:0 0 auto;font-size:11.5px;' + (style || '');
          b2.textContent = label;
          b2.onclick = function (ev) { ev.stopPropagation(); fn(code); };
          rowBox.appendChild(b2);
        };
        mk('rowEdit', 'تعديل', openEditItem);
        mk('rowInfo', 'تفاصيل', openItemDetails);
        mk('rowHide', (it2 && it2.hidden === true) ? 'إظهار' : 'إخفاء', toggleHide,
           'background:#FDF1F0;color:#B42318;border-color:#F3C6C1;');
        card.parentNode.insertBefore(rowBox, card.nextSibling);
      }
    });
    ensureCatChips();
    applyCatFilter();
  }

  function hidePlaceholder() {
    if (!db.orders || !db.orders.length || !db.orders[0]._placeholder) return;
    var msg = '<div class="card" style="text-align:center;color:var(--muted);">لا توجد طلبات بعد — أي طلب توصيل من الكاشير يظهر هنا فورًا</div>';
    var ol = document.getElementById('ordersList'); if (ol) ol.innerHTML = msg;
    var hl = document.getElementById('homeLastOrders'); if (hl) hl.innerHTML = msg;
    var od = document.getElementById('orderDetailBox'); if (od) od.innerHTML = msg;
  }
  /* ---------- عرض سطر الطلب: سعر الوحدة × الكمية = إجمالي السطر ---------- */
  var _renderAll = renderAll;
  renderAll = function () { _renderAll(); hidePlaceholder(); ensureActions(); };

  Store.subscribe(function () { renderAll(); });

  function ensureSeed() {
    var cur = Store.read();
    if (cur && Array.isArray(cur.items) && cur.items.length) return;
    saveDB(seed(defaultDB()));
  }
  if (Store.ready && typeof Store.ready.then === 'function') Store.ready.then(ensureSeed);
  else ensureSeed();


  /* ---------- الدخول بكلمة سر واحدة (على شاشة الدخول الموجودة) ---------- */
  var POS_EMAIL = 'pos@mashal-pos.app';
  var authOn = !!(Store.signIn);
  var authSigned = false;

  function mgrAuthError(e) {
    var code = (e && e.code) || '';
    var msg = String((e && e.message) || '').trim();
    if (code === 'auth/wrong-password' || code === 'auth/invalid-credential' || code === 'auth/invalid-login-credentials') return 'كلمة السر غير صحيحة';
    if (code === 'auth/user-not-found') return 'الإيميل غير موجود';
    if (code === 'auth/invalid-email') return 'الإيميل غير صحيح';
    if (code === 'auth/network-request-failed') return 'لا يوجد اتصال بالإنترنت';
    if (code === 'auth/too-many-requests') return 'محاولات كثيرة — جرّب بعد شوية';
    /* وضع API: رسالة السيرفر نفسها (عربي وقصيرة) بدل «خطأ غير معروف» */
    if (!code) {
      if (!msg || /failed to fetch|networkerror|load failed/i.test(msg)) return 'لا يوجد اتصال بالإنترنت — اتأكد من الشبكة وجرّب تاني';
      if (/^HTTP \d+$/.test(msg)) return 'تعذر الدخول: السيرفر مردّش — جرّب تاني';
      return 'تعذر الدخول: ' + msg;
    }
    return 'تعذر الدخول: ' + code;
  }
  function waitReadyThenSeed() {
    var tries = 0;
    (function poll() {
      if (Store.readyState && Store.readyState()) { ensureSeed(); return; }
      if (++tries > 60) return;
      setTimeout(poll, 500);
    })();
  }
  if (authOn) {
    var loginScreen = document.getElementById('loginScreen');
    var btnLogin = document.getElementById('btnLogin');
    var passField = document.getElementById('loginPass');
    if (loginScreen && btnLogin && passField) {
      // نستخدم خانة كلمة السر اللي في التصميم نفسه — بدون أي خانة زيادة أو تغيير في الشكل
      passField.value = '';
      passField.setAttribute('placeholder', 'كلمة السر');
      if (!document.getElementById('authErrM')) {
        var errBox = document.createElement('div');
        errBox.id = 'authErrM';
        errBox.style.cssText = 'color:#B42318;font-size:11.5px;font-weight:800;min-height:14px;';
        btnLogin.parentNode.insertBefore(errBox, btnLogin);
      }
      btnLogin.onclick = function () {
        var inp = passField;
        var err = document.getElementById('authErrM');
        if (!inp.value) { err.textContent = 'اكتب كلمة السر'; return; }
        err.style.color = '#425B76';
        err.textContent = 'جارٍ الدخول...';
        Store.signIn(POS_EMAIL, inp.value).then(function () {
          err.textContent = '';
          inp.value = '';
          loginScreen.classList.add('hidden');
          renderAll();
        }).catch(function (e) {
          err.style.color = '#B42318';
          err.textContent = mgrAuthError(e);
        });
      };
    }
    Store.onAuth = function (u) {
      authSigned = !!u;
      if (u) {
        var ls = document.getElementById('loginScreen');
        if (ls && Store.readyState && Store.readyState()) ls.classList.add('hidden');
        waitReadyThenSeed();
      }
    };
  }

  window.__mbridge = {
    Store: Store, reconcile: reconcile, openAddItem: openAddItem, openEditItem: openEditItem, openItemDetails: openItemDetails, toggleHide: toggleHide,
    openReceive: openReceive, openAdjust: openAdjust, seed: seed
  };

  renderAll();
})();
