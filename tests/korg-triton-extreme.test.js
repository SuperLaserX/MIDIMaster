// Korg TRITON Extreme (korg-triton-extreme.js, built by korg-triton-def.js from the TRITON Extreme model): what is its own
// beside the TRITON STUDIO: banks H-N, Valve Force and the mark (6E 00 02) its dumps need, the sample banks in ROM, byte 8 of
// its files, no audio tracks, USB; against the simulator, and its parameters against the OS 1.0.6's own setters and effect
// texts, run in an SH-3 interpreter (re/korg/tn; skipped where absent). No TRITON Extreme here: nothing in this file was
// checked on a unit.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { installFakeDom } from './helpers/fakedom.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import def, { _test as T } from '../js/devices/defs/korg-triton-extreme.js';
import studio from '../js/devices/defs/korg-triton-studio.js';
import { midiFor } from '../js/devices/defs/korg-triton-midi.js';
import { commandsFor } from '../js/devices/defs/korg-triton-commands.js';
import { objectsFor } from '../js/devices/defs/korg-triton-objects.js';
import { libraryFor } from '../js/devices/defs/korg-triton-library.js';
import * as SEQ from '../js/devices/defs/korg-triton-seq.js';
import { simFor } from '../js/devices/defs/korg-triton-sim.js';
import { banksFor, withValveDefaults, TRITON_EXTREME, TRITON_STUDIO, TRITON } from '../js/devices/defs/korg-triton-model.js';
import { pcgFor } from '../js/devices/defs/korg-triton-pcg.js';
import { deviceFamily } from '../js/devices/families.js';
import { loadDef } from '../js/devices/registry.js';

const rp = readParam;
let restore;
before(() => { restore = installFakeDom(); });
after(() => restore?.());

const M = midiFor(TRITON_EXTREME);
const O = objectsFor(TRITON_EXTREME);
const L = libraryFor(TRITON_EXTREME);
const S = { ...SEQ, ...SEQ.seqFor(TRITON_EXTREME) };
const SIM = simFor(TRITON_EXTREME);
const K = banksFor(TRITON_EXTREME);
const { readPcg, writePcg } = pcgFor(TRITON_EXTREME);
const { msg, unit } = M;
const DATA = TRITON_EXTREME.data;
const RE = (f) => new URL(`../re/korg/tn/${f}`, import.meta.url);
const file = (f) => fs.readFileSync(RE(f));
const ctx = { deviceId: 0, channel: 0, data: {}, names: {}, entry: { id: 'korg-triton-extreme' } };
const obj = (k) => def.objects.find((o) => o.key === k);
const U = (m) => Uint8Array.from(m);
const bytes = (d) => Array.from(d);
const answer = (sim, m) => { const r = (sim.handle(U(m)) || []).filter((x) => x[0] === 0xf0); return r.length ? r[r.length - 1][4] : null; };
const refusal = (sim, m) => { const r = sim.handle(U(m)); return [r[0][4], r[0][5]]; };
const param = (k, group, label) => T.PARAMS[k].find((p) => p.group === group && p.label === label && !p.spare);
const part = (k, t, label) => T.PARAMS[k].find((p) => p.section === `t${t}` && p.label === label);
const setName = (d, name, at = 0) => { d.set([...name.padEnd(16)].map((c) => c.charCodeAt(0)), at); return d; };
/** A page api over the simulator: requests answered at once, sends handed on. */
function fakeApi(sim) {
  const client = {
    async request(b, { match }) {
      const out = (sim.handle(U(b)) || []).filter((x) => x[0] === 0xf0).map(U);
      const hit = out.find((r) => match(null, r));
      if (!hit) throw new Error('no reply');
      return { raw: hit };
    },
    async send(b) { sim.handle(U(b)); },
    s: { replyBps: 200000, timeout: 100 },
  };
  const g = { client, def, setBusy() {}, objectData: {}, setObjectData(o, d) { g.objectData[o] = d; } };
  return { ctx, g, toast() {}, send: (list) => { for (const m of list) sim.handle(U(m)); } };
}
/** What a page does with one change: the data written, the messages sent to the unit. */
function edit(sim, key, d, p, v) {
  writeParam(d, p, v);
  const c = { ...ctx, data: { [key]: d } };
  const out = p.send ? p.send(v, c) : obj(key).sendParam(p, v, d, c);
  for (const m of out || []) assert.ok([0x23, 0x40].includes(answer(sim, m)), `${p.label}: ${def.describe(U(m))}`);
  return (out || []).map((m) => m[4]);
}

const songOf = (name, fill = 0) => { const d = SIM.initMulti(name); d[3992] = fill; d[3995] = fill; return d; };
/** Every SysEx answer of the simulator to a message. */
const replies = (sim, m) => (sim.handle(U(m)) || []).filter((x) => x[0] === 0xf0).map(U);

const VALVE = { 34: 3, 58: 10, 59: 20, 82: 30, 83: 40, 106: 50, 107: 6, 130: 70, 131: 80 };
/** A sound with the tube on and every one of its settings away from the defaults. */
const tube = (d) => { for (const [at, v] of Object.entries(VALVE)) d[at] = v; return d; };
const tubeOf = (d) => Object.keys(VALVE).map((at) => d[at]);
const ON = Object.values(VALVE);
const DEFAULTS = [2, 127, 0, 64, 127, 64, 0, 0, 0];

test('TRITON Extreme: registered, a workstation, identity 50 / 3D, 46, 4F', async () => {
  assert.equal(await loadDef('korg-triton-extreme'), def);
  assert.equal(deviceFamily({ id: 'korg-triton-extreme', type: 'syn' }), 'workstation');
  const reply = (member) => U([0xf0, 0x7e, 0x02, 0x06, 0x02, 0x42, 0x50, 0x00, member, 0x00, 0x00, 0x00, 0x00, 0x01, 0xf7]);
  for (const m of [0x3d, 0x46, 0x4f]) assert.equal(def.identity(reply(m)), true);
  for (const m of [0x05, 0x1c, 0x25]) assert.equal(def.identity(reply(m)), false);
  assert.equal(studio.identity(reply(0x3d)), false);
  const [r] = def.simulate().handle([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]);
  assert.deepEqual([r[8], ...r.slice(9, 13)], [0x3d, 0, 0, 0, 1], 'version 1.0.6 as the OS sends it');
  assert.equal(def.describeIdentity(reply(0x3d)), 'Korg TRITON Extreme (global channel 3)');
  assert.ok(def.unitSetup.some((x) => x.required && /Exclusive/.test(x.name)));
  assert.match(def.unitSetup.find((x) => x.name === 'MIDI Clock').value, /External USB/);
  for (const x of def.unitSetup) assert.ok(x.need.length <= 80, x.need);
});

test('TRITON Extreme: objects, banks, numbers and names', () => {
  assert.deepEqual(def.objects.map((o) => [o.key, o.size]), [['program', 540], ['mossprogram', 604], ['combination', 448], ['multi', 4476], ['cuelist', 220], ['global', 870], ['drumkit', 4112], ['arppattern', 320], ['master', 24]]);
  const FURTHER = [...'HIJKLMN'];
  const s = obj('program').slots;
  assert.deepEqual(s.banks.map(([, l]) => l.split(' ')[0]), ['A', 'B', 'C', 'D', 'E', ...FURTHER, 'G', ...Array.from({ length: 9 }, (_, i) => `g(${i + 1})`), 'g(d)']);
  assert.deepEqual([s.slotLabel(0, 0), s.slotLabel(6, 0), s.slotLabel(12, 127), obj('mossprogram').slots.slotLabel(5, 7)], ['A000', 'H000', 'N127', 'F007']);
  assert.deepEqual(obj('combination').slots.banks.map(([, l]) => l), ['A', 'B', 'C', 'D', 'E', ...FURTHER]);
  assert.deepEqual([K.combiLabel(4, 1), K.combiLabel(5, 0), K.combiLabel(11, 127)], ['E001', 'H000', 'N127']);
  assert.deepEqual([0, 16, 112, 128, 143, 144].map((i) => K.kitLabel(i)), ['000(A/B)', '016(H)', '112(N)', '128(User)', '143(User)', '144(GM)']);
  assert.deepEqual([4, 5, 205, 316, 317, 511].map((i) => K.arpLabel(i)), ['P004', 'U000(A/B)', 'U200(H)', 'U311(N)', 'U312(User)', 'U506(User)']);
  assert.deepEqual([K.bankSelect(5), K.bankSelect(6), K.bankSelect(12), K.combiBankSelect(5), K.combiBankSelect(11)], [[0, 5], [0, 8], [0, 14], [0, 8], [0, 14]]);
  const said = JSON.stringify(def.objects.map((o) => [o.note, o.label, o.page, o.sendAll?.title, (o.actions || []).map((a) => [a.label, a.title]), o.slots?.note, o.sections])) + JSON.stringify([def.requests.map((r) => r.label), def.templates.map((t) => t.label), def.fullDump.map((x) => [x.request, x.group])]);
  const wrong = /.{0,30}(EXB-[A-H]\b|EXB prog|EXB comb|EXB-PCM|[IE]-[A-H]\b|Audio track|TRITON STUDIO|TRITON-Rack|\bDisk\b).{0,20}/.exec(said);
  assert.equal(wrong?.[0], undefined);
});

test('TRITON Extreme: the sample banks in the unit\'s order, with their names', () => {
  const bank = T.PARAMS.program.find((x) => x.offset === 0xe8);
  assert.deepEqual(bank.options.map(([, l]) => l), ['ROM', 'RAM', 'Piano', 'New1', 'New2', 'Best', 'OrchS', 'OrchB', 'Vint', 'Synth']);
  assert.deepEqual(bank.options.map(([v]) => v), [0, 1, 9, 13, 12, 11, 7, 8, 6, 10]);
  const d = SIM.initProgram();
  const ms = param('program', 'OSC1', 'High Multisample');
  for (const [id, { ms: names }] of Object.entries(DATA.SAMPLE_BANKS)) {
    if (!names) continue;
    d[0xe8] = Number(id); d[0xea] = 0; d[0xeb] = 0;
    assert.deepEqual(ms.dynamic(d, ctx).options.map(([, l]) => l.slice(5)), names, `bank ${id}`);
  }
  const kit = SIM.initKit();
  const [high, sample] = ['High Drumsample Bank', 'High Drumsample'].map((c) => T.PARAMS.drumkit.find((p) => p.note === 36 && p.column === c));
  const [id, own] = Object.entries(DATA.SAMPLE_BANKS).find(([, b]) => b.ds);
  writeParam(kit, high, Number(id)); writeParam(kit, sample, 2);
  assert.equal(sample.dynamic(kit, ctx).options.find(([v]) => v === 2)[1], `002: ${own.ds[2]}`);
  assert.match(obj('drumkit').kit.maps(kit)[0].kit.notes[36].label, new RegExp(own.ds[2].replace(/[^\w ]/g, '.')));
  writeParam(kit, high, 1);
  assert.equal(sample.dynamic(kit, ctx).max, 3999, 'RAM drumsamples 0000-3999');
});

test('TRITON Extreme: Valve Force needs its mark: every way a sound goes to the unit has it', async () => {
  const sim = def.simulate();
  const api = fakeApi(sim);
  // without the mark the unit puts its defaults in; another message between them undoes it
  sim.handle(U(msg.program(ctx, tube(SIM.initProgram('Bare')))));
  assert.deepEqual(tubeOf(sim.state.prog), DEFAULTS);
  for (const m of [msg.valveFollows(ctx), msg.modeRequest(ctx), msg.program(ctx, tube(SIM.initProgram()))]) sim.handle(U(m));
  assert.deepEqual(tubeOf(sim.state.prog), DEFAULTS);
  assert.deepEqual(bytes(msg.valveFollows(ctx)), [0xf0, 0x42, 0x30, 0x50, 0x6e, 0, 2, 0xf7]);
  // the page's Send, and a stored program and combination
  for (const [key, at, table] of [['program', 12, 'programs'], ['combination', 11, 'combis']]) {
    const d = tube(key === 'program' ? SIM.initProgram('Tube') : SIM.initCombi('Tube'));
    for (const m of obj(key).sendAll.build(d, { ...ctx, data: { [key]: d } })) sim.handle(U(m));
    assert.deepEqual(tubeOf(key === 'program' ? sim.state.prog : sim.state.combi), ON, key);
    for (const m of obj(key).slots.store(at, 7, ctx, d)) sim.handle(U(m));
    assert.deepEqual(bytes(sim[table][at][7]), bytes(d), key);
    assert.deepEqual(bytes(await obj(key).slots.fetch(api, at, 7)), bytes(d));
    // the .syx export and import, and the Branch Library
    const file = obj(key).toSyx(d, ctx).map(U);
    assert.deepEqual(file.map((m) => m[4]), [0x6e, key === 'program' ? 0x40 : 0x49]);
    assert.deepEqual(bytes(obj(key).fromSyx(file)), bytes(d));
    assert.deepEqual(tubeOf(obj(key).fromSyx(file.slice(1))), DEFAULTS, 'without the mark: as the unit would take it');
    const other = def.simulate();
    for (const m of file.flatMap((x) => def.rewriteOnSend(x, ctx) || [x])) if (!def.skipOnSend(U(m))) other.handle(U(m));
    assert.deepEqual(tubeOf(key === 'program' ? other.state.prog : other.state.combi), ON);
    const got = replies(sim, key === 'program' ? msg.programsRequest(ctx, M.KIND.bank, at) : msg.combisRequest(ctx, M.KIND.bank, at));
    assert.deepEqual(got.map((m) => m[4]), [0x6e, key === 'program' ? 0x4c : 0x4d]);
    const items = def.libraryItems(got, ctx);
    assert.equal(items.length, 128);
    assert.deepEqual(items[7].msgs.map((m) => m[4]), [0x6e, got[1][4]]);
    for (const m of items[7].msgs) other.handle(U(m));
    assert.deepEqual(tubeOf(other[table][at][7]), ON);
    assert.deepEqual(tubeOf(def.libraryItems(got.slice(1), ctx)[7].single), DEFAULTS);
  }
  for (const m of [msg.valveFollows(ctx), msg.songsFollow(ctx)]) assert.doesNotMatch(def.describe(U(m)), /undefined|unknown/i);
});

test('TRITON Extreme: a change of the tube on the page is one parameter change', () => {
  const sim = def.simulate();
  const d = U(sim.state.prog);
  T.keep('program', d); unit.mode = 3; sim.state.mode = 3;
  for (const [label, v] of [['Valve Force', 1], ['Placement', 0], ['Input Trim', 90], ['Ultra Boost', 91], ['Tube Gain', 92], ['Output Level', 93]]) assert.deepEqual(edit(sim, 'program', d, param('program', 'Valve Force', label), v), [0x41], label);
  assert.deepEqual([d[34], d[58], d[59], d[82], d[83]], [1, 90, 91, 92, 93]);
  assert.deepEqual(bytes(sim.state.prog), bytes(d));
  const P = param('program', 'Valve Force', 'Placement');
  assert.deepEqual(P.options.map(([, l]) => l), ['Insert (Use 3/4 BUS)', 'Final']);
  assert.ok(param('combination', 'Post Valve Force Mixer', 'Ctrl Ch') && !param('program', 'Post Valve Force Mixer', 'Ctrl Ch'));
  // the knobs' third row, on the realtime page: the unit's NRPNs
  const rt = obj('master').params.find((p) => p.label === 'Knob 2-C: Tube Gain');
  assert.deepEqual(rt.send(5, { ...ctx, deviceId: 2 }), [[0xb2, 0x63, 0], [0xb2, 0x62, 0x13], [0xb2, 0x06, 5]]);
  assert.equal(obj('master').init().length, 24);
});

test('TRITON Extreme: Copy Valve Force', () => {
  const { copyValve } = commandsFor(TRITON_EXTREME);
  const src = tube(SIM.initProgram());
  const at = (d) => tubeOf(d);
  assert.deepEqual(at(copyValve(SIM.initProgram(), src, 'all')), ON);
  assert.deepEqual(at(copyValve(SIM.initProgram(), src, 'controller')), [2, 10, 20, 30, 40, 64, 0, 0, 0]);
  assert.deepEqual(at(copyValve(SIM.initProgram(), src, 'placement')), DEFAULTS, 'Final to Final: nothing else goes');
  src[34] = 1; // Insert
  assert.deepEqual(at(copyValve(SIM.initProgram(), src, 'placement')), [0, 127, 0, 64, 127, 50, 6, 70, 80]);
  const combi = SIM.initCombi();
  assert.equal(copyValve(combi, src, 'all')[35], combi[35], 'the control channel stays');
  for (const k of ['program', 'mossprogram', 'combination', 'multi']) assert.ok(obj(k).actions.some((a) => a.label === 'Copy Valve Force'), k);
  assert.ok(!studio.objects[0].actions.some((a) => a.label === 'Copy Valve Force'));
});

test('TRITON Extreme: a song dump is four messages (6E 2, 6E 1, 48, 6F)', async () => {
  const sim = def.simulate();
  const song = tube(songOf('Two', 7)); song[35] = 3;
  sim.state.seq = S.buildSeq([{ n: 2, record: song, events: new Uint8Array(20) }, { n: 0, record: songOf('Zero', 9) }], { current: 2 });
  const got = replies(sim, msg.seqRequest(ctx));
  assert.deepEqual(got.map((m) => [m[4], m[4] === 0x6e ? m[6] : 0]), [[0x6e, 2], [0x6e, 1], [0x48, 0], [0x6f, 0]]);
  assert.equal(got[1].length, 8, 'a byte shorter than the STUDIO\'s');
  const api = fakeApi(sim);
  const d = Uint8Array.from(await obj('multi').fetch(api));
  assert.deepEqual([O.nameOf(d), d[3992], d[35], ...tubeOf(d)], ['Two', 7, 3, ...ON]);
  sim.state.log.length = 0;
  setName(d, 'Named');
  obj('multi').sendAll.build(d, { ...ctx, data: { multi: d } });
  await T.seqIdle();
  assert.equal(T.seqJob.last.ok, true, T.seqJob.last.text);
  assert.deepEqual(sim.state.log.map((m) => m[4]).slice(-4), [0x6e, 0x6e, 0x48, 0x6f]);
  const back = S.multiRecord(sim.state.seq, 2);
  assert.deepEqual([O.nameOf(back), back[35], ...tubeOf(back)], ['Named', 3, ...ON]);
  // the Branch Library: one entry with its four messages; the mode goes first and the mark again behind it
  const items = def.libraryItems(got, ctx);
  assert.deepEqual(items.map((x) => [x.object, x.msgs.length]), [[null, 4], ['multi', 0], ['multi', 0]]);
  assert.deepEqual(tubeOf(items[1].single), ON);
  const out = got.flatMap((m) => def.rewriteOnSend(m, ctx) || [m]);
  assert.deepEqual(out.map((m) => m[4]), [0x6e, 0x4e, 0x6e, 0x6e, 0x48, 0x6f]);
  const other = def.simulate();
  for (const m of out) other.handle(U(m));
  assert.deepEqual(other.state.seq, S.relocate(S.joinSeq(M.dumpData(got[2]), M.dumpData(got[3]))));
  // without the mark every song gets the defaults (any other message first: the song dumps leave an earlier mark standing)
  other.handle(U(msg.modeRequest(ctx)));
  for (const m of got.slice(1)) other.handle(U(m));
  const bare = S.multiRecord(other.state.seq, 2);
  assert.deepEqual([bare[35], bare[3992], ...tubeOf(bare)], [16, 7, ...DEFAULTS]);
  assert.deepEqual(tubeOf(def.libraryItems(got.slice(1), ctx)[1].single), DEFAULTS);
  // no audio tracks: neither a tab nor a parameter; their bytes are kept
  assert.ok(!obj('multi').sections.some((s) => /Audio/.test(s.key)) && !T.PARAMS.multi.some((p) => p.offset >= 4376));
  assert.ok(part('multi', 15, 'Tone Adjust 6 Value'));
});

test('TRITON Extreme: the client puts nothing between the marks, the dump and the 6F', async () => {
  const order = [];
  const client = { send: async (b) => { order.push(b[4]); }, request: async (b) => { order.push(b[4]); await new Promise((f) => setTimeout(f, 1)); return { raw: [0xf0, 0x42, 0x30, 0x50, 0x23, 0xf7] }; } };
  const image = S.buildSeq([{ n: 1, record: songOf('One', 1) }]);
  const run = L.sendInTurn({ g: { client } }, commandsFor(TRITON_EXTREME).seqMessages(ctx, image));
  assert.deepEqual(order, [0x6e, 0x6e, 0x48, 0x6f], 'all queued before the first answer');
  assert.equal(await run, 0);
  order.length = 0;
  const two = L.sendInTurn({ g: { client } }, [...obj('program').toSyx(SIM.initProgram(), ctx), ...obj('combination').toSyx(SIM.initCombi(), ctx)]);
  assert.deepEqual(order, [0x6e, 0x40], 'a mark with its dump, then the answer');
  assert.equal(await two, 0);
  assert.deepEqual(order, [0x6e, 0x40, 0x6e, 0x49]);
});

test('TRITON Extreme: the complete dump and the all data dump, sent back into another unit', () => {
  const sim = def.simulate();
  tube(sim.programs[12][9]); tube(sim.programs[5][3]); tube(sim.combis[11][5]);
  sim.state.seq = S.buildSeq([{ n: 1, record: tube(songOf('One', 1)) }]);
  const same = (unitB, what) => { for (const k of ['programs', 'combis', 'kits', 'arps']) assert.deepEqual(unitB[k], sim[k], `${what}: ${k}`); assert.deepEqual(unitB.state.seq, sim.state.seq, what); };
  const target = def.simulate();
  const labels = def.fullDump.map((s) => s.request);
  assert.ok(labels.includes('Bank H programs') && labels.includes('Bank N combinations') && !def.fullDump.some((s) => s.optional));
  const send = (to, m) => { if (def.skipOnSend(m)) return; for (const x of def.rewriteOnSend(m, ctx) || [m]) { const a = answer(to, x); assert.ok(a === 0x23 || (x[4] === 0x6e && a === null), def.describe(U(x))); } };
  for (const s of def.fullDump) {
    const got = replies(sim, def.requests.find((x) => x.label === s.request).bytes(ctx));
    for (const m of got) assert.ok(s.accept(m), s.request);
    if (typeof s.expect === 'function') assert.deepEqual([s.expect(got.slice(0, -1)), s.expect(got)], [false, true], s.request);
    if (got[0][4] !== 0x42) for (const m of got) send(target, m);
  }
  same(target, 'bank by bank');
  const all = replies(sim, msg.allDataRequest(ctx));
  assert.deepEqual(all.map((m) => m[4]), [0x6e, 0x6e, 0x50, 0x6f]);
  const again = def.simulate();
  for (const m of all) send(again, m);
  same(again, 'all data');
  const items = def.libraryItems(all, ctx);
  assert.deepEqual(tubeOf(items.find((x) => x.object === 'multi').single), ON);
  assert.deepEqual(tubeOf(items.find((x) => x.object === 'program' && x.key.endsWith(':12:9')).single), ON);
  // into a TRITON STUDIO: the marks stay out, its own song mark goes, no tube in the sounds it opens
  assert.match(studio.skipOnSend(all[0]), /Valve Force/);
  assert.equal(studio.rewriteOnSend(all[0], ctx), null);
  const TS = studio.simulate();
  for (const m of all) if (!studio.skipOnSend(m)) for (const x of studio.rewriteOnSend(m, ctx) || [m]) { const a = answer(TS, x); assert.ok(a === 0x23 || a === null); if (x[4] === 0x6e) assert.equal(x.length, 9); }
  assert.equal(O.nameOf(TS.programs[12][9]), 'Program N009');
  const there = studio.libraryItems(all, ctx).find((x) => x.object === 'program' && x.key.endsWith(':12:9')).single;
  assert.deepEqual(tubeOf(there), new Array(9).fill(0));
});

test('TRITON Extreme: PCG and .SNG files say in byte 8 that they have Valve Force; the others\' get the defaults', async () => {
  const sim = def.simulate();
  const api = { ...fakeApi(sim), confirm: async () => true };
  const items = [
    { object: 'program', bank: 12, index: 5, data: tube(SIM.initProgram('PCG Program')) }, { object: 'mossprogram', bank: 5, index: 6, data: tube(SIM.initMoss('PCG MOSS')) },
    { object: 'combination', bank: 11, index: 127, data: tube(SIM.initCombi('PCG Combi')) }, { object: 'drumkit', bank: 0, index: 143, data: SIM.initKit('PCG Kit') },
    { object: 'arppattern', bank: 0, index: 506, data: SIM.initArp('PCG Pattern') }, { object: 'global', bank: 0, index: 0, data: SIM.initGlobal() },
  ];
  const pcg = writePcg(items);
  assert.deepEqual(bytes(pcg.subarray(4, 10)), [0x50, 0, 0, 1, 1, 0]);
  const read = readPcg(pcg);
  assert.equal(read.from, 'TRITON Extreme');
  for (const it of items) assert.deepEqual(read.items.find((x) => x.object === it.object && x.bank === it.bank && x.index === it.index).data, it.data, it.object);
  const text = String.fromCharCode(...pcg.subarray(0, 0x400));
  for (const name of ['Bank N', 'Bank F', '128-143(User)', '312-506(User)']) assert.ok(text.includes(name), name);
  assert.ok(!/Bank [IE]-/.test(text));
  await def.files.find((x) => x.kind === 'korg-pcg').actions[1].run(api, { bytes: pcg, name: 'X.PCG' });
  assert.deepEqual(tubeOf(sim.programs[12][5]), ON);
  assert.deepEqual(tubeOf(sim.combis[11][127]), ON);
  // to and from a TRITON STUDIO
  const old = pcgFor(TRITON_STUDIO).writePcg([{ object: 'program', bank: 0, index: 0, data: simFor(TRITON_STUDIO).initProgram('Old') }]);
  assert.equal(old[8], 0);
  assert.deepEqual(tubeOf(readPcg(old).items[0].data), DEFAULTS);
  const there = pcgFor(TRITON_STUDIO).readPcg(pcg);
  assert.equal(there.from, 'TRITON Extreme');
  assert.deepEqual(tubeOf(there.items.find((x) => x.object === 'program' && x.name === 'PCG Program').data), new Array(9).fill(0));
  assert.match(there.dropped.join(), /Valve Force/);
  // .SNG
  const song = tube(songOf('Three', 3)); song[35] = 5;
  const image = S.buildSeq([{ n: 3, record: song, events: new Uint8Array(24) }]);
  const sng = S.writeSng(image);
  assert.deepEqual(bytes(sng.subarray(4, 9)), [0x50, 1, 1, 2, 1]);
  assert.deepEqual(S.readSng(sng).image, image);
  const TS = SEQ.seqFor(TRITON_STUDIO);
  assert.deepEqual(tubeOf(TS.multiRecord(TS.readSng(sng).image, 3)), new Array(9).fill(0));
  const theirs = S.readSng(TS.writeSng(TS.buildSeq([{ n: 3, record: simFor(TRITON_STUDIO).initMulti('Old') }])));
  const rec = S.multiRecord(theirs.image, 3);
  assert.deepEqual([rec[35], ...tubeOf(rec)], [0, ...DEFAULTS]);
});

test('TRITON Extreme: Korg\'s STUDIO preload opens with the tube at its defaults', { skip: !fs.existsSync(RE('files/STUDIO_PRELOAD.PCG')) }, () => {
  const r = readPcg(U(file('files/STUDIO_PRELOAD.PCG')));
  assert.equal(r.from, 'TRITON STUDIO');
  assert.deepEqual(r.dropped, []);
  assert.equal(r.items.length, 640 + 512 + 32 + 395 + 1);
  for (const x of r.items.filter((it) => it.object === 'program')) assert.deepEqual(tubeOf(x.data), DEFAULTS, x.name);
});

test('TRITON Extreme: translator round trips, and what the STUDIO and the TRITON lose', async () => {
  const triton = await loadDef('korg-triton');
  const INIT = { program: 'initProgram', mossprogram: 'initMoss', combination: 'initCombi', multi: 'initMulti', drumkit: 'initKit', arppattern: 'initArp' };
  const lost = (r) => JSON.stringify(r.report);
  for (const [key, make] of Object.entries(INIT)) {
    const d = SIM[make]('Round Trip');
    if (['program', 'mossprogram', 'combination', 'multi'].includes(key)) tube(d);
    if (key === 'multi') d[3992] = 4;
    const c = obj(key).toCommon(d);
    assert.equal(c.extra.model, 'korg-triton-extreme', key);
    assert.deepEqual(bytes(obj(key).fromCommon(c, SIM[make]()).data), bytes(d), key);
    for (const [there, model] of [[studio, TRITON_STUDIO], [triton, TRITON]]) {
      const o = there.objects.find((x) => x.key === key);
      const r = o.fromCommon(c, simFor(model)[make]());
      assert.equal(r.data.length, o.size, `${key} on ${model.name}`);
      if (d[34] === 3 && key !== 'drumkit' && key !== 'arppattern') { assert.match(lost(r), /Valve Force/); assert.deepEqual(tubeOf(r.data), new Array(9).fill(0), key); }
      if (key === 'multi') { assert.equal(/Tone Adjust/.test(lost(r)), model === TRITON); if (model === TRITON_STUDIO) assert.equal(r.data[3992], 4); }
      const back = obj(key).fromCommon(o.toCommon(r.data), SIM[make]());
      assert.equal(back.data.length, obj(key).size);
      if (['program', 'mossprogram', 'combination', 'multi'].includes(key)) assert.deepEqual(tubeOf(back.data), DEFAULTS, key);
    }
  }
  // a STUDIO song with an audio track's settings changed says so; one without does not
  const st = studio.objects.find((o) => o.key === 'multi');
  const song = simFor(TRITON_STUDIO).initMulti('Audio');
  assert.doesNotMatch(lost(obj('multi').fromCommon(st.toCommon(song), SIM.initMulti())), /audio track/);
  song[4464] = 90;
  assert.match(lost(obj('multi').fromCommon(st.toCommon(song), SIM.initMulti())), /audio tracks/);
  // the STUDIO has the Piano bank, not New1
  const p = SIM.initProgram('Bank'); p[0xe8] = 9; p[0xec] = 13;
  const r = studio.objects[0].fromCommon(obj('program').toCommon(p), simFor(TRITON_STUDIO).initProgram());
  assert.match(lost(r), /New1 bank/); assert.doesNotMatch(lost(r), /Piano bank/);
  assert.deepEqual(bytes(withValveDefaults('program', SIM.initProgram('X'))), bytes(SIM.initProgram('X')));
});

test('TRITON Extreme: USB and DIN', () => {
  const usb = def.link({ output: 'TRITON Extreme', input: 'TRITON Extreme' });
  const din = def.link({ output: 'MIDI Out 1', input: 'MIDI In 1' });
  assert.deepEqual([usb.key, din.key], ['usb', 'din']);
  assert.match(def.link({ output: 'TRITON Extreme', input: 'MIDI In 1' }).note, /different connections/);
  assert.match(usb.note, /External USB/);
  assert.match(din.note, /External MIDI/);
  const m = msg.modeRequest(ctx);
  assert.equal(def.gapAfter(U(m), { link: usb }), 0);
  assert.ok(def.gapAfter(U(m), { link: din }) > 0);
  assert.match(def.linkNeeds.reply, /USB/);
  assert.doesNotMatch(studio.linkNeeds.reply, /USB/);
  // the global page: the clocks as the unit names them, no mLAN, no SCSI
  const clock = T.PARAMS.global.find((p) => p.label === 'System Clock');
  assert.deepEqual(clock.options.map(([, l]) => l), ['Internal', 'S/P DIF']);
  assert.ok(!T.PARAMS.global.some((p) => /mLAN|SCSI|HDD|Sample Rate/.test(`${p.group} ${p.label}`)));
});

test('TRITON Extreme: every value has its text; enumerations are lists; no unmapped byte without a note', () => {
  let shown = 0;
  for (const [key, params] of Object.entries(T.PARAMS)) {
    const keys = new Set(params.map((p) => p.key));
    assert.equal(keys.size, params.length, `${key}: keys`);
    const o = obj(key);
    const d = o.init();
    for (const p of params) {
      if (p.hidden || p.spare || p.key.startsWith('kx')) continue;
      const q = { ...p, ...(p.dynamic?.(d, ctx) || {}) };
      if (q.hidden) continue;
      const v = rp(d, q);
      const text = q.options ? q.options.find(([x]) => x === v)?.[1] : q.format ? q.format(v) : String(v);
      assert.ok(text != null && !/\\x|undefined|NaN|\[object/.test(text), `${key} ${p.group} ${q.label} = ${v}: ${text}`);
      const bad = /\\x|undefined|NaN|\[object/;
      if (q.options) assert.ok(!q.options.some(([, l]) => bad.test(l)), `${key} ${p.group} ${q.label}: options`);
      else for (const x of [q.min, q.max]) if (q.format && Number.isFinite(x)) assert.ok(!bad.test(q.format(x)), `${key} ${p.group} ${q.label} = ${x}: ${q.format(x)}`);
      shown++;
    }
  }
  assert.ok(shown > 7500, `${shown} values`);
  // every value of every effect type, in IFX1
  let values = 0;
  for (let t = 0; t < DATA.EFFECTS.length; t++) {
    const d = SIM.initProgram();
    d[O.BLOCKS[0].type] = t;
    for (const p of T.PARAMS.program) {
      const q = p.fx === 'IFX1' && p.dynamic ? p.dynamic(d, ctx) : null;
      if (!q || q.hidden) continue;
      for (let v = q.min; v <= q.max; v++, values++) {
        const text = q.options ? q.options.find(([x]) => x === v)?.[1] : q.format ? q.format(v) : String(v);
        if (text == null || /[^ -~]|\\x|undefined|NaN/.test(text)) assert.fail(`effect ${t} ${q.label} = ${v}: ${text}`);
      }
    }
  }
  assert.ok(values > 250000, `${values} effect values`);
  for (const p of T.PARAMS.program.concat(T.PARAMS.mossprogram)) if (/AMS\d?$|Assign$|Waveform$/.test(p.label) && !p.spare && !p.fx && p.osc === undefined) assert.ok(p.options, `${p.group} ${p.label} is a list`);
});


test('TRITON Extreme: the writes are the OS\'s own setters (SH-3 interpreter)', { skip: !fs.existsSync(new URL('../re/korg/tn/extreme/work/rack_set41.json', import.meta.url)) }, () => {
  const J = JSON.parse(fs.readFileSync(new URL('../re/korg/tn/extreme/work/rack_set41.json', import.meta.url)));
  const INIT = { program: DATA.INIT_PROGRAM, moss: DATA.INIT_MOSS, combination: DATA.INIT_COMBI, multi: DATA.INIT_MULTI };
  const AUDIO = new Set(TRITON_STUDIO.data.SONG_EXTRA.filter((r) => r[2] !== 'Tone Adjust').map((r) => `${r[11]}:${r[12]}`));
  let audio = 0;
  const seen = {};
  for (const [k, init] of Object.entries(INIT)) {
    const params = T.PARAMS[k === 'moss' ? 'mossprogram' : k];
    const by = new Map(params.filter((p) => p.sg >= 0 && !p.spare && !p.fx && p.perf === undefined && p.osc === undefined).map((p) => [`${p.sg}:${p.si}`, p]));
    let values = 0;
    for (const [sg, si, , was, sets] of J[k]) {
      const types = [init[O.MOSS_TYPE_AT[0]], init[O.MOSS_TYPE_AT[1]]];
      let p = by.get(`${sg}:${si}`);
      if (!p && k === 'moss') {
        const t = DATA.MOSS_OSC.findIndex((o) => o[1] === sg);
        const d = U(init);
        for (const o of [0, 1]) {
          d[O.MOSS_TYPE_AT[0]] = o ? 0 : t; d[O.MOSS_TYPE_AT[1]] = o ? t : 0;
          const hit = params.find((q) => q.osc === o && String(q.address(d)) === `${sg},${si}`);
          if (hit) { p = hit; types[0] = d[O.MOSS_TYPE_AT[0]]; types[1] = d[O.MOSS_TYPE_AT[1]]; break; }
        }
      }
      if (!p && k === 'multi' && AUDIO.has(`${sg}:${si}`)) { audio++; continue; } // its OS kept the STUDIO's setters; no page has an audio track
      assert.ok(p, `${k} ${sg}:${si}: no parameter`);
      // the editor's own part: a new effect or oscillator type loads values, Voice Reserve is held at what is left
      if (p.fmt === 'fx' || O.MOSS_TYPE_AT.includes(p.offset) && k === 'moss') continue;
      for (const [v, change] of sets) {
        if (v === was) continue;
        if (/MS Bank$/.test(p.label) && !p.options.some(([x]) => x === v)) continue; // the setter stores any number; the pages have the ten banks
        if (k === 'moss' && p.label === 'Voice Assign Mode' && v > p.max) continue; // the setter stores a 3, which its page has no word for
        if (/^prog/.test(p.fmt) && v >> 7 === 5) continue; // bank F: refused without an EXB-MOSS board (0x0C169C24), and the interpreter has none
        const os = U(init);
        for (const [at, b] of change) os[at] = b;
        const mine = U(init);
        if (k === 'moss') { mine[O.MOSS_TYPE_AT[0]] = types[0]; mine[O.MOSS_TYPE_AT[1]] = types[1]; }
        if (p.label === 'Voice Reserve' && v > p.dynamic(mine).max) continue;
        writeParam(mine, p, v);
        if (k === 'moss') { mine[O.MOSS_TYPE_AT[0]] = init[O.MOSS_TYPE_AT[0]]; mine[O.MOSS_TYPE_AT[1]] = init[O.MOSS_TYPE_AT[1]]; }
        assert.deepEqual(bytes(mine), bytes(os), `${k} ${p.group} ${p.label} = ${v}`);
        values++;
      }
    }
    seen[k] = values;
  }
  assert.ok(seen.program > 1300 && seen.moss > 2700 && seen.combination > 1700 && seen.multi > 3800 && audio > 0, JSON.stringify([seen, audio]));
});


test('TRITON Extreme: every effect value is the text the OS draws (SH-3 interpreter)', { skip: !fs.existsSync(RE('extreme/work/rack_fxtexts.json')) }, () => {
  const J = JSON.parse(file('extreme/work/rack_fxtexts.json'));
  const DMOD = JSON.parse(file('triton/work/dmod_texts.json')).map((x) => x.replace(/: ?CC#(\d+)$/, '(CC#$1)'));
  // the display's column spaces, its bar and note characters, and the unit after a number go
  const NOTE = { 81: '1', 82: '1/2', 84: '1/8', 85: '1/16', 86: '1/32' };
  const plain = (t) => String(t ?? '').replace(/ note triplet$/, 'T').replace(/ note$/, '').replace(/^1\/1(?=T|$)/, '1').replace(/\\x(8[12456])(3?)/g, (_, c, x) => `${NOTE[c]}${x && 'T'}`).replace(/♩(3?)/g, (_, x) => `1/4${x && 'T'}`).replace(/\\x8[89ab]/g, '').replace(/\s+/g, '').replace(/^\+/, '').toLowerCase();
  const bare = (t) => plain(t).replace(/(db|cent|msec|ms|sec|(?<=\d)s|hz|khz|deg|rpm|%|bpm)$/, '');
  let same = 0;
  const other = [];
  for (let t = 1; t < 103; t++) {
    const d = SIM.initProgram();
    d[O.BLOCKS[0].type] = t;
    for (const p of T.PARAMS.program) {
      const q = p.fx === 'IFX1' && p.dynamic ? p.dynamic(d, ctx) : null;
      let os = q && !q.hidden && !q.readOnly ? J[`${t}.${p.si}`] : null;
      if (os?.[0] === 'None' && os[1] === 'Gate1') os = DMOD; // the pages open the popup's list, not the display function's
      if (!os || os.every((x) => !plain(x))) continue;
      for (let v = q.min; v <= q.max; v++) {
        const mine = q.options ? q.options.find(([x]) => x === v)?.[1] : q.format ? q.format(v) : String(v);
        const his = os[v - q.min];
        if (bare(mine) === bare(his)) same++; else other.push(`${t} ${q.label} ${v}: "${mine}" / "${his}"`);
      }
    }
  }
  assert.deepEqual(other.slice(0, 40), [], `${other.length} differ, ${same} the same`);
  assert.ok(same > 100000, `${same} values`);
});


test('TRITON Extreme: the GenericContext reads, names and read-back against the simulator (self-tests)', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { runSelfTests } = await import('../js/devices/generic/selftest.js');
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 1500, bytesPerSecond: 200000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => { throw e; }, setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'korg-triton-extreme', title: 'Korg Triton', model: 'Triton', sysex: '42', hasDef: true }, def);
  g.renderStatus = () => {};
  g.loadStandard = async () => {};
  await g.connect();
  const r = await runSelfTests(g, { writes: true, confirm: async () => true });
  // a PCM program is current in the simulator, so the MOSS page's read says where the program is
  const bad = r.results.filter((x) => x.status === 'fail' && !/mossprogram/.test(x.key));
  assert.deepEqual(bad.map((x) => `${x.key}: ${x.detail}`), []);
  assert.ok(r.results.filter((x) => x.status === 'pass').length >= 8, `${r.results.length} tests`);
  g.destroy();
});


test('TRITON Extreme: row 78 pages (Tracks / Timbres tabs, Category tab, the Tones explained)', async () => {
  const { row78Pages, checkRow78 } = await import('./helpers/korgx-row78.js');
  checkRow78(await row78Pages(def, 'Triton'), 16);
});
