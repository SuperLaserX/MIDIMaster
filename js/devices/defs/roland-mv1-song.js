// Roland MV-1: the song (which sections play, in order, each with a key shift) and a section as one pattern.
// Checked on the unit (docs/devices/roland-mv1.md 4.6). The unit takes no negative values over MIDI, and an empty
// position is one (-1): a song can change and grow from here but not get shorter, and a key can only go up. So every
// position added is announced first (added()). Used by roland-mv1.js.

import { sortEvents } from '../generic/groove/model.js';

export const POSITIONS = 99;
export const EMPTY = 0x7f;
const CHUNK = 16; // positions asked at once: the unit takes about 65 ms for each
const signed = (b) => (b > 63 ? b - 128 : b);

/** Part of the song as a layout for Z.read / the simulator: n positions from `from`, addresses from the first position's. */
export function songLayout(from, n) {
  return { kind: 'song', size: 2 * n, request: 2 * n + 126, blocks: Array.from({ length: n }, (_, i) => ({ key: 'pos', part: from + i, addr: (from + i) * 128, off: 2 * i, size: 2 })) };
}
/** Read the positions up to the first empty one. read(layout) -> bytes. */
export async function readSteps(read) {
  const steps = [];
  for (let at = 0; at < POSITIONS; at += CHUNK) {
    const n = Math.min(CHUNK, POSITIONS - at);
    const d = await read({ ...songLayout(at, n), requests: [[at * 128, 2 * n + 126]] });
    for (let i = 0; i < n; i++) { if (d[2 * i] === EMPTY) return steps; steps.push({ pattern: d[2 * i], repeats: 1, key: signed(d[2 * i + 1]) }); }
  }
  return steps;
}
const same = (a, b) => !!a && !!b && a.pattern === b.pattern && (a.key ?? 0) === (b.key ?? 0);
/** What to write to turn the unit's steps into these: [[position, [section, key]]]; throws when the unit cannot take it. */
export function songChanges(steps, held) {
  if (steps.length < held.length) throw new Error(`The MV-1 cannot empty a position over MIDI. Empty the positions after ${steps.length} on the MV-1, then press Get. Nothing was sent.`);
  const out = steps.map((s, i) => [i, s]).filter(([i, s]) => !same(s, held[i]));
  const minus = out.filter(([, s]) => (s.key ?? 0) < 0).map(([i]) => i + 1);
  if (minus.length) throw new Error(`A key below 0 can only be set on the MV-1 (position ${minus.slice(0, 6).join(', ')}). Nothing was sent.`);
  return out.map(([i, s]) => [i, [s.pattern, s.key ?? 0]]);
}
/** The question before positions are filled that are empty on the unit; null when none is. */
export function added(steps, held) {
  const n = steps.length - held.length;
  if (n <= 0) return null;
  return `This fills ${n === 1 ? `position ${steps.length}` : `positions ${held.length + 1} to ${steps.length}`}, now empty on the MV-1. ${n === 1 ? 'It' : 'They'} cannot be emptied again from here, only on the MV-1.`;
}
export const sameSteps = (a, b) => a.length === b.length && a.every((s, i) => same(s, b[i]));

/**
 * A section as one pattern: every track's clip repeated over the section's measures. clips: [{ pattern, transpose } | null].
 * A step always has 100 ticks, so clips of another Scale are brought to 400 ticks a quarter note.
 */
export function sectionPattern(name, measures, clips) {
  const ppq = 400, length = measures * 4 * ppq;
  const events = [], parts = [];
  for (const c of clips) {
    if (!c) continue;
    const p = c.pattern, scale = ppq / p.ppq, span = p.length * scale;
    parts.push(...p.parts);
    if (!p.events.length || !span) continue;
    for (let at = 0; at < length - 0.5; at += span) for (const e of p.events) {
      const tick = Math.round(at + e.tick * scale);
      if (tick >= length) continue;
      const note = e.note + (p.parts[0].kind === 'drum' ? 0 : c.transpose ?? 0);
      if (note >= 0 && note < 128) events.push({ part: e.part, tick, note, vel: e.vel, gate: Math.max(1, Math.min(length - tick, Math.round(e.gate * scale))) });
    }
  }
  return sortEvents({ name, ppq, timeSig: [4, 4], swing: 0.5, length, parts, events });
}
/** A song step's key shift on its section: the tone tracks move, the drums stay. */
export function stepPattern(step, pattern) {
  if (!step.key) return pattern;
  const drums = new Set(pattern.parts.filter((p) => p.kind === 'drum').map((p) => p.key));
  return { ...pattern, events: pattern.events.map((e) => (e.note === undefined || drums.has(e.part) ? e : { ...e, note: Math.max(0, Math.min(127, e.note + step.key)) })) };
}
