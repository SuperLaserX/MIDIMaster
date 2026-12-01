"""Turn an EX5 parameter sweep (ex5live.py sweep) into a parameter map: for each parameter change address,
the bulk bytes it changes, the changed bits and the bytes seen at values 0, 1 and max.

usage: python -I tools/yamaha/ex5_sweepmap.py PARAMS.json SWEEP.json BASELINE.syx OUT.json [--print]
Offsets are of the unpacked voice (common 0-235, element 1 236-367: shown as e+N).
"""
import json
import sys

sys.path.insert(0, __file__.rsplit('\\', 1)[0].rsplit('/', 1)[0])
from ex5live import unpack  # noqa: E402


def main():
    a = sys.argv[1:]
    params = {p['key']: p for p in json.load(open(a[0]))}
    sweep = json.load(open(a[1]))
    base = unpack(open(a[2], 'rb').read()[9:-2])
    out = []
    for key, r in sweep.items():
        p = params[key]
        offs, mask, seen, notes = set(), {}, {}, []
        for v, diffs in r.items():
            if not isinstance(diffs, list):
                notes.append(f'{v}: {diffs}')
                continue
            for d in diffs:
                if d[0] == 'len':
                    notes.append(f'{v}: length {d[1]} -> {d[2]}')
                    continue
                i, was, now = d
                offs.add(i)
                mask[i] = mask.get(i, 0) | (was ^ now)
                seen.setdefault(i, {})[v] = now
        row = {'key': key, 'name': p['name'], 'addr': p['addr'], 'bytes': p['bytes'], 'max': p['max'],
               'offsets': sorted(offs), 'mask': {str(i): mask[i] for i in sorted(mask)},
               'base': {str(i): base[i] for i in sorted(offs)}, 'seen': {str(i): seen[i] for i in sorted(seen)}, 'notes': notes}
        out.append(row)
    json.dump(out, open(a[3], 'w'), indent=0)
    if '--print' in a:
        for row in out:
            loc = ' '.join(('e+%d' % (i - 236) if i >= 236 else str(i)) + '/%02X' % row['mask'][str(i)] for i in row['offsets'])
            vals = ' '.join('%s:%s' % (i, row['seen'][i]) for i in row['seen'])
            print('%-10s %-34s max %-5d %-22s %s %s' % (row['key'], row['name'][:34], row['max'], loc, vals, ' '.join(row['notes'])))


if __name__ == '__main__':
    main()
