"""Send one TR-8S command (a DT1 to a 50 00 xx xx command address) and record what the unit sends back.

usage:
  python -I tr8s_cmd.py ADDR DATA [--out FILE.syx] [--secs 5] [--quiet 1.0] [--show 6]

  ADDR  e.g. "50 00 00 31";  DATA  hex bytes, e.g. "00" or "00 00 00 00 00 00 00 01" (may be empty: "")
Prints every reply's length and first bytes (both USB ports) and saves them to --out.
Only read-type commands (the ones the maker's backup sends) are meant for this tool.
"""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # -I leaves the script folder out
import tr8slive as L  # noqa: E402

READ_ONLY = {'50 00 00 14', '50 00 00 31', '50 00 00 41', '50 00 00 51', '50 00 00 61', '50 00 00 71', '50 00 00 73'}


def main():
    out = L.opt('--out', '')
    secs = float(L.opt('--secs', '5'))
    quiet = float(L.opt('--quiet', '1.0'))
    show = int(L.opt('--show', '6'))
    force = '--force' in L.ARGS
    if force:
        L.ARGS.remove('--force')
    addr = ' '.join(f'{x:02X}' for x in L.parse_hex(L.ARGS[0]))
    data = L.parse_hex(L.ARGS[1]) if len(L.ARGS) > 1 else []
    if addr not in READ_ONLY and not force:
        sys.exit(f'{addr} is not one of the read commands {sorted(READ_ONLY)} (use --force only for a checked command)')
    ctrl = L.open_port('TR-8S CTRL')
    midi = L.open_port('TR-8S')
    for mi, _ in (ctrl, midi):
        L.drain(mi)
    msg = L.dt1(L.parse_hex(addr), data)
    print('sent', L.hx(msg))
    ctrl[1].send_message(msg)
    got = []
    part = {'CTRL': [], 'MIDI': []}  # Windows hands long SysEx over in pieces: join them up to F7
    t0 = last = time.time()
    while time.time() - t0 < secs:
        any_ = False
        for name, (mi, _) in (('CTRL', ctrl), ('MIDI', midi)):
            m = mi.get_message()
            if m:
                part[name] += m[0]
                if part[name][-1] == 0xF7 or part[name][0] != 0xF0:
                    got.append((name, part[name]))
                    part[name] = []
                last = time.time()
                any_ = True
        if not any_:
            if got and time.time() - last > quiet:
                break
            time.sleep(0.0005)
    total = sum(len(m) for _, m in got)
    print(f'{len(got)} messages, {total} bytes, {time.time() - t0:.2f} s')
    for name, m in got[:show]:
        print(name, len(m), L.hx(m[:40]), '...' if len(m) > 40 else '')
    if len(got) > show:
        name, m = got[-1]
        print('last:', name, len(m), L.hx(m[:40]))
    if out:
        with open(out, 'wb') as f:
            for _, m in got:
                f.write(bytes(m))


if __name__ == '__main__':
    main()
