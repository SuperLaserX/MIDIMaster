// Korg KARMA (korg-karma.js, built by korg-triton-def.js from the KARMA model): what is its own beside the TRITON: its message
// numbers and record layouts, the KARMA functions (GE Select, RT parameters, scenes, chord triggers), the user GEs, its PCG,
// SNG and KGE files, the realtime controls and the utilities; against the simulator, and its parameters and effect texts
// against the OS 2.0's own setters and display functions, run in an SH-3 interpreter (re/korg/tn/karma; skipped where
// absent). No KARMA here: nothing in this file was checked on a unit.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { installFakeDom } from './helpers/fakedom.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import def, { _test as T } from '../js/devices/defs/korg-karma.js';
import triton from '../js/devices/defs/korg-triton.js';
import * as KP from '../js/devices/defs/korg-karma-params.js';
import * as KC from '../js/devices/defs/korg-karma-codec.js';
import * as KF from '../js/devices/defs/korg-karma-files.js';
import { songSmf } from '../js/devices/defs/korg-karma-smf.js';
import { smfNotes } from '../js/core/midi/smf.js';
import { GE_NAMES } from '../js/devices/defs/korg-karma-ge.js';
import { midiFor } from '../js/devices/defs/korg-triton-midi.js';
import { objectsFor } from '../js/devices/defs/korg-triton-objects.js';
import * as SEQ from '../js/devices/defs/korg-triton-seq.js';
import { simFor } from '../js/devices/defs/korg-triton-sim.js';
import { banksFor, KORG_KARMA } from '../js/devices/defs/korg-triton-model.js';
import { pcgFor } from '../js/devices/defs/korg-triton-pcg.js';
import { deviceFamily } from '../js/devices/families.js';
import { loadDef } from '../js/devices/registry.js';

const rp = readParam;
let restore;
before(() => { restore = installFakeDom(); });
after(() => restore?.());

const M = midiFor(KORG_KARMA);
const O = objectsFor(KORG_KARMA);
const S = { ...SEQ, ...SEQ.seqFor(KORG_KARMA) };
const SIM = simFor(KORG_KARMA);
const K = banksFor(KORG_KARMA);
const { readPcg, writePcg } = pcgFor(KORG_KARMA);
const { msg, unit } = M;
const DATA = KORG_KARMA.data;
const RE = (f) => new URL(`../re/korg/tn/${f}`, import.meta.url);
const file = (f) => fs.readFileSync(RE(f));
const ctx = { deviceId: 0, channel: 0, data: {}, names: {}, entry: { id: 'korg-karma' } };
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


const replies = (sim, m) => (sim.handle(U(m)) || []).filter((x) => x[0] === 0xf0).map(U);
const INIT = { program: 'initProgram', mossprogram: 'initMoss', combination: 'initCombi', multi: 'initMulti' };
const BASE = KC.KARMA_AT;
const songOf = (name, ge = 0) => { const d = SIM.initMulti(name); for (let m = 0; m < 4; m++) KP.loadGe('multi', d, m, ge + m); return d; };
const moduleParam = (k, m, si) => T.PARAMS[k].find((p) => p.sg === KP.KARMA_SG[k] + 1 + m && p.si === si);
const commonParam = (k, si) => T.PARAMS[k].find((p) => p.sg === KP.KARMA_SG[k] && p.si === si);

test('KARMA: registered, a workstation, identity 5D / 05', async () => {
  assert.equal(await loadDef('korg-karma'), def);
  assert.equal(deviceFamily({ id: 'korg-karma', type: 'syn' }), 'workstation');
  const reply = (family, member) => U([0xf0, 0x7e, 0x02, 0x06, 0x02, 0x42, family, 0x00, member, 0x00, 0x00, 0x02, 0x00, 0x00, 0xf7]);
  for (const m of [0x05, 0x0e, 0x17]) assert.equal(def.identity(reply(0x5d, m)), true);
  assert.equal(def.identity(reply(0x50, 0x05)), false);
  assert.equal(triton.identity(reply(0x5d, 0x05)), false);
  assert.match(def.describeIdentity(reply(0x5d, 0x05)), /^Korg KARMA \(global channel 3\)/);
  assert.ok(def.unitSetup.some((x) => x.required && /Exclusive/.test(x.name)));
  for (const x of def.unitSetup) assert.ok(x.need.length <= 80, x.need);
  // a TRITON's message is not the KARMA's, and the other way round
  assert.equal(def.recognise(U([0xf0, 0x42, 0x30, 0x50, 0x40, 0, 0xf7])), false);
  assert.equal(def.recognise(U([0xf0, 0x42, 0x30, 0x5d, 0x40, 0, 0xf7])), true);
});

test('KARMA: objects, banks and names; no word of what it has not', () => {
  assert.deepEqual(def.objects.map((o) => [o.key, o.size]), [['program', 824], ['mossprogram', 888], ['combination', 1044], ['multi', 4972], ['cuelist', 220], ['global', 858], ['drumkit', 4112], ['userge', 2132], ['master', 35]]);
  assert.deepEqual(obj('program').slots.banks.map(([, l]) => l.split(' ')[0]).slice(0, 6), ['A', 'B', 'C', 'D', 'E', 'G']);
  assert.deepEqual(obj('combination').slots.banks.map(([, l]) => l), ['A', 'B', 'C', 'D', 'E', 'F']);
  assert.deepEqual([K.combiBankSelect(5), K.bankSelect(5)], [[0, 5], [0, 5]]);
  assert.equal(obj('userge').slots.slotLabel(9, 31), '1509(U-J)');
  const said = JSON.stringify(def.objects.map((o) => [o.note, o.label, o.page, o.sendAll?.title, (o.actions || []).map((a) => [a.label, a.title]), o.slots?.note, o.sections])) + JSON.stringify([def.requests.map((r) => r.label), def.fullDump.map((s) => s.request), def.unitSetup, def.files.map((f) => [f.label, f.note])]);
  assert.equal(/.{0,30}([Aa]rpegg|TRITON|\bEXB-PCM\b|Valve|undefined).{0,20}/.exec(said)?.[0], undefined);
  for (const [k, v] of Object.entries(T.PARAMS)) if (k !== 'arppattern') for (const p of v) assert.ok(!/Arpegg|\bArp\b/.test(`${p.group} ${p.label}`), `${k} ${p.group} ${p.label}`);
});

test('KARMA: its message numbers and record order; the wire form goes back and forth', () => {
  const sim = def.simulate();
  for (const [ask, kind, size] of [[msg.programRequest(ctx), 0x40, 812], [msg.combiRequest(ctx), 0x49, 1024]]) {
    const [r] = replies(sim, ask);
    assert.equal(r[3], 0x5d);
    assert.equal(ask[4], kind === 0x40 ? 0x10 : 0x19);
    assert.equal(r[4], kind);
    assert.ok(r.length - 7 >= Math.ceil(size * 8 / 7) - 1 && r.length - 7 <= Math.ceil(size * 8 / 7) + 1, `${r.length}`);
  }
  for (const [k, make] of Object.entries(INIT)) {
    const d = SIM[make]('Wire');
    const w = KC.toWire(k, d);
    assert.equal(w.length, KC.WIRE[k]);
    // the KARMA block lies behind the first 192 bytes
    assert.deepEqual(bytes(w.subarray(192, 192 + KC.KARMA_PART[k])), bytes(d.subarray(BASE[k], BASE[k] + KC.KARMA_PART[k])));
    assert.deepEqual(bytes(KC.fromWire(k, w)), bytes(d));
  }
});

test('KARMA: GE Select loads the GE\'s own values, names and ranges into the module', () => {
  assert.equal(GE_NAMES.length, 1190);
  const sim = def.simulate();
  const d = U(sim.state.prog);
  T.keep('program', d); unit.mode = 3; sim.state.mode = 3;
  const select = moduleParam('program', 0, 0);
  assert.ok(select.options.length === 1510 && select.options[1189][1].startsWith('1189(PRE) ') && /User$/.test(select.options[1190][1]));
  for (const n of [1, 575, 721, 1189]) {
    // one message: the whole program, as the unit has no message that loads a GE alone
    assert.deepEqual(edit(sim, 'program', d, select, n), [0x40]);
    assert.deepEqual(bytes(sim.state.prog), bytes(d), `GE ${n}`);
    const ge = KP.geParams(n);
    ge.forEach((g, i) => {
      const q = moduleParam('program', 0, 57 + i);
      const shown = q.dynamic(d, ctx);
      if (!g) { assert.equal(shown.hidden, true); return; }
      assert.equal(readParam(d, q), g.init, `GE ${n} parameter ${i + 1}`);
      assert.match(shown.group, new RegExp(`^${i + 1} `));
      assert.ok(shown.min <= g.init && shown.max >= g.init);
    });
  }
  // then each of its values is one parameter change
  const value = moduleParam('program', 0, 57);
  const range = value.dynamic(d, ctx);
  assert.deepEqual(edit(sim, 'program', d, value, range.max), [0x41]);
  assert.deepEqual(bytes(sim.state.prog), bytes(d));
  // module D of a song: 17 parameter changes, as a song has no edit buffer of its own
  const song = SIM.initMulti('Four');
  sim.state.seq = S.buildSeq([{ n: 0, record: song }], { current: 0 });
  sim.state.mode = 4; T.keep('multi', U(S.multiRecord(sim.state.seq, 0))); unit.mode = 4;
  const live = U(S.multiRecord(sim.state.seq, 0));
  const sent = edit(sim, 'multi', live, moduleParam('multi', 3, 0), 700);
  assert.deepEqual([sent.length, new Set(sent).size], [17, 1]);
  assert.deepEqual(bytes(S.multiRecord(sim.state.seq, 0)), bytes(live));
  assert.equal(KP.geOf('multi', live, 3), 700);
});

test('KARMA: a user GE is asked for its parameters; an answer brings its first values', async () => {
  const sim = def.simulate();
  KP.userGes.clear();
  const api = fakeApi(sim);
  unit.api = api;
  sim.state.mode = 3; unit.mode = 3;
  const d = U(sim.state.prog);
  api.g.objectData.program = d;
  T.keep('program', d);
  edit(sim, 'program', d, moduleParam('program', 0, 0), 1192);
  for (let i = 0; i < 40; i++) await new Promise((f) => setTimeout(f, 1));
  assert.match(KP.geName(1192), /^Init GE/);
  const now = api.g.objectData.program;
  assert.deepEqual([57, 58].map((si) => readParam(now, moduleParam('program', 0, si))), [0, 100]);
  assert.deepEqual(bytes(sim.state.prog), bytes(now), 'and the unit has them too');
  assert.match(moduleParam('program', 0, 58).dynamic(now, ctx).group, /^2 Velocity: Scale/);
});

test('KARMA: RT parameters start at their target\'s value and range, and keep the target to themselves', () => {
  const sim = def.simulate();
  for (const k of ['program', 'combination', 'multi']) {
    const mode = { program: 3, combination: 1, multi: 4 }[k];
    sim.state.mode = mode; unit.mode = mode;
    const d = k === 'program' ? U(sim.state.prog) : k === 'combination' ? U(sim.state.combi) : U(S.multiRecord(sim.state.seq, 0));
    T.keep(k, d);
    const now = () => (k === 'program' ? sim.state.prog : k === 'combination' ? sim.state.combi : S.multiRecord(sim.state.seq, 0));
    const rt = (n, off) => commonParam(k, 82 + 10 * n + off);
    const transpose = moduleParam(k, 0, 19);
    edit(sim, k, d, transpose, -7);
    edit(sim, k, d, rt(0, 0), 1); // Mix
    edit(sim, k, d, rt(0, 1), 1); // Transpose
    assert.deepEqual([7, 8, 9].map((x) => readParam(d, rt(0, x))), k === 'program' ? [-36, 36, -7] : [-36, 36, d[BASE[k] + 64] & 1 ? -7 : -7], k);
    assert.equal(transpose.dynamic(d, ctx).readOnly, (d[BASE[k] + 64] & 1) ? true : undefined, k);
    edit(sim, k, d, rt(0, 8), -10); // Max below the value: the value goes along
    assert.equal(readParam(d, rt(0, 9)), -10);
    assert.deepEqual(bytes(now()), bytes(d), k);
    // PE in one slot only
    edit(sim, k, d, rt(3, 0), 6);
    assert.ok(!rt(4, 0).dynamic(d).options.some(([v]) => v === 6) && rt(3, 0).dynamic(d).options.some(([v]) => v === 6));
    assert.deepEqual(rt(3, 1).dynamic(d).options.map(([, l]) => l), ['Time Signature']);
    assert.deepEqual(bytes(now()), bytes(d), k);
  }
  // in a program the unit has one module: neither Run nor Trigger by Module to move
  const p = SIM.initProgram(); writeParam(p, commonParam('program', 82), 1);
  assert.ok(!commonParam('program', 83).dynamic(p).options.some(([, l]) => l === 'Run'));
});

test('KARMA: scenes, chord triggers and the start seed', () => {
  const sim = def.simulate();
  sim.state.mode = 3; unit.mode = 3;
  const d = U(sim.state.prog);
  T.keep('program', d);
  for (let i = 0; i < 8; i++) { edit(sim, 'program', d, commonParam('program', 18 + i), 10 + i); edit(sim, 'program', d, commonParam('program', 26 + i), 100 + i); }
  edit(sim, 'program', d, commonParam('program', 1), 1); edit(sim, 'program', d, commonParam('program', 4), 1);
  assert.deepEqual(bytes(d.subarray(540 + 22, 540 + 38)), [10, 11, 12, 13, 14, 15, 16, 17, 100, 101, 102, 103, 104, 105, 106, 107]);
  const scene = (x, s) => [1 + 2 * s, 2 + 2 * s].map((si) => readParam(x, commonParam('program', si))).concat(bytes(x.subarray(562 + 8 * s, 570 + 8 * s)));
  const swapped = KP.swapScenes(d, 'program');
  assert.deepEqual([scene(swapped, 0), scene(swapped, 1)], [scene(d, 1), scene(d, 0)]);
  const copied = KP.copyScene(d, 'program', 1);
  assert.deepEqual([scene(copied, 0), scene(copied, 1)], [scene(d, 1), scene(d, 1)]);
  // the seed: four parameter changes, one number
  const seed = moduleParam('program', 0, 112);
  assert.deepEqual(edit(sim, 'program', d, seed, -123456789), [0x41, 0x41, 0x41, 0x41]);
  assert.equal(readParam(U(sim.state.prog), seed), -123456789);
  // no parameter change reaches a chord's notes: the program goes
  const note = T.PARAMS.program.find((p) => p.group === 'Chord Trigger 2' && p.label === 'Note 3');
  assert.deepEqual(edit(sim, 'program', d, note, 64), [0x40]);
  assert.deepEqual(bytes(sim.state.prog), bytes(d));
});

test('KARMA: UTILITY commands Copy, Initialize and Swap', () => {
  for (const k of Object.keys(INIT)) for (const label of ['Copy KARMA Module', 'Init KARMA Module', 'Copy KARMA Scene', 'Swap KARMA Scene']) assert.ok(obj(k).actions.some((a) => a.label === label), `${k} ${label}`);
  const combi = SIM.initCombi();
  KP.loadGe('combination', combi, 2, 300);
  const at = KP.moduleAt('combination', 2);
  combi[at + 2] = 9; combi[at + 3] = 8; combi[at + 4] = 5; combi[BASE.combination + 64] |= 4;
  const p = SIM.initProgram();
  const got = KP.copyKarmaModule(p, 'program', 0, combi, 'combination', 2, true);
  const to = KP.moduleAt('program', 0);
  assert.deepEqual([KP.geOf('program', got, 0), got[to + 2], got[to + 3], got[to + 4]], [300, p[to + 2], p[to + 3], 5], 'its channels stay');
  assert.equal(got[540 + 64] & 15, 1, 'an RT parameter of module C works on the copy');
  assert.deepEqual(bytes(got.subarray(0, 540)), bytes(p.subarray(0, 540)), 'the sound itself stays');
  const init = KP.initKarmaModule(got, 'program', 0, SIM.initProgram(), false);
  assert.deepEqual([KP.geOf('program', init, 0), init[to + 4]], [300, 0]);
});

test('KARMA: the realtime controls go as their controller, or as a parameter change', () => {
  const rt = (label) => obj('master').params.find((p) => p.label === label);
  const sim = def.simulate();
  sim.state.mode = 3; unit.mode = 3;
  const d = U(sim.state.prog); T.keep('program', d);
  const glob = SIM.initGlobal();
  const c = { ...ctx, data: { program: d, global: glob } };
  // Off from the factory: the current scene's knob, as a parameter change
  const [m] = rt('Knob 3').send(99, c);
  assert.deepEqual([m[4], answer(sim, m)], [0x41, 0x23]);
  assert.deepEqual([sim.state.prog[540 + 24], d[540 + 24]], [99, 99]);
  for (const [label, si] of [['Scene', 5], ['KARMA On/Off', 7], ['Latch', 6], ['SW 2', 2]]) {
    const v = readParam(d, commonParam('program', si)) ^ 1;
    for (const x of rt(label).send(v, c)) assert.equal(answer(sim, x), 0x23);
    assert.equal(readParam(U(sim.state.prog), commonParam('program', label === 'SW 2' ? 4 : si)), v, label);
  }
  assert.equal(rt('Chord 1').send(1, c), null, 'nothing but a controller plays a chord');
  // with a controller in Global
  glob[842] = 33; glob[853] = 40;
  assert.deepEqual(rt('Knob 3').send(12, { ...c, deviceId: 4 }), [[0xb4, 33, 12]]);
  assert.deepEqual(rt('Chord 1').send(1, c), [[0xb0, 40, 127]]);
  assert.equal(obj('master').init().length, 35);
});

test('KARMA: user GEs: read, named, stored; the checksum guards them; .KGE files', async () => {
  const sim = def.simulate();
  KP.userGes.clear();
  const api = fakeApi(sim);
  const o = obj('userge');
  const d = U(await o.slots.fetch(api, 3, 4));
  assert.equal(d.length, 2132);
  assert.deepEqual(bytes(d), bytes(sim.ges[100]));
  const mine = o.nameField.set(d, 'A name of thirty-two characters!');
  mine[1000] = 77;
  for (const m of o.slots.store(3, 5, ctx, mine)) assert.equal(answer(sim, m), 0x23);
  assert.deepEqual(bytes(sim.ges[101]), bytes(mine));
  assert.equal(sim.ges[100][1000], 0, 'only that one');
  // a damaged one is neither taken nor shown
  const [raw] = replies(sim, msg.geRequest(ctx, 101));
  const bad = U(raw); bad[600] ^= 1;
  assert.equal(answer(sim, bad), 0x26);
  assert.equal(o.fromSyx([raw])?.[1000], 77);
  assert.equal(o.fromSyx([bad]) ?? null, null);
  const names = [];
  await o.slots.scanBank(api, 3, (i, n) => { names[i] = n; });
  assert.deepEqual([names.length, names[5]], [32, 'A name of thirty-two characters!']);
  // a .KGE file of one bank
  const bank = { bank: 3, data: U(sim.ges.slice(96, 128).flatMap((x) => bytes(x))) };
  const kge = KF.writeKge({ banks: [bank] });
  assert.ok(KF.isKarmaKge(kge));
  const back = KF.readKge(kge);
  assert.equal(back.banks.length, 1);
  assert.deepEqual([back.banks[0].bank, bytes(back.banks[0].data)], [3, bytes(bank.data)]);
  assert.ok(def.files.some((f) => f.kind === 'korg-kge'));
});

test('KARMA: PCG and SNG files', async () => {
  const items = [
    { object: 'program', bank: 3, index: 5, data: SIM.initProgram('PCG Program') }, { object: 'mossprogram', bank: 5, index: 6, data: SIM.initMoss('PCG MOSS') },
    { object: 'combination', bank: 5, index: 127, data: SIM.initCombi('PCG Combi') }, { object: 'drumkit', bank: 0, index: 63, data: SIM.initKit('PCG Kit') }, { object: 'global', bank: 0, index: 0, data: SIM.initGlobal() },
  ];
  KP.loadGe('program', items[0].data, 0, 401); KP.loadGe('combination', items[2].data, 3, 402);
  const pcg = writePcg(items);
  const read = readPcg(pcg);
  assert.equal(read.from, 'KARMA');
  for (const it of items) assert.deepEqual(bytes(read.items.find((x) => x.object === it.object && x.bank === it.bank && x.index === it.index).data), bytes(it.data), it.object);
  const sim = def.simulate();
  await def.files.find((x) => x.kind === 'korg-pcg').actions[1].run({ ...fakeApi(sim), confirm: async () => true }, { bytes: pcg, name: 'X.PCG' });
  assert.equal(KP.geOf('program', sim.programs[3][5], 0), 401);
  assert.equal(KP.geOf('combination', sim.combis[5][127], 3), 402);
  const image = S.buildSeq([{ n: 3, record: songOf('Three', 500), events: new Uint8Array(24) }]);
  const sng = S.writeSng(image);
  assert.ok(KF.isKarmaSng(sng));
  const again = S.readSng(sng);
  assert.deepEqual(again.image, image);
});

/** A song with one track: bar 1 (4/4) with a note and one tied into bar 2. */
function trackImage() {
  const EV = (type, at, a, b, c) => [a >> 8, a & 0xff, b, c, at >> 4, ((at & 15) << 4) | type];
  const events = U([...EV(1, 0, 0, 0, 0), ...EV(1, 1, 0, 0, 0), ...EV(9, 0, 96, 100, 60), ...EV(9, 192, 0xfff, 90, 64), ...EV(1, 2, 0, 0, 0), ...EV(9, 0xfff, 48, 90, 64), ...EV(3, 3, 0, 0, 0),
    ...EV(1, 0, 0, 0, 0), ...EV(1, 1, 0x13, 0, 0), ...EV(1, 2, 0x13, 0, 0), ...EV(3, 3, 0, 0, 0)]);
  const image = S.buildSeq([{ n: 3, record: songOf('My:Song', 120), events }]);
  const start = HEAD_OF(image, 3);
  const at = new DataView(image.buffer, image.byteOffset);
  at.setUint32(start + 0x5ec + 8, S.EVENT_START + S.MULTI); // track 3
  at.setUint32(start + 0x5ec + 64, S.EVENT_START + S.MULTI + events.length - 24); // the master track
  return image;
}
const HEAD_OF = (d, n) => S.multiAt(d, n);

test('KARMA: a song as a MIDI file: made from the song memory, message 39 is never sent', async () => {
  const image = trackImage();
  const res = songSmf(image, 3, 'My:Song');
  assert.deepEqual([res.tracks, res.notes], [1, 2]);
  const smf = smfNotes(res.bytes);
  assert.deepEqual(smf.map((e) => [e.time, e.channel, e.note, e.on]), [[0, 2, 60, true], [0.25, 2, 60, false], [0.5, 2, 64, true], [2.125, 2, 64, false]]); // the tied note is one note
  assert.equal(songSmf(image, 4, ''), null);
  const sim = def.simulate(), sent = [], said = [], files = [];
  sim.state.seq = image;
  const api = fakeApi(sim), request = api.g.client.request;
  api.g.client.request = (b, o) => { sent.push(U(b)); return request(b, o); };
  api.toast = (t) => said.push(t);
  api.form = async (_t, fields) => { files.push(fields[0].options.map((o) => o.label)); return { n: '3' }; };
  await obj('multi').actions.find((a) => a.label === 'Save as MIDI file...').run(api);
  assert.match(said.at(-1), /^Song 003 saved: 2 notes in 1 track\.$/);
  assert.equal(files[0].length, 1);
  assert.ok(sent.length && sent.every((m) => m[4] !== 0x39));
  // the same from a .SNG; a TRITON has neither
  await def.files.find((x) => x.kind === 'korg-sng').actions.find((a) => a.label === 'Save as MIDI file...').run(api, { bytes: S.writeSng(image) });
  assert.match(said.at(-1), /2 notes in 1 track/);
  assert.ok(!triton.objects.some((o) => (o.actions || []).some((a) => /MIDI file/.test(a.label))));
  assert.ok(!triton.files.some((x) => x.actions.some((a) => /MIDI file/.test(a.label))));
});

test('KARMA: Korg\'s own preload is read whole and written back byte for byte', { skip: !fs.existsSync(RE('../karma/img/Karma_V2/V2_PRELOAD/PRELOAD.PCG')) }, () => {
  const b = U(fs.readFileSync(RE('../karma/img/Karma_V2/V2_PRELOAD/PRELOAD.PCG')));
  const r = readPcg(b);
  assert.equal(r.items.length, 785);
  for (const x of r.items) {
    if (!INIT[x.object]) continue;
    for (const p of T.PARAMS[x.object]) {
      if (p.spare || p.fx || p.osc !== undefined || p.perf !== undefined || p.hidden || p.sg !== undefined && p.sg < 0) continue;
      if (!(p.sg >= KP.KARMA_SG[x.object] && p.sg <= KP.KARMA_SG[x.object] + 4)) continue;
      const q = { ...p, ...(p.dynamic?.(x.data, ctx) || {}) };
      if (q.hidden) continue;
      const v = readParam(x.data, p);
      const text = q.options ? q.options.find(([o]) => o === v)?.[1] : q.format ? q.format(v) : String(v);
      assert.ok(text != null && !/undefined|NaN/.test(text) && v >= q.min && v <= q.max, `${x.name} ${q.section} ${q.group} ${q.label} = ${v} (${q.min}..${q.max})`);
    }
  }
  const again = readPcg(writePcg(r.items));
  assert.deepEqual(again.items.map((x) => [x.object, x.bank, x.index, x.name]), r.items.map((x) => [x.object, x.bank, x.index, x.name]));
  again.items.forEach((x, i) => assert.deepEqual(bytes(x.data), bytes(r.items[i].data), x.name));
});

test('KARMA: its files\' records are the OS\'s own converters\' (SH-3 interpreter)', { skip: !fs.existsSync(RE('karma/work/conv.json')) }, () => {
  const J = JSON.parse(file('karma/work/conv.json'));
  const un = (h) => U(h.match(/../g).map((x) => parseInt(x, 16)));
  const word = (d, at) => ((d[at] << 24) | (d[at + 1] << 16) | (d[at + 2] << 8) | d[at + 3]) >>> 0;
  let n = 0;
  for (const [object, list] of Object.entries(J)) {
    for (const x of list) {
      const { old, added } = KF.splitRecord(object, un(x.w));
      const os = un(x.old);
      if (object === 'multi') {
        // the saver also moves the song's addresses, here as the third song's (writeSng does it for the whole file)
        for (let at = 0; at < old.length; at += 4) if (word(old, at) !== word(os, at)) { assert.equal((word(old, at) - word(os, at)) >>> 0, 3 * 412); old.set(os.subarray(at, at + 4), at); }
        assert.deepEqual(bytes(un(x.added).subarray(384, 410)), bytes(added));
      } else {
        assert.deepEqual(bytes(added), bytes(un(x.added)), object);
        assert.deepEqual(bytes(KF.joinRecord(object, os, added)), bytes(un(x.back)), object);
        assert.deepEqual(bytes(KF.joinRecord(object, os)), bytes(un(x.first)), `${object} of an OS 1 file`);
      }
      assert.deepEqual(bytes(old), bytes(os), object);
      n++;
    }
  }
  assert.equal(n, 20);
});

test('KARMA: the complete dump bank by bank and the all data dump, sent back into another unit', () => {
  const sim = def.simulate();
  KP.loadGe('program', sim.programs[2][9], 0, 111); KP.loadGe('combination', sim.combis[5][5], 2, 222); sim.ges[319][900] = 5;
  sim.state.seq = S.buildSeq([{ n: 1, record: songOf('One', 1) }]);
  const same = (unitB, what, ges) => { for (const k of ['programs', 'combis', 'kits', ...(ges ? ['ges'] : [])]) assert.deepEqual(unitB[k], sim[k], `${what}: ${k}`); assert.deepEqual(unitB.state.seq, sim.state.seq, what); };
  const target = def.simulate();
  const send = (to, m) => { if (def.skipOnSend(m)) return; for (const x of def.rewriteOnSend(m, ctx) || [m]) assert.equal(answer(to, x), 0x23, def.describe(U(x))); };
  for (const s of def.fullDump) {
    const got = replies(sim, def.requests.find((x) => x.label === s.request).bytes(ctx));
    for (const m of got) assert.ok(s.accept(m), s.request);
    assert.ok(got.length, s.request);
    if (got[0][4] !== 0x42) for (const m of got) send(target, m);
  }
  same(target, 'bank by bank', true);
  const all = replies(sim, msg.allDataRequest(ctx));
  const again = def.simulate();
  for (const m of all) send(again, m);
  same(again, 'all data', false);
  const items = def.libraryItems(all, ctx);
  assert.equal(KP.geOf('program', items.find((x) => x.object === 'program' && x.key.endsWith(':2:9')).single, 0), 111);
  assert.equal(KP.geOf('combination', items.find((x) => x.object === 'combination' && x.key.endsWith(':5:5')).single, 2), 222);
  for (const m of all) assert.doesNotMatch(def.describe(m), /undefined|unknown/i);
});

test('KARMA: translator round trips; what the TRITON loses', async () => {
  const lost = (r) => JSON.stringify(r.report);
  for (const [key, make] of Object.entries({ ...INIT, drumkit: 'initKit' })) {
    const d = SIM[make]('Round Trip');
    if (INIT[key]) { KP.loadGe(key, d, 0, 640); d[BASE[key] + 1] |= 0x80; }
    const c = obj(key).toCommon(d);
    assert.equal(c.extra.model, 'korg-karma', key);
    assert.deepEqual(bytes(obj(key).fromCommon(c, SIM[make]()).data), bytes(d), key);
    const o = triton.objects.find((x) => x.key === key);
    const r = o.fromCommon(c, o.init());
    assert.equal(r.data.length, o.size, key);
    if (INIT[key]) assert.match(lost(r), /KARMA/, key);
    const back = obj(key).fromCommon(o.toCommon(r.data), SIM[make]());
    assert.equal(back.data.length, obj(key).size);
  }
  // a combination into a song and back: its KARMA functions go along
  const combi = SIM.initCombi('Both'); KP.loadGe('combination', combi, 3, 77); combi[BASE.combination] = 99;
  const song = obj('multi').fromCommon(obj('combination').toCommon(combi), SIM.initMulti());
  assert.deepEqual([KP.geOf('multi', song.data, 3), song.data[BASE.multi]], [77, 99]);
  assert.match(lost(song), /KARMA functions/);
  assert.equal(obj('combination').toCommon(combi).tempo, 99);
  // a sound of another maker
  const other = await loadDef('roland-jp8000');
  const o2 = other.objects.find((x) => x.toCommon && x.key !== 'global');
  const from = obj('program').fromCommon(o2.toCommon(o2.init()), SIM.initProgram());
  assert.equal(from.data.length, 824);
  const ge = SIM.initGe('Mine'); ge[700] = 9;
  const c = obj('userge').toCommon(ge);
  assert.deepEqual(bytes(obj('userge').fromCommon(c, SIM.initGe()).data), bytes(ge));
});

test('KARMA: every value has its text; enumerations are lists; no unmapped byte without a note', () => {
  let shown = 0;
  for (const [key, params] of Object.entries(T.PARAMS).filter(([k]) => k !== 'arppattern')) {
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


test('KARMA: the writes are the OS\'s own setters (SH-3 interpreter)', { skip: !fs.existsSync(RE('karma/work/adjust41.json')) }, () => {
  // the OS keeps a record in the order of its messages: 192 bytes, the KARMA block, the rest
  const J = JSON.parse(file('karma/work/rack_set41.json'));
  assert.deepEqual(J.failed, []);
  const INIT = { program: DATA.INIT_PROGRAM, moss: DATA.INIT_MOSS, combination: DATA.INIT_COMBI, multi: DATA.INIT_MULTI };
  const seen = {};
  for (const [k, init] of Object.entries(INIT)) {
    const object = k === 'moss' ? 'mossprogram' : k;
    const params = T.PARAMS[object];
    const wire = (d) => KC.toWire(object, d);
    const by = new Map(params.filter((p) => p.sg >= 0 && !p.spare && !p.fx && p.perf === undefined && p.osc === undefined).map((p) => [`${p.sg}:${p.si}`, p]));
    const differ = [];
    let values = 0;
    const check = (p, v, change, types) => {
      const os = wire(U(init));
      for (const [at, b] of change) os[at] = b;
      const mine = U(init);
      if (types) { mine[O.MOSS_TYPE_AT[0]] = types[0]; mine[O.MOSS_TYPE_AT[1]] = types[1]; }
      if (p.label === 'Voice Reserve' && v > p.dynamic(mine).max) return;
      writeParam(mine, p, v);
      if (types) { mine[O.MOSS_TYPE_AT[0]] = init[O.MOSS_TYPE_AT[0]]; mine[O.MOSS_TYPE_AT[1]] = init[O.MOSS_TYPE_AT[1]]; }
      const w = wire(mine);
      const at = [...w.keys()].filter((i) => w[i] !== os[i]);
      if (at.length) differ.push(`${k} ${p.section} ${p.group} ${p.label} ${p.sg}:${p.si} = ${v}: at ${at} ours ${at.map((i) => w[i])} OS ${at.map((i) => os[i])}`);
      values++;
    };
    for (const [sg, si, , was, sets] of J[k]) {
      const types = k === 'moss' ? [init[O.MOSS_TYPE_AT[0]], init[O.MOSS_TYPE_AT[1]]] : null;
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
      if (!p) { differ.push(`${k} ${sg}:${si}: no parameter`); continue; }
      // the editor's own part: a new effect or oscillator type loads values, Voice Reserve is held at what is left
      if (p.fmt === 'fx' || O.MOSS_TYPE_AT.includes(p.offset) && k === 'moss') continue;
      for (const [v, change] of sets) {
        if (v === was) continue;
        if (/MS Bank$/.test(p.label) && !p.options.some(([x]) => x === v)) continue; // the setter stores any number
        if (k === 'moss' && p.label === 'Voice Assign Mode' && v > p.max) continue; // the setter stores a 3, which its page has no word for
        if (/^prog/.test(p.fmt) && v >> 7 === 5) continue; // bank F: refused without an EXB-MOSS board, and the interpreter has none
        check(p, v, change, types);
      }
    }
    // the KARMA block: GE Select loads the GE's values (KARMA: GE Select), the seed goes in four parts
    for (const [sg, si, , was, sets] of J[`karma_${k}`]) {
      const p = by.get(`${sg}:${si}`);
      if (sg !== KP.KARMA_SG[object] && (si === 0 || (si >= 112 && si <= 115))) continue;
      if (!p) { differ.push(`${k} ${sg}:${si}: no KARMA parameter`); continue; }
      if (p.changes) continue; // an RT Parm's fields move together (KARMA: RT parameters)
      for (const [v, change] of sets) if (v !== was) check(p, v, change);
    }
    assert.deepEqual(differ.slice(0, 30), [], `${differ.length} differ, ${values} the same`);
    seen[k] = values;
  }
  assert.ok(seen.program > 1700 && seen.moss > 3000 && seen.combination > 3000 && seen.multi > 5000, JSON.stringify(seen));
});

test('KARMA: a Tone Adjust is written as the OS writes it, for each of its 25 parameters', { skip: !fs.existsSync(RE('karma/work/adjust41.json')) }, () => {
  const J = JSON.parse(file('karma/work/adjust41.json'));
  const [dest, value] = [part('multi', 0, 'Tone Adjust 1'), part('multi', 0, 'Tone Adjust 1 Value')];
  const init = U(DATA.INIT_MULTI);
  const run = (before, p, v) => { const d = U(init); for (const [q, x] of before) writeParam(d, q, x); const was = KC.toWire('multi', d); writeParam(d, p, v); return bytes(KC.toWire('multi', d)).flatMap((b, i) => (b === was[i] ? [] : [[i, b]])); };
  assert.equal(new Set(J.values.map(([k]) => k)).size, 25);
  for (const [k, v, change] of J.values) assert.deepEqual(run([[dest, k]], value, v), change, `parameter ${k} = ${v}`);
  for (const [was, v, to, change] of J.dest) assert.deepEqual(run([[dest, was], [value, v]], dest, to), change, `parameter ${was} to ${to}`);
});

test('KARMA: every effect value is the text the OS draws (SH-3 interpreter)', { skip: !fs.existsSync(RE('karma/work/rack_fxtexts.json')) }, () => {
  const J = JSON.parse(file('karma/work/rack_fxtexts.json'));
  // the display's column spaces, its bar and note characters, and the unit after a number go
  // the times of a delay (x1) and the last letter of a filter's Off are drawn apart
  const NOTE = { 81: '1', 82: '1/2', 84: '1/8', 85: '1/16', 86: '1/32' };
  const plain = (t) => String(t ?? '').replace(/ note triplet$/, 'T').replace(/ note$/, '').replace(/^1\/1(?=T|$)/, '1').replace(/\\x(8[12456])(3?)/g, (_, c, x) => `${NOTE[c]}${x && 'T'}`).replace(/♩(3?)/g, (_, x) => `1/4${x && 'T'}`).replace(/\\x8[89ab]/g, '').replace(/\s+/g, '').replace(/^\+/, '').toLowerCase();
  const bare = (t) => plain(t).replace(/(db|cent|msec|ms|sec|(?<=\d)s|hz|khz|deg|rpm|%|bpm|k(?=$))$/, '').replace(/k$/, '');
  let same = 0;
  const other = [];
  for (let t = 1; t < 103; t++) {
    const d = SIM.initProgram();
    d[O.BLOCKS[0].type] = t;
    for (const p of T.PARAMS.program) {
      const q = p.fx === 'IFX1' && p.dynamic ? p.dynamic(d, ctx) : null;
      const os = q && !q.hidden && !q.readOnly ? J[`${t}.${p.si}`] : null;
      if (!os || os.every((x) => !plain(x))) continue;
      for (let v = q.min; v <= q.max; v++) {
        const mine = q.options ? q.options.find(([x]) => x === v)?.[1] : q.format ? q.format(v) : String(v);
        const his = os[v - q.min];
        if (bare(mine) === bare(his) || (/^Of$/.test(his) && mine === 'Off') || (/Times$/.test(q.label) && mine === `x${his}`)) same++; else other.push(`${t} ${q.label} ${v}: "${mine}" / "${his}"`);
      }
    }
  }
  assert.deepEqual(other.slice(0, 40), [], `${other.length} differ, ${same} the same`);
  assert.ok(same > 100000, `${same} values`);
});


test('KARMA: the GenericContext reads, names and read-back against the simulator (self-tests)', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { runSelfTests } = await import('../js/devices/generic/selftest.js');
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 1500, bytesPerSecond: 200000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => { throw e; }, setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'korg-karma', title: 'Korg Triton', model: 'Triton', sysex: '42', hasDef: true }, def);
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


test('KARMA: row 78 pages (Tracks / Timbres tabs, Category tab, the Tones explained)', async () => {
  const { row78Pages, checkRow78 } = await import('./helpers/korgx-row78.js');
  checkRow78(await row78Pages(def, 'Triton'), 16);
});

test('KARMA: a parameter message holds data bytes only, also for the indexes past 127, and the unit takes it', () => {
  const past = [];
  for (const key of ['program', 'mossprogram', 'combination', 'multi']) {
    const o = def.objects.find((x) => x.key === key), ctx = { channel: 0, data: {}, names: {}, loaded: new Set() }, d = o.init(ctx);
    for (const p of o.params) {
      const q = p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p, v = q.options ? q.options.at(-1)[0] : q.max, out = p.send ? p.send(v, ctx, d) : o.sendParam?.(p, v, d, ctx);
      for (const m of !out ? [] : typeof out[0] === 'number' ? [out] : out) {
        assert.ok(m.slice(1, -1).every((b) => b < 128), `${key} ${p.key} ${p.label}: ${m}`);
        if (m[4] === 0x41 && m[8]) past.push([key, M.msg.paramId(m)[2]]);
      }
    }
  }
  assert.deepEqual([...new Set(past.map(([k]) => k))], ['program', 'mossprogram', 'combination', 'multi']);
  assert.ok(past.some(([, i]) => i === 162), 'Time Signature');
  assert.deepEqual(M.msg.param({ channel: 0 }, 3, 0x1c, 162, 5).slice(5, -1), [3, 0, 0x1c, 1, 34, 0, 5]);
});
