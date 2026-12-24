// Yamaha VL70-m: Head Library translator. The VL element goes to and from every device with it (the EX5's VL voices) byte for byte
// (family yamaha-vl, yamaha-vl.js); a VL70-m voice keeps all of its own bytes besides.

import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes } from './translate-helpers.js';
import { vlToCommon, vlFromCommon } from './yamaha-vl.js';
import * as F from './yamaha-vl70m-format.js';

const MODEL = 'yamaha-vl70m';
const num = (v) => typeof v === 'number' && !Number.isNaN(v);
const at = (l) => F.PART + l;
// part values around 64: [the common model's place, address]
const OFFSETS = [['cutoff', 0x18], ['resonance', 0x19]];

export function voiceToCommon(d) {
  const c = vlToCommon(d.slice(F.ELEMENT, F.ELEMENT + F.VL_SIZE), { model: MODEL });
  const sends = { reverb: d[at(0x13)] / 127, chorus: d[at(0x12)] / 127 };
  return {
    ...c, name: F.voiceName(d), mix: { level: d[at(0x0b)] / 127, pan: d[at(0x0e)] ? (d[at(0x0e)] - 64) / 63 : 0, sends },
    extra: { ...c.extra, ...(d[F.PARTIAL] ? { vl: undefined } : {}), voice: toBase64(d), match: hashBytes(d) },
  };
}

export function voiceFromCommon(c, base) {
  const extra = c?.extra;
  if (extra?.model === MODEL && extra.voice) {
    const src = fromBase64(extra.voice), d = F.voiceInit();
    d.set(src.subarray(0, F.VOICE_SIZE));
    return { data: d, report: { mapped: ['the whole voice (VL70-m)'], approximated: [], dropped: [] } };
  }
  const init = F.voiceInit(), d = Uint8Array.from(base?.length === F.VOICE_SIZE ? base : init), whole = !!extra?.vl;
  const { data, report } = vlFromCommon(c, d.slice(F.ELEMENT, F.ELEMENT + F.VL_SIZE), init.slice(F.ELEMENT, F.ELEMENT + F.VL_SIZE));
  // the reserve bytes the VL70-m holds
  for (const [o, v] of [[61, 127], [62, 0], [64, 0], [68, 0], [69, 127]]) data[o] = v;
  d.set(data, F.ELEMENT);
  d[F.PARTIAL] = 0;
  F.setName(d, c?.name ?? '');
  if (whole) for (const l of [0x18, 0x19, 0x1a, 0x1b, 0x1c, 0x15, 0x16, 0x17, 0x71]) d[at(l)] = 64; // the element as it is
  for (const [k, l] of OFFSETS) if (num(c?.modify?.[k])) d[at(l)] = clamp(64 + c.modify[k] * 63, 0, 127);
  const mix = c?.mix;
  if (num(mix?.level)) { d[at(0x0b)] = clamp(mix.level * 127, 0, 127); report.mapped.push('level'); }
  if (num(mix?.pan)) { d[at(0x0e)] = clamp(64 + mix.pan * 63, 1, 127); report.mapped.push('pan'); }
  if (num(mix?.sends?.reverb)) d[at(0x13)] = clamp(mix.sends.reverb * 127, 0, 127);
  if (num(mix?.sends?.chorus)) d[at(0x12)] = clamp(mix.sends.chorus * 127, 0, 127);
  report.dropped = report.dropped.filter((x) => x !== 'mix');
  return { data: d, report };
}
