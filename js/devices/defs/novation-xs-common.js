// Novation X-Station (25, 49 and 61 keys): the XioSynth's sound engine without the X-Gator, and its own controller
// templates with two effects processors. From its operating system (3.0.03, H8S), run in an emulator of the board
// (tools/novation/h8/xio_board.mjs). Every byte, where the OS reads it and the text the display shows:
// docs/devices/novation-xio.md.
//
// Sounds: the XioSynth's message (novation-xio-common.js), taken in Synth mode only.
//   NEVER ask for one (types 40 / 41): as on the Xio, the OS writes the answer over address 0 and crashes.
// Templates: F0 00 20 29 02 00 7F <0 current / 1 memory> 00 18 03 00 <0-39> [8192] 12 34 F7. No request. Numbers 28 and
//   29 are the unit's own synth layout: never sent, not recognised as a template.
// Settings: in no message, on the panel only.

import { named } from '../../core/model/memmap.js';
import { ROWS, CTL, T, GROUP, RESERVED, PSIZE, NAME_AT, toParam, nameBox, textAt, putText, signed, range, ONOFF, NOTE_LIST, CHANNELS, initProgram as ksInit, programName, xioSound } from './novation-ks-common.js';
import { ksTranslator } from './novation-ks-translate.js';
import { EXTRA_ROWS, EQ, KIND, KINDS, MMC, BUTTON_TYPES, NOMENU, XIO_FAMILY, xioRow, withRest, waitFor, fromKs, slotName, controllerMap, soundObject } from './novation-xio-common.js';

const hex = (v) => v.toString(16).padStart(2, '0');

// ------------------------------------------------------------------ sounds
export const XS_USED = 0xdd; // the stored bytes; behind them the edit buffer holds unpacked copies
// Bytes D2-DC have no controller: the OS's table gives them NRPN 113-123, but it takes none above 111 (16A84).
const COMP = 'Compressor';
const COMP_ROWS = [
  [0xd6, 'fx', COMP, 'Ratio', { min: 0, max: 127, format: (v) => `${((v + 10) / 10).toFixed(1)} : 1` }], [0xd7, 'fx', COMP, 'Threshold', { min: 0, max: 127, format: (v) => `${signed(v)} dB` }],
  [0xdc, 'fx', COMP, 'Auto gain', 'u'], [0xd8, 'fx', COMP, 'Attack', 'u'], [0xd9, 'fx', COMP, 'Release', 'u'], [0xda, 'fx', COMP, 'Hold time', 'u'], [0xdb, 'fx', COMP, 'Peak sensitivity', 'u', NOMENU],
];
export function xsParams() {
  const rows = [...ROWS.map((r) => (r[0] === 0x54 ? [...r.slice(0, 5), 'Also the clock of every Sync setting'] : xioRow(r))), ...EXTRA_ROWS.filter((r) => r[0] < 0xd6), ...COMP_ROWS];
  return withRest(rows.map((r) => {
    const { drums, ...p } = toParam(r, null);
    return { ...p, section: p.section === 'pad' ? 'lfo' : p.section, ctl: r[0] <= 0xba ? CTL[r[0]] : 0 };
  }), PSIZE, [[NAME_AT, 16]], 'panel');
}
const TAIL = [0x7f, 64, 64, 64, 64, 0, 44, 0, 64, 32, 0, 0x7f]; // D1-DC: the OS's defaults
export function initXs() { const d = ksInit(); d.set(TAIL, 0xd1); return d; }
export function cleanXs(d) {
  const o = new Uint8Array(PSIZE);
  o.set(Array.from(d).slice(0, XS_USED), 0);
  if (o[0xd1] !== 0x7f) o.set(TAIL, 0xd1); // as the OS does with a sound that lacks them
  return o;
}

// ------------------------------------------------------------------ messages
const ID = [0xf0, 0x00, 0x20, 0x29];
const DATA = 13;
export const TSIZE = 0x2000;
const TEMPLATE_LEN = DATA + TSIZE + 3;
export const TEMPLATES = 40;
/** 'sound', 'stored', 'template', 'table' (the unit's own synth layout) or null. */
export function xsKind(raw) {
  if (!raw || raw.length < 14 || !ID.every((b, i) => raw[i] === b) || raw[raw.length - 1] !== 0xf7) return null;
  if (raw[4] === 1 && raw[5] === 0x42 && raw.length === 270 && raw[7] < 2) return raw[7] ? 'stored' : 'sound';
  if (raw[4] !== 2 || raw[5] !== 0) return null;
  return raw[12] >= TEMPLATES ? 'table' : raw.length === TEMPLATE_LEN ? 'template' : null;
}
const clean = (d) => Array.from(d, (x) => x & 0x7f);
const soundMsg = (type, bank, prog, d) => [...ID, 1, 0x42, 0x7f, type, type, 0x10, 0, bank, prog, ...clean(cleanXs(d)), 0xf7];
const templateMsg = (to, i, d) => [...ID, 2, 0, 0x7f, to, 0, 0x18, 3, 0, i, ...clean(d.slice(0, TSIZE)), 0x12, 0x34, 0xf7];
export const M = {
  sound: (d) => soundMsg(0, 0, 0, d),
  store: (bank, prog, d) => soundMsg(1, bank, prog, d),
  template: (d) => templateMsg(0, 0, d),
  /** Into memory, with its own number in the data (byte 10), as the unit stores it. */
  storeTemplate: (i, d) => { const o = Uint8Array.from(d); o[H.number] = i; return templateMsg(1, i, o); },
};
export const decodeSound = (raw) => cleanXs(raw.slice(DATA, DATA + PSIZE));
export const decodeTemplate = (raw) => Uint8Array.from(raw.slice(DATA, DATA + TSIZE));

// ------------------------------------------------------------------ templates: the settings, 150 controls of 52 bytes
export const CONTROLS = 149; // the last of the 150 is no control of the unit
const FIRST = 0x188;
const CSIZE = 52;
export const controlAt = (i) => FIRST + CSIZE * i;
const [TYPE, LOW, HIGH, PORTS, FLAGS, SHOW, MSB, NUM, CHAN, VALUE] = range(10, 0x10);
const END = 0x1b; const VPOS = 0x1c; const BYTES = 0x1d; const STEP = 0x2f;
const SX = 18;
const TEMPLATE_CHANGE = 12;
const H = { number: 0x10, maker: 0x11, channel: 0x1f, bank: 0x20, program: 0x21, velocity: 0x22, octave: 0x23, flags: 0x24, override: 0x25, padX: 0x26, padY: 0x27, input: 0x28, in1: 0x2a, in2: 0x2e, stereo: 0x32, fx1: 0x38, fx2: 0x78, zonesSet: 0xb8, zones: 0xb9, zone: 0xba };
const MAKER_LEN = 13;

const OSC = ['Waveform', 'Semitone', 'Detune', 'Level', 'PWM position', 'PWM by LFO', 'PWM by envelope', 'Octave', 'Env depth', 'LFO depth', 'Sync'];
const FILTER = ['Frequency', 'Resonance', 'Key track', 'Env depth', 'LFO depth', 'Overdrive', 'Slope', 'Type', 'HPF'];
const LFO = ['Speed', 'Delay', 'Waveform', 'Dest'];
const ADSR = ['attack', 'decay', 'sustain', 'release'];
const TOP = ['Mono / Poly', 'Gate (Amp)', 'Hold', 'On / Off', 'Dest', 'Gate (Mod)', 'F1', 'F2', 'F3'];
/** The controls in the order of the template: [section, name on the panel, button?]. */
const PLACES = [
  ['osc1', 'Portamento'], ['osc1', 'Unison', true],
  ...[['osc1', 'Osc 1'], ['osc2', 'Osc 2'], ['osc3', 'Osc 3'], ['noise', 'Noise'], ['ring', 'Ring mod']].flatMap(([s, n]) => OSC.map((c, k) => [s, `${n}: ${c}`, k === 7 || k === 10])),
  ...[1, 2].flatMap((n) => FILTER.map((c, k) => [`filter${n}`, `Filter ${n}: ${c}`, k > 5])),
  ...[1, 2, 3].flatMap((n) => LFO.map((c, k) => ['lfo', `LFO ${n}: ${c}`, k > 1])),
  ...[['env2', 'Mod Env'], ['env3', 'Env 3']].flatMap(([s, n]) => [...ADSR.map((c) => [s, `${n} selected: Amp ${c}`]), ...ADSR.map((c) => [s, `${n} ${c}`]), ...TOP.map((c) => [s, `${n} selected: ${c}`, true])]),
  ...['Amp Env', 'Mod Env', 'Env 3'].flatMap((n) => ['Velocity', 'Trigger', 'Repeat'].map((c, k) => ['misc', `${n}: ${c}`, k > 0])),
  ['misc', 'Arp tempo'], ['misc', 'Arp on', true], ['misc', 'Arp latch', true], ['misc', 'Effects level'], ['misc', 'Effects select', true], ['misc', 'Effects control'],
  ['play', 'Sustain pedal', true], ['play', 'Expression pedal'], ['play', 'Pitch bend (joystick)'], ['play', 'Modulation (joystick)'], ...['X1', 'Y1', 'X2', 'Y2'].map((c) => ['play', `Touchpad ${c}`]),
  ...['Stop', 'Play', 'Record', 'Forward', 'Rewind'].map((c) => ['trans', c, true]),
];
export const placeOf = (i) => PLACES[i][1];
export const isButton = (i) => !!PLACES[i][2];
const isPad = (i) => i >= 140 && i <= 143;
const BEND = 138;
export const controlName = (d, i) => textAt(d, controlAt(i));
const KIND_NAME = (k) => (k === TEMPLATE_CHANGE ? 'Template change' : KINDS[k]);
/** What the unit's menu offers for each control (5698). */
export const kindsOf = (i) => [0, 1, 2, 3, KIND.sysex, ...(isButton(i) ? [KIND.mmc, KIND.note, KIND.program, TEMPLATE_CHANGE] : i === BEND || isPad(i) ? [KIND.bend] : [])].map((k) => [k, KIND_NAME(k)]);
const PORT = named(['Off', 'USB', 'MIDI 1', 'USB + MIDI 1', 'MIDI 2', 'USB + MIDI 2', 'MIDI 1 + 2', 'All']);
const PAD_X = named(['No spring', 'Spring left', 'Spring centre']);
const PAD_Y = named(['No spring', 'Spring down', 'Spring centre']);
const direction = (d, at) => { d[at + FLAGS] = (d[at + FLAGS] & ~0x10) | (d[at + LOW] > d[at + HIGH] ? 0x10 : 0); }; // 5CEC
const buttonType = (d, at) => (d[at + PORTS] & 4 ? 1 : d[at + PORTS] & 8 ? 2 : d[at + FLAGS] & 0x20 ? 3 : 0);
const plain = (d, at) => { d[at + PORTS] &= ~0x0c; d[at + FLAGS] &= ~0x30; };
const sxCount = (d, at) => (d[at + END] ? Math.min(d[at + END], SX + 1) - 1 : SX);

/** A new control type, with what the unit resets for it (56FE-57F8). A new SysEx message starts empty. */
export function setKind(d, i, v) {
  const at = controlAt(i);
  const old = d[at + TYPE];
  d[at + TYPE] = v;
  if (v === old) return;
  if (old === KIND.mmc) d[at + SHOW] &= 0x70;
  if (v === KIND.mmc) { plain(d, at); d[at + SHOW] = (d[at + SHOW] & 0x70) | 2; d[at + VALUE] = 1; d[at + LOW] = 1; }
  if (v === KIND.note) { d[at + SHOW] &= 0x70; d[at + HIGH] = 0; plain(d, at); }
  if (v === KIND.program || v === TEMPLATE_CHANGE) { plain(d, at); d[at + VALUE] = d[at + LOW]; }
  if (v === TEMPLATE_CHANGE && (d[at + LOW] < 1 || d[at + LOW] > TEMPLATES)) { d[at + LOW] = 1; d[at + VALUE] = 1; }
  if (v === KIND.sysex && !d[at + END]) d[at + END] = 1;
}

const own = (key, offset, section, group, label, spec) => ({ key, offset, section, group, label, generator: false, ...spec, ...(spec.options ? { control: 'list' } : {}) });

function controlParams(i) {
  const at = controlAt(i);
  const [section, group, button] = PLACES[i];
  const t = (d) => d[at + TYPE];
  const only = (list, more) => (d) => ({ ...(list.includes(t(d)) ? {} : { hidden: true }), ...more?.(d) });
  const numbered = [KIND.cc, KIND.nrpn, KIND.rpn];
  const ranged = [...numbered, KIND.sysex];
  const p = (k, o, label, spec) => own(`c${i + 1}${k}`, at + o, section, group, label, spec);
  const shown = (d) => (v) => (d[at + SHOW] & 0x20 ? `Fixed (${v})` : (d[at + SHOW] & 15) === 1 ? signed(v) : String(v));
  const value = (d) => (t(d) === KIND.note ? { label: 'Velocity', format: String } : t(d) === KIND.program ? { label: 'Program', format: String } : { format: shown(d) });
  const setLimit = (o) => (d, v) => { d[at + o] = v; direction(d, at); if (o === LOW && t(d) >= KIND.note) d[at + VALUE] = v; };
  return [
    p('t', TYPE, 'Type', { options: kindsOf(i), set: (d, v) => setKind(d, i, v) }),
    p('n', NUM, 'Controller', { min: 0, max: 127, dynamic: only([...numbered, KIND.note], (d) => (t(d) === KIND.note ? { label: 'Note', options: NOTE_LIST, control: 'list' } : { label: t(d) === KIND.cc ? 'Controller' : 'Number, low byte', control: t(d) === KIND.cc ? 'cc' : undefined })) }),
    p('m', MSB, 'Number, high byte', { min: 0, max: 127, dynamic: only([KIND.nrpn, KIND.rpn]) }),
    ...(button ? [
      p('c', VALUE, 'Command', { options: MMC, get: (d) => d[at + VALUE], set: (d, v) => { d[at + VALUE] = v; d[at + LOW] = v; }, dynamic: only([KIND.mmc]) }),
      p('g', LOW, 'Template', { options: range(TEMPLATES, 1).map((v) => [v, String(v)]), set: (d, v) => { d[at + LOW] = v; d[at + VALUE] = v; }, dynamic: only([TEMPLATE_CHANGE]) }),
      p('b', PORTS, 'Button', {
        options: BUTTON_TYPES, get: (d) => buttonType(d, at), help: 'Normal: low value when pressed. Momentary: low, then high when released. Toggle: high and low in turn. Step: up by Step size',
        set: (d, v) => { d[at + PORTS] = (d[at + PORTS] & ~0x0c) | (v === 1 ? 4 : v === 2 ? 8 : 0); d[at + FLAGS] = (d[at + FLAGS] & ~0x20) | (v === 3 ? 0x20 : 0); },
        dynamic: only([...ranged, KIND.note], (d) => ({ options: t(d) === KIND.note ? BUTTON_TYPES.slice(0, 3) : BUTTON_TYPES })),
      }),
      p('s', STEP, 'Step size', { min: 0, max: 63, format: (v) => String(v + 1), dynamic: (d) => (ranged.includes(t(d)) && buttonType(d, at) === 3 ? {} : { hidden: true }) }),
    ] : []),
    p('l', LOW, 'Low value', { min: 0, max: 127, set: setLimit(LOW), dynamic: only([...ranged, KIND.note, KIND.program], value) }),
    p('h', HIGH, 'High value', { min: 0, max: 127, set: setLimit(HIGH), help: 'Lower than the low value: the control works the other way round', dynamic: only(ranged, value) }),
    p('d', SHOW, 'Shown as', { options: named(['0 to 127', '-64 to 63', 'Fixed']), get: (d) => (d[at + SHOW] & 0x20 ? 2 : (d[at + SHOW] & 15) === 1 ? 1 : 0), set: (d, v) => { d[at + SHOW] = (d[at + SHOW] & 0x50) | (v === 2 ? 0x20 : v); }, dynamic: only(ranged) }),
    ...(button || i >= BEND ? [] : [p('k', FLAGS, 'Knob', { shift: 3, bits: 1, options: named(['Jump', 'Pickup']), help: 'Pickup: sends once it passes the stored value', dynamic: only(ranged) })]),
    ...(isPad(i) ? [p('w', FLAGS, 'Pad works as', { shift: 0, bits: 1, options: named(['Touch', 'Button']), dynamic: only([...ranged, KIND.bend]) })] : []),
    p('v', VALUE, 'Stored value', { min: 0, max: 127, help: 'The value the control has when the template is loaded', dynamic: only([...ranged, KIND.bend], value) }),
    p('x', END, 'SysEx bytes', { options: range(SX + 1).map((v) => [v, String(v)]), get: (d) => sxCount(d, at), help: 'Sent between F0 and F7',
      set: (d, v) => { d[at + END] = v + 1; if (d[at + VPOS] > v) d[at + VPOS] = 0; }, dynamic: only([KIND.sysex]) }),
    p('y', VPOS, 'Value goes to byte', { options: SX_PLACES[SX], help: 'That byte is the value of the control', dynamic: only([KIND.sysex], (d) => ({ options: SX_PLACES[sxCount(d, at)] })) }),
    ...range(SX).map((k) => p(`x${k + 1}`, BYTES + k, `Byte ${k + 1}`, { min: 0, max: 127, format: (v) => hex(v).toUpperCase(), dynamic: (d) => (t(d) === KIND.sysex && k < sxCount(d, at) && d[at + VPOS] !== k + 1 ? {} : { hidden: true }) })),
    p('ch', CHAN, 'MIDI channel', { options: CHANNELS, get: (d) => (t(d) === KIND.mmc ? d[at + CHAN] : d[at + CHAN] & 15), set: (d, v) => { d[at + CHAN] = t(d) === KIND.mmc ? v : (d[at + CHAN] & 0x70) | v; },
      dynamic: (d) => ([0, KIND.sysex, TEMPLATE_CHANGE].includes(t(d)) ? { hidden: true } : t(d) === KIND.mmc ? { label: 'Device ID', options: DEVICE_IDS } : { label: 'MIDI channel', options: CHANNELS }) }),
    p('p', PORTS, 'Sent to', { shift: 4, bits: 3, options: PORT, dynamic: (d) => (t(d) && t(d) !== TEMPLATE_CHANGE ? {} : { hidden: true }) }),
    p('f', PORTS, 'Second data byte', { shift: 0, bits: 1, options: ONOFF, help: `Sends the low data byte too, always 0. ${NOMENU}`, dynamic: only(numbered) }),
  ];
}
const SX_PLACES = range(SX + 1).map((n) => [[0, 'None'], ...range(n, 1).map((k) => [k, String(k)])]);
const DEVICE_IDS = range(100).map((v) => [v, String(v)]);

const dB = (v) => `${signed(v)} dB`;
const RATIOS = named(['1/1', '4/3', '3/4', '3/2', '2/3', '2/1', '1/2', '3/1', '1/3', '4/1', '1/4', '1/Off', 'Off/1']);
/** The effects of an input: [byte in the block of 64, effect, label, type]. The rest is used by Synth mode only. */
const EFFECTS = [
  [0x1e, 'compressor', 'Ratio', COMP_ROWS[0][4]], [0x1f, 'compressor', 'Threshold', { min: 0, max: 127, format: dB }], [0x24, 'compressor', 'Auto gain', T.u], [0x20, 'compressor', 'Attack', T.u], [0x21, 'compressor', 'Release', T.u], [0x22, 'compressor', 'Hold time', T.u],
  [0x2a, 'distortion', 'Level', T.u], [0x2b, 'distortion', 'Compensation', T.u], [0x2c, 'distortion', 'Output level', { min: 52, max: 76, format: signed }],
  [0x30, 'EQ', 'Bass', T.s], [0x32, 'EQ', 'Mid', { ...T.s, help: 'The unit shows 0 to 127, 64 is flat' }], [0x31, 'EQ', 'Treble', T.s],
  [0x14, 'chorus', 'Level', T.u], [0x15, 'chorus', 'Type', { options: named(['Chorus', 'Phaser']) }], [0x16, 'chorus', 'Rate', T.u], [0x17, 'chorus', 'Mod depth', T.u], [0x18, 'chorus', 'Mod centre', T.s], [0x19, 'chorus', 'Feedback', T.s],
  [0x00, 'delay', 'Level', T.u], [0x01, 'delay', 'Time', T.u], [0x02, 'delay', 'Feedback', T.u], [0x03, 'delay', 'Stereo width', T.u], [0x04, 'delay', 'Left / right ratio', { options: RATIOS }],
  [0x0a, 'reverb', 'Level', T.u], [0x0b, 'reverb', 'Type', { options: named(['Chamber', 'Small room', 'Large room', 'Small hall', 'Large hall', 'Great hall']) }], [0x0c, 'reverb', 'Decay', T.u],
];
const FX_DEFAULT = { 0x01: 64, 0x02: 64, 0x03: 127, 0x0b: 3, 0x0c: 90, 0x0d: 64, 0x16: 20, 0x17: 64, 0x18: 64, 0x19: 64, 0x1f: 64, 0x21: 64, 0x22: 32, 0x24: 127, 0x25: 64, 0x27: 64, 0x2b: 100, 0x2c: 64, 0x30: 64, 0x31: 64, 0x32: 64, 0x33: 64, 0x34: 64, 0x35: 64 };
const GAINS = [[0, 'Off'], ...range(74, 54).map((v) => [v, signed(v)])];
const FX_MODE = named(['Bypass', 'Listen - Record', 'Listen - No Record']);
const VELOCITY = { min: 0, max: 126, format: (v) => (v < 7 ? `Curve ${v + 1}` : `Fixed ${v + 1}`), help: 'Curves 1-7, or one velocity for every key' };
const OCTAVES = range(9).map((v) => [v, v > 4 ? `+${v - 4}` : String(v - 4)]);
const IN_USE = { [H.in1]: [0, 1], [H.in2]: [0, 1], [H.stereo]: [2] };

/** The zones as the OS sets them the first time (3E3A). */
function firstZones(d) {
  range(4).forEach((z) => { const a = H.zone + 10 * z; d.set([0, 2, 0, 127, 64, 7], a); });
  d[H.zone] = 0x70; d[H.zonesSet] |= 1;
}
const COMMON = [
  [H.velocity, 'Keyboard', 'Velocity', VELOCITY], [H.octave, 'Keyboard', 'Octave', { options: OCTAVES }], [H.flags, 'Keyboard', 'Aftertouch', { shift: 2, bits: 1, options: named(['On', 'Off']) }],
  [H.channel, 'Keyboard', 'MIDI channel', { shift: 0, bits: 4, options: CHANNELS }], [H.channel, 'Keyboard', 'Sent to', { shift: 4, bits: 3, options: PORT }],
  [H.override, 'Keyboard', 'Override channel', { options: [[0, 'Off'], ...range(16, 1).map((i) => [i, String(i)])], help: 'Off: each control sends on its own channel' }],
  [H.padX, 'Touchpad', 'X type', { options: PAD_X }], [H.padY, 'Touchpad', 'Y type', { options: PAD_Y }],
  [H.bank, 'Other gear', 'MIDI bank', { min: 0, max: 127, help: 'The bank select (CC 32) sent with the program' }], [H.program, 'Other gear', 'MIDI program', { options: range(128).map((v) => [v, String(v)]) }],
  [H.flags, 'Template', 'Auto snapshot', { shift: 0, bits: 1, options: named(['Off', 'On']), help: 'On: sends every control\'s value when the template is selected' }],
  [H.flags, 'Template', 'Not Synth', { shift: 1, bits: 1, options: named(['Off', 'On']), help: 'On: the Mod Env / Env 3 button gives the nine buttons above the sliders a second set of functions, such as solo and mute' }],
];
export function templateParams() {
  const inputs = [[H.in1, 'Input 1', 'fx1', 'Balance'], [H.in2, 'Input 2', 'fx2', 'Balance'], [H.stereo, 'Inputs 1 and 2 as stereo', 'fx1', 'Width']].flatMap(([a, group, section, second]) => {
    const used = (d) => (IN_USE[a].includes(d[H.input]) ? {} : { hidden: true });
    return [
      own(`i${hex(a)}g`, a, section, group, 'Gain', { options: GAINS, dynamic: used }), own(`i${hex(a)}b`, a + 1, section, group, second, { ...(second === 'Width' ? T.u : T.s), dynamic: used }),
      own(`i${hex(a)}p`, a + 2, section, group, 'Phantom power', { shift: 0, bits: 1, options: ONOFF, help: 'Check that the microphone may have it', dynamic: used }), own(`i${hex(a)}m`, a + 3, section, group, 'Effects', { options: FX_MODE, help: 'What the loudspeakers and the computer get: Listen - No Record sends the computer the dry sound', dynamic: used }),
    ];
  });
  const fx = [[H.fx1, 'fx1'], [H.fx2, 'fx2']].flatMap(([a, s], n) => EFFECTS.map(([o, effect, label, spec]) => own(`${s}${hex(o)}`, a + o, s, `Input ${n + 1} ${effect}`, label, { ...spec, ...(n ? { dynamic: (d) => (d[H.input] === 2 ? { hidden: true } : {}) } : {}) })));
  const zoned = (d) => { if (!(d[H.zonesSet] & 1)) firstZones(d); };
  const zone = (z, o, label, spec) => {
    const at = H.zone + 10 * z + o;
    const mask = spec.bits ? (1 << spec.bits) - 1 : 127, sh = spec.shift || 0;
    return own(`z${z + 1}${o}${spec.bits ? `.${sh}` : ''}`, at, 'zones', `Zone ${z + 1}`, label, { ...spec, set: (d, v) => { zoned(d); d[at] = (d[at] & ~(mask << sh)) | (v << sh); } });
  };
  return withRest([
    ...COMMON.map(([o, group, label, spec]) => own(`t${hex(o)}${spec.bits ? `.${spec.shift}` : ''}`, o, 'common', group, label, spec)),
    own('t28', H.input, 'fx1', 'Audio inputs', 'Input', { options: named(['Input 1 selected', 'Input 2 selected', 'Stereo']), help: 'Stereo: both inputs share the effects of input 1' }),
    ...inputs, ...fx,
    own('tb9.0', H.zones, 'zones', 'Keyboard zones', 'Zones', { shift: 0, bits: 2, options: named(['Off', 'On']), set: (d, v) => { zoned(d); d[H.zones] = (d[H.zones] & ~3) | v; } }), own('tb9.2', H.zones, 'zones', 'Keyboard zones', 'Pitch and mod', { shift: 2, bits: 1, options: named(['Normal', 'Zone']), help: 'Zone: the joystick plays the zones that have it on' }),
    ...range(4).flatMap((z) => [
      zone(z, 2, 'Lowest note', { options: NOTE_LIST }), zone(z, 3, 'Highest note', { options: NOTE_LIST }), zone(z, 4, 'Transpose', { min: 0, max: 127, format: (v) => `${signed(v)} st` }),
      zone(z, 0, 'MIDI channel', { shift: 0, bits: 4, options: CHANNELS }), zone(z, 0, 'Sent to', { shift: 4, bits: 3, options: PORT }), zone(z, 1, 'Velocity', VELOCITY),
      zone(z, 5, 'Aftertouch', { shift: 2, bits: 1, options: ONOFF }), zone(z, 5, 'Pitch bend', { shift: 0, bits: 1, options: ONOFF }), zone(z, 5, 'Modulation', { shift: 1, bits: 1, options: ONOFF }),
    ]),
    ...range(CONTROLS).flatMap(controlParams),
  ], TSIZE, [[0, 16], [H.maker, MAKER_LEN], ...range(CONTROLS).map((i) => [controlAt(i), 16])], 'common');
}
/** An empty template: keyboard, joystick and pedals, no other control; the settings as in Novation's synth layout. */
export function initTemplate() {
  let d = new Uint8Array(TSIZE);
  d.set([0x10, 0x70, 0, 0, 2, 4], 0x1e);
  d[H.input] = 2;
  d.set([64, 64, 0, 0, 64, 64, 0, 0, 64, 127, 0, 0], H.in1);
  for (const a of [H.fx1, H.fx2]) for (const [o, v] of Object.entries(FX_DEFAULT)) d[a + Number(o)] = v;
  firstZones(d);
  const set = (i, name, type, num, low = 0, high = 127, ports = 0x70, flags = 0, show = 0x40, value = 0) => {
    const at = controlAt(i);
    d = putText(d, at, name);
    d.set([type, low, high, ports, flags, show, 0, num, 0, value], at + TYPE);
  };
  for (let i = 0; i < 150; i++) set(i, 'No Control', 0, 0);
  set(136, 'Sustain Pedal', KIND.cc, 64, 127, 0, 0x74, 0x10); set(137, 'Expression Pedal', KIND.cc, 11); set(BEND, 'Pitch Bend', KIND.bend, 0, 0, 127, 0x70, 0, 0x41, 64); set(139, 'Modulation Wheel', KIND.cc, 1);
  return putMaker(putText(d, 0, 'New Template'), '');
}
const makerAt = (d) => String.fromCharCode(...d.subarray(H.maker, H.maker + MAKER_LEN)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
const putMaker = (d, t) => { const o = Uint8Array.from(d); for (let i = 0; i < MAKER_LEN; i++) o[H.maker + i] = i < t.length ? t.charCodeAt(i) & 0x7f : 32; return o; };

// ------------------------------------------------------------------ the shared sound model
export const XS_FAMILY = 'novation-xs';
const translator = (params, o) => ksTranslator(params, {
  ...o, initProgram: initXs, initPerf: null,
  engine: {
    waves: 17, own: { family: XS_FAMILY, size: XS_USED, shared: 'the X-Station\'s own sound' },
    convert: {
      'novation-ks': (s, _b, r) => fromKs(s, r, initXs(), 'X-Station'),
      [XIO_FAMILY]: (s, _b, r) => { r.mapped.push('the whole sound, the XioSynth has the same engine'); if (s[0xe3] & 1) r.dropped.push('X-Gator'); return cleanXs(s); },
    },
  },
});

// ------------------------------------------------------------------ demo mode: a unit in memory, in Synth mode
const BY_CTL = controllerMap({});
function simulator() {
  const DEMO = ['Wide Strings', 'Rubber Bass', 'Thin Lead', 'Pulse Keys', 'Slow Bells', 'Drawbars', 'Rising', 'Brass Hit'];
  const make = (i) => { const d = initXs(); d[0x2e] = 30 + ((i * 29) % 98); d[0x2c] = (i * 17) % 100; d[0x80] = (i * 3) % 17; d[0x26] = (i * 11) % 127; d[0xb0] = [6, 0, 10, 5, 12, 8, 9, 7][i % 8]; return putText(d, NAME_AT, `${DEMO[i % 8]} ${1 + (i >> 3)}`); };
  return () => {
    const st = { mem: range(200).map(make), templates: range(TEMPLATES).map((i) => putText(initTemplate(), 0, `Template ${i + 1}`)), template: initTemplate(), edit: make(0), bank: 1, open: true, nrpn: -1 };
    return {
      state: st,
      handle(m) {
        const s = m[0] & 0xf0;
        if (s === 0xc0) { if (m[1] < 100) st.edit = Uint8Array.from(st.mem[(st.bank - 1) * 100 + m[1]]); return []; }
        if (s === 0xb0) {
          if (m[1] === 32) { const b = m[2] & 15; if ((m[2] & 0x20) && b >= 1 && b <= 2) st.bank = b; return []; }
          if (m[1] === 98) { st.nrpn = m[2]; return []; }
          const c = m[1] === 6 ? 0x80 | st.nrpn : m[1];
          if (BY_CTL.has(c)) st.edit[BY_CTL.get(c)] = m[2];
          return [];
        }
        const k = xsKind(m);
        if (k === null) return m[0] === 0xf0 && m[1] !== 0x7e ? null : [];
        if (k === 'sound') st.edit = decodeSound(m);
        else if (k === 'stored') { if (st.open && m[11] >= 1 && m[11] <= 2 && m[12] < 100) st.mem[(m[11] - 1) * 100 + m[12]] = decodeSound(m); }
        else if (k === 'template') { if (!m[7]) st.template = decodeTemplate(m); else if (st.open) st.templates[m[12]] = decodeTemplate(m); }
        return [];
      },
    };
  };
}

// ------------------------------------------------------------------ the definition
const DUMP = 'Global menu > Dump';
const dumpSteps = (what) => `On the unit select ${DUMP} > ${what} and press WRITE.`;
const inSynth = (what) => `In Synth mode: ${dumpSteps(what).replace('On the unit choose', 'choose')}`;
const TEMPLATE_STEPS = `Not in Synth mode: ${dumpSteps('Current Template').replace('On the unit choose', 'choose')}`;

export const XS_SETUP = [
  { name: 'Glob MIDI Chan', value: 'as on this page', where: 'Global menu, page Glob MIDI Chan', need: 'Live editing of sounds.' },
  { name: 'Synth mode', value: 'on, for sounds only', where: 'Press PLAY again until the display shows Synth', need: 'Everything on the Sound page. Leave it for the Templates page.' },
  { name: 'Mem Protect', value: 'OFF', where: 'Global menu, page Mem Protect', need: 'Store.' },
];
const SECTIONS = [['common', 'Common'], ['fx1', 'Input 1 and effects'], ['fx2', 'Input 2 and effects'], ['zones', 'Zones'], ['osc1', 'Osc 1'], ['osc2', 'Osc 2'], ['osc3', 'Osc 3'], ['noise', 'Noise'], ['ring', 'Ring mod'], ['filter1', 'Filter 1'], ['filter2', 'Filter 2'],
  ['lfo', 'LFOs'], ['env2', 'Envelopes: Mod Env'], ['env3', 'Envelopes: Env 3'], ['misc', 'Velocity, arp, effects'], ['play', 'Joystick, touchpad, pedals'], ['trans', 'Transport']];

export function xsDefinition({ id, name }) {
  const params = xsParams();
  const TR = translator(params, { modelId: id, unitName: name });
  const tParams = templateParams();
  const isSound = (raw) => ['sound', 'stored'].includes(xsKind(raw));
  const labelOf = (m) => ({ sound: () => 'Current sound', stored: () => `Sound ${slotName(m[11], m[12])}`, template: () => (m[7] ? `Template ${m[12] + 1}` : 'Current template'), table: () => 'Synth layout (not used here)' }[xsKind(m)]?.() ?? null);
  return {
    coverage: `Edits every value of an ${name} sound and controller template, and stores them, for OS 3.0. The unit sends them from its own Dump menu only. Not covered: its Global menu (in no message). Checked with its own OS in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x00, 0x20, 0x29], model: 0x42, deviceIdDefault: 0x7f },
    unitSetup: XS_SETUP,
    minGap: 20,
    // into memory: flash pages are erased and written (a template is 8 KB)
    gapAfter: (m) => ({ stored: 100, template: m[7] ? 1500 : 100 }[xsKind(m)] ?? 0),
    recognise: (raw) => { const k = xsKind(raw); return k !== null && (!isSound(raw) || (xioSound(raw) && (raw[DATA + 0xdd] & 7) !== 7)); },
    describe: (raw) => (xsKind(raw) === null ? null : `X-Station ${labelOf(raw)}`),
    simulate: simulator(),
    skipOnSend: (raw) => (xsKind(raw) === 'table' ? 'the unit\'s own synth layout stays as it is' : null),
    libraryItems: (msgs) => msgs.filter((m) => xsKind(m) !== null).map((m, i) => {
      const k = xsKind(m);
      const base = { key: String(i), label: labelOf(m), msgs: [Array.from(m)] };
      if (k === 'table') return { ...base, name: '', object: 'table' };
      if (k === 'template') { const data = decodeTemplate(m); return { ...base, name: textAt(data, 0), object: 'setup', data }; }
      const data = decodeSound(m);
      return { ...base, name: programName(data), object: 'program', data };
    }),
    objects: [
      soundObject({ name, params, TR, M, decode: decodeSound, kindOf: xsKind, init: initXs, controls: BY_CTL, steps: { sound: inSynth('Current Sound'), current: `${DUMP} > Current Sound (in Synth mode) and WRITE`, bank: (b) => inSynth(`Sound Bank ${b}`) } }),
      {
        key: 'setup', mainlib: false, page: 'Templates', icon: '▤', label: 'Template', size: TSIZE, autoLoad: false, fetchOnOpen: false,
        init: initTemplate, params: tParams, cols: 3, name: (d) => textAt(d, 0),
        nameField: [nameBox(0, (d) => M.template(d), { label: 'Template' }), { ...nameBox(0, (d) => M.template(d), { label: 'Manufacturer' }), length: MAKER_LEN, get: makerAt, set: putMaker },
          ...range(CONTROLS).map((i) => ({ ...nameBox(controlAt(i), (d) => M.template(d), { label: placeOf(i) }), section: PLACES[i][0], card: 'Names on the display' }))],
        sections: SECTIONS.map(([key, label]) => ({ key, label })),
        layout: [...new Set(tParams.map((p) => p.group))].map((group) => ({ group })),
        note: `What the panel sends when the unit controls other gear, and the effects for the audio inputs. Changes go to the current template, not in Synth mode, and are not stored. Each sends the whole template: about 3 seconds over MIDI IN, so use USB. To read it press Get from device, then ${DUMP} > Current Template and WRITE on the unit.`,
        fetch: (api) => waitFor(api, TEMPLATE_STEPS, 'template', (raw) => (xsKind(raw) === 'template' ? decodeTemplate(raw) : undefined)),
        match: (raw) => xsKind(raw) === 'template', decode: decodeTemplate,
        sendParam: (p, _v, d) => (p.readOnly ? null : M.template(d)),
        sendAll: { label: `Send to the ${name}`, title: 'Send the whole template to the unit (used at once, not stored)', build: (d) => M.template(d) },
        toSyx: (d) => M.template(d),
        fromSyx: (msgs) => { const m = msgs.find((r) => xsKind(r) === 'template'); return m ? decodeTemplate(m) : null; },
        receive: (raw) => (xsKind(raw) === 'template' && !raw[7] ? decodeTemplate(raw) : null),
        actions: [{ label: 'Init', title: 'Keyboard, joystick and pedals only (not sent until you change something or press Send)', run: (api) => api.setData(initTemplate()) }],
        slots: {
          label: 'Templates', banks: [[1, 'Templates (1-40)']], count: () => TEMPLATES, slotLabel: (_b, i) => String(i + 1), name: (d) => textAt(d, 0),
          note: 'Store needs Memory Protect off on the unit. Templates are selected on the unit.',
          store: (_bank, i, _ctx, d) => M.storeTemplate(i, d),
        },
      },
    ],
    panelDump: { text: `${DUMP} > All Templates, then in Synth mode Sound Bank 1 and Sound Bank 2, one after the other`, quiet: 30000, expect: TEMPLATES + 200 },
  };
}
export { EQ };
