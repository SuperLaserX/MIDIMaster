// Yamaha RX11 and RX15: patterns as lists of times and hits, songs with repeats and tempo changes, and the memory both lie in, from their
// OSs. No DOM. Each unit gives its addresses and pads to rxTimes(): yamaha-rx11-format.js, yamaha-rx15-format.js.
const each = (n, f) => Array.from({ length: n }, (_, i) => f(i));
export const PATTERNS = 100, SONGS = 10, PPQ = 48;
/** The second number of a meter -> ticks of one beat. */
export const UNITS = [[4, 48], [6, 32], [8, 24], [12, 16], [16, 12], [24, 8], [32, 6]];

export const emptyPattern = () => ({ beats: 4, unit: 0, bars: 1, data: null });
export const barTicks = (p) => p.beats * UNITS[p.unit][1];
export const patternTicks = (p) => barTicks(p) * p.bars;
export const meterOf = (p) => [p.beats, UNITS[p.unit][0]];
export const fit = (p, ticks) => ({ ...p, bars: Math.max(1, Math.min(99, Math.ceil(ticks / barTicks(p)))) });
export const GRIDS = [[48, '1/4'], [24, '1/8'], [12, '1/16'], [6, '1/32'], [16, '1/12'], [8, '1/24'], [4, '1/48'], [2, '1/96']], IMPORT_GRID = 1, LONGEST = 99 * 192;
/** The length list of the Pattern page: whole bars of the pattern's meter. */
export const lengths = (m) => { const bar = barTicks(m.shape?.beats ? m.shape : emptyPattern()), n = Math.round(m.length / bar); return each(Math.max(16, n), (i) => i + 1).map((k) => [k * bar, `${k} bar${k > 1 ? 's' : ''}`]); };
export const PATTERN_COST = 'One hit takes 2 bytes, two or three together 3, more together 5';
const headOf = (p) => [...(p.beats !== 4 ? [p.beats] : []), ...(p.unit ? [p.unit] : []), ...(p.bars !== 1 ? [p.bars] : [])];
/** The order a song plays its rows in, as the unit does: repeats inside repeats, up to `most` patterns. A repeat goes back `times` times. */
export function playOrder(rows, most = 999) {
  const out = [], stack = [], parts = rows.flatMap((r, i) => (r.pattern !== undefined ? [i] : []));
  for (let i = 0; i < rows.length && out.length < most; i++) {
    const r = rows[i];
    if (r.pattern !== undefined) out.push(i);
    if (r.to === undefined) continue;
    if (stack.at(-1)?.[0] === i) { if (--stack.at(-1)[1] <= 0) { stack.pop(); continue; } } else { if (stack.length > 8 || !r.times) continue; stack.push([i, r.times]); }
    const to = parts[r.to - 1]; if (to === undefined || to > i) { stack.pop(); continue; }
    i = to - 1;
  }
  return out;
}

/**
 * The format of one unit. pads: how many; wide(pad) -> [byte, bit] of a time with four hits or more; size: of the memory; base: the address of its
 * first byte; places in it: dir (100 words), patAt, patEnd, patFree (pointer), songDir, songFree (pointer), songAt, songEnd (the last byte);
 * sets: [[key, first byte]] of what a song may set at its start; back: the byte after a repeat; none: an unused song byte; chainAt, steps: a song
 * chain; rest: [[place, value when new]] of bytes kept as they are.
 */
export function rxTimes({ pads: PADS, wide, size, base, dir, patAt, patEnd, patFree, songDir, songFree, songAt, songEnd, sets = [], back, none, chainAt = 0, steps = 0, rest = [] }) {
  const PATTERN_ROOM = patEnd - patAt, SONG_ROOM = songEnd - songAt;
  /** Bits 6-7 of a byte: nothing, one, two or three, or many hits; bits 0-5: the ticks since the byte before. */
  function walk(b, p, total) {
    const hits = [];
    for (let tick = 0; ;) {
      if (!(p < b.length)) throw new Error('A pattern has no end.');
      const c = b[p]; tick += c & 0x3f;
      if (tick >= total) return { hits, end: p + 1 };
      p++;
      const put = (inst, acc) => hits.push({ tick, inst, acc: !!acc });
      if (c >> 6 === 1) { put(b[p] & 15, b[p] & 0x80); p++; } else if (c >> 6 === 2) {
        const x = b[p], y = b[p + 1]; p += 2;
        put(x & 15, x & 0x80); put(y >> 4, x & 0x40); if (x & 0x10) put(y & 15, x & 0x20);
      } else if (c >> 6 === 3) { for (let i = 0; i < PADS; i++) { const [at, bit] = wide(i); if (b[p + at] & bit) put(i, b[p + 2 + at] & bit); } p += 4; }
    }
  }
  const hitsOf = (p) => (p.data ? walk(p.data, 0, patternTicks(p)).hits : []);
  function withHits(p, hits) {
    const total = patternTicks(p), at = new Map();
    for (const h of hits) if (h.tick >= 0 && h.tick < total && h.inst >= 0 && h.inst < PADS) { const m = at.get(h.tick) ?? at.set(h.tick, new Map()).get(h.tick); m.set(h.inst, m.get(h.inst) || !!h.acc); }
    if (!at.size) return { ...p, data: null };
    const out = []; let last = 0;
    const wait = (to) => { let d = to - last; last = to; for (; d > 63; d -= 63) out.push(63); return d; };
    for (const [tick, m] of [...at].sort((a, b) => a[0] - b[0])) {
      const d = wait(tick), l = [...m].sort((a, b) => a[0] - b[0]);
      if (l.length === 1) out.push(0x40 | d, l[0][0] | (l[0][1] ? 0x80 : 0));
      else if (l.length < 4) out.push(0x80 | d, l[0][0] | (l[0][1] ? 0x80 : 0) | (l[1][1] ? 0x40 : 0) | (l[2] ? 0x10 | (l[2][1] ? 0x20 : 0) : 0), (l[1][0] << 4) | (l[2]?.[0] ?? 0));
      else { const x = [0, 0, 0, 0]; for (const [i, a] of l) { const [k, bit] = wide(i); x[k] |= bit; if (a) x[2 + k] |= bit; } out.push(0xc0 | d, ...x); }
    }
    out.push(wait(total));
    return { ...p, data: out };
  }

  // ------------------------------------------------------------------ songs
  /** A song: what it sets at its start (RX11: each 9 bytes, or null), and its rows { pattern } | { to, times } | { tempo }. */
  const emptySong = () => ({ ...Object.fromEntries(sets.map(([k]) => [k, null])), rows: [] });
  function readSong(b, at, end) {
    const s = emptySong();
    while (at < end && b[at] >= 0xc0 && b[at] < 0xf0) { const set = sets.find(([, t]) => t === (b[at] & 0xf0)); if (!set) throw new Error('A song is damaged.'); s[set[0]] = Array.from(b.slice(at, at + 9)); at += 9; }
    while (at < end) {
      const c = b[at];
      if (c < 0x80) { s.rows.push({ pattern: c }); at++; } else if (c === 0xf0) { const v = b[at + 1]; s.rows.push({ tempo: v & 0x40 ? -(~v & 0x3f) : v & 0x3f }); at += 2; } else if (c < 0xf0) { s.rows.push({ to: b[at + 1], times: c & 0x7f }); at += 3; } else throw new Error('A song is damaged.');
    }
    return s;
  }
  const songBytes = (s) => [...sets.flatMap(([k]) => s[k] ?? []), ...s.rows.flatMap((r) => (r.pattern !== undefined ? [r.pattern] : r.tempo !== undefined ? [0xf0, r.tempo < 0 ? 0xff & ~-r.tempo : 0x80 | r.tempo] : [0x80 | r.times, r.to, back]))];

  // ------------------------------------------------------------------ the whole memory
  function parse(b) {
    const w = (a) => (b[a] << 8) | b[a + 1];
    const patterns = each(PATTERNS, (i) => {
      const e = w(dir + 2 * i), p = emptyPattern(); let at = patAt + (e & 0xfff);
      if (!(e & 0xf000)) return p;
      if (at >= patEnd) throw new Error(`Pattern ${i} points outside the memory.`);
      if (e & 0x4000) p.beats = b[at++]; if (e & 0x2000) p.unit = b[at++]; if (e & 0x1000) p.bars = b[at++];
      if (!(p.beats > 0 && p.beats < 100 && p.unit < 7 && p.bars > 0 && p.bars < 100)) throw new Error(`Pattern ${i} is damaged.`);
      if (e & 0x8000) { const part = b.slice(at, patEnd); p.data = Array.from(part.slice(0, walk(part, 0, patternTicks(p)).end)); }
      return p;
    });
    const songs = each(SONGS, (i) => {
      const a = w(songDir + 4 * i) - base, z = w(songDir + 4 * i + 2) - base;
      if (a === -base) return emptySong();
      if (a < songAt || z > songEnd) throw new Error(`Song ${i} points outside the memory.`);
      return readSong(b, a, b[z] >= 0xfe ? z : z + 1);
    });
    return { patterns, songs, ...(chainAt ? { chain: Array.from(b.slice(chainAt, chainAt + steps)) } : {}), rest: rest.map(([a]) => b[a]) };
  }
  const patternSize = (p) => headOf(p).length + (p.data?.length ?? 0), songSize = (s) => { const n = songBytes(s).length; return n ? n + 1 : 0; };
  const patternUse = (m) => m.patterns.reduce((n, p) => n + patternSize(p), 0), patternFree = (m) => `${PATTERN_ROOM - patternUse(m)} bytes`, songUse = (m) => m.songs.reduce((n, s) => n + songSize(s), 0);
  function build(m) {
    const b = new Uint8Array(size), put = (a, v) => { b[a] = v >> 8; b[a + 1] = v & 255; };
    const p = patternUse(m), s = songUse(m);
    if (p > PATTERN_ROOM) throw new Error(`The patterns do not fit: ${p - PATTERN_ROOM} bytes too many.`);
    if (s > SONG_ROOM) throw new Error(`The songs do not fit: ${s - SONG_ROOM} bytes too many.`);
    let at = patAt;
    m.patterns.forEach((x, i) => {
      const head = headOf(x), body = [...head, ...(x.data ?? [])];
      put(dir + 2 * i, body.length ? (x.data ? 0x8000 : 0) | (x.beats !== 4 ? 0x4000 : 0) | (x.unit ? 0x2000 : 0) | (x.bars !== 1 ? 0x1000 : 0) | (at - patAt) : 0);
      b.set(body, at); at += body.length;
    });
    put(patFree, base + at); rest.forEach(([a, v], i) => { b[a] = m.rest?.[i] ?? v; });
    b.fill(none, songAt, songEnd + 1); at = songAt;
    m.songs.forEach((x, i) => { const d = songBytes(x); if (!d.length) return; put(songDir + 4 * i, base + at); put(songDir + 4 * i + 2, base + at + d.length - 1); b.set(d, at); at += d.length + 1; });
    put(songFree, base + at); if (chainAt) b.set(m.chain, chainAt);
    return b;
  }
  const empty = () => ({ patterns: each(PATTERNS, emptyPattern), songs: each(SONGS, emptySong), ...(chainAt ? { chain: Array(steps).fill(none) } : {}), rest: rest.map(([, v]) => v) });
  return { hitsOf, withHits, emptySong, songBytes, parse, build, empty, patternUse, patternFree, songUse, PATTERN_ROOM, SONG_ROOM };
}
