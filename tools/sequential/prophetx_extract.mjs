// Builds js/devices/defs/seq-prophetx-data.js from the Sequential Prophet X's own Main OS 2.2.2 (PxUpdate_V2.2.2.0.0.bin:
// three records, tools/sequential/px_split.py; record 3 is a PIC32MZ image at 0x9D000000, the main processor that owns the
// panel, MIDI and the programs, the Prophet Rev2's platform), as tools/sequential/rev2_extract.mjs does for the Rev2:
//   - a layer is the edit buffer's 1719 16-bit words (0x8000046C, layer B at + 0x6B7 words); a dump and the flash hold
//     4096 bytes: layer A's words 0-1718 at bytes 0-1718, layer B's at 2048-3766 (0x9D0742D0 / 0x9D0744CC), the 16-bit
//     sample points (7, 9, 11, 13, 15 and 72, 74, 76, 78, 80) as a high byte and a low byte in the next byte (0x9D046704);
//   - each parameter's maximum, default and the OS's long / short names: the descriptor table 0x9D047498 ({u16 max, u16
//     default, char *long, char *short} per parameter, 1719); the globals' descriptors 0x9D047234 (50);
//   - NRPN -> parameter: 0x9D0727C0 (NRPN = parameter for 0-1718; 438 is the "no parameter" entry); CC -> parameter:
//     0x9D073530; NRPN 4096 + i -> global: 0x9D072768 (the OS sends a global with the last NRPN that maps to it);
//   - every value text: the display routine 0x9D05F7F4 and the global display 0x9D0610FC run in unicorn
//     (tools/sequential/px_emu.py), the global menu 0x9D06463C with its menu item -> global table 0x9D064358;
//   - names the OS has none for (the instrument selection, the effects, the arpeggiator switch, A/B Mode): the Prophet X
//     User's Guide 1.3 (Appendix E's NRPN table) and its panel chapters.
// The factory instruments (names by category and number) come from a Sample Name Data Dump (69) of a Prophet X with OS
// 2.1 published on the Sequential forum (re/sequential/prophetx/docs/forum): the OS shows them, the program keeps their
// numbers; the samples themselves are on the instrument's own drive.
// The alternative tunings' names: the OS shows the name of the tuning it has loaded after the number ("2. HrmA1-60": the
// global Alt. Tunings 0x9D0610FC and the program's Scale 0x9D05F7F4 read the name from their tuning buffer, 0x800377C0 +
// 0x192 k); the tunings live in the flash, not in the update (only "Equal Temperment", 0x9D081904, built in): the names
// are those of the 64 the Prophet X ships with (Alternate_Tunings_1-64.syx, Prophet-X-Alternative-Tunings.zip, dumped by a
// Prophet X: device 01, checksum 0), kept as the OS keeps them (up to the first NUL: its name copy 0x9D081208 is a
// strncpy) and run through the two displays with each one loaded.
//
//   node tools/sequential/prophetx_extract.mjs [PxUpdate_V2.2.2.0.0.bin]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const BIN = process.argv[2] || path.join(ROOT, 're/sequential/prophetx/fw/Prophet_X_OS_2.2.2.0.0+README/PxUpdate_V2.2.2.0.0.bin');
const SAMPLES = path.join(ROOT, 're/sequential/prophetx/docs/forum/Prophet-X-XL-Factory-Sample-Names.txt');

// ------------------------------------------------------------------ the PIC32 record
function pic32(d) {
  let p = 1;
  while (d[p] !== 0xf7) {
    const kind = d[p], n = d.readUInt32BE(p + 8);
    if (d[p + 1] !== 0x7b || d[p + 7] !== 0x7a) throw new Error('record framing');
    if (kind === 3) return d.subarray(p + 12, p + 12 + n);
    p += 12 + n + 2;
  }
  throw new Error('no PIC32 record');
}
const u = pic32(fs.readFileSync(BIN));
const B = 0x9d000000;
const LAYER = 0x6b7;
const str = (a) => { a -= B; let s = ''; for (let i = a; i < a + 48 && u[i]; i++) s += String.fromCharCode(u[i]); return s; };
const desc = (p) => ({ max: u.readUInt16LE(0x47498 + 12 * p), def: u.readUInt16LE(0x47498 + 12 * p + 2), long: str(u.readUInt32LE(0x47498 + 12 * p + 4)), short: str(u.readUInt32LE(0x47498 + 12 * p + 8)) });
const gdesc = (g) => ({ max: u.readUInt16LE(0x47234 + 12 * g), def: u.readUInt16LE(0x47234 + 12 * g + 2), long: str(u.readUInt32LE(0x47234 + 12 * g + 4)) });
for (let n = 0; n < LAYER; n++) if (u.readUInt16LE(0x727c0 + 2 * n) !== n) throw new Error(`NRPN ${n} is not parameter ${n}`);
if (desc(0).long !== 'Frequency' || desc(386).long !== 'BPM' || desc(409).long !== 'Split Point' || gdesc(0).long !== 'Tuning' || str(u.readUInt32LE(0x6463c)) !== 'Master Coarse') throw new Error('the OS tables moved');
const NONE = 438;
const CC = new Map();
for (let c = 0; c < 128; c++) { const p = u.readUInt16LE(0x73530 + 2 * c); if (p !== NONE && p < LAYER) CC.set(p, c); }

// ------------------------------------------------------------------ the OS's texts in unicorn
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'px-'));
const emu = (mode, items) => {
  fs.writeFileSync(path.join(tmp, 'i.json'), JSON.stringify(items));
  execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/px_emu.py'), BIN, mode, path.join(tmp, 'i.json'), path.join(tmp, 'o.json')], { maxBuffer: 1 << 28 });
  return JSON.parse(fs.readFileSync(path.join(tmp, 'o.json'), 'utf8'));
};
// the tunings' names (see the header): value v of the program's Scale (377: Use Global, 1 equal temperament, 2-65 the
// tunings 1-64) and of the global Alt. Tunings (25: 0 equal temperament, 1-64 the tunings), each shown with its tuning's
// name in the buffer the display reads (0x800377C0 + 0x192 k: k 0 the global tuning, 1 / 2 layer A's / B's)
const TUNINGS = path.join(ROOT, 're/sequential/prophetx/sounds/Alternate_Tunings_1-64.syx');
const TUNING_RAW = (() => {
  const d = fs.readFileSync(TUNINGS), out = [];
  for (let i = 0; i < d.length; i++) if (d[i] === 0xf0) { const j = d.indexOf(0xf7, i); out.push(d.subarray(i, j + 1)); i = j; }
  if (out.length !== 64 || out.some((m, i) => m.length !== 408 || m[1] !== 0x7e || m[3] !== 8 || m[4] !== 1 || m[5] !== i + 1)) throw new Error('the tunings file moved');
  return out.map((m) => { const n = Array.from(m.subarray(6, 22)); const z = n.indexOf(0); return z < 0 ? n : n.map((c, i) => (i < z ? c : 0)); });
})();
const EQUAL = Array.from(u.subarray(0x81904, 0x81914));
if (String.fromCharCode(...EQUAL) !== 'Equal Temperment') throw new Error('the equal temperament name moved');
const NAME_BUF = (k) => 0x800377c0 + 0x192 * k;
const named = (vals) => vals.map((n) => [...n, 0]);
const SCALE_NAMES = named([EQUAL, EQUAL, ...TUNING_RAW]), ALT_NAMES = named([EQUAL, ...TUNING_RAW]);
const D = emu('display', Array.from({ length: LAYER }, (_, p) => ({ p, max: Math.min(desc(p).max, 1023), ...(p === 377 ? { vpoke: [1, 2].map((k) => [NAME_BUF(k), SCALE_NAMES]) } : {}) })));
const GCOUNT = 50;
const GD = emu('globals', Array.from({ length: GCOUNT }, (_, g) => [g, Math.min(gdesc(g).max, 1023), ...(g === 25 ? [[[NAME_BUF(0), ALT_NAMES]]] : [])]));
fs.rmSync(tmp, { recursive: true, force: true });
if (D[377][2].trim() !== '2. HrmA1-60' || GD['25'][0].trim() !== '1. Equal Temperment') throw new Error(`the tuning texts: ${D[377][2]} / ${GD['25'][0]}`);
const TUNING_NAMES = TUNING_RAW.map((n) => String.fromCharCode(...n.filter((c) => c)).trimEnd());

// ------------------------------------------------------------------ names and groups
const INST = (k) => `Instrument ${k + 1}`;
const SIXTEEN = [7, 9, 11, 13, 15]; // 16-bit sample points: the word holds 0-999, its next byte is the low byte in a dump
const instNames = {
  0: 'Frequency', 1: 'Fine Tune', 2: 'Level', 3: 'Pitch Shift', 4: 'Key Follow', 5: 'Loop On/Off', 6: 'Loop Mode', 7: 'Sample Start', 9: 'Sample End',
  11: 'Loop Size', 13: 'Pitched Loop Size', 15: 'Loop Center', 17: 'Edit Sample', 18: 'Sample Stretch', 19: 'Stretch Vel', 20: 'Stretch Key', 21: 'Fixed Vel On',
  22: 'Fixed Vel', 23: 'Round Robin', 24: 'Glide Rate', 25: 'Reverse', 26: 'Tone', 27: 'Decimate', 28: 'Sample Vel', 29: 'Sync Loop Size', 30: 'XFade',
  31: 'XFade Rate', 32: 'Pan', 33: 'LPF Bypass', 34: 'Bank', 35: 'Instrument', 36: 'Type', 57: 'Stretch Tune', 58: 'Boost',
};
const oscNames = { 0: 'Frequency', 1: 'Fine Tune', 2: 'Level', 3: 'Shape', 4: 'Shape Mod', 5: 'Glide Rate', 6: 'Wave Reset', 7: 'Key Follow', 8: 'Pan' };
const envNames = ['Amount', 'Velocity', 'Delay', 'Attack', 'Decay', 'Sustain', 'Release', 'Repeat'];
const lfoNames = ['Frequency', 'Amount', 'Shape', 'Sync', 'Destination', 'Sync Freq', 'Slew Rate', 'Wave Reset', 'Phase'];
const fxNames = ['On/Off', 'Type', 'Mix', 'Param 1', 'Param 2', 'Param 3', 'Sync', 'Sync Rate'];
const FIXED = ['Mod Wheel', 'Pressure', 'Breath', 'Velocity', 'Foot'];
function place(p) {
  for (const [k, base] of [[0, 0], [1, 65]]) {
    const o = p - base;
    if (o >= 0 && o < 65 && instNames[o]) return [INST(k), instNames[o]];
  }
  for (const [k, base] of [[0, 135], [1, 148]]) { const o = p - base; if (o >= 0 && o < 9) return [`Oscillator ${k + 1}`, oscNames[o]]; }
  // named from what the code does with them (no name or text in the OS's tables: docs/devices/seq-prophetx.md, "The bytes
  // without a name"): the audio processor's base of the Inst1 / Inst2 Delay mod destinations (PreLPFProcessLoop), its pan
  // offsets of the two instruments and the two oscillators (HandleMessage: Pan 1 + (v - 64), Pan 2 - (v - 64)); the Main
  // OS's saved edit layer (0x9D0217D4), the keyboard a program was stored on (0x9D046B5C), the program format (0x9D03F6D0)
  // and the switch the OS shows on a page of its own (0x9D03CE4C page 0x25)
  const traced = { 60: ['Instrument 1', 'Delay'], 125: ['Instrument 2', 'Delay'], 130: ['Instruments', 'Inst Pan Offset'], 163: ['Oscillators', 'Osc Pan Offset'],
    374: ['Program', 'Edit Layer'], 378: ['Program', 'Stored On'], 410: ['Program', 'Program Format'], 398: ['Program', 'Switch 398'] };
  if (traced[p]) return traced[p];
  const misc = { 161: ['Oscillators', 'Osc Slop'], 162: ['Oscillators', 'Sync 2>1'], 167: ['Oscillators', 'Bit Hack'], 168: ['Oscillators', 'Decimate'],
    169: ['Glide', 'Glide On/Off'], 170: ['Glide', 'Glide Mode'], 172: ['Low-Pass Filter', 'Cutoff'], 173: ['Low-Pass Filter', 'Resonance'],
    174: ['Low-Pass Filter', 'Drive'], 175: ['Low-Pass Filter', 'Key Amount'], 176: ['Low-Pass Filter', 'Stereo Split'], 177: ['Low-Pass Filter', 'LPF Bypass'],
    180: ['Amplifier', 'Pan Spread'], 181: ['Amplifier', 'Program Volume'], 250: ['Envelope 3', 'Destination'], 251: ['Envelope 4', 'Destination'],
    358: ['Unison', 'Unison On/Off'], 359: ['Unison', 'Detune'], 360: ['Unison', 'Unison Mode'], 361: ['Unison', 'Key Assign'],
    371: ['Keyboard', 'Key Mode'], 372: ['Keyboard', 'Pitch Bend Up'], 373: ['Keyboard', 'Pitch Bend Down'], 375: ['Keyboard', 'Velocity Curve'],
    376: ['Keyboard', 'Pressure Curve'], 377: ['Keyboard', 'Scale'], 379: ['Keyboard', 'Para Retrig'],
    386: ['Clock', 'BPM'], 387: ['Clock', 'Clock Divide'], 388: ['Arpeggiator', 'Arp On/Off'], 389: ['Arpeggiator', 'Arp Mode'], 390: ['Arpeggiator', 'Octave Range'],
    391: ['Arpeggiator', 'Repeats'], 393: ['Arpeggiator', 'Arp Relatch'], 407: ['Program', 'A/B Mode'], 408: ['Program', 'Voices'], 409: ['Program', 'Split Point'] };
  if (misc[p]) return misc[p];
  for (const [k, base] of [[0, 182], [1, 192]]) { const o = p - base; if (o >= 0 && o < 8) return [`Effect ${k + 1}`, fxNames[o]]; }
  for (const [k, base] of [['Filter Envelope', 202], ['Amp Envelope', 214], ['Envelope 3', 226], ['Envelope 4', 238]]) { const o = p - base; if (o >= 0 && o < 8) return [k, envNames[o]]; }
  for (const k of [0, 1, 2, 3]) { const o = p - (252 + 12 * k); if (o >= 0 && o < 9) return [`LFO ${k + 1}`, lfoNames[o]]; }
  if (p >= 300 && p < 348) { const k = (p - 300) % 16; return [`Mod ${k + 1}`, ['Source', 'Amount', 'Destination'][Math.floor((p - 300) / 16)]]; }
  if (p >= 348 && p < 358) return [FIXED[(p - 348) >> 1], (p - 348) & 1 ? 'Destination' : 'Amount'];
  if (p >= 363 && p <= 370) return ['Unison', `Chord Note ${p - 362}`];
  return null;
}

// ------------------------------------------------------------------ value kinds
const LISTS = [];
const listKey = new Map();
function kindOf(texts) {
  if (texts.every((t, v) => t === String(v))) return ['n'];
  for (const off of [50, 64, 127, 82, 60]) if (texts.every((t, v) => t === String(v - off) || t === `+${v - off}`)) return ['o', off, texts.some((t) => t.startsWith('+')) ? 1 : 0];
  const key = JSON.stringify(texts);
  if (!listKey.has(key)) { listKey.set(key, LISTS.length); LISTS.push(texts); }
  return ['L', listKey.get(key)];
}
const listOf = (texts) => kindOf(texts)[1];

// the instrument name (16 characters), the program name (20), the poly sequencer: handled by the definition
const INST_NAME = [37, 102], PROG_NAME = 418, SEQ = 439, SEQ_END = 1207;
const KEPT_PARAMS = [];
const rows = [];
for (let p = 0; p < LAYER; p++) {
  const d = desc(p);
  if (p >= PROG_NAME && p < PROG_NAME + 20) continue;
  if (INST_NAME.some((a) => p >= a && p < a + 16)) continue;
  if (p >= SEQ && p < SEQ_END) continue;
  if ([0, 65].some((b) => SIXTEEN.includes(p - b - 1))) continue; // the low bytes of the 16-bit points
  const at = place(p);
  if (!at) { KEPT_PARAMS.push(p); continue; }
  rows.push([p, CC.get(p) ?? null, at[1], at[0], d.def, d.max, ...kindOf(D[p].map((t) => t.trim()))]);
}

// ------------------------------------------------------------------ what OS 2.2.2 does with the bytes it keeps without a name (to trace further)
// (EditArgs.java + tools/sequential/px_refs.mjs over the Main OS, the CParams reads and HandleMessage of the audio processor)
const why = (p) => {
  if (p === NONE) return 'the "no parameter" entry: where the NRPN and CC tables point for none (0x9D0727C0, 0x9D073530); the display routine 0x9D05F7F4 shows nothing for it, the page lists end with it';
  if (p >= SEQ_END) return 'after the poly sequencer (439-1206): no name, text or page in the Main OS, which only clamps, copies, stores, loads and dumps it with the rest (never sent to the audio processor, which takes parameters under 438); never read';
  const shown = { 392: 'a second "Clock Divide" in the descriptor table (max 1)', 416: 'value texts Off / Inst 1 in the display routine', 417: 'value texts of the mod destinations in the display routine' }[p];
  return `${shown ? `${shown}, but on no page (0x9D01D4E8 / 0x9D03CE4C) and` : 'no name, text or page in the Main OS;'} read by no Main OS code besides the clamp, copies, store / load and dumps; sent to the audio processor with every parameter under 438 at a load, whose message handler stores it and whose sound code never reads it (no CParams read with it, constant or computed)`;
};
const kept = KEPT_PARAMS.map((p) => [p, desc(p).max, desc(p).def, why(p)]);

// ------------------------------------------------------------------ the format upgrade's instrument renumbering
// 0x9D03F428 (layer, instrument), run for format 0 programs: by the instrument's type, the number through a table the
// function copies onto its stack (type 2: 93 entries from 0x9D07DDAC, 5: 14 from 0x9D07DE68, 9: 55 from 0x9D07DE84, 15: 33
// from 0x9D07DEF4); other types keep their numbers
if (u.readUInt32LE(0x3f428) !== 0x27bdfe70 || u.readUInt32LE(0x3f6d0) !== 0x27bdffe8) throw new Error('the format upgrade moved');
const u16s = (a, n) => Array.from({ length: n }, (_, i) => u.readUInt16LE(a - B + 2 * i));
const RENUMBER = { 2: u16s(0x9d07ddac, 93), 5: u16s(0x9d07de68, 14), 9: u16s(0x9d07de84, 55), 15: u16s(0x9d07def4, 33) };
if (RENUMBER[2][1] !== 53 || RENUMBER[5][13] !== 4 || RENUMBER[9][9] !== 27 || RENUMBER[15][23] !== 15) throw new Error('the renumbering tables');

// ------------------------------------------------------------------ the poly sequencer: note lane k step s 439 + 128k + s, velocity + 64
const POLY = { note: listOf(D[SEQ].map((t) => t.trim())), velocity: listOf(D[SEQ + 64].map((t) => t.trim())) };

// ------------------------------------------------------------------ globals
const MENU = Array.from({ length: 42 }, (_, i) => str(u.readUInt32LE(0x6463c + 4 * i)));
const MENU_GLOBAL = Array.from({ length: 28 }, (_, i) => u[0x64358 + i]);
const GNRPN = new Map();
for (let i = 0; i < 50; i++) { const g = u.readUInt16LE(0x72768 + 2 * i); if (g !== NONE) GNRPN.set(g, 4096 + i); } // the OS's send map (0x9D04CF9C): the last NRPN for a global wins
const GLOBALS = [];
for (let g = 0; g < 35; g++) {
  const item = MENU_GLOBAL.indexOf(g), r = gdesc(g);
  GLOBALS.push([g, GNRPN.get(g) ?? null, item >= 0 ? MENU[item] : null, item, r.def, r.max, GD[String(g)].map((t) => t.trim()), r.long]);
}

// ------------------------------------------------------------------ the factory instruments (forum: a Sample Name Data Dump of OS 2.1)
const CATEGORIES = D[36].map((t) => t.replace(/^\d+\.\s*/, '').trim());
const BANKS = D[34].map((t) => t.trim());
const FACTORY = Array.from({ length: 17 }, () => []);
{
  const lines = fs.readFileSync(SAMPLES, 'latin1').split(/\r?\n/);
  let cat = -1;
  for (const l of lines) {
    const h = /^(\S[^/]*)\/(\d+)\. (.+) \((\d+)\)$/.exec(l);
    if (h) { cat = h[1] === 'Factory' ? Number(h[2]) - 1 : -1; continue; }
    const m = /^\t(\d+)\. (.{16})(.*?)\s*(?:::\s*Layers: (\d+)( Loop ON)?)?\s*$/.exec(l);
    if (!m || cat < 0) continue;
    const n = Number(m[1]) - 1;
    if (n === 0) continue;
    FACTORY[cat][n - 1] = [m[2].trim(), m[3].trim(), Number(m[4] || 0), m[5] ? 1 : 0];
  }
  if (FACTORY[0].length !== 11 || FACTORY[1][0][0] !== 'Basstard' || FACTORY.reduce((n, c) => n + c.length, 0) !== 858 - 17 || CATEGORIES[12] !== 'Piano') throw new Error('the factory list');
}

const out = `// Generated by tools/sequential/prophetx_extract.mjs from the Prophet X Main OS 2.2.2 (the PIC32MZ record of
// PxUpdate_V2.2.2.0.0.bin) and the User's Guide 1.3 where the OS has no name: do not edit by hand. PROGRAM rows (a layer's
// parameter = its byte in a dump; layer B at byte + 2048, NRPN + 2048): [parameter, CC or null, label, group, default, max,
// kind, ...] with kind 'n' (0..max), 'o' (minus an offset, +sign if shown) or 'L' (an index into LISTS: the Prophet X's own
// texts for 0..max). DESCRIPTOR: every parameter's maximum and default (0-1718). GLOBALS rows: [global, NRPN, menu name,
// menu item, default, max, texts, descriptor name]. KEPT: [parameter, max, default, what the OS does]. FACTORY: the factory
// instruments by type (category) and number 1..n: [instrument, sound set, velocity layers, loop]. RENUMBER: the format 0
// programs' instrument numbers by type (0x9D03F428). TUNING_NAMES: the names of the 64 alternative tunings the Prophet X
// ships with (tunings 1-64, shown as 2-65), as the OS keeps them; EQUAL: the built-in tuning's name (0x9D081904).
export const LISTS = ${JSON.stringify(LISTS)};
export const PROGRAM = [
${rows.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
export const DESCRIPTOR = ${JSON.stringify({ max: Array.from({ length: LAYER }, (_, p) => desc(p).max), def: Array.from({ length: LAYER }, (_, p) => desc(p).def) })};
export const POLY = ${JSON.stringify(POLY)};
export const MOD_DESTS = ${JSON.stringify(D[250].map((t) => t.trim()))};
export const CATEGORIES = ${JSON.stringify(CATEGORIES)};
export const BANKS = ${JSON.stringify(BANKS)};
export const GLOBALS = [
${GLOBALS.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
export const MENU = ${JSON.stringify(MENU)};
export const KEPT = [
${kept.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
export const FACTORY = ${JSON.stringify(FACTORY)};
export const RENUMBER = ${JSON.stringify(RENUMBER)};
export const TUNING_NAMES = ${JSON.stringify(TUNING_NAMES)};
export const EQUAL = ${JSON.stringify(String.fromCharCode(...EQUAL))};
`;
fs.writeFileSync(path.join(ROOT, 'js/devices/defs/seq-prophetx-data.js'), out.replace(/\r?\n/g, '\r\n'));
console.log(rows.length, 'parameters per layer,', LISTS.length, 'lists,', kept.length, 'kept:', KEPT_PARAMS.join(' '), '| globals', GLOBALS.length);
