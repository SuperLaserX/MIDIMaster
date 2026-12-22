// Korg X50 (korg-x50.js): the microX's editor built for the X50 (korg-microx-def.js, korg-microx-model.js). What the
// X50 has otherwise (4 program banks, no external control sets, its ROM lists, its texts, member 01, model flag 0),
// checked against the OS image's tables, the sizes Korg's X50 Editor expects, and the simulator. No X50 here: nothing
// in this file was checked on a unit.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom } from './helpers/fakedom.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import def, { _test as T } from '../js/devices/defs/korg-x50.js';
import microx, { _test as TM } from '../js/devices/defs/korg-microx.js';
import * as M from '../js/devices/defs/korg-microx-midi.js';
import * as O from '../js/devices/defs/korg-microx-objects.js';
import * as SIM from '../js/devices/defs/korg-microx-sim.js';
import { X50, MICROX } from '../js/devices/defs/korg-microx-model.js';
import { libraryFor } from '../js/devices/defs/korg-microx-library.js';
import { writeKorgFile } from '../js/devices/defs/korg-microx-files.js';
import { loadDef } from '../js/devices/registry.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore?.());

const ctx = { deviceId: 0, channel: 0, data: {}, names: {} };
const obj = (k) => def.objects.find((o) => o.key === k);
const U = (m) => Uint8Array.from(m);
const answer = (sim, m) => { const r = (sim.handle(U(m)) || []).filter((x) => x[0] === 0xf0); return r.length ? r[r.length - 1][4] : null; };
const reply = (member) => U([0xf0, 0x7e, 0x00, 0x06, 0x02, 0x42, 0x7a, 0x00, member, 0x00, 0x01, 0x00, 0x05, 0x01, 0xf7]);
const init = (name) => SIM.initProgram(name, X50);

test('X50: registered, identity member 01 only, its own ports', async () => {
  assert.equal(await loadDef('korg-x50'), def);
  assert.deepEqual(def.deviceIds, ['korg-x50']);
  assert.equal(def.identity(reply(1)), true);
  assert.equal(def.identity(reply(9)), false, 'a microX is not this editor');
  assert.equal(microx.identity(reply(1)), false, '... nor the X50 the microX\'s');
  assert.equal(def.describeIdentity(reply(1)), 'Korg X50 (global channel 1)');
  assert.equal(def.describeIdentity(reply(9)), null);
  assert.equal(microx.describeIdentity(reply(1)), null);
  assert.ok(def.ports.input.test('X50 1 KEYBOARD') && def.ports.output.test('X50 1 SOUND'));
  assert.ok(!def.ports.input.test('microX 1 KEYBOARD'));
  assert.equal(def.link({ input: 'X50 1 KEYBOARD', output: 'X50 1 SOUND' }).key, 'usb');
  assert.equal(def.link({ input: 'MIDI (OCTA-CAPTURE)', output: 'MIDI (OCTA-CAPTURE)' }).key, 'din');
  assert.match(def.link({ input: 'X50 1 KEYBOARD', output: 'X50 1 SOUND' }).label, /X50/);
});

test('X50: program banks A-D, no external control sets, kits 00-15 INT', () => {
  assert.deepEqual(def.objects.map((o) => o.key), ['program', 'combination', 'multi', 'global', 'drumkit', 'arppattern', 'master']);
  const prog = obj('program');
  assert.deepEqual(prog.slots.banks.map(([b]) => b), [0, 1, 2, 3, 5, 6]);
  assert.equal(prog.slots.writable(3), true);
  assert.equal(prog.slots.writable(4), false);
  assert.equal(prog.slots.scannable(4), false);
  assert.match(prog.slots.note(5, ctx), /X50's ROM.*banks A-D/);
  const kit = obj('drumkit');
  assert.equal(kit.slots.slotLabel(0, 15), '15(INT)');
  assert.equal(kit.slots.slotLabel(0, 16), '16(User)');
  assert.equal(microx.objects.find((o) => o.key === 'drumkit').slots.slotLabel(0, 16), '16(INT)', 'the microX: 00-31 INT');
  assert.ok(!T.GLOBAL.some((p) => p.label === 'Memory Protect Ext. Control'), 'no Ext. Control memory protect');
  assert.ok(TM.GLOBAL.some((p) => p.label === 'Memory Protect Ext. Control'));
  assert.equal(T.EXT.length, 0);
  assert.ok(!def.requests.some((r) => /external control/i.test(r.label)));
  assert.ok(!def.fullDump.some((s) => /external/i.test(s.request)));
  assert.equal(def.unitName, 'X50');
  assert.match(def.coverage, /^Edits every X50 object/);
  assert.ok(!/microX|external control/.test(def.coverage));
});

test('X50: its ROM lists and the texts its pages show', () => {
  assert.equal(X50.multisamples.length, 470);
  assert.equal(X50.drumsamples.length, 518);
  // the AMS list: the X50's static texts (the microX puts its joystick's in their place at page start)
  const ams = T.PROGRAM.find((p) => p.label === 'Time Mod. AMS');
  const amsMx = TM.PROGRAM.find((p) => p.label === 'Time Mod. AMS');
  const text = (p, v) => p.options.find((o) => o[0] === v)?.[1];
  assert.deepEqual([18, 19, 21].map((v) => text(ams, v)), ['Pitch Bend', 'Mod.Whl#01', 'M.Whl&AT/2']);
  assert.deepEqual([18, 19, 21].map((v) => text(amsMx, v)), ['JS X', 'JS+Y #01', 'JS+Y&AT/2']);
  const labels = new Set(T.PROGRAM.map((p) => p.label));
  for (const l of ['Pitch Bend +', 'Pitch Bend -', 'LFO1 Mod.Whl Int.', 'LFO2 Mod.Whl Int.']) assert.ok(labels.has(l), l);
  assert.ok(!labels.has('JS(+X)'));
  // the multisample picker shows the X50's names
  const ms = T.PROGRAM.find((p) => p.key === 'p46');
  assert.equal(ms.label, 'High Multisample');
  // the initial program: GM program 1 of the X50's own table (its multisample numbers)
  const v = readParam(init(), ms);
  assert.equal(X50.multisamples[v], 'A.Piano');
  assert.equal(MICROX.multisamples[readParam(SIM.initProgram(), TM.PROGRAM.find((p) => p.key === 'p46'))], 'A.Piano');
  assert.notEqual(v, 0, 'the numbering differs from the microX\'s');
});

test('X50: the model flag 0 and the sizes Korg\'s X50 Editor expects', () => {
  const sim = def.simulate();
  const all = sim.handle(U(M.msg.allDataRequest(ctx)))[0];
  assert.equal(all.length, 0xe9d42, 'all data: Korg\'s X50 Editor\'s 0xE9D42');
  assert.equal(all[5], 0);
  assert.equal(M.dumpData(U(all)).length, libraryFor(X50).ALL_SIZE);
  const progs = sim.handle(U(M.msg.programsRequest(ctx, 0, 0, 0)))[0];
  assert.equal(progs.length, 0x3f6e5, 'all programs: 0x3F6E5');
  assert.equal(progs[5], 0);
  assert.equal(M.msgFor(X50).programs(ctx, init(), 2, 0, 0)[5], 0);
  assert.equal(M.msgFor(MICROX).programs(ctx, init(), 2, 0, 0)[5], 1);
  // the complete dump waits as long as the X50's program dump takes on DIN
  assert.equal(def.fullDump.find((s) => s.request === 'All programs').seconds, Math.round((0x3f6e5 * 10) / 31250));
  assert.deepEqual(def.fullDump.map((s) => s.request), ['Mode data (mode and selections)', 'Global', 'All drum kits', 'All arpeggio patterns', 'All combinations', 'All programs', 'All multis', 'Current program', 'Current combination', 'Current multi']);
});

test('X50: the simulator refuses what the X50 has not', () => {
  const sim = def.simulate();
  assert.equal(answer(sim, M.msg.exts(ctx, SIM.initExt(0), 1, 0)), 0x24, '6E: the X50\'s parser answers 24');
  assert.equal(answer(sim, M.msg.extRequest(ctx, 0, 0)), 0x24);
  assert.equal(answer(sim, M.msg.extParam(ctx, 0, 0, 1)), 0x24);
  assert.equal(answer(sim, M.msg.programsRequest(ctx, 1, 4, 0)), 0x24, 'no bank E');
  assert.equal(answer(sim, M.msg.programsRequest(ctx, 1, 3, 0)), 0x4c);
  assert.equal(answer(sim, M.msg.mode(ctx, 2)), 0x23);
  assert.equal(answer(sim, M.msg.program(ctx, init('Into D'))), 0x23);
  assert.equal(answer(sim, M.msg.writeProgram(ctx, 3, 127)), 0x21);
  assert.equal(O.nameOf(sim.programs[3 * 128 + 127]), 'Into D');
  assert.equal(answer(sim, M.msg.writeProgram(ctx, 4, 0)), 0x22);
});

test('X50: slots read, name and store every kind', () => {
  const sim = def.simulate();
  const prog = obj('program');
  assert.equal(prog.slots.slotLabel(3, 0), 'D000');
  assert.equal(prog.slots.names(5)[0], 'Acoustic Piano');
  for (const m of prog.slots.store(3, 9, ctx, init('Stored'))) assert.ok([0x21, 0x23].includes(answer(sim, m)), M.describe(U(m)));
  assert.equal(O.nameOf(sim.programs[3 * 128 + 9]), 'Stored');
  for (const [k, list, n] of [['drumkit', 'kits', 39], ['arppattern', 'arps', 250]]) {
    const x = obj(k).init();
    x.set([...'Stored item     '].map((ch) => ch.charCodeAt(0)));
    for (const m of obj(k).slots.store(0, n, ctx, x)) assert.equal(answer(sim, m), 0x23, k);
    assert.equal(O.nameOf(sim[list][n]), 'Stored item', k);
  }
});

test('X50: the GenericContext reads, names and read-back against the simulator (self-tests)', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { runSelfTests } = await import('../js/devices/generic/selftest.js');
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 1500, bytesPerSecond: 200000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => { throw e; }, setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'korg-x50', title: 'Korg X50', model: 'X50', sysex: '42', hasDef: true }, def);
  g.renderStatus = () => {};
  g.loadStandard = async () => {};
  await g.connect();
  const r = await runSelfTests(g, { writes: true, confirm: async () => true });
  const bad = r.results.filter((x) => x.status === 'fail');
  assert.deepEqual(bad.map((x) => `${x.key}: ${x.detail}`), []);
  assert.ok(r.results.filter((x) => x.status === 'pass').length >= 8, `${r.results.length} tests`);
  g.destroy();
});

test('X50: Branch Library items; each model\'s all data stays its own', () => {
  const sim = def.simulate();
  const all = U(sim.handle(U(M.msg.allDataRequest(ctx)))[0]);
  const items = def.libraryItems([all], ctx);
  const count = (o) => items.filter((x) => x.object === o).length;
  assert.deepEqual(['global', 'drumkit', 'arppattern', 'combination', 'program', 'multi', 'setup'].map(count), [1, 40, 251, 384, 512, 128, 0]);
  const d17 = items.find((x) => x.label === 'Program D017');
  assert.equal(d17.msgs[0][5], 0, 'the single program dump carries the X50\'s flag');
  assert.equal(answer(sim, d17.msgs[0]), 0x23);
  // the microX's all data is not read with the X50's layout (nor the reverse)
  const mxAll = U(microx.simulate().handle(U(M.msg.allDataRequest(ctx)))[0]);
  assert.equal(def.libraryItems([mxAll], ctx).length, 1);
  assert.match(def.libraryItems([mxAll], ctx)[0].label, /microX all data/);
  assert.equal(microx.libraryItems([all], ctx).length, 1);
  // the Head Library sends each model's dumps to its definition
  assert.ok(def.prefer([all]) > microx.prefer([all]));
  assert.ok(microx.prefer([mxAll]) > def.prefer([mxAll]));
  assert.ok(def.skipOnSend(U(M.msg.exts(ctx, SIM.initExt(0), 1, 0))), 'no external control sets sent to an X50');
  for (const s of def.fullDump) assert.ok(def.requests.some((r) => r.label === s.request), s.request);
});

test('X50: Korg\'s X50 Editor files, and a microX file converted', () => {
  const d = init('From File');
  const bytes = writeKorgFile('X1prog', { current: { program: d }, state: { program: [2, 7] }, model: 'X50' });
  assert.equal(String.fromCharCode(...bytes.slice(16, 20)), 'KX50');
  const items = def.readFile('test.X1prog', bytes);
  assert.equal(items.length, 1);
  assert.equal(items[0].name, 'From File');
  assert.deepEqual(Array.from(items[0].data), Array.from(d));
  // a microX file: its multisample numbers mapped as Korg's editor maps them
  const ms = T.PROGRAM.find((p) => p.key === 'p46');
  const mxProg = SIM.initProgram('From microX');
  writeParam(mxProg, TM.PROGRAM.find((p) => p.key === 'p46'), MICROX.multisamples.indexOf('Trumpet-Medium'));
  const mxFile = writeKorgFile('X1prog', { current: { program: mxProg }, state: { program: [0, 0] }, model: 'microX' });
  const conv = def.readFile('mx.X1prog', mxFile);
  assert.equal(X50.multisamples[readParam(conv[0].data, ms)], 'Trumpet-Medium');
});

test('X50: translator round trips; a microX sound converted', () => {
  const prog = obj('program');
  const p = init('Round Trip');
  const cutoff = T.P.program.find((x) => x.group === 'Filter1 Basic' && x.label === 'A Frequency');
  writeParam(p, cutoff, 33);
  const c = prog.toCommon(p);
  assert.equal(c.extra.family, 'korg-microx', 'one family for both models');
  assert.equal(c.extra.model, 'korg-x50');
  assert.deepEqual(Array.from(prog.fromCommon(c, init()).data), Array.from(p));
  const ms = T.PROGRAM.find((x) => x.key === 'p46');
  const msMx = TM.PROGRAM.find((x) => x.key === 'p46');
  const mxp = SIM.initProgram();
  writeParam(mxp, msMx, MICROX.multisamples.indexOf('Trumpet-Medium'));
  const r = prog.fromCommon(microx.objects[0].toCommon(mxp), init());
  assert.equal(X50.multisamples[readParam(r.data, ms)], 'Trumpet-Medium');
  assert.ok(r.report.approximated.some((x) => /microX program/.test(x)));
  // and back: the X50's sound on the microX
  const back = microx.objects[0].fromCommon(prog.toCommon(r.data), SIM.initProgram());
  assert.equal(MICROX.multisamples[readParam(back.data, msMx)], 'Trumpet-Medium');
  const kit = SIM.initKit('Kit X');
  assert.deepEqual(Array.from(obj('drumkit').fromCommon(obj('drumkit').toCommon(kit), SIM.initKit()).data), Array.from(kit));
  const combi = SIM.initCombi('Combi X');
  assert.deepEqual(Array.from(obj('combination').fromCommon(obj('combination').toCommon(combi), SIM.initCombi()).data), Array.from(combi));
});

test('X50: the realtime controls are its wheels', () => {
  const rt = obj('master');
  const p = (k) => rt.params.find((x) => x.key === k);
  assert.equal(p('rtjy').label, 'Modulation wheel (CC#01)');
  assert.deepEqual(p('rtjy').send(90, ctx), [[0xb0, 1, 90]]);
  assert.equal(p('rtpb').label, 'Pitch bend wheel');
  assert.deepEqual(p('rtpb').send(0, ctx), [[0xe0, 0, 0x40]]);
  assert.equal(p('rtjn'), undefined, 'no joystick -Y');
  assert.equal(microx.objects.find((o) => o.key === 'master').params.find((x) => x.key === 'rtjn').label, 'Joystick -Y (CC#02)');
});

test('X50: row 78 pages, as the microX (Tracks / Timbres tabs, Category tab, the Tones explained, names by slot over DIN)', async () => {
  const { row78Pages, checkRow78 } = await import('./helpers/korgx-row78.js');
  checkRow78(await row78Pages(def, 'X50'), 16);
  assert.equal(obj('program').slots.bySlot({ link: { key: 'din' } }), true);
});
