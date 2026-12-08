// The Multi-Trak's sequencer memory (F0 01 09 7F: RAM 0x4E1A-0x67FF, 6630 bytes), as the 2.2 OS keeps it: four
// sequences in one block with a moving gap (docs/devices/sequential-multi-trak.md; read from its player 0x2382, its
// stepper 0x2946 and recordings made in the emulated OS: tools/sequential/check_multitrak_seq.mjs).
//
//   0x4E1A  the selected sequence (0-3)
//   0x4E1E  where the selected sequence starts (the player's base)
//   0x4E20  the start of each sequence (4 words), 0x4E28 the end of the block (0x6800)
//   0x4E2A  the gap: from here (the end of the selected sequence) to 0x4E2C (the next sequence); 0x4E2E its size
//           (the free bytes). Selecting a sequence (0x29B8) moves the others so the gap follows the selected one.
//   0x4E57  a speed setting per sequence (from 0x40C7 when the sequence stops; 0x40 at a cold start)
//   0x4E60  the sequences, one after another (the selected one and those before it below the gap, the rest above)
//   (the other bytes of 0x4E1A-0x4E5F: the player's state)
//
// A sequence: six voice pairs [program (bit 7: the voice is not used), volume 0-15], then a time and the events,
// each followed by the time to the next one:
//   [0xC0 | key, voice (bits 0-2) | velocity level (bits 3-6) | long (bit 7), duration, duration high byte if long]
//   key = MIDI note - 35 (0-63); velocity level 1-15 (MIDI velocity through the table at 0x3880; played as the table
//   at 0x3BF0); the duration in clock ticks.
//   A time is one byte, or two (low first) when the byte after it is below 0x80 (every event byte has bit 7 set).
//   0x8F ends a sequence (it loops), 0x90 an empty one, 0x80 is a mark (the player's loop point; not seen in a
//   recording here). Ticks are MIDI clocks, 24 a beat (the recorder counts the clock it runs on).

export const BASE = 0x4e1a;
export const END = 0x6800;
export const MEMORY_BYTES = END - BASE; // 6630
export const DATA = 0x4e60;
export const SEQUENCES = 4;
export const HEADER_BYTES = 12;
export const TICKS_A_BEAT = 24;
/** MIDI velocity -> the level the OS keeps (the table at 0x3880). */
export const LEVEL_OF = [1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5,
  6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 6, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 7, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 8, 9, 9, 9, 9, 9, 9, 9, 9,
  10, 10, 10, 10, 10, 10, 10, 10, 11, 11, 11, 11, 11, 11, 12, 12, 12, 12, 12, 12, 13, 13, 13, 13, 14, 14, 14, 14, 15, 15, 15, 15];
/** A level as the OS plays it (the table at 0x3BF0). */
export const VELOCITY_OF = [0, 3, 11, 19, 30, 46, 62, 75, 86, 95, 103, 109, 115, 119, 123, 127];
export const DEFAULT_SPEED = 0x40;

const off = (a) => a - BASE;
const word = (m, a) => m[off(a)] | (m[off(a) + 1] << 8);
const setWord = (m, a, v) => { m[off(a)] = v & 255; m[off(a) + 1] = (v >> 8) & 255; };

/** A MIDI note as a key 0-63 (note - 35), folded by octaves. */
export function keyOf(note) {
  let k = note - 35;
  while (k < 0) k += 12;
  while (k > 63) k -= 12;
  return k;
}

/** One sequence's bytes -> { tracks, events, length, notes, marks, ended, empty, ok }. */
export function decodeSequence(bytes) {
  const tracks = Array.from({ length: 6 }, (_, v) => {
    const p = bytes[2 * v] ?? 0x80;
    return { program: p & 0x80 ? 0xff : p, kept: p & 0x7f, volume: (bytes[2 * v + 1] ?? 0) & 15 };
  });
  const out = { tracks, events: [], notes: [], marks: [], length: 0, ended: false, empty: false, ok: true };
  let i = HEADER_BYTES, tick = 0;
  const time = () => { let t = bytes[i++] ?? 0; if (i < bytes.length && bytes[i] < 0x80) t |= bytes[i++] << 8; return t; };
  tick += time();
  while (i < bytes.length) {
    const b = bytes[i++];
    if (b === 0x8f) { out.ended = true; break; }
    if (b === 0x90) { out.empty = true; break; }
    if (b === 0x80) { out.marks.push(tick); tick += time(); continue; }
    if ((b & 0xc0) !== 0xc0) { out.ok = false; break; }
    const c = bytes[i++] ?? 0;
    let dur = bytes[i++] ?? 0;
    if (c & 0x80) dur |= (bytes[i++] ?? 0) << 8;
    const key = b & 0x3f, voice = c & 7, level = (c >> 3) & 15;
    out.notes.push({ start: tick, dur, key, note: key + 35, voice, level });
    tick += time();
  }
  out.length = tick;
  for (const n of out.notes) {
    out.events.push({ tick: n.start, track: n.voice, key: n.key, note: n.note, down: true, velocity: VELOCITY_OF[n.level], level: n.level });
    out.events.push({ tick: n.start + n.dur, track: n.voice, key: n.key, note: n.note, down: false });
  }
  out.events.sort((x, y) => x.tick - y.tick || (x.down ? 1 : 0) - (y.down ? 1 : 0));
  return out;
}

/** Where each sequence lies in the memory (the selected one ends at the gap). */
export function spans(mem) {
  const sel = mem[off(0x4e1a)];
  const starts = Array.from({ length: SEQUENCES }, (_, n) => word(mem, 0x4e20 + 2 * n));
  const end = word(mem, 0x4e28), gap = word(mem, 0x4e2a), gapEnd = word(mem, 0x4e2c);
  const inside = (a) => a >= DATA && a <= END;
  const valid = sel < SEQUENCES && starts.every(inside) && inside(end) && inside(gap) && inside(gapEnd) && gap <= gapEnd;
  return { sel, valid, gap, gapEnd, list: starts.map((s, n) => [s, n === sel ? gap : n + 1 < SEQUENCES ? starts[n + 1] : end]) };
}

/** The four sequences: { sequences: [{ label, valid, speed, tracks, events, notes, marks, length, ended, tickMs }] }. */
export function parseMultiTrak(mem) {
  const s = spans(mem);
  const sequences = s.list.map(([a, b], n) => {
    const speed = mem[off(0x4e57 + n)];
    const base = { label: `Sequence ${n + 1}`, speed, tickMs: tickMsOf(speed), selected: n === s.sel };
    if (!s.valid || b < a + HEADER_BYTES || b > END) return { ...base, valid: false, tracks: Array.from({ length: 6 }, () => ({ program: 0xff, kept: 0, volume: 15 })), events: [], notes: [], marks: [], length: 0, ended: false };
    const d = decodeSequence(mem.subarray(off(a), off(b)));
    return { ...base, valid: d.ok, ...d };
  });
  return { sequences, stacks: [] };
}

/** One sequence's bytes from { tracks, events | notes, length, marks }. Notes come from key-down / key-up pairs. */
export function encodeSequence({ tracks = [], events = [], notes = null, length = 0, marks = [] }) {
  const out = [];
  for (let v = 0; v < 6; v++) {
    const t = tracks[v] || {};
    out.push(t.program == null || t.program === 0xff ? 0x80 | ((t.kept ?? 0) & 0x7f) : t.program & 0x7f, (t.volume ?? (t.program == null || t.program === 0xff ? 0 : 15)) & 15);
  }
  // notes: { start, dur, key, voice, level }
  let list = notes;
  if (!list) {
    list = [];
    const open = new Map();
    for (const e of [...events].sort((x, y) => x.tick - y.tick || (x.down ? 1 : 0) - (y.down ? 1 : 0))) {
      if (e.note == null && e.key == null) continue;
      const key = e.key ?? keyOf(e.note), k = `${e.track ?? 0}:${key}`;
      if (e.down) { if (!open.has(k)) open.set(k, e); continue; }
      const s = open.get(k);
      if (!s) continue;
      open.delete(k);
      list.push({ start: s.tick, dur: Math.max(0, e.tick - s.tick), key, voice: (s.track ?? 0) & 7, level: s.level ?? LEVEL_OF[Math.max(0, Math.min(127, s.velocity ?? 100))] });
    }
    for (const s of open.values()) list.push({ start: s.tick, dur: Math.max(0, length - s.tick), key: s.key ?? keyOf(s.note), voice: (s.track ?? 0) & 7, level: s.level ?? LEVEL_OF[Math.max(0, Math.min(127, s.velocity ?? 100))] });
  }
  const items = [...list.map((n) => ({ ...n, kind: 'note' })), ...marks.map((t) => ({ start: t, kind: 'mark' }))].sort((x, y) => x.start - y.start || (x.kind === 'mark' ? -1 : 1) || x.voice - y.voice);
  const time = (t) => { const v = Math.max(0, Math.min(0x7fff, Math.round(t))); if (v < 256) out.push(v); else out.push(v & 255, v >> 8); };
  let at = items.length ? items[0].start : 0;
  time(at);
  items.forEach((n, i) => {
    if (n.kind === 'mark') out.push(0x80);
    else {
      const dur = Math.max(0, Math.min(0xffff, Math.round(n.dur)));
      const c = (n.voice & 7) | ((Math.max(1, Math.min(15, n.level ?? 10)) & 15) << 3) | (dur > 255 ? 0x80 : 0);
      out.push(0xc0 | (n.key & 0x3f), c, dur & 255);
      if (dur > 255) out.push(dur >> 8);
    }
    const next = i + 1 < items.length ? items[i + 1].start : Math.max(length, n.start);
    time(next - n.start);
    at = next;
  });
  out.push(items.length ? 0x8f : 0x90);
  return out;
}

/** A sequencer memory (sequence 1 selected: it sits below the gap, sequences 2-4 packed up to 0x6800). */
export function buildMultiTrak({ sequences: seqs }) {
  const mem = new Uint8Array(MEMORY_BYTES);
  const bodies = Array.from({ length: SEQUENCES }, (_, n) => encodeSequence(seqs[n] || {}));
  const top = bodies.slice(1).reduce((a, b) => a + b.length, 0);
  const free = END - DATA - bodies[0].length - top;
  if (free < 0) throw new Error(`The four sequences need ${-free} bytes more than the Multi-Trak's ${END - DATA}.`);
  bodies[0].forEach((x, i) => { mem[off(DATA) + i] = x; });
  const gap = DATA + bodies[0].length;
  let a = END - top;
  const starts = [DATA];
  for (let n = 1; n < SEQUENCES; n++) { starts.push(a); bodies[n].forEach((x, i) => { mem[off(a) + i] = x; }); a += bodies[n].length; }
  mem[off(0x4e1a)] = 0;
  // 0x4E1E stays 0 as after a cold start: the OS sets it when it plays
  starts.forEach((s, n) => setWord(mem, 0x4e20 + 2 * n, s));
  setWord(mem, 0x4e28, END);
  setWord(mem, 0x4e2a, gap);
  setWord(mem, 0x4e2c, starts[1]);
  setWord(mem, 0x4e2e, starts[1] - gap);
  mem[off(0x4e36)] = 6; // as a cold start leaves them
  mem[off(0x4e55)] = 1;
  for (let n = 0; n < SEQUENCES; n++) mem[off(0x4e57 + n)] = seqs[n]?.speed || DEFAULT_SPEED;
  return mem;
}

/** Bytes the sequences take (the block holds END - DATA). */
export const usedBytes = (p) => p.sequences.reduce((a, s) => a + encodeSequence(s).length, 0);
// The Multi-Trak's own clock rate is not in its ROM's tables: times are shown at 120 BPM (a clock tick 20.8 ms).
export const tickMsOf = () => 60000 / (120 * TICKS_A_BEAT);
