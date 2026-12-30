// The sequences and songs of the Oberheim DMX (OS 4.01) and DX (OS 2.02 and 3.01) and the messages that carry them, from
// their own programs (Z80) and checked against them in an emulator (tools/oberheim/dmx.mjs, tests/oberheim-dmx-emu.test.js);
// docs/devices/oberheim-dmx.md. No DOM; the editor's copy is at the end.
//
// `F0 10 03 <command> <data as nibbles, low first> F7`. A record travels as: its number, its length (a word), its bytes, their
// 8-bit sum. Command 01 stores one sequence, 02 one song. 00 EMPTIES the whole memory; after it come 04 (a song) and 03 (a
// sequence), and 05 ends it. A length of 0 is an empty place. There is no request: the panel sends.
export const TICKS = 48, WHOLE = 192;
export const CMD = { begin: 0, seq: 1, song: 2, allSeq: 3, allSong: 4, end: 5 };
/** seqs, songs: how many; first: the memory a unit has for them in bytes; seqMax: the longest sequence it receives. */
export const MODELS = {
  dmx: { id: 'oberheim-dmx', name: 'DMX', seqs: 200, songs: 100, memory: 22879, small: 14687, seqMax: 0x5fff, gap: 3000 },
  dx: { id: 'oberheim-dx', name: 'DX', seqs: 100, songs: 50, memory: 7158, small: 0, seqMax: 0x2000, gap: 400 },
};
export const HEAD = [0xf0, 0x10, 0x03], END = 0xf7, MAX_PARTS = 253; // the DX loses a song of 254
export const SEQ_HEAD = 5, EVENT = 3;
export const UNITS = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64, 96]; // ticks of a beat the unit allows: 1/192 ... 1/2
// The tempo is kept as a period, 6000 / BPM: the reason why the unit cannot play every BPM.
export const PERIOD = [24, 240], TEMPO = [25, 250], SONG_TEMPO = 99;
export const bpmOf = (period) => Math.round(6000 / period);
export const periodOf = (bpm) => clamp(6000 / clamp(bpm, ...TEMPO), ...PERIOD);
/** A sequence's tempo inside a song that changes it by `by` (as decodeSong gives it). */
export const inSong = (period, by) => 6000 / clamp(period - by, ...PERIOD);
const u8 = (x) => Uint8Array.from(x);
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
export const same = (a, b) => (a?.length ?? 0) === (b?.length ?? 0) && (!a || a.every((v, i) => v === b[i]));
const sum = (d) => d.reduce((a, b) => a + b, 0) & 255;
const bad = (what) => { throw new Error(`Damaged: ${what}.`); };

// ------------------------------------------------------------------ sequences
// Events (a word), tempo (a period), ticks a beat, beats a bar; an event is the drums it plays (two bytes: a bit pair for each of
// eight voices) and the ticks since the one before it. The first event with d ticks plays at tick d - 1, and all d together
// are the length. An event without drums is a rest, or fills up to the end.
/** One voice's bits: 1 the top button, 2 the middle one, 3 the bottom one (its two bits). */
export const hitOf = (e, d, voice) => { const b = voice < 4 ? e : d, k = voice & 3; return (b >> k & 1) | (b >> (k + 4) & 1) << 1; };
const putHit = (w, voice, level) => { const k = voice & 3, at = voice < 4 ? 0 : 1; w[at] = (w[at] & ~(0x11 << k)) | (level & 1) << k | (level >> 1) << (k + 4); };
const START = () => ({ length: 2 * WHOLE, period: 75, unit: 48, beats: 4, hits: [] }); // 80 BPM, as on the unit
export const initSeq = () => encodeSeq(START());
/**
 * -> { length, period, unit (ticks a beat), beats (a bar), hits: [{ tick, voice, level }] }. Throws on what the unit's own check
 * of its memory refuses: it then says DATA MAY BE BAD and offers to empty itself.
 */
export function decodeSeq(d) {
  if (!d) return START();
  const n = d[0] | d[1] << 8, s = { length: 0, period: d[2], unit: d[3], beats: d[4], hits: [] };
  if (d.length !== SEQ_HEAD + EVENT * n) bad('a sequence\'s length does not fit its events');
  if (!n || s.period < PERIOD[0] || s.period > PERIOD[1] || !UNITS.includes(s.unit) || !s.beats || s.beats > 99) bad('a sequence has settings the unit does not know');
  let t = -1;
  for (let i = SEQ_HEAD; i < d.length; i += EVENT) {
    if (!d[i + 2] || d[i + 2] > WHOLE) bad('a sequence has a step of a wrong length');
    t += d[i + 2]; s.length += d[i + 2];
    for (let v = 0; v < 8; v++) { const level = hitOf(d[i], d[i + 1], v); if (level) s.hits.push({ tick: t, voice: v, level }); }
  }
  return s;
}
/** One hit a voice and tick: of two, the last one in the list. */
export function encodeSeq(s) {
  const length = Math.max(1, Math.round(s.length)), words = new Map();
  for (const h of s.hits) {
    const t = Math.round(h.tick);
    if (t < 0 || t >= length || !(h.level & 3)) continue;
    if (!words.has(t)) words.set(t, [0, 0]);
    putHit(words.get(t), h.voice, h.level);
  }
  const out = [];
  let last = -1;
  const until = (t, w) => { let gap = t - last; for (; gap > WHOLE; gap -= WHOLE) out.push(0, 0, WHOLE); out.push(...w, gap); last = t; };
  for (const t of [...words.keys()].sort((a, b) => a - b)) until(t, words.get(t));
  if (last < length - 1) until(length - 1, [0, 0]);
  const n = out.length / EVENT;
  return u8([n & 255, n >> 8, clamp(s.period ?? 75, ...PERIOD), UNITS.includes(s.unit) ? s.unit : 48, clamp(s.beats ?? 4, 1, 99), ...out]);
}
export const barTicks = (s) => s.beats * s.unit;
export const hasHits = (d) => !!d && d.some((v, i) => i >= SEQ_HEAD && (i - SEQ_HEAD) % EVENT < 2 && v);

// ------------------------------------------------------------------ songs
// how many parts, what is added to the period of each sequence (signed), then a sequence number each. The unit shows the change with
// the other sign after the BPM ("BPM=60+6": faster), and so does `tempo` here.
export function decodeSong(d) {
  if (!d) return { tempo: 0, steps: [] };
  if (d.length !== 2 + d[0]) bad('a song\'s length does not fit its parts');
  const by = d[1] << 24 >> 24;
  if (Math.abs(by) > SONG_TEMPO) bad('a song has a change of tempo the unit does not know');
  return { tempo: -by || 0, steps: [...d.slice(2)] };
}
export const encodeSong = (s) => (s.steps.length ? u8([Math.min(MAX_PARTS, s.steps.length), clamp(-s.tempo, -SONG_TEMPO, SONG_TEMPO) & 255, ...s.steps.slice(0, MAX_PARTS)]) : null);

// ------------------------------------------------------------------ the messages
const nibbles = (d) => [...d].flatMap((v) => [v & 15, v >> 4]);
export const recordMessage = (command, n, d) => u8([...HEAD, command, ...nibbles([n, (d?.length ?? 0) & 255, (d?.length ?? 0) >> 8, ...(d ?? []), sum(d ?? [])]), END]);
export const seqMessage = (n, d) => recordMessage(CMD.seq, n, d);
export const songMessage = (n, d) => recordMessage(CMD.song, n, d);
export const BEGIN = u8([...HEAD, CMD.begin, END]), FINISH = u8([...HEAD, CMD.end, END]);
export const isOwn = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x10 && raw[2] === 3 && raw[3] <= 5 && raw.at(-1) === END;
/** -> { command, what: 'seqs' | 'songs', n, data (null: empty) } | { command } | { error } | null (not one of these) */
export function parse(raw) {
  if (!isOwn(raw)) return null;
  const command = raw[3], body = raw.slice(4, -1), what = command === CMD.seq || command === CMD.allSeq ? 'seqs' : 'songs';
  if (command === CMD.begin || command === CMD.end) return body.length ? { error: 'too long' } : { command };
  if (body.length < 8 || body.length % 2 || body.some((v) => v > 15)) return { error: 'cut off' };
  const all = u8(Array.from({ length: body.length / 2 }, (_, i) => body[2 * i] | body[2 * i + 1] << 4)), data = all.slice(3, -1);
  if ((all[1] | all[2] << 8) !== data.length) return { error: 'cut off' };
  if (sum(data) !== all.at(-1)) return { error: 'a wrong checksum' };
  try { if (data.length) (what === 'seqs' ? decodeSeq : decodeSong)(data); } catch { return { error: 'not what the unit takes' }; }
  return { command, what, n: all[0], data: data.length ? data : null };
}

/** A song may only name sequences the unit has places for, or the unit finds its memory bad. */
export const fits = (m, x) => x.what !== 'songs' || !x.data || x.data.slice(2).every((n) => n < m.seqs);

// ------------------------------------------------------------------ the whole memory
export const WHAT = ['seqs', 'songs'];
export const emptyMemory = (m) => ({ seqs: Array(m.seqs).fill(null), songs: Array(m.songs).fill(null) });
/** A dump from 00 to 05, in the unit's order: all songs, all sequences. */
export const buildAll = (m, mem) => [BEGIN, ...mem.songs.map((d, n) => recordMessage(CMD.allSong, n, d)), ...mem.seqs.map((d, n) => recordMessage(CMD.allSeq, n, d)), FINISH];
/** The memory of a complete dump; throws when a part of it is missing or damaged. */
export function parseAll(m, msgs) {
  const mem = emptyMemory(m), seen = new Set();
  let open = false, done = false;
  for (const raw of msgs) {
    const x = parse(raw);
    if (!x) continue;
    if (x.error) bad(x.error);
    if (x.command === CMD.begin) { open = true; done = false; seen.clear(); WHAT.forEach((w) => mem[w].fill(null)); } else if (x.command === CMD.end) { if (open) { done = true; open = false; } } else if (open && x.command >= CMD.allSeq) {
      if (!fits(m, x)) bad(`a song has a sequence the ${m.name} does not have`);
      if (x.n >= m[x.what]) bad(`${x.what === 'seqs' ? 'sequence' : 'song'} ${x.n} does not exist on the ${m.name}`);
      mem[x.what][x.n] = x.data; seen.add(`${x.what}${x.n}`);
    }
  }
  if (!done) bad('it does not come to its end');
  if (seen.size !== m.seqs + m.songs) bad('parts of it are missing');
  return mem;
}
export const usedBytes = (mem) => WHAT.reduce((n, w) => n + mem[w].reduce((k, d) => k + (d?.length ?? 0), 0), 0);
/** The memory as one block, for the editor's object and the libraries: its messages one after the other. */
export const packAll = (m, mem) => u8(buildAll(m, mem).flatMap((x) => [...x]));
export const split = (bytes) => { const out = []; let at = -1; bytes.forEach((b, i) => { if (b === 0xf0) at = i; else if (b === END && at >= 0) { out.push(bytes.slice(at, i + 1)); at = -1; } }); return out; };
export const unpackAll = (m, bytes) => parseAll(m, split(bytes));

// ------------------------------------------------------------------ the editor's copy, a state per open device
const states = new WeakMap();
export function stateOf(x) {
  const key = x?.loadedKeys ?? x?.loaded ?? x;
  if (!states.has(key)) states.set(key, { copy: null, at: 0, seqs: new Map(), songs: new Map(), place: { seqs: 0, songs: 0 }, waiting: null });
  return states.get(key);
}
export const itemAt = (st, what, i) => (st[what].has(i) ? st[what].get(i) : st.copy?.[what][i] ?? null);
/** Keep an edit; one that is as the copy holds it is no edit. */
export function keep(st, what, i, d) {
  if (st.copy && same(d, st.copy[what][i])) st[what].delete(i); else if (!st.copy && !d) st[what].delete(i); else st[what].set(i, d ? u8(d) : null);
}
export const settle = (st) => WHAT.forEach((w) => { for (const [i, d] of st[w]) if (same(st.copy[w][i], d)) st[w].delete(i); });
export function merged(m, st) {
  const mem = st.copy ? { seqs: [...st.copy.seqs], songs: [...st.copy.songs] } : emptyMemory(m);
  for (const w of WHAT) for (const [i, d] of st[w]) mem[w][i] = d;
  return mem;
}
export const nameOf = (what, i) => (what === 'seqs' ? `SEQ ${String(i).padStart(2, '0')}` : `SONG ${String(i).padStart(2, '0')}`);
export const differences = (a, b) => WHAT.flatMap((w) => a[w].flatMap((d, i) => (same(d, b[w][i]) ? [] : [nameOf(w, i)])));
