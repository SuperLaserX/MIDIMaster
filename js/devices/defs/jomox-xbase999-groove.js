// XBase 999 / 888 patterns in the shared groove model (def.groove): a part "Drums" with the ten instruments, and the four
// Midi Tracks. A pattern has two parts of up to 16 steps, A and B: with A/B Play Mode ALT the page shows both, one after
// the other; with FIX the one that plays.
import * as M from './jomox-xbase999-memory.js';
import { NOTE0 } from './jomox-xbase999-params.js';

const { H, REC, S, P, FLAG, SCALES, DRUMS } = M;
export const ROWS = [[36, 'Kick', 'kick'], [40, 'Snare', 'snare'], [41, 'LoTom', 'lotom'], [43, 'HiTom', 'hitom'], [42, 'HiHat closed', 'ch'], [46, 'HiHat open', 'oh'], [39, 'Clap', 'clap'], [37, 'Rims', 'rim'], [49, 'Crash', 'crash'], [52, 'Ride', 'ride']];
export const KIT = { key: 'D', label: '', map: ROWS.map(([note, label]) => ({ note, sound: label, pad: '', label })) };
const BY_NOTE = new Map([...ROWS.map(([note, , key]) => [note, DRUMS.indexOf(key)]), [44, 4], [50, 8], [53, 9]]); // 44, 50 and 53 play the same three
export const NORMAL = 64, LOUD = 127;
const loud = (e) => (e.vel ?? NORMAL) >= 96;
const TRACKS = ['T1', 'T2', 'T3', 'T4'];
/** The parts the page shows, 0 for A and 1 for B. */
const shown = (d) => (M.isAlt(d) ? [0, 1] : [d[P.flags] & FLAG.partB ? 1 : 0]);

export function patternModel(d, tempo = 120) {
  const T = SCALES[M.scaleOf(d)].ticks, n = M.lastOf(d), parts = shown(d), events = [];
  parts.forEach((part, half) => {
    for (let k = 0; k < n; k++) {
      for (const [note, , key] of ROWS) {
        const i = DRUMS.indexOf(key);
        if (M.isOn(d, 'hits', part, k, i)) events.push({ part: 'D', tick: (half * n + k) * T, note, vel: M.isOn(d, 'accents', part, k, i) ? LOUD : NORMAL, gate: T >> 1 });
      }
    }
  });
  TRACKS.forEach((part, t) => {
    const legato = !!(d[P.tracks[t]] & 0x80); let open = null;
    for (let k = 0; k < n; k++) {
      const v = d[k * REC + H(S.notes[t])];
      if (!(v & 0x80)) { open = null; continue; }
      if (legato && open?.note === (v & 63)) { open.e.gate += T; continue; }
      const e = { part, tick: k * T, note: NOTE0 + (v & 63), vel: v & 0x40 ? LOUD : NORMAL, gate: T };
      events.push(e); open = { note: v & 63, e };
    }
  });
  return {
    name: '', ppq: M.TICKS, length: parts.length * n * T, timeSig: [4, 4], tempo, swing: 0.5, scale: M.scaleOf(d),
    parts: [{ key: 'D', label: 'Drums', kind: 'drum', channel: 0, kit: 'D', vel: NORMAL, mute: false },
      ...TRACKS.map((key, t) => ({ key, label: `Midi Track ${t + 1}`, kind: 'melodic', channel: d[P.tracks[t]] & 15, range: [NOTE0, NOTE0 + 63], overlap: false, vel: NORMAL, mute: false }))],
    events,
  };
}
/** The page's pattern over the bytes `was` -> { d, moved, dropped, foreign, second }. */
export function patternBytes(p, was) {
  const d = Uint8Array.from(was), scale = p.scale ?? 0, T = SCALES[scale].ticks, steps = Math.max(1, Math.min(32, Math.round(p.length / T)));
  const alt = steps > 16 || (M.isAlt(was) && steps % 2 === 0), n = alt ? Math.ceil(steps / 2) : steps;
  if (M.scaleOf(d) !== scale) d[P.scale] = d[P.scale] & ~3 | scale;
  if (M.lastOf(d) !== n) d[P.last] = n;
  d[P.flags] = d[P.flags] & ~FLAG.alt | (alt ? FLAG.alt : 0);
  const parts = shown(d), notes = TRACKS.map(() => new Array(n).fill(null));
  let moved = 0, dropped = 0, foreign = 0, second = 0;
  for (const part of parts) for (let k = 0; k < n; k++) for (let i = 0; i < 10; i++) M.setOn(d, 'hits', part, k, i, false);
  for (const e of p.events) {
    if (e.note === undefined || e.tick >= p.length) continue;
    const at = Math.min(parts.length * n - 1, Math.round(e.tick / T)), t = TRACKS.indexOf(e.part), k = at % n;
    if (at * T !== e.tick) moved++;
    if (t < 0) {
      const i = BY_NOTE.get(e.note), part = parts[Math.floor(at / n)];
      if (i === undefined) { foreign++; continue; }
      if (M.isOn(d, 'hits', part, k, i)) dropped++;
      M.setOn(d, 'hits', part, k, i, true); M.setOn(d, 'accents', part, k, i, loud(e));
      continue;
    }
    if (e.note < NOTE0 || e.note > NOTE0 + 63) { foreign++; continue; }
    if (at >= n) { second++; continue; }
    const len = d[P.tracks[t]] & 0x80 ? Math.max(1, Math.round((e.gate ?? T) / T)) : 1, v = 0x80 | (loud(e) ? 0x40 : 0) | (e.note - NOTE0);
    if (notes[t][k] !== null) dropped++;
    for (let j = k; j < Math.min(n, k + len); j++) if (j === k || notes[t][j] === null) notes[t][j] = v;
  }
  notes.forEach((list, t) => list.forEach((v, k) => { const o = k * REC + H(S.notes[t]); d[o] = v ?? d[o] & 0x7f; }));
  return { d, moved, dropped, foreign, second };
}
/** The lengths offered, in ticks: 1 to 16 steps of one part, then both parts. */
export function lengthsOf(p) {
  const T = SCALES[p.scale ?? 0].ticks;
  return [...Array.from({ length: 16 }, (_, k) => [(k + 1) * T, `${k + 1}`]), ...Array.from({ length: 8 }, (_, k) => [(18 + 2 * k) * T, `A + B, ${9 + k} each`])];
}
export const gridsOf = () => SCALES.map((s) => [s.ticks, s.label]);
/** A pattern in a few words, for the lists. */
export function patternWord(d) {
  const short = { kick: 'Kick', snare: 'Snar', lotom: 'Toms', hitom: 'Toms', ch: 'HiHa', oh: 'HiHa', clap: 'Clap', rim: 'Rims', crash: 'Crsh', ride: 'Ride' }, count = new Map(), n = M.lastOf(d);
  for (const [, , key] of ROWS) for (const part of shown(d)) for (let k = 0; k < n; k++) if (M.isOn(d, 'hits', part, k, DRUMS.indexOf(key))) count.set(short[key], (count.get(short[key]) ?? 0) + 1);
  const tracks = S.notes.filter((w) => Array.from({ length: n }, (_, k) => d[k * REC + H(w)]).some((v) => v & 0x80)).length;
  const words = [...count].map(([k, v]) => `${k} ${v}`); if (tracks) words.push(`Midi Tracks ${tracks}`);
  return words.length ? `${n}${M.isAlt(d) ? ' A+B' : ''}: ${words.join(', ')}` : '--';
}
/** Whether a pattern holds anything in either part. */
export const holds = (d) => { for (let k = 0; k < M.STEPS; k++) { for (const part of [0, 1]) for (let i = 0; i < 11; i++) if (M.isOn(d, 'hits', part, k, i)) return true; if (S.notes.some((w) => d[k * REC + H(w)] & 0x80)) return true; } return false; };
