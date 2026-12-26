// The tone of the JX-08 in the shared sound model (core/mainlib/common.js). It is the tone of the JX-8P with a few more functions and
// fewer controllers, so the translator of the JX-8P does the work. docs/devices/roland-jx08.md.
import { toCommon, fromCommon, initTone, getName, PARAMS, FIRST, TONE } from './roland-jx-tone.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { hashBytes, tidy } from './translate-helpers.js';

const FAMILY = 'roland-jx08', swap = (top) => [(v) => top - v, (v) => top - v], same = [(v) => v, (v) => v];
const pick = (there, here) => [(v) => there[v] ?? 0, (v) => here[v] ?? 0];
/** The semitones of TUNE over the controller: an octave each way. */
const tune = [(v) => Math.max(-12, Math.min(12, Math.round((v - 64) * 12 / 63))), (v) => 64 + Math.round(v * 63 / 12)];
/** [key in both, to the JX-8P, back]. The fine tuning has its middle at 64 in both. */
const PAIRS = [
  ...['range1', 'range2', 'lfo1', 'envTo1', 'lfo2', 'envTo2', 'mix1', 'mix2', 'mixEnv', 'hpf', 'cutoff', 'reso', 'vcfLfo', 'vcfEnv', 'vcfKey', 'level', 'lfoRate', 'lfoDelay', ...[1, 2].flatMap((n) => ['a', 'd', 's', 'r', 'Key'].map((k) => `env${n}${k}`))].map((k) => [k, ...same]),
  ['wave1', ...swap(3)], ['wave2', ...swap(3)], ['dcoMode', ...swap(3)], ['vcfMode', ...swap(3)], ['lfoWave', ...swap(2)], ['mixMode', ...pick([3, 1], [1, 1, 0, 0])], ['vcaMode', ...pick([2, 0], [1, 1, 0, 0])], ['xmod', ...pick([0, 1, 3], [0, 1, 1, 2])], ['tune1', ...tune], ['tune2', ...tune],
].map(([k, to, from]) => [k, PARAMS.find((p) => p.key === k), to, from]);
const FINE = FIRST + 9;
const VOICES = ['mono', 'poly', 'unison'], EXTRA = /chorus|dynamics|velocity/i;

export function jx08Tone({ T, page, init }) {
  const at = (d, k) => readParam(d, T.by.get(k)), put = (d, k, v) => writeParam(d, T.by.get(k), v);
  const as8P = (d) => { const x = initTone(); for (const [k, p, to] of PAIRS) writeParam(x, p, to(at(d, k))); x[FINE] = at(d, 'fine2'); return x; };
  return {
    toCommon(d) {
      const c = toCommon(as8P(d)), { modulation: _, ...effects } = c.effects ?? {};
      return { ...c, name: page.name(d), effects, velocity: undefined, voice: { mode: VOICES[at(d, 'voices')] ?? 'poly', portamento: { on: at(d, 'porta') === 1, time: at(d, 'portaTime') / 127 } }, extra: { family: FAMILY, model: FAMILY, tone08: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from(d)) } };
    },
    fromCommon(c, base) {
      const own = c?.extra?.family === FAMILY && c.extra.tone08 ? fromBase64(c.extra.tone08) : null, size = page.size;
      if (own?.length === size) return { data: own, report: { mapped: ['the whole tone'], approximated: [], dropped: [] } };
      const d = Uint8Array.from(base?.length === size ? base : init()), { data, report: r } = fromCommon(c ?? {}, as8P(d));
      for (const [k, p, , back] of PAIRS) put(d, k, back(readParam(data, p)));
      put(d, 'fine2', data[FINE] & 127);
      r.mapped = r.mapped.filter((x) => !EXTRA.test(x)).map((x) => (/^the whole tone/.test(x) ? 'the tone of the JX-8P, except its dynamics and chorus' : x)); r.approximated = r.approximated.filter((x) => !EXTRA.test(x));
      if (c?.effects?.modulation?.level && !r.dropped.some((x) => /chorus/i.test(x))) r.dropped.push('the chorus: set it on the unit');
      if (Object.values(c?.velocity?.on === false ? {} : c?.velocity?.depths ?? {}).some(Boolean) && !r.dropped.some((x) => /velocity/i.test(x))) r.dropped.push('velocity: set it on the unit');
      const v = c?.voice;
      if (v?.mode) { put(d, 'voices', { mono: 0, legato: 0, unison: 2 }[v.mode] ?? 1); r.mapped.push('voice mode'); }
      if (v?.portamento) { put(d, 'porta', v.portamento.on ? 1 : 0); if (v.portamento.on) { put(d, 'portaTime', Math.max(0, Math.min(127, Math.round(127 * (v.portamento.time ?? 0.2))))); r.mapped.push('portamento'); } }
      page.nameField.set(d, String(c?.name || (data.length === TONE && c?.extra?.family === 'roland-jx-tone' ? getName(data) : '')).trim());
      return { data: d, report: tidy(r) };
    },
  };
}
