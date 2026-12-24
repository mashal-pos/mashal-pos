# نسخة API (Cloudflare)

الصفحات دي بتقرأ وتكتب من Worker/D1 بدل Firebase.
- index.html (المدير) وcashier.html (الكاشير) فيها `__DATA_MODE__="api"`.
- العنوان في `window.__API_BASE__` (https://mashal-pos-api.mashal-pos.workers.dev).

## البناء
```
API_BASE=https://<worker-url> python3 build_api.py
```

## حالة التحويل
مدعوم على السيرفر حاليًا: items.write, items.price, invoices.write, invoices.delete,
orders.write, returns.write, staff.write, deficits.settle.
غير مدعوم بعد: stock.write, notifications.write, shifts.write, meta.write — بيتجمعوا في
Store.pending() لحد ما تتضاف في الـWorker.

**النسخة الشغالة (main) لسه على Firebase. الفرع ده للاختبار فقط.**
