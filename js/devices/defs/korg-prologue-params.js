// Parameters of the Korg prologue: a program holds common settings and two timbres of the same shape, 126 bytes apart.
// Places, ranges and texts come from its system program 2.10 (docs/devices/korg-prologue.md).

import { list, range, plus, ct, noteName, OFF_ON, WAVES, FEET, TRACK, PITCH, SCALES, pitchEgCents, egPercent, near, lfoSync, setName } from './korg-logue-params.js';
import { namedOptions, namedParam } from './korg-prologue-units.js';
import { programList } from '../generic/program-list.js';
import { readParam, writeParam } from '../../core/model/memmap.js';

export const PROGRAMS = 500, SUB = 126, EMPTY = 500, SETS = 4;
export const progLabel = (n) => String(n + 1).padStart(3, '0');
const SW = { control: 'switch' };
const u16 = (d, o) => d[o] | (d[o + 1] << 8), num = (t) => Number.parseFloat(String(t).replace(',', '.'));
/** A typed number finds the nearest setting: f(v) is the number shown for v. */
export const nearIn = (lo, hi, f) => (t) => { const want = num(t); if (!Number.isFinite(want)) return null; let best = lo; for (let v = lo; v <= hi; v++) if (Math.abs(f(v) - want) < Math.abs(f(best) - want)) best = v; return best; };

// ---------------------------------------------------------------- what the display says
export const pct1 = (v) => `${((v * 100) / 1023).toFixed(1)}%`;
const TIMES = ['1/64', '1/48', '1/32', '1/24', '1/16', '1/12', '1/8', '1/6', '3/16', '1/4', '1/3', '3/8', '1/2', '3/4', '1'];
const DOUBLING = 11, BPM_DELAYS = new Set([6, 7, 8, 9, 10]);
export const USER_DELAY = 12, USER_REVERB = 10, USER_MOD = 5;
export function delayTime(type, v) {
  const x = v / 1023;
  if (type >= USER_DELAY) return pct1(v);
  if (BPM_DELAYS.has(type)) return TIMES[Math.round(x < 0.5 ? 16 * x : (2 * x - 1) * 6 + 8)];
  const s = x < 0.04 ? 4 * x : 0.16 + (x - 0.04) * 0.875, k = (type === DOUBLING ? 20 : 45) / 127;
  return `${Math.round(30 + k * k * s * 4970)}ms`;
}
const SPAN = [100, 100, 100, 80, 50, 50, 127, 127, 127, 127];
export const reverbTime = (type, v) => (type >= USER_REVERB ? pct1(v) : `${(0.1 + (((SPAN[type] / 127) ** 2 * v) / 1023) * 9.9).toFixed(2)}s`);
export function dryWet(user, v) {
  const x = (v - 1) / 1023; if (user) return pct1(Math.min(v - 1, 1023));
  if (x > 0.485 && x < 0.515) return 'Balanced';
  return x < 0.5 ? `Wet ${(x * 200).toFixed(1)}%` : `Dry ${Math.max(0, (1 - x) * 200).toFixed(1)}%`;
}
export const hertz = (f) => (f < 1000 ? `${f.toFixed(1)} Hz` : f < 10000 ? `${Math.round(f)} Hz` : `${(f / 1000).toFixed(1)} kHz`);
export const noiseFreq = (v) => 10 + 20990 * (v / 1023) ** 3, noiseWidth = (v) => 110 + 770 * (v / 1023) ** 3;
export const VPM = list('Sin1', 'Sin2', 'Sin3', 'Sin4', 'Saw1', 'Saw2', 'Squ1', 'Squ2', 'Fat1', 'Fat2', 'Air1', 'Air2', 'Decay1', 'Decay2', 'Creep', 'Throat');
/** For each VPM type the lowest and highest modulation depth, and the first and last of the ratios. */
export const VPM_RANGE = [[0, 15, 3, 17], [0, 15, 3, 17], [0.25, 15, 5, 17], [0.25, 6, 7, 17], [0, 15, 3, 17], [0.25, 15, 3, 17], [0, 7, 3, 17], [0.25, 15, 4, 17], [2, 13, 0, 17], [0.25, 5, 2, 17], [0, 2, 0, 17], [0.25, 7, 3, 17], [0, 7, 3, 17], [0, 0.75, 11, 17], [4, 15, 2, 17], [1, 15, 3, 15]];
const RATIOS = ['1:4', '1:2', '3:4', ...range(15, (i) => `${i + 1}:1`)];
export const vpmDepth = (type, v) => { const [lo, hi] = VPM_RANGE[type] ?? VPM_RANGE[0]; return lo + ((hi - lo) * v) / 1023; };
export const vpmRatio = (type, v) => { const [, , a, b] = VPM_RANGE[type] ?? VPM_RANGE[0]; return RATIOS[a + Math.round(((b - a) * v) / 1023)]; };
export const CHORDS = ['5th', 'sus2', 'm', 'Maj', 'sus4', 'm7', '7', '7sus4', 'Maj7', 'aug', 'dim', 'm7b5', 'mMaj7', 'Maj7b5'];
export const POLY = 0, MONO = 1, UNISON = 2, CHORD = 3;
export const depthText = (mode, v) => [v < 256 ? 'Poly' : `Duo ${Math.trunc(((v - 256) * 4) / 3) + 1}`, `Sub ${v}`, `Detune ${unisonCents(v)} Ct`, CHORDS[(v * 14) >> 10]][mode] ?? String(v);
export const unisonCents = (v) => (Math.trunc((v * 256) / 1023) * 0x3200) >> 16;

// ---------------------------------------------------------------- lists
const TARGETS = ['Off', 'Volume', 'Balance', 'Portamento', 'V.Spread', 'V.M Depth', 'VCO1 Pitch', 'VCO1 Shape', 'VCO2 Pitch', 'VCO2 Shape', 'Cross Mod', 'Pitch EG Int', 'Multi Shape', 'VCO1 Level', 'VCO2 Level', 'Multi Level', 'Cutoff', 'Resonance', 'Cutoff EG Int',
  'A.EG Attack', 'A.EG Decay', 'A.EG Sustain', 'A.EG Release', 'EG Attack', 'EG Decay', 'EG Sustain', 'EG Release', 'LFO Rate', 'LFO Int', 'Mod FX Speed', 'Mod FX Depth', 'DL/RV Time', 'DL/RV Depth', 'Gate Time'].map((l, i) => [i, l]);
const WHEEL = TARGETS.slice(2), PEDAL = TARGETS.slice(0, 33);
export const MOD_FX = [[1, 'Chorus'], [2, 'Ensemble'], [3, 'Phaser'], [4, 'Flanger'], [5, 'User']];
const user = (n, from = 0) => range(n, (i) => [from + i, `User ${i + 1}`]);
export const NOISE = 0, NOISES = list('High', 'Low', 'Peak', 'Decim'), PEAK = 2, DECIM = 3, ENGINE = { noise: 0, vpm: 1, user: 2 };
export const SUBTYPES = [
  ['chorus', 1, 46, list('Stereo', 'Light', 'Deep', 'Triphase', 'Harmonic', 'Mono', 'Feedback', 'Vibrato')], ['ensemble', 2, 48, list('Stereo', 'Light', 'Mono')], ['phaser', 3, 49, list('Stereo', 'Fast', 'Orange', 'Small', 'Small Reso', 'Black', 'Formant', 'Twinkle')],
  ['flanger', 4, 47, list('Stereo', 'Light', 'Mono', 'High Sweep', 'Mid Sweep', 'Pan Sweep', 'Mono Sweep', 'Triphase')], ['usermod', USER_MOD, 50, user(16)],
];
export const DELAYS = [...list('Stereo', 'Mono', 'Ping Pong', 'Hipass', 'Tape', 'One Tap', 'Stereo BPM', 'Mono BPM', 'Ping BPM', 'Hipass BPM', 'Tape BPM', 'Doubling'), ...user(8, USER_DELAY)];
export const REVERBS = [...list('Hall', 'Smooth', 'Arena', 'Plate', 'Room', 'Early Ref', 'Space', 'Riser', 'Submarine', 'Horror'), ...user(8, USER_REVERB)];
const WHO = list('Main+Sub', 'Main', 'Sub'), NOTE = (v) => `${plus(v)} Note`, CENT = (v) => `${plus(v)} Cent`;
export const levelText = (v) => { const x = (v - 102) / 5; return `${x > 0 ? '+' : ''}${x.toFixed(1)} dB`; };
const USER_HELP = 'What it does depends on the oscillator in the slot: Read user units shows its name.';

// ---------------------------------------------------------------- makers
export const knob = (key, label, group, offset, cc, x = {}) => ({ key, label, group, offset, size: 2, littleEndian: true, min: 0, max: 1023, control: 'knob', cc, ...x });
export const small = (key, label, group, offset, min, max, x = {}) => ({ key, label, group, offset, min, max, ...x });
export const pick = (key, label, group, offset, options, cc, x = {}) => ({ key, label, group, offset, options, cc, ...x });
export const when = (test, more) => ({ dynamic: (d, ctx) => { const x = more?.(d, ctx) ?? {}; return { ...x, hidden: !test(d) || !!x.hidden }; } });

// ---------------------------------------------------------------- common
const modType = (d) => d[41], isDelay = (d) => d[62] !== 2, fxUser = (d) => (isDelay(d) ? d[68] >= USER_DELAY : d[67] >= USER_REVERB);
const LIKE = 76, COUNT = 30, big = (d, o) => u16(d, o) * 65536 + u16(d, o + 2);
const COMMON = [
  pick('subon', 'Sub Timbre', 'Timbres', 17, OFF_ON, undefined, { ...SW, relayout: true, help: 'Off: only the main timbre sounds.' }), pick('edit', 'Edit Timbre', 'Timbres', 18, list('Sub', 'Main+Sub', 'Main'), 85, { help: 'Which timbre the panel of the unit edits.', ...when((d) => d[17] === 1) }),
  pick('type', 'Timbre Type', 'Timbres', 19, list('Layer', 'XFade', 'Split'), 86), small('balance', 'Main/Sub Balance', 'Timbres', 20, 0, 127, { control: 'knob', cc: 8 }), pick('position', 'Main/Sub Position', 'Timbres', 22, list('Sub <--> Main', 'Main <--> Sub'), undefined, { help: 'XFade and Split: which timbre plays the low keys.' }),
  small('split', 'Split Point', 'Timbres', 23, 0, 127, { format: noteName, control: 'list' }),
  pick('category', 'Category', 'Program', 29, list('Poly Synth', 'Bass', 'Lead', 'Pad/Strings', 'Key/Bell', 'Chord', 'Arp', 'Combination', 'SFX')), pick('octave', 'Octave', 'Program', 16, range(5, (i) => [i, plus(i - 2)]), undefined, { help: 'The OCTAVE switch of the keyboard.' }),
  small('level', 'Program Level', 'Program', 40, 12, 132, { control: 'knob', format: levelText, parse: nearIn(12, 132, (v) => (v - 102) / 5) }), small('ampvel', 'Amp Velocity', 'Program', 37, 0, 127, { control: 'knob' }), pick('portamode', 'Portamento Mode', 'Program', 38, list('Auto', 'On'), undefined, { help: 'Auto: only between keys played legato.' }),
  { key: 'like', label: 'Like', group: 'Program', offset: LIKE, options: OFF_ON, ...SW, get: (d) => +(big(d, LIKE) > 0), set: (d, v) => { if (!v) d.fill(0, LIKE, LIKE + 4); else if (!big(d, LIKE)) d[LIKE + 2] = 1; }, help: 'Puts the program in the unit\'s Liked list. The unit keeps its place in that list here too.' },
  { key: 'played', label: 'Times Played', group: 'Program', offset: COUNT, min: 0, max: 0xffffffff, readOnly: true, generator: false, get: (d) => big(d, COUNT), set: () => {}, help: 'The unit counts this for its Frequent list.' },
  pick('scale', 'Microtuning', 'Pitch', 51, SCALES, undefined, { control: 'list' }), small('scalekey', 'Scale Key', 'Pitch', 52, -12, 12, { bias: 13, format: NOTE }), small('tuning', 'Program Tuning', 'Pitch', 53, -50, 50, { bias: 51, format: CENT }), small('transpose', 'Transpose', 'Pitch', 54, -12, 12, { bias: 13, format: NOTE }),
];
const ARP = [
  pick('arpon', 'Arpeggiator', 'Arpeggiator', 73, OFF_ON, undefined, SW), pick('arptype', 'Type', 'Arpeggiator', 75, list('Manual', 'Rise', 'Fall', 'Rise Fall', 'Random', 'Poly Random')), pick('arprange', 'Range', 'Arpeggiator', 74, range(4, (i) => [i, `${i + 1} octave${i ? 's' : ''}`])),
  { key: 'bpm', label: 'Tempo', group: 'Arpeggiator', offset: 24, size: 2, littleEndian: true, min: 300, max: 6000, control: 'knob', format: (v) => (v / 10).toFixed(1), parse: nearIn(300, 6000, (v) => v / 10) },
  pick('arprate', 'Arp. Rate', 'Arpeggiator', 56, ['64th', '48th', '32th', '24th', '16th', '12th', '16.th', '8th', '6th', '8.th', '4th'].map((l, i) => [i + 1, l])), small('arpgate', 'Arp. Gate Time', 'Arpeggiator', 55, 1, 73, { control: 'knob', format: (v) => `${Math.trunc(((v - 1) * 100) / 72)}%`, parse: nearIn(1, 73, (v) => ((v - 1) * 100) / 72) }), pick('arptarget', 'Plays', 'Arpeggiator', 26, WHO, undefined, { help: 'The timbres the arpeggiator plays.' }),
];
const FX = [
  pick('modon', 'Mod Effect', 'Mod Effect', 71, OFF_ON, 92, SW), pick('modtype', 'Type', 'Mod Effect', 41, MOD_FX, 88, { relayout: true }),
  ...SUBTYPES.map(([key, type, offset, options]) => pick(key, 'Sub Type', 'Mod Effect', offset, options, 96, when((d) => modType(d) === type, type === USER_MOD ? (_d, ctx) => namedOptions(options, 'mod', 0, ctx) : undefined))),
  knob('modspeed', 'Speed', 'Mod Effect', 42, 28, { format: pct1, parse: nearIn(0, 1023, (v) => (v * 100) / 1023) }), knob('moddepth', 'Depth', 'Mod Effect', 44, 29, { format: pct1, parse: nearIn(0, 1023, (v) => (v * 100) / 1023) }), pick('modroute', 'Works on', 'Mod Effect', 69, WHO),
  pick('dlrvon', 'Delay/Reverb', 'Delay/Reverb', 72, OFF_ON, 94, SW), pick('dlrv', 'Effect', 'Delay/Reverb', 62, [[1, 'Delay'], [2, 'Reverb']], 89, { relayout: true }),
  pick('delay', 'Sub Type', 'Delay/Reverb', 68, DELAYS, 97, when(isDelay, (_d, ctx) => namedOptions(DELAYS, 'delay', USER_DELAY, ctx))), pick('reverb', 'Sub Type', 'Delay/Reverb', 67, REVERBS, 97, when((d) => !isDelay(d), (_d, ctx) => namedOptions(REVERBS, 'reverb', USER_REVERB, ctx))),
  knob('dlrvtime', 'Time', 'Delay/Reverb', 63, 30, { dynamic: (d) => ({ format: (v) => (isDelay(d) ? delayTime(d[68], v) : reverbTime(d[67], v)) }) }), knob('dlrvdepth', 'Depth', 'Delay/Reverb', 65, 31, { format: pct1, parse: nearIn(0, 1023, (v) => (v * 100) / 1023) }),
  { key: 'drywet', label: 'Dry/Wet', group: 'Delay/Reverb', offset: 57, size: 2, littleEndian: true, min: 1, max: 1025, control: 'knob', cc: 111, start: 1, dynamic: (d) => ({ label: fxUser(d) ? 'Shift Depth' : 'Dry/Wet', format: (v) => dryWet(fxUser(d), v) }), help: 'On the unit: SHIFT and the DEPTH knob.' }, pick('dlrvroute', 'Works on', 'Delay/Reverb', 70, WHO),
];

// ---------------------------------------------------------------- a timbre
function timbre(t) {
  const at = t * SUB, G = (o) => at + o, engine = (d) => d[at + 109], noise = (d) => d[at + 111], vpm = (d) => d[at + 112];
  const M = 'Multi Engine', on = (e, more) => when((d) => engine(d) === e, more), LFO = (d) => d[at + 151] === 0;
  const rows = [
    pick('v1wave', 'Wave', 'VCO 1', 90, WAVES, 50), pick('v1oct', 'Octave', 'VCO 1', 91, FEET, 48), knob('v1pitch', 'Pitch', 'VCO 1', 92, 34, PITCH), knob('v1shape', 'Shape', 'VCO 1', 94, 36),
    pick('v2wave', 'Wave', 'VCO 2', 99, WAVES, 51), pick('v2oct', 'Octave', 'VCO 2', 100, FEET, 49), knob('v2pitch', 'Pitch', 'VCO 2', 101, 35, PITCH), knob('v2shape', 'Shape', 'VCO 2', 103, 37),
    knob('pegint', 'Pitch EG Int', 'VCO 2', 97, 42, { format: (v) => ct(pitchEgCents(v)), parse: near(pitchEgCents), help: 'How far the EG moves the pitch. The middle of the knob is 0.' }), pick('pegtarget', 'Pitch EG Target', 'VCO 2', 96, list('VCO2', 'VCO1+2', 'All'), 81), pick('ring', 'Ring/Sync', 'VCO 2', 105, list('Ring', 'Off', 'Sync'), 80), knob('xmod', 'Cross Mod Depth', 'VCO 2', 106, 41),
    pick('engine', 'Type', M, 109, list('Noise', 'VPM', 'User'), 53, { relayout: true }), pick('noise', 'Noise', M, 111, NOISES, 103, { relayout: true, ...on(0) }), pick('vpm', 'VPM', M, 112, VPM, 103, { relayout: true, ...on(1) }), pick('user', 'User Oscillator', M, 113, user(16), 103, { relayout: true, help: 'The slot of the oscillator. Read user units shows the names.', ...on(2, (_d, ctx) => namedOptions(user(16), 'osc', 0, ctx)) }),
    pick('moct', 'Octave', M, 110, FEET, 52),
    knob('nshape', 'Shape', M, 114, 54, on(0, (d) => ({ label: ['Cutoff', 'Cutoff', 'Width', 'Rate'][noise(d)] ?? 'Shape', format: noise(d) === DECIM ? (v) => decimRate(v) : (v) => hertz((noise(d) === PEAK ? noiseWidth : noiseFreq)(v)) }))),
    knob('nshift', 'Key Track', M, 116, 104, { format: pct1, help: 'On the unit: SHIFT and the SHAPE knob.', ...when((d) => engine(d) === 0 && noise(d) === DECIM) }),
    knob('vshape', 'Mod Depth', M, 187, 54, on(1, (d) => ({ format: (v) => vpmDepth(vpm(d), v).toFixed(2) }))), knob('vshift', 'Ratio Offset', M, 189, 104, { help: 'On the unit: SHIFT and the SHAPE knob.', ...on(1, (d) => ({ format: (v) => vpmRatio(vpm(d), v) })) }),
    knob('ushape', 'Shape', M, 191, 54, { format: pct1, ...on(2) }), knob('ushift', 'Shift Shape', M, 193, 104, { format: pct1, help: 'On the unit: SHIFT and the SHAPE knob.', ...on(2) }),
    ...[['Feedback', 161], ['Noise Depth', 163], ['Shape Mod Int', 165], ['Mod Attack', 167], ['Mod Decay', 168], ['Mod Key Track', 171]].map(([l, o], i) => small(`vp${i}`, l, M, o, -100, 100, { bias: 100, control: 'knob', format: (v) => `${plus(v)}%`, ...on(1) })),
    ...range(6, (i) => small(`up${i}`, `Param ${i + 1}`, M, 173 + 2 * i, 0, 200, { control: 'knob', help: USER_HELP, ...on(2, (d, ctx) => namedParam(d[at + 113], i, ctx)) })),
    pick('mroute', 'Multi Routing', M, 108, list('Pre VCF', 'Post VCF')),
    knob('v1level', 'VCO 1 Level', 'Mixer', 118, 39), knob('v2level', 'VCO 2 Level', 'Mixer', 120, 40), knob('mlevel', 'Multi Level', 'Mixer', 122, 33),
    knob('cutoff', 'Cutoff', 'Filter', 124, 43), knob('resonance', 'Resonance', 'Filter', 126, 44), knob('egint', 'EG Int', 'Filter', 128, 45, { format: (v) => `${plus(egPercent(v))}%`, parse: near(egPercent), help: 'How far the EG moves the cutoff. The middle of the knob is 0.' }), pick('drive', 'Drive', 'Filter', 130, TRACK, 84), pick('lowcut', 'Low Cut', 'Filter', 131, OFF_ON, 82, SW), pick('keytrack', 'Keyboard Track', 'Filter', 132, TRACK, 83),
    ...[['amp', 'Amp EG', 134, 16], ['eg', 'EG', 142, 20]].flatMap(([k, g, o, cc]) => ['Attack', 'Decay', 'Sustain', 'Release'].map((l, i) => knob(`${k}${l[0]}`, l, g, o + 2 * i, cc + i))),
    pick('lfowave', 'Wave', 'LFO', 150, WAVES, 57), pick('lfomode', 'Mode', 'LFO', 151, list('BPM', 'Slow', 'Fast'), 58, { relayout: true }), knob('lforate', 'Rate', 'LFO', 152, 24, { dynamic: (d) => (LFO(d) ? { format: lfoSync } : {}) }), knob('lfoint', 'Int', 'LFO', 154, 26, { format: (v) => plus(v - 512), parse: nearIn(0, 1023, (v) => v - 512), help: 'The middle of the knob is 0.' }), pick('lfotarget', 'Target', 'LFO', 156, list('Cutoff', 'Shape', 'Pitch'), 56),
    pick('mode', 'Voice Mode', 'Voice Mode', 86, list('Poly', 'Mono', 'Unison', 'Chord'), undefined, { relayout: true }), knob('depth', 'Voice Mode Depth', 'Voice Mode', 84, 27, { dynamic: (d) => ({ format: (v) => depthText(d[at + 86], v) }), help: 'Poly: a second voice from the middle up. Mono: sub oscillators. Unison: detune. Chord: the chord.' }), small('porta', 'Portamento', 'Voice Mode', 80, 0, 127, { control: 'knob', cc: 5 }), small('spread', 'Voice Spread', 'Voice Mode', 82, 0, 127, { control: 'knob', cc: 14 }),
    pick('wheel', 'M.Wheel Assign', 'Pedal & Wheel', 157, WHEEL), small('wheelrange', 'M.Wheel Range', 'Pedal & Wheel', 195, -100, 100, { bias: 100, format: (v) => `${plus(v)}%` }), pick('pedal', 'E.Pedal Assign', 'Pedal & Wheel', 158, PEDAL), pick('bendup', 'Bend Range+', 'Pedal & Wheel', 159, range(13, (i) => [i, i ? `${i} Note` : 'Off'])), pick('benddown', 'Bend Range-', 'Pedal & Wheel', 160, range(13, (i) => [i, i ? `${i} Note` : 'Off'])), pick('aftertouch', 'MIDI Aftertouch', 'Pedal & Wheel', 200, WHEEL),
    pick('lfoosc', 'LFO Target OSC', 'Modulation', 198, list('All', 'VCO1+2', 'VCO2', 'Multi')), pick('lfokey', 'LFO Key Sync', 'Modulation', 196, OFF_ON, undefined, SW), pick('lfovoice', 'LFO Voice Sync', 'Modulation', 197, OFF_ON, undefined, SW), small('egvel', 'EG Velocity', 'Modulation', 133, 0, 127, { control: 'knob' }), pick('legato', 'EG Legato', 'Modulation', 199, OFF_ON, undefined, SW),
  ];
  return rows.map((p) => ({ ...p, key: `${t ? 's' : 'm'}_${p.key}`, offset: G(p.offset), section: t ? 'sub' : 'main', timbre: t }));
}
export const decimRate = (v) => { const f = Math.round(decimHertz(v)); return f < 10000 ? `${f} Hz` : `${(Math.round(f / 100) / 10).toFixed(1)} kHz`; };
export const decimHertz = (v) => { const x = v / 1023; return 240 + 47760 * x * x; };

export const TIMBRES = [timbre(0), timbre(1)];
const section = (key, l) => l.map((p) => ({ ...p, section: key }));
export const PROGRAM = [...TIMBRES[0], ...TIMBRES[1], ...section('common', COMMON), ...section('fx', FX), ...section('arp', ARP)];
export const BY_KEY = new Map(PROGRAM.map((p) => [p.key, p]));
export const put = (d, k, v) => { const p = BY_KEY.get(k); if (p) writeParam(d, p, v); };

/** The CC value of a setting and back: a list splits the 128 evenly, a knob has 128 places. `start`: the knob's first value. */
const place = (i, n) => Math.max(Math.round((127 * i) / (n - 1)), Math.ceil((128 * i) / n));
export const toCC = (p, v) => (p.options ? place(Math.max(0, p.options.findIndex(([k]) => k === v)), p.options.length) : p.max <= 127 ? v : Math.min(127, (v - (p.start ?? 0)) >> 3));
export const fromCC = (p, c) => (p.options ? p.options[(c * p.options.length) >> 7][0] : p.max <= 127 ? c : ((c << 3) | (c >> 4)) + (p.start ?? 0));
const CCS = [0, 1].map((sub) => { const m = new Map(); for (const p of PROGRAM) if (p.cc !== undefined && !!p.timbre === !!sub && (sub ? p.timbre === 1 : true)) m.set(p.cc, [...(m.get(p.cc) ?? []), p]); return m; });
/** The setting a control change moves: some share a number, and the chosen type decides. sub: it came on the Sub CC channel. */
export const byCC = (sub, cc, d) => { const l = sharing(sub, cc); return l.length < 2 ? l[0] ?? null : l.find((p) => !p.dynamic?.(d)?.hidden) ?? null; };
export const sharing = (sub, cc) => CCS[+!!sub].get(cc) ?? [];

/** A plain sound of our own: one saw through an open filter, sub timbre and effects off. */
export function initProgram(name = 'Init Program') {
  const d = new Uint8Array(336); d.set([0x50, 0x52, 0x4f, 0x47]); d.set([0x50, 0x52, 0x45, 0x44], 332);
  for (const [k, v] of Object.entries({ octave: 2, edit: 2, balance: 64, position: 1, split: 60, bpm: 1200, level: 102, portamode: 0, scalekey: 0, tuning: 0, transpose: 0, arpgate: 55, arprate: 5, arptype: 1, modtype: 1, modspeed: 512, moddepth: 512, dlrv: 1, dlrvtime: 512, dlrvdepth: 512, drywet: 513 })) put(d, k, v);
  const plain = { v1wave: 2, v1oct: 1, v1pitch: 512, v2wave: 2, v2oct: 1, v2pitch: 512, pegint: 512, pegtarget: 2, ring: 1, moct: 1, nshape: 1023, v1level: 1023, cutoff: 1023, egint: 512, ampS: 1023, egD: 512, egR: 512, lfowave: 1, lfomode: 1, lforate: 512, lfoint: 512, lfotarget: 2, wheel: 28, wheelrange: 20, bendup: 2, benddown: 2, aftertouch: 28, lfokey: 0, lfovoice: 1, legato: 1 };
  for (const t of ['m', 's']) { for (const [k, v] of Object.entries(plain)) put(d, `${t}_${k}`, v); for (let i = 0; i < 6; i++) { put(d, `${t}_vp${i}`, 0); put(d, `${t}_up${i}`, 0); } }
  return setName(d, name);
}

// ---------------------------------------------------------------- global settings
const EDGE = list('Rise', 'Fall'), UNIT = list('16th Note', '8th Note'), CH = range(16, (i) => [i, String(i + 1)]);
/** The Sub CC channel is never the global one: choosing a taken channel swaps the two. */
const channel = (mine, other) => ({ get: (d) => d[mine], set: (d, v) => { if (d[other] === v) d[other] = d[mine]; d[mine] = v; } });
export const AT = { channel: 16, sub: 17 };
export const GLOBAL = [
  small('tune', 'Master Tune', 'Global 1', 4, -50, 50, { bias: 50, format: CENT }), small('transpose', 'Transpose', 'Global 1', 5, -12, 12, { bias: 12, format: NOTE }), pick('damper', 'D.Pedal Polarity', 'Global 2', 6, list('- (KORG)', '+')),
  pick('local', 'Local SW', 'Global 3', 8, OFF_ON, undefined, SW), pick('velocity', 'Velocity Curve', 'Global 3', 9, [...range(8, (i) => [i, `Type ${i + 1}`]), [8, 'Const 127']]), pick('knob', 'Knob Mode', 'Global 3', 10, list('Jump', 'Catch', 'Scale')),
  pick('syncinunit', 'Sync In Unit', 'Global 4', 11, UNIT), pick('syncoutunit', 'Sync Out Unit', 'Global 4', 12, UNIT), pick('syncinpol', 'Sync In Polarity', 'Global 4', 13, EDGE), pick('syncoutpol', 'Sync Out Polarity', 'Global 4', 14, EDGE),
  pick('route', 'MIDI Route', 'Global 5', 15, list('USB+MIDI', 'USB')), pick('channel', 'MIDI Global Ch', 'Global 5', 16, CH, undefined, { relayout: true, ...channel(16, 17) }), pick('sub', 'MIDI Sub CC Ch', 'Global 5', 17, CH, undefined, { control: 'list', relayout: true, ...channel(17, 16), help: 'The controls of the sub timbre travel on this channel.' }), pick('clock', 'Clock Source', 'Global 5', 22, list('Auto (USB)', 'Auto (MIDI)', 'Internal')),
  ...[['rxprog', 'MIDI Rx Prog Chg', 26], ['rxcc', 'MIDI Rx CC', 19], ['rxbend', 'MIDI Rx PitchBend', 18], ['txprog', 'MIDI Tx Prog Chg', 27], ['txcc', 'MIDI Tx CC', 21], ['txbend', 'MIDI Tx PitchBend', 20]].map(([k, l, o]) => pick(k, l, 'Global 6', o, OFF_ON, undefined, SW)),
  pick('disp', 'Parameter Disp', 'Global 7', 23, [[1, 'Normal'], [2, 'All']]), pick('scope', 'Oscilloscope', 'Global 7', 7, [[1, 'Disable'], [2, 'Enable']]), small('brightness', 'Brightness', 'Global 8', 24, 1, 10, { bias: -1 }), pick('off', 'Auto Power Off', 'Global 8', 25, OFF_ON, undefined, SW),
];
export const GLOBAL_BY = new Map(GLOBAL.map((p) => [p.key, p]));
export const initGlobal = () => { const d = new Uint8Array(32); d.set([0x47, 0x4c, 0x4f, 0x42, 50, 12, 0, 2, 1, 3, 1, 1, 1, 0, 0, 0, 0, 1, 1, 1, 1, 1, 0, 1, 9, 1, 1, 1, 0x47, 0x4c, 0x4f, 0x45]); return d; };

// ---------------------------------------------------------------- live sets
const names = range(SETS, (s) => 'ABCD'[s]);
export const LIVESETS = names.flatMap((s, n) => range(8, (i) => {
  const at = 32 * n + 4 + 2 * i, l = programList({ object: 'program', values: [EMPTY, ...range(PROGRAMS)], label: (v) => (v === EMPTY ? 'Empty' : progLabel(v)), slot: (v) => (v === EMPTY ? null : [Math.floor(v / 100), v % 100]) });
  return { key: `${s}${i + 1}`, label: `Program button ${i + 1}`, group: `Live set ${s}`, offset: at, size: 2, littleEndian: true, min: 0, max: EMPTY, control: 'list', ...l, get: (d) => Math.min(EMPTY, u16(d, at)), set: (d, v) => { d[at] = v & 255; d[at + 1] = v >> 8; } };
}));
export const initLiveSets = () => { const d = new Uint8Array(32 * SETS); names.forEach((s, n) => { d.set([0x4c, 0x53, s.charCodeAt(0), 0x48], 32 * n); d.set([0x4c, 0x53, s.charCodeAt(0), 0x46], 32 * n + 28); for (let i = 0; i < 8; i++) d.set([EMPTY & 255, EMPTY >> 8], 32 * n + 4 + 2 * i); }); return d; };
export const read = (d, k) => readParam(d, BY_KEY.get(k));
