"""MC-303 preview probes (queue row 56a): what the editor's own playback needs from the unit. Reads only, plus the
sound module's MODE SET (40 00 7F) and single sound-module parameters; put the sound module back afterwards with
mc303live.py restore <backup>/sm_all.syx. See docs/devices/roland-mc303.md, "Row 56a".

  python -I tools/roland/mc303/mc303preview.py knob 11 out.json
      RQ1 variation 11 (it loads its pattern's part settings), then the 48 bulk: the pattern parts' tone, level, pan,
      sends, TONE MODIFY 1-8, LFO wave, CC1 LFO1 depths, and the CC1 controller number, as the unit set them
  python -I tools/roland/mc303/mc303preview.py smmode out.json
      the 48 bulk, MODE SET 00 (Sound Module mode), the 48 bulk, MODE SET 7F (back), the 48 bulk: what each switch
      does to the 16 parts (printed as differences)
  python -I tools/roland/mc303/mc303preview.py setup u50_setup.json out.json
      the editor's preview messages for a pattern (preview_msgs.mjs) in Sound Module mode: what each part took,
      a note on each part, then MODE SET 7F and the 48 bulk as it was
  python -I tools/roland/mc303/mc303preview.py dt1 "00 40 00 7F" 00     one DT1 (address, data bytes)

Row 56c (the put-back after the editor played: what MODE SET 7F puts back by itself, and how fast the rest can go):
  python -I tools/roland/mc303/mc303preview.py modeback out.json
      in Normal mode an RPS part and the effects set off their values, MODE SET 00, a song's effects by DT1, MODE SET
      7F: which parts and system bytes come back by themselves (the 48 bulk and RQ1s of the effects); then the 48 bulk
      as it was
  python -I tools/roland/mc303/mc303preview.py modesys out.json
      every system parameter (RQ1) set off its value in Normal mode, MODE SET 00, MODE SET 7F: which come back, which
      are reset; then the 48 bulk as it was (and every system parameter checked)
  python -I tools/roland/mc303/mc303preview.py timing out.json "1200:60" "300:46" ...
      MODE SET 00, MODE SET 7F, then after T ms the eight pattern parts (16 DT1s of the 48 bulk as read first, one byte
      of each half changed) G ms apart: which part halves did not land; then the 48 bulk as it was
  python -I tools/roland/mc303/mc303preview.py systiming out.json "300:20" "1000:20" ...
      after MODE SET 00 / 7F and T ms, every system parameter G ms apart: which did not land
  python -I tools/roland/mc303/mc303preview.py knobback out.json -1 300 1200
  python -I tools/roland/mc303/mc303preview.py replay spec.json out.json -1 300 1200
      as the editor plays (knobback: CC 10 and the TONE MODIFY NRPNs; replay: a spec's setup messages and notes), MODE
      SET 7F, the pattern parts after W ms (-1: none), read 2.5 s after it: which bytes differ from the start
  python -I tools/roland/mc303/mc303preview.py readback 11
      a variation read (it loads its pattern), at once the pattern parts as read first, read 2.5 s later

Options: --port "MIDI (OCTA-CAPTURE)" --dev 10.
"""
import json
import os
import sys
import time

sys.path.insert(0, os.path.dirname(__file__))
import mc303probe as P  # noqa: E402

# bulk order of the part images: index 8 = block 9 (part R), index 9 = block 8 (part 1)
NAMES = ['RPS1', 'RPS2', 'RPS3', 'RPS4', 'RPS5', 'RPS6', 'RPS7', 'RPS8', 'R', '1', '2', '3', '4', '5', '6', '7']
FIELDS = [('tone', 0, 2), ('ch', 4, 1), ('mode', 5, 1), ('level', 8, 1), ('pan', 9, 1), ('cho', 14, 1), ('rev', 15, 1),
          ('tm1-8', 16, 8), ('lfo', 25, 1), ('cc1', 38, 2), ('cc1grp', 0x28 + 4 * 12, 12)]


def bulk48(mi, mo):
    _, buf = P.bulk(mi, mo, '00 48 00 00', '00 00 1D 10')
    base = P.a2i([0, 0x48, 0, 0])

    def nib(off, n):
        return [(buf.get(base + off + 2 * k, 0) << 4) | buf.get(base + off + 2 * k + 1, 0) for k in range(n)]
    return {'sys1': nib(0, 8), 'sys2': nib(0x10, 128), 'blocks': [nib(0x90 + n * 0xE0, 112) for n in range(16)]}


B48 = P.a2i([0, 0x48, 0, 0])


def read48(mi, mo):
    """The 48 bulk: (the DT1s as read, the image as bulk48 gives it, the nibble buffer)."""
    msgs, buf = P.bulk(mi, mo, '00 48 00 00', '00 00 1D 10')

    def nib(off, n):
        return [(buf.get(B48 + off + 2 * k, 0) << 4) | buf.get(B48 + off + 2 * k + 1, 0) for k in range(n)]
    img = {'sys1': nib(0, 8), 'sys2': nib(0x10, 128), 'blocks': [nib(0x90 + n * 0xE0, 112) for n in range(16)]}
    return [P.dt1(list(ad), list(d)) for ad, d in msgs], img, buf


def part_msgs(buf, n):
    """Bulk image n as the editor sends it: two DT1s (128 nibbles, then 96) at 48 xx from the buffer read."""
    base = B48 + 0x90 + n * 0xE0
    nib = [buf.get(base + k, 0) for k in range(0xE0)]
    return [P.dt1(P.i2a(base), nib[:128]), P.dt1(P.i2a(base + 128), nib[128:])]


def halves_off(a, b, idx=range(16)):
    """Which halves (bytes 0-3F, 40-6F) of each bulk image differ."""
    out = []
    for n in idx:
        for h, (lo, hi) in enumerate([(0, 64), (64, 112)]):
            if a['blocks'][n][lo:hi] != b['blocks'][n][lo:hi]:
                out.append('%s/%d' % (NAMES[n], h))
    return out


def send_at(mo, msgs, gap):
    """Send each message `gap` ms after the one before (busy wait); returns the times each send began and ended."""
    t0 = time.perf_counter()
    times = []
    for i, m in enumerate(msgs):
        due = t0 + i * gap / 1000
        while time.perf_counter() < due:
            pass
        s = time.perf_counter()
        mo.send_message(m)
        times.append((round((s - t0) * 1000, 1), round((time.perf_counter() - t0) * 1000, 1)))
    return times


def rq_effects(mi, mo):
    out = {}
    for a in (0x30, 0x33, 0x34, 0x38, 0x3A, 0x3D):
        got = P.request(mi, mo, [0, 0x40, 0x01, a], [0, 0, 0, 1], first=0.6, quiet=0.15)
        out['40 01 %02X' % a] = got[0][1][0] if got else None
    return out


def show(img, idx=range(16)):
    for n in idx:
        b = img['blocks'][n]
        print('%-4s' % NAMES[n], ' '.join('%s=%s' % (k, ' '.join('%02X' % x for x in b[o:o + s])) for k, o, s in FIELDS))


def diff(a, b, label):
    print('---', label)
    for n in range(16):
        d = [(k, a['blocks'][n][k], b['blocks'][n][k]) for k in range(112) if a['blocks'][n][k] != b['blocks'][n][k]]
        if d:
            print('%-4s' % NAMES[n], ' '.join('%02X:%02X>%02X' % x for x in d))
    d = [(k, a['sys2'][k], b['sys2'][k]) for k in range(128) if a['sys2'][k] != b['sys2'][k]]
    if d:
        print('sys2', ' '.join('%02X:%02X>%02X' % x for x in d))
    if a['sys1'] != b['sys1']:
        print('sys1', a['sys1'], '>', b['sys1'])


def main():
    cmd = P.ARGS[0]
    mi, mo = P.open_ports()
    try:
        if cmd == 'knob':
            v = int(P.ARGS[1])
            got = P.request(mi, mo, [0x10, v >> 7, v & 127, 0], [0, 0, 0, 0x0C], first=2.0, quiet=0.8)
            print('variation', v, [' '.join('%02X' % x for x in d) for _, d in got])
            img = bulk48(mi, mo)
            show(img, range(8, 16))
            with open(P.ARGS[2], 'w') as f:
                json.dump({'variation': v, 'reply': [list(d) for _, d in got], **img}, f)
        elif cmd == 'smmode':
            a = bulk48(mi, mo)
            mo.send_message(P.dt1([0, 0x40, 0, 0x7F], [0]))
            time.sleep(1.5)
            b = bulk48(mi, mo)
            mo.send_message(P.dt1([0, 0x40, 0, 0x7F], [0x7F]))
            time.sleep(1.5)
            c = bulk48(mi, mo)
            print('before'); show(a)
            diff(a, b, 'Sound Module mode (MODE SET 00)')
            diff(b, c, 'back (MODE SET 7F)')
            diff(a, c, 'before -> after')
            with open(P.ARGS[1], 'w') as f:
                json.dump({'before': a, 'sm': b, 'after': c}, f)
        elif cmd == 'map':
            # Sound Module mode: which bulk image a DT1 to block x (level 10h + x) and a CC 7 on channel c (level 50h
            # + c) reach, and each image's Rx channel; then back to Normal mode and the 48 bulk as it was
            a_msgs, _ = P.bulk(mi, mo, '00 48 00 00', '00 00 1D 10')
            raw_before = [P.dt1(list(ad), list(d)) for ad, d in a_msgs]
            mo.send_message(P.dt1([0, 0x40, 0, 0x7F], [0]))
            time.sleep(1.2)
            for x in range(16):
                mo.send_message(P.dt1([0, 0x40, 0x10 | x, 0x19], [0x10 + x]))
                time.sleep(0.05)
            dt = bulk48(mi, mo)
            for c in range(16):
                mo.send_message([0xB0 | c, 7, 0x50 + c])
                time.sleep(0.01)
            time.sleep(0.2)
            cc = bulk48(mi, mo)
            for n in range(16):
                print('image %2d: Rx ch %2d, DT1 level %02X (block %X), after CC7 %02X (channel %d)' % (
                    n, dt['blocks'][n][4] + 1, dt['blocks'][n][8], dt['blocks'][n][8] - 0x10, cc['blocks'][n][8],
                    cc['blocks'][n][8] - 0x50 + 1))
            mo.send_message(P.dt1([0, 0x40, 0, 0x7F], [0x7F]))
            time.sleep(1.2)
            for m in raw_before:
                mo.send_message(m)
                time.sleep(0.05)
            with open(P.ARGS[1], 'w') as f:
                json.dump({'dt1': dt, 'cc': cc}, f)
        elif cmd == 'setup':
            # the editor's preview messages (preview_msgs.mjs) in Sound Module mode: read back what each part took,
            # play each part's first notes, then back to Normal mode and the 48 bulk as it was
            spec = json.load(open(P.ARGS[1]))
            a_msgs, _ = P.bulk(mi, mo, '00 48 00 00', '00 00 1D 10')
            raw_before = [P.dt1(list(ad), list(d)) for ad, d in a_msgs]
            mo.send_message(P.dt1([0, 0x40, 0, 0x7F], [0]))
            time.sleep(1.2)
            for p in spec['parts']:
                for m in p['msgs']:
                    mo.send_message(m)
                    time.sleep(0.045 if m[0] == 0xF0 else 0.006)
            time.sleep(0.3)
            sm = bulk48(mi, mo)
            # in Sound Module mode a channel reaches block p['block']; the bulk's images: 0 = block 9, 1-9 = blocks 0-8,
            # 10-15 = blocks A-F (mc303preview.py map)
            for p in spec['parts']:
                ch = p['channel']
                b = p['block']
                idx = 0 if b == 9 else b + 1 if b <= 8 else b
                b = sm['blocks'][idx]
                s = p['setup']
                got = {'tone': b[0:2], 'level': b[8], 'pan': b[9], 'cho': b[14], 'rev': b[15], 'tm': b[16:24], 'cc1grp': b[0x28 + 48:0x28 + 60], 'bend': b[0x28 + 12]}
                want = {'tone': [s[18], s[19]], 'level': s[11], 'pan': s[12], 'cho': s[16], 'rev': s[15],
                        # TONE MODIFY 2 (vibrato depth) follows LFO MOD (CC 16)
                        'tm': [s[9], s[17], max(14, min(114, s[4])), max(14, min(114, s[5])), max(14, min(114, s[6])), max(14, min(114, s[7])), max(14, min(114, s[8])), 0x40],
                        'lfo1': [s[0], s[1], s[2]], 'bend': 0x40 + s[10]}
                ok = got['tone'] == want['tone'] and got['level'] == want['level'] and got['pan'] == want['pan'] and got['cho'] == want['cho'] and got['rev'] == want['rev'] and got['tm'] == want['tm'] and got['cc1grp'][5:8] == want['lfo1'] and got['bend'] == want['bend']
                print('part %-2s ch %2d' % (p['part'], ch + 1), 'OK ' if ok else 'DIFF', json.dumps({k: got[k] for k in got}), '' if ok else 'want ' + json.dumps(want))
            for p in spec['parts']:
                ch = p['channel']
                note = 36 if p['part'] == 'R' else 60
                mo.send_message([0x90 | ch, note, 100])
                time.sleep(0.15)
                mo.send_message([0x80 | ch, note, 64])
            mo.send_message(P.dt1([0, 0x40, 0, 0x7F], [0x7F]))
            time.sleep(1.2)
            for m in raw_before:
                mo.send_message(m)
                time.sleep(0.05)
            time.sleep(0.3)
            after = bulk48(mi, mo)
            print('48 bulk sent back:', len(raw_before), 'messages (check: mc303live.py compare <backup>/sm_all.syx)')
            with open(P.ARGS[2], 'w') as f:
                json.dump({'sm': sm, 'after': after}, f)
        elif cmd == 'modeback':
            raw0, img0, _ = read48(mi, mo)
            fx0 = rq_effects(mi, mo)
            print('effects as found', fx0)
            # Normal mode: RPS part 1 (block 0) level / pan / reverb send and the reverb and chorus levels off their values
            for addr, v in (([0, 0x40, 0x10, 0x19], 0x50), ([0, 0x40, 0x10, 0x1C], 0x30), ([0, 0x40, 0x10, 0x22], 0x11),
                            ([0, 0x40, 0x01, 0x33], 0x21 if fx0['40 01 33'] != 0x21 else 0x22),
                            ([0, 0x40, 0x01, 0x3A], 0x31 if fx0['40 01 3A'] != 0x31 else 0x32)):
                mo.send_message(P.dt1(addr, [v]))
                time.sleep(0.06)
            time.sleep(0.2)
            _, img1, _ = read48(mi, mo)
            fx1 = rq_effects(mi, mo)
            print('Normal mode, changed:', halves_off(img0, img1), fx1)
            mo.send_message(P.dt1([0, 0x40, 0, 0x7F], [0]))
            time.sleep(1.2)
            # a song's effects as the editor sends them in Sound Module mode
            for a, v in ((0x33, 0x05), (0x34, 0x07), (0x3A, 0x06), (0x3D, 0x09)):
                mo.send_message(P.dt1([0, 0x40, 0x01, a], [v]))
                time.sleep(0.06)
            mo.send_message(P.dt1([0, 0x40, 0, 0x7F], [0x7F]))
            time.sleep(1.5)
            _, img2, _ = read48(mi, mo)
            fx2 = rq_effects(mi, mo)
            diff(img1, img2, 'Normal mode before -> after MODE SET 00, the song effects, MODE SET 7F')
            print('effects after', fx2)
            for m in raw0:
                mo.send_message(m)
                time.sleep(0.06)
            time.sleep(0.3)
            _, img3, _ = read48(mi, mo)
            print('48 bulk sent back as read first:', 'equal' if img3['blocks'] == img0['blocks'] and img3['sys2'] == img0['sys2'] else 'DIFFERS ' + str(halves_off(img0, img3)))
            with open(P.ARGS[1], 'w') as f:
                json.dump({'found': img0, 'normal': img1, 'after': img2, 'fx': [fx0, fx1, fx2], 'back': img3}, f)
        elif cmd == 'modesys':
            # (address, size) of every system parameter the editor reads (roland-mc303-sm.js SYSTEM_READS)
            reads = [([0, 0x40, 0, 0], 4), ([0, 0x40, 0, 4], 1), ([0, 0x40, 0, 5], 1), ([0, 0x40, 0, 6], 1),
                     ([0, 0x40, 1, 0], 16)] + [([0, 0x40, 1, 0x10 + b], 1) for b in range(16)] + \
                    [([0, 0x40, 1, a], 1) for a in (0x30, 0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x38, 0x39, 0x3A, 0x3B, 0x3C, 0x3D, 0x3E, 0x3F)]

            def rq_all():
                out = {}
                for addr, size in reads:
                    got = P.request(mi, mo, addr, [0, 0, 0, size], first=0.6, quiet=0.15)
                    out[' '.join('%02X' % x for x in addr)] = list(got[0][1]) if got else None
                return out
            raw0, _, _ = read48(mi, mo)
            s0 = rq_all()
            sets = [([0, 0x40, 0, 4], [100]), ([0, 0x40, 0, 5], [0x42]), ([0, 0x40, 0, 6], [0x30]),
                    ([0, 0x40, 1, 0], [ord(c) for c in '56c system test ']),
                    ([0, 0x40, 1, 0x10], [2]), ([0, 0x40, 1, 0x18], [4]),
                    ([0, 0x40, 1, 0x30], [2]), ([0, 0x40, 1, 0x31], [5]), ([0, 0x40, 1, 0x32], [6])] + \
                [([0, 0x40, 1, a], [v]) for a, v in ((0x33, 0x21), (0x34, 0x22), (0x35, 0x23), (0x36, 0x24))] + \
                [([0, 0x40, 1, 0x38], [3]), ([0, 0x40, 1, 0x39], [4])] + \
                [([0, 0x40, 1, a], [v]) for a, v in ((0x3A, 0x25), (0x3B, 0x26), (0x3C, 0x27), (0x3D, 0x28), (0x3E, 0x29), (0x3F, 0x2A))]
            for addr, data in sets:
                mo.send_message(P.dt1(addr, data))
                time.sleep(0.08)
            time.sleep(0.2)
            s1 = rq_all()
            mo.send_message(P.dt1([0, 0x40, 0, 0x7F], [0]))
            time.sleep(1.2)
            mo.send_message(P.dt1([0, 0x40, 0, 0x7F], [0x7F]))
            time.sleep(1.5)
            s2 = rq_all()
            print('%-12s %-24s %-24s %-24s' % ('address', 'as found', 'set in Normal mode', 'after MODE SET 00 / 7F'))
            for k in s0:
                f = lambda v: ' '.join('%02X' % x for x in v) if v else '-'  # noqa: E731
                print('%-12s %-24s %-24s %-24s %s' % (k, f(s0[k]), f(s1[k]), f(s2[k]), 'back' if s2[k] == s1[k] else 'RESET' if s2[k] == s0[k] else 'other'))
            for m in raw0:
                mo.send_message(m)
                time.sleep(0.06)
            time.sleep(0.3)
            s3 = rq_all()
            bad = [k for k in s0 if s3[k] != s0[k]]
            print('48 bulk sent back; system parameters as found:', 'all equal' if not bad else 'DIFFER ' + str(bad))
            with open(P.ARGS[1], 'w') as f:
                json.dump({'found': s0, 'set': s1, 'after': s2, 'back': s3}, f)
        elif cmd == 'systiming':
            # after MODE SET 00 / 7F, every system parameter (the effects with their macros first) G ms apart: do they land?
            sets = [([0, 0x40, 0, 4], [100]), ([0, 0x40, 0, 5], [0x42]), ([0, 0x40, 0, 6], [0x30]),
                    ([0, 0x40, 1, 0], [ord(c) for c in '56c system test ']), ([0, 0x40, 1, 0x10], [2] + [0] * 7 + [4] + [3] * 7),
                    ([0, 0x40, 1, 0x30], [2]), ([0, 0x40, 1, 0x31], [5]), ([0, 0x40, 1, 0x32], [6])] + \
                [([0, 0x40, 1, a], [v]) for a, v in ((0x33, 0x21), (0x34, 0x22), (0x35, 0x23), (0x36, 0x24))] + \
                [([0, 0x40, 1, 0x38], [3]), ([0, 0x40, 1, 0x39], [4])] + \
                [([0, 0x40, 1, a], [v]) for a, v in ((0x3A, 0x25), (0x3B, 0x26), (0x3C, 0x27), (0x3D, 0x28), (0x3E, 0x29), (0x3F, 0x2A))]
            raw0, _, _ = read48(mi, mo)
            res = []
            for spec in P.ARGS[2:]:
                w, gp = (float(x) for x in spec.split(':'))
                mo.send_message(P.dt1([0, 0x40, 0, 0x7F], [0]))
                time.sleep(1.2)
                mo.send_message(P.dt1([0, 0x40, 0, 0x7F], [0x7F]))
                time.sleep(w / 1000)
                send_at(mo, [P.dt1(a, d) for a, d in sets], gp)
                time.sleep(0.3)
                off = []
                for a, d in sets:
                    got = P.request(mi, mo, a, [0, 0, 0, len(d)], first=0.6, quiet=0.15)
                    if not got or list(got[0][1]) != d:
                        off.append(' '.join('%02X' % x for x in a))
                print('wait %4d ms, gap %4.1f ms: not landed: %s' % (w, gp, off or 'none'))
                res.append({'wait': w, 'gap': gp, 'off': off})
            for m in raw0:
                mo.send_message(m)
                time.sleep(0.06)
            time.sleep(0.3)
            print('48 bulk sent back')
            with open(P.ARGS[1], 'w') as f:
                json.dump(res, f)
        elif cmd == 'knobback':
            # as the editor plays: in Sound Module mode each pattern channel gets CC 10 and the TONE MODIFY NRPNs at 40h;
            # MODE SET 7F; after W ms the pattern parts as read first (back to back); read 2.5 s after MODE SET 7F: which
            # bytes differ from the start (W = -1: none sent)
            raw0, img0, buf0 = read48(mi, mo)
            msgs = [m for n in range(8, 16) for m in part_msgs(buf0, n)]
            res = []
            for spec in P.ARGS[2:]:
                w = float(spec)
                mo.send_message(P.dt1([0, 0x40, 0, 0x7F], [0]))
                time.sleep(1.2)
                for ch in (9, 0, 1, 2, 3, 4, 5, 6):
                    for m in [[0xB0 | ch, 10, 0x40]] + [x for lsb in (0x08, 0x20, 0x21, 0x63, 0x64, 0x66) for x in ([0xB0 | ch, 99, 1], [0xB0 | ch, 98, lsb], [0xB0 | ch, 6, 0x40])]:
                        mo.send_message(m)
                        time.sleep(0.002)
                time.sleep(0.2)
                mo.send_message(P.dt1([0, 0x40, 0, 0x7F], [0x7F]))
                t7f = time.perf_counter()
                if w >= 0:
                    while time.perf_counter() < t7f + w / 1000:
                        pass
                    send_at(mo, msgs, 5)
                while time.perf_counter() < t7f + 2.5:
                    time.sleep(0.01)
                _, img, _ = read48(mi, mo)
                d = ['%s %02X:%02X>%02X' % (NAMES[n], k, img0['blocks'][n][k], img['blocks'][n][k]) for n in range(8, 16) for k in range(112) if img0['blocks'][n][k] != img['blocks'][n][k]]
                print('wait %5d ms: differ from the start: %s' % (w, ' '.join(d) or 'none'))
                res.append({'wait': w, 'diff': d})
            for m in raw0:
                mo.send_message(m)
                time.sleep(0.06)
            time.sleep(0.3)
            _, img3, _ = read48(mi, mo)
            print('48 bulk sent back as read first:', 'equal' if img3['blocks'] == img0['blocks'] else 'DIFFERS ' + str(halves_off(img0, img3)))
            with open(P.ARGS[1], 'w') as f:
                json.dump(res, f)
        elif cmd == 'replay':
            # the editor's own preview (a spec from preview_msgs.mjs: each part's setup messages) in Sound Module mode, a
            # note on each part, All Notes Off and MODE SET 7F; after W ms the pattern parts as read first (back to back);
            # read 2.5 s after MODE SET 7F: which bytes differ from the start (W = -1: none sent)
            spec = json.load(open(P.ARGS[1]))
            raw0, img0, buf0 = read48(mi, mo)
            msgs = [m for n in range(8, 16) for m in part_msgs(buf0, n)]
            res = []
            for w in (float(x) for x in P.ARGS[3:]):
                mo.send_message(P.dt1([0, 0x40, 0, 0x7F], [0]))
                time.sleep(1.2)
                for p in spec['parts']:
                    for m in p['msgs']:
                        mo.send_message(m)
                        time.sleep(0.025 if m[0] == 0xF0 else 0.002)
                time.sleep(0.1)
                for p in spec['parts']:
                    mo.send_message([0x90 | p['channel'], 36 if p['part'] == 'R' else 60, 100])
                    time.sleep(0.1)
                    mo.send_message([0x80 | p['channel'], 36 if p['part'] == 'R' else 60, 0])
                for ch in (9, 0, 1, 2, 3, 4, 5, 6):
                    mo.send_message([0xB0 | ch, 123, 0])
                    time.sleep(0.002)
                mo.send_message(P.dt1([0, 0x40, 0, 0x7F], [0x7F]))
                t7f = time.perf_counter()
                if w >= 0:
                    while time.perf_counter() < t7f + w / 1000:
                        pass
                    send_at(mo, msgs, 5)
                while time.perf_counter() < t7f + 2.5:
                    time.sleep(0.01)
                _, img, _ = read48(mi, mo)
                d = ['%s %02X:%02X>%02X' % (NAMES[n], k, img0['blocks'][n][k], img['blocks'][n][k]) for n in range(8, 16) for k in range(112) if img0['blocks'][n][k] != img['blocks'][n][k]]
                print('wait %5d ms: differ from the start: %s' % (w, ' '.join(d) or 'none'))
                res.append({'wait': w, 'diff': d})
            for m in raw0:
                mo.send_message(m)
                time.sleep(0.06)
            time.sleep(0.3)
            _, img3, _ = read48(mi, mo)
            print('48 bulk sent back as read first:', 'equal' if img3['blocks'] == img0['blocks'] else 'DIFFERS ' + str(halves_off(img0, img3)))
            with open(P.ARGS[2], 'w') as f:
                json.dump(res, f)
        elif cmd == 'readback':
            # a variation read (it loads its pattern into the sound module), then at once the pattern parts as read
            # first, back to back (the editor's put-back after a read); read 2.5 s later: which bytes differ
            v = int(P.ARGS[1])
            raw0, img0, buf0 = read48(mi, mo)
            msgs = [m for n in range(8, 16) for m in part_msgs(buf0, n)]
            got = P.request(mi, mo, [0x10, v >> 7, v & 127, 0], [0, 0, 0, 0x0D], first=2.0, quiet=0.3)
            t = time.perf_counter()
            send_at(mo, msgs, 5)
            while time.perf_counter() < t + 2.5:
                time.sleep(0.01)
            _, img, _ = read48(mi, mo)
            d = ['%s %02X:%02X>%02X' % (NAMES[n], k, img0['blocks'][n][k], img['blocks'][n][k]) for n in range(16) for k in range(112) if img0['blocks'][n][k] != img['blocks'][n][k]]
            print('variation', v, 'read:', len(got), 'message(s); then the parts at once; differ:', ' '.join(d) or 'none')
            for m in raw0:
                mo.send_message(m)
                time.sleep(0.06)
        elif cmd == 'timing':
            raw0, img0, buf0 = read48(mi, mo)
            # the target: each pattern part with one harmless byte changed in each half (velocity sense depth 0Ah, the
            # CAf group's TVF cutoff control 41h: the low bit toggled), so a DT1 that does not land shows
            tbuf = dict(buf0)
            for n in range(8, 16):
                for k in (0x0A, 0x41):
                    v = img0['blocks'][n][k] ^ 1
                    a = B48 + 0x90 + n * 0xE0 + 2 * k
                    tbuf[a], tbuf[a + 1] = v >> 4, v & 15
            msgs = [m for n in range(8, 16) for m in part_msgs(tbuf, n)]  # parts R, 1-7
            want = {'blocks': [list(b) for b in img0['blocks']]}
            for n in range(8, 16):
                for k in (0x0A, 0x41):
                    want['blocks'][n][k] ^= 1
            start, img0 = img0, want

            def cycle(wait_ms, gap, send=True):
                mo.send_message(P.dt1([0, 0x40, 0, 0x7F], [0]))
                time.sleep(1.2)
                mo.send_message(P.dt1([0, 0x40, 0, 0x7F], [0x7F]))
                t = time.perf_counter()
                while time.perf_counter() < t + wait_ms / 1000:
                    pass
                times = send_at(mo, msgs, gap) if send else []
                time.sleep(0.4)
                _, img, _ = read48(mi, mo)
                return img, times
            base, _ = cycle(1500, 0, send=False)
            seen = halves_off(img0, base, range(8, 16))
            print('after MODE SET 7F alone, these halves differ from the start (a dropped DT1 shows there):', seen)
            res = {'seen': seen, 'runs': []}
            for spec in P.ARGS[2:]:
                w, gp = (float(x) for x in spec.split(':'))
                img, times = cycle(w, gp)
                off = halves_off(img0, img, range(8, 16))
                print('wait %4d ms, gap %4.1f ms: last send ended %6.1f ms after the first began; not landed: %s' % (w, gp, times[-1][1], off or 'none'))
                res['runs'].append({'wait': w, 'gap': gp, 'times': times, 'off': off})
            for m in raw0:
                mo.send_message(m)
                time.sleep(0.06)
            time.sleep(0.3)
            _, img3, _ = read48(mi, mo)
            print('48 bulk sent back as read first:', 'equal' if img3['blocks'] == start['blocks'] and img3['sys2'] == start['sys2'] else 'DIFFERS ' + str(halves_off(start, img3)))
            with open(P.ARGS[1], 'w') as f:
                json.dump(res, f)
        elif cmd == 'dt1':
            mo.send_message(P.dt1(P.hx(P.ARGS[1]), P.hx(P.ARGS[2])))
            time.sleep(0.2)
        else:
            print(__doc__)
    finally:
        mi.close_port()


if __name__ == '__main__':
    main()
