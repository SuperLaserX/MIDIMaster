// The sound of the S-1 in the shared sound model (core/mainlib/common.js). It is the voice of the SH-01A with effects and a drawn wave,
// so the translator of the SH-01A does the work. docs/devices/roland-s1.md.
import sh01a from './roland-sh01a.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { readParam, writeParam } from '../../core/model/memmap.js';
import { hashBytes, tidy, clamp } from './translate-helpers.js';

const FAMILY = 'roland-s1', { PATCH } = sh01a._test, patch = sh01a.objects.find((o) => o.key === 'patch'), num = Number.isFinite;
const wide = [(v) => (v > 126 ? 255 : 2 * v), (v) => (v > 253 ? 127 : v >> 1)], same = [(v) => v, (v) => v], pick = (there, here) => [(v) => there[v] ?? 0, (v) => here[v] ?? 0];
/** [key here, key in the SH-01A, there, back] */
const PAIRS = [
  ...Object.entries({ lfoRate: 'LfoRate', oscLfo: 'VcoModDepth', pwm: 'VcoPulseWidth', square: 'MixPwmLevel', saw: 'MixSawLevel', sub: 'MixSubLevel', noise: 'MixNoiseLevel', cutoff: 'VcfCutoff', reso: 'VcfResonance', filterEnv: 'VcfEnvDepth', filterLfo: 'VcfModDepth', filterKey: 'VcfKeyFollow',
    attack: 'EnvAttack', decay: 'EnvDecay', sustain: 'EnvSustain', release: 'EnvRelease', portaTime: 'PortamentoTime', modDepth: 'ModDepth', bendFilter: 'BendDepthVcf' }).map(([a, b]) => [a, b, ...wide]),
  ['bendOsc', 'BendDepthVco', (v) => Math.min(240, 2 * v), (v) => v >> 1], ['range', 'VcoRange', ...same], ['amp', 'VcaEnvMode', ...same], ['poly', 'AsgnMode', ...same],
  ['lfoWave', 'LfoWaveform', ...pick([2, 2, 1, 3, 4, 5], [2, 2, 0, 3, 4, 5])], ['pwmSource', 'VcoPwmSource', ...pick([2, 0, 1], [1, 2, 0])], ['subType', 'MixSubType', ...pick([2, 0, 1], [1, 2, 0])], ['trigger', 'EnvTrgMode', ...pick([1, 0, 2], [1, 0, 2])], ['porta', 'PortamentoMode', ...pick([2, 0, 1], [1, 2, 0])],
];
const FX = [['delay', 'delayTime'], ['reverb', 'reverbTime']], PITCH = /^the pitch to the octave$|^detuning$/, tone = (o) => o?.wave && o.level !== 0 && !/noise|white|pink/i.test(o.wave);
const pitchOf = (o) => (Number(o.coarse) || 0) + (Number(o.fine) || 0) / 100;

export function s1Translator({ T, page, init }) {
  const at = (d, k) => readParam(d, T.by.get(k)), put = (d, k, v) => writeParam(d, T.by.get(k), v);
  const there = (d) => { const x = PATCH.init(); for (const [k, key, to] of PAIRS) writeParam(x, PATCH.by.get(key), to(at(d, k))); return x; };
  return {
    toCommon(d) {
      const c = patch.toCommon(there(d)), cents = Math.round((at(d, 'fine') - 64) * 1200 / 63), semis = Math.round(cents / 100), kind = at(d, 'chorus');
      const osc = c.osc.map((o) => (tone(o) && cents ? { ...o, coarse: o.coarse + semis, fine: cents - 100 * semis } : o)), wave = at(d, 'lfoWave') === 1 ? 'saw-down' : c.lfo[0].wave;
      const effects = { ...(kind ? { modulation: { type: 'Chorus', level: 0.5 } } : {}), ...Object.fromEntries(FX.filter(([k]) => at(d, k)).map(([k, t]) => [k, { type: k === 'delay' ? 'Delay' : 'Reverb', level: at(d, k) / 127, time: at(d, t) / 127 }])) };
      return { ...c, name: page.name(d), osc, lfo: [{ ...c.lfo[0], wave }], effects, extra: { family: FAMILY, model: FAMILY, sound: toBase64(Uint8Array.from(d)), match: hashBytes(Uint8Array.from(d)) } };
    },
    fromCommon(c, base) {
      const own = c?.extra?.family === FAMILY && c.extra.sound ? fromBase64(c.extra.sound) : null, size = page.size;
      if (own?.length === size) return { data: own, report: { mapped: ['the whole sound'], approximated: [], dropped: [] } };
      const d = Uint8Array.from(base?.length === size ? base : init()), { effects: fx = {}, ...rest } = c ?? {}, { data, report: r } = patch.fromCommon(rest, there(d));
      for (const [k, key, , back] of PAIRS) put(d, k, back(readParam(data, PATCH.by.get(key))));
      put(d, 'draw', 0); put(d, 'overtone', 0); // a sound of another device has neither
      if (c?.lfo?.[0]?.wave === 'saw-down') put(d, 'lfoWave', 1);
      const root = (c?.osc ?? []).filter(tone).sort((a, b) => (b.level ?? 1) - (a.level ?? 1))[0];
      if (root && num(pitchOf(root))) {
        const over = pitchOf(root) - 12 * (at(d, 'range') - 3); put(d, 'fine', clamp(64 + Math.round(over * 63 / 12), 0, 127));
        if (Math.abs(over) <= 12) r.approximated = r.approximated.filter((x) => !PITCH.test(x));
      }
      const chorus = fx.modulation; put(d, 'chorus', chorus?.level && /chorus|ensemble|rotary/i.test(chorus.type ?? 'chorus') ? (/rotary/i.test(chorus.type ?? '') ? 3 : 1) : 0);
      if (at(d, 'chorus')) r.approximated.push('the chorus: one of four kinds'); else if (chorus?.level) r.dropped.push(`modulation: ${chorus.type}`);
      for (const [k, t] of FX) { put(d, k, clamp(Math.round(127 * (fx[k]?.level ?? 0)), 0, 127)); if (fx[k]?.level) { if (num(fx[k].time)) put(d, t, clamp(Math.round(127 * fx[k].time), 0, 127)); r.mapped.push(k); } }
      for (const [k, x] of Object.entries(fx)) if (!['modulation', 'delay', 'reverb'].includes(k) && x?.level) r.dropped.push(x.type ? `${k}: ${x.type}` : k);
      page.nameField.set(d, String(c?.name ?? ''));
      return { data: d, report: tidy(r) };
    },
  };
}
