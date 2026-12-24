// Generalmusic RP200 presets <-> the shared model of the Head Library (core/mainlib/common.js). The unit's own bytes travel with each and come back
// whole. For other instruments: the one or two sounds by name, levels, transpose, the split point, reverb and effect.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, effectKind, hashBytes, nearestName, paramIO, tidy } from './translate-helpers.js';
import * as P from './gem-rp200-params.js';

const FAMILY = 'gem-rp200', num = (v) => typeof v === 'number' && Number.isFinite(v), DELAYS = [6, 7];

export function toCommon(d) {
  const { get } = paramIO(P.PARAMS), mode = get(d, 'mode'), split = get(d, 'splitPoint'), rev = get(d, 'reverbType'), fx = P.typeOf(d), used = P.PARTS.map((_p, k) => k).filter((k) => P.plays(d, k));
  const parts = used.map((k) => {
    const g = (x) => get(d, `${P.PARTS[k][0]}.${x}`);
    return { on: true, bank: 0, program: g('sound'), name: P.SOUNDS[g('sound')], role: P.PARTS[k][1], low: mode === 2 && k === 0 ? split : 21, high: k === 2 ? split - 1 : 108, level: g('volume') / 127, pan: 0, transpose: g('transpose'), fine: k ? g('detune') : 0 };
  });
  const send = (x) => Math.max(...used.map((k) => get(d, `${P.PARTS[k][0]}.${x}`))) / 127, [a, b] = [get(d, 'effectA'), get(d, 'effectB')];
  const e = { type: P.EFFECTS[fx].name, level: send('effect'), ...(DELAYS.includes(fx) ? { time: a / 20, feedback: b / 10 } : P.EFFECTS[fx].settings[0]?.[0] === 'Depth' ? { depth: a / 11, ...(P.EFFECTS[fx].settings[1][0] === 'Rate' ? { rate: b / 11 } : {}) } : {}) };
  return {
    model: COMMON_MODEL, kind: 'performance', name: P.nameOf(d), keyMode: ['single', 'layer', 'split'][mode], parts,
    effects: { ...(rev ? { reverb: { type: P.REVERBS[rev], time: get(d, 'reverbTime') / 19, level: send('reverb') } } : {}), ...(fx ? { [DELAYS.includes(fx) ? 'delay' : 'modulation']: e } : {}) },
    extra: { family: FAMILY, model: FAMILY, preset: toBase64(Uint8Array.from(d)), match: hashBytes([...d.slice(0, 27), ...d.slice(44)]) },
  };
}

export function fromCommon(c) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.preset) { const data = fromBase64(c.extra.preset); if (data.length === P.SIZE) { r.mapped.push('every setting'); return { data, report: r }; } }
  const d = P.init(), { set } = paramIO(P.PARAMS, r); P.putName(d, c?.name);
  const parts = (c?.parts || []).filter((p) => p && p.on !== false), melodic = parts.filter((p) => !p.drum).slice(0, 2);
  if (parts.length > melodic.length) r.dropped.push(`${parts.length - melodic.length} part(s): a preset holds two sounds, no drums`);
  if (melodic.length) {
    const apart = melodic.length > 1 && num(melodic[0].low) && num(melodic[1].high) && num(melodic[1].low) && num(melodic[0].high) && (melodic[1].high < melodic[0].low || melodic[0].high < melodic[1].low);
    const [main, other] = apart && melodic[0].high < melodic[1].low ? [melodic[1], melodic[0]] : melodic; let found = 0;
    if (other) set(d, 'mode', apart ? 2 : 1); if (apart) set(d, 'splitPoint', clamp(main.low, 22, 108));
    for (const [p, key] of [[main, 'main'], ...(other ? [[other, apart ? 'split' : 'layer']] : [])]) {
      const at = p.name ? nearestName(p.name, P.SOUNDS) : -1; if (at >= 0) { set(d, `${key}.sound`, at); found++; }
      if (num(p.level)) set(d, `${key}.volume`, p.level * 127); if (num(p.transpose)) set(d, `${key}.transpose`, clamp(p.transpose, -24, 24));
    }
    r.mapped.push('Parts: volume, transpose'); if (found) r.approximated.push(`Sounds: ${found} with the nearest name`); if (found < melodic.length) r.dropped.push(`Sounds of ${melodic.length - found} part(s): no name to go by`);
  } else r.dropped.push('The sound itself: the unit plays only its own sounds');
  const fx = c?.effects ?? {};
  if (fx.reverb?.type) { const near = nearestName(fx.reverb.type, P.REVERBS), v = near > 0 ? near : 3; set(d, 'reverbType', v); r.approximated.push(`Reverb: ${P.REVERBS[v]}`); }
  const e = fx.modulation?.type ? fx.modulation : fx.chorus?.type ? fx.chorus : fx.delay;
  if (e?.type) { const near = nearestName(e.type, P.EFFECTS.map((x) => x.name)), v = near > 0 ? near : { delay: 6, chorus: 1, ensemble: 10, phaser: 3, flanger: 4, rotary: 9, tremolo: 2 }[effectKind(e.type)] ?? (e === fx.delay ? 6 : 1); set(d, 'effectType', v); r.approximated.push(`${e.type} -> ${P.EFFECTS[v].name}`); }
  return { data: d, report: tidy(r) };
}
