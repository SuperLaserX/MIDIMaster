// Korg prologue: the editor against its demo unit. The unit's own program: korg-prologue-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/korg-prologue.js';
import mini from '../js/devices/defs/korg-minilogue.js';
import king from '../js/devices/defs/korg-kingkorg.js';
import { readParam, writeShown, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { UNITS as NTS } from '../js/devices/defs/korg-nts1-units.js';
import { demoUnit } from '../js/devices/defs/korg-logue-units.js';
import { rng } from '../js/devices/generic/generator.js';

const { P, M, parse } = def._logue, by = (k) => P.BY_KEY.get(k), [program, liveset, global, scale, octave] = def.objects, random = rng(7);
const list = (o) => (!o ? [] : Array.isArray(o[0]) || o[0] instanceof Uint8Array ? [...o] : [o]);
const same = (a, b, what) => { const d = Array.from(b).flatMap((v, i) => (a[i] === v ? [] : [`${i}: ${a[i]} not ${v}`])); assert.ok(a.length === b.length && !d.length, `${what} ${d.slice(0, 10).join(', ')}`); };
const shown = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, { names: {} }) } : p);
const pick = (p, d) => { const v = shown(p, d); if (v.hidden || v.readOnly) return null; if (v.options) return v.options[Math.floor(random() * v.options.length)][0]; const { min, max } = paramRange(v); return min + Math.floor(random() * (max - min + 1)); };
const fill = (o, d) => { for (const p of o.params) { const v = pick(p, d); if (v !== null) writeShown(d, p, v, { names: {} }); } return d; };
const inRange = (o, d) => { for (const p of o.params) { const v = shown(p, d); if (v.hidden) continue; const x = readParam(d, p), { min, max } = v.options ? {} : paramRange(v); assert.ok(v.options ? v.options.some(([k]) => k === x) : x >= min && x <= max, `${p.key} = ${x}`); assert.ok(String(formatParam(v, x)).length, p.key); } };

function demo(channel = 0) {
  const sim = def.simulate(), sent = [], one = (raw) => { sent.push(Uint8Array.from(raw)); return (sim.handle(Uint8Array.from(raw)) || []).map((r) => Uint8Array.from(r)); }; sim.state.global[16] = channel; if (channel) sim.state.global[17] = 0;
  const g = { client: { request: async (q, o) => { for (const raw of one(q)) if (o.match(null, raw)) return { raw }; throw new Error('no answer'); } } };
  const ctx = { channel, names: {}, data: {} }; return { st: sim.state, ctx, one, sent, api: { g, ctx, send: (o) => list(o).forEach(one), setData() {} } };
}

test('parameters: own places, both timbres alike, all sections used', () => {
  assert.equal(new Set(program.params.map((p) => p.key)).size, program.params.length);
  const used = new Map(); for (const p of program.params) for (let i = 0; i < (p.size ?? 1); i++) { const at = p.offset + i; assert.ok(!used.has(at) && at > 15 && at < 332, `${p.key} ${used.get(at)}`); used.set(at, p.key); }
  const [a, b] = P.TIMBRES; assert.deepEqual(b.map((p) => [p.key.slice(2), p.offset - 126, p.cc]), a.map((p) => [p.key.slice(2), p.offset, p.cc]));
  assert.deepEqual([...new Set(program.params.map((p) => p.section))].sort(), program.sections.map((s) => s.key).sort());
  const d = P.initProgram(); inRange(program, d); inRange(global, P.initGlobal()); inRange(liveset, P.initLiveSets());
});

test('every change reaches the demo unit, the sub timbre on its own channel', async () => {
  for (const channel of [0, 5]) {
    const { api, ctx, st, sent } = demo(channel), d = await program.fetch(api); inRange(program, d); sent.length = 0;
    for (let r = 0; r < 2; r++) for (const p of program.params) {
      const v = pick(p, d); if (v === null || !writeShown(d, p, v, ctx)) continue;
      api.send(program.sendParam(p, readParam(d, p), d, ctx));
      if (p.cc !== undefined) { assert.equal(sent.at(-1).length, 3); assert.equal(sent.at(-1)[0] & 15, p.timbre === 1 ? st.global[17] : channel); const x = readParam(st.edit, p); assert.ok(p.options ? x === readParam(d, p) : Math.abs(x - readParam(d, p)) < 8, `${p.key} ${x} ${readParam(d, p)}`); if (!p.options) writeParam(d, p, x); }
      same(st.edit, d, `${p.key} = ${v}`);
    }
    P.put(d, 'm_cutoff', 501); api.send(program.sendAll.build(d, ctx)); assert.equal(readParam(st.edit, by('m_cutoff')), 501, 'Send is exact');
  }
});

test('without the unit\'s Sub CC channel the sub timbre goes as the whole program', async () => {
  const { api, ctx } = demo(), ask = api.g.client.request; api.g.client.request = (q, o) => (q[6] === 0x0e ? Promise.reject(new Error('no answer')) : ask(q, o));
  const d = await program.fetch(api); assert.equal(program.sendParam(by('s_cutoff'), 1, d, ctx)[0][6], 0x40); assert.equal(program.sendParam(by('m_cutoff'), 1, d, ctx)[0].length, 3); assert.equal(program.receive([0xb1, 43, 10], d, ctx), null);
});

test('settings that share a control change follow the chosen type', () => {
  const d = P.initProgram(), at = (cc, sub = 0) => P.byCC(sub, cc, d)?.key; P.put(d, 'm_engine', 1); P.put(d, 's_engine', 2); P.put(d, 'modtype', 3); P.put(d, 'dlrv', 2);
  assert.deepEqual([at(103), at(54), at(104), at(103, 1), at(54, 1), at(96), at(97), at(85), at(85, 1)], ['m_vpm', 'm_vshape', 'm_vshift', 's_user', 's_ushape', 'phaser', 'reverb', 'edit', undefined]);
  const seen = program.params.filter((p) => p.group === 'Multi Engine' && p.timbre === 0 && !shown(p, d).hidden).map((p) => p.key); assert.ok(seen.includes('m_vp0') && !seen.includes('m_nshape') && !seen.includes('m_up0'));
  P.put(d, 'like', 1); assert.equal(d[78], 1); d[78] = 9; P.put(d, 'like', 1); assert.equal(d[78], 9, 'keeps its place'); P.put(d, 'like', 0); assert.equal(d[76] | d[78], 0);
});

test('opening, storing one place, following the panel', async () => {
  const { api, ctx, st, sent } = demo(), s = program.slots, d = await s.fetch(api, 4, 5); await program.fetch(api); assert.deepEqual(sent.slice(0, 3).map((m) => m[0]), [0xb0, 0xb0, 0xc0], 'opened before it is read');
  assert.deepEqual(sent.filter((m) => m[0] !== 0xf0).map((m) => [...m]), [[0xb0, 0, 0], [0xb0, 32, 4], [0xc0, 5]]); assert.equal(st.current, 405); same(st.edit, d, 'edit buffer');
  const near = Uint8Array.from(st.programs[10]), x = P.initProgram('NEW'); api.send(s.store(0, 11, ctx, x)); assert.equal(await s.stored(api, 0, 11, x), true); same(st.programs[10], near, 'before'); same(st.edit, d, 'the edit buffer stays');
  P.put(x, 'm_cutoff', 501); assert.equal(program.receive([0xb0, 43, 62], x, ctx), null, 'the exact value stays'); assert.equal(readParam(program.receive([0xb0, 43, 10], x, ctx), by('m_cutoff')), 80); assert.equal(readParam(program.receive([0xb1, 43, 10], x, ctx), by('s_cutoff')), 80); assert.equal(program.receive([0xb2, 43, 10], x, ctx), null);
});

test('a program change waits while the unit shows a transfer', () => {
  const bank = Uint8Array.of(0xb0, 32, 1); def.gapAfter(M.programReq(0, 3)); const wait = def.gapAfter(bank); assert.ok(wait > 2000 && wait <= 2200, String(wait)); assert.equal(def.gapAfter(Uint8Array.of(0xb0, 43, 1)), 0); assert.equal(def.gapAfter(M.editReq(0)), 0);
});

test('a store that shows a moment later is waited for', async () => {
  const { api, ctx, st } = demo(), s = program.slots, x = P.initProgram('LATE'); void ctx; setTimeout(() => { st.programs[3] = x; }, 300);
  assert.equal(await s.stored(api, 0, 3, x), true);
});

test('live sets, global settings, tunings', async () => {
  const { api, ctx, st } = demo();
  const l = await liveset.fetch(api); inRange(liveset, l); assert.deepEqual(P.LIVESETS.slice(7, 9).map((p) => formatParam(p, readParam(l, p))), ['085', 'Empty']); assert.match(shown(P.LIVESETS[1], l).options[13][1], /^013/);
  writeParam(l, P.LIVESETS[9], 499); api.send(liveset.sendAll.build(l, ctx)); same(st.liveset, l, 'live sets'); assert.equal(l[38] | (l[39] << 8), 499);
  const g = await global.fetch(api); inRange(global, g); writeParam(g, P.GLOBAL_BY.get('channel'), 1); assert.deepEqual([g[16], g[17]], [1, 0], 'the two channels stay apart'); api.send(global.sendAll.build(g, ctx)); same(st.global, g, 'global');
  const u = demo(); for (const o of [scale, octave]) { o.target.set(3); const t = fill(o, o.init()); u.api.send(o.sendAll.build(t, u.ctx)); same(await o.fetch(u.api), t, o.key); }
});

test('messages: names, damaged and foreign ones, the ones never sent', async () => {
  await program.fetch(demo().api);
  const p = M.program(0, 7, P.initProgram('Hello')); assert.equal(def.describe(p), 'prologue program 008 "Hello"'); assert.equal(def.describe(M.liveReq(0)), 'prologue request live sets'); assert.match(def.describe([0xb0, 43, 64]), /Main Filter: Cutoff/); assert.match(def.describe([0xb1, 54, 64]), /Sub Multi Engine: Shape \/ Mod Depth = 64/);
  const broken = P.initProgram(); broken[333] = 0; assert.equal(parse(M.edit(0, broken)).good, false); assert.match(def.skipOnSend(M.edit(0, broken)), /incomplete/); assert.equal(def.skipOnSend(p), null);
  assert.match(def.skipOnSend([0xf0, 0x42, 0x30, 0, 1, 0x4b, 0x4a, 4, 0, 0xf7]), /page User units/);
  for (const fn of [0x1b, 0x1d, 0x1e, 0x47, 0x48, 0x49, 0x78, 0x7a]) assert.match(def.skipOnSend([0xf0, 0x42, 0x30, 0, 1, 0x4b, fn, 0, 0, 0xf7]), /unknown/, fn.toString(16));
  assert.equal(def.recognise(mini._logue.M.edit(0, mini.objects[0].init())), false); assert.equal(mini.recognise(p), false); assert.equal(mini._logue.parse([0xf0, 0x42, 0x30, 0, 1, 0x2c, 0x16, 0xf7]).good, false, 'the minilogue has no live sets');
  assert.equal(def.fullDump.length, 514 + 48); const { ctx, one } = demo(); for (const s of [...def.fullDump.slice(0, 20), ...def.fullDump.slice(-48)]) assert.ok(one(s.bytes(ctx)).some(s.accept), s.label);
  assert.equal(def.libraryItems([M.live(0, P.initLiveSets())])[0].label, 'Live sets');
  for (const port of ['prologue _ SOUND', 'MIDIOUT2 (prologue)']) assert.match(port, def.ports.output); assert.ok(def.link({ output: 'X', input: 'X' }).can.includes('reply'));
});

test('user oscillators and effects: names, parameters, empty slots', async () => {
  const { api, ctx, st, sent } = demo(), said = [], host = { value: {}, update(v) { Object.assign(this.value, v); } };
  Object.assign(api.g, { host: { device: host }, setBusy() {}, error: (e) => { throw e; } }); Object.defineProperty(ctx, 'settings', { get: () => host.value }); api.toast = (t) => said.push(t);
  const before = JSON.stringify(st), d = P.initProgram(); P.put(d, 'm_engine', 2); const view = (k) => { const p = by(k); return { ...p, ...p.dynamic(d, ctx) }; };
  assert.equal(view('m_user').options[0][1], 'User 1'); assert.equal(view('m_up0').label, 'Param 1');
  assert.equal(await def._logue.userUnits(api), true); assert.match(said.at(-1), /^5 user/); assert.equal(JSON.stringify(st), before, 'nothing changes');
  assert.ok(sent.every((m) => m[6] === 0x19 || m[6] === 0x1a)); assert.equal(sent.length, 48 + 2);
  assert.deepEqual(view('m_user').options.slice(0, 3).map((o) => o[1]), ['User 1: Demo Waves', 'User 2: empty', 'User 3: Demo Strings']);
  assert.deepEqual([0, 1, 2].map((i) => { const v = view(`m_up${i}`); return [v.label, v.min, v.max, v.format(v.min), v.format(v.max), v.parse(v.format(v.max))]; }), [['Fold', 0, 100, '0%', '100%', 100], ['Spread', 50, 150, '-50%', '+50%', 150], ['Table', 0, 7, '1', '8', 7]]);
  assert.equal(view('m_up3').hidden, true); P.put(d, 'm_user', 1); assert.equal(view('m_up3').hidden, false);
  P.put(d, 'modtype', 5); assert.equal(view('usermod').options[0][1], 'User 1: Demo Chopper'); assert.deepEqual([view('delay').options[0][1], view('delay').options[13][1]], ['Stereo', 'User 2: Demo Echo']); P.put(d, 'dlrv', 2); assert.equal(view('reverb').options[10][1], 'User 1: Demo Hall');
  for (const p of program.params) if (p.dynamic) p.dynamic(d, { names: {} });
});

test('translators: own sounds exactly, others within range', () => {
  const { st } = demo(), d = fill(program, Uint8Array.from(st.programs[7]));
  same(program.fromCommon(JSON.parse(JSON.stringify(program.toCommon(d))), P.initProgram()).data, d, 'own');
  const bare = (x) => { const y = program.toCommon(x); delete y.extra; return JSON.parse(JSON.stringify(y)); }, about = (a, b, w) => assert.ok(Math.abs(a - b) < 0.03, `${w} ${a} ${b}`);
  for (let i = 0; i < 200; i++) {
    const x = fill(program, P.initProgram(`N${i}`)); P.put(x, 'm_mlevel', 0); P.put(x, 's_mlevel', 0); const a = bare(x), r = program.fromCommon(a, P.initProgram()); inRange(program, r.data); const z = bare(r.data);
    assert.deepEqual([z.name, z.keyMode, z.layers?.length, z.osc.map((o) => o.wave), z.filter.keyTrack, z.mix.ring, Object.keys(z.effects ?? {}).sort()], [a.name, a.keyMode, a.layers?.length, a.osc.map((o) => o.wave), a.filter.keyTrack, a.mix.ring, Object.keys(a.effects ?? {}).sort()], String(i));
    for (const [p, q] of [[z, a], ...(a.layers ? [[z.layers[0], a.layers[0]]] : [])]) { about(p.filter.cutoff, q.filter.cutoff, 'cutoff'); about(p.filter.envDepth, q.filter.envDepth, 'eg'); about(p.pitch.envDepth, q.pitch.envDepth, 'pitch eg'); about(p.pitch.lfo1, q.pitch.lfo1, 'lfo'); about(p.osc[1].level, q.osc[1].level, 'level'); }
  }
  const noise = program.fromCommon({ name: 'n', osc: [{ wave: 'saw' }, { wave: 'noise', level: 0.5 }] }).data; assert.equal(readParam(noise, by('m_mlevel')), 512); assert.equal(program.toCommon(noise).osc[2].wave, 'noise');
  for (const [other, count] of [[mini, 30], [king, 30]]) { const o = other.objects[0], sim = other.simulate().state; for (let i = 0; i < count; i++) inRange(program, program.fromCommon(o.toCommon(sim.programs[i]), P.initProgram()).data); for (let i = 0; i < 10; i++) assert.ok(o.fromCommon(bare(st.programs[i]), o.init()).data.length); }
});

test('user units: as a file and back, loaded with the old one kept, checked first', async () => {
  const { api, st, sent } = demo(), kept = [], o = { keep: (x) => kept.push(x), ask: () => true }, U = def._logue.UNITS, g = api.g, writes = () => sent.filter((m) => m[6] === 0x4a).length;
  Object.assign(g, { setBusy() {} });
  for (const [k, u] of st.units) { const [m, s] = k.split('.').map(Number), read = await U.readUnit(g, 0, m, s), f = U.fileOf(read); assert.deepEqual(read, u); assert.match(f.name, /\.prlgunit$/); assert.deepEqual(await U.unitOf(f.bytes), u); assert.equal(U.refused(u, m), null); }
  // signed settings as they are in the head of a unit, not as a program stores them
  const text = new TextDecoder().decode(U.fileOf(st.units.get('4.0')).bytes), json = JSON.parse(text.slice(text.indexOf('{'), text.indexOf('\n}') + 2)); assert.deepEqual(json.header.params, [['Fold', 0, 100, '%'], ['Spread', -50, 50, '%'], ['Table', 0, 7, '']]); assert.equal(json.header.platform, 'prologue');
  assert.deepEqual(await U.unitOf(NTS.fileOf(demoUnit(4, 'Other')).bytes), demoUnit(4, 'Other'), 'a file for the NTS-1, as from the library');
  // the hook table of the first API is shorter: code right behind its functions is good
  const u = demoUnit(2, 'Echo 2', [['A', 0, 1, 0]].slice(1), 400, 1); u[0x410] = 0x25; assert.equal(U.refused(u, 2), null); u[0x410] = 0x23; assert.match(U.refused(u, 2), /cannot run/); u[0x410] = 0x31;
  await assert.rejects(U.loadUnit(g, 0, 4, 0, u, o), /delays/); await assert.rejects(U.loadUnit(g, 0, 2, 8, u, o), /No such slot/); assert.equal(writes(), 0);
  assert.equal((await U.loadUnit(g, 0, 2, 1, u, { ...o, ask: (t) => { assert.match(t, /replaces Demo Echo in Delay 2 with Echo 2/); return false; } })).loaded, false); assert.equal(writes(), 0);
  assert.ok((await U.loadUnit(g, 0, 2, 1, u, o)).loaded); assert.deepEqual(st.units.get('2.1'), u); assert.equal(kept.length, 2); assert.equal(writes(), 1);
  // its check sum says nothing: a unit damaged on the way is found by the other readings
  let k = 0; const ask = g.client.request, damage = { ...g, client: { request: async (q, ...x) => { const a = await ask.call(g.client, q, ...x); if (q[6] !== 0x1a) return a; const y = Uint8Array.from(a.raw ?? a); y[300] ^= ++k; return { raw: y }; } } };
  await assert.rejects(U.readUnit(damage, 0, 4, 0), /did not arrive whole/);
});
