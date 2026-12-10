"""Seed f2dis entry points for the MC-303 OS (MB90705, F2MC-16L; image at F80000h).

The OS is compiled C: most functions open with LINK #n (08 nn) right after the previous function's
RET (67h) or RETP (66h), and many are reached only through function-pointer tables. Writes one
hex address per line for f2dis.

  python -I tools/roland/mc303/seed_entries.py re/roland/mc303/fw/prog103.bin > re/roland/mc303/entries.txt
"""
import sys

BASE = 0xF80000


def main():
    data = open(sys.argv[1], 'rb').read()
    out = set()
    for p in range(1, len(data) - 2):
        if data[p] == 0x08 and data[p - 1] in (0x66, 0x67) and data[p + 1] < 0x80:
            out.add(BASE + p)
        # PUSHW (rlist) after a return: leaf functions without a frame
        if data[p] == 0x4F and data[p - 1] in (0x66, 0x67) and data[p + 1] != 0:
            out.add(BASE + p)
    for a in sorted(out):
        print('%06X # fn' % a)


if __name__ == '__main__':
    main()
