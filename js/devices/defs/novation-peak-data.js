// Novation Peak and Summit: what each byte of a patch and of the settings is, from their operating systems (Peak 2.0, Summit
// 2.3.2), run in an emulator (tools/novation/m3/peak_emu.py). Notes: docs/devices/novation-peak.md, novation-summit.md.
//
// A row: [byte, the unit's name, section, card, label, type, address, help]. The address: 'c7' = CC 7, 'w14' = CC 14 for the upper
// seven bits of an 8-bit value (its lowest bit is in the next byte), 'n3.5' = NRPN 3:5, null = only with a whole patch.

import { named } from '../../core/model/memmap.js';

export const PSIZE = 512;
export const MSIZE = 1024;
export const GSIZE = 512;
export const range = (n, from = 0) => Array.from({ length: n }, (_, i) => i + from);
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const noteName = (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 2}`;
export const plus = (v) => (v > 0 ? `+${v}` : String(v));

// ------------------------------------------------------------------ the lists
export const WAVES = ['Sine', 'Triangle', 'Sawtooth', 'Pulse', 'More'];
export const MORE = ['BS sine', 'Random', 'Zing', 'Tubey', 'Octaves', 'Wobbler', 'Chords', 'Didgery', 'Harsh', 'Organ', 'E.Piano', 'VoxOooEe', 'VoxYahEe', 'Winds', 'SoftClav', 'String', 'BassOrgn', 'Acid', 'Buzzy', 'Carousel', 'Choral', 'Climbing', 'CoinFlip',
  'Deep', 'Dub', 'Eee', 'Eris', 'Flame', 'Further', 'GlassSaw', 'Glassy', 'Granular', 'Grime', 'Grow', 'Heavy', 'Hedge', 'Hungry', 'Ladders', 'Lead', 'Modeling', 'Modem', 'Monster', 'Screech', 'SeaBase', 'Shmorgan', 'Spirals', 'Steel', 'Sunrise', 'Swell',
  'Thicker', 'Thinner', 'Tides', 'Tokyo', 'Tops', 'V.Chord', 'Variance', 'Vocaloid', 'Vowelled', 'WeirdVox', 'Yeah', ...range(10, 1).map((i) => `User ${i}`)];
export const LFO_WAVES = ['Triangle', 'Sawtooth', 'Square', 'Random S/H'];
export const SYNC = ['64 beats', '48 beats', '42 beats', '36 beats', '32 beats', '30 beats', '28 beats', '24 beats', '21 + 1/3 beats', '20 beats', '18 + 2/3 beats', '18 beats', '16 beats', '13 + 1/3 beats', '12 beats', '10 + 2/3 beats', '8 beats', '6 beats',
  '5 + 1/3 beats', '4 beats', '3 beats', '2 + 2/3 beats', '2nd', '4th D', '1 + 1/3 beats', '4th', '8th D', '4th T', '8th', '16th D', '8th T', '16th', '16th T', '32nd', '32nd T'];
const BEATS = [...SYNC].reverse().slice(0, 28);
export const SOURCES = ['Direct', 'Modulation wheel', 'Aftertouch', 'Expression pedal 1', 'Breath / pedal 2', 'Velocity', 'Keyboard', 'LFO 1 +', 'LFO 1 +/-', 'LFO 2 +', 'LFO 2 +/-', 'Amp envelope', 'Mod envelope 1', 'Mod envelope 2', 'Animate 1', 'Animate 2', 'CV +/-', 'LFO 3 +',
  'LFO 3 +/-', 'LFO 4 +', 'LFO 4 +/-', 'Bend wheel +', 'Bend wheel -', 'Noise'];
const FX_SOURCES = [0, 1, 2, 3, 4, 5, 6, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23].map((i) => SOURCES[i]);
const three = (x) => range(3, 1).map((i) => x.replace('#', i));
const adr = (x, list) => list.map((y) => `${x} ${y}`);
export const FREE_DEST = 37;
const dests = (summit) => ['Osc 1, 2, 3 pitch', ...three('Osc # pitch'), ...three('Osc # virtual sync'), ...three('Osc # shape'), ...three('Osc # level'), 'Noise level', 'Ring mod level', 'VCA level', 'Filter drive', 'Filter post drive', 'Filter frequency', 'Filter resonance', 'LFO 1 rate', 'LFO 2 rate',
  ...adr('Amp env', ['attack', 'decay', 'release']), ...adr('Mod env 1', ['attack', 'decay', 'release']), ...adr('Mod env 2', ['attack', 'decay', 'release']), 'FM osc 1 to osc 2', 'FM osc 2 to osc 3', 'FM osc 3 to osc 1', 'FM noise to osc 1', 'Osc 3 to filter frequency', 'Noise to filter frequency',
  summit ? 'Filter frequency separation' : 'Not used', 'Pan position', 'Osc 1, 2, 3 shape', ...adr('Amp env', ['delay', 'hold', 'sustain']), ...adr('Mod env 1', ['delay', 'hold', 'sustain']), ...adr('Mod env 2', ['delay', 'hold', 'sustain'])];
const FX_DESTS = ['Distortion level', 'Chorus level', 'Chorus rate', 'Chorus depth', 'Chorus feedback', 'Delay level', 'Delay time', 'Delay feedback', 'Reverb level', 'Reverb time', 'Reverb low damp', 'Reverb high damp', 'Reverb size', 'Reverb low pass', 'Reverb high pass', 'Delay slew rate', 'Delay low damp',
  'Delay high damp', 'Delay width', 'Delay ratio', 'LFO 3 rate', 'LFO 4 rate', 'Noise low pass', 'Noise high pass'];
export const CATEGORIES = ['None', 'Arp', 'Bass', 'Bell', 'Classic', 'Drum / Percussion', 'Keyboard', 'Lead', 'Motion', 'Pad', 'Poly', 'SFX', 'String', 'User 1', 'User 2'];
export const GENRES = ['None', 'Classic', 'D&B / Breaks', 'House', 'Industrial', 'Jazz', 'R&B / Hip hop', 'Rock / Pop', 'Techno', 'Dubstep'];
export const ARPS = ['Up', 'Down', 'Up-Down 1', 'Up-Down 2', 'Played', 'Random', 'Chord 1', 'Chord 2'];

// ------------------------------------------------------------------ kinds of value
const list = (names, min = 0) => ({ options: names.map((x, i) => [i + min, x]) });
const shown = (min, max, format) => ({ min, max, format });
/** Coarse in tenths of a semitone as the display of the unit rounds it: some steps show the same text, some leave one out. */
const SAME = [20, 31, 42, 53, 63, 74, 85, 95, 106, 117, 128, 139, 150, 161, 171, 182, 193, 203, 214, 225, 236], LEFT_OUT = [19, 54, 89, 170, 202, 239];
const tenths = (v) => v - 120 - SAME.filter((x) => x <= v).length + LEFT_OUT.filter((x) => x <= v).length;
const T = {
  u: { min: 0, max: 127 }, s: shown(0, 127, (v) => plus(v - 64)), on: { options: named(['Off', 'On']) }, off: shown(0, 127, (v) => (v ? String(v) : 'Off')),
  wide: { min: 0, max: 255, fine: true }, wides: { min: 0, max: 255, fine: true, format: (v) => plus(v - 128) }, cents: { min: 28, max: 228, fine: true, format: (v) => `${plus(v - 128)} ct` },
  coarse: { min: 0, max: 255, fine: true, format: (v) => `${plus(tenths(v) / 10)} st` }, bpm: { min: 40, max: 240, fine: true, format: (v) => `${v} BPM` },
  bend: shown(40, 88, (v) => `${plus(v - 64)} st`), pre: shown(52, 76, (v) => (v === 64 ? 'Off' : `${plus(v - 64)} st`)), octave: shown(61, 67, (v) => plus(v - 64)), foot: list(["16'", "8'", "4'", "2'"], 63),
  wave: list(WAVES), more: { ...list(MORE, 4), control: 'list' }, fixed: { options: range(89).map((v) => [v, v ? noteName(v - 1) : 'Off']) }, note: { options: range(128).map((v) => [v, noteName(v)]) },
  phase: { options: range(121).map((v) => [v, v ? `${3 * (v - 1)}°` : 'Free']) }, rep: shown(0, 127, (v) => (v === 127 ? 'Always' : v ? String(v) : 'Off')), rep1: shown(1, 127, (v) => (v === 127 ? 'Always' : String(v))),
  trig: list(['Legato', 'Re-trigger']), sync: list(SYNC), sync3: list(['Off', ...SYNC]), beats: list(BEATS), beats19: list(BEATS.slice(0, 19)), lfo: list(LFO_WAVES), pct: shown(10, 100, (v) => `${v}%`), swing: { min: 20, max: 80 },
  source: { ...list(SOURCES), control: 'list' }, fxsource: { ...list(FX_SOURCES), control: 'list' }, fxdest: { ...list(FX_DESTS), control: 'list' }, num: (n) => ({ options: range(n).map((v) => [v, String(v + 1)]) }), table: { options: range(17).map((v) => [v, v ? `Table ${v}` : 'Equal']) },
};

// ------------------------------------------------------------------ the patch
const hx = (b) => b.toString(16).padStart(3, '0');
const osc = (n) => {
  const b = [0x30, 0x45, 0x5a][n - 1], g = `Oscillator ${n}`, u = `O${n}`, r = 14 + 9 * (n - 1);
  const [cr, cw, cme, cs, cm1, cl1, cv] = [[3, 14, 9, 12, 119, 33, 34], [37, 17, 38, 39, 40, 41, 42], [65, 20, 43, 71, 72, 73, 44]][n - 1];
  return [
    [b + 8, 'Wave', 'osc', g, 'Wave', T.wave, `n0.${r}`], [b + 9, 'WaveMore', 'osc', g, 'More waves', T.more, `n0.${r + 1}`, 'Used while Wave is More. User 1-10 are on the Wavetables page'],
    [b, `${u}Range`, 'osc', g, 'Range', T.foot, `c${cr}`], [b + 1, `${u}Coarse`, 'osc', g, 'Coarse', T.coarse, `w${cw}`], [b + 3, `${u}Fine`, 'osc', g, 'Fine', T.cents, `w${cw + 1}`],
    [b + 5, `${u}ME2Pitch`, 'osc', g, 'Pitch by mod envelope 2', T.s, `c${cme}`], [b + 6, `${u}L2Pitch`, 'osc', g, 'Pitch by LFO 2', T.wides, `w${cw + 2}`],
    [b + 11, `${u}Shape`, 'osc', g, 'Shape', T.s, `c${cs}`, 'The width of a pulse, the form of the other waves, the place in a wavetable'], [b + 12, `${u}ME1Shape`, 'osc', g, 'Shape by mod envelope 1', T.s, `c${cm1}`], [b + 13, `${u}L1Shape`, 'osc', g, 'Shape by LFO 1', T.s, `c${cl1}`],
    [b + 14, 'Vsync', 'osc', g, 'Virtual sync', T.u, `c${cv}`], [b + 15, 'SawDense', 'osc', g, 'Saw density', T.u, `n0.${r + 3}`, 'Adds copies of a sawtooth'], [b + 16, 'DenseDet', 'osc', g, 'Saw density detune', T.u, `n0.${r + 4}`],
    [b + 17, 'FixedNote', 'osc', g, 'Fixed note', T.fixed, `n0.${r + 5}`], [b + 18, 'BendRange', 'osc', g, 'Bend range', T.bend, `n0.${r + 6}`],
  ];
};
const env = (n, summit) => {
  const g = ['Amp envelope', 'Mod envelope 1', 'Mod envelope 2'][n], cc = [[86, 87, 88, 89], [90, 91, 92, 93], [94, 95, 117, 103]][n], r = [55, 60, 64][n], u = ['Amp', 'ME1', 'ME2'][n], at = [0x92, 0x9b, 0xa3][n];
  return [
    [0x17a + n, 'Delay', 'env', g, 'Delay', T.u, `n25.${30 + n}`], [at, `${u}Attack`, 'env', g, 'Attack', T.u, `c${cc[0]}`], [at + 1, `${u}Decay`, 'env', g, 'Decay', T.u, `c${cc[1]}`], [at + 2, `${u}Sustain`, 'env', g, 'Sustain', T.u, `c${cc[2]}`], [at + 3, `${u}Release`, 'env', g, 'Release', T.u, `c${cc[3]}`],
    [at + 6, 'HoldTime', 'env', g, 'Hold time', T.u, `n0.${r + 2}`, 'How long it stays at the top after the attack'], [at + 4, 'Velocity', 'env', g, 'Velocity', T.s, `n0.${r}`], [at + 5, 'MonoTrig', 'env', g, 'Trigger in mono modes', T.trig, `n0.${r + 1}`],
    ...(summit ? [[0x177 + n, 'Loop', 'env', g, 'Loop', T.on, `n25.${27 + n}`], [at + 7, 'Repeats', 'env', g, 'Loop: repeats', T.rep1, `n0.${r + 3}`]] : [[at + 7, 'Repeats', 'env', g, 'Loop: repeats', T.rep, `n0.${r + 3}`, 'Attack, hold and decay again. On the panel this is Loop']]),
  ];
};
const lfo = (n) => {
  const b = 0xab + 14 * (n - 1), g = `LFO ${n}`, r = n === 1 ? 68 : 77, cc = n === 1 ? [null, 30, 81, 82] : [83, 31, 84, 85];
  return [
    [b + 4, 'Waveform', 'lfo', g, 'Wave', T.lfo, `n0.${r + 1}`], [b, 'Range', 'lfo', g, 'Range', list(['Low', 'High', 'Sync']), cc[0] ? `c${cc[0]}` : `n0.${r}`], [b + 1, `L${n}Rate`, 'lfo', g, 'Rate', T.wide, `w${cc[1]}`], [b + 3, `L${n}RateSync`, 'lfo', g, 'Rate, synced', T.sync, `c${cc[2]}`, 'Used while Range is Sync'],
    [b + 5, 'Phase', 'lfo', g, 'Phase', T.phase, `n0.${r + 2}`, 'Where the wave starts with a key'], [b + 6, 'Slew', 'lfo', g, 'Slew', T.u, `n0.${r + 3}`, 'Rounds the edges of the wave'], [b + 7, `L${n}FadeTime`, 'lfo', g, 'Fade time', T.u, `c${cc[3]}`], [b + 8, 'FadeMode', 'lfo', g, 'Fade mode', list(['Fade in', 'Fade out', 'Gate in', 'Gate out']), `n0.${r + 4}`],
    [b + 9, 'FadeSync', 'lfo', g, 'Fade sync', T.on, `n0.${r + 5}`, 'On: each key starts the fade again in the mono modes'], [b + 10, 'MonoTrig', 'lfo', g, 'Trigger in mono modes', T.trig, `n0.${r + 6}`], [b + 11, 'Repeats', 'lfo', g, 'Repeats', T.off, `n0.${r + 7}`, 'How many cycles it runs. Off: it does not stop'], [b + 12, 'Common', 'lfo', g, 'Common', T.on, `n0.${r + 8}`, 'On: all voices have the same LFO'],
  ];
};
const lfo34 = (n, summit) => {
  const b = 0x15c + 3 * (n - 3), g = `LFO ${n}`, r = 3 * (n - 3), x = 0x182 + 3 * (n - 3), y = 38 + 3 * (n - 3);
  return [
    [b, `L${n}Waveform`, 'lfo', g, 'Wave', T.lfo, `n25.${r}`], [b + 1, `L${n}Rate`, 'lfo', g, 'Rate', T.u, `n25.${r + 1}`], ...(summit ? [[0x172 + n, 'Sync', 'lfo', g, 'Sync', T.on, `n25.${22 + n}`]] : []), [b + 2, `L${n}RateSync`, 'lfo', g, 'Rate, synced', summit ? T.sync : T.sync3, `n25.${r + 2}`, summit ? 'Used while Sync is on' : undefined],
    [x, 'Phase', 'lfo', g, 'Phase', T.phase, `n25.${y}`], [x + 1, 'Slew', 'lfo', g, 'Slew', T.u, `n25.${y + 1}`], [x + 2, 'FadeTime', 'lfo', g, 'Fade time', T.u, `n25.${y + 2}`],
  ];
};
const FM_TARGETS = [['Fm31', 'Osc 3 to osc 1'], ['Fm12', 'Osc 1 to osc 2'], ['Fm23', 'Osc 2 to osc 3']];
/** The rows of a patch: Peak, or Summit (summit true). */
export const rowsOf = (summit) => [
  ...[1, 2, 3].flatMap(osc),
  [0x2b, 'Diverge', 'osc', 'All oscillators', 'Diverge', T.u, 'n0.9', 'A small fixed pitch difference for each of the 48 oscillators'], [0x2c, 'Drift', 'osc', 'All oscillators', 'Drift', T.u, 'n0.10', 'A pitch difference that moves slowly'], [0x2d, 'Noise LPF', 'osc', 'All oscillators', 'Noise low pass', T.u, 'n0.11'],
  [0x2e, 'Noise HPF', 'osc', 'All oscillators', 'Noise high pass', T.u, 'n0.12'], [0x2f, 'KeySync', 'osc', 'All oscillators', 'Key sync', T.on, 'n0.13', 'On: each key starts the waves at the same place'], [0x162, 'TuningTable', 'osc', 'All oscillators', 'Tuning table', T.table, null, 'The tables are on the Tuning page'],
  ...(summit ? FM_TARGETS.flatMap(([u, label], i) => { const b = 0x169 + 4 * i, r = 13 + 4 * i, g = `FM: ${label.toLowerCase()}`; return [[b, u, 'osc', g, 'Depth', T.u, `n25.${r}`], [b + 1, `${u}ME2`, 'osc', g, 'By mod envelope 2', T.u, `n25.${r + 1}`], [b + 2, `${u}L2`, 'osc', g, 'By LFO 2', T.u, `n25.${r + 2}`]]; }) : []),
  ...[1, 2, 3].map((n) => [0x6d + 2 * n, `Osc${n}Level`, 'mix', 'Mixer', `Oscillator ${n}`, T.wide, `w${22 + n}`]), [0x75, 'RM12Level', 'mix', 'Mixer', 'Ring modulator 1 x 2', T.wide, 'w26'], [0x77, 'NoiseLevel', 'mix', 'Mixer', 'Noise', T.wide, 'w27'],
  [0x7a, 'VCA Gain', 'mix', 'Mixer', 'VCA gain', T.u, 'n0.42'], [0x79, 'PatchLevel', 'mix', 'Mixer', 'Patch level', T.u, 'n0.41', 'Brings patches to the same volume'], [0x7b, 'DryLevel', 'mix', 'Mixer', 'Dry level', T.u, 'n0.43', 'The sound without effects'], [0x7c, 'WetLevel', 'mix', 'Mixer', 'Wet level', T.u, 'n0.44', 'The sound of the effects'],
  [0x8e, 'PanPosn', 'mix', 'Mixer', 'Pan', T.s, 'n0.51'], ...(summit ? [[0x167, 'AudioInput', 'mix', 'Mixer', 'Audio input', list(['Off', 'Before the filter', 'After the filter']), 'n25.11']] : []),
  [0x80, 'FiltShape', 'mix', 'Filter', 'Shape', list(['Low pass', 'Band pass', 'High pass', ...(summit ? ['Dual'] : [])]), 'n0.46'], [0x7f, 'FiltSlope', 'mix', 'Filter', 'Slope', list(['12 dB', '24 dB']), 'n0.45'], [0x83, 'FiltFreq', 'mix', 'Filter', 'Frequency', T.wide, 'w29'], [0x82, 'FiltResonance', 'mix', 'Filter', 'Resonance', T.u, 'c79'],
  ...(summit ? [[0x165, 'FltShpDual', 'mix', 'Filter', 'Dual shape', list(['LP > HP', 'LP > BP', 'HP > BP', 'LP + HP', 'LP + BP', 'HP + BP', 'LP + LP', 'BP + BP', 'HP + HP']), 'n25.9', 'Used while Shape is Dual. >: in series, +: in parallel'], [0x166, 'FltFreqSep', 'mix', 'Filter', 'Frequency separation', T.s, 'n25.10', 'Moves the two filters of Dual apart']] : []),
  [0x81, 'FiltKeyTrack', 'mix', 'Filter', 'Key track', T.u, 'c75'], [0x7d, 'FiltPreDrive', 'mix', 'Filter', 'Overdrive', T.u, 'c80', 'Before the filter'], [0x7e, 'FltPostDrv', 'mix', 'Filter', 'Post drive', T.u, 'c36', 'After the filter'], [0x89, 'AenvFiltFreq', 'mix', 'Filter', 'Frequency by amp envelope', T.s, 'c77'],
  [0x8a, 'ME1FiltFreq', 'mix', 'Filter', 'Frequency by mod envelope 1', T.s, 'c78'], [0x85, 'Lfo1FiltFreq', 'mix', 'Filter', 'Frequency by LFO 1', T.wides, 'w28'], [0x87, 'Osc3FiltFreq', 'mix', 'Filter', 'Frequency by oscillator 3', T.u, 'c76'], [0x8b, 'FltDiverge', 'mix', 'Filter', 'Diverge', T.u, 'n0.48', 'A small fixed frequency difference for each voice'],
  ...[0, 1, 2].flatMap((n) => env(n, summit)),
  ...[1, 2].flatMap(lfo), ...[3, 4].flatMap((n) => lfo34(n, summit)),
  ...range(16).flatMap((i) => { const b = 0xfc + 4 * i, x = `n${i + 1}.`, g = 'Modulation matrix'; return [[b, 'SourceA', 'mod', g, 'Source A', T.source, `${x}0`], [b + 1, 'SourceB', 'mod', g, 'Source B', T.source, `${x}1`], [b + 2, 'Depth', 'mod', g, 'Depth', T.s, `${x}2`], [b + 3, 'Destin', 'mod', g, 'Destination', { ...list(dests(summit)), control: 'list' }, `${x}3`]].map((r) => [...r.slice(0, 7), r[7], String(i + 1)]); }),
  ...range(4).flatMap((i) => { const b = 0x13c + 4 * i, x = `n${i + 17}.`, g = 'Effects matrix'; return [[b, 'SourceA', 'mod', g, 'Source A', T.fxsource, `${x}0`], [b + 1, 'SourceB', 'mod', g, 'Source B', T.fxsource, `${x}1`], [b + 2, 'Depth', 'mod', g, 'Depth', T.s, `${x}2`], [b + 3, 'Fx Destin', 'mod', g, 'Destination', T.fxdest, `${x}3`]].map((r) => [...r.slice(0, 7), r[7], String(i + 1)]); }),
  [0x22, 'Mode', 'voice', 'Voice', 'Mode', list(['Mono', 'Mono, legato glide', 'Mono 2', 'Poly', 'Poly 2']), 'n0.2'], [0x23, 'Unison', 'voice', 'Voice', 'Unison', list(['1 voice', '2 voices', '3 voices', '4 voices', '8 voices']), 'n0.3'], [0x24, 'UniDetune', 'voice', 'Voice', 'Unison detune', T.u, 'n0.4'], [0x25, 'Spread', 'voice', 'Voice', 'Spread', T.u, 'n0.5'],
  [0x8f, 'SpreadMode', 'voice', 'Voice', 'Spread mode', list(['Diverge', 'Alternate', 'Diverge 2', 'By note']), 'n0.52'], [0x26, 'Octave', 'voice', 'Voice', 'Keyboard octave', T.octave, 'n0.6'], [0x29, 'Glide', 'voice', 'Voice', 'Glide', T.on, 'c35'], [0x27, 'GlideTime', 'voice', 'Voice', 'Glide time', T.u, 'c5'], [0x28, 'PreGlide', 'voice', 'Voice', 'Pre-glide', T.pre, 'n0.7', 'Each note starts this far away. Needs Glide on'],
  [0xf5, 'Arp On', 'voice', 'Arpeggiator', 'Arpeggiator', T.on, 'n0.121'], [0xf6, 'Key Latch', 'voice', 'Arpeggiator', 'Key latch', T.on, 'n0.122'], [0xf0, 'Type', 'voice', 'Arpeggiator', 'Pattern', list(ARPS), 'n0.117'], [0xf1, 'Rhythm', 'voice', 'Arpeggiator', 'Rhythm', T.num(33), 'n0.118'], [0xf2, 'Octaves', 'voice', 'Arpeggiator', 'Octaves', T.num(summit ? 7 : 6), 'n0.119'],
  [0xef, 'SyncRate', 'voice', 'Arpeggiator', 'Rate', T.beats19, 'n0.116'], [0xf3, 'ArpGateTime', 'voice', 'Arpeggiator', 'Gate time', T.u, 'c116'], [0xf4, 'Swing', 'voice', 'Arpeggiator', 'Swing', T.swing, 'n0.120', '50: none'], [0x17d, 'ArpChance', 'voice', 'Arpeggiator', 'Chance', T.pct, 'n25.33', 'How probable it is that a note plays'], [0xf7, 'KeySync', 'voice', 'Arpeggiator', 'Key sync', T.on, 'n0.123'],
  ...(summit ? [[0xf8, 'ArpVelMode', 'voice', 'Arpeggiator', 'Velocity', list(['From the rhythm', 'As played']), 'n0.124']] : []),
  [0xed, 'ClockRate', 'voice', 'Clock', 'Tempo', T.bpm, null],
  [0x17e, 'Anim1Att', 'voice', 'Animate', 'Animate 1 attack', T.u, 'n25.34'], [0x17f, 'Anim1Rel', 'voice', 'Animate', 'Animate 1 release', T.u, 'n25.35'], [0x180, 'Anim2Att', 'voice', 'Animate', 'Animate 2 attack', T.u, 'n25.36'], [0x181, 'Anim2Rel', 'voice', 'Animate', 'Animate 2 release', T.u, 'n25.37'],
  ...[1, 2, 3].map((n) => [[0x3a, 0x4f, 0x64][n - 1], 'Source', 'voice', 'Panel knobs', `Shape knob, oscillator ${n}`, list(['Manual', 'Mod envelope 1', 'LFO 1']), `n0.${7 + 9 * n}`]), [0x88, 'Source', 'voice', 'Panel knobs', 'Filter envelope knob', list(['Amp envelope', 'Mod envelope 1']), 'n0.47'], [0x9a, 'Select', 'voice', 'Panel knobs', 'Mod envelope faders', list(['Mod envelope 1', 'Mod envelope 2']), 'n0.59'],
  ...(summit ? [...FM_TARGETS.map(([, label], i) => [0x168 + 4 * i, 'Source', 'voice', 'Panel knobs', `FM knob, ${label.toLowerCase()}`, list(['Manual', 'Mod envelope 2', 'LFO 2']), `n25.${12 + 4 * i}`]), [0x174, 'Select', 'voice', 'Panel knobs', 'LFO 3 and 4 controls', list(['LFO 3', 'LFO 4']), 'n25.24']] : []),
  [0xc9, 'Bypass', 'fx', 'Effects', 'Bypass', T.on, 'n0.88', 'On: no effects'], [0xca, 'Routing', 'fx', 'Effects', 'Order', list(['Parallel', 'Delay, reverb, chorus', 'Delay, chorus, reverb', 'Reverb, delay, chorus', 'Reverb, chorus, delay', 'Chorus, delay, reverb', 'Chorus, reverb, delay']), 'n0.89'], [0xc7, 'Distortion', 'fx', 'Effects', 'Distortion', T.u, 'c104'],
  [0xe5, 'ChorLevel', 'fx', 'Chorus', 'Level', T.u, 'c105'], [0xe6, 'ChorType', 'fx', 'Chorus', 'Type', list(['2 taps', '4 taps', 'Ensemble']), 'n0.111'], [0xec, 'Mode', 'fx', 'Chorus', 'Mode', list(['Chorus', 'Flanger', 'Phaser']), 'n0.115'], [0xe7, 'Rate', 'fx', 'Chorus', 'Rate', T.u, 'c118'], [0xe8, 'Depth', 'fx', 'Chorus', 'Depth', T.u, 'n0.112'], [0xe9, 'Feedback', 'fx', 'Chorus', 'Feedback', T.s, 'c107'],
  [0xea, 'LoPass', 'fx', 'Chorus', 'Low pass', T.u, 'n0.113'], [0xeb, 'HiPass', 'fx', 'Chorus', 'High pass', T.u, 'n0.114'],
  [0xcc, 'DelLevel', 'fx', 'Delay', 'Level', T.u, 'c108'], [0xcd, 'DelayTime', 'fx', 'Delay', 'Time', T.u, 'c109'], [0xd0, 'Sync', 'fx', 'Delay', 'Sync', T.on, 'n0.93'], [0xd1, 'DelaySync', 'fx', 'Delay', 'Time, synced', T.beats, 'n0.94', 'Used while Sync is on'], [0xd2, 'DelFback', 'fx', 'Delay', 'Feedback', T.u, 'c110'], [0xce, 'LR Ratio', 'fx', 'Delay', 'Left / right ratio', list(['1/1', '4/3', '3/4', '3/2', '2/3', '2/1', '1/2', '3/1', '1/3', '4/1', '1/4']), 'n0.91'],
  [0xcf, 'Width', 'fx', 'Delay', 'Width', T.u, 'n0.92'], [0xd3, 'LP Damp', 'fx', 'Delay', 'Low pass damp', T.u, 'n0.95'], [0xd4, 'HP Damp', 'fx', 'Delay', 'High pass damp', T.u, 'n0.96'], [0xd5, 'SlewRate', 'fx', 'Delay', 'Slew rate', T.u, 'n0.97'], [0xd6, 'TimeMode', 'fx', 'Delay', 'Time mode', list(['Normal', 'Double', 'Treble', 'Quad lo-fi', 'Hex very lo-fi']), 'n0.98'],
  [0xd9, 'RevLevel', 'fx', 'Reverb', 'Level', T.u, 'c112'], [0xda, 'RevType', 'fx', 'Reverb', 'Type', list(['Small', 'Medium', 'Large']), 'n0.101', 'A new type also sets Size to 0, 64 or 127'], [0xdb, 'RevFback', 'fx', 'Reverb', 'Time', T.u, 'c113'], [0xde, 'RevSize', 'fx', 'Reverb', 'Size', T.u, 'n0.104', 'When the unit loads a stored patch, it sets Size from Type again (0, 64 or 127). A patch sent from here keeps its Size'], [0xdc, 'LP Damp', 'fx', 'Reverb', 'Low pass damp', T.u, 'n0.102'], [0xdd, 'HP Damp', 'fx', 'Reverb', 'High pass damp', T.u, 'n0.103'],
  [0xdf, 'ModDepth', 'fx', 'Reverb', 'Modulation depth', T.u, 'n0.105'], [0xe0, 'ModRate', 'fx', 'Reverb', 'Modulation rate', T.u, 'n0.106'], [0xe1, 'LoPass', 'fx', 'Reverb', 'Low pass', T.u, 'n0.107'], [0xe2, 'HiPass', 'fx', 'Reverb', 'High pass', T.u, 'n0.108'], [0xe3, 'PreDelay', 'fx', 'Reverb', 'Pre-delay', T.u, 'n0.109'],
  [0x12, 'Category', 'voice', 'Patch', 'Category', list(CATEGORIES), 'n0.0'], [0x13, 'Genre', 'voice', 'Patch', 'Genre', list(GENRES), 'n0.1'],
];
export const SIZE_OF_REVERB = [0, 64, 127];

/** The values a Summit multi holds beside its two patches: some in part A only (part 0), others in each part. */
export const MULTI_ROWS = [
  [0x19f, 'Mode', 'Multi', 'Keyboard', list(['Layer', 'Split', 'Dual: one part']), 'n25.51', 0], [0x1a0, 'SplitPoint', 'Multi', 'Split point', T.note, 'n25.52', 0], [0x1a1, 'Part', 'Multi', 'Part for the panel', list(['A', 'B', 'Both']), null, 0],
  [0x19d, 'Octave', 'Part', 'Octave', shown(62, 66, (v) => plus(v - 64)), 'n25.49'], [0x19e, 'Level', 'Part', 'Level', T.u, 'n25.50'],
];
/** Bytes of a patch that are not on the page: the state of the panel and bytes without a function. */
export const HELD = { 0x14: 'Bank it came from', 0x15: 'Slot it came from', 0xf9: 'Animate 1 held', 0xfa: 'Animate 2 held', 0xfb: 'Matrix slot shown', 0x164: 'Effects matrix slot shown' };

// ------------------------------------------------------------------ the settings
const G = {
  tran: list(['Off', 'Receive', 'Transmit', 'Receive and transmit']), sense: list(['Automatic', 'Normally open', 'Normally closed']), chan: T.num(16), ct: shown(14, 114, (v) => `${plus(v - 64)} ct`), st: shown(52, 76, (v) => `${plus(v - 64)} st`), src: list(['Off', 'Synth', 'External']),
};
export const globalsOf = (summit) => {
  const io = 'Audio routing';
  return [
    [0x0b, 'Protect', 'Memory', 'Protect', T.on, 'On: the unit stores nothing that comes over MIDI'],
    [0x0e, 'VelShape', 'Keyboard', 'Velocity shape', T.u, '64 is linear. Low values: loud with a light touch'], ...(summit ? [[0x28, 'VelCurve', 'Keyboard', 'Velocity curve', list(['High', 'Normal high', 'Normal', 'Normal low', 'Low'])], [0x27, 'AtouchForce', 'Keyboard', 'Aftertouch force', { min: 1, max: 10 }]] : []),
    [0x0f, 'TuneCents', 'Tuning', 'Master tune', G.ct], [0x10, 'Transpose', 'Tuning', 'Transpose', G.st], [summit ? 0x2d : 0x20, 'TuningMode', 'Tuning', 'Tuning page edits', list(['One note', 'The note in each octave'])],
    ...(summit ? [[0x11, 'Globl Chan', 'MIDI', 'Channel, single patch', G.chan], [0x2b, 'PartA Chan', 'MIDI', 'Channel, part A', G.chan], [0x2c, 'PartB Chan', 'MIDI', 'Channel, part B', G.chan], [0x12, 'MidiLocal', 'MIDI', 'Local', list(['Off', 'On', 'Seq'])]] : [[0x11, 'MidiChan', 'MIDI', 'Channel', G.chan], [0x12, 'MidiLocal', 'MIDI', 'Local', T.on]]),
    [0x13, 'Arp>MIDI', 'MIDI', 'Arpeggiator to MIDI', T.on], [0x14, 'CC/NRPN', 'MIDI', 'CC and NRPN', G.tran], [0x15, 'Bank/Patch', 'MIDI', 'Bank and program', G.tran], [0x08, 'Source', 'MIDI', 'Clock source', list(['Automatic', 'Internal', 'External, automatic', 'MIDI', 'USB'])],
    [0x16, 'Ped1Sense', 'Pedals', 'Pedal 1 type', G.sense], [0x17, 'Ped2Sense', 'Pedals', 'Pedal 2 type', G.sense], [0x18, 'Ped1Mode', 'Pedals', 'Pedal 1 use', list(['Animate 1', 'Sustain', 'Sostenuto'])], [0x19, 'Ped2Mode', 'Pedals', 'Pedal 2 use', list(['Animate 2', 'Sustain', 'Sostenuto'])],
    ...(summit ? [[0x20, 'PartA Out', io, 'Part A output', list(['Main', 'Aux'])], [0x21, 'PartB Out', io, 'Part B output', list(['Main', 'Aux'])], [0x22, 'PhonesOut', io, 'Headphones', list(['Main', 'Aux', 'Split'])], [0x23, 'FxA Out', io, 'Effects A output', list(['Main', 'Aux'])], [0x24, 'FxB Out', io, 'Effects B output', list(['Main', 'Aux'])],
      [0x25, 'FxA Source', io, 'Effects A source', G.src], [0x26, 'FxB Source', io, 'Effects B source', G.src], [0x29, 'FxA Level', io, 'Effects A external level', T.u], [0x2a, 'FxB Level', io, 'Effects B external level', T.u], [0x1c, 'InputGain', io, 'Audio input gain', T.u]] : []),
    [0x1f, 'VolRange', 'Panel', 'Volume range', list(['-6 dB', '-3 dB', '0 dB'])], [0x0d, 'Brightness', 'Panel', 'Display brightness', T.u], [0x0c, 'Pickup', 'Panel', 'Pickup', T.on, 'On: a knob works after it passes the stored value'], [0x1a, 'Msg Time', 'Panel', 'Message time', T.u, 'How long a value stays on the display'], [0x1d, 'Initialise', 'Panel', 'Initialise button', list(['Basic patch', 'Panel positions'])],
    [0x02, 'PatchCue', 'Panel', 'Patch cue', T.on], [0x09, 'Select', 'Panel', 'Backup menu: what', summit ? list(['Current patch', ...'ABCD'.split('').map((x) => `Patch bank ${x}`), 'All patches', 'Current multi', ...'ABCD'.split('').map((x) => `Multi bank ${x}`), 'All multis', 'Settings', 'All']) : list(['Current patch', ...'ABCD'.split('').map((x) => `Bank ${x}`), 'All banks', 'Settings', 'All banks and settings'])], [0x0a, 'Send To', 'Panel', 'Backup menu: where to', list(['USB port', 'MIDI OUT'])],
  ];
};
export const hex = hx;
