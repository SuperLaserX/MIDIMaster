// Yamaha DSR-1000: its SysEx messages and what they hold, from its program (HD63B01Y, run in tools/yamaha/dsr1000_emu.mjs) and
// checked against it (tests/yamaha-dsr1000-emu.test.js); docs/devices/yamaha-dsr1000.md. No DOM.
//
//   data   F0 43 73 0E 06 { tt  c3 c2 c1 c0  nn  <bytes as two nibbles, high first>  sum } ... F7
//          tt 50h a user voice (nn 00-27h: 81 bytes and the complement of their sum), 62h a user pattern (nn 10h-1Fh: 237 bytes),
//          63h the sequence memory (nn 7Fh: 7857 bytes); c: the count of what follows; number, nibbles and sum make 0 (mod 128)
//   panel  F0 43 0n 7C 00 1C "SK  DS1000" 00 00 <8 bytes as nibbles> sum F7
//
// A block that is not whole or has a wrong sum is dangerous: a pattern block clears the sequence memory's head, a sequence block puts
// all 16 factory patterns back. So nothing here builds or passes on such a block (check()).

export const VOICE = 81, VOICES = 40, PATTERN = 237, PATTERNS = 16, SEQUENCE = 7857, PANEL = 8;
export const KINDS = {
  voice: { type: 0x50, first: 0, count: VOICES, size: VOICE, declared: 0xa5 },
  pattern: { type: 0x62, first: 0x10, count: PATTERNS, size: PATTERN, declared: 0x1db },
  sequence: { type: 0x63, first: 0x7f, count: 1, size: SEQUENCE, declared: 0x3d61 },
};
const HEAD = [0xf0, 0x43, 0x73, 0x0e, 0x06], NAME = [...'SK  DS1000'].map((c) => c.charCodeAt(0));
const kindOfType = (t) => Object.keys(KINDS).find((k) => KINDS[k].type === t);
const nibbles = (d) => { const o = []; for (const b of d) o.push(b >> 4, b & 15); return o; };
const sumTo0 = (list) => (128 - (list.reduce((a, b) => a + b, 0) & 127)) & 127;
export const seq = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i));
export const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
export const two = (i) => String(i).padStart(2, '0');

/** One block (a voice, a pattern or the sequence memory) as a message of its own. */
export function message(kind, i, d) {
  const K = KINDS[kind];
  if (!(i >= 0 && i < K.count) || d.length !== K.size) throw new Error(`DSR-1000: no ${kind} ${i} of ${d.length} bytes`);
  const bytes = kind === 'voice' ? [...d, ~d.reduce((a, b) => a + b, 0) & 255] : d, body = [K.first + i, ...nibbles(bytes)];
  return Uint8Array.from([...HEAD, K.type, ...[12, 8, 4, 0].map((s) => (K.declared >> s) & 15), ...body, sumTo0(body), 0xf7]);
}
export const isData = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x43 && raw[2] === 0x73 && (raw[3] === 0x0e || raw[3] === 0x0d) && raw[4] === 0x06;
/**
 * The blocks of a data message: { blocks: [{ kind, i, data }], ok }. ok: every block is whole, for a place there is, with a right sum,
 * and there is nothing else in the message. null: not such a message.
 */
export function parse(raw) {
  if (!isData(raw)) return null;
  const blocks = [], end = raw.length - 1;
  let p = 5, ok = raw[end] === 0xf7;
  while (ok && p < end) {
    const kind = kindOfType(raw[p]), K = KINDS[kind], n = K && 2 * (K.size + (kind === 'voice' ? 1 : 0));
    if (!K || p + 7 + n > end) { ok = false; break; }
    const i = raw[p + 5] - K.first, body = raw.subarray ? raw.subarray(p + 5, p + 6 + n) : raw.slice(p + 5, p + 6 + n);
    if (i < 0 || i >= K.count || sumTo0([...body]) !== raw[p + 6 + n]) { ok = false; break; }
    const data = new Uint8Array(K.size);
    for (let k = 0; k < K.size; k++) { const a = body[1 + 2 * k], b = body[2 + 2 * k]; if (a > 15 || b > 15) ok = false; data[k] = a << 4 | b; }
    blocks.push({ kind, i, data });
    p += 7 + n;
  }
  return { blocks, ok: ok && blocks.length > 0 };
}
/** The panel message: which channel it carries, and its 8 bytes; null: another message, or a damaged one. */
export function parsePanel(raw) {
  if (raw?.length !== 36 || raw[0] !== 0xf0 || raw[1] !== 0x43 || raw[2] > 15 || raw[3] !== 0x7c || raw[35] !== 0xf7) return null;
  if (!NAME.every((c, k) => raw[6 + k] === c) || sumTo0([...raw.slice(6, 34)]) !== raw[34]) return null;
  return seq(PANEL, (k) => (raw[18 + 2 * k] & 15) << 4 | (raw[19 + 2 * k] & 15)).reduce((d, v, k) => { d[k] = v; return d; }, new Uint8Array(PANEL));
}
/** The panel settings as the unit takes them: it compares the channel nibble with 0. */
export function panelMessage(d) {
  const body = [...NAME, 0, 0, ...nibbles(tidyPanel(d))];
  return Uint8Array.from([0xf0, 0x43, 0x00, 0x7c, 0x00, 0x1c, ...body, sumTo0(body), 0xf7]);
}

// ------------------------------------------------------------------ the panel settings: 8 bytes
/** The tempos the TEMPO keys go through, in beats a minute: a byte holds how far from 120 (-34 to +27). */
export const TEMPOS = [40, 44, 48, 52, 56, 60, ...seq(33, (i) => 64 + 2 * i), 132, 136, 140, 144, 148, 152, 156, 160, 168, 176, 184, 192, 200, 208, 216, 224, 232, 240, 248, 256, 264, 272, 280];
export const TEMPO_LOW = -34;
export const s8 = (v) => (v > 127 ? v - 256 : v);
export const clamp = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));
export const tempoText = (v) => String(TEMPOS[clamp(s8(v) - TEMPO_LOW, 0, TEMPOS.length - 1)]);
export function tidyPanel(d) {
  const o = Uint8Array.from({ length: PANEL }, (_, i) => d[i] ?? 0);
  o[0] = Math.min(99, o[0]); o[1] = Math.min(99, o[1]); o[2] &= 31; o[3] = clamp(s8(o[3]), TEMPO_LOW, TEMPO_LOW + TEMPOS.length - 1) & 255;
  o[4] &= 0x80; o[5] &= 0x1e; o[6] = 0; o[7] = 0;
  return o;
}
export const initPanel = () => Uint8Array.from([40, 40, 0, 0, 0, 0, 0, 0]);

// ------------------------------------------------------------------ patterns: rhythm 137 bytes, chord 34, bass 66
export const RHYTHM_AT = 0, CHORD_AT = 0x89, BASS_AT = 0xab, STEPS = 64, SLOTS = 6;
/** The percussion sounds by number, as the strip over the keys names them, and the key (MIDI note) of each. */
export const SOUNDS = [
  ['Cymbal', 0x51], ['HH Open', 0x4f], ['HH Closed', 0x4d], ['SD', 0x4a], ['Tom 4', 0x53], ['Rim', 0x4c], ['BD', 0x48], ['Tom 1', 0x58], ['Tom 2', 0x56], ['Tom 3', 0x54],
  ['Hand Clap', 0x5d], ['Conga L', 0x4e], ['Conga H', 0x4b], ['Claves', 0x5c], ['Bongo', 0x52], ['Agogo H', 0x5a], ['Agogo L', 0x57], ['Cabasa', 0x50], ['E Tom 1', 0x5b], ['E Tom 2', 0x59],
];
export const METERS = [[0x00, '4/4'], [0x40, '12/8 (4 beats of triplets)'], [0x80, '3/4'], [0xc0, '9/8 (3 beats of triplets)']];
export const isTriplet = (d) => !!(d[0] & 0x40);
export const beatsOf = (d) => (d[0] & 0x80 ? 3 : 4);
export const barsOf = (d) => (d[0] & 0x10 ? 2 : 1);
/** The steps of a pattern that play: 8 a beat, 6 in triplets; a fourth beat only in 4/4 and 12/8, a second bar only with 2-BAR. */
export function stepsOf(d) {
  const t = isTriplet(d);
  return seq(STEPS).filter((s) => s < 32 * barsOf(d) && (s >> 3 & 3) < beatsOf(d) && !(t && ((s & 7) === 4 || (s & 7) === 5)));
}
/** What the rhythm has at a step for its 6 sounds: 0 none, 1 soft, 2 normal, 3 accent. */
export const hitAt = (d, step, slot) => (slot < 4 ? d[9 + 2 * step] >> (6 - 2 * slot) & 3 : d[10 + 2 * step] >> (6 - 2 * (slot - 4)) & 3);
export function setHit(d, step, slot, v) {
  const at = slot < 4 ? 9 + 2 * step : 10 + 2 * step, sh = 6 - 2 * (slot & 3);
  d[at] = d[at] & ~(3 << sh) | (v & 3) << sh;
}
export const chordAt = (d, step) => (step & 1 ? d[CHORD_AT + 2 + (step >> 1)] & 15 : d[CHORD_AT + 2 + (step >> 1)] >> 4);
export function setChord(d, step, v) { const a = CHORD_AT + 2 + (step >> 1); d[a] = step & 1 ? d[a] & 0xf0 | v & 15 : d[a] & 0x0f | (v & 15) << 4; }
export const bassAt = (d, step) => d[BASS_AT + 2 + step];
export function setBass(d, step, v) { d[BASS_AT + 2 + step] = v; }
/** A pattern as the unit can play it: sounds and voices that exist. */
export function tidyPattern(d) {
  const o = Uint8Array.from({ length: PATTERN }, (_, i) => d[i] ?? 0);
  o[0] &= 0xdf;
  for (let i = 1; i < 9; i++) if (o[i] >= SOUNDS.length || i > SLOTS) o[i] = 0xff;
  for (let s = 0; s < STEPS; s++) o[10 + 2 * s] &= 0xf0;
  o[CHORD_AT] &= 1; o[BASS_AT] = o[BASS_AT] & 1 | 0x80;
  o[CHORD_AT + 1] = Math.min(99, o[CHORD_AT + 1]); o[BASS_AT + 1] = Math.min(99, o[BASS_AT + 1]);
  return o;
}
/** An empty bar of 4/4: the chord part with Piano 1, the bass with Elec. Bass 1. */
export function initPattern() {
  const d = new Uint8Array(PATTERN);
  d.fill(0xff, 1, 9); d[CHORD_AT + 1] = 43; d[BASS_AT] = 0x80; d[BASS_AT + 1] = 75; d.fill(0x1f, BASS_AT + 2);
  return d;
}

// ------------------------------------------------------------------ the sequence memory
// 0-1 length of the rhythm track, 2-3 of the chord track, 4 what is recorded (10h rhythm, 01h chord); the tracks at 5 and 64Fh.
// An event: its time (0-7Fh), then what it is; [time, BEh]: the end. BFh alone closes a block. The events before the first BFh are the
// settings the track starts with: the unit takes them when the track is lit, reading on until it finds that BFh. After it time counts in
// blocks of 128 ticks, 24 ticks a beat, whatever the bars are. Here an event has `at`: ticks from the start, or START.
export const START = -1, BLOCK = 128, TICKS = 24, LAST_TICK = 999 * 96;
export const TRACK = { rhythm: { at: 5, room: 0x64a, most: 0x638, flag: 0x10 }, chord: { at: 0x64f, room: 0x1862, most: 0x1858, flag: 0x01 } };
export const EVENTS = { a0: 'tempo', a1: 'volume', a2: 'fill', a3: 'intro', a4: 'ending', a6: 'rit' };
const CODE = Object.fromEntries(Object.entries(EVENTS).map(([k, v]) => [v, parseInt(k, 16)]));
const HAS_VALUE = new Set(['tempo', 'volume', 'fill']);
const lengthOf = (d, track) => { const a = track === 'rhythm' ? 0 : 2; return d[a] << 8 | d[a + 1]; };
/** A chord's code: kind * 16 + root; the unit keeps kind 14 (root and fifth) and 15 (no chord) in other bytes. */
const toCode = (c) => { const k = c >> 4, r = c & 15; return k === 14 ? 0x70 + r : k === 15 ? 0x8f : c; };
const fromCode = (b) => (b < 0x70 ? b : b === 0x8f ? 0xff : 0xe0 | b & 15);
/** One track as { events: [{ at, kind, value, notes, bass, code }], end: ticks }, or null when its bytes are not whole. */
export function readTrack(d, track) {
  const T = TRACK[track], len = lengthOf(d, track), out = [];
  if (!len) return { events: [], end: null };
  if (len > T.room) return null;
  let p = T.at, block = -1, end = null;
  const stop = T.at + len;
  while (p < stop) {
    const t = d[p++];
    if (t === 0xbf) { block++; continue; }
    if (t > 0x7f || p >= stop) return null;
    const at = block < 0 ? START : block * BLOCK + t;
    const c = d[p++];
    if (c === 0xbe) { end = at; break; }
    const need = (n) => { if (p + n > stop) return null; const l = [...d.subarray(p, p + n)]; p += n; return l; };
    if (track === 'rhythm') {
      if (c < 32) out.push({ at, kind: 'rhythm', value: c });
      else {
        const kind = EVENTS[c.toString(16)];
        if (!kind) return null;
        const v = HAS_VALUE.has(kind) ? need(1) : [];
        if (!v) return null;
        out.push({ at, kind, ...(v.length ? { value: v[0] } : {}) });
      }
    } else if (c === 0xa0) {
      const v = need(1); if (!v) return null;
      out.push({ at, kind: 'volume', value: v[0] });
    } else {
      const first = need(1); if (!first) return null;
      const n = first[0] >> 5, rest = need(Math.max(0, n - 1));
      if (n > 4 || !rest || c > 0x8f) return null;
      out.push({ at, kind: 'chord', value: fromCode(c), code: c, notes: n ? [first[0] & 31, ...rest.map((x) => x & 31)].map((x) => x + 0x24) : [], bass: n > 1 ? rest[0] >> 5 : 7, raw: [first[0], ...rest] });
    }
  }
  return end !== null && end !== START && p === stop ? { events: out, end } : null; // (no BFh: the unit would read past its end)
}
/** The bytes of a track (its events in time order, the blocks and the end put in); throws when they do not fit. */
export function writeTrack(track, { events, end }) {
  if (!events.length && (end ?? null) === null) return new Uint8Array(0);
  const list = events.map((e, i) => ({ e, i })).sort((a, b) => a.e.at - b.e.at || a.i - b.i).map((x) => x.e), last = Math.max(0, list.at(-1)?.at ?? 0);
  const stop = Math.min(LAST_TICK, (end ?? null) === null ? last + 4 * TICKS : Math.max(end, last, 1)), out = [];
  let block = -1;
  const to = (at) => { while (at !== START && block < Math.floor(at / BLOCK)) { out.push(0xbf); block++; } return at === START ? 0 : at % BLOCK; };
  for (const e of list) {
    out.push(to(e.at));
    if (e.kind === 'rhythm') out.push(e.value & 31);
    else if (e.kind === 'chord') {
      const n = (e.notes ?? []).slice(0, 4).map((x) => clamp(x - 0x24, 0, 31));
      out.push(e.code !== undefined && fromCode(e.code) === e.value ? e.code : toCode(e.value));
      out.push(n.length ? n.length << 5 | n[0] : 0);
      if (n.length > 1) out.push(((e.bass ?? 7) & 7) << 5 | n[1]);
      out.push(...n.slice(2));
    } else if (track === 'chord') out.push(0xa0, e.value & 0x7f);
    else { out.push(CODE[e.kind]); if (HAS_VALUE.has(e.kind)) out.push(e.value & 255); }
  }
  out.push(to(stop), 0xbe);
  const most = TRACK[track].most;
  if (out.length > most) throw new Error(`The ${track} track is full: ${out.length} bytes of ${most}. Remove some events.`);
  return Uint8Array.from(out);
}
/** The whole memory from its two tracks. */
export function buildSequence({ rhythm, chord }) {
  const d = new Uint8Array(SEQUENCE), put = (track, a, t) => {
    const b = t ? writeTrack(track, t) : [];
    d[a] = b.length >> 8; d[a + 1] = b.length & 255; d.set(b, TRACK[track].at);
    if (b.length) d[4] |= TRACK[track].flag;
  };
  put('rhythm', 0, rhythm); put('chord', 2, chord);
  return d;
}
export const readSequence = (d) => { const rhythm = readTrack(d, 'rhythm'), chord = readTrack(d, 'chord'); return rhythm && chord ? { rhythm, chord } : null; };
/** The sequence memory the unit can play: both tracks whole, the flags as they are recorded, nothing after them. null: damaged. */
export function tidySequence(d) {
  const t = d?.length === SEQUENCE ? readSequence(d) : null;
  if (!t) return null;
  const o = new Uint8Array(SEQUENCE);
  o.set(d.subarray(0, 4));
  for (const k of ['rhythm', 'chord']) { const T = TRACK[k], n = lengthOf(d, k); o.set(d.subarray(T.at, T.at + n), T.at); if (n) o[4] |= T.flag; }
  return o;
}
export const initSequence = () => new Uint8Array(SEQUENCE);

// ------------------------------------------------------------------ what may be sent
/** Why a message must not go to the unit, or null: a data message has to be whole, and hold a sequence it can play. */
export function refuse(raw) {
  if (raw?.[0] === 0xff) return 'System reset is not sent to the DSR-1000.';
  if (raw?.[0] !== 0xf0 || raw[1] !== 0x43 || raw[2] !== 0x73) return null;
  const m = parse(raw);
  if (!m?.ok) return 'This DSR-1000 message is damaged or cut short. Sent, it could clear the sequencer or the user patterns, so it is not sent.';
  const s = m.blocks.find((b) => b.kind === 'sequence');
  return s && !tidySequence(s.data) ? 'The sequence in this message is damaged. It is not sent.' : null;
}
