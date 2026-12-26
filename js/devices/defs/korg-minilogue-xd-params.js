// Parameters of the Korg minilogue xd: 500 programs of 1024 bytes. Places, ranges, control changes and NRPNs are those of Korg's
// MIDI implementation; the texts of knobs that it shares with the prologue are the prologue's (docs/devices/korg-minilogue-xd.md).

import { list, range, plus, OFF_ON, WAVES, FEET, TRACK, PITCH, SCALES, egPercent, near, lfoSync, gateText, sequencer } from './korg-logue-params.js';
import { nearIn, pct1, VPM, CHORDS, SUBTYPES, DELAYS, REVERBS, MOD_FX, USER_DELAY, USER_REVERB, USER_MOD, NOISES, levelText, hertz, noiseFreq, noiseWidth, decimRate, vpmDepth, vpmRatio, delayTime, reverbTime, dryWet, unisonCents, knob, small, pick, when, progLabel } from './korg-prologue-params.js';
import { namedOptions, namedParam, unitsOf } from './korg-prologue-units.js';
import { programList } from '../generic/program-list.js';
import { readParam, writeParam } from '../../core/model/memmap.js';

export { progLabel };
export const PROGRAMS = 500, SIZE = 1024;
const SW = { control: 'switch' }, note = (v) => `${plus(v)} Note`, cent = (v) => `${plus(v)} Cent`, percent = (v) => `${plus(v)}%`;
const PCT = { format: pct1, parse: nearIn(0, 1023, (v) => (v * 100) / 1023) }, SHIFT = 'On the unit: SHIFT and the SHAPE knob.';

// ---------------------------------------------------------------- lists
export const ASSIGN = list('Gate Time', 'Portamento', 'V.M Depth', 'VCO1 Pitch', 'VCO1 Shape', 'VCO2 Pitch', 'VCO2 Shape', 'Cross Mod', 'Multi Shape', 'VCO1 Level', 'VCO2 Level', 'Multi Level', 'Cutoff', 'Resonance', 'A.EG Attack', 'A.EG Decay', 'A.EG Sustain', 'A.EG Release', 'EG Attack', 'EG Decay', 'EG Int', 'LFO Rate', 'LFO Int', 'Mod FX Speed', 'Mod FX Depth', 'Reverb Time', 'Reverb Depth', 'Delay Time', 'Delay Depth');
export const LATCH = 0, ARP = 1, CHORD = 2, UNISON = 3, POLY = 4;
const ARPS = ['MANUAL 1', 'MANUAL 2', 'RISE 1', 'RISE 2', 'FALL 1', 'FALL 2', 'RISE FALL 1', 'RISE FALL 2', 'POLY 1', 'POLY 2', 'RANDOM 1', 'RANDOM 2', 'RANDOM 3'], arp = (v) => ARPS[Math.max(0, Math.min(12, Math.trunc((v - 1) / 78)))];
/** What the VOICE MODE DEPTH knob sets in each mode. */
export const DEPTH = [['Type', arp], ['Type', arp], ['Chord', (v) => (v < 2 ? 'Mono' : CHORDS[(v * 14) >> 10])], ['Detune', (v) => `${unisonCents(v)} Ct`], ['Duo', (v) => (v < 256 ? 'Poly' : `Duo ${Math.trunc(((v - 256) * 1023) / 767)}`)]];
export const ENGINE = { noise: 0, vpm: 1, user: 2 }, PEAK = 2, DECIM = 3;
const user16 = range(16, (i) => [i, `User ${i + 1}`]);
const engine = (d) => d[38], noise = (d) => d[39], vpm = (d) => d[40], on = (e, more) => when((d) => engine(d) === e, more), subAt = { chorus: 90, ensemble: 91, phaser: 92, flanger: 93, usermod: 94 };

/** How an own oscillator's setting is shown when the names were not read: the program keeps two bits of it for each. */
const TYPE_AT = [[149, 0], [149, 2], [149, 4], [149, 6], [148, 0], [148, 2]];
const TYPED = [{ max: 101, format: (v) => `${v}%` }, { max: 200, format: (v) => `${plus(v - 100)}` }, { max: 100, format: (v) => String(v + 1) }, {}];
const userParam = (i) => (d, ctx) => { if (unitsOf(ctx)?.osc?.[d[41]]?.params) return namedParam(d[41], i, ctx); const [o, s] = TYPE_AT[i]; return TYPED[(d[o] >> s) & 3]; };

// ---------------------------------------------------------------- the panel
const PANEL = [
  pick('v1wave', 'Wave', 'VCO 1', 22, WAVES, 50), pick('v1oct', 'Octave', 'VCO 1', 23, FEET, 48), knob('v1pitch', 'Pitch', 'VCO 1', 24, 34, PITCH), knob('v1shape', 'Shape', 'VCO 1', 26, 36),
  pick('v2wave', 'Wave', 'VCO 2', 28, WAVES, 51), pick('v2oct', 'Octave', 'VCO 2', 29, FEET, 49), knob('v2pitch', 'Pitch', 'VCO 2', 30, 35, PITCH), knob('v2shape', 'Shape', 'VCO 2', 32, 37),
  knob('xmod', 'Cross Mod Depth', 'VCO 2', 36, 41), pick('sync', 'Sync', 'VCO 2', 34, OFF_ON, 80, SW), pick('ring', 'Ring', 'VCO 2', 35, OFF_ON, 81, SW),
  pick('engine', 'Type', 'Multi Engine', 38, list('Noise', 'VPM', 'User'), 53, { relayout: true }),
  pick('noise', 'Noise', 'Multi Engine', 39, NOISES, 103, { nrpn: 0x11, relayout: true, ...on(0) }), pick('vpm', 'VPM', 'Multi Engine', 40, VPM, 103, { nrpn: 0x12, relayout: true, ...on(1) }),
  pick('user', 'User Oscillator', 'Multi Engine', 41, user16, 103, { nrpn: 0x13, relayout: true, help: 'The slot of the oscillator. Read user units shows the names.', ...on(2, (_d, ctx) => namedOptions(user16, 'osc', 0, ctx)) }),
  knob('nshape', 'Shape', 'Multi Engine', 42, 54, { nrpn: 0x14, ...on(0, (d) => ({ label: ['Cutoff', 'Cutoff', 'Width', 'Rate'][noise(d)] ?? 'Shape', format: noise(d) === DECIM ? decimRate : (v) => hertz((noise(d) === PEAK ? noiseWidth : noiseFreq)(v)) })) }),
  knob('nshift', 'Key Track', 'Multi Engine', 48, 104, { nrpn: 0x17, ...PCT, help: SHIFT, ...when((d) => engine(d) === 0 && noise(d) === DECIM) }),
  knob('vshape', 'Mod Depth', 'Multi Engine', 44, 54, { nrpn: 0x15, ...on(1, (d) => ({ format: (v) => vpmDepth(vpm(d), v).toFixed(2) })) }),
  knob('vshift', 'Ratio Offset', 'Multi Engine', 50, 104, { nrpn: 0x18, help: SHIFT, ...on(1, (d) => ({ format: (v) => vpmRatio(vpm(d), v) })) }),
  knob('ushape', 'Shape', 'Multi Engine', 46, 54, { nrpn: 0x16, ...PCT, ...on(2) }), knob('ushift', 'Shift Shape', 'Multi Engine', 52, 104, { nrpn: 0x19, ...PCT, help: SHIFT, ...on(2) }),
  knob('v1level', 'VCO 1 Level', 'Mixer', 54, 39), knob('v2level', 'VCO 2 Level', 'Mixer', 56, 40), knob('mlevel', 'Multi Level', 'Mixer', 58, 33),
  knob('cutoff', 'Cutoff', 'Filter', 60, 43), knob('resonance', 'Resonance', 'Filter', 62, 44), pick('drive', 'Drive', 'Filter', 64, TRACK, 84), pick('keytrack', 'Keyboard Track', 'Filter', 65, TRACK, 83),
  ...['Attack', 'Decay', 'Sustain', 'Release'].map((l, i) => knob(`amp${l[0]}`, l, 'Amp EG', 66 + 2 * i, 16 + i)),
  knob('egA', 'Attack', 'EG', 74, 20), knob('egD', 'Decay', 'EG', 76, 21), knob('egint', 'EG Int', 'EG', 78, 22, { format: (v) => percent(egPercent(v)), parse: near(egPercent), help: 'How far the EG moves its target. The middle of the knob is 0.' }), pick('egtarget', 'Target', 'EG', 80, list('Cutoff', 'Pitch 2', 'Pitch'), 23, { help: 'Pitch 2: VCO 2 only. Pitch: all oscillators.' }),
  pick('lfowave', 'Wave', 'LFO', 81, WAVES, 57), pick('lfomode', 'Mode', 'LFO', 82, list('1-Shot', 'Normal', 'BPM'), 58, { relayout: true }), knob('lforate', 'Rate', 'LFO', 83, 24, { dynamic: (d) => (d[82] === 2 ? { format: lfoSync } : {}) }),
  knob('lfoint', 'Int', 'LFO', 85, 26, { format: (v) => plus(v - 512), parse: nearIn(0, 1023, (v) => v - 512), help: 'The middle of the knob is 0.' }), pick('lfotarget', 'Target', 'LFO', 87, list('Cutoff', 'Shape', 'Pitch'), 56),
  pick('mode', 'Voice Mode', 'Voice Mode', 21, list('Arp Latch', 'Arp', 'Chord', 'Unison', 'Poly'), undefined, { nrpn: 0x10, relayout: true }), knob('depth', 'Voice Mode Depth', 'Voice Mode', 19, 27, { dynamic: (d) => ({ label: (DEPTH[d[21]] ?? DEPTH[POLY])[0], format: (DEPTH[d[21]] ?? DEPTH[POLY])[1] }) }),
  small('porta', 'Portamento', 'Voice Mode', 17, 0, 127, { control: 'knob', cc: 5 }), pick('octave', 'Octave', 'Voice Mode', 16, range(5, (i) => [i, plus(i - 2)]), undefined, { help: 'The OCTAVE switch of the keyboard.' }),
];

// ---------------------------------------------------------------- effects
const wet = (key, group, offset, cc, isUser) => ({ key, label: 'Dry/Wet', group, offset, size: 2, littleEndian: true, min: 0, max: 1024, control: 'knob', cc, dynamic: (d) => ({ label: isUser(d) ? 'Shift Depth' : 'Dry/Wet', format: (v) => dryWet(isUser(d), v + 1) }), help: 'On the unit: SHIFT and the DEPTH knob.' });
const FX = [
  pick('modon', 'Mod Effect', 'Mod Effect', 88, OFF_ON, 92, SW), pick('modtype', 'Type', 'Mod Effect', 89, MOD_FX, 88, { relayout: true }),
  ...SUBTYPES.map(([key, type, , options]) => pick(key, 'Sub Type', 'Mod Effect', subAt[key], options, 96, when((d) => d[89] === type, type === USER_MOD ? (_d, ctx) => namedOptions(options, 'mod', 0, ctx) : undefined))),
  knob('modtime', 'Time', 'Mod Effect', 95, 28, PCT), knob('moddepth', 'Depth', 'Mod Effect', 97, 29, PCT),
  pick('delayon', 'Delay', 'Delay', 99, OFF_ON, 93, SW), pick('delay', 'Sub Type', 'Delay', 100, DELAYS, 89, { relayout: true, dynamic: (_d, ctx) => namedOptions(DELAYS, 'delay', USER_DELAY, ctx) }),
  knob('delaytime', 'Time', 'Delay', 101, 105, { dynamic: (d) => ({ format: (v) => delayTime(d[100], v) }) }), knob('delaydepth', 'Depth', 'Delay', 103, 106, PCT), wet('delaywet', 'Delay', 151, 107, (d) => d[100] >= USER_DELAY),
  pick('reverbon', 'Reverb', 'Reverb', 105, OFF_ON, 94, SW), pick('reverb', 'Sub Type', 'Reverb', 106, REVERBS, 90, { relayout: true, dynamic: (_d, ctx) => namedOptions(REVERBS, 'reverb', USER_REVERB, ctx) }),
  knob('reverbtime', 'Time', 'Reverb', 107, 108, { dynamic: (d) => ({ format: (v) => reverbTime(d[106], v) }) }), knob('reverbdepth', 'Depth', 'Reverb', 109, 109, PCT), wet('reverbwet', 'Reverb', 153, 110, (d) => d[106] >= USER_REVERB),
];

// ---------------------------------------------------------------- program edit
const BEND = range(13, (i) => [i, i ? `${i} Note` : 'Off']), reach = (key, label, group, offset, nrpn) => small(key, label, group, offset, -100, 100, { bias: 100, nrpn, wide: true, control: 'knob', format: percent }), assign = (key, label, group, offset, nrpn) => pick(key, label, group, offset, ASSIGN, undefined, { nrpn });
const EDIT = [
  pick('bendup', 'Bend Range (+)', 'Joystick', 111, BEND, undefined, { nrpn: 0x20 }), pick('benddown', 'Bend Range (-)', 'Joystick', 112, BEND, undefined, { nrpn: 0x21 }), assign('joyup', 'Assign (+)', 'Joystick', 113, 0x22), reach('joyuprange', 'Range (+)', 'Joystick', 114, 0x23), assign('joydown', 'Assign (-)', 'Joystick', 115, 0x24), reach('joydownrange', 'Range (-)', 'Joystick', 116, 0x25),
  pick('cvmode', 'CV IN Mode', 'CV IN', 117, list('Modulation', 'CV/Gate(+)', 'CV/Gate(-)'), undefined, { nrpn: 0x28 }), assign('cv1', 'CV IN 1 Assign', 'CV IN', 118, 0x29), reach('cv1range', 'CV IN 1 Range', 'CV IN', 119, 0x2a), assign('cv2', 'CV IN 2 Assign', 'CV IN', 120, 0x2b), reach('cv2range', 'CV IN 2 Range', 'CV IN', 121, 0x2c),
  pick('scale', 'Microtuning', 'Pitch', 122, SCALES, undefined, { nrpn: 0x30, control: 'list', wire: (v) => (v < 128 ? v : v - 16), unwire: (c) => (c < 112 ? c : c + 16) }), small('scalekey', 'Scale Key', 'Pitch', 123, -12, 12, { bias: 12, nrpn: 0x31, format: note }), small('tuning', 'Program Tuning', 'Pitch', 124, -50, 50, { bias: 50, nrpn: 0x32, format: cent }), small('transpose', 'Transpose', 'Pitch', 150, -12, 12, { bias: 13, nrpn: 0x50, format: note }),
  pick('lfokey', 'LFO Key Sync', 'Modulation', 125, OFF_ON, undefined, { ...SW, nrpn: 0x34 }), pick('lfovoice', 'LFO Voice Sync', 'Modulation', 126, OFF_ON, undefined, { ...SW, nrpn: 0x35 }), pick('lfoosc', 'LFO Target OSC', 'Modulation', 127, list('All', 'VCO1+2', 'VCO2', 'Multi'), undefined, { nrpn: 0x36 }),
  small('egvel', 'EG Velocity', 'Modulation', 128, 0, 127, { control: 'knob', nrpn: 0x38 }), small('ampvel', 'Amp Velocity', 'Modulation', 129, 0, 127, { control: 'knob', nrpn: 0x39 }), pick('legato', 'EG Legato', 'Modulation', 132, OFF_ON, undefined, { ...SW, nrpn: 0x3c }), pick('aftertouch', 'MIDI Aftertouch', 'Modulation', 155, ASSIGN),
  pick('moct', 'Multi Octave', 'Multi Engine Edit', 130, FEET, undefined, { nrpn: 0x3a }), pick('mroute', 'Multi Routing', 'Multi Engine Edit', 131, list('Pre VCF', 'Post VCF'), undefined, { nrpn: 0x3b }),
  ...['Feedback', 'Noise Depth', 'Shape Mod Int', 'Mod Attack', 'Mod Decay', 'Mod Key Track'].map((l, i) => small(`vp${i}`, l, 'Multi Engine Edit', 136 + i, -100, 100, { bias: 100, nrpn: 0x40 + i, wide: true, control: 'knob', format: percent, help: 'A setting of the VPM engine.', ...on(1) })),
  ...range(6, (i) => small(`up${i}`, `Param ${i + 1}`, 'Multi Engine Edit', 142 + i, 0, 200, { nrpn: 0x48 + i, wide: true, control: 'knob', help: 'What it does depends on the oscillator in the slot: Read user units shows its name.', ...on(2, userParam(i)) })),
  pick('portamode', 'Portamento Mode', 'Other', 133, list('Auto', 'On'), undefined, { nrpn: 0x3d, help: 'Auto: only between keys played legato.' }), pick('portabpm', 'Portamento BPM', 'Other', 134, OFF_ON, undefined, { ...SW, nrpn: 0x3e }), small('level', 'Program Level', 'Other', 135, 12, 132, { control: 'knob', nrpn: 0x3f, wire: (v) => v - 12, unwire: (c) => c + 12, format: levelText, parse: nearIn(12, 132, (v) => (v - 102) / 5) }),
  pick('arprate', 'Arp Rate', 'Arpeggiator', 1023, list('64th', '48th', '32th', '24th', '16th', '16.th', '12th', '8th', '8.th', '6th', '4th')), small('arpgate', 'Arp Gate Time', 'Arpeggiator', 1022, 0, 72, { control: 'knob', format: gateText, parse: nearIn(0, 72, (v) => (v * 100) / 72) }),
];
const KEYTRIG = pick('keytrig', 'Key Trig', 'Sequencer', 18, OFF_ON, undefined, { ...SW, generator: false, help: 'KEY TRIG/HOLD: a key starts the sequence and moves its pitch.' });

// ---------------------------------------------------------------- the sequence
/** Numbers of the motion lanes. Of a switch a lane keeps the place in its list. */
const IDS = { mode: 17, v1wave: 18, v1oct: 19, v1pitch: 20, v1shape: 21, v2wave: 22, v2oct: 23, v2pitch: 24, v2shape: 25, sync: 26, ring: 27, xmod: 28, engine: 29, noise: 30, vpm: 31, nshape: 33, vshape: 34, ushape: 35, nshift: 36, vshift: 37, ushift: 38, v1level: 39, v2level: 40, mlevel: 41, cutoff: 42, resonance: 43, keytrack: 45, ampA: 46, ampD: 47, ampS: 48, ampR: 49, egA: 50, egD: 51, egint: 52, egtarget: 53, lfowave: 54, lfomode: 55, lforate: 56, lfoint: 57, lfotarget: 58, modon: 59, modtime: 66, moddepth: 67, delayon: 68, delaytime: 70, delaydepth: 71, reverbon: 72, reverbtime: 74, reverbdepth: 75 };
const LANE = { nshape: 'Multi Shape Noise', vshape: 'Multi Shape VPM', ushape: 'Multi Shape User', nshift: 'Multi Shift Shape Noise', vshift: 'Multi Shift Shape VPM', ushift: 'Multi Shift Shape User', engine: 'Multi Engine Type', noise: 'Multi Noise Type', vpm: 'Multi VPM Type', modon: 'Mod Effect On/Off', delayon: 'Delay On/Off', reverbon: 'Reverb On/Off', xmod: 'Cross Mod Depth', sync: 'Sync', ring: 'Ring', mode: 'Voice Mode Type', egint: 'EG Int' };
const rows = [...PANEL.map((p) => ({ ...p, section: 'sound' })), ...FX.map((p) => ({ ...p, section: 'fx' })), ...EDIT.map((p) => ({ ...p, section: 'edit' })), { ...KEYTRIG, section: 'seq' }];
const byId = new Map(rows.filter((p) => IDS[p.key]).map((p) => [IDS[p.key], p]));
const laneName = (p) => LANE[p.key] ?? (p.group === 'Mixer' || p.group === 'Filter' ? p.label : `${p.group} ${p.label}`);
const MODEL = {
  motion: [[15, 'Portamento'], [16, 'Voice Mode Depth'], ...[...byId].map(([id, p]) => [id, laneName(p)]), [126, 'Pitch Bend'], [129, 'Gate Time']].sort((a, b) => a[0] - b[0]),
  motionText: { 126: (v) => plus(v - 512), 129: pct1 },
  seq: { at: 160, length: 6, resolution: 7, active: 2, on: 10, moves: 12, slots: 14, bits: 22, voices: 8, room: 8, steps: 30, size: 52, motion: 24, points: 5, lane: 7, fine: true, swing: 75 },
};
export const SEQ = sequencer(MODEL, byId), SEQ_AT = 160, SEQ_END = 1022;
export const PROGRAM = [...rows, ...SEQ.params], BY_KEY = new Map(PROGRAM.map((p) => [p.key, p]));
export const read = (d, k) => readParam(d, BY_KEY.get(k)), put = (d, k, v) => { const p = BY_KEY.get(k); if (!p) return; if (p.set) p.set(d, v); else writeParam(d, p, v); };

// ---------------------------------------------------------------- live messages
//   CC of a knob: CC 63 with the low three bits, then the CC with the upper seven. A list splits the 128 evenly.
//   NRPN (CC 98, CC 99 = 0): CC 63 with the low three bits when the value has more than seven, then CC 6.
export const LOW = 63, DATA = 6, NRPN_LSB = 98, NRPN_MSB = 99;
const place = (i, n) => Math.max(Math.round((127 * i) / (n - 1)), Math.ceil((128 * i) / n)), isWide = (p) => p.wide || p.max > 1000;
const raw = (p, v) => (p.wire ? p.wire(v) : v + (p.bias ?? 0)), unraw = (p, c) => (p.unwire ? p.unwire(c) : c - (p.bias ?? 0));
const BY_CC = new Map(), BY_NRPN = new Map();
for (const p of rows) { if (p.cc !== undefined) BY_CC.set(p.cc, [...(BY_CC.get(p.cc) ?? []), p]); if (p.nrpn !== undefined) BY_NRPN.set(p.nrpn, p); }
export const sharing = (cc) => BY_CC.get(cc) ?? [];
/** The setting a control change moves: some share a number, and the chosen type decides. */
export const byCC = (cc, d) => { const l = sharing(cc); return l.length < 2 ? l[0] ?? null : l.find((p) => !p.dynamic?.(d)?.hidden) ?? null; };
/** The control changes of a setting: [[number, value]], or null when only the whole program has it. */
export function messagesFor(p, v) {
  if (p.nrpn !== undefined) { const x = raw(p, v), wide = isWide(p); return [[NRPN_MSB, 0], [NRPN_LSB, p.nrpn], ...(wide ? [[LOW, x & 7]] : []), [DATA, wide ? x >> 3 : x]]; }
  if (p.cc === undefined || v > 1023) return null;
  if (p.options) return [[p.cc, place(Math.max(0, p.options.findIndex(([k]) => k === v)), p.options.length)]];
  return isWide(p) ? [[LOW, v & 7], [p.cc, v >> 3]] : [[p.cc, v]];
}
/** Follows a stream of control changes: next(cc, value, d) -> { p, v } when a setting moves. */
export function decoder() {
  let low = 0, number = -1;
  return (cc, value, d) => {
    if (cc === LOW) { low = value & 7; return null; }
    if (cc === NRPN_MSB) { number = value ? -1 : number; return null; }
    if (cc === NRPN_LSB) { number = value; return null; }
    const bits = low; low = 0;
    const p = cc === DATA ? BY_NRPN.get(number) : byCC(cc, d); if (!p) return null;
    const x = (value << 3) | bits;
    if (cc !== DATA && p.options) return { p, v: p.options[(value * p.options.length) >> 7][0] };
    const v = cc === DATA ? unraw(p, isWide(p) ? x : value) : isWide(p) ? x : value;
    return p.options ? (p.options.some(([k]) => k === v) ? { p, v } : null) : { p, v: Math.max(p.min, Math.min(p.max, v)) };
  };
}

// ---------------------------------------------------------------- names
const NAME_OK = /[ !#$%&'()*,\-./0-9:?A-Za-z]/;
export const nameAt = (d) => String.fromCharCode(...d.slice(4, 16)).replace(/\0.*$/s, '').trimEnd();
export function setName(d, name) { const t = [...String(name)].map((c) => (NAME_OK.test(c) ? c : ' ')).join('').slice(0, 12).trimEnd(); for (let i = 0; i < 12; i++) d[4 + i] = t.charCodeAt(i) || 0; return d; }
export const nameField = { length: 12, allow: (c) => NAME_OK.test(typeof c === 'number' ? String.fromCharCode(c) : c), get: nameAt, set: setName, help: 'Up to 12 letters, digits and signs of the unit.' };

/** A program of system 1.xx marks its sequence with SEQD: the unit makes SQ and sixteen active steps of it, and so does this. */
export function modern(d) { if (d?.[162] === 0x51 && d[163] === 0x44 && d[160] === 0x53 && d[161] === 0x45) { const x = Uint8Array.from(d); x.set([0x53, 0x51, 255, 255], 160); return x; } return d; }
export const isProgram = (d) => d.length === SIZE && [0x50, 0x52, 0x4f, 0x47].every((c, i) => d[i] === c) && [0x50, 0x52, 0x45, 0x44].every((c, i) => d[156 + i] === c);

/** A plain sound of our own: one saw through an open filter, effects off, sixteen empty steps. */
export function initProgram(name = 'Init Program') {
  const d = new Uint8Array(SIZE); d.set([0x50, 0x52, 0x4f, 0x47]); d.set([0x50, 0x52, 0x45, 0x44, 0x53, 0x51, 255, 255], 156); d.set([255, 255], 172);
  for (const [k, v] of Object.entries({ octave: 2, mode: POLY, v1wave: 2, v1oct: 1, v1pitch: 512, v2wave: 2, v2oct: 1, v2pitch: 512, nshape: 1023, v1level: 1023, cutoff: 1023, ampS: 1023, egD: 512, egint: 512, lfowave: 1, lfomode: 1, lforate: 512, lfoint: 512, lfotarget: 2, modtype: 1, modtime: 512, moddepth: 512, delaytime: 512, delaydepth: 512, delaywet: 512, reverbtime: 512, reverbdepth: 512, reverbwet: 512,
    bendup: 2, benddown: 2, joyup: 22, joyuprange: 100, joydown: 12, joydownrange: 0, cv1: 3, cv1range: 100, cv2: 12, cv2range: 100, scalekey: 0, tuning: 0, transpose: 0, lfovoice: 1, legato: 1, moct: 1, level: 102, aftertouch: 22, bpm: 1200, length: 16, swing: 0, gate: 54, arpgate: 54, arprate: 4 })) put(d, k, v);
  for (let i = 0; i < 6; i++) put(d, `vp${i}`, 0);
  return setName(d, name);
}

// ---------------------------------------------------------------- global settings
const EDGE = list('Rise', 'Fall'), UNIT = list('16th Note', '8th Note'), G = (key, label, group, offset, options, x = {}) => ({ key, label, group, offset, options, ...x });
export const GLOBAL_SIZE = 63, AT = { channel: 16 };
export const GLOBAL = [
  small('tune', 'Master Tune', 'Global 1', 4, -50, 50, { bias: 50, format: cent }), small('transpose', 'Transpose', 'Global 1', 5, -12, 12, { bias: 12, format: note }), G('metronome', 'Metronome', 'Global 1', 6, OFF_ON, SW), G('damper', 'Damper Polarity', 'Global 1', 7, list('- (KORG)', '+')),
  G('local', 'Local SW', 'Global 2', 8, OFF_ON, SW), G('velocity', 'Velocity Curve', 'Global 2', 9, [...range(8, (i) => [i, `Type ${i + 1}`]), [8, 'Const 127']]), G('knob', 'Knob Mode', 'Global 2', 10, list('Jump', 'Catch', 'Scale')), G('shift', 'Shift Function', 'Global 2', 62, list('Favorite', 'Active Step'), { help: 'What SHIFT and a step button do.' }),
  G('syncinunit', 'Sync In Unit', 'Sync', 11, UNIT), G('syncoutunit', 'Sync Out Unit', 'Sync', 12, UNIT), G('syncinpol', 'Sync In Polarity', 'Sync', 13, EDGE), G('syncoutpol', 'Sync Out Polarity', 'Sync', 14, EDGE),
  G('route', 'MIDI Route', 'MIDI', 15, list('USB+MIDI', 'USB')), G('channel', 'MIDI Ch', 'MIDI', 16, range(16, (i) => [i, String(i + 1)])), G('clock', 'Clock Source', 'MIDI', 17, list('Auto (USB)', 'Auto (MIDI)', 'Internal')), G('chain', 'Poly Chain', 'MIDI', 60, list('Off', 'Master', 'Slave')),
  ...[['rxtransport', 'En Rx Transport', 18], ['rxprog', 'MIDI Rx Prog Chg', 19], ['rxcc', 'MIDI Rx CC', 20], ['rxbend', 'MIDI Rx PitchBend', 21], ['txprog', 'MIDI Tx Prog Chg', 22], ['txcc', 'MIDI Tx CC', 23], ['txbend', 'MIDI Tx PitchBend', 24]].map(([k, l, o]) => G(k, l, 'MIDI switches', o, OFF_ON, SW)),
  G('disp', 'Parameter Disp', 'Display and power', 25, list('Normal', 'All')), small('brightness', 'Brightness', 'Display and power', 26, 1, 10, { bias: -1 }), G('off', 'Auto Power Off', 'Display and power', 27, list('Off', '4H', '20Min')), { ...G('scope', 'Oscilloscope', 'Display and power', 61, [[1, 'Disable'], [2, 'Enable']]), get: (d) => (d[61] === 1 ? 1 : 2), set: (d, v) => { d[61] = v; } },
  ...range(16, (i) => ({ key: `fav${i}`, label: `Step button ${i + 1}`, group: 'Favorites', offset: 28 + 2 * i, size: 2, littleEndian: true, min: 0, max: PROGRAMS - 1, control: 'list', ...programList({ object: 'program', count: PROGRAMS, label: progLabel, slot: (v) => [Math.floor(v / 100), v % 100] }) })),
];
export const GLOBAL_BY = new Map(GLOBAL.map((p) => [p.key, p]));
export const initGlobal = () => { const d = new Uint8Array(GLOBAL_SIZE); d.set([0x47, 0x4c, 0x4f, 0x42, 50, 12, 0, 0, 1, 3, 1, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0, 9, 1]); range(16).forEach((i) => { d[28 + 2 * i] = i; }); d[61] = 2; return d; };
