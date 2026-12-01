"""Parse the parameter-change tables of the EX5 data list (re/ex5/docs/EX5_midi.txt, pdftotext -raw of
EX5E2.PDF pages 42-55) into JSON: [{table, key, addr: [ah, am, al], bytes, min, max, name, desc}].

usage: python -I tools/yamaha/ex5_tables.py re/ex5/docs/EX5_midi.txt OUT.json
"""
import json
import re
import sys

ROW = re.compile(r'^((?:[0-9A-F]{2} ){1,3})(\d) ((?:[0-9A-F]{2} )+)- ((?:[0-9A-F]{2} ?)+?)\s*((?![0-9A-F]{2}(?: |$)).+)?$')
RES = re.compile(r'^((?:[0-9A-F]{2} ){1,3})(\d) reserve')


def val(s):
    v = 0
    for b in s.split():
        v = v * 128 + int(b, 16)
    return v


def main():
    lines = open(sys.argv[1], encoding='utf-8').read().split('\n')
    out, table, addr = [], None, None
    for ln in lines:
        ln = re.sub(r'^([0-9A-F]{2}) ee ', lambda m: m.group(1) + ' 00 ', ln)  # ee = element number: element 1
        m = re.match(r'^< ?Table (\d+) ?>', ln)
        if m:
            table = int(m.group(1))
            addr = None
            continue
        if table not in (1, 2, 3, 4, 5, 6):
            continue
        r = ROW.match(ln) or RES.match(ln)
        if not r:
            continue
        a = [int(x, 16) for x in r.group(1).split()]
        if len(a) == 3:
            addr = a
        elif addr is None:
            continue
        else:
            addr = addr[:3 - len(a)] + a
        size = int(r.group(2))
        if ROW.match(ln):
            name = (r.group(5) or '').strip()
            lo, hi = val(r.group(3)), val(r.group(4))
        else:
            name, lo, hi = 'reserve', 0, 0
        out.append({'table': table, 'key': 't%d_%02X%02X%02X' % (table, *addr), 'addr': list(addr), 'bytes': size,
                    'min': lo, 'max': hi, 'name': name})
    json.dump(out, open(sys.argv[2], 'w'), indent=0)
    from collections import Counter
    print(Counter(p['table'] for p in out))


if __name__ == '__main__':
    main()
