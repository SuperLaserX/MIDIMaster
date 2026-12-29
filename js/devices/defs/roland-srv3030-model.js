// Roland SRV-3030 / SRV-3030D 24 Bit Digital Reverb (1998): the memory map, the values and the messages, from its MIDI
// Implementation (version 1.00, Nov. 26 1998) alone. docs/devices/roland-srv3030.md.
//
// A program has 324 bytes. Unit A and unit B have a block of 84 bytes each, whose settings depend on the reverb type.
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const two = (l) => l.map((t, i) => [i, t]);

// ------------------------------------------------------------------ the tables of the manual
const steps = (from, step, n, f) => upTo(n).map((i) => f(from + step * i)), db = (v) => `${v > 0.04 ? '+' : ''}${(Math.abs(v) < 0.04 ? 0 : v).toFixed(1)} dB`, ms = (v) => `${v} ms`;
const hz = (text) => text.split(' ').map((t) => (t.endsWith('k') ? `${t.slice(0, -1)} kHz` : `${t} Hz`));
const SERIES = hz('20 22 25 28 32 36 40 45 50 56 63 71 80 90 100 112 125 140 160 180 200 224 250 280 315 355 400 450 500 560 630 710 800 900 1.0k 1.1k 1.3k 1.4k 1.6k 1.8k 2.0k 2.2k 2.5k 2.8k 3.2k 3.6k 4.0k 4.5k 5.0k 5.6k 6.3k 7.1k 8.0k 9.0k 10k 11k 13k 14k 16k 18k 20k');
const HIGHS = hz('200 250 300 350 400 500 600 700 800 900 1.0k 1.2k 1.5k 2.0k 2.5k 3.0k 3.5k 4.0k 5.0k 6.0k 7.0k 8.0k 9.0k 10k 12k 15k 20k'), Q = [...steps(3, 1, 8, (v) => (v / 10).toFixed(1)), ...steps(12, 2, 45, (v) => (v / 10).toFixed(1))];
const seconds = (v) => `${v.toFixed(v < 10 ? 2 : 1)} s`;
export const T = {
  volume: ['Mute', ...[-60, -50, -45, -40, -36, -32, -28, -26, -24, -22].map(db), ...steps(-20, 1, 11, db), ...steps(-9.6, 0.4, 10, db), ...steps(-5.7, 0.3, 10, db), ...steps(-2.8, 0.2, 14, db), db(-0.1), ...upTo(7).map(() => db(0)), db(0.1), ...steps(0.2, 0.2, 21, db), ...steps(4.5, 0.3, 6, db)],
  lowPass: [...SERIES.slice(38), 'Off'], highPass: ['Off', ...SERIES.slice(0, 41)], low: SERIES.slice(0, 41), mid: SERIES.slice(20, 53), high: SERIES.slice(38),
  delay: [ms(1), ...steps(1, 1, 10, ms), ...steps(12, 2, 25, ms), ...steps(65, 5, 8, ms), ...steps(110, 10, 40, ms), ...steps(520, 20, 10, ms)],
  gate: [ms(1), ...steps(1, 1, 10, ms), ms(10), ...steps(20, 10, 19, ms), ...steps(220, 20, 39, ms), ...steps(1, 0.1, 31, (v) => `${v.toFixed(1)} s`)],
  lowDamp: hz('50 60 70 80 90 100 120 150 200 250 300 350 400 500 600 700 800 900 1.0k 1.2k 1.5k 2.0k 2.5k 3.0k 3.5k 4.0k'), highDamp: hz('3.5k 4.0k 4.5k 5.0k 5.5k 6.0k 6.5k 7.0k 7.5k 8.0k 8.5k 9.0k 9.5k 10k 11k 12k 13k 14k 15k 16k 17k 18k 19k 20k'),
  damp: [...steps(-36, 0.5, 61, db), ...steps(-5.7, 0.3, 10, db), ...steps(-2.9, 0.1, 30, db)], gain: [...steps(-12, 0.5, 17, db), ...steps(-3.8, 0.2, 10, db), ...steps(-1.9, 0.1, 40, db), ...steps(2.2, 0.2, 10, db), ...steps(4.5, 0.5, 16, db)],
  cut: HIGHS, cutOff: [...HIGHS, 'Off'], shelfQ: ['Shelf', ...Q],
  // The manual's table for the ends of a reverb time skips 39H and gives 75H twice: this is the row that it means.
  time: [...steps(0.01, 0.01, 10, seconds), ...steps(0.15, 0.05, 17, seconds), ...steps(1, 0.1, 91, seconds), ...[11, 12, 13, 14, 15, 20, 30, 40, 50, 100].map((v) => `${v} s`)],
};
export const VARIATIONS = ['Room 1', 'Room 2', 'Room 3', 'Hall 1', 'Hall 2', 'Hall 3', 'Garage', 'Plate 1', 'Plate 2', 'Plate 3', 'Plate 4', 'Plate 5'];
export const SIZES = [[1, 12], [1, 9], [6, 32], [1, 12], [1, 9], [4, 38], [1, 9], [1, 10], [1, 10], [1, 10], [1, 10], [6, 34]]; // the stored values; the display counts from 1
export const TYPES = ['Reverb', 'Gate reverb', 'Ambience', 'Non-linear'], STEREO = 3;
export const BANKS = [[1, 'User'], [2, 'Preset'], ...upTo(10).map((i) => [i + 3, `Card ${'ABCDEFGHIJ'[i]}`])];

// ------------------------------------------------------------------ kinds of a setting
const list = (l, min = 0) => ({ min, max: l.length - 1, format: (v) => l[v] ?? String(v) }), pan = (v) => (v === 50 ? 'C' : v < 50 ? `L${50 - v}` : `R${v - 50}`);
export const K = {
  pct: { min: 0, max: 100 }, one: { min: 1, max: 100 }, percent: { min: 1, max: 100, format: (v) => `${v} %` }, polarity: { options: two(['Normal', 'Inverted']) }, onOff: { options: two(['Off', 'On']), control: 'switch' },
  pan: { min: 0, max: 102, format: (v) => (v === 0 ? '3D left' : v === 102 ? '3D right' : pan(v - 1)), help: '3D needs RSS on this unit.' }, dryPan: { min: 0, max: 100, format: pan }, width: { min: 0, max: 101, format: (v) => (v === 101 ? '3D' : String(v)), help: '0 is mono, 100 is stereo. 3D needs RSS on this unit.' },
  ...Object.fromEntries(Object.entries(T).map(([k, l]) => [k, list(l)])), midQ: list(T.shelfQ, 1), variation: { options: two(VARIATIONS), control: 'list' }, ambience: { options: upTo(8).map((i) => [i + 1, `Ambience ${i + 1}`]) }, direction: { options: two(['Left to right', 'Normal', 'Right to left']) }, size: { min: 1, max: 38 },
  ds: { min: 0, max: 10, format: (v) => String(v * 10) }, unit: { options: two(['Unit A', 'Unit B']) },
};
/** Two bytes that make one time: hundredths, or thousandths. */
const pair = (each, tail, top) => ({ pair: each, min: 1, max: top * each + each - 1, format: (v) => `${(v / tail).toFixed(tail === 100 ? 2 : 3)} s` });
export const LONG = pair(100, 100, 100), TAP = pair(100, 1000, 20), ENV = pair(100, 1000, 12);

// ------------------------------------------------------------------ the blocks of the reverb types: [offset, key, label, card, kind]
const dyn = (o, key, label, card, x) => [[o, key, label, card, x ?? K.pct], [o + 1, `${key}Dyn`, `${label} dynamics`, card, { ...K.pct, help: 'How far the input level moves it. 0 is off.' }], [o + 2, `${key}Pol`, `${label} polarity`, card, { ...K.polarity, help: 'Inverted: a louder input lowers it.' }]];
const comp = (o) => [[o, 'compRatio', 'Ratio', 'Compressor', K.pct], [o + 1, 'compAttack', 'Attack', 'Compressor', K.pct], [o + 2, 'compRelease', 'Release', 'Compressor', K.pct]];
const damp = (o) => [[o, 'lowFreq', 'Low frequency', 'Damping', K.lowDamp], [o + 1, 'lowGain', 'Low gain', 'Damping', K.damp], [o + 2, 'highFreq', 'High frequency', 'Damping', K.highDamp], [o + 3, 'highGain', 'High gain', 'Damping', K.damp]];
const PLATES = 'Works with Plate 1 to 4.', LARGE = 'Works with Room 3, Hall 3 and Plate 5.', sizeKind = { ...K.size, help: 'The range depends on the variation.' };
export const BLOCKS = [
  [[0, 'variation', 'Variation', 'Reverb', K.variation], [1, 'time', 'Time', 'Reverb', LONG], ...dyn(3, 'level', 'Level', 'Reverb'), [6, 'preDelay', 'Pre-delay', 'Pre-delay', K.delay], ...dyn(7, 'preBalance', 'Balance', 'Pre-delay'), ...dyn(10, 'density', 'Density', 'Density'),
    [13, 'plateDepth', 'Plate depth', 'Character', { ...K.pct, help: PLATES }], [14, 'size', 'Size', 'Reverb', sizeKind], [15, 'release', 'Release density', 'Density', { ...K.pct, help: LARGE }], [16, 'brilliance', 'Brilliance', 'Character', { ...K.pct, help: PLATES }], [17, 'edge', 'Edge', 'Character', { ...K.pct, help: LARGE }], [18, 'width', 'Width', 'Reverb', K.width],
    ...comp(19), ...damp(22), ...dyn(26, 'erLevel', 'Level', 'Early reflections'), [29, 'erTime', 'Time ratio', 'Early reflections', { ...K.percent, help: 'Scales the times of the four reflections.' }], [30, 'erSize', 'Diffusion size', 'Early reflections', K.one], ...dyn(31, 'erDiffusion', 'Diffusion', 'Early reflections'),
    ...upTo(4).flatMap((i) => [[34 + 4 * i, `tap${i + 1}Time`, 'Time', i + 1, K.delay], [35 + 4 * i, `tap${i + 1}Level`, 'Level', i + 1, K.pct], [36 + 4 * i, `tap${i + 1}Pan`, 'Pan', i + 1, K.pan], [37 + 4 * i, `tap${i + 1}Cut`, 'High cut', i + 1, K.cutOff]])],
  [[0, 'variation', 'Variation', 'Reverb', K.variation], [1, 'level', 'Level', 'Reverb', K.pct], [2, 'hold', 'Hold', 'Gate', K.gate], [3, 'threshold', 'Threshold', 'Gate', K.pct], [4, 'decay', 'Decay rate', 'Gate', { ...K.pct, help: 'At 100 the reverb has nearly no decay while the gate is open.' }], [5, 'gateRelease', 'Release', 'Gate', K.gate], [6, 'preDelay', 'Pre-delay', 'Pre-delay', K.delay],
    ...dyn(7, 'preBalance', 'Balance', 'Pre-delay'), ...dyn(10, 'density', 'Density', 'Density'), [13, 'size', 'Size', 'Reverb', sizeKind], [14, 'width', 'Width', 'Reverb', K.width], ...comp(15), ...damp(18)],
  [[0, 'variation', 'Variation', 'Reverb', K.ambience], ...dyn(1, 'level', 'Level', 'Reverb'), [4, 'size', 'Room size', 'Reverb', { ...K.percent, help: 'Scales the times of all reflections.' }], [5, 'highGain', 'High gain', 'Damping', K.damp], [6, 'density', 'Density', 'Density', K.pct],
    ...upTo(12).flatMap((i) => [[7 + 6 * i, `tap${i + 1}Time`, 'Time', i + 1, TAP], [9 + 6 * i, `tap${i + 1}Level`, 'Level', i + 1, K.pct], [10 + 6 * i, `tap${i + 1}Pan`, 'Pan', i + 1, K.pan], [11 + 6 * i, `tap${i + 1}Cut`, 'High cut', i + 1, K.cut], [12 + 6 * i, `tap${i + 1}Gain`, 'High gain', i + 1, K.damp]])],
  [[0, 'variation', 'Variation', 'Reverb', K.direction], ...dyn(1, 'level', 'Level', 'Reverb'), [4, 'preDelay', 'Pre-delay', 'Pre-delay', K.delay], [5, 'preBalance', 'Balance', 'Pre-delay', K.pct], ...dyn(6, 'density', 'Density', 'Density'), [9, 'width', 'Width', 'Reverb', K.width], [10, 'ratio', 'Time ratio', 'Envelope', K.percent],
    ...upTo(4).map((i) => [11 + 2 * i, `time${i + 1}`, `Time ${i + 1}`, 'Envelope', { ...ENV, help: 'The four times make 1.2 s at most.' }]), ...upTo(3).map((i) => [19 + i, `level${i + 1}`, `Level ${i + 1}`, 'Envelope', K.pct])],
];
export const EQ = [[0, 'lowFreq', 'Low frequency', K.low], [1, 'lowGain', 'Low gain', K.gain], [2, 'lowQ', 'Low Q', K.shelfQ], [3, 'midFreq', 'Mid frequency', K.mid], [4, 'midGain', 'Mid gain', K.gain], [5, 'midQ', 'Mid Q', K.midQ], [6, 'highFreq', 'High frequency', K.high], [7, 'highGain', 'High gain', K.gain], [8, 'highQ', 'High Q', K.shelfQ]];
export const FX = [[243, 'separation', 'Separation', K.pct], ...[[244, 'manual', 'Manual'], [247, 'resonance', 'Resonance'], [250, 'balance', 'Balance'], [253, 'rate', 'LFO rate'], [256, 'depth', 'LFO depth']].flatMap(([o, k, t]) => dyn(o, k, t, '').map(([a, b, c, , x]) => [a, b, c, x]))];

// ------------------------------------------------------------------ places in a program
export const SIZE = 324, NAME = 14, AT = { typeA: 34, typeB: 35, structure: 36, mix: 37, fxRoute: 38, rss: 39, sep: 40, lpf: 46, hpf: 48, input: 50, output: 52, block: [56, 140], eq: [224, 233], fx: 242, category: 259, tone: 260, pattern: 261, direct: 263, control: 296 }, BLOCK = 84;
const spare = [23, 30, 32, 33, 54, 55, 262, 272, 273, 283, 284, 294, 295, 301, 302, 308, 309, 315, 316, 322, 323];
/** Bytes that the manual calls reserved, whatever the reverb type. */
export const RESERVED = new Set([...spare, ...[56, 140].flatMap((b) => upTo(5).map((i) => b + 79 + i))]);
export const typeOf = (d, u) => d[AT.typeA + u] & 3, stereo = (d) => d[AT.structure] === STEREO;
/** The byte of unit B that belongs to one of unit A, or null. */
export const twin = (o) => (o >= 14 && o <= 21 && o !== 20 ? o + 10 : o === 34 || o === 46 || o === 48 || o === 50 || o === 52 ? o + 1 : o >= 56 && o < 140 ? o + BLOCK : o >= 224 && o < 233 ? o + 9 : null);
export const field = (type, key) => BLOCKS[type].find((f) => f[1] === key);
export const sizeRange = (d, u) => SIZES[Math.min(11, d[AT.block[u]])];

// ------------------------------------------------------------------ what a knob or a controller can move
const taps = upTo(4).flatMap((i) => ['Time', 'Level', 'Pan', 'Cut'].map((k) => `tap${i + 1}${k}`)), REVERB = 'time level levelDyn preDelay preBalance preBalanceDyn density densityDyn plateDepth size release brilliance edge width compRatio compAttack compRelease lowFreq lowGain highFreq highGain erLevel erLevelDyn erTime erSize erDiffusion erDiffusionDyn'.split(' ');
const TARGETS = [[...REVERB, ...taps], 'level hold threshold decay gateRelease preDelay preBalance preBalanceDyn density densityDyn size width compRatio compAttack compRelease lowFreq lowGain highFreq highGain'.split(' '), 'level levelDyn size highGain density'.split(' '), 'level levelDyn preDelay preBalance density densityDyn width ratio level1 level2 level3'.split(' ')];
const STRUCT = [['Mix balance', K.pct], ['Input level', K.pct], ['Output level', K.pct], ['Separator: destination', K.unit], ['Separator: rate', K.pct], ['Separator: frequency', K.ds], ['Separator: sensitivity', K.pct], ['Separator: low sensitivity', K.pct], ['Low-pass', K.lowPass], ['High-pass', K.highPass]];
const FXT = FX.filter(([, k]) => !k.endsWith('Pol')).map(([, , t, x]) => [t, x]);
/** The targets of a block of the program as it is: [[name, kind]]. kind: 'struct' | 'rev' | 'eq' | 'fx'. */
export function targets(d, kind, u) {
  if (kind === 'struct') return STRUCT; if (kind === 'eq') return EQ.map(([, , t, x]) => [t, x]); if (kind === 'fx') return FXT; if (kind !== 'rev') return [];
  const type = typeOf(d, u); return TARGETS[type].map((k) => {
    const [, , t, card, x] = field(type, k), text = typeof card === 'number' ? `Reflection ${card}: ${t.toLowerCase()}` : ['Reverb', t].includes(card) || t.startsWith(card) ? t : `${card}: ${t.toLowerCase()}`;
    if (x === LONG) return [text, K.time]; if (k === 'size' && type < 2) { const [min, max] = sizeRange(d, u); return [text, { min, max, format: (v) => String(v - min + 1) }]; } return [text, x];
  });
}
export const low = (x) => x.min ?? x.options[0][0], high = (x) => x.max ?? x.options.at(-1)[0];
const DIRECT = [null, ['struct'], ['rev'], ['eq'], ['fx']], CONTROL = [null, ['struct', 0], ['rev', 0], ['rev', 1], ['eq', 0], ['eq', 1], ['fx', 0]];
export const DIRECT_BLOCKS = (u) => two(['Off', 'Structure', `Reverb ${'AB'[u]}`, `EQ ${'AB'[u]}`, 'Effect']), CONTROL_BLOCKS = two(['Off', 'Structure', 'Reverb A', 'Reverb B', 'EQ A', 'EQ B', 'Effect']);
/** The eleven assignments: where block, target, minimum and maximum are, and what their block means. */
export const ASSIGNS = [...upTo(3).flatMap((n) => upTo(2).map((u) => ({ at: AT.direct + 11 * n + 1 + 4 * u, of: (d) => { const b = DIRECT[d[AT.direct + 11 * n + 1 + 4 * u]]; return b && [b[0], u]; } }))), ...upTo(4).map((n) => ({ at: AT.control + 7 * n, of: (d) => CONTROL[d[AT.control + 7 * n]] ?? null }))];
export const targetsOf = (d, a) => { const b = a.of(d); return b ? targets(d, ...b) : []; };
/** Target and limits of an assignment stay in what its block has. full: the whole range of the target. */
export function fit(d, a, full = false) {
  const l = targetsOf(d, a); if (!l.length) return d; if (d[a.at + 1] >= l.length) { d[a.at + 1] = 0; full = true; }
  const [, x] = l[d[a.at + 1]], lo = low(x), hi = high(x), into = (v) => Math.max(lo, Math.min(hi, v)); d[a.at + 2] = full ? lo : into(d[a.at + 2]); d[a.at + 3] = full ? hi : into(d[a.at + 3]); return d;
}
export const fitAll = (d) => { for (const a of ASSIGNS) fit(d, a); return d; };

// ------------------------------------------------------------------ first values, our own
const near = (l, text) => l.indexOf(text), dB0 = near(T.damp, db(0)), flat = near(T.gain, db(0));
function firstBlock(type) {
  const b = new Uint8Array(BLOCK), put = (o) => { for (const [k, v] of Object.entries(o)) { const [at, , , , x] = field(type, k); if (x.pair) { b[at] = Math.floor(v / x.pair); b[at + 1] = v % x.pair; } else b[at] = v; } };
  for (const [at, , , , x] of BLOCKS[type]) if (!x.pair) b[at] = low(x);
  const damping = { lowFreq: 8, lowGain: dB0, highFreq: 6, highGain: near(T.damp, db(-9)) }, pre = { preDelay: near(T.delay, ms(20)), preBalance: 100, density: 80, width: 100, level: 100 };
  if (type === 0) { put({ variation: 3, time: 220, size: 8, erLevel: 50, erTime: 100, erSize: 50, erDiffusion: 60, release: 60, plateDepth: 50, brilliance: 50, edge: 50, ...damping, ...pre }); [[12, 80, 21], [22, 65, 81], [34, 55, 36], [48, 40, 66]].forEach(([t, l, p], i) => put({ [`tap${i + 1}Time`]: near(T.delay, ms(t)), [`tap${i + 1}Level`]: l, [`tap${i + 1}Pan`]: p, [`tap${i + 1}Cut`]: 21 })); }
  if (type === 1) put({ variation: 7, size: 6, hold: near(T.gate, ms(200)), threshold: 30, decay: 90, gateRelease: near(T.gate, ms(40)), ...damping, ...pre });
  if (type === 2) { put({ variation: 1, level: 100, size: 60, highGain: near(T.damp, db(-6)), density: 60 }); upTo(12).forEach((i) => put({ [`tap${i + 1}Time`]: 7 + 11 * i + (i * i >> 1), [`tap${i + 1}Level`]: 90 - 6 * i, [`tap${i + 1}Pan`]: i % 2 ? 76 - 2 * i : 26 + 2 * i, [`tap${i + 1}Cut`]: 22 - (i >> 1), [`tap${i + 1}Gain`]: dB0 - 2 * i })); }
  if (type === 3) put({ variation: 1, ...pre, preDelay: 5, ratio: 100, time1: 20, time2: 140, time3: 100, time4: 60, level1: 100, level2: 80, level3: 40 });
  return b;
}
export function setType(d, u, type) { d[AT.typeA + u] = type; d.set(firstBlock(type), AT.block[u]); return fitAll(d); }
export const nameOf = (d) => String.fromCharCode(...Array.from(d.subarray(0, NAME), (c) => (c > 31 && c < 127 ? c : 32))).trimEnd();
export const writeName = (d, t) => { const s = String(t ?? '').padEnd(NAME).slice(0, NAME); for (const i of upTo(NAME)) { const c = s.charCodeAt(i); d[i] = c > 31 && c < 127 ? c : 32; } return d; };
export function first(name = 'Init', type = 0) {
  const d = writeName(new Uint8Array(SIZE), name); d.set([2, 20, 50, 50, 50, 50, 50, 100, 50], 14); d.set([2, 20, 50, 50, 50, 50], 24); d[31] = 100;
  d[AT.mix] = 50; d.set([0, 0, 50, 0, 50, 50], AT.sep); d.set([23, 23, 0, 0, 100, 100, 100, 0], AT.lpf); // unit B is silent at first
  for (const u of [0, 1]) d.set([14, flat, 0, 14, flat, 8, 12, flat, 0], AT.eq[u]);
  d.set([2, 50, 50, 0, 0, 30, 0, 0, 50, 0, 0, 30, 0, 0, 40, 0, 0], AT.fx);
  setType(d, 0, type); setType(d, 1, 0); return d;
}
export const copyToB = (d) => { for (const o of upTo(SIZE)) { const t = twin(o); if (t !== null) d[t] = d[o]; } return d; };
export function setVariation(d, u, v) { const b = AT.block[u], type = typeOf(d, u); d[b] = v; if (type < 2) { const at = b + field(type, 'size')[0], [lo, hi] = SIZES[v]; d[at] = Math.max(lo, Math.min(hi, d[at])); } return fitAll(d); }

// ------------------------------------------------------------------ messages
export const SYSTEM = 367, MAP = 108, PROGRAMS = 100;
export const ADDR = { system: 0, temp: 0x10 << 21, load: 0x20 << 21, liveSystem: 0x40 << 21, live: 0x50 << 21, save: 0x60 << 21 };
export const place = (n) => 512 * (n + 1);
const b7 = (a) => [a >> 21 & 127, a >> 14 & 127, a >> 7 & 127, a & 127], sum = (b) => (128 - (b.reduce((x, y) => x + y, 0) & 127)) & 127, dev = (ctx) => (ctx?.deviceId ?? 0) & 127;
const message = (cmd, p, ctx) => [0xf0, 0x41, dev(ctx), 0, 0x12, cmd, ...p, sum(p), 0xf7];
export const set = (addr, data, ctx) => message(0x12, [...b7(addr), ...data], ctx), ask = (addr, size, ctx) => message(0x11, [...b7(addr), ...b7(size)], ctx);
export const isOwn = (r) => r?.[0] === 0xf0 && r[1] === 0x41 && r[3] === 0 && r[4] === 0x12;
export function parse(r) {
  if (!isOwn(r) || r.length < 13 || r.at(-1) !== 0xf7 || (r[5] !== 0x11 && r[5] !== 0x12)) return null; const p = Array.from(r.slice(6, -1)); if (p.some((x) => x > 127) || sum(p)) return null;
  return { dev: r[2], ask: r[5] === 0x11, addr: p[0] << 21 | p[1] << 14 | p[2] << 7 | p[3], data: p.slice(4, -1) };
}
export const bulk = (addr, data, ctx) => upTo(Math.ceil(data.length / 128)).map((i) => set(addr + 128 * i, Array.from(data.slice(128 * i, 128 * i + 128), (x) => x & 127), ctx));
export const save = (ctx) => set(ADDR.save, [0], ctx), storeProgram = (n, d, ctx) => bulk(place(n), d, ctx);
export const SYSTEM_RESERVED = new Set([0x15, ...upTo(81).map((i) => 27 + i), 364, 365, 366]);
/** The offsets that hold a setting for the reverb types of this program; EZ Edit is not among them (it would change the others). */
export function used(d) {
  const o = [...upTo(NAME), AT.typeA, AT.typeB, AT.structure, ...upTo(17).map((i) => 37 + i)];
  for (const u of [0, 1]) for (const [at, , , , x] of BLOCKS[typeOf(d, u)]) { o.push(AT.block[u] + at); if (x.pair) o.push(AT.block[u] + at + 1); }
  return [...o, ...upTo(100).map((i) => 224 + i).filter((i) => !RESERVED.has(i))];
}
/** What came in some messages: programs by number, the program in use, the system. */
export class Gathered {
  constructor() { this.n = new Map(); }
  add(r) { const m = parse(r); if (!m || m.ask) return false; m.data.forEach((v, i) => this.n.set(m.addr + i, v)); return true; }
  take(addr, size, spareBytes) { const o = new Uint8Array(size); for (const i of upTo(size)) { const v = this.n.get(addr + i); if (v === undefined && !spareBytes.has(i)) return null; o[i] = v ?? 0; } return o; }
  program(n) { return this.take(place(n), SIZE, RESERVED); }
  get inUse() { return this.take(ADDR.temp, SIZE, RESERVED); }
  get programs() { return upTo(PROGRAMS).filter((n) => this.n.has(place(n))).map((n) => [n, this.program(n)]).filter(([, d]) => d); }
  get system() { return this.take(0, SYSTEM, SYSTEM_RESERVED); }
}
export const gather = (msgs) => { const g = new Gathered(); for (const m of msgs) g.add(m); return g; };
