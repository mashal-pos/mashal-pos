/* =====================================================================
   تحذير التعارض الدوائي — الكاشير (إضافة فقط، مفيش تعديل على تصميم محمد)
   المصدر: DDInter 2.0 (https://ddinter.scbdd.com) — ترخيص CC BY-NC-SA 4.0 (غير تجاري)
   تاريخ سحب البيانات: 2026-12-24 — الجدول: /interactions.json (بيتكاش مع الـService Worker)
   القاعدة: 160,235 زوج مواد فعالة. لو الصنف ملوش مادة فعالة مسجلة → مفيش فحص ومفيش كلام إنه سليم.
   ===================================================================== */
(function () {
  'use strict';

  var LEVEL_AR = { 3: 'خطير', 2: 'متوسط', 1: 'بسيط', 0: 'غير محدد' };
  var LEVEL_CLR = { 3: '#B42318', 2: '#B45309', 1: '#2374B8', 0: '#425B76' };
  var ADVICE = {
    3: 'تعارض خطير — متصرفش الدواين مع بعض قبل ما تراجع الطبيب. الطبيب يحدد البديل أو الجرعة والمتابعة.',
    2: 'تعارض متوسط — راجع الجرعة والتوقيت، ونبّه العميل بالأعراض اللي لازم يتابعها.',
    1: 'تعارض بسيط — عادةً مش خطير، بس نبّه العميل واتابع.',
    0: 'فيه تعارض مسجل بدرجة غير محددة في المصدر — راجع الحالة قبل الصرف.'
  };

  var ALIAS = {
    "aspirin": "acetylsalicylic acid",
    "paracetamol": "acetaminophen",
    "frusemide": "furosemide",
    "salbutamol": "albuterol",
    "rifampicin": "rifampin",
    "adrenaline": "epinephrine",
    "noradrenaline": "norepinephrine",
    "amoxycillin": "amoxicillin",
    "pethidine": "meperidine",
    "lignocaine": "lidocaine",
    "glyceryl trinitrate": "nitroglycerin",
    "oestradiol": "estradiol",
    "ethinyloestradiol": "ethinyl estradiol",
    "thyroxine": "levothyroxine",
    "levothyroxine sodium": "levothyroxine",
    "vitamin c": "ascorbic acid",
    "vitamin b1": "thiamine",
    "vitamin b6": "pyridoxine",
    "vitamin b12": "cyanocobalamin",
    "vitamin d": "cholecalciferol",
    "vitamin d3": "cholecalciferol",
    "vitamin k": "phytonadione",
    "vitamin a": "retinol",
    "vitamin e": "alpha-tocopherol",
    "cotrimoxazole": "sulfamethoxazole",
    "co-trimoxazole": "sulfamethoxazole",
    "septrin": "sulfamethoxazole",
    "amoxyclav": "amoxicillin",
    "augmentin": "amoxicillin",
    "panadol": "acetaminophen",
    "cataflam": "diclofenac",
    "voltaren": "diclofenac",
    "brufen": "ibuprofen",
    "glucophage": "metformin",
    "concor": "bisoprolol",
    "norvasc": "amlodipine",
    "zestril": "lisinopril",
    "lasix": "furosemide",
    "aldactone": "spironolactone",
    "warfarin sodium": "warfarin",
    "sodium valproate": "valproic acid",
    "valproate": "valproic acid",
    "carbamazepine": "carbamazepine",
    "amiodarone": "amiodarone",
    "digoxin": "digoxin",
    "theophylline": "theophylline",
    "ciprofloxacin": "ciprofloxacin",
    "erythromycin": "erythromycin",
    "clarithromycin": "clarithromycin",
    "azithromycin": "azithromycin",
    "ketoconazole": "ketoconazole",
    "itraconazole": "itraconazole",
    "fluconazole": "fluconazole",
    "simvastatin": "simvastatin",
    "atorvastatin": "atorvastatin",
    "clopidogrel": "clopidogrel",
    "heparin": "heparin",
    "enoxaparin": "enoxaparin",
    "prednisolone": "prednisolone",
    "prednisone": "prednisone",
    "dexamethasone": "dexamethasone",
    "methotrexate": "methotrexate",
    "allopurinol": "allopurinol",
    "phenytoin": "phenytoin",
    "phenobarbital": "phenobarbital",
    "phenobarbitone": "phenobarbital",
    "tramadol": "tramadol",
    "codeine": "codeine",
    "morphine": "morphine",
    "sildenafil": "sildenafil",
    "nitrofurantoin": "nitrofurantoin",
    "metronidazole": "metronidazole",
    "tetracycline": "tetracycline",
    "doxycycline": "doxycycline",
    "lithium carbonate": "lithium",
    "potassium chloride": "potassium chloride"
  };

  var DATA = null, LOADING = null, warnedNoTable = false;

  function catalog() { try { return (typeof CATALOG !== 'undefined' && CATALOG) ? CATALOG : []; } catch (e) { return []; } }
  function cart() { try { return (typeof current === 'function') ? current() : null; } catch (e) { return null; } }

  function load() {
    if (DATA) return Promise.resolve(DATA);
    if (LOADING) return LOADING;
    LOADING = fetch('/interactions.json', { cache: 'force-cache' }).then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    }).then(function (j) {
      var drugs = j.drugs || [];
      var index = {};
      drugs.forEach(function (n, i) { index[n] = i; });
      var byDrug = {};
      String(j.pairs || '').split(';').forEach(function (p) {
        if (!p) return;
        var t = p.split(',');
        var a = +t[0], b = +t[1], l = +t[2];
        (byDrug[a] = byDrug[a] || []).push(b * 4 + l);
        (byDrug[b] = byDrug[b] || []).push(a * 4 + l);
      });
      DATA = { meta: j.meta || {}, drugs: drugs, index: index, byDrug: byDrug };
      return DATA;
    }).catch(function (e) { LOADING = null; throw e; });
    return LOADING;
  }

  function resolve(name, D) {
    var n = String(name || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (!n) return null;
    /* أسماء شائعة في مصر/بريطانيا مش هي أسماء DDInter (اللي بيستخدم الاسم الدولي) */
    if (ALIAS[n] && D.index[ALIAS[n]] != null) return D.index[ALIAS[n]];
    if (D.index[n] != null) return D.index[n];
    var base = n.replace(/\([^)]*\)/g, '').trim();
    if (base && D.index[base] != null) return D.index[base];
    for (var i = 0; i < D.drugs.length; i++) {
      var d = D.drugs[i];
      if (d.indexOf(base || n) === 0 && (d.length === (base || n).length || /[\s(]/.test(d.charAt((base || n).length)))) return i;
    }
    return null;
  }

  function levelOf(D, ai, bi) {
    var list = D.byDrug[ai];
    if (!list) return null;
    var best = null;
    for (var i = 0; i < list.length; i++) {
      if ((list[i] >> 2) === bi) {
        var l = list[i] & 3;
        if (best == null || l > best) best = l;
      }
    }
    return best;
  }

  /* كل مادة فعالة في السلة، مع اسم الصنف اللي جاية منه */
  function cartIngredients() {
    var b = cart();
    if (!b || !b.items || !b.items.length) return [];
    var cat = catalog(), out = [];
    b.items.forEach(function (it) {
      var d = cat.filter(function (x) { return x.id === it.id; })[0];
      if (!d) return;
      var raw = String(d.active || '').trim();
      if (!raw) return;
      raw.split(/[+\/,]|\s+and\s+/i).forEach(function (one) {
        one = one.trim();
        if (!one) return;
        out.push({ code: d.code, name: d.ar, ing: one });
      });
    });
    return out;
  }

  function findConflicts(D) {
    var list = cartIngredients(), out = [];
    for (var i = 0; i < list.length; i++) {
      for (var j = i + 1; j < list.length; j++) {
        if (list[i].code === list[j].code) continue;
        var ai = resolve(list[i].ing, D), bi = resolve(list[j].ing, D);
        if (ai == null || bi == null || ai === bi) continue;
        var lv = levelOf(D, ai, bi);
        if (lv == null) continue;
        out.push({ a: list[i], b: list[j], level: lv });
      }
    }
    return out.sort(function (x, y) { return y.level - x.level; });
  }

  /* ---------- شاشة الإنذار ---------- */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function showWarning(conflicts, onConfirm) {
    var old = document.getElementById('posDdiOv');
    if (old) old.remove();
    var ov = document.createElement('div');
    ov.id = 'posDdiOv';
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(9,19,26,0.86);z-index:9000;display:flex;align-items:center;justify-content:center;padding:14px;';
    var rows = conflicts.map(function (c) {
      var col = LEVEL_CLR[c.level] || '#425B76';
      return '<div style="border:1px solid #E5E7EB;border-right:5px solid ' + col + ';border-radius:10px;padding:9px 10px;margin-bottom:8px;background:#fff;">' +
        '<div style="font-size:13px;font-weight:900;color:#091326;">' + esc(c.a.name) + ' + ' + esc(c.b.name) + '</div>' +
        '<div style="font-size:11.5px;color:#425B76;margin-top:3px;">المادة الفعالة: ' + esc(c.a.ing) + ' × ' + esc(c.b.ing) + '</div>' +
        '<div style="font-size:12px;font-weight:900;color:' + col + ';margin-top:5px;">درجة الخطورة: ' + (LEVEL_AR[c.level] || '—') + '</div>' +
        '<div style="font-size:12px;color:#333;margin-top:4px;line-height:1.6;">' + esc(ADVICE[c.level] || ADVICE[0]) + '</div>' +
        '</div>';
    }).join('');
    ov.innerHTML =
      '<div style="background:#F7F9FC;border-radius:14px;max-width:440px;width:100%;max-height:92vh;overflow:auto;padding:14px;direction:rtl;font-family:\'Noto Kufi Arabic\',Tahoma,Arial,sans-serif;">' +
      '<div style="font-size:17px;font-weight:900;color:#B42318;text-align:center;">⚠️ تعارض دوائي — البيع متوقف</div>' +
      '<div style="font-size:12px;color:#425B76;text-align:center;margin:4px 0 10px;">لازم مراجعة الحالة قبل إتمام الفاتورة</div>' +
      rows +
      '<label style="display:flex;gap:8px;align-items:center;font-size:12.5px;font-weight:800;color:#091326;margin:10px 0;">' +
      '<input type="checkbox" id="posDdiAck" style="width:18px;height:18px;" /> راجعت الحالة مع الصيدلي ومسؤول عن إتمام البيع</label>' +
      '<div style="display:flex;gap:8px;">' +
      '<button type="button" id="posDdiOk" disabled style="flex:1;height:42px;border:0;border-radius:10px;background:#B42318;color:#fff;font-size:14px;font-weight:900;opacity:.45;">أكد — كمّل البيع</button>' +
      '<button type="button" id="posDdiBack" style="flex:1;height:42px;border:1px solid #C7D2DE;border-radius:10px;background:#fff;color:#091326;font-size:14px;font-weight:900;">رجوع للسلة</button>' +
      '</div>' +
      '<div style="font-size:10.5px;color:#6B7C93;margin-top:8px;text-align:center;">المصدر: DDInter 2.0 — قاعدة مفتوحة للتفاعلات الدوائية</div>' +
      '</div>';
    document.body.appendChild(ov);
    var ack = document.getElementById('posDdiAck');
    var ok = document.getElementById('posDdiOk');
    ack.onchange = function () {
      ok.disabled = !ack.checked;
      ok.style.opacity = ack.checked ? '1' : '.45';
    };
    ok.onclick = function () { ov.remove(); onConfirm(); };
    document.getElementById('posDdiBack').onclick = function () { ov.remove(); };
  }

  /* ---------- الحراسة قبل الحفظ ---------- */
  function guard(orig, self, args) {
    var proceed = function () { return orig.apply(self, args); };
    var list = cartIngredients();
    if (!list.length) return proceed();
    load().then(function (D) {
      var c = findConflicts(D);
      if (!c.length) return proceed();
      showWarning(c, proceed);
    }).catch(function () {
      if (!warnedNoTable) {
        warnedNoTable = true;
        try { if (typeof notify === 'function') notify('تنبيه: جدول التعارضات مش محمّل على الجهاز — اتعمل حفظ من غير فحص'); } catch (e) {}
      }
      proceed();
    });
  }

  function wrap() {
    if (typeof window.handleAction === 'function' && !window.handleAction.__ddi) {
      var o = window.handleAction;
      var w = function (act) {
        if (act === 'save') return guard(o, this, arguments);
        return o.apply(this, arguments);
      };
      w.__ddi = true;
      window.handleAction = w;
    }
    if (window.__bridge && typeof window.__bridge.bridgeSave === 'function' && !window.__bridge.bridgeSave.__ddi) {
      var ob = window.__bridge.bridgeSave;
      var wb = function () { return guard(ob, this, arguments); };
      wb.__ddi = true;
      window.__bridge.bridgeSave = wb;
    }
  }

  wrap();
  setTimeout(wrap, 700); setTimeout(wrap, 2200);
  /* تحميل الجدول في الخلفية عشان يبقى جاهز أوفلاين */
  setTimeout(function () { load().catch(function () {}); }, 3000);

  window.POSDrugCheck = {
    load: load, findConflicts: findConflicts, cartIngredients: cartIngredients,
    checkNow: function () {
      return load().then(function (D) { return findConflicts(D); });
    }
  };
})();
