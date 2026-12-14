"""List or export the TR-8S's user samples over USB (TR-8S CTRL), with the block transfer of tr8s_xfer.py.

usage:
  python -I tr8s_samples.py list                     the user sample slots (tones 624-1023) read live
  python -I tr8s_samples.py export OUT_DIR [FIRST LAST]   every user sample (or tones FIRST..LAST) to OUT_DIR as
                                                     <tone>_<name>.wav plus the raw records (<tone>.tone / .pcm)

Reads only (commands 61, 71, 73). Tone numbers are 0-based (the unit shows 1-based numbers).
"""
import os
import re
import struct
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # -I leaves the script folder out
import tr8slive as L  # noqa: E402
import tr8s_xfer as X  # noqa: E402

USER_FIRST, USER_LAST = 624, 1023  # the editor checks 0x270 <= tone < 0x270 + 400 for user samples


def n7(v, n=4):
    return [(v >> (7 * (n - 1 - k))) & 0x7F for k in range(n)]


def command(port, cmd, data, expect, timeout=60.0, quiet=0.4):
    """Send a 50 00 00 cmd DT1 and collect the reply until `expect` bytes arrived (or quiet / timeout)."""
    mi, mo = port
    L.drain(mi)
    mo.send_message(L.dt1([0x50, 0, 0, cmd], data))
    buf, part = bytearray(), []
    t0 = last = time.time()
    got = 0
    while time.time() - t0 < timeout:
        m = mi.get_message()
        if m:
            part += m[0]
            last = time.time()
            if part[-1] == 0xF7:
                buf += bytes(part)
                if len(part) > 14 and part[8:11] == [0x50, 0, 1]:
                    got += min(1 << part[11], len(X.unpack7(bytes(part[12:-2]))))
                part = []
                if got >= expect:
                    break
            continue
        if time.time() - last > quiet and (got or time.time() - t0 > 2):
            break
        time.sleep(0.0003)
    return X.reply(bytes(buf))


def records(port, t):
    st1, tone = command(port, 0x61, n7(t) + n7(1), 36)
    st2, pcm = command(port, 0x71, n7(t) + n7(1), 64)
    return tone, pcm


def parse(tone, pcm):
    name = tone[:16].split(b'\0')[0].decode('latin-1').rstrip()
    a, ar, size, start, end, endmax, fs = struct.unpack('<7I', pcm[:28])
    ch, gain = pcm[28], pcm[29]
    return dict(name=name, category=tone[16], type=tone[17], loop=tone[18], addr=a, addrR=ar, size=size, start=start,
                end=end, endmax=endmax, fs=fs, ch=ch, gain=gain - 18)


def main():
    cmd = L.ARGS[0]
    port = L.open_port('TR-8S CTRL')
    if cmd == 'list':
        free = 0
        for t in range(USER_FIRST, USER_LAST + 1):
            tone, pcm = records(port, t)
            if len(pcm) < 30:
                print(t, 'no reply')
                continue
            r = parse(tone, pcm)
            if not r['size']:
                free += 1
                continue
            secs = (r['endmax'] + 1) / r['fs'] if r['fs'] else 0
            print(f"{t + 1:4d} {r['name']:16s} {secs:6.2f}s {r['fs']}Hz {'stereo' if r['ch'] == 2 else 'mono'} "
                  f"cat={r['category']} loop={r['loop']} gain={r['gain']:+d}dB start={r['start']} end={r['end']}")
        print('empty slots:', free)
    elif cmd == 'export':
        out = L.ARGS[1]
        first = int(L.ARGS[2]) if len(L.ARGS) > 2 else USER_FIRST
        last = int(L.ARGS[3]) if len(L.ARGS) > 3 else USER_LAST
        os.makedirs(out, exist_ok=True)
        t0 = time.time()
        total = 0
        for t in range(first, last + 1):
            tone, pcm = records(port, t)
            if len(pcm) < 30:
                continue
            r = parse(tone, pcm)
            if not r['size']:
                continue
            nbytes = r['size'] * (2 if r['ch'] == 2 else 1)
            st, raw = command(port, 0x73, n7(r['addr']) + n7(nbytes), nbytes, timeout=600)
            safe = re.sub(r'[^A-Za-z0-9_.-]+', '_', r['name']) or 'sample'
            base = os.path.join(out, f'{t + 1:04d}_{safe}')
            open(base + '.tone', 'wb').write(tone)
            open(base + '.pcm', 'wb').write(pcm)
            open(base + '.raw', 'wb').write(raw)
            X.write_wav(base + '.wav', raw, r['fs'], 2 if r['ch'] == 2 else 1)
            total += len(raw)
            ok = 'ok' if st == 0 and len(raw) == nbytes else f'status {st}, {len(raw)}/{nbytes} bytes'
            print(f"{t + 1:4d} {r['name']:16s} {nbytes:9d} bytes {ok}  ({time.time() - t0:.0f} s)", flush=True)
        print(f'{total} bytes in {time.time() - t0:.0f} s')


if __name__ == '__main__':
    main()
