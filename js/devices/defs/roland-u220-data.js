// Roland U-220 (rack) and U-20 (keyboard): the layout of their patches, timbres, rhythm sets, keyboard patches, chords, program
// maps and setups, their tones and their messages. All from their own operating systems (U-220 1.00-1.02, U-20 1.03 and 3.03),
// run in an emulator. docs/devices/roland-u220.md.
//
//   F0 41 dev 2B 12 a1 a2 a3 data sum F7   (11: request)      dev = SysEx Device ID less 1
//   a1 00, 01-07  blocks: bytes as half bytes, the low half first, at most 128 half bytes a message; any place in an area may be
//                 read or written by its own address
//   a1 10, 11     single settings of what is being played: one plain byte each, the value as it lies in its bits
//
// Both units have the same areas for patches, timbres and rhythm sets; the U-220 adds program maps, the U-20 its keyboard.
import { dt1, rq1, parseDt1, addrToInt, intToAddr } from '../../core/midi/roland.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { ccName } from '../../core/music.js';
import { programList } from '../generic/program-list.js';
import { CARDS } from './roland-u110-data.js';

export const MODEL = [0x2b], PARTS = [0, 1, 2, 3, 4, 5], BLOCK = 128;
export const PATCH = 80, TIMBRE = 32, RHYTHM = 784, KEYBOARD = 32, CHORD = 112, MAPS = 2048, INST = 12, FIRST = 35, INSTS = 64;
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const two = (n) => String(n).padStart(2, '0'), three = (n) => String(n).padStart(3, '0');
const signed = (n) => (n > 0 ? `+${n}` : String(n));
const list = (texts, first = 0) => texts.map((t, i) => [i + first, t]);
const words = (s) => list(s.split('|'));

// ------------------------------------------------------------------ tones
const run = (name, n, first = 1) => upTo(n).map((i) => `${name}${i + first}`);
/** The 128 internal tones, as the display names them. */
export const TONES = [
  ...run('A.PIANO ', 10), ...run('E.PIANO ', 5), ...run('BRIGHT EP', 2), ...run('VIB ', 3), ...run('BELL ', 2), 'MARIMBA', ...run('A.GUITAR ', 5), ...run('E.GUITAR ', 4),
  ...run('HEAVY.EG ', 2), ...run('SLAP ', 12), ...run('FINGERED ', 2), ...run('PICKED ', 2), ...run('FRETLESS ', 2), 'AC.BASS', ...run('SYN.BASS ', 8), ...run('CHOIR ', 4), ...run('STRINGS ', 4),
  ...run('E.ORGAN ', 9), ...run('R.ORGAN ', 2), ...run('SOFT TP ', 2), ...run('TP / TRB ', 3), ...run('SAX ', 5), 'BRASS 1', 'FLUTE 1', ...run('SHAKU ', 2), 'FANTASIA', 'BELL PAD', 'SYN CHOIR', 'BREATH VOX',
  ...run('SYN.VOX ', 2), 'L.CALLIOPE', 'CALLIOPE', 'METAL HIT', 'RICH BRASS', ...run('JP.BRASS ', 2), 'BRASTRINGS', ...run('STRINGPAD', 2), 'JP.STRINGS', 'PIZZAGOGO', 'FANTA BELL', 'SPECT BELL', 'BELL DRUM',
  'SYNTH HARP', ...run('PULSEWAVE', 3), ...run('SAW WAVE ', 2), 'PIZZ', 'METAL', 'BREATH', 'NAILS', ...run('SPECTRUM ', 2), 'N.DANCE', 'DRUMS',
];
export const DRUMS = 127;
/** Internal, then the SN-U110 cards by the number the unit shows for them. */
export const MEDIA = upTo(32).map((n) => [n, n ? `${two(n)} ${CARDS.get(n)?.[1] || CARDS.get(n)?.[0] || ''}`.trim() : 'I Internal']);
export const tonesOf = (media) => (media ? CARDS.get(media)?.[2]?.map(([n]) => n) : TONES) ?? null;
export const toneOf = (media, n) => tonesOf(media)?.[n] ?? null;
/** As the display writes it: I-002 A.PIANO 2, 08-001 FANTASIA. */
export const toneLabel = (media, n) => `${media ? two(media) : 'I'}-${three(n + 1)}${toneOf(media, n) ? ` ${toneOf(media, n)}` : ''}`;
const NUMBERS = upTo(128).map((n) => [n, three(n + 1)]), INTERNAL = TONES.map((t, n) => [n, `${three(n + 1)} ${t}`]);
/** The tones of a card by name; plain numbers for a card without a list. `now`: the value in use, always there. */
export function toneOptions(media, now) {
  const t = tonesOf(media);
  if (!t) return NUMBERS;
  const out = media ? t.map((x, n) => [n, `${three(n + 1)} ${x}`]) : INTERNAL;
  return now >= out.length ? [...out, [now, `${three(now + 1)} (not on this card)`]] : out;
}

// ------------------------------------------------------------------ value texts
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const keyName = (n) => `${NOTES[((n % 12) + 12) % 12]}${Math.floor(n / 12) - 1}`;
const KEYS = upTo(128).map((n) => [n, keyName(n)]);
const CHANNELS = upTo(16).map((i) => [i, two(i + 1)]);
const CH_OFF = [...CHANNELS, [16, 'Off']];
const ONOFF = list(['Off', 'On']);
const BEND_DOWN = [-36, -24, ...upTo(13).map((i) => i - 12)], SENS = [...BEND_DOWN, ...upTo(12).map((i) => i + 1)];
const semis = (l) => ({ options: l.map((v, i) => [i, signed(v)]), default: l.indexOf(0), help: 'Semitones' });
/** The controllers a patch or a keyboard patch may use: 0-5, 7-31, 64-95, Off. */
export const CONTROLLERS = [...upTo(6), ...upTo(25).map((i) => i + 7), ...upTo(32).map((i) => i + 64), null];
const CC = CONTROLLERS.map((c, i) => [i, c === null ? '#Off' : `#${two(c)} ${ccName(c) || ''}`.trim()]);
const CONTROLS = words('Timbre Level|Env Attack|Env Decay|Env Sustain|Env Release|A.Bend Depth|A.Bend Rate|Detune Depth|Vib Rate|Vib Waveform|Vib Depth|Vib Delay|Vib RiseTime|Vib ModDepth|Chrs Level|Chrs Rate|ChrsFeedback|Rev Level|DlayFeedback');
const PAN = words('7>|6>|5>|4>|3>|2>|1>|><|<1|<2|<3|<4|<5|<6|<7|Rnd');
const amount = (max, more) => ({ min: 0, max, ...more });
const plusMinus = (max, bias, more) => ({ min: -max, max, bias, format: signed, ...more });
const FASTER = 'An offset to the tone\'s own envelope.';
export const G = { tone: 'Tone', level: 'Level', pitch: 'Pitch', vib: 'Vibrato', chorus: 'Chorus', reverb: 'Reverb', ctrl: 'Control changes', out: 'Output', midi: 'MIDI', inst: 'Instrument' };

/** A setting in a 16-bit word (low byte first) at `word`: the byte it lies in, or both. */
const place = (word, shift, bits) => (shift + bits <= 8 ? { offset: word, shift, bits } : shift >= 8 ? { offset: word + 1, shift: shift - 8, bits } : { offset: word, size: 2, littleEndian: true, shift, bits });
/** [key, label, group, word, shift, bits, the rest] -> a parameter; `at` its address among the single settings. */
const make = ([key, label, group, word, shift, bits, more], base, at, extra = {}) => ({ key, label, group, ...place(base + word, shift, bits), default: 0, ...more, at, ...extra });
const toneOfData = (base) => (d) => { const w = d[base] | (d[base + 1] << 8); return { options: toneOptions((w >> 7) & 31, w & 127) }; };
const withTone = (p, base) => (p.tone ? { ...p, dynamic: toneOfData(base) } : p);

// ------------------------------------------------------------------ timbre: 10 1t 18-31, in this order
const TIMBRE_FIELDS = [
  ['media', 'Card', G.tone, 12, 7, 5, { options: MEDIA, relayout: true, help: 'By its number: SN-U110-05 is 05' }],
  ['tone', 'Tone', G.tone, 12, 0, 7, { options: NUMBERS, tone: true }],
  ['level', 'Level', G.level, 14, 8, 7, amount(127, { default: 127 })],
  ['velo', 'Velo Sens', G.level, 14, 0, 4, plusMinus(7, 8, { default: 7 })],
  ['cpLevel', 'Ch After Sens', G.level, 14, 4, 4, plusMinus(7, 8, { help: 'Channel aftertouch to the level' })],
  ['envA', 'Env A', G.level, 16, 0, 4, plusMinus(7, 8, { help: FASTER })], ['envD', 'Env D', G.level, 16, 4, 4, plusMinus(7, 8, { help: FASTER })],
  ['envS', 'Env S', G.level, 16, 8, 4, plusMinus(7, 8, { help: FASTER })], ['envR', 'Env R', G.level, 16, 12, 4, plusMinus(7, 8, { help: FASTER })],
  ['coarse', 'Coarse', G.pitch, 18, 8, 6, plusMinus(24, 32, { help: 'Semitones' })], ['fine', 'Fine', G.pitch, 18, 0, 7, plusMinus(50, 64, { help: 'Cents' })],
  ['bendDown', 'Bender Range down', G.pitch, 20, 0, 5, { ...semis(BEND_DOWN), default: BEND_DOWN.indexOf(-2) }], ['bendUp', 'Bender Range up', G.pitch, 20, 5, 4, amount(12, { default: 2, help: 'Semitones' })],
  ['cpPitch', 'Ch After Sens', G.pitch, 22, 5, 5, semis(SENS)], ['ppPitch', 'Poly After Sens', G.pitch, 22, 0, 5, semis(SENS)],
  ['autoDepth', 'Auto Bend Depth', G.pitch, 20, 9, 5, { ...semis(SENS), help: 'Semitones a note starts away from its pitch' }], ['autoRate', 'Auto Bend Rate', G.pitch, 22, 10, 4, amount(15)],
  ['detune', 'Detune Depth', G.pitch, 12, 12, 4, amount(15, { help: 'How far the two voices of a tone lie apart, for tones made that way' })],
  ['rate', 'Rate', G.vib, 26, 0, 6, amount(63, { default: 50 })], ['wave', 'Waveform', G.vib, 26, 8, 4, { options: words('Tri|Sine|Square|SawUp|SawDwn|Trill1|Trill2|Randm1|Randm2|Randm3|Randm4') }],
  ['depth', 'Depth', G.vib, 24, 12, 4, amount(15)], ['delay', 'Delay Time', G.vib, 24, 8, 4, amount(15)], ['rise', 'Rise Time', G.vib, 28, 0, 4, amount(15)],
  ['mod', 'Modulation Depth', G.vib, 24, 4, 4, amount(15, { default: 4, help: 'Vibrato added by modulation (controller 1)' })],
  ['cpVib', 'Ch After Sens', G.vib, 28, 8, 4, amount(15)], ['ppVib', 'Poly After Sens', G.vib, 28, 12, 4, amount(15)],
];
export const timbreParams = TIMBRE_FIELDS.map((f, i) => withTone(make(f, 0, 0x18 + i), 12));

// ------------------------------------------------------------------ rhythm set: 11 00 18-19, and 11 kk 00-13 for key kk
export const RHYTHM_KEYS = upTo(INSTS).map((i) => FIRST + i);
const MUTE = [[34, 'Off'], ...RHYTHM_KEYS.map((k) => [k, keyName(k)])];
const INST_FIELDS = [
  ['media', 'Card', G.tone, 0, 7, 5, { options: MEDIA, relayout: true }], ['tone', 'Tone', G.tone, 0, 0, 7, { options: NUMBERS, default: DRUMS, tone: true }],
  ['source', 'Source', G.tone, 8, 0, 7, { options: KEYS, help: 'The key of the tone that sounds: with DRUMS, which drum' }], ['mute', 'Mute', G.tone, 8, 8, 7, { options: MUTE, default: 34, help: 'The key whose sound this one cuts off' }],
  ['level', 'Level', G.level, 10, 4, 5, amount(31, { default: 31 })], ['velo', 'V.Sens', G.level, 6, 0, 4, plusMinus(7, 8, { default: 7 })],
  ['mode', 'Env Mode', G.level, 4, 15, 1, { options: words('Sustain|NoSustain'), default: 1, help: 'NoSustain: the sound plays to its end whatever the key does' }],
  ['envA', 'Env A', G.level, 6, 4, 4, plusMinus(7, 8, { help: FASTER })], ['envD', 'Env D', G.level, 6, 8, 4, plusMinus(7, 8, { help: FASTER })], ['envR', 'Env R', G.level, 6, 12, 4, plusMinus(7, 8, { help: FASTER })],
  ['coarse', 'Coarse', G.pitch, 2, 7, 5, semis(SENS)], ['fine', 'Fine', G.pitch, 2, 0, 7, plusMinus(50, 64, { help: 'Cents' })],
  ['cpPitch', 'Ch After Sens', G.pitch, 4, 10, 5, semis(SENS)], ['ppPitch', 'Poly Aft Sens', G.pitch, 4, 5, 5, semis(SENS)], ['random', 'Pitch Randomize', G.pitch, 10, 11, 4, amount(15)],
  ['autoDepth', 'Auto Bend Dpth', G.pitch, 4, 0, 5, semis(SENS)], ['autoRate', 'Auto Bend Rate', G.pitch, 2, 12, 4, amount(15)], ['detune', 'Detune Depth', G.pitch, 0, 12, 4, amount(15)],
  ['out', 'Assign', G.out, 10, 9, 2, {}], ['pan', 'Pan', G.out, 10, 0, 4, { options: PAN, default: 7 }],
];
export const instAt = (i) => 14 + i * INST;

// ------------------------------------------------------------------ patch: 10 04 18-28 common, 60-66 rhythm part, 10 05 p0-pC part p
export const partAt = (p) => 30 + 8 * p;
const COMMON_FIELDS = [
  ['chType', 'Type', G.chorus, 14, 13, 3, { options: words('Chorus1|Chorus2|FB-Chorus|Flanger|Short Delay') }], ['chOut', 'Out', G.chorus, 18, 15, 1, { options: words('Pre Rev|Post Rev'), help: 'Pre Rev: the chorus goes through the reverb' }],
  ['chDelay', 'Delay Time', G.chorus, 16, 0, 5, amount(31, { default: 10 })], ['chLevel', 'Level', G.chorus, 12, 6, 5, amount(31, { default: 20 })], ['chRate', 'Rate', G.chorus, 12, 0, 5, amount(31, { default: 6 })],
  ['chDepth', 'Depth', G.chorus, 12, 11, 5, amount(31, { default: 16 })], ['chFeedback', 'Feedback', G.chorus, 14, 7, 6, plusMinus(31, 32)],
  ['rvType', 'Type', G.reverb, 18, 12, 3, { options: words('Room1|Room2|Room3|Hall1|Hall2|Gate|Delay|CrossDelay'), default: 3, relayout: true }], ['rvTime', 'Time', G.reverb, 14, 0, 5, amount(31, { default: 16 })],
  ['rvLevel', 'Level', G.reverb, 18, 0, 5, amount(31, { default: 16 })], ['rvFeedback', 'Delay FB', G.reverb, 16, 11, 5, amount(31, { help: 'How often the delay repeats', dynamic: (d) => ({ hidden: ((d[19] >> 4) & 7) < 6 }) })],
  ...[0, 1, 2].flatMap((i) => [[`cc${i}`, `Prm${i + 1} control`, G.ctrl, 20 + 2 * i, 0, 7, { options: CC, default: 63, help: 'The controller that moves the setting beside it' }], [`prm${i}`, `Prm${i + 1} moves`, G.ctrl, 20 + 2 * i, 8, 5, { options: CONTROLS }]]),
];
/** The unit lets the seven together have 30 at most: a higher value is cut to what is left. */
const reserved = (d) => PARTS.reduce((n, p) => n + (d[partAt(p) + 1] & 31), d[26] & 31);
const RESERVE = { ...amount(30), reserve: true, help: 'Voices kept for this part, of 30 in all' };
const timbreNumber = (kind) => (v) => (kind === 'u220' ? `T-${three(v + 1)}` : `${'AB'[v >> 6]}${((v >> 3) & 7) + 1}${(v & 7) + 1}`);
const PART_FIELDS = (kind) => [
  ['timbre', 'Timbre', G.tone, 0, 0, 7, { ...programList({ object: 'patch', count: 128, label: timbreNumber(kind) }), help: 'The timbre in the memory this part plays' }],
  ['reserve', 'Voice Reserve', G.midi, 0, 8, 5, RESERVE], ['ch', 'Rx Ch', G.midi, 2, 0, 5, { options: CH_OFF }],
  ['lo', 'Key Range Lo', G.midi, 4, 0, 7, { options: KEYS }], ['hi', 'Key Range Hi', G.midi, 4, 8, 7, { options: KEYS, default: 127 }],
  ...(kind === 'u220'
    ? [['above', 'Lvl', G.midi, 6, 0, 7, { options: words('Above|Below'), help: 'Notes above or below the threshold sound' }], ['thresh', 'V.Thresh', G.midi, 6, 8, 7, { min: 1, max: 127, default: 1, help: 'Velocity threshold' }]]
    : [['vHi', 'Velo Range Hi', G.midi, 6, 8, 7, { min: 1, max: 127, default: 127 }], ['vLo', 'Velo Range Lo', G.midi, 6, 0, 7, { min: 1, max: 127, default: 1 }]]),
  ['level', 'Level', G.out, 2, 5, 7, amount(127, { default: 127 })],
  ['out', 'Output Asgn', G.out, 0, 13, kind === 'u220' ? 3 : 2, { options: words(kind === 'u220' ? 'Dry|Rev|Cho|Dir1|Dir2' : 'Dry|Rev|Cho|Dir'), default: 1, help: 'Dry, through the reverb, through the chorus, or a direct output' }], ['pan', 'Pan', G.out, 2, 12, 4, { options: PAN, default: 7 }],
  ['rxVol', 'Rx Volume', G.midi, 0, 7, 1, { options: ONOFF, default: 1, ...late(kind) }], ['rxPan', 'Rx Pan', G.midi, 4, 15, 1, { options: ONOFF, default: 1, ...late(kind) }], ['rxHold', 'Rx Hold', G.midi, 4, 7, 1, { options: ONOFF, default: 1, ...late(kind) }],
];
const late = (kind) => (kind === 'u20' ? { help: 'Not in OS 1.03' } : {});
const RPART_FIELDS = (kind) => [
  ['set', 'Rhythm Set', G.tone, 26, 5, 3, programList({ object: 'rhythm', count: 4, label: (v) => (kind === 'u220' ? `R-${v + 1}` : `#${v + 1}`) })],
  ['reserve', 'Voice Reserve', G.midi, 26, 0, 5, RESERVE], ['ch', 'Rx Ch', G.midi, 26, 8, 5, { options: CH_OFF, default: 9 }], ['level', 'Level', G.out, 28, 0, 7, amount(127, { default: 127 })],
  ['boost', 'Boost', G.out, 28, 7, 1, { options: ONOFF, ...late(kind) }], ['rxVol', 'Rx Volume', G.midi, 26, 14, 1, { options: ONOFF, default: 1, ...late(kind) }], ['rxHold', 'Rx Hold', G.midi, 26, 13, 1, { options: ONOFF, default: 1, ...late(kind) }],
];

// ------------------------------------------------------------------ the U-20's keyboard patch: 10 01 18-30; its chords: 10 02 / 10 03 18-77
const PLAYED = 'Tx Ch: the channel the keyboard plays on', TX_SET = [...CHANNELS, [16, 'Set']], TX_ALL = [...TX_SET, [17, 'Tx']];
const source = [[0, 'Tx Ch'], [1, 'Tx Ctrl Ch']];
const chordFields = (n, w) => [
  [`chord${n}`, `Chord ${n}`, 'Chords', w, 4, 3, programList({ object: 'chord', count: 8, label: (v) => `#${v + 1}` })], [`chOff${n}`, `Chord ${n} KeyOffset`, 'Chords', w, 0, 4, amount(11, { help: 'Moves the chord\'s keys, in semitones' })],
  [`chTrig${n}`, `Chord ${n} Retrig`, 'Chords', w, 8, 2, { options: words('Off|Low|Hi'), help: 'Which notes start again when the next chord shares some with this one' }],
];
const KEYBOARD_FIELDS = [
  ['pgm', 'Pgm#', 'MIDI', 16, 8, 8, { options: [...upTo(128).map((v) => [v, three(v + 1)]), [128, 'P.N'], [129, 'Off']], default: 128, help: 'The program change sent with this patch. P.N: the patch\'s own number' }],
  ['txCh', 'Tx Ch', 'MIDI', 12, 0, 5, { options: TX_SET, default: 16, help: 'The channel the keys play on. Set: the Tx Setup Ch of the Setup page' }], ['arpCh', 'Tx Arp Ch', 'MIDI', 12, 5, 5, { options: TX_ALL, default: 17, help: `The arpeggio and chords. ${PLAYED}` }],
  ['ctrlCh', 'Tx Ctrl Ch', 'MIDI', 12, 10, 5, { options: TX_ALL, default: 17, help: 'Program changes and controllers' }],
  ['extCh', 'EXT Ch', 'Controllers', 16, 7, 1, { options: source, help: 'The external pedal' }], ['ext', 'EXT control', 'Controllers', 16, 0, 7, { options: CC, default: 63 }],
  ['c1Ch', 'C1 Ch', 'Controllers', 14, 7, 1, { options: source }], ['c1', 'C1 control', 'Controllers', 14, 0, 7, { options: CC, default: 63 }], ['c2Ch', 'C2 Ch', 'Controllers', 14, 15, 1, { options: source }], ['c2', 'C2 control', 'Controllers', 14, 8, 7, { options: CC, default: 63 }],
  ['vOffset', 'Velo Offset', 'Keys', 20, 7, 7, { min: 1, max: 127, default: 1, help: 'OS 1.03 calls it the low end of the Velocity Range' }], ['vSens', 'Velo Sens', 'Keys', 20, 0, 7, amount(127, { default: 127, help: 'OS 1.03 calls it the high end of the Velocity Range' })],
  ['transpose', 'Key Transpose', 'Keys', 18, 0, 7, plusMinus(36, 64, { help: 'Semitones, while the transpose button is on' })],
  ...chordFields(1, 22),
  ['arpType', 'Arpeggio Type', 'Arpeggio', 20, 14, 2, { options: words('Up|Down|Up&Down|Random') }], ['arpRate', 'Arpeggio Rate', 'Arpeggio', 18, 7, 7, amount(127, { default: 100 })],
  ['trOn', 'Transpose button', 'Keys', 12, 15, 1, { options: ONOFF }], ['chordOn', 'Chord button', 'Chords', 18, 14, 2, { options: words('Off|Chord 1|Chord 2') }], ['arpOn', 'Arpeggio button', 'Arpeggio', 22, 7, 1, { options: ONOFF }],
  ...chordFields(2, 24),
];
export const keyboardParams = KEYBOARD_FIELDS.map((f, i) => make(f, 0, i ? 0x19 + i : 0x18));
/** A chord: for each of the 12 keys up to 8 notes, in semitones above the C of the key's octave; the first empty one ends it. */
const NOTE = [[-128, '-'], ...upTo(97).map((i) => [i - 48, keyName(i - 48 + 60)])];
export const chordParams = upTo(12).flatMap((k) => upTo(8).map((n) => ({ key: `n${k}_${n}`, label: `${NOTES[k]} note ${n + 1}`, group: 'Notes for each key', offset: 12 + 8 * k + n, signed: true, options: NOTE, default: -128, relayout: true, at: 0x18 + 8 * k + n })));
export const chordLayout = [{ group: 'Notes for each key', rows: NOTES.map((k, i) => ({ label: k, keys: upTo(8).map((n) => `n${i}_${n}`) })) }];

// ------------------------------------------------------------------ setup, the U-220's program maps
const RX = words('Map1|Map2|Map3|Map4|Dir|Off');
const rx = (key, label, shift, help) => [key, label, 'MIDI', 6, shift, 3, { options: RX, default: 4, help }];
// the unit takes neither its device ID nor Rx SysEx from a message: both stay as its panel set them
const DEVICE = (group) => ['dev', 'SysEx Device ID', group, 4, 8, 5, { options: list(upTo(32).map((v) => String(v + 1))), default: 16, readOnly: true, help: 'Set on the unit\'s panel. The editor finds it' }];
const SETUP_FIELDS = (kind) => [
  ['tune', 'Master Tune', 'Tuning', 0, 0, 8, { min: 0, max: 255, default: 126, format: (v) => `${(427.4 + v / 10).toFixed(1)} Hz` }],
  ['chorus', 'Chorus', 'Effects', 0, 13, 1, { options: ONOFF, default: 1, at: 0 }], ['reverb', 'Reverb', 'Effects', 0, 12, 1, { options: ONOFF, default: 1, at: 1 }], ['contrast', 'LCD Contrast', 'Display', 0, 8, 4, amount(15, { default: 10, at: 2 })],
  ...(kind === 'u220' ? [
    DEVICE('MIDI'), ['ctrl', 'Rx Control Ch', 'MIDI', 4, 0, 5, { options: CH_OFF, default: 15, help: 'Program changes on this channel choose patches' }],
    rx('rxPatch', 'Rx Patch Change', 0, 'Dir: program 1-64 is patch 1-64. Map1-4: through a program map'), rx('rxTimbre', 'Rx Timbre Change', 4, 'Program changes on a part\'s channel'),
    rx('rxRhythm', 'Rx Rhythm Change', 8, 'Program changes on the rhythm part\'s channel'), rx('rxInst', 'Rx R.Inst Assign', 12, 'Which key plays which instrument of the rhythm set'),
  ] : [
    ['local', 'Local Control', 'MIDI', 2, 15, 1, { options: ONOFF, default: 1 }], ['dump', 'SysEx Patch Dump', 'MIDI', 2, 14, 1, { options: ONOFF, help: 'On: the pages follow a patch chosen on the U-20' }],
    DEVICE('MIDI'), ['kbCtrl', 'Rx Control Ch (Kybd)', 'MIDI keyboard', 2, 8, 5, { options: CH_OFF, default: 16, help: 'Program changes here choose keyboard patches' }], ['txSetup', 'Tx Setup Ch', 'MIDI keyboard', 2, 0, 5, { options: CHANNELS }],
    ['txCC', 'Tx Control Change', 'MIDI keyboard', 2, 5, 1, { options: ONOFF, default: 1 }], ['txPC', 'Tx Program Change', 'MIDI keyboard', 2, 6, 1, { options: ONOFF, default: 1 }], ['txCP', 'Tx Ch Aftertouch', 'MIDI keyboard', 2, 7, 1, { options: ONOFF, default: 1 }], ['txAS', 'Tx Active Sensing', 'MIDI keyboard', 2, 13, 1, { options: ONOFF, default: 1 }],
    ['ctrl', 'Rx Control Ch (Sound)', 'MIDI sound', 4, 0, 5, { options: CH_OFF, default: 15, help: 'Program changes here choose sound patches' }], ['rxTimbre', 'Rx Timbre Change', 'MIDI sound', 4, 7, 1, { options: ONOFF, default: 1, help: 'Program changes on a part\'s channel' }],
  ]),
];
const MAP_KINDS = [['Patch', 0, 'performance', 64, (v) => `P-${two(v + 1)}`], ['Timbre', 512, 'patch', 128, (v) => `T-${three(v + 1)}`], ['Rhythm', 1024, 'rhythm', 4, (v) => `R-${v + 1}`]];
export const mapParams = [
  ...MAP_KINDS.flatMap(([what, at, object, n, label], k) => upTo(512).map((i) => {
    const names = programList({ object, count: n, label }), end = [[n, 'Dir'], [n + 1, 'Off']];
    return { key: `${'ptr'[k]}${i}`, label: `Pgm ${(i & 127) + 1}`, group: `${what} map ${(i >> 7) + 1}: Pgm ${(i & 112) + 1}-${(i & 112) + 16}`, offset: at + i, options: [...names.options, ...end], dynamic: (d, ctx) => ({ options: [...names.dynamic(d, ctx).options, ...end] }), default: n, section: `${k}${i >> 7}` };
  })),
  ...upTo(512).map((i) => ({ key: `i${i}`, label: `Key ${keyName(i & 127)}`, group: `R.Inst map ${(i >> 7) + 1}: ${keyName(i & 112)} to ${keyName((i & 112) + 15)}`, offset: 1536 + i, options: [...RHYTHM_KEYS.map((x, v) => [v, keyName(x)]), [64, 'Dir'], [65, 'Off']], default: 64, section: `3${i >> 7}` })),
];
export const mapSections = ['Patch', 'Timbre', 'Rhythm', 'R.Inst'].flatMap((w, k) => upTo(4).map((m) => ({ key: `${k}${m}`, label: `${w} map ${m + 1}` })));

// ------------------------------------------------------------------ data
const CHARS = 12;
export const getName = (d) => String.fromCharCode(...d.slice(0, CHARS)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
export const withName = (d, text) => { const o = Uint8Array.from(d); for (let i = 0; i < CHARS; i++) o[i] = (text.charCodeAt(i) || 32) & 0x7f; return o; };
/** What the panel offers for a name. */
export const NAME_CHARS = ' ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-/+*.,:;=!"#$%&\'()<>{}[]_?';
const fill = (n, params, name) => { const d = name ? withName(new Uint8Array(n), name) : new Uint8Array(n); for (const p of params) writeParam(d, p, p.default ?? 0); return d; };
/** Every setting inside its limits; bits without one stay as they are (both systems ignore them). */
const within = (d, n, params) => { const o = new Uint8Array(n); o.set(Uint8Array.from(d).subarray(0, n)); for (const p of params) { const v = readParam(o, p), ok = p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max; if (!ok) writeParam(o, p, p.options ? p.default ?? 0 : Math.max(p.min, Math.min(p.max, v))); } return o; };
/** The last two bytes of a patch: "V3". A patch without them is from an OS that did not know Rx Volume, Rx Pan and Rx Hold (U-20 1.03),
 *  and the later ones switch these on in it whatever its bits say. */
const VERSION = [0x56, 0x33];
const RX_BITS = PARTS.flatMap((p) => [[partAt(p), 0x80], [partAt(p) + 4, 0x80], [partAt(p) + 5, 0x80]]);
function upToDate(d, kind) { if (VERSION.some((v, i) => d[78 + i] !== v)) { for (const [at, bits] of kind === 'u20' ? [...RX_BITS, [27, 0x60]] : RX_BITS) d[at] |= bits; d.set(VERSION, 78); } return d; }
/** The other unit's patches, by the one place where the two differ: the U-220 has Above (0) or Below (1) a threshold where the U-20 has
 *  the low and the high velocity. 0 is no velocity of a U-20 and 2-127 no switch of a U-220; 1 means the same on both. Its Dir2 is
 *  the U-20's Dir. `at`: the place of o[0] in the patches (they follow each other). */
export function adopt(o, kind, at = 0) {
  for (let i = 0; i < o.length - 1; i++) {
    const n = (at + i) % PATCH - partAt(0), p = n % 8;
    if (n < 0 || n >= 48) continue;
    if (p === 6 && kind === 'u20' && !o[i]) { o[i] = Math.max(1, o[i + 1] & 127); o[i + 1] = 127; } else if (p === 6 && kind === 'u220' && (o[i] & 127) > 1) { o[i + 1] = o[i] & 127; o[i] = 0; }
    if (p === 0 && kind === 'u20' && o[i + 1] & 0x80) o[i + 1] = (o[i + 1] & 31) | 0x60;
  }
  return o;
}
/** Notes from the front, none after the first empty one. */
const packChord = (d) => { for (let k = 0; k < 12; k++) { const at = CHARS + 8 * k, notes = Array.from(d.slice(at, at + 8)).filter((v) => v !== 0x80); for (let n = 0; n < 8; n++) d[at + n] = notes[n] ?? 0x80; } return d; };

// ------------------------------------------------------------------ messages
export const nib = (d) => Array.from(d).flatMap((b) => [b & 15, b >> 4]);
export const unnib = (d) => upTo(d.length >> 1).map((i) => (d[2 * i] & 15) | ((d[2 * i + 1] & 15) << 4));
export const write = (dev, addr, data) => dt1(MODEL, dev & 31, addr, Array.from(data));
/** `d` as blocks from address `addr`. */
export const blocks = (dev, addr, d) => { const n = nib(d), out = [], at = addrToInt(addr); for (let i = 0; i < n.length; i += BLOCK) out.push(write(dev, intToAddr(at + i, 3), n.slice(i, i + BLOCK))); return out; };
export const ask = (dev, addr, bytes) => rq1(MODEL, dev & 31, addr, 2 * bytes);
export const offsetAddr = (addr, bytes) => intToAddr(addrToInt(addr) + 2 * bytes, 3);
export const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0] && (raw[4] === 0x11 || raw[4] === 0x12);
const rawOf = (d, p) => { const w = p.size === 2 ? d[p.offset] | (d[p.offset + 1] << 8) : d[p.offset]; return (w >> (p.shift ?? 0)) & ((1 << (p.bits ?? 8)) - 1); };

/** Everything that differs between the units: `kind` 'u220' or 'u20'. */
export function layout(kind) {
  const u220 = kind === 'u220';
  const instOut = words(u220 ? 'Dry|Rev|Cho|Dir1' : 'Dry|Rev|Cho|Dir');
  const partFields = PART_FIELDS(kind);
  const patchParams = [
    ...COMMON_FIELDS.map((f, i) => make(f, 0, 0x18 + i, { section: 'common', a2: 4 })),
    ...PARTS.flatMap((p) => partFields.map((f, i) => make([`p${p}_${f[0]}`, ...f.slice(1)], partAt(p), p << 4 | i, { section: `part${p}`, part: p, a2: 5 }))),
    ...RPART_FIELDS(kind).map((f, i) => make([`r_${f[0]}`, ...f.slice(1)], 0, 0x60 + i, { section: 'rhythm', a2: 4 })),
  ];
  for (const p of patchParams) if (p.reserve) p.dynamic = (d) => { const v = readParam(d, p); return { max: Math.max(v, 30 - reserved(d) + v) }; };
  const rhythmParams = [
    make(['bendDown', 'Bender Range down', G.pitch, 12, 0, 5, { ...semis(BEND_DOWN), default: BEND_DOWN.indexOf(-2) }], 0, 0x18, { section: 'common', a2: 0 }), make(['bendUp', 'Bender Range up', G.pitch, 12, 5, 4, amount(12, { default: 2, help: 'Semitones' })], 0, 0x19, { section: 'common', a2: 0 }),
    ...RHYTHM_KEYS.flatMap((k, i) => INST_FIELDS.map((f, n) => withTone(make([`k${k}_${f[0]}`, ...f.slice(1)], instAt(i), n, { section: `k${k}`, a2: k, ...(f[0] === 'out' ? { options: instOut, default: 1 } : {}), ...(f[0] === 'source' ? { default: k, ...(u220 ? { options: KEYS.map(([v, t]) => [v, `${v} (${t})`]) } : {}) } : {}) }), instAt(i)))),
  ];
  const setupParams = SETUP_FIELDS(kind).map((f) => make(f, 0, f[6].at));
  const SETUP = u220 ? 8 : 6;
  /** The bits the unit keeps to itself: SysEx reception (on, or nothing here works) and the device ID (the one in use). */
  const cleanSetup = (d, dev) => { const o = within(d, SETUP, setupParams); o[5] = (o[5] & ~0x20) | 0x20; if (dev !== undefined) o[5] = (o[5] & ~31) | (dev & 31); return o; };
  const initPatch = () => { const d = fill(PATCH, patchParams, 'INIT PATCH'); for (const p of PARTS) { writeParam(d, patchParams.find((x) => x.key === `p${p}_ch`), p); writeParam(d, patchParams.find((x) => x.key === `p${p}_timbre`), p); } d.set(VERSION, 78); return d; };
  /** The objects: their bytes, their place among what is played (`live`, one per n) and in the memory (`banks`). */
  const objects = {
    performance: { size: PATCH, params: patchParams, init: initPatch, clean: (d) => within(upToDate(adopt(Uint8Array.from(d), kind), kind), PATCH, patchParams), live: [[0, 6, 0]], name: [0x10, 4], count: 64, banks: u220 ? [[3, 0, 0]] : [[3, 0, 0], [3, 0x50, 0]], one: (p) => [0x10, p.a2, p.at] },
    patch: { size: TIMBRE, params: timbreParams, init: () => fill(TIMBRE, timbreParams, 'INIT TIMBRE'), clean: (d) => within(d, TIMBRE, timbreParams), live: PARTS.map((p) => [0, 0x10 + p, 0]), name: [0x10, 0x10], count: 128, banks: u220 ? [[2, 0, 0]] : [[2, 0, 0], [2, 0x40, 0]], one: (p, n) => [0x10, 0x10 + n, p.at] },
    rhythm: { size: RHYTHM, params: rhythmParams, init: () => fill(RHYTHM, rhythmParams, 'INIT RHYTHM'), clean: (d) => within(d, RHYTHM, rhythmParams), live: [[0, 0x20, 0]], name: [0x11, 0], count: 4, banks: u220 ? [[5, 0, 0]] : [[5, 0, 0], [5, 0x31, 0]], one: (p) => [0x11, p.a2, p.at] },
    ...(u220 ? { map: { size: MAPS, params: mapParams, init: () => fill(MAPS, mapParams), clean: (d) => within(d, MAPS, mapParams), live: [[7, 0, 0]] } } : {
      keyboard: { size: KEYBOARD, params: keyboardParams, init: () => fill(KEYBOARD, keyboardParams, 'INIT KEYBD'), clean: (d) => within(d, KEYBOARD, keyboardParams), live: [[0, 1, 0]], name: [0x10, 1], count: 64, banks: [[1, 0, 0], [1, 0x20, 0]], one: (p) => [0x10, 1, p.at] },
      chord: { size: CHORD, params: chordParams, init: () => fill(CHORD, chordParams, 'INIT CHORD'), clean: (d) => packChord(within(d, CHORD, chordParams)), live: [[0, 2, 0], [0, 4, 0]], name: [0x10, 2], count: 8, banks: [[6, 0, 0], [6, 0x0e, 0]], one: (p, n) => [0x10, 2 + n, p.at] },
    }),
    system: { size: SETUP, params: setupParams, init: () => cleanSetup(fill(SETUP, setupParams), 16), clean: cleanSetup, live: [[0, 0, 0]], one: (p) => [0x10, 0, p.at] },
  };
  const areas = Object.entries(objects).flatMap(([key, o]) => [
    ...o.live.map((addr, n) => ({ key, addr, start: addrToInt(addr), bytes: o.size, n, live: true })),
    ...(o.banks ?? []).map((addr, bank) => ({ key, addr, start: addrToInt(addr), bytes: o.size * o.count, bank })),
  ]);
  /** The single settings by address: 'a1.a2.a3' -> {key, n, p}. */
  const singles = new Map();
  for (const [key, o] of Object.entries(objects)) if (o.one) o.live.forEach((_, n) => { for (const p of o.params) if (p.at !== undefined) singles.set(o.one(p, n).join('.'), { key, n, p }); });

  /** The message of one setting of `key` (of live copy n) as it stands in d. The program number of a keyboard patch takes two half bytes. */
  const oneMsg = (dev, key, p, d, n = 0) => {
    // the two velocities of a part: OS 1.03 and 3.03 of the U-20 have their addresses the other way round, so as bytes of the patch
    if (/^p\d_v(Lo|Hi)$/.test(p.key)) return blocks(dev, offsetAddr(objects.performance.live[0], p.offset & ~1), d.slice(p.offset & ~1, (p.offset & ~1) + 2))[0];
    const v = rawOf(d, p);
    return write(dev, objects[key].one(p, n), p.key === 'pgm' && key === 'keyboard' ? [v & 15, v >> 4] : key === 'chord' ? [v === 0x80 ? 0 : (v + 64) & 127] : [v & 127]);
  };
  const nameMsg = (dev, key, d, n = 0) => write(dev, [objects[key].name[0], objects[key].name[1] + n, 0], nib(d.slice(0, CHARS)));
  const liveMsgs = (dev, key, d, n = 0) => blocks(dev, objects[key].live[n], d.slice(0, objects[key].size));
  const placeAddr = (key, bank, i) => offsetAddr(objects[key].banks[bank], i * objects[key].size);
  const placeMsgs = (dev, key, bank, i, d) => blocks(dev, placeAddr(key, bank, i), d.slice(0, objects[key].size));

  /** A message as {kind: 'block', key, n | bank, at, data} (at: bytes into the area), {kind: 'one', key, n, items: [{p, v}]} or {kind: 'name', key, n, data}; null for others. */
  function parse(raw) {
    if (!isOwn(raw) || raw[4] !== 0x12) return null;
    const m = parseDt1(raw, MODEL, 3);
    if (!m?.ok || !m.data.length) return null;
    const dev = raw[2] & 31, d = Array.from(m.data), [a1, a2, a3] = m.addr;
    if (a1 < 0x10) {
      const from = addrToInt(m.addr), area = areas.find((x) => from >= x.start && from + d.length <= x.start + 2 * x.bytes);
      if (!area || (from - area.start) & 1 || d.length & 1 || d.length > BLOCK) return null;
      return { kind: 'block', dev, key: area.key, n: area.n, bank: area.bank, live: !!area.live, at: (from - area.start) / 2, data: unnib(d) };
    }
    if (a3 === 0 && d.length === 2 * CHARS) { for (const [key, o] of Object.entries(objects)) if (o.name && a1 === o.name[0] && a2 >= o.name[1] && a2 < o.name[1] + o.live.length) return { kind: 'name', dev, key, n: a2 - o.name[1], data: unnib(d) }; }
    const items = [];
    let first = null;
    for (let i = 0; i < d.length; i++) {
      const s = singles.get([a1, a2, a3 + i].join('.'));
      if (!s || (first && (s.key !== first.key || s.n !== first.n))) return null;
      first ??= s;
      if (s.key === 'keyboard' && s.p.key === 'pgm') { if (d.length < i + 2) return null; items.push({ p: s.p, v: (d[i] & 15) | ((d[i + 1] & 15) << 4) }); i++; } else items.push({ p: s.p, v: s.key === 'chord' ? (d[i] ? (d[i] - 64) & 255 : 0x80) : d[i] });
    }
    return { kind: 'one', dev, key: first.key, n: first.n, items };
  }
  /** Data `d` of live object `key` (copy n) after message x, or null when it is not about it. */
  function apply(x, d, key, n = 0) {
    if (!x || !d || x.key !== key || x.n !== n || (x.kind === 'block' && !x.live)) return null;
    const o = Uint8Array.from(d);
    if (x.kind === 'block') x.data.forEach((v, i) => { if (x.at + i < o.length) o[x.at + i] = v; });
    else if (x.kind === 'name') o.set(x.data.slice(0, CHARS));
    else for (const { p, v } of x.items) { const s = p.shift ?? 0, mask = ((1 << (p.bits ?? 8)) - 1) << s, w = ((p.size === 2 ? o[p.offset] | (o[p.offset + 1] << 8) : o[p.offset]) & ~mask) | ((v << s) & mask); o[p.offset] = w & 255; if (p.size === 2) o[p.offset + 1] = w >> 8; }
    return key === 'system' ? o : objects[key].clean(o);
  }
  /** Names of places as the unit writes them. */
  const placeLabel = {
    performance: (_b, i) => (u220 ? `P-${two(i + 1)}` : `${'IC'[_b]}-${(i >> 3) + 1}${(i & 7) + 1}`), patch: (_b, i) => (u220 ? timbreNumber(kind)(i) : `${'IC'[_b]}-${timbreNumber(kind)(i)}`),
    rhythm: (_b, i) => (u220 ? `R-${i + 1}` : `${'IC'[_b]}-R${i + 1}`), keyboard: (_b, i) => `${'IC'[_b]}-${(i >> 3) + 1}${(i & 7) + 1}`, chord: (_b, i) => `${'IC'[_b]} #${i + 1}`,
  };
  return { kind, objects, areas, parse, apply, oneMsg, nameMsg, liveMsgs, placeAddr, placeMsgs, placeLabel, setupMsg: (dev, d) => write(dev, [0, 0, 0], nib(d.slice(0, SETUP))), channels: CH_OFF };
}
