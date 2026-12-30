// Waldorf Rocket: controllers, settings, reading the panel, simulator and translator. The unit's own OS is run in
// tests/waldorf-rocket-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { PARAMS, MAPS, SENT, SIZE, initSound, allControls, reader, saws, chord, msg, _test } from '../js/devices/defs/waldorf-rocket.js';
import { writeParam, readParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { step } from './helpers/random.js';

const ctx = (g) => ({ channel: 0, data: g ? { global: Uint8Array.from(g) } : {}, loaded: new Set(g ? ['global'] : []) });
const sound = def.objects[0], global = def.objects[1];
let seed = 7;
const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
const random = () => { const d = initSound(); for (const p of PARAMS) { const { min, max } = paramRange(p); writeParam(d, p, min + rnd(max - min + 1)); } return d; };
const text = (key, d, c = ctx()) => { const p = PARAMS.find((x) => x.key === key); return formatParam({ ...p, ...p.dynamic?.(d, c) }, d[p.offset]); };

test('one parameter and one controller a value, all laid out', () => {
  assert.deepEqual(PARAMS.map((p) => p.offset), Array.from({ length: SIZE }, (_, i) => i));
  assert.deepEqual([...SENT].sort((a, b) => a - b), PARAMS.map((p) => p.offset));
  assert.equal(new Set(MAPS[0]).size, SIZE);
  for (const p of PARAMS) assert.ok(sound.layout.some((l) => l.group === p.group), p.key);
});

test('edits go out on the receive channel with the unit\'s own numbers', () => {
  const d = initSound(); const p = PARAMS[3];
  assert.deepEqual(sound.sendParam(p, 127, d, ctx([4, 5, 0])), [0xb4, 74, 127]);
  assert.deepEqual(sound.sendParam(p, 127, d, ctx([4, 5, 1])), [0xb4, 69, 127]);
  assert.equal(sound.sendParam(PARAMS[20], 64, d, ctx([0, 0, 1])), null, 'Detune has no number of its own');
  assert.equal(allControls(d, ctx([0, 0, 1])).length, 20); assert.equal(allControls(d, ctx()).length, 21);
  assert.equal(sound.receive([0xb5, 74, 9], d, ctx([4, 5, 0]))[3], 9);
  assert.equal(sound.receive([0xb4, 74, 9], d, ctx([4, 5, 0])), null);
  assert.equal(sound.receive([0xb0, 31, 3], d, ctx()), null, 'above the range');
  assert.deepEqual(global.sendParam(global.params[2], 1), [0xf0, 0x3e, 0x17, 0x7f, 0x24, 2, 1, 0xf7]);
  for (const f of [0x70, 0x75, 0x77]) assert.ok(def.neverSend([0xf0, 0x3e, 0x17, 0x7f, f, 0, 0x35, 0xf7]));
  assert.equal(def.neverSend(msg.request()), null);
});

test('a jump to fewer saws is followed by values beside it until they have gone', () => {
  const { playing } = _test; const d = initSound();
  const send = (n, o, p = PARAMS[0], c = ctx()) => { playing.n = n; playing.until = 0; const x = Uint8Array.from(d); for (const [i, v] of Object.entries(o)) x[i] = v; return sound.sendParam(p, x[p.offset], x, c); };
  assert.deepEqual(send(1, { 0: 90 }), [0xb0, 70, 90]); assert.deepEqual(send(5, { 0: 90 }), [0xb0, 70, 90], 'one goes by itself');
  const m = send(8, { 0: 64 });
  assert.deepEqual(m.filter((x) => x[1] === 70).map((x) => x[2]), [64, 65, 64, 65, 64, 65, 64]); assert.equal(m.filter((x) => def.gapAfter(x) >= 105).length, 6);
  assert.deepEqual(send(5, { 2: 1, 1: 64 }, PARAMS[2]).filter((x) => x[1] !== 11), [[0xb0, 31, 1], [0xb0, 79, 63], [0xb0, 79, 64]]);
  assert.ok(playing.until > 0 && playing.n === 2);
  sound.sendParam(PARAMS[0], 0, d, ctx()); // at once: the count still running is remembered
  assert.ok(sound.sendAll.build(d, ctx()).length >= 21); assert.deepEqual(sound.sendAll.build(d, ctx()).filter((x) => x[1] === 70).at(-1), [0xb0, 70, 64]);
});

test('the answer is put together with both number sets, with a knob turned meanwhile', () => {
  for (const map of [0, 1]) {
    const d = random(); const take = reader(); let r = null;
    take([0xb2, MAPS[map][0], 5]); // Wave turned just before the answer
    for (const [n, i] of SENT.entries()) {
      assert.equal(r, null);
      if (n === 8) { d[3] = 77; take([0xb2, MAPS[map][3], 77]); take([0xb6, MAPS[map][3], 1]); take([0xb2, 1, 9]); } // Cutoff turned after it was sent; another channel; the wheel
      r = take([0xb2, MAPS[map][i], d[i]]);
    }
    assert.ok(r && r.map === map && r.tx === 2);
    d[0] = r.data[0]; assert.deepEqual([...r.data], [...d]);
  }
  const take = reader(); let r = null; const d = random(); d[18] = 0;
  for (const i of SENT) r = take([0xb0, MAPS[0][i], d[i]]);
  assert.equal(r.data[18], 91, 'the vibrato speed the unit starts with');
  assert.deepEqual([..._test.learned(ctx([3, 2, 0]), { tx: 2, map: 0 })], [3, 2, 0]);
  assert.deepEqual([..._test.learned(ctx([3, 2, 0]), { tx: 6, map: 1 })], [6, 6, 1]);
});

test('simulator: read, edit, settings', async () => {
  const sim = def.simulate(); const subs = new Set(); const data = {}; const loaded = new Set();
  const g = { transport: { on: (_t, f) => { subs.add(f); return () => subs.delete(f); } }, setObjectData: (k, v) => { data[k] = v; loaded.add(k); } };
  const api = { g, ctx: { channel: 0, data, loaded }, send: (m) => { for (const x of sim.handle(m) || []) for (const f of [...subs]) f(x); } };
  for (const s of global.sendAll.build(Uint8Array.of(9, 11, 1))) sim.handle(s);
  await sound.fetch(api);
  assert.deepEqual([...data.global], [11, 11, 1]); assert.equal(subs.size, 0);
  data.global = Uint8Array.of(9, 11, 1);
  const d = random(); for (const m of allControls(d, api.ctx)) sim.handle(m);
  const back = await sound.fetch(api); assert.deepEqual([...back].slice(0, 20), [...d].slice(0, 20));
  assert.deepEqual([...data.global], [9, 11, 1]);
});

test('texts', () => {
  const d = initSound();
  const t = (o, key) => { const x = Uint8Array.from(d); for (const [i, v] of Object.entries(o)) x[i] = v; return text(key, x); };
  assert.equal(t({ 0: 64 }, 'wave'), '1 saw'); assert.equal(t({ 0: 127 }, 'wave'), '8 saws'); assert.match(t({ 0: 20 }, 'wave'), /^Sync 3.7 s/);
  assert.equal(t({ 0: 64, 2: 1 }, 'wave'), 'Width 50%'); assert.equal(t({ 0: 100, 1: 70 }, 'tune'), '0 3 7 12'); assert.equal(t({ 0: 90, 1: 70 }, 'tune'), '0 4 7 12');
  assert.equal(t({ 2: 1, 1: 90 }, 'tune'), '+12 st'); assert.equal(t({ 2: 1, 1: 64 }, 'tune'), 'Detune 100 ct'); assert.equal(t({ 0: 127, 1: 127 }, 'tune'), 'Unison');
  assert.equal(t({ 17: 64 }, 'tempo'), '120 BPM (1/16)'); assert.equal(t({ 17: 0 }, 'tempo'), '24 BPM (1/4)'); assert.equal(t({ 17: 127 }, 'tempo'), '585 BPM (1/32T)');
  assert.equal(t({ 15: 62 }, 'range'), '4 octaves'); assert.equal(t({ 15: 63 }, 'range'), 'Pattern 1'); assert.equal(t({ 15: 127 }, 'range'), 'Pattern 8');
  assert.match(t({ 7: 64 }, 'speed'), /^1\.1 Hz \(1\/2T\)/); assert.equal(t({ 7: 0 }, 'speed'), 'Random'); assert.match(t({ 7: 127 }, 'speed'), /^50\.0 Hz \(1\/32\)/);
  assert.equal(t({ 8: 64, 10: 2 }, 'depth'), '±1 st'); assert.equal(t({ 8: 127, 10: 2, 9: 2 }, 'depth'), '+32 st'); assert.equal(t({ 11: 127 }, 'decay'), '15 s');
  assert.equal(PARAMS[7].dynamic(Uint8Array.from({ length: 21 }, () => 0)).hidden, true);
  for (const p of PARAMS) for (let i = 0; i < 40; i++) { const x = random(); const s = text(p.key, x); assert.ok(s && !/undefined|NaN|Infinity/.test(s), `${p.key}: ${s}`); }
});

test('translator: the same sound comes back; without the bytes the sound stays close', () => {
  for (let i = 0; i < 300; i++) {
    const d = random();
    const c = JSON.parse(JSON.stringify(sound.toCommon(d)));
    assert.deepEqual([...sound.fromCommon(c, sound.init()).data], [...d]);
    delete c.extra;
    const o = sound.fromCommon(c, sound.init()).data;
    for (const p of PARAMS) { const { min, max } = paramRange(p); const v = readParam(o, p); assert.ok(v >= min && v <= max, `${p.key} ${v}`); }
    assert.deepEqual([o[2], o[3], o[4], o[5], o[6], o[7], o[9], o[14]], [d[2], d[3], d[4], d[5], d[6], d[7], d[9], d[14]]);
    const pitch = (x) => x[19] * 100 + x[20] * 1.5625;
    if (d[19] > 2 && d[19] < 125) assert.ok(Math.abs(pitch(o) - pitch(d)) < 2.5, `pitch ${pitch(d)} -> ${pitch(o)}`);
    if (d[1] > 64 && (d[2] || saws(d[0]) > 1)) { const set = (x) => [...new Set(chord(x[2] ? 2 : saws(x[0]), x[1]))].sort((a, b) => a - b); assert.deepEqual(set(o), set(d)); }
    if (d[10] && d[8]) assert.deepEqual([o[8], o[10]], [d[8], d[10]]);
  }
  const r = sound.fromCommon({ model: 1, voice: { mode: 'poly' }, osc: [{ wave: 'square', coarse: -12 }, { wave: 'square', coarse: 0 }, { wave: 'noise' }], amp: { env: { attack: 0.5, decay: 0.3, sustain: 0, release: 0 } } }, sound.init());
  assert.deepEqual([r.data[2], r.data[19], chord(2, r.data[1])[1], r.data[12], r.data[13], r.data[11]], [1, 52, 12, 0, 0, 38]);
  assert.ok(r.report.dropped.some((x) => /Noise/.test(x)) && r.report.dropped.some((x) => /Attack/.test(x)));
});
