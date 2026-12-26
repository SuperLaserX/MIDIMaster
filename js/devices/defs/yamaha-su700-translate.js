// Yamaha SU700: Head Library translators (intdocs/HEAD_LIBRARY.md): the live values of the 16 MIDI channels as a multi-part performance.
// Its own bytes travel along. The sounds are samples on its disks: a translated part changes the mix, not the sound.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, tidy, hashBytes } from './translate-helpers.js';
import * as L from './yamaha-su700-live.js';

const FAMILY = 'yamaha-su700', num = (v) => typeof v === 'number' && !Number.isNaN(v);
/** Place in a channel's values: [name in the model, place, middle]. */
const MODIFY = [['attack', 3], ['release', 4], ['cutoff', 12], ['resonance', 13]];
const unit = (v) => Math.max(-1, Math.min(1, v));

export function toCommon(d) {
  const parts = Array.from({ length: L.CHANNELS }, (_, c) => {
    const g = (i) => d[L.at(c, i)];
    return { label: L.channelLabel(c), on: true, channel: c, name: '', level: g(0) / 127, pan: unit((g(1) - 64) / 63), low: 0, high: 127, rhythm: false, modify: Object.fromEntries(MODIFY.map(([k, i]) => [k, unit((g(i) - 64) / 63)])) };
  });
  return { model: COMMON_MODEL, kind: 'performance', keyMode: 'multi', parts, extra: { family: FAMILY, model: FAMILY, channels: toBase64(d), match: hashBytes(d) } };
}
export function fromCommon(c, base) {
  const d = Uint8Array.from(base), r = emptyReport();
  if (c.extra?.family === FAMILY && c.extra.channels) { d.set(fromBase64(c.extra.channels).subarray(0, d.length)); return { data: d, report: { ...r, mapped: [`all ${d.length} bytes (same family)`] } }; }
  const parts = (c.parts || []).filter(Boolean), taken = new Set();
  for (const [n, p] of parts.entries()) {
    const wish = num(p.channel) && p.channel < L.CHANNELS && !taken.has(p.channel) ? p.channel : Array.from({ length: L.CHANNELS }, (_, i) => i).find((i) => !taken.has(i));
    if (wish === undefined) { r.dropped.push(`Part ${n + 1} (16 channels at most)`); continue; }
    taken.add(wish);
    const name = L.channelLabel(wish), set = (i, v, what) => { if (!num(v)) return; d[L.at(wish, i)] = clamp(v, 0, 127); r.mapped.push(`${name} ${what}`); };
    if (p.on === false) { set(0, 0, 'level'); r.approximated.push(`${name} off: level 0`); } else if (num(p.level)) set(0, p.level * 127, 'level');
    if (num(p.pan)) set(1, 64 + p.pan * 63, 'pan');
    for (const [k, i] of MODIFY) if (num(p.modify?.[k])) set(i, 64 + p.modify[k] * 63, k);
  }
  if (parts.length) r.dropped.push('The sounds of the parts (the SU700 plays the samples of its song)');
  return { data: d, report: tidy(r) };
}
