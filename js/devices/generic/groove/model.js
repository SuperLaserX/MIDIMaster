// The groovebox model shared by every groove page (intdocs/GROOVEBOX_CONTROLS.md): plain objects that a device's
// codec makes from its bytes and back, and pure helpers on them. Nothing here knows a device.
//
//   pattern = {
//     name, ppq,                    ticks a quarter note, as the device counts
//     length,                       ticks
//     timeSig: [4, 4], tempo,       tempo in BPM (a number; the device's own text comes from its codec)
//     swing,                        0.5 (straight) .. 0.75: where the second of two steps falls (quantize)
//     parts: [{ key, label, kind: 'drum' | 'melodic' | 'step', channel (0-15), mute, solo, sound, kit, ... }],
//     events: [{ part, tick, note, vel, gate, ... }      a note (gate in ticks)
//              | { part, tick, ctl, value, ... }],       a knob / controller movement (ctl: a key or a CC number)
//     drumKit,                      a named drum kit it plays with: { id, name, bytes } (groove/kits.js; set by the
//                                   pages, sent by the device's preview)
//     ...                           any other field a device keeps (left as it is by every helper)
//   }
//   kit  = { key, label, map: [{ note, sound, pad, label }] }   which note plays which sound, from the device
//   song = { name, loop, steps: [{ pattern, repeats, tempo?, mutes?: [part key], ... }] }
//
// Every helper returns new objects and copies the fields it does not know (room for per-step locks, conditions,
// ratchets, per-part lengths... that newer boxes add). Times are ticks of the pattern's own ppq.

import { writeSmf } from '../../../core/midi/smf.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const isNote = (e) => e.note !== undefined && e.ctl === undefined;
export const isCtl = (e) => e.ctl !== undefined;

/**
 * A time signature as a MIDI file can say it: the denominator must be a power of two, so 6/6 becomes 4/4 and 9/12 becomes
 * 3/4 (the same bar length); exact is false when no such signature exists (5/6: the nearest, bar lines will differ).
 */
export function midiTimeSig([n, d] = [4, 4]) {
  if (Number.isInteger(Math.log2(d))) return { sig: [n, d], exact: true };
  for (const e of [4, 8, 16, 32]) if (Number.isInteger((n * e) / d)) return { sig: [(n * e) / d, e], exact: true };
  return { sig: [Math.max(1, Math.round((n * 8) / d)), 8], exact: false };
}
/** The ticks of one bar. */
export const barTicks = (p) => Math.round(p.ppq * 4 * (p.timeSig?.[0] ?? 4) / (p.timeSig?.[1] ?? 4));

/** An empty pattern. */
export function emptyPattern({ name = '', ppq = 96, bars = 1, timeSig = [4, 4], tempo = 120, swing = 0.5, parts = [] } = {}) {
  const p = { name, ppq, timeSig: [...timeSig], tempo, swing, parts: parts.map((x) => ({ ...x })), events: [] };
  p.length = barTicks(p) * bars;
  return p;
}

/** Events in time order (notes before controllers at one tick, then by part order and note). */
export function sortEvents(p) {
  const order = new Map(p.parts.map((x, i) => [x.key, i]));
  const ev = [...p.events].sort((a, b) => a.tick - b.tick || (order.get(a.part) ?? 99) - (order.get(b.part) ?? 99)
    || (isCtl(a) - isCtl(b)) || (a.note ?? 0) - (b.note ?? 0));
  return { ...p, events: ev };
}

/** A part's events. */
export const partEvents = (p, part) => p.events.filter((e) => e.part === part);

/** The tick of grid column `col` at `grid` ticks a step, with swing (0.5 straight .. 0.75): odd steps move late. */
export function swingTick(col, grid, swing = 0.5) {
  const pair = Math.floor(col / 2) * 2 * grid;
  return col % 2 ? pair + Math.round(2 * grid * clamp(swing, 0.5, 0.75)) : pair;
}

/** The grid column a tick falls in (nearest, swing included) and its offset from that column. */
export function cellOf(tick, grid, swing = 0.5) {
  let col = Math.round(tick / grid);
  let best = col, dist = Infinity;
  for (const c of [col - 1, col, col + 1]) {
    if (c < 0) continue;
    const d = Math.abs(tick - swingTick(c, grid, swing));
    if (d < dist) { dist = d; best = c; }
  }
  col = best;
  return { col, offset: tick - swingTick(col, grid, swing) };
}

/**
 * A drum (or step) row as grid cells: for `note` of `part`, `cols` columns of `grid` ticks; each cell lists the events
 * in it ({ event, offset }: offset = its micro-timing off the column). Notes between columns stay in the nearest cell.
 */
export function rowCells(p, part, note, grid, cols, swing = p.swing ?? 0.5) {
  const cells = Array.from({ length: cols }, () => []);
  for (const e of p.events) {
    if (e.part !== part || !isNote(e) || e.note !== note) continue;
    const { col, offset } = cellOf(e.tick, grid, swing);
    if (col < cols) cells[col].push({ event: e, offset });
  }
  return cells;
}

/**
 * Turn a cell on or off: on adds a note at the column's tick (vel, gate given or the part's defaults); off removes
 * every note of that cell. Other events are untouched (notes between columns too).
 */
export function setCell(p, { part, note, col, grid, on, vel = 100, gate, swing = p.swing ?? 0.5 }) {
  const keep = p.events.filter((e) => !(e.part === part && isNote(e) && e.note === note && cellOf(e.tick, grid, swing).col === col));
  const events = on ? [...keep, { part, tick: swingTick(col, grid, swing), note, vel, gate: gate ?? Math.max(1, Math.round(grid / 2)) }] : keep;
  return sortEvents({ ...p, events });
}

/** Quantize notes (of `parts`, or all) to a grid: each moves `strength` (0-1) of the way to its swung column. */
export function quantize(p, { grid, strength = 1, swing = p.swing ?? 0.5, parts = null } = {}) {
  const events = p.events.map((e) => {
    if (!isNote(e) || (parts && !parts.includes(e.part))) return e;
    const { offset } = cellOf(e.tick, grid, swing);
    return { ...e, tick: Math.max(0, e.tick - Math.round(offset * strength)) };
  });
  return sortEvents({ ...p, events });
}

/** Events of a tick range [t0, t1) of a part (all parts when part is null), moved to start at 0. */
export function copyRange(p, part, t0, t1) {
  return p.events.filter((e) => (part == null || e.part === part) && e.tick >= t0 && e.tick < t1).map((e) => ({ ...e, tick: e.tick - t0 }));
}

/** Remove a range's events (part null: all parts). */
export function clearRange(p, part, t0, t1) {
  return { ...p, events: p.events.filter((e) => !((part == null || e.part === part) && e.tick >= t0 && e.tick < t1)) };
}

/** Put events (from copyRange) at tick t, replacing what the range held when `replace`. */
export function pasteRange(p, part, t, events, { replace = true, span = null } = {}) {
  const len = span ?? (events.length ? Math.max(...events.map((e) => e.tick)) + 1 : 0);
  const base = replace ? clearRange(p, part, t, t + len) : p;
  const add = events.map((e) => ({ ...e, part: part ?? e.part, tick: e.tick + t })).filter((e) => e.tick < p.length);
  return sortEvents({ ...base, events: [...base.events, ...add] });
}

/** Insert `ticks` of silence at t (the pattern grows) or delete [t, t + ticks) (it shrinks). */
export function insertTime(p, t, ticks) {
  return { ...p, length: p.length + ticks, events: p.events.map((e) => (e.tick >= t ? { ...e, tick: e.tick + ticks } : e)) };
}
export function deleteTime(p, t, ticks) {
  const events = p.events.filter((e) => e.tick < t || e.tick >= t + ticks).map((e) => (e.tick >= t + ticks ? { ...e, tick: e.tick - ticks } : e));
  return { ...p, length: Math.max(0, p.length - ticks), events };
}

/**
 * A window of a long pattern (a few bars of a song): the events starting in [t0, t1), moved to start at 0, and the
 * window's length. Notes keep their gate (one may sound past the window). Edit it, then put it back with mergeWindow.
 */
export function windowOf(p, t0, t1) {
  return { ...p, length: Math.max(1, t1 - t0), events: p.events.filter((e) => e.tick >= t0 && e.tick < t1).map((e) => ({ ...e, tick: e.tick - t0 })) };
}

/** An edited window (from windowOf) put back into `p`: the events of [t0, t1) replaced by the window's, moved back. */
export function mergeWindow(p, t0, t1, w) {
  const keep = p.events.filter((e) => e.tick < t0 || e.tick >= t1);
  const add = w.events.filter((e) => e.tick >= 0 && e.tick < t1 - t0).map((e) => ({ ...e, tick: e.tick + t0 }));
  return sortEvents({ ...p, events: [...keep, ...add] });
}

/**
 * A pattern whose parts may be shorter than it (lengthOf(part) -> ticks): their events repeated up to its end, as they
 * are heard in one pass (a note ends where its part starts again).
 */
export function lapped(p, lengthOf) {
  const lens = new Map(p.parts.map((x) => [x.key, lengthOf?.(x) ?? 0])), out = [];
  for (const e of p.events) {
    const L = lens.get(e.part);
    if (!(L > 0 && L < p.length)) { out.push(e); continue; }
    if (e.tick >= L) continue;
    for (let t = 0; t + e.tick < p.length; t += L) out.push({ ...e, tick: t + e.tick, ...(isNote(e) ? { gate: Math.max(1, Math.min(e.gate ?? 1, L - e.tick)) } : {}) });
  }
  return sortEvents({ ...p, events: out });
}

/** Transpose notes of melodic parts (drum parts are left: their notes are sounds). */
export function transpose(p, semis, parts = null) {
  const drum = new Set(p.parts.filter((x) => x.kind === 'drum').map((x) => x.key));
  return { ...p, events: p.events.map((e) => (isNote(e) && !drum.has(e.part) && (!parts || parts.includes(e.part)) ? { ...e, note: clamp(e.note + semis, 0, 127) } : e)) };
}

// ---- General MIDI drum notes ------------------------------------------------------------------------------------

/** The General MIDI percussion key map (notes 35-81). */
export const GM_DRUMS = {
  35: 'Acoustic Bass Drum', 36: 'Bass Drum 1', 37: 'Side Stick', 38: 'Acoustic Snare', 39: 'Hand Clap', 40: 'Electric Snare',
  41: 'Low Floor Tom', 42: 'Closed Hi-Hat', 43: 'High Floor Tom', 44: 'Pedal Hi-Hat', 45: 'Low Tom', 46: 'Open Hi-Hat',
  47: 'Low-Mid Tom', 48: 'Hi-Mid Tom', 49: 'Crash Cymbal 1', 50: 'High Tom', 51: 'Ride Cymbal 1', 52: 'Chinese Cymbal',
  53: 'Ride Bell', 54: 'Tambourine', 55: 'Splash Cymbal', 56: 'Cowbell', 57: 'Crash Cymbal 2', 58: 'Vibraslap',
  59: 'Ride Cymbal 2', 60: 'Hi Bongo', 61: 'Low Bongo', 62: 'Mute Hi Conga', 63: 'Open Hi Conga', 64: 'Low Conga',
  65: 'High Timbale', 66: 'Low Timbale', 67: 'High Agogo', 68: 'Low Agogo', 69: 'Cabasa', 70: 'Maracas',
  71: 'Short Whistle', 72: 'Long Whistle', 73: 'Short Guiro', 74: 'Long Guiro', 75: 'Claves', 76: 'Hi Wood Block',
  77: 'Low Wood Block', 78: 'Mute Cuica', 79: 'Open Cuica', 80: 'Mute Triangle', 81: 'Open Triangle',
};

// Sound names to GM notes: the first rule whose pattern matches the sound's name wins (most specific first).
const GM_RULES = [
  [/(open|op\.?|o\.?)\s*(hi.?hat|hh|hat)|\bohh?\b/i, 46], [/(pedal|ped\.?|p\.?)\s*(hi.?hat|hh|hat)|\bphh?\b/i, 44],
  [/(closed|cl\.?|c\.?)\s*(hi.?hat|hh|hat)|\bchh?\b|hi.?hat|\bhh\b/i, 42],
  [/side.?stick|rim/i, 37], [/clap/i, 39], [/brush/i, 38],
  [/(snare|\bsd\b).*(2|elec|tight|gated)|e\.?\s*snare/i, 40], [/snare|\bsd\b/i, 38],
  [/(kick|bass.?drum|\bbd\b).*(1|hard|deep)|^kick$/i, 36], [/kick|bass.?drum|\bbd\b/i, 36],
  [/(hi|high).*floor.*tom/i, 43], [/(low|lo).*floor.*tom|floor.*tom/i, 41],
  [/(low|lo).?mid.*tom|mid.?(low|lo).*tom/i, 47], [/(hi|high).?mid.*tom|mid.?(hi|high).*tom/i, 48], [/mid.*tom|tom.*mid/i, 47],
  [/(hi|high).*tom|tom.*(hi|high)/i, 50], [/(low|lo).*tom|tom.*(low|lo)/i, 45], [/tom/i, 45],
  [/china/i, 52], [/splash/i, 55], [/ride.*(bell|cup)|bell.*ride/i, 53], [/ride.*2/i, 59], [/ride/i, 51],
  [/crash.*2/i, 57], [/crash|cymbal|\bcym\b/i, 49],
  [/tamb/i, 54], [/cow.?bell/i, 56], [/vibra.?slap/i, 58],
  [/(hi|high).*bongo/i, 60], [/(low|lo).*bongo|bongo/i, 61],
  [/mute.*(hi|high)?.*conga|conga.*mute/i, 62], [/(hi|high|open).*conga/i, 63], [/conga/i, 64],
  [/(hi|high).*timbale|timbale.*(hi|high)/i, 65], [/timbale/i, 66], [/(hi|high).*agogo/i, 67], [/agogo/i, 68],
  [/cabasa/i, 69], [/maraca|shaker/i, 70], [/short.*whistle/i, 71], [/whistle/i, 72],
  [/short.*guiro/i, 73], [/guiro/i, 74], [/clave/i, 75], [/(hi|high).*(wood.?block|block)/i, 76], [/wood.?block|block/i, 77],
  [/mute.*cuica/i, 78], [/cuica/i, 79], [/mute.*triangle/i, 80], [/triangle/i, 81],
];

/** The GM drum note a sound name matches, or null. */
export function gmNoteOf(name) {
  const t = String(name ?? '').trim();
  if (!t) return null;
  for (const [re, n] of GM_RULES) if (re.test(t)) return n;
  return null;
}

/**
 * A kit's notes matched to GM drum notes by their sound names: { toGm: Map(device note -> GM note), fromGm: Map(GM note
 * -> device note: the first map entry that matches), unmatched: [map entries without a GM note] }.
 */
export function gmTable(kit) {
  const toGm = new Map(), fromGm = new Map(), unmatched = [];
  for (const m of kit?.map ?? []) {
    const g = gmNoteOf(m.sound) ?? gmNoteOf(m.label);
    if (g == null) { unmatched.push(m); continue; }
    toGm.set(m.note, g);
    if (!fromGm.has(g)) fromGm.set(g, m.note);
  }
  return { toGm, fromGm, unmatched };
}

// ---- Standard MIDI files ----------------------------------------------------------------------------------------

const u16 = (b, i) => (b[i] << 8) | b[i + 1];
const u32 = (b, i) => ((b[i] << 24) >>> 0) + (b[i + 1] << 16) + (b[i + 2] << 8) + b[i + 3];
function varLen(b, i) { let v = 0, c; do { c = b[i++]; v = (v << 7) | (c & 0x7f); } while (c & 0x80 && i < b.length); return [v, i]; }

/**
 * A Standard MIDI File read in ticks: { ppq, tempo (BPM, the first), timeSig, tracks: [{ name, events: [{ tick,
 * channel, note, vel, gate, offVel } | { tick, channel, cc, value }] }] } (a note's off found by note and channel;
 * offVel: the velocity of its note-off message 8n, none when it ended with a note-on of velocity 0).
 */
export function readSmfTicks(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
  if (b.length < 14 || String.fromCharCode(...b.subarray(0, 4)) !== 'MThd') return null;
  const ntr = u16(b, 10), ppq = u16(b, 12) & 0x7fff || 96;
  const out = { ppq, tempo: 120, timeSig: [4, 4], tracks: [] };
  let tempoSet = false, sigSet = false;
  let p = 8 + u32(b, 4);
  for (let t = 0; t < ntr && p + 8 <= b.length; t++) {
    const len = u32(b, p + 4), end = Math.min(b.length, p + 8 + len);
    const isTrk = String.fromCharCode(...b.subarray(p, p + 4)) === 'MTrk';
    const track = { name: '', events: [] };
    const open = new Map();
    let q = p + 8, tick = 0, status = 0;
    while (isTrk && q < end) {
      let dt; [dt, q] = varLen(b, q); tick += dt;
      let s = b[q];
      if (s & 0x80) q++; else s = status;
      if (s === 0xf0 || s === 0xf7) { let n; [n, q] = varLen(b, q); q += n; continue; }
      if (s === 0xff) {
        const type = b[q++]; let n; [n, q] = varLen(b, q);
        if (type === 0x03) track.name = String.fromCharCode(...b.subarray(q, q + n));
        if (type === 0x51 && n === 3 && !tempoSet) { out.tempo = Math.round(6e9 / ((b[q] << 16) | (b[q + 1] << 8) | b[q + 2])) / 100; tempoSet = true; }
        if (type === 0x58 && n >= 2 && !sigSet) { out.timeSig = [b[q], 1 << b[q + 1]]; sigSet = true; }
        q += n; continue;
      }
      status = s;
      const hi = s & 0xf0, ch = s & 15, a = b[q], v = b[q + 1];
      q += hi === 0xc0 || hi === 0xd0 ? 1 : 2;
      if (hi === 0x90 && v > 0) {
        const e = { tick, channel: ch, note: a, vel: v, gate: 0 };
        track.events.push(e);
        const k = ch * 128 + a;
        if (!open.has(k)) open.set(k, []);
        open.get(k).push(e);
      } else if (hi === 0x80 || (hi === 0x90 && v === 0)) {
        const e = open.get(ch * 128 + a)?.shift();
        if (e) { e.gate = Math.max(1, tick - e.tick); if (hi === 0x80) e.offVel = v; }
      } else if (hi === 0xb0) track.events.push({ tick, channel: ch, cc: a, value: v });
    }
    for (const list of open.values()) for (const e of list) e.gate = Math.max(1, tick - e.tick);
    if (isTrk) out.tracks.push(track);
    p = end;
  }
  return out;
}

/**
 * A pattern as a Standard MIDI File: one track per part with events, on the part's channel (a note's off with its
 * offVel, else velocity 0); knob events as control changes where `cc(part, ctl)` gives a number (a numeric ctl is a
 * CC already). opts.gm: drum parts' notes translated
 * to GM drum notes by `kits[part.kit]` (gmTable); notes that cannot be matched keep the device's note and are reported.
 * opts.sysex: SysEx messages the file sends first (a named drum kit, groove/kits.js: a DAW or sequencer playing the file
 * makes the kit again), at tick 0 in a first track of their own (opts.sysexName, default 'SysEx').
 * Returns { bytes, report: [text] }.
 */
export function patternToSmf(p, { kits = {}, gm = false, cc = null, skipMuted = false, extraTicks = 0, songTempos = null, sysex = null, sysexName = 'SysEx' } = {}) {
  const report = [];
  const tracks = [];
  const tables = {};
  for (const part of p.parts) {
    if (skipMuted && part.mute) continue;
    const evs = partEvents(p, part.key);
    if (!evs.length) continue;
    const ch = clamp(part.channel ?? 0, 0, 15);
    const events = [];
    let table = null;
    if (gm && part.kind === 'drum') {
      table = tables[part.kit] ?? (tables[part.kit] = gmTable(kits[part.kit]));
      if (!kits[part.kit]) report.push(`Part ${part.label ?? part.key}: no note map for its kit; notes kept as they are.`);
    }
    const missed = new Set();
    let ctlSkipped = 0;
    for (const e of evs) {
      if (isNote(e)) {
        let n = e.note;
        if (table) { const g = table.toGm.get(n); if (g == null) missed.add(n); else n = g; }
        const vel = clamp(Math.round(e.vel ?? 100), 1, 127);
        events.push({ tick: e.tick, bytes: [0x90 | ch, n, vel] });
        // the note-off velocity a device keeps with the note (e.offVel, e.g. the MC-303's), else 0
        events.push({ tick: e.tick + Math.max(1, e.gate ?? 1), bytes: [0x80 | ch, n, clamp(Math.round(e.offVel ?? 0), 0, 127)], off: true });
      } else if (isCtl(e)) {
        const num = typeof e.ctl === 'number' ? e.ctl : cc?.(part, e.ctl);
        if (num == null || num < 0 || num > 127) { ctlSkipped++; continue; }
        events.push({ tick: e.tick, bytes: [0xb0 | ch, num, clamp(Math.round(e.value), 0, 127)] });
      }
    }
    if (missed.size) {
      const map = kits[part.kit]?.map ?? [];
      const names = [...missed].sort((a, b) => a - b).map((n) => { const m = map.find((x) => x.note === n); return m ? `${n} ${m.label ?? m.sound ?? ''}`.trim() : String(n); });
      report.push(`Part ${part.label ?? part.key}: no General MIDI drum for ${names.join(', ')}; kept as the notes of the unit.`);
    }
    if (ctlSkipped) report.push(`Part ${part.label ?? part.key}: ${ctlSkipped} knob events have no MIDI controller and were left out.`);
    // an off before an on at one tick: offs first, so a repeated note is not cut
    events.sort((a, b) => a.tick - b.tick || (b.off ? 1 : 0) - (a.off ? 1 : 0));
    tracks.push({ name: part.label ?? String(part.key), events: events.map(({ tick, bytes }) => ({ tick, bytes })), end: p.length + extraTicks });
  }
  if (!tracks.length) tracks.push({ name: p.name || 'Pattern', events: [], end: p.length });
  // SysEx sent first (F0 <length> <data after F0>), in the order given
  if (sysex?.length) tracks.unshift({ name: sysexName, events: sysex.map((m) => ({ tick: 0, bytes: [0xf0, ...vlq(m.length - 1), ...Array.from(m).slice(1)] })), end: p.length + extraTicks });
  const { sig: [n, d], exact } = midiTimeSig(p.timeSig ?? [4, 4]);
  if (!exact) report.push(`A MIDI file cannot hold ${p.timeSig.join('/')}: it says ${n}/${d}, so its bar lines differ. The notes are right.`);
  tracks[0].events.unshift({ tick: 0, bytes: [0xff, 0x58, 0x04, n, Math.round(Math.log2(d)), 24, 8] });
  for (const [tick, bpm] of songTempos ?? []) if (tick > 0) tracks[0].events.push({ tick, bytes: tempoMeta(bpm) });
  const bytes = writeSmf({ ppq: p.ppq, tempo: Math.round(6e7 / (p.tempo || 120)), tracks });
  return { bytes, report };
}

const vlq = (v) => { const out = [v & 0x7f]; while ((v >>= 7)) out.unshift((v & 0x7f) | 0x80); return out; };
const tempoMeta = (bpm) => { const us = Math.round(6e7 / bpm); return [0xff, 0x51, 0x03, (us >> 16) & 255, (us >> 8) & 255, us & 255]; };

/**
 * A Standard MIDI File into a pattern for a device: notes on a part's channel go to that part (channelMap: channel ->
 * part key, default by the parts' channels), times scaled to the pattern's ppq and moved to the device's `grid`
 * (limits.grid ticks; 1 = as is), notes past `limits.length` / outside a part's `range` / over `limits.maxEvents`
 * left out; a note-off velocity kept as offVel; control changes kept as knob events only where `ctlOf(part, cc)` names
 * them. opts.gm: drum parts' GM notes
 * become the kit's notes (gmTable), unmatched ones reported and kept. Returns { pattern, report: [text] }.
 */
export function smfToPattern(bytes, base, { channelMap = null, limits = {}, kits = {}, gm = false, ctlOf = null } = {}) {
  const f = readSmfTicks(bytes);
  if (!f) return { pattern: base, report: ['Not a MIDI file.'] };
  const report = [];
  const byCh = new Map();
  for (const part of base.parts) if (part.channel != null && !byCh.has(part.channel)) byCh.set(part.channel, part);
  if (channelMap) for (const [ch, key] of Object.entries(channelMap)) byCh.set(Number(ch), base.parts.find((x) => x.key === key));
  const scale = base.ppq / f.ppq;
  const grid = Math.max(1, limits.grid ?? 1);
  const length = limits.length ?? base.length;
  const events = [];
  const counts = { noPart: new Set(), late: 0, range: 0, moved: 0, gmMissed: new Map(), ctl: 0, vel: 0 };
  const tables = {};
  for (const tr of f.tracks) {
    for (const e of tr.events) {
      const part = byCh.get(e.channel);
      if (!part) { counts.noPart.add(e.channel + 1); continue; }
      const exact = e.tick * scale;
      const tick = Math.round(exact / grid) * grid;
      if (Math.abs(tick - exact) > 0.5) counts.moved++;
      if (tick >= length) { counts.late++; continue; }
      if (e.cc !== undefined) {
        const ctl = ctlOf?.(part, e.cc);
        if (ctl == null) { counts.ctl++; continue; }
        events.push({ part: part.key, tick, ctl, value: e.value });
        continue;
      }
      let note = e.note;
      if (gm && part.kind === 'drum') {
        const t = tables[part.kit] ?? (tables[part.kit] = gmTable(kits[part.kit]));
        const dn = t.fromGm.get(note);
        if (dn == null) counts.gmMissed.set(note, (counts.gmMissed.get(note) ?? 0) + 1); else note = dn;
      }
      const [lo, hi] = part.range ?? limits.range ?? [0, 127];
      if (note < lo || note > hi) { counts.range++; continue; }
      let vel = e.vel;
      const [vlo, vhi] = limits.velocity ?? [1, 127];
      if (vel < vlo || vel > vhi) { counts.vel++; vel = clamp(vel, vlo, vhi); }
      const gate = Math.max(1, Math.round((e.gate * scale) / Math.max(1, limits.gateGrid ?? 1)) * Math.max(1, limits.gateGrid ?? 1));
      events.push({ part: part.key, tick, note, vel, gate: limits.maxGate ? Math.min(gate, limits.maxGate) : gate, ...(e.offVel != null ? { offVel: e.offVel } : {}) });
    }
  }
  let kept = events;
  if (limits.maxEvents && events.length > limits.maxEvents) {
    report.push(`${events.length - limits.maxEvents} events past the unit's limit of ${limits.maxEvents} were left out.`);
    kept = sortEvents({ ...base, events }).events.slice(0, limits.maxEvents);
  }
  if (counts.noPart.size) report.push(`Channels ${[...counts.noPart].sort((a, b) => a - b).join(', ')} have no part here; their notes were left out.`);
  if (counts.late) report.push(`${counts.late} events after the pattern's end were left out.`);
  if (counts.range) report.push(`${counts.range} notes outside a part's range were left out.`);
  if (counts.moved) report.push(`${counts.moved} events were moved to the unit's timing grid.`);
  if (counts.vel) report.push(`${counts.vel} velocities were brought into the unit's range.`);
  if (counts.ctl) report.push(`${counts.ctl} control changes have no knob on the unit and were left out.`);
  if (counts.gmMissed.size) report.push(`No sound in the kit for General MIDI drum notes ${[...counts.gmMissed.keys()].sort((a, b) => a - b).map((n) => `${n} (${GM_DRUMS[n] ?? '?'})`).join(', ')}; kept as they are.`);
  const pattern = sortEvents({ ...base, tempo: f.tempo || base.tempo, events: kept });
  return { pattern, report };
}

/**
 * The patterns a song's steps play, one per step (null where getPattern has none): getPattern(step.pattern), as
 * stepPattern(step, pattern, prev) changes it for that step (the SR-16's fills; prev = { step, pattern } of the step
 * before, its pattern unchanged; null for the first step).
 */
export function songStepPatterns(song, getPattern, stepPattern = null) {
  let prev = null;
  return (song.steps ?? []).map((step) => {
    const pattern = getPattern(step.pattern) ?? null;
    const plays = pattern && stepPattern ? stepPattern(step, pattern, prev) : pattern;
    prev = { step, pattern };
    return plays;
  });
}

/**
 * A song as one pattern: each step's pattern (getPattern(step.pattern) -> pattern) repeated, its muted parts left
 * out; opts.stepPattern as in songStepPatterns; tempo changes collected as [[tick, bpm]]. All patterns are scaled to the first one's ppq.
 */
export function flattenSong(song, getPattern, opts = {}) {
  const plays = songStepPatterns(song, getPattern, opts.stepPattern);
  let at = 0, first = null;
  const events = [], tempos = [];
  for (const [n, step] of (song.steps ?? []).entries()) {
    const p = plays[n];
    if (!p) continue;
    first ??= p;
    const scale = first.ppq / p.ppq;
    const muted = new Set(step.mutes ?? []);
    const bpm = step.tempo ?? p.tempo;
    if (bpm && (!tempos.length || tempos[tempos.length - 1][1] !== bpm)) tempos.push([at, bpm]);
    for (let r = 0; r < Math.max(1, step.repeats ?? 1); r++) {
      for (const e of p.events) if (!muted.has(e.part)) events.push({ ...e, tick: at + Math.round(e.tick * scale), ...(e.gate ? { gate: Math.max(1, Math.round(e.gate * scale)) } : {}) });
      at += Math.round(p.length * scale);
    }
  }
  if (!first) return { pattern: emptyPattern({ name: song.name ?? '' }), tempos: [] };
  return { pattern: sortEvents({ ...first, name: song.name ?? first.name, length: at, events, tempo: tempos[0]?.[1] ?? first.tempo }), tempos };
}

/** A song as a Standard MIDI File (flattened, with its tempo changes). */
export function songToSmf(song, getPattern, { stepPattern = null, ...opts } = {}) {
  const { pattern, tempos } = flattenSong(song, getPattern, { stepPattern });
  return patternToSmf(pattern, { ...opts, songTempos: tempos });
}
