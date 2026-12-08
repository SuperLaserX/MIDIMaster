"""The value limits the TG33 OS gives its edit routines, per page (forward disassembly of each page routine):
every call to an edit routine with the immediate arguments pushed before it (0986A6 is called as value, max, min).

usage: python -I tools/yamaha/tg33_ranges.py re/tg33/fw > re/tg33/work/ranges.txt
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from h8500_dis import Rom, dis  # noqa: E402

PAGES = {
    'common': [0x98954, 0x98a75, 0x98b6b, 0x98cef, 0x98e41, 0x98ff2, 0x991fc, 0x994cb, 0x9a2c9],
    'vector': [0x93996, 0x93eb8, 0x948ac, 0x94b5a],
    'element': [0x8a68b, 0x8ad26, 0x8b03b, 0x8b2c6, 0x8b644, 0x8b9da, 0x8bc8e, 0x8bfea],
    'envelope': [0x9cb38, 0x9ccd0, 0x9d0cc, 0x9d3e0, 0x9d9e1, 0x9df5d, 0x9e4d9, 0x9e7d5, 0x9eaa7],
    'multi': [0x9a86a, 0x9b0bc, 0x9b2f8, 0x9b4ae, 0x9b655, 0x9b881, 0x9b9ad, 0x9bbbe, 0x9bdb6, 0x9beb7, 0x9bfd6, 0x9c258],
    'system': [0x9529c, 0x953a9, 0x95499, 0x95565, 0x956e5, 0x94efb, 0x94ff6, 0x950d0],
}
EDIT = {0x986a6, 0x9874f, 0x98711, 0x9839e, 0x98608, 0x98524, 0x988cd, 0x9ae88, 0x9cada}


def listing(rom, start, maxn=1500):
    out, pc = [], start
    for _ in range(maxn):
        n, t, _ = dis(rom, pc)
        out.append((pc, t))
        if t.startswith(('PRTS', 'PRTD')):
            break
        pc = (pc & 0xff0000) | ((pc + n) & 0xffff)
    return out


def main():
    fw = sys.argv[1]
    rom = Rom(f'{fw}/ic2.bin@0x80000,{fw}/ic3.bin@0xa0000')
    for group, starts in PAGES.items():
        for at in starts:
            L = listing(rom, at)
            for i, (pc, t) in enumerate(L):
                if not t.startswith('PJSR'):
                    continue
                tgt = int(t.split("H'")[1], 16)
                if tgt not in EDIT:
                    continue
                ctx = ' | '.join(x[1] for x in L[max(0, i - 5):i])
                print(f'{group:9} page {at:05x}  call {pc:05x} -> {tgt:05x}  <= {ctx}')


if __name__ == '__main__':
    main()
