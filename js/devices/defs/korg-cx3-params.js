// Korg CX-3 (2000) and BX-3: the bytes of a program (128) and of the global settings (256), the messages. From their own system program 2.00,
// which both models share, run in an emulator (tools/korg/cx3/machine.mjs); docs/devices/korg-cx3.md. Texts are the ones on the display.
import { ccName } from '../../core/music.js';

export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
export const PROGRAM = 128, GLOBAL = 256, PROGRAMS = 128, NAME = 12, MODEL = 0x5b, FAMILY = 'korg-cx3';
/** Offsets in a program. */
export const AT = { ex: 0x0c, upper: 0x13, lower: 0x1c, exBars: 0x1c, exPerc: 0x20, dbPerc: 0x25, exType: 0x26, percLevel: 0x27, percSoft: 0x28, percDecay: 0x2a, amp: 0x2c, gain: 0x2d, treble: 0x2e, middle: 0x2f, bass: 0x30, revType: 0x31, revTime: 0x32,
  revMix: 0x33, split: 0x46, percOn: 0x55, percSoftOn: 0x56, percFastOn: 0x57, perc3rd: 0x58, vc: 0x59, vcUpper: 0x5a, vcLower: 0x5b, splitOn: 0x5c, rotary: 0x5d, stopOld: 0x5e, fastOld: 0x5f, wheel: 0x64, exLower: 0x66, speed: 0x71, speaker: 0x7e };
/** Offsets in the global settings. */
export const GL = { globalCh: 9, upperRx: 0x0a, lowerRx: 0x0d, rxProgram: 0x12, rxSysex: 0x13, cc: 0x17, select: 0x3a, map: 0x3b, exPitch: 0xbb, mapper: 0xd5 };
export const FEET = ["16'", "5 1/3'", "8'", "4'", "2 2/3'", "2'", "1 3/5'", "1 1/3'", "1'"];
export const isEx = (d) => d[AT.ex] === 1;
export const slotName = (n) => `${n > 63 ? 'E' : ''}${'ABCDEFGH'[(n >> 3) & 7]}-${(n & 7) + 1}`;

const list = (...t) => t.map((x, i) => [i, x]), OFF_ON = list('Off', 'On'), sw = { options: OFF_ON, control: 'switch' }, ENA = { options: list('Ena', 'Dis') }, PEDALS = { options: list('Off', 'Pedal1', 'Pedal2') };
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const hide = (when) => ({ dynamic: (d) => ({ hidden: when(d) }) }), NORMAL = hide(isEx), EX = hide((d) => !isEx(d));
const WHEEL = ['No Assign', 'ClickLevel', 'Perc Level', 'Perc Decay', 'Rtry FAST', 'Rtry Speed', 'WheelBrake'], WHEEL_EX = [...WHEEL.slice(0, 5), 'ExLm Level', ...WHEEL.slice(5)];
export const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const VC = ['V1', 'C1', 'V2', 'C2', 'V3', 'C3'], REVERBS = ['Room', 'Hall', 'Plate', 'Dark'], TIMES = [0.4, 0.46, 0.52, 0.58, 0.66, 0.74, 0.82, 0.9, 1, 1.2, 1.4, 1.6, 1.8, 2.2, 2.6, 3, 3.4, 4, 4.6, 5.2, 5.8, 6.6, 7.4, 8.2];
/** The reverb times in seconds: each type starts at another place of one row. */
export const reverbTimes = (type) => TIMES.slice([0, 8, 5, 5][type & 3]).slice(0, 16);
const timeList = (d) => reverbTimes(d[AT.revType]).map((t, i) => [i, t.toFixed(2)]);

/** Another mode: the wheel's list has one more entry in EX. */
function setMode(d, v) {
  if (d[AT.ex] === v) return; const w = d[AT.wheel];
  d[AT.wheel] = v ? (w > 4 ? w + 1 : w) : w > 5 ? w - 1 : w === 5 ? 0 : w; d[AT.ex] = v;
}
const SPEEDS = [[2, 'Slow'], [1, 'Fast'], [4, 'Stop'], [3, 'Fast, STOP key on']];
/** 71h holds it since OS 2; older programs have 0 there and use the two bytes before. */
const getSpeed = (d) => (d[AT.speed] >= 1 && d[AT.speed] <= 4 ? d[AT.speed] : d[AT.stopOld] ? 4 : d[AT.fastOld] ? 1 : 2);
const setSpeed = (d, v) => { d[AT.speed] = v; d[AT.fastOld] = v === 1 || v === 3 ? 1 : 0; d[AT.stopOld] = v === 4 ? 1 : 0; };

function programParams(cx) {
  const ps = [], P = (key, label, section, group, offset, min, max, x = {}) => ps.push({ key, label, section, group, offset, min, max, ...(min < 0 ? { signed: true } : {}), ...x });
  const L = (key, label, section, group, offset, options, x = {}) => ps.push({ key, label, section, group, offset, ...(Array.isArray(options) ? { options: list(...options) } : options), ...x });
  const S = 'sound', F = 'effects', C = 'control', bar = { control: 'drawbar' };
  L('mode', 'Mode', S, 'Program', AT.ex, ['Normal', 'EX'], { get: (d) => (isEx(d) ? 1 : 0), set: setMode, generator: false, help: 'Normal: an upper and a lower set of drawbars. EX: 18 drawbars for the upper part, three for the lower. Normal programs are stored in A-1 to H-8, EX programs in EA-1 to EH-8.' });
  P('level', 'Output Level', S, 'Program', 0x0d, 0, 127);
  FEET.forEach((f, i) => P(`u${i}`, f, S, 'Upper', AT.upper + i, 0, 8, { ...bar }));
  FEET.forEach((f, i) => P(`l${i}`, f, S, 'Lower', AT.lower + i, 0, 8, { ...bar, ...NORMAL }));
  upTo(4).forEach((i) => P(`e${i}`, `EX ${i + 1}`, S, 'EX drawbars', AT.exBars + i, 0, 8, { ...bar, bar: 'white', ...EX, help: 'Its pitch comes from EX Drawbar Type and the page Global, EX drawbars.' }));
  ['Perc', "16'", "5 1/3'", 'EX 1', 'EX 2'].forEach((f, i) => P(`p${i}`, f, S, 'EX percussion', AT.exPerc + i, 0, 8, { ...bar, bar: i === 1 || i === 2 ? 'brown' : 'black', ...EX, help: ['The normal percussion, 2nd or 3rd', '', '', 'The pitch of EX drawbar 1', 'The pitch of EX drawbar 2'][i] }));
  ["16'", "8'", "4'"].forEach((f, i) => P(`x${i}`, f, S, 'EX lower', AT.exLower + i, 0, 8, { ...bar, ...EX }));
  P('exType', 'ExDrawbar Type', S, 'EX drawbars', AT.exType, 0, 3, { options: list('1', '2', '3', '4'), ...EX, help: 'Which of the four sets of pitches the EX drawbars have (page Global).' });
  L('wheelType', 'Wheel Type', S, 'Tone wheels', 0x0e, ['Vintage', 'Clean']); L('curve', 'DB LevelCurve', S, 'Tone wheels', 0x6a, ['Bright', 'Mellow'], { help: 'How the level follows a drawbar.' });
  P('overtone', 'OverTone Level', S, 'Tone wheels', 0x0f, 0, 99); P('leakage', 'Leakage Level', S, 'Tone wheels', 0x10, 0, 99); P('noise', 'Noise Level', S, 'Tone wheels', 0x69, 0, 99);
  P('onClick', 'On Click Level', S, 'Tone wheels', 0x11, 0, 99); P('offClick', 'Off Click Level', S, 'Tone wheels', 0x12, 0, 99);
  L('percOn', 'ON', S, 'Percussion', AT.percOn, sw, { help: "Normal programs: heard while DRAWBAR 2 is selected for the upper keyboard, or the drawbar preset with DBPreset's Perc at Ena."  }); L('percSoftOn', 'SOFT', S, 'Percussion', AT.percSoftOn, sw); L('percFastOn', 'FAST', S, 'Percussion', AT.percFastOn, sw); L('perc3rd', '3rd', S, 'Percussion', AT.perc3rd, sw, { help: "On: 2 2/3'. Off: 4'." });
  L('dbPerc', "DBPreset's Perc", S, 'Percussion', AT.dbPerc, ['Dis', 'Ena'], { ...NORMAL, help: 'Whether the percussion is heard while the drawbar preset is selected.' });
  P('percLevel', 'Perc Nrml Level', S, 'Percussion', AT.percLevel, 0, 99); P('percSoft', 'Perc Soft Offset', S, 'Percussion', AT.percSoft, -99, 0); P('percDb', 'NormalPerc DB ATT', S, 'Percussion', 0x29, 0, 99, { help: 'How much the drawbars go down while the percussion is on and not soft.' });
  P('percDecay', 'Perc Fast Decay', S, 'Percussion', AT.percDecay, 0, 99); P('percSlow', 'Perc Slow Offset', S, 'Percussion', 0x2b, 0, 99);
  if (cx) {
    L('splitOn', 'SPLIT', S, 'Split', AT.splitOn, sw); P('splitPoint', 'Split Point', S, 'Split', AT.split, 0, 60, { options: upTo(61).map((v) => [v, `${NOTES[v % 12]}${2 + Math.floor(v / 12)}`]) });
    P('splitUp', 'Split UpperOctave', S, 'Split', 0x47, -2, 0); P('splitLo', 'Split LowerOctave', S, 'Split', 0x48, 0, 2);
  }
  L('vc', 'Vibrato/Chorus', F, 'Vibrato and chorus', AT.vc, VC, { help: 'V: vibrato. C: chorus.' }); L('vcUpper', 'UPPER', F, 'Vibrato and chorus', AT.vcUpper, sw); L('vcLower', 'LOWER', F, 'Vibrato and chorus', AT.vcLower, sw);
  L('amp', 'Amp Type', F, 'Amp', AT.amp, ['Type1', 'Type2', 'PreAmp'], { help: 'The rotary speaker works with Type1 and Type2.' }); L('speaker', 'Spkr Simulator', F, 'Amp', AT.speaker, ['On', 'Off']);
  P('gain', 'Amp Gain', F, 'Amp', AT.gain, 0, 99); [['treble', 'Treble'], ['middle', 'Middle'], ['bass', 'Bass']].forEach(([k, l]) => P(k, l, F, 'Amp', AT[k], -10, 10, { bias: 10, signed: false, control: 'knob', format: plus }));
  L('revType', 'Reverb Type', F, 'Reverb', AT.revType, REVERBS); P('revTime', 'Reverb Time', F, 'Reverb', AT.revTime, 0, 15, { options: timeList(new Uint8Array(PROGRAM)), dynamic: (d) => ({ options: timeList(d) }), help: 'Seconds; each type has its own times.' }); P('revMix', 'Reverb Mix Level', F, 'Reverb', AT.revMix, 0, 99); L('revRoute', 'Rev Routing', F, 'Reverb', 0x34, ['Rot->Rev', 'Rev->Rot'], { help: 'Which comes first, the rotary speaker or the reverb.' });
  L('rotary', 'ON', F, 'Rotary speaker', AT.rotary, sw); ps.push({ key: 'speed', label: 'Speed', section: F, group: 'Rotary speaker', offset: AT.speed, options: SPEEDS, get: getSpeed, set: setSpeed });
  P('horn', 'Horn : Rotor', F, 'Rotary speaker', 0x35, 0, 100, { format: (v) => `${v} : ${100 - v}` });
  [['Horn Slow Speed', 0x36], ['Horn Fast Speed', 0x37], ['Rotor Slow Speed', 0x38], ['Rotor Fast Speed', 0x39]].forEach(([l, o]) => P(`r${o.toString(16)}`, l, F, 'Rotary speeds', o, 0, 99));
  ['Horn Up', 'Horn Down', 'Horn Stop', 'Horn Start', 'Rotor Up', 'Rotor Down', 'Rotor Stop', 'Rotor Start'].forEach((l, i) => P(`t${i}`, `${l} Transit`, F, 'Rotary transit times', 0x3a + i, 0, 99, { help: ['Slow to fast', 'Fast to slow', 'Turning to stop', 'Stop to turning'][i % 4] }));
  ['Horn Mic Distance', 'Horn Mic Spread', 'Rotor Mic Distance', 'Rotor Mic Spread'].forEach((l, i) => P(`m${i}`, l, F, 'Rotary microphones', 0x42 + i, 0, 99));
  ps.push({ key: 'wheel', label: 'ModWheel', section: C, group: 'Wheel', offset: AT.wheel, options: list(...WHEEL_EX), dynamic: (d) => ({ options: list(...(isEx(d) ? WHEEL_EX : WHEEL)) }) }); P('wheelRange', 'ModWheel Range', C, 'Wheel', 0x65, -99, 99);
  const ctrl = (key, label, offset, x = {}) => L(key, `${label} Ctrl`, C, 'Pedals', offset, PEDALS, x), HOW = ['Alternate', 'Momentary'];
  ctrl('holdU', 'Hold Upper', 0x49); ctrl('holdL', 'Hold Lower', 0x4a); if (cx) ctrl('splitCtrl', 'Split Sw', 0x4b);
  for (const [k, l, o, m] of [['brake', 'Wheel Brake', 0x4c, 0x6d], ['fast', 'Rotary FAST', 0x4d, 0x6b], ['stop', 'Rotary STOP', 0x4e, 0x6c]]) { ctrl(k, l, o); L(`${k}How`, `${l} Pedal`, C, 'Pedals', m, HOW); }
  for (const [k, l, o] of [['gainP', 'Amp Gain', 0x4f], ['mixP', 'Rev Mix', 0x52]]) { L(k, `${l} Ctrl`, C, 'Pedal ranges', o, PEDALS); P(`${k}Min`, `${l} Ctrl Min`, C, 'Pedal ranges', o + 1, 0, 99); P(`${k}Max`, `${l} Ctrl Max`, C, 'Pedal ranges', o + 2, 0, 99); }
  return ps;
}
export const PROGRAM_PARAMS = { cx: programParams(true), bx: programParams(false) };

// ------------------------------------------------------------------ global
export const CC_NUMBERS = [...upTo(96).filter((n) => n && n !== 32).map((n) => [n, `${n} ${ccName(n)}`.replace(/^(\d+) CC \1$/, '$1')]), [96, 'Off']];
/** The controllers with a number of their own, in the order of the memory. */
export const CC_LIST = ['Upper DB Sel', 'Lower DB Sel', ...FEET.map((f) => `Drawbar1 ${f}`), ...FEET.map((f) => `Drawbar2 ${f}`), 'Expression', 'Rotary ON', 'Rotary FAST', 'Rotary STOP', 'V/C Select', 'V/C UPPER', 'V/C LOWER', 'Percussion ON', 'Percussion SOFT', 'Percussion FAST', 'Percussion 3rd', 'Hold', 'Wheel Brake', 'Amp Gain', 'Reverb Level'];
const CC_FACTORY = [79, 80, ...upTo(9).map((i) => 16 + i), ...upTo(9).map((i) => 70 + i), 11, 81, 82, 83, 84, 85, 86, 87, 88, 94, 95, 64, 93, 92, 91];
export const EX_PITCH = [[7, 9, 12, 17], [9, 12, 17, 29], [9, 12, 15, 17], [7, 9, 15, 17]];
function globalParams(cx) {
  const ps = [], P = (key, label, section, group, offset, min, max, x = {}) => ps.push({ key, label, section, group, offset, min, max, ...(min < 0 ? { signed: true } : {}), ...x }), L = (key, label, section, group, offset, o, x = {}) => ps.push({ key, label, section, group, offset, ...(Array.isArray(o) ? { options: list(...o) } : o), ...x });
  const G = 'general', M = 'midi', CH = upTo(16).map((v) => [v, String(v + 1)]), CH_OFF = [...CH, [16, 'Off']];
  P('tune', 'Master Tune', G, 'Tuning', 0, -50, 50, { format: (v) => `${(440 + v / 5).toFixed(1)}Hz` }); P('transpose', 'Transpose', G, 'Tuning', 1, -12, 12, { format: plus }); P('bend', 'Pitch Bend Range', G, 'Tuning', 0x11, -7, 7, { format: plus });
  P('expMin', 'Exp Minimum Level', G, 'Expression', 2, 0, 30); L('expCtrl', 'Exp Ctrl', G, 'Expression', 3, ['Both Indiv', 'Knob Only', 'Pedal Only', 'Both Multi']);
  L('params', 'Prog Chng', G, 'Programs', 8, ['All Params', 'Int.Params'], { help: 'What a program change loads: all, or not the settings of the panel keys.' }); L('progUp', 'Prog Up Ctrl', G, 'Programs', 4, PEDALS); L('progDown', 'Prog Down Ctrl', G, 'Programs', 5, PEDALS);
  L('pol1', 'Pedal1 Sw Polarity', G, 'Pedals and keys', 6, ['-', '+']); L('pol2', 'Pedal2 Sw Polarity', G, 'Pedals and keys', 7, ['-', '+']); L('trigger', 'Key Trigger', G, 'Pedals and keys', 0xd0, ['Shallow', 'Deep']); L('brakeSpeed', 'WheelBrakeSpeed', G, 'Pedals and keys', 0xd4, ['Fast', 'Slow']);
  const SELECT = (shift) => ({ options: list('Preset', 'Drawbar 1', 'Drawbar 2'), get: (d) => { const b = d[GL.select] >> shift; return b & 2 ? 1 : b & 4 ? 2 : 0; }, set: (d, v) => { d[GL.select] = (d[GL.select] & ~(7 << shift)) | (1 << (shift + v)); } });
  L('selU', 'Upper', G, 'Default DB Select', GL.select, SELECT(3), { help: 'Selected after power on.' }); L('selL', 'Lower', G, 'Default DB Select', GL.select, SELECT(0), { help: 'Selected after power on.' });
  P('globalCh', 'Global ch', M, 'MIDI', GL.globalCh, 0, 15, { options: CH, help: 'This editor uses the channel selected at the top: change both.' }); P('velocity', 'Fixed Velocity', M, 'MIDI', 0x10, 1, 127); L('local', 'Local Cntrl', M, 'MIDI', 0x16, ['On', 'Off']);
  L('rxProg', 'Rx Prg Chng', M, 'Filters', GL.rxProgram, ENA); L('rxSysex', 'Rx Sys Exc', M, 'Filters', GL.rxSysex, ENA, { help: 'Dis: this editor cannot read or change the unit any more until you set it to Ena on the unit.' }); L('rxCc', 'Rx C.Change', M, 'Filters', 0x14, ENA); L('txCc', 'Tx C.Change', M, 'Filters', 0x15, ENA);
  if (cx) { L('merge', 'Merge Lower Msg', M, 'Filters', 0xcb, ['Off', 'On']); L('inLower', 'MIDI IN to Lower', M, 'Filters', 0xdb, ['Off', 'On']); }
  [['upper', 'Upper', 0x0a], ['lower', 'Lower', 0x0d]].forEach(([s, l, o]) => { P(`${s}Rx`, 'Rx ch', s, l, o, 0, 15, { options: CH }); P(`${s}Tx`, 'Tx ch', s, l, o + 1, 0, 16, { options: CH_OFF, help: 'Notes with the fixed velocity' }); P(`${s}2nd`, '2nd ch', s, l, o + 2, 0, 16, { options: CH_OFF, help: 'The notes once more, with the velocity you play' }); });
  CC_LIST.forEach((l, i) => ps.push({ key: `cc${i}`, label: l, section: 'cc', group: i < 2 ? 'Drawbar select' : i < 11 ? 'Drawbar 1' : i < 20 ? 'Drawbar 2' : i < 24 ? 'Expression and rotary' : i < 27 ? 'Vibrato and chorus' : i < 31 ? 'Percussion' : 'Others', offset: GL.cc + i, options: CC_NUMBERS, control: 'list' }));
  EX_PITCH.forEach((r, t) => r.forEach((_, i) => ps.push({ key: `ex${t}${i}`, label: `EX ${i + 1}`, section: 'ex', group: `Type ${t + 1}`, offset: GL.exPitch + 4 * t + i, options: upTo(30).map((v) => [v, plus(v - 5)]), control: 'list', help: "Semitones above the 1' drawbar" })));
  L('mapper', 'Prog Mapper', 'map', 'Program mapper', GL.mapper, ENA, { help: 'Ena: the programs have the numbers given here. Dis: 0 to 127 in order.' });
  upTo(PROGRAMS).forEach((i) => P(`map${i}`, slotName(i), 'map', `Programs ${slotName(i & ~7)} to ${slotName(i | 7)}`, GL.map + i, 0, 127, { control: 'number', help: 'The program change number that selects this program. With one number twice the first program counts.' }));
  return ps;
}
export const GLOBAL_PARAMS = { cx: globalParams(true), bx: globalParams(false) };

// ------------------------------------------------------------------ names, starting points
const char = (c) => (c >= 32 && c < 127 ? c : 32);
export const nameOf = (d) => String.fromCharCode(...Array.from(d.subarray(0, NAME), char)).trimEnd();
export const withName = (d, name) => { const e = Uint8Array.from(d), s = String(name ?? '').padEnd(NAME); for (let i = 0; i < NAME; i++) e[i] = char(s.charCodeAt(i)); return e; };
/** A plain organ of our own: three drawbars, slow rotary speaker, a little reverb. */
export function initProgram(name = 'Init', ex = false) {
  const d = new Uint8Array(PROGRAM), p = { [AT.ex]: ex ? 1 : 0, 0x0d: 100, 0x0f: 50, 0x10: 20, 0x11: 40, 0x12: 20, [AT.percLevel]: 70, [AT.percSoft]: 236, 0x29: 20, [AT.percDecay]: 60, 0x2b: 30, [AT.gain]: 10, 0x2e: 10, 0x2f: 10, 0x30: 10, [AT.revType]: 1, [AT.revTime]: 6, [AT.revMix]: 12, 0x35: 50,
    0x36: 30, 0x37: 60, 0x38: 30, 0x39: 60, 0x3a: 30, 0x3b: 40, 0x3c: 40, 0x3d: 30, 0x3e: 60, 0x3f: 60, 0x40: 60, 0x41: 60, 0x42: 30, 0x43: 60, 0x44: 30, 0x45: 40, [AT.split]: 24, 0x51: 99, 0x54: 99, [AT.dbPerc]: 1, [AT.perc3rd]: 1, [AT.vc]: 5, [AT.rotary]: 1, [AT.speed]: 2, [AT.wheel]: 4, 0x65: 99, 0x69: 10 };
  for (const [o, v] of Object.entries(p)) d[o] = v; d.fill(8, AT.upper, AT.upper + 3); if (!ex) d.fill(8, AT.lower, AT.lower + 2); return withName(d, name);
}
export function initGlobal() {
  const d = new Uint8Array(GLOBAL); d.set([0, 0, 12, 3], 0); d.set([0, 0, 0, 16, 1, 1, 16, 64], 9); d.set(CC_FACTORY, GL.cc); d[GL.select] = 9; d.set(upTo(PROGRAMS), GL.map); EX_PITCH.forEach((r, i) => d.set(r, GL.exPitch + 4 * i)); return d;
}

// ------------------------------------------------------------------ messages
/** 7 bytes as 8: first the top bits of the seven, bit j for byte j. */
export const pack = (d) => { const o = []; for (let i = 0; i < d.length; i += 7) { const g = Array.from(d.slice(i, i + 7)); o.push(g.reduce((a, v, j) => a | ((v >> 7) << j), 0), ...g.map((v) => v & 127)); } return o; };
export const unpack = (p) => { const o = []; for (let i = 0; i < p.length; i += 8) for (let j = 1; j < 8 && i + j < p.length; j++) o.push(p[i + j] | (((p[i] >> (j - 1)) & 1) << 7)); return Uint8Array.from(o); };
export const FN = { askGlobal: 0x0e, askAll: 0x0f, askProgram: 0x10, askPrograms: 0x1c, write: 0x11, program: 0x40, programs: 0x4c, all: 0x50, global: 0x51, written: 0x21, refused: 0x22, done: 0x23, error: 0x24 };
const head = (ctx, ...b) => [0xf0, 0x42, 0x30 | ((ctx?.channel ?? 0) & 15), MODEL, ...b, 0xf7], packed = (ctx, fn, d, ...first) => head(ctx, fn, ...first, ...pack(d));
const ALL = PROGRAMS * PROGRAM, size = (d, n) => { if (d.length !== n) throw new Error(`Needs ${n} bytes`); return d; }, dumpLength = (n) => 6 + n + Math.ceil(n / 7);
export const M = {
  askGlobal: (ctx) => head(ctx, FN.askGlobal), askAll: (ctx) => head(ctx, FN.askAll), askProgram: (ctx) => head(ctx, FN.askProgram), askPrograms: (ctx) => head(ctx, FN.askPrograms),
  write: (ctx, n) => { if (!Number.isInteger(n) || n < 0 || n >= PROGRAMS) throw new Error('No such program'); return head(ctx, FN.write, 0, n); },
  // the three others have a 0 before the packed data
  program: (ctx, d) => packed(ctx, FN.program, size(d, PROGRAM)), programs: (ctx, d) => packed(ctx, FN.programs, size(d, ALL), 0), global: (ctx, d) => packed(ctx, FN.global, size(d, GLOBAL), 0), all: (ctx, d) => packed(ctx, FN.all, size(d, ALL + GLOBAL), 0),
  select: (ctx, n) => [0xc0 | ((ctx?.channel ?? 0) & 15), n & 127], cc: (ctx, n, v) => [0xb0 | ((ctx?.channel ?? 0) & 15), n, v],
};
const LENGTH = { 0x0e: 6, 0x0f: 6, 0x10: 6, 0x1c: 6, 0x11: 8, 0x21: 6, 0x22: 6, 0x23: 6, 0x24: 6, 0x40: dumpLength(PROGRAM), 0x4c: dumpLength(ALL) + 1, 0x50: dumpLength(ALL + GLOBAL) + 1, 0x51: dumpLength(GLOBAL) + 1 };
export const isOurs = (b) => b?.length > 5 && b[0] === 0xf0 && b[1] === 0x42 && (b[2] & 0xf0) === 0x30 && b[3] === MODEL && b[b.length - 1] === 0xf7;
/** The function of a whole message of these units, null for anything else. */
export const fnOf = (b) => (isOurs(b) && b.length === LENGTH[b[4]] && b.slice(4, -1).every((x) => x < 128) ? b[4] : null);
export const is = (...fns) => (raw) => fns.includes(fnOf(raw));
export const programOf = (b) => unpack(b.slice(5, -1)), bodyOf = (b) => unpack(b.slice(6, -1));
export const programsIn = (d) => upTo(PROGRAMS).map((i) => d.slice(i * PROGRAM, (i + 1) * PROGRAM));

// ------------------------------------------------------------------ the panel over MIDI
const DRAW = [14, 28, 42, 56, 71, 85, 99, 114];
/** The drawbar position of a controller value, as the unit takes it. */
export const barOf = (v) => DRAW.filter((t) => v >= t).length;
const on = (v) => (v > 63 ? 1 : 0);
/** A controller from the unit's panel: puts it into the program `d` (a copy comes back), or null. `sel`: the drawbars in use, [upper, lower]. */
export function fromPanel(raw, d, global, sel) {
  if ((raw[0] & 0xf0) !== 0xb0) return null;
  const numbers = (global ?? initGlobal()).subarray(GL.cc, GL.cc + CC_LIST.length), v = raw[2], k = numbers.indexOf(raw[1]);
  if (k < 0 || raw[1] === 96) return null;
  if (k < 2) { sel[k] = v < 44 ? 0 : v < 88 ? 1 : 2; return null; }
  const e = Uint8Array.from(d);
  if (k < 20) {
    const set = k < 11 ? 1 : 2, i = (k - 2) % 9;
    if (isEx(d)) { if (!sel[0]) return null; e[(set === 1 ? AT.upper : AT.exBars) + i] = barOf(v); return e; }
    if (sel[0] !== set && sel[1] !== set) return null;
    if (sel[0] === set) e[AT.upper + i] = barOf(v); if (sel[1] === set) e[AT.lower + i] = barOf(v); return e;
  }
  const s = getSpeed(d);
  switch (k) {
    case 21: e[AT.rotary] = on(v); return e;
    case 22: setSpeed(e, on(v) ? (s === 4 ? 3 : s === 2 ? 1 : s) : s === 3 ? 4 : s === 1 ? 2 : s); return e;
    case 23: setSpeed(e, on(v) ? (s === 1 ? 3 : s === 2 ? 4 : s) : s === 3 ? 1 : s === 4 ? 2 : s); return e;
    case 24: e[AT.vc] = Math.min(5, Math.floor(v / 22)); return e; case 25: e[AT.vcUpper] = on(v); return e; case 26: e[AT.vcLower] = on(v); return e;
    case 27: e[AT.percOn] = on(v); return e; case 28: e[AT.percSoftOn] = on(v); return e; case 29: e[AT.percFastOn] = on(v); return e; case 30: e[AT.perc3rd] = on(v); return e;
    case 33: e[AT.gain] = (v * 198) >> 8; return e; case 34: e[AT.revMix] = (v * 198) >> 8; return e;
    default: return null;
  }
}
