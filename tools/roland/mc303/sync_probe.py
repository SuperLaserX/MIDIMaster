"""Row 56f (Sync Mode REMOTE, the editor's Play): how long the MC-303's MODE SET takes, and what Start / Stop /
Continue do to its sound module and drum maps. See docs/devices/roland-mc303.md "Row 56f".

Each command changes only the sound module (part levels, MAP1 values) and the mode; put the unit back afterwards
(mc303live.py restore <backup>/sm_all.syx, drum_restore.py) and leave it stopped.

  python -I tools/roland/mc303/sync_probe.py mode [--secs 3]
      part 1's level (block 8, 40 18 19) set to a marker in Normal mode, then MODE SET 00 and one RQ1 of it after
      another (each answer's time and value) until it holds the Sound Module default; the same for MODE SET 7F (the
      level the current pattern gives); also part 1's Rx NRPN (40 18 0A)
  python -I tools/roland/mc303/sync_probe.py taken [ms ...]
      MODE SET 00, then after T ms part 1's level written (DT1), read 2.5 s later: did it stay? (each T a new MODE SET
      00 from Normal mode); default T: 0 100 200 400 700 1000 1200
  python -I tools/roland/mc303/sync_probe.py start [--secs 20] [--cont] [--watch "00 40 1A 32,00 40 1E 1C"]
      3 MAP1 values off the rhythm set (kit values) and part 1's level off the pattern's (a marker), then Start (FAh;
      --cont: Continue FBh); what the MC-303 sends (clock, notes, Start / Stop echoes) and, polled about every 0.3 s,
      the 3 MAP1 values and the marker: when each is put back (the rhythm set / the pattern's setup loaded again),
      and the --watch parameters, which the pattern's knob events move while it plays (A-01: part 2's cutoff, part 6's
      pan): they show that it plays; then Stop (FCh) and the same once more
  python -I tools/roland/mc303/sync_probe.py listen [--secs 10]
      everything that arrives (clock included), counted by kind, with the first and last time

Options: --port "MIDI (OCTA-CAPTURE)" --dev 10.
"""
import json
import sys
import time

sys.path.insert(0, __file__.rsplit('sync_probe.py', 1)[0])
import mc303probe as P  # noqa: E402

ARGS = [a for a in sys.argv[1:]]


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


LEVEL1 = [0, 0x40, 0x18, 0x19]   # part 1 (block 8) PART LEVEL
NRPN1 = [0, 0x40, 0x18, 0x0A]    # part 1 Rx NRPN
TONE_R = [0, 0x40, 0x19, 0x00]   # part R (block 9) tone (2 bytes)
MODE = [0, 0x40, 0x00, 0x7F]


def drain(mi):
    while mi.get_message():
        pass


# The MC-303 drops a message that comes within about 10 ms after it sent a reply (0-10 ms: none of 6 answered, 20 ms
# and more: all; 2026-12-14): every message here goes at least GAP s after the last reply.
GAP = 0.04
LAST = [0.0]


def gap():
    while time.perf_counter() < LAST[0] + GAP:
        pass


def rq_one(mi, mo, addr, size=1, timeout=0.5):
    """One RQ1; (data, ms until the answer) or (None, None)."""
    drain(mi)
    gap()
    t0 = time.perf_counter()
    mo.send_message(P.rq1(addr, [0, 0, 0, size]))
    while time.perf_counter() - t0 < timeout:
        m = mi.get_message()
        if not m:
            time.sleep(0.0005)
            continue
        got = P.dt1s([m[0]])
        if got and list(got[0][0]) == addr:
            LAST[0] = time.perf_counter()
            return list(got[0][1]), round((LAST[0] - t0) * 1000, 1)
    return None, None


def write(mo, addr, data):
    gap()
    mo.send_message(P.dt1(addr, data))


def poll(mi, mo, addr, secs, until=None, t0=None):
    """RQ1s of addr one after another for secs: [(ms since t0, answer ms, value)]"""
    t0 = t0 or time.perf_counter()
    out = []
    while time.perf_counter() - t0 < secs:
        sent = time.perf_counter()
        v, lat = rq_one(mi, mo, addr, timeout=0.6)
        out.append((round((sent - t0) * 1000), lat, v[0] if v else None))
        if until and v and until(v[0]) and len(out) > 2 and all(x[2] == v[0] for x in out[-3:]):
            break
    return out


def show(label, rows):
    print(label)
    last = 'x'
    for t, lat, v in rows:
        if v != last:
            print('   t=%5d ms  answer %s ms  value %s' % (t, lat, '%02X' % v if v is not None else 'none'))
            last = v
    print('   (%d requests, last at %d ms)' % (len(rows), rows[-1][0] if rows else 0))


def cmd_mode(mi, mo, secs):
    res = {}
    lv, _ = rq_one(mi, mo, LEVEL1)
    nr, _ = rq_one(mi, mo, NRPN1)
    print('Normal mode: part 1 level %s, Rx NRPN %s' % (lv, nr))
    marker = 0x21 if (lv or [0])[0] != 0x21 else 0x22
    write(mo, LEVEL1, [marker])
    time.sleep(0.1)
    print('marker written: part 1 level now', rq_one(mi, mo, LEVEL1)[0])
    t0 = time.perf_counter()
    write(mo, MODE, [0x00])
    rows = poll(mi, mo, LEVEL1, secs, until=lambda v: v == 100, t0=t0)
    show('MODE SET 00 (sent at t=0): part 1 level by RQ1 (Sound Module default 64h)', rows)
    res['00'] = rows
    print('Rx NRPN now', rq_one(mi, mo, NRPN1)[0])
    time.sleep(0.5)
    write(mo, LEVEL1, [marker])
    time.sleep(0.1)
    t0 = time.perf_counter()
    write(mo, MODE, [0x7F])
    rows = poll(mi, mo, LEVEL1, secs, t0=t0)
    show('MODE SET 7F (sent at t=0): part 1 level by RQ1 (the pattern\'s level)', rows)
    res['7F'] = rows
    print('Rx NRPN now', rq_one(mi, mo, NRPN1)[0])
    return res


NAME = [0, 0x40, 0x01, 0x00]  # 16 characters: "MC Sound Source " in Normal mode, "GS Sound Source " in Sound Module mode


def mode_now(mi, mo, timeout=0.8):
    """'GS' (Sound Module mode), 'MC' (Normal mode) or None (no answer), by the system name (40 01 00)."""
    v, _ = rq_one(mi, mo, NAME, size=2, timeout=timeout)
    return bytes(v[:2]).decode('ascii', 'replace') if v else None


def settle(mi, mo, want, secs=6.0):
    """Read the mode until it is `want` twice in a row; ms it took, or None."""
    t0 = time.perf_counter()
    ok = 0
    while time.perf_counter() - t0 < secs:
        ok = ok + 1 if mode_now(mi, mo) == want else 0
        if ok >= 2:
            return round((time.perf_counter() - t0) * 1000)
        time.sleep(0.05)
    return None


def cmd_taken(mi, mo, delays, value=0x55):
    res = {}
    for d in delays:
        if settle(mi, mo, 'MC') is None:
            print('not in Normal mode: stopped')
            break
        old, _ = rq_one(mi, mo, LEVEL1)
        write(mo, MODE, [0x00])
        t0 = time.perf_counter()
        while time.perf_counter() - t0 < d / 1000:
            pass
        mo.send_message(P.dt1(LEVEL1, [value]))
        time.sleep(2.5)
        v, lat = rq_one(mi, mo, LEVEL1)
        m = mode_now(mi, mo)
        res[d] = {'level': v[0] if v else None, 'mode': m, 'before': old[0] if old else None}
        print('part 1 level %02Xh written %4d ms after MODE SET 00: reads %s 2.5 s later (mode %s)' % (value, d, '%02X' % v[0] if v else 'none', m))
        write(mo, MODE, [0x7F])
        time.sleep(1.0)
        sys.stdout.flush()
    settle(mi, mo, 'MC')
    return res


def kit3(mi, mo):
    """3 MAP1 values: level of notes 36, 38, 42 (41 02 rr), each off its value; [(addr, old, new)]"""
    out = []
    for n in (36, 38, 42):
        a = [0, 0x41, 0x02, n]
        v, _ = rq_one(mi, mo, a)
        old = v[0] if v else 0
        out.append((a, old, (old + 37) % 128 or 1))
    return out


def listen_loop(mi, secs, t0, seen, times):
    end = time.perf_counter() + secs
    while time.perf_counter() < end:
        m = mi.get_message()
        if not m:
            time.sleep(0.0005)
            continue
        b = m[0]
        k = b[0] if b[0] >= 0xF0 else b[0] & 0xF0
        seen[k] = seen.get(k, 0) + 1
        t = round((time.perf_counter() - t0) * 1000)
        times.setdefault(k, [t, t])[1] = t


def cmd_start(mi, mo, secs, cont, watch):
    mi.ignore_types(sysex=False, timing=False, active_sense=True)
    kit = kit3(mi, mo)
    lv, _ = rq_one(mi, mo, LEVEL1)
    marker = 0x21 if (lv or [0])[0] != 0x21 else 0x22
    for a, _, new in kit:
        write(mo, a, [new])
    write(mo, LEVEL1, [marker])
    time.sleep(0.15)
    print('before: kit values %s (set: %s), part 1 level %s (pattern: %s)' % (
        [rq_one(mi, mo, a)[0] for a, _, _ in kit], [o for _, o, _ in kit], rq_one(mi, mo, LEVEL1)[0], lv))
    drain(mi)
    seen, times = {}, {}
    t0 = time.perf_counter()
    mo.send_message([0xFB if cont else 0xFA])
    listen_loop(mi, 0.4, t0, seen, times)
    print('%s sent; in the first 0.4 s: %s' % ('Continue' if cont else 'Start', ', '.join('%02X x%d (%d-%d ms)' % (k, n, *times[k]) for k, n in sorted(seen.items())) or 'nothing'))
    # poll: the marker and the kit values, while listening between the requests
    rows = []
    while time.perf_counter() - t0 < secs:
        row = [round((time.perf_counter() - t0) * 1000)]
        for a in [LEVEL1] + [a for a, _, _ in kit] + watch:
            v, _ = rq_one(mi, mo, a, timeout=0.4)
            row.append(v[0] if v else None)
        rows.append(row)
        listen_loop(mi, 0.2, t0, seen, times)
    print('while it runs (t ms: part 1 level, kit values, watched: %s):' % ', '.join(' '.join('%02X' % x for x in a) for a in watch))
    last = None
    for r in rows:
        if r[1:] != last:
            print('   t=%5d  %s' % (r[0], ' '.join('%02X' % x if x is not None else '--' for x in r[1:])))
            last = r[1:]
    print('   (%d polls)' % len(rows))
    print('received while running: %s' % (', '.join('%02X x%d (%d-%d ms)' % (k, n, *times[k]) for k, n in sorted(seen.items())) or 'nothing'))
    drain(mi)
    seen2, times2 = {}, {}
    t1 = time.perf_counter()
    mo.send_message([0xFC])
    listen_loop(mi, 1.0, t1, seen2, times2)
    print('Stop sent; the next 1 s: %s' % (', '.join('%02X x%d (%d-%d ms)' % (k, n, *times2[k]) for k, n in sorted(seen2.items())) or 'nothing'))
    print('after Stop: part 1 level %s, kit values %s' % (rq_one(mi, mo, LEVEL1)[0], [rq_one(mi, mo, a)[0] for a, _, _ in kit]))
    return {'rows': rows, 'seen': {('%02X' % k): n for k, n in seen.items()}, 'times': {('%02X' % k): v for k, v in times.items()}}


def cmd_listen(mi, secs):
    mi.ignore_types(sysex=False, timing=False, active_sense=True)
    seen, times = {}, {}
    t0 = time.perf_counter()
    listen_loop(mi, secs, t0, seen, times)
    print('%.1f s: %s' % (secs, ', '.join('%02X x%d (%d-%d ms)' % (k, n, *times[k]) for k, n in sorted(seen.items())) or 'nothing'))


def main():
    secs = float(opt('--secs', '0'))
    out = opt('--json', None)
    cont = flag('--cont')
    # parameters a playing pattern moves (A-01: part 2's cutoff 40 1A 32, part 6's pan 40 1E 1C): they show it plays
    watch = [[int(x, 16) for x in w.split()] for w in opt('--watch', '00 40 1A 32,00 40 1E 1C').split(',') if w.strip()]
    if not ARGS:
        print(__doc__)
        return
    mi, mo = P.open_ports()
    cmd = ARGS[0]
    res = None
    if cmd == 'mode':
        res = cmd_mode(mi, mo, secs or 3)
    elif cmd == 'taken':
        res = cmd_taken(mi, mo, [int(x) for x in ARGS[1:]] or [0, 100, 200, 400, 700, 1000, 1200])
    elif cmd == 'start':
        res = cmd_start(mi, mo, secs or 20, cont, watch)
    elif cmd == 'listen':
        cmd_listen(mi, secs or 10)
    else:
        print(__doc__)
    if out and res is not None:
        with open(out, 'w') as f:
            json.dump(res, f, indent=1)


if __name__ == '__main__':
    main()
