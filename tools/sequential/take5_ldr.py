"""Take 5 Main OS: decode the update SysEx and list / extract its Analog Devices loader (LDR) stream.

The update file is one SysEx message F0 01 35 <packed> F7. The packed body is plain 7-bit packing (8-byte groups,
the first byte carrying the high bits of the next seven, bit 0 first), with no per-block framing. The decoded bytes
start with 7 bytes of update header, then an ADSP-SC5xx boot stream: 16-byte block headers
(block code with HDRSIGN 0xAD in bits 31:24, target address, byte count, argument), data following unless the block
is a fill or has no data.

Usage: python -I take5_ldr.py <Take5_Main.syx> [outdir]
  lists the blocks; with outdir writes main.bin (the decoded stream) and one file per loaded region.
Read only on the input; outputs only into outdir.
"""
import os
import struct
import sys

FLAGS = [(15, 'FINAL'), (14, 'FIRST'), (13, 'INDIRECT'), (12, 'IGNORE'), (11, 'INIT'), (10, 'CALLBACK'),
         (9, 'QUICKBOOT'), (8, 'FILL'), (5, 'AUX'), (4, 'SAVE')]


def decode_syx(d):
    assert d[0] == 0xF0 and d[1] == 0x01 and d[2] == 0x35 and d[-1] == 0xF7
    b = d[3:-1]
    out = bytearray()
    for g in range(0, len(b) - 7, 8):
        hi = b[g]
        for k in range(7):
            out.append(b[g + 1 + k] | (((hi >> k) & 1) << 7))
    return bytes(out)


def parse_ldr(u, pos=7):
    blocks = []
    while pos + 16 <= len(u):
        code, addr, count, arg = struct.unpack_from('<IIII', u, pos)
        if code >> 24 not in (0xAD, 0xAC, 0xAB, 0xAA):
            blocks.append({'pos': pos, 'bad': True})
            break
        flags = code & 0xFFFF
        hchk = (code >> 16) & 0xFF
        # header checksum: XOR of the 8 half-words with HDRCHK included is 0
        x = 0
        for i in range(8):
            x ^= struct.unpack_from('<H', u, pos + 2 * i)[0]
        names = [n for bit, n in FLAGS if flags & (1 << bit)]
        has_data = not (flags & (1 << 8)) and not (flags & (1 << 14))
        blk = {'pos': pos, 'flags': flags, 'names': names, 'addr': addr, 'count': count, 'arg': arg,
               'xor_ok': x == 0, 'data': pos + 16 if has_data else None}
        blocks.append(blk)
        pos += 16 + (count if has_data else 0)
    return blocks, pos


def main():
    d = open(sys.argv[1], 'rb').read()
    u = decode_syx(d)
    print('decoded', len(u), 'header', u[:7].hex())
    blocks, end = parse_ldr(u)
    for b in blocks:
        if b.get('bad'):
            print('stop at', hex(b['pos']), u[b['pos']:b['pos'] + 16].hex())
            continue
        print(f"{b['pos']:#08x} {b['flags']:04x} {'+'.join(b['names']) or '-':22s} addr {b['addr']:#010x} count {b['count']:#08x} arg {b['arg']:#010x} {'ok' if b['xor_ok'] else 'BADCHK'}")
    print('end', hex(end), 'of', hex(len(u)))
    if len(sys.argv) > 2:
        out = sys.argv[2]
        os.makedirs(out, exist_ok=True)
        open(os.path.join(out, 'main.bin'), 'wb').write(u)
        # the ARM application: the second executable in the stream (first block FIRST, entry 0x89402001)
        firsts = [i for i, b in enumerate(blocks) if not b.get('bad') and 'FIRST' in b['names']]
        app = blocks[firsts[1] + 1:firsts[2]]
        regions = {'arm_ddr': (0x89400000, 0x00200000), 'arm_l2': (0x20000000, 0x00040000)}
        for name, (base, size) in regions.items():
            img = bytearray(size)
            for b in app:
                if not (base <= b['addr'] < base + size):
                    continue
                o = b['addr'] - base
                n = min(b['count'], size - o)
                if 'FILL' in b['names']:
                    img[o:o + n] = struct.pack('<I', b['arg']) * (n // 4) + bytes(n % 4)
                elif b['data'] is not None:
                    img[o:o + n] = u[b['data']:b['data'] + n]
            open(os.path.join(out, name + '.bin'), 'wb').write(img)
            print('wrote', name, hex(base), hex(size))
        write_sharc(u, blocks, firsts, out)


# The SHARC+ executables: the third and fourth in the stream. The ARM sees SHARC core 1's L1 at 0x28000000 + the
# SHARC byte address and core 2's at 0x28800000 + it; L1 blocks 0-3 are at SHARC byte addresses 0x240000, 0x2C0000,
# 0x300000 and 0x380000. sharcN.bin is the L1 from byte address 0x240000 to 0x3A0000 (fills as zeros);
# sharcN_blocks.txt lists every block with its SHARC address (byte, normal word, short word); sharcN_ext.bin holds the
# blocks outside L1 (L2 / DDR) as <u32 addr><u32 count><bytes>, fills with no bytes.
L1_LO, L1_HI = 0x240000, 0x3A0000


def write_sharc(u, blocks, firsts, out):
    for n, (fi, window) in enumerate(((2, 0x28000000), (3, 0x28800000)), start=1):
        stop = firsts[fi + 1] if fi + 1 < len(firsts) else len(blocks)
        entry = blocks[firsts[fi]]['addr']
        img = bytearray(L1_HI - L1_LO)
        ext = bytearray()
        lines = [f'SHARC core {n}: entry (VISA short-word address) {entry:#x} = byte {entry * 2:#x}']
        for b in blocks[firsts[fi] + 1:stop]:
            if b.get('bad') or 'FINAL' in b['names'] and b['count'] == 0:
                continue
            a = b['addr']
            fill = 'FILL' in b['names']
            if window + L1_LO <= a < window + L1_HI:
                sa = a - window
                o = sa - L1_LO
                if not fill and b['data'] is not None:
                    img[o:o + b['count']] = u[b['data']:b['data'] + b['count']]
                lines.append(f'L1  {sa:#08x} nw {sa // 4:#07x} sw {sa // 2:#08x} count {b["count"]:#07x} {"fill" if fill else "data"}')
            else:
                ext += struct.pack('<II', a, b['count'])
                if not fill:
                    ext += u[b['data']:b['data'] + b['count']]
                lines.append(f'EXT {a:#010x} count {b["count"]:#07x} {"fill" if fill else "data"}')
        open(os.path.join(out, f'sharc{n}.bin'), 'wb').write(img)
        open(os.path.join(out, f'sharc{n}_ext.bin'), 'wb').write(ext)
        open(os.path.join(out, f'sharc{n}_blocks.txt'), 'w').write('\n'.join(lines) + '\n')
        print(f'wrote sharc{n}.bin (L1 bytes {L1_LO:#x}-{L1_HI:#x}), sharc{n}_ext.bin, sharc{n}_blocks.txt')


if __name__ == '__main__':
    main()
