// Zoom 9120: messages, every setting by NRPN with its exact value, the Bulk Load page, stores with a copy, translator.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { M, kind, EFFECTS, plain } from '../js/devices/defs/zoom-9120.js';
import { writeParam, readParam } from '../js/core/model/memmap.js';

const [program, system] = def.objects, ctx = { channel: 4 }, { whole } = def._test, byKey = (o, k) => o.params.find((p) => p.key === k);
let seed = 3;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const random = (k = rnd(EFFECTS.length)) => { const d = plain(k); EFFECTS[k][3].forEach(([, steps], i) => { d[2 + i] = rnd(steps); }); if (k === 3) d[2] = 2 + rnd(2); return d; };
const same = (a, b) => assert.deepEqual(Array.from(a), Array.from(b));

test('the list of effects: 20 algorithms in 10 categories, with the steps of the manual', () => {
  assert.deepEqual(Array.from({ length: 10 }, (_, c) => EFFECTS.filter((e) => e[0] === c).length), [2, 2, 2, 3, 3, 1, 1, 2, 2, 2]);
  assert.deepEqual(EFFECTS.map((e) => e[3].map((p) => p[1]).reduce((a, x) => a + x, 0)), [427, 716, 475, 624, 465, 440, 112, 203, 305, 41, 55, 123, 266, 392, 611, 611, 526, 526, 526, 547]);
  for (const [, , name, list] of EFFECTS) for (const [label, steps, x] of list) { if (x.options) assert.equal(x.options.length, steps, `${name} ${label}`); else if (x.format) for (let v = 0; v < steps; v++) assert.equal(x.parse(x.format(v)), v, `${name} ${label} ${v}`); }
});

test('messages', () => {
  const hex = (m) => Array.from(m, (x) => x.toString(16).padStart(2, '0')).join(' ');
  assert.equal(hex(M.open()), 'f0 52 7f 05 17 f7'); assert.equal(hex(M.store(98)), 'f0 52 7f 05 12 63 f7'); assert.equal(M.now(plain(0)).length, 17); assert.equal(kind(M.now(plain(0)).slice(1)), null);
  assert.equal(kind([0xf0, 0x52, 0, 3, 0x11, 0xf7]), null); assert.ok(def.skipOnSend([0xf0, 0x52, 0, 5, 0x44, 0xf7])); assert.equal(program.params.length, 10); assert.equal(system.params.length, 153);
});

const open = () => {
  const unit = def.simulate(), put = [], api = { ctx, data: null, g: { entry: { id: 'zoom-9120' }, host: { library: { put: async (x) => put.push(x) } }, emit() {}, client: { send: async (m) => unit.handle(m) } }, toast() {}, confirm: async () => true,
    request: async (b, ok, get) => { const r = unit.handle(b).find(ok); if (!r) throw new Error('none'); return get(r); } };
  return { unit, api, put };
};
test('live: a whole program and each setting, exact, for all effects', () => {
  const { unit } = open();
  for (let k = 0; k < EFFECTS.length; k++) for (let t = 0; t < 6; t++) {
    const d = random(k); for (const m of whole(d, ctx)) unit.handle(m); same(unit.state.edit, d);
    for (let n = 0; n < EFFECTS[k][3].length; n++) { const p = byKey(program, `p${n}`); writeParam(d, p, rnd(EFFECTS[k][3][n][1])); for (const m of p.send(0, ctx, d)) { assert.equal(m[0], 0xb4); unit.handle(m); } assert.equal(readParam(unit.state.edit, p), readParam(d, p)); }
    same(unit.state.edit, d);
  }
  assert.equal(unit.state.page, false);
  const e = byKey(program, 'effect'), d = plain(0); writeParam(d, e, 3); same(d, plain(3)); assert.equal(byKey(program, 'p5').dynamic(plain(0)).hidden, true);
});

test('stored programs: the page is opened first; a copy, read back, put back', async () => {
  const { unit, api, put } = open(), d = random(3); assert.deepEqual(unit.handle(M.askNow()), []);
  same(await program.fetch(api), unit.state.edit); const names = []; await program.slots.scanBank(api, 0, (i, n) => names.push(n)); assert.equal(names.length, 99); assert.equal(names[0], 'Hall 1');
  const all = Uint8Array.from(unit.state.all), out = program.slots.store(0, 40, ctx, d); assert.equal(await def.beforeWrite(api, out), true); assert.equal(put.length, 1);
  for (const m of out) unit.handle(m); assert.equal(await program.slots.stored(api, 0, 40, d), true); same(unit.state.all.slice(0, 440), all.slice(0, 440)); same(unit.state.all.slice(451), all.slice(451));
  await program.actions.find((x) => x.label === 'Put back').run(api); same(unit.state.all, all);
  assert.equal(await def.beforeWrite(api, [M.all(all)]), true); assert.equal(def.libraryItems([M.all(all)]).length, 99);
  same(await system.fetch(api), unit.state.system); const s = Uint8Array.from(unit.state.system); writeParam(s, byKey(system, 'm7'), 62); for (const m of byKey(system, 'm7').send(0, ctx, s)) unit.handle(m); same(unit.state.system, s);
  await system.fetch(api); assert.deepEqual(program.slots.recall(0, 61, ctx), [[0xc4, 7]]); assert.deepEqual(program.slots.recall(0, 7, ctx), []);
});

test('translator: exact on the same unit, close from others', () => {
  for (let i = 0; i < 40; i++) { const d = random(); same(program.fromCommon(JSON.parse(JSON.stringify(program.toCommon(d))), plain(0)).data, d); }
  const f = (effects) => program.name(program.fromCommon({ kind: 'effect', effects }, plain(0)).data);
  assert.deepEqual([f({ reverb: { type: 'Plate', level: 0.5 } }), f({ delay: { type: 'Ping Pong', time: 0.1 } }), f({ modulation: { type: 'Flanger' } }), f({ modulation: { type: 'Chorus' }, reverb: { level: 0.3 } }), f({ modulation: { type: 'Pitch' } })], ['Plate 1', 'Mono Delay', 'Sweep Flanger', 'Chorus > Reverb', 'Stereo Pitch']);
});
