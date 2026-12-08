// Yamaha TG33 vectors as data (the Vector page, yamaha-tg33-vector.js, and its tests): the two vectors of a voice
// (level: the mix of the elements; detune: their tuning), each up to 50 steps of a joystick position and a time.
//
// In the voice (yamaha-tg33.js): level rate 8Eh, detune rate 8Fh (bits 0-3: 0 = 160 ms, n = 10n ms: the time unit),
// level steps from 90h, detune steps from 126h, 3 bytes each: time (0-253 = 1-254 units; FEh Rpt: start again
// from step 1; FFh End: stay), X and Y (bits 0-5: 0-62 = -31..+31). The steps in use are those up to the first Rpt
// or End; step 50 is always End. A step's time is how long the vector takes from it to the next step.
//
// The meters (mixAt): the TG33's own L.ED / D.ED pages draw a 0-7 bar for each element from table 82A98h (routine
// 941BE): X and Y quartered to 0-14 (the upper half one less), A = T[x][y], B = T[x][14 - y], C = T[y][x],
// D = T[y][14 - x]: each element is full at the middle of its side of the square (A at +Y, B at -Y, C at +X, D at
// -X), half at the centre and at its two neighbouring corners, and silent at the opposite side.

import { VECTOR_METER } from './yamaha-tg33-fw.js';

export const KINDS = { level: { first: 0x90, rate: 0x8e, label: 'Level' }, detune: { first: 0x126, rate: 0x8f, label: 'Detune' } };
export const STEPS = 50;
export const RPT = 254;
export const END = 255;
export const MAX_TIME = 253; // shown 254
export const RANGE = 31;

/** How many steps a vector can use: 50, or 49 when it loops (step 50 is always End, so Rpt goes on step 49 at most). */
export const maxSteps = (loop) => (loop ? STEPS - 1 : STEPS);

/** The time unit of a vector in ms (the Vector Rate: 0 is 160 ms, n is n x 10 ms). */
export const rateMs = (d, kind) => { const r = d[KINDS[kind].rate] & 15; return r === 0 ? 160 : r * 10; };

/** All 50 steps of a vector: [{time (0-255 as stored), x, y (-31..+31)}]. */
export function allSteps(d, kind) {
  const f = KINDS[kind].first;
  return Array.from({ length: STEPS }, (_, i) => ({ time: d[f + i * 3], x: (d[f + i * 3 + 1] & 0x3f) - RANGE, y: (d[f + i * 3 + 2] & 0x3f) - RANGE }));
}

/** The steps in use (up to and with the first Rpt / End) and how the vector ends: {steps, loop}. */
export function readVector(d, kind) {
  const all = allSteps(d, kind);
  const n = all.findIndex((s) => s.time >= RPT);
  const steps = all.slice(0, n < 0 ? STEPS : n + 1);
  return { steps, loop: steps[steps.length - 1].time === RPT, rate: rateMs(d, kind) };
}

/**
 * The byte writes that make vector `kind` hold `steps` (the last one's time Rpt or End is set from `loop`; steps after
 * it keep what they hold, as on the TG33): [[offset, value]] for the bytes that change. X / Y keep their top bits.
 */
export function vectorWrites(d, kind, steps, loop = false) {
  const f = KINDS[kind].first;
  const list = steps.slice(0, maxSteps(loop)).map((s, i, a) => ({
    time: i === a.length - 1 ? (loop ? RPT : END) : Math.max(0, Math.min(MAX_TIME, s.time)),
    x: clampXY(s.x), y: clampXY(s.y),
  }));
  const out = [];
  list.forEach((s, i) => {
    const at = f + i * 3;
    const put = (o, v) => { if (d[o] !== v) out.push([o, v]); };
    put(at, s.time);
    put(at + 1, (d[at + 1] & 0xc0) | (s.x + RANGE));
    put(at + 2, (d[at + 2] & 0xc0) | (s.y + RANGE));
  });
  return out;
}

export const clampXY = (v) => Math.max(-RANGE, Math.min(RANGE, Math.round(v)));

/** The TG33's meters for a position: {A, B, C, D} 0-7, as its vector pages draw them. */
export function mixAt(x, y) {
  const q = (v) => { let r = (clampXY(v) + RANGE) >> 2; if (r > 7) r -= 1; return Math.min(14, r); };
  const xq = q(x), yq = q(y);
  const T = (a, b) => VECTOR_METER[a * 15 + b];
  return { A: T(xq, yq), B: T(xq, 14 - yq), C: T(yq, xq), D: T(yq, 14 - xq) };
}

/** When each step is reached (ms from the start) and the length of one pass: {at: [ms], total}. */
export function timing(vec) {
  const at = [];
  let t = 0;
  vec.steps.forEach((s, i) => { at.push(t); if (i < vec.steps.length - 1) t += (s.time + 1) * vec.rate; });
  return { at, total: t };
}

/** The position at time t (ms): moving in a straight line from each step to the next; a Rpt vector starts again. */
export function positionAt(vec, t) {
  const { at, total } = timing(vec);
  const s = vec.steps;
  if (s.length === 1 || total === 0) return { x: s[0].x, y: s[0].y, step: 0 };
  let tt = t;
  if (vec.loop) tt = ((t % total) + total) % total;
  else if (tt >= total) return { x: s[s.length - 1].x, y: s[s.length - 1].y, step: s.length - 1 };
  let i = 0;
  while (i < s.length - 2 && at[i + 1] <= tt) i++;
  const f = (tt - at[i]) / Math.max(1, at[i + 1] - at[i]);
  return { x: s[i].x + (s[i + 1].x - s[i].x) * f, y: s[i].y + (s[i + 1].y - s[i].y) * f, step: i };
}

// ------------------------------------------------------------------ tools
const copy = (vec) => ({ ...vec, steps: vec.steps.map((s) => ({ ...s })) });
export const tools = {
  reverse: (vec) => {
    const v = copy(vec);
    const times = v.steps.map((s) => s.time);
    v.steps.reverse();
    // each step keeps the time to the next one: the times of the moves, reversed
    v.steps.forEach((s, i) => { s.time = i < v.steps.length - 1 ? times[v.steps.length - 2 - i] : 0; });
    return v;
  },
  mirrorX: (vec) => { const v = copy(vec); v.steps.forEach((s) => { s.x = -s.x; }); return v; },
  mirrorY: (vec) => { const v = copy(vec); v.steps.forEach((s) => { s.y = -s.y; }); return v; },
  rotate: (vec) => { const v = copy(vec); v.steps.forEach((s) => { const x = s.x; s.x = -s.y; s.y = x; }); return v; },
  shrink: (vec) => { const v = copy(vec); v.steps.forEach((s) => { s.x = Math.round(s.x / 2); s.y = Math.round(s.y / 2); }); return v; },
  grow: (vec) => { const v = copy(vec); v.steps.forEach((s) => { s.x = clampXY(s.x * 2); s.y = clampXY(s.y * 2); }); return v; },
  evenTimes: (vec) => {
    const v = copy(vec);
    const moves = v.steps.slice(0, -1);
    const avg = moves.length ? Math.round(moves.reduce((a, s) => a + s.time, 0) / moves.length) : 0;
    moves.forEach((s) => { s.time = avg; });
    return v;
  },
  slower: (vec) => { const v = copy(vec); v.steps.slice(0, -1).forEach((s) => { s.time = Math.min(MAX_TIME, s.time * 2 + 1); }); return v; },
  faster: (vec) => { const v = copy(vec); v.steps.slice(0, -1).forEach((s) => { s.time = Math.max(0, Math.floor((s.time + 1) / 2) - 1); }); return v; },
};

/** Starting shapes: [{key, label, vec(rate)}] (positions on the square; times in units of the vector's rate). */
export const SHAPES = [
  { key: 'center', label: 'Centre (all four)', steps: [[0, 0, 0]] },
  { key: 'a-c', label: 'A to C', steps: [[0, 31, 30], [31, 0, 0]] },
  { key: 'b-d', label: 'B to D', steps: [[0, -31, 30], [-31, 0, 0]] },
  { key: 'cross', label: 'Across: A to B', steps: [[0, 31, 40], [0, -31, 0]] },
  { key: 'circle', label: 'Circle (loops)', loop: true, steps: Array.from({ length: 16 }, (_, i) => [Math.round(31 * Math.sin((i / 16) * 2 * Math.PI)), Math.round(31 * Math.cos((i / 16) * 2 * Math.PI)), 6]) },
  { key: 'eight', label: 'Figure eight (loops)', loop: true, steps: Array.from({ length: 16 }, (_, i) => [Math.round(31 * Math.sin((i / 16) * 2 * Math.PI)), Math.round(31 * Math.sin((i / 16) * 4 * Math.PI)), 6]) },
].map((s) => ({ ...s, vec: () => ({ loop: !!s.loop, steps: s.steps.map(([x, y, time]) => ({ x, y, time })) }) }));

/**
 * A recorded movement (positions sampled once per time unit) as steps: positions that stay the same add to a step's
 * time; then the least needed points go (those closest to the line between their neighbours) until at most 50 remain
 * (49 for a looping vector).
 */
export function stepsFromRecording(samples, loop = false) {
  const pts = [];
  for (const p of samples) {
    const x = clampXY(p.x), y = clampXY(p.y);
    const last = pts[pts.length - 1];
    if (last && last.x === x && last.y === y) { last.ticks++; continue; }
    pts.push({ x, y, ticks: 1 });
  }
  if (!pts.length) return { steps: [{ x: 0, y: 0, time: 0 }], loop: false };
  const max = maxSteps(loop);
  // thin to 50 (49): drop the middle point that the line between its neighbours misses least
  while (pts.length > max) {
    let best = 1, err = Infinity;
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[i - 1], b = pts[i], c = pts[i + 1];
      const e = Math.abs((c.x - a.x) * (a.y - b.y) - (a.x - b.x) * (c.y - a.y)) / Math.max(1, Math.hypot(c.x - a.x, c.y - a.y));
      if (e < err) { err = e; best = i; }
    }
    pts[best - 1].ticks += pts[best].ticks;
    pts.splice(best, 1);
  }
  // a step's time: the ticks until the next point (1-254, longer moves are split into steps of the same position)
  const steps = [];
  pts.forEach((p, i) => {
    let t = i < pts.length - 1 ? p.ticks : 0;
    while (t > MAX_TIME + 1 && steps.length < max - (pts.length - i)) { steps.push({ x: p.x, y: p.y, time: MAX_TIME }); t -= MAX_TIME + 1; }
    steps.push({ x: p.x, y: p.y, time: Math.max(0, t - 1) });
  });
  return { steps: steps.slice(0, max), loop };
}
