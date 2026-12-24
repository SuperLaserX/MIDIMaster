// WK6 / WK8 LE and PS2600 sounds and performances <-> the shared model of the Head Library (core/mainlib/common.js). Both units take each
// other's bytes. Other instruments' sounds arrive without a wave, as on the Equinox: "Take wave" on the page gives them one.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, tidy } from './translate-helpers.js';
import { layerFromCommon, layerToCommon } from './gem-equinox-translate.js';
import { REVERBS, SOUND_NAMES } from './gem-wk-data.js';
import * as P from './gem-wk-params.js';
import * as S from './gem-equinox-sound.js';

const FAMILY = 'gem-wk';
const plain = (name) => String(name ?? '').replace(/[^ -~]/g, ' ');
function own(c, key, r) {
  if (c?.extra?.family !== FAMILY || !c.extra[key]) return null;
  const b = fromBase64(c.extra[key]); if (key === 'performance' ? b.length !== P.PERFORMANCE : b.length > P.SOUND) return null;
  r.mapped.push('every setting'); return { data: key === 'performance' ? b : P.part.joinSound([], b), report: r };
}

export function soundToCommon(d) {
  const bytes = Uint8Array.from(P.part.soundBytes(d));
  return { model: COMMON_MODEL, kind: 'patch', name: P.soundName(d), voice: { mode: 'poly' }, ...layerToCommon(S.parseSound(Array.from(bytes))), effects: {}, extra: { family: FAMILY, model: FAMILY, sound: toBase64(bytes), match: hashBytes(bytes.subarray(0x12)) } };
}
export function soundFromCommon(c) {
  const r = emptyReport(), whole = own(c, 'sound', r); if (whole) return whole;
  const d = P.initSound(); P.part.editSound(d, (s) => layerFromCommon(s, c, r));
  r.dropped.push('Waves: use Take wave to give it one of a user sound, then store it');
  if ((c.osc || []).filter(Boolean).length > 1) r.dropped.push('Oscillators after the first');
  if (c.lfo?.[1]) r.dropped.push('LFO 2');
  const v = c.voice || {}; if ((v.mode && v.mode !== 'poly') || v.portamento?.on || typeof v.bendUp === 'number') r.dropped.push('Mono, portamento and pitch bend range: the performance has them');
  if (Object.values(c.effects || {}).some((x) => x?.type)) r.dropped.push('Effects: the performance has them');
  P.nameSound(d, plain(c.name)); return { data: d, report: tidy(r) };
}

export function performanceToCommon(d) {
  const s8 = (v) => (v > 127 ? v - 256 : v), mode = d[0xf6];
  const parts = Array.from({ length: P.TRACKS }, (_, n) => {
    const t = P.TRACK + n * P.TRACK_SIZE, bank = P.getBank(d, t), program = P.getProgram(d, t);
    return { on: !!(d[0xd4 + n] & 3), channel: clamp(d[t + 0x1b] - 1, 0, 15), bank, program, name: SOUND_NAMES[bank]?.[program] || P.nameOnTrack(d, n), velLow: d[t + 0x4a], velHigh: d[t + 0x4b], level: d[t + 0x20] / 127, pan: s8(d[t + 0x2d]) / 31, transpose: s8(d[t + 0x21]), fine: s8(d[t + 0x28]) };
  });
  return { model: COMMON_MODEL, kind: 'performance', name: P.performanceName(d), keyMode: mode === 1 ? 'layer' : mode === 2 ? 'split' : 'multi', parts,
    ...(d[0x47] ? { effects: { reverb: { type: REVERBS[d[0x46]] ?? 'Hall 1', level: d[0x47] / 127 } } } : {}), extra: { family: FAMILY, model: FAMILY, performance: toBase64(d), match: hashBytes(d.subarray(0x19)) } };
}
export function performanceFromCommon(c) {
  const r = emptyReport(), whole = own(c, 'performance', r); if (whole) return whole;
  const d = P.initPerformance(), parts = (c.parts || []).filter((p) => p && p.on !== false);
  P.namePerformance(d, plain(c.name));
  if (parts.length > P.TRACKS) r.dropped.push(`${parts.length - P.TRACKS} part(s) beyond sixteen`);
  parts.slice(0, P.TRACKS).forEach((p, n) => {
    const t = P.TRACK + n * P.TRACK_SIZE, put = (at, v, lo, hi) => { if (typeof v === 'number') d[t + at] = clamp(v, lo, hi) & 255; };
    if (Number.isInteger(p.channel) && p.channel >= 0) put(0x1b, p.channel + 1, 1, 16);
    if (typeof p.level === 'number') put(0x20, p.level * 127, 0, 127);
    if (typeof p.pan === 'number') put(0x2d, p.pan * 31, -31, 31);
    put(0x21, p.transpose, -60, 60); put(0x28, p.fine, -64, 63); put(0x4a, p.velLow, 0, 127); put(0x4b, p.velHigh, 0, 127);
  });
  if (parts.length) { r.mapped.push('Parts: channel, volume, pan, transpose, detune, velocities'); r.approximated.push("Sounds left to choose (another instrument's program numbers do not apply)"); }
  if (parts.some((p) => (p.low ?? 0) > 21 || (p.high ?? 127) < 108)) r.dropped.push('Key ranges of the parts');
  return { data: d, report: tidy(r) };
}
