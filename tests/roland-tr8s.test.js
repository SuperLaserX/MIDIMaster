// Roland TR-8S editor (js/devices/defs/roland-tr-8s*.js): the parameter map generated from the maker's script, the
// memory areas (SysEx addresses, the unit's binary blocks), every byte of a kit / pattern / the system named, the
// screen texts, the step and motion codecs, the simulator (RQ1 / DT1, block reads and writes, WRITE, the share area a
// new tone resets), the kit translator, the complete dump and the Head Library items. Synthetic data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import * as S from '../js/devices/defs/roland-tr-8s-samples.js';
import * as M from '../js/devices/defs/roland-tr-8s-mem.js';
import * as P from '../js/devices/defs/roland-tr-8s-params.js';
import * as PT from '../js/devices/defs/roland-tr-8s-pattern.js';
import { STRUCTS, LAYOUTS, STRINGS, PRESET_TONES } from '../js/devices/defs/roland-tr-8s-map.js';
import { Tr8sSim } from '../js/devices/defs/roland-tr-8s-sim.js';
import def, { _test as T, link } from '../js/devices/defs/roland-tr-8s.js';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';

const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p);
const byKey = (params, key) => params.find((p) => p.key === key);
const fmt = (params, key, d, v) => { const p = view(byKey(params, key), d); return formatParam(p, v); };

test('the generated map: sizes as the unit sends them', () => {
  assert.equal(LAYOUTS.kit.bin, 1312); // command 51
  assert.equal(LAYOUTS.sys.bin, 752); // command 31
  assert.equal(LAYOUTS.ptn.bin, 24504); // command 41
  assert.equal(M.VAR_SIZE, 4872); // a variation's 21 DT1s
  assert.equal(M.areaBytes(M.KIT), 2385); // the 31 DT1s of a kit
  assert.equal(M.areaBytes(M.SYS), 930);
  assert.equal(M.areaBytes(M.PTN), 193 + 10 * 4872);
  assert.equal(STRUCTS.kitCmn.size, 0x69);
  assert.equal(STRUCTS.instCommon.size + STRUCTS.instShare.size, 101);
  // the instruments in the binary block where the samples code finds INST TONE (checked on the unit)
  assert.equal(M.structAt(M.KIT, 'instCommon', 0).binOff, S.INST_TONE_AT);
  assert.equal(M.structAt(M.KIT, 'instCommon', 1).binOff - M.structAt(M.KIT, 'instCommon', 0).binOff, S.INST_STRIDE);
  assert.equal(PRESET_TONES.length, 624);
  assert.deepEqual(PRESET_TONES[0], ['808 Bass1', 1, 1]);
  assert.equal(PRESET_TONES[152][2], 4); // FM Kick Model
});

test('SysEx addresses of the areas', () => {
  const hex = (m) => m.slice(8, 12).map((b) => b.toString(16).padStart(2, '0')).join(' ');
  const kit = M.areaDefaults(M.KIT);
  assert.equal(hex(M.dt1For(M.KIT, 124, kit, M.structAt(M.KIT, 'instCommon', 3).offset, 4)[0]), '10 7c 13 00');
  assert.equal(hex(M.dt1For(M.KIT, 0, kit, M.structAt(M.KIT, 'kitMfxShare').offset, 1)[0]), '10 00 03 26');
  const ptn = M.areaDefaults(M.PTN);
  assert.equal(hex(M.dt1For(M.PTN, 9, ptn, M.PTN_COMMON + 2 * M.VAR_SIZE + 10, 2)[0]), '21 13 00 0a');
  assert.equal(hex(M.areaRequest(M.PTN, 127)), '2f 70 00 00');
  const sys = M.areaDefaults(M.SYS);
  assert.equal(hex(M.dt1For(M.SYS, 0, sys, P.categoryNameOffset(1), 16)[0]), '00 01 00 10');
  assert.equal(hex(M.dt1For(M.SYS, 0, sys, M.structAt(M.SYS, 'sysMidi').offset + 2, 1)[0]), '00 03 00 02');
  // the unit's own split of a kit: one DT1 per block (31)
  assert.equal(M.areaDt1s(M.KIT, 0, kit).length, 31);
  // a DT1 placed back where it came from
  for (const m of M.areaDt1s(M.PTN, 5, ptn)) { const l = M.locate(m); assert.equal(l.area, M.PTN); assert.equal(l.n, 5); }
});

test('binary blocks and 7-bit data convert both ways (random values in range)', () => {
  let seed = 3;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed; };
  for (const area of [M.KIT, M.PTN, M.SYS]) {
    const d = M.areaDefaults(area);
    for (const s of area.structs) for (const [, off, form, min, max] of STRUCTS[s.struct].fields) {
      if (form[0] === 's') { for (let i = 0; i < Number(form.slice(1)); i++) d[s.offset + off + i] = 32 + (rnd() % 90); continue; }
      const v = form === 'n8' ? (rnd() | 0) : min + (rnd() % (max - min + 1));
      M.setField(d, s.offset + off, form, v);
    }
    const back = M.fromBinary(area, M.toBinary(area, d));
    assert.deepEqual(back, d, area.key);
  }
  // a value the unit's memory holds out of range reads as the unit's default (as RQ1 answers it)
  const bin = M.toBinary(M.KIT, M.areaDefaults(M.KIT));
  const dly = M.structAt(M.KIT, 'kitDly');
  const coarse = STRUCTS.kitDly.fields.find(([n]) => n === 'PITCH COARSE');
  bin[dly.binOff + coarse[6]] = 0;
  assert.equal(M.getField(M.fromBinary(M.KIT, bin), dly.offset + coarse[1], 'n2'), 224);
});

test('every byte of a kit, a pattern\'s settings, the system and the panel state is a named parameter', () => {
  const cases = [
    [M.KIT, def.objects.find((o) => o.key === 'kit')],
    [M.SYS, def.objects.find((o) => o.key === 'system')],
    [M.STP, def.objects.find((o) => o.key === 'state')],
  ];
  for (const [area, obj] of cases) {
    const covered = new Set();
    for (const p of obj.params) if (p.offset !== undefined && !p.get) for (let i = 0; i < (p.nibbles || p.size || 1); i++) covered.add(p.offset + i);
    for (const s of area.structs) {
      if (s.struct === 'sysCategory') continue; // the USER category names: Samples page name boxes
      for (const [name, off, form] of STRUCTS[s.struct].fields) {
        const n = M.size7(form);
        if (form[0] === 's') { assert.ok(obj.nameField, `${area.key} ${name}: a name box`); continue; }
        for (let i = 0; i < n; i++) assert.ok(covered.has(s.offset + off + i), `${area.key} ${s.struct}.${name} not named`);
      }
    }
  }
  // the pattern's settings (its steps are the Pattern page's)
  const pp = def.objects.find((o) => o.key === 'pattern').params;
  for (const [name, off, form] of STRUCTS.ptnCmn.fields) if (form[0] !== 's') assert.ok(pp.some((p) => p.offset === off), `ptnCmn ${name}`);
  // no parameter is labelled with a bare script name where the unit's screen has one
  const kp = def.objects.find((o) => o.key === 'kit').params;
  assert.equal(byKey(kp, 'inst[0].INST TUNE').label, 'Tune');
  assert.equal(byKey(kp, 'kitRev.REVERB LEVEL').label, 'Level');
});

test('screen texts (Reference manual OS 3.00)', () => {
  const kp = def.objects.find((o) => o.key === 'kit').params;
  const d = M.areaDefaults(M.KIT);
  // INST: Tune -128..+127, Pan L127 / CENTER / R127, Gain in dB, kit Level
  assert.deepEqual(paramRange(byKey(kp, 'inst[0].INST TUNE')), { min: -128, max: 127 });
  assert.equal(fmt(kp, 'inst[0].INST PAN', d, 0), 'L127');
  assert.equal(fmt(kp, 'inst[0].INST PAN', d, 128), 'CENTER');
  assert.equal(fmt(kp, 'inst[0].INST GAIN', d, 81), '0.0dB');
  assert.equal(fmt(kp, 'kitCmn.KIT LEVEL', d, 107), '0.0dB');
  // delay: tempo sync note values, pitch shift -24 ... +12 semitones
  const sync = byKey(kp, 'kitDly.DELAY TEMPO SYNC');
  writeParam(d, sync, 1);
  assert.equal(fmt(kp, 'kitDly.DELAY TIME', d, 0), '1/32');
  assert.deepEqual(paramRange(byKey(kp, 'kitDly.PITCH COARSE')), { min: -24, max: 12 });
  // the delay parameters of one type only (TAPE ECHO's Mode with type 2)
  writeParam(d, byKey(kp, 'kitDly.DELAY TYPE'), 0);
  assert.equal(view(byKey(kp, 'kitDly.ECHO MODE'), d).hidden, true);
  writeParam(d, byKey(kp, 'kitDly.DELAY TYPE'), 2);
  assert.equal(view(byKey(kp, 'kitDly.ECHO MODE'), d).hidden, false);
  // MASTER FX: the share area named per type; FATTENER and VINYL SIM from the manual
  const mfxType = byKey(kp, 'kitMfxCommon.Type');
  writeParam(d, mfxType, 0); // COMPRESSOR
  assert.equal(view(byKey(kp, 'kitMfxShare.PRM03'), d).label, 'Thre');
  assert.equal(formatParam(view(byKey(kp, 'kitMfxShare.PRM03'), d), -40), '-40dB');
  assert.equal(formatParam(view(byKey(kp, 'kitMfxShare.PRM05'), d), 13), '1:INF');
  assert.equal(view(byKey(kp, 'kitMfxShare.PRM07'), d).hidden, true); // COMPRESSOR has 7 parameters
  assert.equal(view(byKey(kp, 'kitMfxShare.PRM07#raw'), d).hidden, false); // the unused byte, named, in the table
  writeParam(d, mfxType, 19);
  assert.equal(view(byKey(kp, 'kitMfxShare.PRM00'), d).label, 'Depth');
  assert.equal(formatParam(view(byKey(kp, 'kitMfxShare.PRM00'), d), 0), 'EVEN 100%');
  writeParam(d, mfxType, 20);
  assert.deepEqual([0, 1, 2, 3].map((k) => view(byKey(kp, `kitMfxShare.PRM0${k}`), d).label), ['Compressor', 'Noise', 'Wow Flut', 'Level']);
  assert.deepEqual(view(byKey(kp, 'kitMfxShare.Ctrl'), d).options.map(([, l]) => l), ['Compressor', 'Noise', 'Wow Flut']);
  // the instrument's tone parameters follow the tone: a sample (Coarse Tune -24..+24, Rate -1.00..+1.00, Hold Step)
  const tone = byKey(kp, 'inst[0].INST TONE');
  writeParam(d, tone, 181); // 182 626 Kick1 (a preset sample)
  const sh = (k) => view(byKey(kp, `instShare[0].PARAM${String(k).padStart(2, '0')}`), d);
  assert.equal(sh(0).label, 'Coarse Tune');
  assert.deepEqual(paramRange(sh(0)), { min: -24, max: 24 });
  assert.equal(formatParam(sh(1), 200), '+1.00');
  assert.equal(formatParam(sh(7), 0), '0.5');
  assert.equal(sh(15).hidden, true);
  // an ACB BD tone: Attack only; FM Kick Model: 13 parameters with FM Ratio 0.1 ... 25.6
  writeParam(d, tone, 0);
  assert.equal(sh(0).label, 'BD ATTACK');
  assert.equal(sh(1).hidden, true);
  writeParam(d, tone, 152);
  assert.equal(sh(1).label, 'FM Ratio');
  assert.equal(formatParam(sh(1), 255), '25.6');
  assert.equal(sh(12).label, 'Click');
  // LFO destinations and the CTRL User choices follow the tone too, stored as the list's ids (the unit's kits: 11-25)
  writeParam(d, tone, 181);
  const lfo = view(byKey(kp, 'inst[0].INST LFO DEST'), d).options;
  assert.deepEqual(lfo.slice(0, 3), [[0, '---'], [1, 'Tune'], [2, 'Decay']]);
  assert.ok(lfo.some(([v, l]) => v === 11 && l === 'Coarse'));
  const user = view(byKey(kp, 'kitCtrl.User100'), d).options;
  assert.ok(user.some(([v, l]) => v === 9 && l === 'Coarse'));
  // the system: 1-based screens, the MIDI notes
  const sp = def.objects.find((o) => o.key === 'system').params;
  const sd = M.areaDefaults(M.SYS);
  assert.equal(readParam(sd, byKey(sp, 'sysGeneral.LCD Contrast')), 5);
  assert.equal(readParam(sd, byKey(sp, 'sysMidi.Pattern Ch')), 10);
  assert.equal(readParam(sd, byKey(sp, 'sysMidi.Device ID')), 17);
  assert.equal(fmt(sp, 'sysMidi.Inst Note00', sd, 36), '36 (C2)');
  assert.equal(fmt(sp, 'sysMidi.Inst Note00', sd, 128), 'OFF');
  assert.equal(fmt(sp, 'sysGeneral.Tempo', sd, 1250), '125.0');
  // pattern settings
  const pp = def.objects.find((o) => o.key === 'pattern').params;
  const pd = M.areaDefaults(M.PTN);
  assert.equal(fmt(pp, 'ptn.SCALE(COMMON)', pd, 2), '16th');
  assert.equal(readParam(pd, byKey(pp, 'ptn.MASTER PROBABILITY')), 0);
  assert.equal(fmt(pp, 'ptn.KIT REFFERENCE', pd, 1), '001');
});

test('step and motion words: every field round trips', () => {
  const s = { vel: 100, b7: 0, sub: 3, x: 5, alt: 1, prob: 7, subProb: 2, hi: 0x81 };
  assert.deepEqual(PT.decodeStep(PT.encodeStep(s)), s);
  assert.equal(PT.encodeStep({ vel: 80, sub: 1, x: 0, alt: 0, prob: 0, subProb: 0, hi: 0, b7: 0 }), 0x150);
  const m = { v: [1, 128, 255], flags: 0xc1 };
  assert.deepEqual(PT.decodeMotion(PT.encodeMotion(m)), m);
  // a variation through the groove model and back, unchanged
  const d = M.areaDefaults(M.PTN);
  const o = PT.varOffsets(3);
  M.setField(d, o.step(0) + 8 * 2, 'n8', PT.encodeStep({ vel: 90, sub: 2, x: 0, alt: 1, prob: 3, subProb: 4, hi: 0, b7: 0 }) | 0);
  M.setField(d, o.step(11) + 8 * 15, 'n8', PT.encodeStep({ vel: 127, sub: 0, x: 0, alt: 0, prob: 0, subProb: 0, hi: 0, b7: 0 }) | 0);
  M.setField(d, o.step(4) + 8 * 7, 'n8', 0x00010000); // a step with no velocity but a probability: kept
  M.setField(d, o.accent, 'n4', 0x0011);
  M.setField(d, o.accent + 4, 'n4', 0x0100);
  M.setField(d, o.motion(12) + 8 * 4, 'n8', PT.encodeMotion({ v: [30, 0, 200], flags: 0x81 }) | 0);
  PT.setPtnField(d, 'VARIATON D LAST STEP', 11);
  const model = PT.toModel(d, 3);
  assert.equal(model.length, 12);
  assert.equal(model.ppq, 4);
  const bd = model.events.find((e) => e.note === 36);
  assert.deepEqual([bd.tick, bd.vel, bd.sub, bd.alt, bd.prob, bd.subProb], [2, 90, 2, 1, 3, 4]);
  assert.deepEqual(model.events.filter((e) => e.ctl === 'accent').map((e) => [e.tick, e.value]), [[0, 2], [4, 2], [8, 1]]);
  assert.deepEqual(PT.fromModel(model, d, 3), d);
  // an edit: a new step, a step removed, the last step changed
  model.events = model.events.filter((e) => e.note !== 36);
  model.events.push({ part: 'TR', tick: 0, note: 38, vel: 64 });
  model.length = 16;
  const e = PT.fromModel(model, d, 3);
  assert.equal(M.getField(e, o.step(0) + 8 * 2, 'n8'), 0);
  assert.equal(PT.decodeStep(M.getField(e, o.step(1), 'n8')).vel, 64);
  assert.equal(PT.lastStep(e, 3), 15);
  // a motion value set where the word held none gets the flag the unit's data pair with its order
  model.events.push({ part: 'TR', tick: 9, ctl: 'm0.0', value: 140 });
  const f = PT.fromModel(model, d, 3);
  assert.deepEqual(PT.decodeMotion(M.getField(f, o.motion(0) + 8 * 9, 'n8') >>> 0), { v: [140, 0, 0], flags: 1 });
});

/** An io over the simulator: replies arrive as incoming SysEx a moment later. */
const simIo = (sim) => S.simIo(sim);

test('the simulator: reading, editing, a new tone resets its parameters, WRITE and a power cycle', async () => {
  const sim = new Tr8sSim();
  const io = simIo(sim);
  // RQ1 of a kit: 31 DT1s; a block read gives the same data
  const viaRq1 = await M.readArea(io, M.KIT, 5);
  const [viaBlock] = await M.readItems(io, M.KIT, 5, 1);
  assert.deepEqual(viaBlock, viaRq1);
  assert.equal(String.fromCharCode(...viaBlock.subarray(0, 7)), 'Kit 006');
  // a parameter sent as the editor sends it (DT1 at the kit's address)
  const kp = def.objects.find((o) => o.key === 'kit').params;
  const d = Uint8Array.from(viaBlock);
  T.unit.kit = 5;
  writeParam(d, byKey(kp, 'inst[2].INST LEVEL'), 200);
  const send = (out) => { const replies = []; for (const m of [].concat(Array.isArray(out[0]) ? out : [out])) replies.push(...sim.handle(Array.from(m))); return replies; };
  send(T.kitObject.sendParam(byKey(kp, 'inst[2].INST LEVEL'), 200, d, {}));
  assert.equal(readParam((await M.readItems(io, M.KIT, 5, 1))[0], byKey(kp, 'inst[2].INST LEVEL')), 200);
  // a new tone on the current kit: the unit sends the instrument's tone parameters back, set for the new kind (a
  // sample: Coarse Tune 24); the editor sends the same defaults with the tone (for kits that are not current)
  sim.state[0] = 5;
  const toneP = byKey(kp, 'inst[2].INST TONE');
  writeParam(d, toneP, 181);
  const out = toneP.send(181, {}, d);
  assert.equal(out.length, 2);
  assert.equal(readParam(d, byKey(kp, 'instShare[2].PARAM00')), 24);
  const back = send(out);
  assert.equal(back.length, 1);
  const got = T.kitObject.receive(Uint8Array.from(back[0]), d, {});
  assert.equal(readParam(got, byKey(kp, 'instShare[2].PARAM00')), 24);
  // a kind without tone parameters (an ACB rim shot): only the tone is sent, and the unit answers nothing
  writeParam(d, toneP, 15);
  assert.equal(toneP.send(15, {}, d).length, 1);
  assert.equal(send(toneP.send(15, {}, d)).length, 0);
  // FM Synth Chord (CHORD): Morph and FM Coarse, as the unit resets them; 808 Chromatic Bs (ACB model)
  assert.deepEqual(P.shareDefaults(P.toneKind(151)), [[0, 128], [1, 24]]);
  assert.deepEqual(P.shareDefaults(P.toneKind(158)), [[0, 128], [1, 0]]);
  // WRITE kit keeps it over a power cycle; an unwritten kit comes back as saved
  send(M.writeCommand(M.KIT, 5));
  writeParam(d, byKey(kp, 'inst[3].INST LEVEL'), 10);
  send(M.dt1For(M.KIT, 6, d, byKey(kp, 'inst[3].INST LEVEL').offset, 2));
  sim.powerCycle();
  assert.equal(readParam((await M.readItems(io, M.KIT, 5, 1))[0], byKey(kp, 'inst[2].INST LEVEL')), 200);
  assert.notEqual(readParam((await M.readItems(io, M.KIT, 6, 1))[0], byKey(kp, 'inst[3].INST LEVEL')), 10);
  // a pattern written by block and saved with WRITE: the unit saves the current pattern (with its own kit); the editor
  // selects the pattern (it loads its kit), writes, and selects the pattern and kit that were current again
  const p = M.areaDefaults(M.PTN);
  PT.setPtnField(p, 'KIT REFFERENCE', 33);
  await M.writeItems(io, M.PTN, 40, [p]);
  const api = { ctx: {}, io, send: (out) => send(out), toast: () => {} };
  assert.deepEqual([sim.state[0], sim.state[1]], [5, 0]);
  await T.writePattern(api, 40);
  const [saved] = await M.readItems(io, M.PTN, 40, 1);
  assert.equal(PT.ptnField(saved, 'KIT REFFERENCE'), 33);
  assert.deepEqual(sim.saved.patterns.get(40), sim.pattern(40));
  assert.deepEqual([sim.state[0], sim.state[1]], [5, 0]);
  // Write kit: saved; WRITE selects the kit it saves and makes it the current pattern's kit: both put back
  sim.log.length = 0;
  const ref0 = PT.ptnField(M.fromBinary(M.PTN, sim.pattern(0)), 'KIT REFFERENCE');
  await T.writeKit(api, 9);
  assert.ok(sim.log.includes(S.CMD.writeKit));
  assert.deepEqual(sim.saved.kits[9], sim.kits[9]);
  assert.equal(sim.state[0], 5);
  assert.equal(PT.ptnField(M.fromBinary(M.PTN, sim.pattern(0)), 'KIT REFFERENCE'), ref0);
  // the system by block (31) and RQ1 agree
  const [sb] = await M.readItems(io, M.SYS, 0, 1);
  assert.deepEqual(await M.readArea(io, M.SYS, 0), sb);
});

test('the kit translator; whole-memory translators for the pattern and the panel state', () => {
  const kit = def.objects.find((o) => o.key === 'kit');
  const kp = kit.params;
  const d = M.areaDefaults(M.KIT);
  writeParam(d, byKey(kp, 'inst[1].INST LEVEL'), 255);
  writeParam(d, byKey(kp, 'inst[1].INST PAN'), 0);
  const c = kit.toCommon(d);
  assert.equal(c.kind, 'rhythm');
  assert.equal(c.notes.length, 11);
  assert.deepEqual([c.notes[1].note, c.notes[1].level, c.notes[1].pan], [38, 1, -128 / 127]);
  // between TR-8S kits: every byte
  assert.deepEqual(kit.fromCommon(c, M.areaDefaults(M.KIT)).data, d);
  // from another drum machine: level, pan and sends by note; other notes reported
  const r = kit.fromCommon({ model: 1, kind: 'rhythm', notes: [{ note: 42, level: 0.5, pan: 0.5, sends: { reverb: 1 } }, { note: 60, level: 1 }] }, M.areaDefaults(M.KIT));
  assert.equal(readParam(r.data, byKey(kp, 'inst[7].INST LEVEL')), 128);
  assert.equal(readParam(r.data, byKey(kp, 'inst[7].INST REVERB SEND')), 255);
  assert.ok(r.report.dropped.some((x) => /note 60/.test(x)));
  for (const key of ['pattern', 'state']) {
    const o = def.objects.find((x) => x.key === key);
    const x = o.init();
    x[20] = 3;
    assert.deepEqual(o.fromCommon(o.toCommon(x), o.init()).data, x);
    assert.ok(o.fromCommon({ model: 1, kind: 'patch' }, o.init()).report.dropped.length);
  }
});

test('complete dump, the writes added for sending it back, Head Library items', async () => {
  assert.equal(def.fullDump.length, 1 + 128 + 128 + 1);
  const sim = new Tr8sSim();
  const kitMsgs = sim.handle(Array.from(M.areaRequest(M.KIT, 3)));
  const p = M.fromBinary(M.PTN, sim.pattern(7));
  PT.setPtnField(p, 'KIT REFFERENCE', 12);
  sim.patterns.set(7, M.toBinary(M.PTN, p));
  const ptnMsgs = sim.handle(Array.from(M.areaRequest(M.PTN, 7)));
  sim.state[0] = 20; sim.state[1] = 33;
  const stMsgs = sim.handle(Array.from(M.areaRequest(M.STP, 0)));
  const step = def.fullDump.find((s) => s.label === 'Kit 004');
  assert.ok(step.expect(kitMsgs));
  assert.ok(!step.expect(kitMsgs.slice(0, 30)));
  assert.ok(def.fullDump.at(-1).expect(stMsgs));
  const results = [kitMsgs, ptnMsgs, stMsgs].map((x) => ({ messages: x.map((m) => Uint8Array.from(m)) }));
  T.afterFullDump({ results, ctx: {} });
  const addr = (m) => Array.from(m.slice(8, 12));
  const tail = (r, n) => r.messages.slice(-n).map(addr);
  assert.deepEqual(tail(results[0], 1), [[0x50, 0, 0, 0x02]]);
  // a pattern: selected first (its data goes into the edit buffer, which WRITE pattern saves with its own kit)
  assert.deepEqual([addr(results[1].messages[0]), results[1].messages[0][12]], [[0x01, 0, 0, 1], 7]);
  assert.deepEqual(tail(results[1], 1), [[0x50, 0, 0, 0x01]]);
  // the panel state: only the pattern and kit that were current, selected again (pattern first: it loads its kit)
  assert.deepEqual(results[2].messages.map((m) => [...addr(m), m[12]]), [[0x01, 0, 0, 1, 33], [0x01, 0, 0, 0, 20]]);
  // Head Library items: the added messages go with their kit or pattern
  const all = results.flatMap((r) => r.messages);
  const items = def.libraryItems(all);
  assert.deepEqual(items.map((x) => [x.object, x.label, x.name, x.msgs.length]), [
    ['kit', 'Kit 004', 'Kit 004', kitMsgs.length + 1], ['pattern', 'Pattern 1-08', 'Pattern 8', ptnMsgs.length + 2], [null, 'Select pattern and kit', '', 2]]);
  assert.ok(def.recognise(Uint8Array.from(kitMsgs[0])));
  assert.ok(def.isRequest(Uint8Array.from(M.areaRequest(M.KIT, 3))));
  // sending back: a WRITE or a selection is followed by a read of the panel state, which the next message waits for
  const w = def.rewriteOnSend(results[0].messages.at(-1), {});
  assert.equal(w.length, 2);
  assert.ok(def.awaitOnSend(Uint8Array.from(w[1])));
  assert.equal(def.rewriteOnSend(results[0].messages[0], {}), null);
  assert.equal(def.awaitOnSend(results[0].messages[0]), null);
  assert.ok(def.awaitOnSend(Uint8Array.from(w[1])).answer(Uint8Array.from(stMsgs[0])));
});

test('link and needs: SysEx on TR-8S CTRL only', () => {
  assert.ok(link({ output: 'TR-8S CTRL' }).can.includes('sysex'));
  assert.ok(!link({ output: 'TR-8S' }).can.includes('sysex'));
  assert.ok(!link({ output: 'USB MIDI Interface' }).can.includes('sysex'));
  for (const o of def.objects) assert.equal(o.needs, 'sysex', o.key);
  assert.equal(def.groove.transport.needs, 'sysex');
});

test('the Kit page: the instruments as one section tab in the panel order, a cell sends its DT1 (fake DOM)', async () => {
  const { installFakeDom, settle, change } = await import('./helpers/fakedom.js');
  const restore = installFakeDom();
  try {
    const kitObj = def.objects.find((o) => o.key === 'kit');
    const sent = [];
    T.unit.kit = 2;
    const d = M.areaDefaults(M.KIT);
    const g = {
      def, entry: { model: 'TR-8S', id: 'roland-tr-8s' }, ctx: { deviceId: 0x10 }, objectData: { kit: d }, slotNames: {}, loadedKeys: new Set(['kit']), loading: new Set(),
      on: () => () => {}, emit() {}, setBusy() {}, error: (e) => { throw e; }, connected: true, can: () => true, cannot: () => null,
      client: { on() {}, off() {}, sendNow: (b) => sent.push(Array.from(b)), send: async (b) => { sent.push(Array.from(b)); } },
      setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); this.loadedKeys.add(key); },
    };
    const { editorView } = await import('../js/devices/generic/views/editor.js');
    const root = document.createElement('div');
    editorView(root, g, { autoFetch: false }, kitObj);
    await settle(2);
    const rows = root.findAll((e) => e.tagName === 'TR' && e.parentNode?.tagName === 'TBODY');
    assert.equal(rows.length, 11);
    assert.deepEqual(rows.map((tr) => tr.childNodes[1].textContent.slice(0, 2)), M.INSTRUMENTS);
    // the Level cell of SD (a typed value): its DT1 goes to kit 003, instrument 2 (10 02 11 08)
    const input = rows[1].findAll((e) => e.tagName === 'INPUT')[1];
    change(input, 200);
    await settle(1);
    const dt = sent.find((m) => m[8] === 0x10 && m[9] === 2 && m[10] === 0x11);
    assert.ok(dt, 'a DT1 to kit 003 SD');
  } finally { restore(); }
});

test('other Roland models\' messages are neither TR-8S requests nor its data', () => {
  const sum = (b) => (128 - (b.reduce((a, x) => a + x, 0) % 128)) % 128;
  const roland = (head, body) => [0xf0, 0x41, ...head, ...body, sum(body), 0xf7];
  const others = [
    roland([0x10, 0x00, 0x06, 0x12], [0x03, 0x11, 0x00, 0x00, 0x40]), // JP-8080 DT1: byte 7 is its address 11
    roland([0x10, 0x00, 0x06, 0x11], [0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x10]), // JP-8080 RQ1
    roland([0x10, 0x00, 0x00, 0x00, 0x22, 0x12], [0x10, 0x00, 0x00, 0x00, 0x01]), // a SYSTEM-8-style 4-byte model ID
    roland([0x10, 0x48, 0x12], [0x40, 0x00, 0x00, 0x00]), // MC-303 (model 48)
  ].map((m) => Uint8Array.from(m));
  for (const m of others) {
    assert.equal(def.isRequest(m), false, Array.from(m.slice(0, 8)).join(' '));
    assert.equal(def.recognise(m), false);
    assert.equal(def.isOwn(m), false);
  }
  assert.equal(def.isRequest(Uint8Array.from(M.areaRequest(M.KIT, 0))), true);
  assert.equal(def.isRequest(Uint8Array.from(M.writeCommand(M.KIT, 0))), true);
  assert.equal(def.isRequest(Uint8Array.from(M.areaDt1s(M.KIT, 0, M.areaDefaults(M.KIT))[0])), false);
});
