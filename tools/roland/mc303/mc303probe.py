"""Probe the MC-303's individual parameters with one RQ1 each (the unit answers one parameter per request) and
compare them with the bulk dumps. See docs/devices/roland-mc303.md.

  python -I tools/roland/mc303/mc303probe.py scan "00 40 19 00" 128 [--size 1] [--wait 0.15] [--json out.json]
      one RQ1 per address from the start for `count` addresses (7-bit arithmetic): prints the DT1 that came back
  python -I tools/roland/mc303/mc303probe.py bulk48 [--json out.json]
      the 48 bulk, decoded from nibbles: system 1, system 2, part blocks 0-F (bytes)
  python -I tools/roland/mc303/mc303probe.py bulk49 0|1 [--json out.json]
      the 49 bulk of MAP1 / MAP2, every packet as sent (address, data)

  python -I tools/roland/mc303/mc303probe.py bulkdiff 8 "13=00/01" "14=02/01" ...
      for each "addr=test/orig" of part block n (40 1n addr): DT1 the test value, read the 48 bulk, print which bytes
      of the block's bulk image changed, DT1 the original value back

  python -I tools/roland/mc303/mc303probe.py drumdiff 1 "4:3C=50" ...
      MAP m (0 = MAP1, 1 = MAP2): for each "param:note=test" (param 1-8 as 41 m1-m8 rr): read the old value (RQ1), DT1
      the test value, read the 49 bulk, print which raw bulk bytes changed (address: old->new), DT1 the old value back

  python -I tools/roland/mc303/mc303probe.py drum49 0|1 [--write] [--json out.json]
      MAP m: the 49 bulk read from 49 m2 00 (the OS's sender walks the note record from LEVEL: LEVEL, PLAY NOTE, GROUP,
      PAN, REVERB, CHORUS, Rx bits) against the read from 49 m0 00 and the 128 single LEVEL reads; --write: the
      receiver's order (from 49 m0 00: PLAY NOTE, LEVEL, ...) sent with one level changed, checked, then sent as read

Options: --port "MIDI (OCTA-CAPTURE)" --dev 10.
"""
import json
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


PORT = opt('--port', 'MIDI (OCTA-CAPTURE)')
DEV = int(opt('--dev', '10'), 16)
WAIT = float(opt('--wait', '0.15'))
SIZE = int(opt('--size', '1'))
OUT = opt('--json', None)
MODEL = [0x00, 0x03]


def hx(s):
    return [int(x, 16) for x in s.split()]


def checksum(b):
    return (128 - sum(b) % 128) % 128


def a2i(a):
    v = 0
    for x in a:
        v = v * 128 + x
    return v


def i2a(n, k=4):
    out = []
    for _ in range(k):
        out.insert(0, n % 128)
        n //= 128
    return out


def rq1(addr, size):
    body = addr + size
    return [0xF0, 0x41, DEV, *MODEL, 0x11, *body, checksum(body), 0xF7]


def open_ports():
    mi, mo = rtmidi.MidiIn(), rtmidi.MidiOut()
    mi.ignore_types(sysex=False, timing=True, active_sense=True)
    ii = [i for i, n in enumerate(mi.get_ports()) if PORT in n]
    oo = [i for i, n in enumerate(mo.get_ports()) if PORT in n]
    if not ii or not oo:
        raise SystemExit('port not found: %s' % PORT)
    mi.open_port(ii[0])
    mo.open_port(oo[0])
    return mi, mo


def collect(mi, first, quiet):
    got, t0, last = [], time.time(), None
    while True:
        m = mi.get_message()
        now = time.time()
        if m:
            if m[0] and m[0][0] == 0xF0:
                got.append(m[0])
            last = now
            continue
        if last is None and now - t0 > first:
            break
        if last is not None and now - last > quiet:
            break
        time.sleep(0.001)
    return got


def dt1s(msgs):
    out = []
    for m in msgs:
        if len(m) > 11 and m[1] == 0x41 and m[3:5] == MODEL and m[5] == 0x12 and checksum(m[6:-2]) == m[-2]:
            out.append((m[6:10], m[10:-2]))
    return out


def request(mi, mo, addr, size, first=None, quiet=None):
    while mi.get_message():
        pass
    mo.send_message(rq1(addr, size))
    return dt1s(collect(mi, first if first is not None else WAIT * 4, quiet if quiet is not None else WAIT))


def cmd_scan(mi, mo, start, count):
    base = a2i(hx(start))
    res = {}
    for k in range(count):
        a = i2a(base + k)
        got = request(mi, mo, a, i2a(SIZE))
        key = ' '.join('%02X' % x for x in a)
        res[key] = [[' '.join('%02X' % x for x in ad), ' '.join('%02X' % x for x in d)] for ad, d in got]
        print(key, '->', '; '.join('%s: %s' % (x, y) for x, y in res[key]) if got else '(none)')
        sys.stdout.flush()
    return res


def bulk(mi, mo, addr, size):
    got = request(mi, mo, hx(addr), hx(size), first=3.0, quiet=0.6)
    buf = {}
    for ad, d in got:
        a = a2i(ad)
        for i, x in enumerate(d):
            buf[a + i] = x
    return got, buf


def cmd_bulk48(mi, mo):
    got, buf = bulk(mi, mo, '00 48 00 00', '00 00 1D 10')
    base = a2i([0, 0x48, 0, 0])

    def nib(off, n):
        return [(buf.get(base + off + 2 * k, 0) << 4) | buf.get(base + off + 2 * k + 1, 0) for k in range(n)]
    res = {'sys1': nib(0, 8), 'sys2': nib(0x10, 128), 'blocks': [nib(0x90 + n * 0xE0, 112) for n in range(16)], 'packets': len(got)}
    print('packets', len(got))
    print('sys1', ' '.join('%02X' % x for x in res['sys1']))
    for r in range(0, 128, 16):
        print('sys2 %02X' % r, ' '.join('%02X' % x for x in res['sys2'][r:r + 16]))
    for n, b in enumerate(res['blocks']):
        print('blk %X' % n, ' '.join('%02X' % x for x in b))
    return res


def cmd_bulk49(mi, mo, m):
    got, _ = bulk(mi, mo, '00 49 %X0 00' % m, '00 00 0E 18')
    res = [[' '.join('%02X' % x for x in ad), ' '.join('%02X' % x for x in d)] for ad, d in got]
    for ad, d in res:
        print(ad, d[:60], '...')
    return res


def dt1(addr, data):
    body = addr + data
    return [0xF0, 0x41, DEV, *MODEL, 0x12, *body, checksum(body), 0xF7]


BULK_INDEX = {8: 9, 9: 8}  # bulk part images are in part order: blocks 8 and 9 swap places


def part_image(mi, mo, n):
    _, buf = bulk(mi, mo, '00 48 00 00', '00 00 1D 10')
    base = a2i([0, 0x48, 0, 0]) + 0x90 + BULK_INDEX.get(n, n) * 0xE0
    return [(buf.get(base + 2 * k, 0) << 4) | buf.get(base + 2 * k + 1, 0) for k in range(112)]


def cmd_bulkdiff(mi, mo, n, tests):
    ref = part_image(mi, mo, n)
    out = {}
    for t in tests:
        a, vals = t.split('=')
        test, orig = vals.split('/')
        addr = [0, 0x40, (0x20 if a.startswith('c') else 0x10) | n, int(a.lstrip('c'), 16)]  # c05: 40 2n 05
        mo.send_message(dt1(addr, hx(test.replace('.', ' '))))
        time.sleep(0.1)
        img = part_image(mi, mo, n)
        mo.send_message(dt1(addr, hx(orig.replace('.', ' '))))
        time.sleep(0.1)
        diff = ['%02X: %02X->%02X' % (k, ref[k], img[k]) for k in range(112) if ref[k] != img[k]]
        out[t] = diff
        print(t, '|', ', '.join(diff) or 'no change')
        sys.stdout.flush()
    back = part_image(mi, mo, n)
    print('restored' if back == ref else 'NOT RESTORED: ' + ', '.join('%02X' % k for k in range(112) if back[k] != ref[k]))
    return out


def drum_image(mi, mo, m):
    _, buf = bulk(mi, mo, '00 49 %X0 00' % m, '00 00 0E 18')
    return buf


def cmd_drumdiff(mi, mo, m, tests):
    ref = drum_image(mi, mo, m)
    out = {}
    for t in tests:
        pn, rest = t.split(':')
        note, test = rest.split('=')
        addr = [0, 0x41, (m << 4) | int(pn), int(note, 16)]
        got = request(mi, mo, addr, [0, 0, 0, 1])
        old = got[0][1] if got else None
        mo.send_message(dt1(addr, hx(test)))
        time.sleep(0.1)
        img = drum_image(mi, mo, m)
        if old is not None:
            mo.send_message(dt1(addr, list(old)))
            time.sleep(0.1)
        keys = sorted(set(ref) | set(img))
        diff = ['%s: %02X->%02X' % (' '.join('%02X' % x for x in i2a(k)[1:]), ref.get(k, -1), img.get(k, -1)) for k in keys if ref.get(k) != img.get(k)]
        out[t] = {'old': old and ' '.join('%02X' % x for x in old), 'diff': diff}
        print(t, 'old', out[t]['old'], '|', ', '.join(diff[:12]) or 'no change', '...' if len(diff) > 12 else '')
        sys.stdout.flush()
    back = drum_image(mi, mo, m)
    print('restored' if back == ref else 'NOT RESTORED: %d bytes' % sum(1 for k in ref if ref[k] != back.get(k)))
    return out


def arrays49(buf, start, count):
    """count arrays of 128 bytes (nibble pairs) from address 49 xx 00 = start in a bulk buffer"""
    base = a2i(start)
    out = []
    for j in range(count):
        a = base + j * 256  # 256 nibbles an array: two 128-address pages
        out.append([(buf.get(a + 2 * n, 0) << 4) | buf.get(a + 2 * n + 1, 0) for n in range(128)])
    return out


def bulk49_packets(m, arrays):
    """The 49 bulk in the receiver's order (OS F89BAD): from 49 m0 00 PLAY NOTE, LEVEL, GROUP, PAN, REVERB, CHORUS,
    Rx bits, then the 12-character map name (taken and dropped); DT1 packets of 128 nibbles"""
    nib = []
    for arr in arrays:
        for v in arr:
            nib += [v >> 4, v & 15]
    nib += [2, 0] * 12
    base = a2i([0, 0x49, m << 4, 0])
    return [dt1(i2a(base + k), nib[k:k + 128]) for k in range(0, len(nib), 128)]


def cmd_drum49(mi, mo, m, write):
    """the 49 bulk from 49 m2 00 (LEVEL first) against the one from 49 m0 00 and the single LEVEL reads; with --write
    the receiver test: the bulk sent back in the receiver's order with one level changed, checked by RQ1, then sent
    back as read"""
    _, buf = bulk(mi, mo, '00 49 %X2 00' % m, '00 00 0E 00')
    a = arrays49(buf, [0, 0x49, (m << 4) | 2, 0], 7)  # LEVEL, PLAY NOTE, GROUP, PAN, REVERB, CHORUS, Rx bits
    _, buf0 = bulk(mi, mo, '00 49 %X0 00' % m, '00 00 0C 00')
    b = arrays49(buf0, [0, 0x49, m << 4, 0], 6)  # PLAY NOTE, GROUP, PAN, REVERB, CHORUS, Rx bits
    print('49 m2 00 arrays 1-6 == 49 m0 00 arrays 0-5:', a[1:] == b)
    levels = []
    for n in range(128):
        got = request(mi, mo, [0, 0x41, (m << 4) | 2, n], [0, 0, 0, 1], first=1.0, quiet=0.15)
        levels.append(got[0][1][0] if got else None)
    print('LEVEL array == single reads (41 m2 rr):', a[0] == levels, '(%d missing)' % levels.count(None))
    res = {'from_m2': a, 'from_m0': b, 'levels': levels}
    if write:
        note = 36
        test = [list(x) for x in a]
        test[0][note] = (a[0][note] + 1) & 0x7F
        order = [test[1], test[0], test[2], test[3], test[4], test[5], test[6]]
        for p in bulk49_packets(m, order):
            mo.send_message(p)
            time.sleep(0.06)
        time.sleep(0.2)
        got = request(mi, mo, [0, 0x41, (m << 4) | 2, note], [0, 0, 0, 1], first=1.0)
        print('level of note %d after the bulk: %s (sent %d, was %d)' % (note, got[0][1][0] if got else None, test[0][note], a[0][note]))
        _, buf2 = bulk(mi, mo, '00 49 %X2 00' % m, '00 00 0E 00')
        a2 = arrays49(buf2, [0, 0x49, (m << 4) | 2, 0], 7)
        print('every other array as sent:', [x == y for x, y in zip(a2, test)])
        for p in bulk49_packets(m, [a[1], a[0], a[2], a[3], a[4], a[5], a[6]]):
            mo.send_message(p)
            time.sleep(0.06)
        time.sleep(0.2)
        _, buf3 = bulk(mi, mo, '00 49 %X2 00' % m, '00 00 0E 00')
        print('put back, read again equal:', arrays49(buf3, [0, 0x49, (m << 4) | 2, 0], 7) == a)
        res['after_test'] = a2
    return res


def main():
    if not ARGS:
        print(__doc__)
        return
    mi, mo = open_ports()
    try:
        cmd = ARGS[0]
        if cmd == 'scan':
            res = cmd_scan(mi, mo, ARGS[1], int(ARGS[2]))
        elif cmd == 'bulk48':
            res = cmd_bulk48(mi, mo)
        elif cmd == 'bulkdiff':
            res = cmd_bulkdiff(mi, mo, int(ARGS[1], 16), ARGS[2:])
        elif cmd == 'drumdiff':
            res = cmd_drumdiff(mi, mo, int(ARGS[1]), ARGS[2:])
        elif cmd == 'bulk49':
            res = cmd_bulk49(mi, mo, int(ARGS[1]))
        elif cmd == 'drum49':
            res = cmd_drum49(mi, mo, int(ARGS[1]), '--write' in ARGS)
        else:
            print(__doc__)
            return
        if OUT:
            with open(OUT, 'w') as f:
                json.dump(res, f, indent=1)
    finally:
        mi.close_port()
        mo.close_port()


if __name__ == '__main__':
    main()
