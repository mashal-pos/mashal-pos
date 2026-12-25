/* =====================================================================
   Service Worker — تطبيق صيدليات د. هاني مشعل
   - بيخلي الصفحات تفتح من غير نت
   - بيانات الـAPI مابتتخزنش هنا خالص (الكاش المحلي في offline.js)
   - التحديث ما بيقطعش شغل الكاشير: النسخة الجديدة بتستنى لحد ما الصفحة تطلب التحديث
   ===================================================================== */
var BUILD = '20261225002849';
var CACHE = 'mashal-pos-' + BUILD;
var SHELL = [
  '/', '/cashier', '/pharmacist',
  '/index.html', '/cashier.html', '/pharmacist.html',
  '/xlsx.js', '/interactions.json',
  '/manifest.webmanifest', '/cashier.webmanifest', '/pharmacist.webmanifest'
];

self.addEventListener('install', function (e) {
  e.waitUntil(
    caches.open(CACHE).then(function (c) {
      return Promise.all(SHELL.map(function (u) {
        return c.add(new Request(u, { cache: 'reload' })).catch(function () {});
      }));
    })
  );
});

self.addEventListener('activate', function (e) {
  e.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.filter(function (k) { return k.indexOf('mashal-pos-') === 0 && k !== CACHE; })
        .map(function (k) { return caches.delete(k); }));
    }).then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('message', function (e) {
  var d = e.data || {};
  if (d.type === 'SKIP_WAITING') self.skipWaiting();
});

function isApi(url) {
  return url.indexOf('/api/') >= 0 || url.indexOf('workers.dev') >= 0;
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;                     // العمليات بتروح للطابور المحلي
  var url = req.url;

  if (isApi(url)) return;                               // ممنوع كاش لبيانات الـAPI

  // فتح الصفحات: نجرب الشبكة الأول (عشان التحديثات)، ولو فشلت نرجع للكاش
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req).then(function (r) {
        var copy = r.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
        return r;
      }).catch(function () {
        return caches.match(req).then(function (hit) {
          return hit || caches.match('/cashier') || caches.match('/') || caches.match('/index.html');
        });
      })
    );
    return;
  }

  // باقي الملفات: الكاش الأول مع تحديث في الخلفية
  e.respondWith(
    caches.match(req).then(function (hit) {
      var net = fetch(req).then(function (r) {
        var copy = r.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); }).catch(function () {});
        return r;
      }).catch(function () { return hit; });
      return hit || net;
    })
  );
});
