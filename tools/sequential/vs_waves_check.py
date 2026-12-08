# The Prophet VS user waves against the VS's own OS (v1.2) in the emulator (tools/sequential/vs_emu.py).
# usage: node tools/sequential/vs_waves.mjs WAVES.syx VEC.json; python -I tools/sequential/vs_waves_check.py ROM WAVES.syx VEC.json
#   The factory waves are loaded; then: the 32-wave dump lands at 0xFFA008 and the request answers it byte for byte; a
#   Sample Dump request answers each wave as it sits in RAM; the editor's Sample Dump of one wave stores that wave and
#   no other (the VS ends it with F0 7E cc 7D pp F7); the editor's whole dump (wave 7 changed) is stored.
#   The OS waits 500 timer ticks (0xC792, counted down by an interrupt the emulator does not model) before its packets:
#   the check clears the counter.
import json
import sys
sys.path.insert(0, __import__('os').path.dirname(__file__))
from vs_emu import VS

rom, waves, vec = sys.argv[1:4]
V = json.load(open(vec))
vs = VS(open(rom, 'rb').read())
assert vs.boot()
vs.send([0xF0, 0x01, 0x7E, 0xF7]); vs.run(2_000_000)
raw = list(open(waves, 'rb').read())


def play(m):
    for k in range(0, len(m), 200):
        vs.send(m[k:k + 200]); vs.run(300_000)


def split(s):
    out, cur = [], []
    for b in s:
        if b == 0xF0: cur = [b]
        elif cur: cur.append(b)
        if b == 0xF7 and cur: out.append(cur); cur = []
    return out


def ram_wave(n):
    b = 0xFFA008 + n * 192
    out = []
    for i in range(128):
        top = vs.r8(b + i) ^ 0x80
        top = top - 256 if top > 127 else top
        out.append(top * 16 + ((vs.r8(b + 128 + (i >> 1)) >> (0 if i & 1 else 4)) & 15))
    return out


def sds_read(n):
    vs.sent()
    vs.send([0xF0, 0x7E, 0x00, 0x03, n, 0x00, 0xF7])
    got = []
    for _ in range(40):
        vs.run(400_000)
        vs.w8(0xFFC792, 0); vs.w8(0xFFC793, 0)
        got += split(vs.sent())
        if sum(1 for m in got if m[3] == 2) >= 3: break
    pk = [m for m in got if m[3] == 2]
    return [(((m[k] << 7) | m[k + 1]) >> 2) - 2048 for m in pk for k in range(5, 125, 2)][:128]


res = {}
play(raw); vs.run(2_000_000)
w = raw[4:-1]
fb = []
for i in range(0, len(w), 4):
    x = (w[i] << 12) | (w[i + 1] << 8) | (w[i + 2] << 4) | w[i + 3]
    fb += [x >> 8, x & 255]
res['dump stored'] = bytes(vs.r8(0xFFA008 + i) for i in range(6144)) == bytes(fb[:6144])
vs.sent()
vs.send([0xF0, 0x01, 0x00, 0x7F, 0xF7]); vs.run(8_000_000)
res['dump answered'] = vs.sent() == raw
res['sample dump read (32 waves)'] = all(sds_read(n) == ram_wave(n) for n in range(32))
before = [ram_wave(n) for n in range(32)]
vs.sent()
for m in V['sds']['msgs']:
    vs.send(m); vs.run(400_000)
vs.run(1_000_000)
end = split(vs.sent())
n = V['sds']['wave']
res['sample dump written'] = ram_wave(n) == V['sds']['samples'] and all(ram_wave(k) == before[k] for k in range(32) if k != n)
res['sample dump end message'] = [' '.join('%02X' % x for x in m) for m in end]
play(V['dump']['frame']); vs.run(2_000_000)
res['editor dump stored'] = ram_wave(7) == V['dump']['wave7']
print(json.dumps(res, indent=1))
ok = all(v for k, v in res.items() if k != 'sample dump end message')
print('PASS' if ok else 'FAIL')
sys.exit(0 if ok else 1)
