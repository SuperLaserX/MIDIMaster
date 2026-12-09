// Holds the Prophet-6 editor (js/devices/defs/dsi-prophet6.js) to its own Main OS 1.7.5, run in unicorn by
// tools/sequential/p6_emu.py:
//   - load:  random programs of every format (parameter 105 = 0..7) loaded by the OS's program load 0x9D076050 (the
//            format upgrades) against the editor's upgradeProgram;
//   - clamp: random programs with values past their maxima through 0x9D080CB4 (what a received program goes
//            through) against the editor's clampProgram;
//   - the 500 factory programs (re/sequential/prophet6/sounds/P6_Programs_v1.01.syx, formats 1-5), when present,
//            both ways;
//   - seq:   the OS's step sequencer (its clock tick 0x9D0889D4 from the start 0x9D08837C) on random sequences (ties
//            and rests anywhere, chords, unused bit 7s, lengths 0-64, Unison, every clock value, transposing keys)
//            and on the 500 factory sequences: the notes it starts and the releases, two passes, against the editor's
//            playback() (its reading of the steps);
//   - midi:  the editor's messages through the OS's MIDI input (0x9D0799F4: the CC / NRPN parser 0x9D079540, the
//            SysEx receiver, the panel state machine 0x9D06EFF0): every program parameter's NRPN (each step note,
//            tie and velocity, the length, the record switch, the name) and every global's changes only what the
//            editor changes, to the editor's value; NRPN 1088 starts and stops the sequencer, NRPN 99 is cleared,
//            NRPN 1045 is the poly chain slave flag; an edit buffer dump lands as sent (an older one only clamped),
//            and the edit buffer, globals and program requests are answered in the editor's framing.
//
//   node tools/sequential/check_p6.mjs [P6_Main_1.7.5.syx]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import def, {
  upgradeProgram, clampProgram, PARAM_COUNT, PROGRAM_SIZE, _test, initProgram, editFrame, requestEdit, requestGlobals, requestProgram,
  decodeGlobals, isProgram, isEdit, isGlobals, setName, playback, sequenceLength, sequenceCycle, setSequenceLength, noteAt, velocityAt, seqPlay,
} from '../../js/devices/defs/dsi-prophet6.js';
import { unpackMS, packMS, nrpn } from '../../js/devices/defs/dsi-common.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYX = process.argv[2] || path.join(ROOT, 're/sequential/prophet6/fw/P6_Main_1.7.5.syx');
const FACTORY = path.join(ROOT, 're/sequential/prophet6/sounds/P6_Programs_v1.01.syx');
const { RANGE } = _test;
const EDIT = 0x80000280, GLOBALS = 0x80003684, PLAYING = 0x800132fa, RECORDING = 0x800132fc;

let seed = 6;
const rnd = (n) => { seed = (seed + 0x6d2b79f5) >>> 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * n); };
function randomProgram(version, over) {
  const d = new Uint8Array(PROGRAM_SIZE);
  for (let p = 0; p < PARAM_COUNT; p++) { const r = RANGE.get(p) || { max: 0 }; d[p] = over && rnd(4) === 0 ? rnd(256) : rnd(r.max + 1); }
  if (version != null) d[105] = version;
  return d;
}
function runOs(mode, items) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p6c-'));
  fs.writeFileSync(path.join(tmp, 'i.json'), JSON.stringify(items));
  execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/p6_emu.py'), SYX, mode, path.join(tmp, 'i.json'), path.join(tmp, 'o.json')], { maxBuffer: 1 << 26 });
  const out = JSON.parse(fs.readFileSync(path.join(tmp, 'o.json'), 'utf8'));
  fs.rmSync(tmp, { recursive: true, force: true });
  return out;
}
function compare(what, programs, mode, mine) {
  const theirs = runOs(mode, programs.map((d) => Array.from(d)));
  let bad = 0;
  programs.forEach((d, i) => {
    const m = mine(Uint8Array.from(d));
    const diff = [];
    for (let p = 0; p < PARAM_COUNT; p++) if (m[p] !== (theirs[i][p] & 0xff)) diff.push(`${p}: OS ${theirs[i][p]}, editor ${m[p]}`);
    if (diff.length) { bad++; if (bad <= 5) console.log(`${what} #${i} (format ${d[105]}):`, diff.slice(0, 8).join('; ')); }
  });
  console.log(`${what}: ${programs.length - bad}/${programs.length} as the OS`);
  return bad;
}

let bad = 0;
const loads = [];
for (let v = 0; v <= 7; v++) for (let i = 0; i < 25; i++) loads.push(randomProgram(v, false));
bad += compare('load (format upgrades)', loads, 'load', upgradeProgram);
const clamps = Array.from({ length: 60 }, () => randomProgram(null, true));
bad += compare('clamp (a received program)', clamps, 'clamp', clampProgram);
const factory = [];
if (fs.existsSync(FACTORY)) {
  const b = fs.readFileSync(FACTORY);
  for (let i = 0; i < b.length;) { const j = b.indexOf(0xf7, i); factory.push(unpackMS(Array.from(b.subarray(i + 6, j)), PROGRAM_SIZE)); i = j + 1; }
  bad += compare('factory programs loaded', factory, 'load', upgradeProgram);
  bad += compare('factory programs received', factory, 'clamp', clampProgram);
}

// ------------------------------------------------------------------ the step sequencer
const PERIOD = [48, 24, 18, 12, 12, 8, 6, 6, 4, 3]; // clock ticks a step by the clock value (0x9D095798)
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
  d[84] = rnd(5) === 0 ? 1 : 0;
  const cyc = sequenceCycle(length);
  const values = PERIOD.map((t, v) => [t, v]).filter(([t]) => 2 * cyc * t <= 1600).map(([, v]) => v);
  d[92] = values[rnd(values.length)];
  return d;
}
const seqCase = (d, key) => ({ program: Array.from(d), transpose: key, ticks: 2 * sequenceCycle(sequenceLength(d)) * PERIOD[d[92]] });
function compareSeq(what, cases) {
  const theirs = runOs('seq', cases.map(([d, key]) => seqCase(d, key)));
  let wrong = 0;
  cases.forEach(([d, key], i) => {
    const mine = JSON.stringify(playback(d, { key, cycles: 2 })), os = JSON.stringify(theirs[i]);
    if (mine !== os) { wrong++; if (wrong <= 3) console.log(`${what} #${i} (length ${sequenceLength(d)}, key ${key}, unison ${d[84]}):\n  OS     ${os.slice(0, 300)}\n  editor ${mine.slice(0, 300)}`); }
  });
  const notes = theirs.reduce((n, ev) => n + ev.filter((e) => e[0] === 'on').length, 0);
  console.log(`${what}: ${cases.length - wrong}/${cases.length} as the OS plays them (${notes} notes)`);
  return wrong;
}
const keys = [60, 60, 48, 72, 0, 127, 36, 84];
bad += compareSeq('sequences (random)', Array.from({ length: 160 }, (_, i) => [randomSequence(), keys[i % keys.length]]));
if (factory.length) bad += compareSeq('sequences (factory)', factory.map((d) => [Object.assign(Uint8Array.from(d), { 92: 9 }), 60]));

// ------------------------------------------------------------------ MIDI in: NRPNs and SysEx through the OS's own input
const prog = def.objects.find((o) => o.key === 'program');
const glob = def.objects.find((o) => o.key === 'global');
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
const name = 'Emu Check 1.7.5';
const named = setName(Uint8Array.from(mine), name);
progSteps.push(prog.nameField.send(named, ctx));
progWant.push(['name', Uint8Array.from(mine), named]);
midiCases.push({ name: 'program NRPNs', globals: MIDI_GLOBALS, program: Array.from(start), diff: [EDIT, PARAM_COUNT], steps: progSteps });

// every global the editor sends (the MIDI channel followed; Param Rcv last: it can switch NRPNs off)
const g0 = new Uint8Array(25);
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
  if (p.number === 2) gch = v >= 1 && v <= 16 ? v - 1 : 0; // the channel it listens on now
}
midiCases.push({ name: 'global NRPNs', globals: MIDI_GLOBALS, diff: [GLOBALS, 25], steps: gSteps });

// the sequencer's controls and the bytes the OS keeps for itself
midiCases.push({
  name: 'controls', globals: MIDI_GLOBALS, program: Array.from(start), diff: [EDIT, PARAM_COUNT], watch: [[PLAYING, 2], [RECORDING, 2], [GLOBALS + 2 * 18, 2], [GLOBALS + 2 * 9, 2]],
  steps: [seqPlay(true, ctx), seqPlay(false, ctx), nrpn(0, 172, 1), nrpn(0, 172, 0), nrpn(0, 99, 5), nrpn(0, 1045, 1), nrpn(0, 1045, 0)],
});
midiCases.push({ name: 'poly chain slave', globals: { ...MIDI_GLOBALS, 9: 3 }, watch: [[GLOBALS + 2 * 18, 2], [GLOBALS + 2 * 9, 2]], steps: [nrpn(0, 1045, 1)] });

// SysEx: an edit buffer dump, an older one, and the requests
const dump = randomProgram(6, false);
setName(dump, 'Emu Dump');
const old = randomProgram(2, true);
const oldFrame = [0xf0, 1, 0x2d, 0x03, ...packMS(old), 0xf7];
midiCases.push({
  name: 'sysex', globals: MIDI_GLOBALS, program: Array.from(start), read: [[GLOBALS, 25, 'h']],
  steps: [[editFrame(dump)], [requestEdit()], [oldFrame], [requestGlobals()], [requestProgram(3, 7)]], diff: [EDIT, PARAM_COUNT],
});

const res = runOs('midi', midiCases);
const byName = new Map(res.map((r) => [r.name, r]));
for (const r of res) if (r.error) { bad++; console.log(`midi ${r.name}: stopped: ${r.error}`); }
function checkDiffs(what, r, want) {
  let wrong = 0;
  want.forEach(([key, before, after], i) => {
    const exp = [];
    for (let b = 0; b < before.length; b++) if (before[b] !== after[b]) exp.push([b, before[b], after[b]]);
    const got = (r.diffs[i] || []).map(([b, x, y]) => [b, x & 0xff, y & 0xff]);
    if (JSON.stringify(got) !== JSON.stringify(exp)) { wrong++; if (wrong <= 5) console.log(`${what} ${key}: OS ${JSON.stringify(got)}, editor ${JSON.stringify(exp)}`); }
  });
  console.log(`${what}: ${want.length - wrong}/${want.length} change only what the editor changes`);
  return wrong;
}
const pr = byName.get('program NRPNs');
bad += checkDiffs('program NRPNs', pr, progWant);
// each NRPN reaches the voice processor as (parameter << 16) | value, its final value last
let fwd = 0;
progWant.forEach(([key, before, after], i) => {
  for (let b = 0; b < PARAM_COUNT; b++) if (before[b] !== after[b] && !pr.voice[i].includes((b << 16) | after[b])) fwd++;
});
if (fwd) { bad++; console.log(`program NRPNs: ${fwd} changes not forwarded to the voice processor`); }
bad += checkDiffs('global NRPNs', byName.get('global NRPNs'), gWant);

const c = byName.get('controls');
const watchWant = [[1, 0, 0, 0], [0, 0, 0, 0], [0, 1, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 1, 0], [0, 0, 0, 0]];
const cOk = JSON.stringify(c.watch) === JSON.stringify(watchWant) && JSON.stringify(c.diffs[4]) === `[[60,${start[60]},0]]` && c.voice[4].includes(0x041c0000)
  && JSON.stringify(c.diffs[2]) === '[[94,0,1]]' && JSON.stringify(c.diffs[3]) === '[[94,1,0]]';
console.log(`controls (NRPN 1088 play / stop, 172 record, 99 cleared and passed on as 0x041C0000, 1045 poly chain slave): ${cOk ? 'as expected' : `OS ${JSON.stringify(c.watch)} ${JSON.stringify(c.diffs)}`}`);
if (!cOk) bad++;
const ps = byName.get('poly chain slave');
const psOk = JSON.stringify(ps.watch) === '[[1,2]]';
console.log(`poly chain slave (NRPN 1045 = 1 with MIDI Out on Poly Chain: Out turns to Both): ${psOk ? 'as expected' : JSON.stringify(ps.watch)}`);
if (!psOk) bad++;

const sx = byName.get('sysex');
const sxErr = [];
const after = (i) => { const d = Uint8Array.from(start); for (let s = 0; s <= i; s++) for (const [b, , y] of sx.diffs[s]) d[b] = y; return d; };
const e0 = after(0);
for (let p = 0; p < PARAM_COUNT; p++) if (e0[p] !== dump[p]) sxErr.push(`edit buffer dump: ${p} OS ${e0[p]}, sent ${dump[p]}`);
const reply = sx.sent[1];
if (!isEdit(reply) || JSON.stringify(reply) !== JSON.stringify(editFrame(e0))) sxErr.push('the edit buffer request is not answered with the editor\'s edit buffer message');
const e2 = after(2), clamped = clampProgram(Uint8Array.from(old));
for (let p = 0; p < PARAM_COUNT; p++) if (e2[p] !== clamped[p]) sxErr.push(`older edit buffer: ${p} OS ${e2[p]}, clamped ${clamped[p]}`);
const gr = sx.sent[3];
if (!isGlobals(gr) || JSON.stringify(Array.from(decodeGlobals(gr))) !== JSON.stringify(sx.read[0].map((x) => x & 0xff))) sxErr.push(`globals reply ${JSON.stringify(gr)}`);
const pg = sx.sent[4];
if (!isProgram(pg) || pg[4] !== 3 || pg[5] !== 7) sxErr.push('the program request is not answered as a program message for bank 3, program 7');
console.log(`sysex (edit buffer dump as sent, an older one clamped only, edit buffer / globals / program requests answered in the editor's framing): ${sxErr.length ? sxErr.slice(0, 6).join('; ') : 'as expected'}`);
if (sxErr.length) bad++;

console.log(bad ? `${bad} differ` : 'all as the OS');
process.exitCode = bad ? 1 : 0;
