"""The SYSTEM-8 CTRL port as lines of hex, for the Node live tools that run the editor's own code
(tools/system8/live_engines.mjs).

  python -I tools/system8/midi_bridge.py "SYSTEM-8 CTRL"

Opens the input and output whose name is exactly the one given (Windows adds " <number>"; "SYSTEM-8"
does not match "SYSTEM-8 CTRL"), then:
  * prints "READY <in name> | <out name>" (or "ERROR <reason>" and exits);
  * sends every line read on stdin, hex bytes ("F0 41 10 ... F7", or a channel message "B0 00 55");
  * prints every SysEx message received as one line of hex (pieces of one message are joined
    until its F7); channel messages, clock and active sensing are not passed on;
  * exits when stdin closes (the ports are closed then).
Nothing is sent but the lines it is given.
"""
import sys
import threading
import time

import rtmidi


def base(name):
    head, _, tail = name.rpartition(' ')
    return head if head and tail.isdigit() else name


def find(ports, name):
    for i, n in enumerate(ports):
        if base(n).lower() == name.lower():
            return i
    return None


def main():
    if len(sys.argv) < 2:
        print('ERROR usage: midi_bridge.py "<port name>"', flush=True)
        return 2
    name = sys.argv[1]
    mi, mo = rtmidi.MidiIn(), rtmidi.MidiOut()
    ii, oo = find(mi.get_ports(), name), find(mo.get_ports(), name)
    if ii is None or oo is None:
        print(f'ERROR port {name!r} not found: in {mi.get_ports()} out {mo.get_ports()}', flush=True)
        return 1
    try:
        mi.open_port(ii)
        mo.open_port(oo)
    except Exception as e:  # held by another program (Windows MIDI ports are exclusive)
        print(f'ERROR open failed: {e}', flush=True)
        return 1
    mi.ignore_types(sysex=False, timing=True, active_sense=True)
    lock = threading.Lock()
    pending = []

    def on_message(event, _data):
        msg = event[0]
        with lock:
            if msg and msg[0] == 0xF0:
                pending[:] = list(msg)
            elif pending:
                pending.extend(msg)          # a piece of a long SysEx message
            else:
                return                       # channel messages are not passed on
            if pending[-1] == 0xF7:
                print(' '.join(f'{b:02X}' for b in pending), flush=True)
                pending.clear()

    mi.set_callback(on_message)
    print(f'READY {mi.get_ports()[ii]} | {mo.get_ports()[oo]}', flush=True)
    try:
        for line in sys.stdin:
            line = line.strip()
            if not line:
                continue
            mo.send_message([int(x, 16) for x in line.split()])
    finally:
        time.sleep(0.3)
        mi.cancel_callback()
        mi.close_port()
        mo.close_port()
    return 0


if __name__ == '__main__':
    sys.exit(main())
