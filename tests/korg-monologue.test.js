// Korg monologue: the editor against its demo unit. The unit's own program: korg-monologue-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { MONOLOGUE } from '../js/devices/defs/korg-monologue.js';
import mini from '../js/devices/defs/korg-minilogue.js';
import king from '../js/devices/defs/korg-kingkorg.js';
import { readParam, writeShown, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const { P, M, parse } = def._logue, by = (k) => P.BY_KEY.get(k), [program, global, scale, octave] = def.objects, random = rng(7);
const list = (o) => (!o ? [] : Array.isArray(o[0]) || o[0] instanceof Uint8Array ? [...o] : [o]);
const same = (a, b, what) => { const d = Array.from(b).flatMap((v, i) => (a[i] === v ? [] : [`${i}: ${a[i]} not ${v}`])); assert.ok(a.length === b.length && !d.length, `${what} ${d.slice(0, 10).join(', ')}`); };
const shown = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, { names: {} }) } : p);
const pick = (p, d) => { const v = shown(p, d); if (v.hidden) return null; if (v.options) return v.options[Math.floor(random() * v.options.length)][0]; const { min, max } = paramRange(v); return min + Math.floor(random() * (max - min + 1)); };
const fill = (o, d) => { for (const p of o.params) { const v = pick(p, d); if (v !== null) writeShown(d, p, v, { names: {} }); } return d; };
const inRange = (o, d) => { for (const p of o.params) { const v = shown(p, d); if (v.hidden) continue; const x = readParam(d, p), { min, max } = v.options ? {} : paramRange(v); assert.ok(v.options ? v.options.some(([k]) => k === x) : x >= min && x <= max, `${p.key} = ${x}`); assert.ok(String(formatParam(v, x)).length, p.key); } };

function demo() {
  const sim = def.simulate(), sent = [], one = (raw) => { sent.push(Uint8Array.from(raw)); return (sim.handle(Uint8Array.from(raw)) || []).map((r) => Uint8Array.from(r)); };
  const g = { client: { request: async (q, o) => { for (const raw of one(q)) if (o.match(null, raw)) return { raw }; throw new Error('no answer'); } } };
  const ctx = { channel: 0, names: {}, data: {} }; return { st: sim.state, ctx, one, sent, api: { g, ctx, send: (o) => list(o).forEach(one), setData() {} } };
}

test('every change reaches the demo unit: controls as control changes, the rest as the program', async () => {
  const { api, ctx, st, sent } = demo(), d = await program.fetch(api); inRange(program, d); sent.length = 0;
  for (let r = 0; r < 3; r++) for (const p of program.params) {
    const v = pick(p, d); if (v === null || !writeShown(d, p, v, ctx)) continue;
    api.send(program.sendParam(p, readParam(d, p), d, ctx));
    if (p.cc !== undefined) { assert.equal(sent.at(-1).length, 3); const x = readParam(st.edit, p); assert.ok(p.options ? x === readParam(d, p) : Math.abs(x - readParam(d, p)) < 8, p.key); if (!p.options) p.set(d, x); }
    same(st.edit, d, `${p.key} = ${v}`);
  }
  assert.equal(program.sendParam(by('porta'), 1, d, ctx).sendKey, 'program:whole');
  P.put(d, 'cutoff', 501); api.send(program.sendAll.build(d, ctx)); assert.equal(readParam(st.edit, by('cutoff')), 501, 'Send is exact');
});

test('steps: a first note switches a step on, the last one gone switches it off; slide, active steps', () => {
  const d = P.initProgram(), g = (k) => readParam(d, by(k)), put = (k, v) => writeParam(d, by(k), v);
  put('s4on', 1); assert.equal(g('s4on'), 0, 'nothing to play'); put('s4n0', 64); assert.deepEqual([g('s4on'), g('s4n0'), g('s4v0'), g('s4g0'), g('s4t0')], [1, 64, 100, 54, 1]);
  put('s4on', 0); put('s4n0', 60); assert.equal(g('s4on'), 0, 'a rest stays a rest'); put('s4n0', -1); assert.equal(d[64] | d[65], 0); assert.equal(g('s4v0'), 0);
  put('s4g0', 73); assert.equal(formatParam(by('s4g0'), g('s4g0')), 'TIE'); put('s9slide', 1); assert.equal(d[69], 2);
  for (let s = 0; s < 16; s++) put(`s${s}active`, 0); assert.deepEqual([d[58], d[59]], [0, 128], 'one step stays'); put('length', 4); assert.equal(g('length'), 16); put('s2active', 1); put('length', 1); assert.equal(g('length'), 3);
  const m = P.seq.stepsGrid({ params: program.params, data: d }); assert.deepEqual(m.lanes.map((l) => l.label), ['On', 'Active', 'Slide', 'Note', 'Velocity', 'Gate', 'Trigger']); assert.ok(m.lanes.every((l) => l.steps.every(Boolean)));
});

test('motion: four points a step, switches keep to their places', () => {
  const d = P.initProgram(), g = (k) => readParam(d, by(k)), put = (k, v) => writeParam(d, by(k), v);
  put('m1id', 23); assert.deepEqual([g('m1on'), g('m1smooth')], [1, 1]); put('m1s3', 200); assert.deepEqual(['s', 'b', 'c', 'e'].map((f) => g(`m1${f}3`)), [200, 200, 200, 200]); assert.equal(g('s3moves'), 1); put('m1c3', 9); assert.equal(d[48 + 48 + 66 + 6 + 4 + 2], 9); assert.equal(formatParam(shown(by('m1s3'), d), 200), '800');
  put('m1id', 25); assert.equal(g('m1s3'), 2); assert.equal(formatParam(shown(by('m1s3'), d), 2), 'SYNC'); put('m1id', 40); assert.equal(formatParam(shown(by('m1s3'), d), 0), 'Off'); assert.ok(shown(by('m1smooth'), d).hidden); put('m1id', 0); assert.equal(d[48 + 26] | d[48 + 34], 0);
  put('m0id', 31); assert.deepEqual(P.seq.motionGrid({ params: program.params, data: d }).lanes.map((l) => [l.label, l.steps.every(Boolean)]), [['Motion', true], ['Start', true], ['Point 2', true], ['Point 3', true], ['End', true]]);
});

test('opening, storing one place, following the panel', async () => {
  const { api, ctx, st, sent } = demo(), s = program.slots, d = await s.fetch(api, 0, 5);
  assert.deepEqual(sent.filter((m) => m[0] !== 0xf0).map((m) => [...m]), [[0xb0, 0, 0], [0xb0, 32, 0], [0xc0, 5]]); assert.equal(st.current, 5); same(st.edit, d, 'edit buffer');
  const near = Uint8Array.from(st.programs[10]), x = P.initProgram('NEW'); api.send(s.store(0, 11, ctx, x)); assert.equal(await s.stored(api, 0, 11, x), true); same(st.programs[10], near, 'before'); same(st.edit, d, 'the edit buffer stays');
  P.put(x, 'cutoff', 501); assert.equal(program.receive([0xb0, 43, 62], x, ctx), null, 'the exact value stays'); assert.equal(readParam(program.receive([0xb0, 43, 10], x, ctx), by('cutoff')), 80);
  assert.equal(readParam(program.receive([0xb0, 48, 0x7f], x, ctx), by('v1oct')), 3); assert.equal(program.receive([0xb1, 43, 10], x, ctx), null);
});

test('global settings, tunings in cents', async () => {
  const { api, ctx, st } = demo(), d = await global.fetch(api); inRange(global, d); fill(global, d); d[17] = 0; api.send(global.sendAll.build(d, ctx)); same(st.global, d, 'global');
  assert.ok(!P.GLOBAL_BY.has('fav0'), 'this unit has no favorites');
  for (const o of [scale, octave]) {
    o.target.set(2); const t = o.init(), [n, c] = ['k9n', 'k9c'].map((k) => o.params.find((p) => p.key === k)), read = () => [readParam(t, n), formatParam(c, readParam(t, c))]; assert.deepEqual(read(), [9, '0.00 Ct']);
    writeParam(t, c, c.parse('-13.7')); assert.deepEqual(read(), [9, '-13.70 Ct']); assert.equal(t[27], 8); writeParam(t, n, 11); assert.deepEqual(read(), [11, '-13.70 Ct']);
    api.send(o.sendAll.build(t, ctx)); same(await o.fetch(api), t, o.key); o.target.set(0); t.set([127, 127, 127], 27); assert.deepEqual(read(), [9, '0.00 Ct']);
    const m = o.groupInfo.Keys.pattern({ params: o.params, data: t }); assert.ok(m.lanes.every((l) => l.steps.length === 12 && l.steps.every(Boolean)));
  }
  const low = octave.init(), c = octave.params[1]; writeParam(low, c, c.parse('-40')); assert.equal(low[0], 127); assert.equal(formatParam(c, readParam(low, c)), '-40.00 Ct');
});

test('messages: numbers, texts, identity; other units are not taken', () => {
  const d = P.initProgram(), m = parse(M.program(4, 99, d)); assert.ok(m.good && m.ch === 4 && m.n === 99); same(m.data, d, 'program');
  assert.equal(parse(M.program(0, 100, d)).good, false); assert.equal(parse(M.edit(0, d.slice(0, 440))).good, false); assert.equal(def.describe([0xb0, 43, 127]), 'monologue Filter: Cutoff = 1023'); assert.equal(def.describe(M.program(0, 4, d)), 'monologue program 005 "Init Program"');
  const id = def.simulate().handle([0xf0, 0x7e, 0, 6, 1, 0xf7])[0]; assert.equal(def.describeIdentity(id), 'Korg monologue (OS 2.00)'); assert.ok(!mini.identity(id) && !mini.recognise(M.edit(0, d)) && !king.identity(id) && !king.recognise(M.edit(0, d)) && !def.recognise(king._king.parse && king.objects[0].toSyx(king.objects[0].init(), { channel: 0 })));
  assert.equal(def.link({ output: '2- monologue _ SOUND', input: 'monologue _ KBD/KNOB' }).key, 'usb'); assert.equal(def.link({ output: 'OCTA-CAPTURE' }).can.includes('reply'), false); assert.equal(def.link({ output: 'minilogue _ SOUND' }).key, 'din');
  assert.equal(def.awaitOnSend(M.edit(0, d), { link: def.link({ output: 'x' }) }), null); assert.ok(def.awaitOnSend(M.edit(0, d), { link: null }));
});

test('complete dump by bank, and what the library makes of it', () => {
  const { ctx, one } = demo(), kinds = {}, entries = new Set();
  for (const s of def.fullDump) { entries.add(s.entry); const got = list(s.bytes(ctx)).flatMap((b) => one(b)).filter(s.accept); assert.equal(got.length, 1, s.label); for (const i of def.libraryItems(got)) kinds[i.object] = (kinds[i.object] || 0) + 1; }
  assert.deepEqual(kinds, { global: 1, program: 100, scale: 6, octave: 6 }); assert.equal(entries.size, 3);
});

test('translators: own sounds exactly, others within range', () => {
  const { st } = demo(), d = fill(program, Uint8Array.from(st.programs[7]));
  same(program.fromCommon(JSON.parse(JSON.stringify(program.toCommon(d))), P.initProgram()).data, d, 'own');
  const bare = (x) => { const y = program.toCommon(x); delete y.extra; return y; }, about = (a, b) => assert.ok(Math.abs(a - b) < 0.02, `${a} ${b}`);
  for (let i = 0; i < 200; i++) {
    const a = bare(fill({ params: program.params.filter((p) => p.section === 'sound') }, P.initProgram(`N${i}`))), r = program.fromCommon(a, P.initProgram()); inRange(program, r.data); const z = bare(r.data);
    assert.deepEqual([z.name, z.osc.map((o) => o.wave), z.filter.keyTrack, z.mix.ring], [a.name, a.osc.map((o) => o.wave), a.filter.keyTrack, a.mix.ring], String(i));
    about(z.filter.cutoff, a.filter.cutoff); about(z.filter.envDepth, a.filter.envDepth); about(z.pitch.envDepth, a.pitch.envDepth); about(z.osc[1].level, a.osc[1].level); about(z.pitch.lfo1, a.pitch.lfo1);
  }
  for (const [amp, type] of [[{ attack: 0, sustain: 1, release: 0 }, 0], [{ attack: 0.3, sustain: 1, release: 0.4 }, 1], [{ attack: 0, decay: 0.4, sustain: 0, release: 0.2 }, 2]]) assert.equal(readParam(program.fromCommon({ name: 'E', amp: { env: amp } }, P.initProgram()).data, by('egtype')), type);
  const m = mini.objects[0], sim = mini.simulate().state; for (let i = 0; i < 30; i++) { const r = program.fromCommon(m.toCommon(sim.programs[i]), P.initProgram()); inRange(program, r.data); assert.equal(P.nameAt(r.data), m.name(sim.programs[i])); } assert.ok(m.fromCommon(bare(d), m.init()).data.length);
  const o = king.objects[0]; for (let i = 0; i < 30; i++) { const k = o.toCommon(king.simulate().state.programs[i]); inRange(program, program.fromCommon(k, P.initProgram()).data); } assert.ok(o.fromCommon(bare(d), o.init()).data.length);
  assert.equal(MONOLOGUE.programs, 100);
});
