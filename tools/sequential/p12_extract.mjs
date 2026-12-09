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
    424: ['Program', 'Split Point'], 425: ['Program', 'A / B Mode'], 441: ['Panel Modulation', 'Source'], 442: ['Panel Modulation', 'Destination'],
    // named from what the OS does with them (no descriptor name): the format the load upgrades from (0x9D002FDC writes
    // 3), and the number of locked notes the arpeggiator plays (0x9D033348: the last step with a note; the lock page
    // 0x9D01F858 shows that many steps)
    293: ['Program', 'Format Version'], 301: ['Arpeggiator', 'Locked Notes'] };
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
// ------------------------------------------------------------------ what OS 1.4.2.3 does with the bytes it keeps without a name
// re/sequential/prophet12/ghscripts/EditArgs.java (after DecompAll.java) lists every load and store in the whole OS that
// falls in the edit buffer (0xA0001FB4, layer B 0xA00023B4), its compare copy (0xA0003080) or the descriptor table, and
// every call of the getter 0x9D005F4C, the setters 0x9D0067C8 / 0x9D006B2C, the setter's limit 0x9D0062B0, the change
// handler 0x9D006C80, the MIDI send 0x9D0064C4 and the display routine 0x9D01AFAC, with the parameter numbers each can
// take; tools/sequential/p12_refs.mjs reads it. The numbers come from constants, a group's first parameter plus a
// selection (oscillator, envelope, LFO, delay 0-3, mod slot 0-15, locked step 0-31: 0x9D007930 / 0x9D007954 /
// 0x9D007A58 / 0x9D007AD8 / 0x9D007BF8 / 0x9D007C70), the panel knob table 0x9D06A468 (+ the selection), the soft
// knobs' parameters (0xA0000A9C-0xA0000AA2, constants) and the NRPN / CC tables (0x9D071840 / 0x9D071C48): none is a
// byte below but 293, 301, 443 (named above or the "no parameter" entry). Beyond those only the bulk loops reach them.
const BULK = 'the bulk loops only (receive clamp 0x9D00631C, program load 0x9D0034D4, the revert loop 0x9D00C554, the dump packer 0x9D030220 / unpacker 0x9D0304FC, the compare copies 0x9D003654)';
const VOICE = 'sent with words 0-292 to the six voice processors at every program load (0x9D02AE7C / 0x9D02AEEC), whose program (0x9D03F000-0x9D068000, 7.9 bits a byte) is compressed or encrypted: what they do with it is not readable';
// words 435-511 of a layer: the program store 0x9D0041FC writes words 0-434 of each layer and 77 zeros, the program
// load 0x9D0034D4 reads words 0-434 back, the receive clamp checks 0-434
const NOT_STORED = 'never stored with a program: the program store (0x9D0041FC) writes words 0-434 of each layer and zeros after them, the program load (0x9D0034D4) reads 0-434 back; only an edit buffer dump puts a value there, which the edit buffer keeps until the next dump';
const NONE = 'no name in the descriptor table (0x9D068AC0), no NRPN, CC or panel knob; nothing in the Main OS shows or reads it: ' + BULK;
const why = (b, n) => {
  if (b === 255) return `NRPN ${n} (not in the manual): the setter stores it and sends it to the voice processors; never shown or read by the Main OS (no descriptor name, no display, CC or knob): ${BULK}; ${VOICE}`;
  if (b < 293) return `${NONE}; ${VOICE}`;
  if (b >= 302 && b <= 305) return `${NONE}; not sent to the voice processors at a program load (words 293 and up are not)`;
  if (b >= 370 && b <= 401) return `next to the locked notes (306-337) and their velocities (338-369): the format 0-1 upgrade (0x9D002FDC) sets it to 0 with them; ${NONE}; not sent to the voice processors at a program load`;
  if (b === 422 || b === 423 || (b >= 426 && b <= 434)) return `${NONE}; not taken by Copy A->B / B->A or Swap A<->B (0x9D006220 / 0x9D006264: words 0-421); not sent to the voice processors at a program load`;
  if (b === 435) return `maximum 0; ${NOT_STORED}; nothing in the Main OS shows or reads it (EditArgs.java)`;
  if (b >= 436 && b <= 439) return `maximum 1; ${NOT_STORED}; nothing in the Main OS shows or reads it (EditArgs.java)`;
  if (b === 443) return 'the descriptor table\'s "no parameter" entry (443): where the NRPN, CC and knob tables point for none';
  return `beyond the descriptor table (444 records): no name or maximum; ${NOT_STORED} (zero after power-on: the Basic Program 0x9D005F7C writes 0-434 and 511); nothing in the Main OS shows or reads it (EditArgs.java)`;
};

const rows = [];
const kept = [];
for (let b = 0; b < 512; b++) {
  if (b >= 402 && b < 422) continue; // the name
  const d = b < 444 ? descriptor(b) : { max: 0, def: 0 };
  const at = b < COUNT ? place(b) : null;
  if (!at) { kept.push([b, NRPN.get(b) ?? null, d.max, d.def, why(b, NRPN.get(b))]); continue; }
  rows.push([b, NRPN.has(b) ? NRPN.get(b) : null, at[1], at[0], d.def, d.max, ...kindOf(named(DISPLAY[b], NRPN.get(b)))]);
}
const NAME_DEFAULT = String.fromCharCode(...Array.from({ length: 20 }, (_, i) => descriptor(402 + i).def));
// every parameter's maximum and default (the receive clamp 0x9D00631C: words 0-434, over the maximum -> the default)
const DESCRIPTOR = { max: Array.from({ length: 512 }, (_, p) => (p < 444 ? descriptor(p).max : 0)), def: Array.from({ length: 512 }, (_, p) => (p < 444 ? descriptor(p).def : 0)) };
// what the setter's limit 0x9D0062B0 allows besides the maximum (NRPN changes): BPM 30 and up, a locked velocity 1 and up
const LIMITS = { 256: { min: 30, why: 'the setter makes 0-29 30 (0x9D0062B0)' },
  ...Object.fromEntries(Array.from({ length: 32 }, (_, k) => [338 + k, { min: 1, why: 'the setter makes a locked velocity of 0 1 (0x9D0062B0)' }])) };
// NRPNs the play state 0x9D013648 takes before its NRPN table: 500 / 501 (layer B 1012 / 1013) load a program's layer
// into layer A (B): the name characters 18-19 (402 + 17, 18) have these NRPNs and cannot be set by NRPN
const LAYER_LOAD_NRPNS = [500, 501];
const out = `// Generated by tools/sequential/p12_extract.mjs from the Prophet 12 Main OS 1.4.2.3 and the Operation Manual 1.0: do
// not edit by hand. PROGRAM rows (layer A's parameter = byte; layer B at byte + 512, NRPN + 512): [byte, NRPN or null,
// label, group, default, max, kind, ...] with kind 'n' (0..max), 'o' (minus an offset, +sign if shown) or 'L' (an index
// into LISTS: the Prophet 12's own texts for 0..max). DESCRIPTOR: each word's maximum and default (0-511 of a layer);
// LIMITS: what the setter allows besides the maximum; LAYER_LOAD_NRPNS: NRPNs the OS takes as a layer load.
export const LISTS = ${JSON.stringify(LISTS)};
export const PROGRAM = [
${rows.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
export const NAME_DEFAULT = ${JSON.stringify(NAME_DEFAULT)};
export const DESCRIPTOR = ${JSON.stringify(DESCRIPTOR)};
export const LIMITS = ${JSON.stringify(LIMITS)};
export const LAYER_LOAD_NRPNS = ${JSON.stringify(LAYER_LOAD_NRPNS)};
/** Bytes of each layer OS 1.4.2.3 keeps without a name, with what it does with them (none is shown or has an effect
 * the Main OS shows): kept as read. [byte, NRPN or null, max, default, what the OS does] */
export const KEPT = [
${kept.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
`;
fs.writeFileSync(path.join(ROOT, 'js/devices/defs/dsi-prophet12-data.js'), out.replace(/\r?\n/g, '\r\n'));
console.log(rows.length, 'parameters per layer,', LISTS.length, 'lists,', kept.length, 'kept:', kept.map((s) => s[0]).join(' '));
