"""Talk to a Yamaha EX5 / EX5R / EX7 over MIDI (python-rtmidi) for backups and hardware checks.

usage:
  python -I tools/yamaha/ex5live.py identity            [--port KS4]
  python -I tools/yamaha/ex5live.py req ID AH AM AL     a bulk dump request (ID 5B or 57), prints the replies
  python -I tools/yamaha/ex5live.py backup DIR           every documented bulk the unit answers, into DIR
  python -I tools/yamaha/ex5live.py raw HEX...          send any bytes, print replies (writes: only with care)
  python -I tools/yamaha/ex5live.py verify FILE.syx...  compare the unit's data with backup files (requests only)
  python -I tools/yamaha/ex5live.py seq PLAN.json OUT.json  messages with the editor's gaps, then a read-back

Requests (F0 43 2n id ah am al F7) change nothing on the unit. Replies are bulk dumps
F0 43 0n id bh bl ah am al dd.. cc F7 (byte count = 7-bit bh:bl, checksum over count, address, data).
"""
import json
import os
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


PORT = opt('--port', 'KS4')
DEV = int(opt('--dev', '0'), 16)
QUIET = float(opt('--quiet', '0.5'))
FIRST = float(opt('--first', '3.0'))
# the time the unit needs after a voice bulk before it answers requests again (a normal voice 0.3 s, a drum voice
# about 0.6 s: measured)
SETTLE = float(opt('--settle', '0.3'))
# the quiet time that ends a reply (a drum voice arrives in 1 KB pieces about 0.33 s apart: use 0.6)
RQUIET = float(opt('--rquiet', '0.15'))


def open_ports():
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


def request(id_, ah, am, al):
    return [0xF0, 0x43, 0x20 | DEV, id_, ah, am, al, 0xF7]


def checksum_ok(m):
    """A bulk F0 43 0n id bh bl ah am al data cc F7: count + address + data + cc = 0 mod 128."""
    if len(m) < 11 or m[0] != 0xF0 or m[1] != 0x43 or (m[2] & 0xF0) != 0:
        return None
    return sum(m[4:-1]) % 128 == 0


def exchange(mi, mo, msgs, quiet=QUIET, first=FIRST, total=120.0):
    """Send messages, then collect replies until `quiet` seconds pass with nothing new (after the first)."""
    while mi.get_message():
        pass
    for m in msgs:
        mo.send_message(m)
        time.sleep(0.02)
    got, t0, last = [], time.time(), None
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
            last = now
            continue
        if last is None and now - t0 > first:
            break
        if last is not None and now - last > quiet:
            break
        if now - t0 > total:
            break
        time.sleep(0.002)
    return got, (last or now) - t0


def cmd_identity():
    mi, mo = open_ports()
    got, _ = exchange(mi, mo, [[0xF0, 0x7E, 0x7F, 0x06, 0x01, 0xF7]])
    for m in got:
        print(hx(m))


def cmd_req(a):
    id_, ah, am, al = (int(x, 16) for x in a[:4])
    mi, mo = open_ports()
    got, dt = exchange(mi, mo, [request(id_, ah, am, al)])
    print(f'{len(got)} message(s) in {dt:.2f} s')
    for m in got:
        print(len(m), 'bytes', 'sum ok' if checksum_ok(m) else 'sum BAD/none', hx(m, 24))


# Every bulk the EX5 data list documents (MIDI Data Format, Bulk Dump / Table 8-15).
def plan():
    p = [
        ('current-voice', 0x5B, 0x40, 0x00, 0x00),  # Voice mode only
        ('current-vl', 0x57, 0x20, 0x00, 0x00),  # Voice mode only (a VL voice)
        ('current-perf-common', 0x5B, 0x10, 0x00, 0x00),  # Performance mode only
    ]
    p += [(f'current-perf-part{n + 1:02d}', 0x5B, 0x30 + n, 0x00, 0x00) for n in range(16)]
    p += [(f'perf-{n + 1:03d}', 0x5B, 0x11, 0x00, n) for n in range(128)]
    for b, name in ((3, 'int1'), (4, 'int2'), (1, 'pre1'), (2, 'pre2')):
        p += [(f'voice-{name}-{n + 1:03d}', 0x5B, 0x50 + b, 0x00, n) for n in range(128)]
    p += [(f'vl-{257 + n}', 0x57, 0x31, 0x00, n) for n in range(16)]
    return p


def cmd_backup(a):
    out = a[0]
    only = a[1] if len(a) > 1 else None
    os.makedirs(out, exist_ok=True)
    mi, mo = open_ports()
    idx_path = os.path.join(out, 'index.json')
    index = json.load(open(idx_path)) if os.path.exists(idx_path) else {}
    for name, id_, ah, am, al in plan():
        if only and not name.startswith(only):
            continue
        if name in index and index[name].get('ok'):
            continue
        req = request(id_, ah, am, al)
        got, dt = exchange(mi, mo, [req])
        sums = [checksum_ok(m) for m in got]
        ok = bool(got) and all(sums)
        if got:
            with open(os.path.join(out, name + '.syx'), 'wb') as f:
                for m in got:
                    f.write(bytes(m))
        index[name] = {'request': hx(req), 'messages': len(got), 'bytes': sum(len(m) for m in got),
                       'seconds': round(dt, 2), 'ok': ok,
                       'first': hx(got[0], 20) if got else None,
                       'name': ''.join(chr(c) for c in got[0][9:21]) if got and ok and len(got[0]) > 21 else None}
        print(name, index[name]['messages'], index[name]['bytes'], index[name]['seconds'], 'ok' if ok else ('NO REPLY' if not got else 'SUM BAD'), index[name]['name'] or '')
        with open(idx_path, 'w') as f:
            json.dump(index, f, indent=1)
        time.sleep(0.1)


def unpack(d):
    """The EX5's 7-to-8 packing: each group of up to 7 bytes is followed by a byte holding their top bits
    (bit j = byte j of the group)."""
    out = bytearray()
    for i in range(0, len(d), 8):
        g = d[i:i + 8]
        n = len(g) - 1
        for j in range(n):
            out.append(g[j] | (0x80 if g[n] >> j & 1 else 0))
    return bytes(out)


def pack(u):
    out = bytearray()
    for i in range(0, len(u), 7):
        g = u[i:i + 7]
        msb = 0
        for j, b in enumerate(g):
            out.append(b & 0x7F)
            msb |= (b >> 7) << j
        out.append(msb)
    return bytes(out)


def bulk(id_, addr, data):
    n = len(data)
    body = [n >> 7, n & 0x7F] + list(addr) + list(data)
    return [0xF0, 0x43, DEV, id_] + body + [(-sum(body)) & 0x7F, 0xF7]


def pchange(id_, addr, value, nbytes):
    data = [(value >> (7 * k)) & 0x7F for k in range(nbytes - 1, -1, -1)]
    return [0xF0, 0x43, 0x10 | DEV, id_] + list(addr) + data + [0xF7]


def read_voice(mi, mo, addr=(0x40, 0, 0), tries=2):
    """The voice edit buffer (or another 5B address): asked again once when the unit is still busy (it ignores
    requests while it loads a voice)."""
    for _ in range(tries):
        got, _ = exchange(mi, mo, [request(0x5B, *addr)], quiet=RQUIET, first=1.5)
        m = [g for g in got if len(g) > 11 and g[3] == 0x5B and tuple(g[6:9]) == tuple(addr)]
        if m and checksum_ok(m[0]):
            return m[0]
    return None


def read_vl(mi, mo, addr=(0x20, 0, 0)):
    """The VL edit buffer (57 20 00 00) or a VL user voice (57 31 00 nn): its 1387 bytes of 7-bit data."""
    got, _ = exchange(mi, mo, [request(0x57, *addr)], quiet=0.15)
    m = [g for g in got if len(g) > 11 and g[3] == 0x57 and tuple(g[6:9]) == tuple(addr)]
    return m[0] if m and checksum_ok(m[0]) else None


def cmd_sweep(a):
    """sweep PARAMS.json BASELINE.syx OUT.json: map each parameter change onto the edit-buffer bulk.
    PARAMS: [{key, addr: [ah, am, al], bytes, max, values?, read?}]. The baseline (one or more bulks, e.g. a voice,
    or a performance common and part 1) is sent before each probe; each parameter is set to each value (default
    0, 1 and max), the bulk at `read` (default the voice edit buffer 40 00 00) read back and compared."""
    params = json.load(open(a[0]))
    raw = open(a[1], 'rb').read()
    base_msgs = [list(x) + [0xF7] for x in raw.split(bytes([0xF7])) if x]
    out_path = a[2]
    res = json.load(open(out_path)) if os.path.exists(out_path) else {}
    mi, mo = open_ports()

    def put_base():
        while mi.get_message():
            pass
        for m in base_msgs:
            mo.send_message(m)
            # the unit ignores requests while it loads a voice: 0.3 s after the end of the bulk is enough (--settle)
            time.sleep(len(m) / 3125 + SETTLE)

    base = {}

    def baseline(addr):
        if addr not in base:
            put_base()
            b0 = read_voice(mi, mo, addr)
            if not b0:
                sys.exit(f'no reply for {addr}')
            base[addr] = unpack(b0[9:-2])
            sent = [m for m in base_msgs if tuple(m[6:9]) == addr]
            print('baseline', addr, len(base[addr]), 'bytes, equal to the sent bulk:', bool(sent) and b0[9:-2] == sent[0][9:-2], flush=True)
        return base[addr]

    for p in params:
        if p['key'] in res:
            continue
        addr = tuple(p.get('read', (0x40, 0, 0)))
        u0 = baseline(addr)
        r = {}
        put_base()
        for v in p.get('values') or sorted({p['max'], 0, 1}):
            mo.send_message(pchange(p.get('id', 0x5B), p['addr'], v, p['bytes']))
            time.sleep(0.03)
            m = read_voice(mi, mo, addr)
            if not m:
                r[str(v)] = 'no reply'
                continue
            u = unpack(m[9:-2])
            diff = [[i, u0[i], u[i]] for i in range(min(len(u), len(u0))) if u[i] != u0[i]]
            if len(u) != len(u0):
                diff.append(['len', len(u0), len(u)])
            r[str(v)] = diff
        res[p['key']] = r
        print(p['key'], json.dumps(r)[:160], flush=True)
        with open(out_path, 'w') as f:
            json.dump(res, f, indent=0)
    put_base()


def cmd_put(a):
    """put FILE.syx: send a bulk file (e.g. a voice to the edit buffer), then read the edit buffer back."""
    msgs = open(a[0], 'rb').read()
    mi, mo = open_ports()
    for part in msgs.split(b'\xf7'):
        if part:
            mo.send_message(list(part) + [0xF7])
            time.sleep(0.05 + len(part) / 3000)
    m = read_voice(mi, mo)
    print('edit buffer reply', len(m) if m else None)
    if m and len(a) > 1:
        open(a[1], 'wb').write(bytes(m))


def send_all(mi, mo, msgs):
    for m in msgs:
        mo.send_message(list(m))
        time.sleep(len(m) / 3125 + (SETTLE if len(m) > 100 else 0.03))


def cmd_check(a):
    """check PLAN.json OUT.json: for each step (tools/yamaha/ex5_plan.mjs) send `before` (a voice), then `msgs`,
    read the edit buffer and compare its unpacked data with `expect`."""
    plan = json.load(open(a[0]))
    mi, mo = open_ports()
    res, bad = [], 0
    for s in plan:
        while mi.get_message():
            pass
        if s.get('before'):
            send_all(mi, mo, s['before'])
        send_all(mi, mo, s['msgs'])
        vl = s.get('read') == 'vl'
        # read: 'vl' (57 20 00 00 or s.addr), a 5B address [ah, am, al] (e.g. a performance block), else the voice
        blk = tuple(s['read']) if isinstance(s.get('read'), list) else (0x40, 0, 0)
        m = read_vl(mi, mo, tuple(s.get('addr', (0x20, 0, 0)))) if vl else read_voice(mi, mo, blk)
        if not m:
            res.append({'label': s['label'], 'result': 'no reply'})
            bad += 1
            print(s['label'], 'NO REPLY', flush=True)
            continue
        u = bytes(m[9:-2]) if vl else unpack(bytes(m[9:-2]))
        exp = s['expect']
        diff = [[i, exp[i], u[i]] for i in range(len(exp)) if i >= len(u) or u[i] != exp[i]]
        # a block of fixed size (performance common 132 / part 126): the packing pad byte is not data
        tail = [] if s.get('fixed') else [i for i in range(len(exp), len(u)) if u[i]]
        ok = not diff and not tail
        # the value landed on its own byte but the unit clamped it (to the effect type's or wave bank's range)
        clamped = not ok and not tail and s.get('own') is not None and all(x[0] in s['own'] for x in diff)
        bad += 0 if ok or clamped else 1
        res.append({'label': s['label'], 'ok': ok, 'clamped': clamped, 'diff': diff[:20], 'extra': tail[:5]})
        print(s['label'], 'OK' if ok else 'CLAMPED %s' % diff[:3] if clamped else f'DIFF {diff[:6]} {tail[:3]}', flush=True)
    json.dump(res, open(a[1], 'w'), indent=0)
    print(len(plan) - bad, 'of', len(plan), 'equal or clamped by the unit on their own byte')


def cmd_verify(a):
    """verify FILE.syx...: request each backup file's address (its own bulk header) and compare the reply's data
    with the file byte for byte (requests only)."""
    mi, mo = open_ports()
    bad = 0
    for f in a:
        m = list(open(f, 'rb').read())
        id_, addr = m[3], tuple(m[6:9])
        got, _ = exchange(mi, mo, [request(id_, *addr)], quiet=0.6)
        r = [g for g in got if len(g) > 11 and g[3] == id_ and tuple(g[6:9]) == addr]
        ok = bool(r) and r[0][9:-2] == m[9:-2]
        bad += 0 if ok else 1
        print(os.path.basename(f), 'identical' if ok else 'DIFFERENT' if r else 'NO REPLY', flush=True)
    print(len(a) - bad, 'of', len(a), 'identical to the backup')


def cmd_seq(a):
    """seq PLAN.json OUT.json: each step {label, msgs: [[bytes]], gaps: [ms], read?: 'voice' | [ah, am, al] | 'vl' |
    'none', wait?: s}: the messages are sent as the editor's client sends them (message i + 1 starts gaps[i] + 40 ms
    after message i starts: def.gapAfter + the minimum gap), then after `wait` seconds the block is read and its
    unpacked data saved in OUT (tools/yamaha/ex5_pace_plan.mjs analyses it). Steps already in OUT are skipped."""
    plan = json.load(open(a[0]))
    out_path = a[1]
    res = json.load(open(out_path)) if os.path.exists(out_path) else {}
    mi, mo = open_ports()
    for s in plan:
        if s['label'] in res:
            continue
        while mi.get_message():
            pass
        t0 = time.time()
        due = t0
        for i, m in enumerate(s['msgs']):
            now = time.time()
            if due > now:
                time.sleep(due - now)
            start = time.time()
            mo.send_message(list(m))
            due = start + ((s.get('gaps') or [0] * len(s['msgs']))[i] + 40) / 1000
        time.sleep(max(0, due - time.time()) + s.get('wait', 0))
        r = {'sent': round(time.time() - t0, 2)}
        rd = s.get('read', 'voice')
        if rd != 'none':
            if rd == 'vl':
                m = read_vl(mi, mo)
                r['data'] = list(m[9:-2]) if m else None
            else:
                t1 = time.time()
                m = read_voice(mi, mo, tuple(rd) if isinstance(rd, list) else (0x40, 0, 0), tries=s.get('tries', 2))
                r['data'] = list(unpack(bytes(m[9:-2]))) if m else None
                r['read'] = round(time.time() - t1, 2)
        if s.get('identity'):
            got, _ = exchange(mi, mo, [[0xF0, 0x7E, 0x7F, 0x06, 0x01, 0xF7]], quiet=0.2, first=1.5)
            r['identity'] = hx(got[0]) if got else None
        res[s['label']] = r
        print(s['label'], 'sent in', r['sent'], 's', '' if rd == 'none' else ('read %d bytes' % len(r['data']) if r.get('data') else 'NO REPLY'), flush=True)
        with open(out_path, 'w') as f:
            json.dump(res, f)


def cmd_raw(a):
    msg = [int(x, 16) for x in a]
    mi, mo = open_ports()
    got, dt = exchange(mi, mo, [msg])
    print(f'{len(got)} message(s) in {dt:.2f} s')
    for m in got:
        print(len(m), 'bytes', hx(m, 32))


if __name__ == '__main__':
    c = ARGS[0] if ARGS else ''
    if c == 'identity':
        cmd_identity()
    elif c == 'req':
        cmd_req(ARGS[1:])
    elif c == 'backup':
        cmd_backup(ARGS[1:])
    elif c == 'raw':
        cmd_raw(ARGS[1:])
    elif c == 'sweep':
        cmd_sweep(ARGS[1:])
    elif c == 'check':
        cmd_check(ARGS[1:])
    elif c == 'verify':
        cmd_verify(ARGS[1:])
    elif c == 'put':
        cmd_put(ARGS[1:])
    elif c == 'seq':
        cmd_seq(ARGS[1:])
    else:
        print(__doc__)
