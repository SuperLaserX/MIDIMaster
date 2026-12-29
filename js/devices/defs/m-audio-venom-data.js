// M-Audio Venom: its messages, the bytes of a Single and a Multi Program, of an arpeggiator pattern and of the global settings.
// From appendix B of the maker's user guide alone. The licence of its firmware forbids reading the program (docs/devices/m-audio-venom.md).
import { programList } from '../generic/program-list.js';

export const NAME = 'Venom', SINGLE = 198, MULTI = 173, HEADER = 20, GLOBALS = 19, PARTS = 4, PATTERN_MAX = 1024;
export const upTo = (n) => Array.from({ length: n }, (_, i) => i), u8 = (l) => Uint8Array.from(l);
const HEAD = [0xf0, 0, 1, 5, 0x21], ALL = 0x7f;
export const CMD = { ask: 1, write: 2, recall: 5, store: 6, cancel: 0x7d, nak: 0x7e, ack: 0x7f };
/** Stored kinds by the number of the message (address byte 1), with the size where the guide gives one. */
export const KINDS = { 1: ['single', SINGLE], 2: ['multi', MULTI], 3: ['header', HEADER], 4: ['notes', 0] };
const NUMBER = { single: 1, multi: 2, header: 3, notes: 4 };
/** The edit buffers. Target 0 is the Single Program, 1-4 are the parts of the Multi. */
const BUFFER = { global: () => 0, single: (t) => (t ? 2 + t : 1), multi: () => 2, effects: () => 7, header: (t) => 8 + t, notes: (t) => 13 + t };
const BUFFERS = Object.fromEntries([[0, ['global', 0]], [1, ['single', 0]], [2, ['multi', 0]], ...[1, 2, 3, 4].map((t) => [2 + t, ['single', t]]), [7, ['effects', 0]], ...[0, 1, 2, 3, 4].flatMap((t) => [[8 + t, ['header', t]], [13 + t, ['notes', t]]])]);
/** Single settings: address byte 1. */
const PARAM = { global: () => 8, single: (t) => (t ? 10 + t : 9), multi: () => 10, effects: () => 15, header: (t) => 16 + t };
const PARAMS = Object.fromEntries([[8, ['global', 0]], [9, ['single', 0]], [10, ['multi', 0]], ...[1, 2, 3, 4].map((t) => [10 + t, ['single', t]]), [15, ['effects', 0]], ...[0, 1, 2, 3, 4].map((t) => [16 + t, ['header', t]])]);

/** Seven bytes in eight: first a byte with their high bits, bit 0 for the first one. */
export function pack(d) { const o = []; for (let i = 0; i < d.length; i += 7) { const s = [...d.slice(i, i + 7)]; o.push(s.reduce((h, x, k) => h | ((x >> 7) << k), 0), ...s.map((x) => x & 127)); } return o; }
export function unpack(b) { const o = []; for (let i = 0; i < b.length; i += 8) for (let k = 1; k < 8 && i + k < b.length; k++) o.push(b[i + k] | (((b[i] >> (k - 1)) & 1) << 7)); return u8(o); }
/** From the command byte on, everything adds up to 0 in seven bits. */
export const checksum = (l) => (-l.reduce((a, x) => a + x, 0)) & 127;
const make = (...l) => u8([...HEAD, ALL, ...l, 0xf7]), dump = (a, d) => { const b = [CMD.write, ...a, ...pack(d)]; return make(...b, checksum(b)); };
export const msg = {
  askBuffer: (kind, t = 0) => make(CMD.ask, 0, BUFFER[kind](t), 0), buffer: (kind, d, t = 0) => dump([0, BUFFER[kind](t), 0], d),
  askStored: (kind, bank, n) => make(CMD.ask, NUMBER[kind], bank, n), stored: (kind, bank, n, d) => dump([NUMBER[kind], bank, n], d),
  askParam: (kind, at, t = 0) => make(CMD.ask, PARAM[kind](t), at >> 7, at & 127), param: (kind, at, v, t = 0) => make(CMD.write, PARAM[kind](t), at >> 7, at & 127, (v >> 7) & 127, v & 127),
  recall: (kind, bank, n) => make(CMD.recall, NUMBER[kind], bank, n), store: (kind, bank, n) => make(CMD.store, NUMBER[kind], bank, n),
  word: (cmd) => make(cmd),
};
export const isOwn = (r) => r?.length > 7 && HEAD.every((x, i) => r[i] === x) && r[r.length - 1] === 0xf7;
export const cmdOf = (r) => (isOwn(r) ? r[6] : -1);
/**
 * What a write message holds: { form: 'buffer' | 'stored', kind, target | bank, n, data }, { form: 'param', kind, target, at, value },
 * { form: 'name', ... }, or null (another command, a wrong checksum, fewer bytes than the guide lists).
 */
export function parse(r) {
  if (cmdOf(r) !== CMD.write || r.length < 12) return null; const [a, b, c] = r.slice(7, 10);
  if (PARAMS[a]) return r.length === 13 ? { form: 'param', kind: PARAMS[a][0], target: PARAMS[a][1], at: (b << 7) | c, value: (r[10] << 7) | r[11] } : null;
  if (a > 7 || checksum(r.slice(6, -2)) !== r[r.length - 2]) return null;
  if (a > 4) return { form: 'name', kind: ['single', 'multi', 'header'][a - 5], bank: b, n: c };
  const x = a ? { form: 'stored', kind: KINDS[a][0], bank: b, n: c } : BUFFERS[b] && { form: 'buffer', kind: BUFFERS[b][0], target: BUFFERS[b][1] }; if (!x) return null;
  const all = unpack(r.slice(10, -2)), size = { single: SINGLE, multi: MULTI, header: HEADER }[x.kind];
  if (size) return all.length < size ? { ...x, short: all.length, size } : { ...x, data: all.slice(0, size) };
  return x.kind === 'notes' && (all.length < 4 || all.length % 4 || all.length > 2 * PATTERN_MAX) ? null : { ...x, data: all };
}
export const isDump = (r) => { const m = cmdOf(r) === CMD.write && r[7] < 8 ? r : null; return !!m; };
/** The checksum of a dump is right. */
export const sound = (r) => checksum(r.slice(6, -2)) === r[r.length - 2];

// ------------------------------------------------------------------ settings
const OFF_ON = [[0, 'Off'], [127, 'On']], list = (names) => names.map((x, i) => [i, x]), sign = (n) => (n > 0 ? `+${n}` : String(n));
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']; export const note = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 2}`;
const one = { control: 'list' }, semis = { format: (v) => sign(v - 64) }, cents = { format: (v) => `${sign(Math.round((v - 64) * 50 / 64))} ct` }, db = { format: (v) => `${v > 64 ? '+' : ''}${((v - 64) * 12 / (v < 64 ? 64 : 63)).toFixed(1)} dB` };
const SYNCED = ['1/32', '1/24', '1/16', '1/12', '1/8', '1/6', '1/4', '1/3', '1/2', '1/1', '2/1', '3/1', '4/1'], rate = { max: 123, format: (v) => SYNCED[v - 111] ?? String(v), help: '0-110: free. Above: in time with the tempo, 1/32 to 4/1' };
const pan = { format: (v) => (v === 64 ? 'C' : v < 64 ? `L${64 - v}` : `R${v - 64}`) }, amount = { format: (v) => sign(v - 64) };
const on = { options: OFF_ON, get: (d, o) => (d[o] > 63 || d[o] === 1 ? 127 : 0) };
export const LFO_WAVES = ['Sine', 'Sine+', 'Triangle', 'Saw', 'Square', 'Sample & Hold', 'Linear S&H', 'Log S&H', 'Log Square', 'Exp Square', 'Log Up Saw', 'Exp Up Saw'];
export const FILTERS = ['Bypass', 'LP 12 dB', 'BP 12 dB', 'HP 12 dB', 'LP 24 dB', 'BP 24 dB', 'HP 24 dB'];
export const INSERTS = ['Off', 'EQ Bandpass', 'Compressor', 'Auto Wah', 'Distortion', 'Reducer'];
export const AUX1 = ['Plate Reverb', 'Room Reverb', 'Hall Reverb', 'Mono Echo', 'Stereo Echo', 'Mono 3/4 Echo', 'Stereo 3/4 Echo', 'Mono 4/4 Echo', 'Stereo 4/4 Echo', 'Mono Triplet', 'Stereo Triplet', 'Long Mono Delay', 'Long Ping Pong Delay'];
export const AUX2 = ['Chorus', 'Flanger', 'Phaser', 'Delay'];
const SOURCES = ['None', 'Env 1', 'Env 2', 'Env 3', 'Env 1 Bipolar', 'Env 2 Bipolar', 'Env 3 Bipolar', 'LFO 1 Fine Bipolar', 'LFO 2 Fine Bipolar', 'LFO 3 Fine Bipolar', 'LFO 1 Fine Unipolar', 'LFO 2 Fine Unipolar', 'LFO 3 Fine Unipolar', 'LFO 1 Wide Bipolar', 'LFO 2 Wide Bipolar', 'LFO 3 Wide Bipolar', 'LFO 1 Wide Unipolar', 'LFO 2 Wide Unipolar', 'LFO 3 Wide Unipolar', 'Velocity +', 'Velocity -', 'Keytrack', 'Mod Wheel', 'Pitch Bend Wheel', 'Channel Aftertouch', 'Expression Pedal +', 'Expression Pedal -', 'Sustain', 'Source 28', 'Channel Aftertouch -', 'Keytrack -', 'Mod Wheel -', 'Sustain -'];
const DESTS = [...['LFO 3 Rate', 'Filter Cutoff', 'Pitch', 'Osc 1 Pitch', 'Osc 2 Pitch', 'Osc 3 Pitch', 'Amplitude', 'Filter Resonance', 'Ring Mod', 'External Input Level', 'FM Amount', 'Osc 1 Waveshaper', 'LFO 1 Rate', 'LFO 2 Rate', 'Osc Detune', 'Osc 1 Level', 'Osc 2 Level', 'Osc 3 Level'].map((x, i) => [i, x]), ...upTo(16).map((i) => [64 + i, `Mod ${i + 1} Amount`])];
const ORDERS = ['Up', 'Down', 'Up/Down Exclusive', 'Up/Down Inclusive', 'Down/Up Exclusive', 'Down/Up Inclusive', 'Chord'];

/** A stored program or pattern as a list of numbers and names; at: the byte with its bank. */
const stored = (object, at) => ({ list: programList({ object, count: 128, label: String, bankOf: (d) => d[at] + 1 }) });
/** One setting: its byte, its key, its label and what it looks like. An option that the list does not have is shown by its number. */
function P(offset, key, label, group, section, x = {}) {
  const { get, list: names, ...rest } = x, base = { key, label, group, section, offset, ...rest }; if (names) return { ...base, ...names, control: 'list' };
  if (rest.options) { base.control ??= 'list'; const known = new Set(rest.options.map(([v]) => v)); base.get = get ? (d) => get(d, offset) : (d) => d[offset]; base.set = (d, v) => { d[offset] = v & 255; }; if (!get) base.dynamic = (d) => (known.has(d[offset]) ? {} : { options: [...rest.options, [d[offset], `Value ${d[offset]}`]] }); } else { base.min ??= 0; base.max ??= 127; base.control ??= 'knob'; }
  return base;
}
const rows = (from, section, group, l) => l.filter(Boolean).map(([step, key, label, x]) => P(from + step, key, label, group, section, x));
const octaves = { options: upTo(9).map((i) => [i - 4, sign(i - 4)]), help: 'How many octaves the arpeggiator plays over' };
const roots = { options: upTo(128).map((n) => [n, note(n)]), control: 'list', help: 'Phrase mode: the key that plays the pattern as it is' };

/** The arpeggiator settings: ten bytes, the same in a Single Program, a Multi part and a pattern. */
export const arpRows = (from, section, group, pre = '', what = 'program') => [
  ...rows(from, section, group, [[0, `${pre}arpon`, 'Arpeggiator', on], [1, `${pre}arpsrc`, 'Use pattern settings', { ...on, help: `On: the arpeggiator takes the settings kept with the pattern, not those of this ${what}` }],
    [2, `${pre}arpbank`, 'Pattern bank', { options: list(['A (factory)', 'B']) }], [3, `${pre}arppat`, 'Pattern', stored('header', from + 2)],
    [4, `${pre}arpmode`, 'Mode', { options: list(['Standard', 'Phrase', 'Drum']) }], [5, `${pre}arporder`, 'Note order', { options: list(ORDERS) }]]),
  { key: `${pre}arpoct`, label: 'Octave range', group, section, offset: from + 6, ...octaves, control: 'list', get: (d) => { const b = d[from + 6]; const v = b > 127 ? b - 256 : b > 59 ? b - 64 : b; return Math.max(-4, Math.min(4, v)); }, set: (d, v) => { d[from + 6] = v & 255; } },
  ...rows(from, section, group, [[7, `${pre}arpbi`, 'Bipolar range', { ...on, help: 'Up by the octave range, then down by it' }], [8, `${pre}arplatch`, 'Latch', on], [9, `${pre}arproot`, 'Root note', roots]]),
];
/** Aux effects, program volume and master EQ: 30 bytes, the same in a Single and a Multi Program. */
const effectRows = (from, section) => {
  const A = 'Aux FX 1', B = 'Aux FX 2', isDelay = (d) => d[from + 1] > 2, only = (want, x = {}) => ({ ...x, dynamic: (d) => ({ hidden: isDelay(d) !== want }) });
  return [
    ...rows(from, section, A, [[0, 'a1on', 'Enable', on], [1, 'a1type', 'Type', { options: list(AUX1), relayout: true }], [2, 'a1depth', 'Depth'], [3, 'a1hp', 'Pre HP'], [4, 'a1pre', 'Pre delay'], [5, 'a1damp', 'Hi damp'], [6, 'a1time', 'Time'], [7, 'a1fb', 'Feedback', only(true)],
      [8, 'a1gate', 'Gate / delay time', rate], [9, 'a1thresh', 'Gate threshold', only(false)], [10, 'a1tgain', 'Tone gain', amount], [11, 'a1tfreq', 'Tone frequency']]),
    ...rows(from + 12, section, B, [[0, 'a2on', 'Enable', on], [1, 'a2type', 'Type', { options: list(AUX2) }], [2, 'a2depth', 'Depth'], [3, 'a2to1', 'To Aux 1'], [4, 'a2hp', 'Pre HP'], [5, 'a2lp', 'Pre LP'], [6, 'a2time', 'Time'], [7, 'a2fb', 'Feedback'], [8, 'a2damp', 'Hi damp'], [9, 'a2rate', 'LFO rate', rate], [10, 'a2ldepth', 'LFO depth']]),
    ...rows(from + 23, section, 'Master', [[0, 'progvol', 'Program volume', { format: (v) => { const x = v / 3 - 30; return `${x > 0 ? '+' : ''}${x.toFixed(1)} dB`; } }], [1, 'mlofreq', 'Low frequency', { help: '20 Hz to 1 kHz' }], [2, 'mlogain', 'Low gain', db], [3, 'mmidfreq', 'Mid frequency', { help: '300 Hz to 10 kHz' }], [4, 'mmidgain', 'Mid gain', db], [5, 'mhifreq', 'High frequency', { help: '500 Hz to 10 kHz' }], [6, 'mhigain', 'High gain', db]]),
  ];
};
const VOICES = { options: upTo(11).map((i) => [i + 2, String(i + 2)]) }, hold = { format: (v) => (v === 127 ? 'Hold' : String(v)) }, waves = { options: upTo(128).map((n) => [n, `Wave ${n}`]), control: 'list', help: 'The guide has no list of the wave names' };
const voiceRows = (from, section, group, pre = '') => rows(from, section, group, [[0, `${pre}coarse`, 'Transpose', semis], [1, `${pre}fine`, 'Fine tune', cents], [2, `${pre}vmode`, 'Voice mode', { options: list(['Poly', 'Mono']) }], [3, `${pre}unison`, 'Unison', on], [4, `${pre}uvoices`, 'Unison voices', VOICES], [5, `${pre}udetune`, 'Unison detune']]);
const channelRows = (from, section, group, pre = '') => rows(from, section, group, [[0, `${pre}vol`, 'Volume'], [1, `${pre}pan`, 'Pan', pan], [2, `${pre}direct`, 'Direct'], [3, `${pre}aux1`, 'Aux 1 send'], [4, `${pre}aux2`, 'Aux 2 send'], [5, `${pre}fx`, 'Insert FX', { options: list(INSERTS), relayout: true }]]);
/** The effect a card belongs to is the insert effect chosen now: the others are hidden. */
const insert = (...n) => (p) => ({ ...p, dynamic: (d) => ({ hidden: !n.includes(d[120]) }) });

export const SINGLE_SECTIONS = [{ key: 'osc', label: 'Osc' }, { key: 'lfo', label: 'LFO & FX' }, { key: 'mod', label: 'Mod' }, { key: 'aux', label: 'Aux & Arp' }];
export const singleParams = () => [
  ...[[1, 26], [2, 29], [3, 33]].flatMap(([n, o]) => rows(o, 'osc', `Oscillator ${n}`, [[0, `wave${n}`, 'Waveform', waves], [1, `ocoarse${n}`, 'Coarse', semis], [2, `ofine${n}`, 'Fine', cents]])),
  ...rows(0, 'osc', 'Oscillators', [[23, 'fm', 'Osc 3 > 1 FM'], [25, 'shape', 'Waveshape'], [19, 'startmod', 'Start mod'], [20, 'drift', 'Drift'], [24, 'oscflags', 'Switches', { readOnly: true, input: 'number', control: 'number', generator: false, help: 'One byte with sync, keytrack and waveshape on or off. The guide does not say which bit is which: use the button Switches' }]]),
  ...rows(100, 'osc', 'Mix', [[0, 'lev1', 'Osc 1'], [1, 'lev2', 'Osc 2'], [2, 'lev3', 'Osc 3'], [3, 'ext', 'External'], [4, 'extsrc', 'External source', { options: list(['None', 'Mic/Aux left', 'Line/Aux right', 'Analog both', 'USB left', 'USB right', 'USB both']) }]]), P(22, 'ring', 'Ring', 'Mix', 'osc'),
  ...rows(105, 'osc', 'Filter', [[0, 'ftype', 'Mode', { options: list(FILTERS) }], [1, 'cutoff', 'Cutoff'], [2, 'cutfine', 'Cutoff fine'], [3, 'reso', 'Q factor']]), P(32, 'boost', 'Pre-filter boost', 'Filter', 'osc', { format: (v) => `+${(v * 24 / 127).toFixed(1)} dB` }),
  ...[1, 2, 3].flatMap((n) => rows(5 * n - 1, 'osc', `Envelope ${n}`, [[0, `att${n}`, 'Attack'], [1, `hold${n}`, 'Hold'], [2, `dec${n}`, 'Decay'], [3, `sus${n}`, 'Sustain'], [4, `rel${n}`, 'Release', n > 1 ? hold : {}]])),
  ...voiceRows(109, 'osc', 'Voice'), ...rows(0, 'osc', 'Pitch', [[0, 'glidemode', 'Glide mode', { input: 'number', control: 'number', generator: false, help: 'The guide does not name the values: use the button Switches' }], [1, 'glide', 'Glide time'], [21, 'bend', 'Bend range', semis]]),
  ...[1, 2, 3].flatMap((n) => rows(32 + 5 * n, 'lfo', `LFO ${n}`, [[0, `lwave${n}`, 'Waveform', { options: list(LFO_WAVES) }], [1, `lrate${n}`, 'Rate', rate], ...(n < 3 ? [[2, `ldelay${n}`, 'Delay'], [3, `latt${n}`, 'Attack'], [4, `lphase${n}`, 'Start phase', { format: (v) => `${Math.round(v * 360 / 128)}\u00b0` }]] : [])])),
  ...rows(125, 'lfo', 'A-Mod', [[0, 'trwave', 'Waveform', { options: list(['Sine', 'Triangle', 'Saw Up', 'Saw Down', 'Square']) }], [1, 'trrate', 'Rate', { ...rate, max: 127, format: (v) => SYNCED[v - 111] ?? String(v) }], [2, 'trvol', 'Tremolo'], [3, 'trpan', 'Auto pan']]),
  ...channelRows(115, 'lfo', 'Channel'), ...rows(121, 'lfo', 'EQ', [[0, 'elofreq', 'Low frequency'], [1, 'elogain', 'Low gain', db], [2, 'ehifreq', 'High frequency'], [3, 'ehigain', 'High gain', db]]),
  ...rows(143, 'lfo', 'Insert FX', [[0, 'bpfreq', 'Frequency'], [1, 'bpgain', 'Gain', db], [2, 'bpq', 'Q']]).map(insert(1)),
  ...rows(129, 'lfo', 'Insert FX', [[0, 'wahtype', 'Type', { options: list(['Band-pass', 'Low-pass']) }], [1, 'wahcut', 'Cutoff'], [2, 'wahres', 'Resonance'], [3, 'wahsens', 'Sensitivity', amount]]).map((p) => { const own = p.dynamic; return { ...p, dynamic: (d) => ({ ...own?.(d), hidden: d[120] !== 3 }) }; }),
  ...rows(133, 'lfo', 'Insert FX', [[0, 'cattack', 'Attack'], [1, 'crelease', 'Release']]).map(insert(2, 3)), ...rows(135, 'lfo', 'Insert FX', [[0, 'cthresh', 'Threshold'], [1, 'cratio', 'Ratio'], [2, 'cgain', 'Makeup gain']]).map(insert(2)),
  ...rows(138, 'lfo', 'Insert FX', [[0, 'dtype', 'Type', { options: list(['Overdrive', 'Distortion', 'Fuzz']) }], [1, 'ddepth', 'Depth'], [2, 'dpre', 'Pre gain'], [3, 'dpost', 'Post gain'], [4, 'dcut', 'High cutoff']]).map((p) => { const own = p.dynamic; return { ...p, dynamic: (d) => ({ ...own?.(d), hidden: d[120] !== 4 }) }; }),
  ...rows(146, 'lfo', 'Insert FX', [[0, 'bits', 'Bit depth', { max: 12, format: (v) => `${16 - v} bit` }], [1, 'srate', 'Sample rate', { format: (v) => `1/${v + 1}` }]]).map(insert(5)),
  ...upTo(16).flatMap((i) => [P(52 + i, `src${i + 1}`, `Source ${i + 1}`, 'Mod matrix', 'mod', { options: list(SOURCES), lineStart: !(i % 2), keepNext: true }), P(68 + i, `dst${i + 1}`, `Destination ${i + 1}`, 'Mod matrix', 'mod', { options: DESTS, keepNext: true }), P(84 + i, `amt${i + 1}`, `Amount ${i + 1}`, 'Mod matrix', 'mod', amount)]),
  ...effectRows(148, 'aux'), ...arpRows(178, 'aux', 'Arpeggiator'),
];
const flag = (offset, bit, key, label, group, section, options, invert = false) => ({ key, label, group, section, offset, options, control: options === OFF_ON1 ? 'switch' : 'list', get: (d) => ((d[offset] >> bit) & 1) ^ (invert ? 1 : 0), set: (d, v) => { const b = v ^ (invert ? 1 : 0); d[offset] = (d[offset] & ~(1 << bit)) | (b << bit); } });
const OFF_ON1 = [[0, 'Off'], [1, 'On']], FROM = [[0, 'Multi'], [1, 'Single']];
export const MULTI_SECTIONS = [...upTo(PARTS).map((p) => ({ key: `p${p}`, label: `Part ${p + 1}` })), { key: 'fx', label: 'Effects' }];
export const multiParams = () => [
  ...upTo(PARTS).flatMap((p) => {
    const s = `p${p}`, k = (x) => `${s}${x}`, o = 13 + 20 * p;
    return [
      P(9 + p, k('on'), 'Enable', 'Part', s, on), P(o, k('bank'), 'Bank', 'Part', s, { options: list(['A (factory)', 'B (factory)', 'C', 'D']) }), P(o + 1, k('prog'), 'Program', 'Part', s, stored('single', o)),
      P(o + 14, k('ch'), 'MIDI channel', 'Part', s, { options: [[0, 'Global'], ...upTo(16).map((i) => [i + 1, String(i + 1)])] }),
      ...rows(o + 15, s, 'Range', [[0, k('klow'), 'Lowest key', { format: note }], [1, k('khigh'), 'Highest key', { format: note }], [2, k('vlow'), 'Lowest velocity'], [3, k('vhigh'), 'Highest velocity']]),
      ...['Pitch bend', 'Mod wheel', 'Sustain', 'Expression', 'Keyboard', 'MIDI in'].map((x, i) => flag(o + 19, i, k(`c${i}`), x, 'Control', s, OFF_ON1)),
      flag(p, 1, k('fromv'), 'Voice settings of', 'Voice', s, FROM), ...voiceRows(o + 2, s, 'Voice', s), flag(p, 0, k('fromc'), 'Channel settings of', 'Channel', s, FROM), ...channelRows(o + 8, s, 'Channel', s).map((x) => ({ ...x, relayout: undefined })),
      flag(p, 2, k('froma'), 'Arpeggiator settings of', 'Arpeggiator', s, FROM), ...arpRows(123 + 10 * p, s, 'Arpeggiator', s, 'part'),
    ];
  }),
  ...[['Aux FX 1', 4, 'src1'], ['Aux FX 2', 5, 'src2'], ['Master', 6, 'srcm']].map(([g, o, k]) => P(o, k, 'Settings of', g, 'fx', { options: list(['Multi', 'Part 1', 'Part 2', 'Part 3', 'Part 4']) })), ...effectRows(93, 'fx'),
];
const cc = { control: 'cc', help: 'The controller it sends' };
const wordAt = (i, x) => ({ offset: 2 * i, size: 2, littleEndian: true, get: (d) => d[2 * i] | (d[2 * i + 1] << 8), set: (d, v) => { d[2 * i] = v & 255; d[2 * i + 1] = v >> 8; }, ...x });
/** The global settings: the tempo needs more than seven bits, so each one is kept as two bytes here (low, high). */
export const globalParams = () => [
  ['octave', 'Octave', 'Keyboard', { options: upTo(7).map((i) => [61 + i, sign(i - 3)]) }], ['transpose', 'Transpose', 'Keyboard', { options: upTo(25).map((i) => [48 + i, sign(i - 12)]) }],
  ['tune', 'Master tune', 'Tuning and tempo', { min: 14, max: 114, format: (v) => `${sign(v - 64)} ct` }], ['tempo', 'Master tempo', 'Tuning and tempo', { min: 50, max: 300, control: 'number', format: (v) => `${v} BPM` }],
  ['channel', 'MIDI channel', 'MIDI', { options: upTo(16).map((i) => [i, String(i + 1)]) }], ['out', 'MIDI OUT socket', 'MIDI', { options: list(['USB', 'Keyboard']), help: 'What goes to the socket: the USB port or the keys' }], ['local', 'Local control', 'Keyboard', { options: list(['Off', 'On']) }],
  ['curve', 'Velocity curve', 'Keyboard', { options: list(['Low', 'Normal', 'High', 'Fixed']) }], ['fixed', 'Fixed velocity', 'Keyboard', { min: 1, max: 127 }],
  ['clockin', 'Receive clock', 'MIDI', { options: list(['Off', 'On', 'Auto']) }], ['clockout', 'Transmit clock', 'MIDI', { options: list(['Off', 'On/Arp', 'On/Always']) }],
  ['pcsingle', 'Program changes: Single', 'MIDI', on], ['pcmulti', 'Program changes: Multi', 'MIDI', on], ['arproute', 'Arpeggiator to', 'MIDI', { options: list(['Local + Keyboard', 'Local + MIDI']) }],
  ['ccsustain', 'Sustain pedal', 'Pedals and wheel', { ...cc, max: 134 }], ['ccexpr', 'Expression pedal', 'Pedals and wheel', { ...cc, max: 131 }], ['ccwheel', 'Mod wheel', 'Pedals and wheel', { ...cc, max: 131 }],
  ['usbrec', 'USB record: synth', 'Audio', on], ['monorec', 'Mono record', 'Audio', on],
].map(([key, label, group, x], i) => { const { get, ...rest } = x; const p = { key, label, group, section: 'global', ...wordAt(i, rest) }; if (rest.options) { p.control = 'list'; if (get) p.get = (d) => get([d[2 * i]], 0); } else { p.min ??= 0; p.max ??= 127; } if (rest.control === 'cc') { p.control = 'list'; p.options = upTo(rest.max + 1).map((n) => [n, n > 127 ? `Value ${n}` : `CC ${n}`]); } return p; });

// ------------------------------------------------------------------ start data (ours: not a program of the unit)
export const nameAt = (d, o) => String.fromCharCode(...d.slice(o, o + 10).map((c) => (c > 31 && c < 127 ? c : 32))).trimEnd();
export const putName = (d, o, s) => { for (let i = 0; i < 10; i++) d[o + i] = (String(s ?? '').charCodeAt(i) || 32) & 127; };
const fill = (d, l) => { for (const [o, ...v] of l) d.set(v, o); return d; };
const FX = [0, 0, 40, 0, 0, 40, 50, 0, 0, 0, 64, 64, 0, 0, 40, 0, 0, 127, 40, 30, 40, 30, 40, 90, 40, 64, 64, 64, 90, 64], ARP = [0, 0, 0, 0, 0, 0, 1, 0, 0, 60];
export function initSingle() {
  const d = fill(new Uint8Array(SINGLE), [[4, 0, 0, 60, 127, 20], [9, 0, 0, 60, 64, 20], [14, 0, 0, 60, 64, 20], [21, 66], [27, 64, 64], [30, 64, 64], [34, 64, 64], [37, 0, 70], [42, 0, 70], [47, 0, 70], [84, ...Array(16).fill(64)], [100, 100], [105, 4, 127, 0, 0, 64, 64, 0, 0, 2, 20, 100, 64, 127, 0, 0, 0, 40, 64, 90, 64], [126, 70], [131, 0, 64], [144, 64], [148, ...FX], [178, ...ARP]]); putName(d, 188, 'Init'); return d;
}
export function initMulti() { const d = new Uint8Array(MULTI); for (let p = 0; p < PARTS; p++) { d[p] = 7; d[9 + p] = p ? 0 : 127; d.set([2, p, 64, 64, 0, 0, 2, 20, 100, 64, 127, 0, 0, 0, 0, 0, 127, 0, 127, 63], 13 + 20 * p); d.set(ARP, 123 + 10 * p); } d.set(FX, 93); putName(d, 163, 'Init'); return d; }
export function initHeader() { const d = u8([...ARP, ...Array(10).fill(32)]); d[0] = 127; d[2] = 1; putName(d, 10, 'Init'); return d; }
export function initGlobals() { const d = new Uint8Array(2 * GLOBALS); [64, 60, 64, 120, 0, 0, 1, 1, 100, 2, 0, 127, 127, 0, 64, 11, 1, 127, 0].forEach((v, i) => { d[2 * i] = v & 255; d[2 * i + 1] = v >> 8; }); return d; }

// ------------------------------------------------------------------ control changes and NRPNs
/** Control changes of the unit's MIDI table: the byte of the Single Program that each one sets. */
export const CCS = { 3: 106, 5: 1, 7: 115, 9: 109, 10: 116, 14: 43, 15: 42, 16: 46, 17: 45, 18: 44, 19: 117, 20: 9, 21: 10, 22: 11, 23: 12, 24: 13, 25: 14, 26: 15, 27: 16, 28: 5, 29: 27, 30: 30, 31: 34, 35: 107, 41: 110, 49: 25, 50: 23, 51: 22, 52: 19, 53: 20, 54: 103, 55: 104, 56: 100, 57: 101, 58: 102, 60: 21, 61: 28, 62: 31, 63: 35, 70: 105, 71: 108, 72: 8, 73: 4, 74: 106, 75: 6, 76: 17, 77: 18, 79: 7, 84: 48, 85: 47, 86: 38, 87: 37, 88: 41, 89: 40, 90: 39, 91: 118, 93: 119, ...Object.fromEntries(upTo(16).map((i) => [103 + i, 84 + i])) };
/** Switches that have an NRPN but no known place in the program: [key, label, number (0: control change 65), value for on, off]. */
export const SWITCHES = [['sync2', 'Osc 2 sync', 0x17d, 127, 0], ['sync3', 'Osc 3 sync', 0x17e, 127, 0], ['shape', 'Waveshape', 0x17f, 127, 0], ['key1', 'Osc 1 keytrack', 0x165, 0, 127], ['key2', 'Osc 2 keytrack', 0x166, 0, 127], ['key3', 'Osc 3 keytrack', 0x167, 0, 127], ['glide', 'Glide', 0, 127, 0], ['gtime', 'Glide by time, not rate', 0x164, 127, 0]];
export const switchMessages = (n, v, ch) => (n ? [[0xb0 | ch, 99, n >> 7], [0xb0 | ch, 98, n & 127], [0xb0 | ch, 6, v]] : [[0xb0 | ch, 65, v]]);
