// Korg microX (korg-microx*.js): messages, the simulator, sending each change, slots, the UTILITY commands, the
// Branch Library, Korg's files and the Head Library translator. The unit backup (re/korg/microx/backup, not in git) is
// used when present.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import { installFakeDom } from './helpers/fakedom.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import def, { _test as T } from '../js/devices/defs/korg-microx.js';
import * as M from '../js/devices/defs/korg-microx-midi.js';
import * as O from '../js/devices/defs/korg-microx-objects.js';
import * as C from '../js/devices/defs/korg-microx-commands.js';
import * as L from '../js/devices/defs/korg-microx-library.js';
import * as SIM from '../js/devices/defs/korg-microx-sim.js';
import { writeKorgFile } from '../js/devices/defs/korg-microx-files.js';
import { FX_GALLERY } from '../js/devices/defs/fx-blocks.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore?.());

const ctx = { deviceId: 0, channel: 0, data: {}, names: {} };
const obj = (k) => def.objects.find((o) => o.key === k);
const U = (m) => Uint8Array.from(m);
// the function of the last SysEx answer (a write first sends the selection and the dump, as the unit does)
const answer = (sim, m) => { const r = (sim.handle(U(m)) || []).filter((x) => x[0] === 0xf0); return r.length ? r[r.length - 1][4] : null; };
const BACKUP = 're/korg/microx/backup/20261221-192921/unpacked';

test('microX: identity, the reply of the unit here, and what is the microX\'s', () => {
  const reply = U([0xf0, 0x7e, 0x00, 0x06, 0x02, 0x42, 0x7a, 0x00, 0x09, 0x00, 0x01, 0x00, 0x01, 0x08, 0xf7]);
  assert.equal(def.identity(reply), true);
  assert.equal(def.describeIdentity(reply), 'Korg microX (global channel 1)');
  const x50 = U(reply); x50[8] = 0x01;
  assert.equal(def.identity(x50), false, 'the X50 (4 program banks, no external control sets) is not this editor');
  assert.equal(M.describeIdentity(x50), 'Korg X50 (global channel 1)');
  assert.equal(def.isOwn(reply), true);
  assert.equal(def.isRequest(U(M.msg.programsRequest(ctx, 1, 2, 0))), true);
  assert.equal(def.isRequest(U(M.msg.program(ctx, SIM.initProgram()))), false);
  assert.ok(def.ports.input.test('microX 1 KEYBOARD') && def.ports.output.test('microX 1 SOUND'));
});

test('microX: USB and MIDI connections', () => {
  const usb = def.link({ input: 'microX 1 KEYBOARD', output: 'microX 1 SOUND' });
  assert.equal(usb.key, 'usb');
  const din = def.link({ input: 'MIDI (OCTA-CAPTURE)', output: 'MIDI (OCTA-CAPTURE)' });
  assert.equal(din.key, 'din');
  for (const l of [usb, din]) for (const c of ['sysex', 'reply', 'cc', 'pc', 'notes']) assert.ok(l.can.includes(c), `${l.key} ${c}`);
  const prog = U(M.msg.program(ctx, SIM.initProgram()));
  assert.equal(def.gapAfter(prog, { link: usb }), 0, 'USB: no pause');
  assert.equal(def.gapAfter(prog, { link: din }), Math.ceil((prog.length * 10 * 1000) / 31250) + 20, 'MIDI: the dump\'s time on the wire');
});

test('microX: packing and the messages', () => {
  const d = Uint8Array.from({ length: 444 }, (_, i) => (i * 37) & 0xff);
  assert.deepEqual(Array.from(M.unpack(M.pack(d))), Array.from(d));
  assert.deepEqual(M.msg.param(ctx, 3, 0x1e, 0, -1), [0xf0, 0x42, 0x30, 0x7a, 0x41, 3, 0, 0x1e, 0, 0, 0x7f, 0x7f, 0xf7]);
  assert.deepEqual(M.msg.arpsRequest(ctx, 1, 200), [0xf0, 0x42, 0x30, 0x7a, 0x34, 0x40, 1, 72, 0xf7]);
  assert.deepEqual(M.msg.extRequest(ctx, 1, 9), [0xf0, 0x42, 0x30, 0x7a, 0x1e, 1, 9, 0, 0xf7], 'the set number in the second byte, as the unit reads it');
  assert.deepEqual(M.selectMessages(ctx, 'program', 5, 3), [[0xb0, 0, 0x79], [0xb0, 0x20, 0], [0xc0, 3]]);
  assert.deepEqual(M.selectMessages(ctx, 'multi', 0, 7), [[0xf3, 7]]);
});

test('microX: the simulator answers each request, takes dumps in their modes and writes', () => {
  const sim = def.simulate();
  assert.equal(answer(sim, M.msg.modeRequest(ctx)), 0x42);
  assert.equal(answer(sim, M.msg.program(ctx, SIM.initProgram())), 0x23, 'the edit buffers take their dumps in any mode');
  assert.equal(answer(sim, M.msg.writeProgram(ctx, 0, 0)), 0x22, 'a program write in COMBI PLAY is refused');
  assert.equal(answer(sim, M.msg.param(ctx, 1, 1, 2, 5)), 0x24, '41 for Combi Edit in COMBI PLAY is refused');
  assert.equal(answer(sim, M.msg.param(ctx, 0, 0, 2, 5)), 0x23, 'Combi Play: group 0 = Combi Edit group 1 (timbre 1)');
  assert.equal(sim.state.combi[133], 5);
  assert.equal(answer(sim, M.msg.mode(ctx, 2)), 0x23);
  const p = SIM.initProgram('Test Write');
  assert.equal(answer(sim, M.msg.program(ctx, p)), 0x23);
  const written = sim.handle(U(M.msg.writeProgram(ctx, 1, 5)));
  assert.deepEqual(written.slice(0, 3), [[0xb0, 0, 0], [0xb0, 0x20, 1], [0xc0, 5]], 'the unit selects what it wrote');
  assert.deepEqual(written.map((x) => x[4]).slice(3), [0x40, 0x21], '... and sends it before 21');
  assert.equal(O.nameOf(sim.programs[128 + 5]), 'Test Write');
  const one = sim.handle(U(M.msg.programsRequest(ctx, 2, 1, 5)))[0];
  assert.equal(M.dumpData(U(one)).length >= 444, true);
  assert.equal(O.nameOf(M.dumpData(U(one))), 'Test Write');
  const bank = sim.handle(U(M.msg.programsRequest(ctx, 1, 2, 0)))[0];
  assert.equal(Math.floor(M.dumpData(U(bank)).length / 444), 128);
  assert.equal(answer(sim, M.msg.kits(ctx, SIM.initKit('My Kit'), 1, 33)), 0x23);
  assert.equal(O.nameOf(sim.kits[33]), 'My Kit');
});

test('microX: a program change goes as a parameter change once the unit holds the page\'s program', () => {
  const sim = def.simulate();
  const prog = obj('program');
  const cutoff = T.PROGRAM.find((p) => p.group === 'Filter1 Basic' && p.label === 'A Frequency');
  M.unit.mode = 0;
  T.keep('program', null);
  const d = SIM.initProgram();
  writeParam(d, cutoff, 40);
  let out = prog.sendParam(cutoff, 40, d, ctx);
  assert.deepEqual(out[0], M.msg.mode(ctx, 3), 'into PROG EDIT first');
  assert.equal(M.fn(U(out[1])), 0x40, 'with the whole program');
  answer(sim, M.msg.mode(ctx, 0));
  for (const m of out) assert.equal(answer(sim, m), 0x23);
  writeParam(d, cutoff, 41);
  out = prog.sendParam(cutoff, 41, d, ctx);
  assert.equal(out.length, 1);
  assert.equal(M.fn(U(out[0])), 0x41);
  assert.equal(answer(sim, out[0]), 0x23);
  assert.equal(readParam(sim.state.prog, cutoff), 41, 'the simulator\'s edit buffer follows');
  // Oscillator Mode: the unit moves the drum kit in and out of OSC1's multisample, so the program is read back
  const oscMode = T.PROGRAM.find((p) => p.group === 'Program Basic' && p.label === 'Oscillator Mode');
  writeParam(d, oscMode, 2);
  assert.deepEqual(prog.sendParam(oscMode, 2, d, ctx).map((m) => M.fn(U(m))), [0x41, 0x10]);
  // a program from elsewhere (a slot, a file): the whole program again
  const other = SIM.initProgram('Other');
  writeParam(other, cutoff, 42);
  out = prog.sendParam(cutoff, 42, other, ctx);
  assert.equal(M.fn(U(out.at(-1))), 0x40);
  // a copy beside the page's own data (the Generator, the speed test's one-change copies, a probe): the change alone,
  // nothing remembered; a probe with the page's values leaves the mode as it was
  const page = Uint8Array.from(other);
  const withPage = { ...ctx, data: { program: page } };
  const one = Uint8Array.from(page);
  writeParam(one, cutoff, 43);
  M.unit.mode = 2;
  out = prog.sendParam(cutoff, 43, one, withPage);
  assert.deepEqual(out.map((m) => M.fn(U(m))), [0x4e, 0x41]);
  assert.equal(M.unit.mode, 3);
  assert.deepEqual(Array.from(T.synced.program), Array.from(other), 'what the unit holds is unchanged');
  M.unit.mode = 2;
  assert.deepEqual(prog.sendParam(cutoff, 42, Uint8Array.from(page), withPage).map((m) => M.fn(U(m))), [0x4e, 0x41]);
  assert.equal(M.unit.mode, 2, 'a probe');
  assert.deepEqual(prog.sendParam(cutoff, 42, Uint8Array.from(page), { deviceId: 0, channel: 0 }).map((m) => M.fn(U(m))), [0x4e, 0x41]);
  assert.equal(M.unit.mode, 2, 'a probe with no editor behind it');
});

test('microX: the speed card measures by the program edit buffer', async () => {
  const { speedPlan } = await import('../js/devices/generic/speedtest.js');
  T.keep('program', null);
  M.unit.mode = 0;
  assert.equal(speedPlan(def)?.method, 'edit');
  assert.equal(speedPlan(def)?.obj.key, 'program');
  assert.equal(T.synced.program, null, 'choosing it changed nothing');
  assert.equal(M.unit.mode, 0);
});

test('microX: every 41 / 53 / 6D / 6F the pages send is taken by the simulator', () => {
  const sim = def.simulate();
  const check = (object, mm) => {
    const params = T[object].filter((p) => p.sg >= 0 && p.si != null && !p.spare && p.perf === undefined);
    answer(sim, M.msg.mode(ctx, mm));
    let n = 0;
    for (const p of params.slice(0, 400)) {
      const r = answer(sim, M.msg.param(ctx, mm, p.sg, p.si, 0));
      assert.equal(r, 0x23, `${object} ${p.key} ${p.label} (${p.sg}/${p.si})`);
      n++;
    }
    return n;
  };
  assert.ok(check('PROGRAM', 3) > 300);
  assert.ok(check('COMBI', 1) > 300);
  assert.ok(check('MULTI', 4) > 300);
  O.kitState.kit = 3;
  const kitP = T.KIT.find((p) => p.note === 36 && p.label === 'Pan');
  const d = SIM.initKit();
  T.keep('drumkit', d);
  writeParam(d, kitP, 20);
  M.unit.mode = 0;
  assert.equal(answer(sim, M.msg.kitParam(ctx, 3, 36, kitP.si, 20)), 0x24, '53 outside Global is refused');
  const out = obj('drumkit').sendParam(kitP, 20, d, ctx);
  assert.deepEqual(out.map((m) => M.fn(U(m))), [0x4e, 0x53], 'a kit change takes the unit to Global');
  assert.equal(U(out[1])[6], 48, 'the key byte is the slot + 12');
  for (const m of out) assert.equal(answer(sim, m), 0x23);
  assert.equal(readParam(sim.kits[3], kitP), 20);
  const top = T.KIT.find((p) => p.note === 120 && p.label === 'Pan');
  writeParam(d, top, 30);
  const whole = obj('drumkit').sendParam(top, 30, d, ctx);
  assert.deepEqual(whole.map((m) => M.fn(U(m))), [0x52], 'keys 53 cannot reach go as the whole kit');
  assert.equal(answer(sim, whole[0]), 0x23);
  assert.equal(readParam(sim.kits[3], top), 30);
  O.arpState.pattern = 7;
  const gate = T.ARP.find((p) => p.step === 4 && p.lane === 'Gate');
  const a = SIM.initArp();
  T.keep('arppattern', a);
  writeParam(a, gate, 77);
  assert.deepEqual(obj('arppattern').sendParam(gate, 77, a, ctx).map((m) => M.fn(U(m))), [0x69], 'in Global a pattern goes whole');
  M.unit.mode = 0;
  answer(sim, M.msg.mode(ctx, 0));
  const o2 = obj('arppattern').sendParam(gate, 77, a, ctx);
  assert.equal(M.fn(U(o2[0])), 0x6d);
  assert.equal(answer(sim, o2[0]), 0x23);
  assert.equal(readParam(sim.arps[7], gate), 77);
  O.extState.set = 5;
  const ccA2 = T.EXT.find((p) => p.label === 'Knob A-2 CC Assign');
  const e = SIM.initExt(5);
  T.keep('setup', e);
  writeParam(e, ccA2, 74);
  const o3 = obj('setup').sendParam(ccA2, 74, e, ctx);
  assert.equal(M.fn(U(o3[0])), 0x6f);
  assert.equal(answer(sim, o3[0]), 0x23);
  assert.equal(readParam(sim.exts[5], ccA2), 74);
});

test('microX: slots read, name and store every kind', () => {
  const sim = def.simulate();
  const prog = obj('program');
  assert.equal(prog.slots.slotLabel(0, 0), 'A000');
  assert.equal(prog.slots.slotLabel(5, 0), 'G001');
  assert.equal(prog.slots.names(5)[0], 'Acoustic Piano');
  assert.equal(prog.slots.names(0), null);
  assert.equal(prog.slots.writable(5), false);
  const d = SIM.initProgram('Stored');
  for (const m of prog.slots.store(3, 9, ctx, d)) assert.ok([0x21, 0x23].includes(answer(sim, m)), M.describe(U(m)));
  assert.equal(O.nameOf(sim.programs[3 * 128 + 9]), 'Stored');
  const c = SIM.initCombi('Stored C');
  for (const m of obj('combination').slots.store(2, 127, ctx, c)) assert.ok([0x21, 0x23].includes(answer(sim, m)));
  assert.equal(O.nameOf(sim.combis[2 * 128 + 127]), 'Stored C');
  const mu = SIM.initMulti('Stored M');
  for (const m of obj('multi').slots.store(0, 100, ctx, mu)) assert.ok([0x21, 0x23].includes(answer(sim, m)));
  assert.equal(O.nameOf(sim.multis[100]), 'Stored M');
  for (const [k, list, n] of [['drumkit', 'kits', 39], ['arppattern', 'arps', 250], ['setup', 'exts', 63]]) {
    const x = obj(k).init();
    x.set([...'Stored item     '].map((ch) => ch.charCodeAt(0)));
    for (const m of obj(k).slots.store(0, n, ctx, x)) assert.equal(answer(sim, m), 0x23, k);
    assert.equal(O.nameOf(sim[list][n]), 'Stored item', k);
  }
});

test('microX: the GenericContext reads, names and read-back against the simulator (self-tests)', async () => {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const { runSelfTests } = await import('../js/devices/generic/selftest.js');
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 1500, bytesPerSecond: 200000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => { throw e; }, setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'korg-microx', title: 'Korg microX', model: 'microX', sysex: '42', hasDef: true }, def);
  g.renderStatus = () => {};
  g.loadStandard = async () => {};
  await g.connect();
  const r = await runSelfTests(g, { writes: true, confirm: async () => true });
  const bad = r.results.filter((x) => x.status === 'fail');
  assert.deepEqual(bad.map((x) => `${x.key}: ${x.detail}`), []);
  assert.ok(r.results.filter((x) => x.status === 'pass').length >= 8, `${r.results.length} tests`);
  g.destroy();
});

test('microX: UTILITY commands', () => {
  const P = T.P;
  const d = SIM.initProgram();
  d[0x6c] = (d[0x6c] & ~3) | 1; // Double
  d[0x86] = 1; d[0x120] = 2;
  const sw = C.swapOscillators(d);
  assert.equal(sw[0x86], 2); assert.equal(sw[0x120], 1);
  assert.deepEqual(Array.from(C.swapOscillators(sw)), Array.from(d));
  const lfo1 = P.program.find((p) => p.group === 'OSC1 LFO1' && p.label === 'Frequency');
  const lfo2 = P.program.find((p) => p.group === 'OSC1 LFO2' && p.label === 'Frequency');
  writeParam(d, lfo1, 11); writeParam(d, lfo2, 22);
  const sl = C.swapLfos(d, P.program, 0);
  assert.deepEqual([readParam(sl, lfo1), readParam(sl, lfo2)], [22, 11]);
  // effects: copy and swap
  d[0x38] = 16; d[0x4c] = 53;
  const sm = C.swapMasterEffects(d);
  assert.deepEqual([sm[0x38], sm[0x4c]], [53, 16]);
  const ci = C.copyEffect(d, 'IFX', d, 'MFX2');
  assert.equal(ci[0x20], 53);
  // arpeggiator: combination B into a program
  const combi = SIM.initCombi();
  const patB = P.combination.find((p) => p.group === 'Arp. B' && p.label === 'Pattern');
  writeParam(combi, patB, 9);
  const ca = C.copyArpeggiator(P, d, 'program', 'A', combi, 'combination', 'B');
  assert.equal(readParam(ca, P.program.find((p) => p.group === 'Arpeggiator' && p.label === 'Pattern')), 9);
  // Copy From Combi: status EXT (2 in a combination) is EXT (3) in a multi; the multi keeps its name
  const st = P.combination.find((p) => p.section === 't1' && p.label === 'Status');
  writeParam(combi, st, 2);
  const multi = SIM.initMulti('My Multi');
  const mm = C.copyCombiIntoMulti(P, multi, combi, { to: 1 });
  assert.equal(readParam(mm, P.multi.find((p) => p.section === 't9' && p.label === 'Status')), 3);
  assert.equal(O.nameOf(mm), 'My Multi');
  assert.equal(O.nameOf(mm.subarray(O.TRACK_NAME_AT(0))), 'TRACK 1', 'track names stay');
  // GM Initialize
  const gm = C.gmInitialize(P, multi);
  assert.equal(readParam(gm, P.multi.find((p) => p.section === 't9' && p.label === 'Program Select')), 6 << 7);
  assert.equal(readParam(gm, P.multi.find((p) => p.section === 't0' && p.label === 'Program Select')), 5 << 7);
  // Detune BPM Adjust: 60 -> 120 bpm is an octave
  const det = C.detuneBpm(P, 'combination', SIM.initCombi(), 2, 60, 120);
  assert.equal(readParam(det, P.combination.find((p) => p.section === 't2' && p.label === 'Detune (BPM Adj.)')), 1200);
  // steps
  const a = SIM.initArp();
  for (let s = 0; s < 48; s++) a[0x20 + 6 * s] = s;
  a[0x11] = 4;
  assert.deepEqual(Array.from(C.deleteStep(C.insertStep(a, 3), 3)).slice(0, 0x20 + 6 * 47), Array.from(a).slice(0, 0x20 + 6 * 47));
  assert.deepEqual(Array.from(C.rotateSteps(C.rotateSteps(a, true), false)), Array.from(a));
  assert.equal(C.rotateSteps(a, true)[0x20], 3, 'Forward: step 4 (the last of Length 4) to step 1');
  assert.deepEqual(Array.from(C.initializeSteps(a).subarray(0x20, 0x26)), [0, 50, 64, 0, 0, 0]);
  assert.equal(C.copySteps(a, 0, 10, 2)[0x20 + 6 * 11], 1);
  // global, kits, external control
  const glob = SIM.initGlobal(); glob[8 + 12 * 2 + 5] = 33;
  assert.equal(C.copyScale(glob, 2, 7)[8 + 12 * 7 + 5], 33);
  const kit = SIM.initKit(); kit[0x10 + 0x20 * 36 + 3] = 99;
  assert.equal(C.copyKeySetup(kit, kit, 36, 40, 2)[0x10 + 0x20 * 40 + 3], 99);
  const ext = C.resetExtSet();
  assert.equal(O.nameOf(ext), 'ExternalSet000');
  assert.ok(ext.subarray(16).every((x) => x === 0));
  // the page actions exist for each object
  for (const [k, labels] of [['program', ['Copy Oscillator', 'Swap Oscillator', 'Swap LFO 1&2', 'Copy Arpeggiator', 'Copy Insert Effect', 'Copy Master Effect', 'Swap Master Effect']],
    ['combination', ['Detune BPM Adjust']], ['multi', ['Copy From Combi', 'GM Initialize']], ['global', ['Copy Scale', 'Save microX Editor file...', 'Export PCG...']],
    ['drumkit', ['Copy Drum Kit', 'Copy Key Setup']], ['arppattern', ['Copy Arpeggio Pattern', 'Initialize Steps', 'Copy Step', 'Delete Step', 'Insert Step', 'Rotate Step']],
    ['setup', ['Reset Ext. Control Setup']], ['master', ['All Sound Off', 'Local Off', 'Local On']]]) {
    const have = obj(k).actions.map((x) => x.label);
    for (const l of labels) assert.ok(have.includes(l), `${k}: ${l}`);
  }
});

test('microX: Branch Library items, sending back and the complete dump', () => {
  const sim = def.simulate();
  const all = U(sim.handle(U(M.msg.allDataRequest(ctx)))[0]);
  const items = def.libraryItems([all], ctx);
  const count = (o) => items.filter((x) => x.object === o).length;
  assert.deepEqual(['global', 'drumkit', 'arppattern', 'combination', 'program', 'multi', 'setup'].map(count), [1, 40, 251, 384, 640, 128, 64]);
  const b17 = items.find((x) => x.label === 'Program B017');
  assert.equal(b17.name, 'Program B017');
  assert.equal(answer(sim, b17.msgs[0]), 0x23, 'one program into memory');
  const bank = U(sim.handle(U(M.msg.combisRequest(ctx, 1, 1, 0)))[0]);
  const ci = def.libraryItems([bank], ctx);
  assert.equal(ci.length, 128);
  assert.equal(ci[0].label, 'Combination B000');
  // skipped: answers, requests, short dumps; kept: dumps (on the global channel)
  assert.ok(def.skipOnSend(U([0xf0, 0x42, 0x30, 0x7a, 0x23, 0xf7])));
  assert.ok(def.skipOnSend(U(M.msg.programRequest(ctx))));
  assert.ok(def.skipOnSend(bank.slice(0, 100).map((x, i, a) => (i === a.length - 1 ? 0xf7 : x))));
  assert.equal(def.skipOnSend(bank), null);
  const other = U(bank); other[2] = 0x35;
  assert.equal(def.rewriteOnSend(other, ctx)[0][2], 0x30, 'SysEx goes on the unit\'s global channel');
  // the edit buffers go back in their modes, with the dump's selection, and the mode it was in at the end
  const mode = U(sim.handle(U(M.msg.modeRequest(ctx)))[0]);
  def.rewriteOnSend(mode, ctx);
  const back = def.rewriteOnSend(U(M.msg.multi(ctx, SIM.initMulti())), ctx);
  assert.deepEqual(back[0], M.msg.mode(ctx, 4));
  assert.deepEqual(back[1], [0xf3, 0]);
  assert.deepEqual(back.at(-1), M.msg.mode(ctx, 0), 'back to COMBI PLAY');
  assert.ok(def.awaitOnSend(U(M.msg.writeProgram(ctx, 0, 0))).ok(U([0xf0, 0x42, 0x30, 0x7a, 0x21, 0xf7])));
  // every complete dump step is a request the definition lists
  for (const s of def.fullDump) assert.ok(def.requests.some((r) => r.label === s.request), s.request);
});

test('microX: Korg\'s files into the Head Library, and the edit buffer files', () => {
  const d = SIM.initProgram('From File');
  const bytes = writeKorgFile('X1prog', { current: { program: d }, state: { program: [2, 7] } });
  const items = def.readFile('test.X1prog', bytes);
  assert.equal(items.length, 1);
  assert.equal(items[0].object, 'program');
  assert.equal(items[0].name, 'From File');
  const id = def.files[0].identify(bytes, 'test.X1prog');
  assert.match(id.notes, /1 program/);
  const msgs = L.fileMessages(ctx, { type: 'X1prog', items: [{ object: 'program', data: d, bank: 2, index: 7 }], current: { program: d }, state: { program: [2, 7] } });
  assert.equal(M.fn(U(msgs.at(-1))), 0x40, 'a single program file goes to the edit buffer');
  assert.deepEqual(msgs[0], M.msg.mode(ctx, 2));
  const kits = writeKorgFile('Xalldkit', { items: Array.from({ length: 40 }, (_, i) => ({ object: 'drumkit', data: SIM.initKit(`K${i}`), index: i })) });
  const res = L._test.readEditorFile(kits, 'k.Xalldkit');
  const km = L.fileMessages(ctx, res);
  assert.equal(km.length, 1, 'all 40 kits as one dump');
  assert.equal(M.dumpWhere(U(km[0])).t, 0);
});

test('microX: translator round trips (same model exactly; combination into multi)', () => {
  const P = T.P;
  const p = SIM.initProgram('Round Trip');
  const cutoff = P.program.find((x) => x.group === 'Filter1 Basic' && x.label === 'A Frequency');
  writeParam(p, cutoff, 33);
  const prog = obj('program');
  const c = prog.toCommon(p);
  assert.equal(c.extra.family, 'korg-microx');
  assert.deepEqual(Array.from(prog.fromCommon(c, SIM.initProgram()).data), Array.from(p));
  const back = prog.fromCommon({ ...c, extra: undefined }, SIM.initProgram());
  assert.ok(back.data.length === 444);
  const combi = SIM.initCombi('Combi X');
  const cc = obj('combination').toCommon(combi);
  assert.deepEqual(Array.from(obj('combination').fromCommon(cc, SIM.initCombi()).data), Array.from(combi));
  const asMulti = obj('multi').fromCommon(cc, SIM.initMulti()).data;
  assert.equal(asMulti.length, 1220);
  const kit = SIM.initKit('Kit X');
  const kc = obj('drumkit').toCommon(kit);
  assert.deepEqual(Array.from(obj('drumkit').fromCommon(kc, SIM.initKit()).data), Array.from(kit));
  const pat = SIM.initArp('Pat');
  assert.deepEqual(Array.from(obj('arppattern').fromCommon(obj('arppattern').toCommon(pat), SIM.initArp()).data), Array.from(pat));
});

test('microX: the effect routing picture stays readable', () => {
  const draw = obj('program').groupInfo['IFX Setup'].draw;
  const el = draw({ data: SIM.initProgram() });
  const svg = el.childNodes.find?.((c) => c.tagName?.toLowerCase() === 'svg') || el.firstChild;
  const width = Number(svg.getAttribute('width'));
  assert.ok(width <= FX_GALLERY.maxWidth, `${width} wide`);
});

test('microX: the realtime controls send what the panel sends', () => {
  const rt = obj('master');
  const p = (k) => rt.params.find((x) => x.key === k);
  assert.deepEqual(p('rt0').send(100, ctx), [[0xb0, 74, 100]]);
  assert.deepEqual(p('rtpb').send(0, ctx), [[0xe0, 0, 0x40]], 'pitch bend LSB first (Korg\'s editor sends it the other way round)');
  assert.deepEqual(p('rtmv').send(127, ctx), [M.msg.masterVolume(ctx, 127 << 7)]);
  const prog = SIM.initProgram();
  const kb = T.PROGRAM.find((x) => x.label === 'Knob1-B Assign');
  writeParam(prog, kb, 13); // Flt Cutoff (CC#74)
  M.unit.mode = 2;
  assert.deepEqual(p('rtb0').send(5, { ...ctx, data: { program: prog } }), [[0xb0, 74, 5]]);
  assert.match(p('rtb0').dynamic(null, { ...ctx, data: { program: prog } }).label, /Flt Cutoff/);
});

test('microX: the unit backup reads, every program within its ranges', { skip: !existsSync(`${BACKUP}/programs.bin`) }, () => {
  const all = readFileSync(`${BACKUP}/programs.bin`);
  const n = Math.floor(all.length / 444);
  assert.equal(n, 640);
  const P = T.PROGRAM.filter((p) => !p.spare && p.perf === undefined && !p.fx && p.offset != null && !p.get);
  let out = 0;
  for (let i = 0; i < n; i++) {
    const d = Uint8Array.from(all.subarray(i * 444, (i + 1) * 444));
    for (const p of P) {
      const q = p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p;
      if (q.hidden) continue;
      const v = readParam(d, p);
      if (v < q.min || v > q.max) out++;
    }
  }
  assert.equal(out, 0, 'values outside their ranges');
});

test('microX: a timbre\'s or track\'s program is the number byte, then the bank (as checked on the unit)', () => {
  const p = obj('combination').params.find((x) => x.section === 't0' && x.label === 'Program Select');
  const d = obj('combination').init();
  d[0x80] = 0x45; d[0x81] = 0x03; // Groovy Monsters, timbre 1: D069
  assert.equal(readParam(d, p), (3 << 7) | 69);
  assert.match(p.options.find(([v]) => v === readParam(d, p))[1], /^D069/);
  const c = { ...ctx, data: {} };
  obj('combination').sendParam(p, readParam(d, p), d, c); // the first change sends the whole combination
  writeParam(d, p, (6 << 7) | 0x30); // the unit took 41 value 06 30 as bytes 30 06
  assert.deepEqual([d[0x80], d[0x81]], [0x30, 0x06]);
  const [m] = obj('combination').sendParam(p, readParam(d, p), d, c).slice(-1);
  assert.deepEqual(Array.from(m.slice(4, 8)), [0x41, 0x01, 0x00, 0x01]);
  assert.deepEqual(Array.from(m.slice(-3, -1)), [0x06, 0x30]);
  if (!existsSync(`${BACKUP}/combis.bin`)) return;
  for (const [key, file, size] of [['combination', 'combis', 544], ['multi', 'multis', 1220]]) {
    const all = readFileSync(`${BACKUP}/${file}.bin`);
    const ps = obj(key).params.filter((x) => x.label === 'Program Select');
    let bad = 0;
    for (let i = 0; i < all.length / size; i++) {
      const b = Uint8Array.from(all.subarray(i * size, (i + 1) * size));
      for (const q of ps) if (readParam(b, q) > 895) bad++;
    }
    assert.equal(bad, 0, `${key}: programs outside A000..g(d)128`);
  }
});

test('microX: what the unit sends moves the pages (two-way editing, as Korg\'s editor)', async () => {
  const { incoming } = await import('../js/devices/defs/korg-microx.js');
  const prog = SIM.initProgram();
  const lvl = T.PROGRAM.find((p) => p.label === 'High Level' && p.group === 'OSC1');
  const d1 = incoming('program', U(M.msg.param(ctx, 3, lvl.sg, lvl.si, 99)), prog);
  assert.equal(readParam(d1, lvl), 99, 'a Prog Edit 41');
  assert.equal(incoming('program', U(M.msg.param(ctx, 1, lvl.sg, lvl.si, 99)), prog), null, 'a Combi Edit 41 is not about programs');
  const combi = SIM.initCombi();
  const vol2 = T.COMBI.find((p) => p.label === 'Volume' && p.sg === 2);
  assert.equal(readParam(incoming('combination', U(M.msg.param(ctx, 0, 1, vol2.si, 33)), combi), vol2), 33, 'Combi Play: sg + 1');
  O.kitState.kit = 4;
  const pan = T.KIT.find((p) => p.note === 36 && p.label === 'Pan');
  assert.equal(readParam(incoming('drumkit', U(M.msg.kitParam(ctx, 4, 36, pan.si, 20)), SIM.initKit()), pan), 20, '53: key byte = slot + 12');
  assert.equal(incoming('drumkit', U(M.msg.kitParam(ctx, 5, 36, pan.si, 20)), SIM.initKit()), null, 'another kit');
  const other = SIM.initProgram('From the unit');
  assert.equal(O.nameOf(incoming('program', U(M.msg.program(ctx, other)), prog)), 'From the unit', 'a dump the unit sends');
});

test('microX: the panel\'s own messages (captured on the unit 2026-12-22) move the pages', () => {
  const { incoming } = T;
  // ARP ON/OFF in PROG PLAY: NRPN 00 02 and 41 02 00 01 00 01 00 vv (Prog Edit 1C index 1, Arpeggiator Switch)
  const sw = T.PROGRAM.find((p) => p.label === 'Arpeggiator Switch');
  const on = SIM.initProgram();
  writeParam(on, sw, 1);
  const off = incoming('program', U([0xf0, 0x42, 0x30, 0x7a, 0x41, 0x02, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00, 0xf7]), on);
  assert.equal(readParam(off, sw), 0, 'ARP ON/OFF (off)');
  assert.equal(readParam(incoming('program', U([0xf0, 0x42, 0x30, 0x7a, 0x41, 0x02, 0x00, 0x01, 0x00, 0x01, 0x00, 0x01, 0xf7]), off), sw), 1, 'ARP ON/OFF (on)');
  // the other play-mode groups through the OS's tables
  assert.equal(T.editKey('program', 2, 2, 0), '29:0', 'Prog Play group 2 = Prog Edit 1D (Pattern)');
  assert.equal(T.editKey('program', 2, 3, 4), '0:26', 'Prog Play group 3 index 4 = Octave Up/Down');
  assert.equal(T.editKey('combination', 0, 0x0b, 0), '0:6', 'Combi Play group 0B index 0 = SW1 On/Off');
  assert.equal(T.editKey('multi', 2, 1, 1), null, 'not about multis');
  // PROGRAM [A] -> 4E 02, COMBINATION [A] -> 4E 00: the mode follows, and the next change sends the object whole
  const r = obj('program').receive;
  T.keep('program', SIM.initProgram());
  M.unit.mode = 0;
  assert.equal(r(U([0xf0, 0x42, 0x30, 0x7a, 0x4e, 0x02, 0xf7]), SIM.initProgram(), ctx), null);
  assert.equal(M.unit.mode, 2, 'PROGRAM [A]: Prog Play');
  assert.equal(T.synced.program, null, 'the edit buffer may hold another program now');
  r(U([0xf0, 0x42, 0x30, 0x7a, 0x4e, 0x00, 0xf7]), SIM.initProgram(), ctx);
  assert.equal(M.unit.mode, 0, 'COMBINATION [A]: Combi Play');
});

// Row 78 (the user's report of 2026-12-22): the Multi page is the channels page plus the rest (no Multi channels page),
// the combination the same; the Global page's program / combination categories are a Category tab after User Scale, in
// aligned cards; the arpeggio pattern page says what the Tones are; bank names read in the background over DIN go slot
// by slot; a reply's timeout follows the wire over DIN.
test('microX: row 78 pages (Tracks / Timbres tabs, Category tab, the Tones explained)', async () => {
  const { row78Pages, checkRow78 } = await import('./helpers/korgx-row78.js');
  checkRow78(await row78Pages(def), 16);
});

test('microX: over DIN a bank\'s names go slot by slot, and a long reply waits as long as the wire takes', () => {
  const s = obj('program').slots;
  assert.equal(s.bySlot({ link: { key: 'din' } }), true);
  assert.equal(s.bySlot({ link: { key: 'usb' } }), false);
  assert.equal(typeof s.fetchName, 'function');
  for (const k of ['combination', 'multi', 'drumkit', 'arppattern']) assert.equal(typeof obj(k).slots?.fetchName, 'function', k);
  // the measured send pace of a DIN port is "back to back" (1 000 000 bytes/s); the 64 960-byte bank takes 20.8 s there
  const api = (key, replyBps) => ({ g: { client: { s: { timeout: 2500, bytesPerSecond: 1_000_000, replyBps } } }, ctx: { link: { key } } });
  assert.ok(M.replyTimeout(api('din', 1_000_000), 64960) > 25000, 'DIN: capped at the wire');
  assert.ok(M.replyTimeout(api('din', 2900), 64960) > 25000);
  assert.ok(M.replyTimeout(api('usb', 60000), 64960) < 6000, 'USB: its own speed');
});

test('bank g(d): every number is named after the kit it plays (all 128 read on a microX)', () => {
  const names = obj('program').slots.names(6);
  assert.equal(names.length, 128);
  assert.ok(names.every(Boolean));
  const starts = names.map((n, i) => (i === 0 || n !== names[i - 1] ? [i, n] : null)).filter(Boolean);
  assert.deepEqual(starts, [[0, 'STANDARD Kit'], [8, 'ROOM Kit'], [16, 'POWER Kit'], [24, 'ELECTRONIC Kit'], [25, 'ANALOG Kit'],
    [32, 'JAZZ Kit'], [40, 'BRUSH Kit'], [48, 'ORCHESTRA Kit'], [56, 'SFX Kit'], [64, 'STANDARD Kit']]);
});
