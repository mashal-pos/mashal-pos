# api-adapter

نسخة الواجهة اللي بتقرأ وتكتب من Cloudflare Worker + D1 بدل Firebase.

- `api-publish/index.html` (المدير) و`api-publish/cashier.html` (الكاشير) — فيهم `__DATA_MODE__="api"`.
- `src/api-adapter.js` — طبقة `DA` الموحّدة (getAll/getOne/write/op/login/export) بتنفيذين: Firebase وAPI.
- `src/api-store.js` — `Store` متوافق مع واجهة التطبيق الحالية فوق الـAPI.
- `build_api.py` — يعيد بناء النسخة: `API_BASE=https://<worker> python3 build_api.py`.

## حالة التحويل
| العملية | على الـWorker |
|---|---|
| items.write / items.price | ✅ |
| invoices.write / invoices.delete | ✅ |
| orders.write (مع الوصفة) | ✅ |
| returns.write (idempotent) | ✅ |
| staff.write | ✅ |
| deficits.settle | ✅ |
| stock.write / notifications.write / shifts.write / meta.write | ❌ لسه |

الفرع ده للاختبار فقط — النسخة الشغالة على `main` لسه Firebase.
