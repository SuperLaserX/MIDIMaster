"""TG33 live checks over one MIDI port (python-rtmidi): requests, parameter changes, bulk sends, with replies saved.

usage: python -I tools/yamaha/tg33_live.py PORT OUT.json STEP [STEP ...]
  STEP: "req:VE" (request LM  0012VE and wait for its reply; VC, MU, SY, ME likewise; "req:VC:20" waits up to 20 s
        for the first reply: the 64 voices take about 12 s)
        "send:HEX" (send one message, no reply expected; then wait 0.3 s)
        "file:PATH" (send the messages of a .syx file, 0.3 s apart)
        "wait:S" (seconds)
Replies (and anything else received) are saved with the step that caused them. The unit is never written to memory
slots by these steps unless a "file:" or "send:" step says so (a VC / MU bulk writes the internal voices / multis).
"""
import json
import sys
import time


def main():
    import rtmidi
    port, out = sys.argv[1], sys.argv[2]
    steps = sys.argv[3:]
    mi, mo = rtmidi.MidiIn(), rtmidi.MidiOut()
    ins = [i for i, n in enumerate(mi.get_ports()) if n.rsplit(' ', 1)[0] == port]
    outs = [i for i, n in enumerate(mo.get_ports()) if n.rsplit(' ', 1)[0] == port]
    if not ins or not outs:
        print('port not found', mi.get_ports(), mo.get_ports())
        return 1
    mi.open_port(ins[0])
    mo.open_port(outs[0])
    mi.ignore_types(sysex=False, timing=True, active_sense=True)
    got = []
    part = []

    def on_msg(event, _data):
        msg, _dt = event
        if part and msg and msg[0] != 0xF0 and msg[0] < 0xF8:
            part.extend(msg)
        elif msg and msg[0] == 0xF0:
            part[:] = list(msg)
        else:
            got.append((time.time(), list(msg)))
            return
        if part and part[-1] == 0xF7:
            got.append((time.time(), list(part)))
            part.clear()

    mi.set_callback(on_msg)

    def collect(t0, first=8.0, quiet=1.0, limit=40.0):
        last = t0
        while True:
            time.sleep(0.05)
            if got:
                last = max(last, got[-1][0])
            now = time.time()
            if (got and now - last > quiet) or (not got and now - t0 > first) or now - t0 > limit:
                return [m for _, m in got]

    results = []
    for st in steps:
        kind, _, arg = st.partition(':')
        got.clear()
        t0 = time.time()
        if kind == 'req':
            typ, _, secs = arg.partition(':')
            hdr = [ord(c) for c in 'LM  0012' + typ]
            mo.send_message([0xF0, 0x43, 0x20, 0x7E] + hdr + [0xF7])
            msgs = collect(t0, first=float(secs or 8.0))
        elif kind == 'send':
            mo.send_message([int(x, 16) for x in arg.split()])
            msgs = collect(t0, first=0.3, quiet=0.3, limit=2)
        elif kind == 'file':
            data = open(arg, 'rb').read()
            msgs = []
            p = 0
            while True:
                s = data.find(b'\xf0', p)
                if s < 0:
                    break
                e = data.find(b'\xf7', s)
                mo.send_message(list(data[s:e + 1]))
                time.sleep(0.3 + (e - s) / 3000.0)
                p = e + 1
            msgs = collect(time.time(), first=0.5, quiet=0.5, limit=5)
        elif kind == 'wait':
            time.sleep(float(arg))
            msgs = [m for _, m in got]
        else:
            print('unknown step', st)
            continue
        results.append({'step': st, 'replies': [' '.join('%02X' % x for x in m) for m in msgs]})
        print(st[:60], '->', len(msgs), 'message(s)', [len(m) for m in msgs][:6], flush=True)
        time.sleep(1.0)
    json.dump(results, open(out, 'w'), indent=1)
    mi.close_port()
    mo.close_port()
    return 0


if __name__ == '__main__':
    sys.exit(main())
