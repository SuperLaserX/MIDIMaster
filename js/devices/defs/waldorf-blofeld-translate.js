// Waldorf Blofeld sounds and multis <-> the shared synth model, by way of the Micro Q's translator (waldorf-microq-translate.js): a
// Blofeld sound has the Micro Q's bytes in the Micro Q's places, with other lists for shapes, filters, sources and effects. A sound
// comes back exactly from `extra`; those of a Micro Q, Q or Q+ are taken byte by byte.

import { emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy } from './translate-helpers.js';
import * as microQ from './waldorf-microq-translate.js';
import * as mq from './waldorf-microq-codec.js';
import { soundToMicroQ, multiToMicroQ } from './waldorf-q-convert.js';
import { AT, PARTS, partAt, SOUND, MULTI, bankLetter, cleanSound, cleanMulti, initSound, initMulti } from './waldorf-blofeld-codec.js';
import { SHAPES, USER_SHAPE, USER_TABLE, MUTE } from './waldorf-blofeld-params.js';

export const FAMILY = 'waldorf-blofeld';
const OSC = [[8, 15], [24, 31], [40, 0]]; // shape, sample bank
const [ALT1, ALT2] = [5, 6]; // the last shapes both have
const FILTERS = [77, 97];
const [PPG, LP24] = [11, 1];
const FX = [128, 144];
const FX_TO_MQ = [0, 1, 2, 3, 4, 5, 7, 7, 8]; // by the Blofeld's type; Delay and Clk.Delay are one effect of the Micro Q
const FX_FROM_MQ = [0, 1, 2, 3, 4, 5, 0, 6, 8, 6, 6];
const [MQ_DELAY, DELAY, CLOCKED_DELAY, SPREAD, MIDDLE] = [7, 6, 7, 11, 64];
const FAST = Array.from({ length: 8 }, (_, i) => 261 + 3 * i);
const STANDARD = Array.from({ length: 8 }, (_, i) => 285 + 3 * i);
const FAST_SOURCES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 16, 15, 13]; // the Micro Q's, as the Blofeld counts them
const FAST_BYTES = [10, 26, 42, 50, 89, 94, 109, 114, 123]; // the other bytes that hold one of them
const [MQ_UNISONO, UNISONO, LAST_SOURCE, LAST_TARGET] = [36, 24, 30, 49];
const SHARED = [[1, 11], [17, 11], [33, 11], [49, 3], [53, 1], [56, 4], [61, 8], [71, 2], [77, 5], [86, 10], [97, 5], [106, 10], [117, 1], [121, 4], [160, 8], [170, 10], [182, 10], [194, 1], [196, 46]];

/** The shape as the shared model names it. */
const waveName = (d, i) => {
  const [shape, bank] = OSC[i];
  if (bank && d[bank]) return `rom:Sample ${String.fromCharCode(64 + d[bank])}${d[shape] + 1}`;
  return d[shape] >= USER_SHAPE ? `rom:Wavetable ${USER_TABLE + d[shape] - USER_SHAPE}` : d[shape] > ALT2 ? `rom:${SHAPES[d[shape]] ?? 'Wavetable'}` : null;
};
/** A Blofeld sound as the Micro Q's bytes, for its translator only. */
function toMicroQ(d) {
  const m = Uint8Array.from(d);
  m[0] = 1;
  OSC.forEach(([shape], i) => { if (waveName(d, i)) m[shape] = 2; });
  for (const b of FILTERS) if (d[b] === PPG) m[b] = LP24;
  for (const b of FX) { m[b] = FX_TO_MQ[d[b]] ?? 0; if (m[b] === MQ_DELAY) m[b + 9] = 0; }
  return m;
}

export function soundToCommon(d) {
  const c = microQ.soundToCommon(toMicroQ(d));
  OSC.forEach((_, i) => { const w = waveName(d, i); if (w && c.osc[i]) { c.osc[i].wave = w; delete c.osc[i].pulseWidth; delete c.osc[i].pwmDepth; } });
  return { ...c, extra: { family: FAMILY, model: FAMILY, sound: toBase64(Uint8Array.from(d)), match: hashBytes(d.slice(0, AT.name)) } };
}

/** Effect at byte b of the Micro Q's data m, into d. */
function effect(m, b, d) {
  const type = FX_FROM_MQ[m[b]] ?? 0;
  d.set(m.slice(b, b + 16), b);
  d[b] = type === DELAY && m[b + 9] ? CLOCKED_DELAY : type;
  if (type === DELAY) d[b + SPREAD] = MIDDLE;
}
/** A Micro Q sound as one of the Blofeld: {data, lost}. */
export function fromMicroQ(m, base = initSound()) {
  const d = Uint8Array.from(base);
  const lost = [];
  for (const [from, n] of SHARED) for (let i = from; i < from + n; i++) d[i] = m[i];
  for (const [, bank] of OSC) if (bank) d[bank] = 0;
  d[14] = d[30] = 0;
  for (const b of FAST_BYTES) d[b] = FAST_SOURCES[m[b]] ?? 0;
  const source = (v) => (v === MQ_UNISONO ? UNISONO : v > LAST_SOURCE || v === UNISONO ? 0 : v);
  for (const b of [245, 249, 253, 257]) { d[b] = source(m[b]); d[b + 1] = source(m[b + 1]); d[b + 2] = m[b + 2]; d[b + 3] = m[b + 3]; }
  for (const b of [...FAST, ...STANDARD]) {
    const src = b < STANDARD[0] ? FAST_SOURCES[m[b]] ?? 0 : source(m[b]);
    const ok = m[b + 1] <= LAST_TARGET && (src || !m[b]);
    if (!ok && m[b + 2] !== MIDDLE) lost.push('A modulation the Blofeld does not have');
    d[b] = ok ? src : 0; d[b + 1] = ok ? m[b + 1] : 0; d[b + 2] = m[b + 2];
  }
  for (const b of FX) { effect(m, b, d); if (m[b] === 6 && m[b + 1]) lost.push('Vocoder'); }
  if ([13, 29].some((b) => m[b])) lost.push('Suboscillators');
  if (m[AT.arp]) lost.push('Arpeggiator');
  return { data: cleanSound(d), lost };
}

export function soundFromCommon(c, base) {
  const r = emptyReport();
  const { family, sound } = c?.extra ?? {};
  if (family === FAMILY && sound) { r.mapped.push('the whole sound (the same instrument)'); return { data: cleanSound(fromBase64(sound)), report: r }; }
  const start = base?.length === SOUND ? base : initSound();
  if ([microQ.FAMILY, microQ.Q_FAMILY].includes(family) && sound) {
    const q = family === microQ.Q_FAMILY ? soundToMicroQ(fromBase64(sound)) : { data: fromBase64(sound), lost: [] };
    const { data, lost } = fromMicroQ(q.data, start);
    r.mapped.push(`the sound (a ${family === microQ.FAMILY ? 'Micro Q' : 'Q'}'s, value by value)`);
    r.dropped.push(...q.lost, ...lost);
    return { data, report: tidy(r) };
  }
  const own = (c?.osc || []).filter((o) => o && o.on !== false && o.wave !== 'noise').slice(0, 2).map((o) => SHAPES.indexOf(String(o.wave ?? '').replace('rom:', ''), ALT1));
  const m0 = toMicroQ(start);
  // a wavetable the Blofeld has itself is chosen afterwards, not replaced
  let k = -1;
  const osc = (c?.osc || []).map((o) => (!o || o.on === false || o.wave === 'noise' || own[++k] === undefined || own[k] < 0 ? o : { ...o, wave: 'saw' }));
  const { data: m, report } = microQ.soundFromCommon({ ...c, ...(c?.osc ? { osc } : {}), extra: undefined }, m0);
  const d = Uint8Array.from(start);
  const written = (i) => m[i] !== m0[i];
  for (let i = 1; i < AT.arp; i++) if (written(i) && !(i > 127 && i < 160)) d[i] = m[i];
  if (c?.osc?.length) OSC.forEach(([shape, bank], i) => {
    if (bank) d[bank] = 0;
    d[shape] = own[i] >= 0 && i < 2 ? own[i] : m[shape];
    if (own[i] >= 0) { const at = report.mapped.indexOf(`Oscillator ${i + 1} saw`); if (at >= 0) report.mapped[at] = `Oscillator ${i + 1} ${SHAPES[own[i]]}`; }
  });
  if (c?.filter?.type) d[FILTERS[0]] = m[FILTERS[0]];
  if (c?.pitch || c?.filter || c?.amp) for (const b of FAST) for (let i = b; i < b + 3; i++) d[i] = m[i];
  if (c?.effects) for (const b of FX) effect(m, b, d);
  return { data: cleanSound(d), report };
}

// ------------------------------------------------------------------ multi: [the Micro Q's byte of an instrument, the Blofeld's of a part]
const PART = [[2, 7], [3, 2], [4, 5], [5, 6], [8, 3], [12, 10], [13, 11], [14, 8], [15, 9]];
function multiToMq(d) {
  const m = mq.initMulti();
  for (let i = 0; i < PARTS; i++) {
    const [a, b] = [mq.instAt(i), partAt(i)];
    for (const [q, x] of PART) m[a + q] = d[b + x];
    m[a + 7] = d[b + 12] & MUTE ? 0 : 1;
  }
  return m;
}
function multiFromMq(m, base) {
  const d = Uint8Array.from(base);
  for (let i = 0; i < PARTS; i++) {
    const [a, b] = [mq.instAt(i), partAt(i)];
    for (const [q, x] of PART) d[b + x] = m[a + q];
    d[b + 12] = (d[b + 12] & ~MUTE) | (m[a + 7] ? 0 : MUTE);
  }
  return cleanMulti(d);
}
export function multiToCommon(d) {
  const c = microQ.multiToCommon(multiToMq(d));
  c.parts.forEach((p, i) => { p.bank = bankLetter(d[partAt(i)]); p.program = d[partAt(i) + 1]; });
  return { ...c, extra: { family: FAMILY, model: FAMILY, multi: toBase64(Uint8Array.from(d)), match: hashBytes(d.slice(16)) } };
}
export function multiFromCommon(c, base) {
  const { family, multi } = c?.extra ?? {};
  if (family === FAMILY && multi) { const r = emptyReport(); r.mapped.push('the whole multi (the same instrument)'); return { data: cleanMulti(fromBase64(multi)), report: r }; }
  const start = base?.length === MULTI ? base : initMulti();
  if ([microQ.FAMILY, microQ.Q_FAMILY].includes(family) && multi) {
    const r = emptyReport();
    const m = family === microQ.FAMILY ? fromBase64(multi) : multiToMicroQ(fromBase64(multi)).data;
    r.mapped.push('Parts: channel, key and velocity range, transpose, detune, volume, pan');
    r.approximated.push('Sounds left to choose');
    return { data: multiFromMq(m, start), report: r };
  }
  const { data, report } = microQ.multiFromCommon({ ...c, extra: undefined }, multiToMq(start));
  return { data: multiFromMq(data, start), report };
}
