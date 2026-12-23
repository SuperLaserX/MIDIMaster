// Yamaha YS200 / TQ5 sequencer data: the messages "LM  8036SQ" (song setup, 38 bytes) and format 0Ah "LM  NSEQ  " (the
// tracks), as the OS writes and reads them (YS200 V1.00 bank 0 F3E2 / F465, bank 3 CB6D). docs/devices/yamaha-ys200.md.
//
//   F0 43 0n 0A  { 04 0A  "LM  NSEQ  "  512 characters  checksum } ...  F7
//     each packet holds 256 bytes, each byte as two characters 0-9 A-F (high half first)
//   tracks: F0 tt (track 0-7)  events  F2; the last packet is filled up with F8
//   events: bytes below 80h are time (one byte, or two: high 7 bits first), 96 ticks a quarter note
//     80-BF        note, length (b & 3Fh) x 4 ticks     C0-DF ll   note, length (((b & 1Fh) << 7) + ll) x 4 ticks
//       then the note number: + 80h for velocity 64, else the velocity follows (sent this way always: high notes + 80h
//       are misread by the OS)
//     F5 bar line (the times between two add up to a bar)     FC vv program    FB cc vv control change
//     FA nn vv poly after touch (dropped by the OS: not sent)   FD vv channel after touch   FE ll hh pitch bend   F8 nothing   F6 xx xx, E0-EF skipped

import { checksum } from './yamaha-dx-sysex.js';
import { sortEvents, barTicks, isNote } from '../generic/groove/model.js';

export const PPQ = 96;
export const TRACKS = 8;
/** Track bytes a song may have (15036 were taken, 15442 answered "MemoryFul!"). */
export const MAX_BYTES = 15000;
const HEADER = [...'LM  NSEQ  '].map((c) => c.charCodeAt(0));
const PACKET = 256;
const LEN = [4, 10]; // 522 data bytes a packet

/** The time signatures of byte 36, as the unit lists them (1/4-4/4, 1/8-8/8). */
export const BEATS = [...[1, 2, 3, 4].map((n) => [n, 4]), ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => [n, 8])];

/** The sequence message of the track bytes. */
export function seqMessage(ch, bytes) {
  const all = [...bytes];
  while (!all.length || all.length % PACKET) all.push(0xf8);
  const out = [0xf0, 0x43, ch & 15, 0x0a];
  for (let p = 0; p < all.length; p += PACKET) {
    const data = [...HEADER, ...all.slice(p, p + PACKET).flatMap((b) => [...b.toString(16).toUpperCase().padStart(2, '0')].map((c) => c.charCodeAt(0)))];
    out.push(...LEN, ...data, checksum(data));
  }
  out.push(0xf7);
  return out;
}

/** The track bytes of a sequence message (null: another message; ok: every checksum right). */
export function parseSeqMessage(raw) {
  if (!raw || raw[0] !== 0xf0 || raw[1] !== 0x43 || raw[2] & 0xf0 || raw[3] !== 0x0a || raw.at?.(-1) !== 0xf7) return null;
  const bytes = [];
  let ok = true;
  let p = 4;
  for (; p < raw.length - 1; p += 525) {
    if (p + 525 > raw.length - 1 || raw[p] !== LEN[0] || raw[p + 1] !== LEN[1]) return null;
    const data = Array.from(raw.slice(p + 2, p + 524));
    const head = String.fromCharCode(...data.slice(0, 10));
    if (head !== 'LM  NSEQ  ' && head !== 'LM  NSEQ1 ') return null;
    if (checksum(data) !== raw[p + 524]) ok = false;
    for (let i = 10; i < 522; i += 2) bytes.push(parseInt(String.fromCharCode(data[i], data[i + 1]), 16) & 0xff);
  }
  return bytes.length ? { bytes: Uint8Array.from(bytes), ok, channel: raw[2] & 15 } : null;
}

const SKIP = { 0xf6: 2 };
/** Track bytes -> [{ track, events: [{ part, tick, ... }], bars, length }]. */
export function decodeTracks(bytes) {
  const tracks = [];
  let p = 0;
  const n = bytes.length;
  while (p < n) {
    if (bytes[p] !== 0xf0) { p++; continue; }
    const track = bytes[p + 1] & 7;
    const part = `t${track + 1}`;
    p += 2;
    const events = [];
    let tick = 0, bars = 0;
    while (p < n) {
      const b = bytes[p++];
      if (b === 0xf2) break;
      if (b === 0xf8) continue;
      if (b < 0x80) { tick += p < n && bytes[p] < 0x80 ? (b << 7) | bytes[p++] : b; continue; }
      if (b === 0xf5) { bars++; continue; }
      if (b < 0xe0) {
        const units = b < 0xc0 ? b & 0x3f : ((b & 0x1f) << 7) | bytes[p++];
        const note = bytes[p++];
        events.push({ part, tick, note: note & 0x7f, vel: note & 0x80 ? 64 : bytes[p++], gate: Math.max(1, units * 4) });
      } else if (b === 0xfc) events.push({ part, tick, ctl: 'prog', value: bytes[p++] });
      else if (b === 0xfb) { events.push({ part, tick, ctl: bytes[p], value: bytes[p + 1] }); p += 2; } else if (b === 0xfa) { events.push({ part, tick, ctl: 'poly', note: bytes[p], value: bytes[p + 1] }); p += 2; } else if (b === 0xfd) events.push({ part, tick, ctl: 'press', value: bytes[p++] });
      else if (b === 0xfe) { events.push({ part, tick, ctl: 'bend', value: bytes[p] | (bytes[p + 1] << 7) }); p += 2; } else p += SKIP[b] ?? 0;
    }
    tracks.push({ track, events, bars, length: tick });
  }
  return tracks;
}

export const partsOf = () => Array.from({ length: TRACKS }, (_, i) => ({ key: `t${i + 1}`, label: `Track ${i + 1}`, kind: 'melodic', channel: i }));

/** The sequence as a groove pattern (generic/groove/model.js); timeSig, tempo and name from the song setup. */
export function toPattern(bytes, { timeSig = [4, 4], tempo = 120, name = '' } = {}) {
  const p = { name, ppq: PPQ, timeSig, tempo, swing: 0.5, parts: partsOf(), events: [] };
  const tracks = decodeTracks(bytes ?? []);
  p.events = tracks.flatMap((t) => t.events);
  p.length = Math.max(barTicks(p), ...tracks.map((t) => Math.max(t.length, t.bars * barTicks(p))));
  return sortEvents(p);
}

const time = (t) => (t <= 0 ? [] : t < 0x80 ? [t] : [t >> 7, t & 0x7f]);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(v)));
function eventBytes(e) {
  if (isNote(e)) {
    const units = clamp(e.gate / 4, 1, 0xfff);
    const vel = clamp(e.vel, 1, 127);
    return [...(units < 0x40 ? [0x80 | units] : [0xc0 | (units >> 7), units & 0x7f]), e.note, vel];
  }
  if (e.ctl === 'prog') return [0xfc, clamp(e.value, 0, 127)];
  if (e.ctl === 'press') return [0xfd, clamp(e.value, 0, 127)];
  if (e.ctl === 'bend') { const v = clamp(e.value, 0, 0x3fff); return [0xfe, v & 0x7f, v >> 7]; }
  return Number.isInteger(e.ctl) && e.ctl < 128 ? [0xfb, e.ctl, clamp(e.value, 0, 127)] : [];
}

/** A groove pattern as the unit's track bytes: every track with events, all of them as long as the song. */
export function fromPattern(p) {
  const bar = barTicks(p);
  const bars = Math.max(1, Math.ceil(p.length / bar));
  const out = [];
  for (let t = 0; t < TRACKS; t++) {
    const mine = p.events.filter((e) => e.part === `t${t + 1}` && e.tick < bars * bar && eventBytes(e).length)
      .map((e, i) => ({ e, i })).sort((a, b) => a.e.tick - b.e.tick || isNote(a.e) - isNote(b.e) || a.i - b.i).map((x) => x.e);
    if (!mine.length) continue;
    out.push(0xf0, t);
    let at = 0, k = 0;
    for (let b = 1; b <= bars; b++) {
      for (; k < mine.length && mine[k].tick < b * bar; k++) { out.push(...time(mine[k].tick - at), ...eventBytes(mine[k])); at = mine[k].tick; }
      out.push(...time(b * bar - at), 0xf5);
      at = b * bar;
    }
    out.push(0xf2);
  }
  return Uint8Array.from(out);
}
