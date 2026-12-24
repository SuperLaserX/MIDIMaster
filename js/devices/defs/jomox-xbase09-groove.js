// XBase09 patterns and songs in the shared groove model (def.groove). A part "Drums" with a row for every sound its notes
// play in Midi Mode SM1, and the three sequencer tracks that send notes to other instruments.
import * as M from './jomox-xbase09-memory.js';

const { S, P, STEP, TRIG, ACCENT } = M;
// [note, name, trigger, the HH sample byte it stands for]
export const ROWS = [
  [36, 'BASS DRUM', TRIG.bd], [40, 'SNARE DRUM', TRIG.sd],
  [42, 'CLOSED HI HAT', TRIG.ch, 0], [44, 'OPEN HI HAT', TRIG.oh, 0], [37, 'Rim Shot', TRIG.ch, 1], [39, 'Hand Clap', TRIG.oh, 1],
  [49, 'Crash short', TRIG.ch, 2], [50, 'Crash long', TRIG.oh, 2], [51, 'Ride short', TRIG.ch, 3], [52, 'Ride long', TRIG.oh, 3], [46, 'Noise short', TRIG.ch, 7], [47, 'Noise long', TRIG.oh, 7],
];
export const KIT = { key: 'D', label: '', map: ROWS.map(([note, label]) => ({ note, sound: label, pad: '', label })) };
const BY_NOTE = new Map(ROWS.map((r) => [r[0], r]));
const sampleKind = (v) => ((v & 7) === 7 ? 7 : v & 3); // without "reversed"
const hatNote = (trig, sample) => ROWS.find((r) => r[2] === (trig & TRIG.ch ? TRIG.ch : TRIG.oh) && r[3] === sampleKind(sample))[0];
export const NORMAL = 64, LOUD = 127;
const loud = (e) => (e.vel ?? NORMAL) >= 96;
export const NOTE0 = 36;
const TRACKS = ['T1', 'T2', 'T3'];

/** at(place) -> the 448 bytes of a place (P01 = 0). */
export function patternModel(at, i, tempo = 120) {
  const d = at(i), scale = M.SCALES[M.scaleOf(d)], T = scale.ticks, n = Math.min(255, M.lastOf(d)), events = [];
  const open = [null, null, null]; // a legato note that goes on
  for (let k = 0; k < n; k++) {
    const b = at(M.placeOf(i, k)), o = (k & 15) * STEP, trig = b[o + S.trig], acc = b[o + S.accent], tick = k * T;
    const add = (note, mask) => events.push({ part: 'D', tick, note, vel: acc & mask ? LOUD : NORMAL, gate: T >> 1 });
    if (trig & TRIG.bd) add(36, ACCENT.bd);
    if (trig & TRIG.sd) add(40, ACCENT.sd);
    if (trig & (TRIG.ch | TRIG.oh)) add(hatNote(trig, b[o + S.sample]), ACCENT.hh);
    TRACKS.forEach((part, t) => {
      const v = b[o + S.track + t], legato = !(d[P.tracks[t]] & 0x80);
      if (!(v & 0x80)) { open[t] = null; return; }
      if (legato && open[t] && open[t].v === v) { open[t].e.gate += T; return; }
      const e = { part, tick, note: NOTE0 + (v & 63), vel: v & 0x40 ? LOUD : NORMAL, gate: T };
      events.push(e); open[t] = { v, e };
    });
  }
  return {
    name: '', ppq: M.TICKS, length: n * T, timeSig: [4, 4], tempo, swing: 0.5, scale: M.scaleOf(d),
    parts: [{ key: 'D', label: 'Drums', kind: 'drum', channel: 0, kit: 'D', vel: NORMAL, mute: false },
      ...TRACKS.map((key, t) => ({ key, label: `Track ${t + 1}`, kind: 'melodic', channel: d[P.tracks[t]] & 15, range: [NOTE0, NOTE0 + 60], overlap: false, vel: NORMAL, mute: false }))],
    events,
  };
}
/** The page's pattern into its places -> { places: Map(place -> bytes), moved, dropped, foreign }. */
export function patternBytes(p, at, i) {
  const scale = p.scale ?? 0, T = M.SCALES[scale].ticks, n = Math.max(1, Math.min(255, Math.round(p.length / T))), places = new Map();
  const get = (place) => { if (!places.has(place)) places.set(place, Uint8Array.from(at(place))); return places.get(place); };
  let head = get(i);
  if (M.scaleOf(head) !== scale) { head = M.withScale(head, scale); places.set(i, head); }
  head[P.last] = n;
  const drum = Array.from({ length: n }, () => []), notes = TRACKS.map(() => new Array(n).fill(null));
  let moved = 0, dropped = 0, foreign = 0;
  for (const e of p.events) {
    if (e.note === undefined || e.tick >= p.length) continue;
    const k = Math.min(n - 1, Math.round(e.tick / T)), t = TRACKS.indexOf(e.part);
    if (k * T !== e.tick) moved++;
    if (t < 0) { if (BY_NOTE.has(e.note)) drum[k].push(e); else foreign++; continue; }
    if (e.note < NOTE0 || e.note > NOTE0 + 63) { foreign++; continue; }
    const legato = !(head[P.tracks[t]] & 0x80), len = legato ? Math.max(1, Math.round((e.gate ?? T) / T)) : 1, v = 0x80 | (loud(e) ? 0x40 : 0) | (e.note - NOTE0);
    if (notes[t][k] !== null) dropped++;
    for (let j = k; j < Math.min(n, k + len); j++) if (j === k || notes[t][j] === null) notes[t][j] = v;
  }
  for (let k = 0; k < n; k++) {
    const b = get(M.placeOf(i, k)), o = (k & 15) * STEP;
    let trig = b[o + S.trig] & 0x0f, acc = b[o + S.accent], hat = null;
    for (const e of drum[k]) {
      const [, , mask, sample] = BY_NOTE.get(e.note), a = mask === TRIG.bd ? ACCENT.bd : mask === TRIG.sd ? ACCENT.sd : ACCENT.hh;
      if (sample !== undefined) { if (hat) { dropped++; continue; } hat = e; if (sampleKind(b[o + S.sample]) !== sample) b[o + S.sample] = sample; }
      trig |= mask; acc = loud(e) ? acc | a : acc & ~a;
    }
    b[o + S.trig] = trig; b[o + S.accent] = acc;
    notes.forEach((list, t) => { b[o + S.track + t] = list[k] ?? b[o + S.track + t] & 0x7f; });
  }
  return { places, moved, dropped, foreign };
}
/** The lengths offered, in ticks: up to 16 steps one by one, then by places. */
export function lengthsOf(p) {
  const T = M.SCALES[p.scale ?? 0].ticks, now = Math.round(p.length / T);
  return [...new Set([...Array.from({ length: 16 }, (_, k) => k + 1), 20, 24, 28, 32, 40, 48, 64, 80, 96, 112, 128, 160, 192, 224, 255, now])].sort((a, b) => a - b).map((n) => [n * T, `L${String(n).padStart(2, '0')}`]);
}
export const gridsOf = () => M.SCALES.map((s) => [s.ticks, s.label]);
/** A pattern in a few words, for the lists. */
export function patternWord(d) {
  let bd = 0, sd = 0, hh = 0, tr = 0;
  for (let o = 0; o < M.PATTERN; o += STEP) { const t = d[o + S.trig]; bd += !!(t & TRIG.bd); sd += !!(t & TRIG.sd); hh += !!(t & 0x30); tr += [0, 1, 2].some((x) => d[o + S.track + x] & 0x80); }
  const hits = [bd && `BD ${bd}`, sd && `SD ${sd}`, hh && `HH ${hh}`, tr && `tracks ${tr}`].filter(Boolean).join(', ');
  if (M.isSecondHalf(d)) return `second half${hits ? `, ${hits}` : ''}`;
  return hits ? `L${String(d[P.last]).padStart(2, '0')}, ${hits}` : '--';
}
export const songModel = (d) => ({ name: '', steps: M.decodeSong(d) });
