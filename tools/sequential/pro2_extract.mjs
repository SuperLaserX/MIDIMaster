// Builds js/devices/defs/dsi-pro2-data.js from the Pro 2's own Main OS 1.4.0.1 (Pro2_Main_1.4.0.1.syx, a PIC32 image
// at 0x9D000000) and the Operation Manual 1.2's NRPN table (re/sequential/pro2/docs/program_nrpns.json, parsed from
// its MIDI appendix): every program byte's NRPN (the OS's NRPN -> parameter table 0x9D044A94; a parameter is the
// program byte, the edit buffer being 1024 words at 0xA0006B68), maximum and default (the descriptor table
// 0x9D045C54: 12-byte records {max, default, name, label}), and the text the Pro 2 shows for each value (its display
// routine 0x9D001E4C, run in unicorn by tools/sequential/pro2_emu.py). Labels and groups: the manual's descriptions
// and the OS's names.
//
//   node tools/sequential/pro2_extract.mjs [Pro2_Main_1.4.0.1.syx]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { unpackOs } from './check_dsi_tables.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYX = process.argv[2] || path.join(ROOT, 're/sequential/pro2/fw/Pro2_Main_1.4.0.1.syx');
const u = unpackOs(fs.readFileSync(SYX));
const str = (a) => { a -= 0x9d000000; let s = ''; for (let i = a; i < a + 40 && u[i]; i++) s += String.fromCharCode(u[i]); return s; };
export const nrpnToParam = (n) => u.readUInt16LE(0x44a94 + 2 * n);
export const descriptor = (p) => { const r = u.subarray(0x45c54 + 12 * p, 0x45c54 + 12 * p + 12); return { max: r.readUInt16LE(0), def: r.readUInt16LE(2), name: str(r.readUInt32LE(4)) }; };
const NRPN = new Map();
for (let n = 0; n < 1024; n++) { const p = nrpnToParam(n); if (p !== 511 && !NRPN.has(p)) NRPN.set(p, n); }

// the display texts of every parameter, from the OS
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pro2-'));
fs.writeFileSync(path.join(tmp, 'p.json'), JSON.stringify(Array.from({ length: 1024 }, (_, p) => [p, descriptor(p).max])));
execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/pro2_emu.py'), SYX, 'display', path.join(tmp, 'p.json'), path.join(tmp, 'd.json')]);
const DISPLAY = JSON.parse(fs.readFileSync(path.join(tmp, 'd.json'), 'utf8'));
fs.rmSync(tmp, { recursive: true, force: true });

// ------------------------------------------------------------------ labels and groups
const ENV = ['Filter 1 Envelope', 'Filter 2 Envelope', 'Amp Envelope', 'Envelope 4', 'Envelope 5'];
function place(b, name) {
  const in4 = (base, labels) => { for (const [k, l] of labels) if (b >= base + 4 * k && b < base + 4 * k + 4) return [l, b - base - 4 * k + 1]; return null; };
  const named = { 40: ['Oscillator 1', 'Sub Octave'], 41: ['External Input', 'Level'], 42: ['External Input', 'Gain'], 43: ['External Input', 'Gate Threshold'],
    64: ['Oscillators', 'FM Mode'], 72: ['Oscillators', 'Glide Mode'], 73: ['Oscillators', 'Glide'], 74: ['Oscillators', 'Pitch Bend Up'], 75: ['Oscillators', 'Pitch Bend Down'],
    76: ['Character', 'Air'], 77: ['Character', 'Girth'], 78: ['Character', 'Hack'], 79: ['Character', 'Decimate'], 80: ['Character', 'Drive'], 274: ['Character', 'Distortion'],
    83: ['External Input', 'Envelope Follower Attack'], 84: ['External Input', 'Envelope Follower Release'],
    85: ['Filters', 'Filter Routing'], 86: ['Filters', 'Serial / Parallel Mix'], 90: ['Filter 1', 'Boost'], 91: ['Filter 1', 'Frequency'], 92: ['Filter 1', 'Resonance'],
    93: ['Filter 1', 'Key Amount'], 94: ['Filter 2', 'Frequency'], 95: ['Filter 2', 'Resonance'], 96: ['Filter 2', 'Key Amount'], 97: ['Filter 2', 'LP / Notch / HP'],
    98: ['Filter 2', 'Normal / Band-Pass'], 99: ['Amplifier', 'Program Volume'], 100: ['Amplifier', 'Quad Level'], 101: ['Feedback', 'Amount'], 102: ['Feedback', 'Tuning'],
    139: ['Delays', 'Feedback Mode'], 142: ['Delay 4', 'Buffer Length'], 214: ['Envelope 4', 'Destination'], 215: ['Envelope 5', 'Destination'],
    276: ['Clock', 'BPM'], 277: ['Keyboard', 'Key Assign'], 278: ['Keyboard', 'Envelope Retrigger'], 279: ['Keyboard', 'Gate Source'], 422: ['Keyboard', 'Paraphonic'],
    281: ['Arpeggiator', 'Mode'], 282: ['Arpeggiator', 'Octave Range'], 283: ['Arpeggiator', 'Arpeggiator'], 284: ['Arpeggiator', 'Auto Latch'], 285: ['Arpeggiator', 'Clock Divide'],
    286: ['Arpeggiator', 'Repeats'], 373: ['Panel Modulation', 'Source'], 374: ['Panel Modulation', 'Destination'],
    414: ['Sequencer', 'Length'], 415: ['Sequencer', 'Play Mode'], 416: ['Sequencer', 'Direction'], 417: ['Sequencer', 'Sequencer'], 418: ['Sequencer', 'Play Source'],
    419: ['Sequencer', 'Envelope Trigger per Step'], 420: ['Sequencer', 'Envelope Trigger per Step (arpeggiator)'], 421: ['Sequencer', 'Restart'] };
  if (named[b]) return named[b];
  if (b < 64) {
    const r = in4(0, [[0, 'Pitch'], [1, 'Fine Tune'], [2, 'Level'], [3, 'Shape'], [4, 'Wave Left'], [5, 'Wave Center'], [6, 'Wave Right'], [7, 'Shape Mod'], [8, 'FM'], [9, 'AM'],
      [11, 'Slop'], [12, 'Glide Amount'], [13, 'Sync'], [14, 'Key Follow'], [15, 'Wave Reset']]);
    if (r) return [`Oscillator ${r[1]}`, r[0]];
  }
  if (b >= 103 && b < 139) { const r = in4(103, [[0, 'Time'], [1, 'Sync Time'], [2, 'Amount'], [3, 'Feedback'], [4, 'Sync'], [5, 'Lowpass Filter'], [6, 'Highpass Filter'], [7, 'Mode'], [8, 'Pan']]); if (r) return [`Delay ${r[1]}`, r[0]]; }
  if (b >= 143 && b < 179) { const r = in4(143, [[0, 'Frequency'], [1, 'Sync Rate'], [2, 'Shape'], [3, 'Amount'], [4, 'Destination'], [5, 'Sync'], [6, 'Wave Reset'], [7, 'Slew Rate'], [8, 'Phase']]); if (r) return [`LFO ${r[1]}`, r[0]]; }
  if (b >= 179 && b < 221 && !(b >= 214 && b < 216)) {
    const blocks = [[179, 'Amount'], [184, 'Velocity Amount'], [189, 'Delay'], [194, 'Attack'], [199, 'Decay'], [204, 'Sustain'], [209, 'Release'], [216, 'Repeat']];
    for (const [s, l] of blocks) if (b >= s && b < s + 5) return [ENV[b - s], l];
  }
  if (b >= 226 && b < 274) { const k = (b - 226) % 16, kind = ['Source', 'Amount', 'Destination'][Math.floor((b - 226) / 16)]; return [`Mod ${k + 1}`, kind]; }
  if (b >= 398 && b < 414) return ['Sequencer Tracks', `Track ${b - 397} Destination`];
  if (b >= 462 && b < 478) return ['Sequencer Tracks', `Track ${b - 461} Reset Step`];
  return null;
}

// ------------------------------------------------------------------ value kinds: a plain number, an offset number, a list
// where the OS shows only numbers (the value is drawn on a screen of its own) and the manual names every value, its names
const MANUAL_VALUES = new Map(JSON.parse(fs.readFileSync(path.join(ROOT, 're/sequential/pro2/docs/program_nrpns.json'), 'utf8')).filter((r) => r.values.length > 1).map((r) => [r.nrpn, r.values]));
const named = (texts, n) => {
  const m = n != null && MANUAL_VALUES.get(n);
  if (!m || m.length !== texts.length || !texts.every((t, v) => t === String(v)) || !m.every(([v], i) => v === i)) return texts;
  return m.map(([, t]) => t.replace(/^\w/, (c) => c.toUpperCase()));
};
const LISTS = [];
const listKey = new Map();
function kindOf(texts) {
  if (texts.every((t, v) => t === String(v))) return ['n'];
  for (const off of [50, 64, 127, 7, 12, 24]) {
    if (texts.every((t, v) => t === String(v - off) || t === `+${v - off}`)) return ['o', off, texts.some((t) => t.startsWith('+')) ? 1 : 0];
  }
  const key = JSON.stringify(texts);
  if (!listKey.has(key)) { listKey.set(key, LISTS.length); LISTS.push(texts); }
  return ['L', listKey.get(key)];
}

const rows = [];
const skipped = [];
for (let b = 0; b < 512; b++) {
  if (b >= 378 && b < 398) continue; // the name
  if (b >= 430 && b < 462) continue; // track 1 step slews: the step grids
  if (b >= 478 && b < 510) continue; // step on / off bits: the step grids
  const d = descriptor(b);
  const at = place(b, d.name);
  if (!at) { skipped.push([b, NRPN.get(b) ?? null, d.max, d.name]); continue; }
  rows.push([b, NRPN.has(b) ? NRPN.get(b) : null, at[1], at[0], d.def, d.max, ...kindOf(named(DISPLAY[b], NRPN.get(b)))]);
}
// the step data: values 512-767, slew / tie 768-1023, track 1 slews 430-461 and the on / off bits 478-509 (texts per kind)
const STEP = {
  note: kindOf(DISPLAY[512]), value: kindOf(DISPLAY[528]), slew1: kindOf(DISPLAY[430]), slewTie: kindOf(DISPLAY[784]), tie1: kindOf(DISPLAY[768]),
  defaults: Array.from({ length: 1024 }, (_, p) => descriptor(p).def).slice(430, 1024),
};
const NAME_DEFAULT = String.fromCharCode(...Array.from({ length: 20 }, (_, i) => descriptor(378 + i).def));

const out = `// Generated by tools/sequential/pro2_extract.mjs from the Pro 2 Main OS 1.4.0.1 and the Operation Manual 1.2: do not
// edit by hand. PROGRAM rows: [byte, NRPN or null, label, group, default, max, kind, ...] with kind 'n' (the number 0..max),
// 'o' (the number minus an offset, +sign if the OS shows one) or 'L' (an index into LISTS: the Pro 2's own texts for
// 0..max). STEP: the kinds of the step data; STEP.defaults the OS's defaults of bytes 430-1023.
export const LISTS = ${JSON.stringify(LISTS)};
export const PROGRAM = [
${rows.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
export const STEP = ${JSON.stringify(STEP)};
export const NAME_DEFAULT = ${JSON.stringify(NAME_DEFAULT)};
/** Bytes the OS keeps without a name or (most) an NRPN: kept as read. [byte, NRPN, max, OS name] */
export const UNNAMED = ${JSON.stringify(skipped)};
`;
fs.writeFileSync(path.join(ROOT, 'js/devices/defs/dsi-pro2-data.js'), out.replace(/\r?\n/g, '\r\n'));
console.log(rows.length, 'parameters,', LISTS.length, 'lists,', skipped.length, 'unnamed bytes:', skipped.map((s) => s[0]).join(' '));
