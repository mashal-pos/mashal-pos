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
# الحساب المشترك للكاشير (قرار محمد: دخول كاشير واحد مشترك، من غير اختيار موظف)
CASHIER_USER = os.environ.get('API_CASHIER_USER', 'cashier1')
# قرار محمد: فرعين — حساب مشترك لكل فرع بنفس كلمة السر
CASHIER_USERS = {'1': os.environ.get('API_CASHIER_USER_1', 'cashier1'),
                 '2': os.environ.get('API_CASHIER_USER_2', 'cashier2')}
MANAGER_BRANCH_USERS = {'1': os.environ.get('API_MANAGER_USER', 'manager'),
                        '2': os.environ.get('API_CASHIER_USER_2', 'cashier2')}


def flags_for(dst_html):
    user = CASHIER_USER if dst_html == 'cashier.html' else API_USER
    page = 'cashier' if dst_html == 'cashier.html' else ('pharmacist' if dst_html == 'pharmacist.html' else 'manager')
    import json as _json
    bmap = MANAGER_BRANCH_USERS if page == 'manager' else CASHIER_USERS
    return ('<script>window.__DATA_MODE__="api";window.__API_BASE__=%r;window.__API_USER__=%r;window.__API_PAGE__=%r;'
            'window.__API_CASHIER_USERS__=%s;window.__API_BRANCH_USERS__=%s;</script>\n'
            % (API_BASE, user, page, _json.dumps(CASHIER_USERS), _json.dumps(bmap)))
ADAPTER = '<script>\n' + rd('src/api-adapter.js') + '\n</script>\n'
STORE = '<script>\n' + rd('src/api-store.js') + '\n</script>\n'
API_LOGIN = '<script>\n' + rd('src/api-login.js') + '\n</script>\n'
OFFLINE = '<script>\n' + rd('src/offline.js') + '\n</script>\n'
SWREG = '<script>\n' + rd('src/sw-register.js') + '\n</script>\n'
API_LOGOUT = '<script>\n' + rd('src/api-logout.js') + '\n</script>\n'

API_GUARD = ("if (window.__DATA_MODE__ === 'api' && (window.__StoreApi || window.Store)) {"
             " window.Store = window.__StoreApi || window.Store;"
             " console.log('[store] API mode'); return; }\n  ")

PHARM_GUARD = ("if (window.__DATA_MODE__ === 'api' && (window.__StoreApi || window.Store)) {"
               " window.Store = window.__StoreApi || window.Store;"
               " console.log('[store] API mode (pharmacist)'); return; }\n  ")

# قرارات محمد (٢٤ ديسمبر): مفيش موظفين ومفيش بيع آجل
DROP_SCRIPTS = ('src/creditpay.js', 'src/userpick.js', 'src/accounts.js', 'src/rxview.js')
# بصمة جوه كل سكربت — بتستخدم لو الملف نفسه مش موجود في الريبو
DROP_SIGNATURES = {
    'src/creditpay.js': 'POSCreditPay',
    'src/userpick.js': 'posUserModal',
    'src/accounts.js': 'posAccCard',
    'src/rxview.js': 'posRxCard',
}
MANAGER_EXTRA = ('<script>\n' + rd('src/mobilefix.js') + '\n</script>\n'
                 + '<script>\n' + rd('src/manager-rules.js') + '\n</script>\n'
                 + '<script>\n' + rd('src/auditlog.js') + '\n</script>\n'
                 + '<script>\n' + rd('src/cashierpass.js') + '\n</script>\n'
                 + '<script>\n' + rd('src/password.js') + '\n</script>\n'
                 + '<script>\n' + rd('src/reportkpi.js') + '\n</script>\n'
                 + '<script>\n' + rd('src/branchcompare.js') + '\n</script>\n'
                 + '<script>\n' + rd('src/posfix.js') + '\n</script>\n'
                 + '<script>\n' + rd('src/shiftreport.js') + '\n</script>\n'
                 + '<script>\n' + rd('src/purchases.js') + '\n</script>\n'
                 + '<script>\n' + rd('src/pwreset.js') + '\n</script>\n'
                 + '<script>\n' + rd('src/stocktake.js') + '\n</script>\n'
                 + '<script>\n' + rd('src/narcoticsreport.js') + '\n</script>\n')


def strip_scripts(html, dst_html):
    """يشيل سكربتات اتضافت في build.py ومش مطلوبة في وضع API."""
    removed = []
    import re as _re
    for f in DROP_SCRIPTS:
        path = os.path.join(ROOT, f)
        sig = DROP_SIGNATURES.get(f)
        hit = False
        if os.path.exists(path):
            block = '<script>\n' + rd(f) + '\n</script>\n'
            if block in html:
                html = html.replace(block, '')
                hit = True
        # لو الملف مش في الريبو: امسح البلوك من بصمته جوه السكربت
        if not hit and sig:
            pattern = r'<script>\s*(?:(?!</script>).)*' + _re.escape(sig) + r'(?:(?!</script>).)*</script>\s*'
            new_html, n = _re.subn(pattern, '', html, flags=_re.S)
            if n:
                html = new_html
                hit = True
        removed.append(f + ('' if hit else ' (مش موجود)'))
    print('  dropped in', dst_html, ':', ', '.join(removed) if removed else 'none')
    return html


MANIFEST_FOR = {
    'index.html': ('/manifest.webmanifest', 'صيدليات د. هاني مشعل — المدير', '/'),
    'cashier.html': ('/cashier.webmanifest', 'صيدليات د. هاني مشعل — الكاشير', '/cashier'),
    'pharmacist.html': ('/pharmacist.webmanifest', 'صيدليات د. هاني مشعل — الصيدلي', '/pharmacist'),
}


def manifest_link(dst_html):
    href = MANIFEST_FOR.get(dst_html, (None,))[0]
    if not href:
        return ''
    return ('<link rel="manifest" href="%s" />'
            '<meta name="theme-color" content="#091326" />'
            '<meta name="mobile-web-app-capable" content="yes" />'
            '<meta name="apple-mobile-web-app-capable" content="yes" />'
            '<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />'
            '<meta name="apple-mobile-web-app-title" content="هاني مشعل" />'
            '<link rel="apple-touch-icon" href="/icon-192.png" />\n') % href


def write_pwa(build_id):
    import json as _json
    for dst, (href, name, start) in MANIFEST_FOR.items():
        short = 'هاني مشعل' if 'cashier' not in href else 'كاشير'
        man = {
            'name': name, 'short_name': short, 'start_url': start, 'scope': '/',
            'display': 'standalone', 'orientation': 'portrait',
            'background_color': '#091326', 'theme_color': '#091326', 'lang': 'ar', 'dir': 'rtl',
            'icons': [
                {'src': '/icon-192.png', 'sizes': '192x192', 'type': 'image/png', 'purpose': 'any maskable'},
                {'src': '/icon-512.png', 'sizes': '512x512', 'type': 'image/png', 'purpose': 'any maskable'},
            ],
        }
        with open(os.path.join(OUT, href.lstrip('/')), 'w', encoding='utf-8') as f:
            _json.dump(man, f, ensure_ascii=False, indent=2)
    sw = rd('src/sw.js').replace('__BUILD_ID__', build_id)
    with open(os.path.join(OUT, 'sw.js'), 'w', encoding='utf-8') as f:
        f.write(sw)
    for icon in ('icon-192.png', 'icon-512.png'):
        src = os.path.join(ROOT, 'src', 'pwa', icon)
        if os.path.exists(src):
            shutil.copy(src, os.path.join(OUT, icon))
    print('pwa: sw.js + manifests + icons written (build %s)' % build_id)


def build(src_html, dst_html):
    html = rd(src_html)
    # الصيدلي: ستور مدمج خاص بيه — استخدم Store الـAPI واخرج
    html = html.replace("  var cfg = window.__FIREBASE_CONFIG__;\n  if (!cfg || typeof firebase === 'undefined'",
                        "  " + PHARM_GUARD + "var cfg = window.__FIREBASE_CONFIG__;\n  if (!cfg || typeof firebase === 'undefined'", 1)
    # في وضع API: ممنوع بذر البيانات الافتراضية (بتغطي على بيانات السيرفر وبتدفعها للـAPI)
    html = html.replace('function ensureSeed() {', 'function ensureSeed() { if (window.__DATA_MODE__ === \'api\') return;', 1)
    # في وضع API بس: أوقف تهيئة Firebase واستخدم Store الـAPI
    html = html.replace('  var cfg = window.__FIREBASE_CONFIG__;',
                        '  ' + API_GUARD + 'var cfg = window.__FIREBASE_CONFIG__;', 1)
    # قرارات محمد: شيل الآجل واختيار الموظف وشاشة الحسابات الآجلة
    html = strip_scripts(html, dst_html)
    # سكربتات المدير الجديدة (إخفاء شاشة الصلاحيات + سجل العمليات)
    if dst_html == 'index.html':
        # الطلب اليدوي لازم يكون في البناء دايمًا (مش معتمد على حقن build.py)
        manual = ''
        if 'POSManualOrder' not in html:
            manual = '<script>\n' + rd('src/manualorder.js') + '\n</script>\n'
            print('  injected src/manualorder.js into index.html')
        html = html.replace('</head>', MANAGER_EXTRA + manual + '</head>', 1)
    if dst_html == 'pharmacist.html':
        html = html.replace('</head>', '<script>\n' + rd('src/pharmacist-rules.js') + '\n</script>\n</head>', 1)
    if dst_html == 'cashier.html':
        html = html.replace('</head>', '<script>\n' + rd('src/mobilefix.js') + '\n</script>\n'
                            + '<script>\n' + rd('src/branchlogin.js') + '\n</script>\n'
                            + '<script>\n' + rd('src/cashier-rules.js') + '\n</script>\n'
                            + '<script>\n' + rd('src/drugcheck.js') + '\n</script>\n'
                            + '<script>\n' + rd('src/shifts.js') + '\n</script>\n'
                            + '<script>\n' + rd('src/cashier-return.js') + '\n</script>\n'
                            + '<script>\n' + rd('src/pwreset.js') + '\n</script>\n'
                            + '<script>\n' + rd('src/narcotics.js') + '\n</script>\n'
                            + '<script>\n' + rd('src/branchswitch.js') + '\n</script>\n</head>', 1)
    # الفلاج لازم يبقى قبل أي سكربت
    head_extra = flags_for(dst_html) + OFFLINE + ADAPTER + STORE + API_LOGIN + API_LOGOUT + SWREG + manifest_link(dst_html)
    html = html.replace('<head>', '<head>\n' + head_extra, 1) if '<head>' in html else head_extra + html
    # مفيش حقن تاني في نهاية الصفحة — كله في <head>
    with open(os.path.join(OUT, dst_html), 'w', encoding='utf-8') as f:
        f.write(html)
    print('built', dst_html, len(html) // 1024, 'KB')

def main():
    os.makedirs(OUT, exist_ok=True)
    build('publish/index.html', 'index.html')
    build('publish/cashier.html', 'cashier.html')
    build('publish/pharmacist.html', 'pharmacist.html')
    for f in ('xlsx.js', 'interactions.json', 'drugcheck-preview.html'):
        p = os.path.join(ROOT, 'publish', f)
        if not os.path.exists(p):
            p = os.path.join(ROOT, 'src', f)
        if os.path.exists(p):
            shutil.copy(p, os.path.join(OUT, f))
    build_id = os.environ.get('BUILD_ID') or __import__('datetime').datetime.utcnow().strftime('%Y%m%d%H%M%S')
    write_pwa(build_id)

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
