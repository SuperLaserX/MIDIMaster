// Yamaha DTX900: what the bytes of its blocks (yamaha-dtx900-map.js) are called and how the unit shows their values (docs/devices/yamaha-dtx900.md).
// A setting that no page of the unit shows stands in the group HIDDEN.
import { choice } from './yamaha-motif-show.js';
import { SONGS, REJECT_TIMES } from './yamaha-dtx900-map.js';

export const HIDDEN = 'Not on the display';
export const upTo = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i));
export const n2 = (v) => String(v).padStart(2, '0');
export const n3 = (v) => String(v).padStart(3, '0');
/** What sends a kit its notes, in the order of the unit: the zones of the pads. */
export const SOURCES = ['snareHead', 'snareOpenRim', 'snareClosedRim', 'snareHead (snares off)', 'snareOpenRim (snares off)', 'snareClosedRim (snares off)',
  ...[1, 2, 3, 4].flatMap((n) => ['Head', 'Rim1', 'Rim2'].map((z) => `tom${n}${z}`)), ...['ride', 'crash1', 'crash2'].flatMap((n) => ['Bow', 'Edge', 'Cup'].map((z) => n + z)),
  'hihatBow (open)', 'hihatEdge (open)', 'hihatBow (close)', 'hihatEdge (close)', 'hihatFootClose', 'hihatFootSplash', 'kick', 'pad11', ...[12, 13, 14, 15].flatMap((n) => ['Head', 'Rim1', 'Rim2'].map((z) => `pad${n}${z}`))];
export const INPUTS = ['snare', 'tom1', 'tom2', 'tom3', 'tom4', 'ride', 'crash1', 'crash2', 'hihat', 'kick', 'pad11', 'pad12', 'pad13', 'pad14', 'pad15'];
export const inputOf = (s) => INPUTS.findIndex((x) => SOURCES[s].startsWith(x));
export const SET_KINDS = ['kick', 'snare', 'tom', 'cymbal', 'hihat', 'perc', 'efct'];

const list = (rows) => ({ options: (min, max) => rows.filter(([v]) => v >= min && v <= max) });
const OUTS = [[8, 'ind1&2'], [9, 'ind3&4'], [10, 'ind5&6']], ONE = [[63, 'phones'], ...upTo(6, (i) => [64 + i, `ind${i + 1}`])];
const INS = ['NO ASGN', ...INPUTS.map((x) => x.toUpperCase()), 'ALL'];
const EXT = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz'].map((c) => `EXT-${c}`);
export const KIT_BANKS = ['PRE', 'USR', ...EXT], SONG_BANKS = ['PRE', 'USR', 'EXT'];
const SETUPS = [...upTo(7, (i) => `PRE:${n2(i + 5)}`), ...upTo(5, (i) => `USR:${n2(i + 1)}`), 'PRE:03', 'PRE:04', 'PRE:01', 'PRE:02'], SETUP_NAMES = ['SP Wide', 'SP Normal', 'SP Narrow', 'STD Wide', 'STD Normal', 'STD Narrow', 'DT 10/20', , , , , , 'XP Wide', 'XP Normal', '920K Wide', '920K Normal'];
const setups = SETUPS.map((t, i) => [i, SETUP_NAMES[i] ? `${t} ${SETUP_NAMES[i]}` : t]).sort((a, b) => (a[1] < b[1] ? -1 : 1));
/** Songs of a user or outside bank. */
export const USER_SONGS = 50;
export const songList = (bank) => upTo(bank ? USER_SONGS : SONGS.length, (i) => [i, bank ? n2(i + 1) : `${n2(i + 1)} ${SONGS[i]}`]);
const number = (t) => { const n = parseFloat(String(t).replace(/\s/g, '')); return Number.isFinite(n) ? n : null; };
const seconds = (t) => (/ms/i.test(t) ? number(t) / 1000 : number(t));
const MASK = (v) => (v === 0 ? 'off' : v === 501 ? '20 s' : v === 502 ? '30 s' : v < 50 ? `${v * 20} ms` : `${(v / 50).toFixed(2)} s`);
export const beats = upTo(48, (v) => [v, `${v % 16 + 1}/${[4, 8, 16][v >> 4]}`]);
const plus = (from, show = String) => ({ show: (v) => show(v + from), parse: (t) => { const n = number(t); return n === null ? null : Math.round(n - from); } });

export const FORMATS = {
  icon: choice(['Acoustic', 'Rock', 'Electric', 'Percuss', 'RhythmBox', 'Effect', 'R&B/H-Hop', 'PadSong', 'off']), plus1: plus(1), zero: { show: (v) => (v ? String(v) : 'off'), parse: (t) => (/off/i.test(t) ? 0 : number(t)) },
  tempoOff: { show: (v) => (v ? String(v) : 'off'), parse: (t) => (/off/i.test(t) ? 0 : number(t)) }, buzz: choice(['off', '1', '2', '3', '4', '5']),
  setup: list(setups), setupOff: { options: () => [[0, 'off'], ...setups.map(([v, t]) => [v + 1, t])] },
  pedal: choice(['HiHat', 'MIDI']), ch: choice(upTo(16, (i) => String(i + 1))), transmit: choice(['off', 'all', 'PC']),
  semis: { show: (v) => `${v > 2400 ? '+' : ''}${((v - 2400) / 100).toFixed(2)}`, parse: (t) => { const n = number(t); return n === null ? null : 2400 + Math.round(n * 100); } },
  keyOut: list([[0, 'L&R+ph'], [8, 'ind1&2'], [9, 'ind3&4'], [10, 'ind5&6'], [62, 'dryL&R'], ...ONE]), out: list([[1, 'L&R+ph'], ...OUTS, [62, 'L&R'], ...ONE]),
  slider: choice(['kick', 'snare', 'tom', 'cymbal', 'hihat', 'misc']), alt: list([[0, 'off'], [1, 'HHOpen'], [2, 'HHClose'], ...upTo(124, (i) => [i + 3, String(i + 1)])]),
  trigLink: choice(['off', 'rim1', 'rim2', 'rim1&2']), variable: { show: (v) => (v ? String(v) : 'variable'), parse: (t) => (/^\s*v/i.test(t) ? 0 : number(t)) }, songBank: choice(SONG_BANKS), kitBank: choice(KIT_BANKS), songMode: choice(['play', 'chase', 'cutoff']),
  mask: { show: MASK, parse: (t) => { const s = /off/i.test(t) ? 0 : seconds(t); return s === null ? null : s >= 25 ? 502 : s >= 15 ? 501 : Math.min(500, Math.round(s * 50)); } }, setKind: choice(SET_KINDS), padControl: choice(['off', 'snares', 'tuning', 'tempo', 'filter', 'voice']),
  curve: choice(['loud2', 'loud1', 'normal', 'hard1', 'hard2']), percent: { show: (v) => `${v}%`, parse: number }, reject: { options: () => REJECT_TIMES.map((t, i) => [i, `${t} ms`]) }, noise: choice(['5', '6', '7', '8', '9', '10', '4', '1', '2', '3']),
  from: list([...INPUTS.map((t, i) => [i, t]), [15, 'tom1&2'], [16, 'tom1&3'], [19, 'tom2&3'], [20, 'tom2&4'], [22, 'tom3&4'], [29, 'tom2&3&4'], [32, 'tom all'], [33, 'cym all']]),
  step: choice(['KIT', 'SONG', 'CLICK', 'JUMP', 'END']), beat: list(beats), clickVoice: choice(['Metronome', 'Claves', 'Cowbell', 'Shaker', 'Stick', 'CrossStick', 'Pulse', 'Human', 'UserVoice']), clickMode: choice(['manual', 'play', 'rec', 'play&rec']),
  groove: choice(['whole note', 'quarter note', '8th note', '16th note', '8th triplet']), inputs: choice(INS), measures: choice(upTo(9, (i) => String(i + 1))), autoOff: { show: String }, indiv: choice(['off', '6paraOut', '8paraOut']), led: choice(['kitNo.', 'tempo', 'mode']), link: choice(['off', 'kit/song']),
  sync: choice(['internal', 'MIDI']), seq: choice(['off', 'in', 'out', 'in/out']), usb: choice(['MIDI', 'USB']), thru: choice(['1', '2']), device: list([...upTo(16, (i) => [i, String(i + 1)]), [16, 'all'], [17, 'off']]), insertions: list([[1, 'InsAtoB'], [2, 'InsBtoA']]), stereo: choice(['L mono', 'R mono', 'L+Rmono', 'stereo']),
  pad: choice(['off', 'inc kitNo.', 'dec kitNo.', 'inc chain', 'dec chain', 'inc tempo', 'dec tempo', 'tap tempo', 'clk on/off']), kitNo50: list(upTo(50, (i) => [i, n2(i + 1)])), kitNo: list(upTo(99, (i) => [i, n2(i + 1)])), chainNo: list(upTo(64, (i) => [i, n2(i + 1)])),
};

const fx = (more) => Object.fromEntries([['0', ['Type', '']], ...upTo(16, (i) => [(4 + 2 * i).toString(16), ['Setting', '', { fx: i }]]), ...more]);
const eq = (at, name, type) => ({ [at]: [`${name} gain`, 'Master EQ', { f: '64dB' }], [at + 1]: [`${name} frequency`, 'Master EQ', { f: 'bandFreq' }], [at + 2]: [`${name} Q`, 'Master EQ', { f: 'tenth' }], ...(type ? { [at + 3]: [`${name} shape`, 'Master EQ', { f: 'shelf' }] } : {}) });
const hexed = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [Number(k).toString(16), v]));
const S = 'Settings', F64 = { f: '64' }, PAN = { f: 'pan' }, ON = { f: 'on' };
/** Block -> offset (hexadecimal) -> [label, group, { f: value texts }]. */
export const LABELS = {
  140000: { 10: ['Icon', 'Kit', { f: 'icon' }], 14: ['Volume', 'Kit'], 15: ['RevSend', 'Kit'], 16: ['ChoSend', 'Kit'], 18: ['Tempo', 'Kit', { f: 'tempoOff' }], '1a': ['SnaresOn/Off', 'Snares', ON], '1b': ['SnaresAdjust', 'Snares', { f: 'plus1' }], '1c': ['SnareBuzz', 'Snares', { f: 'buzz' }], '1d': ['TrigSetupLink', 'Kit', { f: 'setupOff' }] },
  141000: { 0: ['Function', 'Hi-hat pedal', { f: 'pedal' }], 2: ['MIDI Ch', 'Hi-hat pedal', { f: 'ch' }], 3: ['MIDI Type', 'Hi-hat pedal', { control: true }] },
  142000: fx([['24', ['Return', '']], ['25', ['Pan', '', PAN]]]),
  143000: fx([['24', ['Return', '']], ['25', ['Pan', '', PAN]], ['26', ['To reverb', '']], ['27', ['Value 27', HIDDEN]]]),
  144000: fx([['24', ['Return', '']], ['25', ['Pan', '', PAN]], ['26', ['To chorus', '']], ['27', ['To reverb', '']]]),
  150000: { 0: ['Transmit', S, { f: 'transmit' }], 1: ['TG SW', S, ON], 2: ['MIDI SW', S, ON], 3: ['Voice bank', S, { bank: 'channel' }], 5: ['Voice', S, { voice: true }], 6: ['Volume', S], 7: ['Pan', S, PAN], a: ['RevSend', S], b: ['ChoSend', S], 8: ['CC number', S, { f: 'cc' }], 9: ['CC value', S] },
  100000: {
    0: ['Voice bank', 'Voice', { bank: 'key' }], 2: ['Voice', 'Voice', { voice: true }], 3: ['Volume', 'Voice'], 4: ['Pan', 'Voice', PAN], a: ['Tuning', 'Voice', { f: 'semis' }], 14: ['Mono/Poly', 'Voice', { f: 'mono' }], 15: ['AltGroup', 'Voice', { f: 'alt' }], 17: ['RcvKeyOff', 'Voice', ON], 16: ['Value 16', HIDDEN, ON],
    8: ['DryLevel', 'Output'], 5: ['RevSend', 'Output'], 6: ['ChoSend', 'Output'], 7: ['VarSend', 'Output'], 12: ['OutputSel', 'Output', { f: 'keyOut' }], 13: ['SliderSel', 'Output', { f: 'slider' }],
    e: ['Attack', 'EG', F64], f: ['Decay', 'EG', F64], 10: ['Release', 'EG', F64], c: ['Cutoff', 'Filter', F64], d: ['Q', 'Filter', F64], 24: ['VelSensDpt', 'Velocity', F64], 25: ['VelSensOfs', 'Velocity'],
    18: ['Low frequency', 'EQ', { f: 'freq' }], '1a': ['Low gain', 'EQ', F64], '1c': ['Mid frequency', 'EQ', { f: 'freq' }], '1e': ['Mid gain', 'EQ', F64], '1f': ['Mid Q', 'EQ'], 20: ['High frequency', 'EQ', { f: 'freq' }], 22: ['High gain', 'EQ', F64],
  },
  110000: { 0: ['PadSong', S, { f: 'on', padSong: true }], 1: ['Song bank', S, { f: 'songBank' }], 2: ['Song', S, { song: 1 }], 3: ['Repeat', S, ON], 4: ['Mode', S, { f: 'songMode' }], 5: ['TrigLink', S, { f: 'trigLink' }], 6: ['TrigVelocity', S, { f: 'variable' }], 8: ['MaskTime', S, { f: 'mask' }], a: ['TrigAltGroup', S, { f: 'zero' }], b: ['TrigMono/Poly', S, { f: 'mono' }], c: ['HoldMode', S, ON] },
  130000: { 0: ['VoiceSet category', S, { f: 'setKind' }], 1: ['VoiceSet', S, { set: true }], 2: ['PadControllerType', S, { f: 'padControl' }] },
  210000: {
    0: ['PadType', S, { padType: true }], 1: ['Gain', S], 2: ['Curve', S, { f: 'curve' }], 3: ['Lowest level', S, { f: 'percent' }], 4: ['Highest level', S, { f: 'percent' }], 5: ['Lowest velocity', S], 6: ['Highest velocity', S], 14: ['NoiseFilter', S, { f: 'noise' }],
    9: ['RejectTime', S, { f: 'reject' }], a: ['RejectLevel, from all', S, { f: 'percent' }], b: ['RejectLevel, from one', S, { f: 'percent' }], c: ['From', S, { f: 'from' }],
    ...Object.fromEntries([7, 8, 0xd, 0xe, 0xf, 0x10, 0x11, 0x12, 0x13, 0x15, 0x16, 0x17].map((n) => [n.toString(16), [`Value ${n.toString(16).toUpperCase()}`, HIDDEN]])),
  },
  310000: { 1: ['Type', S, { f: 'step' }], 2: ['Kit bank', S, { f: 'kitBank' }], 3: ['Kit', S, { f: 'kitNo' }], 4: ['Song bank', S, { f: 'songBank' }], 5: ['Song', S, { song: 4 }], 6: ['Tempo', S], 8: ['Beat', S, { f: 'beat' }], 9: ['Chain', S, { f: 'chainNo' }], 0: ['Value 0', S, ON] },
  400000: {
    0: ['Click voice', 'Click', { f: 'clickVoice' }], 1: ['Mode', 'Click', { f: 'clickMode' }], 2: ['OutputSel', 'Click', { f: 'out' }], 3: ['MIDI Out', 'Click', ON], '2a': ['Measure/Break', 'Measure and break', ON], '2b': ['Measure', 'Measure and break', { f: 'measures' }], '2c': ['Break', 'Measure and break', { f: 'measures' }],
    14: ['Note', 'Groove check', { f: 'groove' }], 15: ['Swing', 'Groove check', F64], ...Object.fromEntries(upTo(5, (i) => [(0x16 + i).toString(16), [`Pad ${i + 1}`, 'Groove check', { f: 'inputs' }]])),
    ...Object.fromEntries(upTo(5, (i) => [[(0x1b + i).toString(16), [`Pad ${i + 1}`, 'Rhythm gate', { f: 'inputs' }]], [(0x20 + i).toString(16), [`Pad ${i + 1}, early`, 'Rhythm gate', F64]], [(0x25 + i).toString(16), [`Pad ${i + 1}, late`, 'Rhythm gate', F64]]]).flat()),
    ...Object.fromEntries(upTo(16, (i) => [(4 + i).toString(16), [`Value ${(4 + i).toString(16).toUpperCase()}`, HIDDEN, ON]])),
    ...Object.fromEntries(['Accent', 'Quarter', '8th', '16th', 'Triplet'].flatMap((t, i) => { const a = 0x2e + 6 * i; return [[a, ['Voice bank', t, { bank: 'key' }]], [a + 2, ['Voice', t, { voice: true }]], [a + 3, ['Volume', t]], [a + 4, ['Tune', t, { f: 'semis' }]]]; }).map(([a, l]) => [a.toString(16), l])),
  },
  '000000': {
    0: ['Volume', 'General'], 2: ['Tune', 'General', { f: 'tune' }], 6: ['PanDepth', 'General'], 9: ['RecCount', 'Song', ON], a: ['PlayCount', 'Song', ON], 14: ['TempoLink', 'General', { f: 'link' }], 13: ['LED Display', 'General', { f: 'led' }], 10: ['AutoPowerOff', 'General', { power: true }],
    b: ['Kit bank', 'At power on', { f: 'kitBank' }], c: ['Kit', 'At power on', { f: 'kitNo50' }], d: ['Song bank', 'At power on', { f: 'songBank' }], e: ['Song', 'At power on', { song: 0xd }], f: ['Trigger setup', 'At power on', { f: 'setup' }], 12: ['AutoLoad', 'At power on', ON],
    7: ['L&RGain', 'Outputs', { f: 'gain' }], 8: ['IndivOutGain', 'Outputs', { f: 'gain' }], 11: ['IndivOutAssign', 'Outputs', { f: 'indiv' }], 16: ['FootClosePosi', 'Hi-hat', { about: 32 }], 17: ['FootSplashSens', 'Hi-hat', { f: 'zero' }], 18: ['SendHH', 'Hi-hat', ON], 19: ['TrigBypass', 'General', ON],
    '1a': ['Volume', 'AUX IN'], '1b': ['Pan', 'AUX IN', PAN], '1e': ['Mono/Stereo', 'AUX IN', { f: 'stereo' }], '1f': ['OutputSel', 'AUX IN', { f: 'out' }], 20: ['Mic/Line', 'AUX IN', { f: 'input' }], '2d': ['InsConnect', 'AUX IN', { f: 'insertions' }],
    21: ['LocalCtrl', 'MIDI', ON], 22: ['Receive10ch', 'MIDI', ON], 24: ['ReceivePC', 'MIDI', ON], 25: ['ReceivePC10ch', 'MIDI', ON], 26: ['MIDI Sync', 'MIDI', { f: 'sync' }], 27: ['ClockOut', 'MIDI', ON], 28: ['SeqCtrl', 'MIDI', { f: 'seq' }], 29: ['MIDI IN/OUT', 'MIDI', { f: 'usb' }], '2a': ['ThruPort', 'MIDI', { f: 'thru' }], '2b': ['Merge', 'MIDI', ON], '2c': ['DeviceNo.', 'MIDI', { f: 'device' }], 15: ['Value 15', HIDDEN, ON],
  },
  '002000': hexed({ ...eq(0, 'Low', true), ...eq(4, 'Low mid'), ...eq(8, 'Mid'), ...eq(12, 'High mid'), ...eq(16, 'High', true) }),
  '002100': fx([['24', ['Switch', '', ON]], ['25', ['Value 25', HIDDEN]]]),
  '001000': fx([]), '001100': fx([]),
  '020000': { 0: ['PadFunc', S, { f: 'pad' }] },
};
