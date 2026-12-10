"""Split the Prophet X OS update (PxUpdate_V*.bin) into its records.

Container (found 2026-12-09 from PxUpdate_V2.2.2.0.0.bin, 3 099 064 bytes):
  F0 01                       start (Sequential's SysEx ID, but the data is 8-bit)
  then records, each:
    7B v1 v2 v3 v4 v5         version tag + five version bytes
    7A L3 L2 L1 L0            length tag + 32-bit big-endian length
    data[length]
    c2 c1 c0                  24-bit check (see check())
  F7                          end
Records in 2.2.2.0.0: an x86-64 QNX ELF (the main program), a Xilinx bitstream,
a PIC32MZ image (base 0x9D000000).

Usage: python -I px_split.py <PxUpdate.bin> <out dir>
"""
import sys, os, struct


def records(d):
    assert d[0] == 0xF0 and d[1] == 0x01, 'no F0 01 start'
    p = 2
    out = []
    while p < len(d) and d[p] != 0xF7:
        assert d[p] == 0x7B, 'version tag missing at %x' % p
        ver = '.'.join(str(b) for b in d[p + 1:p + 6])
        assert d[p + 6] == 0x7A, 'length tag missing at %x' % (p + 6)
        n = struct.unpack('>I', d[p + 7:p + 11])[0]
        start = p + 11
        data = d[start:start + n]
        chk = d[start + n:start + n + 3]
        out.append(dict(ver=ver, start=start, length=n, data=data, chk=chk))
        p = start + n + 3
    return out


def check(data):
    s = sum(data)
    return [s & 0xFFFFFF, (s >> 0) & 0xFFFFFF]


def kind(data):
    if data[:4] == b'\x7fELF':
        return 'elf'
    if b'\xaa\x99\x55\x66' in data[:256]:
        return 'bit'
    if data[:4] == bytes([0x08, 0x9D, 0x1A, 0x3C]):
        return 'pic32'
    return 'bin'


def main():
    src, outdir = sys.argv[1], sys.argv[2]
    d = open(src, 'rb').read()
    os.makedirs(outdir, exist_ok=True)
    for i, r in enumerate(records(d)):
        k = kind(r['data'])
        name = os.path.join(outdir, 'rec%d_%s.%s' % (i, r['ver'], k))
        open(name, 'wb').write(r['data'])
        s = sum(r['data'])
        print('record %d ver %s at 0x%X length %d (0x%X) kind %s trailer %s sum24 %06X' % (
            i, r['ver'], r['start'], r['length'], r['length'], k, r['chk'].hex(), s & 0xFFFFFF))


if __name__ == '__main__':
    main()
