"""Put an EX5 back as the backup holds it, after live checks (writes), then verify byte for byte (requests).

  python -I tools/yamaha/ex5_restore.py BACKUP_DIR [--vl272] [--int1-128] [--perf-edit]

0. With --perf-edit: PERFORMANCE (remote key), the performance edit buffer from current-perf-common.syx and the 16
   current-perf-partNN.syx (10 00 00, 3p 00 00), then VOICE (entering Performance mode loads the current performance
   into that buffer; the backup holds the power-on contents).
1. Select the voice the unit had (Pre1 081 "Big Brass": bank select MSB 63, LSB 0, program change 80, channel 1).
2. The voice edit buffer from current-voice.syx (40 00 00), the VL edit buffer from current-vl.syx (20 00 00).
3. With --vl272: the user VL voice VL272 from vl-272.syx (31 00 0F). With --int1-128: Internal 1 voice 128 from
   voice-int1-128.syx (a voice bulk to 53 00 7F stores it; written by the stage 4 drum store test).
4. Verify: voice and VL edit buffers, the performance edit buffer, the 16 user VL voices, Int1 002 (rewritten
   with its own data during stage 3) against the backup.
"""
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import ex5live as X  # noqa: E402

d = sys.argv[1]
mi, mo = X.open_ports()


def key(k):
    for v in (1, 0):
        mo.send_message([0xF0, 0x43, 0x10 | X.DEV, 0x5B, 0x0A, 0x00, k, v, 0xF7])
        time.sleep(0.2)


if '--perf-edit' in sys.argv:
    key(0x21)  # PERFORMANCE
    time.sleep(1.0)
    for f in ['current-perf-common.syx'] + [f'current-perf-part{n:02d}.syx' for n in range(1, 17)]:
        m = list(open(os.path.join(d, f), 'rb').read())
        mo.send_message(m)
        time.sleep(len(m) / 3125 + 0.2)
    time.sleep(0.5)
    key(0x20)  # VOICE
    time.sleep(1.0)
for m in ([0xB0, 0, 63], [0xB0, 32, 0], [0xC0, 80]):
    mo.send_message(m)
    time.sleep(0.05)
time.sleep(1.0)
files = (['voice-int1-128.syx'] if '--int1-128' in sys.argv else []) + ['current-voice.syx', 'current-vl.syx'] + (['vl-272.syx'] if '--vl272' in sys.argv else [])
for f in files:
    m = list(open(os.path.join(d, f), 'rb').read())
    mo.send_message(m)
    time.sleep(len(m) / 3125 + 0.5)
mi.close_port()
mo.close_port()
check = (['current-voice.syx', 'current-vl.syx', 'current-perf-common.syx'] + [f'current-perf-part{n:02d}.syx' for n in range(1, 17)]
         + [f'vl-{n}.syx' for n in range(257, 273)] + ['voice-int1-002.syx', 'voice-int1-128.syx'])
X.cmd_verify([os.path.join(d, f) for f in check])
