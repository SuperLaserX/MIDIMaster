// Holds the Trigon-6 editor (js/devices/defs/dsi-trigon6.js) to its own Main OS 1.1.2, run in unicorn by
// tools/sequential/trigon6_emu.py (with a model of its SPI flash):
//   - load:  random programs (every byte, the pitches' two bytes included) put in the flash and loaded by the OS's
//            program load 0x9D0CB5EC (the flash read 0x9D0CB480, then 0x9D0E31D8) against the editor's loadProgram
//            (the pitches put together, 114 = 1, the clamp; the flash load reads parameters 0-904 only);
//   - clamp: random programs with values past their maxima through the unpacker 0x9D0E048C and the clamp 0x9D0D0440
//            (what a received edit buffer goes through) against the editor's clampProgram;
//   - the 500 factory programs (re/sequential/trigon6/sounds/T6_Programs_v1.0.syx), when present, both ways;
//   - seq:   the OS's step sequencer (its clock tick 0x9D0DC328 from the start 0x9D0DB880) on random sequences (ties
//            and rests anywhere, chords, unused bit 7s, lengths 0-64, Unison, every divide, transposing keys) and on
//            the 500 factory sequences: the notes it starts and the releases, two passes, against the editor's
//            playback() (its reading of the steps);
//   - midi:  the editor's messages through the OS's MIDI input (0x9D0CAB74: the CC / NRPN parser 0x9D0CA7B4, the
//            SysEx collector 0x9D0DF068 and receiver 0x9D0DECC8, the panel state machine 0x9D0BDA9C): every program
//            parameter's NRPN (each step note, tie and velocity, the length, the pitches as whole values, Osc 3's saw
//            as two NRPNs, the record switch, the name) and every global's changes only what the editor changes, to
//            the editor's value, and reaches the voice processor; NRPN 1088 starts and stops the sequencer, 106
//            records, 104 is Hold, 65 restarts the LFO, 1045 the poly chain slave flag, 136 / 37 (the "none" entry)
//            are ignored; a poly-chaining Trigon-6 sends NRPN 65 when LFO Sync changes; an edit buffer dump lands as
//            sent (only clamped); a program dump goes through the flash write into its slot and is loaded from
//            there; the edit buffer, globals, program and identity requests are answered in the editor's framing (the
//            program from the flash); a MIDI Tuning Standard dump from the editor is stored in its slot, selected as
//            Alt Tuning and sent to the voice processor key by key; the requests the Trigon-6 ignores (tunings, 5C,
//            5D) change nothing.
//
//   node tools/sequential/check_trigon6.mjs [Trigon6_Main_1.1.2.syx]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import def, {
  loadProgram, clampProgram, PARAM_COUNT, PROGRAM_SIZE, _test, initProgram, editFrame, programFrame, requestEdit, requestGlobals, requestProgram,
  decodeGlobals, decodeProgram, isProgram, isEdit, isGlobals, setName, playback, sequenceLength, sequenceCycle, setSequenceLength, noteAt, velocityAt, seqPlay,
  pitchOf, setPitch, GLOBAL_COUNT,
} from '../../js/devices/defs/dsi-trigon6.js';
import { tuningInit, tuningFrame, tuningFromTemperament, keyPitch, setTuningName, TUNING_SIZE } from '../../js/devices/defs/oberheim-ob6-tuning.js';
import { unpackMS, packMS, nrpn } from '../../js/devices/defs/dsi-common.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYX = process.argv[2] || path.join(ROOT, 're/sequential/trigon6/fw/Trigon6_OS_Main_1.1.2/Trigon6_Main_1.1.2.syx');
const FACTORY = path.join(ROOT, 're/sequential/trigon6/sounds/T6_Programs_v1.0.syx');
const { RANGE, identityReply } = _test;
const EDIT = 0x8000030c, GLOBALS = 0x800038a8, PLAYING = 0x80014b66, RECORDING = 0x80014b68;
const TUNE_NAME = 0x80008004, TUNE_NOTES = 0x80007e84, TUNE_FRACTIONS = 0x80007f04;
const UNTOUCHED = 0x5a5a; // what trigon6_emu.py fills the edit buffer with before a load or a received edit buffer
const HIGH = new Set([38, 39]);
const slotAddress = (bank, prog) => (bank * 100 + prog) * 0x400;
const tuningAddress = (t) => (t <= 8 ? 0xfd000 + (t - 1) * 0x200 : 0xfe000 + (t - 9) * 0x200);
/** The edit buffer's words as the OS holds a program: the pitches whole (their high bytes stay as given). */
const wordsOf = (d) => { const w = Array.from(d); w[3] = pitchOf(d, 3); w[4] = pitchOf(d, 4); return w; };
/** The bytes the OS sends for its edit buffer (the packer 0x9D0E0238 splits the pitches into their two bytes). */
const bytesOf = (w) => { const b = w.map((x) => x & 0xff); b[38] = (w[3] >> 8) & 0xff; b[39] = (w[4] >> 8) & 0xff; return Uint8Array.from(b); };

let seed = 0x7316;
const rnd = (n) => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * n); };
function randomProgram(over) {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (let p = 0; p < PROGRAM_SIZE; p++) { const r = RANGE.get(p) || { max: 255 }; d[p] = over && rnd(4) === 0 ? rnd(256) : rnd(r.max + 1); }
  for (const p of [3, 4]) if (!over || rnd(2)) setPitch(d, p, rnd(1401)); else { d[p] = rnd(256); d[p === 3 ? 38 : 39] = rnd(8); }
  return d;
}
function runOs(mode, items) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 't6c-'));
  fs.writeFileSync(path.join(tmp, 'i.json'), JSON.stringify(items));
  execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/trigon6_emu.py'), SYX, mode, path.join(tmp, 'i.json'), path.join(tmp, 'o.json')], { maxBuffer: 1 << 26 });
  const out = JSON.parse(fs.readFileSync(path.join(tmp, 'o.json'), 'utf8'));
  fs.rmSync(tmp, { recursive: true, force: true });
  return out;
}
// load: words 0-904 as the editor's program (the pitches whole), 905-1023 not read from the flash; clamp: 0-1021 as
// the editor's program, 1022-1023 dropped by the unpacker
function compare(what, programs, mode, mine) {
  const theirs = runOs(mode, programs.map((d) => Array.from(d)));
  const taken = mode === 'load' ? PARAM_COUNT : 1022;
  let bad = 0;
  programs.forEach((d, i) => {
    const diff = [];
    if (typeof theirs[i] === 'string') diff.push(theirs[i]);
    else {
      const m = wordsOf(mine(Uint8Array.from(d)));
      for (let p = 0; p < PROGRAM_SIZE; p++) {
        if (HIGH.has(p)) continue; // the OS keeps the high byte as received in its word; it writes it from the pitch at a store
        const os = theirs[i][p], want = p < taken ? m[p] : UNTOUCHED;
        if (os !== want) diff.push(`${p}: OS ${os}, editor ${want}`);
      }
    }
    if (diff.length) { bad++; if (bad <= 5) console.log(`${what} #${i}:`, diff.slice(0, 8).join('; ')); }
  });
  console.log(`${what}: ${programs.length - bad}/${programs.length} as the OS`);
  return bad;
}

let bad = 0;
bad += compare('load', Array.from({ length: 100 }, () => randomProgram(false)), 'load', (d) => loadProgram(clampProgram(d)));
bad += compare('load (past the maxima)', Array.from({ length: 40 }, () => randomProgram(true)), 'load', (d) => loadProgram(clampProgram(d)));
bad += compare('clamp (a received edit buffer)', Array.from({ length: 60 }, () => randomProgram(true)), 'clamp', clampProgram);
const factory = [];
if (fs.existsSync(FACTORY)) {
  const b = fs.readFileSync(FACTORY);
  for (let i = 0; i < b.length;) { const j = b.indexOf(0xf7, i); factory.push(unpackMS(Array.from(b.subarray(i + 6, j)), PROGRAM_SIZE)); i = j + 1; }
  bad += compare('factory programs loaded', factory, 'load', (d) => loadProgram(clampProgram(d)));
  bad += compare('factory programs received', factory, 'clamp', clampProgram);
  // the factory programs are within the OS's ranges: the editor reads them unchanged (114 is 1 in each)
  const changed = factory.filter((d) => JSON.stringify(Array.from(loadProgram(clampProgram(Uint8Array.from(d))))) !== JSON.stringify(Array.from(d))).length;
  console.log(`factory programs within the OS's ranges (read unchanged): ${factory.length - changed}/${factory.length}`);
  if (changed) bad++;
}

// ------------------------------------------------------------------ the step sequencer
const PERIOD = [48, 24, 18, 12, 12, 8, 6, 6, 4, 3]; // clock ticks a step by the divide (0x9D0E5CD4)
const UNISON = 95, DIVIDE = 103;
function randomSequence() {
  const d = initProgram();
  const lengths = [0, 1, 2, 7, 16, 32, 62, 63, 64];
  const length = rnd(3) ? lengths[rnd(lengths.length)] : rnd(65);
  for (let s = 0; s < 64; s++) {
    for (let k = 0; k < 6; k++) {
      const tie = k === 0 ? rnd(4) === 0 : rnd(3) === 0; // bit 7 of lanes 2-6: not read
      d[noteAt(k, s)] = rnd(128) | (tie ? 0x80 : 0);
      d[velocityAt(k, s)] = k === 0 ? (rnd(5) === 0 ? 0 : 1 + rnd(127)) : rnd(2) ? 0 : rnd(256);
    }
  }
  setSequenceLength(d, length);
  if (length < 63 && rnd(2)) d[velocityAt(0, length + 1 + rnd(63 - length))] |= 0x80; // a step in use after the end: not played
  d[UNISON] = rnd(5) === 0 ? 1 : 0;
  const cyc = sequenceCycle(length);
  const values = PERIOD.map((t, v) => [t, v]).filter(([t]) => 2 * cyc * t <= 1600).map(([, v]) => v);
  d[DIVIDE] = values[rnd(values.length)];
  return d;
}
const seqCase = (d, key) => ({ program: wordsOf(d), transpose: key, ticks: 2 * sequenceCycle(sequenceLength(d)) * PERIOD[d[DIVIDE]] });
function compareSeq(what, cases) {
  const theirs = runOs('seq', cases.map(([d, key]) => seqCase(d, key)));
  let wrong = 0;
  cases.forEach(([d, key], i) => {
    const mine = JSON.stringify(playback(d, { key, cycles: 2 })), os = JSON.stringify(theirs[i]);
    if (mine !== os) { wrong++; if (wrong <= 3) console.log(`${what} #${i} (length ${sequenceLength(d)}, key ${key}, unison ${d[UNISON]}):\n  OS     ${os.slice(0, 300)}\n  editor ${mine.slice(0, 300)}`); }
  });
  const notes = theirs.reduce((n, ev) => n + ev.filter((e) => e[0] === 'on').length, 0);
  console.log(`${what}: ${cases.length - wrong}/${cases.length} as the OS plays them (${notes} notes)`);
  return wrong;
}
const keys = [60, 60, 48, 72, 0, 127, 36, 84];
bad += compareSeq('sequences (random)', Array.from({ length: 160 }, (_, i) => [randomSequence(), keys[i % keys.length]]));
if (factory.length) bad += compareSeq('sequences (factory)', factory.map((d) => [Object.assign(Uint8Array.from(d), { [DIVIDE]: 9 }), 60]));

// ------------------------------------------------------------------ MIDI in: NRPNs and SysEx through the OS's own input
const prog = def.objects.find((o) => o.key === 'program');
const glob = def.objects.find((o) => o.key === 'global');
const tune = def.objects.find((o) => o.key === 'tuning');
const MIDI_GLOBALS = { 2: 0, 3: 0, 5: 0, 6: 2, 7: 1, 8: 0, 9: 0, 10: 1, 11: 0 }; // channel All, NRPN received, SysEx on MIDI
const values = (p) => (p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i));
const pick = (p, not) => { const vs = values(p).filter((v) => v !== not); return vs[rnd(vs.length)]; };
const ctx = { channel: 0 };
const out = (p, v, d) => (p.send ? p.send(v, ctx, d) : prog.sendParam(p, v, d, ctx));
const midiCases = [];

// every program parameter the editor sends, one after the other, from the Basic Program
const start = initProgram();
const mine = Uint8Array.from(start);
const progSteps = [], progWant = [];
const sendable = prog.params.filter((p) => !p.readOnly && (p.nrpn != null || p.send));
for (const p of sendable) {
  const before = Uint8Array.from(mine);
  const v = p.key === 'seqLength' ? 1 + rnd(64) : pick(p, p.get(mine));
  p.set(mine, v);
  progSteps.push(out(p, v, mine));
  progWant.push([p.key, before, Uint8Array.from(mine)]);
}
const name = 'Emu Check 1.1.2';
const named = setName(Uint8Array.from(mine), name);
progSteps.push(prog.nameField.send(named, ctx));
progWant.push(['name', Uint8Array.from(mine), named]);
midiCases.push({ name: 'program NRPNs', globals: MIDI_GLOBALS, program: wordsOf(start), diff: [EDIT, PARAM_COUNT], steps: progSteps });

// every global the editor sends (the MIDI channel followed; Param Rcv last: it can switch NRPNs off)
const g0 = new Uint8Array(GLOBAL_COUNT);
for (const [i, v] of Object.entries(MIDI_GLOBALS)) g0[i] = v;
const gMine = Uint8Array.from(g0);
const gSteps = [], gWant = [];
const gSendable = glob.params.filter((p) => !p.readOnly && p.nrpn != null).sort((a, b) => (a.number === 6) - (b.number === 6));
let gch = 0;
for (const p of gSendable) {
  const before = Uint8Array.from(gMine);
  const v = pick(p, p.get(gMine));
  p.set(gMine, v);
  gSteps.push(glob.sendParam(p, v, gMine, { channel: gch }));
  gWant.push([p.key, before, Uint8Array.from(gMine)]);
  if (p.number === 2) gch = v >= 1 && v <= 16 ? v - 1 : 0; // the channel it listens on now (MPE listens on all, as All)
}
midiCases.push({ name: 'global NRPNs', globals: MIDI_GLOBALS, diff: [GLOBALS, GLOBAL_COUNT], steps: gSteps });
// the MIDI channel after NRPNs whose value has another LSB or an MSB of 1: the editor's order (LSB first) against the
// usual one (MSB first), which sets the channel to the earlier LSB for a moment and then misses the right value
const g2 = glob.params.find((p) => p.number === 2), g6 = glob.params.find((p) => p.number === 6);
const chanSteps = (send) => [nrpn(0, 29, 131), send(0, 1026, 5), nrpn(4, 29, 9), send(4, 1026, 12), send(11, 1030, 2), nrpn(11, 30, 3)];
midiCases.push({ name: 'channel (editor order)', globals: MIDI_GLOBALS, program: wordsOf(start), watch: [[GLOBALS + 4, 2], [GLOBALS + 12, 2], [EDIT + 2 * 29, 2], [EDIT + 2 * 30, 2]],
  steps: chanSteps((c, n, v) => glob.sendParam(n === 1026 ? g2 : g6, v, null, { channel: c })) });
midiCases.push({ name: 'channel (MSB first)', globals: MIDI_GLOBALS, program: wordsOf(start), watch: [[GLOBALS + 4, 2]],
  steps: chanSteps((c, n, v) => nrpn(c, n, v)) });

// the sequencer's controls, Hold, the LFO restart and the NRPNs the OS keeps for itself
midiCases.push({
  name: 'controls', globals: MIDI_GLOBALS, program: wordsOf(start), diff: [EDIT, PARAM_COUNT], watch: [[PLAYING, 2], [RECORDING, 2], [GLOBALS + 2 * 18, 2], [GLOBALS + 2 * 9, 2]],
  steps: [seqPlay(true, ctx), seqPlay(false, ctx), nrpn(0, 106, 1), nrpn(0, 106, 0), nrpn(0, 136, 5), nrpn(0, 1045, 1), nrpn(0, 1045, 0), nrpn(0, 104, 1), nrpn(0, 104, 0),
    nrpn(0, 65, 1), nrpn(0, 37, 9)],
});
midiCases.push({ name: 'poly chain slave', globals: { ...MIDI_GLOBALS, 9: 3 }, watch: [[GLOBALS + 2 * 18, 2], [GLOBALS + 2 * 9, 2]], steps: [nrpn(0, 1045, 1)] });
// a poly-chaining Trigon-6 (MIDI Out = Poly Chain) passes its LFO restart on when LFO Sync changes
midiCases.push({ name: 'poly chain LFO restart', globals: { ...MIDI_GLOBALS, 5: 2, 9: 3 }, program: wordsOf(start), steps: [nrpn(0, 66, 1)] });

// SysEx: an edit buffer dump, one past the maxima, the requests, a program dump through the flash, the identity
const dump = randomProgram(false);
setName(dump, 'Emu Dump');
const over = randomProgram(true);
const overFrame = [0xf0, 1, 0x39, 0x03, ...packMS(over), 0xf7];
const stored = randomProgram(false);
setName(stored, 'Emu Program 312');
stored[114] = 0; // the load sets it to 1
const flashProgram = randomProgram(false);
setName(flashProgram, 'In The Flash 207');
midiCases.push({
  name: 'sysex', globals: MIDI_GLOBALS, program: wordsOf(start), read: [[GLOBALS, GLOBAL_COUNT, 'h']], flash: [[slotAddress(2, 7), Array.from(flashProgram)]],
  flashRead: [[slotAddress(3, 12), PROGRAM_SIZE]], diff: [EDIT, PROGRAM_SIZE],
  steps: [[editFrame(dump)], [requestEdit()], [overFrame], [requestGlobals()], [requestProgram(2, 7)], [programFrame(stored, 3, 12)], [requestProgram(3, 12)],
    [[0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]], [[0xf0, 0x01, 0x39, 0x5d, 0xf7]]],
});

// the alternative tunings: two dumps from the editor (slots 3 and 12), a tuning request and the 5C command (ignored)
const t3 = tuningFromTemperament([0, 11.73, 3.91, 15.64, -13.69, -1.96, -9.78, 1.96, 13.69, -15.64, 17.6, -11.73], tuningInit(), 'Just C');
t3[0] = 3;
const t12 = tuningInit();
t12[0] = 12; setTuningName(t12, 'Quarter tones');
for (let k = 0; k < 128; k++) tune.params[1 + k].set(t12, Math.min(0x1fffff, 60 * 16384 + (k - 60) * 8192 + (k % 3) * 37));
const ignored = [[0xf0, 0x7e, 0x00, 0x08, 0x00, 0x03, 0xf7], [0xf0, 0x01, 0x39, 0x5c, ...Array(128).fill(0x11), 0xf7]];
midiCases.push({
  name: 'tunings', globals: MIDI_GLOBALS, program: wordsOf(start), diff: [GLOBALS, GLOBAL_COUNT], watch: [[GLOBALS + 2 * 14, 2]],
  read: [[TUNE_NAME, 16, 'b'], [TUNE_NOTES, 128, 'b'], [TUNE_FRACTIONS, 128, 'h']],
  flashRead: [[tuningAddress(3), 0x200], [tuningAddress(12), 0x200]],
  steps: [[tune.sendAll.build(t3)], [tuningFrame(t12)], ...ignored.map((m) => [m])],
});

const res = runOs('midi', midiCases);
const byName = new Map(res.map((r) => [r.name, r]));
for (const r of res) if (r.error) { bad++; console.log(`midi ${r.name}: stopped: ${r.error}`); }
function checkDiffs(what, r, want, words) {
  let wrong = 0;
  want.forEach(([key, before, after], i) => {
    const exp = [];
    const b0 = words ? wordsOf(before) : Array.from(before), a0 = words ? wordsOf(after) : Array.from(after);
    for (let b = 0; b < b0.length; b++) if (b0[b] !== a0[b] && !(words && HIGH.has(b))) exp.push([b, b0[b], a0[b]]);
    const got = (r.diffs[i] || []).map(([b, x, y]) => (words ? [b, x, y] : [b, x & 0xff, y & 0xff]));
    if (JSON.stringify(got) !== JSON.stringify(exp)) { wrong++; if (wrong <= 5) console.log(`${what} ${key}: OS ${JSON.stringify(got)}, editor ${JSON.stringify(exp)}`); }
  });
  console.log(`${what}: ${want.length - wrong}/${want.length} change only what the editor changes`);
  return wrong;
}
const pr = byName.get('program NRPNs');
bad += checkDiffs('program NRPNs', pr, progWant, true);
// each NRPN reaches the voice processor as (parameter << 16) | value, the cutoff scaled to 46-164 (0x9D0D03A8)
const voiceWord = (b, v) => (b << 16) | (b === 29 ? Math.floor((v * 118) / 164) + 46 : v);
let fwd = 0;
progWant.forEach(([, before, after], i) => {
  const b0 = wordsOf(before), a0 = wordsOf(after);
  for (let b = 0; b < PARAM_COUNT; b++) if (b0[b] !== a0[b] && !HIGH.has(b) && !pr.voice[i].includes(voiceWord(b, a0[b]))) fwd++;
});
if (fwd) { bad++; console.log(`program NRPNs: ${fwd} changes not forwarded to the voice processor`); }
bad += checkDiffs('global NRPNs', byName.get('global NRPNs'), gWant, false);

const ce = byName.get('channel (editor order)'), cm = byName.get('channel (MSB first)');
const ceOk = JSON.stringify(ce.watch) === JSON.stringify([[0, 2, 131, 0], [5, 2, 131, 0], [5, 2, 9, 0], [12, 2, 9, 0], [12, 2, 9, 0], [12, 2, 9, 3]]);
console.log(`MIDI channel by NRPN, LSB first (after values with another LSB / an MSB of 1; each later message on the new channel): ${ceOk ? 'as expected' : JSON.stringify(ce.watch)}`
  + `; MSB first ends on channel value ${cm.watch[5][0]} (the earlier LSB moves the channel first), not 12`);
if (!ceOk || cm.watch[5][0] === 12) bad++;
const c = byName.get('controls');
// play, stop, record on, record off, 136 (nothing), slave on, slave off, hold on, hold off, LFO restart, 37 (nothing)
const watchWant = [[1, 0, 0, 0], [0, 0, 0, 0], [0, 1, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 1, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0]];
const cOk = JSON.stringify(c.watch) === JSON.stringify(watchWant) && JSON.stringify(c.diffs[2]) === '[[106,0,1]]' && JSON.stringify(c.diffs[3]) === '[[106,1,0]]'
  && JSON.stringify(c.diffs[4]) === '[]' && c.voice[4].length === 0 && JSON.stringify(c.diffs[7]) === '[[104,0,1]]' && JSON.stringify(c.diffs[8]) === '[[104,1,0]]'
  && JSON.stringify(c.diffs[9]) === '[[65,11,0]]' && c.voice[9].includes(0x041c0000) && JSON.stringify(c.diffs[10]) === '[]' && c.voice[10].length === 0;
console.log(`controls (NRPN 1088 play / stop, 106 record, 136 and 37 ignored, 1045 poly chain slave, 104 hold, 65 LFO restart): ${cOk ? 'as expected' : `OS ${JSON.stringify(c.watch)} ${JSON.stringify(c.diffs)} ${JSON.stringify(c.voice[9])}`}`);
if (!cOk) bad++;
const ps = byName.get('poly chain slave');
const psOk = JSON.stringify(ps.watch) === '[[1,2]]';
console.log(`poly chain slave (NRPN 1045 = 1 with MIDI Out on Poly Chain: Out turns to Both): ${psOk ? 'as expected' : JSON.stringify(ps.watch)}`);
if (!psOk) bad++;
const lr = byName.get('poly chain LFO restart');
const restart = [0xb0, 0x63, 0x00, 0xb0, 0x62, 65, 0xb0, 0x06, 0x00, 0xb0, 0x26, 0x01];
const lrSent = lr.sent[0];
const lrOk = lrSent.join(',').includes(restart.join(',')) && lr.voice[0].includes(0x041c0000);
console.log(`poly chain LFO restart (LFO Sync changed, MIDI Out on Poly Chain: the voice processor gets 0x041C0000 and NRPN 65 = 1 goes out): ${lrOk ? 'as expected' : JSON.stringify(lrSent)}`);
if (!lrOk) bad++;

const sx = byName.get('sysex');
const sxErr = [];
const afterWords = (i) => { const w = wordsOf(start); for (let s = 0; s <= i; s++) for (const [b, , y] of sx.diffs[s]) w[b] = y; return w; };
// the receiver's unpacker (0x9D0E048C) writes the 146 full groups of 7 only: bytes 1022-1023 (never read) keep what
// the edit buffer held
const RECEIVED = 1022;
const same = (a, b, n) => { const d = []; for (let p = 0; p < n; p++) if (a[p] !== b[p]) d.push(`${p}: OS ${a[p]}, editor ${b[p]}`); return d; };
const e0 = afterWords(0), dumpTaken = clampProgram(Uint8Array.from(dump));
sxErr.push(...same(bytesOf(e0), dumpTaken, RECEIVED).map((x) => `edit buffer dump ${x}`));
if (e0[1022] !== start[1022] || e0[1023] !== start[1023]) sxErr.push('bytes 1022-1023 of an edit buffer dump were taken');
const reply = sx.sent[1];
if (!isEdit(reply) || JSON.stringify(reply) !== JSON.stringify(editFrame(bytesOf(e0)))) sxErr.push('the edit buffer request is not answered with the editor\'s edit buffer message');
if (isEdit(reply)) sxErr.push(...same(decodeProgram(reply).data, dumpTaken, RECEIVED).map((x) => `edit buffer read back ${x}`));
const e2 = afterWords(2), clamped = clampProgram(Uint8Array.from(over));
for (let p = 0; p < RECEIVED; p++) if (!HIGH.has(p) && e2[p] !== wordsOf(clamped)[p]) sxErr.push(`edit buffer past the maxima: ${p} OS ${e2[p]}, clamped ${wordsOf(clamped)[p]}`);
if (JSON.stringify(Array.from(decodeProgram(overFrame).data.slice(0, RECEIVED))) !== JSON.stringify(Array.from(clamped.slice(0, RECEIVED)))) sxErr.push('the editor does not take an edit buffer as the OS does');
const gr = sx.sent[3];
if (!isGlobals(gr) || JSON.stringify(Array.from(decodeGlobals(gr))) !== JSON.stringify(sx.read[0].map((x) => x & 0xff))) sxErr.push(`globals reply ${JSON.stringify(gr)}`);
const pg = sx.sent[4];
if (!isProgram(pg) || pg[4] !== 2 || pg[5] !== 7 || JSON.stringify(Array.from(unpackMS(pg.slice(6, -1), PROGRAM_SIZE))) !== JSON.stringify(Array.from(flashProgram))) sxErr.push('the program request is not answered with bank 2, program 7 from the flash');
// the program dump: clamped, written to bank 3 program 12 in the flash, loaded from there into the edit buffer
const e5 = afterWords(5), loaded = decodeProgram(programFrame(stored, 3, 12)).data;
sxErr.push(...same(bytesOf(e5), loaded, RECEIVED).map((x) => `program dump loaded ${x}`));
const inFlash = clampProgram(Uint8Array.from(stored)); // 114 stays as sent in the flash: the load sets it in the edit buffer
if (JSON.stringify(sx.flash[0].slice(0, RECEIVED)) !== JSON.stringify(Array.from(inFlash.slice(0, RECEIVED)))) sxErr.push(`the program dump is not stored in the flash as sent (clamped): ${same(sx.flash[0], inFlash, RECEIVED).slice(0, 4)}`);
const pg2 = sx.sent[6];
if (!isProgram(pg2) || pg2[4] !== 3 || pg2[5] !== 12 || JSON.stringify(Array.from(decodeProgram(pg2).data.slice(0, RECEIVED))) !== JSON.stringify(Array.from(loaded.slice(0, RECEIVED)))) sxErr.push('the stored program does not come back as the editor reads it');
if (JSON.stringify(sx.sent[7]) !== JSON.stringify(identityReply(0x7f))) sxErr.push(`identity reply ${JSON.stringify(sx.sent[7])}`);
if (sx.diffs[8].length || sx.sent[8].length) sxErr.push('5D changed something');
console.log(`sysex (edit buffer dump as sent, past the maxima only clamped; a program dump stored in the flash and loaded (114 = 1); edit buffer / globals / program / identity requests answered in the editor's framing, programs from the flash): ${sxErr.length ? sxErr.slice(0, 6).join('; ') : 'as expected'}`);
if (sxErr.length) bad++;

const tr = byName.get('tunings');
const tErr = [];
const tuneWords = (t) => Array.from({ length: 128 }, (_, k) => [((0x512 + 2 * k) << 16) | (keyPitch(t, k) >> 14), ((0x513 + 2 * k) << 16) | (keyPitch(t, k) & 0x3fff)]).flat();
const stored3 = (f) => Array.from(f.slice(0, 16 + 384));
const asStored = (t) => [...t.slice(1, 17), ...t.slice(17, TUNING_SIZE)];
if (JSON.stringify(tr.watch[0]) !== '[3]' || JSON.stringify(tr.watch[1]) !== '[12]') tErr.push(`Alt Tuning ${JSON.stringify(tr.watch)}`);
if (JSON.stringify(tr.voice[0]) !== JSON.stringify(tuneWords(t3))) tErr.push('tuning 3 not sent to the voice processor key by key');
if (JSON.stringify(tr.voice[1]) !== JSON.stringify(tuneWords(t12))) tErr.push('tuning 12 not sent to the voice processor key by key');
if (JSON.stringify(stored3(tr.flash[0])) !== JSON.stringify(Array.from(asStored(t3)))) tErr.push('tuning 3 not in the flash as sent');
if (JSON.stringify(stored3(tr.flash[1])) !== JSON.stringify(Array.from(asStored(t12)))) tErr.push('tuning 12 not in the flash as sent');
if (String.fromCharCode(...tr.read[0]).trimEnd() !== 'Quarter tones') tErr.push(`name ${JSON.stringify(tr.read[0])}`);
if (JSON.stringify(tr.read[1]) !== JSON.stringify(Array.from({ length: 128 }, (_, k) => keyPitch(t12, k) >> 14))) tErr.push('notes table');
if (JSON.stringify(tr.read[2]) !== JSON.stringify(Array.from({ length: 128 }, (_, k) => keyPitch(t12, k) & 0x3fff))) tErr.push('fractions table');
for (let s = 2; s < 2 + ignored.length; s++) if (tr.sent[s].length || tr.voice[s].length || tr.diffs[s].length) tErr.push(`step ${s} not ignored`);
console.log(`tunings (MTS dumps stored in their slots, selected as Alt Tuning and sent key by key; a tuning request and 5C ignored): ${tErr.length ? tErr.join('; ') : 'as expected'}`);
if (tErr.length) bad++;

console.log(bad ? `${bad} differ` : 'all as the OS');
process.exitCode = bad ? 1 : 0;
