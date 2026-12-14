"""Row 56h: Start (FAh) on the MC-303 in Sync Mode REMOTE: when the unit takes it, what stops it taking it, what brings
it back, and whether a drum kit sent before Start holds while the unit plays. See docs/devices/roland-mc303.md "Row 56h".

The MC-303 sends nothing while it plays (Sync Out off, Out Assign INT, MIDI thru off), but a playing sequencer keeps
its CPU busy: one-byte RQ1s are answered later (p90 about 14 ms stopped, 27-31 ms playing A-01; row 56g). Every
message goes at least 40 ms after the unit's last reply (sync_probe.py).

  python -I tools/roland/mc303/start_probe.py test
      the Start test: Start (FAh), 0.5 s, a sequencer read (RPS set 1: none is answered while the MC-303 plays, whatever
      the pattern) and 40 RQ1s (slower answers while a busy pattern plays), Stop (FCh), the read again: PLAYS or still
  python -I tools/roland/mc303/start_probe.py send FC [FA ...] [--test]
      realtime bytes in Normal mode, 50 ms apart; then the Start test (--test)
  python -I tools/roland/mc303/start_probe.py visit [--stay s] [--back quiet|poll|sleep] [msg ...] [--test]
      a Sound Module mode visit: MODE SET 00, the mode read until "GS", the messages (FA FB FC F8: realtime bytes; rq:
      one RQ1), the stay, MODE SET 7F, then --back quiet: nothing sent for 3 s, then the mode read; poll: the mode read
      every 50 ms from 0.3 s on until "MC" (as the editor and the row 56g tools did); sleep: 1 s, then poll; then the
      Start test (--test)
  python -I tools/roland/mc303/start_probe.py kit [--secs 45] [--notes 36,38,42,46]
      a kit sent as the editor sends it (part R's tone, then the levels and pans of the notes, off the set's own, back
      to back) and a marker (part 1's level off the pattern's); Start; while it plays the kit values, the marker and
      the answer times polled (A-01: 8 measures at 147 BPM, 13.06 s a pass); MAP1 read whole; Stop; MAP1 read again;
      then the set's own values back (part R's tone written as it is) and the marker back
  python -I tools/roland/mc303/start_probe.py seqread
      a sequencer read that loads nothing into the sound module (RPS set 1) stopped, after Start, after Stop: is the
      sequencer section answered while a pattern plays (a way to tell that the unit took Start)?

Each command changes only the sound module (part 1's level, MAP1, a mode switch's fixed values); put the unit back
afterwards (mc303live.py restore <backup>/sm_all.syx, read back; drum_restore.py). Leave the unit stopped.
Options: --port "MIDI (OCTA-CAPTURE)" --dev 10.
"""
import json
import statistics
import sys
import time

sys.path.insert(0, __file__.rsplit('start_probe.py', 1)[0])
import mc303probe as P  # noqa: E402
import sync_probe as S  # noqa: E402
import kit_apply as K  # noqa: E402

ARGS = S.ARGS
MODE = [0, 0x40, 0x00, 0x7F]
LEVEL1 = S.LEVEL1
PROBE = [0, 0x40, 0x18, 0x19]


def lat_stats(lats):
    lats = sorted(x if x is not None else 999 for x in lats)
    n = len(lats)
    return {'median': statistics.median(lats), 'p90': lats[int(n * 0.9)] if n > 1 else lats[0], 'max': lats[-1], 'none': sum(1 for x in lats if x >= 999)}


def measure(mi, mo, n=40):
    return lat_stats([S.rq_one(mi, mo, PROBE, timeout=0.6)[1] for _ in range(n)])


def playing(m):
    return m['p90'] > 20


def start_test(mi, mo, label='Start test'):
    """Start, then: a sequencer read (none answered while it plays, whatever the pattern) and the answer times (slower
    while a busy pattern plays); Stop, the read answered again. 'PLAYS' or 'still'."""
    base = measure(mi, mo)
    S.gap()
    mo.send_message([0xFA])
    time.sleep(0.5)
    n, _ = seq_read(mi, mo)
    run = measure(mi, mo)
    S.gap()
    mo.send_message([0xFC])
    time.sleep(0.6)
    after = measure(mi, mo, 20)
    n2, _ = seq_read(mi, mo)
    res = 'PLAYS' if n == 0 and n2 > 0 else 'still' if n > 0 else 'no answer'
    print('%s: stopped p90 %.1f | after FA: sequencer read %d messages, answers p90 %.1f max %.1f (%s) -> %s | after FC p90 %.1f, read %d' % (
        label, base['p90'], n, run['p90'], run['max'], 'busy' if playing(run) else 'not busy', res, after['p90'], n2))
    sys.stdout.flush()
    return res == 'PLAYS'


def send_rt(mo, msgs):
    for m in msgs:
        S.gap()
        mo.send_message([int(m, 16)])
        time.sleep(0.05)


def visit(mi, mo, stay, msgs, back):
    t0 = time.perf_counter()
    S.write(mo, MODE, [0x00])
    gs = S.settle(mi, mo, 'GS')
    for m in msgs:
        if m == 'rq':
            S.rq_one(mi, mo, PROBE)
        else:
            send_rt(mo, [m])
    while time.perf_counter() - t0 < stay:
        time.sleep(0.01)
    S.write(mo, MODE, [0x7F])
    t7 = time.perf_counter()
    if back == 'quiet':
        time.sleep(3.0)
    elif back == 'sleep':
        time.sleep(1.0)
    else:
        time.sleep(0.3)
    mc = S.settle(mi, mo, 'MC', secs=8)
    print('visit: GS after %s ms; %s in it; MODE SET 7F, back %s: MC %s ms after it' % (
        gs, ' '.join(msgs) or 'nothing', back, round((time.perf_counter() - t7) * 1000) if mc is not None else 'never'))
    sys.stdout.flush()


# the MC-303 drops a message that comes within about 10 ms after one of its replies: these wait S.GAP after the last
def tone(mi, mo):
    S.gap()
    t = K.tone(mi, mo)
    S.LAST[0] = time.perf_counter()
    return t


def reload(mo, t):
    """part R's tone written as it is: MAP1 back to the rhythm set's own values"""
    S.gap()
    K.reload(mo, t)


def read_map(mi, mo):
    S.gap()
    mp = K.read_map(mi, mo)
    S.LAST[0] = time.perf_counter()
    return mp


def cmd_kit(mi, mo, secs, notes):
    t = tone(mi, mo)
    reload(mo, t)
    time.sleep(0.2)
    ref = read_map(mi, mo)
    # the editor's kit: the tone (reloads the set), then each value off the set's own (41 0k rr), back to back
    values = []
    for n in notes:
        values.append((1, n, (ref[0][n] + 37) % 128 or 1))   # LEVEL (41 02 rr)
        values.append((3, n, (ref[3][n] + 23) % 128))        # PANPOT (41 04 rr)
    addrs = [[0, 0x41, k + 1, n] for k, n, _ in values]
    lv, _ = S.rq_one(mi, mo, LEVEL1)
    marker = 0x21 if (lv or [0])[0] != 0x21 else 0x22
    S.gap()
    mo.send_message(P.dt1([0, 0x40, 0x19, 0], t))
    K.send_kit(mo, values, 0)
    time.sleep(0.15)
    S.write(mo, LEVEL1, [marker])
    time.sleep(0.15)
    before = [S.rq_one(mi, mo, a)[0] for a in addrs]
    print('part R tone %s; kit %s' % (' '.join('%02X' % x for x in t), ', '.join('n%d %s %d->%d' % (n, 'lvl' if k == 1 else 'pan', ref[K.ARRAY_OF[k]][n], v) for k, n, v in values)))
    print('before Start: kit values read %s (want %s); part 1 level %s (marker %02X, pattern %s)' % (
        [b[0] if b else None for b in before], [v for _, _, v in values], S.rq_one(mi, mo, LEVEL1)[0], marker, lv))
    base = measure(mi, mo, 30)
    print('stopped: answer p90 %.1f ms' % base['p90'])
    S.gap()
    t0 = time.perf_counter()
    mo.send_message([0xFA])
    rows = []
    while time.perf_counter() - t0 < secs:
        row = {'t': round((time.perf_counter() - t0) * 1000), 'lat': [], 'v': []}
        for a in [LEVEL1] + addrs:
            v, lat = S.rq_one(mi, mo, a, timeout=0.6)
            row['v'].append(v[0] if v else None)
            row['lat'].append(lat)
        rows.append(row)
    want = [marker] + [v for _, _, v in values]
    print('after Start (t ms: answer p90 of the round, part 1 level, the kit values; * = not as sent):')
    last = None
    for r in rows:
        key = r['v']
        if key != last or r is rows[-1]:
            print('   t=%5d  p90 %5.1f  %s' % (r['t'], lat_stats(r['lat'])['p90'], ' '.join(('%02X' % x if x is not None else '--') + ('*' if x != w else ' ') for x, w in zip(key, want))))
            last = key
    # answer times by 5 s windows: is it playing?
    for w in range(0, int(secs), 5):
        lats = [x for r in rows if w * 1000 <= r['t'] < (w + 5) * 1000 for x in r['lat']]
        if lats:
            s = lat_stats(lats)
            print('   %2d-%2d s: answers p90 %5.1f max %5.1f (%d) %s' % (w, w + 5, s['p90'], s['max'], len(lats), 'playing' if s['p90'] > 20 else 'stopped?'))
    mp = read_map(mi, mo)
    same = sum(1 for a in range(7) for n in range(128) if mp[a][n] == ref[a][n])
    print('MAP1 read whole while it plays: %d of %d kit values there; %d of %d other values equal to the set' % (
        K.landed(mp, values), len(values), same - sum(1 for k, n, v in values if ref[K.ARRAY_OF[k]][n] == v), 7 * 128 - len(values)))
    S.gap()
    mo.send_message([0xFC])
    time.sleep(0.6)
    after = measure(mi, mo, 20)
    mp = read_map(mi, mo)
    print('Stop: answers p90 %.1f; MAP1: %d of %d kit values there; part 1 level %s' % (after['p90'], K.landed(mp, values), len(values), S.rq_one(mi, mo, LEVEL1)[0]))
    reload(mo, t)
    if lv:
        time.sleep(0.1)
        S.write(mo, LEVEL1, lv)
    time.sleep(0.2)
    mp = read_map(mi, mo)
    print('put back: MAP1 equal to the set %s; part 1 level %s' % (mp == ref, S.rq_one(mi, mo, LEVEL1)[0]))
    return {'values': values, 'marker': marker, 'rows': rows}


RPS1 = ([0x11, 0, 0, 0], [0, 0, 0x0F, 5])  # RPS set 1 (16 pads): a sequencer read that loads nothing into the sound module


def seq_read(mi, mo):
    """RPS set 1 read: (messages answered, ms until the first)"""
    S.drain(mi)
    S.gap()
    t0 = time.perf_counter()
    mo.send_message(P.rq1(*RPS1))
    got, first = [], None
    while time.perf_counter() - t0 < 2.0:
        m = mi.get_message()
        if not m:
            time.sleep(0.0005)
            continue
        if m[0][0] == 0xF0:
            got.append(m[0])
            first = first or round((time.perf_counter() - t0) * 1000)
            S.LAST[0] = time.perf_counter()
            t0 = max(t0, time.perf_counter() - 1.5)  # wait on while packets come
    return len(got), first


def cmd_seqread(mi, mo):
    print('stopped: RPS set 1 read: %d messages (first after %s ms)' % seq_read(mi, mo))
    S.gap()
    mo.send_message([0xFA])
    time.sleep(0.5)
    m = measure(mi, mo, 20)
    print('after Start (answers p90 %.1f: %s): RPS set 1 read: %d messages (first after %s ms)' % ((m['p90'], 'playing' if playing(m) else 'not playing') + seq_read(mi, mo)))
    m = measure(mi, mo, 20)
    print('   and after that read: answers p90 %.1f (%s)' % (m['p90'], 'playing' if playing(m) else 'not playing'))
    S.gap()
    mo.send_message([0xFC])
    time.sleep(0.6)
    print('after Stop: RPS set 1 read: %d messages (first after %s ms)' % seq_read(mi, mo))


def main():
    stay = float(S.opt('--stay', '1'))
    back = S.opt('--back', 'poll')
    secs = float(S.opt('--secs', '45'))
    notes = [int(x) for x in S.opt('--notes', '36,38,42,46').split(',')]
    out = S.opt('--json', None)
    test = S.flag('--test')
    if not ARGS:
        print(__doc__)
        return
    mi, mo = P.open_ports()
    cmd = ARGS[0]
    res = None
    if cmd == 'test':
        start_test(mi, mo)
    elif cmd == 'send':
        send_rt(mo, ARGS[1:])
        print('sent %s' % ' '.join(ARGS[1:]))
        if test:
            time.sleep(0.3)
            start_test(mi, mo)
    elif cmd == 'visit':
        visit(mi, mo, stay, ARGS[1:], back)
        if test:
            start_test(mi, mo)
    elif cmd == 'kit':
        res = cmd_kit(mi, mo, secs, notes)
    elif cmd == 'seqread':
        cmd_seqread(mi, mo)
    else:
        print(__doc__)
    if out and res is not None:
        with open(out, 'w') as f:
            json.dump(res, f, indent=1)


if __name__ == '__main__':
    main()
