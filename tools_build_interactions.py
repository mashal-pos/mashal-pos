#!/usr/bin/env python3
"""يبني جدول التعارضات الدوائي من DDInter (مصدر مفتوح) — يتشغل يدوي عند التحديث.

المصدر: DDInter 2.0 — https://ddinter.scbdd.com/ (تحميل مباشر: /static/media/download/)
الترخيص: CC BY-NC-SA 4.0 (غير تجاري)
تاريخ السحب: 2026-12-24
المخرجات: src/interactions.json (يوزّع مع البناء على جذر الموقع)
"""
import csv, glob, json, os, collections

SRC = os.environ.get('DD_DIR', '/tmp')
OUT = 'src/interactions.json'
RANK = {'Unknown': 0, 'Minor': 1, 'Moderate': 2, 'Major': 3}

def main():
    pairs, drugs, rows = {}, set(), 0
    for f in sorted(glob.glob(os.path.join(SRC, 'dd_*.csv'))):
        with open(f, newline='', encoding='utf-8') as fh:
            for row in csv.DictReader(fh):
                rows += 1
                a = (row.get('Drug_A') or '').strip().lower()
                b = (row.get('Drug_B') or '').strip().lower()
                lv = (row.get('Level') or 'Unknown').strip()
                if not a or not b or a == b:
                    continue
                drugs.add(a); drugs.add(b)
                k = (a, b) if a < b else (b, a)
                if k not in pairs or RANK.get(lv, 0) > RANK.get(pairs[k], 0):
                    pairs[k] = lv
    names = sorted(drugs)
    idx = {n: i for i, n in enumerate(names)}
    flat = []
    for (a, b), lv in sorted(pairs.items()):
        flat.append('%d,%d,%d' % (idx[a], idx[b], RANK.get(lv, 0)))
    data = {
        'meta': {
            'source': 'DDInter 2.0',
            'url': 'https://ddinter.scbdd.com/',
            'license': 'CC BY-NC-SA 4.0 (غير تجاري)',
            'fetched': '2026-12-24',
            'rows_read': rows,
            'drugs': len(names),
            'pairs': len(pairs),
            'levels': dict(collections.Counter(pairs.values())),
            'levels_ar': {'3': 'خطير', '2': 'متوسط', '1': 'بسيط', '0': 'غير محدد'},
        },
        'drugs': names,
        'pairs': ';'.join(flat),
    }
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
    print('wrote', OUT, os.path.getsize(OUT) // 1024, 'KB',
          'drugs', len(names), 'pairs', len(pairs), data['meta']['levels'])

if __name__ == '__main__':
    main()
