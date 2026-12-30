// Roland RD-700 (2001): the setup that plays (three keyboard zones and four MIDI zones, 16 parts with their tones, ten tone wheel tones
// with drawbars, 65 multi-effects, chorus, reverb, rhythm, arpeggio), the 100 stored setups and the system settings over SysEx.
// Ranges, lists, effects and the packed form of a stored setup from its operating system (roland-rd700-fw.js). docs/devices/roland-rd700.md
import { rq1, dt1, dt1Chunks, readBlock, intToAddr, addrToInt, parseDt1 } from '../../core/midi/roland.js';
import { byteName } from '../generic/namefield.js';
import { addUnit, fxTypes, fxParam, fxFirst, lookOf, srxLabel } from './roland-xv-map.js';
import { GM2_PATCHES, GM2_RHYTHM } from './roland-xv-fw.js';
import { TONES, KITS, STYLES, MOTIFS, BEATS, PATTERNS, MFX_DEST, MFX_FIRST } from './roland-rd700-fw.js';
import { A, range, split, listed, around, noteName, signed, drawbar, orOff, OFF_ON, CHANNEL, FEET } from './roland-ckp.js';
import { rdTranslator } from './roland-rd700-translate.js';
import { rdCategories } from './roland-rd-category.js';

const N = 'RD-700', MODEL = [0x00, 0x43], ZERO = 32768, COUNT = 100, STORED = 1388;
const num3 = (n) => String(n).padStart(3, '0');
const HIDDEN = "Not in the manual.", RESERVED = (at) => ['Not shown', `Reserved ${at}`, { hidden: true, help: "Reserved in the maker's map: changes nothing. Kept as it is." }];

// ------------------------------------------------------------------ tones
const at3 = (msb, lsb, pc) => msb * 16384 + lsb * 128 + pc;
const BUTTONS = split('Piano|E.Piano|Clav / Mallet|Organ|Strings|Pad|Guitar / Bass|Brass / Winds|Voice / Synth|Rhythm / GM2');
/** The boards behind the bank LSB 0-26 (patches: MSB 93, rhythm sets: 92). */
const SRX = [1, 2, 3, 4, 5, 5, 5, 6, 6, 6, 6, 7, 7, 7, 7, 8, 8, 8, 8, 9, 9, 9, 9, 10, 11, 0, 12];
const srx = (msb, word) => range(12, (k) => SRX.flatMap((id, lsb) => (id === k + 1 ? [lsb] : [])).flatMap((lsb, i) => range(128, (pc) => [at3(msb, lsb, pc), `${word} ${i * 128 + pc + 1}`])));
let no = 0;
const counted = (l) => l.map(([v, s]) => [v, `${num3(++no)} ${s}`]);
const GROUPS = [
  ...TONES.map((l, g) => [BUTTONS[g], counted(split(l).map((s, i) => [at3(87, 64 + g, i), s]))]),
  ['Rhythm sets', counted([...split(KITS).map((s, i) => [at3(86, 64, i), s]), ...Object.entries(GM2_RHYTHM).map(([pc, s]) => [at3(120, 0, +pc), s])])],
  ['GM2 tones', counted(GM2_PATCHES.flatMap((l, pc) => l.map((s, lsb) => [at3(121, lsb, pc), s])))],
  ...srx(93, 'Patch').map((l, i) => [srxLabel(i + 1), l]),
  ...srx(92, 'Rhythm set').map((l, i) => [`SRX-${String(i + 1).padStart(2, '0')} rhythm sets`, l.slice(0, 128)]),
];
/** Bank and program -> its list and its text. */
const TONE_AT = new Map(GROUPS.flatMap(([, l], g) => l.map(([v, text], i) => [v, { v, g, i, text, name: text.replace(/^\d{3} /, '') }])));
const WHEELS = range(10, (i) => at3(87, 67, 20 + i));
const otherTone = (v) => `Bank ${v >> 14}/${(v >> 7) & 127}, program ${(v & 127) + 1}`;
const toneGet = (d, at) => at3(d[at + 1], d[at + 2], d[at + 3]), tonePut = (d, at, v) => { d[at + 1] = v >> 14; d[at + 2] = (v >> 7) & 127; d[at + 3] = v & 127; };
/** Tones with a stretch tune: 001 to 079 and 090 to 199. The unit does not change it in the others. */
const stretches = (v) => v >> 14 === 87 && TONE_AT.has(v) && !WHEELS.includes(v);
/** What a tone button recalls: a number in the tones of the button. */
const BUTTON_TONES = range(10, (g) => (g < 9 ? GROUPS[g][1] : [...GROUPS[9][1], ...GROUPS[10][1]]).map(([, s], i) => [i, s]));

// ------------------------------------------------------------------ effects: the XV-88's, with first values and two types of its own
const LEVELS = ['0%', '20%', '40%', '60%', '80%', '100%'], extra = (l) => l.map(([place, name, max, first, look = 'n', hidden]) => [place, name, 0, max, first, look, undefined, hidden]);
const byName = (type, name) => fxTypes('88', 'mfx')[type].p.find((p) => p[1] === name)?.[5] ?? 'n';
const EQ_FREQ = byName(1, 'Mid1 Freq'), EQ_Q = byName(1, 'Mid1 Q'), EQ_GAIN = byName(1, 'Mid1 Gain'), RATE = byName(8, 'High Slow'), SPEED = byName(8, 'Speed');
const PRE = split('16|20|25|31.5|40|50|63|80|100|125|160|200|250|315|400|500|630|800|1000|1250|1600|2000|2500|3150|4000|5000|6300|8000|10000|12500|15000').map((s) => `${s} Hz`);
const shorter = { 44: 11, 57: 7, 58: 79 }; // lists that end one earlier than the XV-88's
const MFX = [
  ...fxTypes('88', 'mfx').slice(0, 64).map((t, i) => ({ name: t.name, dest: split(MFX_DEST[i]), p: t.p.map(([place, name, min, max, first, look, on]) => [place, name, min, max - (shorter[i] === place ? 1 : 0), MFX_FIRST[i]?.[place] ?? first, look, on]) })),
  {
    name: '64 SYMPATHETIC RESONANCE', dest: split(MFX_DEST[64]),
    p: extra([[7, 'Depth', 127, 64], [11, 'Damper', 127, 0], [15, 'Pre LPF', 31, 25, [...PRE, 'BYPASS']], [19, 'Pre HPF', 31, 31, ['BYPASS', ...PRE]], [23, 'Peaking Freq', 16, 1, EQ_FREQ], [27, 'Peaking Q', 4, 0, EQ_Q], [31, 'Peaking Gain', 30, 21, EQ_GAIN], [35, 'LF Damp', 31, 11, [...PRE, 'BYPASS']], [39, 'HF Damp', 31, 23, [...PRE, 'BYPASS']], [43, 'Diffusion', 64, 64],
      [47, 'Level', 5, 0, LEVELS, true], [51, 'EQ Freq', 16, 6, EQ_FREQ, true], [55, 'EQ Q', 4, 0, EQ_Q, true], [59, 'EQ Gain', 30, 15, EQ_GAIN, true]]),
  },
  {
    name: '65 OVERDRIVE~ROTARY', dest: split(MFX_DEST[65]),
    p: extra([[7, 'Overdrive', 127, 64], [11, 'OD Output Level', 127, 32], [15, 'OD Switch', 1, 1, ['OFF', 'ON']], [19, 'High Slow', 125, 39, RATE], [23, 'Low Slow', 125, 39, RATE], [27, 'High Fast', 125, 121, RATE], [31, 'Low Fast', 125, 121, RATE], [35, 'Speed', 1, 0, SPEED], [39, 'High Accel', 15, 10], [43, 'Low Accel', 15, 10], [47, 'High Level', 127, 127], [51, 'Low Level', 127, 127], [55, 'Separation', 127, 127], [59, 'Level', 127, 127]]),
  },
];
addUnit(N, { types: { mfx: MFX, chorus: fxTypes('88', 'chorus').slice(0, 3), reverb: fxTypes('88', 'reverb').slice(0, 5) } });
const FX = { mfx: { first: 5, params: 32, level: 0 }, chorus: { first: 3, params: 12, level: 1 }, reverb: { first: 2, params: 20, level: 1 } };
const nib = (v, n = 4) => range(n, (i) => (v >> (4 * (n - 1 - i))) & 15), num = (d, at, n) => { let v = 0; for (let i = 0; i < n; i++) v = v * 16 + (d[at + i] & 15); return v; };
const typeOf = (kind, d, at) => Math.min(d[at], fxTypes(N, kind).length - 1);

// ------------------------------------------------------------------ parameters: [bytes, lowest, highest, first, card, label, more]
const KEYS = split('C|C#|D|D#|E|F|F#|G|G#|A|Bb|B'), CC = { 0: 'Off', 1: 'Modulation', 2: 'Breath', 4: 'Foot type', 5: 'Portamento time', 6: 'Data entry', 7: 'Volume', 8: 'Balance', 10: 'Pan', 11: 'Expression', 16: 'General purpose 1', 17: 'General purpose 2', 18: 'General purpose 3', 19: 'General purpose 4', 38: 'Data entry LSB', 64: 'Hold 1', 65: 'Portamento', 66: 'Sostenuto', 67: 'Soft', 68: 'Legato', 69: 'Hold 2', 71: 'Resonance', 72: 'Release time', 73: 'Attack time', 74: 'Cutoff', 75: 'Decay time', 76: 'Vibrato rate', 77: 'Vibrato depth', 78: 'Vibrato delay', 80: 'General purpose 5', 81: 'General purpose 6', 82: 'General purpose 7', 83: 'General purpose 8', 84: 'Portamento control', 91: 'Reverb', 92: 'Tremolo', 93: 'Chorus', 94: 'Celeste', 95: 'Phaser' };
const JOBS = split('Pitch bend|Aftertouch|Octave up|Octave down|Start / stop|Tap tempo|Rhythm start / stop|Rhythm type|Arpeggio on / off|Multi-effect on / off|Control source');
const sources = (max) => ({ options: range(max + 1, (v) => [v, v > 95 ? JOBS[v - 96] : v === 0 ? 'Off' : v === 32 ? 'Off (32)' : `CC ${v}${CC[v] ? ` ${CC[v]}` : ''}`]), control: 'list' });
/** The texts of the unit in small letters, with the letters and words that stay large. */
const small = (s) => { const t = s.toLowerCase().replace(/^(.)/, (c) => c.toUpperCase()); return t.replace(/ ([a-d])$/, (_m, c) => ` ${c.toUpperCase()}`).replace(/^(Seq|Porta)-([a-d])/, (_m, w, c) => `${w}-${c.toUpperCase()}`); };
const texts = (s) => listed(split(s).map((x) => (/\d\/ ?\d/.test(x) ? x.replace('/ ', '/') : small(x))).join('|'));
const DB = { format: (v) => `${signed((v - 64) / 5, 1)} dB` }, MID = split('200|250|315|400|500|630|800|1000|1250|1600|2000|2500|3150|4000|5000|6300|8000').map((s) => `${s} Hz`).join('|'), Q = '0.5|1.0|2.0|4.0|8.0';
const PAN = { format: (v) => (v < 64 ? `L${64 - v}` : v > 64 ? `${v - 64}R` : '0') }, NOTE = { format: noteName }, SWITCH = OFF_ON, HZ = (list) => listed(list), VELOCITY = { format: (v) => (v ? String(v) : 'Real') };
const TUNING = { format: (v) => `${(440 * 2 ** ((v - 1024) / 12000)).toFixed(1)} Hz`, help: 'In steps of 0.1 cent.' }, SLIDER = listed(FEET.join('|'), 1);
const TOUCH = { ...around(64) };
const PART_KEYS = range(16, (i) => `Part ${i + 1}`), ZONES = ['Upper 1', 'Upper 2', 'Lower'], TX = [...ZONES, 'Rhythm'];
const MODE = listed('Single|Layer|Split|Split / layer');

const COMMON = [
  ...range(12, (i) => [1, 32, 127, 32, 'Name', `Name ${i + 1}`, { hidden: true }]),
  ...range(16, (i) => [1, 0, 64, 0, 'Voice reserve', PART_KEYS[i], { format: (v) => (v === 64 ? 'Full' : String(v)) }]),
  [2, 20, 250, 120, 'Rhythm', 'Tempo', { help: 'Beats per minute.' }],
  ...range(10, (g) => [3, 0, 511, 0, 'Tone buttons', BUTTONS[g], { options: BUTTON_TONES[g], control: 'list', dynamic: (d, at) => { const v = num(d, at, 3); return v < BUTTON_TONES[g].length ? {} : { options: [...BUTTON_TONES[g], [v, `Tone ${v + 1} of the button`]] }; }, help: 'The tone that this TONE SELECT button calls.' }]),
  [1, 0, 106, 66, 'Pedals and knob', 'Pedal FC1', sources(106)], [1, 0, 106, 67, 'Pedals and knob', 'Pedal FC2', sources(106)], [1, 0, 97, 16, 'Pedals and knob', 'Control knob sends', { ...sources(97), help: 'The message that the [CONTROL] knob sends by MIDI.' }],
  [1, 0, 3, 1, 'Pedals and knob', 'Control knob changes', listed('Off|Multi-effect|Tone|Tempo')],
  [1, 0, 1, 0, 'Equalizer', 'Equalizer', SWITCH], [1, 0, 1, 0, 'Equalizer', 'Low frequency', HZ('200 Hz|400 Hz')], [1, 4, 124, 64, 'Equalizer', 'Low gain', DB], [1, 0, 16, 6, 'Equalizer', 'Mid frequency', HZ(MID)], [1, 4, 124, 64, 'Equalizer', 'Mid gain', DB], [1, 0, 4, 2, 'Equalizer', 'Mid Q', HZ(Q)], [1, 0, 2, 1, 'Equalizer', 'High frequency', HZ('2000 Hz|4000 Hz|8000 Hz')], [1, 4, 124, 64, 'Equalizer', 'High gain', DB],
  [1, 0, 127, 0, 'Key touch', 'Velocity', { ...VELOCITY, help: 'Real: by the force of the keys. A number: always this velocity.' }], [1, 1, 5, 3, 'Key touch', 'Key touch', listed('Super light|Light|Medium|Heavy|Super heavy', 1)], [1, 54, 74, 64, 'Key touch', 'Touch offset', TOUCH], [1, 1, 127, 64, 'Key touch', 'Velocity delay', { ...TOUCH, help: 'How the time to the note follows the force of the keys.' }], [1, 1, 127, 64, 'Key touch', 'Velocity key follow', TOUCH],
  [1, 0, 1, 0, 'Keyboard', 'Transpose', SWITCH], [1, 23, 106, 65, 'Keyboard', 'Transpose by', { ...around(64), help: 'In semitones.' }],
  [1, 0, 3, 0, 'Keyboard', 'Keyboard mode', MODE], [1, 0, 127, 60, 'Keyboard', 'Split point', { ...NOTE, help: `${HIDDEN} The key ranges of the zones make the split.` }], [1, 0, 3, 0, 'Keyboard', 'MIDI zones mode', MODE], [1, 0, 127, 60, 'Keyboard', 'MIDI zones split point', { ...NOTE, help: `${HIDDEN} The key ranges of the MIDI zones make the split.` }],
  [1, 0, 127, 1, 'Rhythm', 'Pattern', { options: split(PATTERNS).map((s, i) => [i, i ? `${String(i).padStart(2, '0')} ${s}` : 'Off']), max: 85, control: 'list' }], [1, 0, 1, 0, 'Rhythm', 'Rhythm type', listed('1|2')], RESERVED(85), RESERVED(86), RESERVED(87),
  [1, 0, 1, 1, 'Rhythm', 'Intro and ending', SWITCH], [1, 0, 1, 0, 'Rhythm', 'Change rhythm set', { ...SWITCH, help: 'On: a pattern brings its own rhythm set.' }],
  [1, 0, 3, 3, 'Arpeggio', 'Plays', listed('Upper 1|Upper 2|Lower|All')], [1, 0, 1, 0, 'Arpeggio', 'Arpeggio', SWITCH], [1, 0, 44, 2, 'Arpeggio', 'Style', texts(STYLES)], [1, 0, 37, 2, 'Arpeggio', 'Motif', texts(MOTIFS)], [1, 0, 114, 2, 'Arpeggio', 'Beat pattern', texts(BEATS)],
  [1, 0, 100, 20, 'Arpeggio', 'Accent rate', { format: (v) => `${v}%` }], [1, 50, 90, 50, 'Arpeggio', 'Shuffle rate', { format: (v) => `${v}%` }], [1, 0, 127, 0, 'Arpeggio', 'Velocity', VELOCITY], [1, 61, 67, 64, 'Arpeggio', 'Octave range', TOUCH], [1, 0, 1, 0, 'Arpeggio', 'Hold', SWITCH], [1, 21, 108, 21, 'Arpeggio', 'Lowest key', NOTE], [1, 21, 108, 108, 'Arpeggio', 'Highest key', NOTE],
  RESERVED(102), RESERVED(103),
  [1, 0, 1, 0, 'Multi-effect', 'Multi-effect', SWITCH],
  [1, 0, 4, 1, 'Multi-effect', 'Source', { ...listed('Fixed|Upper 1|Upper 2|Lower|Rhythm'), help: 'The part whose tone brings the effect. Fixed: the effect stays.', after: (d, v, at) => { d[at + 1] = v ? 1 : 2; } }],
  [1, 0, 2, 1, 'Multi-effect', 'Works on', listed('The source part|Parts with the same effect|All parts')],
  ...[['Rhythm slider', 1, 6], ['Lower slider', 2, 7], ['Upper 2 slider', 3, 8], ['Upper 1 slider', 4, 9]].flatMap(([s, on, off]) => [[1, 1, 9, on, 'Drawbars on the sliders', `${s}, lamp on`, SLIDER], [1, 1, 9, off, 'Drawbars on the sliders', `${s}, lamp off`, SLIDER]]),
];
const zone = (card, first) => [
  [1, 21, 108, 21, card, 'Lowest key', NOTE], [1, 21, 108, 108, card, 'Highest key', NOTE], [1, 1, 127, 64, card, 'Velocity sensitivity', TOUCH], [1, 1, 127, 127, card, 'Highest velocity'], [1, 16, 112, 64, card, 'Transpose', { ...around(64), help: 'In semitones.' }],
  [1, 0, 1, first ? 1 : 0, card, 'Zone', SWITCH], ...split('Damper pedal|Pedal FC1|Pedal FC2|Modulation|Pitch bend|Control knob').map((s) => [1, 0, 1, 1, card, s, SWITCH]),
];
const sent = (card, label, row, word = 'Send') => [[1, 0, 1, 0, card, `${word} ${label.charAt(0).toLowerCase()}${label.slice(1)}`, { ...SWITCH, keepNext: true }], row];
const MIDI_ZONE = (i) => [
  ...zone('Keys', false), [1, 0, 15, i === 3 ? 9 : i, 'Channel and program', 'Channel', CHANNEL],
  [1, 0, 1, 0, 'Channel and program', 'Send bank', SWITCH], [1, 0, 127, 0, 'Channel and program', 'Bank MSB', { input: 'number' }], [1, 0, 127, 0, 'Channel and program', 'Bank LSB', { input: 'number' }],
  ['program', 'Channel and program', 'Program Change Sent'],
  ...sent('Level and pan', 'Level', [1, 0, 127, 100, 'Level and pan', 'Level']), ...sent('Level and pan', 'Pan', [1, 1, 127, 64, 'Level and pan', 'Pan', PAN]),
  ...sent('Tuning', 'Coarse tune', [1, 16, 112, 64, 'Tuning', 'Coarse tune', around(64)]), ...sent('Tuning', 'Fine tune', [1, 14, 114, 64, 'Tuning', 'Fine tune', around(64)]), RESERVED(26), RESERVED(27),
  ...sent('Portamento', 'Portamento', [1, 0, 1, 0, 'Portamento', 'Portamento', SWITCH]), ...sent('Portamento', 'Portamento time', [1, 0, 127, 20, 'Portamento', 'Portamento time']),
  ...['Cutoff', 'Resonance', 'Attack time', 'Release time'].flatMap((s) => sent('Sound', s, [1, 1, 127, 64, 'Sound', s, TOUCH])),
  ...sent('Tuning', 'Bend range', [1, 0, 48, 2, 'Tuning', 'Bend range']), ...sent('Level and pan', 'Chorus', [1, 0, 127, 0, 'Level and pan', 'Chorus']), ...sent('Level and pan', 'Reverb', [1, 0, 127, 40, 'Level and pan', 'Reverb']),
];
/** The receive switches belong to the MIDI channel: the unit changes them in every part on it. */
const sameChannel = (d, v, at) => { const o = at - PLACE.part, k = o % 16, ch = d[at - k]; for (let i = 0; i < 16; i++) if (d[PLACE.part + 16 * i] === ch) d[PLACE.part + 16 * i + k] = v; };
const PART = (i) => [
  [1, 0, 15, i, 'MIDI', 'Channel', CHANNEL], ['tone', i], [1, 0, 127, 100, 'Part', 'Level'], [1, 1, 127, 64, 'Part', 'Pan', PAN], [1, 0, 1, 1, 'Part', 'Multi-effect', SWITCH],
  [1, 0, 7, 0, 'Temperament', 'Temperament', listed('Equal|Just (major)|Just (minor)|Pythagorean|Kirnberger|Meantone|Werckmeister|Arabic')], [1, 0, 11, 0, 'Temperament', 'Key', { options: KEYS.map((s, k) => [k, s]) }],
  ...split('Bank select|Program change|Pitch bend|Modulation|Volume|Pan|Hold 1').map((s) => [1, 0, 1, 1, 'MIDI', `Receive ${s.charAt(0).toLowerCase()}${s.slice(1)}`, { ...SWITCH, after: sameChannel }]),
];
const TONE = [
  [1, 16, 112, 64, 'Tuning', 'Coarse tune', { ...around(64), help: 'In semitones.' }], [1, 14, 114, 64, 'Tuning', 'Fine tune', { ...around(64), help: 'In cents.' }], [1, 0, 3, 0, 'Tuning', 'Stretch tune', { ...listed('Off|1|2|3'), help: 'Higher: the high notes are higher and the low notes lower.', dynamic: (d, at) => ({ hidden: !stretches(toneGet(d, PLACE.part + 16 * Math.floor((at - PLACE.tone) / 14))) }) }],
  [1, 0, 2, 1, 'Playing', 'Voice', listed('Mono|Poly|Mono legato')], [1, 0, 1, 0, 'Playing', 'Portamento', SWITCH], [1, 0, 127, 20, 'Playing', 'Portamento time'],
  ...['Cutoff', 'Resonance', 'Attack time', 'Release time'].map((s) => [1, 1, 127, 64, 'Sound', s, TOUCH]), [1, 0, 24, 2, 'Playing', 'Bend range', { help: 'In semitones.' }],
  [1, 0, 127, 0, 'Part', 'Chorus'], [1, 0, 127, 40, 'Part', 'Reverb'], ['toneMfx'],
];
const WHEEL = (i) => [[1, 0, 2, 0, WHEEL_CARD(i), 'Percussion', { ...listed('Off|2nd|3rd'), help: 'Works on the Upper 1 zone only.' }], [1, 0, 1, 1, WHEEL_CARD(i), 'Percussion decay', listed('Slow|Fast')], ...FEET.map((s, k) => [1, 0, 8, k < 3 ? 8 : 0, WHEEL_CARD(i), s, drawbar(s)])];
function WHEEL_CARD(i) { return `Tone Wheel ${i + 1}`; }
const SYSTEM = [
  [4, 24, 2024, 1024, 'Tuning and level', 'Master tune', TUNING], [1, 0, 127, 127, 'Tuning and level', 'Master volume'], [1, 0, 16, 15, 'MIDI', 'Control channel', { options: [...range(16, (i) => [i, String(i + 1)]), [16, 'Off']], help: 'A program change on this channel selects a setup.' }], [1, 0, 1, 0, 'MIDI', 'Clock', listed('Internal|MIDI')],
  ...['Damper pedal', 'Pedal FC1', 'Pedal FC2'].map((s) => [1, 0, 1, 0, 'Pedal polarity', s, listed('Standard|Reverse')]),
  [1, 0, 1, 0, 'Tuning and level', 'Equalizer from', { ...listed('Setup|System'), help: 'System: the equalizer knobs stay when you select a setup.' }], [1, 0, 1, 1, 'Tuning and level', 'Tone remain', { ...SWITCH, help: 'On: held notes sound on when you select another tone.' }],
  ...['GM system on', 'GM2 system on', 'GS reset'].map((s) => [1, 0, 1, 1, 'MIDI', `Receive ${s}`, SWITCH]),
  [1, 0, 15, 0, 'One Touch Piano', 'Piano tone', { options: split(TONES[0]).slice(0, 16).map((s, i) => [i, `${num3(i + 1)} ${s}`]) }], [1, 0, 127, 40, 'One Touch Piano', 'Reverb'], RESERVED(17),
];
const PIANO = [
  [1, 0, 63, 63, 'One Touch Piano', 'Stereo width'], [1, 0, 3, 0, 'One Touch Piano', 'Nuance', { ...listed('Off|Type 1|Type 2|Type 3'), help: 'Changes the phase of the left and right sound. Not heard in headphones as from speakers.' }], [1, 0, 5, 0, 'One Touch Piano', 'Ambience'],
  [1, 0, 1, 0, 'One Touch Piano EQ', 'Equalizer', SWITCH], [1, 0, 16, 6, 'One Touch Piano EQ', 'Mid frequency', HZ(MID)], [1, 0, 30, 15, 'One Touch Piano EQ', 'Mid gain', { format: (v) => `${signed(v - 15)} dB` }], [1, 0, 4, 0, 'One Touch Piano EQ', 'Mid Q', HZ(Q)],
];
const effect = (kind) => (kind === 'mfx' ? [['fxType', kind], RESERVED(1), RESERVED(2), RESERVED(3), ['fxControl'], ['fxParams', kind]]
  : kind === 'chorus' ? [['fxType', kind], [1, 0, 127, 127, 'Chorus and delay', 'Level'], [1, 0, 2, 0, 'Chorus and delay', 'Goes to', listed('Main|Reverb|Main and reverb')], ['fxParams', kind]]
    : [['fxType', kind], [1, 0, 127, 127, 'Reverb', 'Level'], ['fxParams', kind]]);
const FX_CARD = { mfx: 'Multi-effect', chorus: 'Chorus and delay', reverb: 'Reverb' };

const TEMP = A('10 00 00 00'), at = (hh) => TEMP + (hh << 7);
const inCard = (map, other) => (g) => map[g] ?? other;
/** The blocks of a setup in the order in which the unit stores and dumps them. */
const SETUP = [
  { kind: 'common', key: 'c', at: at(0), rows: COMMON, section: inCard({ Rhythm: 'play', Arpeggio: 'play', 'Multi-effect': 'fx', Equalizer: 'fx', 'Drawbars on the sliders': 'wheels', Keyboard: 'zones', 'Key touch': 'zones' }, 'common') },
  ...['mfx', 'chorus', 'reverb'].map((k, i) => ({ kind: k, key: k[0] === 'c' ? 'h' : k[0], at: at(2 * i + 2), rows: effect(k), section: () => 'fx' })),
  ...range(3, (i) => ({ kind: 'local', n: i, key: `z${i}`, at: at(0x10 + i), rows: [...zone(ZONES[i], i === 0), [1, 0, 15, i, ZONES[i], 'Plays', { options: PART_KEYS.map((s, k) => [k, s]) }]], section: () => 'zones' })),
  ...range(4, (i) => ({ kind: 'tx', n: i, key: `x${i}`, at: at(0x13 + i), rows: MIDI_ZONE(i), section: () => `x${i}` })),
  ...range(16, (i) => ({ kind: 'part', n: i, key: `p${i}`, at: at(0x20 + i), rows: PART(i), section: () => `p${i}` })),
  ...range(16, (i) => ({ kind: 'tone', n: i, key: `t${i}`, at: at(0x40 + i), rows: TONE, section: () => `p${i}` })),
  ...range(10, (i) => ({ kind: 'wheel', n: i, key: `w${i}`, at: at(0x60 + i), rows: WHEEL(i), section: () => 'wheels' })),
];
const SYS = [{ kind: 'system', key: 's', at: 0, rows: SYSTEM, section: (g) => (/^One/.test(g) ? 'piano' : 'system') }, { kind: 'piano', key: 'o', at: A('00 00 10 00'), rows: PIANO, section: () => 'piano' }];

/** The parameters and the fields (for the stored form) of a list of blocks. */
function build(blocks) {
  const params = [], parts = [], fields = [];
  let base = 0;
  for (const b of blocks) {
    let o = 0;
    const from = base, field = (n, min, max, first) => { fields.push({ kind: b.kind, n: b.n ?? 0, at: o, bytes: n, min, max, first, offset: from + o }); o += n; };
    const add = (p, n) => {
      const q = { section: b.section(p.group), key: `${b.key}_${p.at}`, ...p, offset: from + p.at, address: b.at + p.at, block: b.kind };
      if (n > 1 && !p.size) q.nibbles = n;
      q.send ??= (_v, ctx, d) => dt1(MODEL, ctx.deviceId, intToAddr(q.address), Array.from(d.slice(q.offset, q.offset + n)));
      params.push(q);
    };
    for (const row of b.rows) {
      if (SPECIAL[row[0]]) { SPECIAL[row[0]]({ add, field, at: o, from, b, row }); continue; }
      const reserved = row[0] === 'Not shown' ? row : null, [n, min, max, first, group, label, more = {}] = reserved ? [1, 0, 127, 0, ...row] : row, here = o;
      const { dynamic, after, ...rest } = more;
      add({ at: here, min, max, default: first, group, label, ...rest, ...(dynamic ? { dynamic: (d) => dynamic(d, from + here) } : {}), ...(after ? { after: (d, v) => { after(d, v, from + here); return null; } } : {}) }, n);
      field(n, min, reserved ? RESERVED_MAX[`${b.kind} ${here}`] ?? 127 : max, first);
    }
    parts.push({ kind: b.kind, n: b.n ?? 0, key: b.key, address: b.at, offset: from, size: o });
    base += o;
  }
  return { size: base, params, parts, fields };
}
/** The bits that the reserved values have (the map of the maker). */
const RESERVED_MAX = { 'common 102': 1, 'common 103': 31, 'tx 26': 1, 'tx 27': 3 };
const ask = (address, n) => (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(address), n);
const askMfx = ask(at(2), 0x85);
/** The settings that are not one plain number. */
const SPECIAL = {
  program({ add, field, at: o, from, row }) {
    add({ at: o, size: 2, min: 0, max: 128, default: 128, group: row[1], label: row[2], ...orOff(1), program: true, get: (d) => (d[from + o] ? d[from + o + 1] : 128), set: (d, v) => { d[from + o] = v < 128 ? 1 : 0; if (v < 128) d[from + o + 1] = v; } }, 2);
    field(1, 0, 1, 0); field(1, 0, 127, 0);
  },
  // bank and program of a part: a button of the panel and its tone. The unit loads the settings of the tone, so they are read again
  tone({ add, field, at: o, from, b }) {
    const now = (d) => toneGet(d, from), groupOf = (d) => TONE_AT.get(now(d))?.g ?? GROUPS.length, groups = GROUPS.map(([s], i) => [i, s]);
    const send = (_v, ctx, d, whole) => { const set = dt1(MODEL, ctx.deviceId, intToAddr(b.at + 1), Array.from(d.slice(from + 1, from + 4))); return whole ? [set, ...['tone', 'mfx'].map((k) => { const p = BUILT.setup.parts.find((x) => x.kind === k && (k === 'mfx' || x.n === b.n)); return dt1(MODEL, ctx.deviceId, intToAddr(p.address), Array.from(d.slice(p.offset, p.offset + p.size))); })] : [set, ask(at(0x40 + b.n), 14)(ctx), askMfx(ctx)]; };
    add({ at: o, size: 2, group: 'Tone', label: 'Tone button', min: 0, max: GROUPS.length, default: 0, options: groups, relayout: true, get: groupOf, set: (d, v) => { if (v < GROUPS.length && v !== groupOf(d)) tonePut(d, from, GROUPS[v][1][0][0]); }, send, dynamic: (d) => (groupOf(d) < GROUPS.length ? {} : { options: [...groups, [GROUPS.length, 'Other bank']] }) }, 2);
    add({ at: o + 2, group: 'Tone', label: 'Tone', min: 0, max: at3(127, 127, 127), default: at3(87, 64, 0), program: true, control: 'list', options: ALL_TONES, get: now, set: (d, v) => tonePut(d, from, v), send, dynamic: (d) => { const g = groupOf(d), v = now(d); return { options: g < GROUPS.length ? GROUPS[g][1] : [[v, otherTone(v)]] }; } }, 1);
    field(1, 0, 127, 87); field(1, 0, 127, 64); field(1, 0, 127, 0);
  },
  toneMfx({ add, field, at: o, from, b }) {
    add({ at: o, min: 0, max: MFX.length - 1, default: 0, group: 'Tone', label: 'Multi-effect of the tone', options: MFX.map((t, i) => [i, t.name]), control: 'list', help: 'The effect that the tone brings when the part is the source of the multi-effect.', send: (_v, ctx, d, whole) => [dt1(MODEL, ctx.deviceId, intToAddr(b.at + o), [d[from + o]]), ...(whole ? [] : [askMfx(ctx)])] }, 1);
    field(1, 0, MFX.length - 1, 0);
  },
  fxType({ add, field, at: o, from, b, row }) {
    const kind = row[1], F = FX[kind], types = fxTypes(N, kind), whole = F.first + 4 * F.params;
    add({
      at: o, min: 0, max: types.length - 1, default: 0, group: FX_CARD[kind], label: 'Type', options: types.map((t, i) => [i, t.name]), relayout: true, fx: kind, help: 'A new type starts with the first values that the unit gives it.',
      after: (d, v) => { d.set(fxFirst(N, kind, Math.min(v, types.length - 1)), from + F.first); if (kind === 'mfx' && d[from + 4] >= MFX[Math.min(v, MFX.length - 1)].dest.length) d[from + 4] = 0; return null; },
      send: (v, ctx, d, old) => { const l = Uint8Array.from(d.slice(from, from + whole)); l[0] = Math.min(v, types.length - 1); if (!old) { l.set(fxFirst(N, kind, l[0]), F.first); if (kind === 'mfx' && l[4] >= MFX[l[0]].dest.length) l[4] = 0; } return dt1Chunks(MODEL, ctx.deviceId, intToAddr(b.at), l); },
    }, 1);
    field(1, 0, types.length - 1, 0);
  },
  fxControl({ add, field, at: o, from }) {
    add({ at: o, min: 0, max: 16, default: 0, group: FX_CARD.mfx, label: 'Control knob changes', options: range(17, (k) => [k, String(k)]), dynamic: (d) => { const l = MFX[typeOf('mfx', d, from)].dest; return { hidden: l.length < 2, max: l.length - 1, options: l.map((s, k) => [k, small(s.replace(/ +/g, ' '))]) }; }, help: 'What the [CONTROL] knob of the unit changes.' }, 1);
    field(1, 0, 16, 0);
  },
  fxParams({ add, field, at: o, from, row }) {
    const kind = row[1], all = fxTypes(N, kind);
    for (let k = 0; k < FX[kind].params; k++) {
      const p = o + 4 * k, slots = all.map((_, t) => fxParam(N, kind, t, k)).filter(Boolean);
      add({
        at: p, bias: ZERO, min: Math.min(0, ...slots.map((x) => x[2])), max: Math.max(1, ...slots.map((x) => x[3])), default: 0, group: FX_CARD[kind], label: `Parameter ${k + 1}`, fxParam: k,
        dynamic: (d) => {
          const x = fxParam(N, kind, typeOf(kind, d, from), k);
          if (!x || (x[6] && num(d, from + FX[kind].first + 4 * x[6][0], 4) - ZERO !== x[6][1])) return { hidden: true };
          return { label: x[1], min: x[2], max: x[3], ...lookOf(x[5], x[2], 0), ...(x[7] ? { help: HIDDEN } : {}) };
        },
      }, 4);
      field(4, 12768, 52768, ZERO);
    }
  },
};
const ALL_TONES = GROUPS.flatMap(([, l]) => l), toneCategory = rdCategories(GROUPS), categoryOf = (v) => (WHEELS.includes(v) ? 'organ' : toneCategory(v));
const BUILT = { setup: build(SETUP), system: build(SYS) }, place = (kind, n = 0) => BUILT.setup.parts.find((p) => p.kind === kind && p.n === n).offset;
const PLACE = { common: 0, mfx: place('mfx'), chorus: place('chorus'), reverb: place('reverb'), local: place('local'), tx: place('tx'), part: place('part'), tone: place('tone'), wheel: place('wheel') };

/** Only valid values: a value out of its range becomes the first one. */
function safe(kind, data) {
  const d = Uint8Array.from(data);
  for (const f of BUILT[kind].fields) { const v = f.bytes > 1 ? num(d, f.offset, f.bytes) : d[f.offset]; if (v < f.min || v > f.max) d.set(f.bytes > 1 ? nib(f.first, f.bytes) : [f.first], f.offset); }
  if (kind === 'setup') {
    if (d[0x53] > 85) d[0x53] = 0;
    if (d[PLACE.mfx + 4] >= MFX[d[PLACE.mfx]].dest.length) d[PLACE.mfx + 4] = 0;
    for (const k of Object.keys(FX)) for (const [p, , min, max, first] of fxTypes(N, k)[d[PLACE[k]]].p) { const o = PLACE[k] + FX[k].first + p - (k === 'mfx' ? 7 : 3), v = num(d, o, 4) - ZERO; if (v < min || v > max) d.set(nib(ZERO + first), o); }
  }
  return d;
}
const NAME = byteName({ at: 0, length: 12 });
function defaults(kind) {
  const d = new Uint8Array(BUILT[kind].size);
  for (const f of BUILT[kind].fields) d.set(f.bytes > 1 ? nib(f.first, f.bytes) : [f.first], f.offset);
  if (kind === 'setup') {
    NAME.set(d, 'New Setup'); d[12] = 0;
    d[PLACE.chorus] = 1; d.set(fxFirst(N, 'chorus', 1), PLACE.chorus + 3); d[PLACE.reverb] = 3; d.set(fxFirst(N, 'reverb', 3), PLACE.reverb + 2);
    tonePut(d, PLACE.part + 16, at3(87, 68, 0)); tonePut(d, PLACE.part + 32, at3(87, 70, 14)); tonePut(d, PLACE.part + 9 * 16, at3(86, 64, 0));
  }
  return d;
}

// ------------------------------------------------------------------ a stored setup: 346 words of bit fields, each block from a new word
const WIDTH = { 'common 74': [5, 54], 'common 78': [7, 23], 'common 84': [2, 0], 'common 98': [3, 61], 'chorus 0': [4, 0], 'reverb 0': [4, 0], 'mfx 0': [7, 0], 'tone 10': [6, 0] };
const LAY = []; let bits = 0;
{
  let was = '';
  for (const f of BUILT.setup.fields) {
    if (was !== `${f.kind} ${f.n}`) { was = `${f.kind} ${f.n}`; bits = (bits + 15) & ~15; }
    const [w, sub] = WIDTH[`${f.kind} ${f.at}`] ?? [f.bytes === 4 ? 16 : Math.ceil(Math.log2(f.max + 1)), 0];
    LAY.push({ ...f, bit: bits, w, sub }); bits += w;
  }
}
const BYTES = STORED / 2, sum16 = (b) => { let s = 0; for (let i = 0; i < BYTES - 2; i += 2) s += b[i] * 256 + b[i + 1]; return (0x2633 - s) & 0xffff; };
function unpackSetup(nibbles) {
  const b = Uint8Array.from({ length: BYTES }, (_, i) => (nibbles[2 * i] << 4) | (nibbles[2 * i + 1] & 15)), d = new Uint8Array(BUILT.setup.size);
  for (const f of LAY) { let v = 0; for (let i = f.bit; i < f.bit + f.w; i++) v = v * 2 + ((b[i >> 3] >> (7 - (i & 7))) & 1); v += f.sub; if (f.bytes > 1) d.set(nib(v, f.bytes), f.offset); else d[f.offset] = v; }
  return d;
}
/** The unit stores a setup with a wrong checksum too, so it must be right. */
function packSetup(data) {
  const b = new Uint8Array(BYTES);
  for (const f of LAY) { const v = (f.bytes > 1 ? num(data, f.offset, f.bytes) : data[f.offset]) - f.sub; for (let i = 0; i < f.w; i++) if ((v >> i) & 1) { const x = f.bit + f.w - 1 - i; b[x >> 3] |= 1 << (7 - (x & 7)); } }
  const s = sum16(b); b[BYTES - 2] = s >> 8; b[BYTES - 1] = s & 255;
  return Uint8Array.from([...b].flatMap((v) => [v >> 4, v & 15]));
}
const user = (i) => TEMP + ((i + 1) << 14);
const commit = (dev, i, n = 1) => dt1(MODEL, dev, [0x7f, 0x7f, 0x7e], [i + 1, n]);
const store = (i, d, dev) => [...dt1Chunks(MODEL, dev, intToAddr(user(i)), packSetup(safe('setup', d)), 224), commit(dev, i)];
/** {from, n}: the setups that a message writes into the memory, or null. */
const writes = (raw) => (raw[0] === 0xf0 && raw.length === 13 && isOurs(raw) && raw[5] === 0x12 && raw[6] === 0x7f && raw[7] === 0x7f && raw[8] === 0x7e ? { from: raw[9] - 1, n: raw[10] } : null);

// ------------------------------------------------------------------ reading and writing
const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x41 && MODEL.every((b, i) => raw[3 + i] === b);
function whereIs(a) {
  if (a >= user(0) && a < user(COUNT)) return { kind: 'setup', stored: (a - user(0)) >> 14, a: (a - user(0)) & 0x3fff };
  const kind = Object.keys(BUILT).find((k) => BUILT[k].parts.some((p) => a >= p.address && a < p.address + p.size));
  return kind ? { kind, stored: null, a } : null;
}
function lay(kind, d, raw) {
  const p = parseDt1(raw, MODEL), w = p?.ok ? whereIs(addrToInt(p.addr)) : null;
  if (w?.kind !== kind || w.stored !== null) return false;
  for (const x of BUILT[kind].parts) for (let i = Math.max(0, x.address - w.a); i < p.data.length && w.a + i < x.address + x.size; i++) d[x.offset + w.a + i - x.address] = p.data[i];
  return true;
}
/** The order of a whole send: a part loads the settings and the effect of its tone, so those follow the parts. */
const ORDER = ['common', 'chorus', 'reverb', 'local', 'tx', 'part', 'tone', 'wheel', 'mfx', 'system', 'piano'];
const partsOf = (kind) => [...BUILT[kind].parts].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
const write = (kind, data, dev) => { const d = safe(kind, data); return partsOf(kind).flatMap((p) => dt1Chunks(MODEL, dev, intToAddr(p.address), d.slice(p.offset, p.offset + p.size), 256)); };
/** One request brings all 53 blocks of the setup that plays. */
const askAll = (ctx) => rq1(MODEL, ctx.deviceId, intToAddr(TEMP), 0x3500);
async function fetchBlocks(api, kind) {
  const d = defaults(kind), got = new Set();
  if (kind === 'setup') {
    try {
      await api.g.client.request(Uint8Array.from(askAll(api.ctx)), { collect: (m, r) => { const raw = r ?? m.raw, p = parseDt1(raw, MODEL); if (!p?.ok || !lay(kind, d, raw)) return false; got.add(addrToInt(p.addr)); return true; }, complete: () => got.size >= BUILT.setup.parts.length, quiet: 600, resolveOnQuiet: true, timeout: 2500 });
    } catch { /* read block by block */ }
  }
  for (const p of BUILT[kind].parts) if (!got.has(p.address)) d.set(await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(p.address), p.size), p.offset);
  return d;
}
const fetchStored = async (api, i) => unpackSetup(await readBlock(api.g.client, MODEL, api.ctx.deviceId, intToAddr(user(i)), STORED));
/** The nibbles of the stored setups in some messages: Map(number -> {nibbles, count}). */
function storedIn(msgs) {
  const out = new Map();
  for (const m of msgs) {
    const p = parseDt1(m, MODEL), w = p?.ok ? whereIs(addrToInt(p.addr)) : null;
    if (w?.stored == null) continue;
    if (!out.has(w.stored)) out.set(w.stored, { nibbles: new Uint8Array(STORED), count: 0 });
    const s = out.get(w.stored);
    p.data.forEach((v, i) => { if (w.a + i < STORED) { s.nibbles[w.a + i] = v; s.count++; } });
  }
  return out;
}
const fromSyx = (kind) => (msgs) => {
  const d = defaults(kind);
  let any = false;
  for (const m of msgs) if (lay(kind, d, m)) any = true;
  if (any) return safe(kind, d);
  if (kind === 'setup') for (const s of storedIn(msgs).values()) if (s.count >= STORED) return safe('setup', unpackSetup(s.nibbles));
  return null;
};
const channel = (ctx) => (ctx?.loaded?.has('system') && ctx.data.system[5] < 16 ? ctx.data.system[5] : 15);
const recall = (ctx, i) => { const ch = channel(ctx); return [[0xb0 | ch, 0, 85], [0xb0 | ch, 32, 0], [0xc0 | ch, i]]; };
const nameOf = (d) => String.fromCharCode(...d.slice(0, 12)).replace(/\s+$/, '');

// ------------------------------------------------------------------ simulator (demo mode, tests)
const DEMO = [['Demo Grand', 0, 0, 0], ['Demo EP Pad', 1, 3, 1], ['Demo Organ', 3, 20, 2], ['Demo Strings', 4, 3, 3], ['Demo Clav', 2, 0, 0], ['Demo Choir', 8, 1, 1], ['Demo Brass', 7, 0, 3], ['Demo Bass Pno', 6, 14, 2]];
function demo(i) {
  const d = defaults('setup'), [name, g, k, mode] = DEMO[i % DEMO.length];
  NAME.set(d, i < DEMO.length ? name : `${name.slice(0, 9)} ${1 + Math.floor(i / DEMO.length)}`.slice(0, 12));
  tonePut(d, PLACE.part, GROUPS[g][1][(k + Math.floor(i / 8)) % GROUPS[g][1].length][0]);
  d[0x4f] = mode; d[PLACE.local + 13 + 5] = mode & 1; d[PLACE.local + 26 + 5] = mode >> 1;
  d.set(range(9, (n) => (n < 3 || n > 8 - (i % 5) ? 8 : (i * (n + 1)) % 9)), PLACE.wheel + 2);
  return d;
}
function simulate() {
  const mem = new Map(), lie = (kind, d) => { for (const p of BUILT[kind].parts) for (let i = 0; i < p.size; i++) mem.set(p.address + i, d[p.offset + i]); };
  const memory = range(COUNT, (i) => packSetup(demo(i))), sent = new Map();
  lie('system', defaults('system')); lie('setup', demo(0));
  let bank = 85, low = 0;
  return {
    mem, memory,
    handle(d) {
      const s = d[0] & 0xf0, control = (d[0] & 15) === mem.get(5);
      if (s === 0xb0) { if (control && d[1] === 0) bank = d[2]; if (control && d[1] === 32) low = d[2]; return []; }
      if (s === 0xc0) { if (control && bank === 85 && low === 0 && d[1] < COUNT) lie('setup', unpackSetup(memory[d[1]])); return []; }
      if (d[0] !== 0xf0) return null;
      if (d[1] === 0x7e && d[3] === 0x06 && d[4] === 0x01) return [[0xf0, 0x7e, 0x10, 0x06, 0x02, 0x41, 0x43, 0x01, 0, 0, 0, 1, 0, 0, 0xf7]];
      if (!isOurs(d)) return null;
      const w = writes(d);
      if (w) { for (let i = w.from; i < w.from + w.n && i < COUNT; i++) if (sent.has(i)) memory[i] = sent.get(i); sent.clear(); return []; }
      const p = parseDt1(d, MODEL);
      if (p) {
        const a = addrToInt(p.addr), at_ = whereIs(a);
        if (!p.ok || !at_) return [];
        if (at_.stored !== null) { if (!sent.has(at_.stored)) sent.set(at_.stored, memory[at_.stored].slice()); sent.get(at_.stored).set(Array.from(p.data).slice(0, STORED - at_.a), at_.a); return []; }
        p.data.forEach((v, i) => { if (mem.has(a + i)) mem.set(a + i, v); });
        // a tone sent to a part brings its own settings
        for (let n = 0; n < 16; n++) { const t = at(0x20 + n); if (a <= t + 3 && a + p.data.length > t + 1) BUILT.setup.fields.filter((f) => f.kind === 'tone' && f.n === n).forEach((f) => mem.set(at(0x40 + n) + f.at, f.first)); }
        return [];
      }
      if (d[5] !== 0x11) return [];
      const a = addrToInt(Array.from(d.slice(6, 10))), size = addrToInt(Array.from(d.slice(10, 14))), at_ = whereIs(a);
      if (at_?.stored != null) return dt1Chunks(MODEL, d[2], intToAddr(user(at_.stored)), memory[at_.stored], 224); // always the whole setup
      return ['setup', 'system'].flatMap((k) => BUILT[k].parts).filter((x) => x.address < a + size && x.address + x.size > a).map((x) => { const f = Math.max(a, x.address), t = Math.min(a + size, x.address + x.size); return dt1(MODEL, d[2], intToAddr(f), range(t - f, (i) => mem.get(f + i))); });
    },
  };
}

// ------------------------------------------------------------------ messages in words, files
const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
function describe(raw) {
  const w = writes(raw);
  if (w) return `${N}: writes setup${w.n > 1 ? `s ${num3(w.from + 1)}-${num3(w.from + w.n)}` : ` ${num3(w.from + 1)}`} into the memory`;
  const p = parseDt1(raw, MODEL);
  if (p) { const x = whereIs(addrToInt(p.addr)); return `${N} DT1 ${hex(p.addr)} (${p.data.length} bytes)${!x ? '' : x.stored !== null ? `: Setup ${num3(x.stored + 1)}` : `: ${x.kind === 'setup' ? 'Setup that plays' : 'System'}`}${p.ok ? '' : ' checksum error'}`; }
  return isOurs(raw) && raw[5] === 0x11 ? `${N} RQ1 ${hex(raw.slice(6, 10))} size ${addrToInt(Array.from(raw.slice(10, 14)))}` : null;
}
/** A SysEx file split into the objects it holds. Each stored setup gets a message of its own that writes it. */
function libraryItems(msgs) {
  const items = new Map(), whole = storedIn(msgs);
  for (const m of msgs) {
    if (writes(m)) continue;
    const p = parseDt1(m, MODEL), w = p?.ok ? whereIs(addrToInt(p.addr)) : null, key = !w ? 'other' : w.stored !== null ? `setup ${num3(w.stored + 1)}` : w.kind;
    if (!items.has(key)) items.set(key, { key, label: !w ? 'Other messages' : w.stored !== null ? `Setup ${num3(w.stored + 1)}` : w.kind === 'setup' ? 'Setup that plays' : 'System', object: w?.kind ?? null, name: '', msgs: [] });
    items.get(key).msgs.push(m);
  }
  for (const [i, s] of whole) { const it = items.get(`setup ${num3(i + 1)}`); if (s.count < STORED) continue; it.name = nameOf(unpackSetup(s.nibbles)); it.msgs.push(Uint8Array.from(commit(it.msgs[0][2], i))); }
  const one = items.get('setup'); if (one) { const d = fromSyx('setup')(one.msgs); one.name = d ? nameOf(d) : ''; }
  return [...items.values()];
}
const isData = (raw) => !!parseDt1(raw, MODEL);
const TR = rdTranslator({ family: 'roland-rd700', size: BUILT.setup.size, init: () => defaults('setup'), safe: (d) => safe('setup', d), nameOf, setName: (d, s) => NAME.set(d, s.slice(0, 12)), PLACE, TONE_AT, TONES: GROUPS.slice(0, 11).flatMap(([, l]) => l.map(([v]) => TONE_AT.get(v))), WHEELS, toneGet, tonePut, FX, fxNames: (k) => fxTypes(N, k).map((t) => t.name.replace(/^\d+ /, '')), setFx: (d, k, t) => { d[PLACE[k]] = t; d.set(fxFirst(N, k, t), PLACE[k] + FX[k].first); if (k === 'mfx') d[PLACE.mfx + 4] = 0; } });
const object = (kind) => ({
  init: () => defaults(kind), params: BUILT[kind].params, size: BUILT[kind].size, cols: 3,
  receive: (raw, data) => { const d = Uint8Array.from(data); return lay(kind, d, raw) ? d : null; },
  toSyx: (d, ctx) => write(kind, d, ctx.deviceId).flat(), fromSyx: fromSyx(kind), fetch: (api) => fetchBlocks(api, kind),
});
const EQ = (card, bands) => ({ [card]: { eq: { range: 15, bands, db: (v) => (card === 'Equalizer' ? (v - 64) / 5 : v - 15) } } });

const def = {
  sysex: { manufacturer: [0x41], model: MODEL, deviceIdDefault: 0x10 },
  minGap: 40,
  gapAfter: (raw) => { const w = writes(raw); return w ? 3000 + 100 * w.n : (raw[0] & 0xf0) === 0xc0 ? 400 : 0; },
  speedTest: { target: { object: 'setup', label: 'Setup' } },
  describe, simulate, libraryItems,
  identity: (raw) => raw?.[0] === 0xf0 && raw[1] === 0x7e && raw[3] === 0x06 && raw[4] === 0x02 && raw[5] === 0x41 && raw[6] === 0x43 && raw[7] === 0x01,
  recognise: (raw) => !!parseDt1(raw, MODEL)?.ok, isOwn: isOurs, isRequest: (raw) => isOurs(raw) && raw[5] === 0x11,
  sendQuestion: (msgs) => { const l = msgs.map(writes).filter(Boolean).flatMap((w) => range(w.n, (i) => num3(w.from + i + 1))); return l.length ? `This overwrites setup${l.length > 1 ? `s ${l[0]}-${l.at(-1)} (${l.length})` : ` ${l[0]}`} in the memory of the ${N}.` : null; },
  fullDump: [
    { request: 'Setup that plays', accept: isData, expect: BUILT.setup.parts.length }, { request: 'System', accept: isData, expect: 2 },
    ...range(COUNT, (i) => ({ label: `Setup ${num3(i + 1)}`, entry: 'Setups', group: 'Setups', bytes: ask(user(i), STORED), accept: isData, expect: Math.ceil(STORED / 224), stored: i, seconds: 0.6 })),
  ],
  // the message that writes each setup, so that the dump can be sent back
  afterFullDump({ results, ctx }) {
    for (const r of results) { const m = /^Setup (\d+)$/.exec(r.label ?? r.step?.label ?? ''); if (!m || !r.messages?.length) continue; r.messages = [...r.messages, Uint8Array.from(commit(ctx.deviceId, m[1] - 1))]; if (r.count !== undefined) r.count = r.messages.length; }
  },
  requests: [{ label: 'Setup that plays', bytes: askAll }, { label: 'System', bytes: (ctx) => BUILT.system.parts.map((p) => ask(p.address, p.size)(ctx)) }],
  unitSetup: [
    { name: 'Device ID', value: '17', where: '[EDIT], 0.System, second page', need: 'an answer. The Connect page counts from 0: 17 is 16 there.', required: true },
    { name: '[EDIT] and [MIDI TX]', value: 'lamps off', where: 'buttons on the panel', need: 'storing setups.', when: 'Storing' },
    { name: 'Control Channel', value: '16', where: '[EDIT], 0.System, second page', need: 'selecting setups from here.', more: 'It is 16 when the unit leaves the factory. With OFF the unit ignores the selection.' },
  ],
  coverage: 'Edits the setup that plays: zones, 16 parts, tone wheels with drawbars, all 66 effects, rhythm and arpeggio. Reads and stores all 100 setups and the system settings. Checked with its own operating system in an emulator, not on hardware.',
  objects: [
    {
      key: 'setup', page: 'Setup', icon: '♫', label: 'Setup', autoLoad: true, ...object('setup'), name: nameOf, category: (d) => categoryOf(toneGet(d, PLACE.part + 16 * d[PLACE.local + 12])),
      nameField: { ...NAME, help: 'Up to 12 letters, digits and signs.', send: (d, ctx) => [dt1(MODEL, ctx.deviceId, intToAddr(TEMP), Array.from(d.slice(0, 12)))] }, setName: (d, s) => { NAME.set(d, s); },
      toCommon: (d) => TR.toCommon(d), fromCommon: (c, base) => TR.fromCommon(c, base),
      sections: [{ key: 'zones', label: 'Keyboard' }, { key: 'wheels', label: 'Tone wheels' }, { key: 'fx', label: 'Effects' }, { key: 'play', label: 'Rhythm and arpeggio' }, { key: 'common', label: 'Buttons, pedals and voices' }, ...PART_KEYS.map((label, i) => ({ key: `p${i}`, label })), ...TX.map((s, i) => ({ key: `x${i}`, label: `MIDI zone ${s}` }))],
      layout: [
        ...[...ZONES, 'Keyboard', 'Key touch'].map((group) => ({ group })),
        ...range(10, (i) => ({ group: WHEEL_CARD(i), rows: [{ label: '', keys: range(9, (k) => `w${i}_${2 + k}`) }] })), { group: 'Drawbars on the sliders' },
        ...['Keys', 'Channel and program', 'Level and pan', 'Multi-effect', 'Chorus and delay', 'Reverb', 'Equalizer', 'Rhythm', 'Arpeggio', 'Pedals and knob', 'Tone buttons', 'Voice reserve', 'Tone', 'Part', 'Sound', 'Playing', 'Tuning', 'Temperament', 'MIDI', 'Portamento'].map((group) => ({ group })),
      ],
      groupInfo: {
        'Upper 1': { note: 'Its tone is on the page of the part that it plays.' }, 'Upper 2': { note: 'Heard with the modes Layer and Split / layer.' }, Lower: { note: 'Heard with the modes Split and Split / layer.' },
        Sound: { envelope: false }, 'Tone buttons': { note: 'GM2 tones from 456 on work only when you store the setup and select it.' }, MIDI: { note: 'Parts on one channel share the receive switches.' }, 'Voice reserve': { note: 'Voices kept free for a part. The unit has 128.' },
        ...Object.fromEntries(range(10, (i) => [WHEEL_CARD(i), { note: `The sound of tone 0${80 + i}.` }])),
        ...EQ('Equalizer', [{ type: 'lowshelf', freq: 'c_65', gain: 'c_66' }, { type: 'peak', freq: 'c_67', gain: 'c_68', q: 'c_69' }, { type: 'highshelf', freq: 'c_70', gain: 'c_71' }]),
      },
      sendAll: { label: `Send to ${N}`, memory: false, build: (d, ctx) => write('setup', d, ctx.deviceId) },
      note: 'Edits the setup that plays, heard at once.',
      generator: { exclude: [...ZONES, 'Keyboard', 'Key touch', 'Drawbars on the sliders', 'Rhythm', 'Tone buttons', 'Voice reserve', 'Pedals and knob', 'Temperament', 'MIDI', 'Keys', 'Channel and program', 'Level and pan', 'Portamento', 'Tone'], parts: [{ key: 'parts', label: 'Parts', sections: PART_KEYS.map((_, i) => `p${i}`) }, { key: 'wheels', label: 'Tone wheels', sections: ['wheels'] }, { key: 'fx', label: 'Effects', sections: ['fx'] }, { key: 'play', label: 'Arpeggio', sections: ['play'] }] },
      multi: {
        page: 'MIDI channels', label: 'Parts', count: 16, section: (i) => `p${i}`, partLabel: (i) => PART_KEYS[i],
        columns: [{ label: 'Channel', params: ['Channel'], role: 'channel' }, { label: 'Tone', params: ['Tone button', 'Tone'], role: 'patch' }, { label: 'Level', params: ['Level'] }, { label: 'Pan', params: ['Pan'] }],
        note: 'The zones of the keyboard play the parts 1, 2 and 3 at first, the rhythm plays part 10.',
      },
      slots: {
        label: 'Setups', banks: [[0, 'Setups']], count: COUNT, slotLabel: (_b, i) => num3(i + 1), name: nameOf, recall: (_b, i, ctx) => recall(ctx, i),
        fetch: (api, _b, i) => fetchStored(api, i), fetchName: async (api, _b, i) => nameOf(await fetchStored(api, i)),
        writable: () => true, store: (_b, i, ctx, d) => store(i, d, ctx.deviceId),
        note: () => 'Store takes three seconds. Do not switch the unit off in this time.',
      },
    },
    {
      key: 'system', page: 'System', icon: '⚙', label: 'System', mainlib: false, autoLoad: true, ...object('system'), sections: [{ key: 'system', label: 'System' }, { key: 'piano', label: 'One Touch Piano' }],
      layout: ['Tuning and level', 'MIDI', 'Pedal polarity', 'One Touch Piano', 'One Touch Piano EQ'].map((group) => ({ group })),
      groupInfo: { 'One Touch Piano': { note: 'The sound of the button [ONE TOUCH PIANO].' }, ...EQ('One Touch Piano EQ', [{ type: 'peak', freq: 'o_4', gain: 'o_5', q: 'o_6' }]) },
      note: 'Used at once. After a change the unit shows its own System or piano page: press [EDIT] on the unit to keep the change after power off.',
    },
  ],
  _test: { categoryOf, stretches, MODEL, BUILT, PLACE, GROUPS, TONE_AT, MFX, LAY, WHEELS, TR, safe, defaults, write, store, commit, writes, packSetup, unpackSetup, recall, fromSyx, demo },
};
export default def;
