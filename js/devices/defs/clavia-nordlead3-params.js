// Nord Lead 3 / Rack 3: the controls of a program and a performance (byte layout: clavia-nordlead3-data.js). Lists and
// texts are the unit's own: its lamps, its display strings and its formatting routines (docs/devices/clavia-nordlead3.md).
import * as T from './clavia-nordlead3-texts.js';
import { range, MAX, MORPH, CHORD, NOTES, CATEGORY, SIZE, PERF_SOUND } from './clavia-nordlead3-data.js';

export const SLOTS = ['A', 'B', 'C', 'D'];
const named = (list) => list.map((l, i) => [i, l]);
const OFF_ON = named(['Off', 'On']);
const show = (list) => (v) => list[v] ?? String(v);
const signed = (v) => (v > 0 ? `+${v}` : String(v));
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
const noteName = (n) => `${NOTE[n % 12]}${Math.floor(n / 12) - 1}`;

export const CATEGORIES = ['Acoustic', 'Arpeggio', 'Bass', 'Classic', 'Drum', 'Fantasy', 'FX', 'Lead', 'Organ', 'Pad', 'Piano', 'Synth', 'User1', 'User2', 'No Cat'];
const WAVES = ['Sawtooth', 'Pulse', 'Triangle', 'Sine', 'Noise', 'Dual Sine'];
const LFO_WAVES = ['Triangle', 'Sawtooth', 'Square', 'Random', 'Smooth random', 'Special'];
const DEST = ['Osc 1', 'Osc 2', 'Osc 1 + 2', 'Filter 1', 'Filter 2', 'Filter 1 + 2', 'Shape 1', 'Shape 2', 'Shape 1 + 2', 'Osc Mod'];
const PERIODS = ['32/1', '16/1', '8/1', '4/1', '2/1', '1/1', '1/2', '1/2T', '1/4', '1/4T', '1/8', '1/8T', '1/16', '1/16T', '1/32'];
const ARP_PERIODS = ['1/1', '1/2', '1/2T', '1/4', '1/4T', '1/8', '1/8T', '1/16', '1/16T', '1/32'];
/** A list held in a value of 0-127, split evenly. */
const spread = (list) => (v) => list[Math.floor(v * list.length / 128)];
/** The same as a dropdown: each entry at the first value that shows it; a value between shows its entry. */
const steps = (list) => ({ options: list.map((l, i) => [Math.ceil(i * 128 / list.length), l]), get: (d, at) => Math.ceil(Math.floor(d[at] * list.length / 128) * 128 / list.length) });
const TIMBRES = range(15).map((i) => String(i + 1));
const NOISES = ['Low pass', 'Band pass', 'High pass'];

const G = {
  o1: 'Oscillator 1', o2: 'Oscillator 2', mix: 'Mix and Modulation', f: 'Filter', fe: 'Filter Envelope', ae: 'Amplifier Envelope', v: 'Voice', vib: 'Vibrato',
  l1: 'LFO 1', l2: 'LFO 2', me: 'Modulation Envelope', arp: 'Arpeggiator', mask: 'Arpeggio Mask', chord: 'Chord Memory',
};
export const SOURCES = ['Mod Wheel', 'Aftertouch / Pedal', 'Velocity', 'Keyboard'];
const SRC_KEY = ['Wheel', 'Touch', 'Vel', 'Kbd'];
const MORPHED = [ // the 26 values a source can move, in the order of the dump
  ['lfo1Rate', 'LFO 1 Rate'], ['lfo1Amount', 'LFO 1 Amount'], ['lfo2Rate', 'LFO 2 Rate'], ['lfo2Amount', 'LFO 2 Amount'], ['mAttack', 'Mod Env Attack'], ['mDecay', 'Mod Env Decay'], ['mAmount', 'Mod Env Amount'],
  ['osc2Fine', 'Osc 2 Fine'], ['osc2Coarse', 'Osc 2 Coarse'], ['oscMod', 'Osc Mod'], ['mix', 'Osc Mix'], ['shape1', 'Osc 1 Shape'], ['shape2', 'Osc 2 Shape'],
  ['aAttack', 'Amp Attack'], ['aDecay', 'Amp Decay'], ['aSustain', 'Amp Sustain'], ['aRelease', 'Amp Release'], ['fAttack', 'Filter Attack'], ['fDecay', 'Filter Decay'], ['fSustain', 'Filter Sustain'], ['fRelease', 'Filter Release'],
  ['fAmount', 'Filter Env Amount'], ['freq1', 'Frequency 1'], ['freq2', 'Frequency 2'], ['resonance', 'Resonance'], ['level', 'Output Level'],
];
export const PROGRAM_LAYOUT = [
  { group: G.o1 }, { group: G.o2 }, { group: G.mix }, { group: G.f }, { group: G.fe }, { group: G.ae }, { group: G.v }, { group: G.vib }, { group: G.l1 }, { group: G.l2 }, { group: G.me },
  { group: G.arp }, { group: G.mask, wide: true }, { group: G.chord, wide: true }, ...SOURCES.map((s) => ({ group: `Morph: ${s}`, wide: true })),
];
export const PROGRAM_INFO = {
  [G.chord]: { note: 'What one key plays, in semitones from it.' },
  [G.mask]: { note: 'Steps the arpeggiator plays, in the modes Mask and Sub+M.' },
  ...Object.fromEntries(SOURCES.map((s, i) => [`Morph: ${s}`, { note: i ? 'How far each value moves. 0: not at all.' : 'How far each value moves with the wheel at the top. 0: not at all. A rate or period locked to the clock does not move.' }])),
};

/** The controls of a program at byte `at`. sections: the page tabs (sound, mod, morph). */
export function programParams({ at = 0, suffix = '', sections = ['sound', 'mod', 'morph'], prefix = '' } = {}) {
  const out = [];
  const add = (sec, p, key, label, group, more = {}) => {
    const { dyn, get, ...rest } = more;
    out.push({
      key: `${key}${suffix}`, at: p, offset: at + p, label, group, section: sections[sec], ...(rest.options ? {} : { min: 0, max: MAX[p] ?? 127 }), ...rest,
      ...(get ? { get: (d) => get(d, at + p), set: (d, v) => { d[at + p] = v; } } : {}),
      ...(dyn ? { dynamic: (d) => dyn(d.subarray(at, at + SIZE)) } : {}),
    });
  };
  const when = (test) => (d) => (test(d) ? {} : { hidden: true });
  const knob = (list) => ({ format: show(list) });
  const ten = knob(T.ten);

  for (const [n, g, wave, sync, shape, tune, timbre, fm] of [[1, G.o1, 52, 53, 0, 28, 30, 32], [2, G.o2, 54, 55, 3, 29, 31, 33]]) {
    add(0, wave, `wave${n}`, 'Waveform', g, { options: named(WAVES), relayout: true });
    add(0, sync, `sync${n}`, 'Sync', g, { options: OFF_ON, relayout: true, help: 'A second, hidden oscillator sets the pitch' });
    add(0, shape, `shape${n}`, 'Shape', g, { dyn: (d) => (d[sync] ? { hidden: true } : d[wave] === 1 ? { label: 'Pulse Width', format: show(T.pulse) } : { label: 'Shape', format: show(T.ten) }) });
    add(0, tune, `syncTune${n}`, 'Sync Frequency', g, { dyn: when((d) => d[sync] && d[wave] < 4) });
    add(0, timbre, `timbre${n}`, 'Noise Timbre', g, { ...steps(TIMBRES), dyn: when((d) => d[sync] && d[wave] === 4) });
    add(0, fm, `fm${n}`, 'FM Amount', g, { ...ten, dyn: when((d) => d[sync] && d[wave] === 5) });
  }
  const tonal = (d) => d[54] !== 5 && !(d[54] === 4 && !d[55]);
  add(0, 1, 'osc2Coarse', 'Coarse', G.o2, { dyn: (d) => (tonal(d) ? { format: show(d[57] ? T.modulator : T.note), label: d[57] ? 'Partial' : 'Coarse' } : { hidden: true }) });
  add(0, 2, 'osc2Fine', 'Fine', G.o2, { ...knob(T.fine), dyn: when(tonal) });
  add(0, 34, 'carrier', 'Carrier', G.o2, { dyn: (d) => (d[54] === 5 ? { format: show(d[57] ? T.carrier : T.carrierSemi) } : { hidden: true }), help: 'With Partial on a multiple of the key\'s pitch, else semitones' });
  add(0, 36, 'modulator', 'Modulator', G.o2, { dyn: (d) => (d[54] === 5 ? { format: show(d[57] ? T.modulator : T.modulatorSemi) } : { hidden: true }), help: 'With Partial on a multiple of the key\'s pitch, else semitones' });
  add(0, 37, 'noiseFreq', 'Noise Frequency', G.o2, { dyn: when((d) => d[54] === 4 && !d[55]) });
  add(0, 35, 'noiseType', 'Noise Type', G.o2, { ...steps(NOISES), dyn: when((d) => d[54] === 4 && !d[55]) });
  add(0, 56, 'osc2Track', 'Keyboard Track', G.o2, { options: [[0, 'On'], [1, 'Off']] }); // the unit's button is KBT OFF
  add(0, 57, 'partial', 'Partial', G.o2, { options: OFF_ON, relayout: true, help: 'Tunes in multiples and fractions of oscillator 1' });

  add(0, 4, 'mix', 'Osc Mix', G.mix, { ...knob(T.mix), help: '-64: oscillator 1 only, 64: oscillator 2 only' });
  add(0, 88, 'mixNoise', 'Osc 1 / Noise', G.mix, { options: OFF_ON, help: 'Osc Mix goes from oscillator 1 to noise' });
  add(0, 58, 'modType', 'Modulation', G.mix, { options: named(['Distortion modulation (DM)', 'Distortion (DIST)', 'Filter FM (FILT)', 'Frequency (FM)', 'Differential FM (DFM)', 'Ring (RM)']), relayout: true });
  add(0, 5, 'oscMod', 'Amount', G.mix, { dyn: (d) => (d[58] ? { format: show(T.ten) } : { label: 'Pitch', format: (v) => `${T.mix[v]} semitones` }) });

  add(0, 81, 'filterMode', 'Filters', G.f, { options: named(['Single', 'Multi']), relayout: true });
  add(0, 73, 'filterType', 'Type', G.f, { options: named(['Low pass', 'High pass', 'Band pass', 'Band reject', 'Classic', 'Distortion low pass']), relayout: true, dyn: when((d) => !d[81]) });
  add(0, 83, 'multiType', 'Type', G.f, { options: named(['Low pass + band pass', 'Low pass + high pass', 'High pass into low pass', 'Band pass + band pass', 'Multi peak', 'Multi notch']), dyn: when((d) => d[81]) });
  add(0, 74, 'slope', 'Slope', G.f, { options: named(['6 dB', '12 dB', '24 dB']), help: 'Classic is always 24 dB, Distortion low pass 12 dB', dyn: (d) => (!d[81] && d[73] >= 3 ? { hidden: true } : {}) });
  add(0, 23, 'freq1', 'Frequency 1', G.f, knob(T.freq));
  add(0, 25, 'freq2', 'Frequency 2', G.f, { ...knob(T.freq), dyn: when((d) => d[81]) });
  add(0, 27, 'filterDist', 'Distortion', G.f, { ...ten, dyn: when((d) => !d[81] && d[73] === 5) });
  add(0, 24, 'resonance', 'Resonance', G.f, ten);
  add(0, 22, 'fAmount', 'Envelope Amount', G.f, ten);
  add(0, 82, 'filter2Env', 'Filter 2 Envelope', G.f, { options: OFF_ON, dyn: when((d) => d[81]) });
  add(0, 77, 'envInvert', 'Envelope Invert', G.f, { options: OFF_ON });
  add(0, 75, 'filterVel', 'Velocity', G.f, { options: OFF_ON });
  add(0, 76, 'filterTrack', 'Keyboard Track', G.f, { options: OFF_ON });
  add(0, 84, 'bypass', 'Bypass', G.f, { options: OFF_ON });

  const env = (g, pre, a) => [['Attack', 'Attack', T.attack], ['Decay', 'Decay', T.decay], ['Sustain', 'Sustain', T.ten], ['Release', 'Release', T.decay]].forEach(([k, l, list], i) => add(0, a + i, `${pre}${k}`, l, g, knob(list)));
  env(G.fe, 'f', 15); add(0, 80, 'fCurve', 'Attack Curve', G.fe, { options: named(['Linear', 'Exponential']) });
  env(G.ae, 'a', 10); add(0, 78, 'aCurve', 'Attack Curve', G.ae, { options: named(['Linear', 'Exponential']) });
  add(0, 14, 'level', 'Output Level', G.ae, knob(T.gain));

  add(0, 91, 'mono', 'Mono', G.v, { options: OFF_ON, relayout: true });
  add(0, 102, 'legato', 'Legato', G.v, { options: OFF_ON });
  add(0, 103, 'priority', 'Note Priority', G.v, { options: named(['Last', 'Low', 'High']), help: 'For Mono' });
  add(0, 89, 'glideMode', 'Glide', G.v, { options: named(['Off', 'On', 'Auto']) });
  add(0, 40, 'glide', 'Glide Rate', G.v);
  add(0, 94, 'unison', 'Unison', G.v, { options: OFF_ON });
  add(0, 26, 'unisonAmount', 'Unison Amount', G.v);
  add(0, 95, 'octave', 'Octave Shift', G.v, { options: range(5).map((v) => [v, signed(v - 2)]) });
  add(0, 47, 'transpose', 'Transpose', G.v, { format: (v) => `${signed((v - 48) / 8)} semitones`, help: 'Steps of an eighth of a semitone. The unit has no control for it: it comes over MIDI only' });
  add(0, 90, 'vibSource', 'Source', G.vib, { options: named(['Off', 'Mod wheel', 'Aftertouch']) });
  add(0, 43, 'vibAmount', 'Amount', G.vib, { format: (v) => `±${v} cents` });
  add(0, 42, 'vibRate', 'Rate', G.vib, { format: (v) => `${T.vibrato[v]} Hz` });

  for (const [n, g, rate, amount, wave, dest, en, mono, inv, clock, period] of [[1, G.l1, 6, 7, 59, 60, 61, 62, 63, 85, 45], [2, G.l2, 8, 9, 64, 65, 66, 67, 68, 86, 46]]) {
    add(1, wave, `lfo${n}Wave`, 'Waveform', g, { options: named(LFO_WAVES) });
    add(1, dest, `lfo${n}Dest`, 'Destination', g, { options: named([...DEST, ...(n === 1 ? ['Osc Mix', 'Amplifier'] : ['Resonance', 'Pan'])]) });
    add(1, clock, `lfo${n}Clock`, 'Clock Sync', g, { options: OFF_ON, relayout: true });
    add(1, rate, `lfo${n}Rate`, 'Rate', g, { ...knob(T.lfo), dyn: when((d) => !d[clock]) });
    add(1, period, `lfo${n}Period`, 'Period', g, { ...steps(PERIODS), dyn: when((d) => d[clock]) });
    add(1, amount, `lfo${n}Amount`, 'Amount', g, ten);
    add(1, en, `lfo${n}Mode`, 'Mode', g, { options: named(['Free', 'Envelope', 'Keyboard sync']), help: 'Envelope: one cycle for each note' });
    add(1, mono, `lfo${n}Mono`, 'One LFO for all Voices', g, { options: OFF_ON });
    add(1, inv, `lfo${n}Invert`, 'Invert', g, { options: OFF_ON });
  }
  add(1, 70, 'mDest', 'Destination', G.me, { options: named([...DEST, 'Osc Mix', 'LFO 1 Amount']) });
  add(1, 19, 'mAttack', 'Attack', G.me, knob(T.attack));
  add(1, 20, 'mDecay', 'Decay / Release', G.me, knob(T.decay));
  add(1, 21, 'mAmount', 'Amount', G.me, ten);
  add(1, 71, 'mRelease', 'Second Stage', G.me, { options: named(['Decay', 'Release']) });
  add(1, 72, 'mRepeat', 'Repeat', G.me, { options: OFF_ON });
  add(1, 69, 'mInvert', 'Invert', G.me, { options: OFF_ON });
  add(1, 79, 'mCurve', 'Attack Curve', G.me, { options: named(['Linear', 'Exponential']) });

  add(1, 92, 'arpOn', 'Run', G.arp, { options: OFF_ON });
  add(1, 97, 'arpDir', 'Direction', G.arp, { options: named(['Up', 'Down', 'Up / Down', 'Random']) });
  add(1, 98, 'arpRange', 'Range', G.arp, { options: named(['1 octave', '2 octaves', '3 octaves', '4 octaves']) });
  add(1, 87, 'arpClock', 'Clock Sync', G.arp, { options: OFF_ON, relayout: true });
  add(1, 41, 'arpRate', 'Rate', G.arp, { dyn: when((d) => !d[87]) });
  add(1, 44, 'arpPeriod', 'Period', G.arp, { ...steps(ARP_PERIODS), dyn: when((d) => d[87]) });
  add(1, 51, 'arpMode', 'Mode', G.arp, { options: named(['Normal', 'Sub', 'Mask', 'Sub+M']), relayout: true });
  const sub = when((d) => d[51] & 1);
  add(1, 49, 'subDir', 'Sub Direction', G.arp, { options: named(['Up', 'Down', 'Up / Down', 'Random', 'Still']), dyn: sub });
  add(1, 50, 'subRange', 'Sub Range', G.arp, { options: range(8).map((i) => [i, String(i + 1)]), dyn: sub });
  add(1, 48, 'maskLen', 'Length', G.mask, { options: range(16).map((i) => [i, `${i + 1} step${i ? 's' : ''}`]), relayout: true });
  range(16).forEach((i) => add(1, i < 8 ? 100 : 101, `mask${i + 1}`, `Step ${i + 1}`, G.mask, { shift: i & 7, bits: 1, options: OFF_ON, dyn: when((d) => i <= d[48]) }));

  add(1, 96, 'chordOn', 'Chord Memory', G.chord, { options: OFF_ON });
  add(1, CHORD, 'chordCount', 'Notes', G.chord, { options: range(15).map((i) => [i + 1, String(i + 1)]), relayout: true });
  range(15).forEach((i) => add(1, NOTES + i, `chord${i + 1}`, `Note ${i + 1}`, G.chord, { signed: true, min: -127, max: 127, input: 'number', format: signed, dyn: when((d) => i < d[CHORD]) }));

  SOURCES.forEach((s, k) => MORPHED.forEach(([key, label], i) => add(2, MORPH + 26 * k + i, `${key}${SRC_KEY[k]}`, label, `Morph: ${s}`, { signed: true, min: -128, max: 127, format: signed })));
  return out;
}
export const categoryParam = (at, suffix, section) => ({ key: `category${suffix}`, at: CATEGORY, offset: at + CATEGORY, label: 'Category', group: 'Category', section, options: named(CATEGORIES) });

const CHANNELS = [...range(16).map((i) => [i, String(i + 1)]), [16, 'Off']];
export function perfParams() {
  const out = [];
  const common = (offset, key, label, group, more) => out.push({ key, label, group, offset, section: 'common', ...more });
  common(1, 'focus', 'Focused Slot', 'Common', { options: named(SLOTS) });
  common(11, 'split', 'Keyboard Split', 'Common', { options: OFF_ON, help: 'Slots A and B below the split point, C and D from it up. For the unit\'s own keys only' });
  common(10, 'splitPoint', 'Split Point', 'Common', { options: range(128).map((n) => [n, noteName(n)]) });
  common(25, 'hold', 'Keyboard Hold', 'Common', { options: OFF_ON });
  common(23, 'morph3', 'Aftertouch Morph Source', 'Common', { options: named(['Aftertouch', 'Control pedal', 'Auto']) });
  common(38, 'bendUp', 'Bend Up', 'Common', { options: range(25).map((n) => [n, `${n} semitone${n === 1 ? '' : 's'}`]) });
  common(39, 'bendDown', 'Bend Down', 'Common', { options: range(25).map((n) => [n, `${n} semitone${n === 1 ? '' : 's'}`]) });
  common(36, 'tempo', 'Tempo', 'Clock', { min: 30, max: 240, input: 'number', format: (v) => `${v} BPM`, get: (d) => 30 + Math.min(210, d[36] * 16 + d[37]), set: (d, v) => { d[36] = (v - 30) >> 4; d[37] = (v - 30) & 15; } });
  common(24, 'clockKeySync', 'Clock Key Sync', 'Clock', { options: OFF_ON });
  for (let s = 0; s < 4; s++) {
    const l = SLOTS[s], put = (offset, key, label, group, more) => out.push({ key: `${key}${l}`, label, group, offset, section: `slot${l}`, ...more });
    const bit = (offset, key, label) => put(offset, key, label, 'Slot', { shift: s, bits: 1, options: OFF_ON });
    bit(0, 'on', 'On');
    put(2 + s, 'channel', 'MIDI Channel', 'Slot', { options: CHANNELS });
    put(6 + s, 'route', 'Audio Outputs', 'Slot', { options: named(['S1: stereo, A and B', 'S2: stereo, C and D', 'M1: mono, A', 'M2: mono, B', 'M3: mono, C', 'M4: mono, D']) });
    bit(12, 'sustain', 'Sustain Pedal'); bit(13, 'bend', 'Pitch Bend'); bit(14, 'wheel', 'Mod Wheel');
    put(15 + 2 * s, 'bank', 'Bank', 'From', { options: range(8).map((i) => [i, `Bank ${i + 1}`]), help: 'Where the sound came from. The performance has its own copy' });
    put(16 + 2 * s, 'number', 'Program', 'From', { options: range(128).map((i) => [i, String(i + 1)]) });
    out.push(categoryParam(PERF_SOUND + s * SIZE, l, `slot${l}`));
    out.push(...programParams({ at: PERF_SOUND + s * SIZE, suffix: l, sections: [`sound${l}`, `mod${l}`, `morph${l}`] }));
  }
  return out;
}
