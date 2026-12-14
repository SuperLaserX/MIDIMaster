"""Row 56e (named drum kits): when a kit sent to the MC-303 sticks. See docs/devices/roland-mc303.md "Row 56e".

A kit is sent as part R's tone (40 19 00: the MC-303 reloads MAP1 from that rhythm set) and then the values that differ
from the set's own, one DT1 each (41 0k rr). Each command puts MAP1 back with part R's tone at the end (the set's own
values); restore the start state afterwards (kit_live.py putmaps, mc303live.py restore sm_all.syx).

  python -I tools/roland/mc303/kit_apply.py apply [--gap ms] [--notone]
      the tone, then 48 kit values (levels, pans and pitches of notes 35-50) --gap ms apart (default 0: back to back);
      MAP1 read back: how many landed
  python -I tools/roland/mc303/kit_apply.py start [--secs s]
      a kit value changed, then Start (FAh); what the MC-303 sends meanwhile, MAP1 read while it plays, Stop (FCh)
  python -I tools/roland/mc303/kit_apply.py sm
      Sound Module mode as the editor plays: MODE SET 00, 1.2 s, part R's USE FOR RHYTHM PART and tone, the setup's
      program change on channel 10 then the kit at once; MAP1 read back; MODE SET 7F; what MAP1 holds then
  python -I tools/roland/mc303/kit_apply.py after7f
      MODE SET 00, then 7F, then the kit 0.3 / 0.6 / 1.0 / 1.2 s after it (each a new MODE SET pair): which stick
  python -I tools/roland/mc303/kit_apply.py bulk <sm_all.syx>
      a kit value changed, then the 48 bulk's part R image (two DT1s from the backup): does it reload MAP1?

Options: --port "MIDI (OCTA-CAPTURE)" --dev 10.
"""
import sys
import time

sys.path.insert(0, __file__.rsplit('kit_apply.py', 1)[0])
import mc303probe as P  # noqa: E402

ARGS = [a for a in sys.argv[1:]]
NAMES = ['LEVEL', 'PLAY NOTE', 'GROUP', 'PAN', 'REVERB', 'CHORUS', 'Rx bits']


def opt(name, default):
    if name in ARGS:
        i = ARGS.index(name)
        v = ARGS[i + 1]
        del ARGS[i:i + 2]
        return v
    return default


def flag(name):
    if name in ARGS:
        ARGS.remove(name)
        return True
    return False


def read_map(mi, mo, m=0):
    _, buf = P.bulk(mi, mo, '00 49 %X2 00' % m, '00 00 0E 00')
    return P.arrays49(buf, [0, 0x49, (m << 4) | 2, 0], 7)


def tone(mi, mo):
    got = P.request(mi, mo, [0, 0x40, 0x19, 0], [0, 0, 0, 2], first=1.0)
    return list(got[0][1])


def reload(mo, t):
    """part R's tone written as it is: MAP1 back to the rhythm set's own values"""
    mo.send_message(P.dt1([0, 0x40, 0x19, 0], t))
    time.sleep(0.1)


def kit_values(ref):
    """48 values off the set's own: level, pan and play note of notes 35-50 -> [(k, note, value)] (k: 41 0(k+1) rr)"""
    out = []
    for n in range(35, 51):
        out.append((1, n, (ref[0][n] + 37) % 128 or 1))   # LEVEL (array 0)
        out.append((3, n, (ref[3][n] + 23) % 128))        # PANPOT (array 3)
        out.append((0, n, (ref[1][n] + 2) % 128))         # PLAY NOTE (array 1)
    return out


ARRAY_OF = {0: 1, 1: 0, 2: 2, 3: 3, 4: 4, 5: 5}  # 41 parameter k -> kit_live array


def landed(mp, values):
    return sum(1 for k, n, v in values if mp[ARRAY_OF[k]][n] == v)


def send_kit(mo, values, gap):
    t0 = time.perf_counter()
    for k, n, v in values:
        mo.send_message(P.dt1([0, 0x41, k + 1, n], [v]))
        if gap:
            end = time.perf_counter() + gap / 1000
            while time.perf_counter() < end:
                pass
    return time.perf_counter() - t0


def cmd_apply(mi, mo, gap, with_tone):
    t = tone(mi, mo)
    reload(mo, t)
    ref = read_map(mi, mo)
    values = kit_values(ref)
    if with_tone:
        mo.send_message(P.dt1([0, 0x40, 0x19, 0], t))
    took = send_kit(mo, values, gap)
    time.sleep(0.2)
    mp = read_map(mi, mo)
    print('tone %s then %d values %s ms apart (%.0f ms): %d landed' % ('written' if with_tone else 'not written', len(values), gap, took * 1000, landed(mp, values)))
    others = sum(1 for a in range(7) for n in range(128) if mp[a][n] != ref[a][n]) - landed(mp, values)
    print('other values changed: %d' % others)
    reload(mo, t)


def cmd_start(mi, mo, secs):
    t = tone(mi, mo)
    reload(mo, t)
    ref = read_map(mi, mo)
    values = kit_values(ref)[:3]
    send_kit(mo, values, 0)
    time.sleep(0.1)
    while mi.get_message():
        pass
    mo.send_message([0xFA])
    t0 = time.time()
    seen = {}
    while time.time() - t0 < secs:
        m = mi.get_message()
        if m:
            key = m[0][0] & 0xF0 if m[0][0] < 0xF0 else m[0][0]
            seen[key] = seen.get(key, 0) + 1
        else:
            time.sleep(0.001)
    print('while started, %.1f s: %s' % (secs, ', '.join('%02X x%d' % (k, n) for k, n in sorted(seen.items())) or 'nothing'))
    mp = read_map(mi, mo)
    print('MAP1 read after Start: %d of %d kit values still there' % (landed(mp, values), len(values)))
    mo.send_message([0xFC])
    time.sleep(0.5)
    mp = read_map(mi, mo)
    print('after Stop: %d of %d kit values still there' % (landed(mp, values), len(values)))
    reload(mo, t)


def mode(mo, v):
    mo.send_message(P.dt1([0, 0x40, 0x00, 0x7F], [v]))


def cmd_sm(mi, mo):
    t = tone(mi, mo)
    reload(mo, t)
    ref = read_map(mi, mo)
    values = kit_values(ref)
    mode(mo, 0x00)
    time.sleep(1.2)
    use = P.request(mi, mo, [0, 0x40, 0x19, 0x15], [0, 0, 0, 1], first=1.0)
    print('Sound Module mode: part R (block 9) USE FOR RHYTHM PART %s, tone %s' % (use[0][1][0] if use else '?', ' '.join('%02X' % x for x in tone(mi, mo))))
    sm = read_map(mi, mo)
    print('MAP1 in Sound Module mode equal to the pattern\'s set: %s' % (sm == ref))
    # the setup's way: CC 121, bank select, program change on channel 10, then the kit at once
    for m in ([0xB9, 121, 0], [0xB9, 0, t[0]], [0xB9, 32, 0], [0xC9, t[1]]):
        mo.send_message(m)
    took = send_kit(mo, values, 0)
    time.sleep(0.2)
    mp = read_map(mi, mo)
    print('program change on channel 10, then %d kit values (%.0f ms): %d landed; the others equal to the set: %s' % (len(values), took * 1000, landed(mp, values), all(mp[a][n] == ref[a][n] for a in range(7) for n in range(128) if not any(ARRAY_OF[k] == a and nn == n for k, nn, _ in values))))
    mode(mo, 0x7F)
    time.sleep(1.5)
    mp = read_map(mi, mo)
    print('after MODE SET 7F: MAP1 equal to the pattern\'s set: %s; kit values left: %d' % (mp == ref, landed(mp, values)))
    reload(mo, t)


def cmd_after7f(mi, mo):
    t = tone(mi, mo)
    reload(mo, t)
    ref = read_map(mi, mo)
    values = kit_values(ref)
    for delay in [0.3, 0.6, 1.0, 1.2]:
        mode(mo, 0x00)
        time.sleep(1.2)
        mode(mo, 0x7F)
        time.sleep(delay)
        mo.send_message(P.dt1([0, 0x40, 0x19, 0], t))
        send_kit(mo, values, 0)
        time.sleep(1.5)
        mp = read_map(mi, mo)
        print('kit %.1f s after MODE SET 7F: %d of %d landed' % (delay, landed(mp, values), len(values)))
    reload(mo, t)


def cmd_bulk(mi, mo, path):
    t = tone(mi, mo)
    reload(mo, t)
    ref = read_map(mi, mo)
    values = kit_values(ref)[:6]
    send_kit(mo, values, 0)
    time.sleep(0.1)
    msgs = [m for m in split(open(path, 'rb').read()) if m[5] == 0x12]
    # part R (block 9) is the 48 bulk's part image 8: 48 01 10 + 8 x 01 60 (two DT1s)
    base = P.a2i([0, 0x48, 0x01, 0x10]) + 8 * P.a2i([0, 0, 0x01, 0x60])
    mine = [m for m in msgs if base <= P.a2i(m[6:10]) < base + 0xE0]
    for m in mine:
        mo.send_message(m)
        time.sleep(0.05)
    time.sleep(0.2)
    mp = read_map(mi, mo)
    print('part R\'s 48 bulk image (%d DT1s): kit values left %d of %d (0: MAP1 reloaded)' % (len(mine), landed(mp, values), len(values)))
    reload(mo, t)


def split(b):
    out, cur = [], None
    for x in b:
        if x == 0xF0:
            cur = [x]
        elif cur is not None:
            cur.append(x)
            if x == 0xF7:
                out.append(cur)
                cur = None
    return out


def main():
    gap = float(opt('--gap', '0'))
    secs = float(opt('--secs', '3'))
    notone = flag('--notone')
    if not ARGS:
        print(__doc__)
        return
    mi, mo = P.open_ports()
    cmd = ARGS[0]
    if cmd == 'apply':
        cmd_apply(mi, mo, gap, not notone)
    elif cmd == 'start':
        cmd_start(mi, mo, secs)
    elif cmd == 'sm':
        cmd_sm(mi, mo)
    elif cmd == 'after7f':
        cmd_after7f(mi, mo)
    elif cmd == 'bulk':
        cmd_bulk(mi, mo, ARGS[1])
    else:
        print(__doc__)


if __name__ == '__main__':
    main()
