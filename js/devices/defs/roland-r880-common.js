// Roland R-880 digital reverb (1988, OS 1.01 and 2.00) and its controller GC-8: messages, the program image, the module
// connection and the algorithm rule. Found in both ROMs and checked with them in emulators (docs/devices/roland-r880.md).
//
// R-880 (model 1B): F0 41 <channel - 1> 1B <op> ... sum F7. Ops: 41 RQD (address 3, size 3), 42 DAT (address 3, data),
// 43 ACK, 45 EOD, 4E ERR, 4F RJC. It answers every DAT with an ACK and passes everything it gets on to MIDI OUT.
// GC-8 (model 1C): DT1 only (12h, address 2, data).
//
// The program image: NAME 16 | the algorithm's three choices | the source of each module input (44) | the unit's own
// bytes of every address 01 xx yy, segment after segment | 03 00 00-01.

export const MODEL = 0x1b, MODEL_GC8 = 0x1c;
const sum = (a) => (128 - (a.reduce((x, y) => x + y, 0) & 127)) & 127;
export const command = (op, data, dev = 0) => [0xf0, 0x41, dev & 127, MODEL, op, ...(data ? [...data, sum(data)] : []), 0xf7];
export const dat = (addr, data, dev) => command(0x42, [...addr, ...data], dev);
export const rqd = (addr, size, dev) => command(0x41, [...addr, 0, size >> 7, size & 127], dev);
export const dt1 = (addr, data, dev = 0) => { const b = [...addr, ...data]; return [0xf0, 0x41, dev & 127, MODEL_GC8, 0x12, ...b, sum(b), 0xf7]; };
/** { dev, op, addr, data } of an R-880 message, { gc8: true, dev, addr, data } of a GC-8 one; null for any other or a wrong sum. */
export function parse(raw) {
  if (!raw || raw.length < 6 || raw[0] !== 0xf0 || raw[1] !== 0x41 || raw.at(-1) !== 0xf7) return null;
  const dev = raw[2], b = Array.from(raw.slice(5, -1));
  if (raw[3] === MODEL) {
    if (!b.length) return { dev, op: raw[4] };
    return sum(b) || b.length < 4 ? null : { dev, op: raw[4], addr: b.slice(0, 3), data: b.slice(3, -1) };
  }
  return raw[3] === MODEL_GC8 && raw[4] === 0x12 && b.length > 3 && !sum(b) ? { gc8: true, dev, addr: b.slice(0, 2), data: b.slice(2, -1) } : null;
}

// ------------------------------------------------------------------ the image
export const NAME = 16;
export const MD1 = 16, MD2 = 17, IO = 18, IN = 19;
const SIZES = { '01': 12, '02': 24, '03': 90, 10: 8, 11: 8, 12: 8, 13: 8, 14: 8, 15: 8, 21: 12, 22: 8, 23: 8, 24: 6, 25: 60, 26: 60, 27: 40, 28: 40, '2a': 2, '2b': 4, '2c': 18, '2d': 18,
  31: 2, 32: 30, 33: 12, 41: 4, 42: 2, 43: 2, 51: 6, 52: 8, 53: 32, 54: 4, 60: 12, 61: 2, 62: 18, 70: 2, 71: 13, 72: 13, 73: 4, 74: 4 };
export const INPUTS = ['M1.a', 'M1.b', 'M2.a', 'M2.b', 'M3.a', 'M3.b', 'M4.a', 'M4.b', 'M5.a', 'M5.b', 'M6.a', 'M6.b', 'M7.a', 'M7.b', 'M8.a', 'M8.b', 'M9.a', 'M9.b', 'M10.a', 'M10.b',
  'O1.a', 'O1.b', 'O2.a', 'O2.b', 'O3.a', 'O3.b', 'O4.a', 'O4.b', 'ER1', 'ER2', 'AP1', 'AP2', 'RV1.a', 'RV1.b', 'RV2.a', 'RV2.b', 'EQ1', 'EQ2', 'CR1', 'CR2', 'DL1', 'DL2', 'K1', 'K2'];
export const OUTPUTS = [null, 'INA', 'INB', 'M1', 'M2', 'M3', 'M4', 'M5', 'M6', 'M7', 'M8', 'M9', 'M10', 'ER1.L', 'ER1.R', 'ER2.L', 'ER2.R', 'PD1', 'PD2', 'AP1', 'AP2', 'RV1.L', 'RV1.R', 'RV2.L', 'RV2.R',
  'EQ1', 'EQ2', 'CR1.1', 'CR1.2', 'CR2.1', 'CR2.2', 'DL1', 'DL2'];
const outId = new Map(OUTPUTS.map((n, i) => [n, i])), inAt = new Map(INPUTS.map((n, i) => [n, IN + i]));
export const inputAt = (name) => inAt.get(name);
export const sourceOf = (d, input) => OUTPUTS[d[inAt.get(input)]] || null;
const setIn = (d, input, output) => { d[inAt.get(input)] = output ? outId.get(output) : 0; };
export const SEG = {}; // segment ('01'-'74') -> { at, size }
let end = IN + INPUTS.length;
const ORDER = Object.keys(SIZES).sort();
for (const k of ORDER) { SEG[k] = { at: end, size: SIZES[k] }; end += SIZES[k]; }
export const SIZE = end;
export const seg = (d, k, from = 0, n = SIZES[k] - from) => Array.from(d.subarray(SEG[k].at + from, SEG[k].at + from + n));
export const put = (d, k, from, bytes) => d.set(bytes, SEG[k].at + from);

// ------------------------------------------------------------------ the unit's number formats
const signed = (n, v) => (v < 0 ? 1 : 0);
/** Every format: bytes, read(b, at) -> value, bytes of a value. Values are whole steps of the unit given in the comment. */
export const FORMAT = {
  byte: { n: 1, get: (b) => b[0], put: (v) => [v] },
  hz: { n: 3, get: (b) => b[2] * 1000 + b[1] * 10 + Math.floor(b[0] / 10), put: (v) => [v % 10 * 10, Math.floor(v % 1000 / 10), Math.floor(v / 1000)] }, // 1 Hz
  ms: { n: 3, get: (b) => b[2] * 1000 + b[1] * 10 + Math.floor(b[0] / 10), put: (v) => [v % 10 * 10, Math.floor(v % 1000 / 10), Math.floor(v / 1000)] }, // 0.1 ms
  level: { n: 3, get: (b) => (b[2] & 1 ? -1 : 1) * (b[1] * 10 + Math.floor(b[0] / 10)) || 0, put: (v) => [Math.abs(v) % 10 * 10, Math.floor(Math.abs(v) / 10), signed(3, v)] }, // 0.1 % or 0.1 dB
  tap: { n: 2, get: (b) => (b[1] & 1 ? -b[0] : b[0]) || 0, put: (v) => [Math.abs(v), signed(2, v)] }, // 1 %
  hundredth: { n: 2, get: (b) => b[1] * 100 + b[0], put: (v) => [v % 100, Math.floor(v / 100)] }, // 0.01
  tenth: { n: 2, get: (b) => b[1] * 10 + Math.floor(b[0] / 10), put: (v) => [v % 10 * 10, Math.floor(v / 10)] }, // 0.1
  degree: { n: 2, get: (b) => b[1] * 100 + b[0], put: (v) => [v % 100, Math.floor(v / 100)] },
};
export const get = (d, k, from, f) => FORMAT[f].get(seg(d, k, from, FORMAT[f].n));
export const set = (d, k, from, f, v) => put(d, k, from, FORMAT[f].put(v));

// ------------------------------------------------------------------ module connection: 02 00 00-5F
// 96 time slots, each with the number of the bus it reads (an input) or writes (an output). The numbers are free: the
// GC-8 and this editor count the outputs in use from 0Bh. 01 = input without a source, 00 = output nothing reads.
const BUS = (() => {
  const s = ['>INA', '>INB'];
  for (let i = 1; i <= 10; i++) s.push(`M${i}.a`, `M${i}.b`, `>M${i}`);
  for (let i = 1; i <= 4; i++) s.push(`O${i}.a`, `O${i}.b`, 6 + i); // the output converters' own buses 07-0A
  s.push('ER1', '>ER1.L', '>ER1.R', 'ER2', '>ER2.L', '>ER2.R', '>PD1', '>PD2', 'AP1', '>AP1', 'AP2', '>AP2');
  for (const r of [1, 2]) s.push(`RV${r}.a`, `RV${r}.b`, `>RV${r}.L`, `>RV${r}.R`);
  s.push('EQ1', '>EQ1', 'EQ2', '>EQ2', 'CR1', '>CR1.1', '>CR1.2', 'CR2', '>CR2.1', '>CR2.2', 'DL1', '>DL1', 'DL2', '>DL2');
  s.push(2, 3, 2, 3, 7, 8, 9, 10, 'K1', 4, 5, 'K2', 4, 6, 4, 1, 5, 6);
  return s;
})();
export const CONNECTIONS = BUS.length;
export function connection(d) {
  const used = new Set(INPUTS.map((_, i) => d[IN + i]).filter(Boolean)), number = new Map();
  for (const id of [...used].sort((a, b) => a - b)) number.set(id, 11 + number.size);
  return BUS.map((x) => (typeof x === 'number' ? x : x[0] === '>' ? number.get(outId.get(x.slice(1))) || 0 : number.get(d[inAt.get(x)]) || 1));
}
/** The sources a connection block gives, into the image. */
export function readConnection(d, bytes) {
  const from = new Map();
  BUS.forEach((x, i) => { if (typeof x === 'string' && x[0] === '>' && bytes[i] > 1) from.set(bytes[i], outId.get(x.slice(1))); });
  BUS.forEach((x, i) => { if (typeof x === 'string' && x[0] !== '>') d[inAt.get(x)] = from.get(bytes[i]) || 0; });
}

// ------------------------------------------------------------------ the algorithm: the seven choices of the GC-8's page
export const REVERB = 0, PLATE = 1, NLR = 2, TANDEM = 3;
export const OFF = 0, GATE_A = 1, GATE_B = 2, COMP = 3;
export const modeOf = (d, n) => (n === 2 && d[MD2] !== TANDEM ? d[MD2] : d[MD1]);
export const tandem = (d) => d[MD2] === TANDEM;
export const dynOf = (d, n) => d[SEG[70].at + n - 1];
/** The connection the GC-8 makes for the choices (all 676 of them give the same as its own program). */
export function route(d) {
  d.fill(0, IN, IN + INPUTS.length);
  const c = (input, output) => setIn(d, input, output), out = {}, four = d[IO] & 1;
  if (d[IO] < 2) { c('M1.a', 'INA'); c('M1.b', 'INB'); c('EQ1', 'M1'); c('EQ2', 'M1'); } else { c('EQ1', 'INA'); c('EQ2', 'INB'); }
  for (const n of [1, 2]) {
    const md = modeOf(d, n), dyn = dynOf(d, n), gate = dyn === GATE_A || dyn === GATE_B, left = `M${4 + n}`, right = `M${6 + n}`, key = `M${8 + n}`;
    let eq = `EQ${n}`;
    if (dyn === COMP) { c(`${key}.a`, eq); c(`K${n}`, eq); eq = key; }
    if (md === NLR) { c(`AP${n}`, eq); c(`ER${n}`, `AP${n}`); c(`RV${n}.a`, `PD${n}`); c(`RV${n}.b`, `PD${n}`); } else {
      c(`ER${n}`, eq); c(`AP${n}`, md === PLATE ? `ER${n}.R` : `PD${n}`); c(`RV${n}.a`, `AP${n}`); c(`RV${n}.b`, `AP${n}`);
    }
    if (md === REVERB) { c(`${left}.a`, `ER${n}.L`); c(`${left}.b`, `RV${n}.L`); c(`${right}.a`, `RV${n}.R`); c(`${right}.b`, `ER${n}.R`); }
    else if (md === PLATE && gate) { c(`${left}.b`, `RV${n}.L`); c(`${right}.a`, `RV${n}.R`); }
    out[n] = md === REVERB || (md === PLATE && gate) ? [left, right] : [`RV${n}.L`, `RV${n}.R`];
    if (md === NLR) continue;
    if (dyn === GATE_A) c(`K${n}`, eq);
    if (dyn === GATE_B) { c(`${key}.a`, `RV${n}.L`); c(`${key}.b`, `RV${n}.R`); c(`K${n}`, key); }
  }
  // four outputs: block 1 then block 2; a reverb with a gated plate goes left 1, left 2, right 1, right 2, as the GC-8 connects it
  const mixed = [1, 2].every((n) => out[n][0][0] === 'M') && modeOf(d, 1) !== modeOf(d, 2);
  if (four) (mixed ? [out[1][0], out[2][0], out[1][1], out[2][1]] : [...out[1], ...out[2]]).forEach((o, i) => c(`O${i + 1}.a`, o));
  else { c('M2.a', out[1][0]); c('M2.b', out[2][0]); c('M3.a', out[1][1]); c('M3.b', out[2][1]); c('O1.a', 'M2'); c('O2.a', 'M3'); c('O3.a', 'M2'); c('O4.a', 'M3'); }
  return d;
}

// ------------------------------------------------------------------ block 2 in Tandem: the settings of block 1
const OWN2 = new Set(['24']); // the early reflections' offset of block 2 stays its own: it sets the two sides apart
const BLOCK2 = [['21', 6], ['22', 4], ['23', 4], ['24', 3], ['2a', 1], ['2b', 2], ['2c', 9], ['2d', 9], ['31', 1], ['32', 15], ['33', 6], ['41', 2], ['42', 1], ['43', 1], ['51', 3], ['52', 4], ['53', 16], ['54', 2]];
const PAIRS = [['10', '13'], ['11', '14'], ['12', '15'], ['25', '26'], ['27', '28']];
/** The segment and place of block 2 for one of block 1. */
export function other(k, from) {
  const half = !OWN2.has(k) && BLOCK2.find(([x]) => x === k), pair = PAIRS.find(([x]) => x === k);
  return half && from < half[1] ? [k, from + half[1]] : pair ? [pair[1], from] : null;
}
/** The image as the unit gets it: in Tandem block 2 has the values of block 1, with its own set of delay lengths. */
export function linked(d) {
  if (!tandem(d)) return d;
  const x = Uint8Array.from(d);
  for (const [k, n] of BLOCK2) if (!OWN2.has(k)) put(x, k, n, seg(d, k, 0, n));
  for (const [a, b] of PAIRS) put(x, b, 0, seg(d, a));
  const t = SEG[51].at + 3, up = (v, n) => Math.min(127, v + n);
  if (modeOf(d, 1) !== NLR) { x[t + 1] = up(x[t + 1], 2); x[t + 2] = up(x[t + 2], 2); x[SEG[41].at + 3] = up(x[SEG[41].at + 3], 1); x[SEG['2a'].at + 1] = Math.min(15, x[SEG['2a'].at + 1] + 1); }
  return x;
}

// ------------------------------------------------------------------ types and sizes: numbers of the unit's delay tables
export const SIZES_STACK = [0.2, 0.6, 1.8, 3.6, 6.2, 9.4, 14, 18, 23, 29, 36, 43, 51, 60, 70, 80];
export const SIZES_TAP = [3.6, 6.2, 9.4, 14, 18, 23, 29, 36, 43, 51];
const b2 = (n) => (n - 1) * 3;
export const tapOf = (d, n) => seg(d, '51', b2(n), 1)[0] & 1;
/** Reverb type (0 Room, 1 Hall, 2 Garage) and size index of block n. */
export function spaceOf(d, n) {
  const [tap, a] = seg(d, '51', b2(n), 2), rows = tap ? 0x28 : 0x40, type = Math.min(tap ? 2 : 1, Math.floor(a / rows));
  return { tap: tap & 1, type, size: Math.min((tap ? SIZES_TAP : SIZES_STACK).length - 1, (a - type * rows) >> 2) };
}
export function setSpace(d, n, tap, type, size) {
  const t = Math.min(tap ? 2 : 1, type), i = Math.min((tap ? 10 : 16) - 1, size), a = i * 4 + t * (tap ? 0x28 : 0x40);
  put(d, '51', b2(n), [tap, a, a + 1]);
  put(d, '41', (n - 1) * 2, [0, (tap ? 0x40 + t * 0x14 : t * 0x20) + i * 2]);
  put(d, '43', n - 1, [t === 2 ? 0 : 1]);
}
// Plate types 1-4: comb table, allpass table, plate table, diffusion delay and level
const PLATES = [[[0x68, 0x34, 0, 0, 0], [0x2c, 0x16, 2, 0, 0], [0x54, 0x2a, 4, 129, 30], [0x5c, 0x2e, 6, 129, 100]],
  [[0x14, 0x4a, 8, 0, 0], [0x44, 0x62, 10, 0, 0], [8, 0x44, 12, 270, 70], [0x38, 0x5c, 14, 270, 70]]];
export const plateOf = (d, n) => (get(d, '2a', n - 1, 'byte') >> 1) & 3;
export function setPlate(d, n, tap, type) {
  const [a, ap, table, delay, level] = PLATES[tap][type];
  put(d, '51', b2(n), [tap, a, a + 1]); put(d, '41', (n - 1) * 2, [0, ap]); put(d, '2a', n - 1, [table]); put(d, '43', n - 1, [1]);
  set(d, '23', (n - 1) * 4, 'ms', delay); put(d, '23', (n - 1) * 4 + 3, [level]);
}
/** The non-linear reverb's allpass table follows the length of its envelope (50 ms a step). */
export function fitNlr(d, n) {
  let t = 0; for (let i = 0; i < 5; i++) t += get(d, '32', (n - 1) * 15 + i * 3, 'ms');
  put(d, '41', (n - 1) * 2, [1, Math.min(0x17, Math.floor(t / 500))]);
}
// The longest diffusion delay (ms) the unit takes with each allpass table: the two share one memory
const DIFFUSION = [[163,163,163,163,161,161,158,158,155,154,150,150,144,143,138,138,131,130,123,122,113,112,103,102,92,93,79,79,65,64,61,60,163,163,163,162,161,161,159,159,156,155,152,149,146,146,141,141,135,135,128,127,119,119,111,110,101,100,90,89,78,77,74,73,155,155,149,148,141,140,130,129,120,119,107,107,93,92,76,75,58,58,39,38,155,155,149,148,141,141,129,129,120,119,107,107,92,92,75,75,58,57,38,37,154,154,148,147,139,139,127,127,117,117,104,104,89,88,70,68,52,52,31,31], [148,148,142,142,137,137,135,135,131,131,130,130,128,128,125,125,122,122,119,119,117,117,115,115]];
export const diffusionMax = (d, n) => { const [k, i] = seg(d, '41', (n - 1) * 2, 2); return (DIFFUSION[k & 1][i] ?? 31) * 10; };
export function fitDiffusion(d, n) {
  // block 2 of Tandem has a table of its own, never longer than 5 ms more
  const at = (n - 1) * 4, max = diffusionMax(d, n) - (n === 1 && tandem(d) ? 50 : 0);
  if (get(d, '23', at, 'ms') > max) set(d, '23', at, 'ms', Math.max(0, max));
}
/** Block n gets the starting values of a mode: its tables, and the density the GC-8 sends. */
export function startMode(d, n, md, tap) {
  if (md === NLR) { fitNlr(d, n); put(d, '43', n - 1, [1]); set(d, '23', (n - 1) * 4, 'ms', 0); put(d, '23', (n - 1) * 4 + 3, [0]); }
  else if (md === PLATE) setPlate(d, n, tap, 0);
  else { setSpace(d, n, tap, 1, tap ? 5 : 9); set(d, '23', (n - 1) * 4, 'ms', 0); put(d, '23', (n - 1) * 4 + 3, [0]); }
}
/** After a change of the choices: the connection, the DSP programs and the mixers the dynamics use. */
export function algorithm(d) {
  for (const n of [1, 2]) {
    const m = SEG['03'].at + (8 + n - 1) * 9, dyn = dynOf(d, n);
    if (dyn === COMP) d.set([0, 100, 0, 0, 0, 0, 0, 100, 0], m); else if (dyn === GATE_B) d.set([0, 50, 0, 0, 50, 0, 0, 100, 0], m);
  }
  return route(d);
}
export const dspModes = (d) => [1, 2].map((n) => [0, 4, 1][modeOf(d, n)]);

// ------------------------------------------------------------------ messages of a program
/** Which segments a block sends in each mode, in the order the GC-8 sends them. The zero 23 comes first: a new table with the old long delay is refused. */
const RV = ['51', '41', '23', '22', '24', '21', '52', '42', '53', '43', '54'];
const BLOCK = { [REVERB]: RV, [PLATE]: ['51', '41', '2a', '23', '22', '2c', '2d', '2b', '21', '52', '42', '53', '43', '54'], [NLR]: ['31', '41', '23', '21', '22', '33', '32', '42', '43'] };
export const usesSegment = (d, n, k) => BLOCK[modeOf(d, n)].includes(k) && (k !== '54' || !!tapOf(d, n === 2 && tandem(d) ? 1 : n));
const addr = (k, from) => [1, parseInt(k, 16), from];
/** The unit's data for some bytes of a segment (with the twin of block 2 in Tandem). */
export function part(d, k, from, n, dev) {
  const x = linked(d), out = [dat(addr(k, from), seg(x, k, from, n), dev)];
  const o = tandem(d) ? other(k, from) : null;
  if (o) out.push(dat(addr(...o), seg(x, o[0], o[1], n), dev));
  return out;
}
const zeros = (n) => Array(n).fill(0);
export const connect = (d, dev) => dat([2, 0, 0], connection(d), dev);
/** The whole program: outputs down, the connection and every value in use, then the mixers and the inputs. */
export function whole(d, dev) {
  const x = linked(d), out = [], all = (k) => out.push(dat(addr(k, 0), seg(x, k), dev));
  out.push(dat(addr('02', 0), zeros(24), dev), dat(addr('01', 0), zeros(12), dev), connect(d, dev), dat([3, 0, 0], dspModes(d), dev), dat(addr('23', 0), zeros(8), dev));
  for (const n of [1, 2]) {
    for (const k of BLOCK[modeOf(d, n)]) {
      if (!usesSegment(d, n, k)) continue;
      const half = BLOCK2.find(([s]) => s === k)[1], from = (n - 1) * half;
      out.push(dat(addr(k, from), seg(x, k, from, half), dev));
    }
    if (modeOf(d, n) === REVERB) { all(n === 1 ? '25' : '26'); all(n === 1 ? '27' : '28'); }
  }
  ['10', '11', '12', '13', '14', '15', '61', '60', '62', '70'].forEach(all);
  for (const n of [1, 2]) { const dyn = dynOf(d, n); if (dyn === COMP) all(n === 1 ? '71' : '72'); else if (dyn) all(n === 1 ? '73' : '74'); }
  ['03', '02', '01'].forEach(all);
  return out;
}
/** Milliseconds the unit needs after a message: a quarter more than its own program took at most in an emulator, over 24 programs. */
const BUSY = { 0x01: 1360, 0x51: 700, 0x41: 320, 0x2a: 420, 0x43: 320, 0x71: 350, 0x72: 350, 0x70: 160, 0x32: 260, 0x31: 100, 0x33: 100, 0x42: 60, 0x21: 40, 0x52: 70, 0x54: 45, 0x53: 30, 0x2b: 30 };
export function pause(raw) {
  const m = parse(raw);
  if (!m || (!m.gc8 && m.op !== 0x42)) return 0;
  return m.gc8 ? 20 : m.addr[0] === 1 ? BUSY[m.addr[1]] ?? 20 : 90;
}

/** A program's messages into an image (null when none is one). The three choices come from the connection when they fit. */
export function apply(d, msgs) {
  let any = false, modes = null;
  for (const raw of msgs) {
    const m = parse(raw);
    if (!m || m.gc8 || m.op !== 0x42) continue;
    const [hi, mid, lo] = m.addr, k = mid.toString(16).padStart(2, '0');
    if (hi === 1 && SEG[k] && lo + m.data.length <= SEG[k].size) { put(d, k, lo, m.data); any = true; }
    else if (hi === 2 && !mid && !lo && m.data.length === CONNECTIONS) { readConnection(d, m.data); any = true; }
    else if (hi === 3 && !mid && !lo && m.data.length === 2) { modes = m.data.map((v) => ({ 0: REVERB, 4: PLATE, 1: NLR }[v & 5] ?? REVERB)); any = true; }
  }
  if (!any) return null;
  if (modes) {
    [d[MD1], d[MD2]] = modes;
    if (modes[0] === modes[1]) { const t = Uint8Array.from(d); t[MD2] = TANDEM; const b = whole(t); if (whole(d).every((x, i) => String(x) === String(b[i]))) d[MD2] = TANDEM; }
    const same = (io) => { const t = Uint8Array.from(d); t[IO] = io; route(t); return INPUTS.every((_, i) => t[IN + i] === d[IN + i]); };
    d[IO] = [0, 1, 2, 3].find(same) ?? (sourceOf(d, 'M1.a') === 'INA' && sourceOf(d, 'M1.b') === 'INB' ? 0 : 2) + (sourceOf(d, 'O1.a') === sourceOf(d, 'O3.a') ? 0 : 1);
  }
  return d;
}
