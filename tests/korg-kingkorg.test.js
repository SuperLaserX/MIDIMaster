// Korg KingKORG: the editor against its demo unit. The unit's own program: korg-kingkorg-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { KINGKORG } from '../js/devices/defs/korg-kingkorg.js';
import mkxl from '../js/devices/defs/korg-microkorg-xl.js';
import radias from '../js/devices/defs/korg-radias.js';
import { FN, M } from '../js/devices/defs/korg-king-codec.js';
import { kingDevice } from '../js/devices/defs/korg-king-def.js';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const { P, parse } = def._king, by = (k) => P.BY_KEY.get(k);
const list = (o) => (!o ? [] : Array.isArray(o[0]) || o[0] instanceof Uint8Array ? o : [o]);
const same = (a, b, what) => { const d = Array.from(b).flatMap((v, i) => (a[i] === v ? [] : [`${i}: ${a[i]} not ${v}`])); assert.ok(a.length === b.length && !d.length, `${what} ${d.slice(0, 10).join(', ')}`); };
const random = rng(7);
const shown = (p, d, ctx = { names: {} }) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);
const pick = (p, d, ctx) => { const v = shown(p, d, ctx); if (v.hidden || v.readOnly) return null; if (v.options) return v.options[Math.floor(random() * v.options.length)][0]; const { min, max } = paramRange(v); return min + Math.floor(random() * (max - min + 1)); };
const inRange = (o, d) => { for (const p of o.params) { const v = shown(p, d); if (v.hidden) continue; const x = readParam(d, p), { min, max } = v.options ? {} : paramRange(v); assert.ok(v.options ? v.options.some(([k]) => k === x) : x >= min && x <= max, `${p.key} ${p.label} = ${x}`); assert.ok(String(formatParam(v, x)).length, p.key); } };

function demo(d = def) {
  const sim = d.simulate(), sent = [];
  const one = (raw) => { sent.push(Uint8Array.from(raw)); return (sim.handle(Uint8Array.from(raw)) || []).map((r) => Uint8Array.from(r)); };
  const g = {
    objectData: {}, deviceId: 0, transport: { output: { name: 'demo' } }, setObjectData(k, x) { this.objectData[k] = Uint8Array.from(x); },
    client: { request: async (q, o) => { for (const raw of one(q)) if (o.match(null, raw)) return { raw }; throw new Error('no answer'); } },
  };
  const ctx = { deviceId: 0, names: {}, data: g.objectData }, api = { g, ctx, send: (o) => list(o).forEach(one), setData() {} };
  return { sim, st: sim.state, g, ctx, api, sent, one, program: d.objects[0], global: d.objects[1] };
}

test('every change reaches the demo unit as the page shows it', async () => {
  const { program, api, ctx, st } = demo(), d = await program.fetch(api); let n = 0;
  for (let r = 0; r < 12; r++) for (const p of program.params) {
    const v = pick(p, d, ctx); if (v === null || !writeShown(d, p, v, ctx)) continue;
    api.send(program.sendParam(p, readParam(d, p), d, ctx)); n++; same(st.edit, d, `${p.key} = ${v}`);
  }
  assert.ok(n > 2000, String(n)); inRange(program, d);
  const was = Uint8Array.from(d); program.setName(d, 'New {name}'); api.send(program.nameField.send(d, ctx, was)); same(st.edit, d, 'name');
});

test('a new type starts with its own values; a control that keeps its function keeps its value', () => {
  const d = P.initProgram(), type = by('t1_12'), c1 = by('t1_15'), c2 = by('t1_16');
  P.writeValue(d, c1, 90); P.writeValue(d, type, 3); assert.equal(readParam(d, c1), 90, 'Waveform stays');
  P.writeValue(d, type, 9); assert.equal(shown(c1, d).min, -63); assert.equal(readParam(d, c1), 0); assert.ok(shown(c2, d).hidden);
  P.writeValue(d, c1, -40); assert.equal(d[16 + 15], 216);
  P.writeValue(d, type, 29); assert.equal(formatParam(shown(c2, d), readParam(d, c2)), '1');
  P.writeValue(d, type, 0); assert.ok(shown(c1, d).hidden && shown(by('t1_13'), d).hidden);
  P.writeValue(d, by('fx_7'), 5); assert.deepEqual([readParam(d, by('fx_9')), readParam(d, by('fx_10'))], [25, 36]); assert.equal(formatParam(shown(by('fx_10'), d), 36), '1/8');
});

test('opening selects by bank, a store changes one place, Memory Protect is seen', async () => {
  const { program, api, ctx, st, sent } = demo(), s = program.slots;
  const d = await s.fetch(api, 2, 5);
  assert.deepEqual(sent.filter((m) => m[0] !== 0xf0).map((m) => [...m]), [[0xb0, 0, 0], [0xb0, 32, 2], [0xc0, 6]]);
  assert.equal(st.current, 205); same(st.edit, d, 'edit buffer');
  const near = Uint8Array.from(st.programs[110]), x = P.initProgram('NEW'); api.send(s.store(1, 11, ctx, x));
  assert.equal(await s.stored(api, 1, 11, x), true); same(st.programs[110], near, 'before');
  st.global[14] = 1; const y = P.initProgram('LOST'); api.send(s.store(1, 11, ctx, y)); assert.equal(await s.stored(api, 1, 11, y), false);
});

test('global: what the unit keeps, Protect stays off, favorites are named', async () => {
  const { global, api, ctx, st } = demo(), d = await global.fetch(api); inRange(global, d);
  for (const p of global.params) { const v = pick(p, d, ctx); if (v !== null) writeShown(d, p, v, ctx); }
  d[13] = 1; d[14] = 1; d[16] = 9; d[18] = 2; api.send(global.sendAll.build(d, ctx));
  const want = Uint8Array.from(d); want[13] = 0; want[14] = 0; want[16] = 0; want[18] = 0; same(st.global, want, 'global');
  const f = global.params.find((p) => p.section === 'fav'); assert.equal(f.options.length, 300);
  assert.equal(f.dynamic(d, { names: { program: new Map([['1:4', 'Bright']]) } }).options[104][1], '105 Bright');
});

test('messages: numbers, texts, identity; the other Korg editors do not take them', () => {
  const d = P.initProgram(); d[40] = 0xff;
  const m = parse(M.program(4, 299, d)); assert.ok(m.good && m.ch === 4 && m.n === 299); same(m.data, d, 'program');
  assert.equal(parse(M.program(0, 300, d)).good, false); assert.equal(parse(M.edit(0, d.slice(0, 316))).good, false); assert.equal(parse(M.change(0, 2, 4, -48)).value, -48);
  assert.equal(def.describe(M.change(0, 2, 31, 33)), 'KingKORG Timbre A Filter: Cutoff = 33'); assert.equal(def.describe(M.change(0, 7, 8, -2)), 'KingKORG Vocoder Vocoder Filter: Formant Shift = -2');
  const id = Uint8Array.from(def.simulate().handle([0xf0, 0x7e, 0, 6, 1, 0xf7])[0]); assert.equal(def.describeIdentity(id), 'Korg KingKORG (OS 1.13)');
  for (const o of [mkxl, radias]) { assert.ok(!o.identity?.(id)); assert.ok(!o.recognise?.(M.edit(0, d))); }
  for (const o of [mkxl, radias]) for (const s of o.fullDump.slice(0, 2)) for (const b of list(typeof s.bytes === 'function' ? s.bytes({ deviceId: 0, names: {}, data: {} }) : s.bytes)) assert.ok(!def.recognise(b));
});

test('panel changes are followed', () => {
  const { program } = demo(), d = P.initProgram();
  assert.equal(program.receive(M.change(0, 4, 31, 12), d)[124 + 40], 12); assert.equal(P.nameAt(program.receive(M.change(0, 0, 0, 90), d))[0], 'Z');
  assert.equal(program.receive(M.change(0, 9, 0, 1), d), null); same(program.receive(M.edit(0, P.initProgram('X')), d), P.initProgram('X'), 'whole');
  assert.equal(program.receive(M.change(0, 7, 8, 2), d)[252], 4);
});

test('complete dump by bank, and what the library makes of it', () => {
  const { ctx, one } = demo(), kinds = {}, entries = new Set();
  for (const s of def.fullDump) { entries.add(s.entry); const got = list(s.bytes(ctx)).flatMap(one).filter(s.accept); assert.equal(got.length, 1, s.label); for (const i of def.libraryItems(got)) kinds[i.object] = (kinds[i.object] || 0) + 1; }
  assert.deepEqual(kinds, { global: 1, program: 300 }); assert.equal(entries.size, 4);
});

test('translators: own sounds exactly, others within range', () => {
  const { program, st, ctx } = demo(), d = Uint8Array.from(st.programs[7]);
  for (const p of program.params) { const v = pick(p, d, ctx); if (v !== null) writeShown(d, p, v, ctx); }
  const c = JSON.parse(JSON.stringify(program.toCommon(d))); same(program.fromCommon(c, P.initProgram()).data, d, 'own');
  const bare = (x) => { const y = program.toCommon(x); delete y.extra; return y; };
  for (let i = 0; i < 300; i++) {
    const a = bare(st.programs[i]), b = program.fromCommon(a, P.initProgram()); inRange(program, b.data); const z = bare(b.data);
    assert.deepEqual([z.osc.map((o) => [o.wave, o.variant, o.coarse, o.level]), z.filter.type, z.keyMode, z.splitPoint, z.effects, z.amp.env], [a.osc.map((o) => [o.wave, o.variant, o.coarse, o.level]), a.filter.type, a.keyMode, a.splitPoint, a.effects, a.amp.env], String(i));
  }
  for (const other of [mkxl, radias]) { const o = other.objects.find((x) => x.toCommon && x.init); inRange(program, program.fromCommon(o.toCommon(o.init()), P.initProgram()).data); assert.ok(o.fromCommon(bare(d), o.init()).data.length); }
});

test('another model: its own oscillators and settings, not taken for a KingKORG', () => {
  const T = { ...KINGKORG, id: 'x', name: 'Other', member: 9, oscTypes: [...KINGKORG.oscTypes, 'A', 'B'], mic: 129, withoutGlobals: ['gtube', 'gcv', 'gcommon_13'] }, o = kingDevice(T), p = o._king.P;
  assert.equal(o.objects[1].params.length, def.objects[1].params.length - 7); assert.equal(p.controls(129)[0][0], 'Gain'); assert.equal(p.controls(127)[0], null);
  const id = o.simulate().handle([0xf0, 0x7e, 0, 6, 1, 0xf7])[0]; assert.ok(o.identity(id) && !def.identity(id));
  assert.equal(parse(M.answer(0, FN.ok)).good, true);
});
