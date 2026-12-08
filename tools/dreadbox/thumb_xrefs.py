# Thumb-2 BL / B.W callers of target addresses in a raw image.
# usage: python -I thumb_xrefs.py IMAGE BASE target...
import struct, sys
d = open(sys.argv[1], 'rb').read()
base = int(sys.argv[2], 16)
targets = {int(t, 16) & ~1 for t in sys.argv[3:]}
for i in range(0, len(d) - 4, 2):
    h1, h2 = struct.unpack_from('<HH', d, i)
    if (h1 & 0xf800) != 0xf000 or (h2 & 0xd000) not in (0xd000, 0x9000):
        continue
    s = (h1 >> 10) & 1
    imm10 = h1 & 0x3ff
    j1 = (h2 >> 13) & 1
    j2 = (h2 >> 11) & 1
    imm11 = h2 & 0x7ff
    i1 = 1 - (j1 ^ s)
    i2 = 1 - (j2 ^ s)
    off = (s << 24) | (i1 << 23) | (i2 << 22) | (imm10 << 12) | (imm11 << 1)
    if s:
        off -= 1 << 25
    tgt = base + i + 4 + off
    if tgt in targets:
        print('%08x -> %08x %s' % (base + i, tgt, 'BL' if h2 & 0x4000 else 'B.W'))
