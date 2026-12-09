// Builds js/devices/defs/dsi-prophet12-data.js from the Prophet 12's own Main OS 1.4.2.3 (P12_Keyboard_Main_1.4.2.3
// .syx, a PIC32 image at 0x9D000000), as tools/sequential/pro2_extract.mjs does for the Pro 2: the NRPN -> parameter
// table 0x9D071840 (443 = none; layer B is NRPN 512 + n), the descriptor table 0x9D068AC0 (444 records {max, default,
// name, label}), the program as layer A's 512 parameter words then layer B's (the dump packer 0x9D030224 reads
// 0xA0001FB4 + 2 (512 layer + parameter)), and the text shown for each value (the display routine 0x9D01AFAC, run by
// tools/sequential/pro2_emu.py, profile p12). Labels and groups: the Operation Manual 1.0 and the OS's names.
//
//   node tools/sequential/p12_extract.mjs [P12_Keyboard_Main_1.4.2.3.syx]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { unpackOs } from './check_dsi_tables.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYX = process.argv[2] || path.join(ROOT, 're/sequential/prophet12/fw/Prophet12_Keyboard_OS1.4.2.3-ReadMe/P12_Keyboard_Main_1.4.2.3.syx');
const u = unpackOs(fs.readFileSync(SYX));
const COUNT = 443;
const str = (a) => { a -= 0x9d000000; let s = ''; for (let i = a; i < a + 40 && u[i]; i++) s += String.fromCharCode(u[i]); return s; };
const descriptor = (p) => { const r = u.subarray(0x68ac0 + 12 * p, 0x68ac0 + 12 * p + 12); return { max: r.readUInt16LE(0), def: r.readUInt16LE(2), name: str(r.readUInt32LE(4)) }; };
const NRPN = new Map();
for (let n = 0; n < 512; n++) { const p = u.readUInt16LE(0x71840 + 2 * n); if (p !== COUNT && !NRPN.has(p)) NRPN.set(p, n); }

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p12-'));
fs.writeFileSync(path.join(tmp, 'p.json'), JSON.stringify(Array.from({ length: COUNT }, (_, p) => [p, descriptor(p).max])));
execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/pro2_emu.py'), SYX, 'display', path.join(tmp, 'p.json'), path.join(tmp, 'd.json'), 'p12']);
const DISPLAY = JSON.parse(fs.readFileSync(path.join(tmp, 'd.json'), 'utf8'));
fs.rmSync(tmp, { recursive: true, force: true });

function place(b) {
  const in4 = (base, labels) => { for (const [k, l] of labels) if (b >= base + 4 * k && b < base + 4 * k + 4) return [l, b - base - 4 * k + 1]; return null; };
  const named = { 64: ['Oscillators', 'FM Mode'], 72: ['Oscillators', 'Glide Mode'], 73: ['Oscillators', 'Glide'], 74: ['Oscillators', 'Pitch Bend Up'],
    75: ['Oscillators', 'Pitch Bend Down'], 76: ['Character', 'Air'], 77: ['Character', 'Girth'], 78: ['Character', 'Hack'], 79: ['Character', 'Decimate'],
    80: ['Character', 'Drive'], 254: ['Character', 'Distortion'], 84: ['Feedback', 'Mode'], 94: ['Feedback', 'Amount'], 95: ['Feedback', 'Tuning'],
    85: ['Lowpass Filter', 'Frequency'], 86: ['Lowpass Filter', 'Resonance'], 87: ['Lowpass Filter', 'Key Amount'], 88: ['Lowpass Filter', 'Poles'],
    89: ['Highpass Filter', 'Frequency'], 90: ['Highpass Filter', 'Resonance'], 91: ['Highpass Filter', 'Key Amount'], 92: ['Amplifier', 'Pan Spread'],
    93: ['Amplifier', 'Program Volume'], 440: ['Amplifier', 'Master Volume'], 196: ['Envelope 3', 'Destination'], 197: ['Envelope 4', 'Destination'],
    256: ['Arpeggiator', 'BPM'], 257: ['Unison', 'Unison'], 258: ['Unison', 'Detune'], 259: ['Unison', 'Voices'], 260: ['Unison', 'Key Assign'],
    294: ['Arpeggiator', 'Mode'], 295: ['Arpeggiator', 'Octave Range'], 296: ['Arpeggiator', 'Arpeggiator'], 297: ['Arpeggiator', 'Auto Latch'],
    298: ['Arpeggiator', 'Clock Divide'], 299: ['Arpeggiator', 'Repeats'], 300: ['Arpeggiator', 'Lock Notes'],
    424: ['Program', 'Split Point'], 425: ['Program', 'A / B Mode'], 441: ['Panel Modulation', 'Source'], 442: ['Panel Modulation', 'Destination'] };
  if (named[b]) return named[b];
  if (b < 64) {
    const r = in4(0, [[0, 'Pitch'], [1, 'Fine Tune'], [2, 'Level'], [3, 'Shape'], [4, 'Wave Left'], [5, 'Wave Center'], [6, 'Wave Right'], [7, 'Shape Mod'], [8, 'FM'], [9, 'AM'],
      [10, 'Sub Octave'], [11, 'Slop'], [12, 'Glide Amount'], [13, 'Sync'], [14, 'Key Follow'], [15, 'Wave Reset']]);
    if (r) return [`Oscillator ${r[1]}`, r[0]];
  }
  if (b >= 96 && b < 128) { const r = in4(96, [[0, 'Time'], [1, 'Sync Time'], [2, 'Amount'], [3, 'Feedback'], [4, 'Sync'], [5, 'Lowpass Filter'], [6, 'Highpass Filter'], [7, 'Filter Mode']]); if (r) return [`Delay ${r[1]}`, r[0]]; }
  if (b >= 164 && b < 168) return [`Delay ${b - 163}`, 'Pan'];
  if (b >= 128 && b < 164) { const r = in4(128, [[0, 'Frequency'], [1, 'Sync Rate'], [2, 'Shape'], [3, 'Amount'], [4, 'Destination'], [5, 'Sync'], [6, 'Wave Reset'], [7, 'Slew Rate'], [8, 'Phase']]); if (r) return [`LFO ${r[1]}`, r[0]]; }
  const ENV = ['Filter Envelope', 'Amp Envelope', 'Envelope 3', 'Envelope 4'];
  if (b >= 168 && b < 196) { const r = in4(168, [[0, 'Amount'], [1, 'Velocity Amount'], [2, 'Delay'], [3, 'Attack'], [4, 'Decay'], [5, 'Sustain'], [6, 'Release']]); if (r) return [ENV[r[1] - 1], r[0]]; }
  if (b >= 198 && b < 202) return [ENV[b - 198], 'Repeat'];
  if (b >= 206 && b < 254) { const k = (b - 206) % 16; return [`Mod ${k + 1}`, ['Source', 'Amount', 'Destination'][Math.floor((b - 206) / 16)]]; }
  if (b >= 306 && b < 338) return ['Arp Lock Notes', `Note ${b - 305}`];
  if (b >= 338 && b < 370) return ['Arp Lock Notes', `Velocity ${b - 337}`];
  return null;
}

// where the OS shows only numbers (the value is drawn on a screen of its own) and the manual names every value, its names
const MANUAL_VALUES = new Map(JSON.parse(fs.readFileSync(path.join(ROOT, 're/sequential/prophet12/docs/program_nrpns.json'), 'utf8')).filter((r) => r.values.length > 1).map((r) => [r.a, r.values]));
const named = (texts, n) => {
  const m = n != null && MANUAL_VALUES.get(n);
  if (!m || m.length !== texts.length || !texts.every((t, v) => t === String(v)) || !m.every(([v], i) => v === i)) return texts;
  return m.map(([, t]) => t.replace(/^\w/, (c) => c.toUpperCase()));
};
const LISTS = [];
const listKey = new Map();
function kindOf(texts) {
  if (texts.every((t, v) => t === String(v))) return ['n'];
  for (const off of [50, 64, 127, 7, 12, 24]) if (texts.every((t, v) => t === String(v - off) || t === `+${v - off}`)) return ['o', off, texts.some((t) => t.startsWith('+')) ? 1 : 0];
  const key = JSON.stringify(texts);
  if (!listKey.has(key)) { listKey.set(key, LISTS.length); LISTS.push(texts); }
  return ['L', listKey.get(key)];
}
const rows = [];
const skipped = [];
for (let b = 0; b < COUNT; b++) {
  if (b >= 402 && b < 422) continue; // the name
  const d = descriptor(b);
  const at = place(b);
  if (!at) { skipped.push([b, NRPN.get(b) ?? null, d.max, d.name]); continue; }
  rows.push([b, NRPN.has(b) ? NRPN.get(b) : null, at[1], at[0], d.def, d.max, ...kindOf(named(DISPLAY[b], NRPN.get(b)))]);
}
const NAME_DEFAULT = String.fromCharCode(...Array.from({ length: 20 }, (_, i) => descriptor(402 + i).def));
const out = `// Generated by tools/sequential/p12_extract.mjs from the Prophet 12 Main OS 1.4.2.3 and the Operation Manual 1.0: do
// not edit by hand. PROGRAM rows (layer A's parameter = byte; layer B at byte + 512, NRPN + 512): [byte, NRPN or null,
// label, group, default, max, kind, ...] with kind 'n' (0..max), 'o' (minus an offset, +sign if shown) or 'L' (an index
// into LISTS: the Prophet 12's own texts for 0..max).
export const LISTS = ${JSON.stringify(LISTS)};
export const PROGRAM = [
${rows.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
export const NAME_DEFAULT = ${JSON.stringify(NAME_DEFAULT)};
/** Bytes of each layer the OS keeps without a name: kept as read. [byte, NRPN, max, OS name] */
export const UNNAMED = ${JSON.stringify(skipped)};
`;
fs.writeFileSync(path.join(ROOT, 'js/devices/defs/dsi-prophet12-data.js'), out.replace(/\r?\n/g, '\r\n'));
console.log(rows.length, 'parameters per layer,', LISTS.length, 'lists,', skipped.length, 'unnamed:', skipped.map((s) => s[0]).join(' '));
