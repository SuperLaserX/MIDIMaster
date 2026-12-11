"""Talk to a Roland MC-303 Groovebox over MIDI (python-rtmidi): reads, the full backup, restore,
and watching what the unit sends. See docs/devices/roland-mc303.md.

  python -I tools/roland/mc303/mc303live.py identity
  python -I tools/roland/mc303/mc303live.py read "40 00 00 00" "00 00 00 7F"   address, size (both as 4 raw bytes)
  python -I tools/roland/mc303/mc303live.py backup re/roland/mc303/backup/<name>
  python -I tools/roland/mc303/mc303live.py restore <file.syx> [more.syx ...]
  python -I tools/roland/mc303/mc303live.py compare <file.syx> [addr size]   read again, compare with the file
  python -I tools/roland/mc303/mc303live.py write "00 40 01 33" 40          one DT1 (address, data bytes)
  python -I tools/roland/mc303/mc303live.py listen 20 [--clock]            print what arrives for 20 s
  python -I tools/roland/mc303/mc303live.py raw F0 41 10 00 03 11 ... F7

Options: --port "MIDI (OCTA-CAPTURE)" --dev 10 --quiet 1.0 (seconds of silence that end a reply).

Sizes are sent exactly as given (the MC-303's sequencer requests use the manual's size bytes,
e.g. 31 7F 7F 7F for all user patterns). A DT1 reply larger than 128 bytes comes as packets about
40 ms apart; restore sends each message as stored with a 60 ms gap (the manual asks for 40 ms).
"""
import hashlib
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


def flag(name):
    if name in ARGS:
        ARGS.remove(name)
        return True
    return False


PORT = opt('--port', 'MIDI (OCTA-CAPTURE)')
DEV = int(opt('--dev', '10'), 16)
QUIET = float(opt('--quiet', '1.0'))
FIRST = float(opt('--first', '3.0'))
MODEL = [0x00, 0x03]

# Everything the unit can send (owner's manual, MIDI implementation, Section 3 "Bulk Dump"):
# (file name, address, size, what)
BACKUP = [
    ('sm_all', '00 48 00 00', '00 00 1D 10', 'sound module: system + 16 parts (bulk 48)'),
    ('sm_drum_map1', '00 49 00 00', '00 00 0E 18', 'sound module: drum setup MAP1 (bulk 49 0x)'),
    ('sm_drum_map2', '00 49 10 00', '00 00 0E 18', 'sound module: drum setup MAP2 (bulk 49 1x)'),
    ('seq_variation_setup', '10 00 00 00', '00 02 2B 1C', 'all Variation Setup'),
    ('seq_rps_set', '11 00 00 00', '00 1D 0F 05', 'all RPS Set'),
    ('seq_pattern_set', '12 00 00 00', '00 1D 0F 06', 'all Pattern Set'),
    ('seq_song_setup', '13 00 00 00', '00 09 00 28', 'all Song Setup'),
    ('seq_pattern_setup', '14 00 00 00', '00 31 47 14', 'all Pattern Setup'),
    ('seq_song', '15 00 00 00', '00 09 3E 07', 'all Song'),
    ('seq_user_pattern', '40 00 00 00', '31 7F 7F 7F', 'all User Pattern'),
]


def hx(s):
    return [int(x, 16) for x in s.replace(',', ' ').split()]


def hexs(b):
    return ' '.join('%02X' % x for x in b)


def checksum(b):
    return (128 - sum(b) % 128) % 128


def rq1(addr, size):
    body = list(addr) + list(size)
    return [0xF0, 0x41, DEV] + MODEL + [0x11] + body + [checksum(body), 0xF7]


def dt1(addr, data):
    body = list(addr) + list(data)
    return [0xF0, 0x41, DEV] + MODEL + [0x12] + body + [checksum(body), 0xF7]


def open_ports():
    mi, mo = rtmidi.MidiIn(), rtmidi.MidiOut()
    ins = [i for i, n in enumerate(mi.get_ports()) if n.rsplit(' ', 1)[0] == PORT or n == PORT]
    outs = [i for i, n in enumerate(mo.get_ports()) if n.rsplit(' ', 1)[0] == PORT or n == PORT]
    if not ins or not outs:
        sys.exit('port %r not found' % PORT)
    mi.open_port(ins[0])
    mo.open_port(outs[0])
    mi.ignore_types(sysex=False, timing=not flag('--clock'), active_sense=True)
    return mi, mo


def drain(mi):
    while mi.get_message():
        pass


def collect(mi, first=FIRST, quiet=QUIET, total=600.0):
    """Collect messages until `quiet` seconds pass with nothing new (or `first` before the first)."""
    got, t0, last = [], time.time(), None
    while True:
        m = mi.get_message()
        now = time.time()
        if m:
            got.append(m[0])
            last = now
            continue
        if last is None and now - t0 > first:
            break
        if last is not None and now - last > quiet:
            break
        if now - t0 > total:
            break
        time.sleep(0.002)
    return got


def sysex_only(msgs):
    return [m for m in msgs if m and m[0] == 0xF0]


def check_dt1(m):
    """True when m is an MC-303 DT1 with a good checksum."""
    return (len(m) > 11 and m[:2] == [0xF0, 0x41] and m[3:5] == MODEL and m[5] == 0x12
            and checksum(m[6:-2]) == m[-2] and m[-1] == 0xF7)


def cmd_identity(mi, mo):
    for dev in (0x7F, DEV):
        drain(mi)
        mo.send_message([0xF0, 0x7E, dev, 0x06, 0x01, 0xF7])
        for m in collect(mi, quiet=0.5):
            print('dev %02X ->' % dev, hexs(m))


def cmd_read(mi, mo, addr, size):
    drain(mi)
    mo.send_message(rq1(hx(addr), hx(size)))
    msgs = sysex_only(collect(mi))
    for m in msgs:
        ok = 'ok' if check_dt1(m) else 'BAD'
        print(ok, len(m), hexs(m[:16]), '...' if len(m) > 16 else '')
    return msgs


def cmd_backup(mi, mo, folder):
    os.makedirs(folder, exist_ok=True)
    summary = []
    for name, addr, size, what in BACKUP:
        drain(mi)
        mo.send_message(rq1(hx(addr), hx(size)))
        msgs = sysex_only(collect(mi))
        good = [m for m in msgs if check_dt1(m)]
        blob = bytes(b for m in msgs for b in m)
        path = os.path.join(folder, name + '.syx')
        with open(path, 'wb') as f:
            f.write(blob)
        payload = sum(len(m) - 11 for m in good)
        row = {'file': name + '.syx', 'request': hexs(rq1(hx(addr), hx(size))), 'what': what,
               'messages': len(msgs), 'good_dt1': len(good), 'payload_bytes': payload,
               'bytes': len(blob), 'sha256': hashlib.sha256(blob).hexdigest(),
               'first_address': hexs(good[0][6:10]) if good else None,
               'last_address': hexs(good[-1][6:10]) if good else None}
        summary.append(row)
        print('%-22s %4d msgs %4d ok %7d payload  %s' % (name, len(msgs), len(good), payload, what))
        time.sleep(0.3)
    with open(os.path.join(folder, 'summary.json'), 'w') as f:
        json.dump({'port': PORT, 'time': time.strftime('%Y-%m-%d %H:%M:%S'), 'items': summary}, f, indent=1)


def split_syx(blob):
    out, cur = [], None
    for b in blob:
        if b == 0xF0:
            cur = [b]
        elif cur is not None:
            cur.append(b)
            if b == 0xF7:
                out.append(cur)
                cur = None
    return out


def cmd_restore(mi, mo, files):
    n = 0
    for path in files:
        msgs = split_syx(open(path, 'rb').read())
        for m in msgs:
            if m[:2] == [0xF0, 0x41] and m[5] == 0x12:
                mo.send_message(m)
                n += 1
                time.sleep(0.06)
        print(path, len(msgs), 'messages sent')
    print('sent', n)


def cmd_listen(mi, secs):
    t0 = time.time()
    while time.time() - t0 < secs:
        m = mi.get_message()
        if m:
            print('%7.3f %s' % (time.time() - t0, hexs(m[0][:40]) + (' ...(%d)' % len(m[0]) if len(m[0]) > 40 else '')))
            sys.stdout.flush()
        else:
            time.sleep(0.001)


def main():
    if not ARGS:
        print(__doc__)
        return
    cmd = ARGS[0]
    clock = '--clock' in ARGS
    mi, mo = open_ports()
    try:
        if cmd == 'identity':
            cmd_identity(mi, mo)
        elif cmd == 'read':
            cmd_read(mi, mo, ARGS[1], ARGS[2])
        elif cmd == 'backup':
            cmd_backup(mi, mo, ARGS[1])
        elif cmd == 'restore':
            cmd_restore(mi, mo, ARGS[1:])
        elif cmd == 'compare':
            # compare <file.syx> [addr size]: read the block again and compare its DT1s with the file's
            stored = [m for m in split_syx(open(ARGS[1], 'rb').read()) if check_dt1(m)]
            addr, size = (ARGS[2], ARGS[3]) if len(ARGS) > 3 else (hexs(stored[0][6:10]), '00 00 1D 10')
            drain(mi)
            mo.send_message(rq1(hx(addr), hx(size)))
            now = [m for m in sysex_only(collect(mi)) if check_dt1(m)]
            diff = [i for i in range(max(len(now), len(stored))) if i >= len(now) or i >= len(stored) or now[i] != stored[i]]
            print('%d messages read, %d stored, %s' % (len(now), len(stored), 'EQUAL' if not diff else '%d differ: %s' % (len(diff), diff[:20])))
        elif cmd == 'write':
            m = dt1(hx(ARGS[1]), hx(' '.join(ARGS[2:])))
            print('send', hexs(m))
            drain(mi)
            mo.send_message(m)
            for r in collect(mi, first=0.5, quiet=0.3):
                print('got', hexs(r[:24]))
        elif cmd == 'listen':
            cmd_listen(mi, float(ARGS[1]))
        elif cmd == 'raw':
            m = hx(' '.join(ARGS[1:]))
            drain(mi)
            mo.send_message(m)
            for r in collect(mi):
                print('got', len(r), hexs(r[:32]))
        else:
            print(__doc__)
    finally:
        mi.close_port()
        mo.close_port()
    del clock


if __name__ == '__main__':
    main()
