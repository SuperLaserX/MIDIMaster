// Sounds, multis and drum maps of the Micro Q as data of the Q, and back. The Q's own OS takes Micro Q dumps and changes them this way
// (tests/waldorf-q-emu.test.js compares), but for some slips of it that are put right here: an oscillator that is off, the fast
// destination Volume, the modifiers' second sources, the instruments' status, the effects of drum maps; and in OS 3.02, not 3.54, the
// filters' Routing, which runs the other way: 0 is filter 1 into filter 2 (Serial) on the Q, 127 side by side (Parallel).

import * as mq from './waldorf-microq-codec.js';
import * as q from './waldorf-q-codec.js';
import { DRUM_FX, INSTRUMENTS, instAt } from './waldorf-q-protocol.js';
import { ROOMS as MQ_ROOMS } from './waldorf-microq-data.js';
import { ROOMS } from './waldorf-q-data.js';

/** The resonance the OS gives for each of the Micro Q's. */
const RESONANCE = [0, 3, 7, 10, 13, 16, 19, 22, 25, 28, 31, 33, 36, 38, 41, 43, 45, 48, 50, 52, 54, 56, 58, 59, 61, 63, 64, 66, 68, 69, 71, 72, 73, 75, 76, 77, 78, 80, 81, 82, 83, 84, 85, 86, 87, 88, 89, 90, 90, 91, 92, 93, 94, 94, 95, 96, 96, 97, 98, 98, 99, 99, 100, 100,
  101, 101, 102, 102, 103, 103, 104, 104, 104, 105, 105, 106, 106, 106, 107, 107, 107, 107, 108, 108, 108, 109, 109, 109, 109, 110, 110, 110, 110, 110, 111, 111, 111, 111, 111, 112, 112, 112, 112, 112, 112, 112, 113, 113, 113, 113, 113, 113, 113, 113, 114, 114, 114, 114, 114, 114, 114, 114, 114, 114, 115, 115, 115, 115];
const nearest = (list, v) => list.reduce((best, x, i) => (Math.abs(x - v) < Math.abs(list[best] - v) ? i : best), 0);
const metres = (list) => list.map(parseFloat);
const FM = [0, 1, 2, 3, 4, 8, 9, 10, 11, 12, 13, 14];
const FX = [0, 1, 2, 3, 5, 6, 7, 4, 8, 32, 33]; // by the Micro Q's type
const [BYPASS, MQ_REVERB, Q_REVERB, SIZE] = [0, 8, 8, 2];
const FM_BYTES = [6, 22, 38, 91, 111];
const OSC = [[8, 61], [24, 63], [40, 65]]; // shape, level
const each = (n, first, step) => Array.from({ length: n }, (_, i) => first + step * i);
const STD = each(8, 285, 3);
const FAST = each(8, 261, 3);
const SOURCES = [...each(4, 245, 4), ...each(4, 246, 4), ...STD]; // the bytes on the Micro Q; the Q's are one further
const SHIFT = 244; // the Q has one byte more here
const ONLY = new Set([52, 55, 125, 126, 127, SHIFT, 309, 310, 359, 360, 361, 362]); // Tune Mode, Xphorm and Ctr.Delay of the Q; unused in the Micro Q
const [ROUTING, VOICE, Q_VOICE, Q_SOURCES] = [20, 31, 43, 49];

function effectToQ(m, b, out, to) {
  out.set(m.slice(b, b + 16), to);
  const type = m[b];
  out[to] = FX[type] ?? BYPASS;
  if (type === MQ_REVERB) out[to + SIZE] = nearest(metres(ROOMS), metres(MQ_ROOMS)[m[b + SIZE]]);
}
function effectToMicroQ(d, b, out, to, lost) {
  out.set(d.slice(b, b + 16), to);
  const type = FX.indexOf(d[b]);
  out[to] = Math.max(0, type);
  if (type < 0) { out[to + 1] = 0; if (d[b + 1]) lost.push('TapDelay'); }
  if (d[b] === Q_REVERB) out[to + SIZE] = nearest(metres(MQ_ROOMS), metres(ROOMS)[d[b + SIZE]]);
}

/** A Micro Q sound as one of the Q; what only the Q has comes from base. */
export function soundToQ(m, base = q.initSound()) {
  const d = Uint8Array.from(base);
  for (let i = 1; i < mq.SOUND; i++) if (!ONLY.has(i)) d[i < SHIFT ? i : i + 1] = m[i];
  for (const [shape, level] of OSC) { if (m[shape]) d[shape] = m[shape] - 1; else { d[shape] = 0; d[level] = 0; } }
  for (const i of FM_BYTES) d[i] = FM[m[i]] ?? 0;
  for (const i of [80, 100]) d[i] = RESONANCE[m[i]];
  d[117] = m[117] ? 0 : 127;
  effectToQ(m, 128, d, 128); effectToQ(m, 144, d, 144);
  for (const i of SOURCES) { const v = m[i] < VOICE ? m[i] : m[i] - VOICE + Q_VOICE; d[i + 1] = v < Q_SOURCES ? v : 0; }
  for (const i of [...STD, ...FAST]) d[i + 2] = m[i + 1] < ROUTING ? m[i + 1] : m[i + 1] + 1;
  return q.cleanSound(d);
}

/** A sound of the Q as one of the Micro Q: {data, lost: what it cannot have}. */
export function soundToMicroQ(d, base = mq.initSound()) {
  const m = Uint8Array.from(base);
  const lost = [];
  for (let i = 1; i < mq.SOUND; i++) if (!ONLY.has(i)) m[i] = d[i < SHIFT ? i : i + 1];
  for (const [shape] of OSC) m[shape] = d[shape] + 1;
  for (const i of FM_BYTES) { const v = FM.indexOf(d[i]); m[i] = Math.max(0, v); if (v < 0 && d[i + 1]) lost.push('FM by the external inputs'); }
  for (const i of [80, 100]) m[i] = nearest(RESONANCE, d[i]);
  for (const i of [77, 97]) if (d[i] > 10) { m[i] = d[i] === 13 ? 2 : 1; lost.push(d[i] === 11 ? 'PPG LP filter' : 'Analog filter'); }
  m[117] = d[117] > 63 ? 0 : 1;
  if (d[117] && d[117] < 127) lost.push('Routing between Parallel and Serial');
  effectToMicroQ(d, 128, m, 128, lost); effectToMicroQ(d, 144, m, 144, lost);
  for (const i of SOURCES) {
    const v = d[i + 1];
    m[i] = v < VOICE ? v : v < Q_VOICE ? 0 : v - Q_VOICE + VOICE;
    if (v >= VOICE && v < Q_VOICE) lost.push('Modulation by the buttons or the step sequencer');
  }
  for (const i of [...STD, ...FAST]) {
    const v = d[i + 2];
    m[i + 1] = v < ROUTING ? v : v - 1;
    if (v === ROUTING) { m[i + 1] = 0; m[i + 2] = 64; if (d[i + 1] && d[i + 3] !== 64) lost.push('Modulation of Routing'); }
  }
  if (d[125]) lost.push('Xphorm');
  if (d[52]) lost.push('Tune Mode');
  return { data: mq.cleanSound(m), lost: [...new Set(lost)] };
}

/** Status: the Micro Q has the bits of MIDI and keyboard the other way round. */
const swap = (v) => ((v & 1) << 1) | ((v >> 1) & 1);
export function multiToQ(m, base = q.initMulti()) {
  const d = Uint8Array.from(m);
  for (let i = 0; i < INSTRUMENTS; i++) { const b = instAt(i); d[b + 7] = (base[b + 7] & 0x0c) | swap(m[b + 7]); for (const o of [10, 11, 16, 17, 18, 19, 20, 21]) d[b + o] = base[b + o]; }
  return q.cleanMulti(d);
}
export function multiToMicroQ(d, base = mq.initMulti()) {
  const m = Uint8Array.from(d);
  const lost = [];
  for (let i = 0; i < INSTRUMENTS; i++) {
    const b = instAt(i);
    const mute = (d[b + 7] >> 4) & 3;
    m[b + 7] = mute === 1 ? 0 : swap(d[b + 7] & 3);
    if (d[b + 11] && d[b + 7] & 3) lost.push('Step sequencer patterns');
    for (const o of [10, 11, 16, 17, 18, 19, 20, 21]) m[b + o] = base[b + o];
  }
  return { data: mq.cleanMulti(m), lost: [...new Set(lost)] };
}

export function drumToQ(m) { const d = Uint8Array.from(m); effectToQ(m, DRUM_FX, d, DRUM_FX); effectToQ(m, DRUM_FX + 16, d, DRUM_FX + 16); return q.cleanDrum(d); }
export function drumToMicroQ(d) { const m = Uint8Array.from(d); const lost = []; effectToMicroQ(d, DRUM_FX, m, DRUM_FX, lost); effectToMicroQ(d, DRUM_FX + 16, m, DRUM_FX + 16, lost); return { data: mq.cleanDrum(m), lost }; }
