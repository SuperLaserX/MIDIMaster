"""The TR-8S's block transfers (the maker's backup protocol, read statically and checked on the unit).

A command is a DT1 to 50 00 00 cc (cc: 31 system, 41 pattern, 51 kit, 61 tone header, 71 sample record, 73 sample
audio) carrying its arguments as 7-bit numbers (4 bytes each, high first): index + count, or address + size for 73.
The unit answers with a DT1 to the same address holding one status byte (00 = OK), then the data as DT1s to
50 00 01 nn, nn = log2 of the chunk (00 = 1 byte ... 0A = 1024 bytes), largest first; each chunk's bytes are packed
7-in-8: a byte of high bits (bit i = bit 7 of byte i) then up to 7 bytes with bit 7 cleared.

usage:
  python -I tr8s_xfer.py unpack FILE.syx OUT.bin        join a reply's chunks into the raw bytes
  python -I tr8s_xfer.py wav FILE.syx OUT.wav RATE CH    a 73 reply (16-bit little-endian PCM; stereo: left then right)
"""
import struct
import sys

HDR = [0xF0, 0x41]
MODEL = [0, 0, 0, 0x45]


def messages(data):
    i = 0
    while True:
        s = data.find(0xF0, i)
        if s < 0:
            return
        e = data.find(0xF7, s)
        if e < 0:
            return
        yield data[s:e + 1]
        i = e + 1


def unpack7(b):
    """7-in-8 groups (high-bits byte first) to bytes."""
    out = bytearray()
    for g in range(0, len(b), 8):
        grp = b[g:g + 8]
        hi = grp[0]
        for k, x in enumerate(grp[1:]):
            out.append(x | (0x80 if hi >> k & 1 else 0))
    return bytes(out)


def pack7(b):
    """bytes to 7-in-8 groups (the inverse of unpack7)."""
    out = bytearray()
    for g in range(0, len(b), 7):
        grp = b[g:g + 7]
        hi = 0
        for k, x in enumerate(grp):
            if x & 0x80:
                hi |= 1 << k
        out.append(hi)
        out += bytes(x & 0x7F for x in grp)
    return bytes(out)


def reply(data):
    """(status, raw bytes) of a command's reply: the status DT1 and the 50 00 01 nn chunks in order."""
    status, raw = None, bytearray()
    for m in messages(data):
        if len(m) < 14 or list(m[1:2]) != [0x41] or list(m[3:7]) != MODEL or m[7] != 0x12:
            continue
        addr, body = list(m[8:12]), m[12:-2]
        if addr[:3] == [0x50, 0x00, 0x00]:
            status = body[0] if body else None
        elif addr[:3] == [0x50, 0x00, 0x01] and addr[3] <= 0x0A:
            chunk = unpack7(body)
            raw += chunk[:1 << addr[3]]
    return status, bytes(raw)


def write_wav(path, pcm, rate, ch):
    n = len(pcm) // 2
    if ch == 2:  # stored as the left channel's samples, then the right's
        half = n // 2
        left = struct.unpack(f'<{half}h', pcm[:half * 2])
        right = struct.unpack(f'<{half}h', pcm[half * 2:half * 4])
        frames = bytearray()
        for a, b in zip(left, right):
            frames += struct.pack('<hh', a, b)
    else:
        frames = pcm[:n * 2]
    with open(path, 'wb') as f:
        f.write(b'RIFF' + struct.pack('<I', 36 + len(frames)) + b'WAVE')
        f.write(b'fmt ' + struct.pack('<IHHIIHH', 16, 1, ch, rate, rate * 2 * ch, 2 * ch, 16))
        f.write(b'data' + struct.pack('<I', len(frames)) + frames)


def main():
    cmd, src = sys.argv[1], sys.argv[2]
    status, raw = reply(open(src, 'rb').read())
    print('status', status, 'bytes', len(raw))
    if cmd == 'unpack':
        open(sys.argv[3], 'wb').write(raw)
    elif cmd == 'wav':
        write_wav(sys.argv[3], raw, int(sys.argv[4]), int(sys.argv[5]))
        s = struct.unpack(f'<{len(raw) // 2}h', raw[:len(raw) // 2 * 2])
        print('peak', max(abs(x) for x in s), 'first', s[:8])


if __name__ == '__main__':
    main()
