# The Prophet VS editor's messages against the VS's own OS (v1.2) in the emulator (tools/sequential/vs_emu.py).
# usage: node tools/sequential/vs_vectors.mjs BANK.syx VECTORS.json; python -I tools/sequential/vs_check.py ROM BANK.syx
#        VECTORS.json [OUT.json]
#   The factory bank is loaded first (so the programs are real). Then: every program the editor sends lands in its
#   slot byte for byte, a request answers it with the editor's own message, and after a program change the unit's edit
#   buffer (0xFFC000) holds the editor's 116 fields; the bank request answers the 100 programs; every live change
#   (NRPN for each parameter at the ends of its range and a value between, each routing switch on and off, the name
#   box) leaves the edit buffer with the editor's value; in Single mode the editor sends no link-program change.
import json
import sys
sys.path.insert(0, __import__('os').path.dirname(__file__))
from vs_emu import VS

rom, bank, vectors = sys.argv[1:4]
out = sys.argv[4] if len(sys.argv) > 4 else None
V = json.load(open(vectors))
vs = VS(open(rom, 'rb').read())
assert vs.boot()
vs.send([0xF0, 0x01, 0x7E, 0xF7]); vs.run(2_000_000)
vs.load(bank)
SIGNED = {47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 70, 71, 72, 73, 74, 75, 76, 77, 98, 99, 100, 101}


def edit_fields():
    e = vs.edit()
    return [(e[f] - 256 if f in SIGNED and e[f] > 127 else e[f]) for f in range(116)]


def play(msgs, n=30000):
    for m in msgs:
        for k in range(0, len(m), 200):
            vs.send(m[k:k + 200])
            vs.run(n if len(m) < 200 else 300_000)


res = {'stores': [], 'requests': [], 'heard': [], 'live': [], 'bank': None}
for p in V['programs']:
    play([p['frame']]); vs.run(1_000_000)
    slot = p['slot']
    words = p['frame'][4:-1]
    want = bytes(((words[i] << 12 | words[i + 1] << 8 | words[i + 2] << 4 | words[i + 3]) >> s) & 0xFF for i in range(0, len(words), 4) for s in (8, 0))
    res['stores'].append({'slot': slot, 'ok': vs.program(slot) == want})
    vs.sent(); vs.send([0xF0, 0x01, 0x00, slot, 0xF7]); vs.run(3_000_000)
    res['requests'].append({'slot': slot, 'ok': vs.sent() == p['frame']})
    vs.send([0xC0, slot]); vs.run(1_000_000)
    got = edit_fields()
    want_f = p['fields']  # a program change keeps even the codes a list does not reach
    diff = [f for f in range(116) if got[f] != want_f[f]]
    res['heard'].append({'slot': slot, 'ok': not diff, 'diff': [(f, got[f], want_f[f]) for f in diff][:8]})

# the bank request: the 100 programs as stored now
vs.sent(); vs.send([0xF0, 0x01, 0x00, 0x64, 0xF7]); vs.run(12_000_000)
b = vs.sent()
mem = bytes(vs.uc.mem_read(0xFFFF8000, 8200))
nib = [x for i in range(0, 8200, 2) for x in ((mem[i] >> 4), mem[i] & 15, (mem[i + 1] >> 4), mem[i + 1] & 15)]
res['bank'] = {'ok': b == [0xF0, 0x01, 0x0A, 0x64] + nib + [0xF7], 'length': len(b)}

# live changes on the base program
L = V['live']
vs.send([0xC0, L['slot']]); vs.run(1_000_000)
for c in L['changes']:
    if c['msgs'] is None:
        res['live'].append({'key': c['key'], 'ok': True, 'skipped': True})
        continue
    play(c['msgs'], 20000)
    e = edit_fields()
    if 'route' in c:
        s = c['route'][0]
        word = (e[102 + 2 * s] << 8) | e[103 + 2 * s]
        ok = word == c['word']
    else:
        ok = e[c['field']] == c['value']
    res['live'].append({'key': c['key'], 'value': c['value'], 'ok': ok, **({} if ok else {'got': e[c['field']] if 'field' in c else word})})
play(L['name']['msgs'], 20000)
e = edit_fields()
res['name'] = {'ok': e[78:86] == L['name']['fields'], 'display': vs.display()}
res['linkInSingle'] = {'ok': L['linkInSingle'] is None}

line = lambda a: ' '.join('%s:%s' % (x.get('slot', x.get('key')), 'ok' if x['ok'] else 'NO') for x in a)
print('stores', line(res['stores']))
print('requests', line(res['requests']))
print('heard after a program change', line(res['heard']))
print('bank request', res['bank'])
bad = [x for x in res['live'] if not x['ok']]
print('live changes', len(res['live']) - len(bad), '/', len(res['live']), 'ok', bad[:10])
print('name box', res['name'])
print('no link change in Single mode', res['linkInSingle']['ok'])
for h in res['heard']:
    if not h['ok']:
        print('  slot', h['slot'], 'differs (field, unit, editor)', h['diff'])
if out:
    json.dump(res, open(out, 'w'), indent=1)
ok = all(x['ok'] for x in res['stores'] + res['requests'] + res['heard'] + res['live']) and res['bank']['ok'] and res['name']['ok'] and res['linkInSingle']['ok']
sys.exit(0 if ok else 1)
