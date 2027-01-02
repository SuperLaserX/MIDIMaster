// The E-X50 editor: tone lists, settings, messages, translators, demo unit. What the unit's own OS does with the messages is in roland-ex50-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { simulate } from '../js/devices/defs/roland-ex50.js';
import * as D from '../js/devices/defs/roland-ex50-data.js';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import { mixed, mixedDrums, mixedMic } from './helpers/roland-ex50.js';

const [setup, drums, mic] = def.objects, P = (k) => D.byKey.get(k), get = (d, k) => readParam(d, P(k)), put = (d, k, v) => writeParam(d, P(k), v), view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p), shown = (k, d) => formatParam(view(P(k), d), get(d, k), d);

test('the lists: 719 tones and kits of the unit, 69 more; each is found again by its bank and program', () => {
  assert.equal(D.FLAT.length, 788); const seen = new Set(D.FLAT.map((t) => [t[1], t[5] ? 0 : t[2], t[3], t[5]].join())); assert.equal(seen.size, 784); // the unit lists four tones twice, in two groups
  D.FLAT.forEach((t, i) => { const d = D.init(); D.putTone(d, 4, i); const o = D.FLAT[D.toneOf(d, 4)]; assert.deepEqual(o.slice(1, 4), t.slice(1, 4), t[4]); assert.equal(o[5], t[5]); });
  assert.deepEqual([D.toneName(D.init(), 0), D.toneName(D.init(), 9)], ['Acoustic Piano', 'GS Drum Kit 1']); const d = D.init(); d.set([99, 3, 4, 0], D.at(2)); assert.equal(D.toneName(d, 2), 'Tone 99/3/5'); assert.equal(shown('p3tone', d), 'Tone 99/3/5');
});

test('every setting has a text or a range for its value, and its own value written again changes nothing', () => {
  assert.equal(D.byKey.size, D.PARAMS.length); const names = new Set(D.SECTIONS.map((s) => s.key));
  for (const d of [D.init(), mixed(1), mixed(2)]) for (const p0 of D.PARAMS) { const p = view(p0, d), v = readParam(d, p); assert.ok(names.has(p.section)); if (p.options) assert.ok(p.options.some(([x]) => x === v), `${p.key} = ${v}`); else { const { min, max } = paramRange(p); assert.ok(v >= min && v <= max, `${p.key} = ${v}`); } const e = Uint8Array.from(d); writeParam(e, p, v); assert.deepEqual(e, d, p.key); }
  const d = D.init(); assert.deepEqual([shown('tune', d), shown('time', d), shown('reverb', d), shown('chorus', d), shown('p1bndpit', d), shown('p1fine', d)], ['0.0 cents', `${formatParam(view(P('time'), d), 0, d)}`, 'Std. Hall', 'Delay 2', '+2', '0 cents']); assert.match(shown('time', d), /^\d+ ms \(type\)$/);
});

test('messages: only what the unit takes, one GS address each, bytes in range; the demo unit has the pages after', () => {
  const d = mixed(7), e = mixedDrums(7), sim = simulate(), msgs = [...setup.sendAll.build(d, {}), ...drums.sendAll.build(e, {})]; for (const m of msgs) { assert.ok([0xb0, 0xc0, 0xf0].includes(m[0] & 0xf0)); assert.ok(m.every((x, i) => !i || (m[0] === 0xf0 && i === m.length - 1) || (Number.isInteger(x) && x >= 0 && x < 128)), m.join(' ')); assert.ok(m[0] !== 0xf0 || D.isGs(m) || D.isFx(m)); assert.ok(def.describe(m), m.join(' ')); sim.handle(Uint8Array.from(m)); }
  assert.deepEqual(sim.state.setup, d); assert.deepEqual(sim.state.drums, e); assert.deepEqual([setup.sendAll.memory, drums.sendAll.memory], [false, false]);
  assert.deepEqual(P('p1vol').send(90, {}, d), [[0xb0, 7, d[D.at(0) + 4]]]); assert.deepEqual(P('p10vdepth').send(3, {}, d), [D.gs(0x10, 0x1a, 67)]); assert.deepEqual(P('p11vdepth').send(3, {}, d), [D.gs(0x1a, 0x1a, 67)]); assert.deepEqual(D.gs(0, 0x7f, 0), [0xf0, 0x41, 0x10, 0x42, 0x12, 0x40, 0, 0x7f, 0, 0x41, 0xf7]);
  const free = P('p1cc1n').options.map(([v]) => v); for (const c of [0, 5, 7, 10, 32, 65, 74, 91, 93]) assert.ok(!free.includes(c), `CC ${c} keeps its function`);
});

test('effects: levels, equalizer and microphone; a type is followed by its level, which the unit would set to 0', () => {
  const d = D.init(), last = (k, v, e = d) => { put(e, k, v); return P(k).send(v, {}, e); }, head = [0xf0, 0, 0x20, 0x2b, 0, 5];
  assert.deepEqual([shown('rlev', d), shown('clev', d), shown('eq', d), shown('pre', d)], ['112', '0', 'Piano', 'Type']);
  assert.deepEqual(last('reverb', 33), [[...head, 0, 0, 0, 0, 33, 0xf7], [...head, 1, 0, 0, 1, 0, 112, 0xf7]]); assert.deepEqual(last('pre', 20).at(-1), [...head, 1, 0, 0, 5, 0, 20, 0xf7]); assert.deepEqual(last('clev', 64), [[...head, 1, 1, 0, 1, 0, 64, 0xf7]]); assert.equal(last('eq', 2).length, 19);
  assert.equal(new Set(mic.params.map((p) => p.key)).size, mic.params.length); const time = mic.params.find((p) => p.key === 'mdlytime'); assert.deepEqual([time.format(5), time.parse('1.1 s'), time.parse('640'), time.parse('x')], ['1000 ms', 5, 3, null]);
  for (const seed of [1, 2, 3]) { const m = mixedMic(seed), sim = simulate(); for (const p of mic.params) { const v = readParam(m, p); if (p.options) assert.ok(p.options.some(([x]) => x === v)); } for (const b of mic.sendAll.build(m, {})) { assert.ok(b.slice(1, -1).every((x) => x >= 0 && x < 128)); sim.handle(Uint8Array.from(b)); } assert.deepEqual(sim.state.mic, m); assert.deepEqual(sim.state.setup, D.init()); }
  const old = D.init(); old[8] = 0; old[15] = 0; assert.equal(D.updated(old)[8], 112); old[8] = 30; assert.equal(D.updated(old)[8], 30); const now = D.init(); now[8] = 0; assert.equal(D.updated(now)[8], 0);
});

test('GS reset: the pages and the unit have the same values after it; a new kit and a reset set the drum page back', async () => {
  const sim = simulate(); for (const m of [...D.allMessages(mixed(3)), ...D.drumMessages(mixedDrums(3))]) sim.handle(Uint8Array.from(m)); const set = {}; const api = { confirm: async () => true, send: (l) => l.forEach((m) => sim.handle(Uint8Array.from(m))), g: { setObjectData: (k, d) => { set[k] = d; } } };
  assert.equal(await setup.actions[0].run(api), true); assert.deepEqual(sim.state.setup, set.setup); assert.deepEqual(sim.state.drums, set.drums); assert.equal(await setup.actions[0].run({ ...api, confirm: async () => false }), false);
  let on; const g = { transport: { on: (_t, f) => { on = f; } }, objectData: { setup: D.init() }, setObjectData: (k, d) => { set[k] = d; } }; def.status(g); set.drums = null; on({ dir: 'in', data: [0xc9, 3] }); on({ dir: 'out', data: [0xc8, 3] }); assert.equal(set.drums, null); on({ dir: 'out', data: [0xc9, 3] }); assert.deepEqual(set.drums, D.initDrums()); set.drums = null; on({ dir: 'out', data: D.RESET }); assert.ok(set.drums);
});

test('translators: exact in the family; a sound goes to part 1, drums to part 10', () => {
  const d = mixed(5), c = setup.toCommon(d); assert.deepEqual(setup.fromCommon(c, D.init()).data, d); assert.equal(c.parts.length, 16);
  const one = setup.fromCommon({ kind: 'patch', name: 'Lead', osc: [{ wave: 'saw' }], amp: { level: 0.5 } }, D.init()); assert.equal(D.toneName(one.data, 0), 'Lead 2 (sawtooth) 1'); assert.equal(get(one.data, 'p1vol'), 64); assert.ok(one.report.approximated.length);
  const two = setup.fromCommon({ kind: 'performance', name: 'Two', parts: [{ on: true, name: 'Power Kit', rhythm: true }, { on: true, name: 'Acoustic Piano', pan: -0.5, transpose: 12 }] }, D.init()); assert.equal(two.data[D.at(9) + 3], 1); assert.equal(D.toneName(two.data, 0), 'Acoustic Piano'); assert.equal(get(two.data, 'p1coarse'), 12); assert.ok(get(two.data, 'p1pan') < 64);
  const e = mixedDrums(4); assert.deepEqual(drums.fromCommon(drums.toCommon(e), D.initDrums()).data, e); const k = drums.fromCommon({ kind: 'rhythm', notes: [{ note: 36, coarse: -2, level: 0.5, pan: 0.3 }, { note: 100, level: 1 }] }, D.initDrums()); assert.deepEqual([...k.data.slice(75, 80)], [62, 64, 64, 64, 64]); assert.equal(k.report.dropped.length, 2);
});
