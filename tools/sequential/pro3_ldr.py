"""Pro 3 Main OS: decode the update SysEx and extract its Analog Devices loader stream.

The update file (Pro3_Main_1.2.1.0.syx, 722 095 bytes) is one SysEx message F0 01 31 <packed> F7, the Take 5's and
the Prophet-5 Rev4's format: plain 7-bit packing (8-byte groups, the first byte carrying the high bits of the next
seven, bit 0 first) with no per-block framing. The 631 827 decoded bytes start with 7 bytes of update header, then an
ADSP-SC5xx boot stream (16-byte block headers: code with HDRSIGN 0xAD, target address, byte count, argument). The block
parser is the Take 5's (take5_ldr.py); the SHARC+ writer is the Prophet-5 Rev4's (p5r4_ldr.py).

Three executables: 0 the boot init (L2 0x20010000-0x20021194, entry 0x20020AF0), 1 the ARM Cortex-A5 program
(entry 0x88402001: Thumb at 0x88402000 in DDR, data in L2 0x20010000 / 0x20020000), 2 the SHARC+ core 1 program
(entry short-word 0x1C0FAC; L1 through the ARM window 0x28000000, L2 0x20090000-, DDR 0x80600000-0x807ABAA0).

Usage: python -I pro3_ldr.py <Pro3_Main_1.2.1.0.syx> [outdir]
  lists the blocks; with outdir writes main.bin, blocks.txt, arm_ddr.bin (0x88400000, 0x220000 bytes), arm_l2.bin
  (0x20000000, 0x40000 bytes; the ARM program's L2 data and fills), sharc1.bin / sharc1_ext.bin / sharc1_blocks.txt.
Read only on the input; outputs only into outdir.
"""
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from take5_ldr import parse_ldr  # noqa: E402
from p5r4_ldr import write_sharc  # noqa: E402


def decode_syx(d):
    assert d[0] == 0xF0 and d[1] == 0x01 and d[2] == 0x31 and d[-1] == 0xF7
    b = d[3:-1]
    out = bytearray()
    for g in range(0, len(b) - 7, 8):
        hi = b[g]
        for k in range(7):
            out.append(b[g + 1 + k] | (((hi >> k) & 1) << 7))
    return bytes(out)


REGIONS = {'arm_ddr': (0x88400000, 0x00220000), 'arm_l2': (0x20000000, 0x00040000)}


def image(u, exe, base, size):
    img = bytearray(size)
    for b in exe[1:]:
        if not (base <= b['addr'] < base + size) or not b['count']:
            continue
        o = b['addr'] - base
        n = min(b['count'], size - o)
        if 'FILL' in b['names']:
            img[o:o + n] = (struct.pack('<I', b['arg']) * (n // 4 + 1))[:n]
        elif b['data'] is not None:
            img[o:o + n] = u[b['data']:b['data'] + n]
    return img


def main():
    d = open(sys.argv[1], 'rb').read()
    u = decode_syx(d)
    lines = [f'decoded {len(u)} header {u[:7].hex()}']
    blocks, end = parse_ldr(u)
    exes = []
    for b in blocks:
        if b.get('bad'):
            lines.append(f"stop at {b['pos']:#x} {u[b['pos']:b['pos'] + 16].hex()}")
            continue
        if 'FIRST' in b['names']:
            exes.append([])
        exes[-1].append(b)
        lines.append(f"{b['pos']:#08x} {b['flags']:04x} {'+'.join(b['names']) or '-':22s} addr {b['addr']:#010x} "
                     f"count {b['count']:#08x} arg {b['arg']:#010x}")
    lines.append(f'end {end:#x} of {len(u):#x}')
    print('\n'.join(lines[:3] + ['...'] + lines[-2:]))
    print('executables', len(exes), [hex(e[0]['addr']) for e in exes])
    if len(sys.argv) > 2:
        out = sys.argv[2]
        os.makedirs(out, exist_ok=True)
        open(os.path.join(out, 'main.bin'), 'wb').write(u)
        open(os.path.join(out, 'blocks.txt'), 'w').write('\n'.join(lines) + '\n')
        for name, (base, size) in REGIONS.items():
            open(os.path.join(out, name + '.bin'), 'wb').write(image(u, exes[1], base, size))
            print('wrote', name, hex(base), hex(size))
        write_sharc(u, exes[2], out)


if __name__ == '__main__':
    main()
