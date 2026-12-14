"""Row 56g ("MC-303 plays"): which pattern the MC-303's own sequencer holds as its current one, and whether a sequencer
read changes it. See docs/devices/roland-mc303.md "Row 56g".

The MC-303 sends nothing that says which pattern is selected on its panel, but MODE SET 7F (back to Normal mode) loads
the current pattern's part settings into the sound module (row 56a): the parts read after it name the pattern
(tools/roland/mc303/which_pattern.mjs matches them with the presets' and the user patterns' setups).

  python -I tools/roland/mc303/remote_probe.py parts [--json out.json]
      the 8 pattern parts as the sound module holds them now (tone, level, pan, sends, cutoff, resonance)
  python -I tools/roland/mc303/remote_probe.py current [--json out.json]
      MODE SET 00, then MODE SET 7F (the mode read back each time), then the parts: the current pattern's settings
  python -I tools/roland/mc303/remote_probe.py read "<addr>" "<size>" [--json out.json]
      one sequencer request (e.g. a variation "10 00 0B 00" "00 00 00 0D", a pattern setup "14 00 00 00" "00 00 47 14"),
      the parts it loaded, then `current`: does the current pattern follow the read?
  python -I tools/roland/mc303/remote_probe.py rt FA|FB|FC|F8 ... [--secs 2]
      send realtime bytes (one by one, 20 ms apart) and list what the MC-303 sends back for --secs

Each command changes only the sound module (a mode switch sets the system and the parts to fixed or the current pattern's
values): put the unit back afterwards (mc303live.py restore <backup>/sm_all.syx, read back; drum_restore.py).
Options: --port "MIDI (OCTA-CAPTURE)" --dev 10.
"""
import json
import sys
import time

sys.path.insert(0, __file__.rsplit('remote_probe.py', 1)[0])
import mc303probe as P  # noqa: E402
import sync_probe as S  # noqa: E402

ARGS = S.ARGS
# the pattern parts in the pattern setup's order (parts 1-7, R) and their sound module blocks (row 56a: part 1 = block 8,
# parts 2-7 = A-F, R = 9)
PARTS = [('1', 0x8), ('2', 0xA), ('3', 0xB), ('4', 0xC), ('5', 0xD), ('6', 0xE), ('7', 0xF), ('R', 0x9)]
# what is read of each part: (name, offset in 40 1x, size)
FIELDS = [('tone', 0x00, 2), ('level', 0x19, 1), ('pan', 0x1C, 1), ('chorus', 0x21, 1), ('reverb', 0x22, 1),
          ('cutoff', 0x32, 1), ('resonance', 0x33, 1)]
MODE = [0, 0x40, 0x00, 0x7F]


def parts(mi, mo):
    out = []
    for key, b in PARTS:
        row = {'part': key, 'block': b}
        for name, a, size in FIELDS:
            v, _ = S.rq_one(mi, mo, [0, 0x40, 0x10 | b, a], size=size, timeout=0.6)
            row[name] = list(v) if v and size > 1 else (v[0] if v else None)
        out.append(row)
    return out


def show(rows, label):
    print(label)
    for r in rows:
        t = r['tone'] or [None, None]
        print('   part %s  tone %s/%s  level %s  pan %s  rev %s  cho %s  cutoff %s  res %s' % (
            r['part'], t[0], t[1], r['level'], r['pan'], r['reverb'], r['chorus'], r['cutoff'], r['resonance']))


def current(mi, mo):
    """MODE SET 00 then 7F; the parts the current pattern gives."""
    S.write(mo, MODE, [0x00])
    gs = S.settle(mi, mo, 'GS')
    S.write(mo, MODE, [0x7F])
    time.sleep(1.0)
    mc = S.settle(mi, mo, 'MC', secs=8)
    time.sleep(0.3)
    print('MODE SET 00: GS after %s ms; MODE SET 7F: MC after %s ms (+1 s)' % (gs, mc))
    return parts(mi, mo)


def seq_read(mi, mo, addr, size):
    S.drain(mi)
    S.gap()
    t0 = time.perf_counter()
    mo.send_message(P.rq1(addr, size))
    got = P.collect(mi, 3.0, 0.8)
    S.LAST[0] = time.perf_counter()
    print('read %s / %s: %d messages in %.2f s' % (' '.join('%02X' % x for x in addr), ' '.join('%02X' % x for x in size),
                                                    len(got), time.perf_counter() - t0))
    return got


def rt(mi, mo, codes, secs):
    mi.ignore_types(sysex=False, timing=False, active_sense=True)
    S.drain(mi)
    seen, times = {}, {}
    t0 = time.perf_counter()
    for c in codes:
        mo.send_message([c])
        time.sleep(0.02)
    S.listen_loop(mi, secs, t0, seen, times)
    print('sent %s; in %.1f s: %s' % (' '.join('%02X' % c for c in codes), secs,
                                      ', '.join('%02X x%d (%d-%d ms)' % (k, n, *times[k]) for k, n in sorted(seen.items())) or 'nothing'))
    return {('%02X' % k): n for k, n in seen.items()}


def main():
    out = S.opt('--json', None)
    secs = float(S.opt('--secs', '2'))
    if not ARGS:
        print(__doc__)
        return
    mi, mo = P.open_ports()
    cmd = ARGS[0]
    res = None
    if cmd == 'parts':
        res = parts(mi, mo)
        show(res, 'the pattern parts now:')
    elif cmd == 'current':
        res = current(mi, mo)
        show(res, 'after MODE SET 7F (the current pattern):')
    elif cmd == 'read':
        addr, size = P.hx(ARGS[1]), P.hx(ARGS[2])
        before = parts(mi, mo)
        got = seq_read(mi, mo, addr, size)
        loaded = parts(mi, mo)
        show(loaded, 'the parts after the read:')
        cur = current(mi, mo)
        show(cur, 'after MODE SET 7F (the current pattern):')
        res = {'before': before, 'loaded': loaded, 'current': cur, 'messages': len(got)}
    elif cmd == 'rt':
        res = rt(mi, mo, [int(x, 16) for x in ARGS[1:]], secs)
    else:
        print(__doc__)
    if out and res is not None:
        with open(out, 'w') as f:
            json.dump(res, f, indent=1)


if __name__ == '__main__':
    main()
