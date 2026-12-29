// Simmons Portakit (program 1.6): its SysEx, the bytes of kits, songs, trigger settings and sequences, and its sequence memory.
// Read from the unit's own program and checked by running it (tests/simmons-portakit-emu.test.js); docs/devices/simmons-portakit.md.
//
//   F0 38 <0: request, 3: data> <channel, 7F: any> 01 <type> <number> <more> <count, data> F7
//
// Data: the count in two bytes (7 bits each), then groups of up to 7 bytes, each group followed by its top bits (the last byte's in bit 0).

export const KITS = 50, SONGS = 20, SEQS = 12, PADS = 14;
export const KIT = 208, SONG = 89, HEAD = 21, SETTINGS = 24, CHUNK = 208;
export const T = { all: 3, kit: 4, song: 5, settings: 6, data: 7, head: 8 };
/** The last byte of a kit and of a song never leaves the unit (its count is one short); 255 here: not known, and not sent back. */
export const UNKNOWN = 255;
const SIZE = { [T.kit]: KIT, [T.song]: SONG, [T.settings]: SETTINGS, [T.head]: HEAD }, COUNT = { [T.kit]: KITS, [T.song]: SONGS, [T.settings]: 1, [T.data]: SEQS, [T.head]: SEQS };
const upTo = (n) => Array.from({ length: n }, (_x, i) => i), clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));

export function pack(a) {
  const o = [a.length >> 7, a.length & 127];
  for (let i = 0; i < a.length; i += 7) { let top = 0; for (const v of a.slice(i, i + 7)) { o.push(v & 127); top = (top << 1) | (v >> 7); } o.push(top); }
  return o;
}
/** The bytes of a packed block, or null when it is not whole. */
export function unpack(p) {
  const n = p.length < 2 ? -1 : p[0] * 128 + p[1]; if (n < 0 || p.length !== 2 + n + Math.ceil(n / 7)) return null;
  const out = new Uint8Array(n);
  for (let i = 0, at = 2; i < n; i += 7) { const k = Math.min(7, n - i), top = p[at + k]; for (let j = 0; j < k; j++) out[i + j] = p[at + j] | (((top >> (k - 1 - j)) & 1) << 7); at += k + 1; }
  return out;
}
export const ask = (type, n = 0) => [0xf0, 0x38, 0, 0x7f, 1, type, n, 0, 0xf7];
export function message(type, n, data, more = 0) {
  // the unit checks neither the number nor the count: what is too big would run over its memory
  if (!(n >= 0 && n < (COUNT[type] ?? 0)) || data.length > (SIZE[type] ?? CHUNK)) throw new Error('not a place or a size of the Portakit');
  return [0xf0, 0x38, 3, 0x7f, 1, type, n, more, ...pack(Array.from(data)), 0xf7];
}
export const isOwn = (m) => m?.[0] === 0xf0 && m[1] === 0x38 && (m[2] === 0 || m[2] === 3) && m[4] === 1 && m[m.length - 1] === 0xf7;
export const isRequest = (m) => isOwn(m) && m[2] === 0;
/** A data message of the unit: { type, n, more, data }, or null (another, damaged, or of a size the unit does not make). */
export function parse(m) {
  if (!isOwn(m) || m[2] !== 3 || m.length < 11) return null;
  const type = m[5], n = m[6], data = unpack(Array.from(m).slice(8, -1)), size = SIZE[type];
  if (!data || !(n < (COUNT[type] ?? 0)) || (type === T.data ? data.length > CHUNK : data.length !== size && !((type === T.kit || type === T.song) && data.length === size - 1))) return null;
  return { type, n, more: m[7], data };
}
const full = (data, size) => { const d = new Uint8Array(size).fill(UNKNOWN); d.set(data.subarray(0, size)); return d; };
const known = (d) => (d[d.length - 1] === UNKNOWN ? d.slice(0, -1) : d);

// ------------------------------------------------------------------ names
const isText = (v) => v >= 32 && v < 126; // (126, 127: arrows on its display)
export const nameOf = (d) => { const s = String.fromCharCode(...d.slice(0, 8).map((v) => (isText(v) ? v : 32))).trimEnd(); return /^\*+$/.test(s) ? '' : s; };
export function setName(d, s) { const t = String(s ?? '').slice(0, 8).padEnd(8); for (let i = 0; i < 8; i++) { const v = t.charCodeAt(i); d[i] = isText(v) ? v : 32; } return d; }

// ------------------------------------------------------------------ kits
/** The 14 values of each pad, in the order of the memory (from byte 12, 14 bytes each). */
export const FIELDS = ['channel', 'curve', 'minimum', 'program', 'mode', 'note', 'chord', 'sequence', 'repeats', 'transpose', 'duration', 'once', 'unused', 'dynamic'];
export const at = (field, pad) => 12 + FIELDS.indexOf(field) * PADS + pad;
export const MODE = { note: 0, echo: 1, chord: 2, sequence: 3 };
const RANGE = { channel: [0, 15], curve: [0, 9], minimum: [0, 99], program: [0, 127], mode: [0, 3], note: [0, 127], chord: [0, 3], sequence: [0, SEQS - 1], repeats: [1, 16], once: [0, 1] };
export function initKit() {
  const d = new Uint8Array(KIT); setName(d, 'Init'); d.set([0, 3, 1, 80], 8);
  const notes = [57, 41, 43, 36, 39, 54, 37, 48, 38, 43, 45, 46, 42, 49], value = { channel: 9, curve: 4, minimum: 5, repeats: 4, duration: 12 };
  for (let p = 0; p < PADS; p++) { for (const [k, v] of Object.entries(value)) d[at(k, p)] = v; d[at('note', p)] = notes[p]; }
  return d;
}
/** Each value in its range: the unit takes what it gets, and an index past its lists shows and plays other memory. */
export function tidyKit(src) {
  const d = Uint8Array.from(src), fit = (i, lo, hi) => { d[i] = clamp(d[i], lo, hi); };
  setName(d, String.fromCharCode(...d.slice(0, 8)));
  fit(8, 0, 15); fit(9, 0, 5); fit(10, 0, 99);
  for (let p = 0; p < PADS; p++) {
    for (const [k, [lo, hi]] of Object.entries(RANGE)) fit(at(k, p), lo, hi);
    if (d[at('mode', p)] === MODE.chord) fit(at('note', p), 0, 115); // (the highest note of the chord stays below 128)
    const t = (d[at('transpose', p)] << 24) >> 24; d[at('transpose', p)] = clamp(t, -24, 24) & 255;
    if (!(p === PADS - 1 && d[KIT - 1] === UNKNOWN)) fit(at('dynamic', p), 0, 1);
  }
  return d;
}
export const kitMessage = (n, d) => message(T.kit, n, known(tidyKit(d)));

// ------------------------------------------------------------------ songs
export const EVENTS = 20, S = { count: 8, command: 9, kit: 29, useKit: 49, select: 69 };
export function initSong() { const d = new Uint8Array(SONG); setName(d, 'Init'); for (let e = 0; e < EVENTS; e++) { d[S.command + e] = 3; d[S.select + e] = 0x80; } return d; }
export function tidySong(src) {
  const d = Uint8Array.from(src); setName(d, String.fromCharCode(...d.slice(0, 8))); d[S.count] = Math.min(EVENTS - 1, d[S.count]);
  for (let e = 0; e < EVENTS; e++) {
    d[S.command + e] = Math.min(3, d[S.command + e]); d[S.kit + e] = Math.min(KITS - 1, d[S.kit + e]); d[S.useKit + e] = d[S.useKit + e] ? 1 : 0;
    if (d[S.select + e] > 0x80 && !(e === EVENTS - 1 && d[S.select + e] === UNKNOWN)) d[S.select + e] = 0x80;
  }
  return d;
}
export const songMessage = (n, d) => message(T.song, n, known(tidySong(d)));

// ------------------------------------------------------------------ trigger settings
export const TRIGGERS = 6;
export function initSettings() { const d = new Uint8Array(SETTINGS); d.fill(1, 0, 12); d.fill(0xf0, 12, 18); return d; }
/** The gains are steps of 32; 1 plays the pad itself. */
export function tidySettings(src) { const d = Uint8Array.from(src); for (let i = 0; i < TRIGGERS; i++) if (d[i] !== 1) d[i] &= 0xe0; return d; }
export const settingsMessage = (d) => message(T.settings, 0, tidySettings(d));

// ------------------------------------------------------------------ sequences: one is its 21 bytes and its events
export const PPQ = 96, POOL = [0x5000, 0xffa0], ROOM = POOL[1] - POOL[0];
export const Q = { tempo: 8, num: 9, den: 10, res: 11, bars: 12, start: 13, end: 17 };
const word = (d, i) => (d[i] << 8) | d[i + 1], putWord = (d, i, v) => { d[i] = v >> 8; d[i + 1] = v & 255; };
export const barTicks = (d) => (d[Q.num] * PPQ * 4) / d[Q.den], ticksOf = (d) => Math.max(1, d[Q.bars]) * barTicks(d);
export function initSeq() { const d = new Uint8Array(HEAD); setName(d, ''); d.set([80, 4, 4, 0, 1], 8); return d; }
/** The values of a sequence in their ranges; its events go out as they are. */
export function tidySeq(src) {
  const d = Uint8Array.from(src); setName(d, String.fromCharCode(...d.slice(0, 8))); d[Q.tempo] = Math.min(200, d[Q.tempo]); d[Q.num] = clamp(d[Q.num], 1, 16); if (![2, 4, 8].includes(d[Q.den])) d[Q.den] = 4;
  d[Q.res] = d[Q.res] ? 1 : 0; d[Q.bars] = Math.max(1, d[Q.bars]); return d;
}
/** As it goes out: nothing past its last bar. */
export const cleanSeq = (d) => (d.length > HEAD ? encodeEvents(d, decodeEvents(d).events) : tidySeq(d));
/** The same sequence, wherever it is in the memory. */
export const sameSeq = (a, b) => !!a && !!b && a.length === b.length && a.every((v, i) => v === b[i] || (i >= Q.start && i < HEAD));

/** A time between two events: 7 low bits, before them one or two bytes with the higher ones. The unit plays 0 in the last byte as 1, and a
 *  middle byte without a value as 32768: such a time goes out as the nearest shorter one (`left`: what is still to wait). */
export function delta(v) {
  let t = clamp(v, 0, 0x1fffff); if (t < 128) return { bytes: [t], left: v - t };
  if (t % 128 === 0) t--; if (t >= 16384 && !((t >> 7) & 127)) t = (t >> 14) * 16384 - 1;
  return { bytes: t < 128 ? [t] : t < 16384 ? [0x80 | (t >> 7), t & 127] : [0x80 | (t >> 14), 0x80 | ((t >> 7) & 127), t & 127], left: v - t };
}
const LENGTH = { 8: 2, 9: 2, 0xb: 2, 0xe: 2, 0xc: 1, 0xd: 1 };
/** [{ tick, bytes }] of the events of a sequence, and `ok`: false when they are not whole. */
export function decodeEvents(d) {
  const out = []; let i = HEAD, tick = 0;
  while (i < d.length) {
    let v = 0, high = false; while (i < d.length && d[i] & 0x80) { v = v * 128 + (d[i++] & 127); high = true; }
    if (i >= d.length) return { events: out, ok: false, tick };
    v = v * 128 + d[i++]; if (high && v % 128 === 0) v++; tick += v;
    if (i >= d.length) break; // the time to the end of the last bar
    const n = LENGTH[d[i] >> 4]; if (!n || i + n >= d.length) return { events: out, ok: !!n && i + n < d.length, tick };
    out.push({ tick, bytes: Array.from(d.subarray(i, i + 1 + n)) }); i += 1 + n;
  }
  return { events: out, ok: true, tick };
}
/** A sequence with these events, in time order; those at or after its end are left out, and a note still held there ends just before it. */
export function encodeEvents(head, events) {
  const d = tidySeq(head.subarray(0, HEAD)), end = ticksOf(d), out = []; let now = 0;
  const go = (tick) => { const x = delta(Math.max(0, tick - now)); out.push(...x.bytes); now = tick - x.left; };
  const held = new Map(), put = (tick, [s, a, v]) => {
    if (s >> 4 === 9 && v) held.set((s & 15) * 128 + a, [0x80 | (s & 15), a, 0]); else if (s >> 4 === 9 || s >> 4 === 8) held.delete((s & 15) * 128 + a);
    go(Math.max(now, Math.round(tick))); out.push(...(LENGTH[s >> 4] === 1 ? [s, a] : [s, a, v]));
  };
  for (const e of [...events].sort((a, b) => a.tick - b.tick)) if (e.tick < end && LENGTH[e.bytes[0] >> 4]) put(e.tick, e.bytes);
  for (const off of [...held.values()]) put(end - 1, off);
  if (out.length) go(end);
  return Uint8Array.from([...d, ...out]);
}

/** One sequence as the unit sends it: its 21 bytes, then its events in blocks. start: where it goes in the memory. */
export function seqMessages(n, src, start = POOL[0]) {
  const d = Uint8Array.from(src); d.set(tidySeq(d.subarray(0, HEAD))); const size = d.length - HEAD, out = [];
  for (const [i, v] of [[13, start], [15, start], [17, start + size], [19, start]]) putWord(d, i, v);
  out.push(message(T.head, n, d.subarray(0, HEAD)));
  for (let i = HEAD; i < d.length; i += CHUNK) out.push(message(T.data, n, d.subarray(i, i + CHUNK), i + CHUNK < d.length ? 1 : 0));
  return out;
}
/** What an emptied place holds while the sequences are written. */
const VOID = (() => { const d = initSeq(); setName(d, 'WRITING*'); return d; })();
export const isVoid = (d) => nameOf(d) === 'WRITING*';

/**
 * How the unit keeps its sequences, one after the other from 5000h on. A 21-byte message empties its place: what is behind it moves down, and
 * the ends of the sequences behind it go down by TWICE its size (a fault of program 1.6; their starts stay). So the editor empties the last
 * one first, and each empty place again before the next one, until nothing is left that could move.
 */
export class Memory {
  constructor() { this.seqs = upTo(SEQS).map(() => ({ start: POOL[0], end: POOL[0] })); this.free = POOL[0]; this.at = null; }
  /** From the 21 bytes of all sequences; null when they do not lie one after the other. */
  static from(heads) {
    const m = new Memory(); m.seqs = heads.map((h) => ({ start: word(h, Q.start), end: word(h, Q.end) }));
    const used = m.seqs.filter((s) => s.start !== s.end).sort((a, b) => a.start - b.start);
    for (const s of used) { if (s.start !== m.free || s.end < s.start || s.end > POOL[1]) return null; m.free = s.end; }
    return m;
  }
  /** Returns the time the unit is busy moving, in ms: it takes only 256 bytes meanwhile. */
  head(n) {
    const s = this.seqs[n], size = s.end - s.start, busy = Math.max(0, this.free - s.end), end = s.end;
    for (const x of this.seqs) if (x.end > end) x.end -= 2 * size;
    this.free -= size; s.start = s.end = this.free; this.at = n; return 40 + busy * 0.024;
  }
  data(n, size) { if (this.at !== n || this.free + size > POOL[1]) return false; this.free += size; this.seqs[n].end = this.free; return true; }
}
/** What to send so that the places in `next` (number -> sequence) are replaced and the others stay: [{ bytes, wait }]. now: all 12 as read. */
export function replacePlan(now, next) {
  const mem = Memory.from(now), out = []; if (!mem) return null;
  const all = now.map((d, i) => next.get(i) ?? d), used = (i) => mem.seqs[i].end !== mem.seqs[i].start;
  // what lies below the first one that changes is not touched
  const low = Math.min(mem.free, ...upTo(SEQS).filter((i) => next.has(i) && used(i)).map((i) => mem.seqs[i].start));
  if (low - POOL[0] + all.reduce((n, d, i) => n + (used(i) && mem.seqs[i].start < low ? 0 : d.length - HEAD), 0) > ROOM) throw new Error('The sequences do not fit in the memory of the Portakit.');
  const again = new Set(), send = (n, d) => { for (const bytes of seqMessages(n, d, mem.free)) { const x = parse(bytes); out.push({ bytes, wait: x.type === T.head ? mem.head(n) : (mem.data(n, x.data.length), 4) }); } };
  const empty = () => { for (let i = 0; i < SEQS; i++) if (!used(i)) { again.add(i); send(i, VOID); } };
  for (;;) {
    const top = upTo(SEQS).filter((i) => used(i) && mem.seqs[i].start >= low).sort((a, b) => mem.seqs[b].end - mem.seqs[a].end)[0];
    if (top === undefined) break;
    empty(); again.add(top); send(top, VOID);
  }
  empty();
  const full1 = [...again].filter((i) => all[i].length > HEAD), hollow = [...again].filter((i) => all[i].length === HEAD);
  for (const i of [...hollow, ...full1]) send(i, all[i]);
  return out;
}

// ------------------------------------------------------------------ what a list of messages holds
export function collect(msgs) {
  const c = { kits: new Map(), songs: new Map(), seqs: new Map(), settings: null, other: 0 }; let open = null;
  for (const m of msgs) {
    const x = parse(m); if (!x) { c.other++; continue; }
    if (x.type === T.kit) c.kits.set(x.n, full(x.data, KIT)); else if (x.type === T.song) c.songs.set(x.n, full(x.data, SONG)); else if (x.type === T.settings) c.settings = x.data;
    else if (x.type === T.head) { open = { n: x.n, size: Math.max(0, word(x.data, Q.end) - word(x.data, Q.start)), parts: [...x.data] }; } else if (open?.n === x.n) open.parts.push(...x.data);
    if (open && open.parts.length - HEAD === open.size) { c.seqs.set(open.n, Uint8Array.from(open.parts)); open = null; }
  }
  c.part = !!open; return c;
}
