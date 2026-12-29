// Studiologic Sledge sounds <-> the shared synth model, by way of the Blofeld's translator: the two have one engine and the same
// places for most values. A sound comes back exactly from `extra`; one of a Blofeld is taken value by value.

import { emptyReport, unit, fromUnit } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy } from './translate-helpers.js';
import * as blofeld from './waldorf-blofeld-translate.js';
import { initSound as initBlofeld, cleanSound as cleanBlofeld } from './waldorf-blofeld-codec.js';
import { AT, SOUND, cleanSound, initSound } from './studiologic-sledge-codec.js';
import { CATEGORIES, LFOS, WAVETABLE, SAMPLE, route } from './studiologic-sledge-params.js';

export const FAMILY = 'studiologic-sledge';
const OSC = [1, 17, 33];
const LEVELS = [61, 63, 65, 67]; // the switch is the byte after it
const [PULSE, SAW, SQUARE_WIDTH] = [1, 2, 127];
// values with the same meaning in both, at the same place
const SAME = [...OSC.flatMap((b) => [b, b + 1, b + 2, b + 8, b + 15]), 49, 53, 57, 58, 59, 69, 77, 78, 80, 81, 82, 86, 87, 121, ...[196, 208].flatMap((b) => [b + 3, b + 5, b + 6, b + 9]), ...LFOS.flatMap((b) => [b, b + 1]), 314, 315, 316, 317, 318, 326,
  ...Array.from({ length: 16 }, (_, i) => AT.name + i)];
const ARP_MODES = [0, 1, 3, 2]; // Latch and One Shot change places
const TARGETS = { 1: 0, 4: 1, 7: 2, '3,6,9': 3, 30: 4, 20: 5, '1,4': 6, '1,7': 7, '4,7': 8, 0: 9, '1,4,7': 9 }; // the Blofeld's targets: the destination here
const FREE = Array.from({ length: 16 }, (_, i) => 261 + 3 * i);
const [MIDDLE, VELOCITY, LFO_SOURCES] = [64, 122, [1, 3]];
const [FX1, FX2, REVERB, DELAY] = [128, 144, 1, 2];
const TRIGGER = [196, 208];
const clip = (v, max = 127) => Math.max(0, Math.min(max, Math.round(v)));

/** A sound of the Sledge as one of the Blofeld, without its wavetable, sample, second sound and effect 2. */
export function toBlofeld(d) {
  const m = initBlofeld();
  for (const b of SAME) m[b] = d[b];
  for (const b of OSC) {
    const s = d[b + 7];
    m[b + 7] = s === 0 ? PULSE : Math.min(s, SAW + 2);
    if (s === 0) m[b + 8] = SQUARE_WIDTH;
    m[b + 9] = 0; // no PWM but by the matrix
  }
  for (const b of LEVELS) { m[b] = d[b + 1] ? d[b] : 0; m[b + 1] = 0; }
  m[VELOCITY] = clip(MIDDLE + d[VELOCITY] / 2);
  for (const b of TRIGGER) m[b] = d[TRIGGER[0]] & 1 ? 0x20 : 0;
  FREE.forEach((b, i) => { if (i < 6) { m[b] = d[b]; m[b + 1] = d[b + 1]; m[b + 2] = d[b + 2]; } else m[b + 2] = MIDDLE; });
  LFOS.forEach((b, i) => { if (i < 2 && d[b + 8] === 9) { const at = FREE[3 * i]; m[at + 1] = 0; m[at + 5] = m[at + 8] = MIDDLE; } }); // all oscillators: the pitch
  for (let i = 0; i < 4; i++) m[FX1 + i] = d[FX1 + i];
  m[FX2] = 0;
  m[AT.arp] = ARP_MODES[d[AT.arp]] ?? 0;
  m[AT.category] = d[AT.category];
  return cleanBlofeld(m);
}

/** A sound of the Blofeld as one of the Sledge: {data, lost}. */
export function fromBlofeld(m, base = initSound()) {
  const d = Uint8Array.from(base);
  const lost = [];
  for (const b of SAME) d[b] = m[b];
  OSC.forEach((b, i) => {
    const s = m[b + 7];
    if (s > SAW + 2) lost.push(`Oscillator ${i + 1}: the wavetable or sample`);
    d[b + 7] = s > SAW + 2 || !s ? SAW : s === PULSE && m[b + 8] >= 125 && !m[b + 9] ? 0 : s;
    if (!s) m = Uint8Array.from(m, (v, k) => (k === LEVELS[i] ? 0 : v));
  });
  for (const b of LEVELS) { d[b + 1] = m[b] ? 1 : 0; if (m[b]) d[b] = m[b]; }
  d[VELOCITY] = clip((m[VELOCITY] - MIDDLE) * 2);
  d[TRIGGER[0]] = d[TRIGGER[1]] = m[TRIGGER[0]] & 0x60 ? 1 : 0;
  LFO_SOURCES.forEach((src, i) => {
    const used = FREE.filter((b) => m[b] === src && m[b + 2] !== MIDDLE);
    const amount = used.length ? m[used[0] + 2] : MIDDLE;
    const all = TARGETS[used.map((b) => m[b + 1]).sort((x, y) => x - y).join(',')];
    const target = all ?? TARGETS[m[used[0] + 1]];
    if (used.length && (all === undefined)) lost.push(`LFO ${i + 1}: some destinations`);
    if (target !== undefined) d[LFOS[i] + 8] = target;
    d[LFOS[i] + 9] = target === undefined ? MIDDLE : amount;
    if (m[LFOS[i] + 4]) lost.push(`LFO ${i + 1}: speed by the clock`);
    route(d, i);
  });
  d[FX1] = m[FX1] <= 3 ? m[FX1] : 0;
  if (m[FX1] > 3) lost.push('Effect 1');
  for (let i = 1; i < 4; i++) d[FX1 + i] = m[FX1 + i];
  const kind = { 6: DELAY, 7: DELAY, 8: REVERB }[m[FX2]] ?? 0;
  if (m[FX2] && !kind) lost.push('Effect 2');
  d[FX2] = kind;
  if (kind === DELAY) { d[FX2 + 1] = m[FX2 + 1]; d[FX2 + 4] = m[FX2 + 5]; }
  if (kind === REVERB) { d[FX2 + 3] = m[FX2 + 1]; d[FX2 + 2] = m[FX2 + 4]; }
  if (m[97]) lost.push('Filter 2');
  d[AT.arp] = ARP_MODES[m[AT.arp]] ?? 0;
  if (m[AT.arp] && m[312]) lost.push('Arpeggiator pattern');
  d[AT.category] = m[AT.category] < CATEGORIES.length ? m[AT.category] : 0;
  d[AT.dual] = 0;
  return { data: cleanSound(d), lost };
}

export function soundToCommon(d) {
  const c = blofeld.soundToCommon(toBlofeld(d));
  if (c.osc[0] && d[8] >= WAVETABLE) { c.osc[0].wave = `rom:Sledge ${d[8] === SAMPLE ? 'sample' : 'wavetable'} ${d[14] + 1}`; delete c.osc[0].pulseWidth; delete c.osc[0].pwmDepth; }
  const effects = { ...c.effects };
  if (d[FX2] & DELAY) effects.delay = { type: 'delay', level: unit(d[FX2 + 1]), time: unit(d[FX2 + 4]) };
  if (d[FX2] & REVERB) effects.reverb = { type: 'reverb', level: unit(d[FX2 + 3]), time: unit(d[FX2 + 2]) };
  return { ...c, effects, extra: { family: FAMILY, model: FAMILY, sound: toBase64(Uint8Array.from(d)), match: hashBytes(d.slice(0, AT.name)) } };
}

export function soundFromCommon(c, base) {
  const { family, sound } = c?.extra ?? {};
  const r = emptyReport();
  if (family === FAMILY && sound) { r.mapped.push('the whole sound (the same instrument)'); return { data: cleanSound(fromBase64(sound)), report: r }; }
  const start = base?.length === SOUND ? base : initSound();
  if (family === blofeld.FAMILY && sound) {
    const { data, lost } = fromBlofeld(cleanBlofeld(fromBase64(sound)), start);
    r.mapped.push('the sound (a Blofeld\'s, value by value)');
    r.dropped.push(...lost);
    return { data, report: tidy(r) };
  }
  const { data: m, report } = blofeld.soundFromCommon(c, toBlofeld(start));
  const { data: d, lost } = fromBlofeld(m, start);
  if (c?.effects) { // both at once, as this unit has them
    const { delay, reverb } = c.effects;
    d[FX2] = (delay ? DELAY : 0) | (reverb ? REVERB : 0);
    if (delay) { d[FX2 + 1] = fromUnit(delay.level ?? 0.5); if (delay.time !== undefined) d[FX2 + 4] = fromUnit(delay.time); }
    if (reverb) { d[FX2 + 3] = fromUnit(reverb.level ?? 0.5); if (reverb.time !== undefined) d[FX2 + 2] = fromUnit(reverb.time); }
  } else for (let i = 0; i < 5; i++) d[FX2 + i] = start[FX2 + i];
  report.dropped.push(...lost.filter((t) => !/^Effect/.test(t)));
  return { data: cleanSound(d), report: tidy(report) };
}
