// Akai S5000 and S6000 (1998): their SysEx, traced from OS 2.14 (docs/devices/akai-s5000.md) and checked by running it.
//   F0 47 5E <20h> <ref: 2 bytes> <section> <item> <data> F7
//   answers: ... 4F <section> <item> F7 received; 44 done; 52 <section> <item> <values> ; 45 <section> <item> <error: 2 bytes, high first>
// Values follow one another without type bytes: a byte (b), sign and byte (s), sign and 14 bits (h), text ended by 0 (t); numbers are
// sent high 7 bits first. One of several programs, multis or samples is named by its place (2 bytes) and is not selected on the unit.
import { SLOT_TYPES, defaults, paramCount } from './akai-s5000-fx.js';

export const NAME = 20, NONE = 0x3fff, MAX_KG = 99, ZONES = 4, FX_PARAMS = 14;
export const PARTS = [32, 64, 128];
export const CHARS = Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).filter((c) => !'/:*"<>?|\\'.includes(c)).join(''); // the OS refuses / : * " < > ? | \
export const SLOTS = [6, 6, 2, 2];                                // effects: places for one in MULTIFX 1, 2, REVERB 3, 4
const FX_BLOCK = 2 * (2 + FX_PARAMS);

// ------------------------------------------------------------------ the images: a name, then 2 bytes a value
export const g16 = (d, o) => ((d[o] | (d[o + 1] << 8)) << 16) >> 16;
export const p16 = (d, o, v) => { d[o] = v & 255; d[o + 1] = (v >> 8) & 255; };
export const g32 = (d, o) => (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;
export const p32 = (d, o, v) => { for (let i = 0; i < 4; i++) d[o + i] = (v >>> (8 * i)) & 255; };
export const clean = (t) => [...String(t ?? '')].filter((c) => CHARS.includes(c)).join('').slice(0, NAME).trimEnd();
export const gName = (d, o = 0) => { let s = ''; for (let i = 0; i < NAME && d[o + i]; i++) s += String.fromCharCode(d[o + i]); return s; };
export const pName = (d, t, o = 0) => { const s = String(t ?? '').slice(0, NAME); for (let i = 0; i < NAME; i++) d[o + i] = i < s.length ? s.charCodeAt(i) & 127 : 0; return d; };

/** rows: [setting item, type, its numbers (null: it has none)]; the item that reads it is `up` further. Each value takes 2 bytes from `head` on. */
function lay(rows, head, up) {
  const map = new Map(), list = []; let o = head;
  for (const [item, type, get, nums = null] of rows) { const f = { item, type, get, nums, at: o }; map.set(item, f); for (const n of nums ?? [null]) { list.push({ item, get, type, n, at: o }); o += 2; } }
  return { map, list, size: o, up, at: (item, n = null) => { const f = map.get(item), i = f?.nums ? f.nums.indexOf(n) : 0; return !f || i < 0 ? -1 : f.at + 2 * i; } };
}
const B = 'b', S = 's', H = 'h', two = [1, 2], three = [1, 2, 3], four = [1, 2, 3, 4], first = [1], second = [2];
/** A program: number, level, tuning, bend, LFOs. */
export const P = lay([
  [0x0a, 'n', 0x11], [0x0d, B, 0x15],
  [0x20, B, 0x28], [0x21, S, 0x29], [0x22, B, 0x2a, two], [0x23, S, 0x2b, two], [0x24, B, 0x2c, three], [0x25, S, 0x2d, three],
  [0x30, S, 0x38], [0x31, S, 0x39], [0x32, B, 0x3a], [0x34, B, 0x3c], [0x33, 'u', 0x3b, Array.from({ length: 12 }, (_, i) => i)],
  [0x40, B, 0x48], [0x41, B, 0x49], [0x42, B, 0x4a], [0x43, S, 0x4b], [0x44, B, 0x4c], [0x45, B, 0x4d], [0x46, B, 0x4e], [0x47, B, 0x4f],
  [0x50, B, 0x60, two], [0x51, B, 0x61, two], [0x52, B, 0x62, two], [0x53, B, 0x63, two], [0x54, B, 0x64, first], [0x55, B, 0x65, second],
  [0x56, B, 0x66, two], [0x57, S, 0x67, two], [0x58, B, 0x68, two], [0x59, S, 0x69, two], [0x5a, B, 0x6a, two], [0x5b, S, 0x6b, two], [0x5c, B, 0x6c, first], [0x5d, B, 0x6d, first], [0x5e, B, 0x6e, second], [0x5f, B, 0x6f, second],
  [0x70, B, 0x74, two], [0x71, B, 0x75, first], [0x72, B, 0x76, three],
], NAME);
/** A keygroup: keys, pitch, amp, filter, envelopes. */
export const K = lay([
  [0x04, B, 0x0a], [0x05, B, 0x0b], [0x06, B, 0x0c], [0x07, B, 0x0d], [0x08, B, 0x0e], [0x09, B, 0x0f],
  [0x10, S, 0x18], [0x11, S, 0x19], [0x12, B, 0x1a], [0x13, S, 0x1b, two], [0x14, S, 0x1c, first],
  [0x20, B, 0x28], [0x21, B, 0x29], [0x22, B, 0x2a], [0x23, S, 0x2b], [0x24, S, 0x2c, three], [0x25, B, 0x2d],
  [0x30, B, 0x40], [0x31, S, 0x41], [0x32, B, 0x42], [0x33, B, 0x43], [0x34, B, 0x44], [0x35, S, 0x45], [0x36, S, 0x46], [0x37, S, 0x47], [0x38, S, 0x48],
  [0x50, B, 0x58], [0x51, S, 0x59], [0x52, B, 0x5a], [0x53, B, 0x5b], [0x54, B, 0x5c], [0x55, S, 0x5d], [0x56, S, 0x5e], [0x57, S, 0x5f],
  [0x60, B, 0x68, four], [0x61, S, 0x69, [1, 4]], [0x62, S, 0x6a], [0x63, B, 0x6b, four], [0x64, S, 0x6c, [4]],
], 0);
/** A zone: its sample by name, then its settings. */
export const Z = lay([
  [0x02, S, 0x22], [0x03, B, 0x23], [0x04, B, 0x24], [0x05, S, 0x25], [0x06, S, 0x26], [0x07, S, 0x27], [0x08, B, 0x28], [0x09, B, 0x29], [0x0a, H, 0x2a], [0x0b, B, 0x2b], [0x0c, B, 0x2c], [0x0d, B, 0x2d], [0x0e, B, 0x2e],
], NAME);
/** A part of a multi: its program by name, then its settings. */
export const T = lay([
  [0x10, B, 0x20], [0x11, B, 0x21], [0x12, B, 0x22], [0x13, B, 0x23], [0x14, B, 0x24], [0x15, B, 0x25], [0x16, B, 0x26], [0x17, B, 0x27], [0x18, B, 0x28], [0x19, B, 0x29], [0x1a, B, 0x2a], [0x1b, B, 0x2b],
], NAME);
export const HEAD = P.size, KG = K.size + ZONES * Z.size, kgAt = (k) => HEAD + KG * k, zoneAt = (k, z) => kgAt(k) + K.size + Z.size * (z - 1);
export const kgCount = (d) => Math.max(0, Math.floor((d.length - HEAD) / KG));
const SLOT_SUM = SLOTS.map((_, c) => SLOTS.slice(0, c).reduce((a, b) => a + b, 0));
export const MHEAD = NAME + 2 + 2 + 2 * SLOTS.length + FX_BLOCK * 16, NUMBER_AT = NAME, BOARD_AT = NAME + 2, muteAt = (c) => NAME + 4 + 2 * c;
/** Place i of effect slot s of channel c: 0 type, 1 active, 2... parameters. */
export const fxAt = (c, s, i) => NAME + 4 + 2 * SLOTS.length + FX_BLOCK * (SLOT_SUM[c] + s) + 2 * i;
export const partAt = (i) => MHEAD + T.size * i, partCount = (d) => Math.max(0, Math.floor((d.length - MHEAD) / T.size));
/** A sample: name, then 4 bytes a value. */
export const SKEYS = ['start', 'end', 'pitch', 'semi', 'fine', 'play', 'loopStart', 'loopEnd', 'type', 'channels', 'length', 'rate'], SAMPLE_SIZE = NAME + 4 * SKEYS.length, sAt = (k) => NAME + 4 * SKEYS.indexOf(k);

// ------------------------------------------------------------------ new ones, as the unit makes them
export function newKeygroup() {
  const d = new Uint8Array(KG), k = (item, v, n = null) => p16(d, K.at(item, n), v);
  k(0x04, 21); k(0x05, 127); k(0x12, 5); k(0x13, 100, 1); k(0x21, 100); k(0x32, 50); k(0x33, 100); k(0x34, 15); k(0x50, 1); k(0x52, 50); k(0x53, 100); k(0x54, 15);
  [0, 50, 50, 15].forEach((v, i) => k(0x60, v, i + 1)); [100, 100, 100, 0].forEach((v, i) => k(0x63, v, i + 1));
  for (let z = 1; z <= ZONES; z++) { const o = K.size + Z.size * (z - 1), s = (item, v) => p16(d, o + Z.at(item), v); s(0x03, 64); s(0x08, 1); s(0x09, 6); s(0x0b, 127); } return d;
}
export function newProgram(kgs = 1, name = 'PROGRAM') {
  const d = pName(new Uint8Array(HEAD + KG * kgs), name), s = (item, v, n = null) => p16(d, P.at(item, n), v);
  s(0x0d, 1); s(0x20, 85); s(0x21, 25); s(0x22, 6, 1); s(0x22, 3, 2); s(0x24, 8, 1); s(0x24, 6, 2); s(0x24, 1, 3); s(0x40, 2); s(0x41, 2); s(0x50, 43, 1); s(0x53, 1, 1); s(0x5c, 15, 1); s(0x5f, 5, 2);
  for (const i of [0x56, 0x58, 0x5a]) s(i, 6, 1); s(0x70, 7, 1); s(0x70, 11, 2); s(0x71, 5, 1); [5, 8, 9].forEach((v, i) => s(0x72, v, i + 1));
  for (let k = 0; k < kgs; k++) d.set(newKeygroup(), kgAt(k)); return d;
}
/** The effects of a new multi: reverbs on, everything else bypassed. */
export function effectsInto(d) {
  p16(d, BOARD_AT, 1);
  SLOTS.forEach((slots, c) => { for (let s = 0; s < slots; s++) { const type = SLOT_TYPES[c < 2 ? 0 : 1][s][0]; p16(d, fxAt(c, s, 0), type); p16(d, fxAt(c, s, 1), type === 14 ? 1 : 0); defaults(type).forEach((v, i) => p16(d, fxAt(c, s, 2 + i), v)); } }); return d;
}
const newPart = (i) => { const d = new Uint8Array(T.size), s = (item, v) => p16(d, T.at(item), v); s(0x10, i % 32); s(0x13, 100); s(0x15, 64); s(0x18, 50); s(0x19, 36); s(0x1a, 21); s(0x1b, 127); return d; };
export function newMulti(parts = 32, name = 'MULTI') { const d = effectsInto(pName(new Uint8Array(MHEAD + T.size * parts), name)); for (let i = 0; i < parts; i++) d.set(newPart(i), partAt(i)); return d; }

// ------------------------------------------------------------------ numbers
const SIZE = { b: 1, s: 2, h: 3, n: 2, u: 24 };
export const encode = (type, v) => {
  if (type === B) return [v & 127];
  if (type === S) return [v < 0 ? 1 : 0, Math.min(127, Math.abs(v))];
  if (type === H) { const a = Math.abs(v); return [v < 0 ? 1 : 0, (a >> 7) & 127, a & 127]; }
  if (type === 'n') return v ? [1, v - 1] : [0, 0];                         // a number of its own, 1-128, or none
  if (type === 'l') return [(v >>> 21) & 127, (v >>> 14) & 127, (v >>> 7) & 127, v & 127];
  return [...String(v)].map((c) => c.charCodeAt(0) & 127).concat(0);          // text
};
export function decode(type, b, o = 0) {
  if (type === B) return b[o]; if (type === S) return b[o] ? -b[o + 1] : b[o + 1]; if (type === H) { const v = (b[o + 1] << 7) | b[o + 2]; return b[o] ? -v : v; }
  if (type === 'n') return b[o] ? b[o + 1] + 1 : 0; if (type === 'l') return ((b[o] << 21) | (b[o + 1] << 14) | (b[o + 2] << 7) | b[o + 3]) >>> 0;
  let s = ''; for (let i = o; i < b.length && b[i]; i++) s += String.fromCharCode(b[i]); return s;
}
export const word = (v) => [(v >> 7) & 127, v & 127];
/** The texts of a list. */
export const texts = (b) => { const out = []; for (let i = 0; i < b.length;) { const s = decode('t', b, i); out.push(s); i += s.length + 1; } return out; };

// ------------------------------------------------------------------ messages
export const message = (body, ref = null) => Uint8Array.from(ref === null ? [0xf0, 0x47, 0x5e, 0, 0, ...body, 0xf7] : [0xf0, 0x47, 0x5e, 0x20, (ref >> 7) & 127, ref & 127, ...body, 0xf7]);
export const isUnit = (b) => b?.length >= 8 && b[0] === 0xf0 && b[1] === 0x47 && b[2] === 0x5e;
/** {ref, code: null for a request, else 4F 44 52 45, sec, item, data}. */
export function parse(b) {
  if (!isUnit(b)) return null; const refs = (b[3] >> 5) + 1, end = b[b.length - 1] === 0xf7 ? b.length - 1 : b.length; let o = 4 + refs;
  if (o + 2 > end) return null; const code = b[o] >= 0x44 ? b[o++] : null, ref = refs === 2 ? (b[4] << 7) | b[5] : null;
  return { ref, code, sec: b[o], item: b[o + 1], data: b.slice(o + 2, end) };
}

// Kinds of messages with a place in front: section, whether it names a keygroup, how many bytes an entry has (batches), its table
export const KINDS = { zone: { sec: 0x38, kg: true, pad: 4 }, keygroup: { sec: 0x3a, kg: true, pad: 4 }, program: { sec: 0x3c, pad: 4 }, parts: { sec: 0x3e, pad: 4 }, programOne: { sec: 0x2a }, multi: { sec: 0x2c }, sample: { sec: 0x2e }, fx: { sec: 0x32 } };
const ROOM = 212; // a message of about 255 bytes is the most the unit takes
/** Bodies that carry the entries [item, ...data] to program / multi / sample `at`; several in one where the section takes that. */
export function bodies(kind, at, kg, entries) {
  const k = KINDS[kind], head = [k.sec, ...word(at), ...(k.kg ? [kg] : [])]; if (!k.pad) return entries.map((e) => ({ body: [...head, ...e], entries: [e] }));
  const out = []; let now = null;
  for (const e of entries) {
    const long = e.length > k.pad, b = long ? e : [...e, 0, 0, 0].slice(0, k.pad); // (a long one ends the batch)
    if (!now || now.body.length + b.length > ROOM) out.push(now = { body: [...head], entries: [] });
    now.body.push(...b); now.entries.push(e); if (long) now = null;
  }
  return out;
}
const SECS = new Map(Object.entries(KINDS).map(([k, v]) => [v.sec, k]));
/** A request with a place, taken apart: {kind, at, kg, entries: [item, ...data], set}. */
export function unbatch(b) {
  const p = parse(b); if (!p || p.code !== null || !SECS.has(p.sec)) return null; const kind = SECS.get(p.sec), k = KINDS[kind], from = (b[3] >> 5) + 6, l = Array.from(b.slice(from, b.length - 1)); if (l.length < 3) return null;
  const at = (l[0] << 7) | l[1], kg = k.kg ? l[2] : 0, r = l.slice(k.kg ? 3 : 2), entries = [];
  if (!k.pad) entries.push(r); else for (let i = 0; i < r.length;) { const n = kind === 'zone' && (r[i] === 1 || r[i] === 0x0a) ? r.length - i : k.pad; entries.push(r.slice(i, i + n)); i += n; }
  const it = entries[0]?.[0]; if (it === undefined) return null;
  const set = kind === 'fx' ? !(it & 1) && it >= 0x20 : kind === 'zone' ? it < 0x20 : kind === 'multi' || kind === 'parts' ? it < 0x20 || (it >= 0x30 && it < 0x40) : kind === 'sample' ? it < 0x10 || (it >= 0x20 && it < 0x30) : (kind === 'keygroup' ? K : P).list.some((f) => f.item === it) || (kind !== 'keygroup' && it < 0x10);
  return { kind, at, kg, entries, set };
}
const entryOf = (f, d, o) => [f.item, ...(f.n === null ? [] : [f.n]), ...encode(f.type, g16(d, o + f.at))];

// ------------------------------------------------------------------ a program
const userScale = (d) => [0x33, ...Array.from({ length: 12 }, (_, i) => encode(S, g16(d, P.at(0x33, i)))).flat()];
/** Everything of a program that differs from a new one, as bodies for the one at `at`, just made: what a new one
 *  has already is not sent (99 keygroups whole would be 40 KB). */
export function programSets(d, at) {
  const n = kgCount(d), base = newProgram(1), other = (tab, o, o0) => tab.list.filter((f) => f.type !== 'u' && g16(d, o + f.at) !== g16(base, o0 + f.at)), out = bodies('program', at, 0, other(P, 0, 0).map((f) => entryOf(f, d, 0)));
  if (Array.from({ length: 12 }, (_, i) => g16(d, P.at(0x33, i))).some(Boolean)) out.push(...bodies('programOne', at, 0, [userScale(d)]));
  for (let k = 0; k < n; k++) {
    out.push(...bodies('keygroup', at, k + 1, other(K, kgAt(k), kgAt(0)).map((f) => entryOf(f, d, kgAt(k)))));
    for (let z = 1; z <= ZONES; z++) {
      const o = zoneAt(k, z), l = other(Z, o, zoneAt(0, 1)).filter((f) => f.item !== 0x0d || !zoneSolo(d, k)).sort((a, b) => (a.item === 0x0a) - (b.item === 0x0a)), name = gName(d, o); // (0A is long: it ends the message)
      out.push(...bodies('zone', at, k + 1, l.map((f) => [f.item, z, ...encode(f.type, g16(d, o + f.at))]))); if (name) out.push(...bodies('zone', at, k + 1, [[0x01, z, ...encode('t', name)]]));
    }
  }
  return out.map((x) => x.body);
}
export const createProgram = (n, name) => [0x0a, 0x03, n, ...encode('t', name)];

/** Cut the joined values of an answer to `list` ({type}); null when it is not whole. */
function cut(b, list) { const out = []; let o = 0; for (const { type } of list) { if (o >= b.length) return null; const v = decode(type, b, o); out.push(v); o += type === 't' ? v.length + 1 : SIZE[type]; if (o > b.length) return null; } return o === b.length ? out : null; }
/** Questions of one kind in as few bodies as they fit: [{entry, type, put(d, v)}] -> [{body, take(d, data) -> bool}]. */
function asks(kind, at, kg, l) {
  let i = 0; return bodies(kind, at, kg, l.map((x) => x.entry)).map((b) => { const part = l.slice(i, i += b.entries.length); return { body: b.body, take: (d, data) => { const v = data && cut(data, part); if (!v) return false; part.forEach((p, k) => p.put(d, v[k])); return true; } }; });
}
const scaleAsk = (at) => ({ body: [0x2a, ...word(at), 0x3b], take: (d, b) => { if (b?.length !== 24) return false; for (let i = 0; i < 12; i++) p16(d, P.at(0x33, i), decode(S, b, 2 * i)); return true; } });
const ask1 = (f, o) => ({ entry: [f.get, ...(f.n === null ? [] : [f.n])], type: f.type, put: (d, v) => p16(d, o + f.at, v) });
export function keygroupAsks(at, k) {
  const zones = Array.from({ length: ZONES }, (_, i) => i + 1).flatMap((z) => { const o = zoneAt(k, z); return [{ entry: [0x21, z], type: 't', put: (d, v) => pName(d, v, o) }, ...[...Z.map.values()].map((f) => ({ entry: [f.get, z], type: f.type, put: (d, v) => p16(d, o + f.at, v) }))]; });
  return [...asks('keygroup', at, k + 1, K.list.map((f) => ask1(f, kgAt(k)))), ...asks('zone', at, k + 1, zones)];
}
export const programAsks = (at, n) => [...asks('program', at, 0, P.list.filter((f) => f.type !== 'u').map((f) => ask1(f, 0))), scaleAsk(at), ...Array.from({ length: n }, (_, k) => keygroupAsks(at, k)).flat()];
/** Ask for single items again: what a change moved. */
export const keyAsk = (at, k) => asks('keygroup', at, k + 1, K.list.filter((f) => f.item < 6).map((f) => ask1(f, kgAt(k))));
/** The unit shows a zone as muted while another of its keygroup plays solo: such a mute is no setting. */
export const zoneSolo = (d, k) => [1, 2, 3, 4].some((z) => g16(d, zoneAt(k, z) + Z.at(0x0e)));
export const zoneMuteAsk = (at, k) => asks('zone', at, k + 1, [1, 2, 3, 4].flatMap((z) => [0x0d, 0x0e].map((i) => { const f = Z.map.get(i); return { entry: [f.get, z], type: f.type, put: (d, v) => p16(d, zoneAt(k, z) + f.at, v) }; })));
export const velAsk = (at, k, z) => asks('zone', at, k + 1, [0x0b, 0x0c].map((i) => { const f = Z.map.get(i); return { entry: [f.get, z], type: f.type, put: (d, v) => p16(d, zoneAt(k, z) + f.at, v) }; }));

// ------------------------------------------------------------------ a multi
export const createMulti = (parts, name) => [[0x0c, 0x01, Math.max(0, PARTS.indexOf(parts))], [0x0c, 0x02, ...encode('t', name)]];
/** Everything of a multi that differs from a new one of its size: its parts, its effects, then the programs. */
export function multiSets(d, at) {
  const n = partCount(d), base = newMulti(n), l = Array.from({ length: n }, (_, i) => i), any = l.some((i) => g16(d, partAt(i) + T.at(0x12))), part = (solo) => l.flatMap((i) => T.list.filter((f) => (f.item === 0x12) === solo && !(any && f.item === 0x11) && g16(d, partAt(i) + f.at) !== g16(base, partAt(i) + f.at)).map((f) => [f.item, i, g16(d, partAt(i) + f.at)]));
  const out = [...(g16(d, NUMBER_AT) ? bodies('multi', at, 0, [[0x31, ...encode('n', g16(d, NUMBER_AT))]]) : []), ...bodies('parts', at, 0, part(false))];
  if (g16(d, BOARD_AT)) SLOTS.forEach((slots, c) => { for (let s = 0; s < slots; s++) out.push(...slotSets(d, base, at, c, s)); });
  out.push(...l.filter((i) => gName(d, partAt(i))).map((i) => ({ body: [0x2c, ...word(at), 0x33, i, ...encode('t', gName(d, partAt(i)))] })), ...bodies('parts', at, 0, part(true))); // (a solo mutes the others: no mutes are sent then)
  return out.map((x) => x.body);
}
function slotSets(d, base, at, c, s) {
  const type = g16(d, fxAt(c, s, 0)), first = defaults(type), now = g16(d, fxAt(c, s, 1));
  // the first reverb's switch always goes along: it tells that the multi has effects
  return bodies('fx', at, 0, [...(type !== g16(base, fxAt(c, s, 0)) ? [[0x30, c, s, type]] : []), ...(now !== g16(base, fxAt(c, s, 1)) || (c === 0 && s === 4) ? [[0x40, c, s, now]] : []), ...first.map((v, i) => [i, v]).filter(([i, v]) => g16(d, fxAt(c, s, 2 + i)) !== v).map(([i]) => [0x50, c, s, i, ...encode(H, g16(d, fxAt(c, s, 2 + i)))])]);
}
const plain = (body, take) => ({ body, take: (d, b) => !!b?.length && take(d, b) !== false });
export const boardAsk = () => plain([0x12, 0x01], (d, b) => p16(d, BOARD_AT, b[0]));
export function partsAsks(at, n) {
  const w = word(at), out = [plain([0x2c, ...w, 0x41], (d, b) => p16(d, NUMBER_AT, decode('n', b))), plain([0x2c, ...w, 0x46], (d, b) => { const l = texts(b); if (l.length !== n) return false; l.forEach((t, i) => pName(d, t, partAt(i))); return true; })];
  for (let i = 0; i < n; i++) out.push(plain([0x2c, ...w, 0x47, i], (d, b) => { if (b.length !== T.list.length) return false; T.list.forEach((f, k) => p16(d, partAt(i) + f.at, b[k])); return true; }));
  return out;
}
export const muteAsk = (at, n) => plain([0x2c, ...word(at), 0x48], (d, b) => { if (b.length !== n) return false; b.forEach((v, i) => { p16(d, partAt(i) + T.at(0x11), v & 1); p16(d, partAt(i) + T.at(0x12), v >> 1 & 1); }); return true; });
/** The effects: which there are, and once that is known (in d) their parameters. */
export const fxAsks = (at) => { const w = word(at); return SLOTS.flatMap((slots, c) => [plain([0x32, ...w, 0x21, c], (d, b) => p16(d, muteAt(c), b[0])), ...Array.from({ length: slots }, (_, s) => [plain([0x32, ...w, 0x31, c, s], (d, b) => p16(d, fxAt(c, s, 0), b[0])), plain([0x32, ...w, 0x41, c, s], (d, b) => p16(d, fxAt(c, s, 1), b[0]))]).flat()]); };
export const slotAsks = (at, c, s, n) => Array.from({ length: n }, (_, i) => plain([0x32, ...word(at), 0x51, c, s, i], (d, b) => { if (b.length !== 3) return false; p16(d, fxAt(c, s, 2 + i), decode(H, b)); return true; }));
export const fxAsks2 = (at, d) => SLOTS.flatMap((slots, c) => Array.from({ length: slots }, (_, s) => slotAsks(at, c, s, paramCount(g16(d, fxAt(c, s, 0))))).flat());

// ------------------------------------------------------------------ a sample
export const SAMPLE_ITEMS = { start: [0x20, 'l'], end: [0x21, 'l'], pitch: [0x22, B], semi: [0x23, S], fine: [0x24, S], play: [0x28, B], loopStart: [0x29, 'l'], loopEnd: [0x2a, 'l'] };
export const sampleAsks = (at) => [
  plain([0x2e, ...word(at), 0x4b], (d, b) => { if (b.length !== 22) return false; let o = 0; for (const k of SKEYS.slice(0, 8)) { const t = SAMPLE_ITEMS[k][1]; p32(d, sAt(k), decode(t, b, o)); o += t === 'l' ? 4 : SIZE[t]; } return true; }),
  plain([0x2e, ...word(at), 0x34], (d, b) => { if (b.length !== 10) return false; p32(d, sAt('type'), b[0]); p32(d, sAt('channels'), b[1]); p32(d, sAt('length'), decode('l', b, 2)); p32(d, sAt('rate'), decode('l', b, 6)); return true; }),
];
export const sampleSet = (at, k, v) => [0x2e, ...word(at), SAMPLE_ITEMS[k][0], ...encode(SAMPLE_ITEMS[k][1], v)];

// ------------------------------------------------------------------ taking changes into an image (files, demo mode)
/** False when it does not fit in d. */
export function setProgram(d, u) {
  const kg = u.kg - 1; if ((u.kind === 'zone' || u.kind === 'keygroup') && (kg < 0 || kg >= kgCount(d))) return false;
  for (const [item, ...a] of u.entries) {
    if (u.kind === 'zone') { const z = a[0]; if (z < 1 || z > ZONES) return false; const o = zoneAt(kg, z); if (item === 1) { pName(d, decode('t', a, 1), o); continue; } const f = Z.map.get(item); if (!f) return false; p16(d, o + f.at, decode(f.type, a, 1)); order(d, o + Z.at(0x0c), o + Z.at(0x0b), item === 0x0c); continue; }
    const t = u.kind === 'keygroup' ? K : P, f = t.map.get(item), o = u.kind === 'keygroup' ? kgAt(kg) : 0; if (!f) return false;
    if (f.type === 'u') { for (let i = 0; i < 12; i++) p16(d, f.at + 2 * i, decode(S, a, 2 * i)); continue; }
    const at = t.at(item, f.nums ? a[0] : null); if (at < 0) return false; p16(d, o + at, decode(f.type, a, f.nums ? 1 : 0)); if (t === K) order(d, o + K.at(4), o + K.at(5), item === 4);
  }
  return true;
}
/** Low never passes high: the one just set gives way. */
function order(d, lo, hi, low) { if (g16(d, lo) > g16(d, hi)) { if (low) p16(d, lo, g16(d, hi)); else p16(d, hi, g16(d, lo)); } }
export function setMulti(d, u) {
  for (const [item, ...a] of u.entries) {
    if (u.kind === 'fx') { const [c, s, i] = a; if (!(s < SLOTS[c]) && item !== 0x20) return false; if (item === 0x20) p16(d, muteAt(c), a[1]); else if (item === 0x30 || item === 0x40) p16(d, fxAt(c, s, item === 0x30 ? 0 : 1), i); else if (item === 0x50 && i < FX_PARAMS) p16(d, fxAt(c, s, 2 + i), decode(H, a, 3)); else return false; if (item !== 0x20) p16(d, BOARD_AT, 1); continue; }
    if (item === 0x31) { p16(d, NUMBER_AT, decode('n', a)); continue; } const i = a[0]; if (i >= partCount(d)) return false;
    if (item === 0x33) pName(d, decode('t', a, 1), partAt(i)); else if (item === 0x34) pName(d, '', partAt(i)); else if (T.map.has(item)) p16(d, partAt(i) + T.at(item), a[1]); else return false;
  }
  return true;
}
export const programFile = (d) => [createProgram(kgCount(d), gName(d) || 'PROGRAM'), ...programSets(d, NONE)].map((b) => message(b));
export const multiFile = (d) => [...createMulti(partCount(d), gName(d) || 'MULTI'), ...multiSets(d, NONE)].map((b) => message(b));
