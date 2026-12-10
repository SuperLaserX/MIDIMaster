"""Find the MC-303 OS's 7-segment digit font: ten bytes whose segment counts read like 0-9 (one bit may
be the decimal point) and whose 8 lights every segment that any other digit lights.

  python -I tools/roland/mc303/find_font.py re/roland/mc303/fw/prog103.bin
"""
import sys

BASE = 0xF80000
WANT = [6, 2, 5, 5, 4, 5, 6, 3, 7, 6]


def main():
    d = open(sys.argv[1], 'rb').read()
    for p in range(len(d) - 10):
        w = d[p:p + 10]
        for dp in range(8):
            mask = 0xFF & ~(1 << dp)
            v = [x & mask for x in w]
            if any(x & (1 << dp) for x in w):
                continue
            c = [bin(x).count('1') for x in v]
            ok = all(a == b or (i in (6, 9) and a == 5) or (i == 7 and a == 4) for i, (a, b) in enumerate(zip(c, WANT)))
            if not ok:
                continue
            allbits = 0
            for x in v:
                allbits |= x
            if v[8] != allbits or len(set(v)) != 10:
                continue
            print('%06X dp-bit %d: %s' % (BASE + p, dp, ' '.join('%02X' % x for x in w)))
            break


if __name__ == '__main__':
    main()
