// The messages of the Akai Z4, Z8 and MPC4000 and the editor's own picture of a program, a multi and a sample.
// Read from OS 1.45 (Z8) and 1.71 (MPC4000) running in an emulator (tools/akai/z48_machine.py); docs/devices/akai-mpc4000.md.
//
//   F0 47 5F bb [references] ss ii data F7     bb: the unit's ID 0-31 (0: everybody) + 32 x how many reference bytes follow
//     answers, the references repeated: 4F received; then 44 ss ii done, 52 ss ii values, or 45 ss ii lo hi refused
//   ss = 60 + kind: a message for one object by its handle (4 bytes), many items at once, each as {length, item, data}:
//     60 sample, 61 keygroup (its number follows the handle) and, two lower, its zones, 62 program, 63 multi, 64 the effects of a multi
// Values: byte; sign, byte; 7 bits low and high; sign, low, high; 4 or 8 times 7 bits; text ended by 0. An answer has a type byte before each.

export const NAME = 20;
/** Characters of a name; the units turn " * / : < > ? \ | into _. */
export const CHARS = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).filter((c) => !'"*/:<>?\\|'.includes(c)).join('');
export const clean = (s) => [...String(s)].filter((c) => CHARS.includes(c)).join('').trim().slice(0, NAME).trim();
export const NONE = [127, 127, 127, 127]; // a handle not known yet (def.awaitOnSend puts it in)

// ------------------------------------------------------------------ values
const low7 = (v, n) => Array.from({ length: n }, (_, i) => Math.floor(v / 128 ** i) & 127);
export function encode(type, v) {
  switch (type) {
    case 'b': return [v & 127];
    case 'sb': return [v < 0 ? 1 : 0, Math.abs(v) & 127];
    case 'w': return low7(v, 2);
    case 'sw': return [v < 0 ? 1 : 0, ...low7(Math.abs(v), 2)];
    case 'sd': return [v < 0 ? 1 : 0, ...low7(Math.abs(v), 4)];
    case 'd': return low7(v, 4);
    case 'q': return low7(v, 8);
    case 's': return [...[...String(v)].map((c) => c.charCodeAt(0) & 127), 0];
    default: throw new Error(type);
  }
}
/** One value sent without a type byte, from b at i: [value, bytes read]. */
export function decode(type, b, i = 0) {
  const u = (o, n) => { let v = 0; for (let k = n - 1; k >= 0; k--) v = v * 128 + (b[i + o + k] ?? 0); return v; }, sign = (v) => (b[i] && v ? -v : v);
  switch (type) {
    case 'b': return [u(0, 1), 1];
    case 'sb': return [sign(u(1, 1)), 2];
    case 'w': return [u(0, 2), 2];
    case 'sw': return [sign(u(1, 2)), 3];
    case 'sd': return [sign(u(1, 4)), 5];
    case 'd': return [u(0, 4), 4];
    case 'q': return [u(0, 8), 8];
    default: { let s = ''; let k = i; while (k < b.length && b[k]) s += String.fromCharCode(b[k++]); return [s, k - i + 1]; }
  }
}
const TYPES = ['b', 'sb', 'w', 'sw', 'd', 'sd', 'q', 'sq', 's'];
export const typeCode = (t) => TYPES.indexOf(t);
/** The values of an answer, each behind its type byte. A handle comes as 4 bytes. */
export function values(b) {
  const out = [];
  for (let i = 0; i < b.length;) {
    const t = b[i++]; if (t === 0x20) continue; // a list: its members follow, typed
    if (t > 8 && t < 12) { out.push([...b.slice(i, i + t - 7)]); i += t - 7; continue; }
    if (!TYPES[t] || t === 7) return null; const [v, n] = decode(TYPES[t], b, i); out.push(v); i += n;
  }
  return out;
}
export const handleOf = (n) => low7(n, 4);

// ------------------------------------------------------------------ messages
export const message = (body, ref = null) => Uint8Array.from([0xf0, 0x47, 0x5f, ...(ref === null ? [0] : [0x40, ref & 127, (ref >> 7) & 127]), ...body, 0xf7]);
export const isUnit = (b) => b?.[0] === 0xf0 && b[1] === 0x47 && b[2] === 0x5f && b.length > 6 && b[b.length - 1] === 0xf7;
/** What an answer or a message says: {ref, code, sec, item, data} (code null: a message to the unit). */
export function parse(b) {
  if (!isUnit(b)) return null; const n = b[3] >> 5, ref = n === 2 ? b[4] | (b[5] << 7) : null, p = b.subarray(4 + n, -1);
  if ([0x44, 0x45, 0x4f, 0x52].includes(p[0])) return { ref, code: p[0], sec: p[1], item: p[2], data: p.subarray(3) };
  return { ref, code: null, sec: p[0], item: p[1], data: p.subarray(2) };
}
const KIND = { sample: [0x60, 2], zone: [0x61, 2], keygroup: [0x61, 6], program: [0x62, 2], multi: [0x63, 2], fx: [0x64, 2] };
/** The bodies of the messages that set or ask items of one object: entries [[item, ...data], ...], as many as fit in 256 bytes. */
export function batches(kind, set, handle, kg, entries, room = 220) {
  const [sec, op] = KIND[kind], head = [sec, op + (set ? 0 : 1), ...handle, ...(kind === 'zone' || kind === 'keygroup' ? [kg] : [])], out = []; let at = null, n = 0;
  for (const e of entries) { if (!at || n + e.length + 1 > room) { out.push(at = { body: [...head], entries: [] }); n = head.length; } at.body.push(e.length, ...e); at.entries.push(e); n += e.length + 1; }
  return out;
}
/** A message for one object read back: {kind, set, handle, kg, entries: [[item, ...data]]}, or null. */
export function unbatch(m) {
  const p = parse(m); if (!p || p.code !== null || p.sec < 0x60 || p.sec > 0x64) return null;
  const f = Object.entries(KIND).find(([, [s, op]]) => s === p.sec && (p.item === op || p.item === op + 1)); if (!f || p.data.length < 5) return null;
  const kg = f[0] === 'zone' || f[0] === 'keygroup', entries = []; let i = kg ? 5 : 4; while (i < p.data.length) { const n = p.data[i]; if (!n || i + 1 + n > p.data.length) return null; entries.push([...p.data.subarray(i + 1, i + 1 + n)]); i += n + 1; }
  return { kind: f[0], set: p.item === f[1][1], handle: [...p.data.subarray(0, 4)], kg: kg ? p.data[4] : 0, entries };
}

// ------------------------------------------------------------------ the picture: where each item stands
// [item, type, count of its index (0: none), first index]. In the picture: names 20 characters, the rest 16 bits (a sample's points 32).
const PROGRAM = [[0x01, 'b'], [0x03, 'b'], [0x08, 'w'], [0x0a, 'b'], [0x0b, 'b'], [0x0c, 'sw'], [0x0d, 'b'], [0x10, 'b'], [0x11, 'b'], [0x12, 'b'], [0x13, 'b'], [0x14, 'b'], [0x15, 'sb'], [0x30, 'sw'], [0x31, 'b'], [0x33, 'b'],
  [0x40, 'b'], [0x41, 'b'], [0x42, 'b'], [0x43, 'sb'], [0x44, 'b'], [0x45, 'b'], [0x46, 'b'], [0x47, 'b'], [0x48, 'b'], [0x49, 'b'], [0x34, 'sb', 12], [0x18, 'b', 96], [0x21, 'w', 64], [0x22, 'w', 64], [0x24, 'b', 64]];
// (a keygroup's item 01 is the group of the whole program)
const KEYGROUP = [[0x04, 'b'], [0x05, 'b'], [0x06, 'b'], [0x07, 'b'], [0x08, 'sw'], [0x09, 'b'], [0x0a, 'b'], [0x0e, 'b'], [0x10, 'sw'], [0x11, 'sw'], [0x18, 'b'], [0x19, 'w'], [0x23, 'b'],
  [0x20, 'b', 4], [0x21, 'b', 4], [0x22, 'b', 4], ...[0x30, 0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37].map((i) => [i, 'b', 3]), [0x42, 'b', 2, 1], [0x43, 'b', 1],
  [0x50, 'b', 2], [0x51, 'b', 2], [0x52, 'b', 2], [0x53, 'b', 2], [0x54, 'w', 2], [0x55, 'sb', 2], [0x56, 'b', 2], [0x57, 'b', 2], [0x58, 'b', 2], [0x59, 'b', 2]];
const ZONE = [[0x01, 's'], [0x02, 'sw'], [0x03, 'b'], [0x04, 'b'], [0x05, 'sb'], [0x06, 'sw'], [0x07, 'b'], [0x08, 'b'], [0x09, 'sw'], [0x0a, 'b'], [0x0b, 'b'], [0x0c, 'b'], [0x0d, 'b']].map(([i, t]) => [i, t, 4, 1]);
const MULTI = [[0x01, 'b'], [0x02, 'b'], [0x03, 'b'], [0x08, 'w'], [0x30, 'b'], [0x31, 'b'], [0x32, 'w'], [0x33, 'sb'], [0x34, 'w'], [0x35, 'sb'], [0x36, 'w'], [0x37, 'sb'],
  [0x50, 'b', 8], [0x51, 'w', 8], [0x52, 'w', 8], [0x53, 'b', 8], [0x54, 'sb', 8], [0x55, 'sb', 8], [0x56, 'w', 8], [0x57, 'b', 8]];
// (a part's item 1D is the number of the program in it: the program's own)
const PART = [[0x0a, 's'], [0x10, 'b'], [0x11, 'b'], [0x12, 'b'], [0x13, 'sw'], [0x14, 'b'], [0x15, 'b'], [0x16, 'b'], [0x17, 'sw'], [0x18, 'sw'], [0x1a, 'b'], [0x1b, 'b'], [0x1c, 'b'], [0x1f, 'b'], [0x40, 'b']].map(([i, t]) => [i, t, 1]);
const SAMPLE = [[0x01, 'b'], [0x24, 'b'], [0x25, 'sw'], [0x26, 'b'], [0x20, 'q'], [0x21, 'q'], [0x22, 'q'], [0x38, 'b'], [0x44, 'b'], [0x50, 'q'], [0x51, 'd'], [0x52, 'b'], [0x54, 'b'], [0x55, 'b'],
  [0x30, 'q', 8], [0x31, 'q', 8], [0x32, 'q', 8], [0x33, 'b', 8], [0x34, 'sb', 8], [0x35, 'b', 8], [0x36, 'b', 8], [0x37, 'w', 8], [0x40, 'q', 32], [0x41, 'q', 32], [0x42, 'q', 32]];
/** A table with places from byte `at`: {at(item, index), size, all: [[item, type, index or null, place]]}. */
function lay(table, at = 0, width = 2) {
  const map = new Map(), all = []; let o = at;
  for (const [item, type, n = 0, first = 0] of table) { map.set(item, { type, n, first, o, w: type === 's' ? NAME : width }); for (let i = 0; i < Math.max(1, n); i++) { all.push([item, type, n ? i + first : null, o]); o += type === 's' ? NAME : width; } }
  return { size: o, all, map, at: (item, index = null) => { const e = map.get(item); if (!e) return -1; const i = e.n ? (index ?? e.first) - e.first : 0; return i < 0 || i >= Math.max(1, e.n) ? -1 : e.o + i * e.w; }, type: (item) => map.get(item)?.type };
}
export const P = lay(PROGRAM, NAME), K = lay(KEYGROUP), Z = lay(ZONE, K.size), M = lay(MULTI, NAME), T = lay(PART), H = lay(SAMPLE, NAME, 4);
export const PINS = 64, HEAD = P.size, LEVELS = Z.size, KG = LEVELS + PINS; // a keygroup: its items, its 4 zones, its level of each of the 64 modulation connections (1 byte)
export const FX = 4, FX_PARAMS = 11, FX_SIZE = 2 * (5 + FX_PARAMS), FXAT = M.size; // a multi's 4 effects: mute, input, output, effect, on, 11 parameters
export const MASK = FXAT + FX * FX_SIZE, TYPES_N = 101, MHEAD = MASK + 4 * TYPES_N; // then what each MIDI channel ignores: 101 kinds of message, a bit for each of 32 channels
export const PART_SIZE = T.size, SAMPLE_SIZE = H.size;
export const FX_ITEMS = [[0x20, 'b'], [0x21, 'b'], [0x22, 'b'], [0x31, 'w'], [0x40, 'b']];
export const fxAt = (c, i) => FXAT + c * FX_SIZE + 2 * i;

export const g16 = (d, o) => (((d[o] << 8) | d[o + 1]) ^ 0x8000) - 0x8000, p16 = (d, o, v) => { d[o] = (v >> 8) & 255; d[o + 1] = v & 255; };
export const g32 = (d, o) => g16(d, o) * 65536 + ((d[o + 2] << 8) | d[o + 3]), p32 = (d, o, v) => { p16(d, o, Math.floor(v / 65536)); p16(d, o + 2, v & 65535); };
export const gName = (d, o = 0) => { let s = ''; for (let i = 0; i < NAME && d[o + i]; i++) s += String.fromCharCode(d[o + i]); return s; };
export const pName = (d, s, o = 0) => { for (let i = 0; i < NAME; i++) d[o + i] = i < s.length ? s.charCodeAt(i) & 127 : 0; return d; };
const read = (d, type, o, w = 2) => (type === 's' ? gName(d, o) : w === 4 ? g32(d, o) : g16(d, o)), write = (d, type, o, v, w = 2) => { if (type === 's') pName(d, String(v), o); else if (w === 4) p32(d, o, v); else p16(d, o, v); };

export const kgCount = (d) => Math.floor((d.length - HEAD) / KG), kgAt = (k) => HEAD + KG * k;
export const partCount = (d) => Math.floor((d.length - MHEAD) / PART_SIZE), partAt = (i) => MHEAD + PART_SIZE * i;
const ref = (item, index) => (index === null ? [item] : [item, index]);
const setsOf = (t, d, b, keep = () => true, w = 2) => t.all.filter(([i, , x]) => keep(i, x)).map(([item, type, index, o]) => [...ref(item, index), ...encode(type, read(d, type, b + o, w))]);

// ------------------------------------------------------------------ a program
export const TYPE = 0x03, isDrum = (d) => g16(d, P.at(TYPE)) === 1;
export const pinUsed = (d, p) => g16(d, P.at(0x21, p)) !== 0 && g16(d, P.at(0x22, p)) !== 0;
export const levelAt = (k, p) => kgAt(k) + LEVELS + p, s8 = (v) => (v > 127 ? v - 256 : v);
export const LEVELS0 = [34, 0, 20, 15];
/** A keygroup as the units make it. */
export function newKeygroup(note = null, mpc = false) { // note: of a DRUM program
  const d = new Uint8Array(KG), k = (item, v, i = null) => p16(d, K.at(item, i), v), z = (item, v) => { for (let i = 1; i < 5; i++) p16(d, Z.at(item, i), v); };
  k(4, note ?? 0); k(5, note ?? 127); k(8, -400); k(9, 1); k(0x0e, 64); for (let i = 0; i < 4; i++) k(0x21, 100, i);
  [[1, 100, 50, 100, 15, 0, 0, 0], [50, 100, 50, 100, 15, 100, 0, 0], [50, 100, 50, 100, 15, 100, 0, 0]].forEach((e, i) => e.forEach((v, j) => k(0x30 + j, v, i)));
  for (let i = 0; i < 2; i++) { k(0x50, 58, i); k(0x58, 1, i); if (mpc) k(0x59, 1, i); } z(3, 50); z(7, note === null ? 1 : 0); z(0x0b, 127); LEVELS0.forEach((v, p) => { d[LEVELS + p] = v; }); return d;
}
const PLAIN = newKeygroup(), DRUM = newKeygroup(0), SAME = (item) => item === 0x59; // (LFO sync comes on in the MPC4000, off in the Z8: always sent)
/** The requests that bring a whole program of n keygroups: [{body, take(data, values) -> bool}]. pins: the connections in use (null: not known, all of them). */
export function programAsks(handle, n, pins = null) {
  const out = [], add = (kind, kg, entries, put) => { for (const b of batches(kind, false, handle, kg, entries.map((e) => e.ask))) { const mine = entries.splice(0, b.entries.length); out.push({ body: b.body, take: (d, v) => { const want = mine.reduce((a, e) => a + (e.n ?? 1), 0); if (v?.length !== want) return false; let i = 0; for (const e of mine) { put(d, e, v.slice(i, i + (e.n ?? 1))); i += e.n ?? 1; } return true; } }); } };
  add('program', 0, P.all.map(([item, type, index, o]) => ({ ask: ref(item, index), type, o })), (d, e, [v]) => write(d, e.type, e.o, v));
  const used = pins ?? Array.from({ length: PINS }, (_, i) => i);
  for (let k = 0; k < n; k++) {
    const b = kgAt(k);
    add('keygroup', k, K.all.map(([item, type, index, o]) => ({ ask: ref(item, index), type, o: b + o })), (d, e, [v]) => write(d, e.type, e.o, v));
    add('zone', k, Z.all.map(([item, type, index, o]) => ({ ask: ref(item, index), type, o: b + o })), (d, e, [v]) => write(d, e.type, e.o, v));
    add('program', 0, used.map((p) => ({ ask: [0x20, p, ...encode('w', k + 1)], n: 3, o: levelAt(k, p) })), (d, e, v) => { d[e.o] = v[2] & 255; });
  }
  return out;
}
/** Everything of a program as messages, its name, type and number of keygroups left out. It must be new, or made so by programReset: only what is
 *  not as in a new one is sent of its keygroups. */
export function programSets(d, handle) {
  const user = g16(d, P.at(0x31)) === 0, n = kgCount(d), drum = isDrum(d), pins = Array.from({ length: PINS }, (_, p) => p), first = (p) => LEVELS0[p] ?? 0, out = [];
  const add = (...a) => { for (const b of batches(...a)) out.push(b.body); };
  add('program', true, handle, 0, setsOf(P, d, 0, (i) => i !== TYPE && (user || i !== 0x34)));
  const one = pins.filter((p) => Array.from({ length: n }, (_, k) => d[levelAt(k, p)]).every((v) => v === d[levelAt(0, p)])); // one level for all keygroups
  add('program', true, handle, 0, one.filter((p) => s8(d[levelAt(0, p)]) !== first(p)).map((p) => [0x23, p, 0, 0, ...encode('sb', s8(d[levelAt(0, p)]))]));
  for (let k = 0; k < n; k++) {
    const b = kgAt(k), changed = (t, drop = []) => t.all.filter(([item, type, , o]) => !drop.includes(item) && (SAME(item) || read(d, type, b + o) !== read(drum ? DRUM : PLAIN, type, o))).map(([item, type, index, o]) => [...ref(item, index), ...encode(type, read(d, type, b + o))]);
    add('keygroup', true, handle, k, changed(K, drum ? [4, 5] : [])); // (its low key is 0 and its high key 127 before: each is kept on its side of the other)
    add('zone', true, handle, k, changed(Z)); add('program', true, handle, 0, pins.filter((p) => !one.includes(p) && s8(d[levelAt(k, p)]) !== first(p)).map((p) => [0x23, p, ...encode('w', k + 1), ...encode('sb', s8(d[levelAt(k, p)]))]));
  }
  return out;
}
/** Make a program that is there as good as new, with n keygroups: all but the first go, that one is set back, and new ones come. */
export function programReset(handle, n) {
  const all = (kind, l) => batches(kind, true, handle, 0, l).map((b) => b.body), sets = (t, drop) => t.all.filter(([item]) => !drop.includes(item)).map(([item, type, index, o]) => [...ref(item, index), ...encode(type, read(PLAIN, type, o))]);
  return [typeBody(handle, 0), countBody(handle, 1), ...all('keygroup', [[4, 0], [5, 127], ...sets(K, [4, 5])]), ...all('zone', sets(Z, [])), ...all('program', Array.from({ length: PINS }, (_, p) => [0x23, p, 0, 0, ...encode('sb', LEVELS0[p] ?? 0)])), ...(n > 1 ? [countBody(handle, n)] : [])];
}
/** One connection as every keygroup has it. */
export const pinAsks = (handle, n, p) => { const l = Array.from({ length: n }, (_, k) => k); return batches('program', false, handle, 0, l.map((k) => [0x20, p, ...encode('w', k + 1)])).map((b) => { const mine = l.splice(0, b.entries.length); return { body: b.body, take: (d, v) => { if (v?.length !== 3 * mine.length) return false; mine.forEach((k, i) => { if (k < kgCount(d)) d[levelAt(k, p)] = v[3 * i + 2] & 255; }); return true; } }; }); };
export const scaleAsks = (handle) => batches('program', false, handle, 0, Array.from({ length: 12 }, (_, i) => [0x34, i])).map((b) => ({ body: b.body, take: (d, v) => { if (v?.length !== 12) return false; v.forEach((x, i) => p16(d, P.at(0x34, i), x)); return true; } }));
export const createBody = (kind, n, name) => [kind === 'multi' ? 0x18 : 0x14, 0x40, ...encode('w', n), ...encode('s', name)];
export const typeBody = (handle, v) => batches('program', true, handle, 0, [[TYPE, v]])[0].body;
export const countBody = (handle, n) => batches('program', true, handle, 0, [[0x09, ...encode('w', n)]])[0].body;
/** A program as messages that make it on a unit: created, then filled. The handle stays open (NONE). */
export const programFile = (d) => [createBody('program', isDrum(d) ? 1 : kgCount(d), gName(d) || 'PROGRAM'), typeBody(NONE, isDrum(d) ? 1 : 0), ...programSets(d, NONE)].map((b) => message(b));

/** Put what a message sets into a program's picture; false when it does not belong there. */
export function setProgram(d, u) {
  for (const e of u.entries) {
    const [item, ...a] = e; let t = P, b = 0;
    if (u.kind === 'keygroup') { t = K; b = kgAt(u.kg); } else if (u.kind === 'zone') { t = Z; b = kgAt(u.kg); } else if (u.kind !== 'program') return false;
    if (b && u.kg >= kgCount(d)) return false;
    if (u.kind === 'program' && (item === 0x23 || item === 0x20)) {
      const p = a[0], k = decode('w', a, 1)[0]; let i = 3; if (item === 0x20) { p16(d, P.at(0x21, p), decode('w', a, 3)[0]); p16(d, P.at(0x22, p), decode('w', a, 5)[0]); i = 7; }
      const v = decode('sb', a, i)[0]; if (p >= PINS || k > kgCount(d)) return false; for (let q = k ? k - 1 : 0; q < (k || kgCount(d)); q++) d[levelAt(q, p)] = v & 255; continue;
    }
    const f = t.map.get(item); if (!f) return false; const o = t.at(item, f.n ? a[0] : null); if (o < 0) return false; write(d, f.type, b + o, decode(f.type, a, f.n ? 1 : 0)[0]);
  }
  return true;
}

// ------------------------------------------------------------------ a multi
export const maskBit = (d, ch, t) => (d[MASK + 4 * t + (ch >> 3)] >> (ch & 7)) & 1;
export const setMask = (d, ch, t, v) => { const o = MASK + 4 * t + (ch >> 3), b = 1 << (ch & 7); d[o] = v ? d[o] | b : d[o] & ~b; };
/** The MIDI channels whose filter is on, of the parts of a multi. */
/** MIDI filter ON is one value a channel: a change in a part counts for every part on its channel, and a part that moves takes the channel's. */
export function setFilter(d, i, v) { const ch = g16(d, partAt(i) + T.at(0x10, 0)); for (let j = 0; j < partCount(d); j++) if (g16(d, partAt(j) + T.at(0x10, 0)) === ch) p16(d, partAt(j) + T.at(0x40, 0), v); }
export function setPartChannel(d, i, v) { const n = partCount(d); let there = null; for (let j = 0; j < n; j++) if (j !== i && there === null && g16(d, partAt(j) + T.at(0x10, 0)) === v) there = g16(d, partAt(j) + T.at(0x40, 0)); p16(d, partAt(i) + T.at(0x10, 0), v); if (there !== null) p16(d, partAt(i) + T.at(0x40, 0), there); }
export const filtered = (d) => [...new Set(Array.from({ length: partCount(d) }, (_, i) => partAt(i)).filter((b) => g16(d, b + T.at(0x40, 0))).map((b) => g16(d, b + T.at(0x10, 0))))];
const partRef = ([item, , , o], i) => [item, i, o];
/** Some items of all parts: a solo changes the mutes, the MIDI filter is one switch for all parts on a channel. */
export function partAsks(handle, n, items) { const l = items.flatMap((item) => Array.from({ length: n }, (_, i) => ({ ask: [item, i], o: partAt(i) + T.at(item, 0) }))); return batches('multi', false, handle, 0, l.map((e) => e.ask)).map((b) => { const mine = l.splice(0, b.entries.length); return { body: b.body, take: (d, v) => { if (v?.length !== mine.length) return false; mine.forEach((e, i) => { if (e.o < d.length) p16(d, e.o, v[i]); }); return true; } }; }); }
export function multiAsks(handle, n) {
  const out = [], add = (kind, entries) => { for (const b of batches(kind, false, handle, 0, entries.map((e) => e.ask))) { const mine = entries.splice(0, b.entries.length); out.push({ body: b.body, take: (d, v) => { if (v?.length !== mine.length) return false; mine.forEach((e, i) => write(d, e.type, e.o, v[i])); return true; } }); } };
  add('multi', M.all.map(([item, type, index, o]) => ({ ask: ref(item, index), type, o })));
  add('fx', Array.from({ length: FX }, (_, c) => FX_ITEMS.map(([item, type], i) => ({ ask: item > 0x2f ? [item, c, 0] : [item, c], type, o: fxAt(c, i) }))).flat());
  for (let i = 0; i < n; i++) add('multi', T.all.map((e) => { const [item, p, o] = partRef(e, i); return { ask: [item, p], type: e[1], o: partAt(i) + o }; }));
  return out;
}
/** The second round: the parameters of the effects chosen, and what the channels with a filter ignore. */
export function multiAsks2(handle, d, paramsOf, on = filtered(d)) {
  const out = [], fx = [], mask = [];
  for (let c = 0; c < FX; c++) for (let p = 0; p < paramsOf(g16(d, fxAt(c, 3))); p++) fx.push({ ask: [0x50, c, 0, p], put: (x, v) => p16(x, fxAt(c, 5 + p), v) });
  for (const ch of on) for (let t = 0; t < TYPES_N; t++) mask.push({ ask: [0x42, ch, t], put: (x, v) => setMask(x, ch, t, v) });
  for (const [kind, l] of [['fx', fx], ['multi', mask]]) for (const b of batches(kind, false, handle, 0, l.map((e) => e.ask))) { const mine = l.splice(0, b.entries.length); out.push({ body: b.body, take: (x, v) => { if (v?.length !== mine.length) return false; mine.forEach((e, i) => e.put(x, v[i])); return true; } }); }
  return out;
}
const FXI = { 0x20: 0, 0x21: 1, 0x22: 2, 0x31: 3, 0x40: 4 };
export function multiSets(d, handle, paramsOf) { // into a new one, or after multiReset
  const out = [], add = (...a) => { for (const b of batches(...a)) out.push(b.body); }, n = partCount(d);
  // a Q-Link's channel can be set only while it works an effect
  add('multi', true, handle, 0, setsOf(M, d, 0, (i, x) => i !== 0x57 || g16(d, M.at(0x50, x)) === 1));
  for (let i = 0; i < n; i++) {
    const b = partAt(i), name = gName(d, b + T.at(0x0a, 0)); if (name) add('multi', true, handle, 0, [[0x0a, i, ...encode('s', name)]]); // alone: a program that is not there is refused
    add('multi', true, handle, 0, [[0x1a, 'b', null, null], ...T.all.filter(([item]) => ![0x0a, 0x11, 0x12, 0x1a].includes(item)), T.all.find(([item]) => item === 0x1a)].map((e) => { const [item, p, o] = partRef(e, i); return [item, p, ...encode(e[1], o === null ? 0 : g16(d, b + o))]; }));
  }
  // solo mutes the other parts, and works only in a part with a program: the mutes that are not its doing, then the solos
  const is = (i, item) => g16(d, partAt(i) + T.at(item, 0)), l = Array.from({ length: n }, (_, i) => i), solo = l.filter((i) => is(i, 0x12) && gName(d, partAt(i) + T.at(0x0a, 0)));
  add('multi', true, handle, 0, [...l.map((i) => [0x11, i, solo.length ? 0 : is(i, 0x11)]), ...solo.map((i) => [0x12, i, 1])]);
  const on = filtered(d); add('multi', true, handle, 0, on.flatMap((ch) => Array.from({ length: TYPES_N }, (_, t) => [0x42, ch, t, maskBit(d, ch, t)])));
  for (let c = 0; c < FX; c++) add('fx', true, handle, 0, [[0x31, c, 0, ...encode('w', g16(d, fxAt(c, 3)))]]); // the effect first: its parameters come with it
  for (let c = 0; c < FX; c++) add('fx', true, handle, 0, [[0x20, c, g16(d, fxAt(c, 0))], [0x21, c, g16(d, fxAt(c, 1))], [0x22, c, g16(d, fxAt(c, 2))], [0x40, c, 0, g16(d, fxAt(c, 4))], ...Array.from({ length: paramsOf(g16(d, fxAt(c, 3))) }, (_, p) => [0x50, c, 0, p, ...encode('sd', g16(d, fxAt(c, 5 + p)))])]);
  return out;
}
export const partsBody = (handle, n) => batches('multi', true, handle, 0, [[0x0f, ...encode('w', n)]])[0].body;
export const multiReset = (handle, n) => [partsBody(handle, 1), ...batches('multi', true, handle, 0, [[0x12, 0, 0], [0x0a, 0, 0]]).map((b) => b.body), ...(n > 1 ? [partsBody(handle, n)] : [])];
export const multiFile = (d, paramsOf) => [createBody('multi', partCount(d), gName(d) || 'MULTI'), ...multiSets(d, NONE, paramsOf)].map((b) => message(b));
export function setMulti(d, u) {
  for (const e of u.entries) {
    const [item, ...a] = e;
    if (u.kind === 'fx') { const c = a[0]; if (c >= FX) return false; if (item === 0x50) { if (a[2] < FX_PARAMS) p16(d, fxAt(c, 5 + a[2]), decode('sd', a, 3)[0]); } else if (item in FXI) p16(d, fxAt(c, FXI[item]), item === 0x31 ? decode('w', a, 2)[0] : a[item === 0x40 ? 2 : 1]); else return false; continue; }
    if (u.kind !== 'multi') return false;
    if (item === 0x42) { setMask(d, a[0], a[1], a[2]); continue; }
    const m = M.map.get(item), t = T.map.get(item); if (m) { const o = M.at(item, m.n ? a[0] : null); if (o < 0) return false; write(d, m.type, o, decode(m.type, a, m.n ? 1 : 0)[0]); } else if (t && a[0] < partCount(d)) write(d, t.type, partAt(a[0]) + T.at(item, 0), decode(t.type, a, 1)[0]); else return false;
  }
  return true;
}

// ------------------------------------------------------------------ a sample's settings
export const SET_SAMPLE = [0x01, 0x24, 0x25, 0x26, 0x21, 0x20, 0x31, 0x30, 0x33, 0x34, 0x35, 0x36, 0x41, 0x40]; // what can be set, in this order (an end moves its start along); the lengths follow
const LOOP = (i) => i >= 0x30 && i < 0x38, REGION = (i) => i >= 0x40 && i < 0x43;
export const loopCount = (d) => Math.min(8, g32(d, H.at(0x38))), regionCount = (d) => Math.min(32, g32(d, H.at(0x44)));
const sampleTake = (l) => (d, v) => { if (v?.length !== l.length) return false; l.forEach(([, type, , o], i) => write(d, type, o, v[i], 4)); return true; };
const sampleAsk = (handle, l) => { const rest = [...l]; return batches('sample', false, handle, 0, l.map(([item, , index]) => ref(item, index)), 90).map((b) => ({ body: b.body, take: sampleTake(rest.splice(0, b.entries.length)) })); }; // answers of 9 bytes an item
export const sampleAsks = (handle) => sampleAsk(handle, H.all.filter(([i]) => !LOOP(i) && !REGION(i)));
export const sampleAsks2 = (handle, d) => sampleAsk(handle, H.all.filter(([i, , x]) => (LOOP(i) && x < loopCount(d)) || (REGION(i) && x < regionCount(d))));
export const sampleSets = (d, handle) => { const l = H.all.filter(([i, , x]) => SET_SAMPLE.includes(i) && (!LOOP(i) || x < loopCount(d)) && (!REGION(i) || x < regionCount(d))).sort((a, b) => SET_SAMPLE.indexOf(a[0]) - SET_SAMPLE.indexOf(b[0])); return batches('sample', true, handle, 0, l.map(([item, type, index, o]) => [...ref(item, index), ...encode(type, g32(d, o))])).map((b) => b.body); };
export function setSample(d, u) { if (u.kind !== 'sample') return false; for (const [item, ...a] of u.entries) { const f = H.map.get(item); if (!f) return false; const o = H.at(item, f.n ? a[0] : null); if (o < 0) return false; write(d, f.type, o, decode(f.type, a, f.n ? 1 : 0)[0], 4); } return true; }
export { read, write };
