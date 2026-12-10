"""List the MC-303 OS's screen texts from the f2dis listing, decoded with seg7.py.

  python -I tools/roland/mc303/screen_texts.py re/roland/mc303/fw/prog103.bin re/roland/mc303/prog103.lst

The display writers (bank FF):
  FF82AA(ptr32, pos)        a string of 7-segment codes up to FFh, from display position pos
  FF830F(ptr32, pos, n)     n codes (tables: the caller adds index * n to the table's base)
  FF82EE(code, pos)         one code
Positions 0-2 are the left (CURRENT) display, 3-5 the right (NEXT) one (map at FA4D09).
For every call, the pointer constant (MOVL A, #0x00Bbxxxx) and the pushed n / pos are taken from
the instructions before it; a table prints as its entries of n codes until the codes stop
decoding (or 64 entries).
"""
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from seg7 import FONT, ch  # noqa: E402

BASE = 0xF80000
WRITERS = {'82AA': 'str', '830F': 'n'}


def decodable(b):
    return b in FONT or (b & 0x80) == 0 and (b | 0x80) in FONT


def main():
    rom = open(sys.argv[1], 'rb').read()
    lines = open(sys.argv[2]).read().splitlines()
    func = None
    out = {}
    for i, ln in enumerate(lines):
        if ln.startswith('L') and ':' in ln:
            func = ln.split(':')[0][1:]
        c = re.search(r'CALLP?\s+0x(?:FF)?(82AA|830F)\b', ln)
        if not c:
            continue
        kind = WRITERS[c.group(1)]
        ptr, imm, indexed = None, [], False
        for k in range(i - 1, max(i - 16, 0), -1):
            t = lines[k]
            if t.startswith('L') or re.search(r'\b(RET|RETP|JMP|BRA)\b', t):
                break
            m = re.search(r'MOVL    A, #0x00(F[89A-F][0-9A-F]{4})\b', t)
            if m and ptr is None:
                ptr = int(m.group(1), 16)
                indexed = any('ADDW' in lines[j] or 'ADDL' in lines[j] for j in range(k + 1, i))
                continue
            m = re.search(r'MOVN    A, #(\d+)|MOV     A, #0x([0-9A-F]{2})\b', t)
            if m and ptr is not None:
                imm.append(int(m.group(1)) if m.group(1) else int(m.group(2), 16))
        if ptr is None:
            continue
        off = ptr - BASE
        if kind == 'str':
            codes = []
            while off + len(codes) < len(rom) and rom[off + len(codes)] != 0xFF and len(codes) < 12:
                codes.append(rom[off + len(codes)])
            entries = [codes]
            n = None
        else:
            n = imm[0] if imm else 3
            entries = []
            for e in range(64 if indexed else 1):
                codes = list(rom[off + e * n: off + e * n + n])
                if not all(decodable(b) for b in codes):
                    break
                entries.append(codes)
        if not entries or not entries[0]:
            continue
        txt = ' | '.join(''.join(ch(b) for b in e) for e in entries)
        key = (ptr, n)
        out.setdefault(key, [txt, set()])[1].add(func)
    for (ptr, n), (txt, users) in sorted(out.items()):
        print('%06X %-4s %s   [%s]' % (ptr, 'n=%d' % n if n else 'str', txt, ' '.join(sorted(u or '?' for u in users))[:60]))


if __name__ == '__main__':
    main()
