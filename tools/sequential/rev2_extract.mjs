// Builds js/devices/defs/dsi-rev2-data.js from the Sequential Prophet Rev2's own Main OS 1.2.5 (Rev2_Main_1.2.5.0.0.syx:
// a PIC32MZ image at 0x9D000000, 1024-byte blocks each packed on its own; tools/sequential/check_dsi_tables.mjs
// unpackOs), as tools/sequential/p12_extract.mjs does for the Prophet 12:
//   - a program is the edit buffer's 2048 words (0x8000236C: layer A's 1024 parameters, then layer B's), one byte each
//     in a dump (the unpacker 0x9D0B6BD0 writes words 0-2045);
//   - each parameter's maximum and default: the descriptor table 0x9D0D69A4 ({max, default} per parameter, 1024);
//   - NRPN -> parameter: 0x9D0DF4C4 (0-1043, 255 = none; layer B is NRPN 2048 + n, 0x9D0ABCC4); the OS sends a
//     parameter with the last NRPN that maps to it (the map 0x800137C8 built at start-up 0x9D0CA9C0);
//   - CC -> parameter: 0x9D0DFCF0 (0-127);
//   - names: the OS's parameter names 0x9D0CE4B4 (0-254, shown on the OLED's top line), its program view headings and
//     order 0x9D0CEA54 / 0x9D0CEA9C / 0x9D0CEAB0, the fixed mods' source names (0x9D0B4950: Mod Wheel, Pressure,
//     Breath, Velocity, MIDI Foot) and the effect parameter names per type (0x9D0B57F0);
//   - every value text: the display routine 0x9D0BF24C run for each value in unicorn (tools/sequential/rev2_emu.py,
//     display), also with the values it depends on (LFO Sync, a gated track's destination);
//   - the globals: the global menu 0x9D0E209C (names) / 0x9D0E1E94 (menu item -> global), the global descriptors
//     0x9D0D68FC ({max, default}), NRPN 4096 + n -> global 0x9D0DF46C, and every value text by running the global
//     display 0x9D0C0C28.
// Where the OS shows a number for values the panel shows by its lit buttons (A/B Mode: Stack A+B / Split A|B, the edit
// layer: Edit Layer B), the User's Guide 1.2.4 names them.
//
//   node tools/sequential/rev2_extract.mjs [Rev2_Main_1.2.5.0.0.syx]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { unpackOs } from './check_dsi_tables.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYX = process.argv[2] || path.join(ROOT, 're/sequential/rev2/fw/Rev2_OS_1.2.5/Rev2_Main_1.2.5.0.0.syx');
const u = unpackOs(fs.readFileSync(SYX));
const B = 0x9d000000;
const COUNT = 1024;
const EDIT = 0x8000236c;
const str = (a) => { a -= B; let s = ''; for (let i = a; i < a + 40 && u[i]; i++) s += String.fromCharCode(u[i]); return s; };
const descriptor = (p) => ({ max: u.readUInt16LE(0xd69a4 + 4 * p), def: u.readUInt16LE(0xd69a4 + 4 * p + 2) });
const osName = (p) => (p < 255 ? str(u.readUInt32LE(0xce4b4 + 4 * p)).replace(/ {2,}/g, ' ').trim() : '');
// NRPN -> parameter (0-1043): the OS sends a parameter with the last NRPN that maps to it; it takes every one
const NRPN = new Map(), NRPN_ALSO = new Map();
for (let n = 0; n < 1044; n++) {
  const p = u.readUInt16LE(0xdf4c4 + 2 * n);
  if (p === 255) continue;
  if (NRPN.has(p)) NRPN_ALSO.set(p, [...(NRPN_ALSO.get(p) || []), NRPN.get(p)]);
  NRPN.set(p, n);
}
const CC = new Map();
for (let c = 0; c < 127; c++) { const p = u.readUInt16LE(0xdfcf0 + 2 * c); if (p !== 255) CC.set(p, c); } // the map 0x80011374: CCs 0-126, last wins
if (str(0x9d0cdae0) !== 'Osc 1  Freq' || NRPN.get(0) !== 0 || NRPN.get(232) !== 171 || CC.get(0) !== 20) throw new Error('the OS tables moved');

// ------------------------------------------------------------------ the display routine in unicorn
const A = (p) => EDIT + 2 * p;
const jobs = [];
for (let p = 0; p < 256; p++) jobs.push({ p, max: descriptor(p).max });
const LFO_SYNC = [53, 54, 55, 56].map((p) => jobs.push({ p, max: 150, poke: [[A(p + 16), 1, 2]] }) - 1);
const SEQ_PITCH = [140, 156, 172, 188].map((p, k) => jobs.push({ p, max: descriptor(p).max, poke: [[A(111 + k), 1, 2]] }) - 1);
const POLY = [256, 320].map((p) => jobs.push({ p, max: 255 }) - 1);
const POLY_TIE = jobs.push({ p: 256, max: 0, poke: [[A(256), 128, 2]] }) - 1;
const POLY_TIE_VEL = jobs.push({ p: 320, max: 0, poke: [[A(256), 128, 2]] }) - 1;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rev2-'));
fs.writeFileSync(path.join(tmp, 'p.json'), JSON.stringify(jobs));
execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/rev2_emu.py'), SYX, 'display', path.join(tmp, 'p.json'), path.join(tmp, 'd.json')]);
const D = JSON.parse(fs.readFileSync(path.join(tmp, 'd.json'), 'utf8'));
// the globals: 0-41 (the setter takes 0-40)
const GN = 42;
fs.writeFileSync(path.join(tmp, 'g.json'), JSON.stringify(Array.from({ length: GN }, (_, g) => [g, g < 34 ? u.readUInt16LE(0xd68fc + 4 * g) : 0])));
execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/rev2_emu.py'), SYX, 'globals', path.join(tmp, 'g.json'), path.join(tmp, 'gd.json')]);
const GD = JSON.parse(fs.readFileSync(path.join(tmp, 'gd.json'), 'utf8'));
fs.rmSync(tmp, { recursive: true, force: true });
const DISPLAY = D.slice(0, 256);

// ------------------------------------------------------------------ groups: the OS's program view (0x9D0CEA54 ...)
const title = (s) => s.toLowerCase().replace(/(^|[\s/-])(\w)/g, (m, a, b) => a + b.toUpperCase()).replace('Low-Pass', 'Low-Pass').replace('Lfo', 'LFO');
const HEADS = Array.from({ length: 18 }, (_, i) => str(u.readUInt32LE(0xcea54 + 4 * i)));
if (HEADS[0] !== 'OSCILLATOR 1' || HEADS[17] !== 'ARPEGGIATOR/SEQUENCER') throw new Error('the program view moved');
const FIXED = ['Mod Wheel', 'Pressure', 'Breath', 'Velocity', 'MIDI Foot']; // 0x9D0B4950's jump table 0x9D0B4F30
function place(p) {
  const name = osName(p);
  if (p <= 7 || p === 10 || p === 11 || p === 12 || p === 13 || p === 17) return [p === 17 ? 'Oscillator 1' : `Oscillator ${(p % 2) + 1}`, name];
  if ([14, 15, 16, 21].includes(p)) return ['Mixer', name];
  if ([22, 23, 24, 25, 26].includes(p)) return ['Low-Pass Filter', name];
  if (p >= 30 && p <= 52) { const k = p < 32 ? 2 : (p - 32) % 3; return [['Filter Envelope', 'Amp Envelope', 'Aux Envelope'][k], name]; }
  if ([8, 9, 18, 19].includes(p)) return ['Glide', name];
  if (p >= 53 && p <= 76) return [`LFO ${((p - 53) % 4) + 1}`, name];
  if (p >= 77 && p <= 100) { const k = (p - 77) % 8; return [`Mod ${k + 1}`, name]; }
  if (p >= 101 && p <= 110) return [FIXED[(p - 101) >> 1], name];
  if (p >= 115 && p <= 121) return ['Effects', name];
  if ([122, 123, 124, 208].includes(p) || (p >= 126 && p <= 129)) return ['Unison', name];
  if (p === 27) return ['Amp Envelope', name];
  if ([20, 28, 29, 209].includes(p)) return ['Misc Parameters', name];
  if (p >= 130 && p <= 136) return ['Arpeggiator', name];
  if (p >= 137 && p <= 139 || (p >= 111 && p <= 114)) return ['Sequencer', name];
  if (p >= 140 && p <= 203) return ['Gated Sequencer', name];
  // program-level: layer A's bytes (the OS reads A/B Mode, Split Point and the edit layer from layer A only)
  if (p === 231) return ['Program', 'A/B Mode'];
  if (p === 232) return ['Program', 'Split Point'];
  // named from what the OS does with them: the format the load upgrades from (0x9D0C3B2C writes 3); the layer being
  // edited (0x9D0A4AD4 stores 0 / 1 / 2 there with the global Save Edit B on, the program load 0x9D09FEEC restores it)
  if (p === 233) return ['Program', 'Format Version'];
  if (p === 230) return ['Program', 'Edit Layer'];
  return null;
}
if (title('LOW-PASS FILTER') !== 'Low-Pass Filter') throw new Error('title');
// values the OS shows as numbers but the panel shows by lit buttons (User's Guide 1.2.4: the Stack A+B and Split A|B
// buttons; the Edit Layer B button and its Link mode); the edit layer's texts as the main screen shows them
// ("Layer A: ", "Layer B: ", "LayerAB: " 0x9D0E1CD8)
const NAMED_VALUES = { 231: ['Off', 'Stack A+B', 'Split A|B'], 230: ['Layer A', 'Layer B', 'LayerAB'] };

const LISTS = [];
const listKey = new Map();
function kindOf(texts) {
  if (texts.every((t, v) => t === String(v))) return ['n'];
  for (const off of [50, 127, 12]) if (texts.every((t, v) => t === String(v - off) || t === `+${v - off}`)) return ['o', off, texts.some((t) => t.startsWith('+')) ? 1 : 0];
  const key = JSON.stringify(texts);
  if (!listKey.has(key)) { listKey.set(key, LISTS.length); LISTS.push(texts); }
  return ['L', listKey.get(key)];
}
const listOf = (texts) => kindOf(texts)[1];

// ------------------------------------------------------------------ what OS 1.2.5 does with the parameters it keeps without a name
// re/sequential/rev2/ghscripts/EditArgs.java (after DecompAll.java) lists every load and store in the whole OS that
// falls in the edit buffer, its copies or the descriptor table, and every call of the getter 0x9D0CACAC, the setter
// 0x9D0CBD6C, the step setter 0x9D0CC714, the limit 0x9D0CAE74, the change handler 0x9D0CB840, the MIDI send 0x9D0CB554,
// the voice event 0x9D0CACE8 and the display routine 0x9D0BF24C, with the parameter numbers each can take;
// tools/sequential/rev2_refs.mjs --narrow reads it. Outside the bulk loops none reaches the parameters below but what
// each says.
const BULK = 'otherwise only the bulk loops reach it (the Basic Program 0x9D0CA9C0, the receive clamp 0x9D0CAEB0, the program load / store 0x9D0C47DC / 0x9D0C519C, the layer load 0x9D0C453C, the layer copy / swap loops 0x9D0CBF70 / 0x9D0CBFF8 / 0x9D0CC0BC / 0x9D0CC268 / 0x9D0D90E8, the dump packer / unpacker)';
const VOICE = 'sent with parameters 0-209 to the voice processor at every program load and change (0x9D0E3D18 / 0x9D0CACE8: (parameter << 16) | value words on SPI1), whose program (0x9D08C000-0x9D09F600, 7.9 bits a byte) is compressed or encrypted: what it does with it is not readable';
const why = (p) => {
  if (p === 125 || (p >= 204 && p <= 207)) return `no name (0x9D0CE4B4 has none), NRPN, CC or panel control; never shown or read by the Main OS; ${VOICE}; ${BULK}`;
  if (p === 210) return 'NRPN 164 (the manual\'s Seq Start/Stop): the play state 0x9D0ABCC4 takes it before the setter: with Seq Type on Poly Step 0 stops and 1 starts the sequence, nothing is stored; nothing else reads it; ' + BULK;
  if (p >= 211 && p <= 229) return `no name, NRPN, CC or panel control; never shown, read or sent to the voice processor (the voice sends stop at 209); ${BULK}`;
  if (p === 234) return 'no name, NRPN, CC or panel control; never shown or read; the Prophet \'08 / Mopho / Tetra program import (0x9D0B6BD0) writes the imported program\'s byte 117 there (the Tetra\'s editor byte); ' + BULK;
  if (p === 255) return 'the "no parameter" entry: where the NRPN and CC tables point for none (0x9D0DF4C4, 255); the display routine shows nothing for it (0x9D0BF24C returns at once)';
  return '?';
};
const KEPT_PARAMS = [125, 204, 205, 206, 207, ...Array.from({ length: 20 }, (_, i) => 210 + i), 234, 255];

const rows = [];
const kept = [];
for (let p = 0; p < 256; p++) {
  if (p >= 235 && p <= 254) continue; // the name
  const d = descriptor(p);
  if (KEPT_PARAMS.includes(p)) { kept.push([p, NRPN.get(p) ?? null, d.max, d.def, why(p)]); continue; }
  const at = place(p);
  if (!at) throw new Error(`parameter ${p} has no place`);
  const texts = NAMED_VALUES[p] && DISPLAY[p].every((t, v) => t === String(v)) ? NAMED_VALUES[p] : DISPLAY[p];
  rows.push([p, NRPN.has(p) ? NRPN.get(p) : null, at[1], at[0], d.def, d.max, ...kindOf(texts)]);
}
const NAME_DEFAULT = String.fromCharCode(...Array.from({ length: 20 }, (_, i) => descriptor(235 + i).def));
const DESCRIPTOR = { max: Array.from({ length: COUNT }, (_, p) => descriptor(p).max), def: Array.from({ length: COUNT }, (_, p) => descriptor(p).def) };
// the poly step sequencer: note lane k (0-5) step s (0-63) parameter 256 + 128k + s, its velocity 320 + 128k + s
// (0x9D0BF24C, 0x9D0D8BA4 / 0x9D0D8BF4); NRPN = parameter + 20 (276-1043)
for (let k = 0; k < 6; k++) for (let s = 0; s < 64; s++) {
  if (NRPN.get(256 + 128 * k + s) !== 276 + 128 * k + s || NRPN.get(320 + 128 * k + s) !== 340 + 128 * k + s) throw new Error('poly sequencer NRPNs');
}
const POLY_LISTS = { note: listOf(D[POLY[0]]), velocity: listOf(D[POLY[1]]), tie: D[POLY_TIE][0], tieVelocity: D[POLY_TIE_VEL][0] };
// texts that depend on other values: LFO Freq with its LFO Sync on; a gated track's steps with the track's destination
// on an oscillator pitch (1-3: Osc1 / Osc2 / OscAll Freq); FX Param 1 / 2's names by FX Type (0x9D0B57F0)
const DEPENDENT = {
  lfoSync: listOf(D[LFO_SYNC[0]]),
  seqPitch: SEQ_PITCH.map((i) => listOf(D[i])),
  fxParam1: ['FX Param 1', 'Delay Time', 'Delay Time', 'BBD Time', 'Chorus Rate', 'Phaser Rate', 'Phaser Rate', 'Phaser Rate', 'Flanger Rate', 'Flanger Rate', 'Reverb Time', 'RingMod Tune', 'Dist Gain', 'Cutoff'],
  fxParam1Sync: 'Sync Time',
  fxParam2: ['FX Param 2', 'Delay Feedback', 'Delay Feedback', 'BBD Feedback', 'Chorus Depth', 'Phaser Depth', 'Phaser Depth', 'Phaser Depth', 'Flanger Depth', 'Flanger Depth', 'Reverb Tone', 'RingMod Key Track', 'Dist Tone', 'Resonance'],
};
for (const k of LFO_SYNC.slice(1)) if (JSON.stringify(D[k]) !== JSON.stringify(D[LFO_SYNC[0]])) throw new Error('LFO sync texts differ');
for (const s of ['Delay Time', 'BBD Time', 'Chorus Rate', 'Phaser Rate', 'Flanger Rate', 'Reverb Time', 'RingMod Tune', 'Dist Gain', 'Delay Feedback', 'BBD Feedback', 'Chorus Depth', 'Phaser Depth', 'Flanger Depth', 'Reverb Tone', 'RingMod Key Track', 'Dist Tone', 'Resonance', 'Sync Time']) {
  if (!u.includes(Buffer.from(`${s}\0`))) throw new Error(`no "${s}" in the OS`);
}

// ------------------------------------------------------------------ globals
const MENU = Array.from({ length: 36 }, (_, i) => str(u.readUInt32LE(0xe209c + 4 * i)).replace(/^\)+/, ''));
const MENU_GLOBAL = Array.from({ length: 27 }, (_, i) => u[0xe1e94 + i]);
const G_NRPN = new Map();
for (let n = 4096; n < 4138; n++) { const g = u.readUInt16LE(0xdf46c + 2 * (n - 4096)); if (g !== 255 && !G_NRPN.has(g)) G_NRPN.set(g, n); }
const globalRange = (g) => ({ max: u.readUInt16LE(0xd68fc + 4 * g), def: u.readUInt16LE(0xd68fc + 4 * g + 2) });
// the 0E reply carries globals 0-33, one byte each (0x9D0ABCC4); 10, 28, 29 are in no menu and have no NRPN; 30-33
// have NRPNs (4127-4130) but no menu item; 34-40 (wheel calibration and internal state) are not in the reply
const GLOBALS = [];
for (let g = 0; g < 34; g++) {
  const item = MENU_GLOBAL.indexOf(g);
  const r = globalRange(g);
  GLOBALS.push([g, G_NRPN.get(g) ?? null, item >= 0 ? MENU[item] : null, item, r.def, r.max, GD[String(g)]]);
}
// the alternative tunings: the global display shows "N. " and the scale's name from the tuning store; scale 1 is the
// built-in equal temperament, 2-17 the 16 alternative tunings (User's Guide Appendix C)
if (GD['16'][0] !== '1. ' || MENU[20] !== 'Alt. Tunings') throw new Error('tunings');

const out = `// Generated by tools/sequential/rev2_extract.mjs from the Prophet Rev2 Main OS 1.2.5 (and the User's Guide 1.2.4 where
// the panel shows a value by its lit buttons): do not edit by hand. PROGRAM rows (layer A's parameter = byte; layer B at
// byte + 1024, NRPN + 2048): [parameter, NRPN or null, label, group, default, max, kind, ...] with kind 'n' (0..max), 'o'
// (minus an offset, +sign if shown) or 'L' (an index into LISTS: the Rev2's own texts for 0..max). DESCRIPTOR: each
// parameter's maximum and default (0-1023 of a layer); NRPN_ALSO: the other NRPNs the OS takes for a parameter; CC:
// parameter -> CC; POLY: the poly sequencer's lists; DEPENDENT: texts that depend on other values; GLOBALS rows:
// [global, NRPN, menu name, menu item, default, max, texts]; KEPT: [parameter, NRPN, max, default, what the OS does].
export const LISTS = ${JSON.stringify(LISTS)};
export const PROGRAM = [
${rows.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
export const NAME_DEFAULT = ${JSON.stringify(NAME_DEFAULT)};
export const DESCRIPTOR = ${JSON.stringify(DESCRIPTOR)};
export const NRPN_ALSO = ${JSON.stringify(Object.fromEntries(NRPN_ALSO))};
export const CC = ${JSON.stringify(Object.fromEntries([...CC].sort((a, b) => a[0] - b[0])))};
export const POLY = ${JSON.stringify(POLY_LISTS)};
export const DEPENDENT = ${JSON.stringify(DEPENDENT)};
export const GLOBALS = [
${GLOBALS.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
/** Parameters of each layer OS 1.2.5 keeps without a name, with what it does with them (none is shown or has an effect
 * the Main OS shows): kept as read. [parameter, NRPN or null, max, default, what the OS does] */
export const KEPT = [
${kept.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
`;
fs.writeFileSync(path.join(ROOT, 'js/devices/defs/dsi-rev2-data.js'), out.replace(/\r?\n/g, '\r\n'));
console.log(rows.length, 'parameters per layer,', LISTS.length, 'lists,', kept.length, 'kept:', kept.map((s) => s[0]).join(' '), '| globals', GLOBALS.length);
