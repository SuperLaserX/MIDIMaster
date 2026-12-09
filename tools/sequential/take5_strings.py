"""List the NUL-terminated strings of the Take 5 ARM application image with their addresses, and every aligned word
that points at one (the pointer tables). Usage: python -I take5_strings.py arm_ddr.bin strings.txt ptrs.txt"""
import re
import struct
import sys

BASE = 0x89400000
u = open(sys.argv[1], 'rb').read()
strs = {}
for m in re.finditer(rb'[\x20-\x7e\x09]{2,}\x00', u):
    strs[BASE + m.start()] = m.group()[:-1].decode('latin1')
with open(sys.argv[2], 'w', encoding='utf-8') as f:
    for a, s in sorted(strs.items()):
        f.write(f'{a:08x} {s!r}\n')
with open(sys.argv[3], 'w', encoding='utf-8') as f:
    for o in range(0x2000, 0x40000, 4):
        w = struct.unpack_from('<I', u, o)[0]
        if w in strs:
            f.write(f'{BASE + o:08x} -> {w:08x} {strs[w]!r}\n')
print(len(strs), 'strings')
