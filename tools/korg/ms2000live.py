"""Talk to a Korg MS2000 / MS2000R / MS2000B / MS2000BR over MIDI (python-rtmidi) for hardware checks.

usage:
  python -I tools/korg/ms2000live.py identity
  python -I tools/korg/ms2000live.py req FUNC [DATA...]      send F0 42 3g 58 FUNC DATA F7, print the replies
  python -I tools/korg/ms2000live.py raw HEX...              send any bytes, print the replies
  python -I tools/korg/ms2000live.py backup DIR              every dump the unit answers (requests only)
  python -I tools/korg/ms2000live.py names FILE.syx          program names of a 40 / 4C / 50 dump
  python -I tools/korg/ms2000live.py put FILE.syx            send a dump file, print the unit's answer
  python -I tools/korg/ms2000live.py param ID VALUE          41 parameter change (ID hex, VALUE signed decimal)
  python -I tools/korg/ms2000live.py write PROG              11 program write request (PROG 0-127)
  python -I tools/korg/ms2000live.py compare A.syx B.syx     unpacked byte compare of two dumps
  python -I tools/korg/ms2000live.py plan PLAN.json OUT.json  run a sweep plan (tools/korg/ms2000_plan.mjs)
options: --port "2- MS2000"  --ch 1 (global channel 1-16)  --quiet 0.4  --first 3

Function codes are the MS2000(R) MIDI Implementation's (re/ms2000/docs/MS2000_MIDIimp.TXT).
"""
import json
import os
import sys
import time

ARGS = sys.argv[1:]


def opt(name, default):
    if name in ARGS:
        i = ARGS.index(name)
        v = ARGS[i + 1]
        del ARGS[i:i + 2]
        return v
    return default


PORT = opt('--port', '2- MS2000')
CH = int(opt('--ch', '1')) - 1
QUIET = float(opt('--quiet', '0.4'))
FIRST = float(opt('--first', '3'))

NAMES = {
    0x40: 'CURRENT PROGRAM DATA DUMP', 0x4C: 'PROGRAM DATA DUMP', 0x51: 'GLOBAL DATA DUMP',
    0x50: 'ALL DATA DUMP', 0x41: 'PARAMETER CHANGE', 0x42: 'MODE DATA', 0x4E: 'MODE CHANGE',
    0x26: 'DATA FORMAT ERROR', 0x23: 'DATA LOAD COMPLETED', 0x24: 'DATA LOAD ERROR',
    0x21: 'WRITE COMPLETED', 0x22: 'WRITE ERROR',
}
# unpacked sizes (NOTE 1-4)
SIZES = {0x40: 254, 0x4C: 254 * 128, 0x51: 200, 0x50: 254 * 128 + 200}


def open_ports():
    import rtmidi
    mi, mo = rtmidi.MidiIn(), rtmidi.MidiOut()
    ins = [i for i, n in enumerate(mi.get_ports()) if n.rsplit(' ', 1)[0] == PORT]
    outs = [i for i, n in enumerate(mo.get_ports()) if n.rsplit(' ', 1)[0] == PORT]
    if not ins or not outs:
        sys.exit(f'port {PORT!r} not found')
    mi.open_port(ins[0])
    mo.open_port(outs[0])
    mi.ignore_types(sysex=False, timing=True, active_sense=True)
    return mi, mo


def hx(b, n=None):
    b = list(b)
    s = ' '.join(f'{x:02X}' for x in (b if n is None else b[:n]))
    return s + (' ..' if n is not None and len(b) > n else '')


def msg(func, *data):
    return [0xF0, 0x42, 0x30 | CH, 0x58, func, *data, 0xF7]


def exchange(mi, mo, msgs, quiet=None, first=None, total=180.0):
    """Send messages, then collect replies until `quiet` s pass with nothing new (`first` s for the first)."""
    quiet = QUIET if quiet is None else quiet
    first = FIRST if first is None else first
    while mi.get_message():
        pass
    for m in msgs:
        mo.send_message(m)
        time.sleep(0.02)
    got, t0, last, tfirst = [], time.time(), None, None
    while True:
        m = mi.get_message()
        now = time.time()
        if m:
            d = m[0]
            # Windows MME (rtmidi) hands long SysEx over in 1024-byte buffers: join them
            if got and d and d[0] != 0xF0 and d[0] < 0xF8 and got[-1][-1] != 0xF7:
                got[-1] = got[-1] + d
            elif d not in msgs:  # an echo through a MIDI thru is not a reply
                got.append(d)
            if tfirst is None:
                tfirst = now - t0
            last = now
            continue
        if last is None and now - t0 > first:
            break
        if last is not None and now - last > quiet:
            break
        if now - t0 > total:
            break
        time.sleep(0.002)
    return got, (last or now) - t0, tfirst


def unpack(d):
    """Korg 7-bit packing: each group of 8 MIDI bytes = 1 byte of top bits (bit n = top bit of byte n) + 7."""
    out = []
    for i in range(0, len(d), 8):
        g = d[i:i + 8]
        hi = g[0]
        for j, b in enumerate(g[1:]):
            out.append(b | (0x80 if hi & (1 << j) else 0))
    return out


def pack(data):
    out = []
    for i in range(0, len(data), 7):
        g = data[i:i + 7]
        hi = 0
        for j, b in enumerate(g):
            if b & 0x80:
                hi |= 1 << j
        out.append(hi)
        out.extend(b & 0x7F for b in g)
    return out


def body(m):
    """(func, unpacked data) of an F0 42 3g 58 FUNC ... F7 message, or None."""
    m = list(m)
    if len(m) < 6 or m[:2] != [0xF0, 0x42] or (m[2] & 0xF0) != 0x30 or m[3] != 0x58 or m[-1] != 0xF7:
        return None
    f = m[4]
    return f, (unpack(m[5:-1]) if f in SIZES else m[5:-1])


def name_of(p):
    return bytes(p[0:12]).decode('latin-1')


def show(replies):
    for r in replies:
        b = body(r)
        if b:
            f, d = b
            extra = ''
            if f in SIZES:
                extra = f' unpacked {len(d)} (expect {SIZES[f]})'
            print(f'{len(r):6d} bytes {NAMES.get(f, hex(f))}{extra}: {hx(r, 20)}')
        else:
            print(f'{len(r):6d} bytes: {hx(r, 20)}')


def cmd_identity():
    mi, mo = open_ports()
    got, dt, _ = exchange(mi, mo, [[0xF0, 0x7E, 0x7F, 0x06, 0x01, 0xF7]])
    for m in got:
        print(hx(m))


PLAN = [
    ('mode', 0x12, 'mode data (42): 0 Program Play, 1 LCD Edit, 2 Global'),
    ('current-program', 0x10, 'current program edit buffer (40), 254 bytes'),
    ('global', 0x0E, 'global data (51), 200 bytes'),
    ('programs', 0x1C, 'all 128 programs A01-H16 (4C), 254 bytes each'),
    ('all', 0x0F, 'all data: 128 programs + global (50)'),
]


def cmd_backup(a):
    out = a[0]
    os.makedirs(out, exist_ok=True)
    mi, mo = open_ports()
    index = {}
    log = open(os.path.join(out, 'backup.log'), 'a')
    for name, func, what in PLAN:
        req = msg(func)
        got, dt, tfirst = exchange(mi, mo, [req], quiet=0.6, first=5)
        good = [g for g in got if body(g)]
        info = {'request': hx(req), 'what': what, 'messages': len(got), 'bytes': [len(g) for g in got],
                'seconds': round(dt, 2), 'first_reply_s': round(tfirst, 3) if tfirst is not None else None}
        for g in good:
            f, d = body(g)
            info.setdefault('functions', []).append(NAMES.get(f, hex(f)))
            if f in SIZES:
                info['unpacked'] = len(d)
                info['size_ok'] = len(d) == SIZES[f]
        with open(os.path.join(out, name + '.syx'), 'wb') as fh:
            for g in got:
                fh.write(bytes(g))
        index[name] = info
        line = f'{name}: {info}'
        print(line)
        log.write(time.strftime('%Y-%m-%d %H:%M:%S ') + line + '\n')
        time.sleep(0.5)
    json.dump(index, open(os.path.join(out, 'index.json'), 'w'), indent=1)
    mi.close_port()
    mo.close_port()


def read_syx(path):
    data = open(path, 'rb').read()
    msgs, cur = [], None
    for b in data:
        if b == 0xF0:
            cur = [b]
        elif cur is not None:
            cur.append(b)
            if b == 0xF7:
                msgs.append(cur)
                cur = None
    return msgs


def programs_of(path):
    """The 254-byte programs of a 40 / 4C / 50 dump file."""
    for m in read_syx(path):
        b = body(m)
        if not b:
            continue
        f, d = b
        if f == 0x40:
            return [d[:254]]
        if f in (0x4C, 0x50):
            return [d[i * 254:(i + 1) * 254] for i in range(128)]
    return []


def slot(n):
    return 'ABCDEFGH'[n // 16] + f'{n % 16 + 1:02d}'


def cmd_names(a):
    for i, p in enumerate(programs_of(a[0])):
        print(slot(i), repr(name_of(p)), 'mode', (p[16] >> 4) & 3)


def cmd_put(a):
    mi, mo = open_ports()
    msgs = read_syx(a[0])
    got, dt, _ = exchange(mi, mo, msgs, quiet=0.6, first=8)
    print(f'sent {len(msgs)} message(s); {len(got)} repl(ies) in {dt:.2f} s')
    show(got)


def cmd_param(a):
    pid = int(a[0], 16)
    v = int(a[1]) & 0x3FFF
    mi, mo = open_ports()
    got, dt, _ = exchange(mi, mo, [msg(0x41, pid & 0x7F, pid >> 7, v & 0x7F, v >> 7)], quiet=0.3, first=1.5)
    show(got)


def cmd_write(a):
    mi, mo = open_ports()
    got, dt, _ = exchange(mi, mo, [msg(0x11, 0, int(a[0]))], quiet=0.6, first=5)
    show(got)


def cmd_compare(a):
    pa = {}
    for path in a[:2]:
        for m in read_syx(path):
            b = body(m)
            if b and b[0] in SIZES:
                pa[path] = b[1]
    x, y = (pa.get(p) for p in a[:2])
    if x is None or y is None:
        sys.exit('no dump data in one of the files')
    diff = [i for i in range(max(len(x), len(y))) if i >= len(x) or i >= len(y) or x[i] != y[i]]
    print(f'{len(x)} / {len(y)} bytes, {len(diff)} differ')
    for i in diff[:80]:
        where = f'program {slot(i // 254)} byte {i % 254}' if i < 32512 else f'global byte {i - 32512}'
        print(f'  {i:6d} ({where}): {x[i] if i < len(x) else None} -> {y[i] if i < len(y) else None}')
    return len(diff)


def ask(mi, mo, m, want, timeout=3.0):
    """Send one message and wait for the first reply whose function is in `want` (or 24 / 26)."""
    while mi.get_message():
        pass
    mo.send_message(m)
    t0, buf = time.time(), []
    while time.time() - t0 < timeout:
        r = mi.get_message()
        if not r:
            time.sleep(0.001)
            continue
        d = r[0]
        if d and d[0] == 0xF0:
            buf = list(d)
        elif buf and d and d[0] < 0xF8:
            buf += d
        else:
            continue
        if buf and buf[-1] == 0xF7:
            b = body(buf)
            if b and b[0] in tuple(want) + (0x24, 0x26):
                return buf
            buf = []
    return None


def cmd_plan(a):
    """plan PLAN.json OUT.json: run a sweep plan (tools/korg/ms2000_plan.mjs): for each step the baseline
    program goes to the edit buffer (40), LCD Edit mode (4E 01), the parameter change (41), then the edit
    buffer is read (10)."""
    plan = json.load(open(a[0]))
    out = a[1]
    mi, mo = open_ports()
    t0 = time.time()
    for n, s in enumerate(plan['steps']):
        base = bytes.fromhex(plan['bases'][s['base']])
        r = ask(mi, mo, [0xF0, 0x42, 0x30 | CH, 0x58, 0x40, *pack(list(base)), 0xF7], (0x23,))
        if not r or r[4] != 0x23:
            print('baseline not taken', s['key'], r and hx(r))
        ask(mi, mo, msg(0x4E, 1, 0), (0x23,))
        v = s['value'] & 0x3FFF
        r = ask(mi, mo, msg(0x41, s['id'] & 0x7F, s['id'] >> 7, v & 0x7F, v >> 7), (0x23,))
        s['reply'] = r[4] if r else None
        r = ask(mi, mo, msg(0x10), (0x40,))
        s['got'] = bytes(body(r)[1]).hex() if r and r[4] == 0x40 else None
        if n % 50 == 49 or n == len(plan['steps']) - 1:
            json.dump(plan, open(out, 'w'), indent=1)
            print(f'{n + 1}/{len(plan["steps"])} steps, {time.time() - t0:.0f} s')
    mi.close_port()
    mo.close_port()


def main():
    if not ARGS:
        sys.exit(__doc__)
    cmd, rest = ARGS[0], ARGS[1:]
    if cmd == 'identity':
        cmd_identity()
    elif cmd == 'req':
        mi, mo = open_ports()
        got, dt, tf = exchange(mi, mo, [msg(int(rest[0], 16), *[int(x, 16) for x in rest[1:]])])
        print(f'{len(got)} repl(ies) in {dt:.2f} s (first after {tf})')
        show(got)
    elif cmd == 'raw':
        mi, mo = open_ports()
        got, dt, _ = exchange(mi, mo, [[int(x, 16) for x in rest]])
        show(got)
    elif cmd == 'backup':
        cmd_backup(rest)
    elif cmd == 'names':
        cmd_names(rest)
    elif cmd == 'put':
        cmd_put(rest)
    elif cmd == 'param':
        cmd_param(rest)
    elif cmd == 'write':
        cmd_write(rest)
    elif cmd == 'plan':
        cmd_plan(rest)
    elif cmd == 'compare':
        sys.exit(1 if cmd_compare(rest) else 0)
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    main()
