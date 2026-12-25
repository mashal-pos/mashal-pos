/* =====================================================================
   تقرير نهاية الوردية — كارت جوه تبويب التقارير (المدير)
   التقرير نفسه بيتولد على السيرفر لحظة قفل الوردية (cf/worker.js)،
   والكارت ده بس بيتحكم في: الإيميلات المستلمة، التشغيل، والتوقيت،
   وبيعرض آخر التقارير بلينك يفتح التقرير.
   ===================================================================== */
(function () {
  'use strict';
  if (window.__DATA_MODE__ !== 'api') return;

  var BASE = window.__API_BASE__ || '';
  var TOKEN_KEY = 'mashal_api_token';
  var state = { cfg: null, reports: [], service: '', loaded: false, err: '' };

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return (Number(n) || 0).toFixed(2); }
  function tok() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }

  function api(path, opts) {
    opts = opts || {};
    var headers = { 'content-type': 'application/json' };
    if (tok()) headers.authorization = 'Bearer ' + tok();
    return fetch(BASE + path, {
      method: opts.method || 'GET', headers: headers,
      body: opts.body ? JSON.stringify(opts.body) : undefined
    }).then(function (r) {
      return r.text().then(function (t) {
        var b = null;
        try { b = t ? JSON.parse(t) : null; } catch (e) { b = null; }
        if (!r.ok) { var err = new Error((b && b.error) || ('HTTP ' + r.status)); err.status = r.status; throw err; }
        return b;
      });
    });
  }
  function op(action, payload) {
    var body = { action: action };
    Object.keys(payload || {}).forEach(function (k) { body[k] = payload[k]; });
    return api('/api/op', { method: 'POST', body: body });
  }
  function toast(msg, ok) {
    if (window.POSBridge && POSBridge.toast) return POSBridge.toast(msg);
    var t = document.createElement('div');
    t.textContent = msg;
    t.style.cssText = 'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);background:' + (ok === false ? '#B42318' : '#091326') +
      ';color:#fff;padding:10px 18px;border-radius:10px;font-size:13px;font-weight:800;z-index:99999;max-width:90vw;';
    document.body.appendChild(t);
    setTimeout(function () { t.remove(); }, 3400);
  }
  function emailStateChip(st) {
    var map = {
      sent: ['اتبعت', '#0B7A3B'], queued: ['في الطريق', '#6B7280'], failed: ['فشل', '#B42318'],
      no_service: ['مستني خدمة الإرسال', '#B45309'], no_recipients: ['مفيش إيميل', '#B45309'],
      held: ['متوقف على الميعاد', '#6B7280'], none: ['—', '#6B7280']
    };
    var m = map[st] || ['—', '#6B7280'];
    return '<span style="font-size:10.5px;font-weight:800;color:' + m[1] + ';border:1px solid ' + m[1] + '33;background:' + m[1] + '11;border-radius:20px;padding:2px 8px;">' + esc(m[0]) + '</span>';
  }

  function render() {
    var box = $('posShiftReportBody'); if (!box) return;
    var c = state.cfg || { emails: [], enabled: true, mode: 'close', time: '00:00' };
    var warn = '';
    if (!state.service) {
      warn = '<div style="background:#FFF7E6;border:1px solid #F0C36D;border-radius:10px;padding:8px;margin:8px 0;font-size:11.5px;font-weight:800;color:#8A5A00;">' +
        'خدمة الإرسال بالإيميل لسه مش متظبطة على السيرفر. التقرير بيتحفظ والإشعار بيوصل عادي، وأول ما مفتاح الخدمة يتحط الإيميل يشتغل لوحده.</div>';
    }
    if (state.err) warn += '<div class="row-meta" style="color:#B42318;font-weight:800;">' + esc(state.err) + '</div>';

    var rows = (state.reports || []).map(function (r) {
      return '<div class="perm-row" style="display:flex;gap:6px;align-items:center;flex-wrap:wrap;padding:6px 0;border-bottom:1px solid #EEF0F3;">' +
        '<span style="font-weight:800;font-size:11.5px;">' + esc(String(r.closed_at || '').slice(0, 16)) + '</span>' +
        '<span style="font-size:11.5px;">' + esc(r.shift_id || '') + '</span>' +
        '<span class="num" style="font-size:11.5px;">مبيعات ' + money(r.sales) + ' · ربح ' + money(r.profit) + '</span>' +
        emailStateChip(r.email_state) +
        (r.link ? '<a href="' + esc(r.link) + '" target="_blank" rel="noopener" style="margin-inline-start:auto;font-size:11.5px;font-weight:900;color:#091326;text-decoration:underline;">فتح</a>' : '') +
        '<button type="button" class="chip" data-resend="' + esc(r.report_id) + '" style="font-size:10.5px;">ابعت تاني</button>' +
        '</div>';
    }).join('') || '<div class="row-meta">مفيش تقارير لسه. أول تقرير هيظهر هنا لحظة ما تقفل أول وردية.</div>';

    box.innerHTML =
      '<div class="row-meta" style="margin-bottom:6px;">بيتولد تلقائي على السيرفر من بيانات القاعدة لحظة قفل الوردية، جواه قسم لكل فرع، وبيتحفظ هنا ويتفتح بلينك جاهز للطباعة.</div>' +
      warn +
      '<div class="fld-label">إيميلات التقرير (بفاصلة بين كل عنوان)</div>' +
      '<input class="fld-input" id="posSrEmails" dir="ltr" placeholder="name@gmail.com, name2@gmail.com" value="' + esc((c.emails || []).join(', ')) + '" />' +
      '<div class="two" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;">' +
      '<div><div class="fld-label">وقت الإرسال</div><select class="fld-input" id="posSrMode">' +
      '<option value="close"' + (c.mode === 'close' ? ' selected' : '') + '>لحظة قفل الوردية</option>' +
      '<option value="daily"' + (c.mode === 'daily' ? ' selected' : '') + '>ميعاد ثابت كل يوم</option>' +
      '</select></div>' +
      '<div><div class="fld-label">الميعاد (لو ثابت)</div><input class="fld-input" id="posSrTime" type="time" value="' + esc(c.time || '00:00') + '" /></div>' +
      '</div>' +
      '<div class="perm-row" style="display:flex;align-items:center;gap:8px;margin-top:8px;">' +
      '<input type="checkbox" id="posSrEnabled" ' + (c.enabled ? 'checked' : '') + ' style="width:18px;height:18px;" />' +
      '<label for="posSrEnabled" style="font-size:12px;font-weight:800;">التقرير شغال</label></div>' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;">' +
      '<button type="button" class="btn-main btn-green" id="posSrSave" style="min-height:40px;font-size:12.5px;">حفظ الإعدادات</button>' +
      '<button type="button" class="chip" id="posSrPreview" style="min-height:40px;">اعمل تقرير الوردية المفتوحة دلوقتي</button>' +
      '</div>' +
      '<div class="card-title" style="margin:12px 0 2px;font-size:12.5px;">آخر التقارير</div>' +
      '<div id="posSrList">' + rows + '</div>';

    if ($('posSrSave')) $('posSrSave').onclick = save;
    if ($('posSrPreview')) $('posSrPreview').onclick = preview;
    Array.prototype.slice.call(box.querySelectorAll('[data-resend]')).forEach(function (b) {
      b.onclick = function () { resend(b.getAttribute('data-resend'), b); };
    });
  }

  function save() {
    var emails = (($('posSrEmails') || {}).value || '').trim();
    var mode = (($('posSrMode') || {}).value) || 'close';
    var time = (($('posSrTime') || {}).value) || '00:00';
    var enabled = !!($('posSrEnabled') || {}).checked;
    op('report.config', { config: { emails: emails, mode: mode, time: time, enabled: enabled } })
      .then(function (r) {
        state.cfg = (r && r.config) || state.cfg;
        toast('اتحفظت إعدادات التقرير');
        render();
        load();
      })
      .catch(function (e) { toast('تعذر الحفظ: ' + (e.message || ''), false); });
  }
  function preview() {
    var b = $('posSrPreview'); if (b) { b.disabled = true; b.textContent = 'بجهّز…'; }
    var branch = 1;
    try { var m = document.querySelector('.seg-btn.active[data-shift-branch]'); if (m) branch = Number(m.getAttribute('data-shift-branch')); } catch (e) {}
    op('report.build', { branch_id: branch })
      .then(function (r) {
        if (b) { b.disabled = false; b.textContent = 'اعمل تقرير الوردية المفتوحة دلوقتي'; }
        if (r && r.link) { window.open(r.link, '_blank'); toast('التقرير اتولد'); load(); }
        else toast('التقرير اتولد', true);
      })
      .catch(function (e) {
        if (b) { b.disabled = false; b.textContent = 'اعمل تقرير الوردية المفتوحة دلوقتي'; }
        toast('تعذر التوليد: ' + (e.message || ''), false);
      });
  }
  function resend(id, btn) {
    if (btn) { btn.disabled = true; btn.textContent = 'بيبعت…'; }
    op('report.send', { report_id: id })
      .then(function (r) {
        if (r && r.ok) toast('الإيميل اتبعت لـ ' + (r.to || []).join('، '));
        else toast('الإرسال ما تمش: ' + ((r && r.error) || ''), false);
        load();
      })
      .catch(function (e) {
        toast('الإرسال ما تمش: ' + (e.message || ''), false);
        if (btn) { btn.disabled = false; btn.textContent = 'ابعت تاني'; }
      });
  }

  var loadTries = 0;
  function load() {
    Promise.all([api('/api/report-config'), api('/api/reports?limit=10')])
      .then(function (res) {
        var c = (res[0] || {});
        state.cfg = c.config || state.cfg;
        state.service = c.service || '';
        state.reports = (res[1] && res[1].reports) || [];
        state.err = '';
        state.loaded = true;
        loadTries = 0;
        render();
      })
      .catch(function (e) {
        if (e && e.status === 401 && loadTries < 20) { loadTries++; setTimeout(load, 1500); return; }
        state.err = (e && (e.status === 403 || e.status === 401)) ? '' : ('تعذر تحميل إعدادات التقرير: ' + (e.message || ''));
        state.loaded = true;
        render();
      });
  }

  /* الإشعارات: نخلي إشعار التقرير يتفتح بالضغط عليه */
  function linkNotifications() {
    var list = $('notifList'); if (!list) return;
    var rows = [];
    try { var d = Store.read() || {}; rows = (d.notifications || []).slice().sort(function (a, b) { return String(b.created_at || '').localeCompare(String(a.created_at || '')); }); } catch (e) { return; }
    Array.prototype.slice.call(list.children).forEach(function (el, i) {
      var n = rows[i]; if (!n || n.type !== 'shift_report' || !n.link) return;
      if (el.getAttribute('data-sr-linked')) return;
      el.setAttribute('data-sr-linked', '1');
      el.style.cursor = 'pointer';
      el.style.borderRightColor = '#C9A227';
      var main = el.querySelector('.row-main') || el;
      var a = document.createElement('div');
      a.style.cssText = 'margin-top:6px;font-size:12px;font-weight:900;color:#091326;text-decoration:underline;';
      a.textContent = 'افتح تقرير الوردية ←';
      main.appendChild(a);
      el.addEventListener('click', function () { window.open(n.link, '_blank'); });
    });
  }
  function watchNotifications() {
    var list = $('notifList'); if (!list || list.__srWatched) return;
    list.__srWatched = true;
    try {
      new MutationObserver(function () { setTimeout(linkNotifications, 60); }).observe(list, { childList: true });
    } catch (e) {}
    linkNotifications();
  }

  function mount() {
    var scr = $('scr-reports'); if (!scr || $('posShiftReportCard')) return;
    var card = document.createElement('div');
    card.className = 'card'; card.id = 'posShiftReportCard';
    card.innerHTML = '<div class="card-title">تقرير نهاية الوردية</div><div id="posShiftReportBody"><div class="row-meta">بحمّل الإعدادات…</div></div>';
    scr.appendChild(card);
    render();
    load();
    watchNotifications();
    if (window.Store && Store.subscribe && !window.__srSub) {
      window.__srSub = true;
      try {
        Store.subscribe(function () {
          setTimeout(watchNotifications, 200);
          if (!state.loaded || state.err || !(state.reports || []).length) setTimeout(load, 300);
        });
      } catch (e) {}
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  setTimeout(mount, 800); setTimeout(mount, 2500);
  window.POSShiftReport = { mount: mount, load: load, render: render };
})();
