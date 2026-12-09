"""Prophet-5 / Prophet-10 Rev4 Main OS: decode the update SysEx and list / extract its Analog Devices loader stream.

The update file (prophet5_main_2.1.0.syx) is one SysEx message F0 01 32 <packed> F7, the Take 5's format: the packed
body is plain 7-bit packing (8-byte groups, the first byte carrying the high bits of the next seven, bit 0 first) with
no per-block framing; the decoded bytes start with 7 bytes of update header, then an ADSP-SC5xx boot stream (16-byte
block headers: block code with HDRSIGN 0xAD in bits 31:24, target address, byte count, argument; data following
unless the block is a fill or has no data). The block parser is the Take 5's (take5_ldr.py).

Usage: python -I p5r4_ldr.py <prophet5_main_2.1.0.syx> [outdir]
  lists the blocks; with outdir writes main.bin (the decoded stream), blocks.txt and one image per executable
  (exeN_<lo>.bin from its lowest to its highest loaded address, fills written, gaps zero).
Read only on the input; outputs only into outdir.
"""
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from take5_ldr import parse_ldr  # noqa: E402


def decode_syx(d):
    assert d[0] == 0xF0 and d[1] == 0x01 and d[2] == 0x32 and d[-1] == 0xF7
    b = d[3:-1]
    out = bytearray()
    for g in range(0, len(b) - 7, 8):
        hi = b[g]
        for k in range(7):
            out.append(b[g + 1 + k] | (((hi >> k) & 1) << 7))
    return bytes(out)


# The SHARC+ executable (the second in the stream): core 1's L1 seen from the ARM at 0x28000000 + the SHARC byte address
# (L1 blocks 0-3 at 0x240000, 0x2C0000, 0x300000, 0x380000) and L2 blocks. sharc1.bin is the L1 from byte address
# 0x240000 to 0x3A0000 (fills as zeros), sharc1_ext.bin the blocks outside L1 as <u32 addr><u32 count><bytes> (fills
# with no bytes), sharc1_blocks.txt every block, in the form tools/sequential/take5_sharc.mjs reads.
L1_LO, L1_HI, WINDOW = 0x240000, 0x3A0000, 0x28000000


def write_sharc(u, exe, out):
    entry = exe[0]['addr']
    img = bytearray(L1_HI - L1_LO)
    ext = bytearray()
    lines = [f'SHARC core 1: entry (VISA short-word address) {entry:#x} = byte {entry * 2:#x}']
    for b in exe[1:]:
        if 'FINAL' in b['names'] and b['count'] == 0:
            continue
        a, fill = b['addr'], 'FILL' in b['names']
        if WINDOW + L1_LO <= a < WINDOW + L1_HI:
            sa = a - WINDOW
            if not fill and b['data'] is not None:
                img[sa - L1_LO:sa - L1_LO + b['count']] = u[b['data']:b['data'] + b['count']]
            lines.append(f'L1  {sa:#08x} nw {sa // 4:#07x} sw {sa // 2:#08x} count {b["count"]:#07x} {"fill" if fill else "data"}')
        else:
            ext += struct.pack('<II', a, b['count'])
            if not fill:
                ext += u[b['data']:b['data'] + b['count']]
            lines.append(f'EXT {a:#010x} count {b["count"]:#07x} {"fill" if fill else "data"}')
    open(os.path.join(out, 'sharc1.bin'), 'wb').write(img)
    open(os.path.join(out, 'sharc1_ext.bin'), 'wb').write(ext)
    open(os.path.join(out, 'sharc1_blocks.txt'), 'w').write('\n'.join(lines) + '\n')
    print('wrote sharc1.bin, sharc1_ext.bin, sharc1_blocks.txt; entry', hex(entry))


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
        if exes:
            exes[-1].append(b)
        lines.append(f"{b['pos']:#08x} {b['flags']:04x} {'+'.join(b['names']) or '-':22s} addr {b['addr']:#010x} "
                     f"count {b['count']:#08x} arg {b['arg']:#010x} {'ok' if b['xor_ok'] else 'BADCHK'}")
    lines.append(f'end {end:#x} of {len(u):#x}')
    print('\n'.join(lines))
    if len(sys.argv) > 2:
        out = sys.argv[2]
        os.makedirs(out, exist_ok=True)
        open(os.path.join(out, 'main.bin'), 'wb').write(u)
        open(os.path.join(out, 'blocks.txt'), 'w').write('\n'.join(lines) + '\n')
        for n, exe in enumerate(exes):
            loads = [b for b in exe if b['count'] and 'FIRST' not in b['names'] and 'IGNORE' not in b['names']]
            if not loads:
                continue
            lo = min(b['addr'] for b in loads)
            hi = max(b['addr'] + b['count'] for b in loads)
            if hi - lo > 64 << 20:
                write_sharc(u, exe, out)
                continue
            img = bytearray(hi - lo)
            for b in loads:
                o = b['addr'] - lo
                if 'FILL' in b['names']:
                    img[o:o + b['count']] = (struct.pack('<I', b['arg']) * (b['count'] // 4 + 1))[:b['count']]
                elif b['data'] is not None:
                    img[o:o + b['count']] = u[b['data']:b['data'] + b['count']]
            name = f'exe{n}_{lo:08x}.bin'
            open(os.path.join(out, name), 'wb').write(img)
            print('wrote', name, hex(lo), hex(hi), 'entry', hex(exe[0]['addr']))


if __name__ == '__main__':
    main()
