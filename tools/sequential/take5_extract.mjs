// Builds js/devices/defs/seq-take5-data.js from the Sequential Take 5's own Main OS 2.1.0.2 (Take5_Main_v2.1.0.2.syx: one
// SysEx message, plain 7-bit packing, an Analog Devices loader stream for an ADSP-SC57x; the ARM Cortex-A5 application is
// its second executable, Thumb-2 code at 0x89402000: tools/sequential/take5_ldr.py, docs/devices/seq-take5.md):
//  - the 954 program parameters (a program is the edit buffer's 16-bit words at 0x8961270C, one byte each in the flash and
//    in dumps; the 16-bit values split into a low byte and a high byte: Osc 1 / 2 pitch 2 + 4 << 8, 3 + 5 << 8, cutoff
//    27 + 28 << 8, mod amounts 125-140 + 141-156 << 8 (0x8940E624 / 0x8940E4EC)), each one's maximum, default and the
//    OS's names (the range table 0x89430A60: {u16 max, u16 default, char *name, char *short name} per parameter);
//  - the NRPN -> parameter table 0x89430364 (894 entries, 193 = none), the CC -> parameter table 0x89430264, the Program
//    menu 0x8942FC50 and the globals' records 0x8942ABD8 (27: max, default, name; NRPN 4096 + global, 0x8940ED24);
//  - every text the Take 5 shows for a value: the value display routine 0x89412FE4 and the global display 0x8940F654 run
//    by tools/sequential/take5_emu.py; the Scale names from the published alternative tunings (the OS shows the name of
//    the tuning it has loaded).
// Labels: the OS's names where it shows one, otherwise the Take 5 User's Guide 2.3 (its panel and NRPN table; the guide's
// NRPN numbers are checked against the OS's table below).
// The parameters under 193 that the ARM OS only passes on (to the two SHARC+ cores, 0x8941BB4C -> 0x8940A4E4) are named
// from what the cores' own programs do with them (tools/sequential/take5_sharc.mjs, sharc_dis.mjs, sharc_emu.mjs): 55 is
// the reverb slot's effect type (core 2: 0 its Off engine, 1 the reverb); the others are read by neither core.
//
//   node tools/sequential/take5_extract.mjs [Take5_Main_v2.1.0.2.syx]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYX = process.argv[2] || path.join(ROOT, 're/sequential/take5/fw/Take 5 Main OS 2.1.0.2 and Panel OS 1.1.2/Take5_Main_v2.1.0.2.syx');
const TUNINGS = path.join(ROOT, 're/sequential/take5/sounds/Alternate_Tunings_1-64.syx_/Alternate_Tunings_1-64.syx');

import { loadApp } from './take5_image.mjs';

const mem = loadApp(fs.readFileSync(SYX));
const B = 0x89400000;
const w16 = (a) => mem.readUInt16LE(a - B), w32 = (a) => mem.readUInt32LE(a - B);
const cstr = (a) => { if (a < B || a >= B + mem.length) return null; let s = ''; for (let i = a - B; mem[i]; i++) s += String.fromCharCode(mem[i]); return s; };
const COUNT = 954, NONE = 193;
const RANGES = 0x89430a60, NRPNS = 0x89430364, CCS = 0x89430264, MENU = 0x8942fc50, GLOBAL_RECS = 0x8942abd8;
const range = (p) => ({ max: w16(RANGES + 12 * p), def: w16(RANGES + 12 * p + 2), name: cstr(w32(RANGES + 12 * p + 4)), short: cstr(w32(RANGES + 12 * p + 8)) });
const NRPN = new Map();
for (let n = 0; n < 894; n++) { const p = w16(NRPNS + 2 * n); if (p !== NONE && !NRPN.has(p)) NRPN.set(p, n); }
const CC = new Map();
for (let c = 0; c < 128; c++) { const p = w16(CCS + 2 * c); if (p !== NONE) CC.set(p, c); }
const MENU_PARAMS = Array.from({ length: 26 }, (_, i) => w16(MENU + 2 * i));
if (cstr(w32(RANGES + 12 * 2 + 4)) !== 'Osc 1 Fine Freq' || range(194).max !== 0 || range(195).def !== 66 || MENU_PARAMS[25] !== 52) throw new Error('the OS tables moved');

// ------------------------------------------------------------------ the OS's value texts (its display routine, in the emulator)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 't5-'));
const emu = (mode, items) => {
  fs.writeFileSync(path.join(tmp, 'i.json'), JSON.stringify(items));
  execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/take5_emu.py'), SYX, mode, path.join(tmp, 'i.json'), path.join(tmp, 'o.json')], { maxBuffer: 1 << 26 });
  return JSON.parse(fs.readFileSync(path.join(tmp, 'o.json'), 'utf8'));
};
const SHOWN_AT = [...Array.from({ length: 183 }, (_, p) => p), 215, 216, 217, 218, 219, 220, 221, 222, 223, 229, 231];
const shownList = emu('texts', SHOWN_AT.map((p) => ({ param: p, max: range(p).max })));
const SHOWN = new Map(SHOWN_AT.map((p, i) => [p, shownList[i].map((t) => t.trim())]));
const GLOBAL_COUNT = 27;
const grec = (g) => ({ max: w16(GLOBAL_RECS + 12 * g), def: w16(GLOBAL_RECS + 12 * g + 2), name: cstr(w32(GLOBAL_RECS + 12 * g + 4)) });
const gcase = emu('midi', [{ name: 'globals', steps: [], gtexts: Array.from({ length: GLOBAL_COUNT }, (_, g) => Array.from({ length: grec(g).max + 1 }, (__, v) => [g, v])).flat() }])[0];
fs.rmSync(tmp, { recursive: true, force: true });
if (gcase.error) throw new Error(gcase.error);
const GSHOWN = new Map();
{ let i = 0; for (let g = 0; g < GLOBAL_COUNT; g++) { GSHOWN.set(g, gcase.gtexts.slice(i, i + grec(g).max + 1).map((t) => t.trim())); i += grec(g).max + 1; } }

// the published alternative tunings 1-64 (MIDI Tuning Standard bulk dumps): their names, as the Scale texts show them
const tuningNames = (() => {
  const d = fs.readFileSync(TUNINGS), names = [];
  for (let i = 0; i < d.length;) { const j = d.indexOf(0xf7, i); names[d[i + 5]] = String.fromCharCode(...d.subarray(i + 6, i + 22)).replace(/\0/g, ' ').trimEnd(); i = j + 1; }
  return names;
})();
if (tuningNames.length !== 65 || tuningNames[64] !== 'Young-T WellTmp') throw new Error('the tunings file moved');
const EQUAL = 'Equal Temperment'; // the OS's own spelling (tuning 0, built in)
const SCALE_PROGRAM = ['Use Global', `1. ${EQUAL}`, ...Array.from({ length: 64 }, (_, i) => `${i + 2}. ${tuningNames[i + 1]}`)];
const SCALE_GLOBAL = [`1. ${EQUAL}`, ...Array.from({ length: 64 }, (_, i) => `${i + 2}. ${tuningNames[i + 1]}`)];

// ------------------------------------------------------------------ lists
const LISTS = [];
const listIndex = new Map();
const L = (name, texts) => { const k = name; if (!listIndex.has(k)) { listIndex.set(k, LISTS.length); LISTS.push(texts); } return ['L', listIndex.get(k)]; };
const shown = (p) => SHOWN.get(p);
const OFF_ON = () => L('offOn', ['Off', 'On']);
const S = OFF_ON;
const N = ['n'];
// the panel's LED-shown values, named from the guide (the display has no text for them)
const ROUTING = ['Env 1 Filter, Env 2 Amp', 'Env 1 Aux, Env 2 Filter + Amp', 'Env 1 Aux, Env 2 Filter + Gate'];
// the reverb slot's effect type (55, the OS's "FX Type" of effect 2; no NRPN, CC, knob or menu): SHARC core 2 runs its
// Off engine for 0 (the engine class effect 1 runs for its type 0, which the OS shows as "Off") and the reverb for 1
// (the guide's "Reverb (Effect 2)"); it takes no other value (0x1C1EDF)
if (shown(46)[0] !== 'Off') throw new Error('effect type 0 is not Off');
const REVERB_TYPE = [shown(46)[0], 'Reverb'];

// [group, label, kind, guide NRPN] — kind: 'n' number, ['o', k] shown as value - k, ['p', high] a pitch 0-1400 (the low byte;
// `high` the parameter of its high byte), ['w', high] the cutoff 0-1023, ['m', high] a mod amount, ['b'] a bar (no text),
// ['c'] a chord note, ['L', list]
const P = {
  0: ['Osc 1', 'Octave', L('octave', shown(0)), 8], 2: ['Osc 1', 'Pitch', ['p', 4], 9], 6: ['Osc 1', 'Shape', ['o', 127], 10],
  8: ['Osc 1', 'Glide', N, 2], 10: ['Osc 1', 'Key Follow', S(), 7], 12: ['Osc 1', 'Sync 2-1', S(), 6],
  1: ['Osc 2', 'Octave', L('octave', shown(1)), 13], 3: ['Osc 2', 'Pitch', ['p', 5], 14], 7: ['Osc 2', 'Shape', ['o', 127], 15],
  9: ['Osc 2', 'Glide', N, 3], 11: ['Osc 2', 'Key Follow', S(), 12], 182: ['Osc 2', 'Filter Bypass', S(), null],
  23: ['Mixer', 'Osc 1', N, 36], 24: ['Mixer', 'Osc 2', N, 37], 25: ['Mixer', 'Osc 1 Sub', N, 38], 26: ['Mixer', 'Noise', N, 39],
  177: ['Mixer', 'FM 2-1', S(), 11],
  19: ['Glide', 'Mode', L('glide', shown(19)), 5], 20: ['Glide', 'Glide', S(), 4],
  27: ['Filter', 'Cutoff', ['w', 28], 29], 29: ['Filter', 'Resonance', N, 31], 30: ['Filter', 'Drive', N, 32], 31: ['Filter', 'Key > LPF Freq', N, 33],
  178: ['Envelope 1', 'Delay', N, 41], 89: ['Envelope 1', 'Attack', N, 42], 92: ['Envelope 1', 'Decay', N, 43], 95: ['Envelope 1', 'Sustain', N, 44],
  98: ['Envelope 1', 'Release', N, 45], 83: ['Envelope 1', 'Amount', ['o', 127], 46], 86: ['Envelope 1', 'Velocity', S(), 47],
  179: ['Envelope 2', 'Delay', N, 48], 90: ['Envelope 2', 'Attack', N, 49], 93: ['Envelope 2', 'Decay', N, 50], 96: ['Envelope 2', 'Sustain', N, 51],
  99: ['Envelope 2', 'Release', N, 52], 84: ['Envelope 2', 'Amount', N, 53], 87: ['Envelope 2', 'Velocity', S(), 54],
  107: ['Envelopes', 'Env Routing', L('routing', ROUTING), 55], 108: ['Envelopes', 'Aux Destination', L('dest', shown(108)), 40],
  181: ['Envelopes', 'Env Repeat', L('repeat', shown(181)), null],
  63: ['LFO 1', 'Frequency', N, 61], 65: ['LFO 1', 'Amount', ['o', 127], 62], 67: ['LFO 1', 'Shape', L('lfoShape', shown(67)), 63],
  69: ['LFO 1', 'Clock Sync', S(), 64], 73: ['LFO 1', 'Sync Freq', L('lfoSync', shown(73)), 65], 75: ['LFO 1', 'Reset', S(), 66],
  71: ['LFO 1', 'Destination', L('dest', shown(71)), null], 77: ['LFO 1', 'Slew', N, null],
  64: ['LFO 2', 'Frequency', N, 68], 66: ['LFO 2', 'Amount', ['o', 127], 69], 68: ['LFO 2', 'Shape', L('lfoShape', shown(68)), 70],
  70: ['LFO 2', 'Clock Sync', S(), 71], 74: ['LFO 2', 'Sync Freq', L('lfoSync', shown(74)), 72], 76: ['LFO 2', 'Reset', S(), 73],
  72: ['LFO 2', 'Destination', L('dest', shown(72)), null], 78: ['LFO 2', 'Slew', N, null],
  45: ['Effects', 'FX On', S(), 16], 46: ['Effects', 'FX Type', L('fx', shown(46)), 17], 48: ['Effects', 'Time', N, null],
  47: ['Effects', 'Depth/Mix', N, null], 49: ['Effects', 'Fback/Misc', N, 20], 50: ['Effects', 'Clock Sync', S(), 21],
  51: ['Effects', 'Sync Freq', L('fxSync', shown(51)), 22],
  54: ['Reverb', 'Reverb On', S(), 23], 55: ['Reverb', 'Reverb Type', L('reverbType', REVERB_TYPE), null], 56: ['Reverb', 'Mix', ['b'], 24], 57: ['Reverb', 'Size', ['b'], 25], 58: ['Reverb', 'PreDelay', ['b'], 26],
  59: ['Reverb', 'Decay', ['b'], 27], 60: ['Reverb', 'Tone', ['b'], 28],
  35: ['Unison', 'Unison', S(), 56], 36: ['Unison', 'Voices', L('voices', shown(36)), 57], 37: ['Unison', 'Detune', N, 58],
  174: ['Unison', 'Key Mode', L('keyMode', shown(174)), 59], 175: ['Unison', 'Env Retrig', S(), 60],
  38: ['Chord Memory', 'Note 1', ['c'], null], 39: ['Chord Memory', 'Note 2', ['c'], null], 40: ['Chord Memory', 'Note 3', ['c'], null],
  41: ['Chord Memory', 'Note 4', ['c'], null], 42: ['Chord Memory', 'Note 5', ['c'], null],
  34: ['Misc', 'Prog Volume', N, 1], 43: ['Misc', 'Vintage', N, 34], 44: ['Misc', 'Distortion', N, 35],
  52: ['Misc', 'Overdrive Mix', L('odMix', shown(52)), null], 21: ['Misc', 'PitchBend Up', N, 75], 22: ['Misc', 'PitchBend Down', N, 76],
  176: ['Misc', 'Scale', L('scale', SCALE_PROGRAM), null],
  173: ['Clock', 'BPM', N, 0],
  218: ['Arpeggiator', 'Arp On', S(), null], 219: ['Arpeggiator', 'Arp Mode', L('arpMode', shown(219)), null],
  220: ['Arpeggiator', 'Octave Range', L('arpRange', shown(220)), null], 221: ['Arpeggiator', 'Repeats', N, null],
  222: ['Arpeggiator', 'Clock Divide', L('divide', shown(222)), null], 223: ['Arpeggiator', 'Arp Relatch', S(), null],
  228: ['Keyboard', '-1 Oct', S(), null], 230: ['Keyboard', '-2 Oct', S(), null], 229: ['Keyboard', 'Split Key Note', N, null],
};
for (let k = 0; k < 16; k++) {
  P[109 + k] = ['Mod Matrix', `Mod ${k + 1} Source`, L('source', shown(109 + k)), 77 + k];
  P[125 + k] = ['Mod Matrix', `Mod ${k + 1} Amount`, ['m', 141 + k], 93 + k];
  P[157 + k] = ['Mod Matrix', `Mod ${k + 1} Dest`, L('dest', shown(157 + k)), 109 + k];
}
// the guide's NRPN numbers for the arpeggiator and keyboard (163-171) are one higher than the OS's (0x89430364 maps NRPN 162
// to Arp On, 168 to -1 Oct, 169 to the split note, 170 to -2 Oct): the OS's table is used for every parameter
const HIGH = { 4: 2, 5: 3, 28: 27, ...Object.fromEntries(Array.from({ length: 16 }, (_, k) => [141 + k, 125 + k])) };
// bytes the OS keeps that no control, menu or display shows: kept as read, with what the OS does with them. Every
// parameter under 193 also goes to the two SHARC+ cores; their programs (tools/sequential/take5_sharc.mjs) use none of
// these: core 1 (the voices) stores each in its parameter array 0x2C0000 and reads it nowhere (its switch 0x2413BC sends
// it to the default; 85 and 88 to an empty case), core 2 (the effects, handler 0x12CB69) ignores it (53, 61: empty cases)
const NOT_USED = 'nothing in OS 2.1.0.2 uses it: the main processor keeps it and passes it on, the voice processor stores it without ever reading it back and the effects processor ignores it';
const UNUSED = 'set by its NRPN and kept in the flash and in dumps, but the ARM OS reads it nowhere by number and shows it nowhere, and parameters from 193 up are not sent to the SHARC cores (0x8941BB4C): not used by OS 2.1.0.2';
const NOT_SET = 'no name, NRPN, CC, knob or menu entry';
const FX_EMPTY = ' (it sits among the effect settings, where the effects processor has an empty case for it)';
const ENV3 = `part of a third envelope the OS names (Amount, Vel On/Off, Attack, Decay, Sustain, Release, "Env 3 Delay": 85, 88, 91, 94, 97, 100, 180) but no NRPN, CC, knob or menu reaches; the voice processor runs two envelopes and never reads these: not used by OS 2.1.0.2`;
const KEPT_NOTE = {
  ...Object.fromEntries([13, 14, 15, 16, 17, 18, 32, 33, 62, 79, 80, 81, 82, 101, 102, 103, 104, 105, 106]
    .map((p) => [p, [`Unused ${p}`, `${NOT_SET}; ${NOT_USED}. The factory programs hold 0`]])),
  53: ['Unused 53', `${NOT_SET}; ${NOT_USED}${FX_EMPTY}. The factory programs hold 0`],
  61: ['Unused 61', `${NOT_SET}; ${NOT_USED}${FX_EMPTY}. The factory programs hold 0`],
  85: ['Env 3 Amount', ENV3], 88: ['Env 3 Velocity', ENV3], 91: ['Env 3 Attack', ENV3], 94: ['Env 3 Decay', ENV3], 97: ['Env 3 Sustain', ENV3],
  100: ['Env 3 Release', ENV3], 180: ['Env 3 Delay', ENV3],
  ...Object.fromEntries([183, 184, 185, 186].map((p) => [p, [`Unused ${p}`, `${NOT_SET}; ${NOT_USED}. The factory programs hold 0`]])),
  ...Object.fromEntries([187, 188, 189, 190, 191, 192].map((p) => [p, [`Unused ${p}`, `NRPN ${p - 56} sets it and the program keeps it, but ${NOT_USED}. The factory programs hold 0`]])),
  193: ['None', 'the OS\'s "no parameter" entry (193 = 0xC1: where its NRPN and CC tables point for none, and the value display\'s "nothing"); NRPN 137 and 893 reach it, nothing reads it'],
  194: ['Format', 'the program format: the flash load 0x8940E6A8 sets it to 0 and, when the stored value is 0 or 1, sets Overdrive Mix (52) to Take 5; its range is 0-0, so the clamp keeps it 0 and every program stored from the edit buffer has 0 here (NRPN 138 reaches it)'],
  215: ['Unused 215', `${UNUSED} (NRPN 159). The factory programs hold 2-25 (a tag of their own)`],
  216: ['Unused 216', `${UNUSED} (NRPN 160; the display routine would show it with the mod sources, no screen does). The factory programs hold 0, 1, 6 or 11 (over its maximum 1: a load sets 6 and 11 to 0)`],
  217: ['Unused 217', `${UNUSED} (NRPN 161). The factory programs hold 0`],
  224: ['Unused 224', 'no NRPN, CC or menu entry; parameters from 193 up are not sent to the SHARC cores and the ARM OS reads it nowhere: unused. The factory programs hold 0'],
  225: ['Unused 225', 'as 224'], 226: ['Unused 226', 'as 224'], 227: ['Unused 227', 'as 224'],
  232: ['Unused 232', `${UNUSED} (NRPN 172). The factory programs hold 100`],
  953: ['Unused 953', 'the last word the dumps carry: no NRPN, no range (the table ends at 952: the clamp compares it with the next table\'s bytes, 28997), never read. The factory programs hold 0 (one 255)'],
};
const NAME_AT = 195, NAME_LENGTH = 20, SEQ_AT = 231;

const rows = [], kept = [];
for (let p = 0; p < SEQ_AT; p++) {
  if (p >= NAME_AT && p < NAME_AT + NAME_LENGTH) continue;
  const r = range(p);
  if (HIGH[p] != null) {
    if (CC.has(p) || (p >= 141 ? r.max !== 254 : r.max !== 255) || r.def !== 0) throw new Error(`high byte ${p} moved`);
    continue;
  }
  let n = NRPN.has(p) ? NRPN.get(p) : null;
  if (P[p]) {
    const [group, label, kind, manual] = P[p];
    if (manual != null && manual !== n) throw new Error(`parameter ${p} (${label}): the guide's NRPN ${manual}, the OS's ${n}`);
    if (kind[0] === 'L' && LISTS[kind[1]].length !== r.max + 1) throw new Error(`parameter ${p} (${label}): ${LISTS[kind[1]].length} texts for 0..${r.max}`);
    if (kind[0] === 'p' && (r.max !== 1400 || r.def !== 700)) throw new Error(`pitch ${p} moved`);
    if (kind[0] === 'w' && r.max !== 1023) throw new Error('cutoff moved');
    if (kind[0] === 'o') { const t = shown(p); if (t[0] !== String(-kind[1]) || t[kind[1]] !== '0' || t[r.max] !== `+${r.max - kind[1]}`) throw new Error(`parameter ${p}: not shown as value - ${kind[1]}`); }
    if (kind[0] === 'n' && SHOWN.has(p)) { const t = shown(p); if (t.some((x, v) => x !== String(v))) throw new Error(`parameter ${p} (${label}) has texts: ${t.slice(0, 4)}`); }
    if (kind[0] === 'p') { const t = shown(p); if (t[0] !== '-700' || t[700] !== '0' || t[1400] !== '+700') throw new Error(`pitch ${p} texts`); }
    if (kind[0] === 'm') { const t = shown(p); if (t[0] !== '-127' || t[127] !== '0' || t[254] !== '+127') throw new Error(`mod amount ${p} texts`); }
    if (kind[0] === 'b' && shown(p).some((x) => x !== '')) throw new Error(`reverb ${p} has texts`);
    rows.push([p, n, label, group, r.def, r.max, ...kind, CC.has(p) ? CC.get(p) : null, r.name || null]);
  } else if (KEPT_NOTE[p]) {
    if (CC.has(p)) throw new Error(`kept parameter ${p} has a CC`);
    kept.push([p, n, r.max, r.def, ...KEPT_NOTE[p]]);
  } else throw new Error(`parameter ${p} has no place`);
}
// in the sequence's range: 232 (between the length and the rest bits) and 953 (after the last velocity)
for (const p of [232, 953]) kept.push([p, NRPN.has(p) ? NRPN.get(p) : null, range(p).max, range(p).def, ...KEPT_NOTE[p]]);
for (let i = 0; i < NAME_LENGTH; i++) if (NRPN.get(NAME_AT + i) !== NAME_AT + i - 56 || range(NAME_AT + i).max !== 127) throw new Error('the name moved');
const NAME_DEFAULT = String.fromCharCode(...Array.from({ length: NAME_LENGTH }, (_, i) => range(NAME_AT + i).def)).trimEnd();
// the sequence: the length (231), 232 (kept), rest bits 233-272 and tie bits 273-312 (8 bytes a lane, bit s % 8 of byte
// s / 8: 0x8941C404 / 0x8941C470), note lane k at 313 + 128k, its velocities 64 further (0x8941C3BC / 0x8941C3D4)
for (let p = 228; p < COUNT - 1; p++) if (NRPN.get(p) !== p - 60) throw new Error(`step parameter ${p}: NRPN ${NRPN.get(p)}`);
if (range(231).max !== 64 || range(231).def !== 16) throw new Error('the length moved');
const SEQ_DEFAULTS = Array.from({ length: COUNT - 1 - SEQ_AT }, (_, i) => range(SEQ_AT + i).def);
const SEQ_MAX = Array.from({ length: COUNT - 1 - SEQ_AT }, (_, i) => range(SEQ_AT + i).max);

// ------------------------------------------------------------------ globals: the dump's 27, their texts from the OS's global display
const G = {
  0: ['Tuning', 'Master Coarse'], 1: ['Tuning', 'Master Fine'], 2: ['MIDI', 'MIDI Channel'], 3: ['MIDI', 'Clock Mode'],
  4: ['MIDI', 'Clock Cable In'], 5: ['MIDI', 'Clock Cable Out'], 6: ['MIDI', 'MIDI Param Snd'], 7: ['MIDI', 'MIDI Param Rcv'],
  8: ['MIDI', 'MIDI Control'], 9: ['MIDI', 'MIDI Syx On'], 10: ['MIDI', 'MIDI Syx Cable'], 11: ['MIDI', 'MIDI Out Select'],
  12: ['MIDI', 'MIDI Prog Snd'], 13: ['MIDI', 'MIDI Prog Rcv'], 14: ['MIDI', 'MIDI Arp Notes'], 15: ['Keyboard', 'Local Control'],
  16: ['Global', 'Mono/Stereo'], 17: ['Keyboard', 'Pot Mode'], 18: ['Pedals', 'Pedal Function'], 19: ['Pedals', 'Pedal Polarity'],
  20: ['Pedals', 'Foot Function'], 21: ['Tuning', 'Scale (Alt Tune)'], 22: ['Keyboard', 'Aftertouch On'], 23: ['Keyboard', 'Aftertouch Crv'],
  24: ['Keyboard', 'Velocity Curve'], 25: ['Global', 'Screen Saver'], 26: ['Global', 'Arp Beat Sync'],
};
// the Global menu's names (0x8942FBA4): every label above is one of them
const MENU_NAMES = new Set(Array.from({ length: 41 }, (_, i) => cstr(w32(0x8942fb8c + 4 * i))));
const globals = [];
for (let g = 0; g < GLOBAL_COUNT; g++) {
  const { max, def } = grec(g);
  const [group, label] = G[g];
  if (!MENU_NAMES.has(label)) throw new Error(`global ${g}: "${label}" is not in the Global menu`);
  let texts = g === 21 ? SCALE_GLOBAL : GSHOWN.get(g);
  if (texts.length !== max + 1 || texts.some((t) => t === '')) throw new Error(`global ${g} did not display`);
  globals.push([g, 4096 + g, label, group, def, max, texts]);
}

const out = `// Generated by tools/sequential/take5_extract.mjs from the Take 5 Main OS 2.1.0.2 and the User's Guide 2.3: do not edit by
// hand. PROGRAM rows: [parameter (= the dump's byte), NRPN or null, label, group, default, max, kind, ..., CC or null, the
// OS's own name or null] with kind 'n' (the number 0..max), 'o' k (shown as value - k), 'p' high (a pitch 0..1400, shown
// as value - 700: its high byte's parameter follows), 'w' high (the cutoff 0..1023), 'm' high (a mod amount 0..254, shown
// as value - 127), 'b' (a bar: the Take 5 shows no number), 'c' (a chord memory note: semitones above the chord's lowest,
// 127 = none), 'L' i (an index into LISTS: the Take 5's own texts; Env Routing's from the guide, the panel shows it by
// LEDs). GLOBALS rows: [global, NRPN, label, group, default, max, texts for 0..max as the OS shows them].
export const LISTS = ${JSON.stringify(LISTS)};
export const PROGRAM = [
${rows.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
/** Bytes the OS keeps that no control, menu or display shows: kept as read. [parameter, NRPN, max, default, name, what the OS does with it] */
export const KEPT = ${JSON.stringify(kept)};
export const NAME_DEFAULT = ${JSON.stringify(NAME_DEFAULT)};
/** The OS's defaults and maxima of the sequence, parameters 231-952. */
export const SEQ_DEFAULTS = ${JSON.stringify(SEQ_DEFAULTS)};
export const SEQ_MAX = ${JSON.stringify(SEQ_MAX)};
/** The Program menu (0x8942FC50), in its order. */
export const PROGRAM_MENU = ${JSON.stringify(MENU_PARAMS)};
/** The factory names of alternative tunings 1-64 (the published Alternate_Tunings_1-64.syx). */
export const TUNING_NAMES = ${JSON.stringify(tuningNames.slice(1))};
export const GLOBALS = [
${globals.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
`;
fs.writeFileSync(path.join(ROOT, 'js/devices/defs/seq-take5-data.js'), out.replace(/\r?\n/g, '\r\n'));
console.log(rows.length, 'parameters,', LISTS.length, 'lists,', kept.length, 'kept,', globals.length, 'globals, name default', JSON.stringify(NAME_DEFAULT));
