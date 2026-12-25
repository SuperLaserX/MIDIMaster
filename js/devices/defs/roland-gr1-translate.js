// Roland GR-1 patches <-> the shared model of the Head Library (core/mainlib/common.js). The unit's own bytes travel with each patch and come
// back whole. For other instruments: the one or two tones by name, their balance, pan, detune and transpose, reverb and chorus.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, effectKind, hashBytes, nearestName, paramIO, tidy } from './translate-helpers.js';
import * as P from './roland-gr1-params.js';

const FAMILY = 'roland-gr1', num = (v) => typeof v === 'number' && Number.isFinite(v), STRINGS = [1, 2, 3, 4, 5, 6];
const DELAYS = [6, 7], EDITS = ['attack', 'decay', 'release', 'cutoff', 'resonance'];

export function toCommon(raw) {
  const d = P.legalPatch(raw), { get } = paramIO(P.PATCH_PARAMS), modes = STRINGS.map((i) => get(d, `mode${i}`)), plays = [1, 2].filter((t) => modes.some((m) => m === 0 || m === t));
  const bal = get(d, 'balance'), level = get(d, 'level') / 127, rev = get(d, 'reverbType');
  const parts = plays.map((t) => {
    const n = get(d, `tone${t}`), shifts = STRINGS.map((i) => get(d, `shift${t}.${i}`)), pan = get(d, `pan${t}`);
    return { on: true, bank: 0, program: n, name: P.TONES[n] ?? `Expansion ${n}`, role: P.TONE_GROUPS[t - 1], level: level * Math.min(1, 1 + (t === 1 ? -bal : bal) / 64), pan: pan ? Math.max(-1, (pan - 64) / 63) : 0, transpose: shifts.every((s) => s === shifts[0]) ? shifts[0] : 0, fine: get(d, `detune${t}`) };
  });
  const wet = { level: get(d, 'reverbLevel') / 127, time: get(d, 'reverbTime') / 127 };
  return {
    model: COMMON_MODEL, kind: 'performance', name: P.nameOf(d), keyMode: plays.length > 1 ? 'layer' : 'single', parts,
    effects: {
      ...(get(d, 'reverbOn') ? { [DELAYS.includes(rev) ? 'delay' : 'reverb']: { type: P.REVERBS[rev], ...wet, ...(DELAYS.includes(rev) ? { feedback: get(d, 'reverbFeedback') / 127 } : {}) } } : {}),
      ...(get(d, 'chorusOn') ? { modulation: { type: P.CHORUSES[get(d, 'chorusType')], level: get(d, 'chorusLevel') / 127, rate: get(d, 'chorusRate') / 127, depth: get(d, 'chorusDepth') / 127 } } : {}),
    },
    extra: { family: FAMILY, model: FAMILY, patch: toBase64(d), match: hashBytes([...d.slice(P.NAME_LENGTH)]) },
  };
}

export function fromCommon(c) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.patch) { const data = fromBase64(c.extra.patch); if (data.length === P.PATCH_SIZE) { r.mapped.push('every setting'); return { data: P.legalPatch(data), report: r }; } }
  const d = P.initPatch(), { set } = paramIO(P.PATCH_PARAMS, r); P.putName(d, c?.name);
  const parts = (c?.parts || []).filter((p) => p && p.on !== false), melodic = parts.filter((p) => !p.drum).slice(0, 2);
  if (parts.length > melodic.length) r.dropped.push(`${parts.length - melodic.length} part(s): a patch holds two tones, no drums`);
  if (melodic.length) {
    let found = 0; for (const i of STRINGS) set(d, `mode${i}`, melodic.length > 1 ? 0 : 1);
    melodic.forEach((p, k) => {
      const t = k + 1, at = p.name ? nearestName(p.name, P.TONES) : -1; if (at >= 0) { set(d, `tone${t}`, at); found++; }
      if (num(p.pan)) set(d, `pan${t}`, clamp(64 + p.pan * 63, 1, 127)); if (num(p.fine)) set(d, `detune${t}`, clamp(p.fine, -50, 50));
      if (num(p.transpose)) for (const i of STRINGS) set(d, `shift${t}.${i}`, clamp(p.transpose, k ? -36 : -24, k ? 24 : 12));
    });
    const [a, b] = melodic.map((p) => (num(p.level) ? p.level : 1)), top = Math.max(a, b ?? 0); set(d, 'level', clamp(top * 127, 0, 127));
    if (b !== undefined && top > 0) set(d, 'balance', clamp(a > b ? (b / a - 1) * 64 : (1 - a / b) * 64, -64, 63));
    r.mapped.push('Tones: level, balance, pan, detune, transpose'); if (found) r.approximated.push(`Tones: ${found} with the nearest name`); if (found < melodic.length) r.dropped.push(`Tones of ${melodic.length - found} part(s): no name to go by`);
  } else {
    for (const i of STRINGS) set(d, `mode${i}`, 1); r.dropped.push('The sound itself: the unit plays only its own tones');
    if (c?.kind === 'patch') r.dropped.push(`Envelope and filter: here only offsets to a tone (${EDITS.join(', ')})`);
  }
  const fx = c?.effects ?? {}, wet = fx.reverb?.type ? fx.reverb : fx.delay?.type ? fx.delay : null, mod = fx.modulation?.type ? fx.modulation : fx.chorus?.type ? fx.chorus : null;
  set(d, 'reverbOn', wet ? 1 : 0); set(d, 'chorusOn', mod ? 1 : 0);
  if (wet) {
    const near = nearestName(wet.type, P.REVERBS), v = near >= 0 ? near : wet === fx.delay ? 6 : 3; set(d, 'reverbType', v); r.approximated.push(`Reverb: ${P.REVERBS[v]}`);
    if (num(wet.level)) set(d, 'reverbLevel', clamp(wet.level * 127, 0, 127)); if (num(wet.time)) set(d, 'reverbTime', clamp(wet.time * 127, 0, 127)); if (num(wet.feedback)) set(d, 'reverbFeedback', clamp(wet.feedback * 127, 0, 127));
  }
  if (mod) {
    const near = nearestName(mod.type, P.CHORUSES), v = near >= 0 ? near : effectKind(mod.type) === 'flanger' ? 5 : 0; set(d, 'chorusType', v); r.approximated.push(`Chorus: ${P.CHORUSES[v]}`);
    for (const [k, x] of [['chorusLevel', mod.level], ['chorusRate', mod.rate], ['chorusDepth', mod.depth]]) if (num(x)) set(d, k, clamp(x * 127, 0, 127));
  }
  return { data: d, report: tidy(r) };
}
