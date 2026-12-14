"""Compare two TR-8S backups made by tr8s_backup.py, area by area, value by value.

usage:
  python -I tr8s_compare.py DIR_A DIR_B [area ...]     areas: sys kits patterns tones pcm (default: those present)

Each backup may keep its areas in more than one folder: pass "DIR1+DIR2" to merge folders.
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # -I leaves the script folder out
import tr8s_decode as D  # noqa: E402


def load(dirs, area):
    mem = {}
    for d in dirs.split('+'):
        mem.update(D.load(os.path.join(d, area + '.syx')))
    return mem


def main():
    a, b = sys.argv[1], sys.argv[2]
    areas = sys.argv[3:] or ['sys', 'kits', 'patterns', 'tones', 'pcm']
    same = True
    for area in areas:
        ma, mb = load(a, area), load(b, area)
        if not ma and not mb:
            continue
        diff = [k for k in set(ma) | set(mb) if ma.get(k) != mb.get(k)]
        print(f'{area}: {len(ma)} / {len(mb)} bytes, {len(diff)} differ')
        for k in sorted(diff)[:10]:
            addr = ' '.join(f'{(k >> s) & 0x7F:02X}' for s in (21, 14, 7, 0))
            print(f'   {addr}: {ma.get(k)} -> {mb.get(k)}')
        same = same and not diff
    print('SAME' if same else 'DIFFERENT')


if __name__ == '__main__':
    main()
