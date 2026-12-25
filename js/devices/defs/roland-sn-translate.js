// What the translators of Roland's JD-Xi generation share (roland-jdxa-translate.js, roland-integra7-translate.js): reading and
// writing by the OS's own names, an exact copy within the family, and the SuperNATURAL synth tone (three partials).

import { readParam, writeParam } from '../../core/model/memmap.js';
import { COMMON_MODEL, unit, fromUnit, bipolar, fromBipolar, emptyReport } from '../../core/mainlib/common.js';
import { tidy, hashBytes, optionFeatures, placeFeatureReported, clamp } from './translate-helpers.js';

const hex = (d) => Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (s) => Uint8Array.from(s.match(/../g).map((x) => parseInt(x, 16)));
export const text = (d, n) => String.fromCharCode(...d.slice(0, n)).trimEnd();

export const io = (built, section) => {
  const find = (plain) => built.params.find((p) => p.section === section && p.plain === plain);
  return {
    p: find,
    get: (d, plain) => { const p = find(plain); return p ? readParam(d, p) : 0; },
    set: (d, plain, v) => { const p = find(plain); if (p && v !== undefined && v !== null && !Number.isNaN(v)) writeParam(d, p, clamp(v, p.min, p.max)); },
    options: (plain) => find(plain)?.options ?? [],
  };
};
/** The whole sound back when it came from one of these families; null: from elsewhere. */
export const exact = (c, families, base, what) => {
  if (![].concat(families).includes(c?.extra?.family) || !c.extra.data) return null;
  const src = unhex(c.extra.data);
  if (src.length !== base.length) return null;
  const report = emptyReport();
  report.mapped.push(`the whole ${what}`);
  return { data: src, report };
};
export const extra = (family, model, d) => ({ family, model, data: hex(d), match: hashBytes(d) });
export const env = (g, d, pre) => ({ attack: unit(g.get(d, `${pre} Env Attack Time`)), decay: unit(g.get(d, `${pre} Env Decay Time`)), sustain: unit(g.get(d, `${pre} Env Sustain Level`)), release: unit(g.get(d, `${pre} Env Release Time`)) });
export const setEnv = (g, d, pre, e) => { if (!e) return; g.set(d, `${pre} Env Attack Time`, fromUnit(e.attack)); g.set(d, `${pre} Env Decay Time`, fromUnit(e.decay)); g.set(d, `${pre} Env Sustain Level`, fromUnit(e.sustain)); g.set(d, `${pre} Env Release Time`, fromUnit(e.release)); };
export const voice = (g, d, mode) => ({ mode, portamento: { on: !!g.get(d, 'Portamento Switch'), time: unit(g.get(d, 'Portamento Time')) }, bendUp: g.get(d, 'Pitch Bend Range Up'), bendDown: g.get(d, 'Pitch Bend Range Down') });
export const setVoice = (g, d, v) => {
  if (v.portamento) { g.set(d, 'Portamento Switch', v.portamento.on ? 1 : 0); g.set(d, 'Portamento Time', fromUnit(v.portamento.time)); }
  if (v.bendUp !== undefined) g.set(d, 'Pitch Bend Range Up', v.bendUp);
  if (v.bendDown !== undefined) g.set(d, 'Pitch Bend Range Down', v.bendDown);
};

/**
 * The SuperNATURAL synth tone. built: its parameters (sections common, t0 to t2); dev: the catalog id; model: the unit's name; families:
 * the tones with the same bytes, the unit's own first; what: the tone in words; tag: marks a wave without a shared name;
 * waves: the names of the PCM waves, number 1 first. The units number them differently: a wave goes over by its name.
 */
export function snSynthTranslator(built, { dev, model, families, what, tag, waves = null }) {
  const family = families[0];
  const DFILTERS = ['off', 'lpf', 'hpf', 'bpf', 'peak', 'lpf', 'lpf', 'lpf']; // BYPASS, LPF1, HPF, BPF, PKG, LPF2, LPF3, LPF4
  const DC = io(built, 'common');
  const DP = [0, 1, 2].map((n) => io(built, `t${n}`));
  const waveIds = () => optionFeatures('osc-wave', DP[0].options('OSC Wave'), dev);
  const lfoIds = () => optionFeatures('lfo-wave', DP[0].options('LFO Shape'), dev);
  const PCM = 7; // OSC Wave
  /** The number of a PCM wave with this very name, or 0. */
  const waveNumber = (w) => { const name = /^rom:(.+)$/.exec(String(w ?? ''))?.[1]; return name && waves ? waves.indexOf(name) + 1 : 0; };
  function toCommon(d) {
    const on = [0, 1, 2].filter((n) => DC.get(d, `Partial${n + 1} Switch`));
    const g = DP[on[0] ?? 0];
    const pcm = (h) => (waves && h.get(d, 'OSC Wave') === PCM && waves[h.get(d, 'Wave Number') - 1] ? `rom:${waves[h.get(d, 'Wave Number') - 1]}` : null);
    const wave = (h) => pcm(h) ?? waveIds().find((f) => f.value === h.get(d, 'OSC Wave'))?.id ?? `${tag}:${h.get(d, 'OSC Wave')}`;
    return {
      model: COMMON_MODEL, kind: 'patch', name: text(d, 12),
      voice: voice(DC, d, DC.get(d, 'Mono Switch') ? 'mono' : DC.get(d, 'Unison Switch') ? 'unison' : 'poly'),
      osc: on.map((n) => ({ wave: wave(DP[n]), coarse: DP[n].get(d, 'OSC Pitch'), fine: DP[n].get(d, 'OSC Detune'), level: unit(DP[n].get(d, 'AMP Level')), control1: unit(DP[n].get(d, 'OSC Pulse Width')) })),
      mix: { ring: DC.get(d, 'RING Switch') === 2 ? 1 : 0 },
      pitch: { lfo1: bipolar(g.get(d, 'LFO Pitch Depth'), 0, 63), envDepth: bipolar(g.get(d, 'OSC Pitch Env Depth'), 0, 63), env: { attack: unit(g.get(d, 'OSC Pitch Env Attack Time')), decay: unit(g.get(d, 'OSC Pitch Env Decay')) } },
      filter: {
        type: DFILTERS[g.get(d, 'FILTER Mode')] ?? 'lpf', slope: g.get(d, 'FILTER Slope') ? 24 : 12, cutoff: unit(g.get(d, 'FILTER Cutoff')), resonance: unit(g.get(d, 'FILTER Resonance')),
        keyTrack: bipolar(g.get(d, 'FILTER Cutoff Keyfollow'), 0, 10), envDepth: bipolar(g.get(d, 'FILTER Env Depth'), 0, 63), lfo1: bipolar(g.get(d, 'LFO Filter Depth'), 0, 63), env: env(g, d, 'FILTER'),
      },
      amp: { level: unit(DC.get(d, 'Tone Level')), lfo1: bipolar(g.get(d, 'LFO Amp Depth'), 0, 63), env: env(g, d, 'AMP') },
      lfo: [{ wave: lfoIds().find((f) => f.value === g.get(d, 'LFO Shape'))?.id ?? 'triangle', rate: unit(g.get(d, 'LFO Rate')), fade: unit(g.get(d, 'LFO Fade Time')) }],
      extra: extra(family, model, d),
    };
  }
  function fromCommon(c, base) {
    const same = exact(c, families, base, what);
    if (same) return same;
    const d = Uint8Array.from(base), report = emptyReport(), choices = [];
    const v = c.voice ?? {};
    DC.set(d, 'Mono Switch', v.mode === 'mono' ? 1 : 0); DC.set(d, 'Unison Switch', v.mode === 'unison' ? 1 : 0);
    setVoice(DC, d, v);
    report.mapped.push('voice mode, portamento, bend range');
    const oscs = (c.osc ?? []).slice(0, 3);
    if ((c.osc ?? []).length > 3) report.dropped.push(`${c.osc.length - 3} oscillators beyond the three partials`);
    [0, 1, 2].forEach((n) => {
      const o = oscs[n], g = DP[n];
      DC.set(d, `Partial${n + 1} Switch`, o || (!oscs.length && n === 0) ? 1 : 0); DC.set(d, `Partial${n + 1} Select`, o || n === 0 ? 1 : 0);
      if (!o) return;
      if (waveNumber(o.wave)) { g.set(d, 'OSC Wave', PCM); g.set(d, 'Wave Number', waveNumber(o.wave)); } else if (o.wave !== undefined) g.set(d, 'OSC Wave', placeFeatureReported(report, choices, `Osc ${n + 1} wave`, 'osc-wave', o.wave, waveIds(), 'saw', { param: g.p('OSC Wave').key }));
      g.set(d, 'OSC Pitch', o.coarse ?? 0); g.set(d, 'OSC Detune', o.fine ?? 0); g.set(d, 'AMP Level', fromUnit(o.level ?? 1));
      if (o.control1 !== undefined) g.set(d, 'OSC Pulse Width', fromUnit(o.control1));
      const f = c.filter;
      if (f) {
        g.set(d, 'FILTER Mode', Math.max(0, DFILTERS.indexOf(f.type === 'notch' ? 'peak' : f.type ?? 'lpf'))); g.set(d, 'FILTER Slope', (f.slope ?? 24) >= 18 ? 1 : 0);
        g.set(d, 'FILTER Cutoff', fromUnit(f.cutoff ?? 1)); g.set(d, 'FILTER Resonance', fromUnit(f.resonance)); g.set(d, 'FILTER Cutoff Keyfollow', Math.round((f.keyTrack ?? 0) * 10));
        g.set(d, 'FILTER Env Depth', Math.round((f.envDepth ?? 0) * 63)); g.set(d, 'LFO Filter Depth', Math.round((f.lfo1 ?? 0) * 63)); setEnv(g, d, 'FILTER', f.env);
      }
      if (c.amp) { g.set(d, 'LFO Amp Depth', Math.round((c.amp.lfo1 ?? 0) * 63)); setEnv(g, d, 'AMP', c.amp.env); }
      if (c.pitch) { g.set(d, 'LFO Pitch Depth', Math.round((c.pitch.lfo1 ?? 0) * 63)); g.set(d, 'OSC Pitch Env Depth', Math.round((c.pitch.envDepth ?? 0) * 63)); if (c.pitch.env) { g.set(d, 'OSC Pitch Env Attack Time', fromUnit(c.pitch.env.attack)); g.set(d, 'OSC Pitch Env Decay', fromUnit(c.pitch.env.decay)); } }
      const l = c.lfo?.[0];
      if (l) { if (l.wave !== undefined) g.set(d, 'LFO Shape', placeFeatureReported(report, choices, 'LFO wave', 'lfo-wave', l.wave, lfoIds(), 'triangle', { param: g.p('LFO Shape').key })); g.set(d, 'LFO Rate', fromUnit(l.rate)); g.set(d, 'LFO Fade Time', fromUnit(l.fade)); }
    });
    if (oscs.length) report.mapped.push('oscillators');
    if (c.filter) report.mapped.push('filter');
    if (c.amp) { DC.set(d, 'Tone Level', fromUnit(c.amp.level ?? 0.8)); report.mapped.push('amplifier'); }
    if (c.mix?.ring !== undefined) DC.set(d, 'RING Switch', c.mix.ring ? 2 : 0);
    if (c.mix?.noise) report.dropped.push('noise level (a partial can be set to NOISE)');
    if ((c.lfo ?? []).length > 1) report.approximated.push('the first LFO only');
    if (c.effects) report.dropped.push('effects (set the tone\'s MFX on its page)');
    return { data: d, report: tidy(report), ...(choices.length ? { choices } : {}) };
  }
  return { toCommon, fromCommon };
}
