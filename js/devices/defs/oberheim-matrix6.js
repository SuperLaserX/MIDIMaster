// Oberheim Matrix-6 and Matrix-6R (6809; one 32 KB OS ROM serves both, the panel wiring tells it which it is).
// Every byte, range and value text comes from the OS 2.11 / 2.13 menus, run in an emulator (tools/matrix6/); the
// check of this file against the OS is tools/matrix6/check_editor.mjs. See docs/devices/oberheim-matrix6.md.
//
// SysEx F0 10 06 <cmd> (dispatcher C786, taken only while SYSTEMX is ON):
//   01 nn patch nn (134 bytes)    02 nn split nn (18 bytes)    03 02 master (236 bytes)
//   04 type nn request: 0 all, 1 patch, 2 split, 3 master      05 quick edit page      06 pp vv quick edit value
//   07 is a dead entry of the OS's table (it jumps outside its code and the unit stops): never sent.
//   F0 10 02 0D 01 / 02: patch mode / split mode.
// Data goes as nibbles, low first, and a 7-bit checksum, as on the Matrix-1000, which shares the patch format.
//
// The unit answers no request for its edit buffer and takes a whole patch only into a patch memory (which it loads
// again when it is the patch playing). The quick edit takes single values, but keeps the 7 bits as they come: a
// negative amount would arrive as a large positive one. So the page has two ways of editing (`target`): live values
// only (nothing stored), or every change written into the open patch.

import { named } from '../../core/model/memmap.js';
import { programList } from '../generic/program-list.js';
import { charRange } from '../generic/namefield.js';
import { matrixTranslator, splitTranslator, setMatrixName } from './oberheim-matrix1000-translate.js';
import { nibbles, unnibble, patchName, initPatch as initPatch1000, _test as M1000 } from './oberheim-matrix1000.js';

const HDR = [0xf0, 0x10, 0x06];
export const PATCH_SIZE = 134;
export const SPLIT_SIZE = 18;
export const MASTER_SIZE = 236;
const PATCHES = 100;
const SPLITS = 50;

const two = (n) => String(n).padStart(2, '0');
const body = (head, data) => { const n = nibbles(data); return [...HDR, ...head, ...n.out, n.sum, 0xf7]; };
export const msg = {
  patch: (n, data) => body([0x01, n], data),
  split: (n, data) => body([0x02, n], data),
  master: (data) => body([0x03, 0x02], data),
  request: (type, n = 0) => [...HDR, 0x04, type, n, 0xf7],
  quickEdit: () => [...HDR, 0x05, 0xf7],
  quick: (num, value) => [...HDR, 0x06, num, value & 0x7f, 0xf7],
  patchMode: () => [0xf0, 0x10, 0x02, 0x0d, 0x01, 0xf7],
  splitMode: () => [0xf0, 0x10, 0x02, 0x0d, 0x02, 0xf7],
  program: (n, ctx) => [0xc0 | ((ctx?.channel ?? 0) & 15), n],
};
const isOb = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x10 && raw[2] === 0x06;
const isPatch = (raw) => isOb(raw) && raw[3] === 0x01 && raw.length === 5 + 2 * PATCH_SIZE + 2;
const isSplit = (raw) => isOb(raw) && raw[3] === 0x02 && raw.length === 5 + 2 * SPLIT_SIZE + 2;
const isMaster = (raw) => isOb(raw) && raw[3] === 0x03 && raw[4] === 0x02 && raw.length === 5 + 2 * MASTER_SIZE + 2;

/**
 * The master table, sent twice: the OS forgets its running sum when it has to wait for the checksum byte (C946) and then
 * ignores the message, about one in fifteen at MIDI speed. Patches and splits keep theirs.
 */
const sendMaster = (data) => [msg.master(data), msg.master(data)];

/** The unit sends names as 6-bit codes (A = 1): kept here as plain characters. */
const plainName = (d) => { for (let i = 0; i < 8; i++) { const c = d[i] & 0x3f; d[i] = c < 32 ? c + 64 : c; } return d; };
const decode = (raw, size) => { const r = unnibble(raw, 5, size); if (!r.ok) throw new Error('Checksum error in the data received'); return r.data; };
export const decodePatch = (raw) => plainName(decode(raw, PATCH_SIZE));
export const decodeSplit = (raw) => plainName(decode(raw, SPLIT_SIZE));
export const decodeMaster = (raw) => decode(raw, MASTER_SIZE);

// ------------------------------------------------------------------ value texts, as the display shows them
// (a short explanation in brackets where the display's word is cut)
export const SOURCES = ['OFF', 'ENV1', 'ENV2', 'ENV3', 'LFO1', 'LFO2', 'VIB', 'RMP1', 'RMP2', 'KEYB (keyboard)', 'PORT (portamento)',
  'TRAK (tracking)', 'GATE', 'VEL (velocity)', 'RVEL (release velocity)', 'PRES (pressure)', 'PED1', 'PED2', 'LEV1', 'LEV2', 'LEV3'];
export const DESTINATIONS = ['OFF', 'DCO1F (frequency)', 'DCO1P (pulse width)', 'DCO1W (waveshape)', 'DCO2F (frequency)', 'DCO2P (pulse width)',
  'DCO2W (waveshape)', 'MIX', 'VCFFM (FM amount)', 'VCFFQ (frequency)', 'VCFRS (resonance)', 'VCA1', 'VCA2',
  ...[1, 2, 3].flatMap((n) => [`E${n}DEL (delay)`, `E${n}ATK (attack)`, `E${n}DEC (decay)`, `E${n}REL (release)`, `E${n}AMP (amplitude)`]),
  'L1SPD (speed)', 'L1AMP (amplitude)', 'L2SPD (speed)', 'L2AMP (amplitude)', 'PORT (portamento)'];
const onOff = named(['OFF', 'ON']);
const LISTS = {
  sync: named(['0 (off)', '1 (soft)', '2 (medium)', '3 (hard)']),
  wave1: named(['OFF', 'PULSE', 'WAVE', 'BOTH']),
  wave2: named(['OFF', 'PULSE', 'WAVE', 'BOTH', 'NOISE']),
  levers: named(['OFF', 'BEND', 'VIB', 'BOTH']),
  track1: named(['KEYBD', 'PORTA']),
  track2: named(['OFF', 'PORTA', 'KEYBD']),
  onoff: onOff,
  kbdMode: named(['REASGN (reassign)', 'ROTATE', 'UNISON', 'REAROB (reassign, rob)']),
  portaMode: named(['LINEAR', 'CONST (constant time)', 'EXPO (exponential)']),
  lfoTrig: named(['OFF', 'STRIG (single)', 'MTRIG (multiple)', 'XTRIG (external)']),
  lfoWave: named(['TRI', 'UPSAW', 'DNSAW', 'SQUAR', 'RANDM', 'NOISE', 'SAMPL (sampled source)']),
  envTrig: named(['STRIG (single)', 'SRESET (single, reset)', 'MTRIG (multiple)', 'MRESET (multiple, reset)', 'XTRIG (external)',
    'XRESET (external, reset)', 'XMTRIG (external multiple)', 'XMRST (external multiple, reset)']),
  envMode: named(['NORM', 'DADR (no sustain)', 'FREE (free run)', 'BOTH']),
  envLfo: named(['NORMAL', 'G-LFO1 (gated LFO 1)', 'LFO 1']),
  rampTrig: named(['STRIG (single)', 'MTRIG (multiple)', 'XTRIG (external)', 'GATEX (external gated)']),
};
// these three have no OFF on the panel (L1 and L2 SMP no LEV3 either), but a new unit's empty patches hold 0
const panelOnly = (last) => SOURCES.map((t, i) => [i, i && i <= last ? t : `${t}, not on the panel`]);
const lists = { 33: panelOnly(20), 88: panelOnly(19), 98: panelOnly(19) };
const signed = (v) => (v > 0 ? `+${v}` : String(v));

/** The display's name of each patch parameter (its number is the one to type on the unit). */
export const SCREEN = {
  0: 'DCO1 FREQ', 1: 'DC1F/LF1', 2: 'DCO1 SYNC', 3: 'DCO1 PW', 4: 'DC1PW/LF2', 5: 'DCO1 SHAPE', 6: 'DCO1',
  7: 'DC1 LEV', 8: 'DC1 KEY', 9: 'DCO1 CLIK', 10: 'DCO2 FREQ', 11: 'DC2F/LF1', 12: 'DCO2 DETU', 13: 'DCO2 PW',
  14: 'DC2PW/LF2', 15: 'DCO2 SHAPE', 16: 'DCO2', 17: 'DC2 LEV', 18: 'DC2 KEY', 19: 'DCO2 CLIK', 20: 'DCO MIX',
  21: 'VCF FREQ', 22: 'VCFF/EN1', 23: 'VCFF/PRS', 24: 'VCF RES', 25: 'VCF LEV', 26: 'VCF KEY', 27: 'VCA1 VOL',
  28: 'VCA1/VEL', 29: 'VCA2/EN2', 30: 'VCF FM', 31: 'FMOD/EN3', 32: 'FMOD/PRS', 33: 'TRACK IN', 34: 'TRAK PT1',
  35: 'TRAK PT2', 36: 'TRAK PT3', 37: 'TRAK PT4', 38: 'TRAK PT5', 40: 'RAMP1 SPD', 41: 'RAMP1', 42: 'RAMP2 SPD',
  43: 'RAMP2', 44: 'PORT RATE', 45: 'PORT/VEL', 46: 'PORT', 47: 'LEG PORT', 48: 'KEYBD', 50: 'ENV1 DEL',
  51: 'ENV1 ATK', 52: 'ENV1 DEC', 53: 'ENV1 SUS', 54: 'ENV1 REL', 55: 'ENV1 AMP', 56: 'ENV1/VEL', 57: 'ENV1',
  58: 'ENV1', 59: 'ENV1', 60: 'ENV2 DEL', 61: 'ENV2 ATK', 62: 'ENV2 DEC', 63: 'ENV2 SUS', 64: 'ENV2 REL',
  65: 'ENV2 AMP', 66: 'ENV2/VEL', 67: 'ENV2', 68: 'ENV2', 69: 'ENV2', 70: 'ENV3 DEL', 71: 'ENV3 ATK', 72: 'ENV3 DEC',
  73: 'ENV3 SUS', 74: 'ENV3 REL', 75: 'ENV3 AMP', 76: 'ENV3/VEL', 77: 'ENV3', 78: 'ENV3', 79: 'ENV3', 80: 'LFO1 SPD',
  81: 'LF1S/PRS', 82: 'LFO1', 83: 'LF1 RETRG', 84: 'LFO1 AMP', 85: 'LF1A/RP1', 86: 'LFO1', 87: 'LFO1 LAG',
  88: 'L1 SMP', 90: 'LFO2 SPD', 91: 'LF2S/KEY', 92: 'LFO2', 93: 'LF2 RETRG', 94: 'LFO2 AMP', 95: 'LF2A/RP2',
  96: 'LFO2', 97: 'LFO2 LAG', 98: 'L2 SMP',
};

// ------------------------------------------------------------------ parameters
/** What the pages are doing: the patch and the split they show, and whether changes are written into them. */
const newState = () => ({ patch: 0, write: false, split: 0, splitWrite: false, keep: false });

/** The type of a Matrix-1000 table entry (the same bytes, numbers and ranges) as this unit shows it. */
function shape(num, type) {
  if (lists[num]) return { options: lists[num] };
  if (LISTS[type]) return { options: LISTS[type] };
  if (type === 'u5x') return { min: 0, max: 63, help: 'A stored patch keeps 0-31 only.' };
  const bits = Number(type.slice(1));
  if (type[0] === 's') { const max = 2 ** (bits - 1) - 1; return { signed: true, min: -max, max, format: signed }; }
  return { min: 0, max: 2 ** bits - 1 };
}

function makePatchParams(unit) {
  const whole = (data) => msg.patch(unit.patch, data);
  // written into the patch: every change is the whole patch, the older one still waiting to go is dropped
  const keyed = (p) => Object.defineProperty(p, 'sendKey', { enumerable: true, get: () => (unit.write ? 'patch' : undefined) });
  const list = M1000.PATCH.map(([num, offset, group, label, type]) => {
    const s = shape(num, type);
    const show = `On the unit: ${two(num)} ${SCREEN[num]}`;
    return keyed({
      key: `p${num}`, num, offset, group, label, ...s, help: s.help ? `${show}. ${s.help}` : show,
      send: (v, _ctx, data) => (unit.write ? whole(data) : v >= 0 ? [msg.quickEdit(), msg.quick(num, v)] : []),
    });
  });
  for (let s = 0; s < 10; s++) {
    const o = 104 + s * 3;
    const send = (_v, _ctx, data) => (unit.write ? whole(data) : []);
    const m = { group: 'Modulation matrix', send };
    list.push(
      keyed({ ...m, key: `m${s}src`, label: 'Source', offset: o, options: named(SOURCES) }),
      keyed({ ...m, key: `m${s}amt`, label: 'Amount', offset: o + 1, signed: true, min: -63, max: 63, format: signed }),
      keyed({ ...m, key: `m${s}dst`, label: 'Destination', offset: o + 2, options: DESTINATIONS.map((t, i) => [i, i ? t : 'OFF (with a source: stored as PORT)']) }));
  }
  return list;
}
const matrixRows = Array.from({ length: 10 }, (_, s) => ({ label: String(s), keys: [`m${s}src`, `m${s}amt`, `m${s}dst`] }));

const patchChoice = programList({ object: 'patch', count: PATCHES });
function makeSplitParams(unit) {
  const zone = (v) => `${v}`;
  const side = (n, o, name, prog) => {
    const group = `${name} zone`;
    const scr = n ? 'RGHT' : 'LEFT';
    return [
      { key: `${scr}prog`, group, label: 'Patch', offset: prog, ...patchChoice },
      { key: `${scr}lim`, group, label: 'Limit', offset: o, min: 0, max: 127, format: zone, screen: `${scr} LIM`, help: n ? 'Lowest note of the right zone' : 'Highest note of the left zone' },
      { key: `${scr}tran`, group, label: 'Transpose', offset: o + 1, signed: true, min: -32, max: 24, format: signed, screen: `${scr} TRAN`, help: 'The unit shows down to -36, but a stored split turns -33 to -36 into +31 to +28' },
      { key: `${scr}midi`, group, label: 'MIDI', offset: o + 2, options: onOff, screen: `${scr} MIDI`, help: 'OFF: notes received over MIDI do not play this zone' },
    ];
  };
  return [
    ...side(0, 8, 'Left', 16), ...side(1, 11, 'Right', 17),
    { key: 'balance', group: 'Both', label: 'Balance', offset: 14, signed: true, min: -31, max: 31, format: signed, screen: 'BALANCE', help: 'Up: the right zone louder' },
    { key: 'voices', group: 'Both', label: 'Voices (left / right)', offset: 15, options: named(['2/4', '4/2', '6/0', '0/6']), screen: 'VOICE ZON' },
  ].map(({ screen, ...p }) => ({
    ...p, ...(screen ? { help: `On the unit: ${screen}${p.help ? `. ${p.help}` : ''}` } : {}), sendKey: 'split',
    send: (_v, _ctx, data) => (unit.splitWrite ? msg.split(unit.split, data) : []),
  }));
}

/** Master entries: [screen name, group, label, byte, spec]. `keys: true`: not on the 6R's display (C430). */
const cc = { min: 0, max: 121, control: 'cc' };
const VIB_SRC = named(['OFF', 'LEV2', 'PED1']);
const MASTER = [
  ['BASIC CHAN', 'MIDI', 'Basic channel', 27, { options: named(Array.from({ length: 16 }, (_, i) => `CHAN ${i + 1}`), 1), set: (d, v) => { d[27] = v; d[11] = v - 1; } }],
  ['OMNI MODE', 'MIDI', 'Omni', 12, onOff], ['MIDI MONO', 'MIDI', 'Mono (a channel per voice)', 35, onOff],
  ['CONTROLER', 'MIDI', 'Controllers', 13, onOff], ['PATCHES', 'MIDI', 'Program changes', 14, onOff],
  ['SYSTEMX', 'MIDI', 'SysEx', 15, onOff, { help: 'OFF stops this editor: turn it on again on the unit' }],
  ['LOCAL CTL', 'MIDI', 'Local control', 16, onOff], ['MIDI ECHO', 'MIDI', 'Echo input to output', 32, onOff],
  ['SPILLOVER', 'MIDI', 'Spillover', 29, onOff, { help: 'Notes beyond the six voices go out over MIDI' }],
  ['ACT SENSE', 'MIDI', 'Active sensing', 31, onOff],
  ['PATCH MAP', 'MIDI', 'Program map', 33, onOff, { help: 'Uses the tables of the Program map tab' }],
  ['PMAP ECHO', 'MIDI', 'Program map echo', 25, onOff, { help: 'With the map on, echoed program changes go through the sent table' }],
  ['PEDAL1 =', 'Controller numbers', 'Pedal 1', 17, cc], ['PEDAL2 =', 'Controller numbers', 'Pedal 2', 18, cc],
  ['LEVER2 =', 'Controller numbers', 'Lever 2', 19, cc], ['LEVER3 =', 'Controller numbers', 'Lever 3', 20, cc],
  ['VIB SPD', 'Vibrato', 'Speed', 1, { min: 0, max: 63 }], ['VIB WAV', 'Vibrato', 'Wave', 4, LISTS.lfoWave.slice(0, 6)],
  ['VIB AMP', 'Vibrato', 'Amplitude', 5, { min: 0, max: 63 }],
  ['VIBSPD/ (first)', 'Vibrato', 'Speed source', 2, VIB_SRC], ['VIBSPD/ (second)', 'Vibrato', 'Speed amount', 3, { min: 0, max: 63 }],
  ['VIBAMP/ (first)', 'Vibrato', 'Amplitude source', 6, VIB_SRC], ['VIBAMP/ (second)', 'Vibrato', 'Amplitude amount', 7, { min: 0, max: 63 }],
  ['VEL SCALE', 'Keyboard', 'Velocity scale', 9, named(['LIN', 'EXP1', 'EXP2']), { keys: true }],
  ['VEL SENS', 'Keyboard', 'Velocity sensitivity', 10, { min: 0, max: 63 }, { keys: true }],
  ['PED2 INV', 'Keyboard', 'Pedal 2 inverted', 21, onOff, { keys: true }], ['LEVS INV', 'Keyboard', 'Levers inverted', 22, onOff, { keys: true }],
  ['STANDOFF', 'Keyboard', 'Standoff', 28, { min: 0, max: 63 }, { keys: true }],
  ['TRANSPOSE', 'Keyboard', 'Transpose', 34, { signed: true, min: -63, max: 63, format: signed }, { keys: true }],
  ['MASTR TUNE', 'Unit', 'Master tune', 8, { signed: true, min: -63, max: 63, format: signed }],
  ['STEREO', 'Unit', 'Stereo', 26, onOff], ['SQUICK', 'Unit', 'SQUICK (quick patch select)', 24, onOff],
  ['SET DISP', 'Unit', 'Display brightness', 23, { min: 1, max: 31, format: signed }],
];
const KEEP = 'Kept as read';

function makeMasterParams(rack) {
  const send = (_v, _ctx, data) => sendMaster(data);
  const base = MASTER.map(([screen, group, label, offset, spec, more = {}]) => {
    const { keys, help } = more;
    const s = Array.isArray(spec) ? { options: spec } : spec;
    const hiddenOnRack = rack && keys;
    return {
      key: `g${offset}`, section: 'main', group: hiddenOnRack ? KEYS_RACK : group, label, offset, ...s, ...(s.set ? { get: (d) => d[offset] } : {}), send, sendKey: 'master',
      help: [`On the unit: ${screen}`, help].filter(Boolean).join('. '),
    };
  });
  const map = (key, label, from, title, what) => Array.from({ length: PATCHES }, (_, i) => ({
    key: `${key}${i}`, section: key, group: title, offset: from + i, label: `${what} ${two(i)}`, control: 'list', help: `${label} ${two(i)}`, ...programList({ object: 'patch', count: PATCHES }), send, sendKey: 'master',
  }));
  return [
    ...base,
    { key: 'g11', section: 'main', group: KEEP, label: 'Channel in use', offset: 11, options: named(Array.from({ length: 16 }, (_, i) => `CHAN ${i + 1}`)), readOnly: true, help: 'Follows Basic channel' },
    { key: 'g0', section: 'main', group: KEEP, label: 'Byte 0', offset: 0, min: 0, max: 255, input: 'number', readOnly: true, help: 'The unit has no use for it' },
    { key: 'g30', section: 'main', group: KEEP, label: 'Byte 30', offset: 30, min: 0, max: 255, input: 'number', readOnly: true, help: 'The unit has no use for it' },
    ...map('in', 'Patch selected by program change', 36, 'Patch for each program received', 'Program'),
    ...map('out', 'Program change sent for patch', 136, 'Program sent for each patch', 'From patch'),
  ];
}
const KEYS_RACK = 'Matrix-6 keyboard settings';

// ------------------------------------------------------------------ start values
/** A basic sound (the memory initialisation leaves every patch at zero, which is silent). */
export function initPatch(name = 'INIT') {
  const d = initPatch1000(name);
  d[40] = 1; d[47] = 1; d[76] = 1; // L1 SMP, L2 SMP and TRACK IN have no OFF
  return d;
}
export function initSplit(name = 'INIT') {
  const d = new Uint8Array(SPLIT_SIZE);
  setSplitName(d, name);
  d[8] = 59; d[10] = 1; d[11] = 60; d[13] = 1;
  return d;
}
/** The master table as the unit's memory initialisation leaves it (EF50). */
export function initMaster() {
  const d = new Uint8Array(MASTER_SIZE);
  d.set([0, 40, 0, 0, 0, 0, 1, 63, 0, 0, 63, 0, 1, 1, 1, 1, 1, 7, 64, 1, 2, 0, 0, 27, 0, 0, 0, 1, 5, 0, 0, 0, 0, 0, 0, 0]);
  for (let i = 0; i < PATCHES; i++) { d[36 + i] = i; d[136 + i] = i; }
  return d;
}
function setSplitName(d, name) { setMatrixName(d, String(name ?? '').slice(0, 6)); return d; }

// ------------------------------------------------------------------ simulator (demo mode, tests)
/** What a stored patch keeps of each byte: found by writing every value in the emulator (check_editor.mjs). */
export function storedPatch(d) {
  const x = plainName(Uint8Array.from(d));
  x[59] &= 0x1f; // ENV2 DEL: 5 bits
  for (let o = 106; o < PATCH_SIZE; o += 3) if (x[o] % 32 === 0) x[o] = x[o - 2] ? 32 : 0; // 5 bits: OFF or PORT, by the source
  return x;
}

function simulate() {
  const st = {
    mode: 'patch', patch: 0, split: 0, quick: false, edit: initPatch('INIT'), master: initMaster(), protect: false,
    patches: Array.from({ length: PATCHES }, (_, i) => initPatch(`INIT ${two(i)}`)),
    splits: Array.from({ length: SPLITS }, (_, i) => { const d = initSplit(`SPLT${two(i)}`); d[17] = 1; return d; }),
  };
  return {
    state: st,
    handle(d) {
      if ((d[0] & 0xf0) === 0xc0) {
        if (!st.master[14] || (!st.master[12] && (d[0] & 15) !== st.master[11])) return [];
        const n = st.master[33] ? st.master[36 + d[1]] : d[1];
        if (st.mode === 'patch' && n < PATCHES) { st.patch = n; st.edit = Uint8Array.from(st.patches[n]); st.quick = false; }
        if (st.mode === 'split' && n < SPLITS) st.split = n;
        return [];
      }
      if (d[0] !== 0xf0 || d[1] !== 0x10) return null;
      if (!st.master[15]) return [];
      if (d[2] === 0x02 && d[3] === 0x0d) { st.mode = d[4] === 2 ? 'split' : 'patch'; st.quick = false; return []; }
      if (!isOb(d)) return null;
      const [, , , cmd, a, b] = d;
      if (cmd === 0x04) {
        const patch = (n) => msg.patch(n, st.patches[n]);
        const split = (n) => msg.split(n, st.splits[n]);
        if (a === 0) return [...st.patches.map((_, n) => patch(n)), ...st.splits.map((_, n) => split(n)), msg.master(st.master)];
        if (a === 1 && b < PATCHES) return [patch(b)];
        if (a === 2 && b < SPLITS) return [split(b)];
        return a === 3 ? [msg.master(st.master)] : [];
      }
      if (cmd === 0x05) { st.quick = true; st.mode = 'patch'; return []; }
      if (cmd === 0x06) { const p = st.quick && M1000.PATCH.find(([n]) => n === a); if (p) st.edit[p[1]] = b; return []; }
      if (cmd === 0x01 && isPatch(d) && a < PATCHES && !st.protect) {
        const r = unnibble(d, 5, PATCH_SIZE);
        if (r.ok) { st.patches[a] = storedPatch(r.data); if (a === st.patch) st.edit = Uint8Array.from(st.patches[a]); }
      } else if (cmd === 0x02 && isSplit(d) && a < SPLITS && !st.protect) {
        const r = unnibble(d, 5, SPLIT_SIZE);
        if (r.ok) st.splits[a] = plainName(r.data);
      } else if (cmd === 0x03 && isMaster(d)) { const r = unnibble(d, 5, MASTER_SIZE); if (r.ok) st.master = r.data; }
      return [];
    },
  };
}

// ------------------------------------------------------------------ monitor text, library
/** What messages sent from the Branch Library replace. */
function sendQuestion(msgs) {
  const list = msgs.map((m) => Array.from(m));
  const count = (test, one, many) => { const n = [...new Set(list.filter(test).map((m) => m[4]))]; return n.length > 1 ? `${n.length} ${many}` : n.length ? `${one} ${two(n[0])}` : null; };
  const what = [count(isPatch, 'patch', 'patches'), count(isSplit, 'split', 'splits'), list.some(isMaster) ? 'the master settings' : null].filter(Boolean);
  return what.length ? `This replaces ${what.join(', ')} in the unit's memory. Send?` : null;
}

function describe(raw) {
  if (raw?.[0] === 0xf0 && raw[1] === 0x10 && raw[2] === 0x02 && raw[3] === 0x0d) return `Matrix-6 ${raw[4] === 2 ? 'split' : 'patch'} mode`;
  if (!isOb(raw)) return null;
  const c = raw[3];
  if (isPatch(raw)) return `Matrix-6 patch ${two(raw[4])} "${patchName(unnibble(raw, 5, PATCH_SIZE).data)}"`;
  if (isSplit(raw)) return `Matrix-6 split ${two(raw[4])} "${patchName(unnibble(raw, 5, SPLIT_SIZE).data)}"`;
  if (c === 0x03) return 'Matrix-6 master settings';
  if (c === 0x04) return `Matrix-6 request ${['everything', `patch ${two(raw[5])}`, `split ${two(raw[5])}`, 'master settings'][raw[4]] ?? raw[4]}`;
  if (c === 0x05) return 'Matrix-6 quick edit page';
  if (c === 0x06) return `Matrix-6 quick edit ${two(raw[4])} ${SCREEN[raw[4]] ?? ''} = ${raw[5]}`;
  return `Matrix-6 command ${c.toString(16)}`;
}

function libraryItems(msgs) {
  const items = [];
  for (const m of msgs) {
    if (isPatch(m)) items.push({ key: `p${items.length}`, label: `Patch ${two(m[4])}`, name: patchName(decodePatch(m)), object: 'patch', msgs: [m] });
    else if (isSplit(m)) items.push({ key: `s${items.length}`, label: `Split ${two(m[4])}`, name: patchName(decodeSplit(m)), object: 'performance', msgs: [m] });
    else if (isMaster(m)) items.push({ key: `m${items.length}`, label: 'Master settings', name: '', object: 'master', msgs: [m] });
  }
  return items;
}

// ------------------------------------------------------------------ definition
const nameField = (length, set) => ({
  length, get: (d) => patchName(d).trimEnd(), set: (d, t) => { set(d, t); return d; }, upper: true, chars: charRange(32, 95),
  help: 'Capitals, digits and punctuation',
});

/** The editor for one model: {name, id, rack}. */
export function makeMatrix6({ name, id, rack }) {
  const unit = newState();
  const patchParams = makePatchParams(unit);
  const splitParams = makeSplitParams(unit);
  const masterParams = makeMasterParams(rack);
  const TR = matrixTranslator(M1000.patchParams, { modelId: id, unitName: name });
  const SPLIT = splitTranslator({ modelId: id, unitName: name });
  const get = (api, type, n, match, dec) => api.request(msg.request(type, n), (raw) => match(raw) && (type === 3 || raw[4] === n), dec);
  // the first change after switching to "written" keeps what is on the page (a live edit goes on)
  const switchMode = (key) => (v) => { const on = String(v) === '1'; if (on !== unit[key]) { unit[key] = on; unit.keep = on; setTimeout(() => { unit.keep = false; }, 300); } };
  const kept = (api) => { const k = unit.keep; unit.keep = false; return k && api.data ? Uint8Array.from(api.data) : null; };
  const openPatch = async (api, n) => {
    const d = await get(api, 1, n, isPatch, decodePatch);
    unit.patch = n;
    api.send([msg.patchMode(), msg.program(n, api.ctx)]);
    return d;
  };
  const openSplit = async (api, n) => {
    const d = await get(api, 2, n, isSplit, decodeSplit);
    unit.split = n;
    api.send([msg.splitMode(), msg.program(n, api.ctx)]);
    return d;
  };
  const label = (kind, n, ctx) => { const t = ctx?.names?.[kind]?.get?.(`0:${n}`); return `${two(n)}${t ? ` ${String(t).trim()}` : ''}`; };
  const replace = (kind, what, n, ctx) => `Write this ${what} into ${what} ${label(kind, n, ctx)}? It replaces the ${what} stored there.`;
  const scan = (type, count, match, dec) => async (api, _bank, onName, stop) => {
    for (let i = 0; i < count && !stop?.(); i++) onName(i, patchName(await get(api, type, i, match, dec)));
  };

  const def = {
    id,
    coverage: `Edits every ${name} patch parameter with the ten modulation slots, the 50 splits, the master settings and both program map tables, with the texts of its display. Reads and writes the 100 patches and 50 splits and makes a complete dump. Built from OS 2.11 and 2.13 and checked against them in an emulator, not on hardware.`,
    unitSetup: [
      { name: 'SYSTEMX', value: 'ON', where: 'Master menu, "04 SYSTEMX"', need: 'everything this editor reads and sends.', required: true },
      { name: 'PATCHES', value: 'ON', where: 'Master menu, "03 PATCHES"', need: 'opening a patch or a split on the unit.', more: 'Set the channel of this editor to the unit\'s "00 BASIC CHAN".' },
      { name: 'MEMORY PROTECT', value: 'OFF', need: 'writing patches and splits.' },
    ],
    sysex: { manufacturer: [0x10], model: 0x06 },
    minGap: 20,
    describe,
    recognise: (raw) => isPatch(raw) || isSplit(raw) || isMaster(raw),
    isRequest: (raw) => isOb(raw) && raw[3] === 0x04,
    simulate,
    objects: [
      {
        key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', size: PATCH_SIZE, fetchOnOpen: false,
        init: () => initPatch(),
        fetch: async (api) => kept(api) || openPatch(api, unit.patch),
        params: patchParams,
        name: patchName, setName: setMatrixName,
        nameField: { ...nameField(8, setMatrixName), send: (d) => (unit.write ? msg.patch(unit.patch, d) : null) },
        toCommon: (d) => TR.patchToCommon(d),
        fromCommon: (c, base) => TR.patchFromCommon(c, base),
        cols: 3,
        layout: [
          { group: 'DCO 1' }, { group: 'DCO 2' }, { group: 'Mix / VCF / VCA' }, { group: 'FM / tracking' },
          { group: 'Env 1' }, { group: 'Env 2' }, { group: 'Env 3' }, { group: 'LFO 1' }, { group: 'LFO 2' },
          { group: 'Portamento / ramps' }, { group: 'Voice' }, { group: 'Modulation matrix', rows: matrixRows, wide: true },
        ],
        target: {
          label: 'Changes', title: 'Where changes go',
          options: () => [[0, 'Heard only (not stored)'], [1, `Written into patch ${two(unit.patch)}`]],
          value: () => (unit.write ? 1 : 0), set: switchMode('write'),
        },
        warning: () => (unit.write ? `Every change replaces patch ${two(unit.patch)} in the unit's memory.`
          : 'Negative amounts, the modulation matrix and the name are not sent: for those, set Changes to "Written into patch".'),
        note: 'Open a patch with Edit in the list: the unit cannot say which one is selected. The Matrix-6 takes single positive values live; everything else only as a whole patch into its memory. Keep an empty patch for editing: store the sound there and open it.',
        sendAll: {
          label: 'Write patch', title: 'Write the whole patch into the open patch memory',
          build: (data) => msg.patch(unit.patch, data),
          question: (_d, ctx) => replace('patch', 'patch', unit.patch, ctx),
        },
        toSyx: (data) => msg.patch(unit.patch, data),
        fromSyx: (msgs) => { const m = msgs.find(isPatch); return m ? decodePatch(m) : null; },
        actions: [{ label: 'Init', title: 'Start from a basic patch (not sent)', run: (api) => api.setData(initPatch()) }],
        slots: {
          label: 'Patches', banks: [[0, 'Patches 00-99']], count: PATCHES, slotLabel: (_b, i) => two(i),
          note: 'Edit reads a patch and selects it on the unit. The unit must be on this editor\'s MIDI channel for Play.',
          writable: () => true, name: patchName, namesOnOpen: false,
          recall: (_b, i, ctx) => [msg.patchMode(), msg.program(i, ctx)],
          fetch: (api, _b, i) => openPatch(api, i),
          scanBank: scan(1, PATCHES, isPatch, decodePatch),
          store: (_b, i, _ctx, data) => msg.patch(i, data),
          write: (_b, i, data) => msg.patch(i, data),
          storeQuestion: (_b, i, ctx) => replace('patch', 'patch', i, ctx),
        },
      },
      {
        // key: a performance to the Head Library (two patches over the keyboard)
        key: 'performance', page: 'Split', icon: '◫', label: 'Split', size: SPLIT_SIZE, fetchOnOpen: false,
        get notLive() { return !unit.splitWrite; }, namesFrom: ['patch'],
        init: () => initSplit(),
        fetch: async (api) => kept(api) || openSplit(api, unit.split),
        params: splitParams,
        name: patchName, setName: setSplitName,
        toCommon: (d) => SPLIT.splitToCommon(d),
        fromCommon: (c, base) => SPLIT.splitFromCommon(c, base),
        nameField: { ...nameField(6, setSplitName), send: (d) => (unit.splitWrite ? msg.split(unit.split, d) : null) },
        cols: 3,
        target: {
          label: 'Changes', title: 'Where changes go',
          options: () => [[0, 'Not sent'], [1, `Written into split ${two(unit.split)}`]],
          value: () => (unit.splitWrite ? 1 : 0), set: switchMode('splitWrite'),
        },
        warning: () => (unit.splitWrite ? `Every change replaces split ${two(unit.split)} in the unit's memory.` : null),
        note: 'The unit takes a split only into its memory. Patch names show after Read names on the Patch page.',
        sendAll: {
          label: 'Write split', title: 'Write the whole split into the open split memory',
          build: (data) => msg.split(unit.split, data),
          question: (_d, ctx) => replace('performance', 'split', unit.split, ctx),
        },
        toSyx: (data) => msg.split(unit.split, data),
        fromSyx: (msgs) => { const m = msgs.find(isSplit); return m ? decodeSplit(m) : null; },
        slots: {
          label: 'Splits', banks: [[0, 'Splits 00-49']], count: SPLITS, slotLabel: (_b, i) => two(i),
          note: 'Edit reads a split and selects it on the unit (split mode).',
          writable: () => true, name: patchName, namesOnOpen: false,
          recall: (_b, i, ctx) => [msg.splitMode(), msg.program(i, ctx)],
          fetch: (api, _b, i) => openSplit(api, i),
          scanBank: scan(2, SPLITS, isSplit, decodeSplit),
          store: (_b, i, _ctx, data) => msg.split(i, data),
          write: (_b, i, data) => msg.split(i, data),
          storeQuestion: (_b, i, ctx) => replace('performance', 'split', i, ctx),
        },
      },
      {
        key: 'master', page: 'Master', icon: '⚙', label: 'Master settings', size: MASTER_SIZE, autoLoad: true, namesFrom: ['patch'],
        init: () => initMaster(),
        request: () => msg.request(3, 0), match: isMaster, decode: decodeMaster,
        params: masterParams,
        sections: [{ key: 'main', label: 'Settings' }, { key: 'in', label: 'Program map: received' }, { key: 'out', label: 'Program map: sent' }],
        groupInfo: {
          'Patch for each program received': { wide: true, note: 'Used while Program map is ON.' },
          'Program sent for each patch': { wide: true, note: 'Used while Program map is ON.' },
          [KEEP]: { note: 'Shown for completeness; sent back unchanged.' },
          [KEYS_RACK]: { note: 'The 6R\'s display has no page for these.' },
        },
        cols: 3,
        note: 'Each change sends all master settings; the unit uses them at once.',
        toSyx: (data) => msg.master(data),
        fromSyx: (msgs) => { const m = msgs.find(isMaster); return m ? decodeMaster(m) : null; },
      },
    ],
    requests: [
      { label: 'Master settings', bytes: () => msg.request(3, 0), timeout: 2000 },
      { label: 'Everything (100 patches, 50 splits, master)', bytes: () => msg.request(0, 0), timeout: 3000 },
    ],
    // one entry per bank, a request per sound (the next one goes out when the last is in)
    fullDump: [
      ...Array.from({ length: PATCHES }, (_, i) => ({ label: `Patch ${two(i)}`, entry: 'Patches 00-99', bytes: () => msg.request(1, i), accept: (m) => isPatch(m) && m[4] === i, expect: 1, timeout: 2000, seconds: 0.2 })),
      ...Array.from({ length: SPLITS }, (_, i) => ({ label: `Split ${two(i)}`, entry: 'Splits 00-49', bytes: () => msg.request(2, i), accept: (m) => isSplit(m) && m[4] === i, expect: 1, timeout: 2000, seconds: 0.1 })),
      { request: 'Master settings', accept: isMaster, expect: 1, timeout: 2000, seconds: 0.3 },
    ],
    libraryItems,
    sendQuestion,
    // a stored master table goes twice, as from the Master page (sendMaster)
    rewriteOnSend: (m) => (isMaster(m) ? [m, m] : null),
    templates: [
      { label: 'Patch mode', bytes: () => msg.patchMode() },
      { label: 'Split mode', bytes: () => msg.splitMode() },
      { label: 'Quick edit: VCF FREQ (21) = 64', bytes: () => [...msg.quickEdit(), ...msg.quick(21, 64)] },
    ],
    midiNotes: [
      'Program change 0-99 selects a patch, or 0-49 a split in split mode (PATCHES ON; PATCH MAP uses the map).',
      'Controller numbers of the pedals and levers are set on the Master page.',
      'The unit does not answer an identity request.',
    ],
  };
  return { def, unit, patchParams, splitParams, masterParams };
}

const made = makeMatrix6({ name: 'Matrix-6', id: 'oberheim-matrix6', rack: false });
export const _test = made;
export default made.def;
