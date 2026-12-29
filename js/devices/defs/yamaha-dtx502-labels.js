// Yamaha DTX502: what the bytes of its blocks (yamaha-dtx502-map.js) are called and how the unit shows their values (docs/devices/yamaha-dtx502.md).
// A setting that no page of the unit shows stands in the group HIDDEN.
import { choice } from './yamaha-motif-show.js';
import { REJECT_TIMES, TRIGGERS, TRIGGER_NUMBERS, SONGS, TRAINING, KITS } from './yamaha-dtx502-map.js';

export const HIDDEN = 'Not on the display';
export const upTo = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i));
export const n2 = (v) => String(v).padStart(2, '0');
/** What plays the voices of a kit, in the order of the unit: the zones of the pads. */
export const SOURCES = ['snareHead', 'snareOpenRim', 'snareClosedRim', 'snareHead (snares off)', 'snareOpenRim (snares off)', 'snareClosedRim (snares off)', 'tom1', 'tom2', 'tom3', 'rideBow', 'rideEdge', 'rideCup',
  'crashBow', 'crashEdge', 'crashCup', 'kick', 'pad8', 'hihatBow (open)', 'hihatEdge (open)', 'hihatCup (open)', 'hihatBow (close)', 'hihatEdge (close)', 'hihatCup (close)', 'hihatFootClose', 'hihatFootSplash', 'pad10', 'pad11', 'pad12', 'kick2'];
export const INPUTS = ['snare', 'tom1', 'tom2', 'tom3', 'ride', 'crash', 'kick', 'pad8', 'hihat', 'pad10', 'pad11', 'pad12', 'kick2'];
const FROM = [[0, 6], [6, 1], [7, 1], [8, 1], [9, 3], [12, 3], [15, 1], [16, 1], [17, 8], [25, 1], [26, 1], [27, 1], [28, 1]];
/** The sources (0-28) of an input (0-12), and back. */
export const sourcesOf = (input) => upTo(FROM[input][1], (i) => FROM[input][0] + i);
export const inputOf = (s) => FROM.findIndex(([a, n]) => s >= a && s < a + n);
export const CATEGORIES = ['K kick', 'S snare', 'T tom', 'C cymbal', 'H hi-hat', 'P percussion', 'E effect', 'W wave', 'Song'];
export const CLICK_SOUNDS = ['accent', 'quarter note', '8th note', '16th note', 'triplet'];
export const USER_TRIGGERS = [14, 16], USER_CLICKS = 30, PRESET_KITS = 50, SONG_COUNT = 100, USER_SONGS = [60, 40], WAVES = 20;

const number = (t) => { const n = parseFloat(String(t).replace(/\s/g, '')); return Number.isFinite(n) ? n : null; };
const about = (middle, by = 1, digits = 0) => ({ show: (v) => { const n = (v - middle) * by; return `${n > 0 ? '+' : ''}${n.toFixed(digits)}`; }, parse: (t) => { const n = number(t); return n === null ? null : middle + Math.round(n / by); } });
const zero = { show: (v) => (v ? String(v) : 'off'), parse: (t) => (/off/i.test(t) ? 0 : number(t)) };
export const triggerText = (v) => `${n2(TRIGGER_NUMBERS[v])} ${v >= USER_TRIGGERS[0] && v < USER_TRIGGERS[0] + USER_TRIGGERS[1] ? `User ${v - USER_TRIGGERS[0] + 1}` : TRIGGERS[v]}`;
export const TRIGGER_LIST = upTo(33, (v) => [v, triggerText(v)]).sort((a, b) => (a[1] < b[1] ? -1 : 1));
export const kitText = (v) => `${n2(v + 1)} ${KITS[v] ?? `User ${v - PRESET_KITS + 1}`}`;
const MASK = (v) => (v === 0 ? 'off' : v === 501 ? '20 s' : v === 502 ? '30 s' : `${v * 20} ms`), list = (rows) => ({ options: (min, max) => rows.filter(([v]) => v >= min && v <= max) });
const times = (t) => choice(t.map((s) => (s ? `${s} s` : 'off')));

export const FORMATS = {
  tune: { show: (v) => String(v - 100), parse: (t) => { const n = number(t); return n === null ? null : n + 100; } }, tempoOff: zero, zero, quarter: about(64, 0.25, 2), semis: about(240, 0.1, 1), 32: about(32), 64: about(64), minus64: about(64),
  gain: choice(['50%', '60%', '70%', '80%', '90%', '100%', '120%', '140%', '160%', '180%', '200%']), led: choice(['tempo', 'mode', 'timer']), power: choice(['off', '5 minutes', '10 minutes', '15 minutes', '30 minutes', '60 minutes', '120 minutes']),
  clickOut: choice(['mix', 'clickL', 'clickR']), timer: times([0, 30, 60, 90, 120, 150, 180, 300, 480, 600]), blast: times([10, 30, 60, 90, 120, 150, 180, 300, 480, 600]), group: choice(['all pads', 'group1', 'group2', 'all note']),
  pad: choice(['off', 'inc kitNo', 'dec kitNo', 'inc songNo', 'dec songNo', 'inc clkNo', 'dec clkNo', 'inc tempo', 'dec tempo', 'tap tempo', 'clkOn/Off', 'song', 'clk&song', 'doubleBass']),
  reverb: choice(['none', 'hall1', 'hall2', 'hall3', 'room1', 'room2', 'room3', 'stage1', 'stage2', 'plate']), padControl: choice(['off', 'snares', 'tuning', 'tempo']), setupOff: { options: () => [[0, 'off'], ...TRIGGER_LIST.map(([v, t]) => [v + 1, t])] }, setup: list(TRIGGER_LIST),
  program: choice(upTo(128, (i) => String(i + 1))), ch: choice(upTo(16, (i) => String(i + 1))), setKind: choice(CATEGORIES.slice(0, 8)), kind: choice(CATEGORIES), muffle: { show: (v) => String(v - 64), parse: (t) => { const n = number(t); return n === null ? null : n + 64; } },
  layer: choice(['off', 'stack', ...upTo(9, (i) => `XFade${i + 1}`), ...[10, 20, 30, 40, 50, 60, 70, 80, 90, 100, 105, 110, 115, ...upTo(8, (i) => 120 + i)].map((v) => `VelSw${v}`), '3Layer1', '3Layer2', '4Layer1', '4Layer2']),
  mask: { show: MASK, parse: (t) => { const n = number(t); if (/off/i.test(t)) return 0; if (n === null) return null; const s = /ms/i.test(t) ? n / 1000 : n; return s >= 25 ? 502 : s >= 15 ? 501 : Math.min(500, Math.round(s * 50)); } },
  alt: choice(['off', 'HHOpen', 'HHClose', ...upTo(9, (i) => String(i + 1))]), gate: { show: (v) => `${(v / 10).toFixed(1)} s`, parse: (t) => { const n = number(t); return n === null ? null : Math.round(n * 10); } }, songMode: choice(['play', 'chase', 'cutoff']),
  reject: { options: () => REJECT_TIMES.map((t, i) => [i, `${t} ms`]) }, percent: { show: (v) => `${v}%`, parse: number }, ms: { show: (v) => `${v} ms`, parse: number },
  curve: choice(['loud2', 'loud1', 'norm', 'hard1', 'hard2', ...upTo(5, (i) => `Fix${i + 1}`), ...upTo(5, (i) => `Spl1${i + 1}`), ...upTo(5, (i) => `Spl2${i + 1}`), ...upTo(5, (i) => `ofs${i + 1}`)]),
  balance: { show: (v) => (v === 50 ? 'C' : v < 50 ? `H${50 - v}` : `R${v - 50}`), parse: (t) => { const m = /^\s*([HRhr])\s*(\d+)/.exec(t); return m ? 50 + (/h/i.test(m[1]) ? -1 : 1) * Number(m[2]) : /^\s*[Cc0]/.test(t) ? 50 : null; } },
  pair: { show: (v) => `${v >> 7}.${v & 127}`, parse: (t) => { const m = /^\s*(\d+)(?:\s*[.,/]\s*(\d+))?\s*$/.exec(t); return m ? Math.min(127, +m[1]) << 7 | Math.min(127, +(m[2] ?? 0)) : null; } },
  beat: { options: () => upTo(48, (v) => [v, `${v % 16 + 1}/${[4, 8, 16][v >> 4]}`]) }, clickSound: choice(['Metronome1', 'Metronome2', 'Cowbell', 'Stick', 'Human1', 'Human2']), bypass: choice(['off', 'on', '2']),
  kitNo: { options: () => upTo(100, (v) => [v, kitText(v)]) }, songNo: { options: () => upTo(SONG_COUNT, (v) => [v, `${n2(v + 1)} ${SONGS[v] ?? `User ${v - 59}`}`]) }, training: choice(TRAINING.map((t, i) => `${n2(i + 1)} ${t}`)), clickNo: { options: () => upTo(USER_CLICKS, (v) => [v, `${n2(v + 1)}`]) },
};

const hexed = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [Number(k).toString(16), v]));
/** Bytes that no page shows, by their address. */
const raw = (...list) => Object.fromEntries(list.map((n) => [n, [`Value ${n2(n.toString(16).toUpperCase())}`, HIDDEN]]));
const S = 'Settings', PAN = { f: 'pan' }, ON = { f: 'on' }, eq = (at, name, shape) => ({ [at]: [`${name} gain`, 'Master EQ', { f: '64dB' }], [at + 1]: [`${name} frequency`, 'Master EQ', { f: 'bandFreq' }], [at + 2]: [`${name} Q`, 'Master EQ', { f: 'tenth' }], ...(shape ? { [at + 3]: [`${name} shape`, 'Master EQ', { f: 'shelf' }] } : {}) });
const fx = (name, more = {}) => hexed({ 0: ['Type (MSB.LSB)', name, { f: 'pair' }], 2: ['Value 02', name], ...Object.fromEntries(upTo(16, (i) => [4 + 2 * i, [`Setting ${i + 1}`, name]])), 0x24: ['Return', name], 0x25: ['Pan', name, PAN], ...more });
/** Block -> offset (hexadecimal) -> [label, group, { f: value texts }]. */
export const LABELS = {
  '000000': hexed({
    ...raw(0x08, 0x0a, 0x0b, 0x0c, 0x0e, 0x11, 0x14, 0x17, 0x1a, 0x1b, 0x1c, 0x1d, 0x1f, 0x20, 0x21, 0x22, 0x23, 0x24, 0x25, 0x26, 0x28, 0x2a, 0x2b, 0x2c, 0x2d, 0x2e, 0x2f, 0x30, 0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x40, 0x44, 0x45, 0x46),
    0x00: ['Main volume', 'Volume'], 0x01: ['ClickVolume', 'Volume'], 0x02: ['Song Volume', 'Volume'], 0x03: ['DrumMuteVol', 'Volume'], 0x04: ['Kit Gain', 'Volume', { f: 'gain' }], 0x06: ['MTune', 'General', { f: 'tune' }],
    0x4b: ['HH', 'Mixer'], 0x4c: ['Sn', 'Mixer'], 0x4d: ['Kick', 'Mixer'], 0x4e: ['Tom', 'Mixer'], 0x4f: ['Cym', 'Mixer'], 0x50: ['Rev', 'Mixer'],
    0x10: ['KitLock', 'General', ON], 0x0d: ['LED Disp', 'General', { f: 'led' }], 0x0f: ['AutoPwrOff', 'General', { f: 'power' }], 0x29: ['Click OutSel', 'General', { f: 'clickOut' }], 0x38: ['Song PlayCount', 'General', ON],
    0x19: ['LocalCtrl', 'MIDI', ON], 0x15: ['Notes on channel 10', 'MIDI', ON], 0x16: ['Program change, channel 10', 'MIDI', ON], 0x18: ['MidiNotePad', 'MIDI', ON], 0x1e: ['Song notes to MIDI out', 'MIDI', ON], 0x09: ['Hi-hat position to MIDI out', 'MIDI', ON],
    0x3b: ['Splash', 'Hi-hat', { f: 'zero' }], 0x3a: ['ClosePos', 'Hi-hat'], 0x3c: ['Clutch', 'Hi-hat', { f: '32' }], 0x3d: ['Foot level', 'Hi-hat'], 0x3e: ['Splash time', 'Hi-hat'], 0x3f: ['HHDecayMin', 'Hi-hat', { f: 'minus64' }],
    0x42: ['Timer', 'Training', { f: 'timer' }], 0x47: ['Difficulty', 'Training', { f: 'one' }], 0x49: ['IgnrTiming', 'Training', ON], 0x48: ['Group', 'Training', { f: 'group' }], 0x43: ['BlastTimer', 'Training', { f: 'blast' }],
  }),
  '010000': hexed({ 0x17: ['MEQ Lo', 'Master EQ'], 0x16: ['MEQ Hi', 'Master EQ'], ...eq(0, 'Low', true), ...eq(4, 'Low mid'), ...eq(8, 'Mid'), ...eq(12, 'High mid'), ...eq(16, 'High', true), 0x14: ['Value 14', 'Master EQ'] }),
  '020000': { 0: ['Func', S, { f: 'pad' }], 1: ['Value 01 (not on the display)', S], 2: ['Value 02 (not on the display)', S], 3: ['Value 03 (not on the display)', S] },
  '030000': fx('Reverb'), '040000': fx('Chorus', { 0x26: ['To reverb', 'Chorus'] }), '050000': fx('Variation', { 0x26: ['To chorus', 'Variation'], 0x27: ['To reverb', 'Variation'] }),
  '080000': hexed(Object.fromEntries([0, 2, 4, 6, 7, 8, 9, 10, 11].map((n) => [n, [`Block 08, value ${n2(n.toString(16).toUpperCase())}`, HIDDEN]]))),
  '090000': { 0: ['Loop', S, { f: 'on', loop: true }] },
  100000: hexed({ 0x0d: ['RevType', 'Kit', { f: 'reverb' }], 0x0e: ['RevSendDr', 'Kit'], 0x0f: ['RevMastRet', 'Kit'], 0x10: ['Snares', 'Kit', { f: 'zero' }], 0x11: ['PadCtl', 'Kit', { f: 'padControl' }], 0x12: ['DblBass', 'Kit', ON], 0x13: ['Tempo', 'Kit', { f: 'tempoOff' }], 0x15: ['TrgSetupLk', 'Kit', { f: 'setupOff' }], ...raw(0x16, 0x17) }),
  110000: { 0: ['Block 11, value 00', HIDDEN], 2: ['Block 11, value 02', HIDDEN], 3: ['Block 11, value 03', HIDDEN] },
  130000: { 0: ['PC', S, ON], 2: ['M (bank MSB)', S], 3: ['L (bank LSB)', S], 4: ['Program', S, { f: 'program' }], 1: ['Vol, Pan', S, ON], 5: ['Vol', S], 6: ['Pan', S, PAN] },
  150000: { 0: ['Category', S, { f: 'setKind' }], 1: ['Voice set', S, { set: true }], 2: ['Volume', S], 3: ['Pan', S, PAN], 4: ['Tuning (K S T)', S, { f: 'quarter', cats: [0, 1, 2] }], 5: ['Muffling (K S T)', S, { f: 'muffle', cats: [0, 1, 2] }], 6: ['Size (C)', S, { f: '64', cats: [3] }], 7: ['Sustain (C)', S, { f: '64', cats: [3] }], 8: ['Size (H)', S, { f: '64', cats: [4] }], 9: ['Tuning (P E W)', S, { f: 'quarter', cats: [5, 6, 7] }], a: ['Decay (P E W)', S, { f: '64', cats: [5, 6, 7] }] },
  160000: { 0: ['Layer', S, { f: 'layer' }], 1: ['MaskTime', S, { f: 'mask' }], 3: ['RevSend', S], 6: ['HoldMode', S, ON], 4: ['AltGrp', S, { f: 'alt' }], 5: ['Value 05 (not on the display)', S, ON] },
  170000: { 0: ['Category', S, { f: 'kind' }], 1: ['Voice', S, { voice: 0 }], 2: ['Volume', S], 3: ['Pan', S, PAN], 4: ['Tune', S, { f: 'semis' }], 7: ['Decay', S, { f: '64' }], 6: ['CutOffFreq', S, { f: '64' }], 9: ['Note', S, { f: 'note' }], 8: ['MIDI Ch', S, { f: 'ch' }], a: ['GateTime', S, { f: 'gate' }], b: ['Song mode', S, { f: 'songMode', song: true }], c: ['Song repeat', S, { f: 'on', song: true }] },
  200000: { d: ['Input Exchange', 'Setup', ON] },
  210000: {
    0: ['Type', S, { padType: true }], 8: ['Gain', S], e: ['VelCurve', S, { f: 'curve' }], 9: ['MinLevel', S, { f: 'percent' }], b: ['MinVel', S], d: ['RejTime', S, { f: 'reject' }], 1: ['WaitTime', S, { f: 'ms' }], 7: ['NoiseFilter', S, { f: 'one' }], 12: ['Crosstalk', S], 16: ['2P:Balance', S, { f: 'balance' }],
    ...hexed({ ...raw(2, 3, 4, 5, 6, 0x0a, 0x0c, 0x0f, 0x10, 0x11, 0x13, 0x14, 0x15), 0x17: ['Type before a second cable', HIDDEN, { padBefore: true }] }),
  },
  280000: { 6: ['Tempo', 'Click set'], 8: ['Beat', 'Click set', { f: 'beat' }], 9: ['Sound', 'Click set', { f: 'clickSound' }] },
  290000: { 0: ['Level', S], 1: ['Category', S, { f: 'kind' }], 2: ['Voice', S, { voice: 1 }], 3: ['Tune', S, { f: 'semis' }] },
  '7e0000': hexed({ 0x01: ['Kit', 'Selected', { f: 'kitNo' }], 0x03: ['Trigger setup', 'Selected', { f: 'setup' }], 0x04: ['Song', 'Selected', { f: 'songNo' }], 0x06: ['Click set', 'Selected', { f: 'clickNo' }], 0x14: ['Trigger setup by its link', HIDDEN, { link: true }], 0x05: ['Training', 'Selected', { f: 'training' }], 0x07: ['Click', 'Click', ON], 0x08: ['Tempo', 'Click'], 0x0a: ['Beat', 'Click', { f: 'beat' }],
    ...raw(0x00, 0x02, 0x0b, 0x0c, 0x0d, 0x0e, 0x0f, 0x10, 0x11, 0x12, 0x13, 0x16, 0x17, 0x18, 0x1a) }),
  780000: hexed({ 0x08: ['Trigger bypass', 'Selected', { f: 'bypass' }], ...Object.fromEntries(upTo(10, (i) => [0x14 + i, [`Part ${i + 1}`, 'Mute', ON]])), 0x1e: ['All parts', 'Mute', ON] }),
};
