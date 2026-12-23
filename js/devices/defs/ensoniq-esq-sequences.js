// The sequencer memory of the Ensoniq ESQ-1 and SQ-80, as their OS keeps and dumps it (docs/devices/ensoniq-esq1.md,
// "Sequencer"): read from recordings and songs made in the emulated units (tools/ensoniq/esq/check_editor.mjs).
//
// A dump of all sequences = a header (RAM from 00EEh) and the records one after another.
//   header + 33h  bytes in use (after the header; also at + 31h)
//   header + 39h  the start of each sequence, then of each song (2 bytes each, high byte first)
//          then   a status byte for each (FFh: undefined, 7Fh: created and empty, 00h: in use)
//          then   the song names, 6 characters each; then 45h bytes of the sequencer's state
// A sequence: size (2, high first), bars (2), number, 0, 0, loop (bit 7) + time signature, tempo; 8 tracks of
//   [program (FFh: not used), status (bits 7-6), defined (5), has data (4), MIDI channel (3-0); volume * 2]; events; F3h.
// A song: size (2), 0, 0, number (after the sequences'), step count, steps [sequence, repeats, transpose], F3h.
// Events (24 ticks a beat):
//   00-57h key (+ 21 = MIDI note), velocity (7-3) | track (2-0), duration (bit 7 set: the next event follows at once;
//          else a wait of one byte follows; 0: held until its note off)
//   58-AFh the same keys: a note off [track], or key pressure [80h | track, value]
//   B0-EFh controller (b - B0h) >> 3 on track (2-0), value
//   F4h hh ll, F5h nn: waits

export const TICKS_A_BEAT = 24;
export const SIGNATURES = ['1/8', '1/4', '2/8', '3/8', '2/4', '4/8', '5/8', '3/4', '6/8', '7/8', '4/4', '8/8', '9/8', '5/4', '10/8', '11/8', '6/4', '12/8', '13/8', '7/4', '14/8', '15/8', '8/4', '16/8', '17/8', '9/4', '18/8', '19/8', '10/4', '20/8', '21/8'];
export const TRACK_STATUS = [[0, '-SEQ-'], [1, 'LOCAL'], [2, 'MIDI'], [3, 'BOTH']];
export const CONTROLLERS = ['Pitch bend', 'Sustain pedal', 'Mod wheel', 'Pedal', 'XCTRL', 'Pressure', 'Volume', 'Controller 7'];
export const LOW_NOTE = 21, HIGH_NOTE = 108, TRACKS = 8;
export const LAYOUTS = { esq1: { sequences: 30, songs: 10 }, sq80: { sequences: 60, songs: 20 } };
for (const L of Object.values(LAYOUTS)) {
  const n = L.sequences + L.songs;
  L.ptr = 0x39;
  L.status = L.ptr + 2 * n;
  L.names = L.status + n;
  L.header = L.names + 6 * L.songs + 0x45;
}
const w = (d, i) => (d[i] << 8) | d[i + 1];
const setW = (d, i, v) => { d[i] = (v >> 8) & 255; d[i + 1] = v & 255; };
/** Ticks in a bar of time signature index i. */
export const barTicks = (i) => { const [a, b] = (SIGNATURES[i] || '4/4').split('/').map(Number); return (a * 96) / b; };

/** The events of a sequence record -> { events, notes, length, ok }. */
export function decodeEvents(r) {
  const events = [], notes = [], open = new Map();
  let i = 33, tick = 0, ok = false;
  const close = (k, end) => { const n = open.get(k); if (n) { n.end = end; open.delete(k); } };
  while (i < r.length) {
    const b = r[i++];
    if (b < 0x58) {
      const x = r[i++], dur = r[i++], track = x & 7, note = b + LOW_NOTE, len = dur & 0x7f;
      const n = { start: tick, end: null, note, velocity: x >> 3, track };
      close(`${track}:${note}`, tick);
      if (len) n.end = tick + len; else open.set(`${track}:${note}`, n);
      notes.push(n);
      events.push({ tick, kind: 'note', note, track, velocity: n.velocity, length: len });
      if (!(dur & 0x80)) tick += r[i++];
    } else if (b < 0xb0) {
      const x = r[i++], note = b - 0x58 + LOW_NOTE, track = x & 7;
      if (x & 0x80) events.push({ tick, kind: 'key pressure', note, track, value: r[i++] });
      else { close(`${track}:${note}`, tick); events.push({ tick, kind: 'note off', note, track }); }
    } else if (b < 0xf0) events.push({ tick, kind: 'controller', type: (b - 0xb0) >> 3, track: b & 7, value: r[i++] });
    else if (b === 0xf3) { ok = true; break; }
    else if (b === 0xf4) { tick += w(r, i); i += 2; }
    else if (b === 0xf5) tick += r[i++];
    else break; // F0-F2 only while the unit records; nothing else is written
  }
  for (const n of open.values()) n.end = tick;
  return { events, notes, length: tick, ok };
}

export function decodeSequence(r) {
  const sig = r[7] & 0x7f;
  return {
    number: r[4] & 0x7f, bars: w(r, 2), loop: !!(r[7] & 0x80), signature: sig, tempo: r[8],
    tracks: Array.from({ length: TRACKS }, (_, t) => { const o = 9 + 3 * t; return { program: r[o], status: r[o + 1] >> 6, defined: !!(r[o + 1] & 0x20), data: !!(r[o + 1] & 0x10), channel: r[o + 1] & 15, volume: r[o + 2] >> 1 }; }),
    ticks: w(r, 2) * barTicks(sig), ...decodeEvents(r),
  };
}
export const decodeSong = (r) => ({ steps: Array.from({ length: r[5] }, (_, s) => ({ sequence: r[6 + 3 * s], repeats: r[7 + 3 * s], transpose: (r[8 + 3 * s] << 24) >> 24 })) });
export function encodeSong(L, n, steps) {
  const out = [0, 0, 0, 0, L.sequences + n, steps.length, ...steps.flatMap((s) => [s.sequence, s.repeats, s.transpose & 255]), 0xf3];
  setW(out, 0, out.length);
  return Uint8Array.from(out);
}

/** An all-sequences dump -> { header, sequences: [record | null], songs: [record | null], names: [text] }. */
export function split(L, mem) {
  if (mem.length < L.header) throw new Error('This is not a whole sequencer memory.');
  const total = L.sequences + L.songs;
  const recs = Array.from({ length: total }, (_, i) => {
    if (mem[L.status + i] === 0xff) return null;
    const at = L.header + w(mem, L.ptr + 2 * i), size = w(mem, at);
    if (size < 7 || at + size > mem.length) throw new Error(`The sequencer memory is damaged (${i < L.sequences ? `sequence ${i + 1}` : `song ${i - L.sequences + 1}`}).`);
    return Uint8Array.from(mem.subarray(at, at + size));
  });
  return {
    header: Uint8Array.from(mem.subarray(0, L.header)), sequences: recs.slice(0, L.sequences), songs: recs.slice(L.sequences),
    names: Array.from({ length: L.songs }, (_, g) => String.fromCharCode(...mem.subarray(L.names + 6 * g, L.names + 6 * g + 6))),
  };
}

/** Back to a dump: the records in number order, the pointers, status bytes, names and size written anew. */
export function join(L, p) {
  const h = Uint8Array.from(p.header), body = [];
  const at = [];
  [...p.sequences, ...p.songs].forEach((r, i) => {
    at[i] = body.length;
    setW(h, L.ptr + 2 * i, r ? body.length : 0);
    const was = h[L.status + i];
    h[L.status + i] = !r ? 0xff : i < L.sequences ? (r.length > 33 ? 0x00 : 0x7f) : was === 0xff ? 0x00 : was;
    if (r) body.push(...r);
  });
  p.names.forEach((n, g) => { for (let k = 0; k < 6; k++) h[L.names + 6 * g + k] = (n.charCodeAt(k) || 32) & 0x7f; });
  setW(h, 0x31, body.length);
  setW(h, 0x33, body.length);
  // the selected sequence and song (start, number; bit 7 of the song's: not selected): where they start now
  const sel = (ptr, num, base) => { const n = h[num] & 0x7f; if (at[base + n] !== undefined) setW(h, ptr, at[base + n]); };
  sel(2, 4, 0);
  sel(5, 7, L.sequences);
  return Uint8Array.from([...h, ...body]);
}

/** Change bytes of a sequence record: { tempo, loop, tracks: [{ program, status, channel, volume }] }. */
export function editSequence(rec, c) {
  const r = Uint8Array.from(rec);
  if (c.tempo !== undefined) r[8] = c.tempo;
  if (c.loop !== undefined) r[7] = (r[7] & 0x7f) | (c.loop ? 0x80 : 0);
  for (const [t, x] of Object.entries(c.tracks || {})) {
    const o = 9 + 3 * Number(t);
    if (x.program !== undefined) {
      // an unused track taken into use gets the values the unit gives a new track (BOTH, full volume)
      if (r[o] === 0xff && x.program !== 0xff && !(r[o + 1] & 0x20)) { r[o + 1] = 0xe0 | (r[o + 1] & 0x1f); if (!r[o + 2]) r[o + 2] = 0x7e; }
      r[o] = x.program;
      if (x.program === 0xff) r[o + 1] = 0xc0; // as the unit keeps an unused track
    }
    if (x.status !== undefined) r[o + 1] = (r[o + 1] & 0x3f) | (x.status << 6);
    if (x.channel !== undefined) r[o + 1] = (r[o + 1] & 0xf0) | x.channel;
    if (x.volume !== undefined) r[o + 2] = x.volume << 1;
  }
  return r;
}

/** A sequence record from notes [{ start, end, note, velocity 1-127, track }] (ticks), in bars of the signature. */
export function buildSequence({ number = 0, notes, tempo = 100, signature = 10, loop = true, tracks = [] }) {
  const fold = (n) => { let k = n; while (k < LOW_NOTE) k += 12; while (k > HIGH_NOTE) k -= 12; return k - LOW_NOTE; };
  const list = [];
  for (const n of notes) {
    const len = Math.max(1, n.end - n.start), key = fold(n.note);
    list.push({ tick: n.start, order: 1, bytes: [key, (Math.max(1, Math.min(31, n.velocity >> 2)) << 3) | n.track, (len < 0x80 ? len : 0) | 0x80] });
    if (len >= 0x80) list.push({ tick: n.start + len, order: 0, bytes: [key + 0x58, n.track] });
  }
  list.sort((a, b) => a.tick - b.tick || a.order - b.order);
  const bar = barTicks(signature);
  const last = Math.max(1, ...notes.map((n) => n.end));
  const bars = Math.ceil(last / bar);
  if (bars > 999) throw new Error('More than 999 bars.');
  const ev = [];
  let at = 0;
  const wait = (to) => { let d = to - at; at = to; while (d > 0) { const x = Math.min(255, d); ev.push(0xf5, x); d -= x; } };
  for (const e of list) { wait(e.tick); ev.push(...e.bytes); }
  wait(bars * bar);
  const used = new Set(notes.map((n) => n.track));
  const out = [0, 0, bars >> 8, bars & 255, number, 0, 0, (loop ? 0x80 : 0) | signature, tempo,
    ...Array.from({ length: TRACKS }, (_, t) => (used.has(t) ? [tracks[t]?.program ?? 0, 0xf0 | t, 0x7e] : [0xff, 0xc0, 0x7e])).flat(), ...ev, 0xf3];
  setW(out, 0, out.length);
  return Uint8Array.from(out);
}

/** A record as text to compare two: the unit fills in the channel and volume of tracks that are not used itself. */
export const recordText = (r, song = false) => {
  if (!r) return '';
  const x = Array.from(r);
  if (!song) for (let o = 9; o < 33; o += 3) if (x[o] === 0xff) { x[o + 1] = 0; x[o + 2] = 0; }
  return x.join();
};

/** A sequence with nothing recorded, as the unit makes one (4/4, tempo 100, looping). */
export const emptySequence = (n, keep = null) => Uint8Array.from([0, 33, 0, 0, n, 0, 0, keep ? keep[7] : 0x8a, keep ? keep[8] : 100, ...(keep ? Array.from(keep.subarray(9, 33)).map((x, i) => (i % 3 === 1 ? x & ~0x10 : x)) : Array.from({ length: TRACKS }, () => [0xff, 0xc0, 0x7e]).flat())]);
/** The memory after a cold start: sequence 1 empty, song 1 with one step (demo mode, a first import). */
export function emptyMemory(L) {
  const h = new Uint8Array(L.header);
  h[7] = 0x80;
  h.fill(0xff, L.status, L.names);
  const names = Array.from({ length: L.songs }, (_, g) => (g ? `XXXX${String(g).padStart(2, '0')}` : 'SONG00'));
  const pad = (n, first) => Array.from({ length: n }, (_, i) => (i ? null : first));
  return join(L, { header: h, sequences: pad(L.sequences, emptySequence(0)), songs: pad(L.songs, encodeSong(L, 0, [{ sequence: 0, repeats: 1, transpose: 0 }])), names });
}
