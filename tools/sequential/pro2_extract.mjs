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
    419: ['Sequencer', 'Envelope Trigger per Step'], 420: ['Sequencer', 'Envelope Trigger per Step (arpeggiator)'], 421: ['Sequencer', 'Restart'],
    280: ['Program', 'Format Version'] };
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
  if (b >= 462 && b < 478) return ['Sequencer Tracks', `Track ${b - 461} Reset`];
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

// ------------------------------------------------------------------ what OS 1.4.0.1 does with the bytes it keeps without a name
// Every call of the parameter getter 0x9D02D750, setter 0x9D02DA6C, step setter 0x9D02DCCC and display routine
// 0x9D001E4C in the whole OS followed back to the numbers it can take (re/sequential/pro2/ghscripts/ParamArgs.java),
// every fixed and gp-relative edit-buffer address and the 22 places that take the buffer's base: none of these bytes is
// shown, sent as MIDI or read by the Main OS but 426-429 (the track page's soft keys 3 and 4) and 280 (the format);
// they go with the program (dumps, flash) and every word goes to the voice processor by number at each program load
// (0x9D03100C) and with each change (0x9D02DA6C), whose own program (0x9D049230, 48 814 words sent over SPI4 by
// 0x9D030764) is compressed or encrypted from 0x9D050000 (7.9 bits a byte): what it does with them is not readable.
const VOICE = 'every word goes to the voice processor by number (0x9D03100C at each program load), whose program is not readable';
const why = (b, n) => {
  if (b === 275) return `NRPN ${n} (not in the manual): the Main OS stores it (0x9D02DA6C) and forwards it to the voice processor; never shown or read by the Main OS (no getter call, display, CC or knob); ${VOICE}`;
  if (b === 426 || b === 427) return `one bit per track (${b === 426 ? '1-8' : '9-16'}, bit = track - ${b === 426 ? 1 : 9}): toggled by the track select page's soft key 3 (0x9D00BED8, key 0x3D: 0x9D038DF8 / 0x9D038E58), which has no label on that page (0x9D01A0B8 draws soft keys 1, 2 and 4 only); nothing else in the Main OS reads it (no display, no effect it shows); ${VOICE}`;
  if (b === 511) return 'maximum 0: the OS\'s "no parameter" entry, where its NRPN, CC and destination tables point for none (0x1FF)';
  if (b === 510) return `after the step on / rest bits (478-509): ${VOICE}; no NRPN, never shown or read by the Main OS`;
  return `no name, NRPN, CC or knob; never shown or read by the Main OS; ${VOICE}`;
};

const rows = [];
const kept = [];
for (let b = 0; b < 512; b++) {
  if (b >= 378 && b < 398) continue; // the name
  if (b >= 430 && b < 462) continue; // track 1's step slews: the step grids
  if (b >= 478 && b < 510) continue; // step on / rest bits: the step grids
  if (b === 428 || b === 429) continue; // track mutes: one bit per track (the definition's Track N Mute)
  const d = descriptor(b);
  const at = place(b, d.name);
  if (!at) { kept.push([b, NRPN.get(b) ?? null, d.max, d.def, why(b, NRPN.get(b))]); continue; }
  rows.push([b, NRPN.has(b) ? NRPN.get(b) : null, at[1], at[0], d.def, d.max, ...kindOf(named(DISPLAY[b], NRPN.get(b)))]);
}
// the step data: values 512-767, slew or velocity / tie 768-1023, track 1's slews 430-461 and the on / rest bits 478-509
const STEP = {
  note: kindOf(DISPLAY[512]), value: kindOf(DISPLAY[528]), slew1: kindOf(DISPLAY[430]), slewTie: kindOf(DISPLAY[784]), tie1: kindOf(DISPLAY[768]),
  defaults: Array.from({ length: 1024 }, (_, p) => descriptor(p).def).slice(430, 1024),
};
const NAME_DEFAULT = String.fromCharCode(...Array.from({ length: 20 }, (_, i) => descriptor(378 + i).def));
// every parameter's maximum and default (the receive clamp 0x9D02D9DC: over the maximum -> the default)
const DESCRIPTOR = { max: Array.from({ length: 1024 }, (_, p) => descriptor(p).max), def: Array.from({ length: 1024 }, (_, p) => descriptor(p).def) };
// what the parameter setter 0x9D02DA6C (its clamp 0x9D02D954) and the sequencer allow beyond the maximum
const LIMITS = {
  276: { min: 30, why: 'the setter makes 0-29 30 (0x9D02D954)' },
  398: { values: [0, 185], why: 'the setter turns any other value into the default 185 (0x9D02D954): Notes Off / On on the track page' },
  ...Object.fromEntries(Array.from({ length: 16 }, (_, t) => [462 + t, { min: 1, why: 'the number of steps the track plays: the sequencer divides by it (0x9D037F70, 0x9D0384C8: a 0 traps, teq 7)' }])),
};
// the track mutes: bit (track - 1) of 428 (tracks 1-8) and 429 (9-16), "Mute: On / Off" on the track page (0x9D038800)
const MUTE = { bytes: [428, 429], texts: [str(0x9d03dcf8 + 12), str(0x9d03dcc0)] };

// ------------------------------------------------------------------ the globals (172 words at 0xA0007368; the 0E reply sends each one's low byte)
// The global menu: entry k shows global GMENU[k] (0x9D042F24; 172 = an action) under the name in the menu list
// 0x9D042F50 (k + 9: entries 0-8 are the debug menu's); the descriptors 0x9D045438 {max, default}; NRPN 1024 + n ->
// global (0x9D04493C, through 0x9D02B13C); each value's text from the global display 0x9D002544 (run in unicorn).
const gdesc = (g) => { const r = u.subarray(0x45438 + 12 * g, 0x45438 + 12 * g + 12); return { max: r.readUInt16LE(0), def: r.readUInt16LE(2) }; };
const GNRPN = new Map();
for (let n = 0; n < 171; n++) { const g = u.readUInt16LE(0x4493c + 2 * n); if (!GNRPN.has(g)) GNRPN.set(g, 1024 + n); } // (the table's last entry, 1195, is a filler 0)
const menuName = (k) => str(u.readUInt32LE(0x42f50 + 4 * (k + 9)));
const GMENU = [];
for (let k = 0; u[0x42f24 + k] !== 172; k++) GMENU.push([u[0x42f24 + k], menuName(k)]);
// the calibration points Calibrate Sliders / Calibrate Wheels store (0x9D003EA0, 0x9D00412C), named from their prompts
const CAL = { 22: 'to set low point on Slider 1', 24: 'to set high point on Slider 1', 23: 'to set low point on Slider 2', 25: 'to set high point on Slider 2',
  28: 'to set low point for Pitch Wheel', 27: 'to set mid point for Pitch Wheel', 26: 'to set high point for Pitch Wheel', 30: 'to set low point for Mod Wheel', 29: 'to set high point for Mod Wheel' };
const calName = (g) => { const m = CAL[g].match(/(low|mid|high) point (?:on|for) (.+)$/); return `${m[2]} ${m[1][0].toUpperCase()}${m[1].slice(1)} Point`; };
const GGROUP = (g) => ([0, 1, 42].includes(g) ? 'Tuning' : (g >= 2 && g <= 11) || g === 40 || g === 41 ? 'MIDI' : g === 171 ? 'Arpeggiator'
  : [12, 13, 14, 39].includes(g) ? 'Panel' : g >= 15 && g <= 18 ? 'Pedals' : g >= 19 && g <= 21 ? 'Keyboard' : g >= 31 && g <= 38 ? 'CV' : 'Calibration');
const gtmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pro2g-'));
const shown = [...GMENU.map(([g]) => g), ...Object.keys(CAL).map(Number)];
fs.writeFileSync(path.join(gtmp, 'g.json'), JSON.stringify(shown.map((g) => [g, gdesc(g).max])));
execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/pro2_emu.py'), SYX, 'globals', path.join(gtmp, 'g.json'), path.join(gtmp, 'gd.json')]);
const GDISPLAY = JSON.parse(fs.readFileSync(path.join(gtmp, 'gd.json'), 'utf8'));
fs.rmSync(gtmp, { recursive: true, force: true });
const gkind = (texts) => {
  if (texts.every((t, v) => t === String(v))) return ['n'];
  for (const off of [12, 50, 127]) if (texts.every((t, v) => t === String(v - off) || t === `+${v - off}`)) return ['o', off, texts.some((t) => t.startsWith('+')) ? 1 : 0];
  return ['T', texts.map((t) => t.trim())];
};
const GLOBAL_ROWS = [
  ...GMENU.map(([g, name]) => [g, GNRPN.get(g) ?? null, name, GGROUP(g), gdesc(g).def, gdesc(g).max, ...gkind(GDISPLAY[g])]),
  ...Object.keys(CAL).map(Number).sort((a, b) => a - b).map((g) => [g, GNRPN.get(g) ?? null, calName(g), 'Calibration', gdesc(g).def, gdesc(g).max, 'n']),
];
// the hotkeys: 4 sets of 16, program (0-98) at 43 + 16 set + key, bank (0-7) at 107 + 16 set + key (0x9D02F220 /
// 0x9D02F1F0), NRPN 1046-1173; shown as "Set n", "Hotkey n", "Bank", "Program" (0x9D0237D0); their own dump 5D -> 5C
// (0x9D02D13C sends the 128 words; 0x9D02D188 takes them: a program over 98 or a bank over 8 becomes 0)
const HOTKEYS = { program: 43, bank: 107, sets: 4, keys: 16, nrpn: GNRPN.get(43), texts: { set: str(0x9d044394).trim(), hotkey: str(0x9d044678).trim(), program: str(0x9d044680), bank: str(0x9d044688) } };

const out = `// Generated by tools/sequential/pro2_extract.mjs from the Pro 2 Main OS 1.4.0.1 and the Operation Manual 1.2: do not
// edit by hand. PROGRAM rows: [byte, NRPN or null, label, group, default, max, kind, ...] with kind 'n' (the number 0..max),
// 'o' (the number minus an offset, +sign if the OS shows one) or 'L' (an index into LISTS: the Pro 2's own texts for
// 0..max). STEP: the kinds of the step data; STEP.defaults the OS's defaults of bytes 430-1023. DESCRIPTOR: every
// parameter's maximum and default; LIMITS: what the setter and the sequencer allow beyond the maximum; MUTE: the track
// mute bits and their texts.
export const LISTS = ${JSON.stringify(LISTS)};
export const PROGRAM = [
${rows.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
export const STEP = ${JSON.stringify(STEP)};
export const NAME_DEFAULT = ${JSON.stringify(NAME_DEFAULT)};
export const DESCRIPTOR = ${JSON.stringify(DESCRIPTOR)};
export const LIMITS = ${JSON.stringify(LIMITS)};
export const MUTE = ${JSON.stringify(MUTE)};
/** The globals the Pro 2 shows (its global menu, in its order) and the calibration points: [global, NRPN or null, name,
 * group, default, max, kind, ...] with kind 'n', 'o' (offset, +sign) or 'T' (the texts for 0..max). */
export const GLOBALS = [
${GLOBAL_ROWS.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
export const HOTKEYS = ${JSON.stringify(HOTKEYS)};
/** Bytes OS 1.4.0.1 keeps without a name, with what it does with them (none is shown or has an effect the Main OS
 * shows): kept as read. [byte, NRPN or null, max, default, what the OS does] */
export const KEPT = [
${kept.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
`;
fs.writeFileSync(path.join(ROOT, 'js/devices/defs/dsi-pro2-data.js'), out.replace(/\r?\n/g, '\r\n'));
console.log(rows.length, 'parameters,', LISTS.length, 'lists,', kept.length, 'kept bytes:', kept.map((s) => s[0]).join(' '));
