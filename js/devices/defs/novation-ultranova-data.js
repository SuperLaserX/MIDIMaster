// Novation UltraNova: what each byte of a patch and of the settings is, from the operating system 2.0.00 (H8S), run in an
// emulator of the board (tools/novation/h8/un_board.mjs, un_texts.mjs). Notes: docs/devices/novation-ultranova.md.
//
// A row: [byte, the unit's name, section, card, label, type, help]. Bits: byte + shift / bits / sw (the number of the switch in
// the controller for switches) in the type.

import { named } from '../../core/model/memmap.js';

export const PSIZE = 512;
export const GSIZE = 240;
export const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 2}`;
export const plus = (v) => (v > 0 ? `+${v}` : String(v));

// ------------------------------------------------------------------ the lists, in the unit's words
export const WAVES = ['Sine', 'Triangle', 'Sawtooth', ...range(9, 1).map((i) => `Saw ${10 - i}:${i} PW`), 'PW', 'Square', 'BassCamp', 'Bass_FM', 'EP_Dull', 'EP_Bell', 'Clav', 'DoubReed', 'Retro', 'StrnMch1', 'StrnMch2',
  'Organ_1', 'Organ_2', 'EvilOrg', 'HiStuff', 'Bell_FM1', 'Bell_FM2', 'DigBell1', 'DigBell2', 'DigBell3', 'DigBell4', 'DigiPad', ...range(36, 1).map((i) => `Wavetable ${i}`), 'Audio input left', 'Audio input right'];
export const LFO_WAVES = ['Sine', 'Triangle', 'Sawtooth', 'Square', 'Random S/H', 'Time S/H', 'Piano envelope', ...range(7, 1).map((i) => `Sequence ${i}`), ...range(8, 1).map((i) => `Alternate ${i}`), 'Chromatic', 'Chromatic 16', 'Major',
  'Major 7', 'Minor 7', 'Minor arp 1', 'Minor arp 2', 'Diminished', 'Dec minor', 'Minor 3rd', 'Pedal', '4ths', '4ths x12', '1625 major', '1625 minor', '2511'];
export const FILTERS = ['LP 6 dB, no resonance', 'LP 12 dB', 'LP 18 dB', 'LP 24 dB', 'BP 6 / 6 dB', 'BP 12 / 12 dB', 'BP 6 / 12 dB', 'BP 12 / 6 dB', 'BP 6 / 18 dB', 'BP 18 / 6 dB', 'HP 6 dB, no resonance', 'HP 12 dB', 'HP 18 dB', 'HP 24 dB'];
const DRIVES = named(['Diode', 'Valve', 'Clipper', 'Crossover', 'Rectifier', 'Bit reduction', 'Rate reduction']);
const SYNC = ['Off', '32nd T', '32nd', '16th T', '16th', '8th T', '16th D', '8th', '4th T', '8th D', '4th', '1 + 1/3 beats', '4th D', '2nd', '2 + 2/3 beats', '3 beats', '4 beats', '5 + 1/3 beats', '6 beats', '8 beats', '10 + 2/3 beats', '12 beats',
  '13 + 1/3 beats', '16 beats', '18 beats', '18 + 2/3 beats', '20 beats', '21 + 1/3 beats', '24 beats', '28 beats', '30 beats', '32 beats', '36 beats', '42 beats', '48 beats', '64 beats'];
const GATE_SYNC = ['32nd', '16th T', '32nd D', ...SYNC.slice(4, 20)];
const TOUCH_TRIG = ['Off', ...['restarts it', 'starts it', 'holds it on'].flatMap((x) => range(8, 1).map((i) => `Touch ${i} ${x}`))];
export const SOURCES = ['Direct', 'Modulation wheel', 'Aftertouch', 'Expression pedal', 'Velocity', 'Keyboard', 'LFO 1 +', 'LFO 1 +/-', 'LFO 2 +', 'LFO 2 +/-', 'LFO 3 +', 'LFO 3 +/-', 'Env 1 (amp)', 'Env 2 (filter)', 'Env 3', 'Env 4', 'Env 5', 'Env 6'];
const three = (x) => range(3, 1).map((i) => x.replace('#', i));
export const DESTS = ['Osc 1, 2, 3 pitch', ...three('Osc # pitch'), ...three('Osc # virtual sync'), ...three('Osc # pulse width / index'), ...three('Osc # hardness'), ...three('Osc # level'), 'Noise level', 'Ring mod 1*3 level', 'Ring mod 2*3 level',
  'Filter 1 drive', 'Filter 2 drive', 'Filter 1 frequency', 'Filter 2 frequency', 'Filter 1 resonance', 'Filter 2 resonance', 'Filter balance', ...three('LFO # rate'), 'Env 1 decay', 'Env 2 decay', ...range(5, 1).map((i) => `FX ${i} amount`), 'FX feedback',
  'FX wet level', ...range(4, 1).flatMap((i) => ['rate', 'depth', 'delay', 'feedback'].map((x) => `Chorus ${i} ${x}`)), ...[1, 2].flatMap((i) => ['time', 'feedback'].map((x) => `Delay ${i} ${x}`)), 'EQ bass level', 'EQ bass frequency', 'EQ mid level',
  'EQ mid frequency', 'EQ treble level', 'EQ treble frequency', 'Pan position', 'Vocoder shift', 'Vocoder spread', 'Vocoder resonance'];
export const FX = ['Bypass', 'EQ', 'Compressor 1', 'Compressor 2', 'Distortion 1', 'Distortion 2', 'Delay 1', 'Delay 2', 'Reverb 1', 'Reverb 2', 'Chorus 1', 'Chorus 2', 'Chorus 3', 'Chorus 4', 'Gator'];
export const CATEGORIES = ['None', 'Arp', 'Bass', 'Bell', 'Classic', 'Drum', 'Keyboard', 'Lead', 'Movement', 'Pad', 'Poly', 'SFX', 'String', 'External input', 'Vocoder'];
export const GENRES = ['None', 'Classic', 'D&B / Breaks', 'House', 'Industrial', 'Jazz', 'R&B / Hip hop', 'Rock / Pop', 'Techno', 'Dubstep'];
export const ROOMS = ['Chamber', 'Small room', 'Large room', 'Small hall', 'Large hall', 'Great hall'];
const RATIO = named(['1/1', '4/3', '3/4', '3/2', '2/3', '2/1', '1/2', '3/1', '1/3', '4/1', '1/4', '1/Off', 'Off/1']);
/** The eight tweak knobs: what each number of the list turns, as a controller; 0 nothing, null reserved. 14 and 22 turn the same, as in the OS. */
const CTL_OF_TWEAK = '0 5 8 59 10 15 20 21 22 23 24 25 26 27 30 31 33 34 35 36 37 39 30 43 44 45 46 47 48 49 51 52 53 54 55 56 61 74 71 63 69 83 85 80 84 79 87 73 75 70 72 129 130 131 132 142 143 144 145 146 204 205 200 213 214 209 222 223 218 91 92 93 94 95 226 - - '
  + '262 263 264 267 268 269 270 273 281 283 284 285 287 289 290 291 293 295 296 297 299 301 302 303 308 309 310 320 - ' + range(20).map((i) => 342 + 5 * i).join(' ');
export const TWEAKS = CTL_OF_TWEAK.trim().split(/\s+/).map((x) => (x === '-' ? null : Number(x)));

// ------------------------------------------------------------------ kinds of value
const list = (names, min = 0) => ({ options: names.map((x, i) => [i + min, x]) });
export const T = {
  u: { min: 0, max: 127 }, s: { min: 0, max: 127, format: (v) => plus(v - 64) }, off: { min: 0, max: 127, format: (v) => (v ? String(v) : 'Off') }, on: { options: named(['Off', 'On']) },
  bend: { min: 52, max: 76, format: (v) => `${plus(v - 64)} st` }, semi: { min: 0, max: 127, format: (v) => `${plus(v - 64)} st` }, cents: { min: 14, max: 114, format: (v) => `${plus(v - 64)} ct` },
  osc: { options: range(121).map((v) => [v, v ? `${3 * (v - 1)}°` : 'Free']) }, deg: { min: 0, max: 119, format: (v) => `${3 * v}°` },
  flat: { min: 0, max: 127, format: (v) => (v === 64 ? 'Flat' : plus(v - 64)) }, glide: { min: 52, max: 76, format: (v) => (v === 64 ? 'Off' : `${plus(v - 64)} st`) },
  sustain: { min: 0, max: 127, format: (v) => (v === 127 ? 'Until key off' : String(v)) }, repeat: { min: 0, max: 127, format: (v) => (v === 127 ? 'Until key off' : v ? String(v) : 'Off') },
  trig: list(TOUCH_TRIG), trig8: list(TOUCH_TRIG.slice(0, 9)), sync: list(SYNC), sync20: list(SYNC.slice(0, 20)), wave: list(WAVES), lfo: list(LFO_WAVES), filter: list(FILTERS), drive: { options: DRIVES },
  db: (min, max) => ({ min, max, format: (v) => `${plus(v - 64)} dB` }), ratio: { min: 0, max: 127, format: (v) => `${(1 + v / 10).toFixed(1)}:1` },
  source: { ...list(SOURCES), control: 'list' }, dest: { ...list(DESTS), control: 'list' }, touch: { ...list(['Always', ...range(8, 1).map((i) => `Touch ${i}`)]), control: 'list' },
  sw: (n, names = ['Off', 'On']) => ({ options: named(names), sw: n }), note: { options: range(128).map((v) => [v, noteName(v)]) }, fixed: { options: range(128).map((v) => [v, v ? noteName(v) : 'Off']) },
};
const NOMENU = 'No menu item on the unit. Found in its operating system';
const LEGATO = ['Legato', 'Re-trigger'];

// ------------------------------------------------------------------ the patch
const osc = (n) => {
  const b = 0x21 + 10 * (n - 1), c = `Oscillator ${n}`, u = `O${n}`;
  return [
    [b, `${u}Wave`, 'osc', c, 'Wave', T.wave], [b + 7, `${u}Semi`, 'osc', c, 'Semitones', T.semi], [b + 8, `${u}Cents`, 'osc', c, 'Cents', T.cents], [b + 2, `${u}Pw/Idx`, 'osc', c, 'Pulse width / index', T.s, 'The width of a pulse, or the place in a wavetable'],
    [b + 1, `${u}WTInt`, 'osc', c, 'Wavetable interpolation', T.u, 'How smoothly one wave of a wavetable goes over into the next'], [b + 3, `${u}VSync`, 'osc', c, 'Virtual sync', T.u, 'Multiples of 16 are the musical ones'], [b + 4, `${u}Hard`, 'osc', c, 'Hardness', T.u, 'Lower values take away the high harmonics'],
    [b + 5, `${u}Dense`, 'osc', c, 'Density', T.u, 'Adds copies of the oscillator'], [b + 6, `${u}DnsDtn`, 'osc', c, 'Density detune', T.u], [b + 9, `${u}PtchWh`, 'osc', c, 'Pitch wheel range', T.bend],
  ];
};
const env = (n) => {
  const b = 0x66 + 14 * (n - 1), c = n === 1 ? 'Envelope 1: amp' : n === 2 ? 'Envelope 2: filter' : `Envelope ${n}`, u = ['Amp', 'Flt', 'E3', 'E4', 'E5', 'E6'][n - 1];
  return [
    n < 3 ? [b, `${u}Veloc`, 'env', c, 'Velocity', T.s] : [b, `${u}Delay`, 'env', c, 'Delay', T.u],
    [b + 1, `${u}Att`, 'env', c, 'Attack', T.u], [b + 2, `${u}Dec`, 'env', c, 'Decay', T.u], [b + 3, `${u}Sus`, 'env', c, 'Sustain', T.u], [b + 4, `${u}Rel`, 'env', c, 'Release', T.u],
    [b + 11, `${u}AtSlp`, 'env', c, 'Attack slope', T.u], [b + 12, `${u}DcSlp`, 'env', c, 'Decay slope', T.u],
    [b + 5, n < 3 ? `${u}SusRt` : `${u}SusRat`, 'env', c, 'Sustain rate', T.flat, 'Flat holds the level. Below 0 it falls, above 0 it rises'], [b + 6, n < 3 ? `${u}SusTm` : `${u}SusTim`, 'env', c, 'Sustain time', T.sustain],
    [b + 7, n < 3 ? `${u}Rept` : `${u}Repeat`, 'env', c, 'Repeats', T.repeat, 'How many times the first part of the envelope plays again'],
    [b + 8, n < 3 ? `${u}AttTk` : `${u}AttTrk`, 'env', c, 'Attack by key', T.s], [b + 9, n < 3 ? `${u}DecTk` : `${u}DecTrk`, 'env', c, 'Decay by key', T.s], [b + 10, n < 3 ? `${u}LvlTk` : `${u}LvlTrk`, 'env', c, 'Level by key', T.s],
    [b + 13, `${u}TTrig`, 'env', c, 'Touch trigger', n === 1 ? T.trig8 : T.trig, 'What touching a knob does to this envelope'], [0x63, `${u}Mtrig`, 'env', c, 'New note', { ...T.sw(n - 1, LEGATO), shift: n - 1 }, 'For notes played legato'],
  ];
};
const lfo = (n) => {
  const b = 0xba + 9 * (n - 1), c = `LFO ${n}`, u = `L${n}`, f = b + 8, sw = 6 + 5 * (n - 1);
  return [
    [b, `${u}Wave`, 'lfo', c, 'Wave', T.lfo], [b + 6, `${u}Rate`, 'lfo', c, 'Rate', T.u], [b + 7, `${u}RSync`, 'lfo', c, 'Rate sync', T.sync, 'Off: Rate sets the speed'], [b + 1, `${u}Phase`, 'lfo', c, 'Phase', T.deg, 'Used when Key sync is on'],
    [b + 2, `${u}Slew`, 'lfo', c, 'Slew', T.off], [b + 4, `${u}Delay`, 'lfo', c, 'Fade time', T.u], [b + 5, `${u}DSync`, 'lfo', c, 'Fade time sync', T.sync, 'Off: Fade time sets it'], [f, `${u}InOut`, 'lfo', c, 'Fade', { options: named(['Fade in', 'Fade out', 'Gate in', 'Gate out']), shift: 4, bits: 2, two: n - 1 }],
    [f, `${u}DTrig`, 'lfo', c, 'Fade at a new note', { ...T.sw(sw + 3, LEGATO), shift: 3 }], [f, `${u}KSync`, 'lfo', c, 'Key sync', { ...T.sw(sw + 1), shift: 1 }], [f, `${u}Comn`, 'lfo', c, 'Common to all voices', { ...T.sw(sw + 2), shift: 2 }],
    [f, `${u}OneSht`, 'lfo', c, 'One shot', { ...T.sw(sw), shift: 0 }],
  ];
};
const chorus = (n) => {
  const b = 0x10b + 6 * (n - 1), c = `Chorus ${n}`, u = `Ch${n}`;
  return [[b, `${u}Type`, 'fx', c, 'Type', { options: named(['Phaser', 'Chorus']) }], [b + 1, `${u}Rate`, 'fx', c, 'Rate', T.u], [b + 2, `${u}Sync`, 'fx', c, 'Rate sync', T.sync, 'Off: Rate sets the speed'], [b + 3, `${u}Fbck`, 'fx', c, 'Feedback', T.s],
    [b + 4, `${u}Depth`, 'fx', c, 'Depth', T.u], [b + 5, `${u}Delay`, 'fx', c, 'Delay', T.u]];
};
const delay = (n) => {
  const b = 0xf9 + 6 * (n - 1), c = `Delay ${n}`, u = `Dly${n}`;
  return [[b, `${u}Time`, 'fx', c, 'Time', T.u], [b + 1, `${u}Sync`, 'fx', c, 'Time sync', T.sync20, 'Off: Time sets it'], [b + 2, `${u}Fbck`, 'fx', c, 'Feedback', T.u], [b + 3, `${u}Wdth`, 'fx', c, 'Width', T.u], [b + 4, `${u}L/R`, 'fx', c, 'Left / right ratio', { options: RATIO }],
    [b + 5, `${u}Slew`, 'fx', c, 'Slew', T.off]];
};
const comp = (n) => {
  const b = 0xe7 + 6 * (n - 1), c = `Compressor ${n}`, u = `C${n}`;
  return [[b, `${u}Ratio`, 'fx', c, 'Ratio', T.ratio], [b + 1, `${u}Thrsh`, 'fx', c, 'Threshold', T.db(4, 64)], [b + 2, `${u}Attack`, 'fx', c, 'Attack', T.u], [b + 3, `${u}Rel`, 'fx', c, 'Release', T.u], [b + 4, `${u}Hold`, 'fx', c, 'Hold', T.u], [b + 5, `${u}Gain`, 'fx', c, 'Gain', T.u]];
};
const dist = (n) => {
  const b = 0xf3 + 3 * (n - 1), c = `Distortion ${n}`, u = `Dst${n}`;
  return [[b, `${u}Type`, 'fx', c, 'Type', T.drive], [b + 1, `${u}Comp`, 'fx', c, 'Compensation', T.u], [b + 2, `${u}Lvl`, 'fx', c, 'Level', T.db(52, 76), NOMENU]];
};
const reverb = (n) => { const b = 0x105 + 3 * (n - 1), c = `Reverb ${n}`; return [[b, `Rvb${n}Type`, 'fx', c, 'Type', list(ROOMS)], [b + 1, `Rvb${n}Dec`, 'fx', c, 'Decay', T.u]]; };

export const SLOTS = 20;
export const ROWS = [
  ...osc(1), ...osc(2), ...osc(3),
  [0x1c, 'MVibRate', 'osc', 'All oscillators', 'Vibrato rate', T.u, 'The vibrato of the modulation wheel'], [0x1d, 'ModVib', 'osc', 'All oscillators', 'Vibrato by the wheel', T.u], [0x1e, 'OscDrift', 'osc', 'All oscillators', 'Drift', T.u],
  [0x1f, 'OscPhase', 'osc', 'All oscillators', 'Start phase', T.osc], [0x20, 'FixNote', 'osc', 'All oscillators', 'Fixed note', T.fixed, 'All keys play this note'], [0x45, 'NoiseTyp', 'osc', 'All oscillators', 'Noise type', list(['White', 'High', 'Band', 'High + band'])],
  [0x3f, 'O1Level', 'mix', 'Mixer', 'Oscillator 1', T.u], [0x40, 'O2Level', 'mix', 'Mixer', 'Oscillator 2', T.u], [0x41, 'O3Level', 'mix', 'Mixer', 'Oscillator 3', T.u], [0x42, 'RM1*3Lvl', 'mix', 'Mixer', 'Ring modulator 1*3', T.u],
  [0x43, 'RM2*3Lvl', 'mix', 'Mixer', 'Ring modulator 2*3', T.u], [0x44, 'NoiseLvl', 'mix', 'Mixer', 'Noise', T.u], [0x46, 'PreFXLvl', 'mix', 'Mixer', 'Level before the effects', T.db(52, 82)], [0x47, 'PstFXLvl', 'mix', 'Mixer', 'Level after the effects', T.db(52, 76)],
  [0x49, 'FRouting', 'mix', 'Both filters', 'Routing', list(['Bypass', 'Single', 'Series', 'Parallel', 'Parallel 2', 'Drum'])], [0x4a, 'FBalance', 'mix', 'Both filters', 'Balance', T.s], [0x4b, 'FreqLink', 'mix', 'Both filters', 'Frequency link', { ...T.sw(21), shift: 0 }, 'On: the frequency of filter 2 is a distance from that of filter 1'],
  [0x4b, 'ResLink', 'mix', 'Both filters', 'Resonance link', { ...T.sw(22), shift: 1 }, 'On: both filters take the resonance of filter 1'],
  ...[1, 2].flatMap((n) => {
    const c = `Filter ${n}`, u = `F${n}`, b = 0x4c + 8 * (n - 1);
    return [[b + 2, `${u}Type`, 'mix', c, 'Type', T.filter], [b + 3, `${u}Freq`, 'mix', c, 'Frequency', n === 1 ? T.u : { ...T.u, link: true }], [b + 5, `${u}Res`, 'mix', c, 'Resonance', n === 1 ? T.u : { ...T.u, both: true }], [b + 6, `${u}QNorm`, 'mix', c, 'Q normalise', T.u, 'How much the level falls when the resonance goes up'],
      [b + 7, `${u}Env2`, 'mix', c, 'Envelope 2', T.s], [b + 4, `${u}Track`, 'mix', c, 'Key track', T.u], [b, `${u}DAmnt`, 'mix', c, 'Drive', T.u], [b + 1, `${u}DType`, 'mix', c, 'Drive type', T.drive]];
  }),
  ...range(6, 1).flatMap(env), [0x64, 'LvlTkNte', 'env', 'All envelopes', 'Level by key, centre', T.note, 'Level by key works above and below this note'],
  ...lfo(1), ...lfo(2), ...lfo(3),
  ...range(SLOTS).flatMap((i) => {
    const b = 0x146 + 5 * i, row = String(i + 1);
    return [[b, 'Source1', 'mod', 'Modulation matrix', 'Source 1', T.source, '', row], [b + 1, 'Source2', 'mod', 'Modulation matrix', 'Source 2', T.source, 'Multiplies source 1. Direct: no change', row], [b + 2, 'TouchSel', 'mod', 'Modulation matrix', 'Works', T.touch, 'Always, or only while a knob is touched', row],
      [b + 3, 'Depth', 'mod', 'Modulation matrix', 'Depth', T.s, '', row], [b + 4, 'Destin', 'mod', 'Modulation matrix', 'Destination', T.dest, '', row]];
  }),
  [0x15, 'PolyMode', 'voice', 'Voice', 'Mode', list(['Mono', 'Mono, auto-glide', 'Poly 1', 'Poly 2', 'Mono 2']), 'Mono, auto-glide: it glides only between notes played legato. Poly 1 adds a voice when a key is played again, Poly 2 does not. Mono 2 starts the envelopes at each note'], [0x1a, 'Unison', 'voice', 'Voice', 'Unison voices', list(['Off', '2', '3', '4'])], [0x1b, 'UnDetune', 'voice', 'Voice', 'Unison detune', T.u],
  [0x16, 'PortTime', 'voice', 'Voice', 'Portamento time', T.off], [0x18, 'PortMode', 'voice', 'Voice', 'Portamento curve', list(['Exponential', 'Linear'])], [0x17, 'PreGlide', 'voice', 'Voice', 'Pre-glide', T.glide, 'Each note starts this far from its pitch, for the time of Portamento time. Off: portamento from note to note'],
  [0x19, '', 'voice', 'Voice', 'Keyboard octave', { min: 0, max: 127, octave: true }],
  [0x130, 'On/Off', 'voice', 'Arpeggiator', 'Arpeggiator', { ...T.sw(23), shift: 0 }], [0x134, 'ArpMode', 'voice', 'Arpeggiator', 'Mode', list(['Up', 'Down', 'Up-down 1', 'Up-down 2', 'As played', 'Random', 'Chord'])], [0x135, 'ArpPatt', 'voice', 'Arpeggiator', 'Pattern', list(range(33, 1).map(String))],
  [0x131, 'ArpOctve', 'voice', 'Arpeggiator', 'Octaves', list(range(8, 1).map(String))], [0x132, 'ArpSync', 'voice', 'Arpeggiator', 'Rate', list(SYNC.slice(1, 20))], [0x133, 'ArpGTime', 'voice', 'Arpeggiator', 'Gate time', T.u], [0x137, 'ArpSwing', 'voice', 'Arpeggiator', 'Swing', T.u, NOMENU],
  [0x136, 'ArpVel', 'voice', 'Arpeggiator', 'Velocity', { options: named(['From the keys', 'From the pattern']) }, 'The unit shows Off and On'], [0x130, 'ArpKSync', 'voice', 'Arpeggiator', 'Key sync', { ...T.sw(24), shift: 1 }], [0x130, 'Latch', 'voice', 'Arpeggiator', 'Latch', { ...T.sw(25), shift: 2 }],
  [0x142, 'Chord', 'voice', 'Chord', 'Chord', { ...T.on, shift: 0, bits: 1 }, 'One key plays the chord'], [0x141, 'Transpose', 'voice', 'Chord', 'Transpose', { min: 53, max: 75, format: (v) => `${plus(v - 64)} st` }],
  [0x1e6, '', 'voice', 'Chord', 'Notes', { options: range(11).map((v) => [v, v ? String(v) : 'None']) }],
  ...range(9, 1).map((i) => [0x1e6 + i, '', 'voice', 'Chord', `Note ${i + 1}`, { min: 0, max: 127, format: (v) => `${plus(v)} st`, chord: i }, 'Semitones above the lowest note']),
  [0x1b2, 'ClockBPM', 'voice', 'Tempo', 'Tempo', { min: 40, max: 250, format: (v) => `${v} BPM`, pair: true }],
  [0xd5, 'Routing', 'fx', 'Effects', 'Routing', { ...list(['1+2+3+4+5', '1 > (2+3+4+5)', '1 > 2 > (3+4+5)', '1 > 2 > 3 > (4+5)', '1 > 2 > 3 > 4 > 5', '1 > 2, with 3+4+5', '1 > 2 > 3, with 4+5', '1 > 2 > 3 > 4, with 5']) }, '+ side by side, > one after the other'],
  [0x48, 'FXWetLvl', 'fx', 'Effects', 'Wet level', T.u], [0xd6, 'FXFedbck', 'fx', 'Effects', 'Feedback', T.u],
  ...range(5).flatMap((i) => [[0xd7 + i, `Slot${i + 1}FX`, 'fx', 'Slots', `Slot ${i + 1}`, list(FX)], [0xdc + i, `FX${i + 1}Amnt`, 'fx', 'Slots', `Slot ${i + 1} amount`, T.u]]),
  [0x5c, 'PanPosn', 'fx', 'Pan', 'Position', T.s], [0x5f, 'PanDepth', 'fx', 'Pan', 'Depth', T.u], [0x5d, 'PanRate', 'fx', 'Pan', 'Rate', T.u], [0x5e, 'PanSync', 'fx', 'Pan', 'Rate sync', T.sync, 'Off: Rate sets the speed'],
  [0xe2, 'EQBasLvl', 'fx', 'EQ', 'Bass level', T.s], [0xe1, 'EQBasFrq', 'fx', 'EQ', 'Bass frequency', T.u], [0xe4, 'EQMidLvl', 'fx', 'EQ', 'Mid level', T.s], [0xe3, 'EQMidFrq', 'fx', 'EQ', 'Mid frequency', T.u], [0xe6, 'EQTrbLvl', 'fx', 'EQ', 'Treble level', T.s], [0xe5, 'EQTrbFrq', 'fx', 'EQ', 'Treble frequency', T.u],
  ...comp(1), ...comp(2), ...dist(1), ...dist(2), ...delay(1), ...delay(2), ...reverb(1), ...reverb(2), ...range(4, 1).flatMap(chorus),
  [0x123, 'GtOn/Off', 'gate', 'Gator', 'Gator', { ...T.sw(26), shift: 0 }, 'It is heard only when an effect slot holds the Gator'], [0x125, 'GtMode', 'gate', 'Gator', 'Mode', list(['Mono 16', 'Mono alternate 1', 'Mono alternate 2', 'Stereo 16', 'Stereo alternate 1', 'Stereo alternate 2'])],
  [0x124, 'GtRSync', 'gate', 'Gator', 'Rate', list(GATE_SYNC, 4)], [0x127, 'GtSlew', 'gate', 'Gator', 'Slew', T.u], [0x128, 'GtHold', 'gate', 'Gator', 'Hold', T.u], [0x129, 'GtL/RDel', 'gate', 'Gator', 'Left / right delay', T.s], [0x126, '', 'gate', 'Gator', 'Level', T.u, NOMENU],
  [0x123, 'GtKSync', 'gate', 'Gator', 'Key sync', { ...T.sw(27), shift: 1 }], [0x123, 'GtLatch', 'gate', 'Gator', 'Latch', { ...T.sw(28), shift: 2 }],
  ...range(32).map((i) => [0x1b6 + (i >> 1), '', 'gate', 'Gator pattern', `Step ${i + 1}`, { min: 0, max: 7, shift: 3 * (i & 1), bits: 3, step: i }]),
  [0x12a, 'On/Off', 'voc', 'Vocoder', 'Vocoder', { ...T.sw(29), shift: 0 }], [0x13a, 'VocodLvl', 'voc', 'Vocoder', 'Vocoder level', T.u], [0x13b, 'CarriLvl', 'voc', 'Vocoder', 'Carrier level', T.u, 'The synth sound without the vocoder'],
  [0x13c, 'ModulLvl', 'voc', 'Vocoder', 'Modulator level', T.u, 'The voice without the vocoder'], [0x12b, 'Balance', 'voc', 'Vocoder', 'Balance', { ...T.u, format: (v) => (v < 64 ? `Vocoder ${v}, carrier ${64 - v}` : `Vocoder ${127 - v}, modulator ${v - 64}`) }, NOMENU],
  [0x12c, 'Width', 'voc', 'Vocoder', 'Width', T.u], [0x12e, 'Shift', 'voc', 'Vocoder', 'Shift', T.s], [0x12f, 'Spread', 'voc', 'Vocoder', 'Spread', T.s], [0x13d, 'Resonate', 'voc', 'Vocoder', 'Resonance', T.u], [0x13e, 'Decay', 'voc', 'Vocoder', 'Decay', T.u],
  [0x12a, 'Freeze', 'voc', 'Vocoder', 'Freeze', { ...T.sw(31), shift: 2 }, 'Holds the last sound of the voice'], [0x12a, 'Mode', 'voc', 'Vocoder', 'Mode', { ...T.sw(32, ['Normal', 'All at maximum']), shift: 3 }],
  [0x12d, 'SibLevel', 'voc', 'Sibilance and gate', 'Sibilance level', T.u], [0x12a, 'SibType', 'voc', 'Sibilance and gate', 'Sibilance type', { ...T.sw(30, ['High pass', 'Noise']), shift: 1 }], [0x13f, 'GateThr', 'voc', 'Sibilance and gate', 'Gate threshold', { min: 0, max: 96, format: (v) => `${v - 96} dB` }],
  [0x140, 'GateRel', 'voc', 'Sibilance and gate', 'Gate release', T.u],
];

// ------------------------------------------------------------------ the settings
const inGain = { min: 21, max: 97, format: (v) => (v === 21 ? 'Off' : `${plus(v - 32)} dB`) };
export const GLOBALS = [
  [0x02, 'Protect', 'MIDI', 'Memory protect', T.on, 'On: the unit stores nothing'], [0x06, 'MidiChan', 'MIDI', 'MIDI channel', { options: range(16).map((i) => [i, String(i + 1)]) }], [0x13, 'MidiOut', 'MIDI', 'MIDI OUT', T.on, 'Off: the unit sends and answers over USB only'],
  [0x12, '', 'MIDI', 'MIDI IN', { min: 0, max: 127, readOnly: true, format: (v) => (v === 1 ? 'To the synth' : `Value ${v}`) }, 'No menu item on the unit'], [0x17, 'Arp Midi Config', 'MIDI', 'Arpeggiator and MIDI', { options: named(['MIDI IN plays the arpeggiator', 'The arpeggiator plays MIDI OUT']) }],
  [0x0d, 'ClockSource', 'MIDI', 'Clock source', list(['Auto', 'Internal', 'External, automatic', 'MIDI', 'USB'])],
  [0x08, 'TuneCent', 'Keyboard', 'Tune', T.cents], [0x09, 'Transpse', 'Keyboard', 'Transpose', { min: 40, max: 88, format: (v) => `${plus(v - 64)} st` }], [0x0a, 'KbdVel', 'Keyboard', 'Velocity', { options: range(128).map((v) => [v, v < 7 ? `Curve ${v + 1}` : `Fixed ${v}`]) }],
  [0x0b, 'VelResp', 'Keyboard', 'Velocity response', list(['Soft', 'Medium', 'Hard'])], [0x10, 'FootSwth', 'Keyboard', 'Foot switch', list(['Automatic', 'Normally open', 'Normally closed'])], [0x11, 'Touch/Filter', 'Keyboard', 'Touch / Filter knob', { options: named(['Set by the patch', 'Always the filter']) }],
  [0x16, 'WheelLights', 'Keyboard', 'Wheel lights', list(['Off', 'On', 'Dynamic'])],
  [0x22, 'In12Link', 'Audio inputs', 'Inputs', { options: named(['Independent', 'Stereo']) }], [0x1e, 'In1Gain', 'Audio inputs', 'Input 1 gain', inGain], [0x1f, 'In2Gain', 'Audio inputs', 'Input 2 gain', inGain], [0x20, 'In1~FX', 'Audio inputs', 'Input 1 to the effects', T.u], [0x21, 'In2~FX', 'Audio inputs', 'Input 2 to the effects', T.u],
  [0x23, 'Synth', 'Outputs 1+2', 'Synth', T.u], [0x24, 'Input1', 'Outputs 1+2', 'Input 1', T.u], [0x25, 'Input2', 'Outputs 1+2', 'Input 2', T.u], [0x26, 'Mode', 'Outputs 1+2', 'Recorded over USB', list(['Synth', 'Inputs', 'Synth and inputs'])],
  [0x27, 'Synth', 'Outputs 3+4', 'Synth', T.u], [0x28, 'Input1', 'Outputs 3+4', 'Input 1', T.u], [0x29, 'Input2', 'Outputs 3+4', 'Input 2', T.u], [0x2a, 'Level', 'Outputs 3+4', 'Level', T.u], [0x2b, 'Balance(Host3+4/Synth+Inps)', 'Outputs 3+4', 'Balance', T.s, 'Below 0: more of the computer. Above 0: more of the synth and the inputs'],
  [0x2c, 'HeadPhones', 'Headphones and digital', 'Headphones', { options: named(['Own level and balance', 'As the master volume, 1+2 only']) }], [0x2d, 'Level', 'Headphones and digital', 'Level', T.u], [0x2e, 'Balance 1+2/3+4', 'Headphones and digital', 'Balance 1+2 / 3+4', T.s],
  [0x2f, 'SPDIF', 'Headphones and digital', 'S/PDIF output', T.on], [0x14, 'DfltRate', 'Headphones and digital', 'Sample rate without a computer', { options: named(['44.1 kHz', '48 kHz']) }],
];

/** Patch byte -> its controller: below 80h a CC, from 80h NRPN (number - 80h). Runs of [first byte, last byte, first controller]. */
const CTL_RUNS = [[2, 0x11, 0x1c2], [0x12, 0x13, 0x1c0], [0x14, 0x14, 0x1d4], [0x15, 0x15, 3], [0x16, 0x16, 5], [0x17, 0x17, 9], [0x18, 0x1b, 0xc], [0x1c, 0x1d, 0x4c], [0x1e, 0x2d, 0x10], [0x2e, 0x32, 0x21], [0x33, 0x47, 0x27], [0x48, 0x48, 8], [0x49, 0x4c, 0x3c],
  [0x4d, 0x4d, 0x41], [0x4e, 0x4e, 0x44], [0x4f, 0x4f, 0x4a], [0x50, 0x50, 0x45], [0x51, 0x51, 0x47], [0x52, 0x5b, 0x4e], [0x5c, 0x5c, 0xa], [0x5d, 0x5f, 0x58], [0x60, 0x66, 0x66], [0x67, 0x67, 0x49], [0x68, 0x68, 0x4b], [0x69, 0x69, 0x46], [0x6a, 0x6a, 0x48],
  [0x6b, 0x73, 0x6d], [0x74, 0xdb, 0x80], [0xdc, 0xe0, 0x5b], [0xe1, 0xf2, 0xe8], [0xf3, 0x1b2, 0x100]];
export const CTL = new Map(CTL_RUNS.flatMap(([a, e, c]) => range(e - a + 1).map((i) => [a + i, c + i])));
export const BYTE = new Map([...CTL].map(([b, c]) => [c, b]));
/** Bytes the OS never reads: kept as they are, not shown. */
export const UNUSED = [0x60, 0x61, 0x62, 0x65, 0xbd, 0xc6, 0xcf, 0x107, 0x10a, 0x138, 0x139, 0x143, 0x144, 0x145, ...range(8, 0x1aa)];
