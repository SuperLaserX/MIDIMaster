// Builds js/devices/defs/oberheim-ob6-data.js from the Oberheim OB-6's own Main OS 1.8.0 (OB6_Main_1.8.0.syx, a PIC32MZ
// image at 0x9D000000, its 16-byte header included; the Prophet-6's OS at other addresses): the 896 program parameters
// (a program is the edit buffer's words at 0x80000280, one byte each in a dump: the packer 0x9D0BF65C), each one's
// maximum and default (the range table 0x9D0B5070, {max, default} per parameter), NRPN (the NRPN -> parameter table
// 0x9D0BCFD4, 104 = none; CCs 0x9D0BD7D8, knobs 0x9D0C5024), the globals' NRPNs (0x9D0BCF7C) and every text the OB-6
// shows: the LED texts of the program parameters it displays (its pointer lists: oscillator notes 0x9D0B4D8C, portamento
// modes 0x9D0B4C2C, key modes 0x9D0B4C54, effect types 0x9D0B4FAC, effect sync 0x9D0B4F4C, LFO sync 0x9D0B4EF8; unison
// voices from the display code 0x9D09C5A4) and of every global value (its global display 0x9D0B1E48 run by
// tools/sequential/ob6_emu.py). Names: the OB-6 Operation Manual 1.2 (its NRPN table, checked here against the OS's;
// its panel labels), the OS 1.6.6 addendum; the manual's names for values the panel shows by LEDs (filter track, LFO
// shape and pulse width, arpeggiator, clock value).
//
//   node tools/sequential/ob6_extract.mjs [OB6_Main_1.8.0.syx]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { unpackOs } from './check_dsi_tables.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYX = process.argv[2] || path.join(ROOT, 're/sequential/ob6/fw/OB6_Main_1.8.0.syx');
const u = unpackOs(fs.readFileSync(SYX));
const B = 0x9d000000;
const COUNT = 896;
const NONE = 104;
const RANGES = 0x9d0b5070 - B, NRPNS = 0x9d0bcfd4 - B, CCS = 0x9d0bd7d8 - B, KNOBS = 0x9d0c5024 - B;
const GLOBAL_NRPNS = 0x9d0bcf7c - B, GLOBAL_RANGES = 0x9d0b4fe4 - B, STEP_TICKS = 0x9d0c53f8 - B;
const str = (a) => { a -= B; let s = ''; for (let i = a; i < a + 12 && u[i]; i++) s += String.fromCharCode(u[i]); return s; };
const list = (a, n) => Array.from({ length: n }, (_, i) => str(u.readUInt32LE(a - B + 4 * i)));
export const range = (p) => ({ max: u.readUInt16LE(RANGES + 4 * p), def: u.readUInt16LE(RANGES + 4 * p + 2) });
const NRPN = new Map();
for (let n = 0; n < 1024; n++) { const p = u.readUInt16LE(NRPNS + 2 * n); if (p !== NONE && !NRPN.has(p)) NRPN.set(p, n); }
const CC = new Set(Array.from({ length: 128 }, (_, c) => u.readUInt16LE(CCS + 2 * c)));
const KNOB = new Set(Array.from({ length: 39 }, (_, k) => u.readUInt16LE(KNOBS + 2 * k)));
const GLOBAL_NRPN = new Map();
for (let n = 1024; n < 1058; n++) { const g = u.readUInt16LE(GLOBAL_NRPNS + 2 * (n - 1024)); if (g !== NONE) GLOBAL_NRPN.set(g, n); }
const globalRange = (g) => ({ max: u.readUInt16LE(GLOBAL_RANGES + 4 * g), def: u.readUInt16LE(GLOBAL_RANGES + 4 * g + 2) });

// ------------------------------------------------------------------ the OS's LED texts
const trim = (t) => t.trim();
const OS = {
  notes: list(0x9d0b4d8c, 61).map(trim), // the oscillator frequencies 0-60 (the list goes on to C 6; entry 61 reads "Db4", never shown)
  glide: list(0x9d0b4c2c, 4).map(trim), keyMode: list(0x9d0b4c54, 6).map(trim), fx: list(0x9d0b4fac, 14).map(trim),
  fxSync: list(0x9d0b4f4c, 11).map(trim), lfoSync: list(0x9d0b4ef8, 18).map(trim),
  unison: [...['1', '2', '3', '4', '5', '6'], str(0x9d0c53b4)], // the display shows value + 1, "CHD" for 6 (0x9D09C5A4)
};
if (OS.fx.join() !== 'OFF,BBD,DDL,CHO,PH1,PH2,PH3,RIN,FL1,FL2,HAL,ROO,PLA,SPR' || OS.unison[6] !== 'CHD' || OS.notes[60] !== 'C 5') throw new Error('the OS lists moved');
const withName = (texts, names) => texts.map((t, i) => (!names[i] ? t : names[i].toUpperCase() === t.toUpperCase() ? names[i] : `${names[i]} (${t})`));
const FX_NAMES = ['Off', 'BBD Delay', 'Digital Delay', 'Chorus', 'Phaser 1', 'Phaser 2', 'Phaser 3', 'Ring Mod', 'Flanger 1', 'Flanger 2', 'Hall Reverb', 'Room Reverb', 'Plate Reverb', 'Spring Reverb'];
const LIST = {
  offOn: ['Off', 'On'],
  notes: OS.notes,
  glide: withName(OS.glide, ['Fixed Rate', 'Fixed Time', 'Fixed Rate A', 'Fixed Time A']),
  keyMode: withName(OS.keyMode, ['Low', 'High', 'Last', 'Low Retrigger', 'High Retrigger', 'Last Retrigger']),
  fxA: withName(OS.fx.slice(0, 10), FX_NAMES), fxB: withName(OS.fx, FX_NAMES),
  fxSync: OS.fxSync, unison: OS.unison,
  // the filter's TRACK LEDs (0x9D09D204: 1 lights one, 2 the other; the manual's Off / Half / Full)
  track: ['Off', 'Half', 'Full'],
  // the LFO's shape LEDs (0x9D09D624: one of five; the panel's SINE ... RANDOM)
  lfoShape: ['Sine', 'Sawtooth', 'Reverse Sawtooth', 'Square', 'Random'],
  // the LFO's PULSE WIDTH 1 / 2 LEDs (0x9D09D624: 1 lights one, 2 the other, 3 both)
  lfoPw: ['Off', 'PW 1', 'PW 2', 'PW 1 + 2'],
  arpMode: ['Up', 'Down', 'Up + Down', 'Random', 'Assign'],
  octaves: ['1 Octave', '2 Octaves', '3 Octaves'],
  // the manual's names in the order of the OS's step lengths (0x9D0C53F8: 48, 24, 18, 12, 12, 8, 6, 6, 4, 3 clock ticks
  // at 24 a quarter note; 0x9D0C540C the gate, half of it): value 2 is the dotted eighth (18 ticks), 3 the eighth; the
  // manual's table lists them the other way round (as the Prophet-6's)
  value: ['Half', 'Qtr', '8th D', '8th', '8th S', '8th T', '16th', '16th S', '16th T', '32nd'],
};
const ticks = Array.from({ length: 10 }, (_, i) => u.readUInt16LE(STEP_TICKS + 2 * i));
if (ticks.join() !== '48,24,18,12,12,8,6,6,4,3') throw new Error('the step lengths moved');
const LISTS = [];
const listIndex = new Map();
const L = (name) => { if (!listIndex.has(name)) { listIndex.set(name, LISTS.length); LISTS.push(LIST[name]); } return ['L', listIndex.get(name)]; };

// ------------------------------------------------------------------ the program parameters: [group, label, kind, manual NRPN]
// the manual 1.2's NRPN is given where it names the parameter, and checked against the OS's table below
const N = ['n'];
const S = () => L('offOn');
const P = {
  0: ['VCO 1', 'Frequency', L('notes'), 0], 3: ['VCO 1', 'Shape', N, 3], 5: ['VCO 1', 'Pulse Width', N, 4], 11: ['VCO 1', 'Sync', S(), 1],
  1: ['VCO 2', 'Frequency', L('notes'), 5], 2: ['VCO 2', 'Detune', N, 6], 4: ['VCO 2', 'Shape', N, 8], 6: ['VCO 2', 'Pulse Width', N, 9],
  13: ['VCO 2', 'Low Freq', S(), 10], 12: ['VCO 2', 'Keyboard', S(), 11],
  7: ['Mixer', 'VCO 1', N, 2], 8: ['Mixer', 'VCO 2', N, 7], 9: ['Mixer', 'Sub Octave', N, 27], 10: ['Mixer', 'Noise', N, 32],
  16: ['Portamento', 'Portamento', S(), 29], 14: ['Portamento', 'Rate', N, 30], 15: ['Portamento', 'Mode', L('glide'), 28],
  19: ['Filter', 'Frequency', N, 45], 20: ['Filter', 'Resonance', N, 46], 23: ['Filter', 'Mode', N, 49], 26: ['Filter', 'BP', S(), 50],
  21: ['Filter', 'Track', L('track'), 47],
  35: ['Filter Envelope', 'Attack', N, 78], 37: ['Filter Envelope', 'Decay', N, 79], 39: ['Filter Envelope', 'Sustain', N, 80], 41: ['Filter Envelope', 'Release', N, 81],
  29: ['Filter Envelope', 'Amount', N, 77], 22: ['Filter Envelope', 'Velocity', S(), 48],
  36: ['Loudness Envelope', 'Attack', N, 67], 38: ['Loudness Envelope', 'Decay', N, 68], 40: ['Loudness Envelope', 'Sustain', N, 69], 42: ['Loudness Envelope', 'Release', N, 70],
  31: ['Loudness Envelope', 'Amount', N, 66], 43: ['Loudness Envelope', 'Velocity', S(), 71],
  59: ['LFO', 'Frequency', N, 88], 63: ['LFO', 'Initial Amt', N, 89], 62: ['LFO', 'Shape', L('lfoShape'), 90], 61: ['LFO', 'LFO Sync', S(), 91],
  64: ['LFO', 'VCO 1', S(), 93], 65: ['LFO', 'VCO 2', S(), 94], 66: ['LFO', 'Pulse Width', L('lfoPw'), 95], 69: ['LFO', 'Amp', S(), 98],
  67: ['LFO', 'Filtr Freq', S(), 96], 68: ['LFO', 'Filtr Mode', S(), 97],
  77: ['X-Mod', 'Filter Env', N, 143], 78: ['X-Mod', 'VCO 2', N, 144], 79: ['X-Mod', 'VCO 1', S(), 145], 80: ['X-Mod', 'Shape 1', S(), 146], 81: ['X-Mod', 'PW 1', S(), 147],
  82: ['X-Mod', 'Filtr Freq', S(), 148], 83: ['X-Mod', 'Filtr Mode', S(), 149], 88: ['X-Mod', 'Norm - BP', S(), 150],
  70: ['Aftertouch', 'Amount', N, 109], 71: ['Aftertouch', 'VCO 1', S(), 110], 72: ['Aftertouch', 'VCO 2', S(), 111], 73: ['Aftertouch', 'Filtr Freq', S(), 112],
  74: ['Aftertouch', 'Filtr Mode', S(), 113], 75: ['Aftertouch', 'Loudness', S(), 114], 76: ['Aftertouch', 'LFO Amt', S(), 115],
  46: ['Effects', 'On/Off', S(), 135], 58: ['Effects', 'Distortion', N, 64],
  44: ['Effect A', 'Type', L('fxA'), 119], 48: ['Effect A', 'Mix', N, 120], 50: ['Effect A', 'Parameter 1', N, 121], 52: ['Effect A', 'Parameter 2', N, 122],
  54: ['Effect A', 'Clk Sync', S(), 123], 56: ['Effect A', 'Sync Time', L('fxSync'), null],
  45: ['Effect B', 'Type', L('fxB'), 127], 49: ['Effect B', 'Mix', N, 128], 51: ['Effect B', 'Parameter 1', N, 129], 53: ['Effect B', 'Parameter 2', N, 130],
  55: ['Effect B', 'Clk Sync', S(), 131], 57: ['Effect B', 'Sync Time', L('fxSync'), null],
  27: ['Output', 'Prgm Vol', N, 62], 28: ['Output', 'Pan Spread', N, 63], 17: ['Wheels', 'Whl Range', N, 31],
  18: ['Unison', 'Detune', N, 33], 84: ['Unison', 'Unison', S(), 156], 85: ['Unison', 'Voices', L('unison'), 157], 86: ['Unison', 'Key Mode', L('keyMode'), 158],
  97: ['Chord Memory', 'Note 1', ['c'], null], 98: ['Chord Memory', 'Note 2', ['c'], null], 99: ['Chord Memory', 'Note 3', ['c'], null],
  100: ['Chord Memory', 'Note 4', ['c'], null], 101: ['Chord Memory', 'Note 5', ['c'], null], 102: ['Chord Memory', 'Note 6', ['c'], null],
  87: ['Clock', 'BPM', N, 167], 92: ['Clock', 'Value', L('value'), 163],
  91: ['Arpeggiator', 'On/Off', S(), 160], 89: ['Arpeggiator', 'Mode', L('arpMode'), 161], 90: ['Arpeggiator', 'Octaves', L('octaves'), 162],
  // the HOLD button: NRPN 165 (not in the manual); the load turns it off (0x9D0A9EA8), its action 0x9D09E544 latches the keys
  94: ['Arpeggiator', 'Hold', S(), null],
  // the Prophet-6 manual's name for NRPN 168 (the OB-6 manual does not list it): stored, nothing in OS 1.8.0 reads it
  93: ['Sequencer', 'Seq On/Off', S(), null],
  // the RECORD button: NRPN 172 (not in the manual) sets it and the action 0x9D0B04C8 starts / stops step recording with
  // it (0x9D09DA04); the button itself sends NRPN 172 without writing the byte
  95: ['Sequencer', 'Record', S(), null],
  105: ['Program', 'Format Version', N, null],
};
// bytes the OS keeps that no panel control or display shows: kept as read, with what the OS does with them
// (docs/devices/oberheim-ob6.md "Bytes kept as read"). [name, note]
const VP = 'whose own program (0x9D082474, 104 KB sent over SPI1 by 0x9D0C3A58) is compressed or encrypted (7.9 bits a byte from 0x9D088000): what it does with them is not readable';
const FWD = `not shown, no NRPN, CC or knob (tables 0x9D0BCFD4, 0x9D0BD7D8, 0x9D0C5024), never read by the Main OS; forwarded by number to the voice processor at boot (0x9D0AF5F4, 0-103) and at every program load (0x9D0C2A90, 0-92), ${VP}`;
const BOOT_ONLY = 'not shown, no NRPN, CC or knob, never read by the Main OS; the voice processor gets only its default at boot (0x9D0AF5F4 sends 0-103, a load 0-92): unused by OS 1.8.0';
const UNUSED = 'not shown, no NRPN, CC or knob, never read by the Main OS and never forwarded to the voice processor (boot 0-103, loads 0-92): unused by OS 1.8.0';
const KEPT_NOTE = {
  24: ['Unused 24', FWD + ' (the Prophet-6\'s high-pass Keyboard: 0-1 here)'],
  25: ['Unused 25', FWD + ' (the Prophet-6\'s high-pass Velocity; 68 factory programs hold 1)'],
  30: ['Unused 30', FWD + ' (the Prophet-6\'s high-pass Env Amount: 0-1 here)'],
  32: ['Unused 32', FWD], 33: ['Unused 33', FWD], 34: ['Unused 34', FWD], 47: ['Unused 47', FWD],
  60: ['LFO Sync Restart', 'the Prophet-6\'s poly chain LFO restart (its NRPN 99): the OB-6 has no NRPN, CC or knob for it, so its action (0x9D0B04C8: send the voice processor 0x041C0000 and clear the byte) never runs; a poly-chaining OB-6 sends NRPN 16383 = 1 instead (0x9D0AF8A4: the NRPN map\'s "none" for this byte), which an OB-6 ignores (NRPN numbers over 1090); forwarded to the voice processor at boot and load. Range 0-17, default 11'],
  96: ['Unused 96', BOOT_ONLY + ' (the Prophet-6\'s Seq Play Mode, NRPN 171: no NRPN here)'],
  103: ['Unused 103', BOOT_ONLY],
  104: ['None', 'maximum 0: the OS\'s "no parameter" entry, where its NRPN (0x9D0BCFD4), CC (0x9D0BD7D8) and knob (0x9D0C5024) tables point for none'],
  106: ['Unused 106', UNUSED + '; the factory programs hold old values here (0-23)'],
  127: ['Unused 127', UNUSED + '; the factory programs hold old values here (26-100)'],
};
const NAME_AT = 107, NAME_LENGTH = 20, SEQ_AT = 128;

const rows = [], kept = [];
for (let p = 0; p < SEQ_AT; p++) {
  if (p >= NAME_AT && p < NAME_AT + NAME_LENGTH) continue;
  const { max, def } = range(p);
  let n = NRPN.has(p) ? NRPN.get(p) : null;
  if (P[p]) {
    const [group, label, kind, manual] = P[p];
    if (manual != null) {
      // the OS maps the manual's NRPN to this parameter (BPM has two: 164 and the manual's 167)
      if (u.readUInt16LE(NRPNS + 2 * manual) !== p) throw new Error(`parameter ${p} (${label}): the manual's NRPN ${manual} is the OS's parameter ${u.readUInt16LE(NRPNS + 2 * manual)}`);
      n = manual;
    }
    if (kind[0] === 'L' && LISTS[kind[1]].length !== max + 1) throw new Error(`parameter ${p} (${label}): ${LISTS[kind[1]].length} texts for 0..${max}`);
    rows.push([p, n, label, group, def, max, ...kind]);
  } else if (KEPT_NOTE[p]) {
    if (p !== 104 && (n != null || CC.has(p) || KNOB.has(p))) throw new Error(`kept parameter ${p} has a control`);
    kept.push([p, n, max, def, ...KEPT_NOTE[p]]);
  } else throw new Error(`parameter ${p} has no place`);
}
for (let i = 0; i < NAME_LENGTH; i++) if (NRPN.get(NAME_AT + i) !== 236 + i || range(NAME_AT + i).max !== 127) throw new Error('the name moved');
const NAME_DEFAULT = String.fromCharCode(...Array.from({ length: NAME_LENGTH }, (_, i) => range(NAME_AT + i).def)).trimEnd();
// the sequence: 6 note lanes of 64 steps, note lane k at 128 + 128k, its velocities 64 further (NRPN = parameter + 128)
for (let p = SEQ_AT; p < COUNT; p++) if (NRPN.get(p) !== p + 128 || range(p).max !== 255) throw new Error(`step parameter ${p} moved`);
const SEQ_DEFAULTS = Array.from({ length: COUNT - SEQ_AT }, (_, i) => range(SEQ_AT + i).def);

// ------------------------------------------------------------------ globals: the reply's 25, their texts from the OS's global display
const GLOBAL_COUNT = 25;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ob6-'));
fs.writeFileSync(path.join(tmp, 'g.json'), JSON.stringify(Array.from({ length: GLOBAL_COUNT }, (_, g) => [g, globalRange(g).max])));
execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/ob6_emu.py'), SYX, 'globals', path.join(tmp, 'g.json'), path.join(tmp, 'o.json')]);
const SHOWN = JSON.parse(fs.readFileSync(path.join(tmp, 'o.json'), 'utf8'));
fs.rmSync(tmp, { recursive: true, force: true });
const G = {
  0: ['Tuning', 'Transpose'], 1: ['Tuning', 'Master Tune'], 2: ['MIDI', 'MIDI Channel'], 3: ['MIDI', 'MIDI Clock', ['Off', 'Out', 'In', 'Slave Thru', 'In, No Start/Stop']],
  4: ['MIDI', 'Clock Port', ['MIDI', 'USB']], 5: ['MIDI', 'Param Xmit', ['Off', 'CC', 'NRPN', 'CC + Arp/Seq Notes', 'NRPN + Arp/Seq Notes']],
  6: ['MIDI', 'Param Rcv', ['Off', 'CC', 'NRPN']], 7: ['MIDI', 'MIDI Control', ['Off', 'On']], 8: ['MIDI', 'MIDI SysEx', ['MIDI', 'USB']],
  9: ['MIDI', 'MIDI Out', ['MIDI', 'USB', 'Both', 'Poly Chain']], 10: ['Keyboard', 'Local Ctrl', ['Off', 'On']],
  11: ['Pedals', 'Seq Jack', ['Normal', 'Trigger', 'Gate', 'Trigger + Gate']], 12: ['Keyboard', 'Pot Mode', ['Relative', 'Passthru', 'Jump']],
  13: ['Pedals', 'Sustain +/-', ['Normally Open', 'Normally Closed', 'Sustain Open / Seq Closed', 'Sustain Closed / Seq Open']],
  14: ['Tuning', 'Alt Tuning', ['Normal']], 15: ['Keyboard', 'Vel Response'], 16: ['Keyboard', 'AT Response'], 17: ['Global', 'Stereo/Mono', ['Stereo', 'Mono']],
  18: ['MIDI', 'Poly Chain Slave'], 19: ['Global', 'Arp Beat Sync', ['Off', 'On']],
  20: ['MPE', 'Master Pitch Bend Range'], 21: ['MPE', 'Per-Voice Pitch Bend Range'], 22: ['MPE', 'Y-Axis Destination', ['Low-pass Filter', 'Pulse Width 1', 'Pulse Width 2', 'Pulse Width All']],
  23: ['MPE', 'Y-Axis Mode', ['Unipolar', 'Bipolar']], 24: ['Global', 'Vintage', ['Off', 'On']],
};
// global 18 is not displayed (0x9D0B1E48 draws nothing for it): an OB-6 whose MIDI Out turns to Poly Chain sends it as
// NRPN 1045 = 1 to the next one, 0 when it leaves Poly Chain (the global set 0x9D0AF924, as the Prophet-6's)
const HIDDEN = { 18: ['Off', 'On'] };
if (globalRange(18).max !== 1) throw new Error('global 18 moved');
const globals = [];
for (let g = 0; g < GLOBAL_COUNT; g++) {
  const { max, def } = globalRange(g);
  const shown = SHOWN[String(g)].map((t) => t.replace(/\s+/g, ' ').trim().replace(/^- /, '-'));
  if (shown.length !== max + 1 || shown.some((t) => t.startsWith('!'))) throw new Error(`global ${g} did not display`);
  const [group, label, names = []] = G[g];
  const texts = shown.every((t) => t === '') ? HIDDEN[g] : withName(shown, names);
  if (!texts) throw new Error(`global ${g} shows nothing and has no texts`);
  globals.push([g, GLOBAL_NRPN.get(g) ?? null, label, group, def, max, texts]);
}

const out = `// Generated by tools/sequential/ob6_extract.mjs from the OB-6 Main OS 1.8.0 and the Operation Manual 1.2: do not edit
// by hand. PROGRAM rows: [parameter (= the dump's byte), NRPN or null, label, group, default, max, kind, ...] with kind
// 'n' (the number 0..max), 'L' (an index into LISTS: the OB-6's own LED texts, named from the manual, or the manual's
// names where the panel shows the value by LEDs) or 'c' (a chord memory note: semitones above the chord's lowest, 127 =
// none). GLOBALS rows: [global, NRPN or null, label, group, default, max, texts for 0..max: shown by the OS, or for
// global 18 (not displayed) from what the OS does with it].
export const LISTS = ${JSON.stringify(LISTS)};
export const PROGRAM = [
${rows.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
/** Bytes the OS keeps that no control or display shows: kept as read. [parameter, NRPN, max, default, name, what the OS does with it] */
export const KEPT = ${JSON.stringify(kept)};
export const NAME_DEFAULT = ${JSON.stringify(NAME_DEFAULT)};
/** The LED texts for the LFO frequency when LFO Sync is on (the display shows text frequency / 14, 0x9D0AF4D8). */
export const LFO_SYNC = ${JSON.stringify(OS.lfoSync)};
/** The oscillator note names of the OS (0-60). */
export const NOTES = ${JSON.stringify(OS.notes)};
/** The OS's defaults of the sequence, parameters 128-895. */
export const SEQ_DEFAULTS = ${JSON.stringify(SEQ_DEFAULTS)};
export const GLOBALS = [
${globals.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
`;
fs.writeFileSync(path.join(ROOT, 'js/devices/defs/oberheim-ob6-data.js'), out.replace(/\r?\n/g, '\r\n'));
console.log(rows.length, 'parameters,', LISTS.length, 'lists,', kept.length, 'kept,', globals.length, 'globals, name default', JSON.stringify(NAME_DEFAULT));
