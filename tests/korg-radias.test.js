// Korg RADIAS: the editor against its demo unit. The unit's own program: korg-radias-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/korg-radias.js';
import mkxl from '../js/devices/defs/korg-microkorg-xl.js';
import ms2000 from '../js/devices/defs/korg-ms2000.js';
import * as C from '../js/devices/defs/korg-radias-codec.js';
import * as P from '../js/devices/defs/korg-radias-params.js';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const { M, FN } = C;
const list = (o) => (!o ? [] : Array.isArray(o[0]) || o[0] instanceof Uint8Array ? o : [o]);
const same = (a, b, what) => { const d = Array.from(b).flatMap((v, i) => (a[i] === v ? [] : [`${i}: ${a[i]} not ${v}`])); assert.ok(a.length === b.length && !d.length, `${what} ${a.length}/${b.length} ${d.slice(0, 10).join(', ')}`); };
const random = rng(7);
const shown = (p, d, ctx) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);
const pick = (p, d, ctx) => { const v = shown(p, d, ctx); if (v.hidden || v.readOnly) return null; if (v.options) return v.options[Math.floor(random() * v.options.length)][0]; const { min, max } = paramRange(v); return min + Math.floor(random() * (max - min + 1)); };
const by = (o, key) => o.params.find((p) => p.key === key);

function demo() {
  const sim = def.simulate(), sent = [];
  Object.assign(def._unit, { api: null, ready: null, motion: 0, first: 0, moved: false, template: [0, 0, 0], sets: [null, null, null], job: null });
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
  const { obj, api, ctx, st, g, load } = demo(), unit = { program: () => st.edit, kit: () => st.kitEdit };
  let n = 0;
  for (const k of ['program', 'kit']) {
    await load(k);
    for (let r = 0; r < 4; r++) for (const p of obj[k].params) {
      const d = g.objectData[k], v = pick(p, d, ctx);
      if (v === null || !writeShown(d, p, v, ctx)) continue;
      api.send(obj[k].sendParam(p, readParam(d, p), d, ctx)); n++;
      same(unit[k](), d, `${k} ${p.key} = ${v}`);
    }
  }
  assert.ok(n > 7000, String(n));
  for (const [k, at] of [['program', 0], ['program', P.AT.timbre[2] + 16], ['kit', 0], ['kit', P.instAt(9)]]) {
    const d = g.objectData[k], was = Uint8Array.from(d), f = [].concat(obj[k].nameField).find((x) => JSON.stringify(x.send(P.setNameAt(Uint8Array.from(d), at, 'NEW NAME X'), ctx, d)) !== '[]');
    P.setNameAt(d, at, 'NEW NAME X'); api.send(f.send(d, ctx, was)); same(unit[k](), d, `${k} name at ${at}`);
  }
});

test('stores change one place; a refused store is seen', async () => {
  const { obj, api, ctx, st } = demo();
  for (const [k, b, i, d] of [['program', 1, 9, P.initProgram('NEW')], ['kit', 0, 9, P.initKit('NEW')], ['motion', 0, 5, C.motionImage(new Uint8Array(40 * 16).fill(99))], ['timbre', 0, 9, P.initTimbreTemplate('NEW')], ['insert', 0, 9, P.initInsertTemplate('NEW')], ['masterfx', 0, 9, P.initMasterTemplate('NEW')]]) {
    const s = obj[k].slots, near = await s.fetch(api, b, i - 1), after = await s.fetch(api, b, i + 1);
    api.send(s.store(b, i, ctx, d));
    assert.equal(await s.stored(api, b, i, d), true, k); def._unit.sets = [null, null, null];
    same(await s.fetch(api, b, i - 1), near, `${k} before`); same(await s.fetch(api, b, i + 1), after, `${k} after`); same(await s.fetch(api, b, i), d, k);
  }
  st.global[2] |= 0x80;
  const d = P.initProgram('LOST'); api.send(obj.program.slots.store(0, 3, ctx, d));
  assert.equal(await obj.program.slots.stored(api, 0, 3, d), false);
});

test('opening a program selects it and fills the edit buffer', async () => {
  const { obj, api, st, sent, load } = demo(); await load('program'); sent.length = 0;
  const d = await obj.program.slots.fetch(api, 9, 3);
  assert.deepEqual(sent.filter((m) => m[0] !== 0xf0).map((m) => [...m]), [[0xb0, 0, 0], [0xb0, 32, 1], [0xc0, 19]]);
  assert.equal(st.current, 147); same(st.edit, d, 'edit buffer');
});

test('panel changes are followed', async () => {
  const { obj, load } = demo(), d = Uint8Array.from(await load('program'));
  const cut = P.PROGRAM.find((p) => p.section === 't2' && /Cutoff/.test(p.label) && p.id !== undefined);
  assert.equal(readParam(obj.program.receive(M.change(0, cut.id, cut.sub, 33), d), cut), 33);
  assert.equal(P.nameAt(obj.program.receive(M.change(0, 0, 0, 0x5a), d), 0)[0], 'Z');
  const other = P.initProgram('OTHER'); same(obj.program.receive(M.edit(0, other), d), other, 'a whole program');
  assert.equal(obj.program.receive(M.kitChange(0, 0x10, 1, 65), d), null);
  assert.ok(obj.program.receive(M.change(0, 0x60, 1, 13), d), 'an effect type chosen on the panel');
  assert.match(def.describe(M.change(0, cut.id, cut.sub, 33)), /^RADIAS Timbre 2 .*Cutoff.* = 33$/);
});

test('messages: packing, places, identity; the other Korg editors do not take them', () => {
  const d = P.initProgram(); d[20] = 0xff; d[1700] = 0x81;
  const m = C.parse(M.program(4, 200, d)); assert.ok(m.good && m.ch === 4 && m.n === 200); same(m.data, d, 'program');
  assert.equal(C.parse(M.edit(0, d.slice(1))).good, false);
  assert.equal(C.parse(M.change(0, 0x23, 4, -7)).value, -7);
  for (const n of [1, 48, 750]) { const x = C.motionImage(new Uint8Array(n * 16).fill(n & 255)); same(C.parse(M.motion(0, 3, x)).data, x, `motion of ${n}`); }
  const id = Uint8Array.from(def.simulate().handle([0xf0, 0x7e, 0, 6, 1, 0xf7])[0]);
  assert.equal(def.describeIdentity(id), 'Korg RADIAS (OS 2.00)');
  for (const o of [mkxl, ms2000]) { assert.ok(!o.identity?.(id)); assert.ok(!o.recognise?.(M.edit(0, d))); }
  assert.ok(def.recognise(M.edit(0, d)));
  for (const o of [mkxl, ms2000]) for (const s of o.fullDump.slice(0, 2)) for (const b of list(typeof s.bytes === 'function' ? s.bytes({ deviceId: 0, names: {}, data: {} }) : s.bytes)) assert.ok(!def.recognise(b));
});

test('complete dump by bank, and what the library makes of it', () => {
  const { ctx, sim } = demo(), kinds = {};
  for (const s of def.fullDump) {
    assert.ok(s.entry && s.seconds, s.label);
    const got = list(s.bytes(ctx)).flatMap((m) => sim.handle(m).map((r) => Uint8Array.from(r))).filter(s.accept);
    assert.equal(got.length, 1, s.label);
    for (const i of def.libraryItems(got)) if (i.object) kinds[i.object] = (kinds[i.object] || 0) + 1;
  }
  assert.deepEqual(kinds, { global: 1, program: 256, kit: 32, motion: 16, timbre: 128, insert: 128, masterfx: 128 });
});

test('step sequencer: a step with a note plays, a step without notes rests', () => {
  const d = P.initProgram(), notes = P.PROGRAM.filter((p) => p.group === 'Seq 1 Notes' && /^Step 5 /.test(p.label)), play = P.PROGRAM.find((p) => p.group === 'Seq 1 Steps' && /^Step 5\b/.test(p.label) && !/Gate|Velocity/.test(p.label));
  assert.equal(notes.length, 8);
  P.writeValue(d, play, 0); const off = notes.map((p) => P.writeValue(d, p, 128)); assert.equal(off.length, 8);
  P.writeValue(d, notes[0], 64); assert.equal(readParam(d, play), 1);
  P.writeValue(d, notes[0], 128); assert.equal(readParam(d, play), 0);
  P.writeValue(d, play, 1); assert.equal(readParam(d, notes[0]), 60);
});

const inRange = (o, d, ctx = { names: {}, data: {} }) => { for (const p of o.params) { const v = shown(p, d, ctx); if (v.hidden || v.readOnly) continue; const x = readParam(d, p), { min, max } = v.options ? {} : paramRange(v); assert.ok(v.options ? v.options.some((q) => q[0] === x) : x >= min && x <= max, `${o.key} ${p.key} ${p.group} ${p.label} ${x}`); } };
test('init sounds: every value is one the page offers, and every one has a text', () => {
  const { obj } = demo();
  for (const o of Object.values(obj)) { const d = o.init(); inRange(o, d); for (const p of o.params) { const v = shown(p, d, { names: {}, data: {} }); if (!v.hidden) assert.ok(String(formatParam(v, readParam(d, p))).length, p.key); } }
});

test('translators: own sounds exactly, others within range', () => {
  const { obj, st, ctx } = demo();
  const wild = Uint8Array.from(st.programs[7]); for (const p of obj.program.params) { const v = pick(p, wild, ctx); if (v !== null) writeShown(wild, p, v, ctx); }
  for (const [k, d] of [['program', wild], ['kit', st.kits[3]], ['motion', st.motions[2]], ['timbre', P.initTimbreTemplate('A')], ['insert', P.initInsertTemplate('B')], ['masterfx', P.initMasterTemplate('C')]]) {
    const o = obj[k], c = JSON.parse(JSON.stringify(o.toCommon(d))); same(o.fromCommon(c, o.init()).data, d, k);
    if (k === 'motion') continue;
    delete c.extra; inRange(o, o.fromCommon(c, o.init()).data);
  }
  const bare = (d) => { const c = obj.program.toCommon(d); delete c.extra; return c; };
  const c = bare(st.programs[1]), back = bare(obj.program.fromCommon(c, P.initProgram()).data);
  assert.deepEqual([back.filter?.type, back.filter?.cutoff, back.osc?.map((o) => o.wave)], [c.filter?.type, c.filter?.cutoff, c.osc?.map((o) => o.wave)]);
  const ms = ms2000.objects.find((o) => o.toCommon && o.init), x = obj.program.fromCommon(ms.toCommon(ms.init()), P.initProgram()); inRange(obj.program, x.data);
  const other = ms.fromCommon(c, ms.init()); assert.ok(other.data.length);
});
