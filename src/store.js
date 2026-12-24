  /* ---------- طبقة المزامنة المجرّدة (قابلة للتبديل إلى Firestore) ----------
     العقد بين التطبيق والطبقة:
       Store.read()        → نسخة العقد الحالية (متزامنة، من كاش داخلي)
       Store.write(db)     → حفظ العقد كامل
       Store.subscribe(fn) → fn(snapshot) عند أي تغيير خارجي
       Store.hydrate(snap) → تُنادى من مستمع المزامنة لتحديث الكاش وإبلاغ المشتركين
     للتبديل إلى Firestore: read من كاش onSnapshot، write عبر set() على مستند واحد،
     subscribe عبر onSnapshot، مع enableIndexedDbPersistence للأوفلاين.
     باقي كود التطبيقين ما يتغيّرش لأنه بيتعامل مع نفس الدوال الأربعة.
  ------------------------------------------------------------------------- */
  var Store = (function () {
    var KEY = 'meshaal_contract_v1';
    var cache = null;
    var listeners = [];
    function read() {
      if (cache) return cache;
      try {
        var raw = localStorage.getItem(KEY);
        cache = raw ? JSON.parse(raw) : null;
      } catch (e) { cache = null; }
      return cache;
    }
    function write(db) {
      cache = db;
      try { localStorage.setItem(KEY, JSON.stringify(db)); }
      catch (e) { if (Store.onError) Store.onError('تعذر الحفظ في مساحة المتصفح'); }
      return true;
    }
    function subscribe(fn) { if (typeof fn === 'function' && listeners.indexOf(fn) < 0) listeners.push(fn); }
    function hydrate(snapshot) {
      cache = snapshot || null;
      listeners.forEach(function (f) { try { f(snapshot); } catch (e) {} });
    }
    window.addEventListener('storage', function (e) {
      if (e.key !== KEY) return;
      cache = null;
      hydrate(read());
    });
    return { key: KEY, backend: 'localStorage', read: read, write: write, subscribe: subscribe, hydrate: hydrate, onError: null };
  })();
  window.Store = Store;
