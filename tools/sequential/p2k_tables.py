"""Find word tables in a Prophet 2000 / 2002 OS image (6809, 32 KB at 0x8000): runs of 3 or more big-endian words that
all point into the ROM, printed with their targets. Used to find code reached only through pointers (the parameter
handlers, the panel switch tables) for P2kDecomp.java. Read only.

Usage: python -I tools/sequential/p2k_tables.py ROM [minrun]
"""
import sys

rom = open(sys.argv[1], 'rb').read()
minrun = int(sys.argv[2]) if len(sys.argv) > 2 else 3
base = 0x8000


def w(a):
    o = a - base
    return rom[o] << 8 | rom[o + 1]


a = base
seen = set()
while a < 0xfff0:
    n = 0
    while a + 2 * n + 1 < 0xfff0 and 0x8000 <= w(a + 2 * n) < 0xfff0:
        n += 1
    if n >= minrun and a not in seen:
        tg = [w(a + 2 * k) for k in range(n)]
        print('%04X n=%d: %s' % (a, n, ' '.join('%04X' % t for t in tg)))
        for k in range(n):
            seen.add(a + 2 * k)
        a += 2 * n
    else:
        a += 1
