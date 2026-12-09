// Builds js/devices/defs/dsi-prophet6-data.js from the Prophet-6's own Main OS 1.7.5 (P6_Main_1.7.5.syx, a PIC32MZ
// image at 0x9D000000, its 16-byte header included): the 896 program parameters (a program is the edit buffer's
// words at 0x80000280, one byte each in a dump: the packer 0x9D08F97C), each one's maximum and default (the range
// table 0x9D084578, {max, default} per parameter), NRPN (the NRPN -> parameter table 0x9D08CA14, 104 = none), the
// globals' NRPNs (0x9D08C9BC) and every text the Prophet-6 shows: the LED texts of the program parameters it displays
// (its pointer lists: oscillator notes 0x9D084294, glide modes 0x9D084134, key modes 0x9D08415C, effect types
// 0x9D0844B4, effect sync 0x9D084454, LFO sync 0x9D084400; unison voices from the display code 0x9D06CDE0) and of
// every global value (its global display 0x9D0870DC run by tools/sequential/p6_emu.py). Names: the Operation Manual 1.0
// (its NRPN table, checked here against the OS's), the addenda 1.3.1 / 1.6.7 and the OS release notes (Arp Beat Sync,
// CAS / NAS); the manual's names for values the panel shows by LEDs (key amount, LFO shape, arpeggiator).
//
//   node tools/sequential/p6_extract.mjs [P6_Main_1.7.5.syx]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { unpackOs } from './check_dsi_tables.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYX = process.argv[2] || path.join(ROOT, 're/sequential/prophet6/fw/P6_Main_1.7.5.syx');
const u = unpackOs(fs.readFileSync(SYX));
const B = 0x9d000000;
const COUNT = 896;
const NONE = 104;
const str = (a) => { a -= B; let s = ''; for (let i = a; i < a + 12 && u[i]; i++) s += String.fromCharCode(u[i]); return s; };
const list = (a, n) => Array.from({ length: n }, (_, i) => str(u.readUInt32LE(a - B + 4 * i)));
export const range = (p) => ({ max: u.readUInt16LE(0x84578 + 4 * p), def: u.readUInt16LE(0x84578 + 4 * p + 2) });
const NRPN = new Map();
for (let n = 0; n < 1024; n++) { const p = u.readUInt16LE(0x8ca14 + 2 * n); if (p !== NONE && !NRPN.has(p)) NRPN.set(p, n); }
const GLOBAL_NRPN = new Map();
for (let n = 1024; n < 1058; n++) { const g = u.readUInt16LE(0x8c9bc + 2 * (n - 1024)); if (g !== NONE) GLOBAL_NRPN.set(g, n); }
const globalRange = (g) => ({ max: u.readUInt16LE(0x844ec + 4 * g), def: u.readUInt16LE(0x844ec + 4 * g + 2) });

// ------------------------------------------------------------------ the OS's LED texts
const trim = (t) => t.trim();
const OS = {
  notes: list(0x9d084294, 61).map(trim), // the oscillator frequencies 0-60
  glide: list(0x9d084134, 4).map(trim), keyMode: list(0x9d08415c, 6).map(trim), fx: list(0x9d0844b4, 14).map(trim),
  fxSync: list(0x9d084454, 11).map(trim), lfoSync: list(0x9d084400, 18).map(trim),
  unison: [...['1', '2', '3', '4', '5', '6'], str(0x9d0957d0)], // the display shows value + 1, "CHD" for 6 (0x9D06CFF0)
};
if (OS.fx.join() !== 'OFF,BBD,DDL,CHO,PH1,PH2,PH3,RIN,FL1,FL2,HAL,ROO,PLA,SPR' || OS.unison[6] !== 'CHD') throw new Error('the OS lists moved');
const withName = (texts, names) => texts.map((t, i) => (!names[i] ? t : names[i].toUpperCase() === t.toUpperCase() ? names[i] : `${names[i]} (${t})`));
const LIST = {
  offOn: ['Off', 'On'],
  notes: OS.notes,
  glide: withName(OS.glide, ['Fixed Rate', 'Fixed Time', 'Fixed Rate A', 'Fixed Time A']),
  keyMode: withName(OS.keyMode, ['Low', 'High', 'Last', 'Low Retrigger', 'High Retrigger', 'Last Retrigger']),
  fxA: withName(OS.fx.slice(0, 10), ['Off', 'BBD Delay', 'Digital Delay', 'Chorus', 'Phaser 1', 'Phaser 2', 'Phaser 3', 'Ring Mod', 'Flanger 1', 'Flanger 2']),
  fxB: withName(OS.fx, ['Off', 'BBD Delay', 'Digital Delay', 'Chorus', 'Phaser 1', 'Phaser 2', 'Phaser 3', 'Ring Mod', 'Flanger 1', 'Flanger 2', 'Hall Reverb', 'Room Reverb', 'Plate Reverb', 'Spring Reverb']),
  fxSync: OS.fxSync, unison: OS.unison,
  keyAmt: ['Off', 'Half', 'Full'],
  lfoShape: ['Triangle', 'Sawtooth', 'Reverse Sawtooth', 'Square', 'Random'],
  arpMode: ['Up', 'Down', 'Up + Down', 'Random', 'Assign'],
  octaves: ['1 Octave', '2 Octaves', '3 Octaves'],
  // the manual's names in the order of the OS's step lengths (0x9D095798: 48, 24, 18, 12, 12, 8, 6, 6, 4, 3 clock ticks
  // at 24 a quarter note; 0x9D0957AC the gate, half of it; the swing steps of 4 and 7 in 0x9D0889D4): value 2 is the
  // dotted eighth (18 ticks, the only one whose tick counter wraps at 396 instead of 384) and 3 the eighth, the
  // manual's table lists them the other way round
  value: ['Half', 'Qtr', '8th D', '8th', '8th S', '8th T', '16th', '16th S', '16th T', '32nd'],
};
const ticks = Array.from({ length: 10 }, (_, i) => u.readUInt16LE(0x95798 + 2 * i));
if (ticks.join() !== '48,24,18,12,12,8,6,6,4,3') throw new Error('the step lengths moved');
const LISTS = [];
const listIndex = new Map();
const L = (name) => { if (!listIndex.has(name)) { listIndex.set(name, LISTS.length); LISTS.push(LIST[name]); } return ['L', listIndex.get(name)]; };

// ------------------------------------------------------------------ the program parameters: [group, label, kind, manual NRPN]
// the manual 1.0's NRPN is given where it names the parameter, and checked against the OS's table below
const N = ['n'];
const S = () => L('offOn');
const P = {
  0: ['Oscillator 1', 'Frequency', L('notes'), 0], 3: ['Oscillator 1', 'Shape', N, 3], 5: ['Oscillator 1', 'Pulse Width', N, 4], 11: ['Oscillator 1', 'Sync', S(), 1],
  1: ['Oscillator 2', 'Frequency', L('notes'), 5], 2: ['Oscillator 2', 'Fine', N, 6], 4: ['Oscillator 2', 'Shape', N, 8], 6: ['Oscillator 2', 'Pulse Width', N, 9],
  13: ['Oscillator 2', 'Low Freq', S(), 10], 12: ['Oscillator 2', 'Keyboard', S(), 11],
  7: ['Mixer', 'Osc 1', N, 2], 8: ['Mixer', 'Osc 2', N, 7], 9: ['Mixer', 'Sub Octave', N, 27], 10: ['Mixer', 'Noise', N, 32], 18: ['Mixer', 'Slop', N, 33],
  16: ['Glide', 'Glide', S(), 29], 14: ['Glide', 'Rate', N, 30], 15: ['Glide', 'Mode', L('glide'), 28],
  19: ['Low-pass Filter', 'Cutoff', N, 45], 20: ['Low-pass Filter', 'Resonance', N, 46], 29: ['Low-pass Filter', 'Env Amount', N, 77],
  21: ['Low-pass Filter', 'Keyboard', L('keyAmt'), 47], 22: ['Low-pass Filter', 'Velocity', S(), 48],
  23: ['High-pass Filter', 'Cutoff', N, 49], 24: ['High-pass Filter', 'Resonance', N, 50], 30: ['High-pass Filter', 'Env Amount', N, 82],
  25: ['High-pass Filter', 'Keyboard', L('keyAmt'), 51], 26: ['High-pass Filter', 'Velocity', S(), 52],
  35: ['Filter Envelope', 'Attack', N, 78], 37: ['Filter Envelope', 'Decay', N, 79], 39: ['Filter Envelope', 'Sustain', N, 80], 41: ['Filter Envelope', 'Release', N, 81],
  31: ['Amp Envelope', 'Env Amount', N, 66], 43: ['Amp Envelope', 'Velocity', S(), 71],
  36: ['Amp Envelope', 'Attack', N, 67], 38: ['Amp Envelope', 'Decay', N, 68], 40: ['Amp Envelope', 'Sustain', N, 69], 42: ['Amp Envelope', 'Release', N, 70],
  59: ['LFO', 'Frequency', N, 88], 63: ['LFO', 'Initial Amount', N, 89], 62: ['LFO', 'Shape', L('lfoShape'), 90], 61: ['LFO', 'Sync', S(), 91],
  64: ['LFO', 'Freq 1', S(), 93], 65: ['LFO', 'Freq 2', S(), 94], 66: ['LFO', 'PW 1+2', S(), 95], 69: ['LFO', 'Amp', S(), 96], 67: ['LFO', 'LP Filter', S(), 97], 68: ['LFO', 'HP Filter', S(), 98],
  77: ['Poly Mod', 'Filter Env', N, 143], 78: ['Poly Mod', 'Osc 2', N, 144], 79: ['Poly Mod', 'Freq 1', S(), 145], 80: ['Poly Mod', 'Shape 1', S(), 146], 81: ['Poly Mod', 'PW 1', S(), 147],
  82: ['Poly Mod', 'LP Filter', S(), 148], 83: ['Poly Mod', 'HP Filter', S(), 149],
  70: ['Aftertouch', 'Amount', N, 109], 71: ['Aftertouch', 'Freq 1', S(), 110], 72: ['Aftertouch', 'Freq 2', S(), 111], 73: ['Aftertouch', 'LP Filter', S(), 112],
  74: ['Aftertouch', 'HP Filter', S(), 113], 75: ['Aftertouch', 'Amp', S(), 114], 76: ['Aftertouch', 'LFO Amount', S(), 115],
  46: ['Effects', 'Effects', S(), 135], 58: ['Effects', 'Distortion', N, 64],
  44: ['Effect A', 'Type', L('fxA'), 119], 48: ['Effect A', 'Mix', N, 120], 50: ['Effect A', 'Parameter 1', N, 121], 52: ['Effect A', 'Parameter 2', N, 122],
  54: ['Effect A', 'Clock Sync', S(), 123], 56: ['Effect A', 'Sync Time', L('fxSync'), null],
  45: ['Effect B', 'Type', L('fxB'), 127], 49: ['Effect B', 'Mix', N, 128], 51: ['Effect B', 'Parameter 1', N, 129], 53: ['Effect B', 'Parameter 2', N, 130],
  55: ['Effect B', 'Clock Sync', S(), 131], 57: ['Effect B', 'Sync Time', L('fxSync'), null],
  27: ['Misc', 'Program Volume', N, 62], 28: ['Misc', 'Pan Spread', N, 63], 17: ['Misc', 'Pitch Bend Range', N, 31],
  84: ['Unison', 'Unison', S(), 156], 85: ['Unison', 'Voices', L('unison'), 157], 86: ['Unison', 'Key Mode', L('keyMode'), 158],
  97: ['Chord Memory', 'Note 1', ['c'], null], 98: ['Chord Memory', 'Note 2', ['c'], null], 99: ['Chord Memory', 'Note 3', ['c'], null],
  100: ['Chord Memory', 'Note 4', ['c'], null], 101: ['Chord Memory', 'Note 5', ['c'], null], 102: ['Chord Memory', 'Note 6', ['c'], null],
  87: ['Clock', 'BPM', N, 167], 92: ['Clock', 'Value', L('value'), 163],
  91: ['Arpeggiator', 'Arpeggiator', S(), 160], 89: ['Arpeggiator', 'Mode', L('arpMode'), 161], 90: ['Arpeggiator', 'Octaves', L('octaves'), 162], 88: ['Arpeggiator', 'Hold', S(), null],
  93: ['Sequencer', 'Seq On/Off', S(), 168], 95: ['Sequencer', 'Seq Mode', N, 170], 96: ['Sequencer', 'Seq Play Mode', N, 171],
  // the RECORD button: NRPN 172 (not in the manual) sets it and the action 0x9D080F08 starts / stops step recording
  // with it (0x9D06E238); the button itself sends NRPN 172 without writing the byte
  94: ['Sequencer', 'Record', S(), null],
  105: ['Program', 'Format Version', N, null],
};
// bytes the OS keeps that no panel control or display shows: kept as read, with what the OS does with them
// (docs/devices/dsi-prophet6.md "Bytes kept as read"). [name, note]
const FWD = 'not shown, no NRPN, CC or knob, never read by the Main OS; forwarded by number to the voice processor at boot (0x9D07FFFC, 0-103) and at every program load (0x9D0922E0, 0-92), whose own program (0x9D0546FC, 97 KB sent over SPI1 by 0x9D093E40) is compressed or encrypted (7.9 bits a byte from 0x9D05A6FC): what it does with them is not readable';
const UNUSED = 'not shown, no NRPN, CC or knob, never read by the Main OS and never forwarded to the voice processor (boot 0-103 only: its default; loads 0-92): unused by OS 1.7.5';
const KEPT_NOTE = {
  32: ['Unnamed 32', FWD], 33: ['Unnamed 33', FWD], 34: ['Unnamed 34', FWD], 47: ['Unnamed 47', FWD],
  60: ['LFO Sync Restart', 'not a setting: a Prophet-6 whose MIDI Out is Poly Chain sends NRPN 99 = 1 to the next one when its LFO Sync changes or its clock restarts (0x9D080300); any value received sends the voice processor 0x041C0000 (what LFO Sync sends locally) and is cleared to 0 at once (0x9D081118)'],
  103: ['Unused 103', 'maximum 0: every value is taken as 0 (the clamp 0x9D080CB4, the parameter set 0x9D081178); nothing reads it (the boot only forwards its default, 0)'],
  104: ['None', 'maximum 0: the OS\'s "no parameter" entry, where its NRPN (0x9D08CA14), CC (0x9D08D218) and knob (0x9D09528C) tables point for none'],
  106: ['Unused 106', UNUSED], 127: ['Unused 127', UNUSED + '; the factory programs hold old values here (26-100)'],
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
      if (u.readUInt16LE(0x8ca14 + 2 * manual) !== p) throw new Error(`parameter ${p} (${label}): the manual's NRPN ${manual} is the OS's parameter ${u.readUInt16LE(0x8ca14 + 2 * manual)}`);
      n = manual;
    }
    if (kind[0] === 'L' && LISTS[kind[1]].length !== max + 1) throw new Error(`parameter ${p} (${label}): ${LISTS[kind[1]].length} texts for 0..${max}`);
    rows.push([p, n, label, group, def, max, ...kind]);
  } else if (KEPT_NOTE[p]) kept.push([p, n, max, def, ...KEPT_NOTE[p]]);
  else throw new Error(`parameter ${p} has no place`);
}
for (let i = 0; i < NAME_LENGTH; i++) if (NRPN.get(NAME_AT + i) !== 236 + i || range(NAME_AT + i).max !== 127) throw new Error('the name moved');
const NAME_DEFAULT = String.fromCharCode(...Array.from({ length: NAME_LENGTH }, (_, i) => range(NAME_AT + i).def)).trimEnd();
// the sequence: 6 note lanes of 64 steps, note lane k at 128 + 128k, its velocities 64 further (NRPN = parameter + 128)
for (let p = SEQ_AT; p < COUNT; p++) if (NRPN.get(p) !== p + 128 || range(p).max !== 255) throw new Error(`step parameter ${p} moved`);
const SEQ_DEFAULTS = Array.from({ length: COUNT - SEQ_AT }, (_, i) => range(SEQ_AT + i).def);

// ------------------------------------------------------------------ globals: the reply's 25, their texts from the OS's global display
const GLOBAL_COUNT = 25;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p6-'));
fs.writeFileSync(path.join(tmp, 'g.json'), JSON.stringify(Array.from({ length: GLOBAL_COUNT }, (_, g) => [g, globalRange(g).max])));
execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/p6_emu.py'), SYX, 'globals', path.join(tmp, 'g.json'), path.join(tmp, 'o.json')]);
const SHOWN = JSON.parse(fs.readFileSync(path.join(tmp, 'o.json'), 'utf8'));
fs.rmSync(tmp, { recursive: true, force: true });
const G = {
  0: ['Tuning', 'Transpose'], 1: ['Tuning', 'Master Tune'], 2: ['MIDI', 'MIDI Channel'], 3: ['MIDI', 'MIDI Clock', ['Off', 'Out', 'In', 'In-Out', 'In, No Start/Stop']],
  4: ['MIDI', 'Clock Port', ['MIDI', 'USB']], 5: ['MIDI', 'Param Xmit', ['Off', 'CC', 'NRPN', 'CC + Arp/Seq Notes', 'NRPN + Arp/Seq Notes']],
  6: ['MIDI', 'Param Rcv', ['Off', 'CC', 'NRPN']], 7: ['MIDI', 'MIDI Control', ['Off', 'On']], 8: ['MIDI', 'MIDI SysEx', ['MIDI', 'USB']],
  9: ['MIDI', 'MIDI Out', ['MIDI', 'USB', 'Both', 'Poly Chain']], 10: ['Keyboard', 'Local Control', ['Off', 'On']],
  11: ['Pedals', 'Seq Jack', ['Normal', 'Trigger', 'Gate', 'Trigger + Gate']], 12: ['Keyboard', 'Pot Mode', ['Relative', 'Passthru', 'Jump']],
  13: ['Pedals', 'Sustain +/-', ['Normally Open', 'Normally Closed', 'Sustain Open / Seq Closed', 'Sustain Closed / Seq Open']],
  14: ['Tuning', 'Alt Tuning', ['Normal']], 15: ['Keyboard', 'Vel Response'], 16: ['Keyboard', 'AT Response'], 17: ['Global', 'Stereo / Mono', ['Stereo', 'Mono']],
  18: ['MIDI', 'Poly Chain Slave'], 19: ['Global', 'Arp Beat Sync', ['Off', 'On']],
  20: ['MPE', 'Master Pitch Bend Range'], 21: ['MPE', 'Per-Voice Pitch Bend Range'], 22: ['MPE', 'Y-Axis Destination', ['Low-pass Filter', 'Pulse Width 1', 'Pulse Width 2', 'Pulse Width 1+2']],
  23: ['MPE', 'Y-Axis Mode', ['Unipolar', 'Bipolar']], 24: ['Global', 'Vintage', ['Off', 'On']],
};
// global 18 is not displayed (0x9D0870DC draws nothing for it) and not kept over power-off (the globals load
// 0x9D077308 skips it): a Prophet-6 whose MIDI Out turns to Poly Chain sends it as NRPN 1045 = 1 to the next one
// (0x9D080380 case 9, again with each program change 0x9D079284 and edit buffer it passes on), 0 when it leaves Poly
// Chain. On the receiving unit: notes, controllers, bend, pressure and program changes are taken even with MIDI Control
// off (0x9D078588-0x9D0793F8), its arpeggiator does not step (0x9D082248), its LFO restart waits for the master's NRPN
// 99 (0x9D080300, 0x9D0821DC), and a Poly Chain MIDI Out of its own turns to Both (0x9D080380 case 18)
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

const out = `// Generated by tools/sequential/p6_extract.mjs from the Prophet-6 Main OS 1.7.5 and the Operation Manual 1.0: do not
// edit by hand. PROGRAM rows: [parameter (= the dump's byte), NRPN or null, label, group, default, max, kind, ...] with kind
// 'n' (the number 0..max), 'L' (an index into LISTS: the Prophet-6's own LED texts, named from the manual, or the
// manual's names where the panel shows the value by LEDs) or 'c' (a chord memory note: semitones above the chord's
// lowest, 127 = none). GLOBALS rows: [global, NRPN or null, label, group, default, max, texts for 0..max: shown by the OS,
// or for global 18 (not displayed) from what the OS does with it].
export const LISTS = ${JSON.stringify(LISTS)};
export const PROGRAM = [
${rows.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
/** Bytes the OS keeps that no control or display shows: kept as read. [parameter, NRPN, max, default, name, what the OS does with it] */
export const KEPT = ${JSON.stringify(kept)};
export const NAME_DEFAULT = ${JSON.stringify(NAME_DEFAULT)};
/** The LED texts for the LFO frequency when LFO Sync is on (the display shows text frequency / 14, 0x9D07FEE0). */
export const LFO_SYNC = ${JSON.stringify(OS.lfoSync)};
/** The oscillator note names of the OS (0-60). */
export const NOTES = ${JSON.stringify(OS.notes)};
/** The OS's defaults of the sequence, parameters 128-895. */
export const SEQ_DEFAULTS = ${JSON.stringify(SEQ_DEFAULTS)};
export const GLOBALS = [
${globals.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
`;
fs.writeFileSync(path.join(ROOT, 'js/devices/defs/dsi-prophet6-data.js'), out.replace(/\r?\n/g, '\r\n'));
console.log(rows.length, 'parameters,', LISTS.length, 'lists,', kept.length, 'kept,', globals.length, 'globals, name default', JSON.stringify(NAME_DEFAULT));
