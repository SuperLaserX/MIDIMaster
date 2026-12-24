// Korg Prophecy programs <-> the shared synth model, and <-> the Trinity's Solo programs, which have the same engine: there every
// setting goes over as it is, except the modulation sources' other list. The TRITON's and the Trinity's MOSS programs have another
// layout and further oscillators; they go through the shared model.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { fromBase64, toBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { clamp, effectKind, hashBytes, tidy } from './translate-helpers.js';
import { SOLO } from './korg-trinity-voice.js';
import { voiceTranslators } from './korg-trinity-voice-translate.js';
import { LISTS } from './korg-prophecy-data.js';
import { SIZE } from './korg-prophecy-codec.js';
import { VOICE, PROGRAM, initProgram, initPattern, KIND_AT, USER } from './korg-prophecy-params.js';

export const FAMILY = 'korg-prophecy';
const TRINITY = 'korg-trinity';

// ------------------------------------------------------------------ Trinity Solo programs
/** The Solo program's modulation sources 0-27 as this unit's list has them. */
const cc = (n) => LISTS.source.indexOf(`CChg#${String(n).padStart(2, '0')}`);
const S = (t) => LISTS.source.indexOf(t);
const SOURCES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, S('Portmnt'), S('Veloc'), S('NoteNo.'), S('ATouch'), S('PBender'), cc(1), cc(2), cc(16), cc(17), cc(4), cc(18), cc(19), cc(80), cc(81), cc(82), cc(83), 0];
const isSource = (p) => p.options?.length === LISTS.source.length;
const SCALE = '27.8', TEMPO = 27, STRETCH = 10, ALL_RANGE = 11;
const pairs = PROGRAM.filter((p) => p.solo !== undefined || p.key === 'portaOn').map((p) => { const id = p.key === 'portaOn' ? '28.17' : p.key.slice(1).replace('_', '.'); return [id, p, SOLO.rows.get(id)]; }).sort((a, b) => (b[0] === '28.0') - (a[0] === '28.0'));
/** Rows of the oscillator types the program uses: the others share their bytes. */
const inUse = (p, plan) => p.when === undefined || p.when < 0 || plan[p.osc] === p.when;

export function fromSolo(src, r = emptyReport()) {
  const d = initProgram(), lost = new Set();
  d.set(src.slice(0, 16));
  for (const [id, p, q] of pairs) {
    if (!inUse(p, SOLO.plan(src))) continue;
    let v = readParam(src, q) + (p.base || 0);
    if (isSource(p)) { if (v === TEMPO) lost.add('Modulation by Tempo'); v = SOURCES[v] ?? 0; }
    if (id === SCALE) { if (v === STRETCH) { lost.add('Stretch scale → Equal Temperament'); v = 0; } else if (v === ALL_RANGE) v = 10; }
    writeParam(d, p, v);
  }
  r.mapped.push('Every setting of the Solo program');
  r.dropped.push('Insert and master effects, panel switches', ...lost);
  return { data: d, report: tidy(r) };
}
export function toSolo(src, base, r = emptyReport()) {
  const d = Uint8Array.from(base), lost = new Set();
  d.set(src.slice(0, 16));
  for (const [id, p, q] of pairs) {
    if (!inUse(p, VOICE.plan(src))) continue;
    let v = readParam(src, p);
    if (isSource(p)) { const n = SOURCES.indexOf(v); if (n < 0) lost.add(`Modulation by ${LISTS.source[v]}`); v = Math.max(0, n); }
    if (id === SCALE && v === 10) v = ALL_RANGE;
    writeParam(d, q, v - (p.base || 0));
  }
  r.mapped.push('Every setting of the synthesizer');
  r.dropped.push('Equalizer, controller and knob assignments', ...lost);
  return { data: d, report: tidy(r) };
}
/** The Trinity's side: a Prophecy program loaded as a Solo program. */
export const soloFromProphecy = (c) => (c?.extra?.family === FAMILY && c.extra.solo ? toSolo(fromBase64(c.extra.solo), SOLO.init()) : null);

// ------------------------------------------------------------------ the shared model
const extra = (key, d, from) => ({ family: FAMILY, model: FAMILY, [key]: toBase64(Uint8Array.from(d)), match: hashBytes(d.slice(from)) });
const g = (d, sub) => VOICE.value(d, 0x28, sub);
const T = {
  own: (key, d) => extra(key, d, 16),
  whole(c, key, size) {
    if (c?.extra?.family === TRINITY && c.extra.solo) return fromSolo(fromBase64(c.extra.solo));
    const src = c?.extra?.family === FAMILY && c.extra[key] ? fromBase64(c.extra[key]) : null;
    if (src?.length !== size) return null;
    const r = emptyReport(); r.mapped.push('the whole program');
    return { data: Uint8Array.from(src), report: tidy(r) };
  },
  effectsOf(d) {
    const out = {}, put = (kind, type, v) => { if (v) out[kind] = { type, level: v / 100 }; };
    if (g(d, 0) === 0) { put('modulation', 'Chorus/Flanger', g(d, 7)); put('delay', 'Delay', g(d, 13)); } else put('reverb', 'Reverb', g(d, 19));
    put('insert', 'Distortion', VOICE.value(d, 0x27, 3));
    return out;
  },
  effectsInto(d, fx, _at, _master, r) {
    const V = (id, sub, v) => VOICE.put(d, id, sub, v), left = [];
    for (const s of [7, 13, 19]) V(0x28, s, 0);
    V(0x27, 3, 0); V(0x27, 12, 0);
    const on = Object.values(fx || {}).filter((e) => e && (e.level ?? 0) > 0), kinds = on.map((e) => effectKind(String(e.type || '')));
    const room = kinds.includes('reverb') ? 'reverb' : 'delay'; // the unit plays the reverb, or chorus and delay
    V(0x28, 0, room === 'reverb' ? 1 : 0);
    const used = new Set();
    on.forEach((e, i) => {
      const k = kinds[i], to = k === 'reverb' ? ['Reverb', 0x28, 19] : k === 'delay' ? ['Delay', 0x28, 13] : ['chorus', 'flanger', 'phaser'].includes(k) ? ['Chorus/Flanger', 0x28, 7] : ['distortion', 'overdrive'].includes(k) ? ['Distortion', 0x27, 3] : null;
      if (!to || used.has(to[0]) || (to[1] === 0x28 && (to[0] === 'Reverb') !== (room === 'reverb'))) { left.push(`Effect ${e.type || k}`); return; }
      used.add(to[0]); V(to[1], to[2], clamp((e.level ?? 1) * 100, 0, 100));
      (e.type === to[0] ? r.mapped : r.approximated).push(e.type === to[0] ? `Effect ${e.type}` : `${e.type || k} → ${to[0]}`);
    });
    r.dropped.push(...left);
    return { send: 0, used: false };
  },
};
const voice = voiceTranslators('solo', T, { ...VOICE, init: () => initProgram() }, SIZE.program);
export const programToCommon = voice.toCommon;
export const programFromCommon = voice.fromCommon;

export const patternToCommon = (d) => ({ model: COMMON_MODEL, kind: 'arp-pattern', extra: extra('pattern', d, 17) });
export function patternFromCommon(c) {
  const r = emptyReport(), src = c?.extra?.family === FAMILY && c.extra.pattern ? fromBase64(c.extra.pattern) : null;
  if (src?.length === SIZE.pattern) { r.mapped.push('the whole pattern'); return { data: src, report: tidy(r) }; }
  r.dropped.push('This arpeggio pattern: another instrument\'s');
  const d = initPattern(); d[KIND_AT] = USER;
  return { data: d, report: tidy(r) };
}
