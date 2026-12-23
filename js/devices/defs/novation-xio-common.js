// Novation XioSynth: the sound engine it shares with the X-Station, its controller templates and its settings. From its
// operating system (2.1.06, H8S), run in an emulator of the board (tools/novation/h8/xio_board.mjs). Every byte, where the
// OS reads it and the text the display shows: docs/devices/novation-xio.md.
//
// Sounds: the KS message (novation-ks-common.js) with version 10 00: F0 00 20 29 01 42 <7F> <type> <control> 10 00 <bank>
//   <program> [256] F7; 00 to the edit buffer, 01 into memory (banks 1-2, 0-99).
//   NEVER ask for one (types 40 / 41): the OS writes the answer where its last panel dump ended, before the first one over
//   its own code at address 0 (12B44, 17C0E), and it crashes. Sounds come from the unit's Dump menu only.
// Templates: F0 00 20 29 02 05 7F <0 current / 1 memory> 00 11 03 00 <0-15> [1792] 12 34 F7. No request. Number 7F is the
//   synth's own control table: never sent, not recognised as a template.
// Global settings: F0 00 20 29 03 05 7F 00 00 11 <command> 00 00 00 00 [256] F7: 03 taken at once, 06 taken and saved, 05
//   request (answered with 03). Command 04 starts the OS update: never sent.

import { named } from '../../core/model/memmap.js';
import { programList } from '../generic/program-list.js';
import { ROWS, CTL, T, SRC, MODS, GROUP, RESERVED, PSIZE, NAME_AT, bit, toParam, nameBox, textAt, putText, control, signed, range, ONOFF, NOTE_LIST, CHANNELS, noteName, initProgram as ksInit, programName, xioSound }
  from './novation-ks-common.js';
import { SYNC } from './novation-station-common.js';
import { ksTranslator, programCategory, setProgramCategory } from './novation-ks-translate.js';

const n = (x) => 0x80 | x;
const hex = (v) => v.toString(16).padStart(2, '0');
const two = (i) => String(i).padStart(2, '0');
export const slotName = (bank, i) => `${bank}${two(i)}`;

// ------------------------------------------------------------------ sounds
export const XIO_USED = 0xfa; // the stored bytes; behind them the edit buffer holds unpacked copies
/** Controllers of the bytes behind the KS program: byte -> 80 + NRPN (table EE90). */
const NEW_CTL = { 0xd2: n(27), 0xd3: n(29), 0xd4: n(30), 0xd5: n(31), 0xde: n(108), 0xdf: n(109), 0xe0: n(110), 0xe1: n(111), 0xe2: n(36), 0xe4: n(40), 0xe5: n(41), 0xe6: n(42), 0xe7: n(43), 0xe8: n(44), 0xe9: n(45) };
const GATE_BITS = n(104); // byte E3: value 2C + 2 * bit, + 1 for on
const GATE_SYNC = named(['64th T', '64th', '32nd T', '64th D', '32nd', '16th T', '32nd D', '16th', '8th T', '16th D', '8th', '4th T', '8th D', '4th', '2nd T', '4th D', '2nd', '1 bar T', '2nd D', '1 bar']);
const PAD_ASSIGN = named(['Off', 'Bend', 'Mod', 'Aftertouch', 'Breath', 'Filter freq', 'Filter res', 'LFO 1 rate', 'LFO 2 rate', 'LFO 2 > filter freq']);
const PAD_X = named(['No spring', 'Spring left', 'Spring centre']);
const PAD_Y = named(['No spring', 'Spring down', 'Spring centre']);
const GATE = 'X-Gator';
const PAD = 'Touchpad in Synth mode';
export const EQ = 'EQ';
export const NOMENU = 'No menu item on the unit';
export const STEPS = 32;

export const EXTRA_ROWS = [
  [0xd2, 'fx', 'Distortion', 'Output level', 's'], [0xd3, 'fx', EQ, 'Low', 's'], [0xd5, 'fx', EQ, 'Mid', 's'], [0xd4, 'fx', EQ, 'Treble', 's'],
  [0xe2, 'filter', GROUP.filter, 'Shape', 'u'],
  [0xe3, 'gate', GATE, 'X-Gator', bit(0, 1, ONOFF)], [0xe5, 'gate', GATE, 'Mode', { options: named(['Mono 16', 'Mono alt 1', 'Mono alt 2', 'Stereo 16', 'Stereo swap 1', 'Stereo swap 2']) },
    'Mono 16: steps 1-16. Mono alt 1: all 32. Mono alt 2: each half twice. Stereo: 1-16 and 17-32 left and right'],
  [0xe4, 'gate', GATE, 'Tempo', { options: GATE_SYNC }, 'Relative to the arpeggiator tempo or MIDI clock'], [0xe6, 'gate', GATE, 'Level', 'u'], [0xe7, 'gate', GATE, 'Edge', 'u', 'Higher: smoother'],
  [0xe8, 'gate', GATE, 'Decay', 's', 'Length of each step'], [0xe9, 'gate', GATE, 'Delay', 's'], [0xe3, 'gate', GATE, 'Key sync', bit(1, 1, ONOFF)], [0xe3, 'gate', GATE, 'Latch', bit(2, 1, ONOFF)],
  [0xde, 'pad', PAD, 'X type', { options: PAD_X }], [0xe0, 'pad', PAD, 'X controls', { options: PAD_ASSIGN }], [0xdf, 'pad', PAD, 'Y type', { options: PAD_Y }], [0xe1, 'pad', PAD, 'Y controls', { options: PAD_ASSIGN }],
];
// what the KS has and the Xio's OS neither reads nor has a menu for: kept in the data, not shown
export const NOT_XIO = new Set([0x59, 0x5a, 0x5b, 0x5c, 0x5d, 0x5e, 0x5f, 0x60, 0x7b, 0x7c, 0x8b, 0xad, 0xb2, 0xb4, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0x7f]);

/** Adds the bits no parameter holds as hidden ones, so every bit of the data is accounted for. names: [offset, length]. */
export function withRest(params, size, names, section) {
  const held = new Uint8Array(size);
  for (const p of params) for (let i = 0; i < (p.size || 1); i++) held[p.offset + i] |= p.bits ? ((1 << p.bits) - 1) << (p.shift || 0) : 127;
  for (const [at, len] of names) held.fill(127, at, at + len);
  const rest = [];
  const add = (offset, spec, what) => rest.push({ key: `r${hex(offset)}${spec.bits ? `.${spec.shift}` : ''}`, byte: offset, offset, ...spec, section, group: RESERVED, label: `Byte ${offset}${what}`, readOnly: true, hidden: true, generator: false });
  held.forEach((mask, o) => {
    if (!mask) { add(o, { min: 0, max: 127 }, ''); return; }
    for (let b = 0; b < 7; b++) {
      if (mask & (1 << b)) continue;
      let bits = 1;
      while (b + bits < 7 && !(mask & (1 << (b + bits)))) bits++;
      add(o, { shift: b, bits }, `, bit ${b}${bits > 1 ? `-${b + bits - 1}` : ''}`);
      b += bits;
    }
  });
  return [...params, ...rest];
}

export function xioRow(r) {
  const [byte, section, group, label, type, help, row] = r;
  if (NOT_XIO.has(byte) || (byte === 0x7a && type.shift === 4)) return [byte, section, RESERVED, label, type, help, row];
  if (byte >= 0x80 && byte <= 0x82) return [byte, section, group, label, { options: type.options.slice(0, 17) }, help];
  if (byte === 0x57) return [byte, section, group, label, { options: type.options.slice(0, 7) }, help];
  if (byte === 0x2a) return [byte, section, group, label, type, NOMENU];
  if (byte === 0x92) return [byte, section, group, label, type, NOMENU];
  if (byte === 0xb0) return [byte, section, group, label, type, 'Stored with the sound. The unit does not show it'];
  if (byte === 0xb1) return [byte, 'pad', 'Expression', 'CC 11 acts as', type, 'The controller an expression pedal (CC 11) is taken for. No menu item on the unit'];
  if (byte === 0xb3) return [byte, section, 'Level and keys', 'MIDI volume', type, help];
  if (byte === 0x54) return [byte, section, group, label, type, 'Also the clock of the X-Gator and every Sync setting'];
  return r;
}
export function xioParams() {
  return withRest([
    ...[...ROWS.map(xioRow), ...EXTRA_ROWS].map((r) => {
      const { drums, ...p } = toParam(r, null);
      const ctl = r[0] === 0xe3 ? GATE_BITS : NEW_CTL[r[0]] ?? (r[0] <= 0xba ? CTL[r[0]] : 0);
      return { ...p, ctl };
    }),
    ...range(STEPS).map((i) => ({
      key: `step${i + 1}`, byte: 0xea + (i >> 1), offset: 0xea + (i >> 1), shift: 3 * (i & 1), bits: 3, ctl: 0, section: 'gate', group: 'X-Gator steps', label: String(i + 1), row: `Steps ${(i & ~3) + 1}-${(i & ~3) + 4}`,
    })),
  ], PSIZE, [[NAME_AT, 16]], 'panel');
}

const TAIL = [0x7f, 64, 64, 64, 64, 0, 44, 0, 64, 32, 0, 0x7f, 7, 0, 0, 5, 6, 0, 2, 4, 0, 0x7f, 16, 64, 64, 63, 7, 7, 56, 7, 7, 7, 7, 7, 0, 63, 7, 63, 0, 63, 0]; // D1-F9: the OS's defaults
/** The KS's basic program with the Xio's own bytes at their defaults (E4FF). */
export function initXio() { const d = ksInit(); d.set(TAIL, 0xd1); return d; }
export function cleanXio(d) {
  const o = new Uint8Array(PSIZE);
  o.set(Array.from(d).slice(0, XIO_USED), 0);
  if (o[0xd1] !== 0x7f) o.set(TAIL.slice(0, 12), 0xd1); // as the OS does with a sound that lacks them (12D94)
  if ((o[0xdd] & 7) !== 7) o.set(TAIL.slice(12), 0xdd);
  return o;
}

// ------------------------------------------------------------------ messages
const ID = [0xf0, 0x00, 0x20, 0x29];
const DATA = 13;
export const TSIZE = 0x700;
export const GSIZE = 256;
const TEMPLATE_LEN = DATA + TSIZE + 3;
const GLOBAL_LEN = 15 + GSIZE + 1;
const G_LOAD = 3; const G_REQUEST = 5; const G_SAVE = 6;
const starts = (raw, head) => head.every((b, i) => raw[i] === b);
/** 'sound', 'stored', 'template', 'table' (the synth's own control table), 'global', 'globalRequest', or null. */
export function xioKind(raw) {
  if (!raw || raw.length < 14 || !starts(raw, ID) || raw[raw.length - 1] !== 0xf7) return null;
  if (raw[4] === 1 && raw[5] === 0x42 && raw.length === 270 && raw[7] < 2) return raw[7] ? 'stored' : 'sound';
  if (raw[4] === 2 && raw[5] === 5 && raw.length === TEMPLATE_LEN && raw[12] < 0x11) return 'template';
  if (raw[4] === 2 && raw[5] === 5 && raw[12] === 0x7f) return 'table';
  if (raw[4] === 3 && raw[5] === 5) return raw.length === GLOBAL_LEN && (raw[10] === G_LOAD || raw[10] === G_SAVE) ? 'global' : raw.length === 16 && raw[10] === G_REQUEST ? 'globalRequest' : null;
  return null;
}
const clean = (d) => Array.from(d, (x) => x & 0x7f);
const soundMsg = (type, bank, prog, d) => [...ID, 1, 0x42, 0x7f, type, type, 0x10, 0, bank, prog, ...clean(cleanXio(d)), 0xf7];
const templateMsg = (to, i, d) => [...ID, 2, 5, 0x7f, to, 0, 0x11, 3, 0, i, ...clean(d.slice(0, TSIZE)), 0x12, 0x34, 0xf7];
const globalMsg = (cmd, d) => [...ID, 3, 5, 0x7f, 0, 0, 0x11, cmd, 0, 0, 0, 0, ...(d ? clean(d.slice(0, GSIZE)) : []), 0xf7];
export const M = {
  sound: (d) => soundMsg(0, 0, 0, d),
  store: (bank, prog, d) => soundMsg(1, bank, prog, d),
  template: (d) => templateMsg(0, 0, d),
  storeTemplate: (i, d) => templateMsg(1, i, d),
  global: (d) => globalMsg(G_LOAD, d),
  saveGlobal: (d) => globalMsg(G_SAVE, d),
  requestGlobal: () => globalMsg(G_REQUEST),
};
export const decodeSound = (raw) => cleanXio(raw.slice(DATA, DATA + PSIZE));
export const decodeTemplate = (raw) => Uint8Array.from(raw.slice(DATA, DATA + TSIZE));
export const decodeXioGlobal = (raw) => Uint8Array.from(raw.slice(15, 15 + GSIZE));
const isSound = (raw) => ['sound', 'stored'].includes(xioKind(raw));

const G_CHANNEL = 0x30;
const globalOf = (ctx) => (ctx?.data?.global && ctx.loaded?.has?.('global') ? ctx.data.global : null);
/** The synth's channel: from the settings once read, else the module's channel (16 as shipped). */
export const synthChannel = (ctx) => (globalOf(ctx) ? globalOf(ctx)[G_CHANNEL] & 15 : ctx?.channel ?? 15);
export const selectSound = (ch, bank, i) => [[0xb0 | ch, 32, 0x20 | bank], [0xc0 | ch, i]];

/** A changed sound value: its controller; an X-Gator switch: its own value; a step has none, so the whole sound. */
export function soundEdit(p, d, ctx, Msg = M) {
  if (p.readOnly) return null;
  if (p.byte === 0xe3) return control(synthChannel(ctx), GATE_BITS, 0x2c + 2 * p.shift + ((d[0xe3] >> p.shift) & 1));
  return p.ctl ? control(synthChannel(ctx), p.ctl, d[p.byte]) : Msg.sound(d);
}

// ------------------------------------------------------------------ templates: 16 bytes of name, settings, 54 controls of 30
export const CONTROLS = 54;
const FIRST = 0xac;
const CSIZE = 30;
export const controlAt = (i) => FIRST + CSIZE * i;
const [TYPE, LOW, HIGH, PORTS, FLAGS, SHOW, MSB, NUM, CHAN, VALUE, STEP] = range(11, 0x10);
export const KIND = { cc: 1, nrpn: 2, rpn: 3, sysex: 4, mmc: 5, note: 6, program: 9, bend: 10, touch: 11 };
export const KINDS = ['No control', 'CC', 'NRPN', 'RPN', 'SysEx', 'MMC', 'Note on / off', '', '', 'Program change', 'Pitch bend', 'Aftertouch'];
const kinds = (list) => list.map((i) => [i, KINDS[i]]);
const isButton = (i) => (i >= 22 && i <= 43) || i === 50;
const isKnob = (i) => i < 22;
// what the unit offers for each control (7606-7670)
const kindsOf = (i) => kinds(isButton(i) ? [0, 1, 2, 3, 5, 6, 9] : i === 44 || (i >= 46 && i <= 49) ? [0, 1, 2, 3, 10, 11] : [0, 1, 2, 3, 11]);
export const MMC = named(['', 'Stop', 'Play', 'Deferred play', 'Forward', 'Rewind', 'Record', 'Record exit', 'Record pause', 'Pause', 'Eject', 'Chase', 'Error reset', 'MMC reset']).slice(1);
const PORT = named(['Off', 'USB', 'MIDI', 'USB + MIDI']);
const place = (i) => (i < 11 ? ['ka', `Knob A${i + 1}`] : i < 22 ? ['kb', `Knob B${i - 10}`] : i < 33 ? ['ba', `Button A${i - 21}`] : i < 44 ? ['bb', `Button B${i - 32}`]
  : ['joy', { 44: 'Pitch bend (joystick)', 45: 'Modulation (joystick)', 46: 'Touchpad X1', 47: 'Touchpad Y1', 48: 'Touchpad X2', 49: 'Touchpad Y2', 50: 'Sustain pedal' }[i]]);
export const controlName = (d, i) => textAt(d, controlAt(i));
export const BUTTON_TYPES = named(['Normal', 'Momentary', 'Toggle', 'Step']);
const direction = (d, at) => { d[at + FLAGS] = (d[at + FLAGS] & ~0x10) | (d[at + LOW] > d[at + HIGH] ? 0x10 : 0); }; // 7BAA

/** A new control type, with what the unit resets for it (7606-7732, 7528). */
export function setKind(d, i, v) {
  const at = controlAt(i);
  const old = d[at + TYPE];
  d[at + TYPE] = v;
  if (v === old) return;
  d[at + PORTS] &= ~0x0c; d[at + FLAGS] &= ~0x30;
  if (v === KIND.mmc) { d[at + SHOW] = (d[at + SHOW] & 0x70) | 2; if (d[at + LOW] < 1 || d[at + LOW] > 13) d[at + LOW] = 1; d[at + VALUE] = d[at + LOW]; }
  if (v === KIND.note || old === KIND.mmc) d[at + SHOW] &= 0x70;
  if (v === KIND.bend || v === KIND.touch) { d[at + LOW] = 0; d[at + HIGH] = 127; d[at + SHOW] = (d[at + SHOW] & 0x40) | (v === KIND.bend ? 1 : 0); }
  direction(d, at);
}
const buttonType = (d, at) => (d[at + PORTS] & 4 ? 1 : d[at + PORTS] & 8 ? 2 : d[at + FLAGS] & 0x20 ? 3 : 0);
function setButtonType(d, at, v) {
  d[at + PORTS] = (d[at + PORTS] & ~0x0c) | (v === 1 ? 4 : v === 2 ? 8 : 0);
  d[at + FLAGS] = (d[at + FLAGS] & ~0x20) | (v === 3 ? 0x20 : 0);
}

function controlParams(i) {
  const at = controlAt(i);
  const key = (k) => `c${i + 1}${k}`;
  const [section, group] = place(i);
  const t = (d) => d[at + TYPE];
  const only = (list, more) => (d) => ({ ...(list.includes(t(d)) ? {} : { hidden: true }), ...more?.(d) });
  const ranged = [KIND.cc, KIND.nrpn, KIND.rpn];
  const own = (k, o, label, spec) => ({ key: key(k), offset: at + o, section, group, label, generator: false, ...spec, ...(spec.options ? { control: 'list' } : {}) });
  const shown = (d) => (v) => (d[at + SHOW] & 0x20 ? `Fixed (${v})` : (d[at + SHOW] & 15) === 1 ? signed(v) : String(v));
  const value = (d) => {
    const k = t(d);
    if (k === KIND.note) return { label: 'Velocity', format: String };
    if (k === KIND.program) return { label: 'Program', format: String };
    return { format: shown(d) };
  };
  const setLimit = (o) => (d, v) => { d[at + o] = v; direction(d, at); if (o === LOW && t(d) >= 5) d[at + VALUE] = v; };
  return [
    own('t', TYPE, 'Type', { options: kindsOf(i), set: (d, v) => setKind(d, i, v) }),
    own('n', NUM, 'Controller', { min: 0, max: 127, dynamic: only([...ranged, KIND.note], (d) => (t(d) === KIND.note ? { label: 'Note', options: NOTE_LIST, control: 'list' } : { label: t(d) === KIND.cc ? 'Controller' : 'Number, low byte', control: t(d) === KIND.cc ? 'cc' : undefined })) }),
    own('m', MSB, 'Number, high byte', { min: 0, max: 127, dynamic: only([KIND.nrpn, KIND.rpn]) }),
    ...(isButton(i) ? [
      own('c', LOW, 'Command', { options: MMC, get: (d) => d[at + LOW], set: setLimit(LOW), dynamic: only([KIND.mmc]) }),
      own('b', PORTS, 'Button', {
        options: BUTTON_TYPES, get: (d) => buttonType(d, at), set: (d, v) => setButtonType(d, at, v), help: 'Normal: low value when pressed. Momentary: low, then high when released. Toggle: high and low in turn. Step: up by Step size',
        dynamic: only([...ranged, KIND.note], (d) => (t(d) === KIND.note ? { options: BUTTON_TYPES.slice(0, 3) } : { options: BUTTON_TYPES })),
      }),
      own('s', STEP, 'Step size', { min: 0, max: 63, format: (v) => String(v + 1), dynamic: (d) => (ranged.includes(t(d)) && buttonType(d, at) === 3 ? {} : { hidden: true }) }),
    ] : []),
    own('l', LOW, 'Low value', { min: 0, max: 127, set: setLimit(LOW), dynamic: only([...ranged, KIND.note, KIND.program], value) }),
    own('h', HIGH, 'High value', { min: 0, max: 127, set: setLimit(HIGH), help: 'Lower than the low value: the control works the other way round', dynamic: only(ranged, value) }),
    own('d', SHOW, 'Shown as', {
      options: named(['0 to 127', '-64 to 63', 'Fixed']), get: (d) => (d[at + SHOW] & 0x20 ? 2 : (d[at + SHOW] & 15) === 1 ? 1 : 0), set: (d, v) => { d[at + SHOW] = (d[at + SHOW] & 0x50) | (v === 2 ? 0x20 : v); }, dynamic: only(ranged),
    }),
    ...(isKnob(i) ? [own('k', FLAGS, 'Knob', { shift: 3, bits: 1, options: named(['Jump', 'Pickup']), help: 'Pickup: sends once it passes the stored value', dynamic: only([...ranged, KIND.touch]) })] : []),
    own('v', VALUE, 'Stored value', { min: 0, max: 127, help: 'The value the control has when the template is loaded', dynamic: only([...ranged, KIND.bend, KIND.touch], value) }),
    own('ch', CHAN, 'MIDI channel', { options: CHANNELS, get: (d) => (t(d) === KIND.mmc ? d[at + CHAN] : d[at + CHAN] & 15), set: (d, v) => { d[at + CHAN] = t(d) === KIND.mmc ? v : (d[at + CHAN] & 0x70) | v; },
      dynamic: (d) => (t(d) === 0 ? { hidden: true } : t(d) === KIND.mmc ? { label: 'Device ID', options: range(100).map((v) => [v, String(v)]) } : { label: 'MIDI channel', options: CHANNELS }) }),
    own('p', PORTS, 'Sent to', { shift: 4, bits: 2, options: PORT, dynamic: (d) => (t(d) ? {} : { hidden: true }) }),
    own('f', PORTS, 'Second data byte', { shift: 0, bits: 1, options: ONOFF, help: `Sends the low data byte too, always 0. ${NOMENU}`, dynamic: only(ranged) }),
    own('o', PORTS, 'Data byte order', { shift: 1, bits: 1, options: named(['High first', 'Low first']), help: `CC 6 and CC 38. ${NOMENU}`, dynamic: only([KIND.nrpn, KIND.rpn]) }),
    own('q', FLAGS, 'Number order', { shift: 1, bits: 1, options: named(['High first', 'Low first']), help: NOMENU, dynamic: only([KIND.nrpn, KIND.rpn]) }),
  ];
}
const TCOMMON = [
  [0x17, 'Keyboard', 'Velocity', { min: 0, max: 126, format: (v) => (v < 7 ? `Curve ${v + 1}` : `Fixed ${v + 1}`), help: 'Curves 1-7, or one velocity for every key' }],
  [0x18, 'Keyboard', 'Octave', { options: range(9).map((v) => [v, v > 4 ? `+${v - 4}` : String(v - 4)]) }],
  [0x23, 'Keyboard', 'Transpose', { min: 0, max: 127, format: (v) => `${signed(v)} st` }],
  [0x13, 'Keyboard', 'MIDI channel', { options: CHANNELS }], [0x14, 'Keyboard', 'Sent to', { shift: 4, bits: 2, options: PORT }],
  [0x1a, 'Keyboard', 'Override channel', { options: [[0, 'Off'], ...range(16, 1).map((i) => [i, String(i)])], help: 'Off: each control sends on its own channel' }],
  [0x1b, 'Touchpad', 'X type', { options: PAD_X }], [0x1c, 'Touchpad', 'Y type', { options: PAD_Y }],
  [0x1f, 'Synth with this template', 'Played by the unit', { options: named(['Off', 'Keyboard', 'Keyboard and joystick', 'Keyboard and touchpad', 'Keyboard, joystick and touchpad']) }],
  [0x20, 'Synth with this template', 'Played by MIDI', { shift: 0, bits: 1, options: ONOFF }],
  [0x24, 'Synth with this template', 'Global hybrid', { shift: 0, bits: 1, options: ONOFF, help: 'On: the sound chosen in Synth mode. Off: the sound below' }],
  [0x1d, 'Panel', 'Buttons', { shift: 0, bits: 1, options: named(['A', 'B']), help: 'The button group the template opens with' }], [0x1e, 'Panel', 'Knobs', { shift: 0, bits: 1, options: named(['A', 'B']), help: 'The knob group the template opens with' }],
];
export function templateParams() {
  return withRest([
    ...TCOMMON.map(([offset, group, label, spec]) => ({ key: `t${hex(offset)}`, offset, section: 'common', group, label, generator: false, ...spec, ...(spec.options ? { control: 'list' } : {}) })),
    { key: 't15', offset: 0x15, section: 'common', group: 'Synth with this template', label: 'Sound bank', options: named(['1', '1', '2']).slice(1), control: 'list', generator: false },
    { key: 't16', offset: 0x16, section: 'common', group: 'Synth with this template', label: 'Sound', generator: false, control: 'list', ...programList({ object: 'program', count: 100, bankOf: (d) => d[0x15] || 1 }) },
    ...range(51).flatMap(controlParams), // 51-53 are not used by the OS
  ], TSIZE, [[0, 16], ...range(51).map((i) => [controlAt(i), 16])], 'common');
}
/** An empty template: the keyboard, joystick and pedal as in Novation's own templates, no other control. */
export function initTemplate() {
  let d = new Uint8Array(TSIZE);
  d.set([0, 0, 0, 0, 0x30, 1, 0, 2, 4], 0x10);
  d[0x23] = 64;
  const set = (i, name, type, num) => {
    const at = controlAt(i);
    d = putText(d, at, name);
    d.set([type, 0, 127, 0x30, 1, 0x40, 0, num], at + TYPE);
  };
  for (let i = 0; i < CONTROLS; i++) set(i, '', 0, 0);
  set(44, 'Pitch Bend', KIND.bend, 0); set(45, 'Mod Wheel', KIND.cc, 1); set(50, 'Sustain Pedal', KIND.cc, 64);
  d[controlAt(44) + SHOW] = 0x41; d[controlAt(50) + PORTS] = 0x34; d[controlAt(50) + LOW] = 127; d[controlAt(50) + HIGH] = 0;
  d[controlAt(50) + FLAGS] = 0x11;
  return putText(d, 0, 'New Template');
}

// ------------------------------------------------------------------ global settings
const dB = (v) => (v === 21 ? 'Off' : `${v - 32} dB`);
const GLOBALS = [
  [0x15, 'Unit', 'Memory protect', { shift: 4, bits: 1, options: named(['On', 'Off']), help: 'Off: sounds, templates and settings can be stored' }],
  [0x15, 'Unit', 'Retain template values', { shift: 5, bits: 1, options: named(['On', 'Off']), help: 'On: each template keeps the values its controls had' }],
  [0x14, 'Unit', 'Display timeout', { min: 5, max: 127, format: (v) => (v === 127 ? 'Permanent' : `${v * 10} ms`) }],
  [0x17, 'Unit', 'Knobs in templates', { shift: 0, bits: 2, options: named(['As each control says', 'Jump', 'Pickup']) }], [0x49, 'Unit', 'Knobs in Synth mode', { options: named(['Off', 'Jump']), help: 'As the unit shows it' }],
  [0x47, 'Unit', 'Sustain pedal', { options: named(['Automatic', 'Normally open', 'Normally closed']) }], [0x16, 'Unit', 'USB to MIDI OUT', { shift: 5, bits: 1, options: ONOFF }],
  [G_CHANNEL, 'Synth', 'MIDI channel', { options: CHANNELS }], [0x31, 'Synth', 'Sends to', { shift: 4, bits: 2, options: PORT }], [0x38, 'Synth', 'Local control', { shift: 0, bits: 1, options: ONOFF }],
  [0x33, 'Synth', 'Tune', { min: 0, max: 127, format: (v) => { const c = Math.sign(v - 64) * Math.round((Math.abs(v - 64) * 50) / (v > 64 ? 63 : 64)); return `${c > 0 ? '+' : ''}${c} ct`; } }],
  [0x34, 'Synth', 'Transpose', { min: 0, max: 127, format: (v) => `${signed(v)} st` }],
  [0x36, 'Synth', 'Velocity', { min: 0, max: 126, format: (v) => (v < 7 ? `Curve ${v + 1}` : `Fixed ${v + 1}`) }], [0x37, 'Synth', 'Velocity response', { options: named(['Soft', 'Hard']) }],
  [0x35, 'Clock', 'Global sync', { options: named(['First note', 'Program change', 'Song start']), help: 'What restarts the LFOs and effects' }], [0x39, 'Clock', 'MIDI clock', { options: named(['Automatic', 'Internal', 'External']) }],
  [0x2f, 'Audio', 'Sample rate', { shift: 0, bits: 1, options: named(['44.1 kHz', '48 kHz']) }], [0x46, 'Audio', 'Phantom power', { options: named(['Off', '12 V', '24 V', '48 V']), help: 'Check that the microphone may have it' }],
  [0x3a, 'Audio', 'Inputs muted in Synth mode', { options: named(['None', 'Input 1', 'Input 2', 'Inputs 1 and 2']) }],
  [0x3b, 'Audio', 'Input 1 level', { min: 21, max: 102, format: dB }], [0x3c, 'Audio', 'Input 2 level', { min: 21, max: 79, format: dB }],
  [0x3d, 'Audio', 'Input 1 pan', T.pan], [0x3e, 'Audio', 'Input 2 pan', T.pan], [0x3f, 'Audio', 'Monitor', { ...T.s, help: 'Between the inputs and the computer' }],
  [0x40, 'Audio', 'Synth level', T.u], [0x41, 'Audio', 'Synth level to USB', T.u], [0x42, 'Audio', 'Synth pan to USB', T.pan],
  [0x19, 'Start', 'Mode', { options: named(['Templates', 'Synth']) }], [0x10, 'Start', 'Template', { options: range(16, 1).map((i) => [i, String(i)]) }],
];
export function xioGlobalParams() {
  return withRest([
    ...GLOBALS.map(([offset, group, label, spec]) => ({ key: `g${hex(offset)}${spec.shift === undefined ? '' : `.${spec.shift}`}`, offset, group, label, ...spec, ...(spec.options ? { control: 'list' } : {}) })),
    { key: 'g2d', offset: 0x2d, size: 2, group: 'Start', label: 'Sound in Synth mode', control: 'list', get: (d) => d[0x2d] * 100 + d[0x2e], set: (d, v) => { d[0x2d] = Math.floor(v / 100); d[0x2e] = v % 100; },
      ...programList({ values: range(200, 100), label: String, slot: (v) => [Math.floor(v / 100), v % 100] }) },
  ], GSIZE, []);
}
export function initXioGlobal() {
  const d = new Uint8Array(GSIZE);
  for (const [o, v] of Object.entries({ 0x10: 1, 0x14: 40, 0x15: 0x10, 0x2d: 1, 0x30: 15, 0x31: 0x30, 0x33: 64, 0x34: 64, 0x36: 2, 0x38: 1, 0x3b: 21, 0x3c: 21, 0x3d: 64, 0x3e: 64, 0x3f: 64, 0x40: 127, 0x41: 127, 0x42: 64 })) d[o] = v;
  return d;
}

// ------------------------------------------------------------------ the shared sound model
export const XIO_FAMILY = 'novation-xio';
/** A KS program on the Xio or X-Station: the same bytes; its drum waves (from 17) become noise. */
export function fromKs(s, r, d = initXio(), name = 'Xio') {
  d.set(s.subarray(0, 0xd1));
  r.mapped.push(`the whole program, the ${name} takes the KS's`);
  [0x80, 0x81, 0x82].forEach((b, i) => { if (d[b] > 16) { d[b] = 4; r.approximated.push(`Oscillator ${i + 1}: drum wave → white noise`); } });
  if (d[0x57] > 6) { d[0x57] = 0; d[0x58] &= ~4; r.dropped.push('Drum arpeggio'); }
  if (d[0x5c] !== 64 || d[0x60]) r.dropped.push('EQ sweep');
  if (d[0x59]) r.dropped.push('Vocoder');
  return d;
}
export const xioTranslator = (params, o) => ksTranslator(params, {
  ...o, initProgram: initXio, initPerf: null,
  engine: { waves: 17, convert: { 'novation-ks': (s, _b, r) => fromKs(s, r), 'novation-xs': (s, _b, r) => { r.mapped.push('the whole sound, the X-Station has the same engine'); return cleanXio(s); } }, own: { family: XIO_FAMILY, size: XIO_USED, shared: 'the XioSynth\'s own sound' } },
});

/** Controller (80h + an NRPN) -> byte of the sound: the KS's and those of the new bytes. */
export const controllerMap = (more) => new Map([...CTL.slice(0, 0xbb).map((c, b) => [c, b]), ...Object.entries(more).map(([b, c]) => [c, Number(b)])].filter(([c]) => c));

// ------------------------------------------------------------------ demo mode: a unit in memory
export function xioSimulator() {
  const byCtl = controllerMap(NEW_CTL);
  const DEMO = ['Gated Pad', 'Deep Bass', 'Soft Lead', 'Arp Pulse', 'Glass Bells', 'Hollow Organ', 'Sweep Up', 'Brass Stab'];
  const make = (i) => { const d = initXio(); d[0x2e] = 40 + ((i * 23) % 88); d[0x2c] = (i * 31) % 100; d[0x80] = i % 17; d[0x26] = (i * 13) % 127; d[0xe3] = i % 8 ? 0 : 1; d[0xb0] = [4, 0, 10, 1, 12, 8, 9, 7][i % 8]; return putText(d, NAME_AT, `${DEMO[i % 8]} ${1 + (i >> 3)}`); };
  return () => {
    const st = { mem: range(200).map(make), templates: range(16).map((i) => putText(initTemplate(), 0, `Template ${i + 1}`)), template: initTemplate(), edit: make(0), bank: 1, global: initXioGlobal(), nrpn: -1 };
    return {
      state: st,
      handle(m) {
        const s = m[0] & 0xf0;
        if (s === 0xb0 || s === 0xc0) {
          if ((m[0] & 15) !== st.global[G_CHANNEL]) return [];
          if (s === 0xc0) { if (m[1] < 100) st.edit = Uint8Array.from(st.mem[(st.bank - 1) * 100 + m[1]]); return []; }
          if (m[1] === 32) { const b = m[2] & 15; if ((m[2] & 0x20) && b >= 1 && b <= 2) st.bank = b; return []; }
          if (m[1] === 98) { st.nrpn = m[2]; return []; }
          const c = m[1] === 6 ? 0x80 | st.nrpn : m[1];
          if (c === GATE_BITS && m[2] >= 0x2c && m[2] < 0x32) { const b = (m[2] - 0x2c) >> 1; st.edit[0xe3] = (st.edit[0xe3] & ~(1 << b)) | ((m[2] & 1) << b); } else if (byCtl.has(c)) st.edit[byCtl.get(c)] = m[2];
          return [];
        }
        const k = xioKind(m);
        const open = st.global[0x15] & 0x10;
        if (k === null) return m[0] === 0xf0 && m[1] !== 0x7e ? null : [];
        if (k === 'sound') st.edit = decodeSound(m);
        else if (k === 'stored') { if (open && m[11] >= 1 && m[11] <= 2 && m[12] < 100) st.mem[(m[11] - 1) * 100 + m[12]] = decodeSound(m); }
        else if (k === 'template') { if (!m[7]) st.template = decodeTemplate(m); else if (open && m[12] < 16) st.templates[m[12]] = decodeTemplate(m); }
        else if (k === 'globalRequest') return [M.global(st.global)];
        else if (k === 'global' && (m[10] === G_LOAD || open)) st.global = decodeXioGlobal(m);
        return [];
      },
    };
  };
}

// ------------------------------------------------------------------ the definition
const DUMP = 'Global menu > Dump';
/** Wait for a dump the user starts on the unit: it cannot be asked for sounds and templates. take(raw) -> value or undefined. */
export function waitFor(api, steps, what, take, { quiet = 60000 } = {}) {
  const tr = api.g?.transport;
  if (!tr?.on) return Promise.reject(new Error(`No MIDI input is open to receive the ${what}.`));
  if (api.g?.demo) return Promise.reject(new Error(`The unit sends a ${what} from its own menu, which the demo has not. ${steps}`));
  api.toast?.(`${steps} Waiting for it...`, 'info', 20000);
  return new Promise((resolve, reject) => {
    let off = null; let timer = null;
    const wait = () => { clearTimeout(timer); timer = setTimeout(() => { off?.(); reject(new Error(`The ${what} did not arrive. ${steps}`)); }, quiet); };
    wait();
    off = tr.on('sysex', (raw) => { const v = take(raw, wait); if (v === undefined) return; clearTimeout(timer); off(); resolve(v); });
  });
}
const SOUND_STEPS = `On the unit choose ${DUMP} > Current Sound.`;
const TEMPLATE_STEPS = `On the unit, not in Synth mode, choose ${DUMP} > Current Template.`;
const bankSteps = (bank) => `On the unit choose ${DUMP} > Sound Bank ${bank}.`;
/** Read the 100 sounds of a bank as the unit dumps them. */
async function scanBank(api, bank, onName, shouldStop, { steps, kindOf, decode }) {
  let count = 0;
  await waitFor(api, steps(bank), 'bank', (raw, again) => {
    if (shouldStop?.()) return true;
    if (kindOf(raw) !== 'stored' || raw[11] !== bank || raw[12] > 99) return undefined;
    again();
    onName(raw[12], programName(decode(raw)));
    count++;
    return raw[12] === 99 || count === 100 ? true : undefined;
  });
}

export const XIO_SETUP = [
  { name: 'Synth MIDI channel', value: 'as on this page (16 as shipped)', where: 'Global menu, page Synth Midi Chan', need: 'Live editing.' },
  { name: 'Memory Protect', value: 'OFF', where: 'Global menu, page Mem Protect', need: 'Store, Store settings.' },
];

/** The page of a sound: XioSynth and X-Station have the same engine, controllers and slots. */
export function soundObject({ name, params, TR, M, decode, kindOf, init, controls, steps, sections = [], lastSections = [], wide = [], groupInfo = {} }) {
  const isSound = (raw) => ['sound', 'stored'].includes(kindOf(raw));
  const groups = [...new Set(params.map((p) => p.group))].filter((g) => g !== RESERVED);
  const rowsOf = (group) => [...new Set(params.filter((p) => p.group === group).map((p) => p.row))].map((label) => ({ label, keys: params.filter((p) => p.group === group && p.row === label).map((p) => p.key) }));
  let nrpn = -1;
  return {
    key: 'program', page: 'Sound', icon: '◆', label: 'Sound', size: PSIZE, autoLoad: false, fetchOnOpen: false,
    init, params, cols: 3, name: programName, nameField: nameBox(NAME_AT, (d) => M.sound(d)),
    sections: [{ key: 'osc', label: 'Oscillators' }, { key: 'filter', label: 'Mixer and filter' }, { key: 'env', label: 'Envelopes' }, { key: 'lfo', label: 'LFOs and controllers' },
      { key: 'voice', label: 'Voice and arpeggiator' }, ...sections, { key: 'fx', label: 'Effects' }, ...lastSections, { key: 'panel', label: 'Panel' }],
    layout: [...groups.map((group) => (group === MODS || wide.includes(group) ? { group, wide: true, rows: rowsOf(group) } : { group })), { group: RESERVED }],
    groupInfo: { ...groupInfo, 'Panel selection': { note: 'What the panel\'s select buttons point at. Stored with the sound, no effect on it.' } },
    note: `The unit cannot be asked for a sound: press Get from device, then ${steps.current} on the unit. Changes are heard at once and are not stored: use Store to keep them.`,
    fetch: (api) => waitFor(api, steps.sound, 'sound', (raw) => (isSound(raw) ? decode(raw) : undefined)),
    match: (raw) => kindOf(raw) === 'sound', decode,
    sendParam: (p, _v, d, ctx) => soundEdit(p, d, ctx, M),
    sendAll: { label: `Send to the ${name}`, title: 'Send the whole sound to the edit buffer (heard at once, not stored)', build: (d) => M.sound(d) },
    toSyx: (d) => M.sound(d),
    fromSyx: (msgs) => { const m = msgs.find(isSound); return m ? decode(m) : null; },
    // the unit's knobs send the same controllers
    receive: (raw, d, ctx) => {
      if (kindOf(raw) === 'sound') return decode(raw);
      if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== synthChannel(ctx)) return null;
      if (raw[1] === 98) { nrpn = raw[2]; return null; }
      if (raw[1] === 99) { nrpn = -1; return null; }
      const c = raw[1] === 6 && nrpn >= 0 ? 0x80 | nrpn : raw[1];
      const o = Uint8Array.from(d);
      if (c === GATE_BITS && sections.length) { const b = (raw[2] - 0x2c) >> 1; if (b < 0 || b > 2) return null; o[0xe3] = (o[0xe3] & ~(1 << b)) | ((raw[2] & 1) << b); return o; }
      if (!controls.has(c)) return null;
      o[controls.get(c)] = raw[2];
      return o;
    },
    actions: [{ label: 'Init', title: 'Start from a basic sound (not sent until you change something or press Send)', run: (api) => api.setData(init()) }],
    slots: {
      label: 'Sounds', banks: [[1, 'Bank 1 (100-199)'], [2, 'Bank 2 (200-299)']], count: () => 100, slotLabel: slotName, name: programName,
      note: 'Play selects a sound. Store needs Memory Protect off on the unit. Read names waits for the bank from the unit\'s Dump menu.',
      recall: (bank, i, ctx) => selectSound(synthChannel(ctx), bank, i),
      scanBank: (api, bank, onName, shouldStop) => scanBank(api, bank, onName, shouldStop, { steps: steps.bank, kindOf, decode }),
      scanNote: (bank) => `The unit sends a bank from its own menu. Press Read names, then: ${steps.bank(bank)}`,
      store: (bank, i, _ctx, d) => M.store(bank, i, d),
    },
    generator: true, category: programCategory, setCategory: setProgramCategory,
    toCommon: (d) => TR.programToCommon(d),
    fromCommon: (c, base) => TR.programFromCommon(c, base),
  };
}

export function xioDefinition({ id, name, unitSetup }) {
  const params = xioParams();
  const TR = xioTranslator(params, { modelId: id, unitName: name });
  const byCtl = controllerMap(NEW_CTL);
  const tParams = templateParams();
  const labelOf = (m) => ({ sound: () => 'Current sound', stored: () => `Sound ${slotName(m[11], m[12])}`, template: () => (m[7] ? `Template ${m[12] + 1}` : 'Current template'), global: () => 'Global settings', table: () => 'Synth control table (not used here)' }[xioKind(m)]?.() ?? null);
  return {
    coverage: `Edits every value of an ${name} sound, controller template and the global settings, and stores them, for OS 2.1. The unit sends sounds and templates from its own Dump menu only. Checked against the unit's own OS in an emulator, not on hardware.`,
    sysex: { manufacturer: [0x00, 0x20, 0x29], model: 0x42, deviceIdDefault: 0x7f },
    unitSetup,
    usage: 'Connect the USB port: the unit has no MIDI IN socket.',
    minGap: 20,
    // into memory: flash pages of 256 bytes are erased and written (a template is seven)
    gapAfter: (m) => ({ stored: 100, template: m[7] ? 600 : 50, global: m[10] === G_SAVE ? 150 : 30 }[xioKind(m)] ?? 0),
    recognise: (raw) => { const k = xioKind(raw); return k !== null && (!isSound(raw) || (xioSound(raw) && (raw[DATA + 0xdd] & 7) === 7)); },
    describe: (raw) => { const k = xioKind(raw); return k === null ? null : k === 'globalRequest' ? 'Xio request: global settings' : `Xio ${labelOf(raw)}`; },
    simulate: xioSimulator(),
    skipOnSend: (raw) => (xioKind(raw) === 'table' ? 'the synth\'s own control table stays as it is' : null),
    libraryItems: (msgs) => msgs.filter((m) => !['globalRequest', null].includes(xioKind(m))).map((m, i) => {
      const k = xioKind(m);
      const base = { key: String(i), label: labelOf(m), msgs: [Array.from(m)] };
      if (k === 'global') return { ...base, name: '', object: 'global' };
      if (k === 'table') return { ...base, name: '', object: 'table' };
      if (k === 'template') { const data = decodeTemplate(m); return { ...base, name: textAt(data, 0), object: 'setup', data }; }
      const data = decodeSound(m);
      return { ...base, name: programName(data), object: 'program', data };
    }),
    objects: [
      soundObject({
        name, params, TR, M, decode: decodeSound, kindOf: xioKind, init: initXio, controls: byCtl, steps: { sound: SOUND_STEPS, current: `${DUMP} > Current Sound`, bank: bankSteps },
        sections: [{ key: 'gate', label: 'X-Gator' }], lastSections: [{ key: 'pad', label: 'Touchpad' }], wide: ['X-Gator steps'], groupInfo: { 'X-Gator steps': { note: '0 is silent, 7 the loudest.' } },
      }),
      {
        key: 'setup', mainlib: false, page: 'Templates', icon: '▤', label: 'Template', size: TSIZE, autoLoad: false, fetchOnOpen: false,
        init: initTemplate, params: tParams, cols: 3, name: (d) => textAt(d, 0), namesFrom: ['program'],
        nameField: [nameBox(0, (d) => M.template(d), { label: 'Template' }), ...range(51).map((i) => ({ ...nameBox(controlAt(i), (d) => M.template(d), { label: place(i)[1] }), section: place(i)[0], card: 'Names on the display' }))],
        sections: [{ key: 'common', label: 'Common' }, { key: 'ka', label: 'Knobs A' }, { key: 'kb', label: 'Knobs B' }, { key: 'ba', label: 'Buttons A' }, { key: 'bb', label: 'Buttons B' }, { key: 'joy', label: 'Joystick, touchpad, pedal' }],
        layout: [...new Set(tParams.map((p) => p.group))].map((group) => ({ group })),
        note: `What the knobs and buttons send when the unit controls other gear. Changes go to the current template at once, not in Synth mode, and are not stored. Press Get from device, then ${DUMP} > Current Template on the unit, to read it.`,
        fetch: (api) => waitFor(api, TEMPLATE_STEPS, 'template', (raw) => (xioKind(raw) === 'template' ? decodeTemplate(raw) : undefined)),
        match: (raw) => xioKind(raw) === 'template', decode: decodeTemplate,
        sendParam: (p, _v, d) => (p.readOnly ? null : M.template(d)),
        sendAll: { label: `Send to the ${name}`, title: 'Send the whole template to the unit (used at once, not stored)', build: (d) => M.template(d) },
        toSyx: (d) => M.template(d),
        fromSyx: (msgs) => { const m = msgs.find((r) => xioKind(r) === 'template'); return m ? decodeTemplate(m) : null; },
        receive: (raw) => (xioKind(raw) === 'template' && !raw[7] ? decodeTemplate(raw) : null),
        actions: [{ label: 'Init', title: 'Keyboard, joystick and pedal only (not sent until you change something or press Send)', run: (api) => api.setData(initTemplate()) }],
        slots: {
          label: 'Templates', banks: [[1, 'Templates (1-16)']], count: () => 16, slotLabel: (_b, i) => String(i + 1), name: (d) => textAt(d, 0),
          note: 'Store needs Memory Protect off on the unit. Templates are chosen on the unit.',
          store: (_bank, i, _ctx, d) => M.storeTemplate(i, d),
        },
      },
      {
        key: 'global', mainlib: false, page: 'Global', icon: '⚙', label: 'Global settings', size: GSIZE, autoLoad: true, init: initXioGlobal, params: xioGlobalParams(), cols: 3, namesFrom: ['program'],
        layout: ['Unit', 'Synth', 'Clock', 'Audio', 'Start', RESERVED].map((group) => ({ group })),
        note: 'Changes work at once and are lost at power off. Store settings keeps them: it needs Memory Protect off.',
        request: () => M.requestGlobal(), match: (raw) => xioKind(raw) === 'global', decode: decodeXioGlobal,
        sendParam: (p, _v, d) => (p.readOnly ? null : M.global(d)),
        sendAll: { label: 'Store settings', title: 'Write all global settings into the unit\'s memory', build: (d) => M.saveGlobal(d) },
        toSyx: (d) => M.global(d),
        fromSyx: (msgs) => { const m = msgs.find((r) => xioKind(r) === 'global'); return m ? decodeXioGlobal(m) : null; },
        receive: (raw) => (xioKind(raw) === 'global' ? decodeXioGlobal(raw) : null),
      },
    ],
    requests: [{ label: 'Global settings', bytes: () => M.requestGlobal() }],
    panelDump: { text: `${DUMP} > All Templates, then Send Globals, Sound Bank 1 and Sound Bank 2 one after the other`, quiet: 20000, expect: 217 },
  };
}
export { noteName };
