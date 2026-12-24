// Roland R-8 / R-8 MkII: patterns and songs as MIDI carries them, and as the groove pages edit them
// (docs/devices/roland-r8.md; tests/roland-r8-emu.test.js writes and reads them with both operating systems).
//
// A pattern: one message at its address (the number of event bytes as two 7-bit values, then 18 header bytes as
// nibbles, low one first), then its events as nibbles from address + 256 on, 256 a message. An event is 8 bytes:
//   instrument, velocity 1-127, position (2 bytes, 24 a quarter note), flags (bits 0-2 PAN, 7 = OFF; bits 3-4 PITCH
//   / 120; bit 5 PITCH minus; bits 6-7 timing in 1/96 quarter notes, 2 = on the position), PITCH below 120 (in 10
//   cents), DECAY (7 bits, two's complement; bit 7: flam), NUANCE (4 bits, two's complement)
// The songs: one block for all ten (two 7-bit values = its length in nibbles, 10 records of 17 bytes, the parts).
import { PATTERN_ADDR, SONG_ADDR, message, addr4, request, upTo, NAME_CHARS, instCode, instName, kindWord, PANS, STEPS } from './roland-r8-data.js';

export const PPQ = 96, HEADER = 18, EVENT = 8, BLOCK = 128, BLOCKS = 160;
export const SONGS = 10, RECORD = 17, POOL = 2000, MAX_PARTS = 999;
export const DENOMS = [4, 6, 8, 12, 16, 24, 32];
export const RATIOS = ['1: 1', '1: 2', '1: 4', '1: 8', '1:16', '1:32'];
/** The largest SWING DELAY for a SWING POINT (1-7): one less than the point's length in 1/24 quarter notes. */
export const maxDelay = (point) => [0, 23, 15, 11, 7, 5, 3, 2][point] ?? 0;
export const nib = (bytes) => { const o = new Uint8Array(bytes.length * 2); for (let i = 0; i < bytes.length; i++) { o[2 * i] = bytes[i] & 15; o[2 * i + 1] = bytes[i] >> 4; } return o; };
export const unnib = (d) => Uint8Array.from({ length: d.length >> 1 }, (_, i) => (d[2 * i] & 15) | ((d[2 * i + 1] & 15) << 4));
const lim = (v, a, b) => Math.max(a, Math.min(b, v));
const text = (b, at, n) => String.fromCharCode(...Array.from(b.subarray(at, at + n), (c) => (c >= 32 && c < 127 ? c : 32)));
const tidyName = (s, n = 8) => [...String(s ?? '')].filter((c) => NAME_CHARS.includes(c)).slice(0, n).join('').padEnd(n);
const chars = (s) => Array.from(s, (c) => c.charCodeAt(0));

// ------------------------------------------------------------------ patterns on the wire
export const patternSpan = (m) => m.patStep << 14;
export const patternAddr = (m, n) => PATTERN_ADDR + n * patternSpan(m);
export const patternRequest = (m, dev, n) => request(m, dev, patternAddr(m, n), patternSpan(m));
export const allPatternsRequest = (m, dev) => request(m, dev, PATTERN_ADDR, m.patterns * patternSpan(m));
/** The most events of one pattern: the R-8 takes event addresses below 16384 only; the count has 14 bits. */
export const maxEvents = (m) => (m.wide ? 2047 : 1008);
export const blocksOf = (bytes) => Math.ceil(bytes / BLOCK);
/**
 * The free blocks a pattern of `bytes` event bytes needs to be taken: one more than its full blocks. The MkII checks so
 * on every page. The R-8 checks so on its AVAILABLE MEMORY page only; on other pages it takes a pattern that does not
 * fit and loses others. The editor keeps the rule for both.
 */
export const needBlocks = (m, bytes) => (!bytes ? 0 : Math.floor(bytes / BLOCK) + 1);
/** A pattern without notes, as the units keep one. */
export const emptyRaw = () => ({ hdr: Uint8Array.from([...chars('--------'), 0xff, 4, 1, 1, 0, 0, 0x60, 0x2f, 0xff, 0xff]), ev: new Uint8Array(0) });
/** The messages that write pattern n. raw: { hdr (18 bytes), ev (8 bytes an event) }. */
export function patternMessages(m, dev, n, raw) {
  const at = patternAddr(m, n), count = raw.ev.length / EVENT;
  if (!Number.isInteger(count) || count > maxEvents(m)) throw new Error(`A pattern of the ${m.name} holds ${maxEvents(m)} notes.`);
  const hdr = Uint8Array.from(raw.hdr);
  hdr[8] = 0xff; hdr[12] = count & 255; hdr[13] = count >> 8; // the unit links its memory itself
  const out = [message(m, dev, 0x12, [...addr4(at), raw.ev.length & 127, raw.ev.length >> 7, ...nib(hdr)])];
  const d = nib(raw.ev);
  for (let i = 0; i < d.length; i += 256) out.push(message(m, dev, 0x12, [...addr4(at + 256 + i), ...d.subarray(i, i + 256)]));
  return out;
}
/** Collects pattern messages (data.js parse results): add(x) -> the number of a pattern that is whole now, or -1. */
export function patternReader(m) {
  const got = new Map(), span = patternSpan(m);
  const whole = (p) => p.have >= p.nibbles.length;
  return {
    add(x) {
      if (x?.region !== 10) return -1;
      const n = Math.floor(x.off / span), o = x.off - n * span;
      if (n >= m.patterns) return -1;
      if (o === 0 && x.data.length >= 2 + 2 * HEADER) {
        const size = x.data[0] | (x.data[1] << 7), p = { hdr: unnib(x.data.slice(2, 2 + 2 * HEADER)), nibbles: new Uint8Array(2 * size), have: 0 };
        got.set(n, p);
        return whole(p) ? n : -1;
      }
      const p = got.get(n);
      if (!p || o < 256 || whole(p)) return -1;
      const part = x.data.slice(0, Math.max(0, p.nibbles.length - (o - 256)));
      p.nibbles.set(part, o - 256); p.have += part.length;
      return whole(p) ? n : -1;
    },
    has: (n) => got.has(n) && whole(got.get(n)),
    count: () => [...got.values()].filter(whole).length,
    raw(n) { const p = got.get(n); return p && whole(p) ? { hdr: p.hdr, ev: unnib(p.nibbles) } : null; },
    all() { const out = new Map(); for (const [n, p] of got) if (whole(p)) out.set(n, { hdr: p.hdr, ev: unnib(p.nibbles) }); return out; },
  };
}
/** Free blocks of the pattern memory that holds pattern n, when the copy holds all its patterns (else null). */
export function freeBlocks(m, copy, n) {
  const from = m.wide ? 100 * Math.floor(n / 100) : 0;
  let used = 0;
  for (let i = from; i < from + 100; i++) { const p = copy.get(i); if (!p) return null; if (i !== n) used += blocksOf(p.ev.length); }
  return BLOCKS - used;
}

// ------------------------------------------------------------------ a pattern's settings (its header)
export const HDR = { name: 0, beats: 9, denom: 10, bars: 11, swing: 14, flam: 15, feel: 17 };
export const headerOf = (h) => ({
  name: text(h, 0, 8), beats: lim(h[9], 1, 64), denom: lim(h[10], 1, 7), bars: lim(h[11], 1, 99), events: h[12] | (h[13] << 8),
  point: lim(h[14] >> 5, 1, 7), delay: h[14] & 31, ratio: lim(h[15] >> 5, 0, 5), intvl: h[15] & 31, feel: h[17] < 8 ? h[17] : -1,
});
/** Bar length in 1/24 quarter notes. */
export const barOf = (h) => lim(h[9], 1, 64) * 96 / DENOMS[lim(h[10], 1, 7) - 1];
/** The header with every value inside what the unit's pages allow. */
export function cleanHeader(h) {
  const o = Uint8Array.from(h.length === HEADER ? h : emptyRaw().hdr), x = headerOf(o);
  o.set(chars(tidyName(x.name)));
  o[10] = x.denom; o[9] = lim(x.beats, 1, 2 * DENOMS[x.denom - 1]); o[11] = x.bars;
  o[14] = (x.point << 5) | lim(x.delay, 0, maxDelay(x.point)); o[15] = (x.ratio << 5) | x.intvl;
  o[16] = 0xff; o[17] = x.feel < 0 ? 0xff : x.feel;
  return o;
}
/** Events that lie inside the pattern, in order of time (the units keep them so). */
export function tidyEvents(m, hdr, ev) {
  const end = barOf(hdr) * lim(hdr[11], 1, 99), list = [];
  for (let i = 0; i + EVENT <= ev.length; i += EVENT) {
    const e = ev.subarray(i, i + EVENT), pos = e[2] | (e[3] << 8);
    if (pos < end && e[0] < m.insts && e[1] > 0) list.push([pos * 4 + (e[4] >> 6), i, e]);
  }
  list.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const out = new Uint8Array(list.length * EVENT);
  list.forEach(([, , e], k) => out.set(e, k * EVENT));
  return out;
}

// ------------------------------------------------------------------ a pattern on the Pattern page
/** The parts of a pattern: the instruments in groups of at most 128, a row a note. */
export function partsOf(m) {
  if (!m.wide) return [{ key: 'I', label: 'Instruments', kind: 'drum', kit: 'I', base: 0, count: m.insts, range: [0, m.insts - 1] }];
  const part = (key, label, base, count) => ({ key, label, kind: 'drum', kit: key, base, count, range: [0, count - 1] });
  return [part('D', 'Drums (K S T H)', 0, 119), part('P', 'Cymbals, percussion (Y P X B R)', 119, 81), part('C', 'Copy and card (C E)', 200, 52)];
}
const strip = ({ base, count, ...p }) => p;
export const NOTE_FIELDS = [
  { key: 'pitch', label: 'PITCH', min: -4800, max: 4800, default: 0, help: 'Cents, in steps of 10, added to the instrument\'s PITCH.' },
  { key: 'decay', label: 'DECAY', min: -63, max: 63, default: 0, help: 'Added to the instrument\'s DECAY.' },
  { key: 'nuance', label: 'NUANCE', min: -7, max: 7, default: 0, help: 'Added to the instrument\'s NUANCE.' },
  { key: 'pan', label: 'PAN', options: PANS.map((l, i) => [i, l]), default: 7, help: 'OFF: the instrument\'s own OUTPUT.' },
  { key: 'flam', label: 'FLAM', options: [[0, 'OFF'], [1, 'ON']], default: 0, help: 'A flam, as FLAM SET of the pattern makes it.' },
];
/** The pattern as the groove pages edit it. */
export function patternModel(m, raw = emptyRaw()) {
  const h = headerOf(raw.hdr), parts = partsOf(m), bar = barOf(raw.hdr) * 4, events = [];
  for (let i = 0; i + EVENT <= raw.ev.length; i += EVENT) {
    const e = raw.ev.subarray(i, i + EVENT), part = parts.find((p) => e[0] >= p.base && e[0] < p.base + p.count);
    if (!part || !e[1]) continue;
    const pitch = Math.min(480, ((e[4] >> 3) & 3) * 120 + (e[5] & 127));
    events.push({
      part: part.key, tick: Math.max(0, (e[2] | (e[3] << 8)) * 4 + (e[4] >> 6) - 2), note: e[0] - part.base, vel: e[1] & 127, gate: 6,
      pitch: (e[4] & 0x20 ? -pitch : pitch) * 10, decay: ((e[6] & 127) ^ 64) - 64, nuance: ((e[7] & 15) ^ 8) - 8, pan: e[4] & 7, flam: e[6] >> 7,
    });
  }
  return {
    name: h.name.trimEnd(), ppq: PPQ, timeSig: [h.beats, DENOMS[h.denom - 1]], length: bar * h.bars, tempo: 120, swing: 0.5, parts: parts.map(strip), events,
    r8: { hdr: Array.from(raw.hdr) },
  };
}
/** The model as the unit holds it, and what had to change: { raw, report }. */
export function patternOf(m, model) {
  const report = [], parts = partsOf(m), hdr = cleanHeader(Uint8Array.from(model.r8?.hdr ?? emptyRaw().hdr));
  if (!model.r8?.hdr && model.name) hdr.set(chars(tidyName(model.name)));
  let [beats, denom] = model.timeSig ?? [4, 4];
  if (!DENOMS.includes(denom)) { report.push(`A beat of 1/${denom} is not possible: the pattern is sent as 4/4.`); beats = 4; denom = 4; }
  if (beats > 2 * denom) { report.push(`A bar holds ${2 * denom}/${denom} at most.`); beats = 2 * denom; }
  hdr[9] = lim(Math.round(beats), 1, 64); hdr[10] = DENOMS.indexOf(denom) + 1;
  const bar = barOf(hdr) * 4, bars = lim(Math.round((model.length ?? bar) / bar) || 1, 1, 99), end = bar * bars;
  if (Math.abs((model.length ?? end) - end) > 0.5) report.push(`The length is ${bars} bar${bars > 1 ? 's' : ''} of ${hdr[9]}/${denom}.`);
  hdr[11] = bars;
  let out = [], outside = 0, late = 0;
  for (const e of model.events ?? []) {
    if (e.note === undefined || e.ctl !== undefined) continue;
    const part = parts.find((p) => p.key === e.part), tick0 = Math.round(e.tick);
    if (!part || e.note < 0 || e.note >= part.count || tick0 < 0 || tick0 >= end) { outside++; continue; }
    // the last two ticks of a pattern belong to a position past its end: one tick earlier is the nearest place
    const tick = Math.min(tick0, end - 3); if (tick !== tick0) late++;
    const pos = (tick + 2) >> 2, pitch = lim(Math.round((e.pitch ?? 0) / 10), -480, 480), a = Math.abs(pitch), hi = Math.min(3, Math.floor(a / 120));
    out.push([tick, out.length, [part.base + e.note, lim(Math.round(e.vel ?? 100), 1, 127), pos & 255, pos >> 8,
      (((tick + 2) & 3) << 6) | (pitch < 0 ? 0x20 : 0) | (hi << 3) | lim(e.pan ?? 7, 0, 7), a - 120 * hi,
      (lim(Math.round(e.decay ?? 0), -63, 63) & 127) | (e.flam ? 0x80 : 0), lim(Math.round(e.nuance ?? 0), -7, 7) & 15]]);
  }
  if (outside) report.push(`${outside} note${outside > 1 ? 's' : ''} outside the pattern left out.`);
  if (late) report.push(`${late} note${late > 1 ? 's' : ''} at the very end moved 1 or 2 ticks earlier.`);
  out.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
  if (out.length > maxEvents(m)) { report.push(`${out.length - maxEvents(m)} notes at the end left out: a pattern holds ${maxEvents(m)}.`); out = out.slice(0, maxEvents(m)); }
  hdr[12] = out.length & 255; hdr[13] = out.length >> 8;
  return { raw: { hdr, ev: Uint8Array.from(out.flatMap((x) => x[2])) }, report };
}
/** "A05" / "05": a pattern's number as the unit shows it. */
export const patternCode = (m, n) => (m.wide ? `${n < 100 ? 'A' : 'B'}${String(n % 100).padStart(2, '0')}` : String(n).padStart(2, '0'));
/**
 * The rows of a part's grid: every instrument of the part, with the pad that plays it (pads: [[bank, pad, instrument]]).
 * sound: the kind of drum in plain words, for MIDI files with General MIDI notes.
 */
export function kitOf(m, part, pads, copies = null) {
  const seen = new Map();
  for (const [b, p, n] of pads) if (n >= part.base && n < part.base + part.count) seen.set(n, [...(seen.get(n) ?? []), `${'ABCDE'[b]}-${String(p + 1).padStart(2, '0')}`]);
  const map = upTo(part.count).map((i) => {
    const n = part.base + i, name = instName(m, n, copies), where = seen.get(n) ?? [];
    return { note: i, sound: kindWord(name) || name, pad: where[0] ?? '', label: `${instCode(m, n)} ${name}${where.length ? ` (${where[0]})` : ''}`.trim(), where };
  });
  return { key: part.key, label: `${part.count} instruments`, map, note: 'A row is an instrument, with the first pad that plays it. The note name before it is only the place of the row: patterns hold instruments, not notes.' };
}

// ------------------------------------------------------------------ songs on the wire
export const songRequest = (m, dev) => request(m, dev, SONG_ADDR, SONG_ADDR);
/** Collects the song block's messages: add(x) -> true when it is whole; bytes() -> its bytes. */
export function songReader() {
  let buf = null, have = 0;
  return {
    add(x) {
      if (x?.region !== 9) return false;
      if (x.off === 0 && x.data.length >= 2) { buf = new Uint8Array(2 + (x.data[0] | (x.data[1] << 7))); have = 0; }
      if (!buf) return false;
      const part = x.data.slice(0, Math.max(0, buf.length - x.off));
      buf.set(part, x.off); have += part.length;
      return have >= buf.length;
    },
    whole: () => !!buf && have >= buf.length,
    bytes: () => (buf ? unnib(buf.subarray(2)) : null),
  };
}
/** The block's bytes -> ten songs: { name, tempoOn, tempo, level, chain (-1: OFF), parts (bytes) }. */
export function parseSongs(bytes) {
  if (!bytes || bytes.length < SONGS * RECORD) return null;
  const pool = bytes.subarray(SONGS * RECORD);
  return upTo(SONGS).map((i) => {
    const r = bytes.subarray(RECORD * i, RECORD * (i + 1)), start = r[0] | (r[1] << 8), end = r[2] | (r[3] << 8);
    return { name: text(r, 9, 8), tempoOn: r[6] >> 7, level: lim(r[6] & 127, 0, 32), tempo: lim(r[7], 20, 250), chain: r[8] < SONGS ? r[8] : -1, parts: Uint8Array.from(pool.subarray(Math.min(start, pool.length), Math.min(Math.max(start, end), pool.length))) };
  });
}
/** Ten songs -> the block's bytes. Throws when the parts do not fit. */
export function buildSongs(m, songs) {
  const used = songs.reduce((a, s) => a + s.parts.length, 0);
  if (used > POOL) throw new Error(`The songs need ${used} bytes. The ${m.name} holds ${POOL}.`);
  const out = new Uint8Array(SONGS * RECORD + used);
  let at = 0;
  songs.forEach((s, i) => {
    const n = tokensOf(m, s.parts).length, end = at + s.parts.length;
    if (n > MAX_PARTS) throw new Error(`SONG ${i} has ${n} parts. A song holds ${MAX_PARTS}.`);
    out.set([at & 255, at >> 8, end & 255, end >> 8, n & 255, n >> 8, (s.tempoOn ? 0x80 : 0) | lim(s.level, 0, 32), lim(s.tempo, 20, 250), s.chain >= 0 && s.chain < SONGS ? s.chain : 0xff, ...chars(tidyName(s.name))], RECORD * i);
    out.set(s.parts, SONGS * RECORD + at);
    at = end;
  });
  return out;
}
/** The messages that write the whole song block. */
export function songMessages(m, dev, bytes) {
  const d = nib(bytes), all = Uint8Array.from([d.length & 127, d.length >> 7, ...d]), out = [];
  for (let i = 0; i < all.length; i += 256) out.push(message(m, dev, 0x12, [...addr4(SONG_ADDR + i), ...all.subarray(i, i + 256)]));
  return out;
}

// ------------------------------------------------------------------ a song's parts
// R-8: a pattern is 80h + its number, every part starts with a byte of 80h or more. MkII: a pattern of bank A is its
// number (0-99), a pattern of bank B is 80h + its number.
const partPattern = (m, c) => (m.wide ? (c < 100 ? c : c >= 0x80 && c < 0x80 + 100 ? 100 + c - 0x80 : -1) : c >= 0x80 && c - 0x80 < m.patterns ? c - 0x80 : -1);
// F0: repeat from here; F1 n: repeat n times; F2 sign value: TEMPO; F3 value (40h: minus): LEVEL; F4 + 8 characters: a label.
const EXTRA = { 0xf0: 0, 0xf1: 1, 0xf2: 2, 0xf3: 1, 0xf4: 8 };
/** Parts bytes -> [{ t: 'ptn' | 'from' | 'rep' | 'tempo' | 'level' | 'label', v }]; stops at a byte no part starts with. */
export function tokensOf(m, b) {
  const out = [];
  for (let i = 0; i < b.length;) {
    const c = b[i];
    if (c >= 0xf0) {
      const n = EXTRA[c];
      if (n === undefined || i + n >= b.length) break;
      const a = b.subarray(i + 1, i + 1 + n);
      if (c === 0xf0) out.push({ t: 'from' });
      else if (c === 0xf1) out.push({ t: 'rep', v: lim(a[0], 1, 99) });
      else if (c === 0xf2) out.push({ t: 'tempo', v: (a[0] & 1 ? -1 : 1) * lim(a[1], 0, 99) });
      else if (c === 0xf3) out.push({ t: 'level', v: (a[0] & 0x40 ? -1 : 1) * lim(a[0] & 0x3f, 0, 32) });
      else out.push({ t: 'label', v: text(a, 0, 8) });
      i += 1 + n;
    } else if (partPattern(m, c) >= 0) { out.push({ t: 'ptn', v: partPattern(m, c) }); i++; } else break;
  }
  return out;
}
/** Tokens -> parts bytes. */
export function bytesOf(m, tokens) {
  const out = [];
  for (const k of tokens) {
    if (k.t === 'ptn') out.push(m.wide && k.v < 100 ? k.v : m.wide ? 0x80 + k.v - 100 : 0x80 + k.v);
    else if (k.t === 'from') out.push(0xf0);
    else if (k.t === 'rep') out.push(0xf1, lim(k.v, 1, 99));
    else if (k.t === 'tempo') out.push(0xf2, k.v < 0 ? 1 : 0, lim(Math.abs(k.v), 0, 99));
    else if (k.t === 'level') out.push(0xf3, (k.v < 0 ? 0x40 : 0) | lim(Math.abs(k.v), 0, 32));
    else if (k.t === 'label') out.push(0xf4, ...chars(tidyName(k.v)));
  }
  return Uint8Array.from(out);
}
/**
 * Tokens -> the Song page's steps: a row a pattern, with how often it repeats, the TEMPO and LEVEL change before it
 * and its label. A repeat of one pattern is one row; a repeat of several parts is written out.
 */
export function stepsOf(tokens) {
  const flat = [];
  const walk = (from, depth) => { // -> the index after the matching 'rep' (or the end)
    let i = from;
    const mine = [];
    for (; i < tokens.length; i++) {
      const k = tokens[i];
      if (k.t === 'from' && depth < 8) { const inner = walk(i + 1, depth + 1); mine.push(...inner.list); i = inner.end; } else if (k.t === 'rep' && depth) {
        const one = mine.length === 1 && mine[0].t === 'ptn' && !mine[0].n;
        const list = one ? [{ ...mine[0], n: k.v }] : upTo(k.v).flatMap(() => mine);
        if (list.length > MAX_PARTS) throw new Error(`The song repeats more than ${MAX_PARTS} parts. The page cannot show it.`);
        return { list, end: i };
      } else if (k.t !== 'from' && k.t !== 'rep') mine.push(k);
    }
    return { list: mine, end: i };
  };
  flat.push(...walk(0, 0).list);
  const steps = [];
  let tempo = 0, level = 0, label = '';
  for (const k of flat) {
    if (k.t === 'tempo') tempo += k.v; else if (k.t === 'level') level += k.v; else if (k.t === 'label') label = k.v.trimEnd();
    else { steps.push({ pattern: k.v, repeats: k.n ?? 1, tempo: lim(tempo, -99, 99), level: lim(level, -32, 32), ...(label ? { label } : {}) }); tempo = 0; level = 0; label = ''; }
  }
  return steps;
}
/** The Song page's steps -> tokens. */
export function tokensFrom(steps) {
  const out = [];
  for (const s of steps) {
    if (s.label) out.push({ t: 'label', v: s.label });
    if (s.tempo) out.push({ t: 'tempo', v: lim(Math.round(s.tempo), -99, 99) });
    if (s.level) out.push({ t: 'level', v: lim(Math.round(s.level), -32, 32) });
    const n = lim(Math.round(s.repeats ?? 1), 1, 99);
    if (n > 1) out.push({ t: 'from' }, { t: 'ptn', v: s.pattern ?? 0 }, { t: 'rep', v: n }); else out.push({ t: 'ptn', v: s.pattern ?? 0 });
  }
  return out;
}
const stepKey = (steps) => JSON.stringify(steps.map((s) => [s.pattern ?? 0, s.repeats ?? 1, s.tempo ?? 0, s.level ?? 0, s.label ?? '']));
/** A song of the block as the Song page edits it. */
export function songModel(m, s) {
  const steps = stepsOf(tokensOf(m, s.parts));
  return { name: s.name.trimEnd(), loop: s.chain, steps, r8: { parts: Array.from(s.parts), key: stepKey(steps) } };
}
/** The Song page's song -> its parts bytes: as they were read while the steps are unchanged (repeats of several parts stay). */
export function songParts(m, song) {
  if (song.r8?.parts && song.r8.key === stepKey(song.steps ?? [])) return Uint8Array.from(song.r8.parts);
  return bytesOf(m, tokensFrom(song.steps ?? []));
}
export const SONG_COLUMNS = [
  { key: 'tempo', label: 'TEMPO', min: -99, max: 99, initial: 0 },
  { key: 'level', label: 'LEVEL', min: -32, max: 32, initial: 0 },
];
export { STEPS };
