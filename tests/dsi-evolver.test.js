// Dave Smith Instruments Evolver (js/devices/defs/dsi-evolver.js): every byte of the 192-byte program named once,
// the SysEx parameter / step / main messages (two nibbles, low first), the dumps and their sizes, names stored with
// the program, the 16-bit waveshapes, the translator; and every byte of the 1024 factory programs of the OS package
// inside the editor's value lists and ranges (when re/sequential/evolver/fw has them). The Poly Evolver: its combos
// (every byte, messages, slots, translator), its 28 globals, the identity, and the editor against the Poly Evolver
// Keyboard Main OS 2.2's tables and the 768 factory combos (tools/sequential/check_pek.mjs; when re/ has them).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, * as E from '../js/devices/defs/dsi-evolver.js';
import * as P from '../js/devices/defs/dsi-evolver-poly.js';
import { unpackMS } from '../js/devices/defs/dsi-common.js';

const FW = 're/sequential/evolver/fw';
const prog = def.objects.find((o) => o.key === 'program');

test('Evolver program: the 128 parameters and 64 steps each own one byte; the name after them', () => {
  const seen = new Set();
  for (const p of E.PARAMS) { assert.ok(!seen.has(p.offset), p.key); seen.add(p.offset); assert.ok(p.options || p.max != null, p.key); }
  assert.equal(seen.size, 192);
  assert.deepEqual([...seen].sort((a, b) => a - b), Array.from({ length: 192 }, (_, i) => i));
  const k = (key) => E.PARAMS.find((p) => p.key === key);
  assert.equal(k('keyMode').options.length, 24);
  assert.equal(k('osc3Shape').options[0][1], '1 Sine', 'waveshape 1 = the VS ROM wave 32');
  assert.equal(k('osc3Shape').options[94][1], '95 Silence');
  assert.equal(k('osc3Shape').options[96][1], '97 User 1');
  assert.equal(k('seq1s1').options.at(-1)[1], 'Off');
  assert.equal(k('seq2s1').options.at(-1)[1], 'Reset');
  assert.equal(k('seq1Dest').options.length, 76);
  assert.equal(k('osc1Glide').format(150), 'F51');
  assert.equal(k('osc1Glide').format(200), 'Off');
  assert.equal(k('osc1Freq').options[60][1], 'C3', 'C3 is middle C on the display');
});

test('Evolver messages: parameter, step and main changes; requests; dumps of 228 / 226 / 24 / 38 / 300 bytes', () => {
  assert.deepEqual(E.paramMsg(16, 0xa4), [0xf0, 1, 0x20, 1, 0x01, 16, 0x4, 0xa, 0xf7]);
  assert.deepEqual(E.stepMsg(17, 101), [0xf0, 1, 0x20, 1, 0x08, 17, 5, 6, 0xf7]);
  assert.deepEqual(E.mainMsg(14, 3), [0xf0, 1, 0x20, 1, 0x09, 14, 3, 0, 0xf7]);
  assert.deepEqual(prog.sendParam(E.PARAMS.find((p) => p.key === 'seq2s3'), 7), E.stepMsg(18, 7));
  const d = E.initProgram();
  E.setName(d, 'Wobble Bass');
  const f = E.programFrame(d, 3, 127);
  assert.equal(f.length, 228); assert.equal(E.editFrame(d).length, 226);
  const r = E.decodeProgram(f);
  assert.deepEqual([r.bank, r.prog], [3, 127]);
  assert.deepEqual(r.data.subarray(0, 192), d.subarray(0, 192));
  const n = E.nameFrame(d, 3, 127);
  assert.equal(n.length, 24); assert.equal(E.nameOfMsg(n), 'Wobble Bass');
  const stored = prog.slots.store(3, 127, {}, d);
  assert.deepEqual(stored, [f, n], 'Store sends the program and its name');
  const sim = def.simulate();
  const [m] = sim.handle(E.requestMain());
  assert.equal(m.length, 38);
  assert.equal(E.decodeMain(m)[2], 100);
  const w = Int16Array.from({ length: 128 }, (_, i) => (i * 517 - 30000) | 0);
  const wf = E.waveFrame(100, w);
  assert.equal(wf.length, 300);
  assert.deepEqual(E.decodeWave(wf), { n: 100, samples: w });
});

test('Evolver translator: the whole program in the family; a voice through the common model', () => {
  const d = E.initProgram();
  const c = prog.toCommon(d);
  assert.equal(c.name, 'Basic Program');
  assert.deepEqual(prog.fromCommon(c, new Uint8Array(E.PROGRAM_SIZE)).data, d);
  const r = prog.fromCommon({ ...c, extra: undefined }, E.initProgram());
  assert.ok(r.report.mapped.includes('cutoff'));
});

const factory = ['Evolver_Programs_All_3-0.syx', 'Key_Programs_1.01.syx'].filter((f) => fs.existsSync(`${FW}/${f}`));
test('Evolver factory programs: every byte of all 1024 inside the editor\'s lists and ranges (when re/ has them)', { skip: !factory.length && 'no factory programs in re/' }, () => {
  let n = 0, named = 0;
  for (const f of factory) {
    const msgs = [];
    const b = fs.readFileSync(`${FW}/${f}`);
    for (let i = 0, s = -1; i < b.length; i++) { if (b[i] === 0xf0) s = i; else if (b[i] === 0xf7 && s >= 0) { msgs.push(b.subarray(s, i + 1)); s = -1; } }
    for (const m of msgs) {
      if (E.isName(m)) { named++; continue; }
      assert.ok(E.isProgram(m), `${f}: a ${m.length}-byte message`);
      const d = E.decodeProgram(m).data;
      assert.deepEqual(d.subarray(0, 192), unpackMS(m.subarray(7, -1), 192));
      for (const p of E.PARAMS) {
        const v = p.get(d);
        const ok = p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max;
        assert.ok(ok, `${f} program ${m[5] + 1}-${m[6] + 1}: ${p.key} = ${v}`);
      }
      n++;
    }
  }
  assert.equal(n, 1024);
  assert.equal(named, factory.includes('Key_Programs_1.01.syx') ? 512 : 0);
});
// ------------------------------------------------------------------ the Poly Evolver (dsi-evolver-poly.js)
const combo = def.objects.find((o) => o.key === 'combo');
const system = def.objects.find((o) => o.key === 'system');

test('Poly Evolver combo: 4 parts x 16 bytes each owned once, the name at 64-79, labels and lists from the OS', () => {
  const seen = new Set();
  for (const p of P.COMBO_PARAMS) { assert.ok(!seen.has(p.offset), p.key); seen.add(p.offset); assert.equal(p.section, `p${(p.offset >> 4) + 1}`); }
  assert.deepEqual([...seen].sort((a, b) => a - b), Array.from({ length: 64 }, (_, i) => i));
  const k = (key) => P.COMBO_PARAMS.find((p) => p.key === key);
  assert.deepEqual(k('p1Mode').options.map(([, t]) => t), ['Off', 'Poly 4', 'Poly 3', 'Poly 2', 'Mono']);
  assert.deepEqual(k('p3MidiMode').options.map(([, t]) => t), ['Off', 'Notes', 'Cntrls', 'On All']);
  assert.equal(k('p2Channel').options[0][1], 'All');
  assert.equal(k('p4Trigger').options.length, 14);
  assert.equal(k('p1LowKey').options[60][1], 'C3', 'C3 is middle C');
  assert.equal(k('p1HighKey').options[127][1], 'G8');
  assert.deepEqual([k('p1Tempo').min, k('p1Tempo').max], [30, 250]);
  assert.equal(k('p1Transpose').format(36), '0');
  assert.equal(k('p1Bank').options.length, 4, 'programs come from 4 banks');
  // the program each part plays is a number + name list of the program slots of its bank
  const prog = k('p2Program');
  assert.equal(prog.options.length, 128);
  const d = P.initCombo(); d[16 + 2] = 3;
  assert.deepEqual(prog.dynamic(d, { names: { program: new Map([['3:5', 'Bass']]) } }).options[5], [5, '006 Bass']);
  assert.deepEqual(combo.namesFrom, ['program']);
  assert.equal(combo.nameField.get(P.initCombo()), 'Basic Combo');
  assert.equal(combo.multi.count, 4);
  assert.ok(combo.multi.columns.some((c) => c.role === 'channel') && combo.multi.columns.some((c) => c.role === 'patch'));
});

test('Poly Evolver combo messages: parameter, request, dump (100 bytes), edit buffer (98), modes; slots', () => {
  assert.deepEqual(P.comboParamMsg(22, 200), [0xf0, 1, 0x20, 1, 0x2a, 22, 8, 12, 0xf7]);
  assert.deepEqual(combo.sendParam(P.COMBO_PARAMS.find((p) => p.key === 'p2Tempo'), 200), P.comboParamMsg(22, 200));
  assert.deepEqual(P.requestCombo(2, 127), [0xf0, 1, 0x20, 1, 0x21, 2, 127, 0xf7]);
  const d = P.initCombo();
  P.COMBO_PARAMS.find((p) => p.key === 'p4Tempo').set(d, 250);
  P.setComboName(d, 'Split Bass');
  const f = P.comboFrame(d, 2, 127);
  assert.equal(f.length, 100);
  assert.equal(P.comboEditFrame(d).length, 98);
  const r = P.decodeCombo(f);
  assert.deepEqual([r.bank, r.combo], [2, 127]);
  assert.deepEqual(r.data, d);
  assert.deepEqual(P.decodeCombo(P.comboEditFrame(d)).data, d);
  assert.deepEqual(combo.slots.store(2, 127, {}, d), f);
  assert.deepEqual(combo.slots.recall(1, 9), [P.comboMode(), P.polyGlobalMsg(17, 1), P.polyGlobalMsg(16, 9)]);
  assert.deepEqual(combo.sendAll.build(d), [[0xf0, 1, 0x20, 1, 0x31, 0xf7], P.comboEditFrame(d)]);
  const name = combo.nameField.send(d);
  assert.equal(name.length, 16);
  assert.deepEqual(name[0], P.comboParamMsg(64, 'S'.charCodeAt(0)));
  assert.equal(combo.request, undefined, 'the combo edit buffer request is not used (OS 2.2 answers it without data)');
});

test('Poly Evolver globals: the 28 numbers (8, 12, 13, 15 unused), 5-bit numbers, Input Gain not sent', () => {
  assert.deepEqual(P.POLY_GLOBALS.map((p) => p.offset).sort((a, b) => a - b), Array.from({ length: 28 }, (_, i) => i).filter((n) => ![8, 12, 13, 15].includes(n)));
  assert.deepEqual(P.polyGlobalMsg(27, 1), [0xf0, 1, 0x20, 1, 0x09, 27, 1, 0, 0xf7]);
  const g = (key) => P.POLY_GLOBALS.find((p) => p.key === key);
  assert.equal(system.sendParam(g('inGain'), 3), null);
  assert.deepEqual(system.sendParam(g('damper'), 1), P.polyGlobalMsg(27, 1));
  assert.equal(g('polyChain').options[1][1], '5');
  assert.equal(g('clock').options.length, 7);
  assert.ok(g('combo').dynamic && g('program').dynamic, 'program and combo as lists');
  const st = P.INIT_POLY_GLOBALS(); st[24] = 2; st[16] = 99;
  const m = P.polyGlobalsFrame(st);
  assert.equal(m.length, 62);
  assert.ok(system.match(m) && !E.isMain(m));
  assert.deepEqual(system.decode(m), st);
});

test('Poly Evolver identity, Head Library hooks and demo mode', () => {
  const sim = def.simulate();
  const [id] = sim.handle([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]);
  assert.ok(def.identity(id));
  assert.equal(def.describeIdentity(id), 'Poly Evolver (main OS 2.2, voice OS 2.2, DSP 3.5)');
  assert.ok(def.identity([0xf0, 0x7e, 0x7f, 0x06, 0x02, 1, 0x20, 0, 0, 0, 3, 0, 0, 0, 0xf7]), 'the Evolver too');
  const d = P.initCombo(); P.setComboName(d, 'Layer');
  const f = P.comboFrame(d, 1, 4);
  assert.ok(def.recognise(f) && def.recognise(P.comboEditFrame(d)));
  assert.ok(def.isRequest(P.requestCombo(0, 0)) && def.isRequest([0xf0, 1, 0x20, 1, 0x38, 0xf7]));
  assert.match(def.describe(f), /Poly Evolver combo C2-005 Layer/);
  const items = def.libraryItems([f, E.programFrame(E.initProgram(), 0, 0)]);
  assert.deepEqual(items.map((x) => [x.object, x.label, x.name]), [['combo', 'Combo C2-005', 'Layer'], ['program', 'Program 1-001', '']]);
  // demo: a stored combo comes back; a combo request loads it into the combo edit buffer
  sim.handle(f);
  const [back] = sim.handle(P.requestCombo(1, 4));
  assert.deepEqual(P.decodeCombo(back).data, d);
  const both = sim.handle(E.requestMain());
  assert.ok(both.some(E.isMain) && both.some(P.isPolyGlobals));
});

test('Evolver panel buttons: Start/Stop and Reset as the manual writes them', () => {
  const press = (label) => { const sent = []; prog.actions.find((a) => a.label === label).run({ send: (m) => sent.push(...m) }); return sent; };
  assert.deepEqual(press('Start / stop sequencer'), [[0xf0, 0x01, 0x20, 0x01, 0x12, 0xf7]]);
  assert.deepEqual(press('Reset sequencer'), [[0xf0, 0x01, 0x20, 0x01, 0x04, 0xf7]]);
  assert.match(def.describe([0xf0, 0x01, 0x20, 0x01, 0x12, 0xf7]), /Start\/Stop/);
});

test('Poly Evolver combo translator: the whole combo in the family; parts through the common model', () => {
  const d = P.initCombo();
  const set = (k, v) => P.COMBO_PARAMS.find((p) => p.key === k).set(d, v);
  set('p1Mode', 4); set('p1HighKey', 59); set('p2Mode', 2); set('p2LowKey', 60); set('p2Channel', 3);
  const c = combo.toCommon(d);
  assert.equal(c.kind, 'performance');
  assert.equal(c.keyMode, 'split');
  assert.deepEqual(c.parts.map((x) => x.voices), [1, 3, 0, 0]);
  assert.equal(c.parts[1].channel, 2);
  assert.ok(c.parts[0].omni);
  assert.deepEqual(combo.fromCommon(c, new Uint8Array(P.COMBO_SIZE)).data, d);
  const r = combo.fromCommon({ name: 'Other', parts: [{ voices: 4 }, { voices: 2, channel: 1, low: 60 }] }, P.initCombo());
  assert.equal(P.comboNameOf(r.data), 'Other');
  assert.deepEqual([r.data[0], r.data[16], r.data[20], r.data[28]], [1, 0, 2, 60], 'part 1 takes the four voices, part 2 none');
  assert.ok(r.report.approximated.some((x) => /part 2: 0 of 2 voices/.test(x)));
});

const PEK = 're/sequential/evolver/poly-dl/key-os/Poly_Evolver_Key_OS_2.2_2.2_3.5/Poly_Evolver_Key_Main_2.2.syx';
test('Poly Evolver Keyboard Main OS 2.2: the editor as its tables, strings and receiver (when re/ has the OS)', { skip: !fs.existsSync(PEK) && 'no Poly Evolver OS in re/' }, async () => {
  const { checkPek } = await import('../tools/sequential/check_pek.mjs');
  const { fails, res } = await checkPek(fs.readFileSync(PEK));
  assert.deepEqual(fails, []);
  assert.equal(res.program, 192);
  assert.equal(res.factoryCombos, ['key-progs/PolyKey_Programs_Combos_1.01.syx', 'rack-progs/Poly_all_v1.0.syx'].filter((f) => fs.existsSync(`re/sequential/evolver/poly-dl/${f}`)).length * 384);
});
