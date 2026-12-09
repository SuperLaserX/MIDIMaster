// Builds js/devices/defs/dsi-trigon6-data.js from the Sequential Trigon-6's own Main OS 1.1.2 (Trigon6_Main_1.1.2.syx, a
// PIC32MZ image at 0x9D000000, its 16-byte header included; the OB-6's / Prophet-6's OS at other addresses): the 905
// program parameters (a program is the edit buffer's words at 0x8000030C, one byte each in a dump: the packer
// 0x9D0E0238; the Osc 2 / Osc 3 pitch 0-1400 as a low byte at 3 / 4 and a high byte at 38 / 39), each one's maximum and
// default (the range table 0x9D0D324C, {max, default} per parameter), NRPN (the NRPN -> parameter table 0x9D0DF294,
// 136 = none; CCs 0x9D0DF9A8, pots 0x9D0E5960), the globals' NRPNs (0x9D0DF23C) and every text the Trigon-6 shows: the
// LED texts of the program parameters it displays (its pointer lists: glide modes 0x9D0D2E08, key modes 0x9D0D2E30,
// LFO sync 0x9D0D30D4, effect sync 0x9D0D3128, effect types 0x9D0D3188; unison voices from the display code 0x9D0BBE8C)
// and of every global value (its global display 0x9D0CE05C run by tools/sequential/trigon6_emu.py). Names: the
// Trigon-6 User's Guide 1.1 (its NRPN table, checked here against the OS's; its panel labels), the OS 1.1.1 addendum
// (MPE); the guide's names for values the panel shows by LEDs (octaves, waves, filter keyboard, LFO shape, arpeggiator,
// divide).
//
//   node tools/sequential/trigon6_extract.mjs [Trigon6_Main_1.1.2.syx]

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { unpackOs } from './check_dsi_tables.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const SYX = process.argv[2] || path.join(ROOT, 're/sequential/trigon6/fw/Trigon6_OS_Main_1.1.2/Trigon6_Main_1.1.2.syx');
const u = unpackOs(fs.readFileSync(SYX));
const B = 0x9d000000;
const COUNT = 905;
const NONE = 136;
const RANGES = 0x9d0d324c - B, NRPNS = 0x9d0df294 - B, CCS = 0x9d0df9a8 - B, KNOBS = 0x9d0e5960 - B;
const GLOBAL_NRPNS = 0x9d0df23c - B, GLOBAL_RANGES = 0x9d0d31c0 - B, STEP_TICKS = 0x9d0e5cd4 - B;
const str = (a) => { a -= B; let s = ''; for (let i = a; i < a + 12 && u[i]; i++) s += String.fromCharCode(u[i]); return s; };
const list = (a, n) => Array.from({ length: n }, (_, i) => str(u.readUInt32LE(a - B + 4 * i)));
export const range = (p) => ({ max: u.readUInt16LE(RANGES + 4 * p), def: u.readUInt16LE(RANGES + 4 * p + 2) });
const NRPN = new Map();
for (let n = 0; n < COUNT; n++) { const p = u.readUInt16LE(NRPNS + 2 * n); if (p !== NONE && !NRPN.has(p)) NRPN.set(p, n); }
const CC = new Set(Array.from({ length: 128 }, (_, c) => u.readUInt16LE(CCS + 2 * c)));
const KNOB = new Set(Array.from({ length: 37 }, (_, k) => u.readUInt16LE(KNOBS + 2 * k)));
const GLOBAL_NRPN = new Map();
for (let n = 1024; n < 1059; n++) { const g = u.readUInt16LE(GLOBAL_NRPNS + 2 * (n - 1024)); if (g !== NONE) GLOBAL_NRPN.set(g, n); }
const globalRange = (g) => ({ max: u.readUInt16LE(GLOBAL_RANGES + 4 * g), def: u.readUInt16LE(GLOBAL_RANGES + 4 * g + 2) });

// ------------------------------------------------------------------ the OS's LED texts
const trim = (t) => t.trim();
const OS = {
  glide: list(0x9d0d2e08, 4).map(trim), keyMode: list(0x9d0d2e30, 6).map(trim), fx: list(0x9d0d3188, 14).map(trim),
  fxSync: list(0x9d0d3128, 11).map(trim), lfoSync: list(0x9d0d30d4, 18).map(trim),
  unison: [...['1', '2', '3', '4', '5', '6'], str(0x9d0e5c54)], // the display shows value + 1, "CHD" for 6 (0x9D0BBE8C)
};
if (OS.fx.join() !== 'OFF,BBD,DDL,CHO,PH1,PH2,PH3,RIN,FL1,FL2,HAL,ROO,PLA,SPR' || OS.unison[6] !== 'CHD' || OS.glide.join() !== 'FR,FT,FRA,FTA') throw new Error('the OS lists moved');
const withName = (texts, names) => texts.map((t, i) => (!names[i] ? t : names[i].toUpperCase() === t.toUpperCase() ? names[i] : `${names[i]} (${t})`));
const FX_NAMES = ['Off', 'BBD Delay', 'Digital Delay', 'Chorus', 'Phaser 1', 'Phaser 2', 'Phaser 3', 'Ring Mod', 'Flanger 1', 'Flanger 2', 'Hall Reverb', 'Room Reverb', 'Plate Reverb', 'Spring Reverb'];
const LIST = {
  offOn: ['Off', 'On'],
  // the octave LEDs (0x9D0BB0BC: Osc 1 lights LED 0x5D + value, Osc 2 0x63 + value, Osc 3 0x68 + value; the guide's
  // -2 ... +2, Osc 3 with its lo setting below)
  octave: ['-2', '-1', '0', '+1', '+2'],
  octave3: ['Lo', '-2', '-1', '0', '+1', '+2'],
  // Osc 3's saw button: off, sawtooth (LED 0x6E), reverse sawtooth (LED 0x6F): parameters 7 and 107 together
  saw3: ['Off', 'Sawtooth', 'Reverse Sawtooth'],
  glide: withName(OS.glide, ['Fixed Rate', 'Fixed Time', 'Fixed Rate A', 'Fixed Time A']),
  keyMode: withName(OS.keyMode, ['Low Note', 'High Note', 'Last Note', 'Low Retrigger', 'High Retrigger', 'Last Retrigger']),
  fxA: withName(OS.fx.slice(0, 10), FX_NAMES), fxB: withName(OS.fx, FX_NAMES),
  fxSync: OS.fxSync, unison: OS.unison,
  // the filter's KEYBOARD LEDs (0x9D0BAD7C: 1 lights 0x48, 2 lights 0x47; the guide's off / half / full)
  track: ['Off', 'Half', 'Full'],
  // the 2-POLE LED (0x9D0BAD7C) is lit when the value is 0
  poles: ['2-Pole', '4-Pole'],
  // the LFO's shape LEDs (0x9D0BB3F0: one of five, 0x41-0x45; the guide's order)
  lfoShape: ['Triangle', 'Sawtooth', 'Reverse Sawtooth', 'Square', 'Random'],
  arpMode: ['Up', 'Down', 'Up + Down', 'Random', 'Assign'],
  octaves: ['1 Octave', '2 Octaves', '3 Octaves'],
  // the guide's names in the order of the OS's step lengths (0x9D0E5CD4: 48, 24, 18, 12, 12, 8, 6, 6, 4, 3 clock ticks at
  // 24 a quarter note; 0x9D0E5CE8 the gate, half of it): value 2 is the dotted eighth (18 ticks), 3 the eighth; the
  // guide's table lists them the other way round (as the Prophet-6's and the OB-6's)
  value: ['Half', 'Qtr', '8th D', '8th', '8th S', '8th T', '16th', '16th S', '16th T', '32nd'],
};
const ticks = Array.from({ length: 10 }, (_, i) => u.readUInt16LE(STEP_TICKS + 2 * i));
if (ticks.join() !== '48,24,18,12,12,8,6,6,4,3') throw new Error('the step lengths moved');
const LISTS = [];
const listIndex = new Map();
const L = (name) => { if (!listIndex.has(name)) { listIndex.set(name, LISTS.length); LISTS.push(LIST[name]); } return ['L', listIndex.get(name)]; };

// ------------------------------------------------------------------ the program parameters: [group, label, kind, guide NRPN]
// the User's Guide 1.1's NRPN is given where it names the parameter, and checked against the OS's table below
const N = ['n'];
const S = () => L('offOn');
const P = {
  0: ['Osc 1', 'Octave', L('octave'), 0], 5: ['Osc 1', 'Saw', S(), 5], 8: ['Osc 1', 'Triangle', S(), 8], 11: ['Osc 1', 'Pulse', S(), 11],
  14: ['Osc 1', 'Pulse Width', N, 14], 17: ['Osc 1', 'Volume', N, 17],
  1: ['Osc 2', 'Octave', L('octave'), 1], 3: ['Osc 2', 'Pitch', ['p', 38], 3], 6: ['Osc 2', 'Saw', S(), 6], 9: ['Osc 2', 'Triangle', S(), 9],
  12: ['Osc 2', 'Pulse', S(), 12], 15: ['Osc 2', 'Pulse Width', N, 15], 18: ['Osc 2', 'Volume', N, 18], 20: ['Osc 2', 'Sync Osc 2', S(), 20],
  2: ['Osc 3', 'Octave', L('octave3'), 2], 4: ['Osc 3', 'Pitch', ['p', 39], 4], 7: ['Osc 3', 'Saw', ['s', 107], 7], 10: ['Osc 3', 'Triangle', S(), 10],
  13: ['Osc 3', 'Pulse', S(), 13], 16: ['Osc 3', 'Pulse Width', N, 16], 19: ['Osc 3', 'Volume', N, 19], 21: ['Osc 3', 'Keyboard', S(), 21],
  // pot 14 (0x9D0E5960) between pan spread and program volume: the noise level (no NRPN in the guide's table)
  22: ['Mixer', 'Noise', N, null],
  // the fdbk <> drive pot (pot 30; the guide's CC 106 "Lowpass Drive"): 127 = neither, below = feedback, above = drive
  28: ['Mixer', 'Fdbk <> Drive', N, null],
  25: ['Glide', 'Glide', S(), 25], 23: ['Glide', 'Rate', N, 23], 24: ['Glide', 'Mode', L('glide'), 24],
  29: ['Filter', 'Cutoff', N, 29], 30: ['Filter', 'Resonance', N, 30], 36: ['Filter', 'Env Amount', N, 36], 33: ['Filter', '2-Pole', L('poles'), 33],
  31: ['Filter', 'Keyboard', L('track'), 31],
  40: ['Filter Envelope', 'Attack', N, 40], 42: ['Filter Envelope', 'Decay', N, 42], 44: ['Filter Envelope', 'Sustain', N, 44], 46: ['Filter Envelope', 'Release', N, 46],
  32: ['Filter Envelope', 'Velocity', S(), 32],
  41: ['Amp Envelope', 'Attack', N, 41], 43: ['Amp Envelope', 'Decay', N, 43], 45: ['Amp Envelope', 'Sustain', N, 45], 47: ['Amp Envelope', 'Release', N, 47],
  48: ['Amp Envelope', 'Velocity', S(), 48],
  64: ['LFO', 'Frequency', N, 64], 68: ['LFO', 'Amount', N, 68], 67: ['LFO', 'Shape', L('lfoShape'), null], 66: ['LFO', 'LFO Sync', S(), 66],
  69: ['LFO', 'Freq 1', S(), 69], 70: ['LFO', 'Freq 2', S(), 70], 71: ['LFO', 'Freq 3', S(), 71], 72: ['LFO', 'PW 1', S(), 72], 73: ['LFO', 'PW 2', S(), 73],
  74: ['LFO', 'PW 3', S(), 74], 75: ['LFO', 'Filter', S(), 75], 76: ['LFO', 'Amp', S(), 76],
  86: ['Poly Mod', 'Filter Env', N, 86], 87: ['Poly Mod', 'Osc 3', N, 87],
  88: ['Poly Mod', 'Freq 1', S(), 88], 89: ['Poly Mod', 'Freq 2', S(), 89], 90: ['Poly Mod', 'Freq 3', S(), 90], 91: ['Poly Mod', 'PW 1', S(), 91],
  92: ['Poly Mod', 'PW 2', S(), 92], 93: ['Poly Mod', 'Feedback', S(), 93], 94: ['Poly Mod', 'Filter', S(), 94],
  77: ['Aftertouch', 'Amount', N, 77], 78: ['Aftertouch', 'Freq 1', S(), 78], 79: ['Aftertouch', 'Freq 2', S(), 79], 80: ['Aftertouch', 'Freq 3', S(), 80],
  81: ['Aftertouch', 'Filter', S(), 81], 82: ['Aftertouch', 'Amp', S(), 82], 83: ['Aftertouch', 'LFO', S(), 83], 84: ['Aftertouch', 'FX Mix A', S(), 84],
  85: ['Aftertouch', 'FX Mix B', S(), 85],
  51: ['Effects', 'On/Off', S(), 51], 63: ['Effects', 'Distortion', N, 63],
  49: ['Effect A', 'Type', L('fxA'), 49], 53: ['Effect A', 'Mix', N, 53], 55: ['Effect A', 'Parameter 1', N, 55], 57: ['Effect A', 'Parameter 2', N, 57],
  59: ['Effect A', 'Clock Sync', S(), 59], 61: ['Effect A', 'Sync Time', L('fxSync'), null],
  50: ['Effect B', 'Type', L('fxB'), 50], 54: ['Effect B', 'Mix', N, 54], 56: ['Effect B', 'Parameter 1', N, 56], 58: ['Effect B', 'Parameter 2', N, 58],
  60: ['Effect B', 'Clock Sync', S(), 60], 62: ['Effect B', 'Sync Time', L('fxSync'), null],
  34: ['Misc', 'Pgm Volume', N, 34], 35: ['Misc', 'Pan Spread', N, 35], 27: ['Misc', 'Vintage', N, 27], 26: ['Misc', 'P Whl Range', N, 26],
  95: ['Unison', 'Unison', S(), 95], 96: ['Unison', 'Voices', L('unison'), 96], 97: ['Unison', 'Key Mode', L('keyMode'), 97],
  108: ['Chord Memory', 'Note 1', ['c'], null], 109: ['Chord Memory', 'Note 2', ['c'], null], 110: ['Chord Memory', 'Note 3', ['c'], null],
  111: ['Chord Memory', 'Note 4', ['c'], null], 112: ['Chord Memory', 'Note 5', ['c'], null], 113: ['Chord Memory', 'Note 6', ['c'], null],
  98: ['Clock', 'BPM', N, 98], 103: ['Clock', 'Divide', L('value'), 103],
  102: ['Arpeggiator', 'On/Off', S(), 102], 100: ['Arpeggiator', 'Mode', L('arpMode'), 100], 101: ['Arpeggiator', 'Octave', L('octaves'), 101],
  // the HOLD button (its action 0x9D0BCE48 latches the keys; not changed by a load)
  104: ['Arpeggiator', 'Hold', S(), 104],
  // the guide's "Sequencer On/Off" (NRPN 105): stored, nothing in OS 1.1.2 reads it
  105: ['Sequencer', 'Seq On/Off', S(), 105],
  // the RECORD button (NRPN 106, the guide's "Sequencer Rec On"): the action 0x9D0D0F38 starts / stops step recording
  // with it (0x9D0BCD08)
  106: ['Sequencer', 'Record', S(), 106],
  // set to 1 by every load from the flash (0x9D0CB480); nothing reads it
  114: ['Program', 'Format Version', N, null],
};
// bytes the OS keeps that no panel control or display shows: kept as read, with what the OS does with them
// (docs/devices/dsi-trigon6.md "Bytes kept as read"). [name, note]
const VP = 'whose own program (0x9D0A17E4-0x9D0BACA4, 103 KB sent over SPI1 a bit-reversed word at a time by 0x9D0E4260) is compressed or encrypted (7.9 bits a byte from 0x9D0A7000): what it does with them is not readable';
const KEPT_NOTE = {
  37: ['Unused 37', `not shown, no NRPN, CC or pot (tables 0x9D0DF294, 0x9D0DF9A8, 0x9D0E5960), never read by the Main OS; forwarded by number to the voice processor at boot (0x9D0D0130, 0-135) and at every program load (0x9D0E3150, 0-103), ${VP}. All 500 factory programs hold the default 90`],
  52: ['Unused 52', `not shown, no CC or pot; NRPN 52 sets it and sends it on to the voice processor, nothing in the Main OS reads it; forwarded to the voice processor at boot and at every load, ${VP}. The factory programs hold 0`],
  65: ['LFO Sync Restart', 'the poly chain LFO restart (the Prophet-6\'s parameter 60 / NRPN 99): NRPN 65 runs its action (0x9D0D0F38: send the voice processor 0x041C0000, clear the byte); a Trigon-6 whose MIDI Out is Poly Chain sends NRPN 65 = 1 to the next one when LFO Sync changes (0x9D0D04E4), which restarts that unit\'s LFO. Not shown, no CC or pot. Range 0-17, default 11 (the factory programs hold 11)'],
  99: ['Unused 99', `not shown, no CC or pot; NRPN 99 sets it and sends it on to the voice processor, nothing in the Main OS reads it; forwarded to the voice processor at boot and at every load, ${VP}. The factory programs hold 0`],
  115: ['Unused 115', 'not shown, no CC or pot; NRPN 115 sets it, nothing in the Main OS reads it, and the voice processor gets only its default at boot (0x9D0D0130 sends 0-135, a load 0-103): unused by OS 1.1.2. The factory programs hold 0-12 here (a tag of their own)'],
  136: ['None', 'the OS\'s "no parameter" entry, where its NRPN (0x9D0DF294: NRPN 37 and 136), CC (0x9D0DF9A8) and pot (0x9D0E5960) tables point for none: the panel ignores it (0x9D0BDA9C), the boot sends 0-135 only. Range 0-127, default 100 (the factory programs hold 100)'],
};
const NAME_AT = 116, NAME_LENGTH = 20, SEQ_AT = 137;
// the pitches' high bytes: kept in the flash and in dumps (the flash write 0x9D0CBC0C and the packer 0x9D0E0238 split
// the word, the load 0x9D0CB480 and the unpacker 0x9D0E048C put it together)
const HIGH = { 38: 3, 39: 4 };

const rows = [], kept = [];
for (let p = 0; p < SEQ_AT; p++) {
  if (p >= NAME_AT && p < NAME_AT + NAME_LENGTH) continue;
  if (HIGH[p] != null) {
    if (CC.has(p) || KNOB.has(p) || range(p).max !== 255 || range(p).def !== 0) throw new Error(`high byte ${p} moved`);
    continue;
  }
  if (p === 107) { if (range(p).max !== 1 || NRPN.get(p) !== 107) throw new Error('107 moved'); continue; } // Osc 3's reverse saw: with 7
  const { max, def } = range(p);
  let n = NRPN.has(p) ? NRPN.get(p) : null;
  if (P[p]) {
    const [group, label, kind, manual] = P[p];
    if (manual != null) {
      if (u.readUInt16LE(NRPNS + 2 * manual) !== p) throw new Error(`parameter ${p} (${label}): the guide's NRPN ${manual} is the OS's parameter ${u.readUInt16LE(NRPNS + 2 * manual)}`);
      n = manual;
    }
    if (kind[0] === 'L' && LISTS[kind[1]].length !== max + 1) throw new Error(`parameter ${p} (${label}): ${LISTS[kind[1]].length} texts for 0..${max}`);
    if (kind[0] === 'p' && (max !== 1400 || def !== 700)) throw new Error(`pitch ${p} moved`);
    if (kind[0] === 's') { rows.push([p, n, label, group, def, max, 'L', L('saw3')[1], kind[1], NRPN.get(kind[1])]); continue; }
    rows.push([p, n, label, group, def, max, ...kind]);
  } else if (KEPT_NOTE[p]) {
    if (p !== NONE && (CC.has(p) || KNOB.has(p))) throw new Error(`kept parameter ${p} has a control`);
    kept.push([p, n, max, def, ...KEPT_NOTE[p]]);
  } else throw new Error(`parameter ${p} has no place`);
}
for (let i = 0; i < NAME_LENGTH; i++) if (NRPN.get(NAME_AT + i) !== NAME_AT + i || range(NAME_AT + i).max !== 127) throw new Error('the name moved');
const NAME_DEFAULT = String.fromCharCode(...Array.from({ length: NAME_LENGTH }, (_, i) => range(NAME_AT + i).def)).trimEnd();
// the sequence: 6 note lanes of 64 steps, note lane k at 137 + 128k, its velocities 64 further (NRPN = parameter)
for (let p = SEQ_AT; p < COUNT; p++) if (NRPN.get(p) !== p || range(p).max !== 255) throw new Error(`step parameter ${p} moved`);
const SEQ_DEFAULTS = Array.from({ length: COUNT - SEQ_AT }, (_, i) => range(SEQ_AT + i).def);

// ------------------------------------------------------------------ globals: the reply's 24, their texts from the OS's global display
const GLOBAL_COUNT = 24;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 't6-'));
fs.writeFileSync(path.join(tmp, 'g.json'), JSON.stringify(Array.from({ length: GLOBAL_COUNT }, (_, g) => [g, globalRange(g).max])));
execFileSync('python', ['-I', path.join(ROOT, 'tools/sequential/trigon6_emu.py'), SYX, 'globals', path.join(tmp, 'g.json'), path.join(tmp, 'o.json')]);
const SHOWN = JSON.parse(fs.readFileSync(path.join(tmp, 'o.json'), 'utf8'));
fs.rmSync(tmp, { recursive: true, force: true });
const G = {
  0: ['Tuning', 'Transpose'], 1: ['Tuning', 'Master Tune'], 2: ['MIDI', 'MIDI Channel', ['All']],
  3: ['MIDI', 'MIDI Clock', ['Off', 'Out', 'In', 'In Thru', 'In, No Start/Stop']], 4: ['MIDI', 'Clock Port', ['MIDI', 'USB']],
  5: ['MIDI', 'Param Xmit', ['Off', 'CC', 'NRPN', 'CC + Arp/Seq Notes', 'NRPN + Arp/Seq Notes']], 6: ['MIDI', 'Param Rcv', ['Off', 'CC', 'NRPN']],
  7: ['MIDI', 'MIDI Control', ['Off', 'On']], 8: ['MIDI', 'MIDI SysEx', ['MIDI', 'USB']], 9: ['MIDI', 'MIDI Out', ['MIDI', 'USB', 'Both', 'Poly Chain']],
  10: ['Keyboard', 'Local Ctrl', ['Off', 'On']], 11: ['Pedals', 'Seq Jack', ['Normal', 'Trigger', 'Gate', 'Trigger + Gate']],
  12: ['Keyboard', 'Pot Mode', ['Relative', 'Passthru', 'Jump']],
  13: ['Pedals', 'Sustain +/-', ['Normally Open', 'Normally Closed', 'Sustain Open / Seq Closed', 'Sustain Closed / Seq Open']],
  14: ['Tuning', 'Alt Tuning', ['Normal']], 15: ['Keyboard', 'Vel Response'], 16: ['Keyboard', 'AT Response'], 17: ['Global', 'Stereo/Mono', ['Stereo', 'Mono']],
  18: ['MIDI', 'Poly Chain Slave'], 19: ['Global', 'Arp Beat Sync', ['Off', 'On']],
  20: ['MPE', 'Master Pitch Bend Range'], 21: ['MPE', 'Per-Voice Pitch Bend Range'],
  22: ['MPE', 'Y-Axis Destination', ['Low-pass Filter', 'Pulse Width 1', 'Pulse Width 2', 'Pulse Width 3', 'Pulse Width 1 + 2', 'Pulse Width All']],
  23: ['MPE', 'Y-Axis Mode', ['Unipolar', 'Bipolar']],
};
// global 18 is not displayed (0x9D0CE05C draws nothing for it): a Trigon-6 whose MIDI Out turns to Poly Chain sends it
// as NRPN 1045 = 1 to the next one, 0 when it leaves Poly Chain (the global set 0x9D0D0548, as the OB-6's)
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
  if (g === 2 && texts[17] !== 'MPE') throw new Error('MIDI Channel lost MPE');
  globals.push([g, GLOBAL_NRPN.get(g) ?? null, label, group, def, max, texts]);
}

const out = `// Generated by tools/sequential/trigon6_extract.mjs from the Trigon-6 Main OS 1.1.2 and the User's Guide 1.1: do not edit
// by hand. PROGRAM rows: [parameter (= the dump's byte), NRPN or null, label, group, default, max, kind, ...] with kind
// 'n' (the number 0..max), 'L' (an index into LISTS: the Trigon-6's own LED texts, named from the guide, or the guide's
// names where the panel shows the value by LEDs; Osc 3's Saw row carries the reverse-saw byte and its NRPN after the
// list), 'p' (a pitch 0..1400: its high byte's parameter follows) or 'c' (a chord memory note: semitones above the
// chord's lowest, 127 = none). GLOBALS rows: [global, NRPN or null, label, group, default, max, texts for 0..max: shown
// by the OS, or for global 18 (not displayed) from what the OS does with it].
export const LISTS = ${JSON.stringify(LISTS)};
export const PROGRAM = [
${rows.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
/** Bytes the OS keeps that no control or display shows: kept as read. [parameter, NRPN, max, default, name, what the OS does with it] */
export const KEPT = ${JSON.stringify(kept)};
export const NAME_DEFAULT = ${JSON.stringify(NAME_DEFAULT)};
/** The LED texts for the LFO frequency when LFO Sync is on (the display shows text frequency / 14, 0x9D0D0028). */
export const LFO_SYNC = ${JSON.stringify(OS.lfoSync)};
/** The OS's defaults of the sequence, parameters 137-904. */
export const SEQ_DEFAULTS = ${JSON.stringify(SEQ_DEFAULTS)};
export const GLOBALS = [
${globals.map((r) => `  ${JSON.stringify(r)},`).join('\n')}
];
`;
fs.writeFileSync(path.join(ROOT, 'js/devices/defs/dsi-trigon6-data.js'), out.replace(/\r?\n/g, '\r\n'));
console.log(rows.length, 'parameters,', LISTS.length, 'lists,', kept.length, 'kept,', globals.length, 'globals, name default', JSON.stringify(NAME_DEFAULT));
