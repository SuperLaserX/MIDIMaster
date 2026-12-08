// The Six-Trak's sequencer memory (F0 01 05 7F: RAM 0x4AC0-0x4AFB then 0x4B00-0x57FF, 3388 bytes), as the v1.1 OS
// keeps it (docs/devices/sequential-six-trak.md; checked by running that OS: tools/sequential/check_sixtrak_seq.mjs):
//
//   0x4AC0  sequence 1: start, end (words: addresses in the event ring), speed (word: added to the sequencer's
//           16-bit count, whose high byte is the tick, at every RST 38h interrupt: 13824 counts of the 8253 at 2 MHz
//           (an 8 MHz crystal divided), 6.912 ms; the OS saves it on stop, 0x2F05, and plays with it), the program of
//           each track (6 bytes, FF = the track is not used, its voice stays free), the volume of each track (0-15)
//   0x4AD2  stack 1: a program per voice (FF = the voice is not in the stack), a volume per voice
//   0x4ADE  stack 2: the same
//   0x4AEA  sequence 2: as sequence 1
//   0x4B00  the events of both sequences in a ring of 0xD00 bytes; each recording starts where the other sequence
//           ends (the OS checks that they abut and fit, 0x31D8, or clears both)
//
// Ticks: the speed control (0x0AC9) sets 80-1024 (the table at 0x38C0; its arpeggiator rates, 0x385E, step every
// 165-10 interrupts: about 50 ticks a step at every speed), so a tick is about a 96th of a beat: 28-362 BPM. Synced
// to MIDI clock the OS adds one tick a clock instead (0x351D -> 0x2806).
// An event is 2 bytes [b0, b1]: time = b0 & 0x7F (sequencer ticks since the previous event),
// track = (b0 >> 7) | ((b1 & 3) << 1) (the voice, 0-5), key = b1 >> 2 (MIDI note - 35; 0 = the track's key up);
// `7F FC` adds 127 ticks, `<time> FF` ends the sequence (playback loops; the time is the tail).

// The memory as each model keeps it: the dump's address ranges in order, the sequence blocks, the stacks, the event
// ring (in pieces where the RAM is split: the MAX runs on from 0x47FF to 0x8000).
export const SIXTRAK_LAYOUT = { model: 'Six-Trak', segments: [[0x4ac0, 0x4afc], [0x4b00, 0x5800]], seqBlocks: [0x4ac0, 0x4aea], stackBlocks: [0x4ad2, 0x4ade], ring: [[0x4b00, 0x5800]] };
// the MAX 5 OS: blocks 0x45C0 / 0x45D2 (0x2251, 0x2559), no stacks; the ring 0x45E4-0x47FF then 0x8000-0x87FF (the
// wrap at 0x29DE / 0x2A5E); the dump F0 01 08 7F holds 0x45C0-0x47FF and 0x8000-0x87FF (0x0F72, 0x108F)
export const MAX_LAYOUT = { model: 'MAX', segments: [[0x45c0, 0x4800], [0x8000, 0x8800]], seqBlocks: [0x45c0, 0x45d2], stackBlocks: [], ring: [[0x45e4, 0x4800], [0x8000, 0x8800]] };
const span = (list) => list.reduce((a, [x, y]) => a + y - x, 0);
export const ringBytes = (L) => span(L.ring);
export const memoryBytes = (L) => span(L.segments);
export const RING_BYTES = ringBytes(SIXTRAK_LAYOUT); // 3328
export const MEMORY_BYTES = memoryBytes(SIXTRAK_LAYOUT); // 3388
/** The speeds the panel's speed control sets (the table at 0x38C0, index 1-31; index 0 is the external clock): 28-362 BPM. */
export const SPEEDS = [80, 96, 112, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448, 480, 512, 544, 576, 608, 640, 672, 704, 736, 768, 800, 832, 864, 896, 928, 960, 1024];
export const INTERRUPT_MS = 13824 / 2000; // 6.912 ms
export const TICKS_A_BEAT = 96;
export const tickMsOf = (speed) => (INTERRUPT_MS * 256) / (speed || 0x100);
export const bpmOf = (speed) => 60000 / (TICKS_A_BEAT * tickMsOf(speed));

/** Reading and writing a layout's memory by the unit's addresses. */
function access(L) {
  const off = (a) => { let o = 0; for (const [x, y] of L.segments) { if (a >= x && a < y) return o + a - x; o += y - x; } return -1; };
  const get = (m, a) => m[off(a)];
  const put = (m, a, v) => { m[off(a)] = v & 255; };
  const word = (m, a) => get(m, a) | (get(m, a + 1) << 8);
  const setWord = (m, a, v) => { put(m, a, v); put(m, a + 1, v >> 8); };
  const inRing = (a) => L.ring.some(([x, y]) => a >= x && a < y && !((a - x) & 1));
  const next = (a) => { const i = L.ring.findIndex(([x, y]) => a >= x && a < y); return a + 2 >= L.ring[i][1] ? L.ring[(i + 1) % L.ring.length][0] : a + 2; };
  /** A program / volume set of six (a sequence's tracks, a stack's voices). */
  const sixOf = (m, at) => Array.from({ length: 6 }, (_, i) => ({ program: get(m, at + i), volume: get(m, at + 6 + i) }));
  return { get, put, word, setWord, inRing, next, sixOf };
}

/**
 * The two sequences and the two stacks: { sequences: [{ label, start, end, speed, valid, tracks: [{ program, volume }],
 * events: [{ tick, track, key, note, down }], length, fillers, ended, tickMs }], stacks: [[{ program, volume }]] }.
 * A key up (key 0) is given the note the track was holding.
 */
export function parseTrak(mem, L = SIXTRAK_LAYOUT) {
  const { get, word, inRing, next, sixOf } = access(L);
  const RING_BYTES = ringBytes(L);
  const sequences = L.seqBlocks.map((b, n) => {
    const start = word(mem, b), end = word(mem, b + 2), speed = word(mem, b + 4);
    const seq = { label: `Sequence ${n + 1}`, start, end, speed, valid: inRing(start) && inRing(end), tracks: sixOf(mem, b + 6), events: [], length: 0, fillers: 0, ended: false, tickMs: tickMsOf(speed) };
    if (!seq.valid) return seq;
    const held = new Array(6).fill(0);
    let a = start, tick = 0;
    for (let k = 0; k < RING_BYTES / 2 && a !== end; k++, a = next(a)) {
      const b0 = get(mem, a), b1 = get(mem, a + 1);
      tick += b0 & 0x7f;
      if (b1 === 0xff) { seq.ended = true; break; }
      if (b1 === 0xfc && !(b0 & 0x80)) { seq.fillers++; continue; }
      const track = (b0 >> 7) | ((b1 & 3) << 1), key = b1 >> 2;
      if (track > 5) continue;
      if (key) { held[track] = key; seq.events.push({ tick, track, key, note: key + 35, down: true }); }
      else if (held[track]) { seq.events.push({ tick, track, key: held[track], note: held[track] + 35, down: false }); held[track] = 0; }
    }
    seq.length = tick;
    return seq;
  });
  return { sequences, stacks: L.stackBlocks.map((b) => sixOf(mem, b)) };
}

/** A MIDI note as a key 1-62 (note - 35), folded by octaves. */
export function keyOf(note) {
  let k = note - 35;
  while (k < 1) k += 12;
  while (k > 62) k -= 12;
  return k;
}

/** The 2-byte events of one sequence: events [{ tick, track, note | key, down }], `length` ticks to the end. */
export function trakEvents(events, length = 0) {
  const ev = [...events].sort((x, y) => x.tick - y.tick || (x.down ? 1 : 0) - (y.down ? 1 : 0));
  const out = [];
  let at = 0;
  const delay = (tick) => { let d = Math.max(0, tick - at); while (d > 127) { out.push(0x7f, 0xfc); d -= 127; } at = tick; return d; };
  for (const e of ev) {
    const key = e.down ? (e.key ?? keyOf(e.note)) : 0;
    const t = e.track & 7;
    out.push(delay(e.tick) | ((t & 1) << 7), (key << 2) | (t >> 1));
  }
  const endAt = Math.max(length, ev.length ? ev[ev.length - 1].tick : 0);
  out.push(delay(endAt), 0xff);
  return out;
}

/**
 * A sequencer memory: `seqs` ([{ events, length, speed, tracks }], two) and `stacks` ([[{ program, volume }] x 6], two);
 * sequence 1 from the start of the ring, sequence 2 after it. Throws when they do not fit.
 */
export function buildTrak({ sequences: seqs, stacks }, L = SIXTRAK_LAYOUT) {
  const { put, setWord, next } = access(L);
  const mem = new Uint8Array(memoryBytes(L));
  const bodies = [0, 1].map((n) => trakEvents(seqs[n]?.events || [], seqs[n]?.length || 0));
  const bytes = bodies[0].length + bodies[1].length;
  if (bytes > ringBytes(L)) throw new Error(`The two sequences need ${bytes / 2} events; the ${L.model} holds ${ringBytes(L) / 2}.`);
  let a = L.ring[0][0];
  bodies.forEach((body, n) => {
    const b = L.seqBlocks[n];
    setWord(mem, b, a);
    for (let i = 0; i < body.length; i += 2) { put(mem, a, body[i]); put(mem, a + 1, body[i + 1]); a = next(a); }
    setWord(mem, b + 2, a);
    setWord(mem, b + 4, seqs[n]?.speed || 0x200);
    const tracks = seqs[n]?.tracks || [];
    const used = new Set((seqs[n]?.events || []).map((e) => e.track));
    for (let t = 0; t < 6; t++) {
      put(mem, b + 6 + t, tracks[t]?.program ?? (used.has(t) ? 0 : 0xff));
      put(mem, b + 12 + t, tracks[t]?.volume ?? 15);
    }
  });
  L.stackBlocks.forEach((b, n) => {
    for (let v = 0; v < 6; v++) { put(mem, b + v, stacks?.[n]?.[v]?.program ?? 0); put(mem, b + 6 + v, stacks?.[n]?.[v]?.volume ?? 15); }
  });
  return mem;
}

/**
 * Notes of a MIDI file onto six one-voice tracks: by channel when the file uses 2-6 channels, else to the voice free
 * longest (as the unit assigns its voices). Each track holds one key: a new key replaces the one held.
 */
export function assignTracks(notes) {
  const chans = [...new Set(notes.map((n) => n.channel))].sort((a, b) => a - b);
  const byChannel = chans.length > 1 && chans.length <= 6;
  const holding = new Array(6).fill(null), since = new Array(6).fill(-1);
  const out = [];
  for (const n of notes) {
    if (byChannel) {
      const t = chans.indexOf(n.channel);
      if (n.on) { holding[t] = n.note; out.push({ ...n, track: t }); }
      else if (holding[t] === n.note) { holding[t] = null; out.push({ ...n, track: t }); }
      continue;
    }
    if (n.on) {
      let t = holding.findIndex((h, i) => h == null && since[i] === Math.min(...since.filter((_, j) => holding[j] == null)));
      if (t < 0) t = since.indexOf(Math.min(...since)); // all busy: the oldest
      holding[t] = n.note; since[t] = n.tick;
      out.push({ ...n, track: t });
    } else {
      const t = holding.indexOf(n.note);
      if (t >= 0) { holding[t] = null; since[t] = n.tick; out.push({ ...n, track: t }); }
    }
  }
  return { events: out, byChannel };
}
