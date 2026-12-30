// Sonicware Liven XFM editor (js/devices/defs/sonicware-liven-xfm*.js): the data transfer, sounds, banks, patterns, controllers, the demo
// unit and the translator. Against the unit's own system: sonicware-liven-xfm-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { demoSounds } from '../js/devices/defs/sonicware-liven-xfm.js';
import * as D from '../js/devices/defs/sonicware-liven-xfm-data.js';
import * as P from '../js/devices/defs/sonicware-liven-xfm-params.js';
import * as M from '../js/devices/defs/sonicware-liven-xfm-control.js';
import { toCommon, fromCommon } from '../js/devices/defs/sonicware-liven-xfm-translate.js';
import { readParam, writeParam, paramRange, parseParam } from '../js/core/model/memmap.js';
import { cleanName as namefield } from '../js/devices/generic/namefield.js';
import { change } from './helpers/app-order.js';

const eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m), ctx = { channel: 0 };
const [SOUND, BANK, PATTERN, LIVE] = def.objects, par = (o, key) => o.params.find((p) => p.key === key), shown = (d, p) => ({ ...p, ...(p.dynamic?.(d) ?? {}) });
const flat = (l) => l.flatMap((m) => Array.from(m));

test('Liven XFM: a transfer there and back; damaged, cut and foreign ones refused; a system update never goes out', () => {
  const d = Uint8Array.from({ length: 500 }, (_, i) => (i * 37) & 255), f = D.frames(1, d); assert.equal(f.length, 5); assert.ok(f.every((m) => D.isTransfer(m) && m.slice(1, -1).every((x) => x < 128))); assert.equal(f[1].length, 250);
  eq(D.transfers(f)[0].data, d); eq(D.unpack(D.pack(d)), d); assert.equal(D.crc32([...'123456789'].map((c) => c.charCodeAt(0))), 0xcbf43926);
  const bad = f.map((m) => Uint8Array.from(m)); bad[2][20] ^= 1; const c = D.collector(); assert.match(bad.map((m) => c.take(m)).at(-1).error, /damaged/); assert.deepEqual(D.transfers(bad), []); assert.deepEqual(D.transfers(f.slice(1)), []); assert.deepEqual(D.transfers([f[0], f[1], f[4]]), []);
  eq(D.transfers([f[0], f[1], ...f])[0].data, d, 'a cut transfer is forgotten when a new one starts');
  const up = Uint8Array.from(f[0]); up[7] = 0x7f; assert.match(def.neverSend(up), /system update/); assert.equal(def.neverSend(f[0]), null); assert.equal(D.isTransfer(up), false); assert.equal(def.recognise(up), false);
});

test('Liven XFM: every setting of a sound and of a pattern is read back as written, alone', () => {
  for (const [o, base] of [[SOUND, D.initSound()], [PATTERN, P.initPattern()]]) {
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    for (const p of o.params) {
      const q = shown(base, p), { min, max } = paramRange(q), values = q.options ? q.options.map(([x]) => x) : [min, max, Math.floor((min + max) / 2)];
      for (const v of values) { const d = Uint8Array.from(base); writeParam(d, q, v); assert.equal(readParam(d, q), v, p.key); if (p.key === 'algorithm') continue; for (const r of o.params) if (r !== p && r.key !== 'algorithm' && !(/fixed|hz/.test(r.key) && /fixed|hz/.test(p.key))) assert.equal(readParam(d, r), readParam(base, r), `${p.key} moves ${r.key}`); }
    }
  }
  const p = par(SOUND, 'op2.ratio'), d = D.initSound(); assert.equal(parseParam(p, '3.5'), 350); assert.equal(par(SOUND, 'op1.fb').format(-630), '-63.0'); P.setFeedback(d, 0, -5); assert.equal(P.feedback(d, 0), -5); assert.equal(d[0x5c], 0); assert.equal(par(SOUND, 'op1.hz').format(4400), '440.0 Hz');
  assert.equal(shown(d, par(SOUND, 'op1.hz')).hidden, true); writeParam(d, par(SOUND, 'op1.fixed'), 1); assert.equal(shown(d, par(SOUND, 'op1.hz')).hidden, false); assert.equal(d[5] | (d[6] << 8), 4400);
});

test('Liven XFM: the algorithms, own connections, names', () => {
  const d = D.initSound(); for (let n = 0; n < 16; n++) { P.setFeedback(d, 1, 100); P.setAlgorithm(d, n); assert.equal(P.algorithmOf(d), n); assert.equal(P.feedback(d, 1), 0); assert.deepEqual(P.ownDrawing(d), P.ALGORITHMS[n]); assert.ok(P.ALGORITHMS[n].mods.every(([f, t]) => f > t)); }
  writeParam(d, par(SOUND, 'op4.from1'), 5); assert.equal(P.algorithmOf(d), 16); assert.equal(shown(d, par(SOUND, 'algorithm')).options.length, 17);
  for (const [a, b] of [['be x', 'BE X'], ['f.trp', 'F.TRP'], ['a.b.c.d.', 'A.B.C.D'], ['..x', 'X'], ['Long name', 'LONG'], ['b?ä1', 'B1']]) assert.equal(D.cleanName(a), a[0] === '.' ? D.cleanName(a) : b); assert.equal(D.soundName(D.setSoundName(d, 'a.b.c.d')), 'A.B.C.D'); for (const s of ['be ', 'f.', 'be x']) assert.equal(namefield(s, SOUND.nameField), s.toUpperCase()); assert.equal(namefield('f.trpx', SOUND.nameField), 'F.TRP');
});

test('Liven XFM: a changed sound goes out whole; banks and patterns; the Branch Library', async () => {
  const d = demoSounds()[0], out = []; change(SOUND, par(SOUND, 'op1.level'), 77, d, ctx, (m) => out.push(m)); const t = D.transfers(out)[0]; assert.equal(t.kind, 0); assert.equal(t.data.length, 188); assert.equal(D.decodeSound(t.data)[0x16], 77); assert.equal(flat(out).length, 34 - 9 + 9 - 34 + out.reduce((a, m) => a + m.length, 0));
  const b = D.putSound(D.initBank(), 4, d); eq(D.decodeBank(D.encodeBank(b)), b); assert.equal(D.encodeBank(b).length, 3060); eq(BANK.fromSyx(BANK.toSyx(b)), b);
  const p = D.setPatternName(P.initPattern(), 'LO.FI'); assert.ok(D.isPattern(p)); eq(PATTERN.fromSyx(PATTERN.toSyx(p)), p); assert.equal(D.patternName(p), 'LO.FI'); assert.equal(p[0x1c], 5);
  const items = def.libraryItems([...SOUND.toSyx(d), ...BANK.toSyx(b), ...PATTERN.toSyx(p)]); assert.deepEqual(items.map((x) => x.object).filter((x, i, l) => x !== l[i - 1]), ['sound', 'bank', 'sound', 'pattern']); assert.equal(items.length, 19); assert.equal(items[6].name, D.soundName(d)); eq(D.decodeSound(D.transfers(items[6].msgs)[0].data), d);
  const got = SOUND.toSyx(d).map((m) => SOUND.receive(m)); assert.equal(got[0], null); eq(got.at(-1), d); assert.match(def.sendQuestion(PATTERN.toSyx(p)).text, /replaces the pattern/); assert.equal(def.sendQuestion(SOUND.toSyx(d)), null); assert.match(def.sendQuestion(D.frames(3, p)).text, /every sound and pattern/);
  const g = { objectData: { sound: d }, setObjectData(k, x) { this.objectData[k] = x; } }, api = { g, data: b, toast() {}, setData(x) { this.data = x; } }; g.objectData.sound = null; b[D.PLACE] = 4; await BANK.actions[0].run(api); eq(g.objectData.sound, d); b[D.PLACE] = 9; await BANK.actions[1].run(api); eq(D.soundOf(api.data, 9), d);
});

test('Liven XFM: the controllers, each on its channel, with the steps of the unit', () => {
  const d = LIVE.init(), send = (key, v) => { const out = []; change(LIVE, par(LIVE, key), v, d, ctx, (m) => out.push(Array.from(m))); return out; };
  for (const [key, v, m] of [['t1.cutoff', 90, [0xb0, 38, 90]], ['t4.pan', 64, [0xb3, 61, 64]], ['t2.filter', 108, [0xb1, 37, 108]], ['t3.transpose', 120, [0xb2, 57, 120]], ['fx', 108, [0xb4, 20, 108]], ['mode', 42, [0xb4, 24, 42]], ['t1.mute', 127, [0xb0, 62, 127]], ['t1.engine', 93, [0xb0, 27, 93]]]) assert.deepEqual(send(key, v), [m], key);
  // the unit's own divisions of a controller value: every start of ours is the first value of its step
  const step = { engine: (v) => Math.floor(v / 31), voice: (v) => Math.floor(v / 31), filter: (v) => Math.floor(v / 12), lfo: (v) => Math.floor(v / 15), octave: (v) => (v * 6 * 0x965) >> 18, transpose: (v) => Math.floor(v / 5), range: (v) => Math.floor(v / 31) - 1, sweep: (v) => (v > 85 ? 2 : v > 42 ? 1 : 0), curve: (v) => Math.floor(v / 42), random: (v) => (v > 100 ? 5 : v > 75 ? 4 : v > 50 ? 3 : v > 25 ? 2 : v ? 1 : 0) };
  for (const [k, f] of Object.entries(step)) { const r = M.live.rows.find((x) => x.key === `t1.${k}`); r.options.forEach(([v], i) => { assert.equal(f(v), i, `${k} ${v}`); if (v) assert.equal(f(v - 1), i - 1, `${k} ${v - 1}`); }); }
  M.PATTERN_ROWS.find((x) => x.key === 'fx').options.forEach(([v], i) => assert.equal(Math.floor(v / 9), i)); assert.deepEqual(M.live.rows.filter((r) => r.key.startsWith('t1.')).map((r) => r.cc).sort((a, b) => a - b), Array.from({ length: 36 }, (_, i) => 27 + i));
  assert.equal(shown(d, par(LIVE, 't1.p2')).label, 'Sound'); assert.equal(shown(d, par(LIVE, 't1.p7')).hidden, true); send('t1.engine', 0); assert.equal(shown(d, par(LIVE, 't1.p7')).label, 'Pitch and envelope lock'); assert.equal(shown(d, par(LIVE, 't2.p2')).label, 'Parameter 2');
  const r = LIVE.receive([0xb1, 38, 33], d, ctx); assert.equal(M.live.value(r, 't2.cutoff'), 33); assert.equal(LIVE.receive([0xb7, 38, 33], d, ctx), null);
});

test('Liven XFM: the demo unit sends what its panel starts, and keeps what it is sent', async () => {
  const sim = def.simulate(), on = new Set(), g = { transport: { on: (_e, f) => { on.add(f); return () => on.delete(f); }, sim, _reply(m) { for (const f of on) f(m); } } }, api = { g, toast() {} };
  eq(await SOUND.fetch(api), demoSounds()[0]); assert.equal(D.bankName(await BANK.fetch(api)), 'DEMO'); assert.equal(D.patternName(await PATTERN.fetch(api)), 'DEMO'); assert.equal(on.size, 0);
  const d = demoSounds()[2]; for (const m of SOUND.toSyx(d)) sim.handle(m); eq(await SOUND.fetch(api), d); sim.handle([0xb0, 38, 50]); assert.equal(M.live.value(sim.state.live.data, 't1.cutoff'), 50);
  assert.equal(D.patternName(P.initPattern()), 'PAT'); await assert.rejects(SOUND.fetch({ g: {} }), /MIDI input/);
});

test('Liven XFM: the translator', () => {
  for (const s of demoSounds()) { const c = toCommon(s); eq(fromCommon(c).data, s); delete c.extra.xfm; const r = fromCommon(c); assert.ok(r.report.mapped.length && !r.report.mapped.some((x) => /every voice/.test(x))); assert.equal(r.data.length, D.SOUND); assert.equal(D.soundName(r.data), D.soundName(s)); assert.ok(P.ownDrawing(r.data).carriers.length); }
  const org = toCommon(demoSounds()[2]); delete org.extra.xfm; const r = fromCommon(org); assert.equal(P.algorithmOf(r.data), 11); assert.deepEqual([0, 1, 2, 3].map((i) => P.ratio(r.data, i)), [100, 200, 300, 400]);
});
