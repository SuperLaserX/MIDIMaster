// Korg minilogue xd: the editor against its demo unit, and against the tables of Korg's MIDI implementation.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/korg-minilogue-xd.js';
import mini from '../js/devices/defs/korg-minilogue.js';
import pro from '../js/devices/defs/korg-prologue.js';
import { importFiles } from '../js/core/mainlib/importers.js';
import { readParam, writeShown, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { demoUnit } from '../js/devices/defs/korg-logue-units.js';
import { programsOf, programFile, fileKind } from '../js/devices/defs/korg-minilogue-xd-files.js';
import { pitchCents, egPercent, lfoSync } from '../js/devices/defs/korg-logue-params.js';
import { zipBytes } from '../js/core/disk/zipwrite.js';
import { rng } from '../js/devices/generic/generator.js';

const { P, M, parse, UNITS } = def._logue, by = (k) => P.BY_KEY.get(k), [program, global, scale, octave] = def.objects, random = rng(11);
const list = (o) => (!o ? [] : Array.isArray(o[0]) || o[0] instanceof Uint8Array ? [...o] : [o]);
const same = (a, b, what) => { const d = Array.from(b).flatMap((v, i) => (a[i] === v ? [] : [`${i}: ${a[i]} not ${v}`])); assert.ok(a.length === b.length && !d.length, `${what} ${d.slice(0, 10).join(', ')}`); };
const shown = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, { names: {} }) } : p);
const pick = (p, d) => { const v = shown(p, d); if (v.hidden || v.readOnly) return null; if (v.options) return v.options[Math.floor(random() * v.options.length)][0]; const { min, max } = paramRange(v); return min + Math.floor(random() * (max - min + 1)); };
const fill = (o, d) => { for (const p of o.params) { const v = pick(p, d); if (v !== null) writeShown(d, p, v, { names: {} }); } return d; };
const inRange = (o, d) => { for (const p of o.params) { const v = shown(p, d); if (v.hidden) continue; const x = readParam(d, p), { min, max } = v.options ? {} : paramRange(v); assert.ok(v.options ? v.options.some(([k]) => k === x) : x >= min && x <= max, `${p.key} = ${x}`); assert.ok(String(formatParam(v, x)).length, p.key); } };

function demo(channel = 0) {
  const sim = def.simulate(), sent = [], one = (raw) => { sent.push(Uint8Array.from(raw)); return (sim.handle(Uint8Array.from(raw)) || []).map((r) => Uint8Array.from(r)); }; sim.state.global[16] = channel;
  const g = { client: { request: async (q, o) => { for (const raw of one(q)) if (o.match(null, raw)) return { raw }; throw new Error('no answer'); } } };
  const ctx = { channel, names: {}, data: {} }; return { st: sim.state, ctx, one, sent, api: { g, ctx, send: (o) => list(o).forEach(one), setData() {} } };
}

test('parameters: own places, all of the program but its marks, all sections used', () => {
  assert.equal(new Set(program.params.map((p) => p.key)).size, program.params.length);
  const used = new Set(P.PROGRAM.filter((p) => p.section !== 'motion' && p.group !== 'Steps').flatMap((p) => Array.from({ length: p.size ?? 1 }, (_, i) => p.offset + i)));
  assert.deepEqual(Array.from({ length: 146 }, (_, i) => 16 + i).filter((o) => !used.has(o) && o < 156), [148, 149], 'only the kinds of the six user settings have no control');
  assert.deepEqual([...new Set(program.params.map((p) => p.section))].sort(), program.sections.map((s) => s.key).sort());
  inRange(program, P.initProgram()); inRange(global, P.initGlobal());
  assert.deepEqual(Array.from({ length: 59 }, (_, i) => 4 + i).filter((o) => !global.params.some((p) => o >= p.offset && o < p.offset + (p.size ?? 1))), [], 'every global byte');
});

test('every change reaches the demo unit with its exact value', async () => {
  for (const channel of [0, 5]) {
    const { api, ctx, st, sent } = demo(channel), d = await program.fetch(api); inRange(program, d); let live = 0;
    for (let r = 0; r < 3; r++) for (const p of program.params) {
      const v = pick(p, d); if (v === null || !writeShown(d, p, v, ctx)) continue;
      sent.length = 0; api.send(program.sendParam(p, readParam(d, p), d, ctx)); same(st.edit, d, `${p.key} = ${v}`);
      if (sent[0][0] !== 0xf0) { live++; assert.ok(sent.every((m) => m[0] === (0xb0 | channel) && m[1] < 128 && m[2] < 128)); }
    }
    assert.ok(live > 200, String(live));
  }
  const whole = P.PROGRAM.filter((p) => p.cc === undefined && p.nrpn === undefined && !['Steps', 'Motion', 'Sequencer'].includes(p.group)).map((p) => p.key); assert.deepEqual(whole, ['octave', 'aftertouch', 'arprate', 'arpgate']);
});

test('the messages of the table: knobs, lists, NRPNs', () => {
  const m = (k, v) => P.messagesFor(by(k), v); assert.deepEqual(m('cutoff', 501), [[63, 5], [43, 62]]); assert.deepEqual(m('porta', 90), [[5, 90]]); assert.deepEqual(m('level', 102), [[99, 0], [98, 0x3f], [6, 90]]); assert.deepEqual(m('scale', 134), [[99, 0], [98, 0x30], [6, 118]]);
  assert.deepEqual(m('joyuprange', 100), [[99, 0], [98, 0x23], [63, 0], [6, 25]]); assert.deepEqual(m('transpose', -12), [[99, 0], [98, 0x50], [6, 1]]); assert.deepEqual(m('mode', 4), [[99, 0], [98, 0x10], [6, 4]]); assert.equal(m('delaywet', 1024), null);
  // the ranges in which the unit takes a list entry (notes 6-12, 6-13, 5-14, 6-18)
  const ends = { modtype: [25, 51, 76, 102], delay: [6, 12, 19, 25, 31, 38, 44, 51, 57, 63, 70, 76, 83, 89, 95, 102, 108, 115, 121], reverb: [7, 14, 21, 28, 35, 42, 49, 56, 63, 71, 78, 85, 92, 99, 106, 113, 120], ensemble: [42, 85], v1oct: [31, 63, 95] };
  for (const [k, l] of Object.entries(ends)) by(k).options.forEach(([v], i) => { const [[, c]] = m(k, v); assert.ok(c > (l[i - 1] ?? -1) && c <= (l[i] ?? 127), `${k} ${v}: ${c}`); });
});

test('the texts of the table', () => {
  for (const [v, c] of [[4, -1200], [492, 0], [532, 0], [547, 7], [660, 93], [754, 372], [825, 588], [861, 710], [958, 1004], [1020, 1200]]) assert.ok(Math.abs(pitchCents(v) - c) <= 7, `${v}: near what owners read from the display; the cents of the table are not`);
  for (const v of [0, 11, 100, 492, 532, 900, 1013]) { const x = v < 512 ? -((Math.max(0, 492 - Math.max(11, v)) ** 2 * 4641 * 100) / 0x40000000) : (Math.min(481, v - 532) ** 2 * 4641 * 100) / 0x40000000; assert.ok(Math.abs(egPercent(v) - x) <= 1, `${v}: ${egPercent(v)} ${x}`); }
  assert.deepEqual([0, 64, 192, 256, 320].map(lfoSync), ['4', '2', '3/4', '1/2', '3/8']);
  const [arp, , chord, , poly] = P.DEPTH.map(([, f]) => f); assert.deepEqual([78, 79, 234, 235, 936, 937].map(arp), ['MANUAL 1', 'MANUAL 2', 'RISE 1', 'RISE 2', 'RANDOM 2', 'RANDOM 3']); assert.deepEqual([366, 438, 439, 585, 586, 950, 951].map(chord), ['m7', 'm7', '7', '7sus4', 'Maj7', 'mMaj7', 'Maj7b5']); assert.deepEqual([255, 256, 1023].map(poly), ['Poly', 'Duo 0', 'Duo 1023']);
});

test('settings that share a control change follow the chosen type; the panel is followed', async () => {
  const d = P.initProgram(), ctx = { channel: 0 }, at = (cc) => P.byCC(cc, d)?.key; P.put(d, 'engine', 1); P.put(d, 'modtype', 3);
  assert.deepEqual([at(103), at(54), at(104), at(96)], ['vpm', 'vshape', 'vshift', 'phaser']);
  const seen = program.params.filter((p) => /^Multi/.test(p.group) && !shown(p, d).hidden).map((p) => p.key); assert.ok(seen.includes('vp0') && !seen.includes('nshape') && !seen.includes('up0'));
  assert.equal(program.receive([0xb0, 63, 5], d, ctx), null); assert.equal(readParam(program.receive([0xb0, 43, 62], d, ctx), by('cutoff')), 501); assert.equal(readParam(program.receive([0xb0, 44, 62], d, ctx), by('resonance')), 496, 'low bits count once');
  assert.equal(program.receive([0xb1, 43, 10], d, ctx), null); assert.equal(program.receive([0xb0, 43, 127], d, ctx).length, 1024);
  for (const x of [[99, 0], [98, 0x3f]]) assert.equal(program.receive([0xb0, ...x], d, ctx), null); assert.equal(readParam(program.receive([0xb0, 6, 120], d, ctx), by('level')), 132);
  // the kinds of the six user settings give their texts while the names are not read
  P.put(d, 'engine', 2); d[149] = 0b0100; d[142] = 40; assert.equal(formatParam(shown(by('up0'), d), 40), '40%'); assert.equal(formatParam(shown(by('up1'), d), 40), '-60'); d[148] = 0b10; assert.equal(formatParam(shown(by('up4'), d), 40), '41');
});

test('the sequence: eight notes a step, lanes of five points of 1024', () => {
  const d = P.initProgram(), at = (s) => 190 + 52 * s; P.put(d, 's3n7', 72); assert.deepEqual([d[at(3) + 7], d[at(3) + 15], d[at(3) + 23] & 128], [72, 100, 128]); assert.equal(d[170], 1 << 3);
  P.put(d, 'm1id', 42); P.put(d, 'm1s4', 0x155); P.put(d, 'm1e4', 0x3fe); const o = at(4) + 31; assert.deepEqual([d[176] & 3, d[177]], [3, 42]); assert.deepEqual([...d.slice(o, o + 7)], [0x55, 0x55, 0x55, 0x55, 0xff, 0x55, 2]); assert.equal(d[184], 1 << 4); assert.equal(readParam(d, by('m1x4')), 0x155);
  P.put(d, 'm2id', 18); assert.equal(shown(by('m2s0'), d).format(2), 'SAW'); P.put(d, 'swing', -75); assert.equal(d[168], 0); P.put(d, 'bpm', 1234); assert.equal(d[164] | d[165] << 8, 1234);
  const old = P.initProgram(); old.set([0x53, 0x45, 0x51, 0x44], 160); const x = program.fromSyx([M.edit(0, old)]); assert.deepEqual([...x.slice(160, 164)], [0x53, 0x51, 255, 255], 'a program of system 1');
});

test('opening, storing one place', async () => {
  const { api, ctx, st, sent } = demo(), s = program.slots, d = await s.fetch(api, 4, 5); assert.deepEqual(sent.slice(0, 3).map((m) => [...m]), [[0xb0, 0, 0], [0xb0, 32, 4], [0xc0, 5]]); assert.equal(st.current, 405); same(st.edit, d, 'edit buffer');
  const near = Uint8Array.from(st.program(10)), x = P.initProgram('NEW'); api.send(s.store(0, 11, ctx, x)); assert.equal(await s.stored(api, 0, 11, x), true); same(st.program(10), near, 'before'); same(st.edit, d, 'the edit buffer stays');
  def.gapAfter(M.programReq(0, 3)); const wait = def.gapAfter(Uint8Array.of(0xb0, 32, 1)); assert.ok(wait > 2000 && wait <= 2200);
});

test('global settings, tunings', async () => {
  const { api, ctx, st } = demo(), g = await global.fetch(api); inRange(global, g); fill(global, g); g[16] = 0; api.send(global.sendAll.build(g, ctx)); same(st.global, g, 'global'); g[61] = 0; assert.equal(readParam(g, P.GLOBAL_BY.get('scope')), 2, '0 is Enable too');
  const u = demo(); for (const o of [scale, octave]) { o.target.set(3); const t = fill(o, o.init()); u.api.send(o.sendAll.build(t, u.ctx)); same(await o.fetch(u.api), t, o.key); }
});

test('messages: names, damaged and foreign ones, the ones never sent', () => {
  const p = M.program(0, 7, P.initProgram('Hello')), head = [0xf0, 0x42, 0x30, 0, 1, 0x51]; assert.equal(def.describe(p), 'minilogue xd program 008 "Hello"'); assert.match(def.describe([0xb0, 54, 64]), /Multi Engine: Shape \/ Mod Depth = 64/);
  const broken = P.initProgram(); broken[157] = 0; assert.equal(parse(M.edit(0, broken)).good, false); assert.match(def.skipOnSend(M.edit(0, broken)), /incomplete/); assert.equal(def.skipOnSend(p), null);
  assert.match(def.skipOnSend([...head, 0x4a, 4, 0, 0xf7]), /page User units/); for (const fn of [0x1b, 0x1d, 0x1e, 0x47, 0x48, 0x49, 0x60, 0x61, 0x78]) assert.match(def.skipOnSend([...head, fn, 0, 0, 0xf7]), /unknown/, fn.toString(16));
  for (const o of [mini, pro]) { assert.equal(def.recognise(o._logue.M.edit(0, o.objects[0].init())), false); assert.equal(o.recognise(p), false); }
  assert.equal(def.fullDump.length, 513 + 48); const { ctx, one } = demo(); for (const s of [...def.fullDump.slice(0, 20), ...def.fullDump.slice(-48)]) assert.ok(one(s.bytes(ctx)).some(s.accept), s.label);
  for (const port of ['minilogue xd _ SOUND', 'MIDIOUT2 (minilogue xd)']) { assert.match(port, def.ports.output); assert.doesNotMatch(port, mini.ports.output); }
  assert.equal(def.describeIdentity([0xf0, 0x7e, 0, 6, 2, 0x42, 0x51, 1, 0, 0, 2, 0, 10, 0, 0xf7]), 'Korg minilogue xd (OS 2.10)');
});

test('files of the Sound Librarian: one program, a library, others refused', async () => {
  const a = P.initProgram('One'), f = programFile(a); assert.deepEqual((await programsOf(f)).map((p) => [p.n, P.nameAt(p.data)]), [[0, 'One']]); assert.equal(fileKind.identify(f, 'One.mnlgxdprog').name, 'One');
  const lib = zipBytes([3, 1].map((n) => ({ name: `Prog_00${n}.prog_bin`, bytes: P.initProgram(`N${n}`) }))); assert.deepEqual((await fileKind.patches(lib)).map((p) => [p.slot, p.name]), [['002', 'N1'], ['004', 'N3']]);
  assert.equal(await def.readFile('x', zipBytes([{ name: 'Prog_000.prog_bin', bytes: new Uint8Array(1024) }])), null); assert.equal(fileKind.identify(zipBytes([{ name: 'a.txt', bytes: new Uint8Array(3) }]), 'a'), null); await assert.rejects(programsOf(new Uint8Array(9)), /Not a minilogue xd/);
});

test('translators: own sounds exactly, others within range', () => {
  const { st } = demo(), d = fill(program, Uint8Array.from(st.program(7)));
  same(program.fromCommon(JSON.parse(JSON.stringify(program.toCommon(d))), P.initProgram()).data, d, 'own');
  const bare = (x, o = program) => { const y = o.toCommon(x); delete y.extra; return JSON.parse(JSON.stringify(y)); }, about = (a, b, w) => assert.ok(Math.abs(a - b) < 0.03, `${w} ${a} ${b}`);
  for (let i = 0; i < 200; i++) {
    const x = fill(program, P.initProgram(`N${i}`)); P.put(x, 'mlevel', 0); const a = bare(x), r = program.fromCommon(a, P.initProgram()); inRange(program, r.data); const z = bare(r.data);
    assert.deepEqual([z.name, z.voice.mode, z.osc.map((o) => o.wave), z.osc[1].sync, z.filter.keyTrack, z.mix.ring, Object.keys(z.effects ?? {}).sort()], [a.name, a.voice.mode, a.osc.map((o) => o.wave), a.osc[1].sync, a.filter.keyTrack, a.mix.ring, Object.keys(a.effects ?? {}).sort()], String(i));
    about(z.filter.cutoff, a.filter.cutoff, 'cutoff'); about(z.filter.envDepth, a.filter.envDepth, 'eg'); about(z.pitch.envDepth, a.pitch.envDepth, 'pitch eg'); about(z.pitch.lfo1, a.pitch.lfo1, 'lfo'); about(z.osc[1].level, a.osc[1].level, 'level'); about(z.amp.env.decay, a.amp.env.decay, 'amp');
  }
  for (const o of [mini, pro]) { const p = o.objects[0], sim = o.simulate().state; for (let i = 0; i < 30; i++) inRange(program, program.fromCommon(bare(sim.programs[i], p), P.initProgram()).data); for (let i = 0; i < 10; i++) assert.ok(p.fromCommon(bare(st.program(i)), p.init()).data.length); }
});

test('user units: names, loading with the old one kept, checked first', async () => {
  const { api, ctx, st, sent } = demo(), said = [], kept = [], host = { value: {}, update(v) { Object.assign(this.value, v); } }, writes = () => sent.filter((m) => m[6] === 0x4a).length, g = Object.assign(api.g, { host: { device: host }, setBusy() {}, error: (e) => { throw e; } });
  Object.defineProperty(ctx, 'settings', { get: () => host.value }); api.toast = (t) => said.push(t); assert.equal(await def._logue.userUnits(api), true); assert.match(said.at(-1), /^5 user/); assert.ok(sent.every((m) => m[6] === 0x19 || m[6] === 0x1a));
  const d = P.initProgram(); P.put(d, 'engine', 2); const view = (k) => ({ ...by(k), ...by(k).dynamic(d, ctx) }); assert.equal(view('user').options[0][1], 'User 1: Demo Waves'); assert.deepEqual([view('up1').label, view('up1').format(50)], ['Spread', '-50%']); assert.equal(view('delay').options[13][1], 'User 2: Demo Echo');
  const u = demoUnit(2, 'Echo 2', [], 400, 2), o = { keep: (x) => kept.push(x), ask: () => true }, f = UNITS.fileOf(u); assert.match(f.name, /\.mnlgxdunit$/); assert.deepEqual(await UNITS.unitOf(f.bytes), u);
  assert.deepEqual(await pro._logue.UNITS.unitOf(f.bytes), u, 'the prologue takes it'); await assert.rejects(UNITS.unitOf(pro._logue.UNITS.fileOf(demoUnit(2, 'P', [], 64, 1)).bytes), /for the prologue, not for the minilogue xd/); await assert.rejects(UNITS.loadUnit(g, 0, 4, 0, u, o), /delays/); assert.equal((await UNITS.loadUnit(g, 0, 2, 1, u, { ...o, ask: () => false })).loaded, false); assert.equal(writes(), 0);
  assert.ok((await UNITS.loadUnit(g, 0, 2, 1, u, o)).loaded); assert.deepEqual(st.units.get('2.1'), u); assert.equal(kept.length, 2); assert.equal(writes(), 1);
});
test('a store keeps the program it replaces, once', async () => {
  const sim = def.simulate(), { M, parse, P } = def._logue, put = [], api = { ctx: { channel: 0 }, confirm: async () => false, g: { entry: { id: 'x' }, client: { request: async (q, o) => { for (const r of sim.handle(Uint8Array.from(q)) ?? []) if (o.match(null, r)) return { raw: r }; throw new Error('no answer'); } }, host: { library: { put: async (x) => put.push(x) } } } };
  const msgs = [M.program(0, 7, P.initProgram('New'))]; assert.equal(await def.beforeWrite(api, msgs), true); assert.equal(put.length, 1); const m = parse(put[0].bytes); assert.equal(m.n, 7); assert.notEqual(P.nameAt(m.data), 'New'); assert.equal(await def.beforeWrite(api, msgs), true); assert.equal(put.length, 1);
  api.g.loadedKeys = new Set(); api.g.client.request = async () => { throw new Error('no answer'); }; assert.equal(await def.beforeWrite(api, msgs), false); api.g.can = () => false; assert.equal(await def.beforeWrite(api, msgs), true, 'nothing can be read over this connection: the store asked already');
});
test('the Head Library reads its files when they are dropped, alone and inside a ZIP', async () => {
  const one = programFile(P.initProgram('Dropped')), two = zipBytes([4, 9].map((n) => ({ name: `Prog_00${n}.prog_bin`, bytes: P.initProgram(`In ${n}`) }))), drop = async (name, bytes) => { const r = await importFiles([{ name, blob: new Blob([bytes]) }]); return r.patches.map((p) => [p.device.id, p.name]); };
  const id = 'korg-minilogue-xd'; assert.deepEqual(await drop('a.mnlgxdprog', one), [[id, 'Dropped']]); assert.deepEqual(await drop('b.mnlgxdlib', two), [[id, 'In 4'], [id, 'In 9']]); assert.deepEqual(await drop('all.zip', zipBytes([{ name: 'x/a.mnlgxdprog', bytes: one }, { name: 'x/b.mnlgxdlib', bytes: two }])), [[id, 'Dropped'], [id, 'In 4'], [id, 'In 9']]);
});
