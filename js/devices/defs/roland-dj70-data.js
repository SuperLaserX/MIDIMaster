// The memory of the Roland DJ-70 (OS 1.04) and DJ-70 MkII (OS 1.02): objects, parameters and new records. Every byte and every
// text was read from their own programs (80C196KB) run in an emulator (tools/roland/dj70); docs/devices/roland-dj70.md.
//
// SysEx address = 2 x the byte's place in this map (bytes go as two nibbles, high first):
//   0000 volume name, 16 bytes          18000 samples, 512 x 48        100000 performance extension, 64 x 256
//   2000 performances, 64 x 256         104000 phrase memory (RPS), 12 KB
//   8000 patches, 128 x 256             10000 partials, 255 x 128
import { byteName } from '../generic/namefield.js';

export const range = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i));
export const PERFS = 64, PATCHES = 128, PARTIALS = 255, SAMPLES = 512, PARTS = 31, KEYS = 88, LOWKEY = 21, SEGMENT = 0x1200, WAVE_AT = 0x600000;
export const PERF = 512, PATCH = 256, PARTIAL = 128, SAMPLE = 48, PHRASES = 0x3000, NAMELEN = 16, EXT = 256;
export const REGION = {
  volume: { at: 0, size: 16, count: 1 }, perf: { at: 0x2000, size: 256, count: PERFS }, patch: { at: 0x8000, size: PATCH, count: PATCHES },
  partial: { at: 0x10000, size: PARTIAL, count: PARTIALS }, sample: { at: 0x18000, size: SAMPLE, count: SAMPLES },
  ext: { at: 0x100000, size: EXT, count: PERFS }, phrases: { at: 0x104000, size: PHRASES, count: 1 },
};
export const EMPTY = '-- empty --';

// ------------------------------------------------------------------ names
// 16 characters: three letters for a group (blank in a new name), ":" and the 12 that the pages show. The group is seen only where a
// name is typed. Here a name without a group is its 12 characters, one with a group "BAS:Slap".
const N = byteName({ at: 0, length: NAMELEN }), GROUP = 4;
export const nameOf = (d) => { if (isEmpty(d)) return ''; const t = N.get(d); return t.startsWith('   :') ? t.slice(GROUP) : t; };
export const isEmpty = (d) => d[0] === 0x7f;
export const putName = (d, t) => { const own = [...String(t)].filter((c) => c >= ' ' && c <= '~').join(''), s = (own[GROUP - 1] === ':' ? own : `   :${own}`).slice(0, NAMELEN).padEnd(NAMELEN); for (let i = 0; i < NAMELEN; i++) d[i] = s.charCodeAt(i); return d; };

/** The two parts of a name as they are typed: [first byte, length]. The other part stays as it is. */
const PARTS_OF_NAME = { name: [GROUP, NAMELEN - GROUP], group: [0, GROUP - 1] };
export const partOf = (d, k) => { const [at, n] = PARTS_OF_NAME[k]; return isEmpty(d) ? '' : String.fromCharCode(...d.subarray(at, at + n)).trimEnd(); };
export const putPart = (d, k, t) => { const [at, n] = PARTS_OF_NAME[k], s = String(t).slice(0, n).padEnd(n); if (isEmpty(d)) putName(d, ''); for (let i = 0; i < n; i++) d[at + i] = s.charCodeAt(i); if (k === 'group') d[GROUP - 1] = 58; return d; };

// ------------------------------------------------------------------ texts
const NOTES = ['C_', 'C#', 'D_', 'D#', 'E_', 'F_', 'F#', 'G_', 'G#', 'A_', 'A#', 'B_'];
/** The unit's own key names: C_4 is note 60. */
export const keyName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 1 < 0 ? '' : Math.floor(n / 12) - 1}`;
export const signed = (v) => (v > 0 ? `+${v}` : String(v)), pan = (v) => (v < 0 ? `L${-v}` : v > 0 ? `R${v}` : '0');
export const list = (...l) => l.map((t, i) => [i, t]), keys = (lo, hi) => range(hi - lo + 1, (i) => [lo + i, keyName(lo + i)]);
export const PLAY_MODES = ['Fwd', 'Fw+R', '1Sht', 'Fw+1', 'Alt', 'Rv+1', 'Rv', 'Smpl'], LOOPS = ['Forward', 'Fwd+R', 'OneShot', 'Fwd+One', 'Alt', 'Rev One', 'Rev'];
const WAVES = ['Sin', 'Tri', 'Saw Up', 'Saw Dwn', 'Square', 'Random', 'Bnd Up', 'Bnd Dwn'];
export const ASSIGN = ['Poly', 'Mono', ...range(16, (i) => `Exc${String(i + 1).padStart(2)}`)];
const FOLLOW = range(33, (i) => { const v = i - 16; return [v, v === 0 ? 'Off' : v === 8 ? 'Norm' : `${v < 0 ? '-' : ''}${Math.abs(v)}/8`]; });
export const PANS = [...range(65, (i) => [i - 32, pan(i - 32)]), [33, 'Rnd'], [34, 'Ky+'], [35, 'Ky-']];

/** A list of numbered objects with the names read so far; off: the value for none. */
export const numbered = (ctx, key, count, off = 255) => ({ options: [...(off === null ? [] : [[off, 'Off']]), ...range(count, (i) => { const n = ctx?.names?.[key]?.get?.(`0:${i}`); return [i, n === undefined ? String(i + 1) : `${i + 1}: ${n || EMPTY}`]; })] });

// ------------------------------------------------------------------ parameters
export const make = (section) => (group, offset, key, label, more = {}) => ({ key, label, group, offset, size: 1, min: 0, max: 127, ...(section ? { section } : {}), ...more });
export const sg = (n, more = {}) => ({ signed: true, min: -n, max: n, format: signed, ...more }), help = (t) => ({ help: t });

function patchParams() {
  const P = make('common'), C = make('ctrl'), K = make('keys'), out = [
    P('Patch', 0x13, 'level', 'Patch level'), P('Patch', 0x12, 'pan', 'Pan', { signed: true, min: -32, max: 32, format: pan }), P('Patch', 0x15, 'priority', 'Priority', { options: list('Off', 'On'), ...help('On: its voices are the last to be taken') }),
    P('Patch', 0x10, 'program', 'Program number', { options: range(128, (i) => [i, String(i + 1)]), ...help('The program change that puts this patch into a part') }), P('Patch', 0x1e, 'analog', 'Analog feel'),
    P('Pitch', 0x18, 'octave', 'Octave shift', sg(2)), P('Pitch', 0x19, 'coarse', 'Coarse tuning', sg(48)), P('Pitch', 0x1a, 'fine', 'Fine tuning', sg(50)), P('Pitch', 0xf8, 'pitchMode', 'Pitch mode', { options: list('S-750/770', 'DJ-70') }),
    P('Offsets for all partials', 0x16, 'cutoff', 'Cutoff offset', sg(63)), P('Offsets for all partials', 0x17, 'velSens', 'Velocity sens offset', sg(63)),
    P('Pads and scratch wheel', 0xfa, 'padKey', 'Pad key', { options: keys(36, 96) }), P('Pads and scratch wheel', 0xf9, 'scratchKey', 'Scratch key', { options: keys(36, 96) }), P('Pads and scratch wheel', 0xfb, 'scratchSens', 'Scratch sens', { max: 100 }),
    C('Sample mix table', 0x1b, 'smtCtrl', 'SMT controller', { options: [[255, 'Off'], [0, 'Bend'], [1, 'A.T'], [2, 'Mod'], [3, 'Ctrl']], ...help('What moves between the four samples of a partial besides velocity') }), C('Sample mix table', 0x1c, 'smtSens', 'SMT sens', sg(63)),
    C('Bender', 0xe0, 'bendUp', 'Bend up', { max: 48 }), C('Bender', 0xe1, 'bendDown', 'Bend down', { max: 48 }), C('Bender', 0xe2, 'bendTva', 'Bend to TVA', sg(63)), C('Bender', 0xe3, 'bendTvf', 'Bend to TVF', sg(63)),
    C('Aftertouch', 0xe4, 'atPitch', 'Aftertouch to pitch', sg(48)), C('Aftertouch', 0xe5, 'atTva', 'Aftertouch to TVA', sg(63)), C('Aftertouch', 0xe6, 'atTvf', 'Aftertouch to TVF', sg(63)), C('Aftertouch', 0xe7, 'atRate', 'Aftertouch to LFO rate', sg(63)),
    C('Aftertouch', 0xe8, 'atLfoPitch', 'Aftertouch to LFO pitch', sg(63)), C('Aftertouch', 0xe9, 'atLfoTva', 'Aftertouch to LFO TVA', sg(63)), C('Aftertouch', 0xea, 'atLfoTvf', 'Aftertouch to LFO TVF', sg(63)),
    C('Modulation', 0xeb, 'modRate', 'Modulation to LFO rate', sg(63)), C('Modulation', 0xec, 'modLfoPitch', 'Modulation to LFO pitch', sg(63)), C('Modulation', 0xed, 'modLfoTva', 'Modulation to LFO TVA', sg(63)), C('Modulation', 0xee, 'modLfoTvf', 'Modulation to LFO TVF', sg(63)),
    C('Other controller', 0xf0, 'ctrl', 'Controller number', { max: 95, control: 'cc' }), C('Other controller', 0xf1, 'ctrlPitch', 'Controller to pitch', sg(48)), C('Other controller', 0xf2, 'ctrlTva', 'Controller to TVA', sg(63)), C('Other controller', 0xf3, 'ctrlTvf', 'Controller to TVF', sg(63)),
    C('Other controller', 0xf4, 'ctrlRate', 'Controller to LFO rate', sg(63)), C('Other controller', 0xf5, 'ctrlLfoPitch', 'Controller to LFO pitch', sg(63)), C('Other controller', 0xf6, 'ctrlLfoTva', 'Controller to LFO TVA', sg(63)), C('Other controller', 0xf7, 'ctrlLfoTvf', 'Controller to LFO TVF', sg(63)),
  ];
  for (let k = 0; k < KEYS; k++) {
    const n = LOWKEY + k, g = n < 24 ? 'A_0 to B_0' : n === 108 ? 'C_8' : `Octave ${Math.floor(n / 12) - 1}`;
    out.push(K(g, 0x20 + k, `partial${k}`, `${keyName(n)} partial`, { max: 255, dynamic: (_d, ctx) => numbered(ctx, 'partial', PARTIALS), ...numbered(null, 'partial', PARTIALS), generator: false }), K(g, 0x80 + k, `assign${k}`, `${keyName(n)} assign`, { options: ASSIGN.map((t, i) => [i, t]), generator: false, ...help('Exc: keys with the same number cut each other off') }));
  }
  return out;
}

export const blockAt = (i) => 0x10 * (i + 1);
const word = (o) => ({ get: (d) => { const v = d[o] | (d[o + 1] << 8); return v < SAMPLES ? v : 0xffff; }, set: (d, v) => { d[o] = v & 255; d[o + 1] = v >> 8; }, bytes: [o, 2] });
function partialParams() {
  const S = make('smt'), F = make('tvf'), A = make('tva'), L = make('lfo'), out = [];
  range(4).forEach((i) => {
    const o = blockAt(i), g = `Sample ${i + 1}`, k = (t) => `${t}${i + 1}`;
    out.push(S(g, o, k('sample'), 'Sample', { ...word(o), max: 0xffff, dynamic: (_d, ctx) => numbered(ctx, 'sample', SAMPLES, 0xffff), ...numbered(null, 'sample', SAMPLES, 0xffff), generator: false }), S(g, o + 3, k('sLevel'), 'Level'), S(g, o + 4, k('sPan'), 'Pan', { signed: true, min: -32, max: 35, options: PANS, ...help('Rnd: random. Ky+ and Ky-: by the key') }),
      S(g, o + 5, k('sCoarse'), 'Coarse tuning', sg(48)), S(g, o + 6, k('sFine'), 'Fine tuning', sg(50)), S(g, o + 2, k('sFollow'), 'Pitch key follow', { signed: true, min: -16, max: 16, options: FOLLOW, ...help('Norm: a half tone a key') }),
      S(g, o + 7, k('velLow'), 'Lowest velocity', { min: 1, max: 126 }), S(g, o + 9, k('velHigh'), 'Highest velocity', { min: 2 }), S(g, o + 8, k('fadeLow'), 'Fade below', { max: 125 }), S(g, o + 10, k('fadeHigh'), 'Fade above', { max: 125 }));
  });
  out.push(S('Partial', 0x1e, 'level', 'Partial level'), S('Partial', 0x2c, 'pan', 'Partial pan', { signed: true, min: -32, max: 35, options: PANS, ...help('Rnd: random. Ky+ and Ky-: by the key') }), S('Partial', 0x2d, 'coarse', 'Coarse tuning', sg(48)), S('Partial', 0x2e, 'fine', 'Fine tuning', sg(50)), S('Partial', 0x2f, 'velCtrl', 'SMT velocity control', { options: list('Off', 'On') }));
  const TF = 'Filter', TE = 'Filter envelope', AE = 'Amplifier envelope', time = (i) => help(`${i < 4 ? `Time to level ${i}` : 'Time after the key is let go'}`);
  out.push(F(TF, 0x4b, 'fMode', 'Filter mode', { options: [[255, 'Off'], [0, 'LPF'], [1, 'BPF'], [2, 'HPF']] }), F(TF, 0x4c, 'cutoff', 'Cutoff frequency'), F(TF, 0x4d, 'resonance', 'Resonance'), F(TF, 0x5f, 'fFollow', 'Cutoff key follow', sg(63)),
    F(TE, 0x5a, 'fDepth', 'Depth to cutoff', sg(63)), F(TE, 0x5b, 'fPitch', 'Depth to pitch', sg(63)), F(TE, 0x51, 'fVel', 'Velocity to depth', sg(63)), F(TE, 0x4e, 'fCurve', 'Velocity curve', { options: list('1', '2', '3', '4') }), F(TE, 0x4f, 'fCurveSens', 'Curve sens', sg(63)),
    ...range(4, (i) => F(TE, 0x56 + i, `fT${i + 1}`, `Time ${i + 1}`, time(i + 1))), ...range(4, (i) => F(TE, [0x53, 0x54, 0x55, 0x52][i], `fL${i + 1}`, `Level ${i + 1}`)),
    F(TE, 0x50, 'fTimeVel', 'Velocity to time', sg(63)), F(TE, 0x5d, 'fTimeKey', 'Key to time', sg(63)), F(TE, 0x5c, 'fPoint', 'Key follow point', { options: keys(21, 108) }),
    A(AE, 0x60, 'aCurve', 'Velocity curve', { options: list('1', '2', '3', '4') }), A(AE, 0x61, 'aCurveSens', 'Curve sens', sg(63)), A(AE, 0x6f, 'aFollow', 'Level key follow', sg(63)),
    ...range(4, (i) => A(AE, 0x67 + i, `aT${i + 1}`, `Time ${i + 1}`, time(i + 1))), ...range(3, (i) => A(AE, 0x64 + i, `aL${i + 1}`, `Level ${i + 1}`)),
    A(AE, 0x62, 'aTimeVel', 'Velocity to time', sg(63)), A(AE, 0x6d, 'aTimeKey', 'Key to time', sg(63)), A(AE, 0x6c, 'aPoint', 'Key follow point', { options: keys(21, 108) }),
    L('LFO', 0x70, 'wave', 'Waveform', { options: list(...WAVES) }), L('LFO', 0x71, 'rate', 'Rate'), L('LFO', 0x75, 'detune', 'Detune'), L('LFO', 0x72, 'sync', 'Key sync', { options: list('Off', 'On') }), L('LFO', 0x73, 'delay', 'Delay'), L('LFO', 0x74, 'delayKey', 'Delay key follow', { max: 63 }),
    L('Depths', 0x76, 'lfoPitch', 'Pitch', sg(63)), L('Depths', 0x77, 'lfoTvf', 'TVF', sg(63)), L('Depths', 0x78, 'lfoTva', 'TVA', sg(63)));
  return out;
}

const FILTERS = [['Program change', 0xe0], ['Pitch bend', 0xe2], ['Modulation', 0xe4], ['Hold', 0xe6], ['Volume', 0xea], ['Phase lock', 0xe8]];
export const bitOf = (at, ch) => [at + (ch >> 3), ch & 7], CURVE = ['-', '1', '2', '3', '4', '5', '6', '7'];
const AFTER = [[0, '-'], [1, 'C'], [2, 'P']]; // two bits: 0 1, 1 0, 1 1
function perfParams() {
  const out = [];
  for (let i = 0; i < PARTS; i++) {
    const P = make(`p${i + 1}`), s = `_${i + 1}`, e = EXT + i;
    out.push(P('Part', 0x10 + i, `patch${s}`, 'Patch', { max: 255, dynamic: (_d, ctx) => numbered(ctx, 'patch', PATCHES), ...numbered(null, 'patch', PATCHES) }),
      P('Part', e + 0xe0, `channel${s}`, 'MIDI channel', {
        options: [[0, '--'], ...range(16, (c) => [c + 1, String(c + 1)]), [17, 'Bs']], help: 'Bs: the Basic Channel of the unit. --: no MIDI',
        get: (d) => (d[e + 0xe0] & 0x80 ? Math.min(16, d[e + 0xe0] & 31) + 1 : 0), set: (d, v) => { d[e + 0xe0] = (d[e + 0xe0] & 0x40) | (v ? 0x80 | (v - 1) : 0); }, bytes: [e + 0xe0, 1],
      }),
      P('Part', e, `mode${s}`, 'Play mode', { bits: 4, options: PLAY_MODES.map((t, v) => [v, t]), help: 'Smpl: the loop mode of the sample' }), P('Part', e, `pad${s}`, 'Pad', { shift: 4, bits: 4, options: [[0, '-'], ...[...'ABCDEFGH'].map((t, v) => [v + 1, t])] }),
      P('Part', e + 0x40, `percent${s}`, 'Speed %', sg(15)), P('Part', e + 0xa0, `shift${s}`, 'Key shift', sg(99)),
      P('MIDI keys', 0x60 + i, `low${s}`, 'Lowest key', { options: keys(21, 108), help: 'L.P on the unit' }), P('MIDI keys', 0x80 + i, `high${s}`, 'Highest key', { options: keys(21, 108), help: 'U.P on the unit' }), P('MIDI keys', 0xa0 + i, `lowFade${s}`, 'Fade below', { max: 86, help: 'L.W on the unit, in keys' }), P('MIDI keys', 0xc0 + i, `highFade${s}`, 'Fade above', { max: 86, help: 'U.W on the unit, in keys' }),
      P('Own keyboard', e + 0xe0, `kbd${s}`, 'Keyboard', { shift: 6, bits: 1, options: [[0, '--'], [1, 'On']], help: 'Kb on the unit. On: its own keys play this part' }),
      P('Own keyboard', e + 0x60, `from${s}`, 'From key', { options: keys(36, 96), help: 'Limits on the unit' }), P('Own keyboard', e + 0x80, `to${s}`, 'To key', { options: keys(36, 96), help: 'Limits on the unit' }));
  }
  const M = make('filters');
  for (let c = 0; c < 16; c++) {
    const g = 'MIDI filter';
    for (const [label, at] of FILTERS) { const [o, bit] = bitOf(at, c); out.push(M(g, o, `f${at.toString(16)}_${c + 1}`, label, { shift: bit, bits: 1, options: [[0, '-'], [1, 'O']], generator: false })); }
    const [a, bit] = bitOf(0xec, c), b = a + 2;
    out.push(M(g, a, `at_${c + 1}`, 'Aftertouch', { options: AFTER, generator: false, help: 'C: channel aftertouch. P: polyphonic', get: (d) => ((d[a] >> bit) & 1 ? 1 + ((d[b] >> bit) & 1) : 0), set: (d, v) => { for (const [o, x] of [[a, v ? 1 : 0], [b, v === 1 ? 0 : 1]]) d[o] = (d[o] & ~(1 << bit)) | (x << bit); }, bytes: [a, 3] }), M(g, 0xf0 + c, `curve_${c + 1}`, 'Velocity curve', { options: list(...CURVE), generator: false }));
  }
  return out;
}

const w24 = (d, o) => d[o] | (d[o + 1] << 8) | (d[o + 2] << 16), put24 = (d, o, v) => { d[o] = v & 255; d[o + 1] = (v >> 8) & 255; d[o + 2] = (v >> 16) & 255; };
export const POINTS = { start: 0x10, loop: 0x14, end: 0x18, loop2: 0x1c, end2: 0x20 };
export const segOf = (d) => d[0x28] | (d[0x29] << 8), segsOf = (d) => d[0x2a] | (d[0x2b] << 8), wordsOf = (d) => segsOf(d) * SEGMENT;
export const RATES = [48000, 44100, 24000, 22050, 30000, 15000];
export const rateOf = (d) => RATES[d[0x2c]] ?? 44100;
/** The two rates more of an S-760. */
export const MORE_RATES = [...RATES, 32000, 16000];
/** The points of a sample record. from: the address of the first word of wave memory; key and last: what a new record holds; rates: by the code in it. */
export function sampleKit(from, { key: ownKey = 65, last = [0xb0, 4], rates = RATES } = {}) {
  const rateOf = (d) => rates[d[0x2c]] ?? 44100;
  const waveAt = (d) => from + segOf(d) * SEGMENT, pointOf = (d, k) => w24(d, POINTS[k] + 1) - waveAt(d), putPoint = (d, k, v) => put24(d, POINTS[k] + 1, waveAt(d) + v);
  /** The record for a sample at another place in wave memory: its points move with it. */
  function moveSample(d, unit) { const o = Uint8Array.from(d), p = Object.keys(POINTS).map((k) => [k, pointOf(d, k)]); o.set(unit.subarray(0x28, 0x2d), 0x28); for (const [k, v] of p) putPoint(o, k, v); return o; }
  /**
   * The record of a new sample of `words` words at segment seg, with the points the unit gives one that comes as a sample dump: loop end:
   * the word after the last one; the loop after the key is let go lies 10 words later, in silence. Without a loop: OneShot.
   */
  function initSample(name = 'INIT SAMPLE', words = SEGMENT, { seg = 0, rate = 44100, loop = null, key = ownKey } = {}) {
    const d = rec(SAMPLE, name), n = segmentsFor(words), code = rates.indexOf(rate), end = loop ? loop.end + 1 : words; d[0x28] = seg & 255; d[0x29] = seg >> 8; d[0x2a] = n & 255; d[0x2b] = n >> 8; d[0x2c] = code < 0 ? 1 : code; d[0x2d] = key; d.set(last, 0x2e);
    putPoint(d, 'start', 0); putPoint(d, 'loop', loop ? loop.start : 0); putPoint(d, 'end', end); putPoint(d, 'loop2', end + 10); putPoint(d, 'end2', end + 14); d[0x24] = loop ? (loop.alternate ? 4 : 0) : 2; return d;
  }
  /** Its first loop for a WAV file, or null. The words it plays. */
  function loopOf(d) { const start = pointOf(d, 'loop'), end = pointOf(d, 'end') - 1; return [0, 1, 3, 4].includes(d[0x24]) && start >= 0 && end > start && end < wordsOf(d) ? { start, end, ...(d[0x24] === 4 ? { alternate: true } : {}) } : null; }
  return { waveAt, pointOf, putPoint, moveSample, initSample, loopOf, rates, rateOf };
}
const OWN = sampleKit(WAVE_AT);
export const { waveAt, pointOf, putPoint, moveSample, initSample, loopOf, rates } = OWN;
export function sampleParams(bpm, { pointOf, putPoint, rateOf } = OWN) {
  const S = make(null), G = 'Points', point = (k, label, t) => S(G, POINTS[k] + 1, k, label, { max: 0x1fffff, input: 'number', size: 1, get: (d) => pointOf(d, k), set: (d, v) => putPoint(d, k, Math.max(0, Math.min(Math.max(0, wordsOf(d) - 1), v))), bytes: [POINTS[k] + 1, 3], ...help(t) }), fine = (k, key, label) => S(G, POINTS[k], key, label, { max: 255 });
  const fact = (key, label, f, t) => S('Sample', 0, key, label, { readOnly: true, get: () => 0, set: () => {}, options: [[0, '']], dynamic: (d) => ({ options: [[0, isEmpty(d) ? '-' : f(d)]] }), ...help(t) });
  return [
    S('Sample', 0x2d, 'key', 'Original key', { options: keys(21, 108) }), fact('rate', 'Sampling rate', (d) => `${rateOf(d) / 1000} kHz`, 'Set when it was recorded'), fact('size', 'Memory', (d) => `${wordsOf(d).toLocaleString('en')} words`, `In blocks of ${SEGMENT.toLocaleString('en')} words`), fact('time', 'Lasts', (d) => `${(Math.max(pointOf(d, 'end'), pointOf(d, 'end2')) / rateOf(d)).toFixed(2)} s`, 'At its original key'),
    S('Sample', 0x24, 'mode', 'Loop mode', { options: LOOPS.map((t, i) => [i, t]) }),
    ...(bpm ? [S('Tempo', 0x25, 'bpmOn', 'BPM', { options: list('Off', 'On'), ...help('On: the sample follows the tempo of the unit') }), S('Tempo', 0x2e, 'bpm', 'BPM value', { min: 500, max: 2500, size: 2, littleEndian: true, format: (v) => (v / 10).toFixed(1) })] : []),
    point('start', 'Start', 'In words from the start of the sample'), point('loop', 'Loop start', 'The loop while the key is down'), fine('loop', 'loopFine', 'Loop fine'), point('end', 'Loop end', 'The word after the last one of the loop'), S(G, 0x26, 'tune', 'Loop tuning', sg(50)),
    point('loop2', 'Release loop start', 'The loop after the key is let go'), fine('loop2', 'loop2Fine', 'Release loop fine'), point('end2', 'Release loop end', 'The word after the last one of this loop'), S(G, 0x27, 'tune2', 'Release loop tuning', sg(50)),
  ];
}

/** Pads A-H of the phrase sequencer; the recorded phrases are the rest of this memory. */
const PAD_AT = 0x252;
function phraseParams(bpm) {
  const A = make(null), G = 'Phrase sequencer', noteText = (n) => `${NOTES[n % 12]}${n < 12 ? '' : Math.floor(n / 12) - 1} (${n})`, notes = range(119, (n) => [n, noteText(n)]);
  const out = [A(G, 0x26a, 'on', 'RPS', { shift: 7, bits: 1, options: list('Off', 'On') }), A(G, 0x26a, 'recKey', 'Record starts with a key', { shift: 6, bits: 1, options: list('Off', 'On') }), A(G, 0x26a, 'perf', 'Performance', { bits: 6, max: 63, dynamic: (_d, ctx) => numbered(ctx, 'perf', PERFS, null), ...numbered(null, 'perf', PERFS, null) }), A(G, 0x26b, 'stopKey', 'Stop by key', { options: notes }),
    ...(bpm ? [A(G, 0x276, 'bpm', 'BPM', { min: 500, max: 2500, size: 2, get: (d) => (d[0x276] | (d[0x277] << 8)) || 1200, set: (d, v) => { d[0x276] = v & 255; d[0x277] = v >> 8; }, bytes: [0x276, 2], format: (v) => (v / 10).toFixed(1) })] : [])];
  for (let i = 0; i < 8; i++) {
    const o = PAD_AT + 3 * i, g = `Pad ${'ABCDEFGH'[i]}`, k = (t) => `${t}${i + 1}`;
    out.push(A(g, o, k('type'), 'Type', { shift: 2, bits: 1, options: list('Trk', 'Cmd') }),
      A(g, o + 1, k('play'), 'Played by', { max: 129, options: [[129, 'Off'], [128, 'Strt/Stp'], ...notes], help: 'Strt/Stp: the START/STOP button. A key: that key plays the phrase', get: (d) => (d[o] & 0x20 ? (d[o + 1] & 0x80 ? 128 : Math.min(118, d[o + 1])) : 129), set: (d, v) => { if (v === 129) d[o] &= ~0x20; else { d[o] |= 0x20; d[o + 1] = v; } }, bytes: [o, 2] }),
      A(g, o, k('mode'), 'Mode', { bits: 2, options: list('1Shot', 'Loop', 'Quick1', 'QuickL') }), A(g, 0x26d + i, k('shift'), 'Key shift', sg(99)),
      A(g, o + 2, k('out'), 'Plays part', { options: [[128, 'Kbd'], ...range(PARTS, (n) => [n, `Part ${n + 1}`])], help: 'Kbd: the parts the keyboard plays' }));
  }
  return out;
}

export const PATCH_PARAMS = patchParams(), PARTIAL_PARAMS = partialParams(), PERF_PARAMS = perfParams(), SAMPLE_PARAMS = { true: sampleParams(true), false: sampleParams(false) }, PHRASE_PARAMS = { true: phraseParams(true), false: phraseParams(false) };

// ------------------------------------------------------------------ new records, as the unit's own empty ones
const hex = (t) => t.split(/\s+/).filter(Boolean).map((x) => parseInt(x, 16));
export const rec = (size, name, ...l) => { const d = new Uint8Array(size); for (const [at, v, n = 1] of l) { const b = typeof v === 'string' ? hex(v) : [v]; for (let i = 0; i < n; i++) d.set(b, at + i * b.length); } return name === null ? d.fill(0x7f, 0, 1) : putName(d, name); };
export const initPerf = (name = 'INIT PERF') => rec(PERF, name, [0x10, 0xff, 32], [0x30, '10 32 54 76 98 ba dc fe'], [0x40, 0xff, 16], [0x50, 0x7f, 16], [0x60, 0x15, 32], [0x80, 0x6c, 32], [0xe0, 0xff, 8], [0xea, 0xff, 4], [0x160, 0x24, 32], [0x180, 0x60, 32], [0x1e0, 0xd0, 32]);
/** Each list of a performance has a 32nd place that no page shows: the unit keeps a copy of a part there. As in a new one here. */
const SPARE = [0x2f, 0x3f, 0x5f, 0x7f, 0x9f, 0xbf, 0xdf, ...range(8, (i) => EXT + 0x1f + 32 * i)], NEW_PERF = initPerf();
export const tidyPerf = (d) => { for (const i of SPARE) if (i < d.length) d[i] = NEW_PERF[i]; return d; };
/**
 * All performances from one answer. The programs of both models take what follows its first 128 bytes from 8 KB further on (or back): `whole`
 * is the answer as it is labelled, `second` the 128 bytes at 2000h asked for alone. Another program may do it right: then they agree.
 */
export function unfoldPerfs(whole, second) {
  const F = 0x2000, at = (o) => whole.subarray(o, o + 128), eq = (a, b) => a.every((v, i) => v === b[i]); if (eq(at(F), second) && !eq(at(0), second)) return whole;
  const o = new Uint8Array(whole.length); for (let i = 0; i < o.length; i++) o[i] = i < 128 ? whole[i] : i >= F && i < F + 128 ? second[i - F] : whole[i ^ F]; return o;
}
export const initPatch = (name = 'INIT PATCH', sens = 100) => rec(PATCH, name, [0x10, '00 7f 00 7f 06 00 00 00 00 00 00 ff'], [0x20, 0xff, 88], [0xe0, '02 02'], [0xe8, 0x23], [0xec, 0x1e], [0xf0, 0x02], [0xf9, '41 41'], [0xfb, sens]);
export const initPartial = (name = 'INIT PARTIAL') => rec(PARTIAL, name, ...range(4, (i) => [blockAt(i), 'ff ff 08 7f 00 00 00 01 00 7f 00']), [0x1d, '7f 7f ff'], [0x2f, 0x01], [0x4b, 'ff 7f 00 01 00'], [0x53, '7f 7f 7f 00 0a 0a 00 3f 00 3c'], [0x60, '01 00 00 00 7f 7f 7f 01 0a 0a 0a 00 3c'], [0x71, '66 01']);
export const AFTER_END = 16; // words that follow the last one played
export const segmentsFor = (words) => Math.max(1, Math.ceil(words / SEGMENT));

/** Empty phrase memory: blocks: how many the model has (60 in the MkII, 44 in the DJ-70). */
export function initPhrases(blocks) {
  const d = new Uint8Array(PHRASES).fill(0xfe); for (let i = 0; i <= blocks; i++) d[0x200 + i] = blocks - i; for (let i = 0; i < 8; i++) { d[0x240 + 2 * i] = (i * 0x40) & 255; d[0x241 + 2 * i] = 0x40 + (i >> 2); d.set([0x20, 0x80, 0x80], PAD_AT + 3 * i); }
  d[0x250] = blocks; d[0x251] = 0x42; d.set([0xc0, 0x48, 0x10, 0, 0, 0, 0, 0, 0, 0, 0], 0x26a); if (blocks > 44) d.fill(0, 0x275, 0x278); return d;
}
/** Which model a phrase memory is from: its number of blocks. */
export const blocksOf = (d) => (d[0x23c] === 0xfe && d[0x22d] === 0xfe ? 44 : 60);
/** MkII: SysEx reaches 44 of its 60 blocks. true: phrases lie in the others, so what was read is not all of them. */
export const beyond = (d) => { if (blocksOf(d) === 44) return false; const free = new Set(d.subarray(0x200, 0x201 + Math.min(60, d[0x250]))); return range(17, (i) => 44 + i).some((n) => !free.has(n)); };
