// Holds the Pro 2 editor (js/devices/defs/dsi-pro2.js) to its own Main OS 1.4.0.1, run in unicorn by
// tools/sequential/pro2_emu.py (no unit: the OS's own code is the check):
//   - clamp:   random programs with values past their maxima through the receive clamp 0x9D02D9DC, against the
//              editor's clampProgram;
//   - upgrade: random programs of formats 0-4 through the program load's format upgrade 0x9D025FD4, against
//              upgradeProgram;
//   - steps:   the sequencer's own step addressing for every track and step in 16x16 and 32x8 (0x9D038A68 values,
//              0x9D038990 slew / velocity / tie, 0x9D038948 track 1's slews, 0x9D038F54 the rest bits, 0x9D039100 the
//              ties) and its note-track test 0x9D03AF24, against the editor's step parameters and isNoteTrack;
//   - midi:    the editor's messages through the OS's MIDI input (the ring 0xA000BA44, the input step 0x9D02A48C, the
//              NRPN parser, the SysEx collector and receiver, the panel state machine at 0xA0001104): every program
//              parameter the editor sends (each step's note or value, slew / velocity, tie and rest, track 1's slews,
//              the name) changes only its own byte to the editor's value; every global with an NRPN (the hotkeys
//              included) only its own global; the arpeggiator and the sequencer turning each other off; the setter's
//              limits (BPM, Track 1's destination, Track Reset; a reset of 0 traps the sequencer); an edit buffer dump
//              lands clamped and upgraded, a program dump goes to the flash clamped and loads upgraded (the last two
//              bytes, which the receiver drops, sent first by NRPN), a program change with bank select loads a slot,
//              the hotkeys dump lands; the edit buffer, program, globals and
//              hotkeys requests are answered in the editor's framing; and the parameters the OS reads while it does
//              all this (its getter 0x9D02D750) include none of the bytes the editor keeps as read.
//
//   node tools/sequential/check_pro2.mjs [Pro2_Main_1.4.0.1.syx]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import def, {
  PROGRAM_SIZE, initProgram, initGlobals, clampProgram, upgradeProgram, editFrame, programFrame, hotkeysFrame, requestEdit, requestGlobals,
  requestProgram, requestHotkeys, decodeProgram, decodeGlobals, isProgram, isEdit, isGlobals, isHotkeys, setName, isNoteTrack, STEP_PARAMS,
} from '../../js/devices/defs/dsi-pro2.js';
import { DESCRIPTOR, KEPT } from '../../js/devices/defs/dsi-pro2-data.js';
import { packMS, nrpn } from '../../js/devices/defs/dsi-common.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYX = process.argv[2] || path.join(ROOT, 're/sequential/pro2/fw/Pro2_Main_1.4.0.1.syx');
const EDIT = 0xa0006b68, GLOBALS = 0xa0007368;
const F = { clamp: 0x9d02d9dc, upgrade: 0x9d025fd4, value: 0x9d038a68, sv: 0x9d038990, slew1: 0x9d038948, rest: 0x9d038f54, tie: 0x9d039100, noteTrack: 0x9d03af24, seqReset: 0x9d006b14 };

let seed = 2;
const rnd = (n) => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * n); };
function runOs(mode, items) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pro2c-'));
  fs.writeFileSync(path.join(tmp, 'i.json'), JSON.stringify(items));
  execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/pro2_emu.py'), SYX, mode, path.join(tmp, 'i.json'), path.join(tmp, 'o.json')], { maxBuffer: 1 << 26 });
  const out = JSON.parse(fs.readFileSync(path.join(tmp, 'o.json'), 'utf8'));
  fs.rmSync(tmp, { recursive: true, force: true });
  return out;
}
const words = (d) => Array.from(d);
let bad = 0;
const report = (what, wrong, total, extra = '') => { console.log(`${what}: ${total - wrong}/${total} as the OS${extra}`); if (wrong) bad++; };

// ------------------------------------------------------------------ clamp and format upgrade
const randomProgram = (over, format) => {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (let p = 0; p < PROGRAM_SIZE; p++) d[p] = over && rnd(5) === 0 ? rnd(256) : rnd(DESCRIPTOR.max[p] + 1 > 256 ? 256 : DESCRIPTOR.max[p] + 1);
  if (format != null) {
    d[280] = format;
    // destinations the upgrade moves or acts on: 45, 62-65, 114-120, above 115, and the rest
    const pick = () => [0, 13, 14, 25, 26, 45, 56, 57, 62, 63, 64, 65, 114, 115, 116, 117, 118, 119, 120, 121, 150, rnd(185)][rnd(22)];
    for (const p of [...Array.from({ length: 16 }, (_, k) => 258 + k), ...Array.from({ length: 4 }, (_, k) => 159 + k), 214, 215]) d[p] = Math.min(pick(), DESCRIPTOR.max[p]);
    for (let t = 0; t < 16; t++) d[398 + t] = t === 0 ? [0, 185, rnd(186)][rnd(3)] : Math.min(pick(), 184);
  }
  return d;
};
{
  const clamps = Array.from({ length: 60 }, () => randomProgram(true));
  clamps.forEach((d, i) => { if (i % 3 === 0) d[276] = rnd(30); });
  const ups = Array.from({ length: 250 }, (_, i) => randomProgram(false, i % 5));
  const fnItems = [
    ...clamps.map((d) => ({ program: words(d), calls: [[F.clamp]], edit: true })),
    ...ups.map((d) => ({ program: words(d), calls: [[F.upgrade, d[280]]], edit: true })),
  ];
  const res = runOs('fn', fnItems);
  const cmp = (what, list, offset, mine) => {
    let wrong = 0;
    list.forEach((d, i) => {
      const r = res[offset + i];
      const m = mine(Uint8Array.from(d));
      const diff = [];
      if (r.error) diff.push(r.error);
      else for (let p = 0; p < PROGRAM_SIZE; p++) if (m[p] !== r.edit[p]) diff.push(`${p}: OS ${r.edit[p]}, editor ${m[p]}`);
      if (diff.length) { wrong++; if (wrong <= 4) console.log(`  ${what} #${i} (format ${d[280]}):`, diff.slice(0, 6).join('; ')); }
    });
    report(what, wrong, list.length);
  };
  cmp('clamp (a received program, 0x9D02D9DC)', clamps, 0, clampProgram);
  cmp('format upgrade (formats 0-4, 0x9D025FD4)', ups, clamps.length, upgradeProgram);
}

// ------------------------------------------------------------------ the step model against the OS's own step addressing
{
  const items = [];
  const zero = new Array(PROGRAM_SIZE).fill(0);
  for (const [length, tracks, steps] of [[0, 16, 16], [1, 8, 32]]) {
    for (let t = 0; t < tracks; t++) {
      for (let s = 0; s < steps; s++) {
        const prog = zero.slice(); prog[414] = length;
        items.push({ program: prog, calls: [[F.value, t, s], [F.sv, t, s], [F.slew1, s], [F.rest, 0, t, s, 1], [F.tie, 0, t, s, 1]], edit: true, at: [length, t, s] });
      }
    }
  }
  const notes = Array.from({ length: 60 }, (_, i) => {
    const d = new Array(PROGRAM_SIZE).fill(0);
    for (let t = 0; t < 16; t++) d[398 + t] = t === 0 ? [0, 185][rnd(2)] : [0, 50, 117, 120, 121, 136, 152, 153, 184][rnd(9)];
    d[422] = rnd(2); d[414] = rnd(2);
    return d;
  });
  for (const d of notes) items.push({ program: d, calls: Array.from({ length: 16 }, (_, t) => [F.noteTrack, t]) });
  const res = runOs('fn', items);
  const key = (t16, s16, kind) => STEP_PARAMS.find((p) => p.key === `t${t16 + 1}s${s16 + 1}${kind}`);
  let wrong = 0, count = 0;
  items.slice(0, items.length - notes.length).forEach((it, i) => {
    const r = res[i];
    const [length, t, s] = it.at;
    // the editor's 16x16 view: in 32x8, steps 17-32 of track t are track t + 9's steps 1-16
    const t16 = length && s >= 16 ? t + 8 : t, s16 = length && s >= 16 ? s - 16 : s;
    const errs = [];
    if (r.error) errs.push(r.error);
    else {
      const [value, sv, slew1] = r.ret;
      if (key(t16, s16, 'v').offset !== value) errs.push(`value OS ${value}, editor ${key(t16, s16, 'v').offset}`);
      if (key(t16, s16, 'slew').offset !== sv || key(t16, s16, 'tie').offset !== sv) errs.push(`slew / tie OS ${sv}`);
      const n1 = STEP_PARAMS.find((p) => p.key === `n${s + 1}slew`);
      if (t === 0 && n1.offset !== slew1) errs.push(`track 1 slew OS ${slew1}, editor ${n1.offset}`);
      const mine = new Uint8Array(PROGRAM_SIZE); mine[414] = length;
      key(t16, s16, 'on').set(mine, 1); key(t16, s16, 'tie').set(mine, 1);
      for (let p = 0; p < PROGRAM_SIZE; p++) if ((r.edit[p] & 0xff) !== mine[p]) errs.push(`byte ${p}: OS ${r.edit[p]}, editor ${mine[p]} (rest + tie set)`);
    }
    count++;
    if (errs.length) { wrong++; if (wrong <= 4) console.log(`  steps ${length ? '32x8' : '16x16'} track ${t + 1} step ${s + 1}:`, errs.slice(0, 4).join('; ')); }
  });
  report('step addressing (values, slew / velocity / tie, track 1 slews, rest bits, ties; 16x16 and 32x8)', wrong, count);
  let nw = 0;
  notes.forEach((d, i) => {
    const r = res[items.length - notes.length + i];
    const os = r.ret.map((x) => x & 0xff), mine = Array.from({ length: 16 }, (_, t) => (isNoteTrack(d, t) ? 1 : 0));
    if (r.error || JSON.stringify(os) !== JSON.stringify(mine)) { nw++; if (nw <= 3) console.log(`  note tracks #${i}: OS ${r.error || os}, editor ${mine}`); }
  });
  report('note tracks (velocity or slew, 0x9D03AF24)', nw, notes.length);
}

// ------------------------------------------------------------------ MIDI in
const prog = def.objects.find((o) => o.key === 'program');
const glob = def.objects.find((o) => o.key === 'global');
const MIDI_GLOBALS = { 2: 0, 6: 2, 7: 1, 8: 1, 9: 1, 12: 1 }; // channel All, NRPN received, MIDI Control on, SysEx on the MIDI port
const msgs = (x) => (typeof x[0] === 'number' ? [x] : x);
const values = (p) => (p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i));
const pick = (p, not) => { const vs = values(p).filter((v) => v !== not); return vs[rnd(vs.length)]; };
const ctx = { channel: 0 };
const cases = [];

// every program parameter the editor sends, one after the other, from the Basic Program
const start = initProgram();
const mine = Uint8Array.from(start);
const progSteps = [], progWant = [];
for (const p of prog.params.filter((q) => !q.readOnly && q.nrpn != null)) {
  const before = Uint8Array.from(mine);
  const v = pick(p, p.get(mine));
  p.set(mine, v);
  progSteps.push(prog.sendParam(p, v, mine, ctx));
  p.after?.(mine, v, ctx);
  progWant.push([p.key, before, Uint8Array.from(mine)]);
}
const named = setName(Uint8Array.from(mine), 'Emu Check OS 1.4.0.1');
progSteps.push(prog.nameField.send(named, ctx));
progWant.push(['name', Uint8Array.from(mine), named]);
cases.push({ name: 'program NRPNs', globals: MIDI_GLOBALS, program: words(start), diff: [EDIT, PROGRAM_SIZE], steps: progSteps, getter: true });

// every global with an NRPN (the MIDI channel followed; MIDI Control and Param Receive, which can stop NRPNs, apart)
const g0 = initGlobals();
for (const [i, v] of Object.entries(MIDI_GLOBALS)) g0[i] = v;
const gMine = Uint8Array.from(g0);
const gSteps = [], gWant = [];
let gch = 0;
for (const p of glob.params.filter((q) => q.nrpn != null && ![6, 7].includes(q.number))) {
  const before = Uint8Array.from(gMine);
  const v = pick(p, p.get(gMine));
  p.set(gMine, v);
  gSteps.push(glob.sendParam(p, v, gMine, { channel: gch }));
  gWant.push([p.key, before, Uint8Array.from(gMine)]);
  if (p.number === 2) gch = v >= 1 && v <= 16 ? v - 1 : 0;
}
cases.push({ name: 'global NRPNs', globals: MIDI_GLOBALS, poke: Array.from(g0, (v, i) => [GLOBALS + 2 * i, v, 2]).filter(([, , ], i) => i < 22 || i > 30), diff: [GLOBALS, 172], steps: gSteps, getter: true });
// MIDI Control Enable off, then Param Receive CC: a program NRPN after each is ignored
cases.push({ name: 'gates', globals: MIDI_GLOBALS, program: words(start), diff: [EDIT, PROGRAM_SIZE], watch: [[GLOBALS + 2 * 7, 2], [GLOBALS + 2 * 6, 2]],
  steps: [nrpn(0, 0, 30), nrpn(0, 1031, 0), nrpn(0, 0, 31), nrpn(0, 1031, 1), nrpn(0, 1030, 1), nrpn(0, 0, 32)] });

// the setter's limits, and a Track Reset of 0 (the editor never sends it) stopping the sequencer's reset
cases.push({ name: 'limits', globals: MIDI_GLOBALS, program: words(start), diff: [EDIT, PROGRAM_SIZE],
  steps: [nrpn(0, 327, 10), nrpn(0, 327, 251), nrpn(0, 340, 5), nrpn(0, 340, 0), nrpn(0, 340, 120), nrpn(0, 356, 40), nrpn(0, 110, 1)] });
cases.push({ name: 'track reset 0', globals: MIDI_GLOBALS, program: words(start), steps: [nrpn(0, 356, 0)], calls: [[F.seqReset, 0xa0001104]] });
cases.push({ name: 'track reset 1', globals: MIDI_GLOBALS, program: words(start), steps: [nrpn(0, 356, 1)], calls: [[F.seqReset, 0xa0001104]] });

// SysEx: an edit buffer dump, a program dump (format 1) to bank 3 program 7, program change, the requests, the hotkeys
const dumpE = randomProgram(true, 1); setName(dumpE, 'Emu Edit Dump');
const dumpP = randomProgram(true, 1); setName(dumpP, 'Emu Program Dump');
const slotA = randomProgram(false, 3); setName(slotA, 'Emu Slot 5-12');
const hk = initGlobals(); for (let i = 0; i < 128; i++) hk[43 + i] = i < 64 ? rnd(99) : rnd(8);
cases.push({
  name: 'sysex', globals: MIDI_GLOBALS, program: words(start), slots: [[4, 11, words(slotA)]], diff: [EDIT, PROGRAM_SIZE],
  steps: [prog.sendAll.build(dumpE, ctx), [requestEdit()], prog.slots.store(3, 7, ctx, dumpP), [requestProgram(4, 11)], prog.slots.recall(4, 11, ctx), msgs(glob.sendAll.build(hk, ctx)), [requestGlobals()], [requestHotkeys()]],
  read: [[GLOBALS, 172, 'h'], [EDIT, PROGRAM_SIZE, 'h']], readslots: [[3, 7]], getter: true,
});

const res = runOs('midi', cases);
const byName = new Map(res.map((r) => [r.name, r]));
for (const r of res) if (r.error && r.name !== 'track reset 0') { bad++; console.log(`midi ${r.name}: stopped: ${r.error}`); }
function checkDiffs(what, r, want) {
  let wrong = 0;
  want.forEach(([key, before, after], i) => {
    const exp = [];
    for (let b = 0; b < before.length; b++) if (before[b] !== after[b]) exp.push([b, before[b], after[b]]);
    const got = (r.diffs[i] || []).map(([b, x, y]) => [b, x & 0xff, y & 0xff]);
    if (JSON.stringify(got) !== JSON.stringify(exp)) { wrong++; if (wrong <= 6) console.log(`  ${what} ${key}: OS ${JSON.stringify(got)}, editor ${JSON.stringify(exp)}`); }
  });
  report(`${what} (each changes only what the editor changes)`, wrong, want.length);
}
checkDiffs('program NRPNs', byName.get('program NRPNs'), progWant);
// each one reaches the voice processor as (parameter << 16) | value
{
  const pr = byName.get('program NRPNs');
  let fwd = 0;
  const notFwd = new Set();
  // the rest bits (478-509) are the Main OS's own (its sequencer and step LEDs read them): not passed on at once
  progWant.forEach(([, before, after], i) => { for (let b = 0; b < PROGRAM_SIZE; b++) if ((b < 478 || b > 509) && before[b] !== after[b] && !pr.dsp[i].includes(((b << 16) | after[b]) >>> 0)) { fwd++; notFwd.add(b); } });
  if (fwd) { bad++; console.log(`program NRPNs: ${fwd} changes not passed to the voice processor: ${[...notFwd].sort((a, b) => a - b).join(' ')}`); } else console.log('program NRPNs: every change but the rest bits passed to the voice processor as (parameter << 16) | value');
}
checkDiffs('global NRPNs', byName.get('global NRPNs'), gWant);
{
  const r = byName.get('gates');
  const ok = JSON.stringify(r.diffs.map((d) => d.map(([b, , y]) => [b, y]))) === JSON.stringify([[[0, 30]], [], [], [], [], []])
    && JSON.stringify(r.watch) === JSON.stringify([[1, 2], [0, 2], [0, 2], [1, 2], [1, 1], [1, 1]]);
  console.log(`gates (MIDI Control Enable off stops program NRPNs, not global ones; Param Receive CC stops program NRPNs): ${ok ? 'as expected' : JSON.stringify([r.diffs, r.watch])}`);
  if (!ok) bad++;
}
{
  const r = byName.get('limits');
  const got = r.diffs.map((d) => d.map(([b, , y]) => [b, y]));
  const want = [[[276, 30]], [[276, 250]], [], [[398, 0]], [[398, 185]], [[462, 32]], [[275, 1]]];
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`limits (BPM 10 -> 30, 251 -> 250; Track 1 Destination 5 / 120 -> 185, 0 kept; Track Reset 40 -> 32; NRPN 110 sets 275): ${ok ? 'as expected' : JSON.stringify(got)}`);
  if (!ok) bad++;
  const p276 = prog.params.find((p) => p.offset === 276), p398 = prog.params.find((p) => p.offset === 398), p462 = prog.params.find((p) => p.offset === 462);
  const eok = p276.min === 30 && JSON.stringify(p398.options.map(([v]) => v)) === '[0,185]' && p462.min === 1;
  console.log(`  the editor offers BPM 30-250, Track 1 Destination Off / Seq Note, Track Reset 1-32: ${eok ? 'yes' : 'no'}`);
  if (!eok) bad++;
}
{
  const z = byName.get('track reset 0'), o = byName.get('track reset 1');
  const ok = /exception|UC_ERR_EXCEPTION|Unhandled CPU/i.test(z.error || '') && !o.error;
  console.log(`track reset 0 (the sequencer's reset 0x9D006B14 divides by it: a trap; 1 runs): ${ok ? 'as expected' : `0: ${z.error}, 1: ${o.error}`}`);
  if (!ok) bad++;
}
{
  const sx = byName.get('sysex');
  const errs = [];
  const after = (i) => { const d = Uint8Array.from(start); for (let s = 0; s <= i; s++) for (const [b, , y] of sx.diffs[s]) d[b] = y; return d; };
  // 03: clamped and upgraded (the state machine's event 6 runs the load's upgrade)
  const e0 = after(0), c0 = upgradeProgram(clampProgram(Uint8Array.from(dumpE)));
  { const m = []; for (let p = 0; p < PROGRAM_SIZE; p++) if (e0[p] !== c0[p]) m.push(`${p}: OS ${e0[p]}, sent ${dumpE[p]}, clamped ${c0[p]}, upgraded ${upgradeProgram(Uint8Array.from(c0))[p]}`); if (m.length) errs.push(`edit buffer dump: ${m.length} differ: ${m.slice(0, 12).join('; ')}`); }
  if (JSON.stringify(Array.from(decodeProgram(editFrame(dumpE)).data)) !== JSON.stringify(Array.from(e0))) errs.push('the editor reads an edit buffer message differently from what the OS keeps');
  if (JSON.stringify(sx.sent[1]) !== JSON.stringify(editFrame(e0)) || !isEdit(sx.sent[1])) errs.push('the edit buffer request is not answered with the editor\'s edit buffer message');
  // 02: the flash slot clamped, the edit buffer loaded and upgraded
  const e2 = after(2), c2 = clampProgram(Uint8Array.from(dumpP)), u2 = upgradeProgram(Uint8Array.from(c2));
  { const m = []; for (let p = 0; p < PROGRAM_SIZE; p++) if (sx.slots[0][p] !== c2[p]) m.push(`${p}: flash ${sx.slots[0][p]}, clamped ${c2[p]}, sent ${dumpP[p]}`); if (m.length) errs.push(`program dump: the flash slot: ${m.length} differ: ${m.slice(0, 8).join('; ')}`); }
  for (let p = 0; p < PROGRAM_SIZE; p++) if (e2[p] !== u2[p]) { errs.push(`program dump: edit buffer ${p} OS ${e2[p]}, upgraded ${u2[p]}`); break; }
  if (JSON.stringify(Array.from(decodeProgram(programFrame(dumpP, 3, 7)).data)) !== JSON.stringify(Array.from(u2))) errs.push('the editor reads a program message differently from what the OS loads');
  // 05: the slot as stored
  const pr = sx.sent[3];
  if (!isProgram(pr) || pr[4] !== 4 || pr[5] !== 11 || JSON.stringify(pr) !== JSON.stringify(programFrame(slotA, 4, 11))) errs.push('the program request is not answered with the slot as a program message');
  // bank select + program change: the slot loaded (format 3: as stored, Track 1's destination Seq Note)
  const e4 = after(4), u4 = upgradeProgram(Uint8Array.from(slotA));
  for (let p = 0; p < PROGRAM_SIZE; p++) if (e4[p] !== u4[p]) { errs.push(`program change: ${p} OS ${e4[p]}, slot ${u4[p]}`); break; }
  // 0E: one byte per global word: the low byte
  const gr = sx.sent[6], gw = sx.read[0];
  if (!isGlobals(gr) || gr.length !== 177 || JSON.stringify(gr.slice(4, -1)) !== JSON.stringify(gw.map((x) => x & 0xff))) errs.push(`globals reply ${JSON.stringify(gr.slice(0, 30))}`);
  const high = gw.map((x, i) => [i, x]).filter(([, x]) => (x & 0xff) > 127);
  // 5C / 5D: the hotkeys land and come back
  for (let i = 0; i < 128; i++) if (gw[43 + i] !== hk[43 + i]) { errs.push(`hotkeys dump: global ${43 + i} OS ${gw[43 + i]}, sent ${hk[43 + i]}`); break; }
  if (JSON.stringify(sx.sent[7]) !== JSON.stringify(hotkeysFrame(hk)) || !isHotkeys(sx.sent[7])) errs.push('the hotkeys request is not answered with the editor\'s hotkeys message');
  const dg = decodeGlobals(gr);
  if (JSON.stringify(Array.from(dg.slice(0, 22))) !== JSON.stringify(gw.slice(0, 22).map((x) => x & 0xff))) errs.push('the editor reads globals 0-21 differently');
  console.log(`sysex (an edit buffer dump clamped and upgraded, a program dump to the flash clamped and loaded upgraded, bytes 1022-1023 by NRPN first, bank select + program change, the requests answered in the editor's framing, the hotkeys): ${errs.length ? errs.slice(0, 6).join('; ') : 'as expected'}`);
  console.log(`  globals reply: 172 low bytes; at defaults the calibration points ${high.map(([i, x]) => `${i} = ${x}`).join(', ')} go out over 127 (a broken SysEx on the wire): the editor takes globals 0-21 from a short reply, the hotkeys from 5C`);
  if (errs.length) bad++;
}
// what the OS reads through its getter while it handles all of this: none of the kept bytes but the ones it uses
{
  const read = new Set();
  for (const r of res) for (const ps of Object.values(r.getter || {})) for (const p of ps) read.add(p);
  const known = new Set([426, 427, 511]); // the track page's soft key 3 bits (read when toggled), the "no parameter" entry
  const hit = KEPT.map(([b]) => b).filter((b) => read.has(b) && !known.has(b));
  console.log(`getter reads during the MIDI cases: ${read.size} parameters; kept bytes among them: ${hit.length ? hit.join(' ') : 'none'}`);
  if (hit.length) bad++;
}

console.log(bad ? `${bad} differ` : 'all as the OS');
process.exitCode = bad ? 1 : 0;
