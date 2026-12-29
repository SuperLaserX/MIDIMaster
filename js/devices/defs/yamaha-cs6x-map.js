// Yamaha CS6x, CS6R and S80: the blocks of their SysEx objects, from "MIDI Data Table" and "Effect Parameter List" of their Data Lists (docs/devices/yamaha-cs6x.md).
// A row: [offset, value layout (yamaha-motif-format.js), least, most, default, label, group, value text, more]; no label: the unit has no use for the byte.
import { EFFECTS as S90, EFFECT_LABELS, EFFECT_TEXTS } from './yamaha-s90-map.js';
import { FX_TYPES } from './yamaha-cs6x-data.js';

const M = 64, range = (n) => Array.from({ length: n }, (_, i) => i), reserved = (from, n, v = 0) => range(n).map((i) => [from + i, 0, v, v, v]);
const offset = (at, label, group) => [at, 0, 0, 127, M, label, group, '64'], amount = (at, def, label, group) => [at, 0, 0, 127, def, label, group];
const name = (text) => [...text.padEnd(10)].map((c, i) => [i, 0, 32, 126, c.charCodeAt(0)]);

// ------------------------------------------------------------------ system
/** Five bands; the outer ones may be shelves. */
const masterEq = [[0, 4, 40, 12, 'Low', 1], [4, 14, 54, 28, 'Low mid'], [8, 14, 54, 34, 'Mid'], [12, 14, 54, 46, 'High mid'], [16, 28, 58, 52, 'High', 1]].flatMap(([at, min, max, def, w, shelf]) => [
  [at, 0, 52, 76, M, `${w} gain`, 'Master EQ', 'gain12'], [at + 1, 0, min, max, def, `${w} frequency`, 'Master EQ', 'bandFreq'], [at + 2, 0, 1, 120, 7, `${w} Q`, 'Master EQ', 'tenth'],
  shelf ? [at + 3, 0, 0, 1, 0, `${w} shape`, 'Master EQ', 'shelf'] : [at + 3, 0, 0, 0, 0]]);
const system = [
  amount(0, 127, 'Volume', 'Master'), [1, 0, 40, 88, M, 'Note shift', 'Master', '64'], [2, 4, 0, 2047, 1024, 'Tune', 'Master', 'tune'], [6, 0, 0, 1, 0, 'Controllers on a new voice', 'Controllers', 'ctrlReset'],
  [7, 0, 53, 75, M, 'Transpose', 'Keyboard', '64', { keys: true }], [8, 0, 61, 67, M, 'Octave', 'Keyboard', 'octave', { keys: true }], [9, 0, 0, 1, 1, 'Local control', 'MIDI', 'on'], [10, 0, 0, 127, 0, 'Receive channel', 'MIDI', 'basic'], [11, 0, 0, 127, 0, 'Transmit channel', 'MIDI', 'receive'],
  [12, 0, 0, 1, 0, 'Sync', 'MIDI', 'sync'], [13, 0, 0, 1, 1, 'Sequencer control', 'MIDI', 'on'], [14, 0, 0, 1, 0, 'Clock to plug-in 1', 'Plug-in boards', 'on'], [15, 0, 0, 1, 0, 'Clock to plug-in 2', 'Plug-in boards', 'on'], [16, 0, 0, 127, 2],
  [17, 0, 0, 3, 0, 'Breath curve', 'Controllers', 'breath'], [18, 0, 0, 4, 0, 'Velocity curve', 'Keyboard', 'velocity', { keys: true }], [19, 0, 1, 127, M, 'Fixed velocity', 'Keyboard', null, { keys: true, fixed: true }], [20, 0, 0, 1, 1, 'GM / XG reset', 'Receive', 'on'],
  [21, 0, 0, 3, 1, 'Bank select', 'Receive', 'bankSelect'], [22, 0, 0, 1, 0, 'Program change', 'Receive', 'on'], [23, 0, 0, 1, 0, 'Control mode', 'MIDI', 'controlMode'], [24, 0, 0, 7, 0, 'Thru port', 'MIDI', 'one'], [25, 0, 0, 1, 0, 'MIDI connection', 'MIDI', 'port'],
  [26, 0, 0, 1, 1, 'Reverb', 'Bypassed by the EF BYPASS key', 'on'], [27, 0, 0, 1, 1, 'Chorus', 'Bypassed by the EF BYPASS key', 'on'], [28, 0, 0, 1, 0, 'Insertion', 'Bypassed by the EF BYPASS key', 'on'], [29, 0, 0, 127, 0],
  [30, 0, 0, 2, 2, 'Parts after a GM / XG reset', 'Receive', 'gmParts'], [31, 0, 0, 3, 1, 'Start with', 'Master', 'power'], ...range(9).map((i) => [32 + i, 0, 0, 127, 0]),
  [41, 0, 0, 95, 14, 'Scene control', 'Control numbers', 'cc', { cs6x: true }], [42, 0, 0, 51, 1, 'Knob A moves', 'Knobs A, B, C', 'moves'], [43, 0, 0, 51, 7, 'Knob B moves', 'Knobs A, B, C', 'moves'], [44, 0, 0, 51, 13, 'Knob C moves', 'Knobs A, B, C', 'moves'],
  [45, 0, 0, 95, 18, 'Knob A number', 'Knobs A, B, C', 'cc'], [46, 0, 0, 95, 19, 'Knob B number', 'Knobs A, B, C', 'cc'], [47, 0, 0, 95, 20, 'Knob C number', 'Knobs A, B, C', 'cc'], [48, 0, 0, 1, 1, 'Foot volume', 'Control numbers', 'footVolume', { keys: true }], [49, 0, 0, 100, 88, 'Footswitch', 'Control numbers', 'footswitch'],
  [50, 0, 0, 95, 90, 'Arpeggio switch', 'Control numbers', 'cc'], [51, 0, 0, 95, 89, 'Arpeggio hold', 'Control numbers', 'cc'], [52, 0, 0, 1, 0, 'Arpeggio to MIDI', 'Voice mode', 'on'], [53, 0, 0, 15, 0, 'Arpeggio channel', 'Voice mode', 'channel'],
  [54, 0, 0, 95, 16, 'Knob 1 number', 'Voice mode', 'cc'], [55, 0, 0, 95, 17, 'Knob 2 number', 'Voice mode', 'cc'], [56, 0, 0, 95, 2, 'Breath number', 'Voice mode', 'cc'], [57, 0, 0, 95, 4, 'Foot controller number', 'Voice mode', 'cc'], [58, 0, 0, 95, 22, 'Ribbon number', 'Voice mode', 'cc', { cs6x: true }], [59, 0, 0, 1, 0, 'Ribbon', 'Voice mode', 'ribbon', { cs6x: true }],
];

// ------------------------------------------------------------------ what voices and performances share
const ARP = 'Arpeggio', arpeggio = (type, tempo, sort = 1, vel = 1) => [
  [0x13, 0, 0, 127, type, 'Type', ARP, 'arpType'], [0x14, 0, 0, 1, 0, 'Switch', ARP, 'on'], [0x15, 0, 0, 2, 1, 'Hold', ARP, 'arpHold'], [0x16, 0, 0, 6, 3, 'Unit multiply', 'Arpeggio play effects', 'arpUnit'],
  [0x17, 0, 0, 127, 0, 'Note limit low', 'Arpeggio limits', 'note'], [0x18, 0, 0, 127, 127, 'Note limit high', 'Arpeggio limits', 'note'], [0x19, 0, 0, 2, sort, 'Key mode', ARP, 'arpKey'], [0x1a, 0, 0, 1, vel, 'Velocity mode', ARP, 'arpVel'],
  [0x1b, 1, 0, 200, 100, 'Velocity rate', 'Arpeggio play effects', 'percent'], [0x1d, 1, 0, 200, 100, 'Gate time rate', 'Arpeggio play effects', 'percent'], [0x1f, 1, 25, 300, tempo, 'Tempo', ARP],
];
const QED = 'Quick edit', SCENE = ['Scene 1', 'Scene 2'], moved = ['Knob 1', 'Knob 2', 'Cutoff', 'Resonance', 'Attack', 'Decay'];
/** What the knobs of the panel keep; used: the offsets this kind of sound uses. */
const quick = (used) => [
  [0x21, 0, 1, 127, M, 'Pan', QED, 'pan'], [0x22, 0, 0, 127, M], ...[[0x23, 'Chorus control'], [0x24, 'Release'], [0x25, 'Sustain'], [0x26, 'Portamento time']].map(([o, l]) => (used.includes(o) ? offset(o, l, QED) : [o, 0, 0, 127, M])),
  used.includes(0x27) ? [0x27, 0, 0, 1, 0, 'Portamento', QED, 'on'] : [0x27, 0, 0, 127, 0], ...['A', 'B', 'C'].map((k, i) => offset(0x28 + i, `Knob ${k}`, QED)),
  ...SCENE.flatMap((s, n) => moved.map((l, i) => offset(0x2b + 6 * n + i, l, s))), amount(0x37, 0, 'Scene control', QED),
];
const sound = (text, arp, used, sort, vel) => [...name(text), ...reserved(10, 2), [12, 0, 0, 22, 0, 'Category', 'Voice', 'category'], ...range(6).map((i) => [13 + i, 0, 0, 127, 0]), ...arpeggio(arp, 138, sort, vel), ...quick(used)];
const performance = [
  ...name('Init Perf'), ...reserved(10, 2), [12, 0, 0, 22, 0, 'Category', 'Performance', 'category'], offset(13, 'Phrase clip pitch', 'Phrase clips'),
  [14, 0, 0, 2, 1, 'Mode', 'Master keyboard', 'keyboardMode'], [15, 0, 0, 127, 60, 'Split point', 'Master keyboard', 'note', { split: true }], [16, 0, 0, 16, 16, 'Layer channel', 'MIDI', 'layerChannel'], [17, 0, 0, 1, 0, 'Arpeggio to MIDI', 'MIDI', 'on'], [18, 0, 0, 16, 0, 'Arpeggio channel', 'MIDI', 'arpChannel'],
  ...arpeggio(0, 120), ...quick([0x23, 0x24, 0x25, 0x26, 0x27]), amount(0x38, 127, 'Volume', QED), amount(0x39, 127, 'Reverb send', QED), amount(0x3a, 127, 'Chorus send', QED),
  [0x3b, 0, 0, 95, 16, 'Knob 1 number', 'Control numbers', 'cc'], [0x3c, 0, 0, 95, 17, 'Knob 2 number', 'Control numbers', 'cc'], [0x3d, 0, 0, 95, 2, 'Breath number', 'Control numbers', 'cc'], [0x3e, 0, 0, 95, 4, 'Foot controller number', 'Control numbers', 'cc'], [0x3f, 0, 0, 95, 22, 'Ribbon number', 'Control numbers', 'cc', { cs6x: true }], [0x40, 0, 0, 1, 0, 'Ribbon', 'Control numbers', 'ribbon', { cs6x: true }],
  [0x41, 0, 0, 127, 0, 'Insertion effects of', 'Effect parts', 'insPart'], [0x42, 0, 96, 127, 96, 'Insertion of plug-in parts', 'Effect parts', 'plgPart2'], [0x43, 0, 0, 127, 127, 'Plug-in effect of', 'Effect parts', 'insPart'],
];

// ------------------------------------------------------------------ effects: a type, its settings, what follows them
const effect = (word, n, type, starts, ...rest) => [[0, 6, 0, 0x3fff, type, `${word} type`, word], ...range(n).map((i) => [2 + 2 * i, 1, 0, 16383, starts[i] ?? 0, `Parameter ${i + 1}`, word, null, { fx: i }]), ...rest.map(([label, min, def, f], i) => [2 + 2 * n + i, 0, min, 127, def, label, word, f])];
const starts = (slot, code) => { const out = []; for (const [i, , , , start] of S90[slot][code][2]) out[i] = start; return out; };
const HALL = starts('rev', '1.0'), CHORUS = starts('cho', '5.0');
const reverb = (level) => effect('Reverb', 10, 0x100, HALL, ['Return', 0, level, 'level96'], ['Pan', 1, M, 'pan']), chorus = (level) => effect('Chorus', 10, 0x500, CHORUS, ['Return', 0, level, 'level96'], ['Pan', 1, M, 'pan'], ['To reverb', 0, 0]);
const insertion1 = effect('Insertion 1', 10, 0, []), insertion2 = effect('Insertion 2', 16, 0, []);
/** Controller sets; elements: with a switch for each element. */
const sets = (n, last, elements) => range(n).flatMap((i) => [
  [5 * i, 0, 0, 9, 0, `Set ${i + 1} controller`, 'Controller sets', 'source'], [5 * i + 1, 1, 0, last, 0, `Set ${i + 1} moves`, 'Controller sets', 'dest', { dest: true }], [5 * i + 3, 0, 0, 127, M, `Set ${i + 1} depth`, 'Controller sets', '64'],
  elements ? [5 * i + 4, 0, 0, 15, 0, `Set ${i + 1}`, 'Controller sets', null, { elements: `Set ${i + 1} reaches` }] : [5 * i + 4, 0, 0, 0, 0]]);

// ------------------------------------------------------------------ performance parts
/** For: 'n' the parts 1-16, 'c' the phrase clips, 'p' the plug-in parts, 'a' the A/D input. */
const PART = [
  ['ncpa', 0, 1, 0, 0x3fff, 0, 'Bank', 'Voice', null, { bank: true }], ['ncpa', 2, 0, 0, 127, 0, 'Program', 'Voice', null, { program: true }], ['ncpa', 3, 0, 0, 127, 0, 'Receive channel', 'Voice', 'receive'], ['np', 4, 0, 0, 1, 1, 'Mode', 'Voice', 'mono'],
  ['ncp', 5, 0, 1, 127, 1, 'Velocity limit low', 'Limits'], ['ncp', 6, 0, 1, 127, 127, 'Velocity limit high', 'Limits'], ['ncp', 7, 0, 0, 127, 0, 'Note limit low', 'Limits', 'note'], ['ncp', 8, 0, 0, 127, 127, 'Note limit high', 'Limits', 'note'],
  ['ncp', 9, 0, 16, 88, M, 'Bend range up', 'Pitch', '64'], ['nc', 10, 0, 16, 88, M, 'Bend range down', 'Pitch', '64'], ['ncp', 11, 0, 0, 127, M, 'Velocity depth', 'Velocity'], ['ncp', 12, 0, 0, 127, M, 'Velocity offset', 'Velocity'],
  ['ncpa', 13, 0, 0, 127, 100, 'Volume', 'Output'], ['ncpa', 14, 0, 1, 127, M, 'Pan', 'Output', 'pan'], ['', 15, 0, 0, 127, M], ['ncp', 16, 3, 0, 255, 128, 'Detune', 'Pitch', 'detune'], ['ncpa', 18, 0, 0, 127, 40, 'Reverb send', 'Output'], ['ncpa', 19, 0, 0, 127, 0, 'Chorus send', 'Output'], ['', 20, 0, 0, 127, 0],
  ['ncp', 21, 0, 40, 88, M, 'Note shift', 'Pitch', '64'], ['ncp', 22, 0, 0, 127, M, 'Cutoff', 'Filter offset', '64'], ['ncp', 23, 0, 0, 127, M, 'Resonance', 'Filter offset', '64'], ['', 24, 0, 0, 127, M],
  ['np', 25, 0, 0, 1, 0, 'Portamento', 'Portamento', 'on'], ['np', 26, 0, 0, 127, M, 'Portamento time', 'Portamento'], ['n', 27, 0, 0, 1, 0, 'Portamento mode', 'Portamento', 'porta'], ['ncpa', 28, 0, 0, 127, 0, 'Output', 'Output', 'partOut'],
  ['ncpa', 29, 0, 0, 127, 124, 'Switches', 'Receive', null, { bits: [[0, 'Layer', 'ncp', 'Voice'], [1, 'Arpeggio', 'ncp', 'Voice'], [2, 'Control change', 'ncpa'], [3, 'Bank select', 'ncpa'], [4, 'Program change', 'ncpa'], [5, 'Aftertouch', 'ncpa'], [6, 'Pitch bend', 'ncpa']] }],
  ['ncpa', 30, 0, 0, 127, 127, 'Switches', 'Receive', null, { bits: [[0, 'Volume and expression', 'ncpa'], [1, 'Pan', 'ncpa'], [3, 'Sustain and sostenuto', 'ncpa'], [5, 'Mod wheel', 'ncpa']] }],
  ['ncpa', 31, 0, 0, 127, 127, 'Switches', 'Receive', null, { bits: [[0, 'Foot controller', 'ncpa'], [1, 'Footswitch', 'ncpa'], [2, 'Ribbon', 'ncpa'], [3, 'Breath', 'ncpa'], [4, 'Knob 1', 'ncpa'], [5, 'Knob 2', 'ncpa']] }],
  ['nc', 32, 0, 0, 127, M, 'Sustain level', 'Amplitude EG offset', '64'], ['ncp', 33, 0, 0, 127, M, 'Attack', 'Amplitude EG offset', '64'], ['', 34, 0, 0, 127, M], ['ncp', 35, 0, 0, 127, M, 'Decay', 'Amplitude EG offset', '64'], ['ncp', 36, 0, 0, 127, M, 'Release', 'Amplitude EG offset', '64'],
];
const part = (kind) => PART.map(([who, off, lay, min, max, def, label, group, f, more]) => (!who.includes(kind) ? [off, lay, min, max, def] : [off, lay, min, max, def, label, group, f, more?.bits ? { bits: more.bits.filter((b) => b[2].includes(kind)).map(([n, l, , g]) => [n, l, g]) } : more]));
const zone = [
  [0, 0, 0, 63, 0, 'Channel', 'Zone', null, { channelBits: true }], [1, 0, 61, 67, M, 'Octave', 'Zone', 'octave'], [2, 0, 53, 75, M, 'Transpose', 'Zone', '64'], [3, 0, 0, 127, 0, 'Note limit low', 'Zone', 'note'], [4, 0, 0, 127, 127, 'Note limit high', 'Zone', 'note'], [5, 0, 0, 127, 1], [6, 0, 0, 127, 127],
  amount(7, 100, 'Volume', 'To MIDI'), [8, 0, 0, 127, M, 'Pan', 'To MIDI', 'pan'], amount(9, 0, 'Bank MSB', 'To MIDI'), amount(10, 0, 'Bank LSB', 'To MIDI'), [11, 0, 0, 127, 0, 'Program', 'To MIDI', 'one'],
  [12, 0, 0, 127, 127, 'Switches', 'Transmit', null, { bits: [[0, 'Foot volume'], [1, 'Pan'], [2, 'Sustain'], [3, 'Bank select'], [4, 'Program change'], [5, 'Aftertouch'], [6, 'Pitch bend']] }],
  [13, 0, 0, 127, 127, 'Switches', 'Transmit', null, { bits: [[0, 'Foot controller'], [1, 'Footswitch'], [2, 'Ribbon'], [3, 'Breath'], [4, 'Mod wheel'], [5, 'Knobs A, B, C'], [6, 'Knobs 1, 2']] }], [14, 0, 0, 95, 7, 'Slider number', 'Transmit', 'cc', { s80: true }], [15, 0, 0, 127, 0],
];

// ------------------------------------------------------------------ voices
const V = 'Voice', two = (at, def, label, group, f) => [at, 1, 0, 255, def, label, group, f], center = (at, label, group) => two(at, 128, label, group, '128');
const points = (at, group) => [...[36, 48, 60, 72].map((n, i) => [at + i, 0, i, 124 + i, n, `Break point ${i + 1}`, group, 'note', { point: i }]), ...range(4).map((i) => center(at + 4 + 2 * i, `Offset ${i + 1}`, group))];
const voiceCommon = [
  amount(0, 100, 'Volume', V), [1, 0, 0, 15, 1, 'Elements', V, null, { elements: 'Elements on' }], [2, 0, 0, 1, 1, 'Same note again', V, 'assign'], [3, 0, 0, 1, 1, 'Mode', V, 'mono'], [4, 0, 0, 31, 0, 'Micro tuning', V, 'tuning90'], [5, 0, 16, 88, 66, 'Bend range up', 'Pitch bend', '64'], [6, 0, 16, 88, 62, 'Bend range down', 'Pitch bend', '64'],
  [7, 0, 0, 1, 0, 'Mode', 'Portamento', 'porta'], [8, 0, 0, 1, 0, 'Portamento', 'Portamento', 'on'], amount(9, 0, 'Time', 'Portamento'), [10, 0, 0, 2, 0, 'Insertion order', 'Effect sends', 'order'], amount(11, 0, 'Reverb send', 'Effect sends'), amount(12, 0, 'Chorus send', 'Effect sends'),
];
const lfo = [
  [0, 0, 0, 5, 0, 'Phase', 'Common LFO', 'phase'], [1, 0, 0, 11, 0, 'Wave', 'Common LFO', 'clfo'], [2, 0, 0, 80, 32, 'Speed', 'Common LFO', 'lfoSpeed'], amount(3, 0, 'Delay', 'Common LFO'), amount(4, 0, 'Fade in', 'Common LFO'), amount(5, 127, 'Hold', 'Common LFO'), amount(6, 0, 'Fade out', 'Common LFO'), [7, 0, 0, 2, 0, 'Key on reset', 'Common LFO', 'reset'],
  ...[0, 1].flatMap((i) => [[8 + 3 * i, 0, 0, 5, 0, `Box ${i + 1} moves`, 'Common LFO amount', 'lfoDest'], amount(9 + 3 * i, 0, `Box ${i + 1} depth`, 'Common LFO amount'), [10 + 3 * i, 0, 0, 15, 0, `Box ${i + 1}`, 'Common LFO amount', null, { elements: `Box ${i + 1} reaches` }]]),
];
const oscillator = [
  [0, 1, 0, 1, 1, 'Wave', 'Oscillator', null, { wave: true }], [2, 0, 1, 127, M, 'Pan', 'Oscillator pan', 'pan'], amount(3, 0, 'Random pan', 'Oscillator pan'), [4, 0, 0, 127, M, 'Alternate pan', 'Oscillator pan', 'altPan'], offset(5, 'Scaling pan', 'Oscillator pan'),
  [6, 0, 0, 127, 0, 'Note limit low', 'Oscillator', 'note'], [7, 0, 0, 127, 127, 'Note limit high', 'Oscillator', 'note'], [8, 0, 1, 127, 1, 'Velocity limit low', 'Oscillator'], [9, 0, 1, 127, 127, 'Velocity limit high', 'Oscillator'], amount(10, 0, 'Key on delay', 'Oscillator'), [11, 0, 0, 1, 0], [12, 0, 0, 2, 0, 'Insertion effect', 'Oscillator', 'insertion12'],
];
const AEG = 'Amplitude EG', amplitude = [
  amount(0, 100, 'Level', 'Amplitude'), offset(1, 'Velocity sensitivity', 'Amplitude'), ...reserved(2, 1), amount(3, 0, 'Attack time', AEG), amount(4, 0, 'Decay 1 time', AEG), amount(5, 0, 'Decay 2 time', AEG), amount(6, 64, 'Release time', AEG), amount(7, 0, 'Initial level', AEG), ...reserved(8, 1), amount(9, 127, 'Decay 1 level', AEG), amount(10, 127, 'Sustain level', AEG), ...reserved(11, 1),
  [12, 0, 0, 1, 1, 'Time velocity segment', `${AEG} sensitivity`, 'segment2'], offset(13, 'Time velocity', `${AEG} sensitivity`), [14, 0, 0, 127, M, 'Key follow', 'Amplitude', 'follow'], ...points(15, 'Level scaling'), offset(27, 'Time key follow', `${AEG} sensitivity`), [28, 0, 0, 127, 60, 'Key follow center', `${AEG} sensitivity`, 'note'],
];
const PEG = 'Pitch EG', times = (at, group) => ['Hold time', 'Attack time', 'Decay 1 time', 'Decay 2 time', 'Release time'].map((l, i) => amount(at + i, 0, l, group)), levels = (at, group) => ['Hold level', 'Attack level', 'Decay 1 level', 'Sustain level', 'Release level'].map((l, i) => center(at + 2 * i, l, group));
const pitch = [
  [0, 0, 16, 112, M, 'Coarse', 'Pitch', '64'], offset(1, 'Fine', 'Pitch'), ...reserved(2, 1), amount(3, 0, 'Random', 'Pitch'), ...times(4, PEG), ...levels(9, PEG), offset(19, 'Depth', PEG), [20, 0, 0, 1, 1, 'Time velocity segment', `${PEG} sensitivity`, 'segment2'], offset(21, 'Time velocity', `${PEG} sensitivity`), offset(22, 'Level velocity', `${PEG} sensitivity`),
  [23, 0, 0, 127, 96, 'Key follow', 'Pitch', 'pitchFollow'], [24, 0, 0, 127, 60, 'Key follow center', 'Pitch', 'note'], offset(25, 'Time key follow', `${PEG} sensitivity`), [26, 0, 0, 127, 60, 'EG key follow center', `${PEG} sensitivity`, 'note'],
];
const FEG = 'Filter EG', filter = [
  [0, 0, 0, 12, 2, 'Type', 'Filter', 'filter6x'], two(1, 255, 'Cutoff', 'Filter'), offset(3, 'Cutoff velocity', 'Filter'), [4, 0, 0, 31, 4, 'Resonance', 'Filter', null, { reso: true }], offset(5, 'Resonance velocity', 'Filter'), [6, 1, 0, 255, 0, 'HPF cutoff', 'Filter', null, { hpf: true }], [8, 0, M, M, M], [9, 1, 0, 0, 0], two(11, 255, 'Gain', 'Filter'),
  ...times(13, FEG), ...levels(18, FEG), offset(28, 'Depth', FEG), [29, 0, 0, 1, 0, 'Time velocity segment', `${FEG} sensitivity`, 'segment2'], offset(30, 'Time velocity', `${FEG} sensitivity`), offset(31, 'Level velocity', `${FEG} sensitivity`), [32, 0, 0, 127, M, 'Cutoff key follow', 'Filter', 'follow'], ...points(33, 'Cutoff scaling'),
  [45, 0, 0, 127, M, 'HPF key follow', 'Filter', 'follow', { hpf: true }], offset(46, 'Time key follow', `${FEG} sensitivity`), [47, 0, 0, 127, 60, 'Key follow center', `${FEG} sensitivity`, 'note'],
];
const equalizer = [
  [0, 0, 0, 5, 0, 'Type', 'Equalizer', 'eqType'], [1, 0, 0, 31, 0, 'Q', 'Equalizer', null, { eq: 1 }], [2, 1, 46, 251, 83, 'Low frequency', 'Equalizer', 'freq', { eq: 2 }], [4, 0, 32, 96, M, 'Low gain', 'Equalizer', '64dB', { eq: 4 }], [5, 1, 131, 241, 241, 'High frequency', 'Equalizer', 'freq', { eq: 5 }], [7, 0, 32, 96, M, 'High gain', 'Equalizer', '64dB', { eq: 7 }],
];
const elementLfo = [[0, 0, 0, 2, 0, 'Wave', 'LFO', 'elfo'], [1, 0, 0, 1, 0, 'Key on sync', 'LFO', 'on'], [2, 0, 0, 63, 32, 'Speed', 'LFO'], amount(3, 0, 'To amplitude', 'LFO'), amount(4, 0, 'To pitch', 'LFO'), amount(5, 0, 'To filter', 'LFO')];

// ------------------------------------------------------------------ drum voices; vce: the settings a key that plays a voice has
const vce = { voice: true };
const key = [
  [0, 0, 0, 1, 0, 'Key', 'Key', 'on', vce], [1, 0, 0, 3, 0, 'Sound', 'Key', 'keySound6x', vce], [2, 0, 0, 0, 0], [3, 0, 0, 1, 1, 'Note off', 'Key', 'on'], [4, 0, 0, 1, 1, 'Same note again', 'Key', 'assign', vce], [5, 0, 0, 127, 0, 'Alternate group', 'Key', 'off0', vce], [6, 1, 0, 1, 0, 'Wave', 'Key', null, { wave: true }],
  [8, 1, 0, 0x3fff, 0, 'Bank', 'Key', null, { bank: true, voice: true }], [10, 0, 0, 127, 0, 'Program', 'Key', null, { program: true, voice: true }], [11, 0, 1, 127, M, 'Pan', 'Output', 'pan', vce], amount(12, 0, 'Random pan', 'Output'), [13, 0, 0, 127, M, 'Alternate pan', 'Output', 'altPan'],
  [14, 0, 0, 127, 40, 'Reverb send', 'Output', null, vce], [15, 0, 0, 127, 0, 'Chorus send', 'Output', null, vce], [16, 0, 0, 2, 0, 'Insertion effect', 'Output', 'insertion12', vce], [17, 0, 0, 69, 0, 'Output', 'Output', 'keyOut', vce],
];
const keyAmplitude = [[0, 0, 0, 127, 100, 'Level', 'Amplitude', null, vce], offset(1, 'Velocity sensitivity', 'Amplitude'), ...reserved(2, 1), amount(3, 0, 'Attack time', AEG), amount(4, 0, 'Decay 1 time', AEG), [5, 0, 0, 127, 126, 'Decay 2 time', AEG, 'hold127'], ...reserved(6, 3), amount(9, 127, 'Decay 1 level', AEG), ...reserved(10, 2)];
const keyPitch = [[0, 0, 16, 112, M, 'Coarse', 'Pitch', '64', vce], [1, 0, 0, 127, M, 'Fine', 'Pitch', '64', vce], offset(2, 'Velocity sensitivity', 'Pitch')];
const keyFilter = [...reserved(0, 1), two(1, 255, 'LPF cutoff', 'Filter'), offset(3, 'Cutoff velocity', 'Filter'), [4, 0, 0, 31, 4, 'Resonance', 'Filter'], [5, 0, M, M, M], two(6, 0, 'HPF cutoff', 'Filter')];

// ------------------------------------------------------------------ voices on a plug-in board
const plugin = [
  [0, 0, 0, 127, 0, 'Bank MSB', 'Board voice'], [1, 0, 0, 127, 0, 'Bank LSB', 'Board voice'], [2, 0, 0, 127, 0, 'Program', 'Board voice', 'one'], [3, 0, 40, 88, M, 'Note shift', 'Board voice', '64'], amount(4, M, 'Velocity depth', 'Board voice'), amount(5, M, 'Velocity offset', 'Board voice'),
  offset(6, 'LFO speed', 'LFO'), offset(7, 'LFO to pitch', 'LFO'), offset(8, 'LFO delay', 'LFO'), offset(9, 'Filter', 'Mod wheel'), [10, 0, M, M, M], amount(11, 10, 'LFO to pitch', 'Mod wheel'), amount(12, 0, 'LFO to filter', 'Mod wheel'), amount(13, 0, 'LFO to amplitude', 'Mod wheel'),
  [14, 0, 40, 88, M, 'Pitch', 'Aftertouch', '64'], offset(15, 'Filter', 'Aftertouch'), [16, 0, M, M, M], amount(17, 0, 'LFO to pitch', 'Aftertouch'), amount(18, 0, 'LFO to filter', 'Aftertouch'), amount(19, 0, 'LFO to amplitude', 'Aftertouch'),
  [20, 0, 0, 95, 16, 'Control number', 'Assigned controller', 'cc'], offset(21, 'Filter', 'Assigned controller'), [22, 0, M, M, M], amount(23, 0, 'LFO to pitch', 'Assigned controller'), amount(24, 0, 'LFO to filter', 'Assigned controller'), amount(25, 0, 'LFO to amplitude', 'Assigned controller'),
  offset(26, 'Initial level', PEG), offset(27, 'Attack time', PEG), offset(28, 'Release level', PEG), offset(29, 'Release time', PEG), offset(30, 'Low gain', 'Equalizer'), offset(31, 'High gain', 'Equalizer'), [32, 0, 4, 40, 12, 'Low frequency', 'Equalizer', 'bandFreq'], [33, 0, 28, 58, 54, 'High frequency', 'Equalizer', 'bandFreq'], offset(34, 'HPF cutoff', 'Equalizer'),
];
const pluginCommon = [
  amount(0, 100, 'Volume', V), [1, 0, 0, 127, 1], [2, 0, 0, 1, 1, 'Same note again', V, 'assign'], [3, 0, 0, 1, 1, 'Mode', V, 'mono'], [4, 0, 0, 127, 0], [5, 0, 40, 88, 66, 'Bend range', 'Pitch bend', '64'], [6, 0, 0, 127, 62], [7, 0, 0, 127, 0], [8, 0, 0, 1, 0, 'Portamento', 'Portamento', 'on'], amount(9, M, 'Time', 'Portamento'), [10, 0, 0, 127, 0], amount(11, 0, 'Reverb send', 'Effect sends'), amount(12, 0, 'Chorus send', 'Effect sends'),
];
/** Settings of the board itself: bytes only its own manual explains. */
const native = (labels) => [...range(64).map((i) => [i, 0, 0, 127, 0, ...labels(i)]), ...['type MSB', 'type LSB', 'version'].map((l, i) => [64 + i, 0, 0, 127, 0, `Board ${l}`, 'Board']), [67, 0, 0, 127, 0]];
const drumCommon = [amount(0, 127, 'Volume', V), [1, 0, 0, 127, 0], [2, 0, 16, 88, 66, 'Bend range up', 'Pitch bend', '64'], [3, 0, 16, 88, 62, 'Bend range down', 'Pitch bend', '64'], [4, 0, 0, 2, 0, 'Insertion order', 'Effect sends', 'order'], amount(5, 40, 'Reverb send', 'Effect sends'), amount(6, 0, 'Chorus send', 'Effect sends')];

/** Every block: the address of its first byte and its rows. */
const ROWS = {
  '000000': system, '002000': masterEq,
  300000: performance, 300100: reverb(127), 300200: chorus(127), 300300: insertion1, 300400: insertion2, 300500: sets(2, 29), 301000: masterEq, 302000: native((i) => (i < 16 ? [`System byte ${i + 1}`, 'Board system bytes'] : [`Byte ${i - 15}`, 'Board bytes'])), 310000: part('n'), 314000: part('a'), 315000: part('c'), 316000: part('p'), 320000: zone,
  407000: sound('Init Voice', 0, [0x23, 0x24, 0x25]), 400000: voiceCommon, 400100: reverb(64), 400200: chorus(64), 400300: insertion1, 400400: insertion2, 400500: sets(6, 61, true), 400600: lfo, 410000: oscillator, 410020: amplitude, 420000: pitch, 430000: filter, 440000: equalizer, 440040: elementLfo,
  467000: sound('Init Voice', 0x57, [0x23]), 460000: drumCommon, 460100: reverb(64), 460200: chorus(64), 460300: insertion1, 460400: insertion2, 460500: sets(6, 29), 470000: key, 470020: keyAmplitude, 480000: keyPitch, 490000: keyFilter, '4a0000': equalizer,
  '4c7000': sound('Init Voice', 0, [0x23, 0x24], 0, 0), '4c0000': pluginCommon, '4c0100': reverb(64), '4c0200': chorus(64), '4c0300': effect('Insertion', 10, 0, []), '4c0500': sets(2, 13), '4c1000': plugin, '4c2000': native((i) => [`Byte ${i + 1}`, 'Board bytes']),
};
const SIZES = [1, 2, 4, 2, 4, 0, 2];
/** The blocks as motifFormat takes them, [how many, bytes, rows], and the labels apart. waves: the highest wave. */
export function cs6xMap(waves) {
  const blocks = {}, labels = {};
  for (const [base, rows] of Object.entries(ROWS)) {
    const last = rows.at(-1);
    blocks[base] = [1, last[0] + SIZES[last[1]], rows.map(([off, lay, min, max, def, , , f, more]) => [off, lay, min, more?.wave ? waves : max, def, ...(f ? [f] : [])])];
    labels[base] = Object.fromEntries(rows.filter((r) => r[5]).map((r) => [r[0].toString(16), [r[5], r[6], r[8] ?? {}]]));
  }
  return { blocks, labels };
}

// ------------------------------------------------------------------ effects
// Types, places and ranges are those of the S90, compared setting by setting with the lists of the CS6x and the S80. Only the control delays of the
// chorus differ: their four equalizer settings lie where the S90 has a delay offset and a control type before them.
const pick = (slot) => Object.fromEntries(FX_TYPES[slot].split(' ').map((code) => [code, S90[slot][code]]));
const EFFECTS = Object.fromEntries(['rev', 'cho', 'insa', 'insb'].map((s) => [s, pick(s)]));
for (const code of ['2.64', '2.72']) { const [cls, label, rows, rest] = EFFECTS.cho[code]; EFFECTS.cho[code] = [cls, label, [...rows.filter((r) => r[0] < 4), ...rows.filter((r) => r[0] > 5).map(([i, ...r]) => [i - 2, ...r])], ...(rest ? [rest] : [])]; }
export const FX = { EFFECTS, EFFECT_LABELS, EFFECT_TEXTS };
