// Kawai MP7, MP7SE, MP11 and MP11SE: their messages and their files (docs/devices/kawai-mp7.md).
//   MP7, MP11       F0 40 ch 10 00 mm 40 aMSB aLSB size data F7: a byte of the setup by its place. Nothing can be asked for.
//   MP7SE, MP11SE   F0 40 ch 10 00 mm cc ss pp data F7: a setting by its number. The unit can be asked for it (askFor, isAnswer).
// Both ways use one table here: which bytes of the setup a message holds.
import * as D from './kawai-mp7-data.js';
import { KINDS, INT, EXT, ZONES } from './kawai-mp7-params.js';

export const MAKER = 0x40, upTo = (n) => Array.from({ length: n }, (_, i) => i);
const chan = (ch) => (ch ?? 0) & 15;

// ------------------------------------------------------------------ the numbers of the SE models
/** cc ss (one number) of a setting of an internal section, by its byte there. Lists: a message with several bytes. */
const INTERNAL = {
  0x5506: [0], 0x5558: [4], 0x5559: [5], 0x555a: [6], 0x5001: [7], 0x5013: [8], 0x5004: [9], 0x5002: [0xa], 0x5005: [0xb], 0x5003: [0xc], 0x5007: [0xd], 0x5025: [0xf], 0x5008: [0x10], 0x555d: [0x11], 0x5012: [0x12], 0x5014: [0x13],
  0x5530: [0x14], 0x5533: [0x16], 0x5532: [0x17], 0x553a: [0x18], 0x5534: [0x19], 0x5535: [0x1a], 0x5538: [0x1b], 0x5539: [0x1c], 0x5022: [0x1d], 0x5307: [0x21], 0x5308: [0x22, 0x23], 0x5309: [0x24], 0x530a: [0x25], 0x5305: [0x27],
  0x554f: [0x29], 0x5550: [0x2a], 0x5303: [0x2b], 0x5302: [0x2c], 0x530c: [0x2d], 0x530b: [0x2e], 0x5505: [0x2f], 0x5511: [0x30, 0x31], 0x5520: [0x3c], 0x5521: [0x3d, 0x3e], 0x5507: [0x49], 0x5503: [0x4a], 0x5020: [0x4d], 0x555c: [0x56],
  0x5502: [0x5a], 0x5540: [0x5b], 0x5541: [0x5c], 0x5542: [0x5d], 0x5543: [0x5e], 0x5544: [0x5f], 0x5545: [0x60], 0x5546: [0x61], 0x555b: [0x62], 0x5547: [0x63], 0x5549: [0x64], 0x5548: [0x65], 0x554a: [0x66], 0x554b: [0x67], 0x554c: [0x68], 0x554d: [0x69], 0x554e: [0x6a],
  0x5554: [0x6b], 0x5555: [0x6c], 0x5556: [0x6d], 0x5557: [0x6e], 0x5551: [0x6f], 0x5552: [0x70], 0x5553: [0x71], 0x590a: [0x7b], 0x590b: [0x7c], 0x590c: [0x7d], 0x590d: [0x7e], 0x590e: [0x7f], 0x590f: [0x80], 0x5501: [0x92], 0x5536: [0x93], 0x5537: [0x94], 0x500a: [0x95], 0x5015: [0x96], 0x5023: [0x97],
};
const ZONE = { 0x5506: [0], 0x5802: [1], 0x580b: [2], 0x580f: [3], 0x580e: [4], 0x5307: [5], 0x5308: [6, 7], 0x5309: [8], 0x530a: [9], 0x5305: [0xb], 0x554f: [0xd], 0x5550: [0xe], 0x5303: [0xf], 0x5302: [0x10], 0x530c: [0x11], 0x530b: [0x12], 0x555c: [0x1c], 0x5501: [0x1d], 0x580d: [0x2f], 0x555d: [0x35], 0x5023: [0x36] };
const ALL = { 0x5110: [0x1b], 0x5111: [0x1c], 0x5112: [0x1d], 0x5113: [0x1e], 0x5114: [0x1f], 0x5117: [0x20], 0x5115: [0x21], 0x5118: [0x22], 0x5116: [0x23], 0x5508: [0x24], 0x5509: [0x25], 0x550a: [0x26], 0x5501: [0x3c], 0x5301: [0x3d], 0x5302: [0x3e], 0x5603: [0x43], 0x5601: [0x44, 0x45], 0x5306: [0x46] };
/** Which controller is which: the number in a message, and the byte of its switch. */
const CONTROLS = { 0: 0x4e, 1: 0x4f, 3: 0x50, 4: 0x51, 7: 0x52, 10: 0x53, 9: 0x55, 11: 0x57, 12: 0x58, 5: 0x98 }, ZONE_CONTROLS = { 0: 0x14, 1: 0x15, 3: 0x16, 4: 0x17, 7: 0x18, 10: 0x19, 9: 0x1b, 5: 0x37 }, PEDALS = [0, 1, 3, 4, 7, 5], METERS = [[1, 2], [2, 2], [3, 2], [4, 2], [5, 2], [3, 3], [6, 3], [7, 3], [9, 3], [12, 3]];
/** Numbers a setup keeps in another way than a message has them: [to the message, from it]. */
const DRAWBAR = [(v) => D.barOf(v), (v) => D.barValue(v)], TOUCHES = [5, 2, 1, 0, 4, 3], TOUCH = [(v) => TOUCHES[v] ?? v, (v) => (v < 6 ? TOUCHES.indexOf(v) : v)], user = (n) => [(v) => (v < n ? v : v - n + 64), (v) => (v > 63 ? v - 64 + n : v)], STRETCH = user(9), TEMPERAMENT = user(7), KEY_VOLUME = [(v) => (v < 5 ? v : v + 0x3b), (v) => (v < 5 ? v : v - 0x3b)];

/** Every message of an SE model that belongs to a setup: {cc, ss, pp, pre: the first data bytes, at: the setup's bytes after them}. */
function build(kind) {
  const k = KINDS[kind], out = [], n = k.parts.length, put = (num, pp, at, o) => out.push({ cc: num >> 8, ss: num & 255, pp, pre: [], at, ...o }), sections = (t, a, pp) => { for (const [num, l] of Object.entries(t)) put(Number(num), pp, l.map((x) => a + x)); };
  for (const p of upTo(n)) {
    const a = INT(kind, p); put(0x5500, p, [a + 2, a + 3], { tone: true }); put(0x500f, p, [a + 1], { code: KEY_VOLUME }); put(0x5000, p, [a + 0x26], { code: TOUCH }); put(0x500b, p, [a + 0x1e], { code: STRETCH }); put(0x500d, p, [a + 0x1f, a + 0x20], { code: TEMPERAMENT }); put(0x5006, p, [a + 0xe], { family: ['piano', 'organ', 'other'] }); put(0x5024, p, [a + 0xe], { family: ['epiano'] });
    sections(INTERNAL, a, p); put(0x5531, p, [a + 0x15], { post: [0] }); for (const i of upTo(10)) { put(0x5512 + i, p, [a + 0x32 + i]); put(0x5522 + i, p, [a + 0x3f + i]); } for (const i of upTo(9)) put(0x5901 + i, p, [a + 0x72 + i], { code: DRAWBAR });
    for (const [i, rel] of Object.entries(CONTROLS)) if (k.seven || i !== '1') put(0x5404, p, [a + rel + (k.seven || i !== '0' ? 0 : 1)], { pre: [Number(i)] }); put(0x5405, p, [a + 0x54], { pre: [10, 0] }); for (const i of upTo(8)) put(0x5403, p, [a + 0x82 + i], { pre: [i], wide: true });
  }
  for (const z of upTo(ZONES)) {
    const a = EXT(kind, z), pp = n + z; sections(ZONE, a, pp); put(0x5000, pp, [a + 0xa], { code: TOUCH }); put(0x5809, pp, [a + 0x13], { pre: [0] }); for (const i of upTo(4)) put(0x580a, pp, [a + 0x30], { pre: [i], bit: 8 >> i });
    for (const [i, rel] of Object.entries(ZONE_CONTROLS)) if (k.seven || i !== '1') put(0x5404, pp, [a + rel + (k.seven || i !== '0' ? 0 : 1)], { pre: [Number(i)] }); put(0x5405, pp, [a + 0x1a], { pre: [10, 0] }); for (const i of upTo(8)) put(0x5403, pp, [a + 0x1f + i], { pre: [i], wide: true });
  }
  sections(ALL, 0, 0x7f); put(0x5609, 0x7f, [0x3f, 0x40], { rhythm: true }); put(0x5602, 0x7f, [0x41], { meter: true });
  // the MP11 has no damper apart: its right pedal has that number
  PEDALS.forEach((i, j) => { if (!k.seven && i === 1) return; const at = 0x2e + (k.seven || j ? j : 1); put(0x5405, n + 5, [at], { pre: [i, 0] }); put(0x5405, n + 6, [at + 6], { pre: [i, 0] }); }); put(0x5405, 0x7f, [0x3a], { pre: [11, 0] }); put(0x5405, 0x7f, [0x3b], { pre: [12, 0] });
  return out;
}
const tables = {};
export const messagesOf = (kind) => (tables[kind] ??= build(kind));
const byByte = {}, indexOf = (kind) => { if (!byByte[kind]) { const m = byByte[kind] = new Map(); for (const x of messagesOf(kind)) for (const a of x.at) { if (!m.has(a)) m.set(a, []); m.get(a).push(x); } } return byByte[kind]; };

const head = (kind, ch) => [0xf0, MAKER, chan(ch), 0x10, 0, KINDS[kind].id];
export const RHYTHM_STARTS = [0, 9, 15, 25, 31, 39, 48, 51, 60, 71, 75, 86, 93];
function dataOf(kind, x, d) {
  if (x.tone) { const [prog, msb, lsb] = D.GM[kind][D.placeOf(kind, d[x.at[0]] * 128 + d[x.at[1]])] ?? D.GM[kind][0]; return [msb, lsb, prog]; }
  if (x.meter) return METERS[d[x.at[0]]] ?? METERS[3];
  if (x.rhythm) return [(RHYTHM_STARTS[d[x.at[0]]] ?? 0) + d[x.at[1]]];
  const v = x.at.map((a) => d[a]); if (x.bit) return [...x.pre, v[0] & x.bit ? 1 : 0]; if (x.wide) return [...x.pre, v[0] >> 7, v[0] & 127]; if (x.code) return [x.code[0](v[0]), ...v.slice(1)]; return [...x.pre, ...(x.at[0] === 0x3a || x.at[0] === 0x3b ? [v[0] & 63] : v), ...(x.post ?? [])];
}
export const seMessage = (kind, x, d, ch) => [...head(kind, ch), x.cc, x.ss, x.pp, ...dataOf(kind, x, d), 0xf7];
/** A byte of a setup of the MP7 or MP11. The sound and the knobs go as two data bytes. */
export function byteMessage(kind, d, at, ch) {
  const rel = at - KINDS[kind].int, inside = rel >= 0 && at < KINDS[kind].ext ? rel % KINDS[kind].step : -1, zone = at >= KINDS[kind].ext ? (at - KINDS[kind].ext) % KINDS[kind].extStep : -1;
  // the MP7 puts the number of the first drawbar into the last one, and passes over the other eight (its system 1.16)
  if (kind === 'mp7' && inside === 0x7a) return [...head(kind, ch), 0x40, (at - 8) >> 7, (at - 8) & 127, 1, D.barOf(d[at]), 0xf7];
  if (at === 0x3a || at === 0x3b) return [...head(kind, ch), 0x40, 0, at, 1, d[at] & 63, 0xf7]; // bit 6: the unit's own mark, the button is on
  const data = inside === 2 ? [d[at], d[at + 1]] : (inside >= 0x82 && inside < 0x8a) || (zone >= 0x1f && zone < 0x27) ? [d[at] >> 7, d[at] & 127] : [d[at]]; return [...head(kind, ch), 0x40, at >> 7, at & 127, data.length, ...data, 0xf7];
}
/** What the MP11 would cut down: for its MIDI OUT zones it takes a pedal or wheel up to CC 17 and a bend range up to 7. Such a value is not sent. */
const refused = (kind, d, at) => { if (kind !== 'mp11') return false; const z = at >= KINDS.mp11.ext ? (at - KINDS.mp11.ext) % KINDS.mp11.extStep : -1; return ((at > 0x34 && at < 0x3a) || z === 0x1a) ? d[at] > 17 : z === 0x1c && d[at] > 7; };
/** The messages that set the byte `at` of a setup. family(p): what sort of sound section p plays (its key-off noise has two numbers). */
export function forByte(kind, d, at, ch, family) {
  const k = KINDS[kind]; if (refused(kind, d, at)) return []; if (!k.se) { const rel = at - k.int; return [byteMessage(kind, d, rel >= 0 && at < k.ext && rel % k.step === 3 ? at - 1 : at, ch)]; }
  return (indexOf(kind).get(at) ?? []).filter((x) => !x.family || x.family.includes(family(x.pp))).map((x) => seMessage(kind, x, d, ch));
}

/** A setting that came in, as [[byte, value]...], or null. */
export function changesOf(kind, m) {
  const k = KINDS[kind]; if (!isSetting(kind, m)) return null; const [cc, ss, pp] = [m[6], m[7], m[8]], data = Array.from(m.slice(9, -1));
  if (!k.se) {
    if (cc !== 0x40) return null; let at = ss * 128 + pp; const v = data.slice(1, 1 + data[0]), rel = at >= k.int && at < k.ext ? (at - k.int) % k.step : -1; if (at >= k.size || v.length !== data[0]) return null;
    if (kind === 'mp7' && rel === 0x72 && v[0] < 9) return [[at + 8, D.barValue(v[0])]];
    if (v.length === 2 && rel !== 2) return at === 0x19 ? [[0x19, v[0]], [0x1a, v[1]]] : at === 0x44 ? [[0x44, v[0]], [0x45, v[1]]] : [[at, v[0] * 128 + v[1]]];
    if (!k.seven && (at === 0x2e || at === 0x34 || rel === 0x4e || (at >= k.ext && (at - k.ext) % k.extStep === 0x14))) at++; return v.map((x, i) => [at + i, x]);
  }
  const x = messagesOf(kind).find((y) => y.cc === cc && y.ss === ss && y.pp === pp && y.pre.every((b, i) => data[i] === b)); if (!x) return null; const v = data.slice(x.pre.length);
  if (x.tone) { const i = D.GM[kind].findIndex(([p, a, b]) => a === v[0] && b === v[1] && p === v[2]); if (i < 0) return null; const n = D.numberOf(kind, i); return [[x.at[0], n >> 7], [x.at[1], n & 127]]; }
  if (x.meter) { const i = METERS.findIndex(([a, b]) => a === v[0] && b === v[1]); return i < 0 ? null : [[x.at[0], i]]; }
  if (x.rhythm) { let c = RHYTHM_STARTS.length - 1; while (c > 0 && RHYTHM_STARTS[c] > v[0]) c--; return [[x.at[0], c], [x.at[1], v[0] - RHYTHM_STARTS[c]]]; }
  if (cc === 0x51 && ss === 0x10) return [[x.at[0], v[0] ? 1 : 0]]; // the answer has 40 (hex) for on
  if (x.bit) return [[x.at[0], v[0], x.bit]]; if (x.wide) return [[x.at[0], v[0] * 128 + v[1]]]; if (v.length < x.at.length) return null; return x.at.map((a, i) => [a, x.code && !i ? x.code[1](v[i]) : v[i]]);
}
export const put = (d, list) => { for (const [at, v, bit] of list) d[at] = bit ? (v ? d[at] | bit : d[at] & ~bit) : v; return d; };

export const isOwn = (kind, m) => m[0] === 0xf0 && m[1] === MAKER && m[4] === 0 && m[5] === KINDS[kind].id;
const isSetting = (kind, m) => isOwn(kind, m) && m[3] === 0x10 && m.length > 9 && m[m.length - 1] === 0xf7;

// ------------------------------------------------------------------ asking an SE model (not in its manual; read from its program)
const LINK = [8, 2];
export const openLink = (ch) => [0xf0, MAKER, chan(ch), 0x31, ...LINK, 2, 0xf7], closeLink = (ch) => [0xf0, MAKER, chan(ch), 0x31, ...LINK, 3, 0xf7];
export const askFor = (ch, cc, ss, pp) => [0xf0, MAKER, chan(ch), 2, ...LINK, cc, ss, pp, 0xf7], thanks = (ch, m) => [0xf0, MAKER, chan(ch), 7, ...LINK, m[6], m[7], m[8], 0xf7];
export const isEnd = (kind, m) => isOwn(kind, m) && m[3] === 3;
/** What to ask for the bytes given: each number once; the unit answers for every section. */
export const questionsOf = (kind, bytes) => [...new Set(messagesOf(kind).filter((x) => x.at.some((a) => bytes.includes(a))).map((x) => (x.cc << 8) | x.ss))].map((n) => [n >> 8, n & 255]);

// ------------------------------------------------------------------ files on a USB memory
const HEAD = 16, VERSION = { mp7: 'V1.16 ', mp11: 'V1.16 ', mp7se: 'V1.06 ', mp11se: 'V1.06 ' }, FLASH = 0x50000, SETUPS = { 7: [50, 50, 50, 50, 56], 11: [40, 56, 56, 56] };
const header = (kind, what) => [0x68, 0x4b, 0x4d, 0x30 + what, 0xff, ...KINDS[kind].tag, ...[...VERSION[kind]].map((c) => c.charCodeAt(0))];
export const COUNT = (kind) => (KINDS[kind].seven ? 256 : 208);
/** {what: 2 to 6, kind} of a file of one of the four, or null. */
export function fileOf(b) { if (b.length <= HEAD || b[0] !== 0x68 || b[1] !== 0x4b || b[2] !== 0x4d || b[4] !== 0xff) return null; const kind = Object.keys(KINDS).find((k) => KINDS[k].tag.every((x, i) => b[5 + i] === x)); return kind ? { kind, what: b[3] - 0x30 } : null; }
/** The setups in a file: of one setup (.km6), of all (.km3) or a backup (.km4). null: no setups of this model. */
export function setupsIn(kind, b) {
  const f = fileOf(b), size = KINDS[kind].size; if (f?.kind !== kind) return null; const at = (o) => Uint8Array.from(b.subarray(o, o + size));
  if (f.what === 6) return b.length >= HEAD + size ? [at(HEAD)] : null; if (f.what === 3) return b.length >= HEAD + size * COUNT(kind) ? upTo(COUNT(kind)).map((i) => at(HEAD + i * size)) : null;
  if (f.what === 4 && b.length >= HEAD + FLASH) return SETUPS[KINDS[kind].seven ? 7 : 11].flatMap((n, s) => upTo(n).map((i) => at(HEAD + s * 0x10000 + i * size))); return null;
}
export const setupFile = (kind, d) => Uint8Array.from([...header(kind, 6), ...d]);
export const allFile = (kind, list) => { const out = new Uint8Array(HEAD + list.length * KINDS[kind].size); out.set(header(kind, 3)); list.forEach((d, i) => out.set(d, HEAD + i * KINDS[kind].size)); return out; };
