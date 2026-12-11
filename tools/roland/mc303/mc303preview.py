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
        elif cmd == 'dt1':
            mo.send_message(P.dt1(P.hx(P.ARGS[1]), P.hx(P.ARGS[2])))
            time.sleep(0.2)
        else:
            print(__doc__)
    finally:
        mi.close_port()


if __name__ == '__main__':
    main()
