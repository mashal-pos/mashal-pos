# التحويل لـCloudflare (Pages + Worker + D1)

## الملفات
- `schema.sql` — جداول D1 (أصناف، مخزون، فواتير، طلبات، وصفات، مرتجعات، نواقص، إشعارات، ورديات، موظفين، meta، سجل تدقيق audit).
- `worker.js` — API كامل: تسجيل دخول بتوكن موقّع، `/api/sync` (بيانات مقيدة بالفرع والدور)، `/api/op` (كل عملية بتتحقق صلاحيتها على السيرفر وبتتسجل في audit)، `/api/export` للمدير فقط.
- `migrate.mjs` — يحوّل تصدير Firebase (`fb_export.json`) إلى `seed.sql`.
- `fb_export.json` — تصدير حقيقي من النظام الحالي (7 أصناف، 14 مخزون، 8 فواتير، 7 طلبات، 30 إشعار، 2 وردية، 7 موظفين، وصفة واحدة).
- `seed.sql` — 78 جملة إدراج جاهزة للتحميل على D1.

## خطوات النشر (محتاجة حساب Cloudflare)
1. `npm i -g wrangler` ثم `wrangler login`.
2. `wrangler d1 create mashal-pos` → خد `database_id` وحطه في `wrangler.toml`.
3. `wrangler d1 execute mashal-pos --file schema.sql --remote`
4. `wrangler d1 execute mashal-pos --file seed.sql --remote`
5. `wrangler secret put TOKEN_SECRET` (نص عشوائي طويل).
6. `wrangler deploy`
7. صفحات الويب: `wrangler pages deploy ../publish --project-name mashal-pos` (بعد تعديل التطبيقات لتقرأ من `/api`).
8. ربط الـWorker بالصفحات عبر Route أو `_redirects` (`/api/* https://mashal-pos-api.<account>.workers.dev/api/:splat 200`).

## كلمات سر الموظفين
التصدير مافيهوش كلمات سر حقيقية. بعد الترحيل، تتحدد من:
`POST /api/op` بعملية `staff.write` من حساب المدير (بعد ما المدير يدخل أول مرة).

## مبدأ الأمان
كل قرار صلاحية (تعديل سعر، حذف فاتورة، قراءة وصفة، تصدير، مرتجع) بيتاخد جوه الـWorker حسب الدور والفرع، وكل محاولة — مسموحة أو مرفوضة — بتتسجل في جدول `audit`. الواجهة مجرد عرض.
