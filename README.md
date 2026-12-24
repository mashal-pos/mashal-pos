# mashal-pos

- الفرع `main` = التطبيقات المنشورة على GitHub Pages (مدير / كاشير / صيدلي).
- الفرع `cloudflare` = طبقة الخادم الجديدة (Cloudflare Worker + D1): الكود وخطوات النشر في مجلد `cf/`.
  ملفات البيانات (`fb_export.json`, `seed.sql`) مش مرفوعة لأنه فيها بيانات عملاء حقيقية — تتولد محليًا بـ`node cf/migrate.mjs`.
