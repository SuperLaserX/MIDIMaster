// Roland MS-1: its messages, its internal memory (parameters and sounds) and its memory cards. No DOM. Read from the OS 1.12 and run in
// it (docs/devices/roland-ms1.md, tests/roland-ms1-emu.test.js).
//
// Memory: 2000h bytes of parameters, then 60000h bytes of sound. The bulk dump and a BUF of a card hold the same bytes.
//   10 LCD contrast, 11 gain, 12 bit 7 MIC, bit 2 stereo, bits 0-1 loop of new samples, 13 grade, 14 pitch, 15 Man/Auto, 16 MIDI channel
//   (16 off), 17 protect (bits 0-1 banks A and B, 4-7 sequences), 19 foot switch, 1A its type, 1B bit 0 Local off
//   1C samples: 16 x (address, length), FFFFFFFF ends; A0 names, 6 x 8; D0 pads, 16 x 32; 2D0 pad of each MIDI note (FF none)
//   354 sequence -> entry (FF none); 358 entries (offset from 3A0, length); 380 grade and pitch of each; 3A0 events
// Pad: 0 start, 4 loop point, 8 end, 0C sample (FF none), 0E volume, 1C bits 0-1 loop, bit 2 stereo, bits 4-5 trigger. Places count in
// bytes from the start of the sample; on a card they are sector * 10000h + byte.
import { FRAME } from './roland-ms1-wave.js';

const range = (n, f) => Array.from({ length: n }, (_, i) => f(i)), u32 = (b, p) => ((b[p] << 24) | (b[p + 1] << 16) | (b[p + 2] << 8) | b[p + 3]) >>> 0, u16 = (b, p) => (b[p] << 8) | b[p + 1];
const w32 = (b, p, v) => { for (let i = 0; i < 4; i++) b[p + i] = Math.floor(v / 2 ** (24 - 8 * i)) & 255; }, w16 = (b, p, v) => { b[p] = v >> 8; b[p + 1] = v; };
const text = (b, p, n) => String.fromCharCode(...b.subarray(p, p + n)), ascii = (t) => [...t].map((c) => c.charCodeAt(0)), NONE = 0xffffffff;
export { range };

// ------------------------------------------------------------------ messages
export const MODEL = 0x75, DEV = 0x10;
export const GRADES = ['LONG2', 'LONG1', 'STANDARD', 'HIGH'], LOOPS = ['OFF', 'S-E', 'L-E'], TRIGGERS = ['GATE', 'TRIG', 'DRUM'], AUTO = ['MANU', ...range(8, (i) => `AT_L${i + 1}`)];
export const PITCH = [0x2c, 0x4a], pitchText = (v) => `${v > 0x40 ? '+' : ''}${v - 0x40}%`;
export const PADS = range(40, (i) => `${'ABCDE'[i >> 3]}${(i & 7) + 1}`);
/** Clock periods for pitch -20 to +10 % (the first word of each entry of the OS's tables): grades STANDARD and LONG2, grades HIGH and LONG1. */
const PERIODS = [
  [468, 464, 460, 456, 452, 448, 444, 440, 436, 432, 429, 425, 421, 417, 413, 409, 405, 401, 397, 393, 390, 386, 382, 378, 374, 370, 366, 362, 358, 354, 351],
  [645, 640, 634, 629, 624, 618, 613, 607, 602, 597, 591, 586, 581, 575, 570, 564, 559, 554, 548, 543, 538, 532, 527, 521, 516, 511, 505, 500, 494, 489, 484],
];
/** Samples in one second: the unit plays every sample at the rate of its grade and pitch, which are the same for all. HIGH has 44,100 at +10 %. */
export const rateOf = (grade, pitch) => Math.round(((grade >= 2 ? 44100 : 22050) * 484) / (grade & 1 ? 1 : 2) / PERIODS[grade & 1][Math.max(0, Math.min(30, pitch - PITCH[0]))]);
const round7 = (v) => [(v >>> 21) & 127, (v >>> 14) & 127, (v >>> 7) & 127, v & 127];
export function message(cmd, address, data) { const b = [...address, ...data], s = b.reduce((x, y) => x + y, 0); return Uint8Array.from([0xf0, 0x41, DEV, MODEL, cmd, ...b, (128 - (s & 127)) & 127, 0xf7]); }
export const ask = (g, h, l) => message(0x11, [0x7f, g, h, l], [0]), set = (g, h, l, ...data) => message(0x12, [0x7f, g, h, l], data);
/** Any message to this address starts the remote mode, which lasts until the unit is switched off. */
export const enterRemote = () => message(0x12, [0x7f, 0x7f, 0x7f, 0x7f], [0]);
/** { cmd, address: [4], data } of a good message of the MS-1, or null. */
export function parse(b) {
  if (!b || b.length < 11 || b[0] !== 0xf0 || b[1] !== 0x41 || b[3] !== MODEL || b.at(-1) !== 0xf7) return null; let s = 0; for (let i = 5; i < b.length - 1; i++) s += b[i];
  return s & 127 ? null : { cmd: b[4], address: Array.from(b.slice(5, 9)), data: Uint8Array.from(b.slice(9, -2)) };
}

// ------------------------------------------------------------------ the bulk dump
export const PARAMS = 0x2000, SOUND = 0x60000, MEMORY = PARAMS + SOUND, ROOM = 0x5fff0;
/** The parts of a dump, as the unit sends and takes them: from the first on, each once: [where in the memory, address, bytes, erases flash first]. */
export const PIECES = [[0, 0x6000, 0x2000, true], ...range(6, (i) => [PARAMS + i * 0x10000, 0x20000 + i * 0x10000, 0x10000, i % 2 === 0])];
const pack7 = (bytes) => { const o = []; for (let i = 0; i < bytes.length; i += 7) { const g = bytes.subarray(i, i + 7); let h = 0; g.forEach((v, k) => { if (v & 128) h |= 64 >> k; }); o.push(h, ...Array.from(g, (v) => v & 127)); } return o; };
function unpack7(d) { const o = []; for (let i = 0; i < d.length; i += 8) { const g = d.subarray(i + 1, i + 8), h = d[i]; g.forEach((v, k) => o.push(v | (h & (64 >> k) ? 128 : 0))); } return o; }
/** The messages of one part. */
export function pieceMessages(memory, [from, address, size]) { const out = []; for (let p = 0; p < size;) { const n = size - p === 0x80 ? 0x80 : 0x70; out.push(message(0x11, round7(address + p), pack7(memory.subarray(from + p, from + p + n)))); p += n; } return out; }
export const bulkMessages = (memory) => PIECES.flatMap((p) => pieceMessages(memory, p));
/** One message of a bulk dump: { at (in the memory), bytes }, or null. */
export function bulkOf(b) {
  const m = parse(b); if (!m || m.address[0] === 0x7f) return null; const a = m.address.reduce((x, v) => x * 128 + v, 0), at = a >= 0x6000 && a < 0x8000 ? a - 0x6000 : a >= 0x20000 && a < 0x80000 ? a - 0x20000 + PARAMS : -1;
  const bytes = at < 0 ? [] : unpack7(m.data); return bytes.length === 0x70 || bytes.length === 0x80 ? { at, bytes, address: a } : null;
}
/** The memory of a list of messages: { memory, got: bytes of it that came } or null when nothing of it is there. */
export function memoryOf(msgs) { const memory = new Uint8Array(MEMORY).fill(255), seen = new Uint8Array(MEMORY / 16); let got = 0; for (const b of msgs) { const m = bulkOf(b); if (!m) continue; memory.set(m.bytes, m.at); for (let i = 0; i < m.bytes.length; i += 16) if (!seen[(m.at + i) >> 4]) { seen[(m.at + i) >> 4] = 1; got += 16; } } return got ? { memory, got } : null; }

// ------------------------------------------------------------------ the memory
const HEAD = '*Parameter Area*', LIST = 0x1c, PAD_AT = 0xd0, NOTES = 0x2d0, SEQ_OF = 0x354, SEQ_LIST = 0x358, SEQ_RATE = 0x380, SEQ_AT = 0x3a0;
export const isMemory = (b) => b?.length === MEMORY && text(b, 0, 16) === HEAD;
const NOTE_PADS = (() => { const l = new Uint8Array(128).fill(255); let pad = 0; for (let n = 36; pad < 40; n++) if (![1, 3, 6, 8].includes(n % 12)) l[n] = pad++; return l; })();
/** The memory after "Int All Clear?". */
export function emptyMemory() {
  const m = new Uint8Array(MEMORY).fill(255); m.set(ascii(HEAD)); m.set([7, 5, 1, 2, 0x40, 0, 0x0f, 0, 0, 0, 0, 0], 0x10); m.set(ascii('Name A  Name B  Seq. 1  Seq. 2  Seq. 3  Seq. 4  '), 0xa0);
  range(16, (i) => m.set(PAD_NEW, PAD_AT + 32 * i)); m.set(NOTE_PADS, NOTES); w32(m, 0x350, 0x60173e); range(4, (i) => m.set([2, 0x40], SEQ_RATE + 2 * i)); return m;
}
const PAD_NEW = (() => { const p = new Uint8Array(32).fill(255); p[0x0e] = 100; p[0x1c] = 0; p[0x1d] = 2; return p; })();

/** A place for samples: the internal memory (or a BUF), or banks C to E of a card. Both have: count (pads), first (number of the first pad), list(), pads. */
export function memoryPart(m, label = 'Banks A and B') {
  return {
    kind: 'memory', label, first: 0, count: 16, bytes: m, padAt: PAD_AT, names: range(6, (i) => 0xa0 + 8 * i),
    get rate() { return rateOf(m[0x13], m[0x14]); },
    list() { const l = []; for (let i = 0; i < 16; i++) { const a = u32(m, LIST + 8 * i); if (a === NONE) break; l.push({ i, at: a - 0x20000 + PARAMS, size: u32(m, LIST + 8 * i + 4) }); } return l; },
    read(s) { return m.slice(s.at, s.at + s.size); }, place: (s, at) => at, offset: (s, v) => v,
    replace(n, bytes) { this.lay(this.list().map((s) => (s.i === n ? bytes : this.read(s)))); }, add(bytes) { this.lay([...this.list().map((s) => this.read(s)), bytes]); }, remove(n) { this.lay(this.list().filter((s) => s.i !== n).map((s) => this.read(s))); },
    /** All sounds in a row, as the unit keeps them. */
    lay(sounds) {
      const need = sounds.reduce((n, s) => n + s.length, 0); if (need > ROOM) throw new Error(`The sounds need ${Math.ceil(need / 1024)} KB. The memory has ${Math.floor(ROOM / 1024)} KB.`); if (sounds.length > 16) throw new Error('The memory takes 16 samples.');
      m.fill(255, LIST, 0xa0); m.fill(255, PARAMS); let at = PARAMS; sounds.forEach((s, i) => { w32(m, LIST + 8 * i, at - PARAMS + 0x20000); w32(m, LIST + 8 * i + 4, s.length); m.set(s, at); at += s.length; });
    },
    put(s, bytes) { m.set(bytes, s.at); },
    get free() { return ROOM - this.list().reduce((n, s) => n + s.size, 0); },
  };
}
const padBytes = (part, i) => part.bytes.subarray(part.padAt + 32 * i, part.padAt + 32 * i + 32);
/** The settings of a pad, with its places in samples of one channel; null: empty. */
export function padOf(part, i, list = part.list()) {
  const p = padBytes(part, i), s = p[0x0c] === 255 ? null : list[p[0x0c]]; if (!s) return null; const stereo = !!(p[0x1c] & 4), at = (o) => (part.offset(s, u32(p, o)) / (stereo ? 2 : 1)) * 2;
  return { i, name: PADS[part.first + i], sample: s.i, stereo, start: at(0), loopAt: at(4), end: at(8), length: (s.size / (stereo ? 2 : 1)) * 2, volume: p[0x0e], loop: p[0x1c] & 3, trigger: (p[0x1c] >> 4) & 3 };
}
export const padsOf = (part) => { const list = part.list(); return range(part.count, (i) => padOf(part, i, list)); };
/** Writes settings of a pad; places are brought to whole frames of 16 samples and into the sample. */
export function putPad(part, i, v) {
  const p = padBytes(part, i), list = part.list(), was = padOf(part, i, list); if (!was) throw new Error(`Pad ${PADS[part.first + i]} is empty.`); const n = { ...was, ...v }, s = list[n.sample], unit = n.stereo ? 2 : 1, whole = (x) => Math.max(0, Math.min(n.length, Math.round(x / 16) * 16));
  n.end = Math.max(16, whole(n.end)); n.start = Math.min(whole(n.start), n.end - 16); n.loopAt = Math.min(whole(n.loopAt), n.end - 16); [[0, n.start], [4, n.loopAt], [8, n.end]].forEach(([o, x], k) => { if (k !== 2 ? v.start !== undefined || v.loopAt !== undefined || v.end !== undefined : v.end !== undefined) w32(p, o, part.place(s, (x / 2) * unit, o === 8)); });
  p[0x0e] = Math.max(0, Math.min(127, n.volume)); p[0x1c] = (p[0x1c] & ~0x37) | (n.loop & 3) | (n.stereo ? 4 : 0) | ((n.trigger & 3) << 4); return padOf(part, i);
}
/** The names of both banks and the sequences; of the banks of a card. */
export const nameAt = (part, k) => text(part.bytes, part.names[k], 8).replace(/[^ -~]/g, ' ').trimEnd();
export const putNameAt = (part, k, t) => part.bytes.set(ascii(String(t).replace(/[^ -~]/g, ' ').slice(0, 8).padEnd(8)), part.names[k]);

/** Another sound in the place of sample n. */
export function replaceSound(part, n, bytes) { const l = part.list(); if (bytes.length === l[n].size) part.put(l[n], bytes); else { const pads = keepPads(part); part.replace(n, bytes); pads(n, bytes.length); } }
/** A new sound on an empty pad. */
export function addSound(part, i, bytes, { stereo = false, loop = null, volume = 100, trigger = 0 } = {}) {
  const l = part.list(); if (padOf(part, i, l)) throw new Error(`Pad ${PADS[part.first + i]} is not empty.`); const pads = keepPads(part); part.add(bytes); pads();
  const p = padBytes(part, i), s = part.list()[l.length], unit = stereo ? 2 : 1; p.set(PAD_NEW); w32(p, 0, part.place(s, 0)); w32(p, 4, part.place(s, 0)); w32(p, 8, part.place(s, s.size, true)); p[0x0c] = l.length; p[0x0e] = volume; p[0x1c] = (stereo ? 4 : 0) | (trigger << 4);
  if (loop) { putPad(part, i, { loop: 2, start: 0, loopAt: loop.start, end: Math.min((s.size / unit) * 2, loop.end) }); } return padOf(part, i);
}
/** Empties a pad; its sound goes when no other pad plays it. */
export function clearPad(part, i) {
  const l = part.list(), was = padOf(part, i, l); if (!was) return; padBytes(part, i).set(PAD_NEW); if (range(part.count, (k) => padBytes(part, k)[0x0c]).includes(was.sample)) return;
  const pads = keepPads(part, was.sample); part.remove(was.sample); pads();
}
/** Notes the places of all pads in bytes of their samples, and writes them again after a new layout. */
function keepPads(part, gone = -1) {
  const l = part.list(), held = range(part.count, (i) => { const p = padBytes(part, i), s = p[0x0c] === 255 ? null : l[p[0x0c]]; return s ? { i, n: s.i > gone && gone >= 0 ? s.i - 1 : s.i, at: [0, 4, 8].map((o) => part.offset(s, u32(p, o))) } : null; });
  return (other = -1, size = 0) => { const now = part.list(); for (const h of held) if (h) { const p = padBytes(part, h.i), s = now[h.n]; let at = h.at; if (h.n === other) at = at[2] > size || at[0] >= size - 16 || at[1] >= size - 16 ? [0, 0, size] : at; p[0x0c] = h.n; [0, 4, 8].forEach((o, k) => w32(p, o, part.place(s, at[k], o === 8))); } };
}


/** What Truncate does: the sound goes from the first place that plays (start, or the loop point when it lies before) to the end. */
export function truncatePad(part, i) {
  const l = part.list(), p = padOf(part, i, l); if (!p) return; const from = p.loop === 2 ? Math.min(p.start, p.loopAt) : p.start, unit = p.stereo ? 2 : 1, s = l[p.sample];
  if (part.trim) { const b = padBytes(part, i), first = from === p.start ? 0 : 4; if (p.loop !== 2) b.copyWithin(4, 0, 4); part.trim(s, u32(b, first), u32(b, 8)); return; }
  replaceSound(part, p.sample, part.read(s).slice((from / 2) * unit, (p.end / 2) * unit)); putPad(part, i, { start: p.start - from, loopAt: p.loop === 2 ? p.loopAt - from : p.start - from, end: p.end - from });
}

// ------------------------------------------------------------------ sequences
/** The recorded sequences: [{ n, name, grade, pitch, events: [{ time, pad, velocity }], ticks }]; velocity 0: the pad is let go. */
export function sequencesOf(m) {
  const out = []; for (let n = 0; n < 4; n++) {
    const e = m[SEQ_OF + n]; if (e > 3) continue; const at = u32(m, SEQ_LIST + 8 * e), size = u32(m, SEQ_LIST + 8 * e + 4); if (at === NONE || SEQ_AT + at + size > PARAMS) continue;
    let time = 0; const events = []; for (let p = SEQ_AT + at; p + 4 <= SEQ_AT + at + size; p += 4) { while (u16(m, p) === 0xffff) { time += 0xffff; p += 2; } const pad = m[p + 2]; time += u16(m, p); if (pad === 255) break; events.push({ time, pad: pad & 127, velocity: pad & 128 ? 0 : m[p + 3] }); }
    out.push({ n, name: text(m, 0xb0 + 8 * n, 8).trimEnd(), grade: m[SEQ_RATE + 2 * n], pitch: m[SEQ_RATE + 2 * n + 1], events, ticks: time });
  } return out;
}

export const SEQ_ROOM = 0x1ff8 - SEQ_AT, noteOfPad = (m, pad) => m.subarray(NOTES, NOTES + 128).indexOf(pad);
/** Another sequence n (0-3) from events as above (an event: the wait in 16 bits, FFFF for a longer one, pad with bit 7 when it is let go, velocity); no events: the place is empty. The others stay, in the order they were recorded. */
export function putSequence(m, n, events) {
  const all = []; for (let k = 0; k < 4; k++) if (m[SEQ_OF + k] < 4) { const e = 8 * m[SEQ_OF + k], at = SEQ_AT + u32(m, SEQ_LIST + e); if (k !== n) all.push({ k, e, b: m.slice(at, at + u32(m, SEQ_LIST + e + 4)) }); }
  all.sort((x, y) => x.e - y.e); if (events?.length) {
    const b = []; let now = 0; for (const x of [...events].sort((p, q) => p.time - q.time)) { let wait = x.time - now; now = x.time; while (wait >= 0xffff) { b.push(255, 255); wait -= 0xffff; } b.push(wait >> 8, wait & 255, x.velocity ? x.pad : x.pad | 128, x.velocity || 64); } b.push(0, 0, 255, 255); all.push({ k: n, b });
  }
  const need = all.reduce((x, s) => x + s.b.length, 0); if (need > SEQ_ROOM) throw new Error(`The sequences need ${need.toLocaleString('en')} bytes. The unit has ${SEQ_ROOM.toLocaleString('en')}.`);
  m.fill(255, SEQ_OF, SEQ_RATE); m.fill(255, SEQ_AT, 0x1ff8); let at = 0; all.forEach((s, i) => { m[SEQ_OF + s.k] = i; w32(m, SEQ_LIST + 8 * i, at); w32(m, SEQ_LIST + 8 * i + 4, s.b.length); m.set(s.b, SEQ_AT + at); at += s.b.length; }); w32(m, 0x350, 0x60173e + at);
  if (events?.length) m.set([m[0x13], m[0x14]], SEQ_RATE + 2 * n);
}

// ------------------------------------------------------------------ memory cards
// PC cards (ATA) of 512-byte sectors, as the unit sees them; a PC sees the two bytes of every word the other way round.
//   sectors 0-7: 00 "Roland  Sampler MS-1    ", 20 number of BUFs, 30-32 the used ones (bit 0: BUF 1), 34 and 36 the next two free places,
//   38 free sectors, 3A parameters: 4E samples, 24 x (start, end), 252 names C-J, 292 pads, 32 bytes each, A92 protect
//   sectors 8-87h: a byte for each sector from 88h on: the sample in it (FF free), given out 8 at a time; bit 7: two samples share it
//   the last sectors: BUFs of 310h sectors, BUF 1 at the end; each is the internal memory
export const SECTOR = 512, BUF_SECTORS = 0x310; const MAP = 8 * SECTOR, FIRST = 0x88, CARD = 'Roland  Sampler MS-1    ', CARD_LIST = 0x4e;
const swapped = (b) => { const o = new Uint8Array(b.length); for (let i = 0; i + 1 < b.length; i += 2) { o[i] = b[i + 1]; o[i + 1] = b[i]; } return o; };
/** Opens the image of a card: { bytes (as the unit sees it), swap, bufs, used: [bool], parts }. The bytes are a copy. */
export function openCard(image) {
  const plain = text(image, 0, 24) === CARD, other = !plain && text(swapped(image.subarray(0, 24)), 0, 24) === CARD; if (!plain && !other) throw new Error('This is not the image of a memory card of the MS-1. It begins with "Roland  Sampler MS-1".');
  const bytes = other ? swapped(image) : Uint8Array.from(image), bufs = bytes[0x20], total = Math.floor(bytes.length / SECTOR); if (bufs === 0xfe || bufs === 0xfd) throw new Error('This is a system card of the MS-1. It has no samples.');
  if (bufs > 20 || total <= FIRST + bufs * BUF_SECTORS) throw new Error('The image is not complete, or its head is damaged.');
  const card = { bytes, swap: other, bufs, total, used: range(bufs, (i) => !!(bytes[0x30 + (i >> 3)] & (1 << (i & 7)))) }; card.bank = cardPart(card); return card;
}
export const cardImage = (card) => (card.swap ? swapped(card.bytes) : Uint8Array.from(card.bytes));
/** The memory in BUF n (from 0), a view into the card; null: empty. */
export function bufOf(card, n) { const at = (card.total - BUF_SECTORS * (n + 1)) * SECTOR, m = card.bytes.subarray(at, at + MEMORY); return card.used[n] && isMemory(m) ? m : null; }
export function putBuf(card, n, memory) { card.bytes.set(memory, (card.total - BUF_SECTORS * (n + 1)) * SECTOR); card.used[n] = true; card.bytes[0x30 + (n >> 3)] |= 1 << (n & 7); }
/** A formatted card (for tests and the demo). */
export function emptyCard(total, bufs) {
  const b = new Uint8Array(total * SECTOR); b.fill(255, 0, FIRST * SECTOR); b.fill(0, 0xa94, MAP); b.set(ascii(CARD)); b.fill(0, 0x18, 0x34); b[0x20] = bufs; b.set(ascii(HEAD), 0x3a); b.set([0, 0x18, 0, 0], 0x4a); b.set(ascii(range(8, (i) => `Name ${'CDEFGHIJ'[i]}  `).join('')), 0x252);
  range(64, (i) => { b.set(PAD_NEW, 0x292 + 32 * i); b[0x2ae + 32 * i] = 1; }); b[0xa92] = 0; const card = openCard(b); card.bank.count_(); return card;
}
function cardPart(card) {
  const b = card.bytes, sectors = Math.min(card.total - FIRST - card.bufs * BUF_SECTORS, 128 * SECTOR), map = b.subarray(MAP, MAP + sectors), at = (sec) => (FIRST + sec) * SECTOR;
  const part = {
    kind: 'card', label: 'Card, banks C to E', first: 16, count: 24, bytes: b, padAt: 0x292, names: range(3, (i) => 0x252 + 8 * i),
    list() {
      const l = []; for (let i = 0; i < 24; i++) {
        const from = u32(b, CARD_LIST + 8 * i); if (from === NONE) break; const to = u32(b, CARD_LIST + 8 * i + 4), s0 = from >>> 16, s1 = to >>> 16, secs = []; if (s0 > s1 || s1 >= sectors) throw new Error(`Sample ${i + 1} of the card lies outside of it.`);
        for (let s = s0; s <= s1; s++) if (s === s0 || s === s1 || map[s] === i) secs.push(s); l.push({ i, from, to, secs, size: (secs.length - 1) * SECTOR + (to & 0xffff) - (from & 0xffff) });
      } return l;
    },
    read(s) { const o = new Uint8Array(s.secs.length * SECTOR); s.secs.forEach((x, k) => o.set(b.subarray(at(x), at(x) + SECTOR), k * SECTOR)); return o.slice(s.from & 0xffff, (s.from & 0xffff) + s.size); },
    put(s, bytes) { let p = 0; const head = s.from & 0xffff; s.secs.forEach((x, k) => { const from = k ? 0 : head, part = bytes.subarray(p, p + SECTOR - from); b.set(part, at(x) + from); p += part.length; }); },
    offset(s, v) { const k = s.secs.indexOf(v >>> 16); return Math.max(0, Math.min(s.size, (k < 0 ? 0 : k) * SECTOR + (v & 0xffff) - (s.from & 0xffff))); },
    place(s, x) { const p = x + (s.from & 0xffff), k = Math.min(s.secs.length - 1, Math.floor(p / SECTOR)); return s.secs[k] * 65536 + (p - k * SECTOR); },
    /** Free places for a sound: whole groups of 8 sectors. */
    take(size, n) {
      const need = Math.floor(size / SECTOR) + 1, secs = []; for (let g = 0; g + 8 <= sectors && secs.length < need; g += 8) if (map.subarray(g, g + 8).every((v) => v === 255)) secs.push(...range(8, (i) => g + i));
      if (secs.length < need) throw new Error(`The sound needs ${Math.ceil(size / 1024)} KB. The card has ${Math.floor(this.free / 1024)} KB.`); for (const s of secs) map[s] = n; const l = secs.slice(0, need); return { i: n, from: l[0] * 65536, to: l.at(-1) * 65536 + (size % SECTOR), secs: l, size };
    },
    drop(n) { for (let i = 0; i < sectors; i++) if (map[i] & 128 && map[i] !== 255) { if (i && map[i - 1] === n) map[i] = map[i + 1]; else if (map[i + 1] === n) map[i] = map[i - 1]; } for (let i = 0; i < sectors; i++) if (map[i] === n) map[i] = 255; },
    write(s, bytes) { w32(b, CARD_LIST + 8 * s.i, s.from); w32(b, CARD_LIST + 8 * s.i + 4, s.to); this.put(s, bytes); this.count_(); },
    replace(n, bytes) { const held = Uint8Array.from(map); this.drop(n); try { this.write(this.take(bytes.length, n), bytes); } catch (e) { map.set(held); throw e; } },
    add(bytes) { const n = this.list().length; if (n >= 24) throw new Error('The card takes 24 samples.'); this.write(this.take(bytes.length, n), bytes); },
    remove(n) { this.drop(n); for (let i = 0; i < sectors; i++) if (map[i] < 128 && map[i] > n) map[i]--; b.copyWithin(CARD_LIST + 8 * n, CARD_LIST + 8 * (n + 1), CARD_LIST + 8 * 25); this.count_(); },
    /** Truncate leaves the sound where it is and gives the groups before and after it back. */
    trim(s, from, to) { w32(b, CARD_LIST + 8 * s.i, from); w32(b, CARD_LIST + 8 * s.i + 4, to); const g0 = (from >>> 16) & ~7, g1 = ((to >>> 16) & ~7) + 8; for (let i = 0; i < sectors; i++) if (map[i] === s.i && (i < g0 || i >= g1)) map[i] = 255; this.count_(); },
    count_() { let n = 0; const free = []; for (let g = 0; g < sectors; g++) if (map[g] === 255) { n++; if (g % 8 === 0) free.push(g); } w16(b, 0x34, free[0] ?? 0xffff); w16(b, 0x36, free[1] ?? 0xffff); w16(b, 0x38, n); },
    get free() { return map.reduce((n, v) => n + (v === 255), 0) * SECTOR; },
  };
  return part;
}
