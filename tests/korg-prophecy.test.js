// Korg Prophecy: the editor against its demo unit. The unit's own program: korg-prophecy-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/korg-prophecy.js';
import trinity from '../js/devices/defs/korg-trinity.js';
import * as C from '../js/devices/defs/korg-prophecy-codec.js';
import * as P from '../js/devices/defs/korg-prophecy-params.js';
import { SOLO, MOSS } from '../js/devices/defs/korg-trinity-voice.js';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const { M, FN } = C;
const list = (o) => (!o ? [] : Array.isArray(o[0]) || o[0] instanceof Uint8Array ? o : [o]);
const same = (a, b, what) => { const d = Array.from(b).flatMap((v, i) => (a[i] === v ? [] : [`${i}: ${a[i]} not ${v}`])); assert.ok(a.length === b.length && !d.length, `${what} ${a.length}/${b.length} ${d.slice(0, 10).join(', ')}`); };
const random = rng(7);
const pick = (p, d, ctx) => { const v = { ...p, ...p.dynamic?.(d, ctx) }; if (v.hidden || v.readOnly) return null; if (v.options) return v.options[Math.floor(random() * v.options.length)][0]; const { min, max } = paramRange(v); return min + Math.floor(random() * (max - min + 1)); };
const by = (o, key) => o.params.find((p) => p.key === key);
const text = (p, v) => p.options?.find((x) => x[0] === v)?.[1] ?? p.format?.(v) ?? String(v);

function demo() {
  const sim = def.simulate(), sent = [];
  Object.assign(def._unit, { api: null, ready: null, global: null, at: [0, 0], pattern: P.USER, put: null, sentAt: 0, lsb: null, msb: null });
  const one = (raw) => { sent.push(Uint8Array.from(raw)); return (sim.handle(Uint8Array.from(raw)) || []).map((r) => Uint8Array.from(r)); };
  const g = {
    objectData: {}, loadedKeys: new Set(), deviceId: 0, transport: { output: { name: 'demo' } }, setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); },
    client: { request: async (q, o) => { for (const raw of one(q)) if (o.match(null, raw)) return { raw }; throw new Error('no answer'); } },
  };
  const ctx = { get deviceId() { return g.deviceId; }, names: {}, data: g.objectData };
  const api = { g, ctx, send: (o) => list(o).forEach(one), setData() {}, toast() {}, confirm: async () => true };
  const obj = Object.fromEntries(def.objects.map((o) => [o.key, o]));
  return { sim, st: sim.state, g, ctx, api, obj, sent, load: async (k) => { g.setObjectData(k, await obj[k].fetch(api)); return g.objectData[k]; } };
}

test('every change reaches the demo unit as the page shows it', async () => {
  const { obj, api, ctx, st, g, load } = demo();
  for (const k of ['global', 'program', 'pattern']) await load(k);
  assert.equal(st.global[178] & 1, 1, 'the unit tells its panel changes');
  const unit = { global: () => st.global, program: () => st.edit, pattern: () => st.patterns[def._unit.pattern] };
  for (let r = 0; r < 24; r++) for (const k of ['program', 'global', 'pattern']) {
    if (k === 'program') { const p = by(obj.program, P.SET_KEY), d = g.objectData.program; if (writeShown(d, p, r % 12, ctx)) api.send(obj.program.sendParam(p, r % 12, d, ctx)); } else if (r > 1) continue;
    for (const p of obj[k].params) {
      const d = g.objectData[k], v = pick(p, d, ctx);
      if (v === null || ['channel', P.SET_KEY].includes(p.key) || !writeShown(d, p, v, ctx)) continue;
      def._unit.sentAt = 0;
      api.send(obj[k].sendParam(p, readParam(d, p), d, ctx));
      same(unit[k](), d, `${k} ${p.key} = ${v}`);
    }
  }
});

test('stores change one place; Memory Protect is switched off for them; a lost store is seen', async () => {
  const { obj, api, ctx, st } = demo();
  await obj.global.fetch(api);
  for (const [k, b, i, d] of [['program', 1, 63, P.initProgram('NEW')], ['pattern', 0, 9, P.initPattern(9)]]) {
    st.global[163] = 3; await obj.global.fetch(api);
    const s = obj[k].slots, near = await s.fetch(api, b, i - 1);
    api.send(s.store(b, i, ctx, d));
    assert.ok(await s.stored(api, b, i, d), k);
    same(await s.fetch(api, b, i - 1), near, `${k} before`); same(await s.fetch(api, b, i), d, k);
  }
  st.global[163] = 1; def._unit.global[163] = 0;
  const d = P.initProgram('LOST'); api.send(obj.program.slots.store(0, 3, ctx, d));
  assert.equal(await obj.program.slots.stored(api, 0, 3, d), false);
});

test('opening a program selects it by the unit\'s own maps, and puts it into the edit buffer', async () => {
  const { obj, api, st, sent } = demo();
  st.global.set([5, 1, 6, 1], 180); st.global[186 + 64 + 7] = 90;
  sent.length = 0;
  const d = await obj.program.slots.fetch(api, 1, 7);
  assert.deepEqual(sent.filter((m) => m[0] !== 0xf0).map((m) => [...m]), [[0xb0, 0, 1], [0xb0, 32, 6], [0xc0, 90]]);
  assert.deepEqual(st.at, [1, 7]); same(st.edit, d, 'edit buffer');
  st.global[179] = 0; await obj.global.fetch(api);
  assert.deepEqual(obj.program.slots.recall(0, 1, api.ctx), [], 'program changes not received');
});

test('panel changes are followed', async () => {
  const { obj, load } = demo(), d = Uint8Array.from(await load('program'));
  const cut = by(obj.program, 'v35_3');
  assert.equal(readParam(obj.program.receive(M.change(0, 1, cut.no, 33), d), cut), 33);
  assert.equal(C.text(obj.program.receive(M.change(0, 1, 1, 0x5a), d))[0], 'Z');
  const int = by(obj.program, 'v35_9'); assert.equal(readParam(obj.program.receive(M.change(0, 1, int.no, -40), d), int), -40);
  const other = P.initProgram('OTHER'); same(obj.program.receive(M.edit(0, other), d), other, 'a whole program');
  assert.equal(obj.program.receive(M.change(0, 0, 3, 1), d), null);
  const G = await load('global'); assert.equal(obj.global.receive(M.change(0, 0, 1, -100), G)[0], 156);
  assert.equal(def.describe(M.change(0, 1, cut.no, 33)), 'Prophecy Cutoff: Frequency = 33');
});

test('messages: packing, places, identity', () => {
  const d = P.initProgram(); d[20] = 0xff; d[534] = 0x81;
  const m = C.parse(M.program(4, 1, 9, d)); assert.ok(m.good && m.ch === 4); assert.deepEqual([m.programs[0].bank, m.programs[0].n], [1, 9]); same(m.data, d, 'program');
  assert.deepEqual([M.edit(0, d), M.program(0, 0, 0, d), M.global(0, P.initGlobal()), M.pattern(0, 0, P.initPattern())].map((x) => x.length), [619, 621, 663, 155]);
  assert.deepEqual([...M.change(2, 1, 0x1184, -1)], [0xf0, 0x42, 0x32, 0x41, 0x41, 1, 4, 0x23, 0x7f, 1, 0xf7]);
  assert.equal(C.parse(M.edit(0, d.slice(1))).good, false);
  const id = Uint8Array.from(def.simulate().handle([0xf0, 0x7e, 0, 6, 1, 0xf7])[0]); assert.ok(def.identity(id) && !trinity.identity(id));
  assert.ok(def.recognise(M.edit(0, d)) && !trinity.recognise(M.edit(0, d)));
});

test('complete dump by bank, and what the library makes of it', () => {
  const { ctx, sim } = demo(), kinds = {};
  for (const s of def.fullDump) {
    assert.ok(s.entry && s.seconds, s.label);
    const got = list(s.bytes(ctx)).flatMap((m) => sim.handle(m).map((r) => Uint8Array.from(r))).filter(s.accept);
    assert.equal(got.length, 1, s.label);
    for (const i of def.libraryItems(got)) { kinds[i.object] = (kinds[i.object] || 0) + 1; assert.ok(i.msgs.every((x) => C.parse(x).good)); }
  }
  assert.deepEqual(kinds, { global: 1, pattern: 10, program: 128 });
  assert.equal(def.libraryItems([Uint8Array.from(sim.handle(M.allReq(0))[0])]).length, 139);
});

test('settings: every bit has a place, texts as the display shows them', () => {
  const { obj } = demo();
  for (const o of Object.values(obj)) {
    const bits = new Uint8Array(o.size);
    for (const p of o.params) { const d = new Uint8Array(o.size); if (p.owns) { bits[p.offset] = 255; continue; } const before = Uint8Array.from(d); p.set ? p.set(d, 255) : d.fill(p.bits ? ((2 ** p.bits) - 1) << (p.shift || 0) : 255, p.offset, p.offset + 1); d.forEach((v, i) => { if (v !== before[i]) bits[i] |= v; }); }
    if (o.key === 'program') bits.fill(255, 0, 16);
    if (o.key !== 'pattern') assert.deepEqual([...bits].flatMap((v, i) => (v === 255 ? [] : [i])), [], o.key);
  }
  const T = (k, key, v) => text(by(obj[k], key), v);
  assert.deepEqual([T('program', 'v37_18', 1), T('program', 'v37_18', 126), T('program', 'v45_3', 199), T('program', 'v40_10', 24), T('program', 'v28_3', -5), T('program', 'v28_4', 25), T('program', 'v35_8', 6), T('global', 'tune', -100), T('global', 'bank0Lsb', -1), T('pattern', 's3Tone', 13), T('pattern', 'velocity', 128)],
    ['L\u219063', '62\u2192R', '60.00 Hz', '300 ms', '-5', '+2.5 Hz', 'A.EG', '430.0 Hz', '---', 'LOOP', 'KEY']);
  // an oscillator of another type starts from the unit's own values; the other one stays
  const d = P.initProgram(); d[222] = 41; P.setOscillators(d, 3); assert.deepEqual([d[172 + 1], ...d.slice(220, 226)], [99, 2, 0, 0, 0, 20, 1]);
  const e = P.initProgram(); e[222] = 41; P.setOscillators(e, 1); P.setOscillators(e, 9); assert.equal(e[172 + 4], 90);
});

test('Trinity Solo programs: the engine goes over whole, and back', () => {
  const solo = trinity.objects.find((o) => o.key === 'solo'), prog = def.objects[0];
  const src = SOLO.init();
  for (let set = 0; set < 12; set++) {
    for (const p of SOLO.params) { const v = p.section === 'master' || p.section === 'inserts' || p.key === 'v28_0' ? null : pick(p, src, {}); if (v !== null && (!p.options || p.options.length !== 28 || v < 27) && !(p.key === 'v27_8' && v === 10)) writeShown(src, p, v, {}); }
    const s = by({ params: SOLO.params }, 'v28_0'); writeShown(src, s, set, {});
    const there = prog.fromCommon(solo.toCommon(src), prog.init()).data, back = solo.fromCommon(prog.toCommon(there), solo.init()).data;
    for (const p of SOLO.params) { if (['inserts', 'master'].includes(p.section) || p.hidden || p.dynamic?.(src).hidden || /^(Panel Switch|Category$)/.test(p.group) || /^Send/.test(p.label)) continue; assert.equal(readParam(back, p), readParam(src, p), `set ${set}: ${p.group} ${p.label}`); }
  }
});

test('translators: the program itself exactly, other makers\' sounds and MOSS within range', () => {
  const prog = def.objects[0], pat = def.objects[1], moss = trinity.objects.find((o) => o.key === 'moss');
  const ok = (d) => { for (const p of prog.params) { if (p.hidden || p.dynamic?.(d).hidden) continue; const v = readParam(d, p), o = p.options; assert.ok(o ? o.some((x) => x[0] === v) : v >= p.min && v <= p.max, `${p.key} ${p.label} ${v}`); } };
  const { st } = demo();
  for (const d of st.banks[0].slice(0, 8)) { ok(d); const c = prog.toCommon(d); same(prog.fromCommon(c, prog.init()).data, d, 'program'); delete c.extra; ok(prog.fromCommon(c, prog.init()).data); }
  ok(prog.fromCommon(moss.toCommon(MOSS.init()), prog.init()).data);
  const c = prog.toCommon(st.banks[0][0]); delete c.extra; const back = prog.toCommon(prog.fromCommon(c, prog.init()).data);
  assert.deepEqual([back.filter.type, back.filter.cutoff, back.osc.map((o) => o.wave), back.voice.mode], [c.filter.type, c.filter.cutoff, c.osc.map((o) => o.wave), c.voice.mode]);
  same(pat.fromCommon(pat.toCommon(st.patterns[7])).data, st.patterns[7], 'pattern');
  assert.equal(FN.edit, 0x40);
});
