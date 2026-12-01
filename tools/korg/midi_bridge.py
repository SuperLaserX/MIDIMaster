"""A line-based MIDI bridge for checking editor code (Node) against a unit: stdin takes "send HEX" lines
(one message each) and "quit"; stdout prints "recv HEX" for every message the port receives (SysEx whole,
others as they come; MIDI clock and active sensing left out), "sent N" after each send.

usage: python -I tools/korg/midi_bridge.py "2- MS2000"
"""
import sys
import threading
import time


def main():
    import rtmidi
    port = sys.argv[1]
    mi, mo = rtmidi.MidiIn(), rtmidi.MidiOut()
    ins = [i for i, n in enumerate(mi.get_ports()) if n.rsplit(' ', 1)[0] == port]
    outs = [i for i, n in enumerate(mo.get_ports()) if n.rsplit(' ', 1)[0] == port]
    if not ins or not outs:
        print(f'error port {port!r} not found', flush=True)
        return 1
    mi.open_port(ins[0])
    mo.open_port(outs[0])
    mi.ignore_types(sysex=False, timing=True, active_sense=True)
    lock = threading.Lock()
    part = []  # a SysEx message coming in pieces (Windows MME hands it over in 1024-byte buffers)

    def on_msg(event, _data):
        msg, _dt = event
        with lock:
            if part and msg and msg[0] != 0xF0 and msg[0] < 0xF8:
                part.extend(msg)
                if part[-1] == 0xF7:
                    print('recv ' + bytes(part).hex(), flush=True)
                    part.clear()
                return
            if msg and msg[0] == 0xF0 and msg[-1] != 0xF7:
                part.clear()
                part.extend(msg)
                return
            print('recv ' + bytes(msg).hex(), flush=True)

    mi.set_callback(on_msg)
    print('ready', flush=True)
    for line in sys.stdin:
        line = line.strip()
        if line == 'quit':
            break
        if line.startswith('send '):
            b = bytes.fromhex(line[5:])
            mo.send_message(list(b))
            with lock:
                print(f'sent {len(b)}', flush=True)
        elif line.startswith('wait '):
            time.sleep(float(line[5:]))
            with lock:
                print('waited', flush=True)
    mi.close_port()
    mo.close_port()
    return 0


if __name__ == '__main__':
    sys.exit(main())
