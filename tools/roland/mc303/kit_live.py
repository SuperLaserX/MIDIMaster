"""Row 56d (the Drum kit view): how the MC-303 reloads a drum map from its rhythm set. See docs/devices/roland-mc303.md
"Row 56d".

  python -I tools/roland/mc303/kit_live.py maps out.json
      both maps' seven arrays (read from 49 m2 00: LEVEL, PLAY NOTE, GROUP, PAN, REVERB, CHORUS, Rx bits) and each
      part's tone and USE FOR RHYTHM PART (the 48 bulk)
  python -I tools/roland/mc303/kit_live.py putmaps in.json [0|1]
      send the maps of a `maps` file back as the 49 bulk in the order the OS takes (both, or the one given)
  python -I tools/roland/mc303/kit_live.py diff a.json b.json
      which arrays and notes differ between two `maps` files (and the parts' tones / maps)
  python -I tools/roland/mc303/kit_live.py rhythm <block hex> <0|1|2>
      DT1 USE FOR RHYTHM PART (40 1b 15) of a part
  python -I tools/roland/mc303/kit_live.py tone <block hex> [cc0 pc] [--map m] [--wait s]
      read the part's tone (RQ1 40 1b 00, 2 bytes), write it back (or cc0 / pc given, hex) by DT1, then read map m
      (default: the map the part uses) after --wait s: which notes changed; also the part images that changed
  python -I tools/roland/mc303/kit_live.py timing <block hex> [--map m]
      write the part's tone back, then read map m at once and again: how soon the reloaded map can be read

Options: --port "MIDI (OCTA-CAPTURE)" --dev 10.
"""
import json
import sys
import time

sys.path.insert(0, __file__.rsplit('kit_live.py', 1)[0])
import mc303probe as P  # noqa: E402

ARGS = [a for a in sys.argv[1:]]
NAMES = ['LEVEL', 'PLAY NOTE', 'GROUP', 'PAN', 'REVERB', 'CHORUS', 'Rx bits']
BULK_INDEX = {8: 9, 9: 8}


def opt(name, default):
    if name in ARGS:
        i = ARGS.index(name)
        v = ARGS[i + 1]
        del ARGS[i:i + 2]
        return v
    return default


def read_map(mi, mo, m):
    _, buf = P.bulk(mi, mo, '00 49 %X2 00' % m, '00 00 0E 00')
    return P.arrays49(buf, [0, 0x49, (m << 4) | 2, 0], 7)


def read_parts(mi, mo):
    _, buf = P.bulk(mi, mo, '00 48 00 00', '00 00 1D 10')
    base = P.a2i([0, 0x48, 0, 0])
    out = []
    for b in range(16):
        off = base + 0x90 + BULK_INDEX.get(b, b) * 0xE0
        out.append([(buf.get(off + 2 * k, 0) << 4) | buf.get(off + 2 * k + 1, 0) for k in range(112)])
    return out


def part_summary(img):
    b5 = img[5]
    use = 0 if not (b5 & 0x10) else 2 if b5 & 0x40 else 1
    return {'tone': [img[0], img[1]], 'rhythm': use}


def cmd_maps(mi, mo, path):
    res = {'time': time.strftime('%Y-%m-%d %H:%M:%S'), 'maps': [read_map(mi, mo, 0), read_map(mi, mo, 1)]}
    parts = read_parts(mi, mo)
    res['parts'] = parts
    for b, img in enumerate(parts):
        s = part_summary(img)
        if s['rhythm'] or b == 9:
            print('block %X tone %02X %02X (PC %d) rhythm %s' % (b, s['tone'][0], s['tone'][1], s['tone'][1] + 1, ['OFF', 'MAP1', 'MAP2'][s['rhythm']]))
    with open(path, 'w') as f:
        json.dump(res, f)
    print('saved', path)
    return res


def send_maps(mo, maps, which):
    for m in which:
        a = maps[m]
        for p in P.bulk49_packets(m, [a[1], a[0], a[2], a[3], a[4], a[5], a[6]]):
            mo.send_message(p)
            time.sleep(0.06)
    time.sleep(0.2)


def diff_maps(x, y, label=''):
    n = 0
    for m in range(2):
        for k in range(7):
            d = [i for i in range(128) if x[m][k][i] != y[m][k][i]]
            if d:
                n += len(d)
                print('%sMAP%d %-9s %3d notes: %s' % (label, m + 1, NAMES[k], len(d), ', '.join('%d %d->%d' % (i, x[m][k][i], y[m][k][i]) for i in d[:10]) + (' ...' if len(d) > 10 else '')))
    return n


def cmd_tone(mi, mo, b, given, m, wait):
    addr = [0, 0x40, 0x10 | b, 0]
    got = P.request(mi, mo, addr, [0, 0, 0, 2], first=1.0)
    tone = list(got[0][1]) if got else None
    use = P.request(mi, mo, [0, 0x40, 0x10 | b, 0x15], [0, 0, 0, 1], first=1.0)
    use = use[0][1][0] if use else None
    print('block %X tone %s, use for rhythm part %s' % (b, tone and ' '.join('%02X' % x for x in tone), use))
    if m is None:
        m = 1 if use == 2 else 0
    before = [read_map(mi, mo, 0), read_map(mi, mo, 1)]
    parts0 = read_parts(mi, mo)
    send = given or tone
    t0 = time.time()
    mo.send_message(P.dt1(addr, send))
    time.sleep(wait)
    after = [read_map(mi, mo, 0), read_map(mi, mo, 1)]
    print('DT1 %s to 40 %X 00 (%.2f s before the read)' % (' '.join('%02X' % x for x in send), 0x10 | b, wait))
    n = diff_maps(before, after)
    print('map values changed:', n)
    parts1 = read_parts(mi, mo)
    for k in range(16):
        d = [i for i in range(112) if parts0[k][i] != parts1[k][i]]
        if d:
            print('part block %X image bytes changed: %s' % (k, ', '.join('%02X: %02X->%02X' % (i, parts0[k][i], parts1[k][i]) for i in d)))
    print('elapsed %.1f s' % (time.time() - t0))
    return {'tone': tone, 'use': use, 'before': before, 'after': after, 'parts0': parts0, 'parts1': parts1}


def cmd_timing(mi, mo, b, m):
    addr = [0, 0x40, 0x10 | b, 0]
    got = P.request(mi, mo, addr, [0, 0, 0, 2], first=1.0)
    tone = list(got[0][1])
    ref = read_map(mi, mo, m)
    for delay in [0.0, 0.05, 0.2]:
        mo.send_message(P.dt1(addr, tone))
        time.sleep(delay)
        t = time.time()
        a = read_map(mi, mo, m)
        print('read %.2f s after the DT1 (took %.1f s): equal to the map before: %s' % (delay, time.time() - t, a == ref))


def main():
    port = opt('--port', None)
    if port:
        P.PORT = port
    m = opt('--map', None)
    wait = float(opt('--wait', '0.3'))
    out = opt('--json', None)
    cmd = ARGS[0] if ARGS else ''
    if cmd == 'diff':
        a, b = json.load(open(ARGS[1])), json.load(open(ARGS[2]))
        n = diff_maps(a['maps'], b['maps'])
        for k in range(16):
            d = [i for i in range(112) if a['parts'][k][i] != b['parts'][k][i]]
            if d:
                print('part block %X image bytes: %s' % (k, ', '.join('%02X: %02X->%02X' % (i, a['parts'][k][i], b['parts'][k][i]) for i in d)))
        print('map values that differ:', n)
        return
    if cmd not in ('maps', 'putmaps', 'tone', 'timing', 'rhythm'):
        print(__doc__)
        return
    mi, mo = P.open_ports()
    try:
        if cmd == 'maps':
            cmd_maps(mi, mo, ARGS[1])
        elif cmd == 'putmaps':
            maps = json.load(open(ARGS[1]))['maps']
            which = [int(ARGS[2])] if len(ARGS) > 2 else [0, 1]
            send_maps(mo, maps, which)
            now = [read_map(mi, mo, 0), read_map(mi, mo, 1)]
            print('read back: values that differ:', diff_maps(maps, now))
        elif cmd == 'rhythm':
            b, v = int(ARGS[1], 16), int(ARGS[2])
            mo.send_message(P.dt1([0, 0x40, 0x10 | b, 0x15], [v]))
            time.sleep(0.2)
            got = P.request(mi, mo, [0, 0x40, 0x10 | b, 0x15], [0, 0, 0, 1], first=1.0)
            print('block %X use for rhythm part now %s' % (b, got and got[0][1][0]))
        elif cmd == 'tone':
            b = int(ARGS[1], 16)
            given = [int(x, 16) for x in ARGS[2:4]] if len(ARGS) > 3 else None
            res = cmd_tone(mi, mo, b, given, None if m is None else int(m), wait)
            if out:
                json.dump(res, open(out, 'w'))
        elif cmd == 'timing':
            cmd_timing(mi, mo, int(ARGS[1], 16), int(m or 0))
    finally:
        mi.close_port()
        mo.close_port()


if __name__ == '__main__':
    main()
