// Sequences of the Yamaha A3000, A4000 and A5000: its record (SQ) as a Standard MIDI File and back. No DOM. docs/devices/yamaha-a3000.md.
//   40h tempo, 46h ticks of a quarter note (96), 48h tick of the first step, from 4Ch the steps: tick of the next one (0: none), number of
//   events, the events, zeros up to a multiple of 4. An event ends with FDh; a pitch bend has its high byte only; a meta event has no length.
import { make as wire } from './yamaha-aseries-wire.js';
import { writeSmf, isSmf } from '../../core/midi/smf.js';
import { each } from './yamaha-aseries-models.js';

export const make = each((M) => {
const W = wire(M);
const { u16, p16, u32, p32 } = W, HEAD = 0x4c, END = 0xfd, PPQ = 96;
const TEMPO = [30, 250];
const size = (s) => ((s & 0xf0) === 0xc0 || (s & 0xf0) === 0xd0 ? 1 : 2);

/** -> { tempo, ppq, events: [{ tick, bytes }] }; end of track, tempo and other meta events stay out. */
function eventsOf(d) {
  const events = []; let tick = u32(d, 0x48), p = HEAD, status = 0;
  while (p + 6 <= d.length) {
    const next = u32(d, p), n = u16(d, p + 4); p += 6;
    for (let i = 0; i < n && p < d.length; i++) {
      const b = []; while (p < d.length && d[p] !== END) b.push(d[p++]); p++;
      if (!b.length || b[0] === 0xff) continue; if (b[0] < 0x80) { if (status) b.unshift(status); else continue; }
      status = b[0]; if ((b[0] & 0xf0) === 0xe0 && b.length === 2) b.splice(1, 0, 0);
      if (b.length === size(b[0]) + 1) events.push({ tick, bytes: b });
    }
    p = (p + 3) & ~3; if (!next || next < tick) break; tick = next;
  }
  return { tempo: u16(d, 0x40), ppq: u16(d, 0x46) || PPQ, events };
}
const toMidi = (d) => { const s = eventsOf(d); return writeSmf({ ppq: s.ppq, tempo: Math.round(60000000 / Math.max(1, s.tempo)), tracks: [{ name: W.nameOf(d), events: s.events }] }); };

/** The channel events of a MIDI file, in time order -> { ppq, tempo, events, lost: kinds left out }. */
function readMidi(b) {
  if (!isSmf(b)) throw new Error('This is not a Standard MIDI File.');
  const div = u16(b, 12); if (div & 0x8000) throw new Error('This MIDI file counts frames. The sequencer needs beats.');
  const all = [], lost = new Set(); let p = 14, tempo = null, order = 0;
  while (p + 8 <= b.length) {
    const len = u32(b, p + 4), end = Math.min(b.length, p + 8 + len); if (String.fromCharCode(...b.subarray(p, p + 4)) !== 'MTrk') { p = end; continue; }
    let q = p + 8, t = 0, st = 0; const vlq = () => { let v = 0, c; do { c = b[q++] ?? 0; v = v * 128 + (c & 127); } while (c & 128 && q < end); return v; };
    while (q < end) {
      t += vlq(); if (b[q] >= 0x80) { st = b[q++]; }
      if (st === 0xff) { const k = b[q++], n = vlq(); if (k === 0x51 && n === 3) { const us = (b[q] << 16) | (b[q + 1] << 8) | b[q + 2]; if (tempo === null) tempo = us; else if (us !== tempo) lost.add('tempo changes'); } q += n; if (k === 0x2f) break; continue; }
      if (st === 0xf0 || st === 0xf7) { q += vlq(); lost.add('SysEx'); continue; }
      const n = size(st), bytes = [st, ...b.subarray(q, q + n)]; q += n; if (st < 0x80 || st > 0xef) throw new Error('The MIDI file is damaged.');
      if ((st & 0xf0) === 0xa0) lost.add('polyphonic aftertouch'); else all.push({ t, bytes, i: order++ });
    }
    p = end;
  }
  return { ppq: div, tempo, lost: [...lost], events: all.sort((a, c) => a.t - c.t || a.i - c.i) };
}
/** A MIDI file as a sequence of the unit: { data, lost }. */
function fromMidi(b, name) {
  const m = readMidi(b); if (!m.events.length) throw new Error('There are no notes in this MIDI file.');
  const steps = new Map(); for (const e of m.events) { const t = Math.round((e.t * PPQ) / m.ppq); if (!steps.has(t)) steps.set(t, []); steps.get(t).push((e.bytes[0] & 0xf0) === 0xe0 ? [e.bytes[0], e.bytes[2]] : e.bytes); }
  const ticks = [...steps.keys()].sort((x, y) => x - y), last = ticks.at(-1) + 1; steps.set(last, [[0xff, 0x2f, 0]]); ticks.push(last);
  const out = []; ticks.forEach((t, i) => { const next = ticks[i + 1] ?? 0, l = steps.get(t); if (l.length > 0xffff) throw new Error('Too many events at one time.'); out.push(next >>> 24, (next >> 16) & 255, (next >> 8) & 255, next & 255, l.length >> 8, l.length & 255); for (const e of l) out.push(...e, END); while (out.length & 3) out.push(0); });
  const d = new Uint8Array(HEAD + out.length), bpm = Math.round(60000000 / (m.tempo ?? 500000)); d[0] = W.SQ; d[1] = 0x40; W.setName(d, name); p32(d, 0x14, d.length); if (bpm < TEMPO[0] || bpm > TEMPO[1]) m.lost.push(`a tempo of ${bpm}`);
  p16(d, 0x40, Math.max(TEMPO[0], Math.min(TEMPO[1], bpm))); p16(d, 0x44, 1); p16(d, 0x46, PPQ); p32(d, 0x48, ticks[0]); d.set(out, HEAD); return { data: d, lost: m.lost };
}

return { TEMPO, eventsOf, fromMidi, readMidi, toMidi };
});
