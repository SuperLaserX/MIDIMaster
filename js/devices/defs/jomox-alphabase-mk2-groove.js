// Alpha Base Mk II patterns in the shared groove model (def.groove): one part "Drums" with the eleven instruments, on the
// notes of the unit's own key map (channel 16: four notes an instrument, the lowest at its own pitch). Every track of a
// pattern has its own length; the page's length is that of the longest.
import * as M from './jomox-alphabase-mk2-memory.js';

const { INSTRUMENTS, STEPS, SCALES, TRACKS } = M;
export const MAP_CHANNEL = 15, NOTE0 = 36;
export const noteOf = (i) => NOTE0 + 4 * i;
export const KIT = { key: 'D', label: '', map: INSTRUMENTS.map(({ label }, i) => ({ note: noteOf(i), sound: label, pad: '', label })) };
export const NORMAL = 63, LOUD = 127; // the velocities the unit sends for a step and an accent
const loud = (e) => (e.vel ?? NORMAL) >= 96;
const longest = (d) => Math.max(...INSTRUMENTS.map((_, i) => M.lastOf(d, i)));

export function patternModel(d) {
  const T = SCALES[M.scaleOf(d)].ticks, events = [];
  for (let k = 0; k < STEPS; k++) for (let i = 0; i < TRACKS; i++) {
    const h = M.hit(d, k, i);
    if (h.on && k < M.lastOf(d, i)) events.push({ part: 'D', tick: k * T, note: noteOf(i), vel: h.accent ? LOUD : NORMAL, gate: T >> 1 });
  }
  const tempo = M.tempoOf(d);
  return {
    name: '', ppq: M.TICKS, length: longest(d) * T, timeSig: [4, 4], tempo: tempo >= 22 && tempo <= 300 ? tempo : 120, swing: 0.5, scale: M.scaleOf(d),
    parts: [{ key: 'D', label: 'Drums', kind: 'drum', channel: MAP_CHANNEL, kit: 'D', vel: NORMAL, mute: false }], events,
  };
}
/** The page's pattern over the bytes `was` -> { d, moved, dropped, foreign, beyond }. Pitch, roll and Edit Locks of a step stay. */
export function patternBytes(p, was) {
  const d = Uint8Array.from(was), scale = p.scale ?? M.scaleOf(d), T = SCALES[scale].ticks, n = Math.max(1, Math.min(STEPS, Math.round(p.length / T))), old = longest(was);
  if (scale !== M.scaleOf(d)) M.setWord(d, M.SCALE, M.word(d, M.SCALE) & ~3 | scale);
  if (n !== old) for (let i = 0; i < TRACKS; i++) { const l = M.lastOf(d, i); if (l === old || l > n) M.setLast(d, i, n); }
  for (let k = 0; k < STEPS; k++) for (let i = 0; i < TRACKS; i++) if (k < M.lastOf(d, i)) { const a = M.stepAt(k, i); M.setWord(d, a, M.word(d, a) & ~M.ON); }
  let moved = 0, dropped = 0, foreign = 0, beyond = 0;
  for (const e of p.events) {
    if (e.note === undefined || e.tick >= p.length) continue;
    const k = Math.min(n - 1, Math.round(e.tick / T)), i = e.note - NOTE0 >> 2, up = (e.note - NOTE0 & 3) * 6;
    if (k * T !== e.tick) moved++;
    if (i < 0 || i >= TRACKS) { foreign++; continue; }
    if (k >= M.lastOf(d, i)) { beyond++; continue; }
    const a = M.stepAt(k, i); let w = M.word(d, a);
    if (w & M.ON) dropped++;
    w = w & ~M.ACCENT | M.ON | (loud(e) ? M.ACCENT : 0);
    if (up) w = w & 0x80ff | up << 8;
    M.setWord(d, a, w);
  }
  return { d, moved, dropped, foreign, beyond };
}
/** The lengths offered, in ticks: 1 to 64 steps. */
export const lengthsOf = (p) => Array.from({ length: STEPS }, (_, k) => [(k + 1) * SCALES[p.scale ?? 0].ticks, `${k + 1}`]);
export const gridsOf = () => SCALES.map((s) => [s.ticks, s.label]);
/** A pattern in a few words, for the lists. */
export function patternWord(d) {
  const words = INSTRUMENTS.map(({ short }, i) => { let n = 0; for (let k = 0; k < M.lastOf(d, i); k++) if (M.hit(d, k, i).on) n++; return n ? `${short} ${n}` : ''; }).filter(Boolean);
  return words.length ? `${longest(d)}: ${words.join(', ')}` : '--';
}
