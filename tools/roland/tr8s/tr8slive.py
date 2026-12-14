"""Talk to a Roland TR-8S over MIDI (python-rtmidi) for research and hardware checks.

The unit shows two USB MIDI ports: 'TR-8S' (notes, CC, clock, program change; the
same data as MIDI OUT / IN DIN) and 'TR-8S CTRL' (the SysEx parameter port).
Port names are matched exactly (the trailing index Windows adds is ignored), so
'TR-8S' never opens 'TR-8S CTRL' and no other device's port is ever opened.

usage:
  python -I tr8slive.py ports
  python -I tr8slive.py identity [--port "TR-8S CTRL"]
  python -I tr8slive.py read ADDR SIZE [--port ...]        ADDR "30 00 00 00", SIZE hex ("10" or "00 00 00 10")
  python -I tr8slive.py write ADDR BYTES...                 DT1 to the CTRL port
  python -I tr8slive.py raw HEX...                          send any bytes, print replies
  python -I tr8slive.py listen SECONDS                      print everything both ports send
"""
import sys
import time

import rtmidi

ARGS = sys.argv[1:]


def opt(name, default):
    if name in ARGS:
        i = ARGS.index(name)
        v = ARGS[i + 1]
        del ARGS[i:i + 2]
        return v
    return default


PORT = opt('--port', 'TR-8S CTRL')
MODEL = [0x00, 0x00, 0x00, 0x45]
DEV = int(opt('--dev', '10'), 16)
QUIET = float(opt('--quiet', '0.5'))
ALLOWED = ('TR-8S', 'TR-8S CTRL')


def base_name(n):
    """'TR-8S CTRL 36' -> 'TR-8S CTRL' (Windows adds the port index)."""
    parts = n.rsplit(' ', 1)
    return parts[0] if len(parts) == 2 and parts[1].isdigit() else n


def find(names, want):
    for i, n in enumerate(names):
        if base_name(n) == want:
            return i
    return None


def open_port(want=None):
    want = want or PORT
    if want not in ALLOWED:
        sys.exit(f'refusing to open {want!r}: only {ALLOWED}')
    mi, mo = rtmidi.MidiIn(), rtmidi.MidiOut()
    i, o = find(mi.get_ports(), want), find(mo.get_ports(), want)
    if i is None or o is None:
        sys.exit(f'port {want!r} not found')
    mi.open_port(i)
    mo.open_port(o)
    mi.ignore_types(sysex=False, timing=True, active_sense=True)
    return mi, mo


def checksum(b):
    return (128 - sum(b) % 128) % 128


def a2i(a):
    v = 0
    for x in a:
        v = v * 128 + (x & 0x7f)
    return v


def i2a(n, ln=4):
    out = [0] * ln
    for i in range(ln - 1, -1, -1):
        out[i] = n % 128
        n //= 128
    return out


def rq1(addr, size):
    body = list(addr) + i2a(size)
    return [0xf0, 0x41, DEV] + MODEL + [0x11] + body + [checksum(body), 0xf7]


def dt1(addr, data):
    body = list(addr) + list(data)
    return [0xf0, 0x41, DEV] + MODEL + [0x12] + body + [checksum(body), 0xf7]


def drain(mi):
    while mi.get_message():
        pass


def collect(mi, quiet=QUIET, total=10.0, first=2.0):
    """Collect messages until `quiet` seconds pass with nothing new (or `first` before any)."""
    out = []
    t0 = time.time()
    last = None
    while True:
        m = mi.get_message()
        now = time.time()
        if m:
            out.append(m[0])
            last = now
            continue
        if last is None and now - t0 > first:
            break
        if last is not None and now - last > quiet:
            break
        if now - t0 > total:
            break
        time.sleep(0.002)
    return out


def exchange(mi, mo, msgs, **kw):
    drain(mi)
    for m in msgs:
        mo.send_message(m)
        time.sleep(0.01)
    return collect(mi, **kw)


def hx(b):
    return ' '.join(f'{x:02X}' for x in b)


def parse_hex(s):
    return [int(x, 16) for x in s.replace(',', ' ').split()]


def dt1_payload(msg):
    """(addr list, data list) of a DT1 from this model, or None."""
    if len(msg) < 14 or msg[0] != 0xf0 or msg[1] != 0x41 or msg[3:7] != MODEL or msg[7] != 0x12:
        return None
    return msg[8:12], msg[12:-2]


def read(mi, mo, addr, size, **kw):
    """RQ1 and join the DT1 replies into {absolute address: byte}."""
    got = {}
    for m in exchange(mi, mo, [rq1(addr, size)], **kw):
        p = dt1_payload(m)
        if not p:
            continue
        a, d = p
        base = a2i(a)
        for k, x in enumerate(d):
            got[base + k] = x
    return got


def main():
    if not ARGS:
        print(__doc__)
        return
    cmd = ARGS[0]
    if cmd == 'ports':
        print('IN ', [n for n in rtmidi.MidiIn().get_ports() if base_name(n) in ALLOWED])
        print('OUT', [n for n in rtmidi.MidiOut().get_ports() if base_name(n) in ALLOWED])
    elif cmd == 'identity':
        mi, mo = open_port()
        for m in exchange(mi, mo, [[0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]]):
            print(hx(m))
    elif cmd == 'read':
        addr = parse_hex(ARGS[1])
        sz = parse_hex(ARGS[2])
        size = a2i(sz) if len(sz) > 1 else sz[0]
        mi, mo = open_port()
        for m in exchange(mi, mo, [rq1(addr, size)]):
            print(hx(m))
    elif cmd == 'write':
        addr = parse_hex(ARGS[1])
        data = parse_hex(' '.join(ARGS[2:]))
        mi, mo = open_port()
        for m in exchange(mi, mo, [dt1(addr, data)], first=0.5):
            print(hx(m))
    elif cmd == 'raw':
        mi, mo = open_port()
        for m in exchange(mi, mo, [parse_hex(' '.join(ARGS[1:]))]):
            print(hx(m))
    elif cmd == 'listen':
        secs = float(ARGS[1]) if len(ARGS) > 1 else 10
        ports = [open_port(p) for p in ALLOWED]
        t0 = time.time()
        while time.time() - t0 < secs:
            for name, (mi, _mo) in zip(ALLOWED, ports):
                m = mi.get_message()
                if m:
                    print(f'{time.time() - t0:7.3f} {name:10s} {hx(m[0])}')
            time.sleep(0.001)
    else:
        print(__doc__)


if __name__ == '__main__':
    main()
