// A KARMA song as a Standard MIDI File, made from the event memory the editor reads (dump 74) or a .SNG file. What the
// KARMA function played into a track is in it as notes, so this is also the way to keep a phrase the KARMA made.
// The unit has a message of its own for it (39, answered by 6F: one track, from bar to bar). The editor does not send
// it: run in the interpreter, the OS never comes back when the last bar asked for is past the end of a track that is
// shorter than its song. trackEvents gives what that converter gives, event for event (docs/devices/korg-karma.md).
//
// An event is six bytes; the low four bits of the last say what it is, and the 12 bits before them give its place:
//   1 a bar: byte 1 the time signature (in the master track), bytes 2-3 the events up to the next, the bar's number;
//   3 the end; 9 a note: length, velocity, note; A, B, D, E: poly pressure, control, pressure, bend;
//   0, 2 a pattern in the track; C a program change (the OS's converter leaves it out).
// A note of length FFF goes on in the next bar: there the same note at place FFF has the rest of its length.
import { writeSmf } from '../../core/midi/smf.js';
import { HEAD } from './korg-tritonle-seq.js';

export const PPQ = 192;
const MASTER = 16, TRACKS = 0x5ec, SETTINGS = 0x320, TEMPO = 0x4e5, ON = 0xfff, TEMPO_CHANGE = 0x6b;
const be32 = (d, o) => ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]) >>> 0;

/** Where song n's record starts in the image. */
const songAt = (d, n) => { const a = be32(d, 8 + 4 * n); return a ? HEAD + a - be32(d, 0) : null; };
/** A track's bars: [{ bar, meter, events: [{ type, at, a (bytes 0-1), b, c (bytes 2, 3) }] }], or null. */
function barsOf(d, song, track) {
  const a = be32(d, song + TRACKS + 4 * track);
  if (!a) return null;
  const bars = [];
  for (let o = HEAD + a - be32(d, 0); o >= HEAD && o + 6 <= d.length; o += 6) {
    const type = d[o + 5] & 15, at = (d[o + 4] << 4) | (d[o + 5] >> 4);
    if (type === 3) return bars;
    if (type === 1) bars.push({ bar: at, meter: d[o + 1], events: [] });
    else bars.at(-1)?.events.push({ type, at, a: (d[o] << 8) | d[o + 1], b: d[o + 2], c: d[o + 3] });
  }
  return bars; // (no end: the image is cut off)
}
/** A bar's length in ticks and its time signature, from the signature's byte. */
const meterOf = (m) => { const beats = (m & 15) + 1, pow = ((m >> 4) & 3) + 1; return { beats, pow, ticks: (beats * PPQ * 4) >> pow }; };

/** The song's bars in time: the tempo at the start, the changes, and each bar's start and length. */
function timeline(d, song) {
  const master = barsOf(d, song, MASTER) || [];
  const start = [0], length = [0], events = [];
  let tempo = d[song + TEMPO] || 120, meter = -1, at = 0;
  const first = tempo;
  for (const { bar, meter: m, events: list } of master) {
    const { beats, pow, ticks } = meterOf(m);
    if (bar > 0) {
      start[bar] = at; length[bar] = ticks;
      if (m !== meter) { const click = pow <= 2 ? 24 << (2 - pow) : 24 >> (pow - 2); events.push({ tick: at, bytes: [0xff, 0x58, 4, beats, pow, click, 8] }); meter = m; }
    }
    for (const e of list) {
      if (e.type !== 11 || e.c !== TEMPO_CHANGE || !e.b || e.b === tempo) continue;
      tempo = e.b;
      const us = Math.floor(60000000 / tempo);
      events.push({ tick: at + Math.min(e.at, bar > 0 ? ticks : 0), bytes: [0xff, 0x51, 3, us >> 16, (us >> 8) & 255, us & 255] });
    }
    if (bar > 0) at += ticks;
  }
  return { tempo: first, events, start, length, end: at };
}

/** A track's MIDI events ([{ tick, bytes }]), with its patterns and program changes counted, not played. */
function trackEvents(d, song, track, time) {
  const bars = barsOf(d, song, track);
  if (!bars) return null;
  const ch = d[song + SETTINGS + 28 * track + 2] & 15, events = [], held = [];
  let patterns = 0, end = 0;
  const off = (h, tick) => events.push({ tick, order: 0, bytes: [0x80 | ch, h.note, 0x40] });
  for (const { bar, events: list } of bars) {
    const start = time.start[bar], length = time.length[bar] ?? 0;
    if (start == null) break;
    end = start + length;
    for (const e of list) {
      const tick = start + Math.min(e.at, length);
      if (e.type === 0 || e.type === 2) patterns++;
      else if (e.type === 9 && e.at === ON) { // the rest of a note from the bar before
        const i = held.findIndex((h) => h.note === e.c && h.velocity === e.b);
        if (i >= 0 && e.a !== ON) off(held.splice(i, 1)[0], start + Math.min(e.a, length));
      } else if (e.type === 9) {
        if (e.at >= length) continue;
        events.push({ tick, order: 1, bytes: [0x90 | ch, e.c, e.b] });
        const h = { note: e.c, velocity: e.b };
        if (e.a === ON) held.push(h); else off(h, Math.min(tick + e.a, end));
      } else if (e.type === 10 || e.type === 11 || e.type === 14) events.push({ tick, order: 1, bytes: [(e.type << 4) | ch, e.c, e.b] });
      else if (e.type === 13) events.push({ tick, order: 1, bytes: [0xd0 | ch, e.c] });
    }
  }
  for (const h of held) off(h, end);
  return { events: events.sort((x, y) => x.tick - y.tick || x.order - y.order), patterns, end, notes: events.filter((e) => e.bytes[0] >> 4 === 9).length };
}

/** Song n of a memory image as a MIDI file: { bytes, tracks (those with notes), notes, patterns (left out) }; null when
 *  there is no such song. */
export function songSmf(d, n, name = '') {
  const song = songAt(d, n);
  if (song == null || song < HEAD || song + 4952 > d.length) return null;
  const time = timeline(d, song);
  const tracks = [{ name, events: time.events, end: time.end }];
  let notes = 0, patterns = 0, used = 0;
  for (let t = 0; t < MASTER; t++) {
    const tr = trackEvents(d, song, t, time);
    if (!tr) continue;
    patterns += tr.patterns;
    if (!tr.notes) continue;
    notes += tr.notes; used++;
    tracks.push({ name: `Track ${t + 1}`, events: tr.events, end: time.end });
  }
  return { bytes: writeSmf({ ppq: PPQ, tempo: Math.floor(60000000 / time.tempo), tracks }), tracks: used, notes, patterns };
}
export const _test = { trackEvents, timeline, songAt };
