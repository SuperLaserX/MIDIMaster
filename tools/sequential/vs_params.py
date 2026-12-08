# Every Prophet VS program parameter as its own OS shows it: in the emulator (tools/sequential/vs_emu.py), select
# parameter n by NRPN (CC 98 = n, CC 99 = 0, or CC 99 = 1 for a routing bit), sweep the data entry value 0-255 (CC 38
# bit 6, CC 6) and record, for each step, the edit-buffer byte (0xFFC000 + field) and the LCD's two lines.
# usage: python -I tools/sequential/vs_params.py ROM OUT.json [BANK.syx]
import json
import sys
sys.path.insert(0, __import__('os').path.dirname(__file__))
from vs_emu import VS

rom, out = sys.argv[1], sys.argv[2]
vs = VS(open(rom, 'rb').read())
assert vs.boot()
vs.send([0xF0, 0x01, 0x7E, 0xF7]); vs.run(2_000_000)       # MIDI parameters (and the rest) received
if len(sys.argv) > 3:
    vs.load(sys.argv[3])                                    # a bank (the factory presets) so the programs are real
vs.send([0xC0, 0]); vs.run(2_000_000)
res = {'params': []}


def cc(c, v, n=4000):
    vs.send([0xB0, c, v])
    vs.run(n, chunk=n)


# a parameter that needs another one set first: the repeats need their loop on; the link program and the double
# mode's detune / delay a keyboard mode other than 0 (in mode 0 the link program's handler, 0x4012, calls its callback
# twice and the first call clobbers A6: the second jumps to 0, which restarts a real unit)
PREPARE = {29: (28, 255), 41: (40, 255), 58: (57, 255), 61: (59, 128), 62: (59, 128), 63: (59, 128)}


def setp(n, v):
    cc(98, n); cc(99, 0, 60000)
    cc(38, (v & 1) << 6); cc(6, v >> 1, 20000)


for n in range(102):
    vs.send([0xC0, 0]); vs.run(600_000)                  # program 00 again: no sweep leaves a state behind (noise wave)
    if n in PREPARE:
        setp(*PREPARE[n])
    cc(98, n); cc(99, 0, 60000)
    steps = []
    for v in range(256):
        cc(38, (v & 1) << 6); cc(6, v >> 1, 20000)
        e = vs.edit()[n]
        steps.append([v, e, *vs.display()])
    res['params'].append({'n': n, 'steps': steps})
    vals = sorted(set(s[1] for s in steps))
    print(n, 'values', len(vals), vals[:3], vals[-2:], '|', steps[0][2].strip(), '|', steps[0][3].strip(), '->', steps[-1][3].strip(), flush=True)
json.dump(res, open(out, 'w'))
