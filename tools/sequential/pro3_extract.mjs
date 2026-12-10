// Builds js/devices/defs/seq-pro3-data.js from the Sequential Pro 3's own Main OS 1.2.1.0 (Pro3_Main_1.2.1.0.syx: one
// SysEx message, plain 7-bit packing, an Analog Devices loader stream for an ADSP-SC57x; the ARM Cortex-A5 application is
// its second executable, Thumb-2 code at 0x88402000: tools/sequential/pro3_ldr.py, docs/devices/seq-pro3.md):
//  - the 4093 program parameters (a program is the edit buffer's 16-bit words at 0x886623C8, one byte each in the flash
//    and in dumps; the 16-bit values split into a low and a high byte: Osc 1-3 fine 3-5 + 6-8 << 8, cutoff 52 + 53 << 8,
//    mod amounts 200-231 + 232-263 << 8 and the 16-bit sequencer tracks' steps + their block 512 above (0x8840BB1C /
//    0x8840BFC0)), each one's maximum, default and the OS's names (the range table 0x884394E4: {u16 max, u16 default,
//    char *name, char *short name});
//  - the NRPN -> parameter table 0x884455C0 (NRPN = parameter, 0-4091), the globals' records 0x8843923C (53) with their
//    NRPNs (0x88456470: NRPN 4096 + i) and the names of the global menu's tabs (0x884551D4 MIDI, 0x8845578C General,
//    0x8845573C CV, each with its list of global numbers);
//  - every text the Pro 3 shows for a value: the value display routine 0x8841415C and the global display 0x8840DEA8 run
//    by tools/sequential/pro3_emu.py; the sequencer track destinations' names 0x88452C18; the Scale names from the
//    published alternative tunings (the OS shows the name of the tuning it has loaded; an empty unit shows "Equal
//    Temperment" for each); the wavetables as an empty unit shows them ("Wave N": the OS reads their names from the
//    flash; the published add-on set 33-64's names are exported as ADDON_WAVES for the wavetable page).
// Labels: the OS's names where it has one, otherwise the Pro 3 User's Guide 1.2 (its NRPN table, Appendix F) and the
// OS 1.2 addendum (the morph parameters 304-308), checked against the OS's tables.
//
//   node tools/sequential/pro3_extract.mjs [Pro3_Main_1.2.1.0.syx]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadApp, readers, range as rangeOf, grange as grangeOf, NRPNS, GLOBAL_NRPNS, NONE } from './pro3_image.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYX = process.argv[2] || path.join(ROOT, 're/sequential/pro3/fw/Pro-3-OS-1.2.1.0/Main OS - Install then Restart Synth/Pro3_Main_1.2.1.0.syx');
const TUNINGS = path.join(ROOT, 're/sequential/pro3/sounds/Alternate_Tunings_1-64.syx_/Alternate_Tunings_1-64.syx');
const WAVES = path.join(ROOT, 're/sequential/pro3/sounds/Pro-3-Add-on-Wavetables-33-64/Pro 3 Add-on Wavetables 33-64');

const mem = loadApp(fs.readFileSync(SYX));
const R = readers(mem);
const range = rangeOf(mem), grange = grangeOf(mem);
const SOUND = 445; // 0-444: the sound and the sequencer's settings; 445-4092 the four sequences' steps
if (range(3).name !== 'Fine Tune' || range(298).name !== 'BPM' || range(320).max !== 5 || range(445).name !== 'Seq Length' || range(4092).max !== 255) throw new Error('the OS tables moved');
const NRPN = new Map();
for (let n = 0; n < 4094; n++) { const p = R.w16(NRPNS + 2 * n); if (p !== NONE && !NRPN.has(p)) NRPN.set(p, n); }
for (let p = 0; p < 4092; p++) if (p !== NONE && NRPN.get(p) !== p) throw new Error(`NRPN ${p} is not parameter ${p}`);

// ------------------------------------------------------------------ the OS's texts (its display routines, in the emulator)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p3-'));
const emu = (mode, items) => {
  fs.writeFileSync(path.join(tmp, 'i.json'), JSON.stringify(items));
  execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/pro3_emu.py'), SYX, mode, path.join(tmp, 'i.json'), path.join(tmp, 'o.json')], { maxBuffer: 1 << 26 });
  return JSON.parse(fs.readFileSync(path.join(tmp, 'o.json'), 'utf8'));
};
const shownList = emu('texts', Array.from({ length: SOUND }, (_, p) => ({ param: p, max: range(p).max })));
const SHOWN = shownList.map((l) => l.map((t) => t.trim()));
const gshown = emu('gtexts', Array.from({ length: 53 }, (_, g) => ({ g, max: grange(g).max }))).map((l) => l.map((t) => t.trim()));
fs.rmSync(tmp, { recursive: true, force: true });

// the global menu's tabs: names and the global each one edits
const tab = (names, count, idx) => Array.from({ length: count }, (_, i) => [R.b(idx + i), R.cstr(R.w32(names + 4 * i))]);
const MENU = [...tab(0x884551d4, 14, 0x8845520c).map((r) => [...r, 'MIDI']), ...tab(0x8845578c, 14, 0x8845577c).map((r) => [...r, 'General']),
  ...tab(0x8845573c, 16, 0x884557c4).map((r) => [...r, 'CV'])];
if (MENU[0][1] !== 'MIDI Channel' || MENU[0][0] !== 2 || MENU[13][0] !== 28 || MENU[16][1] !== 'Local Control' || MENU[28][1] !== 'CV 1 In Offset' || MENU[28][0] !== 29) throw new Error('the global menu moved');
const GNRPN = new Map();
for (let n = 0; n < 45; n++) GNRPN.set(R.w16(GLOBAL_NRPNS + 2 * n), 4096 + n);
// the sequencer track destinations' names (0x88452C18, 207 entries: 204-206 the note tracks)
const TRACK_DEST = Array.from({ length: 207 }, (_, i) => R.cstr(R.w32(R.w32(0x88414920) + 4 * i)));
if (TRACK_DEST[204] !== 'IntNote' || TRACK_DEST[99] !== 'Mod32 Amt') throw new Error('the track destinations moved');

// the published alternative tunings (MIDI Tuning Standard bulk dumps) and add-on wavetables: their names
const tuningNames = (() => {
  const d = fs.readFileSync(TUNINGS), names = [];
  for (let i = 0; i < d.length;) { const j = d.indexOf(0xf7, i); names[d[i + 5]] = String.fromCharCode(...d.subarray(i + 6, i + 22)).replace(/\0/g, ' ').trimEnd(); i = j + 1; }
  return names;
})();
if (tuningNames.length !== 65) throw new Error('the tunings file moved');
const EQUAL = 'Equal Temperment'; // the OS's own spelling (tuning 1, built in)
// the wavetable names: the OS reads them from the flash (factory 1-32 written at the factory, 33-64 by 6A dumps); with
// none there it shows "Wave N", which is what the editor shows (the factory names are not published)
const addOnWaves = fs.readdirSync(WAVES).filter((f) => /^\d\d_.*\.syx$/.test(f)).sort().map((f) => {
  const d = fs.readFileSync(path.join(WAVES, f));
  return [d[7] + 1, String.fromCharCode(...d.subarray(8, 16)).replace(/\0/g, ' ').trim()];
});
if (addOnWaves.length !== 32 || addOnWaves[0][0] !== 33) throw new Error('the add-on wavetables moved');

// ------------------------------------------------------------------ the sound parameters 0-444: group and label
// [first, last, group (or a function of the index within the run), label (null: the OS's name)]
const N3 = (base) => (p) => `${base} ${p + 1}`;
const RUNS = [
  [0, 2, N3('Osc'), 'Octave'], [3, 5, N3('Osc'), 'Fine'], [6, 8, N3('Osc'), 'Fine MSB'], [9, 11, N3('Osc'), 'Shape'], [12, 14, N3('Osc'), 'Shape Mod'],
  [15, 17, N3('Osc'), 'Slop'], [18, 20, N3('Osc'), 'Glide'], [21, 23, N3('Osc'), 'Key Follow'], [24, 26, N3('Osc'), 'Wave Reset'],
  [27, 28, N3('Osc'), 'Sync'], [29, 29, () => 'Osc 3', 'Low Freq'], [30, 38, (i) => `Osc ${(i % 3) + 1}`, (i) => `Unused ${Math.floor(i / 3) + 1}`],
  [39, 39, () => 'Glide', 'Mode'], [40, 40, () => 'Glide', 'Glide'], [41, 41, () => 'Pitch Bend', 'Up'], [42, 42, () => 'Pitch Bend', 'Down'],
  [43, 45, () => 'Mixer', (i) => `Osc ${i + 1} Level`], [46, 46, () => 'Mixer', 'Noise'], [47, 47, () => 'Ext In', 'Level'], [48, 48, () => 'Ext In', 'Gain'],
  [49, 49, () => 'Ext In', 'Gate Threshold'], [50, 50, () => 'Ext In', 'Env Follower Attack'], [51, 51, () => 'Ext In', 'Env Follower Release'],
  [52, 52, () => 'Filter', 'Cutoff'], [53, 53, () => 'Filter', 'Cutoff MSB'], [54, 54, () => 'Filter', 'Resonance'], [55, 55, () => 'Filter', 'Drive'],
  [56, 56, () => 'Filter', 'Key Amount'], [57, 57, () => 'Filter', 'Type'], [58, 58, () => 'Filter', 'SV LP-Notch-HP'], [59, 59, () => 'Filter', 'SV Bandpass-Notch'],
  [60, 60, () => 'Filter', 'Ladder Res Comp'], [61, 62, () => 'Filter', (i) => `Unused ${i + 1}`],
  [63, 63, () => 'Mixer', 'Voice Volume'], [64, 64, () => 'Paraphonic', 'Paraphonic'], [65, 65, () => 'Paraphonic', 'Mode'],
  [66, 66, () => 'Feedback', 'Amount'], [67, 67, () => 'Feedback', 'Tune'], [68, 68, () => 'Distortion', 'Amount'], [69, 69, () => 'Distortion', 'Grunge'],
  [70, 79, () => 'FX 1', (i) => ['On', 'Type', 'Mix', 'Param 1', 'Param 2', 'Param 3', 'Sync', 'Sync Freq', 'Unused 1', 'Unused 2'][i]],
  [80, 89, () => 'FX 2', (i) => ['On', 'Type', 'Mix', 'Param 1', 'Param 2', 'Param 3', 'Sync', 'Sync Freq', 'Unused 1', 'Unused 2'][i]],
  [90, 125, (i) => `LFO ${(i % 3) + 1}`, (i) => ['Frequency', 'Amount', 'Shape', 'Sync', 'Destination', 'Sync Freq', 'Slew', 'Wave Reset', 'Phase', 'Unused 1', 'Unused 2', 'Unused 3'][Math.floor(i / 3)]],
  [126, 165, (i) => ['Filter Env', 'VCA Env', 'Aux Env 1', 'Aux Env 2'][i % 4], (i) => ['Amount', 'Velocity', 'Delay', 'Attack', 'Decay', 'Sustain', 'Release', 'Env Loop', 'Curve 1', 'Curve 2'][Math.floor(i / 4)]],
  [166, 167, (i) => ['Aux Env 1', 'Aux Env 2'][i], 'Destination'],
  [168, 199, (i) => `Mod ${i + 1}`, 'Source'], [200, 231, (i) => `Mod ${i + 1}`, 'Amount'], [232, 263, (i) => `Mod ${i + 1}`, 'Amount MSB'], [264, 295, (i) => `Mod ${i + 1}`, 'Destination'],
  [296, 303, () => 'Misc', (i) => ['Panning', 'Prog Volume', 'BPM', 'Key Mode', 'Retrigger', 'Gate Source', 'Swing', 'Scale'][i]],
  [304, 308, () => 'Morph', (i) => ['Source', 'Bank', 'Program', 'Mode', 'Amount'][i]], [309, 319, () => 'Unused', (i) => `Unused ${i + 1}`],
  [320, 320, () => 'Format', 'Sound Version'], [321, 340, () => 'Name', (i) => `Character ${i + 1}`],
  [341, 346, () => 'Editor', (i) => ['Editor Byte', 'Editor Unused 1', 'Editor Unused 2', 'Dummy Mod Source', 'Dummy Mod Dest', 'Slider 1 Mode'][i]],
  [347, 352, () => 'Arpeggiator', (i) => ['Arp', 'Mode', 'Range', 'Relatch', 'Clock Divide', 'Repeats'][i]],
  [353, 357, () => 'Sequencer', (i) => `Spare ${i + 1}`],
  [358, 373, (i) => `Track ${i + 1}`, 'Destination'], [374, 389, (i) => `Track ${i + 1}`, 'Flags'], [390, 405, (i) => `Track ${i + 1}`, 'Length'],
  [406, 421, (i) => `Track ${i + 1}`, 'Spare'],
  [422, 444, () => 'Sequencer', (i) => ['Play Mode', 'Direction', 'Play Source', 'Spare 425', 'Note Trig/Step', 'Restart', 'Para Seq', 'Sync to Track 1', 'Seq Mode',
    'Sequence A', 'Sequence B', 'Sequence C', 'Sequence D', 'Chain 1', 'Chain 2', 'Chain 3', 'Chain 4', 'Sequences On', 'Spare 440', 'Spare 441', 'Spare 442', 'Spare 443', 'Spare 444'][i]],
];
const META = new Array(SOUND);
for (const [a, b, g, l] of RUNS) for (let p = a; p <= b; p++) META[p] = { group: g(p - a), label: typeof l === 'function' ? l(p - a) : l ?? range(p).name };
for (let p = 0; p < SOUND; p++) if (!META[p]) throw new Error(`no group for ${p}`);

// kinds: 'L' a list (the OS's texts), 'o' a number shown with an offset (v - offset), 'n' a plain number, 'h' a high byte
// (part of a 16-bit value), 'c' a name character, 'k' kept as read, 'f' the format byte, 't' a track flag byte,
// 'b' a bit field (Sequences On)
const HIGH = { 3: 6, 4: 7, 5: 8, 52: 53, ...Object.fromEntries(Array.from({ length: 32 }, (_, k) => [200 + k, 232 + k])) };
const IS_HIGH = new Set(Object.values(HIGH).map(Number));
const KEPT = new Set([...Array.from({ length: 9 }, (_, i) => 30 + i), 61, 62, 78, 79, 88, 89, ...Array.from({ length: 9 }, (_, i) => 117 + i),
  ...Array.from({ length: 8 }, (_, i) => 158 + i), ...Array.from({ length: 11 }, (_, i) => 309 + i), 341, 342, 343, 344, 345, 346,
  353, 354, 355, 356, 357, ...Array.from({ length: 16 }, (_, i) => 406 + i), 425, 440, 441, 442, 443, 444]);
const ON_OFF = ['Off', 'On'];
const LISTS = [];
const listIndex = new Map();
const L = (texts) => { const k = JSON.stringify(texts); if (!listIndex.has(k)) { listIndex.set(k, LISTS.length); LISTS.push(texts); } return listIndex.get(k); };
const isNum = (t) => /^[+-]?\d+$/.test(t);
const PROGRAM = [];
for (let p = 0; p < SOUND; p++) {
  const r = range(p), m = META[p];
  if (IS_HIGH.has(p) || (p >= 321 && p <= 340) || (p >= 358 && p <= 405)) continue; // high bytes, the name, the track settings (below)
  const texts = SHOWN[p];
  const nrpn = NRPN.get(p);
  let kind, extra = null, max = r.max;
  if (KEPT.has(p)) kind = 'k';
  else if (p === 320) kind = 'f';
  else if (p === 439) kind = 'b';
  else if (p === 303) { kind = 'L'; extra = L(['Use Global', `1. ${EQUAL}`, ...Array.from({ length: 64 }, (_, i) => `${i + 2}. ${tuningNames[i + 1]}`)]); }
  else if (texts.every(isNum)) {
    const off = -Number(texts[0]);
    kind = off ? 'o' : 'n';
    if (texts.some((t, v) => Number(t) !== v - off)) throw new Error(`parameter ${p}: texts not linear`);
    extra = off;
  } else if (texts.length === 2 && texts[0] === '0' && texts[1] === '1') { kind = 'L'; extra = L(ON_OFF); }
  else { kind = 'L'; extra = L(texts.map((t) => (t === 'On' ? 'On' : t))); }
  // switches the OS shows as 0 / 1 (no case in its display): the panel's buttons, On / Off
  if (kind === 'n' && max === 1) { kind = 'L'; extra = L(ON_OFF); }
  PROGRAM.push([p, nrpn, m.label, m.group, r.def, max, kind, extra]);
}
// the 16 tracks' settings (358-405): destination (track 1-3 fixed: the note tracks), flags, length
const TRACKS = Array.from({ length: 16 }, (_, t) => [358 + t, 374 + t, 390 + t, range(358 + t).def, range(358 + t).max, range(374 + t).def, range(390 + t).def]);
// the globals
const MENU_BY_G = new Map(MENU.map(([g, name, tabName]) => [g, [name, tabName]]));
const CAL = { 45: 'Wheel Calibration 1', 46: 'Pitch Wheel Low', 47: 'Pitch Wheel Middle', 48: 'Pitch Wheel High', 49: 'Mod Wheel Low', 50: 'Mod Wheel High', 51: 'Calibration 7', 52: 'Calibration 8' };
const GLOBALS = Array.from({ length: 53 }, (_, g) => {
  const r = grange(g), [name, tabName] = MENU_BY_G.get(g) || (g === 20 ? ['Seq Pedal Mode', 'General'] : [CAL[g] || r.name, 'Calibration']);
  let texts = gshown[g];
  if (g === 23) texts = [`1. ${EQUAL}`, ...Array.from({ length: 64 }, (_, i) => `${i + 2}. ${tuningNames[i + 1]}`)];
  return [g, GNRPN.get(g) ?? null, name, tabName, r.def, r.max, texts.every(isNum) && texts.length > 8 ? null : texts.map((t) => (t === 'On' ? 'On' : t))];
});
const TUNING_NAMES = Array.from({ length: 64 }, (_, i) => tuningNames[i + 1]);

// the four sequences: each parameter's default (the steps' blocks, 445-4092)
const SEQ_DEFAULTS = Array.from({ length: 4093 - SOUND }, (_, i) => range(SOUND + i).def);
const SEQ_MAX = Array.from({ length: 4093 - SOUND }, (_, i) => range(SOUND + i).max);
const NAME_DEFAULT = String.fromCharCode(...Array.from({ length: 20 }, (_, i) => range(321 + i).def)).trimEnd();
const SOUND_DEFAULTS = Array.from({ length: SOUND }, (_, p) => range(p).def);
const SOUND_MAX = Array.from({ length: SOUND }, (_, p) => range(p).max);

const json = (v) => JSON.stringify(v);
const rle = (a) => { const out = []; for (let i = 0; i < a.length;) { let j = i; while (j < a.length && a[j] === a[i]) j++; out.push(j - i === 1 ? a[i] : [a[i], j - i]); i = j; } return out; };
const out = `// Generated by tools/sequential/pro3_extract.mjs from the Pro 3 Main OS 1.2.1.0 (do not edit by hand).
// PROGRAM: [parameter, NRPN, label, group, default, maximum, kind, list index | offset]; kinds: L a list (LISTS), o a number
// shown with an offset (v - offset), n a plain number, k kept as read, f the format byte, b the sequences' on bits.
// TRACKS: [destination, flags, length parameter, destination default, destination maximum, flags default, length default].
// GLOBALS: [global, NRPN, name, menu tab, default, maximum, texts | null (a number)].
// SOUND_DEFAULTS / SOUND_MAX: parameters 0-444; SEQ_DEFAULTS / SEQ_MAX: 445-4092 (run-length: [value, count] or value).
export const LISTS = ${json(LISTS)};
export const PROGRAM = ${json(PROGRAM)};
export const TRACKS = ${json(TRACKS)};
export const TRACK_DEST = ${json(TRACK_DEST)};
export const GLOBALS = ${json(GLOBALS)};
export const TUNING_NAMES = ${json(TUNING_NAMES)};
export const ADDON_WAVES = ${json(addOnWaves.map((w) => w[1]))};
export const NAME_DEFAULT = ${json(NAME_DEFAULT)};
const unrle = (a) => a.flatMap((x) => (Array.isArray(x) ? Array(x[1]).fill(x[0]) : [x]));
export const SOUND_DEFAULTS = unrle(${json(rle(SOUND_DEFAULTS))});
export const SOUND_MAX = unrle(${json(rle(SOUND_MAX))});
export const SEQ_DEFAULTS = unrle(${json(rle(SEQ_DEFAULTS))});
export const SEQ_MAX = unrle(${json(rle(SEQ_MAX))});
`;
fs.writeFileSync(path.join(ROOT, 'js/devices/defs/seq-pro3-data.js'), out);
console.log(`wrote seq-pro3-data.js: ${PROGRAM.length} program rows, ${LISTS.length} lists, ${GLOBALS.length} globals`);
