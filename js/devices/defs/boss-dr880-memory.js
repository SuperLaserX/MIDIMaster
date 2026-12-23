// The Boss DR-880's bulk data (OS 2.00): five files over SysEx, and the pattern and song file's own structure. No DOM.
// Found in the unit's own code, run in an emulator (tools/boss/dr880_machine.mjs); docs/devices/boss-dr880.md.
//
//   F0 41 dev 00 00 02 12 <5 address bytes> <data> <checksum> F7     dev 10h-1Fh (Device ID 17-32); 11h asks
//   70 00 00 00 00: a dump starts (data 00), 70 00 00 00 01: it ends. In between, file after file:
//   10 patterns and songs, 20 kits, 30 total sound controls, 40 guitar effects, 50 system.
// A file goes in pieces of 128 bytes; 7 bytes, then their high bits (the first byte's highest). The address counts the
// packed bytes (7 bits a byte) and must run on without a gap, or the unit drops the file.

export const FILES = [
  { key: 'useq', name: 'USEQ', head: 0x10, size: 0x2fe9c, label: 'Patterns and songs' },
  { key: 'kit', name: 'UKIT', head: 0x20, size: 0x15b00, label: 'Kits' },
  { key: 'tsc', name: 'UTSC', head: 0x30, size: 0x340, label: 'Total sound control' },
  { key: 'gfx', name: 'UGFX', head: 0x40, size: 0x19e8, label: 'Guitar effects' },
  { key: 'sys', name: 'SYSP', head: 0x50, size: 0x820, label: 'System' },
];
export const HEADER = 32;
const PIECE = 0x80;
export const fileOf = (key) => FILES.find((f) => f.key === key);
export const bodySize = (key) => fileOf(key).size - HEADER;

// ---------------------------------------------------------------- messages
const sum = (b) => (128 - (b.reduce((a, x) => a + x, 0) & 127)) & 127;
export const HDR = [0xf0, 0x41, 0x10, 0x00, 0x00, 0x02];
/** A DR-880 message of any kind. */
export const isUnit = (r) => r?.[0] === 0xf0 && r[1] === 0x41 && (r[2] & 0x70) === 0x10 && r[3] === 0 && r[4] === 0 && r[5] === 2 && (r[6] === 0x11 || r[6] === 0x12);
const message = (cmd, addr, data, dev = 0x10) => { const b = [...addr, ...data]; return Uint8Array.from([0xf0, 0x41, dev, 0, 0, 2, cmd, ...b, sum(b), 0xf7]); };
export const START = (dev) => message(0x12, [0x70, 0, 0, 0, 0], [0], dev);
export const END = (dev) => message(0x12, [0x70, 0, 0, 0, 1], [0], dev);
/** Ask for one file (while the unit waits on its BULK LOAD page). */
export const askFile = (key, dev) => message(0x11, [fileOf(key).head, 0, 0, 0, 0], [0], dev);
/** A data message -> { head, offset, data } (start and end: head 0x70), or null. */
export function dataOf(r) {
  if (!isUnit(r) || r[6] !== 0x12 || r.length < 14) return null;
  const body = r.subarray ? r.subarray(7, r.length - 2) : Uint8Array.from(r).subarray(7, r.length - 2);
  if (sum(body) !== r[r.length - 2]) return null;
  return { head: body[0], offset: (body[1] << 21) | (body[2] << 14) | (body[3] << 7) | body[4], data: body.subarray(5) };
}
export const isStart = (r) => { const d = dataOf(r); return !!d && d.head === 0x70 && d.offset === 0; };
export const isEnd = (r) => { const d = dataOf(r); return !!d && d.head === 0x70 && d.offset === 1; };
export const isData = (r) => { const d = dataOf(r); return !!d && FILES.some((f) => f.head === d.head); };

export function pack(bytes) {
  const out = [];
  for (let i = 0; i < bytes.length; i += 7) {
    let hi = 0;
    const n = Math.min(7, bytes.length - i);
    for (let k = 0; k < n; k++) { out.push(bytes[i + k] & 0x7f); hi = (hi << 1) | (bytes[i + k] >> 7); }
    out.push(hi);
  }
  return out;
}
export function unpack(bytes) {
  const out = [];
  for (let i = 0; i < bytes.length; i += 8) {
    const n = Math.min(8, bytes.length - i) - 1;
    if (n < 1) return null;
    for (let k = 0; k < n; k++) out.push(bytes[i + k] | (((bytes[i + n] >> (n - 1 - k)) & 1) << 7));
  }
  return out;
}
/** The 32 bytes every file starts with. */
export function fileHeader(key) {
  const h = new Uint8Array(HEADER);
  const put = (s, at) => { for (let i = 0; i < s.length; i++) h[at + i] = s.charCodeAt(i); };
  put('BOSS DR-880', 0); put(fileOf(key).name, 0x10); put('100', 0x18);
  return h;
}
/** One file's data messages (body: without the header). */
export function fileMessages(key, body, dev) {
  const f = fileOf(key);
  if (body.length !== f.size - HEADER) throw new Error(`${f.label}: ${body.length} bytes, not ${f.size - HEADER}.`);
  const all = new Uint8Array(f.size);
  all.set(fileHeader(key)); all.set(body, HEADER);
  const out = [];
  let at = 0;
  for (let i = 0; i < all.length; i += PIECE) {
    const p = pack(all.subarray(i, i + PIECE));
    out.push(message(0x12, [f.head, (at >> 21) & 127, (at >> 14) & 127, (at >> 7) & 127, at & 127], p, dev));
    at += p.length;
  }
  return out;
}
/** A whole dump: { useq, kit, ... } (bodies, any of them) -> messages with start and end. */
export const dumpMessages = (files, dev) => [START(dev), ...FILES.filter((f) => files[f.key]).flatMap((f) => fileMessages(f.key, files[f.key], dev)), END(dev)];
/** Messages of one or more dumps -> { files: { key: body }, bad: [labels] }: only complete files with their header. */
export function filesOf(msgs) {
  const parts = new Map(), files = {}, bad = [];
  for (const r of msgs) {
    const d = dataOf(r), f = d && FILES.find((x) => x.head === d.head);
    if (!f) continue;
    if (d.offset === 0) parts.set(f.key, { at: 0, bytes: [], ok: true });
    const p = parts.get(f.key);
    if (!p) { parts.set(f.key, { at: 0, bytes: [], ok: false }); continue; }
    const raw = unpack(d.data);
    if (d.offset !== p.at || !raw) { p.ok = false; continue; }
    for (const x of raw) p.bytes.push(x);
    p.at += d.data.length;
  }
  for (const f of FILES) {
    const p = parts.get(f.key);
    if (!p) continue;
    const h = fileHeader(f.key);
    if (p.ok && p.bytes.length === f.size && h.every((x, i) => p.bytes[i] === x)) files[f.key] = Uint8Array.from(p.bytes.slice(HEADER)); else bad.push(f.label);
  }
  return { files, bad };
}

// ---------------------------------------------------------------- the pattern and song file
// A pool of 1152 blocks of 128 bytes (21 events of 6 bytes, or 64 song steps of 2), linked by descriptors, a table of
// streams, and the headers. Pointers are the unit's own RAM addresses. Stream 2p + 1: a user pattern's chords, 2p + 2:
// its drums and bass; 1001 + s: a song; the last ones are the unit's work areas (kept as they are).
export const PATTERNS = 500;
export const SONGS = 100;
export const BLOCKS = 1152;
export const PER_BLOCK = 21;
const POOL = 0x9c2000, DESC = 0x9e6000, TABLE = 0x27608, HANDLES = 0x2bb78, FREE = 0x2bcb8, PAT_HEAD = 0x2bcc0, SONG_HEAD = 0x2f370;
const DESC_AT = DESC - POOL, STREAMS = 1111, WORK_FROM = 1101; // 1101: the work song
export const HEAD = 28;
const u16 = (d, a) => d[a] | (d[a + 1] << 8);
const u32 = (d, a) => (d[a] | (d[a + 1] << 8) | (d[a + 2] << 16) | (d[a + 3] << 24)) >>> 0;
const p16 = (d, a, v) => { d[a] = v & 255; d[a + 1] = (v >> 8) & 255; };
const p32 = (d, a, v) => { p16(d, a, v & 0xffff); p16(d, a + 2, v >>> 16); };
const broken = (what) => { throw new Error(`The pattern and song data is damaged (${what}).`); };

function blockIndex(ptr) {
  const i = (ptr - DESC) / 12;
  if (!Number.isInteger(i) || i < 0 || i >= BLOCKS) broken('block address');
  return i;
}
function streamOf(d, s, used) {
  const at = TABLE + 16 * s, size = u16(d, at), out = [];
  let ptr = u32(d, at + 4), prev = 0;
  if (ptr && size !== 2 && size !== 6) broken(`stream ${s}`);
  while (ptr) {
    const i = blockIndex(ptr), e = DESC_AT + 12 * i, n = u16(d, e + 8);
    if (used[i]) broken('a block used twice');
    used[i] = 1;
    if (u32(d, e) !== prev || n * size > 128) broken(`stream ${s}`);
    for (let k = 0; k < n * size; k++) out.push(d[i * 128 + k]);
    prev = ptr; ptr = u32(d, e + 4);
  }
  return Uint8Array.from(out);
}
const slice = (d, a, n) => Uint8Array.from(d.subarray(a, a + n));
/** The file's body -> { patterns: [{ head, chords, notes }], songs: [{ head, steps }], work: [streams], raw }. Throws when it is damaged. */
export function parseUseq(d) {
  if (d?.length !== bodySize('useq')) broken('length');
  if (u32(d, 0x27600) !== DESC || u16(d, 0x27604) !== BLOCKS) broken('header');
  const used = new Uint8Array(BLOCKS);
  const patterns = Array.from({ length: PATTERNS }, (_, p) => ({ head: slice(d, PAT_HEAD + HEAD * p, HEAD), chords: streamOf(d, 2 * p + 1, used), notes: streamOf(d, 2 * p + 2, used) }));
  const songs = Array.from({ length: SONGS }, (_, s) => { const b = streamOf(d, 1001 + s, used); return { head: slice(d, SONG_HEAD + HEAD * s, HEAD), steps: Array.from({ length: b.length / 2 }, (_x, k) => u16(b, 2 * k)) }; });
  const work = Array.from({ length: STREAMS - WORK_FROM }, (_, k) => streamOf(d, WORK_FROM + k, used));
  let free = 0;
  for (let ptr = u32(d, TABLE + 4), n = 0; ptr; ptr = u32(d, DESC_AT + 12 * blockIndex(ptr) + 4), n++) { if (used[blockIndex(ptr)] || n > BLOCKS) broken('free list'); free++; }
  if (free !== u16(d, FREE)) broken('free count');
  return { patterns, songs, work, raw: Uint8Array.from(d) };
}
const blocksFor = (bytes, size) => Math.ceil(bytes / (size === 6 ? PER_BLOCK * 6 : 128));
/** The blocks a memory needs, and how many there are. */
export function room(m) {
  const n = m.patterns.reduce((a, p) => a + blocksFor(p.chords.length, 6) + blocksFor(p.notes.length, 6), 0)
    + m.songs.reduce((a, s) => a + blocksFor(2 * s.steps.length, 2), 0)
    + m.work.reduce((a, b, k) => a + blocksFor(b.length, u16(m.raw, TABLE + 16 * (WORK_FROM + k)) || 6), 0);
  return { used: n, free: BLOCKS - n };
}
/** A pattern and song file with nothing in it, made from these headers (demo mode). */
export function blankUseq(patternHead, songHead) {
  const raw = new Uint8Array(bodySize('useq'));
  p32(raw, 0x27600, DESC); p16(raw, 0x27604, BLOCKS);
  for (let i = 0; i < SONGS + 1; i++) raw.set(songHead, SONG_HEAD + HEAD * i);
  return buildUseq({ raw, patterns: Array.from({ length: PATTERNS }, () => ({ head: patternHead, chords: new Uint8Array(0), notes: new Uint8Array(0) })), songs: Array.from({ length: SONGS }, () => ({ head: songHead, steps: [] })), work: Array.from({ length: STREAMS - WORK_FROM }, () => new Uint8Array(0)) });
}
/** The memory -> the file's body, on top of the one it was read from (m.raw: work areas, open handles). */
export function buildUseq(m) {
  if (room(m).free < 0) throw new Error(`The patterns and songs need ${-room(m).free} more blocks than the DR-880 has (${BLOCKS}).`);
  const d = Uint8Array.from(m.raw);
  d.fill(0, 0, DESC_AT + 12 * BLOCKS);
  let next = BLOCKS - 1; // the unit hands its blocks out from the last one down
  const put = (s, bytes, size) => {
    const at = TABLE + 16 * s, per = Math.floor(128 / size);
    if (bytes.length) p16(d, at, size);
    p32(d, at + 4, 0);
    let prev = 0;
    for (let k = 0; k < bytes.length; k += per * size) {
      const part = bytes.subarray(k, k + per * size), i = next--, ptr = DESC + 12 * i, e = DESC_AT + 12 * i;
      d.set(part, i * 128);
      let ticks = 0; // the sum of the items' first bytes: how long the block lasts
      for (let j = 0; j < part.length; j += size) ticks += part[j];
      p32(d, e, prev); p16(d, e + 8, part.length / size); p16(d, e + 10, ticks);
      if (prev) p32(d, prev - POOL + 4, ptr); else p32(d, at + 4, ptr);
      prev = ptr;
    }
  };
  m.patterns.forEach((p, i) => { d.set(p.head, PAT_HEAD + HEAD * i); put(2 * i + 1, p.chords, 6); put(2 * i + 2, p.notes, 6); });
  m.songs.forEach((s, i) => { d.set(s.head, SONG_HEAD + HEAD * i); put(1001 + i, Uint8Array.from(s.steps.flatMap((v) => [v & 255, v >> 8])), 2); });
  m.work.forEach((b, k) => put(WORK_FROM + k, b, u16(m.raw, TABLE + 16 * (WORK_FROM + k)) || 6));
  // what is left: one chain, from the highest block down
  p32(d, TABLE + 4, next >= 0 ? DESC + 12 * next : 0);
  for (let i = next; i >= 0; i--) { p32(d, DESC_AT + 12 * i, i < next ? DESC + 12 * (i + 1) : 0); p32(d, DESC_AT + 12 * i + 4, i ? DESC + 12 * (i - 1) : 0); }
  p16(d, FREE, next + 1);
  // a stream the unit has open starts again from its beginning
  for (let s = 1; s < STREAMS; s++) {
    for (let h = u32(d, TABLE + 16 * s + 8), n = 0; h && n < 20; n++) { const a = h - POOL; if (a < HANDLES || a >= HANDLES + 320) break; p16(d, a + 2, 0); p32(d, a + 4, 0); h = u32(d, a + 12); }
  }
  return d;
}
