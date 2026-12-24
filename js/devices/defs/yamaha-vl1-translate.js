// Yamaha VL1: Head Library translator. A VL1 voice keeps all of its bytes; element 1 goes to and from the other units with a VL
// element (family yamaha-vl, yamaha-vl.js): the acoustic model byte for byte, the controllers as far as both have them.

import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, tidy } from './translate-helpers.js';
import { vlToCommon, vlFromCommon, VL_SIZE } from './yamaha-vl.js';
import { initVl } from './yamaha-ex-vl.js';
import * as F from './yamaha-vl1-format.js';

const MODEL = 'yamaha-vl1';
const num = (v) => typeof v === 'number' && !Number.isNaN(v);
const element = (d, e) => d.slice(F.EL[e], F.EL[e] + F.ELE_SIZE);

function voiceToCommon(d) {
  const vl = F.toVl(element(d, 0), initVl());
  vl[63] = d[41]; vl[65] = d[43]; // note shift and random pitch are the voice's here
  const c = vlToCommon(vl, { model: MODEL }), pan = (F.getValue(d, 49, 86) + F.getValue(d, 50, 86)) / 126;
  return {
    ...c, name: F.voiceName(d),
    mix: { level: d[47] / 127, pan: clamp(pan * 100, -100, 100) / 100 },
    extra: { ...c.extra, voice: toBase64(d), match: hashBytes(d.subarray(F.NAME_LEN)) },
  };
}

function voiceFromCommon(c, base) {
  const extra = c?.extra;
  if (extra?.model === MODEL && extra.voice) {
    const raw = fromBase64(extra.voice), d = F.fitVoice(raw, F.VOICE_SIZE);
    if (raw.length < F.VOICE_SIZE) { d[F.VOICE_MODE] = 0; d[F.KEY_MODE] = 0; d[62] = 1; } // a VL7's: element 1 alone, with the modulation effect
    return { data: d, report: { mapped: ['the whole voice (VL1, VL7, VL1-m)'], approximated: [], dropped: [] } };
  }
  const d = Uint8Array.from(base?.length === F.VOICE_SIZE ? base : F.voiceInit()), whole = extra?.family === 'yamaha-vl' && !!extra.vl;
  const was = element(d, 0);
  const { data, report } = vlFromCommon(c, F.toVl(was, initVl()), initVl());
  d.set(F.fromVl(data.subarray(0, VL_SIZE), whole ? F.elementInit() : was), F.EL[0]);
  F.setName(d, c?.name ?? '');
  if (whole) {
    d[F.VOICE_MODE] = 0; d[F.KEY_MODE] = 0;
    d[41] = data[63]; d[43] = data[65];
    report.mapped = ['the acoustic model (same VL element)', 'controllers'];
    report.approximated.push('modulation effects and settings of the other unit outside the VL element');
  }
  const mix = c?.mix;
  if (num(mix?.level)) { d[47] = clamp(mix.level * 127, 0, 127); report.mapped.push('level'); }
  if (num(mix?.pan)) { const at = (x) => clamp(x, -64, 63) & 127; d[49] = at(-64 + Math.max(0, mix.pan) * 127); d[50] = at(63 + Math.min(0, mix.pan) * 127); report.mapped.push('pan'); }
  report.dropped = report.dropped.filter((x) => x !== 'mix');
  return { data: d, report: tidy(report) };
}

/** toCommon and fromCommon of a unit: the VL7 has the first element only. */
export function voiceTranslator(unit) {
  if (unit.elements > 1) return { toCommon: voiceToCommon, fromCommon: voiceFromCommon };
  return {
    toCommon: (d) => {
      const c = voiceToCommon(F.fitVoice(d, F.VOICE_SIZE));
      return { ...c, extra: { ...c.extra, voice: toBase64(d), match: hashBytes(d.subarray(F.NAME_LEN)) } };
    },
    fromCommon: (c, base) => {
      if (c?.extra?.model === MODEL && c.extra.voice) {
        const raw = fromBase64(c.extra.voice), second = raw.length > F.ONE_SIZE && raw[F.VOICE_MODE] === 1;
        return { data: F.fitVoice(raw, F.ONE_SIZE), report: { mapped: [second ? 'the voice with element 1' : 'the whole voice'], approximated: [], dropped: second ? ['element 2 (the VL7 has one)'] : [] } };
      }
      const { data, report } = voiceFromCommon(c, base ? F.fitVoice(base, F.VOICE_SIZE) : undefined);
      return { data: data.slice(0, F.ONE_SIZE), report };
    },
  };
}
