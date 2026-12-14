"""The TR-8S's block commands over USB 'TR-8S CTRL' (reads and writes), and a fast binary backup.

A command is a DT1 to 50 00 00 cc carrying 7-bit numbers (4 bytes each, high first). The unit answers on the same
address with one status byte (00 = OK). Reads (31 41 51 61 71 73): the data follows as DT1s to 50 00 01 nn (2^nn
bytes each, 7-in-8 packed, largest first). Writes (the system update's 74 / 75 protocol, read from the maker's
editor): after the status, the host sends the data as DT1s to 50 00 01 nn (at most 1024 bytes each, the largest
power of two that fits), and the unit answers every chunk on 50 00 01 10 with a byte 0-100 (100 = all received,
above 100 = refused).

usage:
  python -I tr8s_blk.py backup OUT_DIR          system (31), 128 patterns (41), 128 kits (51), 1024 tone headers (61),
                                                1024 sample records (71) as .bin, plus the RQ1 state; ~40 s
  python -I tr8s_blk.py status CMD [ARGS...]    send one command, print the unit's status reply (no data phase)

Never sends the system update commands (10-13, 74, 75).
"""
import os
import struct
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # -I leaves the script folder out
import tr8slive as L  # noqa: E402
import tr8s_xfer as X  # noqa: E402

FORBIDDEN = {0x10, 0x11, 0x12, 0x13, 0x74, 0x75}
SIZES = {0x31: 0x2F0, 0x41: 0x5FB8, 0x51: 0x520, 0x61: 0x24, 0x71: 0x40}
LOG = []


def n7(v, n=4):
    return [(v >> (7 * (n - 1 - k))) & 0x7F for k in range(n)]


class Ctrl:
    """The 'TR-8S CTRL' port with SysEx joined up to F7."""

    def __init__(self):
        self.mi, self.mo = L.open_port('TR-8S CTRL')
        self.part = []

    def drain(self):
        L.drain(self.mi)
        self.part = []

    def send(self, msg):
        LOG.append(('>', msg[:16], len(msg)))
        self.mo.send_message(msg)

    def get(self, timeout):
        """The next complete SysEx (or None after `timeout` seconds of nothing)."""
        t0 = time.time()
        while time.time() - t0 < timeout:
            m = self.mi.get_message()
            if m:
                self.part += m[0]
                if self.part[-1] == 0xF7 or self.part[0] != 0xF0:
                    out, self.part = self.part, []
                    LOG.append(('<', out[:16], len(out)))
                    return out
                t0 = time.time()
                continue
            time.sleep(0.0002)
        return None

    def wait_dt1(self, addr3, timeout=3.0):
        """The data of the next DT1 whose address starts with addr3 (3 bytes); other messages are skipped."""
        t0 = time.time()
        while time.time() - t0 < timeout:
            m = self.get(timeout - (time.time() - t0))
            if not m:
                return None
            p = L.dt1_payload(m)
            if p and p[0][:3] == addr3:
                return p
        return None


def command(c, cmd, args, timeout=3.0):
    """Send 50 00 00 cmd with args; the status byte the unit answers (None: no answer)."""
    if cmd in FORBIDDEN:
        raise SystemExit(f'command {cmd:02X} is a system update command: never sent')
    c.drain()
    c.send(L.dt1([0x50, 0, 0, cmd], args))
    p = c.wait_dt1([0x50, 0, 0], timeout)
    if not p:
        return None
    a, d = p
    return (a[3], d[0] if d else None)


def read(c, cmd, args, expect, timeout=120.0):
    """A read command: (status, bytes)."""
    c.drain()
    c.send(L.dt1([0x50, 0, 0, cmd], args))
    status, raw = None, bytearray()
    t0 = last = time.time()
    while time.time() - t0 < timeout and len(raw) < expect:
        m = c.get(1.5)
        if not m:
            break
        p = L.dt1_payload(m)
        if not p:
            continue
        a, d = p
        if a[:3] == [0x50, 0, 0]:
            status = d[0] if d else None
            if status:
                break
        elif a[:3] == [0x50, 0, 1] and a[3] <= 0x0A:
            raw += X.unpack7(bytes(d))[:1 << a[3]]
        last = time.time()
    return status, bytes(raw)


def chunks(data):
    """(nn, bytes) pieces: 1024 bytes while they fit, then the largest power of two that fits."""
    pos = 0
    while pos < len(data):
        n = 0x400
        while pos + n > len(data):
            n >>= 1
        yield n.bit_length() - 1, data[pos:pos + n]
        pos += n


def write(c, cmd, args, data, pace=0.0, timeout=5.0, verbose=False):
    """A write command: the command, its status, then the data chunks each answered on 50 00 01 10.

    Returns (status, [progress bytes]). Stops at the first chunk not answered or answered above 100."""
    st = command(c, cmd, args, timeout)
    if verbose:
        print('command status', st, flush=True)
    if st is None or st[1] not in (0,):
        return st, []
    prog = []
    for nn, piece in chunks(data):
        c.send(L.dt1([0x50, 0, 1, nn], list(X.pack7(piece))))
        p = c.wait_dt1([0x50, 0, 1], timeout)
        if not p:
            prog.append(None)
            break
        v = p[1][0] if p[1] else None
        prog.append(v)
        if verbose and (len(prog) % 64 == 0 or v == 100):
            print(' chunk', len(prog), 'progress', v, flush=True)
        if v is None or v >= 100:
            break
        if pace:
            time.sleep(pace)
    return st, prog


def backup(out):
    os.makedirs(out, exist_ok=True)
    c = Ctrl()
    plan = [('system', 0x31, [0], 0x2F0), ('patterns', 0x41, n7(0) + n7(128), 128 * 0x5FB8),
            ('kits', 0x51, n7(0) + n7(128), 128 * 0x520), ('tones', 0x61, n7(0) + n7(1024), 1024 * 0x24),
            ('records', 0x71, n7(0) + n7(1024), 1024 * 0x40)]
    for name, cmd, args, size in plan:
        t0 = time.time()
        st, raw = read(c, cmd, args, size)
        open(os.path.join(out, name + '.bin'), 'wb').write(raw)
        print(f'{name}: status {st}, {len(raw)} of {size} bytes, {time.time() - t0:.1f} s', flush=True)
    got = L.read(c.mi, c.mo, [1, 0, 0, 0], 0x42)
    open(os.path.join(out, 'state.bin'), 'wb').write(bytes(got[k] for k in sorted(got)))


def main():
    if not L.ARGS:
        print(__doc__)
        return
    if L.ARGS[0] == 'backup':
        backup(L.ARGS[1])
    elif L.ARGS[0] == 'status':
        cmd = int(L.ARGS[1], 16)
        args = [int(x, 16) for x in L.ARGS[2:]]
        print(command(Ctrl(), cmd, args))


if __name__ == '__main__':
    main()
