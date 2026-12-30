// The tracks of the sequencer of the Technics SX-AX7, AX5 and AX3 as events. Read from the units' own program and checked by running it
// (docs/devices/technics-ax7.md, tests/technics-ax7-emu.test.js).
//
//   01 01 01 01, then: [pos] event [pos] event ... [pos] 01, and 01 to the end of the memory
//   pos    the place in half a bar (192 ticks, 96 a beat): bits 5-7 count steps of 24 ticks, bits 0-4 the ticks 0-23 in the step
//   xxx11yyy (where a pos would stand)   half bars that pass: xxxyyy, 1 to 63
//   event  80|note velocity   note on          note   note off          00  all notes off          01  end          7F  back to the start
//          80 v  pitch bend (64 is the centre)  81 v  modulation         FF n mask value   the bits of byte n of the panel settings
//          FF 92 p / 93 p  the rhythm starts / stops at its place p      FF 94 a b, 95 a, 96 a, 97 a  see COMMANDS

import { panelParams, upTo } from './technics-ax7-format.js';
import { writeSmf } from '../../core/midi/smf.js';

export const PPQ = 96, HALF_BAR = 192, SPARE = 16;
const MOST = 63;
/** The tracks: number, name, notes at a time, the settings (bytes of the panel block) that the unit records in it. A track lies in the part with its number + 1. */
export const TRACKS = [
  { key: 0, label: 'Solo', voices: 2, head: [1, 0x09], at: [0, 1] }, { key: 1, label: 'Poly', voices: 8, head: [3, 0x49], at: [2, 3] }, { key: 2, label: 'Accomp', voices: 4, head: [5, 0x06], at: [4, 5, 0x0c] },
  { key: 3, label: 'Bass', voices: 1, head: [7, 0x07], at: [6, 7] }, { key: 4, label: 'Drums', voices: 5, head: [3, 0x49], at: [0, 1, 2, 3, 4, 5, 6, 7, 8, 0x0a, 0x0c, 0x0d, 0x0e, 0x10, 0x15] },
];
export const LOW = 2, HIGH = 126; // the other numbers are events of their own
const COMMANDS = { 0x92: [1, 'Rhythm starts'], 0x93: [1, 'Rhythm stops'], 0x94: [2, 'Fill-in or ending'], 0x95: [1, 'Value that the program does not use'], 0x96: [1, 'State of the keyboard'], 0x97: [1, 'Chord mode'] };

const tickOf = (pos) => (pos >> 5) * 24 + (pos & 31), posOf = (t) => (Math.floor(t / 24) << 5) | (t % 24), isWait = (b) => (b & 0x18) === 0x18;
/** The bytes of a track as [{tick, bytes}, ...], null when they are no track. The end is not among them. */
export function readItems(d) {
  if ([0, 1, 2, 3].some((i) => d[i] !== 1)) return null;
  const out = []; let at = 4, half = 0, last = 0;
  while (at < d.length) {
    let b = d[at++]; while (isWait(b)) { half += ((b >> 5) << 3) | (b & 7); if (at >= d.length) return null; b = d[at++]; }
    const c = d[at]; if (c === undefined) return null; if (c === 1) return out;
    const n = c === 0xff ? (d[at + 1] < 0x40 ? 4 : 2 + (COMMANDS[d[at + 1]]?.[0] ?? NaN)) : c >= 0x80 ? 2 : 1; if (!(at + n <= d.length)) return null;
    last = Math.max(last, half * HALF_BAR + tickOf(b)); out.push({ tick: last, bytes: Array.from(d.slice(at, at + n)) }); at += n;
  }
  return null;
}
/** Items back to `size` bytes, as the unit writes them; null when they need more. */
export function writeItems(items, size) {
  const out = [1, 1, 1, 1]; let half = 0;
  for (const { tick, bytes } of items) { let n = Math.floor(tick / HALF_BAR) - half; half += n; for (; n > 0; n -= MOST) { const w = Math.min(MOST, n); out.push(((w >> 3) << 5) | 0x18 | (w & 7)); } out.push(posOf(tick % HALF_BAR), ...bytes); }
  if (!items.length) out.length = 0; else out.push(0, 1); return out.length > size - SPARE ? null : Uint8Array.from({ length: size }, (_, i) => out[i] ?? 1);
}

// ------------------------------------------------------------------ notes with a length, and the rest
const ALL_OFF = 0;
/** Items as what a list shows: {tick, note, vel, gate} for a note, {tick, bytes} for the rest. n and off keep the order of the items. */
export function toEvents(items) {
  const out = [], open = new Map(), end = items.at(-1)?.tick ?? 0, shut = (n, tick, off) => { const e = open.get(n); if (e) { e.gate = Math.max(1, tick - e.tick); e.off = off; e.offTick = tick; open.delete(n); } return !!e; };
  items.forEach(({ tick, bytes }, n) => {
    const [a, v] = bytes; if (bytes.length === 1 && a >= LOW && a <= HIGH && shut(a, tick, n)) return;
    if (bytes.length === 2 && (a & 127) >= LOW) { const note = a & 127, old = open.get(note); if (old) { old.gate = Math.max(1, tick - old.tick); old.off = null; } const e = { tick, note, vel: v & 127, flag: v & 128, gate: 1, n, off: null }; open.set(note, e); out.push(e); return; }
    out.push({ tick, bytes, n });
  });
  for (const e of open.values()) e.gate = Math.max(1, end - e.tick); // held to the end: no note off in the track
  return out;
}
/** Back to items. `was`: the events before the edit; what did not change keeps its place among the others, a note that changed gets its end written anew. */
export function toItems(events, was = []) {
  const same = new Map(was.filter((e) => e.note !== undefined).map((e) => [e.n, e])), list = [];
  events.forEach((e, i) => {
    const n = e.n ?? 1e6 + i; if (e.note === undefined) { list.push({ tick: e.tick, n, bytes: e.bytes }); return; }
    const o = same.get(e.n), kept = o && o.tick === e.tick && o.note === e.note && o.gate === e.gate; list.push({ tick: e.tick, n, bytes: [0x80 | e.note, (e.flag ?? 0x80) | (o?.vel === e.vel ? e.vel : Math.max(1, Math.min(127, e.vel)))] });
    if (kept && e.off === null) return; const next = Math.min(...events.filter((x) => x !== e && x.note === e.note && x.tick > e.tick).map((x) => x.tick)), at = e.tick + Math.max(1, e.gate); list.push({ tick: kept ? o.offTick : Math.min(at, next), n: kept ? e.off : -1, bytes: [e.note] });
  });
  return list.sort((a, b) => a.tick - b.tick || a.n - b.n).map(({ tick, bytes }) => ({ tick, bytes }));
}

// ------------------------------------------------------------------ the whole block of the sequencer
const place = (md, track) => { let at = 0; for (const [n, size] of md.sequencer) { if (n === track + 1) return { at, size }; at += size; } return null; };
export const tracksOf = (md) => TRACKS.filter((t) => place(md, t.key));
export const roomOf = (md, track) => place(md, track).size - SPARE;
export const FLAG_AT = 4; // a byte a track in the first part. Bit 7: it starts the rhythm. Bit 6: entered step by step. Bits 4-5 (Accomp): the chord mode while it was recorded
export function trackOf(md, d, track) { const { at, size } = place(md, track); return readItems(d.slice(at, at + size)); }
/** The block with a track replaced; null when the track has no room for the items. */
export function withTrack(md, d, track, items) { const { at, size } = place(md, track), t = writeItems(items, size); if (!t) return null; const c = Uint8Array.from(d); c.set(t, at); if (!items.length) c[FLAG_AT + track] = 0; return c; }
export const usedBy = (items) => { let n = items.length ? 6 : 0, half = 0; for (const { tick, bytes } of items) { const h = Math.floor(tick / HALF_BAR); n += Math.ceil((h - half) / MOST) + 1 + bytes.length; half = h; } return n; };
/** What the unit writes in front of a recording: the sound and volume bytes of the part. */
export const headOf = (track) => { const [n, v] = TRACKS[track].head; return [{ tick: 0, bytes: [0xff, n, 0, v] }, { tick: 0, bytes: [0xff, 0x96, track === 3 ? 0x88 : track === 4 ? 0x0a : 8] }]; };

// ------------------------------------------------------------------ settings in a track
const RHYTHM = { key: 'rhythm', label: 'Rhythm', offset: 0x0d, mask: 0xbf }, USER = { key: 'userRhythm', label: 'User rhythm', offset: 0x10, mask: 15 };
/** The settings that tracks hold: panel settings with the bits that belong to them. */
export function trackSettings(md) {
  const at = new Set(TRACKS.at(-1).at), out = [];
  for (const p of panelParams(md)) {
    if (!at.has(p.offset) || (p.offset === 0x15 && md.key !== 'ax7')) continue; // (the AX5 and the AX3 do not act on a reverb in a track)
    if (p.key === 'rhythm') { const options = p.options.filter(([v]) => v < 20); out.push({ ...RHYTHM, options: [...options, ...(md.rhythms ? [[20, 'User']] : [])], get: (d) => (d[0x0d] & 0x80 ? 20 : p.get(d)), set: (d, v) => { if (v === 20) d[0x0d] = 0x80; else { d[0x0d] = 0; p.set(d, v); } } }); if (md.rhythms) out.push({ ...USER, options: upTo(md.rhythms).map((i) => [i, String(i + 1)]), get: (d) => Math.min(md.rhythms - 1, d[0x10] & 15), set: (d, v) => { d[0x10] = v; } }); continue; }
    const options = p.options ?? upTo(p.max - p.min + 1).map((i) => [p.min + i, p.format?.(p.min + i) ?? String(p.min + i)]), base = new Uint8Array(64); let mask = 0; if (/Sound$/.test(p.key)) mask = 0x3f; else for (const [v] of options) { const d = Uint8Array.from(base); p.set(d, v); mask |= d[p.offset]; }
    const part = TRACKS[p.offset >> 1]?.label, label = p.offset < 9 && !p.label.startsWith(part) ? `${part} ${p.label.toLowerCase()}` : p.label;
    out.push({ key: p.key, label, offset: p.offset, mask, options, get: p.get, set: p.set });
  }
  return out;
}
const block = (s, v) => { const d = new Uint8Array(64); if (s) s.set(d, v); return d; };
/** The event bytes that set `s` to `v`. */
export const settingBytes = (s, v) => [0xff, s.offset, s.mask, block(s, v)[s.offset] & s.mask];
/** The settings that an event changes, with their values: [{s, value}]. A mask of 0 (the start of a recording) stands for the whole byte. */
export function settingsIn(list, bytes) { if (bytes[0] !== 0xff || bytes[1] >= 0x40) return []; const [, n, m, v] = bytes, mask = m || 0xff; return list.filter((s) => s.offset === n && s.mask & mask).map((s) => { const d = new Uint8Array(64); d[n] = v & s.mask; return { s, value: s.get(d) }; }); }
/** The same event with setting s at another value: the other bits stay. */
export function withSetting(bytes, s, v) { const c = [...bytes]; c[3] = (c[3] & ~s.mask & 255) | (block(s, v)[s.offset] & s.mask); return c; }
const chordModes = { 0: 'Off', 1: 'One finger', 2: 'Fingered' };
/** An event that is not a note in words. */
export function wordsFor(list, bytes) {
  const [a, n, v] = bytes; if (a === ALL_OFF) return 'All notes off'; if (a === 0x7f) return 'Back to the start'; if (a === 0x80) return `Pitch bend ${n - 64}`; if (a === 0x81) return `Modulation ${n}`; if (a !== 0xff) return `End of note ${a}`;
  if (n === 0x97) return `Chord mode: ${chordModes[v & 3] ?? v & 3}`; if (COMMANDS[n]) return `${COMMANDS[n][1]} (${bytes.slice(2).join(', ')})`;
  const s = settingsIn(list, bytes); return s.length ? s.map(({ s: x, value }) => `${x.label}: ${x.options.find(([o]) => o === value)?.[1] ?? value}`).join(', ') : n === 9 ? 'Parts on the keyboard' : `Setting ${n}: ${bytes[3]}`;
}

/** All tracks as a MIDI file: notes, pitch bend and modulation, each track on the channel of its part. */
export function toSmf(md, d, channels) {
  return writeSmf({ ppq: PPQ, tracks: tracksOf(md).map(({ key, label }) => {
    const c = channels[key], items = trackOf(md, d, key) ?? [], events = toEvents(items).flatMap((e) => (e.note !== undefined ? [{ tick: e.tick, bytes: [0x90 | c, e.note, Math.max(1, e.vel)] }, { tick: e.tick + e.gate, bytes: [0x80 | c, e.note, 64] }] : e.bytes[0] === 0x80 ? [{ tick: e.tick, bytes: [0xe0 | c, 0, e.bytes[1]] }] : e.bytes[0] === 0x81 ? [{ tick: e.tick, bytes: [0xb0 | c, 1, e.bytes[1]] }] : []));
    return { name: label, events: events.sort((a, b) => a.tick - b.tick || (a.bytes[0] >> 4) - (b.bytes[0] >> 4)), end: Math.max(0, ...events.map((e) => e.tick)) };
  }) });
}
