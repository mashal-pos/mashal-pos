/* =====================================================================
   ماسح الباركود بالكاميرا (مشترك بين الكاشير وتطبيق العملاء)
   يستخدم ZXing لو متاح، وإلا BarcodeDetector، وإلا رسالة واضحة + إدخال يدوي.
   ===================================================================== */
(function () {
  'use strict';

  var OV_ID = 'posScanOv';
  var reader = null, stream = null, raf = null, detector = null, stopped = false;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function build() {
    var ov = document.createElement('div');
    ov.id = OV_ID;
    ov.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(20,16,14,.92);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;padding:16px;';
    ov.innerHTML =
      '<div style="width:100%;max-width:420px;background:#FBF8F2;border-radius:18px;padding:14px;display:flex;flex-direction:column;gap:10px;">' +
        '<div style="display:flex;justify-content:space-between;align-items:center;">' +
          '<b style="color:#4D3533;font-size:15px;">امسح الباركود بالكاميرا</b>' +
          '<button type="button" id="posScanClose" style="border:0;background:#4D3533;color:#FBF8F2;border-radius:10px;padding:6px 12px;font-size:13px;">إغلاق</button>' +
        '</div>' +
        '<div style="position:relative;border-radius:14px;overflow:hidden;background:#2C2422;aspect-ratio:4/3;">' +
          '<video id="posScanVideo" playsinline muted style="width:100%;height:100%;object-fit:cover;display:block;"></video>' +
          '<div style="position:absolute;inset:18% 8%;border:2px solid #C8A24A;border-radius:12px;pointer-events:none;"></div>' +
        '</div>' +
        '<div id="posScanMsg" style="font-size:12.5px;color:#4D3533;min-height:18px;">وجّه الكاميرا ناحية الباركود…</div>' +
        '<div style="display:flex;gap:8px;">' +
          '<input id="posScanManual" placeholder="أو اكتب الباركود يدويًا" style="flex:1;border:1.5px solid #E3D9C8;border-radius:12px;padding:10px;font-size:14px;background:#fff;color:#2C2422;" />' +
          '<button type="button" id="posScanOk" style="border:0;background:#C8A24A;color:#2C2422;border-radius:12px;padding:10px 16px;font-weight:800;">إضافة</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(ov);
    return ov;
  }

  function stopAll() {
    stopped = true;
    try { if (raf) cancelAnimationFrame(raf); } catch (e) {}
    raf = null;
    try { if (reader && reader.reset) reader.reset(); } catch (e) {}
    reader = null;
    try { if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); } catch (e) {}
    stream = null;
    var ov = document.getElementById(OV_ID);
    if (ov) ov.remove();
  }

  function scan(onCode, opts) {
    opts = opts || {};
    stopAll();
    stopped = false;
    var ov = build();
    var video = document.getElementById('posScanVideo');
    var msg = document.getElementById('posScanMsg');
    var manual = document.getElementById('posScanManual');

    function done(code) {
      code = String(code || '').trim();
      if (!code) return;
      stopAll();
      onCode(code);
    }
    document.getElementById('posScanClose').onclick = function () { stopAll(); };
    document.getElementById('posScanOk').onclick = function () { done(manual.value); };
    manual.addEventListener('keydown', function (e) { if (e.key === 'Enter') done(manual.value); });
    ov.addEventListener('click', function (e) { if (e.target === ov) stopAll(); });

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      msg.textContent = 'المتصفح ده مش بيدعم الكاميرا — اكتب الباركود في الخانة تحت.';
      msg.style.color = '#B42318';
      return;
    }

    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .then(function (st) {
        stream = st;
        video.srcObject = st;
        return video.play().catch(function () {});
      })
      .then(function () {
        msg.textContent = 'وجّه الكاميرا ناحية الباركود…';
        startDecoding(video, msg, done);
      })
      .catch(function (err) {
        var code = (err && err.name) || '';
        msg.style.color = '#B42318';
        msg.textContent = code === 'NotAllowedError'
          ? 'الكاميرا محتاجة إذن — اسمح للمتصفح باستخدام الكاميرا ثم حاول تاني، أو اكتب الباركود تحت.'
          : code === 'NotFoundError'
            ? 'مفيش كاميرا متاحة على الجهاز — اكتب الباركود تحت.'
            : 'تعذر فتح الكاميرا (' + code + ') — اكتب الباركود تحت.';
      });
  }

  function startDecoding(video, msg, done) {
    var cv = document.createElement('canvas');
    var ctx = cv.getContext('2d', { willReadFrequently: true });
    var readerLocal = (window.ZXing && ZXing.BrowserMultiFormatReader) ? new ZXing.BrowserMultiFormatReader() : null;
    var bd = null;
    try { if ('BarcodeDetector' in window) bd = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'code_128', 'upc_a', 'upc_e', 'qr_code'] }); } catch (e) { bd = null; }
    if (!readerLocal && !bd) {
      msg.style.color = '#B42318';
      msg.textContent = 'المتصفح ده مش بيدعم قراءة الباركود — استخدم قارئ USB أو اكتب الباركود تحت.';
      return;
    }
    var busy = false;
    var frames = 0, sawFrame = false;
    var watchdog = setTimeout(function () {
      if (stopped || sawFrame) return;
      msg.style.color = '#B42318';
      msg.textContent = 'الكاميرا مش بتبعت صورة — اقفل وجرّب تاني، أو اكتب الباركود تحت.';
    }, 7000);
    var timer = setInterval(function () {
      if (stopped) { clearInterval(timer); return; }
      if (busy) return;
      if (!video.videoWidth) return;
      sawFrame = true; try { clearTimeout(watchdog); } catch (e) {}
      busy = true;
      cv.width = video.videoWidth; cv.height = video.videoHeight;
      try { ctx.drawImage(video, 0, 0, cv.width, cv.height); } catch (e) { busy = false; return; }
      var finish = function (code) {
        busy = false;
        if (code) { clearInterval(timer); done(code); }
      };
      if (bd) {
        bd.detect(cv).then(function (codes) {
          if (codes && codes.length && codes[0].rawValue) { finish(codes[0].rawValue); return; }
          zx();
        }).catch(function () { zx(); });
      } else { zx(); }
      function zx() {
        if (!readerLocal) { busy = false; return; }
        var url;
        try { url = cv.toDataURL('image/jpeg', 0.92); } catch (e) { busy = false; return; }
        readerLocal.decodeFromImageUrl(url).then(function (res) {
          finish(res && res.text ? res.text : null);
        }).catch(function () { busy = false; });
      }
    }, 420);
    var _stop = stopAll;
    stopAll = function () { try { clearInterval(timer); } catch (e) {} _stop(); };
  }

  window.POSBarcode = { scan: scan, close: stopAll };
})();
