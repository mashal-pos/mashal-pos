/* =====================================================================
   النسخ الاحتياطي والاستيراد — واجهة المدير
   إضافة فقط بكلاسات محمد — من غير أي تعديل على التصميم.
   ===================================================================== */
(function () {
  'use strict';
  var CARD_ID = 'posBackupCard';

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function stamp() {
    var d = new Date();
    return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + '-' + pad(d.getHours()) + pad(d.getMinutes());
  }
  function btn(label, cls) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn-main ' + (cls || 'btn-navy');
    b.style.cssText = 'margin:6px 0;width:100%;';
    b.textContent = label;
    return b;
  }

  function allowed() {
    if (window.POSPerms && !POSPerms.can('backup')) {
      if (window.POSUser && POSUser.logBlocked) POSUser.logBlocked('النسخ الاحتياطي والاستيراد', 'محاولة من شاشة الصلاحيات');
      else status('مش مسموح لك بالنسخ الاحتياطي — الصلاحية دي للمدير بس.', 'err');
      return false;
    }
    return true;
  }

  function download() {
    if (!allowed()) return;
    try {
      Promise.resolve(window.Store.exportBackup()).then(function (res) {
        var json = typeof res === 'string' ? res : JSON.stringify(res, null, 2);
        if (!json || json === 'null' || json === '{}') {
          status('تعذر إنشاء النسخة: مفيش بيانات راجعة من السيرفر.', 'err');
          return;
        }
        var blob = new Blob([json], { type: 'application/json;charset=utf-8' });
        var a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'mashal-backup-' + stamp() + '.json';
        document.body.appendChild(a);
        a.click();
        setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
        status('تم تنزيل النسخة الاحتياطية (' + Math.max(1, Math.round(json.length / 1024)) + ' كيلوبايت).', 'ok');
      }).catch(function (e) {
        status('تعذر إنشاء النسخة: ' + (e && e.message ? e.message : e), 'err');
      });
    } catch (e) {
      status('تعذر إنشاء النسخة: ' + (e && e.message ? e.message : e), 'err');
    }
  }

  function status(msg, kind) {
    var s = document.getElementById('posBackupStatus');
    if (!s) return;
    s.textContent = msg;
    s.style.color = kind === 'err' ? '#B42318' : (kind === 'ok' ? '#0B7A3B' : '#333');
  }

  function preview(file) {
    var box = document.getElementById('posBackupPreview');
    if (!box) return;
    var fr = new FileReader();
    fr.onload = function () {
      var data = null;
      try { data = JSON.parse(String(fr.result)); } catch (e) { data = null; }
      if (!data || typeof data !== 'object') { box.innerHTML = ''; status('الملف مش نسخة احتياطية صالحة (مش JSON).', 'err'); return; }
      var n = function (k) { return Array.isArray(data[k]) ? data[k].length : 0; };
      if (!n('items') && !n('invoices') && !n('orders')) { box.innerHTML = ''; status('الملف مفيهوش أصناف ولا فواتير ولا طلبات.', 'err'); return; }
      box.innerHTML = '<div class="card" style="margin-top:8px;">' +
        '<div class="card-title"><span>معاينة قبل الاستيراد</span></div>' +
        '<div class="perm-row"><span>الأصناف</span><span class="pill st-5">' + n('items') + '</span></div>' +
        '<div class="perm-row"><span>الفواتير</span><span class="pill st-5">' + n('invoices') + '</span></div>' +
        '<div class="perm-row"><span>الطلبات</span><span class="pill st-5">' + n('orders') + '</span></div>' +
        '<div class="perm-row"><span>المستخدمون</span><span class="pill st-5">' + n('users') + '</span></div>' +
        '<div style="font-size:11px;font-weight:800;color:#B42318;margin:6px 0;">الاستيراد بيحدّث السجلات اللي بنفس الرقم — مابيمسحش أي بيانات موجودة.</div>' +
        '</div>';
      var ok = btn('تأكيد الاستيراد', 'btn-green');
      ok.id = 'posBackupConfirm';
      ok.addEventListener('click', function () {
        try {
          window.Store.write(data);
          box.innerHTML = '';
          status('تم الاستيراد — البيانات بتتزامن دلوقتي مع السيرفر.', 'ok');
        } catch (e) {
          status('الاستيراد فشل: ' + (e && e.message ? e.message : e), 'err');
        }
      });
      var cancel = btn('إلغاء', 'btn-outline');
      cancel.addEventListener('click', function () { box.innerHTML = ''; status('اتلغى الاستيراد — مفيش أي تغيير.', 'ok'); });
      box.appendChild(ok);
      box.appendChild(cancel);
      status('الملف اتقرأ. راجع الأرقام وبعدين أكّد.', 'ok');
    };
    fr.onerror = function () { status('مش قادر أقرأ الملف.', 'err'); };
    fr.readAsText(file);
  }

  function build() {
    var host = document.getElementById('scr-perms');
    if (!host || document.getElementById(CARD_ID)) return;
    var card = document.createElement('div');
    card.className = 'card';
    card.id = CARD_ID;
    card.innerHTML = '<div class="card-title"><span>النسخ الاحتياطي والاستيراد</span></div>' +
      '<div style="font-size:11px;font-weight:700;color:#555;margin-bottom:6px;">نزّل نسخة كاملة من بيانات الصيدلية على جهازك، أو استرجع من ملف نسخة قديمة.</div>';
    var dl = btn('⬇️ تنزيل نسخة احتياطية', 'btn-navy');
    dl.id = 'posBackupDownload';
    dl.addEventListener('click', download);
    var pick = btn('⬆️ استيراد من ملف', 'btn-outline');
    pick.id = 'posBackupPick';
    var file = document.createElement('input');
    file.type = 'file';
    file.accept = '.json,application/json';
    file.style.display = 'none';
    file.id = 'posBackupFile';
    file.addEventListener('change', function () {
      if (file.files && file.files[0]) { if (allowed()) preview(file.files[0]); }
      file.value = '';
    });
    pick.addEventListener('click', function () { file.click(); });
    var st = document.createElement('div');
    st.id = 'posBackupStatus';
    st.style.cssText = 'font-size:11.5px;font-weight:800;margin-top:6px;min-height:14px;';
    var pv = document.createElement('div');
    pv.id = 'posBackupPreview';
    card.appendChild(dl); card.appendChild(pick); card.appendChild(file);
    card.appendChild(st); card.appendChild(pv);
    host.appendChild(card);
  }

  window.POSBackup = { build: build, download: download };
  setInterval(build, 900);
  if (document.readyState !== 'loading') build(); else document.addEventListener('DOMContentLoaded', build);
})();
