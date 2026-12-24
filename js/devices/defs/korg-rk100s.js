// Korg RK-100S (2014): a keytar with the microKORG XL's sound engine (korg-microkorg-xl.js) and two ribbon controllers;
// 200 programs. Built from its OS 1.02 (RK100S_v102.vsb), which runs whole in an emulator of the board and answers these
// messages (tools/korg/rk100s/, docs/devices/korg-rk100s.md); not checked on a unit.
//
// Its parameter table is the XL's but for the places below, its effect types, OSC1 rules, sync switches and LFO phases
// are the XL's, and the same change makes both OSes write the same commands to their sound processors
// (tools/korg/rk100s/dspcmp.mjs). So the XL's value texts hold here too. The OS has hardly any value texts of its own.
// Names that only this unit has (ribbons, scale types, waves, controller map) are those of Korg's MIDI implementation
// 1.00 and parameter guide, checked where the OS could show them.
//
// What differs from the XL:
// - SysEx F0 42 3g 00 01 22 ff; program numbers 0-199 in two bytes; no Memory Protect; an incomplete dump is
//   answered 24.
// - 352 bytes a program: octave in byte 8, category in byte 351, ribbon settings in 346-350, no knob assigns; the
//   effects have a long ribbon assign and polarity; 85 PCM/DWGS waves; patch source 12 is the long ribbon.
// - 164 bytes of global: long ribbon channel and velocity, another controller map, power settings, 40 favorites.

import {
  xlDevice, xlMessages, xlRelative, convertPcm, programToCommon, programFromCommon, GENERATOR as XL_GENERATOR,
  PROGRAM as XL_PROGRAM, GLOBAL as XL_GLOBAL, pcmOptions, nameOf, setName, VMODE, pack, unpack, _test as XL_TEST,
} from './korg-microkorg-xl.js';
import { programList } from '../generic/program-list.js';
import { emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';

export { nameOf, setName, VMODE, pack, unpack };
export const MODEL_ID = [0x00, 0x01, 0x22];
export const PROGRAM_SIZE = 352;
export const GLOBAL_SIZE = 164;
export const PROGRAMS = 200;
const ID = 'korg-rk100s', XL = 'korg-microkorg-xl', XL_SIZE = 346;
const TIMBRES = [16, 112], FX = [286, 310];

export const progLabel = (n) => String(n + 1).padStart(3, '0');
const BANK = 50; // the list's own division: the unit counts 001-200
export const progOf = (g, i) => g * BANK + i;
export const programChange = (ctx, n) => {
  const c = (ctx?.deviceId ?? 0) & 15;
  return [[0xb0 | c, 0x00, 0x00], [0xb0 | c, 0x20, n >> 7], [0xc0 | c, n & 0x7f]];
};

const bytes = (hex) => Uint8Array.from(hex.match(/../g), (x) => parseInt(x, 16));
// the INIT program of the OS (0C069553). It is the XL's: it holds 0 where this unit has the octave and the ribbon settings,
// out of range there (octave -8, range -64). initProgram() starts them at octave 0, key C and two octaves.
export const OS_INIT = bytes(
  '494e495450524f470001434300104880090a0c00000a4080ff0540404c4200ff00000000000040407f0000ff00207f004040407f0040404064000100'
  +   '404000ff00407f0040ff00407f0040ff00407f0040ff020500050246000d030040040040030740040740040b40040c4018400e40090a0c00000a4080'
  +   'ff0540404c4200ff00000000000040407f0000ff00207f004040407f0040404064000100404000ff00407f0040ff00407f0040ff00407f0040ff0205'
  +   '00050246000d030040040040030740040740040b40040c4018400e4030640000007f0040017f7f7f017f7f7f017f7f7f017f7f7f017f7f7f017f7f7f'
  +   '017f7f7f017f7f7f43004014401e000000000000000000000000000000000000000000000000000000000000000000ff000200000000000000000000'
  +   '0000000000000000000000ff00020000000000000000000000000000000000000000780000ff20075040ffff0000000000000000');
export const initProgram = () => { const d = Uint8Array.from(OS_INIT); d[8] |= 8; d[347] = 16 << 1; d[349] = 66; d[350] = 66; return d; };
// the OS's own global settings (0C0696B3)
const FACTORY_GLOBAL = bytes(
  '0000a40300841204013900000000000000000000000000000000000010640000050308090f11121314151718191a1b4a474f1c1d1e444552070a5355'
  +   '565758494b4648595a664c6768696a6b706c6d6e730c740dffffffffffffffffffffffff000000010019324b647d96af0019324b647d96af0019324b'
  +   '647d96af0019324b647d96af0019324b647d96af000000000000000000000000000000000000000000000000');
export const initGlobal = () => Uint8Array.from(FACTORY_GLOBAL);

// ------------------------------------------------------------------ lists
export const PCM_NAMES = ['M1 Piano', 'ToyPiano', 'REP Wave', 'WEP Wave', 'Digi EP 1', 'Digi EP 2', 'M1 Clav', 'ClavWave', 'M1 Org 1',
  'M1 Org 2', 'DW Org1', 'DW Org2', 'VOX Org1', 'VOX Org2', 'VOX Org3', 'VOX Org4', 'ReedKey1', 'ReedKey2', 'KeyFlute', 'Strings',
  'OctBrass', 'Bell 1', 'Bell 2', 'Bell 3', 'Bell 4', 'M1 Bell', 'VPMBell1', 'VPMBell2', 'Ens Bell', 'Karimba', 'EP Pad', 'VoxPad1',
  'VoxPad2', 'GhostPad', 'MagicOrg', 'Zingle 1', 'Zingle 2', 'Twinkler', 'Xylo Pad', 'MetalHit', 'Pop', 'PickBass', 'Vox Bass',
  'A.BsNoiz', 'DJ Horn', ...[1, 2, 3, 4, 5, 6, 7].map((n) => `SynSine${n}`), 'Chip Tri', 'ChipPls1', 'ChipPls2', 'Chip Squ',
  ...[1, 2, 3, 4, 5, 6, 7].map((n) => `SynWave${n}`), ...[1, 2, 3, 4].map((n) => `SynWire${n}`), '5th Saw', '5th Squ',
  ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `Digi ${n}`), 'SynVox1', 'SynVox2', 'Endless', 'Noise 1', 'Noise 2', 'Noise 3', 'Noise 4'];
xlRelative(ID, 'RK-100S', PCM_NAMES);

// Long ribbon scales. Each name was compared with the notes of the OS's own table (0C06D8BC, 12 bytes a scale): Korg's
// document prints 20-22 as Spanish, Gypsy, Arabic, but the notes there are Arabic, Spanish, Gypsy.
export const RIBBON_SCALES = ['Scale Off', 'Chromatic', 'Ionian', 'Dorian', 'Phrygian', 'Lydian', 'Mixolydian', 'Aeolian', 'Locrian',
  'Harmonic minor', 'Melodic minor', 'Major Blues', 'minor Blues', 'Diminished', 'Combination Diminished', 'Major Pentatonic',
  'minor Pentatonic', 'Raga Bhairav', 'Raga Gamanasrama', 'Raga Todi', 'Arabic', 'Spanish', 'Gypsy', 'Egyptian', 'Hawaiian',
  'Bali Island Pelog', 'Japanese', 'Ryukyu', 'Chinese', 'Bass Line', 'Wholetone', 'minor 3rd Interval', '3rd Interval', '4th Interval',
  '5th Interval', 'Octave'];
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const SOURCES = ['Filter EG', 'Amp EG', 'Assignable EG', 'LFO1', 'LFO2', 'Velocity', 'Short Ribbon (Pitch)', 'Short Ribbon (Mod)',
  'KBD Track', 'MIDI1', 'MIDI2', 'MIDI3', 'Long Ribbon (Filter)'];
const DESTS = ['Pitch', 'OSC2 Tune', 'OSC1 Control 1', 'OSC1 Level', 'OSC2 Level', 'Noise Level', 'Filter1 Balance', 'Filter1 Cutoff',
  'Filter1 Resonance', 'Filter2 Cutoff', 'Drive/WS Depth', 'Amp Level', 'Panpot', 'LFO1 Frequency', 'LFO2 Frequency', 'Portamento',
  'OSC1 Control 2', 'Filter1 EG Int', 'Filter1 KBD Track', 'Filter2 Resonance', 'Filter2 EG Int', 'Filter2 KBD Track',
  ...['Filter EG', 'Amp EG', 'Assignable EG'].flatMap((e) => ['Attack', 'Decay', 'Sustain', 'Release'].map((s) => `${e} ${s}`)),
  'Patch 1 Int', 'Patch 2 Int', 'Patch 3 Int', 'Patch 4 Int', 'Patch 5 Int', 'Long Ribbon (Filter) Int'];
const list = (names, from = 0) => names.map((n, i) => [from + i, n]);

// ------------------------------------------------------------------ program
const GROUPS = { EG1: 'Filter EG', EG2: 'Amp EG', EG3: 'Assignable EG', 'Patch 6': 'Long Ribbon (Filter)' };
const HELP = {
  26: 'MULTI only: the MIDI channel of timbre 2 (GLOBAL = the global channel). Timbre 1 always plays on the global channel.',
  27: 'Split mode: the lowest key of timbre 2.',
  28: 'The sound category (byte 351). The names are those of the unit\'s program list; Korg\'s document gives only the numbers.',
  289: 'HOLD (127) freezes the voice: the unit writes the levels of that moment into Formant Hold.',
  230: 'In the OS parameter table without a name; Korg\'s document calls it not used.',
  218: 'Which controller drives this sixth patch. Korg\'s document calls the byte reserved, but the OS uses it like the source of the other patches.',
  219: 'What this sixth patch changes. Korg\'s document calls the byte reserved, but the OS uses it like the destination of the other patches.',
  220: 'LONG RIBBON (FILTER) INTENSITY of the parameter guide: how far the long ribbon moves the filter.',
};
const ownText = (h) => h.replace(/ \(Owner's Manual p\. 36\)/g, '').replace(/OS 1\.04/g, 'the OS').replace(/the MIDI implementation/g, 'Korg\'s document');
const egText = (s) => s.replace('EG1 Int', 'Filter EG Int');
function fxParam(p) {
  const slot = Number(p.key[2]) - 1, b = FX[slot], what = p.key.slice(4);
  if (what === 'type') {
    return [{
      ...p, help: 'A new type loads its parameter defaults and switches the long ribbon assign off, as on the unit.',
      set: (d, v) => { if (p.get(d) === v) return; p.set(d, v); d[b + 2] |= 0x1f; d[b + 3] &= 0xe0; }, // the same type again: the OS changes nothing
    }];
  }
  if (what === 'knob1') {
    return [{
      // whole: with a 41 the OS also puts the parameter that was assigned back to the value it had when it was assigned
      ...p, key: `fx${slot + 1}_ribbon`, label: 'Long Ribbon Assign', max: 31, whole: true,
      help: 'The effect parameter the long ribbon moves while its FILTER button is on. A change sends the whole program.',
      dynamic: (d, ctx) => {
        const opts = p.dynamic(d, ctx).options, now = d[b + 2] & 31, t = XL_TEST.fxType(d, slot).params.length;
        return { options: [[31, 'Off'], ...opts.slice(0, t), ...(now < 31 && now >= t ? [[now, `Param ${now + 1} (none)`]] : [])] };
      },
    }];
  }
  if (what === 'knob2') {
    return [{
      ...p, key: `fx${slot + 1}_polarity`, label: 'Long Ribbon Polarity', bits: 1, min: 0, max: 1, dynamic: undefined, options: [[0, 'Forward'], [1, 'Reverse']],
      help: 'The direction the long ribbon moves the assigned parameter in.',
    }];
  }
  // a sync switch moves the long ribbon assign from its off to its on parameter; the polarity bit stays
  return [{ ...p, set: (d, v) => { if (p.get(d) === v) return; const keep = d[b + 3]; p.set(d, v); d[b + 3] = keep; } }];
}
function ownParam(p) {
  if (p.key.startsWith('fx')) return fxParam(p);
  if (p.rec >= 31 && p.rec <= 33) return [];
  const q = { ...p, label: egText(p.label), group: GROUPS[p.group] || p.group };
  if (q.help) q.help = ownText(q.help);
  if (HELP[p.rec]) q.help = HELP[p.rec];
  if (p.rec === 230) q.label = 'Byte 208 bit 6';
  if (p.group === 'Bands') q.label = `${p.label} ${((p.rec - 238) >> 1) + 1}`;
  if (p.rec === 28) Object.assign(q, { offset: 351 });
  if (p.rec === 29) Object.assign(q, { offset: 8, shift: 0, bits: 4, get: (d) => Math.max(-3, Math.min(3, (d[8] & 15) - 8)) });
  if (p.rec === 58) Object.assign(q, { max: PCM_NAMES.length - 1, options: pcmOptions(PCM_NAMES), help: 'Wave Select of OSC1 wave PCM/DWGS. The names are those of the parameter guide: the unit keeps its own in its wave memory.' });
  if (p.rec >= 198 && p.rec <= 220 && (p.rec - 198) % 4 === 0) Object.assign(q, { max: 12, options: list(SOURCES) });
  if (p.rec >= 198 && p.rec <= 220 && (p.rec - 198) % 4 === 1) q.options = list(DESTS);
  if (p.rec === 270) q.options = list(SOURCES.slice(0, 12));
  return [q];
}
const octaves = (v) => (v === 0 ? '0' : `${Math.abs(v)} octave${Math.abs(v) > 1 ? 's' : ''}${v < 0 ? ' (reverse)' : ''}`);
const range8 = Array.from({ length: 17 }, (_, i) => [i - 8, octaves(i - 8)]);
const clamped = (off, bias, lo, hi) => (d) => Math.max(lo, Math.min(hi, d[off] - bias));
const RIBBON = [
  { rec: 435, sub: 5, offset: 347, shift: 7, bits: 1, max: 1, label: 'Scale', group: 'Long Ribbon', options: [[0, 'Off'], [1, 'On']], help: 'Plays a scale on the long ribbon. Off: the ribbon makes no notes.' },
  { rec: 433, sub: 3, offset: 348, shift: 6, bits: 2, max: 2, label: 'Timbre', group: 'Long Ribbon', options: [[0, 'Timbre 1'], [1, 'Timbre 2'], [2, 'Timbre 1+2']] },
  { rec: 430, sub: 0, offset: 348, shift: 0, bits: 6, max: 35, label: 'Scale Type', group: 'Long Ribbon', options: list(RIBBON_SCALES) },
  { rec: 436, sub: 6, offset: 347, shift: 1, bits: 5, bias: 16, min: -12, max: 12, label: 'Scale Key', group: 'Long Ribbon',
    options: Array.from({ length: 25 }, (_, i) => [i - 12, `${NOTES[i % 12]}${i < 12 ? ' (octave down)' : i === 24 ? ' (octave up)' : ''}`]), get: (d) => Math.max(-12, Math.min(12, ((d[347] >> 1) & 31) - 16)) },
  { rec: 431, sub: 1, offset: 349, bias: 64, min: -8, max: 8, label: 'Scale Range', group: 'Long Ribbon', options: range8, get: clamped(349, 64, -8, 8) },
  { rec: 432, sub: 2, offset: 350, bias: 64, min: -8, max: 8, label: 'Pitch Range', group: 'Long Ribbon', options: range8, get: clamped(350, 64, -8, 8), help: 'How far the long ribbon bends the pitch while its PITCH button is on.' },
  { rec: 434, sub: 4, offset: 347, shift: 0, bits: 1, max: 1, label: 'Setting', group: 'Short Ribbon', options: [[0, 'Pitch'], [1, 'Modulation']] },
  { rec: 437, sub: 7, offset: 346, shift: 0, bits: 7, max: 127, label: 'Modulation Assign', group: 'Short Ribbon', options: Array.from({ length: 128 }, (_, i) => [i, `CC#${String(i).padStart(2, '0')}`]), help: 'The control change the short ribbon sends as Modulation.' },
  { rec: 438, sub: 8, offset: 346, shift: 7, bits: 1, max: 1, label: 'Modulation Lock', group: 'Short Ribbon', options: [[0, 'Lock Off'], [1, 'Lock On']], help: 'Lock On: the modulation stays when the finger leaves the ribbon.' },
].map((p) => ({ key: `p${p.rec}`, id: 0x70, min: 0, section: 'ribbon', ...p }));
// The XL's display texts for this editor: without its quotation marks ("OFF"), the degree sign of its font as °
const plain = (t) => (typeof t === 'string' ? t.replace(/^"(.*)"$/, '$1').replace(/\x1e/g, '°') : t);
const plainText = (q) => ({ ...q, ...(q.options ? { options: q.options.map(([v, t]) => [v, plain(t)]) } : {}), ...(q.format ? { format: (...a) => plain(q.format(...a)) } : {}) });
/** Effect parameter k (0-19) is out of use: no effect, or it belongs to the other position of BPM SYNC / LFO SYNC. */
function fxIdle(d, s, k) {
  const { t, params } = XL_TEST.fxType(d, s), name = params[k]?.[0], on = (sw) => { const i = params.findIndex((q) => q[0] === sw); return i < 0 ? null : !!d[FX[s] + 4 + i]; };
  if (!t) return true;
  if (name === 'LFO FREQ') return on('LFO SYNC') === true;
  if (name === 'SYNC.NOTE') return on('LFO SYNC') === false;
  const same = params.map((q, i) => (q[0] === name ? i : -1)).filter((i) => i >= 0); // a time in ms, then as a note
  return name !== undefined && same.length === 2 && on('BPM SYNC') !== null && (same[1] === k) !== on('BPM SYNC');
}
function shown(p) {
  const q = plainText(p), m = p.section === 'fx' && !p.key.endsWith('_type') && /^fx(\d)_(?:p(\d+))?/.exec(p.key);
  if (!q.dynamic && !m) return q;
  return { ...q, dynamic: (d, ctx) => (m && fxIdle(d, m[1] - 1, m[2] ? m[2] - 1 : -1) ? { hidden: true } : plainText(p.dynamic?.(d, ctx) || {})) };
}
export const PROGRAM = [...XL_PROGRAM.flatMap(ownParam).map(shown), ...RIBBON];

// ------------------------------------------------------------------ global (signed values, as the OS stores them)
const xg = (i) => XL_GLOBAL.find((p) => p.key === `g${i}`);
const g = (p) => ({ section: 'global', min: 0, ...p });
const bit = (key, offset, shift, label, group, options, help) => g({ key, offset, shift, bits: 1, max: 1, label, group, options, ...(help ? { help } : {}) });
const filterOptions = [[0, 'Disable'], [1, 'Enable']];
// the OS records of the controller map name no parameter: places by what each control change moved in the emulated unit
export const CC_MAP = ['Portamento', 'Unison', 'OSC1 Wave', 'OSC1 Mod', 'OSC1 Control 1', 'OSC1 Control 2', 'OSC2 Wave', 'OSC2 Mod', 'OSC2 Semitone',
  'OSC2 Tune', 'OSC1 Level', 'OSC2 Level', 'Noise Level', 'Filter Routing', 'Filter1 Type Balance', 'Filter1 Cutoff', 'Filter1 Resonance',
  'Filter1 EG Int', 'Filter1 KBD Track', 'Filter2 Type', 'Filter2 Cutoff', 'Filter2 Resonance', 'Filter2 EG Int', 'Filter2 KBD Track',
  'Amp Level', 'Panpot', 'Drive/WS Depth', 'Filter EG Attack', 'Filter EG Decay', 'Filter EG Sustain', 'Filter EG Release',
  'Amp EG Attack', 'Amp EG Decay', 'Amp EG Sustain', 'Amp EG Release', 'LFO1 Wave', 'LFO1 Frequency', 'LFO2 Wave', 'LFO2 Frequency',
  'Patch 1 Int', 'Patch 2 Int', 'Patch 3 Int', 'Patch 4 Int', 'Patch 5 Int', 'Long Ribbon (Filter)', 'Long Ribbon (Filter) Int',
  'EQ High Gain', 'EQ Low Gain', 'FX1 Dry/Wet', 'FX1 Long Ribbon (Filter)', 'FX2 Dry/Wet', 'FX2 Long Ribbon (Filter)', 'Vocoder Threshold',
  'Vocoder HPF Level', 'Vocoder HPF Gate', 'Vocoder Direct Level', 'Vocoder Timbre 1 Level', 'Vocoder Timbre 2 Level', 'Vocoder Level',
  'Vocoder Formant Shift', 'Vocoder FC Offset', 'Vocoder Resonance', 'Vocoder FC Mod Int', 'Vocoder E.F. Sens'];
const slotOf = (v) => (v < PROGRAMS ? [Math.floor(v / BANK), v % BANK] : null);
export const GLOBAL = [
  { ...xg(0), label: 'Master Tune' },
  { ...xg(1), label: 'Transpose', format: (v) => (v > 0 ? `+${v}` : String(v)) },
  { ...xg(6), options: [...Array.from({ length: 8 }, (_, i) => [i, String(i + 1)]), [8, 'Const 127']], format: undefined },
  { ...xg(3), options: [[0, 'Post KBD'], [1, 'Pre TG']], help: 'Where velocity curve and transpose act: after the keyboard, or before the sound engine.' },
  bit('gPower', 2, 4, 'Power Saving', 'Power', [[0, 'Off'], [1, 'On']]),
  bit('gBattery', 98, 0, 'Battery Type', 'Power', [[0, 'Alkaline'], [1, 'Ni-MH']]),
  { ...bit('gApo', 99, 0, 'Auto Power Off', 'Power', [[0, 'Disable'], [1, '4 hours']], 'Set it on the unit: it keeps its own setting when a global dump arrives.'), readOnly: true },
  { ...xg(8), help: 'The global MIDI channel, also the channel of the SysEx messages. Set it on the unit: it keeps its own channel when a global dump arrives.' },
  { ...xg(10), options: [[0, 'Auto'], [1, 'Internal'], [2, 'Ext USB'], [3, 'Ext MIDI']] },
  { ...xg(11), options: [[0, 'Off'], [1, 'On']], label: 'Local Control' },
  ...[12, 13, 14].map((i, k) => ({ ...xg(i), label: `MIDI${k + 1} Source`, help: `The controller of MIDI${k + 1} in the virtual patches.` })),
  { ...xg(15), label: 'Program Change', group: 'MIDI Filter', options: filterOptions },
  { ...xg(16), label: 'Control Change', group: 'MIDI Filter', options: filterOptions },
  { ...xg(17), label: 'Pitch Bend', group: 'MIDI Filter', options: filterOptions },
  { ...xg(18), label: 'SysEx', group: 'MIDI Filter', options: filterOptions, help: 'With this bit off the RK-100S answers nothing. It is on in the settings its OS starts with, no panel setting for it is known, and it keeps its own setting when a global dump arrives.' },
  g({ key: 'gRibCh', offset: 28, max: 16, label: 'MIDI Channel', group: 'Long Ribbon', options: [[16, 'Global'], ...Array.from({ length: 16 }, (_, i) => [i, String(i + 1)])], help: 'With a channel other than Global the ribbon plays an external device (or timbre 2 in MULTI), not the unit\'s own sound.' }),
  g({ key: 'gRibVel', offset: 29, max: 127, label: 'Velocity', group: 'Long Ribbon', format: (v) => (v ? String(v) : 'Off'), help: 'The velocity of the notes played on the long ribbon. Off: no sound.' }),
  ...Array.from({ length: 12 }, (_, k) => ({ ...xg(84 + k), label: NOTES[k] })),
  ...CC_MAP.map((label, k) => ({ ...xg(19), key: `gCc${k}`, offset: 32 + k, label, ...(k === 44 ? { help: 'The long ribbon itself while its FILTER button is on.' } : {}) })),
  ...Array.from({ length: 40 }, (_, k) => g({
    key: `gFav${k}`, offset: 100 + k, max: PROGRAMS - 1, label: 'ABCDEFGH'[k & 7], group: `Favorites Bank ${(k >> 3) + 1}`, section: 'fav',
    ...programList({ object: 'program', count: PROGRAMS, label: progLabel, slot: slotOf }),
  })),
];
/** The global the unit keeps from a global dump: everything sent but the MIDI channel byte,
 *  byte 5 bits 4-5, the SysEx bit and byte 99. Byte 2 bit 7 (the XL's Memory Protect; reserved here) it clears. */
export function unitGlobal(sent, unit) {
  const out = Uint8Array.from(sent.slice(0, GLOBAL_SIZE));
  out[2] &= 0x7f;
  for (const [i, m] of [[4, 0xff], [5, 0x30], [9, 0x20], [99, 0xff]]) out[i] = (out[i] & ~m) | (unit[i] & m);
  return out;
}
export function globalToSend(d, channel = d[4] & 15) {
  d[2] &= 0x7f;
  d[4] = (d[4] & 0xf0) | (channel & 15);
  d[9] |= 0x20;
  return d;
}

// ------------------------------------------------------------------ translator
// The shared model goes through the program's XL form: `extra` carries it for the microKORG XL and XL+, and the whole
// 352 bytes (`rk`) for another RK-100S.
const OWN_TIMBRE = [0, 1, 2]; // the XL's knob assigns: no records here
/** An RK-100S program as the microKORG XL holds it; what it cannot hold goes into `lost`. */
export function toXl(d, lost = []) {
  const x = Uint8Array.from(d.slice(0, XL_SIZE));
  x[15] = ((d[8] & 15) << 4) | (d[351] & 15); x[8] = d[8] & 0xf0;
  TIMBRES.forEach((t, k) => {
    for (const o of OWN_TIMBRE) x[t + o] = 0;
    for (let n = 0; n < 6; n++) {
      const s = t + 74 + 3 * n;
      if (x[s] !== 12) continue;
      if (x[s + 2] !== 64) lost.push(`timbre ${k + 1} patch ${n + 1}: the long ribbon as its source`);
      x[s] = 0; x[s + 2] = 64;
    }
  });
  FX.forEach((b, k) => {
    const knobs = XL_TEST.fxType(d, k).knobs, a = d[b + 2] & 31;
    x[b + 2] = a < 20 ? a : knobs[0]; x[b + 3] = knobs[1];
    if (a < 20 && d[b + 3] & 1) lost.push(`effect ${k + 1}: the reversed ribbon`);
  });
  lost.push('ribbon settings');
  return x;
}
/** The XL form back into an RK-100S program; what the XL has no place for comes from `base`. */
export function fromXl(x, base = initProgram()) {
  const d = Uint8Array.from(base);
  d.set(x.slice(0, XL_SIZE));
  d[8] = (x[8] & 0xf0) | (x[15] >> 4); d[15] = base[15]; d[351] = (base[351] & 0xf0) | (x[15] & 15);
  for (const t of TIMBRES) for (const o of OWN_TIMBRE) d[t + o] = base[t + o];
  for (const b of FX) { d[b + 2] = 0x1f; d[b + 3] = 0; }
  return d;
}
export function toCommon(d) {
  const lost = [], c = programToCommon(toXl(d, lost), ID);
  c.extra = { ...c.extra, lost, rk: toBase64(d) };
  return c;
}
export function fromCommon(c, base) {
  const own = c?.extra?.rk && fromBase64(c.extra.rk);
  if (own?.length >= PROGRAM_SIZE) return { data: own.slice(0, PROGRAM_SIZE), report: { ...emptyReport(), mapped: ['the whole program (RK-100S)'] } };
  const at = base ? Uint8Array.from(base) : initProgram(), from = toXl(at);
  const { data, report } = programFromCommon(c, from, ID);
  const d = fromXl(data, at);
  if (c?.extra?.family !== XL) { // only the shared parameters changed: keep the patches and effect assigns of the base
    for (const t of TIMBRES) d.set(at.slice(t + 74, t + 92), t + 74);
    for (const b of FX) { d[b + 2] = at[b + 2]; d[b + 3] = at[b + 3]; }
  }
  return { data: d, report };
}

// ------------------------------------------------------------------ the device
const OLD_GROUP = Object.fromEntries(Object.entries(GROUPS).map(([a, b]) => [b, a]));
const GENERATOR = {
  ...XL_GENERATOR,
  parts: XL_GENERATOR.parts.map((q) => ({ ...q, label: q.label.replace(/ EGs$/, ' Envelopes'), test: (p) => q.test({ ...p, group: OLD_GROUP[p.group] || p.group }) })),
};
const RK = xlDevice({
  channelMap: false, // Timbre 1 has no channel of its own
  name: 'RK-100S', deviceId: ID, id: MODEL_ID,
  family: [0x22, 0x01], member: [0x01, 0x00], version: [0x02, 0x01, 0x01, 0x00], // as OS 1.02 answers
  program: PROGRAM, global: GLOBAL, size: PROGRAM_SIZE, globalSize: GLOBAL_SIZE, count: PROGRAMS, label: progLabel,
  init: initProgram, initGlobal, keepGlobal: unitGlobal, toSend: globalToSend, protect: false, tooShort: 0x24, modes: false,
  groupInfo: { 'Formant Hold': { note: 'The unit fills these when E.F. Sens goes to HOLD. Fetch the program to read them.' } },
  translate: { to: toCommon, from: fromCommon }, generator: GENERATOR,
  sections: [
    { key: 'common', label: 'Common' }, { key: 't1', label: 'Timbre 1' }, { key: 't2', label: 'Timbre 2' },
    { key: 'voc', label: 'Vocoder' }, { key: 'fx', label: 'Effects' }, { key: 'arp', label: 'Arpeggio' }, { key: 'ribbon', label: 'Ribbons' },
  ],
  slots: {
    banks: [0, 1, 2, 3].map((b) => [b, `${progLabel(b * BANK)}-${progLabel(b * BANK + BANK - 1)}`]), count: BANK, no: progOf, recall: programChange,
    note: (_g, ctx) => `Play sends a program change on the global channel (${(ctx.deviceId & 15) + 1}).`,
  },
  globalSections: [{ key: 'global', label: 'Global' }, { key: 'cc', label: 'CC Map' }, { key: 'fav', label: 'Favorites' }],
  globalNamesFrom: 'program',
  globalNote: 'Changes stay in the editor until Send. The unit answers only while its SysEx filter is on, as it is in the OS\'s own settings; no panel setting for it is known.',
  coverage: 'Edits the RK-100S programs (both timbres, vocoder, both master effects, arpeggio, both ribbons) and the global settings with the CC map, user scale and favorites. Read from and sent to the unit (each change sends one parameter), Store into the 200 programs. Built from its OS 1.02 and checked against it in an emulator of the board; not checked on a unit.',
});
export const msg = xlMessages(MODEL_ID).msg;
export default RK.def;

export const _test = { isOwn: RK.isOwn, fn: RK.fn, progNo: RK.progNo, dumpData: RK.dumpData, paramMessages: RK.paramMessages, writeValue: XL_TEST.writeValue, convertPcm };
