"""MC-303 user pattern probe (queue row 56): read, write and clear a user pattern over SysEx, to find the format of
the pattern data (40-71) on the unit. The user approved writing a short test pattern into U50 and clearing it again.

  python -I tools/roland/mc303/mc303pattern.py read 50 [out.json]      RQ1 of the pattern's data and its setup (14 nn)
  python -I tools/roland/mc303/mc303pattern.py write 50 test           DT1 of a test pattern (see TEST), then read back
  python -I tools/roland/mc303/mc303pattern.py writefile 50 file.syx   DT1 of the stored messages (a backup)
  python -I tools/roland/mc303/mc303pattern.py events "hex nibbles"    decode nibbles as 8-byte events

The pattern data is taken to be the data ROM's preset pattern format (PTBD): 8-byte events [ticks to the next event,
note (80h: a step without an event, 8Fh: the end, 9Bh / 9Eh: a channel message, FAh: a knob), part (0-6: parts 1-7,
9: part R), 0, velocity, velocity 2, gate low, gate high], 96 ticks a quarter note; sent as nibbles, high first.
"""
import json
import sys
import time

sys.path.insert(0, __import__('os').path.dirname(__file__))
import mc303live as L  # noqa: E402

# a one-bar test: part R (9) note 36 on each beat, velocity 100 / 100, gate 12; then the end marker
TEST = [[96, 36, 9, 0, 100, 100, 12, 0], [96, 36, 9, 0, 100, 100, 12, 0], [96, 36, 9, 0, 100, 100, 12, 0],
        [96, 38, 9, 0, 90, 90, 12, 0], [0, 0x8F, 0, 0, 0, 0, 0, 0]]


def nibbles(events):
    out = []
    for e in events:
        for b in e:
            out += [b >> 4, b & 15]
    return out


def read_pattern(mi, mo, n):
    aa = 0x40 + n - 1
    L.drain(mi)
    mo.send_message(L.rq1([aa, 0, 0, 0], [0, 0x7F, 0x7F, 0x7F]))
    got = [m for m in L.sysex_only(L.collect(mi, first=3.0, quiet=1.5)) if L.check_dt1(m)]
    L.drain(mi)
    mo.send_message(L.rq1([0x14, n - 1, 0, 0], [0, 0, 0x47, 0x14]))
    setup = [m for m in L.sysex_only(L.collect(mi, first=3.0, quiet=1.0)) if L.check_dt1(m)]
    return got, setup


def events_of(msgs):
    nib = []
    for m in msgs:
        nib += m[10:-2]
    b = [(nib[i] << 4) | nib[i + 1] for i in range(0, len(nib) - 1, 2)]
    return [b[i:i + 8] for i in range(0, len(b), 8)]


def show(got, setup):
    print('pattern data: %d messages' % len(got))
    for m in got[:4]:
        print('  ', L.hexs(m[6:10]), '|', L.hexs(m[10:-2])[:120])
    for e in events_of(got)[:24]:
        print('   event', L.hexs(e))
    print('setup: %d messages' % len(setup))
    for m in setup[:9]:
        print('  ', L.hexs(m[6:10]), '|', L.hexs(m[10:-2]))


def main():
    cmd = L.ARGS[0]
    if cmd == 'events':
        b = L.hx(L.ARGS[1])
        for e in events_of([[0] * 10 + b + [0, 0]]):
            print(L.hexs(e))
        return
    mi, mo = L.open_ports()
    try:
        n = int(L.ARGS[1])
        aa = 0x40 + n - 1
        if cmd == 'read':
            got, setup = read_pattern(mi, mo, n)
            show(got, setup)
            if len(L.ARGS) > 2:
                json.dump({'data': got, 'setup': setup}, open(L.ARGS[2], 'w'))
        elif cmd == 'write':
            nib = nibbles(TEST)
            for i in range(0, len(nib), 128):
                a = i
                addr = [aa, (a >> 14) & 127, (a >> 7) & 127, a & 127]
                mo.send_message(L.dt1(addr, nib[i:i + 128]))
                time.sleep(0.06)
            time.sleep(0.3)
            got, setup = read_pattern(mi, mo, n)
            show(got, setup)
        elif cmd == 'writefile':
            data = open(L.ARGS[2], 'rb').read()
            msgs, i = [], 0
            while i < len(data):
                j = data.index(0xF7, i)
                msgs.append(list(data[i:j + 1]))
                i = j + 1
            for m in msgs:
                mo.send_message(m)
                time.sleep(0.06)
            print('sent', len(msgs))
    finally:
        mi.close_port()
        mo.close_port()


if __name__ == '__main__':
    main()
