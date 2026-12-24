// Roland D-70 (OS 1.12 to 1.19): the layout of its setup, user sets, performances, patches, tones and rhythm setup, the
// texts its display gives their values, and its messages. From its own operating system, run in an emulator
// (tools/roland/la/d70.mjs, tests/roland-d70-emu.test.js); docs/devices/roland-d70.md.
//
//   F0 41 dev 39 12 a1 a2 a3 data sum F7     dev = Unit Number less 1; 11 asks, 41 asks with handshake (the unit sends 42, we
//                                            answer 43; 45 ends)
//   One address a setting, one byte a setting, at most 256 a message. The addresses run on without gaps:
//   00 00 00  setup (8) and the names of the 16 MIDI channels (16 x 10)
//   00 01 28  what is played: user set (5), performance (241), the patches of its 5 parts (5 x 87), their tones (20 x 62)
//   00 10 29  internal memory: rhythm setup (2662), 10 user sets, 64 performances, 128 patches, 128 tones
//   02 33 01  RAM card: the same
//   04 55 59  the display's text, and commands that write what is played into the memory: never sent from here
import { dt1, parseDt1, checksum, addrToInt, intToAddr } from '../../core/midi/roland.js';
import { readParam } from '../../core/model/memmap.js';
import { programList } from '../generic/program-list.js';
import { CARDS } from './roland-u110-data.js';

export const MODEL = [0x39], PACKET = 256, PARTS = [0, 1, 2, 3, 4], SLOTS = ['L-1', 'L-2', 'U-3', 'U-4'];
export const SIZE = { system: 168, userset: 5, performance: 241, patch: 87, tone: 62, rhythm: 2662 };
/** Where things lie (addresses as one number): what is played, the internal memory; the RAM card is CARD further on. */
export const LIVE = { system: 0, userset: 168, performance: 173, patch: 414, tone: 849 };
export const MEMORY = { rhythm: 2089, userset: 4751, performance: 4801, patch: 20225, tone: 31361 };
export const COUNT = { rhythm: 1, userset: 10, performance: 64, patch: 128, tone: 128 };
export const CARD = 37208, END = 76505; // 04 55 59: from here on the display and the write commands
export const KEYS = 76, FIRST_KEY = 28; // the rhythm setup: E1 to G7
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const signed = (n) => (n > 0 ? `+${n}` : String(n));
const list = (texts, first = 0) => texts.map((t, i) => [i + first, t]);
const words = (s) => list(s.split('|'));

// ------------------------------------------------------------------ value texts, as the display writes them
const NOTES = ['C ', 'C#', 'D ', 'D#', 'E ', 'F ', 'F#', 'G ', 'G#', 'A ', 'A#', 'B '];
/** A key as the display names it: C -1 to G 9 (60 is C 4). */
export const keyName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 1}`.replace(' ', '');
const NOTE = upTo(128).map((n) => [n, keyName(n)]);
const place = (n) => `${((n >> 3) & 7) + 1}${(n & 7) + 1}`;
/** Numbers as the unit writes them: performance I-11 to I-88 and C-11 to C-88, patch A11 to B88, tone a11 to b88. */
export const perfLabel = (n) => `${n < 64 ? 'I' : 'C'}-${place(n)}`;
export const patchLabel = (n) => `${n < 64 ? 'A' : 'B'}${place(n)}`;
export const toneLabel = (n) => `${n < 64 ? 'a' : 'b'}${place(n)}`;
/** The controllers of the MIDI control map, by the names the display gives them. */
const CC_NAMES = { 1: 'Mod', 2: 'Breath', 4: 'Foot', 5: 'P.Time', 6: 'Data', 7: 'Volume', 8: 'Bal', 10: 'Pan', 11: 'Exp', 16: 'Gen-1', 17: 'Gen-2', 18: 'Gen-3', 19: 'Gen-4', 64: 'Hold-1', 65: 'Porta', 66: 'Soste', 67: 'Soft', 69: 'Hold-2', 80: 'Gen-5', 81: 'Gen-6', 82: 'Gen-7', 83: 'Gen-8', 91: 'Effect', 92: 'Trem', 93: 'Chorus', 94: 'Selest', 95: 'Phaser' };
export const ccText = (n) => (n < 96 ? `CC ${n}${CC_NAMES[n] || (n >= 32 && n < 64 && CC_NAMES[n - 32]) ? ` ${CC_NAMES[n] || CC_NAMES[n - 32]}` : ''}` : ['After Touch', 'Bender Up', 'Bender Down'][n - 96]);
// Master tune in Hz, as the display rounds it: 415.4 to 465.8
const HZ = [4154, ...'4444244444444244444444424444444444444244444444444444444444444442444444444444444464444444444444444444444444644444444444464444444'.split('').map(Number)].map(((s) => (d) => (s += d))(0));
const LISTS = {
  11: words('Off|On'), 13: [...upTo(16).map((i) => [i, String(i + 1)]), [16, 'Off']], 14: NOTE,
  15: list([-100, -50, -20, -10, -5, 0, 5, 10, 20, 50, 98, 99, 100, 101, 102, 200].map(signed)),
  16: list([-100, -75, -50, -25, 0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110].map(signed)),
  17: words('Chorus 1|Chorus 2|FB-Chorus|Flanger|Short Delay'), 18: words('Post Reverb|Pre Reverb'),
  19: words('Room 1|Room 2|Room 3|Hall 1|Hall 2|Gate Reverb|Delay|Cross Delay'),
  20: words('TVF Cutoff|TVA Level|LFO Pitch|LFO TVF|LFO TVA|Pitch Bend|Portamento Time'), 22: words('LFO Pitch|LFO TVF|LFO TVA|Octave Up|Octave Down'),
  23: upTo(99).map((n) => [n, ccText(n)]), 25: words('Off|Lower|Upper|Both'), 26: words('Hold|Sostenuto'),
  27: words('Performance up|Performance down|Effector|Control map'), 28: words('Layer|Split|Zone'), 29: words('Poly|Solo'), 31: words('Normal|Auto'),
  32: words('Normal|Switch|Mix'), 33: words('Dry|Reverb|Chorus|Direct'), 34: words('7>|6>|5>|4>|3>|2>|1>|><|<1|<2|<3|<4|<5|<6|<7'),
  35: words('Triangle|Sine|Square|Saw|Random'), 36: list([-100, -50, 0, 50, 100].map(signed)), 37: words('LPF|HPF|BPF|Bypass'),
  38: [...upTo(KEYS).map((k) => [k, keyName(FIRST_KEY + k)]), [KEYS, 'Off']], 39: words('Sustain|No sustain'),
  40: HZ.map((hz, v) => [v, `${signed(v - 64)} (${(hz / 10).toFixed(1)} Hz)`]),
  43: [...upTo(32).map((n) => [n, `U-${n + 1}`]), ...upTo(32).map((n) => [32 + n, `D-${n + 1}`]), [64, 'I-1'], [65, 'I-2'], [66, 'I-3']],
  45: [...upTo(5).map((i) => [i, String(i + 1)]), [5, 'R'], [6, 'Off']],
  46: list([-48, -42, -36, -30, -24, -18, ...upTo(12).map((i) => i - 12), -0.5, -0.25, 0, 0.25, 0.5, ...upTo(12).map((i) => i + 1)].map(signed)),
  47: list([-100, -50, 0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 130, 150].map(signed)),
  48: words('1|2|3|4'), 49: words('A|B'), 52: upTo(128).map((n) => [n, `${n + 1} (${toneLabel(n)})`]), 53: [[0, 'Off'], ...NOTE.slice(1)],
};
const BIAS = { 4: -1, 41: -1, 44: -1, 5: 12, 6: 24, 7: 31, 8: 36, 9: 48, 10: 64, 50: 28 };
const PLUS = new Set([2, 5, 6, 7, 8, 9, 10, 50]);
/** The range, list or bias of a setting from the display format the OS gives it and its largest value. */
function shape(fmt, max) {
  if (LISTS[fmt]) return { min: 0, max, options: LISTS[fmt].slice(0, max + 1) };
  const bias = BIAS[fmt] ?? 0;
  return { min: -bias, max: max - bias, ...(bias ? { bias } : {}), ...(PLUS.has(fmt) ? { format: signed } : {}) };
}
/** The text of a stored value (0 up) as the editor shows it. */
export function textOf(p, raw, d = null, ctx = null) {
  const o = (d && p.dynamic?.(d, ctx)?.options) || p.options;
  if (o) return o.find(([v]) => v === raw)?.[1] ?? String(raw);
  const v = raw - (p.bias ?? 0);
  return p.format ? p.format(v) : String(v);
}

// ------------------------------------------------------------------ the original tones
const ORIG = 'A.PIANO 1|A.PIANO 2|A.PIANO 3|A.PIANO 4|E.PIANO 1|E.PIANO 2|BRIGHT EP|E.ORGAN 1|E.ORGAN 2|E.ORGAN 3|E.ORGAN 4|R.ORGAN|A.GUITAR|E.GUITAR 1|E.GUITAR 2|HEAVY.EG|SLAP 1|SLAP 2|SLAP 3|SLAP 4|SLAP 5|FINGERED|PICKED|FRETLESS|AC.BASS|CHOIR|STRINGS 1|STRINGS 2|SOFT TP|TP / TRB 1|TP / TRB 2|TP / TRB 3|BRASS|SAX 1|SAX 2|SAX 3|FLUTE|SHAKU|CALLIOPE|PAN PIPES|BAGPIPES|BALAPHONE|BTRIMBAO|KALIMBA|CYMBALON|VIB|MARIMBA|FANTASYNTH|JP.STRINGS|SYN.VOX 1|SYN.VOX 2|SYNTH HARP|DIGI.BELL|FANTA BELL|DIST 5TH|SOFT SYN|BASS LP|BELL LP|HARP ATK|PIZZ|EP WAVE|CLAV WAVE|LITE WAVE|B-3 WAVE|SAX WAVE|BLO WAVE|SYN.WAVE 1|SYN.WAVE 2|SYN.PULSE1|SYN.PULSE2|SYN.PULSE3|SYN.SQUARE|SYN.TRI|SYN.SAW 1|SYN.SAW 2|SYN.SAW 3|DIGITAL 1|DIGITAL 2|DIGITAL 3|DIGITAL 4|DIGITAL 5|DIGITAL 6|DIGITAL 7|DIGITAL 8|DIGITAL 9|WHITENOISE|BREATH|SPECTRUM 1|SPECTRUM 2|NOISE 1|NOISE 2|SNAREDRUM1|SNAREDRUM2|SNAREDRUM3|SNAREDRUM4|SNAREDRUM5|KICK 1|KICK 2|KICK 3|KICK 4|TOM 1|TOM 2|HI-HAT|CHINA CYM|CRASH CYM|RIDE BELL|SIDE STICK|STICKS|CABASA|CLAPS|COWBELL|808 SNARE|808 HI-HAT|808 TOM|ELEC TOM|808 CLAVES|CLICK|AGOGO|ORCH HIT'.split('|');
/** The first original tone of the three internal groups in that list (I 1: 47 tones, I 2: 44, I 3: 28). A number past the
 *  end of its group plays, and is named as, the tones that follow. */
export const GROUP_START = [0, 47, 91];
export const ORIGINALS = ORIG;
/** The name the Tone PRM page shows for an original tone: media 0-31 SN-U110 cards, 32-63 D cards, 64-66 internal. */
export function originalName(media, n) {
  if (media >= 64) return ORIG[GROUP_START[media - 64] + n] ?? null;
  return media < 32 ? CARDS.get(media + 1)?.[2]?.[n]?.[0] ?? null : null;
}
const three = (n) => String(n).padStart(3, ' ').trim();
const MEDIA = LISTS[43].map(([v, t]) => [v, v < 32 && CARDS.get(v + 1) ? `${t} ${CARDS.get(v + 1)[1] || CARDS.get(v + 1)[0]}` : v >= 64 ? `${t} Internal` : t]);
const numbersOf = (media) => upTo(128).map((n) => { const name = originalName(media, n); return [n, name ? `${three(n + 1)} ${name}` : three(n + 1)]; });
const NUMBERS = new Map();
const numberOptions = (media) => { if (!NUMBERS.has(media)) NUMBERS.set(media, numbersOf(media)); return NUMBERS.get(media); };

// ------------------------------------------------------------------ the settings
export const G = {
  setup: 'Setup', kb: 'Keyboard', pedal: 'C1 / Exp pedal', sw: 'Pedal switch', out: 'MIDI OUT', map: 'MIDI control map', reverb: 'Reverb', chorus: 'Chorus',
  part: 'Part', bend: 'Bender', at: 'Aftertouch', mod: 'Modulation', hold: 'Hold pedal', zone: 'MIDI palette',
  common: 'Common', lu: 'Lower / Upper', palette: 'Palette', wave: 'Original tone', dlm: 'DLM', pitch: 'Pitch', penv: 'Pitch envelope',
  tvf: 'TVF', fenv: 'TVF envelope', tva: 'TVA', aenv: 'TVA envelope', lfo: 'LFO', rhythm: 'Rhythm', key: 'Key', set: 'User set',
};
/** [offset, key, label, group, largest value, display format, more] -> a setting. */
const make = ([offset, key, label, group, max, fmt, more], extra = {}) => ({ key, label, group, offset, default: 0, fmt, ...shape(fmt, max), ...more, ...extra });
const shift = (rows, by, tag, extra) => rows.map((r) => make([r[0] + by, `${tag}${r[1]}`, ...r.slice(2)], extra));
const DEST = 'Which side of the keyboard it works on.';
const env = (at, tag, group, level = 'Level') => [
  [at, `${tag}T1`, 'Attack time', group, 127, 3], [at + 1, `${tag}L1`, `Attack ${level.toLowerCase()}`, group, 127, 3], [at + 2, `${tag}T2`, 'Decay / break time', group, 127, 3], [at + 3, `${tag}L2`, `Break ${level.toLowerCase()}`, group, 127, 3],
  [at + 4, `${tag}T3`, 'Decay / sustain time', group, 127, 3], [at + 5, `${tag}L3`, `Sustain ${level.toLowerCase()}`, group, 127, 3], [at + 6, `${tag}T4`, 'Release time', group, 127, 3],
];

const SYSTEM = [
  [0, 'tune', 'Master Tune', G.setup, 127, 40, { default: 64, control: 'list' }], [1, 'ctrl', 'Control Channel', G.setup, 16, 13, { help: 'Program changes on it choose performances: 1-64 internal, 65-128 RAM card. Keep it off the channels of the parts.' }],
  [2, 'unit', 'Unit Number', G.setup, 31, 41, { default: 16, readOnly: true, help: 'The SysEx device ID. Set it on the D-70 (EDIT > F5 System).' }],
  [3, 'excl', 'Exclusive Rx', G.setup, 1, 11, { default: 1, readOnly: true, help: 'Off, the D-70 takes no message of this editor. Set it on the D-70 (EDIT > F5 System).' }],
  [4, 'hold', 'Hold Pedal', G.setup, 1, 26], [5, 'pedal', 'Pedal Switch', G.setup, 3, 27], [6, 'link', 'MIDI Link', G.setup, 1, 11], [7, 'local', 'Local Switch', G.setup, 1, 11, { default: 1, help: 'Off, the keyboard does not play the D-70\'s own sound.' }],
];
const FN = (n) => `Function ${n}`, VAL = (n) => `Value ${n}`, TO = (n) => `Destination ${n}`;
const PART = [
  [0, 'ch', 'RX Channel', G.part, 16, 13], [1, 'patch', 'Patch', G.part, 127, 129], [2, 'level', 'Output Level', G.part, 127, 3], [3, 'lo', 'Zone Low', G.part, 127, 14], [4, 'hi', 'Zone High', G.part, 127, 14, { default: 127 }],
  [5, 'priority', 'Priority', G.part, 1, 11], [6, 'fx', 'Effect', G.part, 1, 11], [7, 'feel', 'Analog Feel', G.part, 127, 3], [8, 'pcRx', 'Program Change Rx', G.part, 1, 11], [9, 'volRx', 'Volume Rx', G.part, 1, 11],
  [10, 'bendTo', 'Destination', G.bend, 3, 25, { help: DEST }], [11, 'bendUp', 'Bend Up', G.bend, 12, 2, { help: 'Semitones' }], [12, 'bendDown', 'Bend Down', G.bend, 48, 9, { help: 'Semitones' }],
  [13, 'bendFn', FN(2), G.bend, 4, 20], [14, 'bendTo2', TO(2), G.bend, 3, 25], [15, 'bendVal', VAL(2), G.bend, 127, 3],
  [16, 'atFn1', FN(1), G.at, 5, 20], [17, 'atTo1', TO(1), G.at, 3, 25], [18, 'atVal1', VAL(1), G.at, 127, 21], [19, 'atFn2', FN(2), G.at, 5, 20], [20, 'atTo2', TO(2), G.at, 3, 25], [21, 'atVal2', VAL(2), G.at, 127, 21],
  [22, 'modFn1', FN(1), G.mod, 5, 20], [23, 'modTo1', TO(1), G.mod, 3, 25], [24, 'modVal1', VAL(1), G.mod, 127, 21], [25, 'modFn2', FN(2), G.mod, 5, 20], [26, 'modTo2', TO(2), G.mod, 3, 25], [27, 'modVal2', VAL(2), G.mod, 127, 21],
  [28, 'holdTo', 'Destination', G.hold, 3, 25, { help: DEST }],
];
const ZONE = [
  [0, 'ch', 'Channel', G.zone, 15, 13], [1, 'vol', 'Volume', G.zone, 127, 3], [2, 'pg', 'Program', G.zone, 127, 52, { control: 'list' }], [3, 'xpose', 'Transpose', G.zone, 48, 6, { default: 24, help: 'Semitones' }],
  [4, 'lo', 'Zone Low', G.zone, 127, 14], [5, 'hi', 'Zone High', G.zone, 127, 14, { default: 127 }], [6, 'sw', 'MIDI', G.zone, 1, 11, { help: 'Off, the zone sends nothing.' }],
];
const MAP = (g) => `${G.map}: ${g}`;
const PERFORMANCE = [
  [10, 'kbPart', 'KB Part', G.kb, 6, 45, { help: 'The part the keyboard plays.' }],
  [11, 'c1Fn1', FN(1), G.pedal, 6, 20], [12, 'c1To1', TO(1), G.pedal, 3, 25], [13, 'c1Val1', VAL(1), G.pedal, 127, 21], [14, 'c1Fn2', FN(2), G.pedal, 6, 20], [15, 'c1To2', TO(2), G.pedal, 3, 25], [16, 'c1Val2', VAL(2), G.pedal, 127, 21],
  [17, 'swFn1', FN(1), G.sw, 4, 22], [18, 'swTo1', TO(1), G.sw, 3, 25], [19, 'swFn2', FN(2), G.sw, 4, 22], [20, 'swTo2', TO(2), G.sw, 3, 25],
  [173, 'rvType', 'Type', G.reverb, 7, 19], [174, 'rvTime', 'Time', G.reverb, 31, 1], [175, 'rvLevel', 'Level', G.reverb, 31, 1], [176, 'rvFb', 'Feedback', G.reverb, 31, 1],
  [177, 'chType', 'Type', G.chorus, 4, 17], [178, 'chOut', 'Out Mode', G.chorus, 1, 18], [179, 'chLevel', 'Level', G.chorus, 31, 1], [180, 'chDelay', 'Delay', G.chorus, 31, 1], [181, 'chRate', 'Rate', G.chorus, 31, 1], [182, 'chDepth', 'Depth', G.chorus, 31, 1], [183, 'chFb', 'Feedback', G.chorus, 62, 7, { default: 31 }],
  [184, 'moCurve', 'Velocity Curve', G.out, 3, 48], [185, 'moSens', 'Velocity Sens', G.out, 127, 3], [186, 'moMode', 'Key Mode', G.out, 2, 28], [187, 'moSplit', 'Split Point', G.out, 127, 14, { default: 60 }],
  [209, 'moVelL', 'Velocity Mode Lower', G.out, 2, 32], [210, 'moThrL', 'Threshold Lower', G.out, 127, 3], [211, 'moVelU', 'Velocity Mode Upper', G.out, 2, 32], [212, 'moThrU', 'Threshold Upper', G.out, 127, 3],
  [189, 'mapBendTo1', 'Bender: destination', MAP('Bender'), 3, 25], [190, 'mapBendFn2', FN(2), MAP('Bender'), 96, 23], [191, 'mapBendTo2', TO(2), MAP('Bender'), 3, 25],
];
// The MIDI control map: Bender (its first line is fixed), then four controllers of two lines each (function, destination), then
// the hold pedal's destination. A function comes before its destination in the addresses.
const CTRL = [['mapAt', 'Aftertouch', 192, 98], ['mapMod', 'Modulation', 196, 98], ['mapC1', 'C1 / Exp pedal', 200, 98], ['mapSw', 'Pedal switch', 204, 95]];
for (const [tag, name, at, max] of CTRL) PERFORMANCE.push([at, `${tag}Fn1`, FN(1), MAP(name), max, 23], [at + 1, `${tag}To1`, TO(1), MAP(name), 3, 25], [at + 2, `${tag}Fn2`, FN(2), MAP(name), max, 23], [at + 3, `${tag}To2`, TO(2), MAP(name), 3, 25]);
PERFORMANCE.push([208, 'mapHoldTo', 'Hold pedal: destination', MAP('Hold pedal'), 3, 25]);
const RHYTHM_PART = [[166, 'ch', 'RX Channel', G.part, 16, 13], [167, 'level', 'Output Level', G.part, 127, 3], [168, 'lo', 'Zone Low', G.part, 127, 14], [169, 'hi', 'Zone High', G.part, 127, 14, { default: 127 }], [170, 'priority', 'Priority', G.part, 1, 11], [171, 'fx', 'Effect', G.part, 1, 11], [172, 'volRx', 'Volume Rx', G.part, 1, 11]];

const PATCH = [[10, 'level', 'Patch Level', G.common, 127, 3], [11, 'curve', 'Velocity Curve', G.common, 3, 48], [12, 'sens', 'Velocity Sens', G.common, 127, 3], [13, 'keyMode', 'Key Mode', G.common, 2, 28], [14, 'split', 'Split Point', G.common, 127, 14, { default: 60 }]];
const SIDE = [
  [0, 'velMode', 'Velocity Mode', G.lu, 2, 32], [1, 'thr', 'Threshold', G.lu, 127, 3], [2, 'assign', 'Key Assign', G.lu, 1, 29], [3, 'legato', 'Solo Legato', G.lu, 1, 11], [4, 'porta', 'Portamento', G.lu, 1, 11],
  [5, 'pMode', 'Portamento Mode', G.lu, 1, 31], [6, 'pTime', 'Portamento Time', G.lu, 127, 3], [7, 'panRx', 'Pan Rx', G.lu, 1, 11], [9, 'portRx', 'Portamento Rx', G.lu, 1, 11],
];
const PALETTE = [
  [0, 'tone', 'Tone', G.palette, 127, 130], [1, 'level', 'Level', G.palette, 127, 3], [2, 'kshift', 'Key Shift', G.palette, 48, 6, { default: 24, help: 'Semitones' }], [3, 'ftune', 'Fine Tune', G.palette, 127, 10, { default: 64 }],
  [4, 'cutoff', 'Cutoff', G.palette, 127, 10, { default: 64 }], [5, 'reso', 'Resonance', G.palette, 127, 10, { default: 64 }], [6, 'attack', 'Attack', G.palette, 127, 10, { default: 64 }], [7, 'release', 'Release', G.palette, 127, 10, { default: 64 }],
  [8, 'out', 'Output', G.palette, 3, 33], [9, 'pan', 'Pan', G.palette, 14, 34, { default: 7 }], [10, 'sw', 'Tone Switch', G.palette, 1, 11, { default: 1 }], [11, 'lo', 'Zone Low', G.palette, 127, 14], [12, 'hi', 'Zone High', G.palette, 127, 14, { default: 127 }],
];
const TONE = [
  [10, 'media', 'Original Media', G.wave, 66, 43, { default: 64 }], [11, 'number', 'Original Tone', G.wave, 127, 44],
  [12, 'dlm', 'DLM', G.dlm, 1, 11], [13, 'dlmMode', 'Mode', G.dlm, 1, 49], [14, 'dlmStart', 'Start', G.dlm, 127, 3], [15, 'dlmLength', 'Length', G.dlm, 127, 4],
  [16, 'coarse', 'Pitch Coarse', G.pitch, 96, 9, { default: 48, help: 'Semitones' }], [17, 'fine', 'Pitch Fine', G.pitch, 127, 10, { default: 64 }], [18, 'pkf', 'Pitch Key Follow', G.pitch, 15, 15, { default: 12, help: 'Percent' }], [19, 'envKf', 'Envelope Key Follow', G.pitch, 15, 47, { default: 2, help: 'Percent' }],
  [20, 'pT1', 'Attack time', G.penv, 127, 3], [21, 'pD1', 'Attack depth', G.penv, 34, 46, { default: 20, help: 'Semitones' }], [22, 'pT2', 'Release time', G.penv, 127, 3], [23, 'pD2', 'Release depth', G.penv, 34, 46, { default: 20, help: 'Semitones' }],
  [24, 'filter', 'Filter', G.tvf, 3, 37], [25, 'cutoff', 'Cutoff', G.tvf, 127, 3], [26, 'reso', 'Resonance', G.tvf, 127, 3], [27, 'fCurve', 'Velocity Curve', G.tvf, 3, 48], [28, 'fKf', 'Key Follow', G.tvf, 15, 16, { default: 4, help: 'Percent' }],
  [29, 'fDepth', 'Envelope Depth', G.tvf, 127, 10, { default: 64 }], [30, 'fVelo', 'Envelope Velocity', G.tvf, 127, 3], [31, 'fTimeKf', 'Time Key Follow', G.tvf, 15, 47, { default: 2, help: 'Percent' }], [32, 'fTimeVelo', 'Time Velocity', G.tvf, 127, 3], [33, 'fRelVelo', 'Release Velocity', G.tvf, 127, 3],
  ...env(34, 'f', G.fenv),
  [41, 'level', 'Level', G.tva, 127, 3], [42, 'aCurve', 'Velocity Curve', G.tva, 3, 48], [43, 'aSens', 'Velocity Sens', G.tva, 127, 3], [44, 'aTimeKf', 'Time Key Follow', G.tva, 15, 47, { default: 2, help: 'Percent' }], [45, 'aTimeVelo', 'Time Velocity', G.tva, 127, 3], [46, 'aRelVelo', 'Release Velocity', G.tva, 127, 3],
  ...env(47, 'a', G.aenv),
  [54, 'lfoWave', 'Waveform', G.lfo, 4, 35], [55, 'lfoRate', 'Rate', G.lfo, 127, 3], [56, 'lfoDelay', 'Delay Time', G.lfo, 15, 1], [57, 'lfoRise', 'Rise Time', G.lfo, 15, 1], [58, 'lfoOffset', 'Offset', G.lfo, 4, 36, { default: 2, help: 'Percent' }],
  [59, 'lfoPitch', 'Pitch Mod Depth', G.lfo, 127, 10, { default: 64 }], [60, 'lfoTvf', 'TVF Mod Depth', G.lfo, 127, 10, { default: 64 }], [61, 'lfoTva', 'TVA Mod Depth', G.lfo, 127, 10, { default: 64 }],
];
const KEY = [
  [0, 'media', 'Original Media', G.wave, 66, 43, { default: 66 }], [1, 'number', 'Original Tone', G.wave, 127, 44], [2, 'source', 'Source Key', G.wave, 127, 53, { control: 'list', help: 'The key of the original tone this key plays. Off: its own.' }],
  [3, 'mute', 'Mute', G.key, 76, 38, { default: 76, control: 'list', help: 'The key that this key cuts off.' }], [5, 'pan', 'Pan', G.key, 14, 34, { default: 7 }], [6, 'out', 'Output', G.key, 3, 33], [7, 'env', 'Envelope', G.key, 1, 39],
  [8, 'coarse', 'Pitch Coarse', G.pitch, 24, 5, { default: 12, help: 'Semitones' }], [9, 'fine', 'Pitch Fine', G.pitch, 127, 10, { default: 64 }], [10, 'pT1', 'Envelope time', G.pitch, 127, 3], [11, 'pD1', 'Envelope depth', G.pitch, 34, 46, { default: 20, help: 'Semitones' }],
  [12, 'filter', 'Filter', G.tvf, 3, 37], [13, 'cutoff', 'Cutoff', G.tvf, 127, 3], [14, 'reso', 'Resonance', G.tvf, 127, 3], [15, 'fCurve', 'Velocity Curve', G.tvf, 3, 48], [16, 'fDepth', 'Envelope Depth', G.tvf, 127, 10, { default: 64 }], [17, 'fVelo', 'Envelope Velocity', G.tvf, 127, 3],
  ...env(18, 'f', G.fenv),
  [25, 'level', 'Level', G.tva, 127, 3], [26, 'aCurve', 'Velocity Curve', G.tva, 3, 48], [27, 'aSens', 'Velocity Sens', G.tva, 127, 3],
  ...env(28, 'a', G.aenv),
];

/** The original tone's number as a list of names, for the media beside it. */
const withNames = (p, mediaAt) => (p.fmt === 44 ? { ...p, bias: undefined, min: 0, max: 127, control: 'list', dynamic: (d) => ({ options: numberOptions(d[mediaAt]) }) } : p.fmt === 43 ? { ...p, options: MEDIA, control: 'list' } : p);
const pick = (p) => (p.fmt === 129 ? { ...p, ...programList({ object: 'patch', count: 128, label: patchLabel }), min: 0, max: 127, control: 'list' }
  : p.fmt === 130 ? { ...p, ...programList({ object: 'tone', count: 128, label: toneLabel }), min: 0, max: 127, control: 'list' } : p);
const partKey = (p) => `p${p}_`, zoneKey = (z) => `z${z}_`, sideKey = (i) => 'lu'[i] + '_', slotKey = (s) => `t${s}_`, keyKey = (k) => `k${k}_`;

export const PARAMS = {
  system: SYSTEM.map((r) => make(r, { section: 'setup' })),
  userset: upTo(5).map((i) => ({ key: `f${i + 1}`, label: `F${i + 1}`, group: G.set, offset: i, default: i, fmt: 128, min: 0, max: 127, control: 'list', ...programList({ object: 'performance', count: 128, label: perfLabel, slot: (v) => [v >> 6, v & 63] }) })),
  performance: [
    ...PERFORMANCE.map((r) => make(r, { section: r[3] === G.reverb || r[3] === G.chorus ? 'fx' : r[3] === G.kb || r[3] === G.out ? 'common' : 'ctrl' })),
    ...PARTS.flatMap((p) => shift(PART, 21 + 29 * p, partKey(p), { section: `part${p}`, part: p })).map(pick),
    ...RHYTHM_PART.map((r) => make([r[0], `r_${r[1]}`, ...r.slice(2)], { section: 'rhythm' })),
    ...SLOTS.flatMap((_, z) => shift(ZONE, 213 + 7 * z, zoneKey(z), { section: `zone${z}`, zone: z })),
  ],
  patch: [
    ...PATCH.map((r) => make(r, { section: 'common' })),
    ...[0, 1].flatMap((i) => shift(SIDE, 15 + 10 * i, sideKey(i), { section: i ? 'upper' : 'lower', side: i })),
    ...SLOTS.flatMap((_, s) => shift(PALETTE, 35 + 13 * s, slotKey(s), { section: `tone${s}`, slot: s })).map(pick),
  ],
  tone: TONE.map((r) => withNames(make(r), 10)),
  rhythm: [
    make([0, 'shift', 'Rhythm Shift', G.rhythm, 52, 50, { default: 28, help: 'Semitones' }], { section: 'common' }),
    ...upTo(KEYS).flatMap((k) => shift(KEY, 2 + 35 * k, keyKey(k), { section: `k${k}`, rkey: k }).map((p) => withNames(p, 2 + 35 * k))),
  ],
};
/** Addresses in an object with nothing behind them: they read 0 and take nothing. */
export const UNUSED = { performance: [188], patch: [23, 33], rhythm: [1, ...upTo(KEYS).map((k) => 2 + 35 * k + 4)], system: [], userset: [], tone: [] };
/** Where the names lie: 10 characters, 20h to 7Fh. */
export const NAME = 10, NAME_CHARS = upTo(95).map((i) => String.fromCharCode(32 + i)).join('');
export const CH_NAME = (ch) => 8 + NAME * ch;
export const getName = (d, at = 0) => String.fromCharCode(...Array.from(d.subarray(at, at + NAME), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
export const withName = (d, text, at = 0) => { const s = String(text ?? '').padEnd(NAME).slice(0, NAME); for (let i = 0; i < NAME; i++) { const c = s.charCodeAt(i); d[at + i] = c >= 32 && c < 127 ? c : 32; } return d; };
const NAMED = { performance: true, patch: true, tone: true };
const TEXT = { system: upTo(160).map((i) => 8 + i), performance: upTo(NAME), patch: upTo(NAME), tone: upTo(NAME), userset: [], rhythm: [] };

/** The largest value of every address of an object (text: 20h-7Fh), as the unit limits what it is sent. */
const LIMITS = {};
export function limits(key) {
  if (!LIMITS[key]) {
    const max = new Uint8Array(SIZE[key]), min = new Uint8Array(SIZE[key]);
    for (const p of PARAMS[key]) max[p.offset] = p.max + (p.bias ?? 0);
    for (const o of TEXT[key]) { min[o] = 32; max[o] = 127; }
    LIMITS[key] = { min, max };
  }
  return LIMITS[key];
}
/** An object as the unit keeps it: every value within its range, nothing at the unused addresses. */
export function clean(key, d) {
  const { min, max } = limits(key), out = new Uint8Array(SIZE[key]);
  for (let i = 0; i < out.length; i++) out[i] = Math.max(min[i], Math.min(max[i], d?.[i] ?? 0));
  return out;
}
export function init(key, name = '') {
  const d = new Uint8Array(SIZE[key]);
  for (const p of PARAMS[key]) d[p.offset] = p.default ?? 0;
  for (const o of TEXT[key]) d[o] = 32;
  if (NAMED[key]) withName(d, name);
  return clean(key, d);
}

// ------------------------------------------------------------------ addresses and messages
export const A3 = (n) => intToAddr(n, 3), N3 = (a) => addrToInt(Array.from(a).slice(0, 3));
/** What an address belongs to: {key, live, bank, n (which one), at (the offset in it)}; null outside the map. */
export function where(addr) {
  if (addr < 0 || addr >= END) return null;
  if (addr < LIVE.userset) return { key: 'system', live: true, n: 0, at: addr };
  if (addr < LIVE.performance) return { key: 'userset', live: true, n: 0, at: addr - LIVE.userset };
  if (addr < LIVE.patch) return { key: 'performance', live: true, n: 0, at: addr - LIVE.performance };
  if (addr < LIVE.tone) return { key: 'patch', live: true, n: Math.floor((addr - LIVE.patch) / SIZE.patch), at: (addr - LIVE.patch) % SIZE.patch };
  if (addr < MEMORY.rhythm) return { key: 'tone', live: true, n: Math.floor((addr - LIVE.tone) / SIZE.tone), at: (addr - LIVE.tone) % SIZE.tone };
  const bank = addr >= MEMORY.rhythm + CARD ? 1 : 0, a = addr - bank * CARD;
  for (const key of ['tone', 'patch', 'performance', 'userset', 'rhythm']) if (a >= MEMORY[key]) return { key, live: false, bank, n: Math.floor((a - MEMORY[key]) / SIZE[key]), at: (a - MEMORY[key]) % SIZE[key] };
  return null;
}
export const liveAddr = (key, n = 0) => LIVE[key] + n * SIZE[key];
export const placeAddr = (key, bank, i) => MEMORY[key] + bank * CARD + i * SIZE[key];
export const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && raw[3] === MODEL[0] && raw[raw.length - 1] === 0xf7;
const body = (dev, cmd, bytes) => Uint8Array.from([0xf0, 0x41, dev & 31, MODEL[0], cmd, ...bytes, ...(bytes.length ? [checksum(bytes)] : []), 0xf7]);
/** Data at an address, in messages of at most 256 values. Nothing goes past the end of the map. */
export function write(dev, addr, data) {
  const out = [];
  if (addr < 0 || addr + data.length > END) return out;
  for (let i = 0; i < data.length; i += PACKET) out.push(Uint8Array.from(dt1(MODEL, dev & 31, A3(addr + i), Array.from(data.slice(i, i + PACKET)))));
  return out;
}
/** A request with handshake (RQD): the unit sends the data in messages of 256 (DAT), each answered by ACK, then EOD. */
export const ask = (dev, addr, size) => body(dev, 0x41, [...A3(addr), ...A3(size)]);
export const ACK = (dev) => body(dev, 0x43, []);
/** {dev, addr, data} of a data message (DT1 or the handshake's DAT) with a good checksum, inside the map; else null. */
export function parse(raw) {
  if (!isOwn(raw) || (raw[4] !== 0x12 && raw[4] !== 0x42)) return null;
  const p = parseDt1(raw, MODEL, 3, [0x12, 0x42]);
  if (!p?.ok || !p.data.length) return null;
  const addr = N3(p.addr);
  return addr + p.data.length <= END ? { dev: p.dev, addr, data: p.data } : null;
}
/** The pieces of a data message by the object they fall into: [{key, live, bank, n, at, data}]. */
export function pieces(addr, data) {
  const out = [];
  for (let i = 0; i < data.length;) {
    const w = where(addr + i);
    if (!w) break;
    const len = Math.min(SIZE[w.key] - w.at, data.length - i);
    out.push({ ...w, data: data.slice(i, i + len) });
    i += len;
  }
  return out;
}
export { readParam };
