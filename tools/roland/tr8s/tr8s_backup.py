"""Back up everything a TR-8S answers over SysEx (the 'TR-8S CTRL' port) into a folder.

usage:
  python -I tr8s_backup.py OUT_DIR [--only sys,stp,kits,patterns,tones,pcm]

Writes OUT_DIR/<area>.syx (the DT1 replies as sent by the unit, ready to send back)
and OUT_DIR/summary.txt (kit / pattern / tone names, timings).
"""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))  # -I leaves the script folder out
import tr8slive as L  # noqa: E402

AREAS = {
    'sys': [('00 00 00 00', 0x10000)],                      # system: general, category names, sound, MIDI
    'stp': [('01 00 00 00', 0x42)],                          # live state (kit / pattern number, mutes ...); not restored
    'kits': [(f'10 {k:02X} 00 00', 0x4000) for k in range(128)],
    'patterns': [(f'{0x20 + p // 8:02X} {(p % 8) * 16:02X} 00 00', 0xB * 0x4000) for p in range(128)],
    'tones': [(f'{0x30 + t // 128:02X} {t % 128:02X} 00 00', 0x35) for t in range(1024)],
    'pcm': [(f'{0x40 + t // 128:02X} {t % 128:02X} 00 00', 0x7E) for t in range(1024)],
}


def main():
    out = L.ARGS[0]
    only = L.opt('--only', ','.join(AREAS)).split(',')
    os.makedirs(out, exist_ok=True)
    mi, mo = L.open_port('TR-8S CTRL')
    summary = []
    for area in only:
        t0 = time.time()
        msgs = []
        for addr, size in AREAS[area]:
            got = L.exchange(mi, mo, [L.rq1(L.parse_hex(addr), size)], quiet=0.12, first=1.0)
            msgs += [m for m in got if L.dt1_payload(m)]
        with open(os.path.join(out, area + '.syx'), 'wb') as f:
            for m in msgs:
                f.write(bytes(m))
        nbytes = sum(len(m) for m in msgs)
        summary.append(f'{area}: {len(AREAS[area])} requests, {len(msgs)} messages, {nbytes} bytes, {time.time() - t0:.1f} s')
        print(summary[-1], flush=True)
    with open(os.path.join(out, 'summary.txt'), 'w', encoding='utf-8', newline='\n') as f:
        f.write('\n'.join(summary) + '\n')


if __name__ == '__main__':
    main()
