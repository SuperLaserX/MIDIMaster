// The memory of the Roland SP-700 (OS 1.12): objects, parameters and new records. Every byte and every text was read from its own
// program (80C196KB) run in an emulator (tools/roland/sp700); docs/devices/roland-sp700.md. Patches, partials and samples are those of
// the DJ-70 (roland-dj70-data.js) with more settings; performances have 32 parts and the equalizer of the outputs.
//
// SysEx address = 2 x the byte's place in this map (bytes go as two nibbles, high first):
//   0000 volume name, 16 bytes       8000 patches, 128 x 256      1E000 mark sets             1FC00 names of the user templates, 10 x 17
//   2000 performances, 64 x 256     10000 partials, 255 x 128     1E800 quick load lists      1FCAA preset templates, 10 x 39
//   6000 their second part, 64 x 128  18000 samples, 512 x 48     1F800 volume IDs, 200 x 3   1FE30 user templates, 10 x 39
import * as B from './roland-dj70-data.js';

const { range, make, sg, list, bitOf, keyName, pan, rec, numbered, help } = B;
export const PERFS = 64, PATCHES = 128, PARTIALS = 255, SAMPLES = 512, PARTS = 32, OUTS = 8, TEMPLATES = 10;
export const MAIN = 256, EXT = 128, PERF = MAIN + EXT, PATCH = 256, PARTIAL = 128, SAMPLE = 48, NAMELEN = 16, TNAME = 17, TDATA = 39, TEMPLATE = TNAME + TDATA;
export const REGION = {
  volume: { at: 0, size: NAMELEN, count: 1 }, perf: { at: 0x2000, size: MAIN, count: PERFS }, ext: { at: 0x6000, size: EXT, count: PERFS }, patch: { at: 0x8000, size: PATCH, count: PATCHES },
  partial: { at: 0x10000, size: PARTIAL, count: PARTIALS }, sample: { at: 0x18000, size: SAMPLE, count: SAMPLES }, marks: { at: 0x1e000, size: 0x516, count: 1 }, quick: { at: 0x1e800, size: 0x856, count: 1 },
  ids: { at: 0x1f800, size: 0x25c, count: 1 }, tname: { at: 0x1fc00, size: TNAME, count: TEMPLATES }, preset: { at: 0x1fcaa, size: TDATA, count: TEMPLATES }, tdata: { at: 0x1fe30, size: TDATA, count: TEMPLATES },
};
/** Wave memory starts at 0 here. */
export const KIT = B.sampleKit(0, { key: 60, last: [0, 0] });

// ------------------------------------------------------------------ parameters
const OUT = ['A', 'B', 'C', 'D', '1', '2', '3', '4', '5', '6', '7', '8'], PASS = '-P-';
/** An output is kept three times, as the unit's dial sets it: the last byte tells which, the two others are for programs with fewer outputs. */
function output(group, where, keyOf) {
  const [six, eight, own] = where, patch = keyOf === 'patch', at = Math.min(...where), n = Math.max(...where) - at + 1;
  return {
    options: (patch ? [...OUT, PASS] : OUT).map((t, i) => [i, t]), get: (d) => Math.min(d[own], patch ? 12 : 11), bytes: [at, n],
    set: (d, v) => { d[own] = v; d[eight] = v < 4 ? 255 : v - 4; d[six] = v < 4 ? 255 : v < 10 ? v - 4 : v === 12 ? 6 : 255; }, ...help(patch ? `A to D: pairs. ${PASS}: each partial has its own output` : 'A to D: pairs of outputs. Used when the patch is set to -P-'),
  };
}
const P = make('common'), C = make('ctrl'), OFF = 'Offsets for all partials', DJ_ONLY = ['pitchMode', 'padKey', 'scratchKey', 'scratchSens'];
const after = (l, key, ...more) => { const i = l.findIndex((p) => p.key === key); return [...l.slice(0, i + 1), ...more, ...l.slice(i + 1)]; };
function patchParams() {
  let l = B.PATCH_PARAMS.filter((p) => !DJ_ONLY.includes(p.key)); l = after(l, 'pan', P('Patch', 0x1f, 'out', 'Output', output('Patch', [0x14, 0x1d, 0x1f], 'patch')));
  l = after(l, 'cutoff', P(OFF, 0xef, 'resonance', 'Resonance offset', sg(63))); l = after(l, 'velSens', P(OFF, 0xf8, 'attack', 'Attack offset', sg(63)), P(OFF, 0xf9, 'release', 'Release offset', sg(63)));
  l = after(l, 'atLfoTvf', C('Aftertouch', 0xfa, 'atLfoPan', 'Aftertouch to LFO pan', sg(63))); l = after(l, 'modLfoTvf', C('Modulation', 0xfb, 'modLfoPan', 'Modulation to LFO pan', sg(63)));
  return after(l, 'ctrlLfoTvf', C('Other controller', 0xfc, 'ctrlLfoPan', 'Controller to LFO pan', sg(63)));
}
const S = make('smt'), F = make('tvf'), A = make('tva'), L = make('lfo'), PANS = [...B.PANS, [36, 'LF+'], [37, 'LF-'], [38, 'Alt']], PAN_HELP = 'Rnd: random. Ky+ and Ky-: by the key. LF+ and LF-: by the LFO. Alt: left and right in turn', WAVES = ['Sin', 'Tri', 'SwUP', 'SwDW', 'Squ', 'Rnd', 'B.UP', 'B.DW'].map((t, i) => [i, t]);
function partialParams() {
  let l = B.PARTIAL_PARAMS.map((p) => (p.key === 'pan' || /^sPan\d$/.test(p.key) ? { ...p, max: 38, options: PANS, help: PAN_HELP } : p.key === 'wave' ? { ...p, options: WAVES } : p));
  l = after(l, 'pan', S('Partial', 0x3c, 'out', 'Output', output('Partial', [0x1f, 0x1c, 0x3c], 'partial')));
  l = after(l, 'fTimeKey', F('Filter envelope', 0x7a, 'fRelVel', 'Release velocity to time', sg(63))); l = after(l, 'aTimeKey', A('Amplifier envelope', 0x7b, 'aRelVel', 'Release velocity to time', sg(63)));
  return after(l, 'lfoTva', L('Depths', 0x79, 'lfoPan', 'Pan', sg(63)));
}
export const PATCH_PARAMS = patchParams(), PARTIAL_PARAMS = partialParams(), SAMPLE_PARAMS = B.sampleParams(false, KIT).map((p) => (/^tune2?$/.test(p.key) ? { ...p, help: 'Kept with the sample. The SP-700 does not play it' } : p));

const FILTERS = [['Program change', 0xe0], ['Pitch bend', 0xe2], ['Modulation', 0xe4], ['Hold', 0xe6], ['Volume', 0xea], ['Phase lock', 0xe8]], CURVE = ['-', '1', '2', '3', '4', '5', '6', '7'];
export const HIGH = ['750', '1.0K', '1.3K', '1.5K', '1.8K', '2.0K', '2.3K', '2.5K', '3.0K', '3.5K', '4.0K', '5.0K', '6.0K', '7.0K', '8.0K', '9.0K', '10K', '11K', '12K', '13K', '14K', '15K', '16K', '17K', '18K'];
export const LOW = ['16', '20', '24', '28', '32', '36', '40', '48', '56', '64', '72', '80', '120', '160', '200', '240', '280', '320', '360', '400', '440', '480', '520', '560', '600'];
function perfParams() {
  const out = [], keys = range(88, (i) => [21 + i, keyName(21 + i)]);
  for (let i = 0; i < PARTS; i++) {
    const Q = make(`p${i + 1}`), s = `_${i + 1}`, nib = 0x30 + (i >> 1), hi = (i & 1) * 4;
    out.push(Q('Part', 0x10 + i, `patch${s}`, 'Patch', { max: 255, dynamic: (_d, ctx) => numbered(ctx, 'patch', PATCHES), ...numbered(null, 'patch', PATCHES) }),
      Q('Part', 0x40 + i, `channel${s}`, 'MIDI channel', { options: [[0, '-'], ...range(16, (c) => [c + 1, String(c + 1)])], help: '-: no MIDI', get: (d) => (d[0x40 + i] & 0x80 ? ((d[nib] >> hi) & 15) + 1 : 0), set: (d, v) => { d[0x40 + i] = (d[0x40 + i] & 0x7f) | (v ? 0x80 : 0); if (v) d[nib] = (d[nib] & (0xf0 >> hi)) | ((v - 1) << hi); }, bytes: [nib, 0x40 + i - nib + 1] }),
      Q('Part', 0x40 + i, `level${s}`, 'Level', { bits: 7 }), Q('Part', MAIN + 0x40 + i, `pan${s}`, 'Pan', { signed: true, min: -32, max: 32, format: pan }),
      Q('Part', MAIN + 0x20 + i, `out${s}`, 'Output', { options: [...OUT.map((t, v) => [v, t]), [255, PASS]], max: 255, help: `${PASS}: the output of the patch` }),
      Q('MIDI keys', 0x60 + i, `low${s}`, 'Lowest key', { options: keys, help: 'L.P on the unit' }), Q('MIDI keys', 0x80 + i, `high${s}`, 'Highest key', { options: keys, help: 'U.P on the unit' }), Q('MIDI keys', 0xa0 + i, `lowFade${s}`, 'Fade below', { max: 86, help: 'L.W on the unit, in keys' }), Q('MIDI keys', 0xc0 + i, `highFade${s}`, 'Fade above', { max: 86, help: 'U.W on the unit, in keys' }));
  }
  const M = make('filters'), G = 'MIDI filter';
  for (let c = 0; c < 16; c++) {
    for (const [label, at] of FILTERS) { const [o, bit] = bitOf(at, c); out.push(M(G, o, `f${at.toString(16)}_${c + 1}`, label, { shift: bit, bits: 1, options: [[0, '-'], [1, 'o']], generator: false, ...(at === 0xe8 ? help('P.L on the unit') : {}) })); }
    // two bits in two places; states: the choice that the unit shows for 00, 01, 10, 11
    const two = (key, label, a, b, states, texts, t) => { const bit = c & 7, x = a + (c >> 3), y = b + (c >> 3); out.push(M(G, x, `${key}_${c + 1}`, label, { options: list(...texts), generator: false, help: t, get: (d) => states[((d[x] >> bit) & 1) * 2 + ((d[y] >> bit) & 1)], set: (d, v) => { const n = v ? v + 1 : states.indexOf(0); d[x] = (d[x] & ~(1 << bit)) | ((n >> 1) << bit); d[y] = (d[y] & ~(1 << bit)) | ((n & 1) << bit); }, bytes: [x, y - x + 1] })); };
    two('at', 'Aftertouch', 0xec, 0xee, [2, 0, 1, 2], ['-', 'C', 'P'], 'C: channel aftertouch. P: polyphonic'); two('fpan', 'Pan', MAIN + 0x60, MAIN + 0x62, [0, 2, 1, 2], ['-', 'C', 'D'], 'C: moves notes that sound. D: from the next note'); out.push(M(G, 0xf0 + c, `curve_${c + 1}`, 'Velocity curve', { options: list(...CURVE), generator: false }));
  }
  const E = make('eq'), of = (t) => t.map((x, v) => [v - 12, x]);
  for (let i = 0; i < OUTS; i++) for (const [key, at, label, more] of [['hf', 8, 'High frequency', { options: of(HIGH), help: 'In Hz' }], ['hg', 0, 'High gain', { format: B.signed }], ['lf', 0x18, 'Low frequency', { options: of(LOW), help: 'In Hz' }], ['lg', 0x10, 'Low gain', { format: B.signed }]]) out.push(E('Equalizer', MAIN + at + i, `${key}_${i + 1}`, label, { signed: true, min: -12, max: 12, ...more }));
  return out;
}
export const PERF_PARAMS = perfParams();

/** A template: its name, and the filter and amplifier settings that it puts into a partial (4Bh to 6Fh, 7Ah and 7Bh of it). */
const inTemplate = (o) => TNAME + (o >= 0x7a ? 37 + o - 0x7a : o - 0x4b);
export const TEMPLATE_PARAMS = PARTIAL_PARAMS.filter((p) => p.section === 'tvf' || p.section === 'tva').map((p) => ({ ...p, offset: inTemplate(p.offset) }));
/** What its ten preset templates are for, in its own words. */
export const PRESETS = ['Organ', 'Piano', 'Brass / Wind', 'Compress', 'Percussion Long', 'Percussion Short', 'Velocity Strings', 'Velocity Perc.', 'TVF Sweep Up/Dwn', 'TVF Sweep Down'];
const NONE = '---- empty -----';
export const TNAMES = {
  nameOf: (d) => { const t = String.fromCharCode(...d.subarray(0, NAMELEN)); return t === NONE ? '' : B.nameOf(d); }, empty: (d) => String.fromCharCode(...d.subarray(0, NAMELEN)) === NONE,
  partOf: (d, k) => (TNAMES.empty(d) ? '' : B.partOf(d, k)), putPart: (d, k, t) => { if (TNAMES.empty(d)) B.putName(d, ''); return B.putPart(d, k, t); },
};
/** The template that a partial makes, and the other way round. */
export const templateOf = (partial, name) => { const d = new Uint8Array(TEMPLATE); B.putName(d, name); d.set(partial.subarray(0x4b, 0x70), TNAME); d.set(partial.subarray(0x7a, 0x7c), TNAME + 37); return d; };
export const withTemplate = (partial, t) => { const d = Uint8Array.from(partial); d.set(t.subarray(TNAME, TNAME + 37), 0x4b); d.set(t.subarray(TNAME + 37, TEMPLATE), 0x7a); return d; };

// ------------------------------------------------------------------ new records, as the unit's own empty ones
const EMPTY = [0x7f, 0x20, 0x20, 0x3a, ...range(12, () => 0x20)], made = (name, d) => { if (name === null) d.set(EMPTY); return d; };
export const initPerf = (name = 'INIT PERF') => made(name, rec(PERF, name, [0x10, 0xff, 32], [0x30, '10 32 54 76 98 ba dc fe'], [0x40, 0xff, 16], [0x50, 0x7f, 16], [0x60, 0x15, 32], [0x80, 0x6c, 32], [0xe0, 0xff, 8], [0xea, 0xff, 4], [MAIN + 0x60, 0xff, 2]));
/** program: the program number less 1; the unit gives each new patch its own number. */
export const initPatch = (name = 'INIT PATCH', program = 0) => made(name, rec(PATCH, name, [0x10, [program, 0x7f, 0, 0x7f, 6, 0, 0, 0, 0, 0, 0, 0xff, 0, 8, 0, 0x0c].map((v) => v.toString(16)).join(' ')], [0x20, 0xff, 88], [0xe0, '02 02'], [0xe8, 0x23], [0xec, 0x1e], [0xf0, 0x02]));
export const initPartial = (name = 'INIT PARTIAL') => made(name, B.initPartial(name)), initSample = (name = 'INIT SAMPLE', ...more) => made(name, KIT.initSample(name, ...more));
export const initTemplate = (name = 'INIT TEMPLATE') => { const d = templateOf(initPartial(), name ?? ''); for (const [k, v] of [[18, 70], [19, 20], [45, 0], [48, 0]]) d[k] = v; if (name === null) for (let i = 0; i < NAMELEN; i++) d[i] = NONE.charCodeAt(i); return d; };
