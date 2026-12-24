/* =====================================================================
   سجل عمليات المدير — تحميل عند الطلب من /api/audit
   ممنوع يدخل في المزامنة: مفيش أي قراءة غير لما المدير يفتح الشاشة.
   إضافة فقط بكلاسات محمد — مفيش تعديل على التصميم.
   ===================================================================== */
(function () {
  'use strict';
  var CARD = 'posAuditCard';
  var PAGE = 100;

  var ACTIONS = [
    ['', 'كل العمليات'],
    ['login', 'دخول'],
    ['logout', 'خروج'],
    ['password', 'كلمة السر'],
    ['invoices.write', 'فاتورة'],
    ['invoices.delete', 'حذف فاتورة'],
    ['items.write', 'تعديل صنف'],
    ['items.delete', 'حذف صنف'],
    ['stock.write', 'مخزون'],
    ['shifts.write', 'وردية'],
    ['orders.write', 'طلب'],
    ['customers.write', 'عميل'],
    ['prescriptions.read', 'وصفة'],
    ['backup_download', 'نسخة احتياطية (تنزيل)'],
    ['backup_run', 'نسخة احتياطية (تلقائي)']
  ];
  var LABEL = {};
  ACTIONS.forEach(function (a) { LABEL[a[0]] = a[1]; });

  var st = { offset: 0, from: '', to: '', type: '', total: null, loading: false, loaded: false, rows: [] };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function base() { return String(window.__API_BASE__ || '').replace(/\/+$/, ''); }
  function token() { try { return localStorage.getItem('mashal_api_token') || ''; } catch (e) { return ''; } }

  function when(v) {
    if (v == null || v === '') return '—';
    var d = (typeof v === 'number' || /^\d+$/.test(String(v))) ? new Date(Number(v)) : new Date(String(v));
    if (isNaN(d.getTime())) return String(v);
    var p = function (n) { return (n < 10 ? '0' : '') + n; };
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  function status(msg, kind) {
    var s = $('posAuditStatus');
    if (!s) return;
    s.textContent = msg || '';
    s.style.color = kind === 'err' ? '#B42318' : (kind === 'ok' ? '#0B7A3B' : '#6B7280');
  }

  function rowsOf(j) {
    if (!j) return [];
    if (Array.isArray(j)) return j;
    if (Array.isArray(j.rows)) return j.rows;
    if (Array.isArray(j.items)) return j.items;
    if (j.data && Array.isArray(j.data.rows)) return j.data.rows;
    if (j.data && Array.isArray(j.data)) return j.data;
    return [];
  }
  function totalOf(j) {
    if (!j || Array.isArray(j)) return null;
    var t = j.total != null ? j.total : (j.data && j.data.total != null ? j.data.total : null);
    return t == null ? null : Number(t);
  }

  function fetchPage(cb) {
    if (st.loading) return;
    st.loading = true;
    status('بيتم تحميل السجل...');
    var q = ['limit=' + PAGE, 'offset=' + st.offset];
    if (st.from) q.push('from=' + encodeURIComponent(st.from));
    if (st.to) q.push('to=' + encodeURIComponent(st.to));
    if (st.type) q.push('type=' + encodeURIComponent(st.type));
    fetch(base() + '/api/audit?' + q.join('&'), { headers: { authorization: 'Bearer ' + token() } })
      .then(function (r) {
        if (r.status === 404) { st.loading = false; status('السجل لسه مش متاح على السيرفر — الـ/api/audit لسه بيتبني.', 'err'); return null; }
        if (r.status === 401 || r.status === 403) { st.loading = false; status('مش مسموح — سجل العمليات للمدير بس.', 'err'); return null; }
        if (!r.ok) { st.loading = false; status('السيرفر رجّع خطأ (' + r.status + ') — جرّب تحديث.', 'err'); return null; }
        return r.json();
      })
      .then(function (j) {
        if (j === null) return;
        st.loading = false;
        st.loaded = true;
        st.rows = rowsOf(j);
        st.total = totalOf(j);
        render();
        status(st.rows.length ? ('اتحمّل ' + st.rows.length + ' عملية' + (st.total != null ? ' من ' + st.total : '') + '.') : 'مفيش عمليات في الفترة دي.', 'ok');
      })
      .catch(function (e) {
        st.loading = false;
        status('تعذر التحميل: ' + (e && e.message ? e.message : e), 'err');
      });
  }

  function render() {
    var box = $('posAuditBody');
    if (!box) return;
    if (!st.rows.length) { box.innerHTML = '<div class="row-meta">مفيش عمليات مطابقة.</div>'; return; }
    var h = '<div style="overflow-x:auto;"><table style="width:100%;border-collapse:collapse;font-size:11px;">' +
      '<thead><tr>' +
      '<th style="text-align:right;padding:5px 4px;color:#6B7280;font-weight:800;">الوقت</th>' +
      '<th style="text-align:right;padding:5px 4px;color:#6B7280;font-weight:800;">العملية</th>' +
      '<th style="text-align:right;padding:5px 4px;color:#6B7280;font-weight:800;">المستخدم</th>' +
      '<th style="text-align:right;padding:5px 4px;color:#6B7280;font-weight:800;">التفاصيل</th>' +
      '<th style="text-align:right;padding:5px 4px;color:#6B7280;font-weight:800;">الحالة</th>' +
      '</tr></thead><tbody>';
    st.rows.forEach(function (r) {
      var act = String(r.action || '');
      var ok = !(r.allowed === 0 || r.allowed === false || r.allowed === '0');
      var pill = ok ? '<span class="pill st-5">تم</span>' : '<span class="pill st-6">مرفوض</span>';
      h += '<tr style="border-top:1px solid #EEF2F7;">' +
        '<td style="padding:5px 4px;white-space:nowrap;">' + esc(when(r.ts)) + '</td>' +
        '<td style="padding:5px 4px;white-space:nowrap;font-weight:800;color:#091326;">' + esc(LABEL[act] || act) + '</td>' +
        '<td style="padding:5px 4px;white-space:nowrap;">' + esc(r.user_id || r.user || r.name || '—') + '</td>' +
        '<td style="padding:5px 4px;">' + esc(r.detail || '') + '</td>' +
        '<td style="padding:5px 4px;">' + pill + '</td>' +
        '</tr>';
    });
    h += '</tbody></table></div>';
    box.innerHTML = h;

    var pg = $('posAuditPager');
    if (pg) {
      var hasNewer = st.offset > 0;
      var hasOlder = st.total != null ? (st.offset + st.rows.length) < st.total : st.rows.length === PAGE;
      pg.innerHTML = '';
      var b1 = document.createElement('button');
      b1.type = 'button'; b1.className = 'btn-main btn-outline';
      b1.style.cssText = 'width:auto;min-height:38px;padding:0 14px;font-size:12.5px;margin-inline-end:6px;';
      b1.textContent = 'أحدث';
      b1.disabled = !hasNewer;
      b1.style.opacity = hasNewer ? '1' : '.45';
      b1.addEventListener('click', function () { st.offset = Math.max(0, st.offset - PAGE); fetchPage(); });
      var b2 = document.createElement('button');
      b2.type = 'button'; b2.className = 'btn-main btn-outline';
      b2.style.cssText = 'width:auto;min-height:38px;padding:0 14px;font-size:12.5px;';
      b2.textContent = 'أقدم';
      b2.disabled = !hasOlder;
      b2.style.opacity = hasOlder ? '1' : '.45';
      b2.addEventListener('click', function () { st.offset = st.offset + PAGE; fetchPage(); });
      pg.appendChild(b1); pg.appendChild(b2);
    }
  }

  function openLog() {
    var panel = $('posAuditPanel');
    if (panel) panel.style.display = 'block';
    var openBtn = $('posAuditOpen');
    if (openBtn) openBtn.style.display = 'none';
    if (!st.loaded) { st.offset = 0; fetchPage(); }
  }

  function mount() {
    var scr = $('scr-reports');
    if (!scr || $(CARD)) return;
    var card = document.createElement('div');
    card.className = 'card';
    card.id = CARD;
    card.innerHTML =
      '<div class="card-title"><span>سجل العمليات</span></div>' +
      '<div class="row-meta" style="margin-bottom:6px;">كل حركة على النظام: مين عملها وإمتى وهل اتحسبت ولا اترفضت. بيتحمّل لما تفتحه بس — مش داخل في المزامنة.</div>' +
      '<button type="button" class="btn-main btn-navy" id="posAuditOpen">عرض السجل</button>' +
      '<div id="posAuditPanel" style="display:none;margin-top:8px;">' +
      '  <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">' +
      '    <div><label class="fld-label">من تاريخ</label><input class="fld-input" type="date" id="posAuditFrom" /></div>' +
      '    <div><label class="fld-label">إلى تاريخ</label><input class="fld-input" type="date" id="posAuditTo" /></div>' +
      '  </div>' +
      '  <div style="margin-top:8px;"><label class="fld-label">نوع العملية</label><select class="fld-input" id="posAuditType">' +
      ACTIONS.map(function (a) { return '<option value="' + esc(a[0]) + '">' + esc(a[1]) + '</option>'; }).join('') +
      '  </select></div>' +
      '  <button type="button" class="btn-main btn-green" id="posAuditRefresh" style="margin-top:8px;">تحديث السجل</button>' +
      '  <div id="posAuditStatus" class="row-meta" style="margin-top:6px;min-height:16px;"></div>' +
      '  <div id="posAuditBody" style="margin-top:6px;"></div>' +
      '  <div id="posAuditPager" style="margin-top:8px;"></div>' +
      '</div>';
    scr.appendChild(card);

    $('posAuditOpen').addEventListener('click', openLog);
    $('posAuditRefresh').addEventListener('click', function () {
      st.from = $('posAuditFrom') ? $('posAuditFrom').value : '';
      st.to = $('posAuditTo') ? $('posAuditTo').value : '';
      st.type = $('posAuditType') ? $('posAuditType').value : '';
      st.offset = 0;
      fetchPage();
    });
  }

  function boot() {
    var tries = 0;
    var iv = setInterval(function () {
      tries++;
      mount();
      if ($(CARD) || tries > 40) clearInterval(iv);
    }, 400);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();

  window.POSAudit = { open: openLog, fetch: fetchPage, state: st };
})();
