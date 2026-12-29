// Behringer UB-Xa: every setting is an NRPN of 14 bits (CC 99, CC 98, then CC 6 and CC 38), on the channel of the upper part. The unit
// answers no request for a setting, and the layout of its SysEx dumps is not published. Built from the manual (p. 11-31): fromDocs.
// See docs/devices/behringer-ub-xa.md.

import { liveTable, messages, names, chan, ONOFF } from './cc-live.js';
import { ubxaTranslator } from './behringer-ub-xa-translate.js';

const ID = 'behringer-ub-xa', MID = 8192, NAME = 16;
const percent = { format: (v) => `${(v / 163.83).toFixed(1)} %`, parse: (t) => { const m = /(\d+(?:[.,]\d+)?)/.exec(t); return m ? Math.round(Number(m[1].replace(',', '.')) * 163.83) : null; } };
/** A signed value: 8192 is zero. step: how many of its steps make one of the shown number. */
const signed = (step = 1, digits = 0) => ({ def: MID, format: (v) => { const x = ((v - MID) / step).toFixed(digits); return Number(x) > 0 ? `+${x}` : String(Number(x) === 0 ? 0 : x); }, parse: (t) => { const m = /([+-]?\d+(?:[.,]\d+)?)/.exec(t); return m ? MID + Math.round(Number(m[1].replace(',', '.')) * step) : null; } });
/** A number shown as a + b x value. */
const scaled = (a, b, digits, unit) => ({ format: (v) => `${(a + b * v || 0).toFixed(digits)} ${unit}`, parse: (t) => { const m = /([+-]?\d+(?:[.,]\d+)?)/.exec(t); return m ? Math.round((Number(m[1].replace(',', '.')) - a) / b) : null; } });
const hz = { format: (v) => `${(440 * 2 ** ((v - 69) / 12)).toFixed(2)} Hz` };
const R = (section, group, key, label, hi, lo, more = {}) => ({ key, section, group, label, nrpn2: [hi, lo], ...more });
const knob = (section, group, key, label, hi, lo, more = {}) => R(section, group, key, label, hi, lo, { ...percent, ...more });
const pick = (section, group, key, label, hi, lo, list, more = {}) => R(section, group, key, label, hi, lo, { options: Array.isArray(list[0]) ? list : names(...list), ...more });
/** Several switches in one number. list: [bit, key, label, set, clear, help]; without set they are Off / On. */
const mask = (section, group, key, hi, lo, bits, list, def = 0) => R(section, group, key, key, hi, lo, { max: 2 ** bits - 1, def, mask: list });
const FADER = { control: 'fader' }, TYPED = { control: 'number' };
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'], noteName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 1}`;

export const SHAPES = ['Sine', 'Saw', 'Square', 'Ramp', 'S&H', 'Triangle', 'SMP', 'Noise'];
const TIMES = ['1/4 notes', '1/8 notes', '1/16 notes', '1/32 notes', '1/4 triplets', '1/8 triplets', '1/16 triplets'];
/** The names of the unit's matrix menu, in the order of its numbers. */
export const SOURCES = ['Empty', 'ATMono: mono aftertouch', 'ATPoly: poly aftertouch', 'Breath', 'CH1Env', 'CH2Env', 'CH1Mod', 'CH2Mod', 'Express: expression', 'Filter', 'FtrEnv: filter envelope', 'KyMono: key tracking, last note', 'KyPoly: key tracking, poly', 'LdnEnv: loudness envelope', 'LFOMod: LFO', 'LFOPrf: performance LFO', 'Noise', 'ModLvr: modulation lever', 'OSC1Fr', 'OSC2Fr', 'OSC1PW', 'OSC2PW', 'PchBnd: pitch bend', 'Resnce: resonance', 'Portam: portamento', 'PerfCh: performance channel', 'VCA L', 'VCA R', 'Velcty: velocity', 'Butter: rises with each voice', '#16', '#17', '#18', '#19', 'MLvrUp: lever up', 'MLvrDn: lever down', 'MPETbr: MPE timbre', 'MPEPb: MPE pitch bend', 'MPEPrs: MPE pressure', '8L*8R: 8 voices left, 8 right', 'Flip LR: odd left, even right', 'Spiral: wider with each voice'];
export const DESTS = ['Empty', 'Churn: the Butter source', 'FltrAttk', 'FltrDecy', 'FltrFreq', 'FltrMod', 'FltrNoise', 'FltrRels', 'FltrRsnce', 'FltrSust', 'LdnssAttk', 'LdnssDecy', 'LdnssRels', 'LdnssSust', 'ModCh1Amt', 'ModCh2Amt', 'ModLFOPhs', 'ModLFORte', 'O1 PWAmnt', 'O1 Trnsps', 'O2 Detune', 'O2 PWAmnt', 'O2 Trnsps', 'Panning', 'Porta', 'PrfLFOAmnt', 'PrfLFORte', 'Tuning', 'V Detune', 'Volume',
  'Cutoff LFO', 'Oscillator 1 modulation', 'Oscillator 1 F-env', 'Oscillator 2 modulation', 'Oscillator 2 F-env', 'Pulse width 1 modulation', 'Pulse width 2 modulation', 'Panning left modulation', 'Panning right modulation'];

const env = (key, group, lo) => ['Attack', 'Decay', 'Sustain', 'Release'].map((label, i) => knob('env', group, `${key}.${label.toLowerCase()}`, label, 3, lo + i, { def: [0, 6000, 12000, 3000][i], ...FADER }));
export const PATCH_ROWS = [
  knob('osc', 'Oscillator 1', 'osc1.tune', 'Frequency', 4, 1, { ...signed(), help: 'In steps of an octave on the panel. The manual gives no scale for MIDI' }),
  pick('osc', 'Oscillator 1', 'osc1.shape', 'Wave', 4, 6, ['Pulse', 'Saw', 'Triangle'], { def: 1 }),
  knob('osc', 'Oscillator 1', 'osc1.pw', 'Pulse width', 4, 0, { help: 'Fully left is a square wave' }),
  mask('osc', 'Oscillator 1', 'osc1.state', 4, 5, 3, [[0, 'osc1.on', 'Oscillator 1', 'On', 'Off'], [1, 'osc1.invFreq', 'LFO to frequency', 'Inverted', 'Normal'], [2, 'osc1.invPw', 'LFO to pulse width', 'Inverted', 'Normal']], 1),
  knob('osc', 'Oscillator 2', 'osc2.tune', 'Frequency', 4, 3, { ...signed(), help: 'In semitones over five octaves on the panel. The manual gives no scale for MIDI' }),
  knob('osc', 'Oscillator 2', 'osc2.detune', 'Detune (cents)', 0, 2, { ...signed(MID / 50, 1), help: 'About 50 cents to each side' }),
  pick('osc', 'Oscillator 2', 'osc2.shape', 'Wave', 4, 8, ['Pulse', 'Saw', 'Triangle'], { def: 1 }),
  knob('osc', 'Oscillator 2', 'osc2.pw', 'Pulse width', 4, 2, { help: 'Fully left is a square wave' }),
  pick('osc', 'Oscillator 2', 'osc2.level', 'Oscillator 2', 4, 7, ['Half', 'Full', 'Off'], { def: 1 }),
  mask('osc', 'Oscillator 2', 'osc2.mode', 4, 4, 2, [[0, 'osc2.sync', 'Sync', null, null, 'Oscillator 2 starts again with oscillator 1'], [1, 'osc2.fenv', 'F-env', null, null, 'The filter envelope moves the pitch of oscillator 2']]),
  knob('flt', 'Filter', 'flt.cutoff', 'Frequency', 5, 0, { def: 16383 }), knob('flt', 'Filter', 'flt.reso', 'Resonance', 5, 1), knob('flt', 'Filter', 'flt.mod', 'Modulation', 5, 2, { help: 'The amount of the filter envelope' }), knob('flt', 'Filter', 'flt.noise', 'Noise', 5, 3),
  mask('flt', 'Filter', 'flt.modes', 5, 4, 2, [[1, 'flt.poles', 'Poles', '4 pole', '2 pole'], [0, 'flt.track', 'Track']]),
  ...env('feg', 'Filter envelope', 0), ...env('aeg', 'Loudness envelope', 4), knob('env', 'Loudness envelope', 'aeg.pedal', 'Pedal release', 3, 12, { def: 3000, ...FADER, help: 'The release while the sustain pedal is down' }),
  knob('lfo', 'LFO', 'lfo.rate', 'Rate', 2, 1, { def: 8000 }), pick('lfo', 'LFO', 'lfo.shape', 'Waveform', 2, 6, SHAPES, { help: 'S&H samples noise, SMP samples the performance LFO' }), knob('lfo', 'LFO', 'lfo.phase', 'Phase', 2, 2), knob('lfo', 'LFO', 'lfo.point', 'Trigger point', 2, 0),
  mask('lfo', 'LFO', 'lfo.mods', 2, 5, 4, [[3, 'lfo.trig', 'Trigger', null, null, 'A new note starts the waveform again'], [0, 'lfo.track', 'LFO Track', null, null, 'Higher notes make the LFO faster'], [1, 'lfo.env', 'LFO Env Mod', null, null, 'The filter envelope moves the depth of the LFO'], [2, 'lfo.sync', 'LFO Sync', null, null, 'Follows the clock of the arpeggiator and sequencer']]),
  ...[1, 2].flatMap((n) => [
    knob('lfo', `Modulation channel ${n}`, `ch${n}.depth`, n === 1 ? 'Depth' : 'Pulse width depth', 2, 2 + n), knob('lfo', `Modulation channel ${n}`, `ch${n}.delay`, 'Delay', 3, 7 + 2 * n), knob('lfo', `Modulation channel ${n}`, `ch${n}.attack`, 'Attack', 3, 6 + 2 * n),
    mask('lfo', `Modulation channel ${n}`, `ch${n}.sends`, 2, 5 + 2 * n, 3, [[0, `ch${n}.osc1`, n === 1 ? 'Osc 1 frequency' : 'Osc 1 PWM'], [1, `ch${n}.osc2`, n === 1 ? 'Osc 2 frequency' : 'Osc 2 PWM'], [2, `ch${n}.${n === 1 ? 'filter' : 'volume'}`, n === 1 ? 'Filter' : 'Volume']]),
    mask('lfo', `Modulation channel ${n}`, `ch${n}.mods`, 2, 6 + 2 * n, 2, [[0, `ch${n}.quant`, 'Quantize'], [1, `ch${n}.inv`, 'Invert']]),
  ]),
  ...Array.from({ length: 8 }, (_, i) => i + 1).flatMap((n) => [
    pick('mod', 'Modulation matrices', `m${n}.source`, `${n}: source`, 6, 6 + 2 * n, SOURCES), pick('mod', 'Modulation matrices', `m${n}.dest`, `${n}: destination`, 6, 7 + 2 * n, DESTS, { help: 'The last nine are only in the MIDI table of the manual, not in the menu' }), knob('mod', 'Modulation matrices', `m${n}.amount`, `${n}: amount`, 6, n - 1, signed(64.5)),
  ]),
  R('voice', 'Voice', 'voice.unison', 'Unison', 0, 4, ONOFF), R('voice', 'Voice', 'voice.poly', 'Voices per note, poly', 0, 5, { min: 1, max: 8, def: 2, ...TYPED }), R('voice', 'Voice', 'voice.uni', 'Voices, unison', 0, 6, { min: 1, max: 16, def: 1, ...TYPED }), knob('voice', 'Voice', 'voice.detune', 'Voice detune', 0, 3), knob('voice', 'Voice', 'voice.porta', 'Portamento', 0, 0), knob('voice', 'Voice', 'voice.bend', 'Porta Glide', 0, 1, { def: MID, help: '-32 to +31 on the unit. Works with Bend on in Porta Modes' }), knob('voice', 'Voice', 'voice.volume', 'Patch volume', 1, 0, { def: 12000 }),
  R('voice', 'Voice', 'voice.transpose', 'MIDI transpose', 9, 0, { max: 127, def: 64, ...TYPED, help: '0 to 127. The manual does not say which number is no transpose; 64 is taken' }),
  R('arp', 'Arpeggiator', 'arp.on', 'Arpeggiator', 8, 0, ONOFF), pick('arp', 'Arpeggiator', 'arp.mode', 'Mode', 8, 1, ['Up', 'Down', 'Inclusive', 'Exclusive', 'Random', 'Order', 'Up x2', 'Down x2', 'Up x3', 'Down x3', 'Up x2/x3', 'Down x2/x3']), R('arp', 'Arpeggiator', 'arp.hold', 'Hold', 8, 2, ONOFF), pick('arp', 'Arpeggiator', 'arp.time', 'Time', 8, 3, TIMES, { def: 2 }),
  R('arp', 'Arpeggiator', 'arp.gate', 'Gate time', 8, 4, { max: 99, def: 50 }), pick('arp', 'Arpeggiator', 'arp.sync', 'Sync', 8, 5, ['Global', 'Retrigger']), R('arp', 'Arpeggiator', 'arp.octave', 'Octaves', 8, 6, { min: 1, max: 6, ...TYPED }), R('arp', 'Arpeggiator', 'arp.swing', 'Swing', 8, 7, { max: 10 }), R('arp', 'Arpeggiator', 'arp.repeat', 'Repeat', 8, 8, { max: 10, ...TYPED }), R('arp', 'Arpeggiator', 'arp.rest', 'Rest', 8, 9, { max: 255, ...TYPED }),
  R('arp', 'Arpeggiator', 'arp.tempo', 'Patch tempo (BPM)', 9, 1, { min: 40, max: 240, def: 120, ...TYPED }),
  R('arp', 'Sequencer', 'seq.steps', 'Steps', 19, 0, { max: 128, ...TYPED, live: true, help: 'The length of the sequence. Its notes have no MIDI number' }), pick('arp', 'Sequencer', 'seq.time', 'Time', 19, 1, TIMES, { def: 2 }), R('arp', 'Sequencer', 'seq.gate', 'Gate time', 19, 2, { max: 99, def: 50 }), pick('arp', 'Sequencer', 'seq.sync', 'Sync', 19, 3, ['Global', 'Retrigger']),
  ...Array.from({ length: NAME / 2 }, (_, i) => R('voice', 'Name', `name.${i}`, `Name ${2 * i + 1}-${2 * i + 2}`, 7, i, { def: (32 << 7) | 32, hidden: true })),
];

const LIVE = (key, group, label, cc2, more) => ({ key, section: 'perf', group, label, cc2, ...percent, ...more });
export const PERFORMANCE_ROWS = [
  knob('perf', 'Performance LFO', 'plfo.rate', 'Rate', 1, 4, { def: 8000 }), pick('perf', 'Performance LFO', 'plfo.shape', 'Waveform', 1, 5, SHAPES), knob('perf', 'Performance LFO', 'plfo.depth', 'Depth', 1, 6),
  mask('perf', 'Performance LFO', 'plfo.mods', 1, 7, 4, [[3, 'plfo.trig', 'Trigger'], [0, 'plfo.track', 'LFO Track'], [1, 'plfo.env', 'LFO Env Mod'], [2, 'plfo.sync', 'LFO Sync']]),
  mask('perf', 'Bend and modulation', 'perf.state', 1, 1, 6, [[0, 'perf.osc2only', 'Bend', 'Oscillator 2 only', 'Both oscillators'], [1, 'perf.custom', 'Bend amount', 'Own range', '2 semitones'], [2, 'perf.osc1', 'Modulate oscillator 1'], [3, 'perf.osc2', 'Modulate oscillator 2'], [4, 'perf.upper', 'Upper part'], [5, 'perf.lower', 'Lower part']], 0b111100),
  knob('perf', 'Bend and modulation', 'perf.range', 'Own bend range', 1, 2, { help: 'The manual gives no scale' }), knob('perf', 'Bend and modulation', 'perf.transpose', 'Transpose', 1, 3, { ...signed(), help: 'The manual gives no scale' }),
  R('perf', 'Bend and modulation', 'perf.split', 'Split point', 10, 0, { max: 127, def: 60, ...TYPED, format: noteName, parse: (t) => { const m = /^\s*([A-Ga-g])(#?)(-?\d+)\s*$/.exec(t); if (m) return NOTES.indexOf(m[1].toUpperCase() + m[2]) + 12 * (Number(m[3]) + 1); return /^\s*\d+\s*$/.test(t) ? Number(t) : null; }, help: 'The lowest note of the upper part' }),
  LIVE('live.volume', 'Manual controls', 'Volume', [7, 39], { def: 12000 }), LIVE('live.balance', 'Manual controls', 'Balance', [8, 40], { ...signed(81.92), help: 'Left is the lower part, right the upper part' }), LIVE('live.pan', 'Manual controls', 'Panning', [10, 42], signed(81.92)), LIVE('live.tune', 'Manual controls', 'Master tune', [3, 35], { ...signed(), help: 'The manual gives no scale' }),
];

const PRIORITY = ['Below', 'Above', 'Last'], POLARITY = ['Negative', 'Positive', 'Disabled'], LATCH = ['Unlatched', 'Latched'];
const foot = (group, key, lo, def) => [pick('pedal', group, `${key}.assign`, 'Assign', 11, lo, ['Patch Up', 'Patch Down', 'Program Up', 'Program Down', 'Sustain', 'Hold', 'Sostenuto'], { def }), pick('pedal', group, `${key}.action`, 'Action', 11, lo + 1, POLARITY), pick('pedal', group, `${key}.latch`, 'Latch', 11, lo + 2, LATCH)];
const sweep = (group, key, lo, def) => [pick('pedal', group, `${key}.assign`, 'Assign', 11, lo, ['Filter', 'Vibrato', 'Attack', 'Release', 'Decay', 'General 1 (CC 16)', 'General 2 (CC 17)', 'General 3 (CC 18)', 'General 4 (CC 19)'], { def }), pick('pedal', group, `${key}.action`, 'Action', 11, lo + 1, POLARITY), R('pedal', group, `${key}.low`, 'Lower limit', 11, lo + 2, { max: 255 }), R('pedal', group, `${key}.high`, 'Upper limit', 11, lo + 3, { max: 255, def: 255 })];
export const GLOBAL_ROWS = [
  mask('play', 'Porta Modes', 'g.porta', 0, 7, 4, [[0, 'g.match', 'Match', null, null, 'All notes arrive at the same time'], [1, 'g.quantize', 'Quantize', null, null, 'The glide moves in semitones'], [2, 'g.bend', 'Bend'], [3, 'g.expo', 'Exponential']]),
  pick('play', 'Priority', 'g.unison', 'Unison priority', 0, 9, PRIORITY), pick('play', 'Priority', 'g.chord', 'Chord priority', 0, 10, PRIORITY),
  pick('play', 'Velocity and aftertouch', 'g.velcurve', 'Velocity curve', 10, 1, ['Soft', 'Medium', 'Hard'], { def: 1 }), R('play', 'Velocity and aftertouch', 'g.velscale', 'Velocity scale', 10, 2, { max: 255, def: 126, help: '0 to 127 on the unit' }), pick('play', 'Velocity and aftertouch', 'g.atout', 'Aftertouch out', 10, 3, ['Channel pressure', 'Poly aftertouch'], { def: 1 }), R('play', 'Velocity and aftertouch', 'g.atcurve', 'Aftertouch curve', 10, 4, { max: 255, def: 128, help: 'Soft, Medium or Hard on the unit. The manual gives no scale' }), R('play', 'Velocity and aftertouch', 'g.atsmooth', 'Aftertouch smoother', 0, 8, { max: 255 }),
  pick('play', 'Clock and MPE', 'g.sync', 'Sync', 9, 3, ['Internal', 'USB', 'DIN']), R('play', 'Clock and MPE', 'g.tempo', 'Tempo (BPM)', 9, 2, { min: 40, max: 240, def: 120, ...TYPED }), R('play', 'Clock and MPE', 'g.mpelow', 'MPE pitch, lower', 1, 8, { max: 96, def: 48, ...TYPED }), R('play', 'Clock and MPE', 'g.mpeup', 'MPE pitch, upper', 1, 9, { max: 96, def: 48, ...TYPED }),
  ...foot('Sustain pedal', 'p1', 0, 4), ...foot('Program pedal', 'p2', 3, 0), ...foot('Hold pedal', 'p3', 6, 5), ...sweep('Vibrato pedal', 'p4', 9, 1), ...sweep('Filter pedal', 'p5', 13, 0),
];

const pct255 = { max: 255, ...scaled(0, 100 / 255, 1, '%') }, V = (group, key, label, hi, lo, more) => R('voice', group, key, label, hi, lo, more), speed = { max: 63, help: '0 is no drift' }, cents = (n, top) => ({ max: n, ...scaled(0, top / n, 1, 'cents') });
export const VOICE_ROWS = [
  pick('voice', 'Vintage', 'v.profile', 'Profile', 7, 13, ['1 OB-Xa', '2 OB-8', '3 Creamy', '4 Broken', '5 Gnarly', '6 Bright', '7 Modern', '8 Stereo'], { help: 'The names are those of the factory' }), pick('voice', 'Vintage', 'v.knobs', 'Knob dead zones', 7, 8, ['Extended', 'Purism']),
  mask('voice', 'Vintage', 'v.quirks', 2, 12, 2, [[0, 'v.flipsq', 'Flip square LFO'], [1, 'v.flipvcf', 'Flip filter modulation']]),
  V('Filter', 'v.floor2', '2pole Floor', 5, 8, { max: 48, ...hz }), V('Filter', 'v.floor4', '4pole Floor', 5, 9, { max: 48, ...hz }), V('Filter', 'v.frange', 'FltrFreq Amount', 5, 7, { max: 63, ...scaled(48, 1, 0, 'semitones') }), V('Filter', 'v.fenv', 'FEnv Freq Amt', 5, 10, { max: 127, def: 72, ...scaled(48, 1, 0, 'semitones') }), V('Filter', 'v.flfo', 'FltrLFO Depth', 5, 13, { max: 127, ...scaled(48, 1, 0, 'semitones') }), V('Filter', 'v.ftrack', 'FTrack Offset', 5, 16, { max: 63, def: 20, ...scaled(0, -1, 0, 'semitones') }), V('Filter', 'v.fpedal', 'Filter pedal range', 5, 17, { max: 96 }),
  V('Filter', 'v.fatt', 'FEnv Attack', 5, 11, { max: 63, ...scaled(0, 100 / 63, 0, '%'), help: 'How linear the attack is' }), V('Filter', 'v.fchaos', 'FENV Drift', 5, 12, { max: 31 }), V('Filter', 'v.fdrift', 'Filter Drift', 5, 14, cents(63, 400)), V('Filter', 'v.fspeed', 'FDrift Speed', 5, 15, speed), V('Filter', 'v.fvpo', 'FVPO Drift', 5, 19, cents(63, 50)),
  V('Oscillators', 'v.olfo', 'VCOLFO Amt', 4, 13, { min: 6, max: 48, ...scaled(0, 1, 0, 'semitones') }), V('Oscillators', 'v.oenv', 'FEnv Osc Amt', 4, 21, { min: 1, max: 63, def: 12, ...scaled(0, 1, 0, 'semitones') }), V('Oscillators', 'v.pwlfo', 'PWMLFO Amt', 4, 14, pct255), V('Oscillators', 'v.pwshift', 'PWMLFO Shift', 4, 15, { max: 255, def: 128, ...scaled(-12800 / 255, 100 / 255, 1, '%') }),
  V('Oscillators', 'v.odrift', 'OSC Drift', 4, 16, cents(63, 100)), V('Oscillators', 'v.ospeed', 'ODrift Speed', 4, 18, speed), V('Oscillators', 'v.ovpo', 'OSCVPO Drift', 4, 19, cents(63, 12.5)), V('Oscillators', 'v.pspread', 'Porta Spread', 0, 11, { ...pct255, def: 255 }), V('Oscillators', 'v.pspeed', 'Porta Speed', 0, 12, pct255),
  V('Amplifier', 'v.aatt', 'VCAEnv Attack', 16, 4, { max: 63, ...scaled(0, 100 / 63, 0, '%'), help: 'How linear the attack is' }), V('Amplifier', 'v.achaos', 'VCA Env Drift', 16, 5, { max: 31 }),
  ...Array.from({ length: 16 }, (_, i) => V('Panning', `v.pan${i + 1}`, `Voice ${i + 1}`, 17, i, { max: 255, def: 128, ...TYPED, help: '0 to 255, 128 taken as the middle' })),
];

/** Controllers that the knobs send while Surface NRPN is off: the high half and, 32 above it, the low half. */
const PAIRS = { 5: 'voice.porta', 9: 'osc2.detune', 15: 'lfo.rate', 20: 'ch1.depth', 21: 'ch2.depth', 22: 'osc1.tune', 23: 'osc1.pw', 24: 'osc2.tune', 25: 'osc2.pw', 26: 'flt.cutoff', 27: 'flt.reso', 28: 'flt.mod', 29: 'flt.noise' };
const SINGLE = { 71: 'flt.reso', 72: 'aeg.release', 73: 'aeg.attack', 75: 'aeg.decay', 76: 'plfo.rate', 78: 'plfo.depth', 84: 'voice.porta', 85: 'feg.attack', 86: 'feg.decay', 87: 'feg.sustain', 88: 'feg.release', 89: 'aeg.attack', 90: 'aeg.decay', 102: 'aeg.sustain', 103: 'aeg.release', ...Object.fromEntries(Array.from({ length: 8 }, (_, i) => [105 + i, `m${i + 1}.amount`])) };

/** A table whose numbers with several switches become one control each; also follows the controllers of the knobs. */
function table(rows) {
  const plain = rows.map(({ mask: _, live: __, ...r }) => r), T = liveTable(plain), at = new Map(T.params.map((p) => [p.key, p])), high = new Map();
  T.params = rows.flatMap((r) => {
    const p = at.get(r.key); if (!r.mask) return [p];
    return r.mask.map(([bit, key, label, set, clear, help]) => ({ key, section: r.section, group: r.group, label, offset: p.offset, size: 2, shift: bit, bits: 1, sendKey: r.key, ...(set ? { options: [[0, clear], [1, set]] } : ONOFF), ...(help ? { help } : {}), send: (_v, ctx, d) => messages(T.byKey.get(r.key), T.get(d, r.key), chan(ctx)) }));
  });
  T.receiver = () => {
    const one = liveTable(plain).receiver();
    return (raw, d, ctx) => {
      if ((raw[0] & 0xf0) !== 0xb0 || (raw[0] & 15) !== chan(ctx)) return null;
      const [, c, v] = raw, put = (key, x) => { if (!T.byKey.has(key)) return null; const o = Uint8Array.from(d); T.set(o, key, x); return o; };
      if (PAIRS[c]) { high.set(c, v); return put(PAIRS[c], v << 7); }
      if (PAIRS[c - 32] && high.has(c - 32)) return put(PAIRS[c - 32], (high.get(c - 32) << 7) | v);
      return SINGLE[c] ? put(SINGLE[c], v << 7) : one(raw, d, ctx);
    };
  };
  return T;
}
const T = { patch: table(PATCH_ROWS), performance: table(PERFORMANCE_ROWS), globals: table(GLOBAL_ROWS), voices: table(VOICE_ROWS) };
const stored = PATCH_ROWS.filter((r) => !r.live).map((r) => T.patch.byKey.get(r.key));

/** The name: two characters in each number, the first in the high half. */
const nameOf = (d) => Array.from({ length: NAME / 2 }, (_, i) => T.patch.get(d, `name.${i}`)).flatMap((v) => [v >> 7, v & 127]).map((c) => (c > 31 && c < 127 ? String.fromCharCode(c) : ' ')).join('').trimEnd();
const putName = (d, text) => { const t = String(text ?? '').padEnd(NAME).slice(0, NAME); for (let i = 0; i < NAME / 2; i++) T.patch.set(d, `name.${i}`, ((t.charCodeAt(2 * i) & 127) << 7) | (t.charCodeAt(2 * i + 1) & 127)); return d; };
const sendName = (d, ctx, before) => Array.from({ length: NAME / 2 }, (_, i) => `name.${i}`).filter((k) => !before || T.patch.get(d, k) !== T.patch.get(before, k)).flatMap((k) => messages(T.patch.byKey.get(k), T.patch.get(d, k), chan(ctx)));

/** Bank A-D (0-3) and patch 0-127. */
export const select = (ctx, bank, n) => { const ch = chan(ctx); return [[0xb0 | ch, 0, 0], [0xb0 | ch, 32, bank], [0xc0 | ch, n]]; };
const page = (t, o) => t.object({ params: t.params, receive: t.receiver(), ...o });
const chooser = { label: 'Select a patch...', title: 'Selects a stored patch. The page does not follow', run: async (api) => {
  const f = await api.form('Select a patch', [{ key: 'bank', label: 'Bank', type: 'select', value: '0', options: ['A', 'B', 'C', 'D'].map((l, i) => ({ value: String(i), label: l })) }, { key: 'n', label: 'Patch', type: 'select', value: '0', options: Array.from({ length: 128 }, (_, i) => ({ value: String(i), label: String(i + 1) })) }], 'Select', 'The unit needs Program Change Rx on. What you have not written there is lost.');
  if (f) for (const m of select(api.ctx, Math.max(0, Math.min(3, Number(f.bank) || 0)), Math.max(0, Math.min(127, Number(f.n) || 0)))) api.send(m);
} };

const USB = 'Shift and 65 (USB / MIDI)';
export default {
  coverage: 'Every patch, performance, pedal, keyboard and Voice menu setting that the manual lists as an NRPN. Built from the manual, not checked with the unit\'s own program or on hardware. The editor cannot read patches: the layout of the unit\'s SysEx dumps is not published. Calibration, trims, fan, screen, channels and the switches of the MIDI menu stay on the unit.',
  fromDocs: true, deviceId: false, identity: false,
  unitSetup: [
    { name: 'Channel In Upper', value: 'the channel selected here (1 at first)', where: `${USB} > Channel In Upper`, need: 'everything this editor sends.', required: true },
    { name: 'NRPN Rx', value: 'on (as at first)', where: `${USB} > USB Control or DIN Control > NRPN Rx`, need: 'every setting.', required: true },
    { name: 'Program Change Rx', value: 'on (off at first)', where: `${USB} > Local Control > Program Change Rx`, need: 'Select a patch.' },
    { name: 'Surface NRPN and NRPN Tx', value: 'on (off at first)', where: `${USB} > Local Control, and USB or DIN Control`, need: 'pages that follow every control.', more: 'With both off the page follows only the controls that have a controller number of their own.' },
    { name: 'Atrophy Lock', value: 'Edit Advanced (Read Only at first)', where: 'Shift and 58 (Globals) > Miscellaneous', need: 'the Voice menu page.' },
  ],
  minGap: 2, recognise: () => false, isOwn: () => false, requests: [],
  simulate: () => {
    const all = Object.values(T).map((t) => ({ data: t.init(), rx: t.receiver() })), state = { data: all[0].data, all };
    return { state, handle(m) { for (const x of all) x.data = x.rx(m, x.data, { channel: 0 }) ?? x.data; state.data = all[0].data; return m[0] === 0xf0 && m[1] !== 0x7e && m[1] !== 0x7f ? null : []; } };
  },
  objects: [
    page(T.patch, {
      key: 'patch', page: 'Patch', icon: '◆', label: 'Patch', name: nameOf,
      sections: [['osc', 'Oscillators'], ['flt', 'Filter'], ['env', 'Envelopes'], ['lfo', 'LFO and modulation'], ['mod', 'Matrices'], ['voice', 'Voice'], ['arp', 'Arpeggiator and sequencer']].map(([key, label]) => ({ key, label })),
      layout: T.patch.groups.filter((g) => g !== 'Name').map((group) => (group === 'Modulation matrices' ? { group, wide: true, rows: Array.from({ length: 8 }, (_, i) => ({ label: String(i + 1), keys: ['source', 'dest', 'amount'].map((k) => `m${i + 1}.${k}`) })) } : { group })),
      nameField: { length: NAME, get: nameOf, set: putName, send: sendName, keys: Array.from({ length: NAME / 2 }, (_, i) => `name.${i}`), help: 'Write the patch on the unit to keep the name' },
      note: 'The editor cannot read a patch, so the page starts from Init: a change sends that setting alone, and the page follows the controls. Press Write on the UB-Xa to keep a patch, or save it here in the Head Library.',
      sendAll: { label: 'Send to the UB-Xa', title: 'Sends the whole patch (heard at once, not saved on the unit)', memory: false, build: (d, ctx) => T.patch.all(d, ctx, stored) },
      actions: [{ label: 'Init', title: 'Start from a plain patch (not sent until you change something or press Send)', run: (api) => api.setData(T.patch.init()) }, chooser],
      generator: true, ...ubxaTranslator({ id: ID, T: T.patch, nameOf, putName }),
    }),
    page(T.performance, { key: 'performance', page: 'Performance', icon: '▤', label: 'Performance', mainlib: false, note: 'The controls left of the keyboard. The editor cannot read them: a value here is only right after you or the unit moved it. Split and Double programs keep them, single patches do not.' }),
    page(T.globals, { key: 'globals', page: 'Settings', icon: '⚙', label: 'Settings', mainlib: false, sections: [{ key: 'play', label: 'Playing' }, { key: 'pedal', label: 'Pedals' }], note: 'The editor cannot read these settings: it shows the first values of the manual. A change sends that setting alone.' }),
    page(T.voices, { key: 'voices', page: 'Voice menu', icon: '≋', label: 'Voice menu', mainlib: false, note: 'The unit saves a change in the selected vintage profile at once, and the editor cannot read the old value. Atrophy Reset in the Factory Defaults menu of the unit brings the profiles back.' }),
  ],
  midiNotes: ['In Split and Double mode the lower part has a channel of its own (Channel In Lower): select that channel to edit it.', 'DIN and USB take the same messages; each has its own NRPN and CC switches on the unit.'],
  _test: { T, stored, nameOf, putName, PAIRS, SINGLE, ROWS: { patch: PATCH_ROWS, performance: PERFORMANCE_ROWS, globals: GLOBAL_ROWS, voices: VOICE_ROWS } },
};
