#!/usr/bin/env python3
"""يزامن الملفات اللي بتتحقن جوه publish/*.html (النسخة القديمة) من src/."""
import re, sys

PAIRS = [
    ('publish/cashier.html', 'bridgeSave', 'src/cbridge.js'),
    ('publish/index.html', 'posRepBody', 'src/reports.js'),
    ('publish/index.html', 'moSave', 'src/manualorder.js'),
    ('publish/index.html', 'posDeficitCard', 'src/deficits.js'),
    ('publish/index.html', 'posBackupCard', 'src/backup.js'),
    ('publish/index.html', 'posShiftBody', 'src/shiftdrawer.js'),
    ('publish/cashier.html', 'POSReceipt', 'src/receipt.js'),
    ('publish/index.html', 'POSReceipt', 'src/receipt.js'),
]

def swap(path, sig, src):
    s = open(path, encoding='utf-8').read()
    body = open(src, encoding='utf-8').read()
    pat = re.compile(r'<script>\s*(?:(?!</script>).)*' + re.escape(sig) + r'(?:(?!</script>).)*</script>', re.S)
    m = pat.search(s)
    if not m:
        print('  !! مش لاقي بلوك', sig, 'في', path)
        return False
    if body.strip() in m.group(0):
        print('  =', src, 'محدث بالفعل')
        return True
    s = s[:m.start()] + '<script>\n' + body + '\n</script>' + s[m.end():]
    open(path, 'w', encoding='utf-8').write(s)
    print('  ✓', src, '→', path)
    return True

ok = True
for path, sig, src in PAIRS:
    ok = swap(path, sig, src) and ok
sys.exit(0 if ok else 1)
