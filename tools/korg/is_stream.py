# Read the files of an InstallShield "ISSetupStream" setup.exe without running it (e.g. Korg's microKORG Sound Editor
# 2.00 installer, docs/devices/korg-microkorg-s.md): each file is XOR-encoded with a key made from its name (name
# byte ^ 13 35 86 07, the key restarting every 1024 bytes, the data byte nibble-swapped and inverted) and then
# zlib-compressed. The .msi it yields is read with 7-Zip (7z x), its Data1.cab the same way. The older
# "InstallShield" stream (the microKORG XL / XL+ Sound Editor installers) is read too (old_stream).
#
#   python -I tools/korg/is_stream.py SETUP.EXE OUTDIR
import os
import struct
import sys
import zlib

MAGIC = bytes([0x13, 0x35, 0x86, 0x07])


def swap(x):
    return ((x << 4) | (x >> 4)) & 0xFF


def main(path, outdir):
    d = open(path, 'rb').read()
    off = d.rfind(b'ISSetupStream\x00')  # the stream follows the program (its code holds the name too)
    if off < 0:
        if d.rfind(b'InstallShield\x00') >= 0:
            return old_stream(d, outdir)
        sys.exit('no ISSetupStream in ' + path)
    count = struct.unpack_from('<H', d, off + 14)[0]
    p = off + 46
    os.makedirs(outdir, exist_ok=True)
    for _ in range(count):
        name_len, flags, _x, size = struct.unpack_from('<IIHI', d, p)
        p += 24
        name = d[p:p + name_len].decode('utf-16le')
        p += name_len
        raw = d[p:p + size]
        p += size
        seed = name.encode('ascii')
        key = bytes(seed[i] ^ MAGIC[i % 4] for i in range(len(seed)))
        dec = bytes((~(key[(i % 1024) % len(key)] ^ swap(c))) & 0xFF for i, c in enumerate(raw))
        data = zlib.decompress(dec)
        out = os.path.join(outdir, os.path.basename(name))
        open(out, 'wb').write(data)
        print(ascii(name), flags, size, '->', len(data))


def old_stream(d, outdir):
    """The older stream (Korg's microKORG XL / XL+ Sound Editor installers): "InstallShield" and 00, the file count at
    +0Eh, then per file a 260-byte name, flags (+104h), size (+10Ch) and the data at +138h, XOR-coded as above but
    not compressed."""
    off = d.rfind(b'InstallShield\x00')
    count = struct.unpack_from('<H', d, off + 14)[0]
    p = off + 0x2e
    os.makedirs(outdir, exist_ok=True)
    for _ in range(count):
        name = d[p:p + 260].split(b'\x00')[0].decode('latin-1')
        flags, size = struct.unpack_from('<I', d, p + 260)[0], struct.unpack_from('<I', d, p + 268)[0]
        raw = d[p + 312:p + 312 + size]
        p += 312 + size
        seed = name.encode('latin-1')
        key = bytes(seed[i] ^ MAGIC[i % 4] for i in range(len(seed)))
        table = [bytes((~(key[k] ^ swap(c))) & 0xFF for c in range(256)) for k in range(len(key))]
        dec = bytes(table[(i % 1024) % len(key)][c] for i, c in enumerate(raw))
        open(os.path.join(outdir, os.path.basename(name)), 'wb').write(dec)
        print(ascii(name), flags, size)


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit('usage: is_stream.py SETUP.EXE OUTDIR')
    main(sys.argv[1], sys.argv[2])
