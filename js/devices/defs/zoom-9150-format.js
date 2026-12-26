// Zoom 9150 Valve DSP: its effects, texts, patches and messages, from its software 0002 and 0000 (docs/devices/zoom-9150.md).
// The editor works on the edit buffer as message 21 carries it (153 bytes); patches in message 22 are 48 packed bytes.

const seq = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const signed = (v, u = '') => `${v > 0 ? '+' : ''}${v}${u}`;
const hz = (v) => `${v >= 1000 ? v / 1000 : v} ${v >= 1000 ? 'kHz' : 'Hz'}`;
const pre = [...seq(25, (i) => i / 10), ...seq(15, (i) => 2.5 + i / 2), ...seq(31, (i) => 10 + i)];
const step = [...seq(50, (i) => (i + 1) / 5), ...seq(10, (i) => 10.5 + i / 2), ...seq(5, (i) => 16 + i), ...seq(10, (i) => 22 + 2 * i)];
const offN = (n) => ['Off', ...seq(n, (i) => String(i + 1))];
const num = (n, from = 0) => seq(n, (i) => String(i + from));
/** The texts of a value, by kind, as the display shows them (units written out). */
export const TEXTS = {
  comp: offN(4), onoff: ['Off', 'On'], tone: seq(21, (i) => signed(i - 10)), znr: offN(15), color3: num(3, 1), color2: num(2, 1), gain: num(13, 1),
  db15: seq(31, (i) => signed(i - 15, ' dB')), level: seq(25, (i) => signed(2 * i - 36, ' dB')),
  low: [50, 63, 80, 100, 125, 160, 200, 250].map(hz), mid: [200, 250, 315, 400, 500, 630, 800, 1000, 1250, 1600, 2000, 2500].map(hz),
  hi: [2000, 2500, 3150, 4000, 5000, 6300].map(hz), enh: [500, 630, 800, 1000, 1250, 1600, 2000, 2500, 3150, 4000, 5000, 6300].map(hz),
  n64: num(64, 1), n100: num(100, 1), pct: num(101), n15: num(16), semi: seq(49, (i) => signed(i - 24)), cent: seq(101, (i) => signed(i - 50, ' cent')),
  sep: ['E far left, D far right', 'E left, D right', 'E near left, D near right', 'Both in the middle', 'D near left, E near right', 'D left, E right', 'D far left, E far right'],
  lfo5: seq(100, (i) => `${((i + 1) / 20).toFixed(2)} Hz`), lfo20: seq(100, (i) => `${((i + 1) / 5).toFixed(1)} Hz`), step: step.map((v) => `${v.toFixed(1)} Hz`),
  fast: seq(96, (i) => `${(1 + i / 5).toFixed(1)} Hz`), pre: pre.map((v) => `${v.toFixed(1)} ms`), chorus: ['Mono', 'Stereo'], trem: ['Tremolo', 'Auto pan'],
  swp: offN(10), speed: ['slow', 'fast'], pit: ['-∞', ...seq(481, (i) => signed((i - 240) * 10, ' cent'))],
  ms1000: seq(1001, (i) => `${i} ms`), ms900: seq(901, (i) => `${i} ms`), ms100: seq(101, (i) => `${i} ms`), rev: seq(100, (i) => `${((i + 1) / 10).toFixed(1)} s`),
};
const amp = () => [['Comp Dpt', 'comp', 0], ['EXT 1', 'onoff', 0], ['Tone', 'tone', 10], ['ZNR Thr', 'znr', 0]];
const drive = (gain, znr) => [['Comp Dpt', 'comp', 0], ['EXT 1', 'onoff', 0], ['Color', 'color3', 0], ['Gain', 'gain', gain], ['Turbo', 'onoff', 0], ['Tone', 'tone', 10], ['ZNR Thr', 'znr', znr]];
const CLEAN = { dest: [1, 3], bits: [3, 1, 5, 4, 2, 5, 5] }, DRIVE = { dest: [1, 4, 5, 6], bits: [3, 1, 2, 4, 1, 5, 4, 3, 5, 5] };
const delay = [['Dly Time', 'ms1000', 800], ['Feedback', 'pct', 13], ['Hi Damp', 'n15', 0], ['Eff Lvl', 'pct', 50], ['Dir Lvl', 'pct', 100]];
const DELAY = { bits: [10, 7, 4, 7, 7, 1, 5, 1, 7, 7, 5] };
/** The five effects in the order of the signal, and their types: name (the display's), parameters [name, kind, value a new type
 *  starts with], what a controller moves in real time (RTM): one of the parameters `dest`, or all of `sim` at once. */
export const MODULES = [
  { key: 'pre', name: 'PRE AMP', typeBits: 3, x: 105, types: [
    { name: 'Clean1', params: amp(), ...CLEAN }, { name: 'Clean2', params: amp(), ...CLEAN }, { name: 'Rythm1', params: amp(), ...CLEAN }, { name: 'Rythm2', params: amp(), ...CLEAN },
    { name: 'Ovdrv1', params: drive(4, 3), ...DRIVE }, { name: 'Ovdrv2', params: drive(4, 3), ...DRIVE }, { name: 'Lead 1', params: drive(7, 3), ...DRIVE }, { name: 'Lead 2', params: drive(10, 7), ...DRIVE }] },
  { key: 'eq', name: 'EQ', typeBits: 2, x: 113, types: [
    { name: '3bndEQ', params: [['Low Gain', 'db15', 15], ['Low freq', 'low', 3], ['Mid Gain', 'db15', 15], ['Mid freq', 'mid', 6], ['Hi Gain', 'db15', 15], ['Hi freq', 'hi', 3], ['Level', 'level', 18]], dest: [1, 2, 3, 4, 5, 6, 7], bits: [5, 3, 5, 4, 5, 3, 5, 3, 5, 5] },
    { name: 'EQ~ENH', params: [['EQ Low', 'db15', 15], ['EQ Hi', 'db15', 15], ['ENH Dpt', 'znr', 7], ['ENH freq', 'enh', 9], ['Level', 'level', 18]], dest: [1, 2, 3, 4, 5], bits: [5, 5, 4, 4, 5, 3, 5, 5] },
    { name: 'At Wah', params: [['Wah Sens', 'tone', 16], ['freq', 'n64', 4], ['Level', 'level', 18]], dest: [1, 3], bits: [5, 6, 5, 2, 5, 5] },
    { name: 'PdlWah', params: [['freq', 'n64', 43], ['Level', 'level', 18]], dest: [1, 2], bits: [6, 5, 2, 6, 5] }] },
  { key: 'mod', name: 'MOD', typeBits: 3, x: 121, types: [
    { name: 'Pitch', params: [['Cromatic', 'semi', 17], ['Pit Fine', 'cent', 50], ['Eff Lvl', 'pct', 30], ['Dir Lvl', 'pct', 100], ['Separate', 'sep', 3]], sim: [3, 4, 5], bits: [6, 7, 7, 7, 3, 7, 7, 3, 5] },
    { name: 'Phase', params: [['Depth', 'pct', 80], ['LFO Rate', 'lfo5', 5], ['Manual', 'pct', 50], ['Reso', 'pct', 50], ['Color', 'color2', 0]], sim: [1, 2, 4], bits: [7, 7, 7, 7, 1, 7, 7, 7, 5] },
    { name: 'Flange', params: [['Depth', 'pct', 80], ['LFO Rate', 'lfo5', 5], ['PreDelay', 'pre', 10], ['Feedback', 'pct', 30], ['Eff Mix', 'pct', 80]], sim: [1, 2, 4], bits: [7, 7, 7, 7, 7, 7, 7, 7, 5] },
    { name: 'Chorus', params: [['Depth', 'pct', 80], ['LFO Rate', 'lfo5', 10], ['Eff Mix', 'pct', 80], ['Mode', 'chorus', 0]], sim: [1, 2, 3], bits: [7, 7, 7, 1, 7, 7, 7, 5] },
    { name: 'Tremlo', params: [['Depth', 'pct', 70], ['LFO Rate', 'lfo20', 10], ['Peak', 'n15', 5], ['Mode', 'trem', 0]], sim: [1, 2, 3], bits: [7, 7, 4, 1, 7, 7, 5, 5] },
    { name: 'Step', params: [['Depth', 'pct', 80], ['LFO Rate', 'step', 30], ['Feedback', 'pct', 50]], sim: [1, 2, 3], bits: [7, 7, 7, 7, 7, 7, 5] },
    { name: 'Rotary', params: [['Hrn fast', 'fast', 80], ['Hrn slow', 'lfo5', 20], ['Rot fast', 'fast', 70], ['Rot slow', 'lfo5', 16], ['Swp time', 'swp', 4], ['Speed', 'speed', 1]], sim: [], bits: [7, 7, 7, 7, 4, 1, 5] },
    { name: 'PdlPit', params: [['Pit cent', 'pit', 121], ['Eff Lvl', 'pct', 50], ['Dir Lvl', 'pct', 80]], sim: [1, 2, 3], bits: [14, 7, 7, 14, 7, 7, 5] }] },
  { key: 'dly', name: 'DELAY', typeBits: 1, x: 129, types: [{ name: 'MonoDl', params: delay, ...DELAY }, { name: 'PP Dly', params: delay, ...DELAY }] },
  { key: 'rev', name: 'REVERB', typeBits: 3, x: 137, types: [
    { name: 'Reverb', params: [['Rev Time', 'rev', 20], ['Pre Dly', 'ms100', 35], ['Rev Tone', 'tone', 10], ['Eff Mix', 'pct', 15]], dest: [1, 4], bits: [7, 7, 5, 7, 2, 7, 5] },
    { name: 'E/R', params: [['ER Time', 'n100', 49], ['Pre Dly', 'ms100', 35], ['ER Shape', 'tone', 10], ['ER Tone', 'tone', 10], ['Eff Mix', 'pct', 25]], dest: [3, 5], bits: [7, 7, 5, 5, 7, 2, 7, 5] },
    { name: 'PP Dly', params: [['Dly Time', 'ms900', 900], ['Feedback', 'pct', 10], ['Hi Damp', 'n15', 0], ['Eff Mix', 'pct', 25]], dest: [2, 4], bits: [10, 7, 4, 7, 2, 7, 5] },
    { name: 'Dl~Pan', params: [['Dly Time', 'ms900', 900], ['FB Time', 'ms900', 900], ['Feedback', 'pct', 0], ['PanWidth', 'n15', 7], ['PanDepth', 'n15', 5], ['LFO Rate', 'lfo20', 10], ['Eff Mix', 'pct', 25]], dest: [3, 4, 5, 6, 7], bits: [10, 10, 7, 4, 4, 7, 7, 3, 7, 5] },
    { name: 'ExpMem', params: [['Exp Time', 'ms900', 900]], bits: [10] }] },
];
/** What the patch says about its use, on the lower line of the display. */
export const CATEGORIES = ['Clean1', 'Clean2', 'Clean3', 'Clean4', 'Clean5', 'Clean6', 'Lead 1', 'Lead 2', 'Lead 3', 'Lead 4', 'Lead 5', 'Lead', 'Rythm1', 'Rythm2', 'Rythm3', 'Rythm4', 'Rythm5', 'Rhythm',
  'Valve1', 'Valve2', 'Valve3', 'Valve4', 'Valve5', 'Valve', 'OD 1', 'OD 2', 'OD 3', 'OD 4', 'OD 5', 'OD', 'DIST 1', 'DIST 2', 'DIST 3', 'DIST 4', 'DIST 5', 'DIST', 'Ext 1', 'Ext2 L', 'Ext2 R', 'Ext2LR', 'Ext ON',
  'MIDI', 'Mute', 'Mono', 'Stereo', 'Line 1', 'Line 2', 'Line 3', 'H/M', 'H/R', 'Blues', 'CLN', 'AMP', 'Fusion', 'R&R', 'R&B', 'Jazz', 'Acid', 'JazzGt', 'ZOOM', 'SFX', '12AX7A', 'Turbo', '9150'];
/** The characters of a name by their code (0-95); code 10 is the space that fills it up. */
export const CHARS = '0123456789 ABCDEFGHIJKLMNOPQRSTUVWXYZ abcdefghijklmnopqrstuvwxyz @!?#$¥%&"\'(),.:;+-*/=<>^`{}|→← ';

// ---------------------------------------------------------------- the edit buffer
export const SIZE = 153, PACKED = 48, N_PATCHES = 99, NAME = 8, CATEGORY = 8, OFF = 0x80;
export const blockAt = (m) => 9 + 16 * m, TOTAL = blockAt(5), DLY2 = 145;
const BASE = [8, 13, 19, 28, 36, 45], TOTAL_BITS = [7, 2, 2, 4, 2, 5, 1];
export const word = (d, o) => d[o] | (d[o + 1] << 8);
export const setWord = (d, o, v) => { d[o] = v & 255; d[o + 1] = v >> 8; };
export const typeOf = (d, m) => Math.min(MODULES[m].types.length - 1, d[blockAt(m)] & 0x7f);
export const isOff = (d, m) => (d[blockAt(m)] & OFF) !== 0;
export const paramAt = (m, i) => blockAt(m) + 2 * i; // i from 1
/** The words after the parameters of module m, type t: [offset, how it is read]. */
export function extras(m, t) {
  const T = MODULES[m].types[t], x = MODULES[m].x;
  if (m === 3) return [[x, 'on'], [x + 2, 'src'], [DLY2, 'on'], [DLY2 + 2, 'sim', 4], [DLY2 + 4, 'sim', 5], [DLY2 + 6, 'src']];
  if (T.dest) return [[x, 'dest'], [x + 2, 'max'], [x + 4, 'src']];
  return T.sim ? [...T.sim.map((p, k) => [x + 2 * k, 'sim', p]), [x + 2 * T.sim.length, 'src']] : [];
}
const textsOfParam = (T, i) => TEXTS[T.params[i - 1][1]];
/** The highest value of an extra word in this patch. */
export function extraMax(d, m, t, [, how, p]) {
  const T = MODULES[m].types[t];
  if (how === 'src') return 30;
  if (how === 'on') return 1;
  if (how === 'dest') return T.dest.length;
  if (how === 'sim') return textsOfParam(T, p).length;
  const k = T.dest[word(d, MODULES[m].x) - 1];
  return k ? textsOfParam(T, k).length - 1 : 0;
}
/** What the unit does when a module gets another type: its starting values, nothing in real time. */
export function setType(d, m, t) {
  const T = MODULES[m].types[t], o = blockAt(m);
  d[o] = (d[o] & OFF) | t; d.fill(0, o + 1, o + 16); d.fill(0, MODULES[m].x, MODULES[m].x + 8);
  if (m === 3) d.fill(0, DLY2, DLY2 + 8);
  T.params.forEach(([, , def], i) => setWord(d, paramAt(m, i + 1), def));
}
/** EXT2 Cfg: a new use starts with the unit's values. */
export function setExt2(d, v) { [v, 0, 0, v === 3 ? 1 : 0, v === 3 ? 11 : 0, 0].forEach((x, i) => setWord(d, TOTAL + 4 + 2 * i, x)); }
const pointMax = (cfg) => (cfg === 3 ? 1 : cfg ? 3 : 0);
/** Brings every value into its range (a wrong one can stop the unit's tables); returns how many were outside. */
export function fit(d) {
  let n = 0;
  const lim = (o, max) => { if (word(d, o) > max) { setWord(d, o, max); n++; } };
  for (let i = 0; i < NAME; i++) if (d[i] >= CHARS.length) { d[i] = 10; n++; }
  if (d[CATEGORY] >= CATEGORIES.length) { d[CATEGORY] = 0; n++; }
  MODULES.forEach((M, m) => {
    if ((d[blockAt(m)] & 0x7f) >= M.types.length || d[blockAt(m) + 1]) { setType(d, m, 0); n++; }
    const t = typeOf(d, m);
    M.types[t].params.forEach(([, kind], i) => lim(paramAt(m, i + 1), TEXTS[kind].length - 1));
    for (const e of extras(m, t)) lim(e[0], extraMax(d, m, t, e));
  });
  setWord(d, TOTAL, 0); lim(TOTAL + 2, 100); lim(TOTAL + 4, 3); lim(TOTAL + 6, pointMax(d[TOTAL + 4])); lim(TOTAL + 8, 11); lim(TOTAL + 10, 2); lim(TOTAL + 12, 22); lim(TOTAL + 14, 1);
  return n;
}
/** Only the words that a stored patch keeps, all in range: what the unit gives back after a store. */
export function prepare(data) { const d = Uint8Array.from(data); fit(d); return unpack(pack(d)); }
export function initEdit() { const d = new Uint8Array(SIZE); d.fill(10, 0, NAME); MODULES.forEach((_, m) => { setType(d, m, 0); d[blockAt(m)] |= OFF; }); d[blockAt(0)] = 0; setWord(d, TOTAL + 2, 80); return d; }
export const nameOf = (d) => Array.from(d.subarray(0, NAME), (c) => CHARS[c] ?? ' ').join('').trimEnd();
export function setName(d, s) { const t = String(s ?? ''); for (let i = 0; i < NAME; i++) { const c = CHARS.indexOf(t[i] ?? ' '); d[i] = c < 0 || t[i] === ' ' ? 10 : c; } return d; }

// ---------------------------------------------------------------- the packed patch: off bit, type, then every value, low bit first
const wordsOf = (m, t) => [...MODULES[m].types[t].params.map((_, i) => paramAt(m, i + 1)), ...extras(m, t).map((e) => e[0])];
const totalWords = TOTAL_BITS.map((_, i) => TOTAL + 2 + 2 * i);
export function pack(d) {
  const p = new Uint8Array(PACKED);
  for (let i = 0; i < NAME; i++) p[i] = (d[i] & 0x7f) | (((d[CATEGORY] >> (7 - i)) & 1) << 7);
  let at = 0; const put = (v, n) => { for (let k = 0; k < n; k++, at++) if ((v >> k) & 1) p[at >> 3] |= 1 << (at & 7); };
  MODULES.forEach((M, m) => { const t = typeOf(d, m); at = BASE[m] * 8; put(isOff(d, m) ? 1 : 0, 1); put(t, M.typeBits); wordsOf(m, t).forEach((o, i) => put(word(d, o), M.types[t].bits[i])); });
  at = BASE[5] * 8; totalWords.forEach((o, i) => put(word(d, o), TOTAL_BITS[i]));
  return p;
}
export function unpack(p) {
  const d = new Uint8Array(SIZE);
  for (let i = 0; i < NAME; i++) { d[i] = p[i] & 0x7f; d[CATEGORY] |= (p[i] >> 7) << (7 - i); }
  let at = 0; const get = (n) => { let v = 0; for (let k = 0; k < n; k++, at++) v |= ((p[at >> 3] >> (at & 7)) & 1) << k; return v; };
  MODULES.forEach((M, m) => { at = BASE[m] * 8; const off = get(1), t = Math.min(get(M.typeBits), M.types.length - 1); d[blockAt(m)] = t | (off ? OFF : 0); wordsOf(m, t).forEach((o, i) => setWord(d, o, get(M.types[t].bits[i]))); });
  at = BASE[5] * 8; totalWords.forEach((o, i) => setWord(d, o, get(TOTAL_BITS[i])));
  return d;
}

// ---------------------------------------------------------------- the MIDI set-up (message 23)
export const SYS = { mode: 0, prog: 1, cc: 2, dir: 3, onoff: 4, map: 13, size: 141 };
export const SWITCHES = ['All Byp', 'Sig Mute', 'Pre AMP', 'EQ', 'MOD', 'DLY', 'REV', 'EXT1', 'EXT2'];
export function initSystem() { return Uint8Array.from([1, 0, 7, 0, 91, 80, 72, 73, 75, 76, 77, 70, 78, ...seq(128, (i) => (i % 99) + 1)]); }
export function fitSystem(data) {
  const s = Uint8Array.from(data);
  s[0] = Math.min(1, s[0]); s[1] = Math.min(2, s[1]); s[2] = Math.max(1, Math.min(31, s[2])); s[3] = Math.min(1, s[3]);
  for (let i = 0; i < 9; i++) if (s[SYS.onoff + i] < 64 || s[SYS.onoff + i] > 95) s[SYS.onoff + i] = initSystem()[SYS.onoff + i];
  for (let i = 0; i < 128; i++) s[SYS.map + i] = (s[SYS.map + i] & 0x80) | Math.max(1, Math.min(99, s[SYS.map + i] & 0x7f));
  return s;
}

// ---------------------------------------------------------------- messages: F0 52 <channel - 1> 08 <message> ... F7
/** Seven bytes as eight: first their top bits (bit k = byte k), then the bytes without them. */
const to7 = (b) => { const out = []; for (let i = 0; i < b.length; i += 7) { const g = Array.from(b.slice(i, i + 7)); out.push(g.reduce((a, v, k) => a | ((v >> 7) << k), 0), ...g.map((v) => v & 0x7f)); } return out; };
const from7 = (b) => { const out = []; for (let i = 0; i < b.length; i += 8) for (let k = 1; k < 8 && i + k < b.length; k++) out.push(b[i + k] | (((b[i] >> (k - 1)) & 1) << 7)); return Uint8Array.from(out); };
const send = (ctx, ...b) => [0xf0, 0x52, ctx?.channel ?? 0, 0x08, ...b, 0xf7];
export const msg = {
  getEdit: (ctx) => send(ctx, 0x11), getAll: (ctx) => send(ctx, 0x13), getSystem: (ctx) => send(ctx, 0x16),
  store: (n, ctx) => send(ctx, 0x12, n + 1), // the edit buffer as patch n + 1; the unit answers with 14
  edit: (d, ctx) => send(ctx, 0x21, ...to7(d)),
  all: (packed, ctx) => send(ctx, 0x22, ...to7(packed.flatMap((p) => Array.from(p)))),
  system: (s, ctx) => send(ctx, 0x23, ...s.slice(0, SYS.map), ...to7(s.slice(SYS.map)), 0, 0, 0, 0, 0, 0, 0, 0),
};
export const isZoom = (r) => r?.[0] === 0xf0 && r[1] === 0x52 && r[3] === 0x08 && r.at(-1) === 0xf7;
export const idOf = (r) => r[4];
const LEN = { 0x21: 181, 0x22: 5437, 0x23: 174 };
const whole = (id) => (r) => isZoom(r) && r[4] === id && r.length === LEN[id];
export const isEdit = whole(0x21), isAll = whole(0x22), isSystem = whole(0x23);
export const editFrom = (r) => from7(r.slice(5, -1)).slice(0, SIZE);
export const patchesFrom = (r) => { const b = from7(r.slice(5, -1)); return seq(N_PATCHES, (n) => b.slice(n * PACKED, (n + 1) * PACKED)); };
export const systemFrom = (r) => Uint8Array.from([...r.slice(5, 5 + SYS.map), ...from7(r.slice(5 + SYS.map, -1)).slice(0, 128)]);
/** Why a message must not go out. */
export function harmful(r) {
  if (!isZoom(r)) return null;
  if (r[4] === 0x22) return 'All patches in one message (22): when it is cut off, and always with software 0000, the unit loads its factory patches over all 99 at the next power on. The editor stores patches one by one.';
  if ([0x21, 0x23].includes(r[4]) && r.length !== LEN[r[4]]) return 'This message does not have the length that the 9150 needs.';
  return null;
}
