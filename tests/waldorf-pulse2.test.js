// Waldorf Pulse 2: messages, sound and settings, places, simulator, translators. The unit's own OS is run in
// tests/waldorf-pulse2-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { COUNT, kindOf, msg, sum7, decodeSound, readPlaces, _test } from '../js/devices/defs/waldorf-pulse2.js';
import { PARAMS, SETTINGS, SIZE, RANGES, clean, initSound, initSettings } from '../js/devices/defs/waldorf-pulse2-params.js';
import { fromPulse, osConversion, PULSE_MAP } from '../js/devices/defs/waldorf-pulse2-translate.js';
import pulse from '../js/devices/defs/waldorf-pulse.js';
import { writeParam, readParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { step as nextSeed } from './helpers/random.js';

const ctx = (o = {}) => ({ deviceId: 0x7f, channel: 0, data: {}, loaded: new Set(), ...o });
const withGlobal = (set) => { const g = initSettings(); for (const [i, v] of Object.entries(set)) g[i] = v; return ctx({ data: { global: g }, loaded: new Set(['global']) }); };
const [sound, global] = def.objects;
const par = (k) => PARAMS.find((p) => p.key === k);
const shown = (p, d) => formatParam({ ...p, ...(p.dynamic?.(d) || {}) }, readParam(d, p));
let seed = 5;
const rnd = (n) => { seed = nextSeed(seed); return (seed >> 8) % n; };
const random = (params = PARAMS, d = initSound()) => { for (const p of params) if (!p.readOnly) { const { min, max } = paramRange(p); writeParam(d, p, min + rnd(max - min + 1)); } return d; };

test('every byte has its parameter, every controller one, all laid out', () => {
  const bytes = new Set(PARAMS.map((p) => p.offset)); for (let i = 113; i < 127; i++) bytes.add(i);
  assert.equal(bytes.size, SIZE);
  const cc = PARAMS.filter((p) => p.cc !== null).map((p) => p.cc); assert.equal(new Set(cc).size, cc.length);
  const groups = new Set(sound.layout.map((l) => l.group));
  for (const p of PARAMS) assert.ok(p.hidden || groups.has(p.group), p.key);
  assert.deepEqual(SETTINGS.map((p) => p.offset).sort((a, b) => a - b), Array.from({ length: 32 }, (_, i) => i));
  for (const p of SETTINGS) assert.ok(p.hidden || global.layout.some((l) => l.group === p.group), p.key);
  assert.deepEqual([...clean(initSound())], [...initSound()]);
  RANGES.forEach(([lo, hi], i) => assert.ok(initSound()[i] >= lo && initSound()[i] <= hi, `byte ${i}`));
});

test('messages: sound, settings, checksum, what is never sent', () => {
  const d = random();
  const m = sound.slots.store(4, 98, ctx(), d);
  assert.equal(m.length, 137); assert.deepEqual(m.slice(0, 7), [0xf0, 0x3e, 0x16, 0x7f, 0x10, 3, 114]);
  assert.equal(m[135], sum7(m.slice(1, 135))); assert.deepEqual([...decodeSound(m)], [...d]);
  assert.equal(def.gapAfter(m), 120); assert.equal(def.gapAfter(msg.toEdit(d)), 0);
  m[135] = (m[135] + 5) % 127; assert.equal(kindOf(m), null, 'damaged');
  for (const f of [0x3a, 0x3b, 0x70, 0x71, 0x73, 0x77]) assert.ok(def.neverSend([0xf0, 0x3e, 0x16, 0x7f, f, 0, 0xf7]));
  assert.equal(def.neverSend(m), null);
  assert.match(def.describe(m), /damaged/); assert.match(def.describe(msg.ask(4)), /request: sound 5/); assert.match(def.describe(msg.toEdit(d)), /Edit buffer/);
  assert.ok(def.identity([0xf0, 0x7e, 0, 6, 2, 0x3e, 0x16, 0, 0, 0, 0x31, 0x30, 1, 0x1a, 0xf7]));
});

test('live edits and what the unit sends', () => {
  const d = initSound(); writeParam(d, par('p42'), 33);
  assert.deepEqual(sound.sendParam(par('p42'), 33, d, ctx()), [0xf0, 0x3e, 0x16, 0x7f, 0x20, 42, 33, 0xf7]);
  writeParam(d, par('glide3'), 1); writeParam(d, par('event3'), 3);
  assert.deepEqual(sound.sendParam(par('glide3'), 1, d, ctx()).slice(4, 7), [0x20, 92, 0x73]);
  assert.equal(sound.receive([0xb2, 50, 90], d, withGlobal({ 3: 3 }))[42], 90);
  assert.equal(sound.receive([0xb1, 50, 90], d, withGlobal({ 3: 3 })), null);
  assert.equal(sound.receive([0xb0, 38, 90], d, ctx())[6], 4, 'above the range: the highest value');
  assert.equal(sound.receive([0xf0, 0x3e, 0x16, 0, 0x20, 92, 0x12, 0xf7], d, ctx())[92], 0x12);
  assert.equal(global.receive([0xb0, 7, 12], initSettings(), ctx())[30], 12);
  assert.equal(global.receive([0xf0, 0x3e, 0x16, 0, 0x24, 10, 3, 0xf7], initSettings(), ctx())[10], 3);
  assert.deepEqual(sound.slots.recall(2, 5, withGlobal({ 3: 4 })), [[0xb3, 0, 0], [0xb3, 32, 2], [0xc3, 5]]);
  assert.deepEqual(sound.slots.recall(2, 5, withGlobal({ 3: 4, 14: 1 })), [[0xc3, 5]], 'P1 Legacy: CC 32 is no bank');
});

test('texts and the name', () => {
  const d = initSound();
  d[18] = 40; assert.equal(shown(par('p18'), d), '40'); d[19] = 6; assert.match(shown(par('p18'), d), /3\/2/);
  assert.equal(shown(par('p88'), d), '50%'); assert.equal(shown(par('p89'), d), '0%'); assert.equal(shown(par('p38'), d), '120 BPM');
  assert.equal(sound.name(d), 'INIT');
  const before = Uint8Array.from(d); sound.nameField.set(d, 'INIT 2');
  assert.deepEqual(sound.nameField.send(d, ctx(), before), [[0xf0, 0x3e, 0x16, 0x7f, 0x20, 118, 50, 0xf7]]);
  assert.ok(!sound.nameField.allow(0x61));
});

/** An api as the generic pages give one, on the demo unit. */
function demo() {
  const sim = def.simulate(); const hear = new Set();
  const transport = { on: (_t, f) => { hear.add(f); return () => hear.delete(f); } };
  const send = (out) => { for (const m of Array.isArray(out[0]) ? out : [out]) for (const r of sim.handle(m) || []) setTimeout(() => hear.forEach((f) => f(Uint8Array.from(r))), 1); };
  return { sim, hear, api: { ctx: ctx(), g: { transport }, send } };
}

test('places: read, empty ones, the names of a bank, stores', async () => {
  const { sim, api, hear } = demo();
  assert.deepEqual([...await sound.slots.fetch(api, 0, 3)], [...sim.state.mem[3]]); assert.deepEqual([...sim.state.edit], [...sim.state.mem[3]]);
  assert.equal(sound.name(await sound.slots.fetch(api, 2, 3)), 'INIT');
  const names = []; await sound.slots.scanBank(api, 0, (i, n) => { names[i] = n; });
  assert.equal(names.length, 100); assert.equal(names[0], 'SAW BASS'); assert.equal(names[99], '(empty)');
  const last = []; await sound.slots.scanBank(api, 4, (i, n) => { last[i] = n; }); assert.equal(last.length, 99);
  const d = random(); api.send(sound.slots.store(4, 98, ctx(), d));
  assert.deepEqual([...(await readPlaces(api, [497, 498])).get(498)], [...d]); assert.equal(hear.size, 0);
  await assert.rejects(readPlaces({ g: {} }, [1]), /input/);
});

test('simulator: every value, settings, and a complete dump sent back', () => {
  const sim = def.simulate(); const d = initSound(); sim.handle(msg.toEdit(d));
  for (const p of PARAMS.filter((x) => !x.readOnly)) { const { min, max } = paramRange(p); for (const v of [max, min, (min + max) >> 1]) if (writeParam(d, p, v)) sim.handle(sound.sendParam(p, v, d, ctx())); }
  assert.deepEqual([...sim.state.edit], [...d]);
  const g = random(SETTINGS, initSettings()); sim.handle(msg.settings(g)); assert.deepEqual([...sim.state.global], [...g]);
  const c = ctx({ deviceId: g[4] }); assert.equal(sim.handle(msg.askSettings(c)).length, 1); assert.deepEqual(sim.handle(msg.askSettings(ctx({ deviceId: (g[4] + 1) % 127 }))), []);
  const all = [];
  for (const s of def.fullDump) {
    const step = s.request ? { ...def.requests.find((r) => r.label === s.request), ...s } : s;
    const out = step.bytes(ctx()); let done = false;
    for (const m of Array.isArray(out[0]) ? out : [out]) for (const r of sim.handle(m)) { if (step.end?.(r)) done = true; else { assert.ok(step.accept(r)); all.push(Uint8Array.from(r)); } }
    assert.ok(done || !step.end, step.label);
  }
  assert.equal(all.length, 73);
  assert.equal(def.fullDump.filter((s) => s.accept && s.entry).flatMap((s) => s.bytes(ctx())).filter((m) => m[4] === 0).length, COUNT);
  assert.equal(new Set(def.fullDump.map((s) => s.entry)).size, 6);
  const items = def.libraryItems(all); assert.equal(items.filter((i) => i.object === 'sound').length, 72); assert.equal(items[0].name, 'SAW BASS'); assert.equal(items[1].label, 'Sound 2');
  assert.match(def.sendQuestion(all).text, /72 sounds/);
  const two = def.simulate(); two.state.mem.fill(null); for (const i of items) i.msgs.forEach((m) => two.handle(m));
  assert.deepEqual(two.state.mem.map((x) => x && [...x]), sim.state.mem.map((x) => x && [...x]));
});

test('translator: the same sound comes back; without `extra` the shared values do', () => {
  for (let i = 0; i < 200; i++) {
    const d = random(); const c = JSON.parse(JSON.stringify(sound.toCommon(d)));
    assert.deepEqual([...sound.fromCommon(c, sound.init()).data], [...d]);
    delete c.extra; const o = sound.fromCommon(c, sound.init()).data;
    assert.deepEqual([...clean(o)], [...o]);
    for (const b of [42, 43, 45, 24, 25, 26, 27, 30, 31, 32, 33, 52, 18, 20, 21, 85, 86]) assert.equal(o[b], d[b], `byte ${b}`);
    for (const [lvl, semi] of [[5, 2], [11, 8], [17, 14]]) if (d[5] && d[11] && d[17]) { assert.equal(o[lvl], d[lvl]); assert.ok(Math.abs(o[semi] - d[semi]) <= 1); }
  }
  const r = sound.fromCommon({ model: 1, name: 'My Lead', osc: [{ wave: 'supersaw', control1: 0.5 }, { wave: 'square' }], filter: { type: 'hpf', slope: 24, cutoff: 0.4 }, effects: { reverb: { type: 'reverb', level: 0.5 } } }, sound.init());
  assert.equal(r.data[0], 4); assert.equal(r.data[45], 3); assert.equal(sound.name(r.data), 'MY LEAD'); assert.ok(r.report.dropped.some((x) => /reverb/.test(x)));
});

test('a program of the first Pulse, by the library and from its own file', () => {
  const p = pulse.objects[0]; const old = p.init(); old[0] = 70; old[55] = 77; old[52] = 16; old[50] = 1; old[18] = 5; old[2] = 3; old[65] = 9;
  const via = sound.fromCommon({ ...p.toCommon(old), name: 'Old one' }, sound.init());
  assert.equal(via.data[2], 70); assert.equal(via.data[42], 77); assert.equal(sound.name(via.data), 'OLD ONE');
  assert.equal(via.data[0], 2); assert.equal(via.data[19], 6); assert.deepEqual([via.data[12], via.data[17]], [old[15] ? via.data[12] : 3, old[15] || 9]);
  assert.deepEqual([...via.data.slice(90, 98)], [0x32, 0x30, 0x32, 0x32, 0x32, 0x30, 0x32, 0x32]); assert.equal(via.data[39], 12);
  assert.deepEqual([...sound.fromSyx([Uint8Array.from(p.toSyx(old, ctx()))]).slice(0, 113)], [...via.data.slice(0, 113)]);
  old[52] = 30; assert.deepEqual([fromPulse(old).data[39], fromPulse(old).data[88]], [12, 72]);
  assert.equal(new Set(PULSE_MAP.map(([a]) => a)).size, 63); assert.equal(osConversion(old).length, SIZE);
  for (let i = 0; i < 100; i++) { const d = random(p.params.filter((x) => x.key !== 'number'), p.init()); const o = fromPulse(d).data; assert.deepEqual([...clean(o)], [...o]); }
});
