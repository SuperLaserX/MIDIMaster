// Roland GR-20 patches <-> the shared model of the Head Library (core/mainlib/common.js). The unit's own bytes travel with each patch and come
// back whole. For other instruments: the preset by name, its level, transpose, reverb and delay. The sound of a preset is inside the unit.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, nearestName, paramIO, tidy } from './translate-helpers.js';
import * as P from './roland-gr20-params.js';

const FAMILY = 'roland-gr20', num = (v) => typeof v === 'number' && Number.isFinite(v), NAMES = P.BANKS.flatMap(([, l]) => l);

export function toCommon(raw) {
  const d = P.legalPatch(raw), { get } = paramIO(P.PATCH_PARAMS), n = P.presetOf(d), reverb = get(d, 'reverb'), delay = get(d, 'delay');
  return {
    model: COMMON_MODEL, kind: 'performance', name: P.nameOf(d), keyMode: 'single',
    parts: [{ on: true, bank: P.bankOf(n) + 1, program: n - P.STARTS[P.bankOf(n)], name: P.nameOf(d), role: P.BANKS[P.bankOf(n)][0], level: get(d, 'level') / 99, pan: 0, transpose: (get(d, 'transpose') - 2) * 12, fine: 0 }],
    effects: { ...(reverb ? { reverb: { type: 'Reverb', level: reverb / 99 } } : {}), ...(delay ? { delay: { type: 'Delay', level: delay / 99 } } : {}) },
    extra: { family: FAMILY, model: FAMILY, patch: toBase64(d), match: hashBytes([...d]) },
  };
}

export function fromCommon(c) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.patch) { const data = fromBase64(c.extra.patch); if (data.length === P.PATCH_SIZE) { r.mapped.push('every setting'); return { data: P.legalPatch(data), report: r }; } }
  const d = P.initPatch(), { set } = paramIO(P.PATCH_PARAMS, r), parts = (c?.parts || []).filter((p) => p && p.on !== false), part = parts.find((p) => !p.drum), name = part?.name || c?.name;
  if (parts.length > 1) r.dropped.push(`${parts.length - 1} part(s): a patch holds one preset`);
  const at = name ? nearestName(name, NAMES) : -1;
  if (at >= 0) { P.setPreset(d, at); r.approximated.push(`Sound: the preset with the nearest name, ${P.placeLabel(at)} ${NAMES[at]}`); }
  r.dropped.push('The sound itself: the unit plays only its own presets');
  if (num(part?.level)) set(d, 'level', clamp(part.level * 99, 0, 99), 'Level');
  if (num(part?.transpose)) { const o = clamp(part.transpose / 12, -2, 2); set(d, 'transpose', o + 2, 'Transpose'); if (o * 12 !== part.transpose) r.approximated.push('Transpose: whole octaves only'); }
  const fx = c?.effects ?? {}, amount = (e) => (e?.type ? clamp((num(e.level) ? e.level : 0.4) * 99, 0, 99) : 0);
  set(d, 'reverb', amount(fx.reverb), 'Reverb'); set(d, 'delay', amount(fx.delay), 'Delay');
  if (amount(fx.reverb) && amount(fx.delay)) r.approximated.push('Delay: with Reverb above 0 it sounds only in presets with their own delay');
  return { data: d, report: tidy(r) };
}
