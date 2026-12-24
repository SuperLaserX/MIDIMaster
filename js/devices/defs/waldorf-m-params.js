// Waldorf M, firmware 1.11: the parameters of a sound, a multi and the settings, under the unit's own names and texts and in the order of
// its pages (tests/waldorf-m-emu.test.js compares them with the firmware). docs/devices/waldorf-m.md.

import { named } from '../../core/model/memmap.js';
import { programChoices } from '../generic/program-list.js';
import { LETTERS, PARTS, WORDS, COUNT, SOUND_LIMITS, PART_LIMITS, GLOBAL_LIMITS, READ_ONLY, OSCMODE, MODERN, MVA, soundAt, partAt, wordAt, val, bankLabel } from './waldorf-m-codec.js';

// ------------------------------------------------------------------ value texts
export const SOURCES = ['off', 'ModWh', 'Pbend', 'LFO1', 'LFO2', 'AmpEnv', 'FltEnv', 'WavEnv', 'FreeEnv', 'LFO1Env', 'Sus Pdl', 'Vol Ctr', 'Pan Ctr', 'BrthCtr', 'FootCtr', 'ExprCtr', 'Ctr A', 'Ctr B', 'Ctr C', 'Ctr D',
  'Ctr W', 'Ctr X', 'Ctr Y', 'Ctr Z', 'KTrack', 'Velo', 'RelVelo', 'AftTch', 'PlyPres', 'Gl.LFO', 'MAX', 'min', 'Inverse', 'CoinFlip', 'Random', 'Gate', 'V.Noise', 'MPE Y'];
export const WAVETABLES = ['Resonant', 'Resonant2 LP', 'Mallet Synth', 'Square Sweep', 'Bell', 'Pulse Sweep', 'Saw Sweep', 'Mellow Saw', 'Feedback', 'Add Harm', 'Resonant3 HP', 'Wind Synth', 'High Harm', 'Clipper', 'Organ Synth', 'Square Saw',
  'Formant1', 'Polated', 'Transient', 'Elec Piano', 'Robotic', 'Strong Harm', 'Perc Organ', 'Clip\'n\'Sweep', 'Reso Harm', '2 Echoes', 'Formant2', 'Formant Voc', 'Micro Sync', 'Micro PWM', 'Glassy', 'Square HP',
  'Saw Sync1', 'Saw Sync2', 'Saw Sync3', 'Pulse Sync1', 'Pulse Sync2', 'Pulse Sync3', 'Sine Sync1', 'Sine Sync2', 'Sine Sync3', 'PWM Pulse', 'PWM Saw', 'Fuzz Wave', 'Distorted', 'Heavy Fuzz', 'Fuzz Sync', 'KarpStrong1',
  'KarpStrong2', 'KarpStrong3', '1-2-3-4-5', '19/20', 'Wavetrip1', 'Wavetrip2', 'Wavetrip3', 'Wavetrip4', 'Male voice', 'Low piano', 'Resonant sweep', 'Xmas bell', 'FM Piano', 'FAT Organ', 'Vibes', 'Chorus2',
  'True PWM', 'Wave23 SawSync', 'Wave23 UpWaves', 'Q Alt1', 'Q Alt2', 'Wave22 Clipper', 'Wave22 PSax', 'Wave23 PSax', 'Mayschoss Wine', 'Parks of Bonn', 'Niederzissen', 'Kripper Ferry', 'Sinziger Organ', 'La Palma\'s Sun', 'Remagen Works', 'Ahrtal Walks',
  '3V Multi Aah', '3V Clavinet', '3V Cncert Gtar', '3V Celeste', '3V Marimba', '3V Bell', '3V Grand Piano', '3V ElPiano', '3V Trombone', '3V Pluck Bass', '3V GL Bass', '3V Harp', '3V Sitar', '3V ElGitar TTR', '3V Y-Synth', '3V HausOrgan',
  ...Array.from({ length: 32 }, (_, i) => `User WT${String(i).padStart(2, '0')}`)];
export const USER_WT = 96;
export const FILTERS = ['LP12', 'BP12', 'HP12', 'Notch12', 'LP24', 'BP24', 'HP24', 'Notch24', 'Sin+LP', 'Dual L/BP', 'Bstop12', 'S&H+LP12', 'WSHAPER', 'FM+LP', 'S&H+HP12', 'FM+HP', 'FBOOST', 'MSHAPER', 'Resocomp'];
export const SHAPES = ['Sine', 'Triangle', 'Pulse', 'Random', 'S&H'];
export const ALGOS = ['Varywave', 'CS80 Saw', 'Waveshpr', 'TriplSaw', 'S/T Fold', 'FM 2 OPs', 'FM Fback', 'DuoNoise'];
export const OSC_MODES = ['MW1', 'MW2', 'MVA'];
export const PLAY_MODES = ['Poly', 'Mono', 'Legato'];
const CLOCKS = ['1/1', '1/2', '1/4', '1/8dot', '1/4trp', '1/8', '1/8trp', '1/16', '1/16trp', '1/32', 'Fast', 'Max'];
const BARS = ['1024bars', '512 bars', '256 bars', '192 bars', '128 bars', '96 bars', '64 bars', '48 bars', '32 bars', '24 bars', '16 bars', '12 bars', '8 bars', '6 bars', '4 bars', '3 bars', '2 bars', '6/4', '4/4', '3/4', '1/2', '3/8', '1/4',
  '3/16', '1/8', '3/32', '1/16', '3/64', '1/32'];
const RHYTHMS = 'XXXXXXXXXXXXXXXX X0X0X00XX0X0X00X X0X0X0XXX0X0X0XX X0XXX0X0X0XXX0X0 X0X0XX0XX0X0XX0X XX0X0XX0XX0X0XX0 X0X0X0X0XX0X0X0X X0X0X0XX0X0XX0X0 XXX0XXX0XXX0XXX0 XX0XX0XX0XX0XXX0 XX0XX0XX0XX0X0X0 XX0XX0X0XX0XX0X0 X0X0X0X0XX0X0XXX X00X00X00X00X00X X0X0X0X0X00XX0X0 X00XX0X0XX0X00X0'
  .split(' ').map((t) => t.replaceAll('X', '●').replaceAll('0', '·'));
export const CURVES = ['lin.pos.', 'lin.neg.', 'exp.pos.', 'exp.neg', 'c/f pos.', 'c/f neg.', 'm.exp.+', 'm.exp.-', 'm.c/f +.', 'm.c/f -'];
const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** 0 is C-2, as on the unit. */
export const keyName = (n) => `${KEYS[n % 12]}${Math.floor(n / 12) - 2}`;
export const signed = (v) => (v > 0 ? `+${v}` : String(v));
export const panText = (v) => (v ? `${v < 0 ? 'L' : 'R'} ${v}` : 'center');

const list = (texts, first = 0) => ({ options: named(texts, first) });
const count = (n, first = 1) => ({ options: Array.from({ length: n }, (_, i) => [i, String(i + first)]) });
const SPEC = {
  u: {}, l: {}, s: { format: signed }, onoff: { ...list(['off', 'on']), control: 'switch' }, src: list(SOURCES), key: { options: Array.from({ length: 61 }, (_, i) => [i, keyName(i)]) },
  oct: list(['-2', '-1', '0', '+1', '+2'], -2), semi: { format: signed, control: 'number' }, bend: { control: 'number', unit: ' st' }, wt: { options: WAVETABLES.map((t, i) => [i, `${i + 1} ${t}`]) },
  phase: { format: (v) => (v ? String(v) : 'free') }, travel: list(['An.ON', 'An.Off', 'An.Only', 'Circular']), shape: list(SHAPES), human: list(['0', '1', '2', '3', '4', '5', '6', '7']), range: list(['normal', 'slow', 'fast']),
  algo: list(ALGOS), point: count(8), full: { control: 'number' },
};
const spec = (t) => (typeof t === 'string' ? SPEC[t] : t);

// ------------------------------------------------------------------ a sound: [section, page of the unit, [value, name, spec, help]...]
const META = (d) => ({ hidden: val(d, OSCMODE) !== MVA });
const CTR = 'Scales modulation 1; MAX: all of it';
const mod1 = (i) => [[i, 'MOD1SRC', 'src'], [i + 1, 'MOD1CTR', 'src', CTR], [i + 2, 'MOD1AMT', 's']];
const mod2 = (i, l = 'MOD2') => [[i, `${l}SRC`, 'src'], [i + 1, `${l}AMT`, 's']];
const pairs = (i, names) => names.flatMap((n, k) => [[i + 2 * k, `${n}MODS`, 'src'], [i + 2 * k + 1, `${n}MODA`, 's']]);
const QNT = list(['0', '1', '2', '3', '4', '5', '6', '7']);
const osc = (n, b) => [
  ['osc', `OSC ${n} tune`, [[b, 'OCTAVE', 'oct'], [b + 1, 'SEMITONE', 'semi'], [b + 2, 'DETUNE', 's'], [b + 3, 'B.RANGE', 'bend', 'Pitch bend range']]],
  ['osc', `OSC ${n} modulation`, [...mod1(b + 6), ...mod2(b + 9), [b + 11, 'MOD2QNT', QNT, 'Rounds modulation 2'], ...(n === 2 ? [[29, 'LINKMOD', 'onoff', 'Oscillator 2 uses the modulations of oscillator 1']] : [])]],
];
const wav = (n, b, meta) => [
  ['wav', `Wave ${n}`, [[b, 'WT', 'wt', 'A user wavetable takes seconds to load; changes wait for it'], [b + 1, 'WAVE', 'u', 'The wave it starts from'], [b + 2, 'PHASE', 'phase', 'Start phase'], [b + 11, 'TRAVEL', 'travel', 'Whether the analog waves 61-63 take part, or the table goes round']]],
  ['wav', `Wave ${n} envelope`, [[b + 3, 'ENVAMT', 's'], [b + 4, 'ENVVELO', 's'], [b + 5, 'KTRACK', 's']]],
  ['wav', `Wave ${n} modulation`, [...mod1(b + 6), ...mod2(b + 9), ...(n === 2 ? [[56, 'LINKMOD', 'onoff', 'Wave 2 uses the modulations of wave 1']] : [])]],
  ['wav', `Wave ${n} meta`, [[meta, 'ALGO', 'algo', 'Oscillator algorithm of the MVA mode'], [meta + 1, 'META', 'u'], [meta + 2, 'MODMSRC', 'src'], [meta + 3, 'MODMAMT', 's']], META],
];
const lfo = (n, b) => [[b, 'RATE', 'u'], [b + 1, 'SHAPE', 'shape'], [b + 2, 'SYMM', 's'], [b + 3, 'HUMANZE', 'human']];
const POINTS = Array.from({ length: 8 }, (_, i) => i);
const ADSR = ['ATTACK', 'DECAY', 'SUSTAIN', 'RELEASE'];
const stages = (b) => ADSR.map((n, i) => [b + i, n, 'u']);
const TRANSITION = 'Place in the transition, 0 to 32767';
export const PAGES = [
  ...osc(1, 0), ...osc(2, 14),
  ['osc', 'Sync, glide', [[28, 'HSYNC', 'onoff', 'Oscillator 2 follows oscillator 1'], [179, 'GL.ACTIV', list(['off', 'on', 'auto'])], [180, 'GL.RATE', 'u'], [181, 'GL.MODE', list(['lin', 'exp'])]]],
  ['osc', 'Global mod, FM', [[218, 'MODGSRC', 'src'], [219, 'MODGAMT', 's'], [216, 'FM 1>2', 'onoff'], [217, 'FM Depth', 'u']]],
  ['osc', 'Fixed pitch', [[4, 'OSC1FIX', 'onoff'], [5, 'O1PITCH', 'key'], [18, 'OSC2FIX', 'onoff'], [19, 'O2PITCH', 'key']]],
  ['osc', 'Tweaks', [[OSCMODE, 'OSCMODE', list(OSC_MODES), 'Microwave 1, Microwave II or virtual analog. In a multi only part 1 can play MW2'], [26, 'ASICBUG', 'onoff', 'The flaw of the old chip, in MW1 mode'], [236, 'DEREZ', count(15, 0), 'Bits taken off the 16']]],
  ['osc', 'Transition', [[229, 'TR.ENA', 'onoff', 'Oscillator plays a transition (a long sample loaded from the SD card)'], [230, 'TR.NUM', count(64, 0), 'Transition slot'], [231, 'TR.BASE', 'key', 'The key that plays it untransposed'],
    [232, 'TR.LOOP', list(['OFF', 'FWD', 'BWD', 'ST+FWD', 'ST+BWD'])], [233, 'TR.START', 'full', TRANSITION], [234, 'TR.END', 'full', TRANSITION], [237, 'SMOOTH', 'onoff', 'Smooth wave scanning']]],
  ...wav(1, 30, 206), ...wav(2, 43, 210),
  ['mix', 'Levels', [[57, 'OSC1LEV', 'l'], [58, 'OSC2LEV', 'l'], [59, 'RMLEV', 'l', 'Ring modulation'], [60, 'NOISELEV', 'l']]],
  ['mix', 'Level modulation', [[61, 'O1MODS', 'src'], [62, 'O1MODA', 's'], [63, 'O2MODS', 'src'], [64, 'O2MODA', 's'], [65, 'RMMODS', 'src'], [66, 'RMMODA', 's'], [67, 'NSEMODS', 'src'], [68, 'NSEMODA', 's']]],
  ['vcf', 'VCF', [[69, 'CUTOFF', 'u'], [71, 'RESO', 'u'], [72, 'ENVAMT', 's'], [73, 'ENVVELO', 's'], [74, 'KTRACK', 's']]],
  ['vcf', 'VCF modulation', [...mod1(75), ...mod2(78), ...mod2(80, 'R.MOD')]],
  ['vcf', 'MPE bend', [[214, 'MPE PB', 'onoff'], [215, 'MPB AMT', 'u']]],
  ['dvcf', 'Digital VCF', [[70, 'ENABLE', 'onoff'], [27, 'TYPE', list(FILTERS)], [12, 'CUTOFF', 'u'], [13, 'RESO', 'u'], [228, 'EXTRA', 'u', 'The extra value of some types'], [220, 'ENVAMT', 's'], [221, 'ENVVELO', 's'], [222, 'KTRACK', 's']]],
  ['dvcf', 'Digital VCF modulation', [...mod1(223), [42, 'MOD2SRC', 'src'], [55, 'MOD2AMT', 's'], ...mod2(226, 'R.MOD'), [204, 'E.MODSRC', 'src', 'For EXTRA'], [205, 'E.MODAMT', 's']]],
  ['vca', 'Volume, pan', [[82, 'VOLUME', 'u'], [91, 'PAN', 's'], [92, 'PANMODS', 'src'], [93, 'PANMODA', 's'], [83, 'ENVAMT', 's'], [84, 'ENVVELO', 's'], [85, 'KTRACK', 's']]],
  ['vca', 'VCA modulation', [...mod1(86), ...mod2(89)]],
  ['env', 'VCA envelope', stages(94)], ['env', 'VCA envelope modulation', pairs(98, ['ATK', 'DEC', 'SUS', 'REL'])],
  ['env', 'VCF envelope', [[108, 'DELAY', 'u'], ...stages(109)]], ['env', 'VCF envelope modulation', pairs(113, ['DLY', 'ATK', 'DEC', 'SUS', 'REL'])],
  ['env', 'Envelope tweaks', [[106, 'T/L MODE', list(['M', 'MW'])], [107, 'RANGE', list(['slow', 'fast', 'normal'])]]],
  ['wenv', 'Wave envelope', POINTS.flatMap((i) => [[125 + 2 * i, `P${i + 1}TIME`, 'u'], [126 + 2 * i, `P${i + 1}LVL`, 'u']])],
  ['wenv', 'Wave envelope loop', [[145, 'K.OFF PT', 'point', 'Held at this point until the key is let go'], [147, 'L.START', 'point'], [148, 'L.END', 'point'], [146, 'LOOP', 'onoff']]],
  ['wenv', 'Wave envelope modulation', pairs(141, ['TME', 'LEV'])],
  ['wenv', 'Free envelope', [[149, 'TIME1', 'u'], [150, 'LVL1', 'u'], [151, 'TIME2', 'u'], [152, 'LVL2', 'u'], [153, 'TIME3', 'u'], [154, 'SUSLVL', 'u'], [155, 'RELTIME', 'u'], [156, 'RELLVL', 'u'], [123, 'LOOP', 'onoff'], [124, 'REL.LOOP', 'onoff']]],
  ['wenv', 'Free envelope modulation', pairs(157, ['TME', 'LEV'])],
  ['lfo', 'LFO 1', [...lfo(1, 161), [172, 'L1 RANGE', 'range'], [168, 'SYNC', 'onoff']]],
  ['lfo', 'LFO 1 envelope', [[169, 'DELAY', { format: (v) => (v ? String(v) : 'off') }], [170, 'ATTACK', 'u'], [171, 'DECAY', 'u']]],
  ['lfo', 'LFO 1 modulation', [[165, 'RTEMODS', 'src'], [166, 'RTEMODA', 's'], [167, 'LEVMODS', 'src']]],
  ['lfo', 'LFO 2', [...lfo(2, 173), [178, 'L2 RANGE', 'range'], [177, 'PH.SHIFT', { format: (v) => (v ? `${2 * v}°` : 'off') }, 'Phase after LFO 1']]],
  ['lfo', 'Global LFO', [[197, 'ENABLE', 'onoff'], [183, 'RATE', 'u'], [203, 'SHAPE', 'shape'], [235, 'SYMM', 's'], [198, 'MIDISYNC', 'onoff'], [199, 'MSYNCTO', list(BARS)], [182, 'HUMANZE', 'human']]],
  ['arp', 'Arpeggiator', [[184, 'MODE', list(['Off', 'Normal', 'OneShot', 'Hold'])], [186, 'BPM', { control: 'number' }], [185, 'CLOCK', list(CLOCKS)], [187, 'PATTERN', { options: RHYTHMS.map((t, i) => [i, `${i + 1}  ${t}`]) }, '16 steps: ● plays, · rests'],
    [188, 'PLAYDIR', list(['Up', 'Down', 'AltUp', 'AltDown'])], [189, 'RANGE', count(10, 0), 'Octaves']]],
  ['arp', 'Voices', [[201, 'PLAYMODE', list(PLAY_MODES)], [202, 'V.STEAL', list(['Last', 'First', 'Low', 'High']), 'The note that gives way when all voices play']]],
];
export const SECTIONS = [['osc', 'OSC'], ['wav', 'WAV'], ['mix', 'MIX'], ['vcf', 'VCF'], ['dvcf', 'Digital VCF'], ['vca', 'VCA'], ['env', 'ENV'], ['wenv', 'Wave, free ENV'], ['lfo', 'LFO'], ['arp', 'ARP, voices']].map(([key, label]) => ({ key, label }));
const range = ([min, max]) => ({ min, max });
/** min and max only where there is no list. */
const typed = (t, limits) => { const s = spec(t); return s.options ? s : { ...range(limits), ...s }; };
const word = (offset) => ({ offset, size: 2, littleEndian: true, signed: true });
/** On no page of the unit; the maker's document calls them reserved. */
export const RESERVED = [[190, 'NOTELEN'], [191, 'ORDER'], [192, 'TFACTOR'], [193, 'VELMODE'], [194, 'PATTLEN'], [195, 'PATTRES'], [196, 'MAXNOTES']];
const letters = (section) => Array.from({ length: LETTERS }, (_, i) => ({ key: `name${i + 1}`, offset: i, section, group: 'Name', label: `Character ${i + 1}`, min: 32, max: 126, hidden: true }));
export const SOUND_PARAMS = [
  ...PAGES.flatMap(([section, group, rows, dynamic]) => rows.map(([i, label, t, help]) => ({ key: `p${i}`, id: i, ...word(soundAt(i)), section, group, label, ...typed(t, SOUND_LIMITS[i]), ...(help ? { help } : {}), ...(dynamic ? { dynamic } : {}) }))),
  ...letters('osc'),
  ...RESERVED.map(([i, label]) => ({ key: `p${i}`, id: i, ...word(soundAt(i)), section: 'arp', group: 'Not used', label, ...typed(i === 195 ? 'onoff' : 'u', SOUND_LIMITS[i]), readOnly: true, hidden: true, generator: false })),
];
const NO_GRAPH = { envelope: false };
export const GROUP_INFO = {
  'Wave envelope': { envelope: (_ps, d) => ({ times: POINTS.map((i) => `p${125 + 2 * i}`), levels: POINTS.map((i) => `p${126 + 2 * i}`), start: 0, sustain: val(d, 145) }) },
  'Free envelope': { envelope: { times: ['p149', 'p151', 'p153', 'p155'], levels: ['p150', 'p152', 'p154', 'p156'], start: 0, sustain: 2 } },
  'Wave 1 meta': { note: 'WAVE sets the shape of the algorithm, META its depth or width.' },
  'Wave 2 meta': { note: 'WAVE sets the shape of the algorithm, META its depth or width.' },
  Transition: { note: 'Played in place of the waves; uses memory of the MW2 mode, so not together with it in a multi.' },
  ...Object.fromEntries(['LFO 1', 'LFO 2', 'Global LFO', 'VCA envelope modulation', 'VCF envelope modulation', 'Wave envelope loop'].map((g) => [g, NO_GRAPH])),
};
const POINT_ROWS = [{ label: 'Time', keys: POINTS.map((i) => `p${125 + 2 * i}`) }, { label: 'Level', keys: POINTS.map((i) => `p${126 + 2 * i}`) }];
export const LAYOUT = [...PAGES.map(([, group]) => (group === 'Wave envelope' ? { group, rows: POINT_ROWS, wide: true } : { group }))];

// ------------------------------------------------------------------ a multi: [word, name, spec, help] of each part
const three = (v) => String(v).padStart(3, '0');
const onoff = 'onoff';
const NOTE_LIST = { options: Array.from({ length: 108 }, (_, i) => [i + 1, keyName(i + 1)]) };
const PART_ROWS = {
  Part: [[0, 'ENABLE', onoff], [1, 'MIDI CH', count(16)], [2, 'P.BANK', { options: Array.from({ length: 16 }, (_, i) => [i, bankLabel(i)]) }], [3, 'P.SOUND', 'sound'], [12, 'P.VOL', 'u'], [13, 'PAN', { format: panText }], [14, 'PANMOD', onoff, 'Pan modulation of the sound'],
    [15, 'AUXOUT', list(['Aux A', 'Aux B', 'Aux C', 'Aux D']), 'Also heard at the main output'], [9, 'TRANSP', { format: signed, control: 'number', unit: ' st' }], [10, 'DETUNE', 's']],
  'Keys and velocity': [[4, 'K.LIM L', NOTE_LIST], [5, 'K.LIM H', NOTE_LIST], [6, 'V.LIM L', { control: 'number' }], [7, 'V.LIM H', { control: 'number' }], [8, 'V.CURVE', list(CURVES)]],
  Voices: [[25, 'V.TOTAL', { options: Array.from({ length: 8 }, (_, i) => [i + 1, String(i + 1)]) }, 'Voices kept for the part; part 1 is served first'], [24, 'V.STEAL', list(['M.Late', 'M.Early', 'Lowest', 'Highest'])], [26, 'LOCKVCF', onoff, 'Parts locked together share their VCF controls']],
  'MIDI filters': [[11, 'BCH.FILT', onoff, 'Bank changes'], [16, 'PCH.FILT', onoff, 'Program changes'], [17, 'PB.FILT', onoff, 'Pitch bend'], [18, 'MW.FILT', onoff, 'Mod wheel'], [19, 'AT.FILT', onoff, 'Aftertouch'], [20, 'PP.FILT', onoff, 'Poly pressure'], [21, 'VOL.FILT', onoff, 'Volume'], [22, 'PAN.FILT', onoff, 'Pan']],
};
/** The part's sound as number and name, from its bank. */
const soundList = (bank, ctx) => programChoices(ctx, { object: 'sound', values: Array.from({ length: COUNT }, (_, i) => i + 1), label: three, slot: (v) => [bank, v - 1] });
export const partKey = (p, k) => `t${p + 1}w${k}`;
const partParams = (p) => [
  ...Object.entries(PART_ROWS).flatMap(([group, rows]) => rows.map(([k, label, t, help]) => ({
    key: partKey(p, k), part: p, word: k, ...word(partAt(p, k)), section: `part${p}`, group, label, ...(help ? { help } : {}),
    ...(t === 'sound' ? { options: soundList(0), dynamic: (d, ctx) => ({ options: soundList(wordAt(d, partAt(p, 2)), ctx) }) } : label === 'MIDI CH' ? { options: Array.from({ length: 16 }, (_, i) => [i + 1, String(i + 1)]) } : typed(t, PART_LIMITS[k])),
  }))),
  { key: partKey(p, 23), part: p, word: 23, ...word(partAt(p, 23)), section: `part${p}`, group: 'Not used', label: 'Word 24', min: 0, max: 0, readOnly: true, hidden: true, generator: false },
];
export const MULTI_PARAMS = [...Array.from({ length: PARTS }, (_, p) => partParams(p)).flat(), ...letters('part0')];
if (Object.values(PART_ROWS).flat().length !== WORDS - 1) throw new Error('Waldorf M: a value of the multi parts is missing');

// ------------------------------------------------------------------ settings, by their number in message 7C
const PORTS = list(['off', 'DIN', 'USB', 'DIN+USB']);
const yes = { ...list(['no', 'yes']), control: 'switch' };
const num = { control: 'number' };
const CC = { options: Array.from({ length: 18 }, (_, i) => [102 + i, String(102 + i)]) };
const voices = (first) => Array.from({ length: 16 }, (_, i) => [first + i, `Voice ${i + 1}`, num, i > 7 ? 'Voice expansion' : '']);
const OWN = 'Set on the unit only';
const GLOBAL_PAGES = [
  ['system', 'System', [[1, 'Display Brightness', num], [2, 'LEDs Brightness', num], [3, 'Pop-Up Show Time', { options: Array.from({ length: 6 }, (_, i) => [i, `${i} sec`]) }], [4, 'Master Tune', { ...num, unit: ' Hz' }], [5, 'Transpose', { ...num, format: signed, unit: ' st' }],
    [12, 'Stereo Width', { format: (v) => (v ? String(v) : 'mono') }], [26, 'Master Volume', {}], [62, 'Instant patch load', yes], [25, 'Start in test mode', yes, OWN]]],
  ['midi', 'MIDI', [[6, 'MIDI Channel', { options: Array.from({ length: 16 }, (_, i) => [i + 1, String(i + 1)]) }], [10, 'CControls Send', PORTS, 'What the panel controls send'], [11, 'CControls Receive', list(['off', 'on'])], [9, 'MIDI Clock Mode', list(['Auto', 'Int', 'Ext'])], [14, 'MIDI Clock Send', PORTS],
    [13, 'Arpeggio Notes Out', PORTS], [8, 'Velocity Curve', list(['lin.pos', 'lin.neg', 'exp.pos', 'exp.neg', 'c/f pos', 'c/f neg', 'm.exp.+', 'm.exp.-', 'm.c/f +', 'm.c/f -'])], [7, 'Device ID', num, `${OWN}; the unit's messages carry none`]]],
  ['midi', 'CC controllers', [...'ABCDWXYZ'].map((c, i) => [15 + i, `CC Controller ${c}`, CC, `The controller behind the source Ctr ${c}`])],
  ['files', 'User wavetables and transitions', [[23, 'User WT Load Slot', { options: Array.from({ length: 32 }, (_, i) => [i, `${i}`]) }, 'User WT00-31: wtslot00.wav to wtslot31.wav on the SD card'], [24, 'User WT Load Skip', { options: [[1, '1'], [2, '2'], [3, '3'], [4, '4']] }, 'Takes every 1st to 4th wave of the file'],
    [63, 'Trans. file number', num, OWN], [64, 'Trans. load slot', num, OWN]]],
  ['random', 'Random start', [[54, 'Enable MOD RndInit', yes], ...['LFO', 'ENV', 'OSC', 'WAV', 'MIX', 'VCF', 'VCA'].map((n, i) => [55 + i, `${n} RndInit spread`, {}])]],
  ['voices', 'VCF tune', voices(27)], ['voices', 'VCA scale', voices(65)],
];
export const GLOBAL_SECTIONS = [['system', 'System'], ['midi', 'MIDI'], ['files', 'User WTs, transitions'], ['random', 'RND Init'], ['voices', 'Voice calibration']].map(([key, label]) => ({ key, label }));
export const GLOBAL_PARAMS = GLOBAL_PAGES.flatMap(([section, group, rows]) => rows.map(([n, label, t, help]) => ({
  key: `g${n}`, id: n, ...word(2 * n), section, group, label, ...(t.options ? t : { ...range(GLOBAL_LIMITS[n]), ...t }), ...(help ? { help } : {}), ...(READ_ONLY.includes(n) ? { readOnly: true } : {}),
})));
export const GLOBAL_INFO = { 'VCF tune': { note: 'Trims of this unit\'s own voices. "Send to unit" leaves them alone.' }, 'VCA scale': { note: 'Trims of this unit\'s own voices. "Send to unit" leaves them alone.' } };
/** The trims of this unit's own voices. */
export const isTrim = (n) => (n >= 27 && n <= 42) || (n >= 65 && n <= 80);
export { MODERN };
