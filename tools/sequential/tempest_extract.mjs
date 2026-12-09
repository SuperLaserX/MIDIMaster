// Builds js/devices/defs/dsi-tempest-data.js from the Tempest's own Main OS 1.5.0.2 (Tempest_Main_1.5.0.2.syx, a
// PIC32 image at 0x9D000000): the sound parameter table 0x9D0736EC (158 records {bits, max, default, name, short
// name}: parameters 0-126 are stored in a sound's bit-stream with these widths, 127-146 are the 20 name characters,
// 147-157 are combined views the panel uses), and the text the Tempest shows for each value (its display routine
// 0x9D004AA8, run by tools/sequential/tempest_emu.py); the 464 sample names as the OS shows them (oscillators 3 and 4:
// bank x 128 + index). Labels and groups: the Operation Manual 1.4 and the OS's names; each parameter's place is
// confirmed in the OS's code (the envelope screen reads 61 / 116 / 62..., the voice update reads 12 / 14 / 15 / 121...).
//
//   node tools/sequential/tempest_extract.mjs [Tempest_Main_1.5.0.2.syx]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { unpackOs } from './check_dsi_tables.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYX = process.argv[2] || path.join(ROOT, 're/sequential/tempest/fw/Tempest_OS_1.5.0.2/Tempest_Main_1.5.0.2.syx');
const u = unpackOs(fs.readFileSync(SYX));
const TABLE = 0x736ec;
const STORED = 127; // parameters 0-126 in the bit-stream, then the name
const str = (a) => { a -= 0x9d000000; let s = ''; for (let i = a; i < a + 40 && u[i]; i++) s += String.fromCharCode(u[i]); return s; };
const record = (p) => { const r = u.subarray(TABLE + 20 * p, TABLE + 20 * p + 20); return { bits: r.readUInt32LE(0), max: r.readUInt32LE(4), def: r.readUInt32LE(8), name: str(r.readUInt32LE(12)), short: str(r.readUInt32LE(16)) }; };

// ------------------------------------------------------------------ the OS's display texts
const SAMPLE_PARTS = new Set([14, 15, 20, 21]);
const SAMPLE_COUNT = record(156).max + 1; // the combined view: 0-463
const items = [];
for (let p = 0; p < STORED; p++) if (!SAMPLE_PARTS.has(p)) items.push([p, record(p).max]);
for (let b = 0; 128 * b < SAMPLE_COUNT; b++) items.push([14, Math.min(127, SAMPLE_COUNT - 1 - 128 * b), { 15: b }]);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tempest-'));
fs.writeFileSync(path.join(tmp, 'p.json'), JSON.stringify(items));
execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/tempest_emu.py'), SYX, 'display', path.join(tmp, 'p.json'), path.join(tmp, 'd.json')]);
const DISPLAY = JSON.parse(fs.readFileSync(path.join(tmp, 'd.json'), 'utf8'));
fs.rmSync(tmp, { recursive: true, force: true });
const SAMPLES = [0, 1, 2, 3].flatMap((b) => DISPLAY[`14/15=${b}`]);
if (SAMPLES.length !== SAMPLE_COUNT || SAMPLES.some((t) => t.startsWith('!'))) throw new Error('a sample name did not display');

// ------------------------------------------------------------------ names and groups (the manual's, the OS's)
const ENV = { 58: 'Pitch Envelope', 66: 'Filter Envelope', 71: 'Amp Envelope', 76: 'Aux 1 Envelope', 84: 'Aux 2 Envelope' };
function place(p) {
  const named = {
    24: ['Oscillators', 'Sync 2 > 1'], 25: ['Oscillators', 'Glide Mode'], 26: ['Oscillators', 'Osc Slop'], 27: ['Oscillators', 'Pitch Bend Range'],
    28: ['Oscillators', '1/2 Mix'], 29: ['Oscillators', 'Sub Osc'], 30: ['Oscillator 3', 'Level'], 31: ['Oscillator 4', 'Level'], 32: ['Oscillators', 'Pre/Post Filter'],
    33: ['Amp', 'Feedback'], 34: ['Lowpass Filter', 'Frequency'], 35: ['Lowpass Filter', 'Resonance'], 36: ['Lowpass Filter', 'Key > Freq'],
    37: ['Filter Envelope', 'Amount'], 38: ['Filter Envelope', 'Velocity Amount'], 39: ['Lowpass Filter', 'Audio Mod'], 40: ['Lowpass Filter', '4 Pole'],
    41: ['Highpass Filter', 'Frequency'], 42: ['Highpass Filter', 'Key > Freq'], 43: ['Amp', 'VCA Level'], 44: ['Amp Envelope', 'Amount'],
    45: ['Amp Envelope', 'Velocity Amount'], 46: ['Amp', 'Volume'], 57: ['Envelopes', 'Env Sustain'],
    116: ['Pitch Envelope', 'Peak'], 117: ['Filter Envelope', 'Peak'], 118: ['Amp Envelope', 'Peak'], 119: ['Aux 1 Envelope', 'Peak'], 120: ['Aux 2 Envelope', 'Peak'],
    121: ['Oscillator 3', 'Reverse'], 122: ['Oscillator 4', 'Reverse'], 123: ['Oscillators', 'Key Assign'], 124: ['Sound', 'Format Version'],
    125: ['LFO 1', 'Restart'], 126: ['LFO 2', 'Restart'],
  };
  if (named[p]) return named[p];
  if (p < 12) return [`Oscillator ${p < 6 ? 1 : 2}`, ['Pitch', 'Fine', 'Shape', 'Glide', 'Key Follow', 'Wave Reset'][p % 6]];
  if (p < 24) return [`Oscillator ${p < 18 ? 3 : 4}`, ['Pitch', 'Fine', 'Sample', 'Sample Bank', 'Glide', 'Key Follow'][(p - 12) % 6]];
  if (p >= 47 && p < 57) return [`LFO ${p < 52 ? 1 : 2}`, ['Rate', 'Shape', 'Amount', 'Destination', 'Sync'][(p - 47) % 5]];
  const stages = ['Delay', 'Attack', 'Decay', 'Sustain', 'Release'];
  if (p >= 58 && p < 66) return ['Pitch Envelope', ['Destination', 'Amount', 'Velocity Amount', ...stages][p - 58]];
  if (p >= 66 && p < 76) return [ENV[p < 71 ? 66 : 71], stages[(p - 66) % 5]];
  if (p >= 76 && p < 92) { const b = p < 84 ? 76 : 84; return [ENV[b], ['Destination', 'Amount', 'Velocity Amount', ...stages][p - b]]; }
  if (p >= 92 && p < 116) return [`Mod ${Math.floor((p - 92) / 3) + 1}`, ['Source', 'Amount', 'Destination'][(p - 92) % 3]];
  return null;
}

const LISTS = [];
const listKey = new Map();
function kindOf(shown) {
  if (!shown) return ['n'];
  // the OS pads an exact 0.00 with "~~~~" (0x9D005404), the display font's alignment spaces
  const texts = shown.map((t) => t.replace(/^~+/, ''));
  if (texts.every((t, v) => t === String(v))) return ['n'];
  for (const off of [127, 64, 50, 24]) if (texts.every((t, v) => t === String(v - off) || t === `+${v - off}`)) return ['o', off, texts.some((t) => t.startsWith('+')) ? 1 : 0];
  const key = JSON.stringify(texts);
  if (!listKey.has(key)) { listKey.set(key, LISTS.length); LISTS.push(texts); }
  return ['L', listKey.get(key)];
}
const rows = [];
for (let p = 0; p < STORED; p++) {
  const r = record(p);
  const at = place(p);
  if (!at) throw new Error(`parameter ${p} (${r.name}) has no place`);
  rows.push([p, r.bits & 15, at[1], at[0], r.def, r.max, ...(SAMPLE_PARTS.has(p) ? ['s'] : kindOf(DISPLAY[String(p)]))]);
}
const NAME = Array.from({ length: 20 }, (_, i) => record(STORED + i));
if (NAME.some((r) => r.bits !== 7 || r.max !== 127)) throw new Error('the name is not 20 seven-bit characters');
const NAME_DEFAULT = String.fromCharCode(...NAME.map((r) => r.def)).trimEnd();

const out = `// Generated by tools/sequential/tempest_extract.mjs from the Tempest Main OS 1.5.0.2 and the Operation Manual 1.4:
// do not edit by hand. SOUND rows (parameter = byte of the editor's sound): [parameter, bits in the sound's bit-stream,
// label, group, default, max, kind, ...] with kind 'n' (0..max), 'o' (minus an offset, +sign if shown), 'L' (an index
// into LISTS: the Tempest's own texts for 0..max) or 's' (a part of the sample number: SAMPLES).
export const LISTS = ${JSON.stringify(LISTS)};
export const SOUND = [
${rows.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
export const NAME_DEFAULT = ${JSON.stringify(NAME_DEFAULT)};
/** The ${SAMPLES.length} samples of oscillators 3 and 4 as the Tempest shows them (sample = bank x 128 + index). */
export const SAMPLES = ${JSON.stringify(SAMPLES)};
`;
fs.writeFileSync(path.join(ROOT, 'js/devices/defs/dsi-tempest-data.js'), out.replace(/\r?\n/g, '\r\n'));
console.log(rows.length, 'parameters,', LISTS.length, 'lists,', SAMPLES.length, 'samples, name default', JSON.stringify(NAME_DEFAULT));
