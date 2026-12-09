// Builds js/devices/defs/seq-prophet5rev4-data.js from the Prophet-5 / Prophet-10 Rev4's own Main OS 2.1.0
// (prophet5_main_2.1.0.syx: one SysEx message, plain 7-bit packing, an Analog Devices loader stream for an ADSP-SC57x;
// the ARM Cortex-A5 application is its first executable, Thumb-2 code at 0x2002E000 in the L2 SRAM:
// tools/sequential/p5r4_ldr.py, p5r4_image.mjs, docs/devices/seq-prophet5rev4.md):
//  - the 99 program parameters (a program is the edit buffer's 16-bit words at 0x2007B9C4, layer B's 0xC6 further, one
//    byte each in the flash and in dumps; the dump's bytes 99-127 are zeros the OS writes and never reads), each one's
//    maximum and default (the range table 0x2004C478: {u16 max, u16 default, two empty strings} per parameter), its
//    NRPN (= the parameter, layer B 99 further: 0x2002F148 divides by 99) and CC (the CC -> parameter table 0x2004C91C,
//    99 = none);
//  - the globals: their maxima and defaults (0x2004C310, 12 bytes each, 29), NRPNs (the NRPN -> global table 0x2004E262
//    for 4096-4111), the Globals rows (0x2004E4F4: 3 rows x 8 buttons);
//  - every text the Prophet-5 shows on its three 7-segment digits for a value: its display routines run by
//    tools/sequential/p5r4_emu.py (show): the note of the oscillator frequencies (0x2002F18C / 0x2002F196 ->
//    0x20038240), the unison voices (0x2003809A), key priority (0x200383A4, texts 0x2004E31F), stack / split mode
//    (0x200380BA), the numbers (0x20037FF6: pitch wheel range + 1, velocity / aftertouch amounts, CV calibration - 99,
//    every pot in the show-values mode), the split point's note (0x20038240) and every global value (0x20037F90 with
//    the texts 0x2004E290, 3 characters a value).
// Labels: the Prophet-5 User's Guide 1.3's panel names (the panel prints them; the OS shows only numbers and the
// texts above), the MIDI Implementation 1.4's names where the guide has none, and the OS 2.0 / 2.1.0 addenda for the
// parameters they added (stack / split, layer volumes, Q compensation, velocity / aftertouch amounts, high-note
// priority). What the ARM OS does with each parameter is in docs/devices/seq-prophet5rev4.md.
//
//   node tools/sequential/p5r4_extract.mjs [prophet5_main_2.1.0.syx]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadApp, readers, range as rangeOf, PARAM_COUNT } from './p5r4_image.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYX = process.argv[2] || path.join(ROOT, 're/sequential/prophet5rev4/fw/main.syx');
const mem = loadApp(fs.readFileSync(SYX));
const { b: b8, w16, w32 } = readers(mem);
const range = rangeOf(mem);
const CCS = 0x2004c91c, GLOBAL_RECS = 0x2004c310, GLOBAL_TEXTS = 0x2004e290, PAGES = 0x2004e4f4, GLOBAL_NRPN = 0x2004e262;
const GLOBAL_COUNT = 29;
if (range(0).max !== 127 || range(0).def !== 48 || range(92).def !== 4 || range(53).max !== 11 || w16(GLOBAL_RECS + 12 * 15) !== 1023) throw new Error('the OS tables moved');
const CC = new Map();
for (let c = 0; c < 127; c++) { const p = w16(CCS + 2 * c); if (p !== 99) { if (CC.has(p)) throw new Error(`parameter ${p} has two CCs`); CC.set(p, c); } }

// ------------------------------------------------------------------ the OS's texts (its display routines, in the emulator)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p5r4-'));
const emu = (mode, items) => {
  fs.writeFileSync(path.join(tmp, 'i.json'), JSON.stringify(items));
  execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/p5r4_emu.py'), SYX, mode, path.join(tmp, 'i.json'), path.join(tmp, 'o.json')], { maxBuffer: 1 << 26 });
  return JSON.parse(fs.readFileSync(path.join(tmp, 'o.json'), 'utf8'));
};
const AO = 0x20057390;
const NOTE = 0x20038240, OSC_A_NOTE = 0x2002f18c, OSC_B_NOTE = 0x2002f196, VOICES = 0x2003809a, PRIORITY = 0x200383a4, MODE = 0x200380ba, NUMBER = 0x20037ff6, GLOBAL_SHOW = 0x20037f90;
const jobs = [];
const job = (name, items) => jobs.push([name, items]);
const v128 = Array.from({ length: 128 }, (_, v) => v);
job('oscA', v128.map((v) => ({ chain: [[OSC_A_NOTE, v], [NOTE, 'ret']] })));
for (const [k, kb, lo] of [['oscB', 1, 0], ['oscBLo', 1, 1], ['oscBFree', 0, 0], ['oscBFreeLo', 0, 1]]) job(k, v128.map((v) => ({ chain: [[OSC_B_NOTE, kb, lo, v], [NOTE, 'ret']] })));
job('voices', Array.from({ length: 12 }, (_, v) => ({ call: [VOICES, v] })));
job('priority', Array.from({ length: 6 }, (_, v) => ({ call: [PRIORITY, v] })));
job('mode', Array.from({ length: 4 }, (_, v) => ({ call: [MODE, v] })));
job('number', Array.from({ length: 128 }, (_, v) => ({ call: [NUMBER, v] })));
job('pwRange', Array.from({ length: 12 }, (_, v) => ({ call: [NUMBER, v + 1] })));
job('note', v128.map((v) => ({ call: [NOTE, v] })));
job('cv', Array.from({ length: 199 }, (_, v) => ({ call: [NUMBER, v - 99] })));
// the global texts: the Globals display 0x20037F90 for each row / button and value
const page = Array.from({ length: 24 }, (_, i) => b8(PAGES + i));
for (let i = 0; i < 24; i++) {
  const g = page[i];
  if (g >= GLOBAL_COUNT) continue;
  const max = w16(GLOBAL_RECS + 12 * g);
  job(`g${g}`, Array.from({ length: max + 1 }, (_, v) => ({ call: [GLOBAL_SHOW, AO], poke: [[AO + 0xa8, (i >> 3) + 1, 4], [AO + 0xac, i & 7, 2]], globals: { [g]: v } })));
}
const all = emu('show', jobs.flatMap(([, items]) => items));
fs.rmSync(tmp, { recursive: true, force: true });
const SHOWN = new Map();
{ let i = 0; for (const [name, items] of jobs) { SHOWN.set(name, all.slice(i, i + items.length)); i += items.length; } }
for (const [name, t] of SHOWN) if (t.some((x) => x.startsWith('!') || x.includes('?'))) throw new Error(`display ${name}: ${t.find((x) => x.startsWith('!') || x.includes('?'))}`);
// a shown number as a number ("001" -> "1", "-12" -> "-12")
const num = (t) => String(Number(t.trim()));

// ------------------------------------------------------------------ lists
const LISTS = [];
const listIndex = new Map();
const L = (texts) => { const k = JSON.stringify(texts); if (!listIndex.has(k)) { listIndex.set(k, LISTS.length); LISTS.push(texts); } return ['L', listIndex.get(k)]; };
const OFF_ON = L(['Off', 'On']);
// the LED texts with their meaning: [meaning, LED text as the OS shows it (trimmed)]
const named = (pairs, shown, what) => pairs.map(([meaning, led], v) => {
  const t = shown[v].trim();
  if (led !== t) throw new Error(`${what} ${v}: the OS shows "${t}", expected "${led}"`);
  return meaning.toLowerCase() === led.toLowerCase() ? meaning : `${meaning} (${led})`;
});
const voices = SHOWN.get('voices').map((t, v) => (v < 10 ? num(t) : t.trim()));
if (voices[10] !== 'CHO' || voices[11] !== 'PU2') throw new Error('unison voices moved');
voices[10] = 'Chord (CHO)';
voices[11] = 'Poly Unison (PU2)';
const priority = named([['Low', 'LO'], ['Last', 'LAS'], ['Low Retrigger', 'LOr'], ['Last Retrigger', 'LAr'], ['High', 'Hi'], ['High Retrigger', 'Hir']], SHOWN.get('priority'), 'key priority');
const mode = named([['Normal', 'nOr'], ['Normal', 'nOr'], ['Stack', 'StC'], ['Split', 'SPL']], SHOWN.get('mode'), 'stack / split mode');
const noteT = (t) => t; // the note as the display shows it: letter, b (flat) or _ (natural), octave
const oscA = SHOWN.get('oscA').map(noteT);
const note = SHOWN.get('note').map(noteT);
if (oscA[48] !== 'C_2' || oscA[127] !== 'C_4' || note[60] !== 'C_5') throw new Error(`note texts moved: ${oscA[48]} ${oscA[127]} ${note[60]}`);
const pwRange = SHOWN.get('pwRange').map(num);
const number = SHOWN.get('number').map(num);
if (number.some((t, v) => t !== String(v))) throw new Error('numbers');

// ------------------------------------------------------------------ the program
// [group, label, kind, ...]: kinds 'n' (the number), 'L' i (LISTS), 'c' (a chord memory note), 'a' (the note list of
// Oscillator A's frequency), 'b' (Oscillator B's: its four lists by Keyboard / Lo Freq), 'q' (Q compensation: the
// program button lit is value / 16 + 1), 'v' (a layer B group), 'w' (a layer B program in its group)
const P = {
  0: ['Oscillator A', 'Frequency', 'a'], 3: ['Oscillator A', 'Sawtooth', ...OFF_ON], 4: ['Oscillator A', 'Square', ...OFF_ON],
  8: ['Oscillator A', 'Pulse Width', 'n'], 10: ['Oscillator A', 'Sync', ...OFF_ON],
  1: ['Oscillator B', 'Frequency', 'b'], 2: ['Oscillator B', 'Fine', 'n'], 5: ['Oscillator B', 'Sawtooth', ...OFF_ON],
  6: ['Oscillator B', 'Triangle', ...OFF_ON], 7: ['Oscillator B', 'Square', ...OFF_ON], 9: ['Oscillator B', 'Pulse Width', 'n'],
  11: ['Oscillator B', 'Lo Freq', ...OFF_ON], 12: ['Oscillator B', 'Keyboard', ...OFF_ON],
  13: ['Glide', 'Glide Rate', 'n'],
  14: ['Mixer', 'Osc A', 'n'], 15: ['Mixer', 'Osc B', 'n'], 16: ['Mixer', 'Noise', 'n'],
  17: ['Filter', 'Cutoff', 'n'], 18: ['Filter', 'Resonance', 'n'], 19: ['Filter', 'Keyboard', ...L(['Off', 'Half', 'Full'])],
  20: ['Filter', 'Rev', ...L(['Rev 1/2', 'Rev 3'])], 40: ['Filter', 'Envelope Amount', 'n'], 85: ['Filter', 'Q Compensation', 'q'],
  21: ['LFO', 'Frequency', 'n'], 22: ['LFO', 'Initial Amount', 'n'], 23: ['LFO', 'Sawtooth', ...OFF_ON], 24: ['LFO', 'Triangle', ...OFF_ON],
  25: ['LFO', 'Square', ...OFF_ON],
  26: ['Wheel-Mod', 'Source Mix', 'n'], 27: ['Wheel-Mod', 'Freq A', ...OFF_ON], 28: ['Wheel-Mod', 'Freq B', ...OFF_ON],
  29: ['Wheel-Mod', 'PW A', ...OFF_ON], 30: ['Wheel-Mod', 'PW B', ...OFF_ON], 31: ['Wheel-Mod', 'Filter', ...OFF_ON],
  32: ['Poly Mod', 'Filter Env', 'n'], 33: ['Poly Mod', 'Osc B', 'n'], 34: ['Poly Mod', 'Freq A', ...OFF_ON], 35: ['Poly Mod', 'PW A', ...OFF_ON],
  36: ['Poly Mod', 'Filter', ...OFF_ON],
  37: ['Vintage', 'Vintage', 'n'],
  38: ['Aftertouch', 'Filter', ...OFF_ON], 39: ['Aftertouch', 'LFO', ...OFF_ON], 98: ['Aftertouch', 'Amount', 'n'],
  41: ['Velocity', 'Filter', ...OFF_ON], 42: ['Velocity', 'Amp', ...OFF_ON], 97: ['Velocity', 'Amount', 'n'],
  43: ['Filter Envelope', 'Attack', 'n'], 45: ['Filter Envelope', 'Decay', 'n'], 47: ['Filter Envelope', 'Sustain', 'n'], 49: ['Filter Envelope', 'Release', 'n'],
  44: ['Amplifier Envelope', 'Attack', 'n'], 46: ['Amplifier Envelope', 'Decay', 'n'], 48: ['Amplifier Envelope', 'Sustain', 'n'], 50: ['Amplifier Envelope', 'Release', 'n'],
  51: ['Envelopes', 'Release', ...OFF_ON],
  52: ['Unison', 'Unison', ...OFF_ON], 53: ['Unison', 'Voices', ...L(voices)], 54: ['Unison', 'Detune', ...L(Array.from({ length: 8 }, (_, v) => String(v + 1)))],
  87: ['Keyboard', 'Key Priority', ...L(priority)], 86: ['Keyboard', 'Pitch Wheel Range', ...L(pwRange)],
  89: ['Stack / Split', 'Mode', ...L(mode)], 90: ['Stack / Split', 'Layer B Group', 'v'], 91: ['Stack / Split', 'Layer B Program', 'w'],
  95: ['Stack / Split', 'Split Point', ...L(note)], 88: ['Stack / Split', 'Layer A Volume', 'n'], 96: ['Stack / Split', 'Layer B Volume', 'n'],
  92: ['Program', 'Format Version', 'n'],
};
for (let i = 0; i < 10; i++) P[55 + i] = ['Chord Memory', `Note ${i + 1}`, 'c'];
const NAME_AT = 65, NAME_LENGTH = 20;
// stored and forwarded to the SHARC+ voice code like every parameter, but never shown or read by the Main OS (94 only
// reset by the format upgrade) and only stored by the voice code (its handler's table sends them to its exit; no
// instruction reads them: tools/sequential/p5r4_sharc.mjs params; docs/devices/seq-prophet5rev4.md)
const KEPT_NOTE = {
  93: ['Byte 93', 'Not used by the Prophet-5 (OS 2.1.0): only stored with the program.'],
  94: ['Byte 94', 'Not used by the Prophet-5 (OS 2.1.0): only stored with the program (set to 0 when it loads an older program).'],
};
const rows = [], kept = [];
for (let p = 0; p < PARAM_COUNT; p++) {
  if (p >= NAME_AT && p < NAME_AT + NAME_LENGTH) continue;
  const r = range(p);
  if (P[p]) {
    const [group, label, kind, ...rest] = P[p];
    if (kind === 'L' && LISTS[rest[0]].length !== r.max + 1 && p !== 54) throw new Error(`parameter ${p} (${label}): ${LISTS[rest[0]].length} texts for 0..${r.max}`);
    if ((kind === 'a' || kind === 'b' || kind === 'n' || kind === 'q') && r.max !== 127 && p !== 92) throw new Error(`parameter ${p} (${label}): max ${r.max}`);
    rows.push([p, p, label, group, r.def, r.max, kind, ...rest, CC.has(p) ? CC.get(p) : null]);
  } else if (KEPT_NOTE[p]) {
    kept.push([p, p, r.max, r.def, ...KEPT_NOTE[p], CC.has(p) ? CC.get(p) : null]);
  } else throw new Error(`parameter ${p} has no place`);
}
// detune: 0-7 (the program button lit); the range table's maximum is 7
if (range(54).max !== 7) throw new Error('detune moved');
for (let i = 0; i < NAME_LENGTH; i++) if (range(NAME_AT + i).max !== 127 || CC.has(NAME_AT + i)) throw new Error('the name moved');
const NAME_DEFAULT = String.fromCharCode(...Array.from({ length: NAME_LENGTH }, (_, i) => range(NAME_AT + i).def).filter((c) => c)).trimEnd();
if (NAME_DEFAULT !== 'Basic Program') throw new Error(`name default ${NAME_DEFAULT}`);
const NAME_DEFAULT_BYTES = Array.from({ length: NAME_LENGTH }, (_, i) => range(NAME_AT + i).def);

// ------------------------------------------------------------------ globals
// [group, label, meanings for the LED texts or null (numbers)]; rows 1-3 of the Globals buttons (0x2004E4F4)
const G = {
  0: ['Tuning', 'Transpose', null], 1: ['MIDI', 'MIDI Channel', null], 2: ['MIDI', 'Param Xmit', [['Off', 'OFF'], ['CC', 'CC'], ['NRPN', 'nrn']]],
  3: ['MIDI', 'Param Rcv', [['Off', 'OFF'], ['CC', 'CC'], ['NRPN', 'nrn']]], 4: ['MIDI', 'MIDI Control', [['Off', 'OFF'], ['On', 'On']]],
  5: ['MIDI', 'MIDI SysEx', [['MIDI', 'Mdi'], ['USB', 'USb']]], 6: ['MIDI', 'MIDI Out', [['Off', 'OFF'], ['MIDI', 'Mdi'], ['USB', 'USb'], ['All', 'ALL']]],
  7: ['Keyboard', 'Local Control', [['Off', 'OFF'], ['Some', 'SOM'], ['All', 'ALL']]],
  8: ['Keyboard', 'Pot Mode', [['Relative', 'rEL'], ['Passthru', 'PAS'], ['Jump', 'JUP']]], 9: ['Pedals', 'Release/Sustain', [['Release', 'rEL'], ['Hold', 'HLd']]],
  10: ['Pedals', 'Pedal Mode', [['Normal', 'nML'], ['Reversed', 'rEV']]], 11: ['Tuning', 'Alt Tuning', null], 12: ['Keyboard', 'Vel Response', null],
  13: ['Keyboard', 'AT Response', null], 14: ['MIDI', 'Pgm Dump', [['Program', 'PrO'], ['Bank', 'bAn'], ['Group', 'GrP'], ['User Banks', 'USr'], ['All', 'ALL']]],
  24: ['Voices', 'Q Compensation', [['Vintage', 'Vin'], ['Per Program', 'PrG']]], 27: ['Voices', 'Voice Limit', [['All', 'ALL'], ['5 Voices', '5VC']]],
  28: ['Voices', 'Voice Allocation', [['Prophet-5', 'P5'], ['Round Robin', 'rr']]],
};
// not on the Globals rows: calibration values (wheel calibration 0x2003869C / 0x20038708, the CV calibration state
// 0x20039262); 22 / 23 / 25 / 26 shown there as value - 99, 15-21 never shown
const CAL = {
  15: 'Pitch Wheel Max', 16: 'Pitch Wheel Center', 17: 'Pitch Wheel Min', 18: 'Mod Wheel Max', 19: 'Mod Wheel Min',
  20: 'CV In Low Reading', 21: 'CV In High Reading', 22: 'CV Out Low Point', 23: 'CV Out High Point', 25: 'CV In Low Point', 26: 'CV In High Point',
};
const NRPN_OF = new Map();
for (let n = 0; n < 16; n++) NRPN_OF.set(b8(GLOBAL_NRPN + 2 * n) | (b8(GLOBAL_NRPN + 2 * n + 1) << 8), 4096 + n);
const globals = [];
const cv = SHOWN.get('cv').map(num);
for (let g = 0; g < GLOBAL_COUNT; g++) {
  const max = w16(GLOBAL_RECS + 12 * g), def = w16(GLOBAL_RECS + 12 * g + 2);
  const nrpn = NRPN_OF.has(g) ? NRPN_OF.get(g) : null;
  const row = page.indexOf(g);
  if (G[g]) {
    const [group, label, meanings] = G[g];
    const shown = SHOWN.get(`g${g}`);
    if (!shown || row < 0) throw new Error(`global ${g} is not on the Globals rows`);
    const texts = meanings ? named(meanings, shown, `global ${g}`) : shown.map((t) => {
      const s = t.trim();
      return /^-?\d+$/.test(s) ? num(s) : s === 'ALL' ? 'All' : s === 'nML' ? 'Normal (nML)' : s;
    });
    if (texts.length !== max + 1) throw new Error(`global ${g}: ${texts.length} texts`);
    globals.push([g, nrpn, label, group, def, max, texts, `${(row >> 3) + 1}.${(row & 7) + 1}`]);
  } else if (CAL[g]) {
    if (row >= 0 || nrpn != null) throw new Error(`calibration ${g} on the Globals rows or with an NRPN`);
    globals.push([g, null, CAL[g], 'Calibration', def, max, max === 198 ? cv : null, null]);
  } else throw new Error(`global ${g} has no place`);
}

const out = `// Generated by tools/sequential/p5r4_extract.mjs from the Prophet-5 / Prophet-10 Rev4 Main OS 2.1.0, the User's Guide
// 1.3, the MIDI Implementation 1.4 and the OS 2.0 / 2.1.0 addenda: do not edit by hand. PROGRAM rows: [parameter (= the
// dump's byte), NRPN (layer B's: + 99), label, group, default, max, kind, ..., CC or null] with kind 'n' (the number
// 0..max, as the OS shows a pot's value), 'L' i (an index into LISTS: the Prophet-5's own LED texts with their meaning,
// or the guide's names where the panel shows the value by LEDs), 'a' (Oscillator A's frequency: NOTES.a, the note the
// OS shows), 'b' (Oscillator B's: NOTES.b / bLo / bFree / bFreeLo by its Keyboard and Lo Freq switches), 'c' (a chord
// memory note: semitones above the chord's lowest, 127 = none), 'q' (Q compensation: the program button that lights
// is value / 16 + 1), 'v' (a layer B group 0-9), 'w' (a layer B program: bank * 8 + program). KEPT rows: [parameter,
// NRPN, max, default, label, what the OS does with it, CC]. GLOBALS rows: [global, NRPN or null, label, group,
// default, max, texts for 0..max as the OS shows them (null: never shown), Globals row.button or null].
export const LISTS = ${JSON.stringify(LISTS)};
export const NOTES = ${JSON.stringify({ a: oscA, b: SHOWN.get('oscB'), bLo: SHOWN.get('oscBLo'), bFree: SHOWN.get('oscBFree'), bFreeLo: SHOWN.get('oscBFreeLo'), note })};
export const PROGRAM = [
${rows.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
export const KEPT = ${JSON.stringify(kept)};
export const NAME_DEFAULT = ${JSON.stringify(NAME_DEFAULT)};
/** The name's defaults as the range table has them ("Basic Program" then zeros). */
export const NAME_DEFAULT_BYTES = ${JSON.stringify(NAME_DEFAULT_BYTES)};
export const GLOBALS = [
${globals.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
`;
fs.writeFileSync(path.join(ROOT, 'js/devices/defs/seq-prophet5rev4-data.js'), out.replace(/\r?\n/g, '\r\n'));
console.log(rows.length, 'parameters,', LISTS.length, 'lists,', kept.length, 'kept,', globals.length, 'globals; name default', JSON.stringify(NAME_DEFAULT));
