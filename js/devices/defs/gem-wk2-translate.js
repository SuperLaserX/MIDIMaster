// Generalmusic WK2 HD / WK2000 HD / WK1 performances <-> the shared model of the Head Library (core/mainlib/common.js). The unit's own bytes travel
// with each and come back whole. For other instruments: the parts with sound names, channels, levels and tuning, the main effect settings.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { BANKS, EFFECTS, PARTS, REVERBS, ROTARY, isKit } from './gem-wk2-data.js';
import { clamp, effectKind, hashBytes, nearestName, paramIO, tidy } from './translate-helpers.js';
import * as P from './gem-wk2-params.js';

const FAMILY = 'gem-wk2', upTo = (n) => Array.from({ length: n }, (_, i) => i), num = (v) => typeof v === 'number' && Number.isFinite(v), s8 = (v) => (v > 127 ? v - 256 : v);
const isDelay = (type) => type < 7 || type === 20;

export function toCommon(d) {
  const { get } = paramIO(P.PARAMS), fx = P.fxType(d), rev = P.reverbType(d);
  const parts = upTo(P.TRACKS).map((t) => {
    const at = P.trackAt(t), ch = P.channelOf(d, t);
    return { on: ch < 16 && d[at + 1] > 0, channel: ch < 16 ? ch : null, bank: P.bankOf(d, t), program: d[at + 4], name: P.soundLabel(d, t), role: PARTS[t], ...(P.playsKit(d, t) ? { drum: true } : {}), low: d[at + 14], high: d[at + 15], level: d[at + 1] / 127, pan: (d[at + 2] - 32) / 31, transpose: s8(d[at + 10]), fine: s8(d[P.FINE + t]) };
  });
  const send = (high) => Math.max(...upTo(P.TRACKS).map((t) => (high ? d[P.trackAt(t) + 7] >> 4 : d[P.trackAt(t) + 7] & 15))) / 15;
  const e = { type: EFFECTS[fx].name, level: send(true), ...(isDelay(fx) ? { time: get(d, 'effectA') / 15, feedback: get(d, 'effectB') / 15 } : fx === ROTARY ? {} : { rate: get(d, 'effectA') / 15, depth: get(d, 'effectB') / 15 }) };
  return {
    model: COMMON_MODEL, kind: 'performance', name: P.nameOf(d), keyMode: 'multi', parts, effects: { reverb: { type: REVERBS[rev].name, time: d[P.REVERB + 2] / 44, level: send(false) }, [isDelay(fx) ? 'delay' : 'modulation']: e },
    extra: { family: FAMILY, model: FAMILY, performance: toBase64(Uint8Array.from(d)), match: hashBytes([...d.slice(0, P.NAME), ...d.slice(P.NAME + 8)]) },
  };
}

/** The unit's sound with the nearest name: [bank, program]. */
function soundFor(name, kit) {
  const list = [...BANKS].flatMap(([b, x]) => [...x.names].filter(([p]) => isKit(b, p) === kit && !(kit && b === 2 && p === 119)).map(([p, n]) => [b, p, n]));
  const at = name ? nearestName(name, list.map((x) => x[2])) : -1; return at < 0 ? null : list[at];
}
export function fromCommon(c) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.performance) { const data = fromBase64(c.extra.performance); if (data.length === P.SIZE) { r.mapped.push('every setting'); return { data, report: r }; } }
  const d = P.init(), { set } = paramIO(P.PARAMS, r), parts = (c?.parts || []).filter((p) => p && p.on !== false); P.putName(d, c?.name);
  const kits = parts.filter((p) => p.drum), rest = parts.filter((p) => !p.drum), places = [];
  if (kits.length) places.push([0, kits.shift()]); [7, 5, 6, 1, 2, 3, 4, 8, 9, 10, 11, 12, 13, 14, 15].forEach((t) => { const p = rest.shift() ?? kits.shift(); if (p) places.push([t, p]); });
  if (rest.length + kits.length) r.dropped.push(`${rest.length + kits.length} part(s) beyond the tracks`);
  let found = 0;
  for (const [t, p] of places) {
    const s = (k, v) => { if (num(v)) set(d, `t${t}.${k}`, v); }, x = soundFor(p.name, t === 0 || !!p.drum);
    if (x) { d[P.trackAt(t) + 3] = x[0]; d[P.trackAt(t) + 4] = x[1]; found++; }
    if (num(p.level)) s('volume', p.level * 127); if (num(p.pan)) s('pan', 32 + p.pan * 31); if (num(p.transpose)) s('coarse', clamp(p.transpose, -25, 24)); if (num(p.fine)) s('fine', clamp(p.fine, -64, 63));
    if (Number.isInteger(p.low)) d[P.trackAt(t) + 14] = clamp(p.low, 21, 108); if (Number.isInteger(p.high)) d[P.trackAt(t) + 15] = clamp(p.high, 21, 108);
  }
  if (places.length) { r.mapped.push('Parts: volume, pan, transpose, fine tuning'); if (found) r.approximated.push(`Sounds: ${found} with the nearest name`); if (found < places.length) r.dropped.push(`Sounds of ${places.length - found} part(s): no name to go by`); r.dropped.push('Channels: each track keeps its own'); }
  else if (c?.kind !== 'performance') r.dropped.push('The sound itself: the unit plays only its own sounds');
  const fx = c?.effects ?? {}, reverb = nearestName(fx.reverb?.type ?? '', REVERBS.map((x) => x.name));
  if (reverb >= 0) { set(d, 'reverbType', reverb); r.approximated.push(`Reverb: ${REVERBS[reverb].name}`); }
  const e = fx.modulation?.type ? fx.modulation : fx.chorus?.type ? fx.chorus : fx.delay;
  if (e?.type) {
    const near = nearestName(e.type, EFFECTS.map((x) => x.name)), type = near >= 0 ? near : { delay: 0, chorus: 8, ensemble: 10, phaser: 12, flanger: 14, rotary: ROTARY }[effectKind(e.type)] ?? (e === fx.delay ? 0 : 8);
    set(d, 'effectType', type); r.approximated.push(`${e.type} -> ${EFFECTS[type].name}`);
  }
  return { data: d, report: tidy(r) };
}
