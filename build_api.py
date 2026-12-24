#!/usr/bin/env python3
"""يبني نسخة الواجهة اللي بتقرأ من API (Cloudflare) بدل Firebase.
   المخرجات في api-publish/ — تتفرع لوحدها (branch: api-adapter)."""
import os, shutil

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, 'api-publish')
API_BASE = os.environ.get('API_BASE', 'https://mashal-pos-api.example.workers.dev')

def rd(p):
    with open(os.path.join(ROOT, p), encoding='utf-8') as f:
        return f.read()

API_USER = os.environ.get('API_USER', 'u-01')
FLAGS = ('<script>window.__DATA_MODE__="api";window.__API_BASE__=%r;window.__API_USER__=%r;</script>\n' % (API_BASE, API_USER))
ADAPTER = '<script>\n' + rd('src/api-adapter.js') + '\n</script>\n'
STORE = '<script>\n' + rd('src/api-store.js') + '\n</script>\n'

def build(src_html, dst_html):
    html = rd(src_html)
    # الفلاج لازم يبقى قبل أي سكربت
    html = html.replace('<head>', '<head>\n' + FLAGS, 1) if '<head>' in html else FLAGS + html
    i = html.rfind('</body>')
    html = (html[:i] + ADAPTER + STORE + html[i:]) if i >= 0 else (html + ADAPTER + STORE)
    with open(os.path.join(OUT, dst_html), 'w', encoding='utf-8') as f:
        f.write(html)
    print('built', dst_html, len(html) // 1024, 'KB')

def main():
    os.makedirs(OUT, exist_ok=True)
    build('publish/index.html', 'index.html')
    build('publish/cashier.html', 'cashier.html')
    build('publish/pharmacist.html', 'pharmacist.html')
    for f in ('xlsx.js',):
        p = os.path.join(ROOT, 'publish', f)
        if os.path.exists(p):
            shutil.copy(p, os.path.join(OUT, f))
    readme = '''# نسخة API (Cloudflare)

الصفحات دي بتقرأ وتكتب من Worker/D1 بدل Firebase.
- index.html (المدير) وcashier.html (الكاشير) فيها `__DATA_MODE__="api"`.
- العنوان في `window.__API_BASE__` (${base}).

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
'''.replace('${base}', API_BASE)
    with open(os.path.join(OUT, 'README.md'), 'w', encoding='utf-8') as f:
        f.write(readme)

if __name__ == '__main__':
    main()
