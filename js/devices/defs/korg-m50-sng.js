// Korg M50 family .SNG files: songs with their notes, and the cue lists. From the unit's own saver 08351E84 and loader 083514F4, run in
// an emulator on both this file's writer and reader (tests/korg-m50-emu.test.js). docs/devices/korg-m50.md.
//
// "KORG", at 4 the model (0x85 M50), at 5 the kind (1 SNG); at 32 a list of what is inside; then chunks: name (4), size (4), a word, data:
// SNG1 { SDK1 (a line for each song) PDX1 { PDK1 (a song's pattern names) } CUE1 (20 cue lists) SGS1 { SDT1 { SPR1 (the song's second
// part) BMT1 (its first part) TRK1 { MDT1 { MTK1 { MTE1 (a track's events) } TMA1 { EVM1 (the master track) } } } PTN1 { PEV1 } } } }.
// Settings, notes and cue lists have the byte order of the unit's memory (the KROME: the low byte first).
// The numbers in SDK1 and PDK1 have their lowest byte first, all others their highest.
import { ordered } from './korg-m50-words.js';
import { SONG_SIZE, extra, placesIn, TRACK_COUNT, PATTERN_COUNT, trackAt, patternAt, placeOf } from './korg-m50-song.js';

export const CUES = 20, CUE_SIZE = 0x1ac, CUE_STEPS = 100;
const MASTER = 16;
const u32 = (b, o) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const be = (v) => [(v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255], le = (v) => be(v).reverse();
const id = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
const join = (parts) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };

/** An empty cue list as the unit makes it: 120.00, Auto, song 000 and the end. */
export function emptyCue(n) {
  const d = new Uint8Array(CUE_SIZE);
  d.set([...`NEW CUELIST ${String(n).padStart(2, '0')}`.padEnd(24)].map((c) => c.charCodeAt(0)));
  d.set([0x2e, 0xe0, 1], 24);
  for (let i = 1; i < CUE_STEPS; i++) d[28 + 4 * i] = 0xff;
  return d;
}

/** The events of the track or pattern whose place is at `at`, its end with them; null: none. */
function run(song, at) {
  const p = placeOf(song.data, at);
  if (p === null) return null;
  let o = p;
  while (o + 8 <= song.events.length && song.events[o] !== 3) o += 8;
  return song.events.subarray(p, o + 8);
}
/** A song with its events one behind the other, tracks first, as the unit packs them. */
export function packed(song) {
  const data = Uint8Array.from(song.data), parts = [];
  let at = 0;
  for (const place of placesIn(data)) {
    const ev = run(song, place);
    data.set(ev ? be(at) : [255, 255, 255, 255], place);
    if (ev) { parts.push(ev); at += ev.length; }
  }
  return { ...song, data, events: join(parts) };
}

/** songs: [{ n, data, events }], cues: 20 of 428 bytes (or none: empty ones) -> the file, byte for byte as the unit saves it. */
export function writeSng(T, songs, cues = null) {
  const FIRST = T.size.combi, REST = T.size.song - FIRST, X = T.size.song - SONG_SIZE, VER = (T.version << 16) | 0x100;
  const list = songs.map((s) => ({ ...packed(s), n: s.n })).sort((a, b) => a.n - b.n);
  const chunk = (name, word, ...body) => { const d = join(body); return join([[...name].map((c) => c.charCodeAt(0)), be(d.length), be(word), d]); };
  const record = (name, word, count, one, n, ...body) => chunk(name, word, be(count), be(one), be(n), ...body);
  const inner = list.map((s) => {
    const tracks = [], patterns = [];
    for (let t = 0; t < TRACK_COUNT; t++) { const ev = run(s, trackAt(t, X)); if (ev) tracks.push([t, ev]); }
    for (let k = 0; k < PATTERN_COUNT; k++) { const ev = run(s, patternAt(k, X)); if (ev) patterns.push([k, ev]); }
    const played = tracks.filter(([t]) => t !== MASTER), master = tracks.filter(([t]) => t === MASTER), sum = (l) => l.reduce((n, [, ev]) => n + ev.length, 0);
    const midi = [...(played.length ? [chunk('MTK1', 0x400, ...played.map(([t, ev]) => record('MTE1', 0x100, ev.length / 8, 8, t, ordered(T, 'events', ev))))] : []), ...master.map(([, ev]) => chunk('TMA1', 0x400, record('EVM1', 0x100, ev.length / 8, 8, 0, ordered(T, 'events', ev))))];
    const ptn = patterns.length ? [chunk('PTN1', 0x400, ...patterns.map(([k, ev]) => record('PEV1', 0x100, ev.length / 8, 8, k, ordered(T, 'events', ev))))] : [];
    const chunkOf = chunk('SDT1', 0x400, record('SPR1', VER, 1, REST, s.n, ordered(T, 'control', s.data.subarray(FIRST))), record('BMT1', VER, 1, FIRST, s.n, ordered(T, 'song', s.data.subarray(0, FIRST))), ...(midi.length ? [chunk('TRK1', 0x400, chunk('MDT1', 0x400, ...midi))] : []), ...ptn);
    return { s, chunk: chunkOf, tracks: sum(played), master: sum(master), patterns: sum(patterns), many: patterns.length, tail: ptn.length ? ptn[0].length - 12 : 0, names: patterns.map(([k, ev]) => [...s.data.subarray(patternAt(k, X) - 28, patternAt(k, X) - 4), ...le(ev.length)]) };
  });
  const names = inner.filter((x) => x.names.length), cue = record('CUE1', VER, CUES, CUE_SIZE, 0, ...(cues ?? Array.from({ length: CUES }, (_, n) => emptyCue(n))).map((c) => ordered(T, 'cue', c)));
  const pdx = names.length ? [chunk('PDX1', 0x400, ...names.map((x) => record('PDK1', 0x100, x.names.length, 28, x.s.n, ...x.names)))] : [];
  const size = 0x2c + 8 * list.length + 4 * CUES, sdk = 24 + 64 * list.length;
  let at = 0x20 + size + 4 + 12 + sdk + pdx.reduce((n, p) => n + p.length, 0) + cue.length + 12;
  const lines = inner.map((x) => {
    const n = x.chunk.length - 12, row = [...x.s.data.subarray(0, 24), ...[T.size.song + x.tracks + x.master + x.patterns, x.tracks, x.master, 0, 0, x.patterns].flatMap(le), x.many & 255, x.many >> 8, 0, 0, ...[at + 12, n, n - x.tail].flatMap(le)];
    at += x.chunk.length;
    return row;
  });
  const body = chunk('SNG1', 0x400, record('SDK1', VER, list.length, 64, 0, ...lines), ...pdx, cue, ...(inner.length ? [chunk('SGS1', 0x400, ...inner.map((x) => x.chunk))] : []));
  const head = [...'KORG'].map((c) => c.charCodeAt(0));
  const dir = [be(size), be(0), be(list.length), be(0), be(0), be(CUES), be(CUE_SIZE), be(8), [0, 0x10, 0, 1, 0, 0, 0, 0, 8, 8, 8, 8, 8, 0, 0, 0], ...inner.map((x) => [...be(x.s.n), ...be(x.tracks + x.master)]), ...Array.from({ length: CUES }, (_, n) => be(n))];
  const total = 0x20 + size + 4 + body.length;
  return join([head, [T.pcg, 1, 2, 0], new Uint8Array(8), be(0xffff), be(0), be(total), be(0), ...dir, body]);
}

/** A .SNG of model T -> { songs: [{ n, data, events }], cues: [Uint8Array] }, else null. */
export function readSng(b, T) {
  if (!b || b.length < 0x50 || id(b, 0) !== 'KORG' || b[4] !== T.pcg || b[5] !== 1) return null;
  const GROUPS = new Set(['SNG1', 'SGS1', 'SDT1', 'TRK1', 'MDT1', 'MTK1', 'TMA1', 'PTN1']), songs = [], FIRST = T.size.combi, REST = T.size.song - FIRST, X = T.size.song - SONG_SIZE;
  let cues = [], song = null, bad = false;
  const walk = (at, end) => {
    while (at + 12 <= end && !bad) {
      const name = id(b, at), size = u32(b, at + 4), body = at + 12, next = body + size;
      if (next > end) { bad = true; return; }
      if (name === 'SDT1') { song = { n: null, first: null, rest: null, runs: new Map() }; songs.push(song); }
      if (GROUPS.has(name)) walk(body, next);
      else if (size >= 12) {
        const count = u32(b, body), one = u32(b, body + 4), n = u32(b, body + 8), data = b.slice(body + 12, body + 12 + count * one);
        if (data.length !== count * one || body + 12 + count * one > next) { if (['CUE1', 'SPR1', 'BMT1', 'MTE1', 'EVM1', 'PEV1'].includes(name)) { bad = true; return; } } else if (name === 'CUE1' && one === CUE_SIZE) cues = Array.from({ length: Math.min(count, CUES) }, (_, i) => ordered(T, 'cue', data.slice(i * one, (i + 1) * one)));
        else if (song && name === 'SPR1' && one === REST) { song.n = n; song.rest = ordered(T, 'control', data); } else if (song && name === 'BMT1' && one === FIRST) song.first = ordered(T, 'song', data);
        else if (song && one === 8 && name === 'MTE1' && n < MASTER) song.runs.set(trackAt(n, X), ordered(T, 'events', data));
        else if (song && one === 8 && name === 'EVM1') song.runs.set(trackAt(MASTER, X), ordered(T, 'events', data));
        else if (song && one === 8 && name === 'PEV1' && n < PATTERN_COUNT) song.runs.set(patternAt(n, X), ordered(T, 'events', data));
      }
      at = next;
    }
  };
  walk(0x20 + u32(b, 0x20) + 4, b.length);
  const out = songs.filter((s) => s.first && s.rest && s.n < 128).map((s) => {
    const data = join([s.first, s.rest]), parts = [];
    let at = 0;
    for (const place of placesIn(data)) {
      const ev = s.runs.get(place);
      data.set(ev ? be(at) : [255, 255, 255, 255], place);
      if (ev) { parts.push(ev); at += ev.length; }
    }
    return { n: s.n, data, events: join(parts) };
  });
  return bad || (!out.length && !cues.length) ? null : { songs: out, cues };
}
