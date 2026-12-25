// JD-XA sounds <-> the shared synth model (js/core/mainlib/common.js). Within the family the whole object travels in extra.data, so
// JD-XA -> JD-XA is exact; other instruments get the semantic sections: an analog synth tone as two oscillators with filter, amplifier
// and the first LFO, a digital synth tone as up to three oscillators with the filter, amplifier and LFO of its first partial that is on,
// a program as a performance of 16 parts.

import { COMMON_MODEL, unit, fromUnit, bipolar, fromBipolar, emptyReport } from '../../core/mainlib/common.js';
import { tidy, optionFeatures, placeFeatureReported } from './translate-helpers.js';
import { WAVES } from './roland-jdxa-fw.js';
import { text, io, exact, extra as extraOf, env, setEnv, voice, setVoice, snSynthTranslator } from './roland-sn-translate.js';

const DEV = 'roland-jdxa';

const FAMILIES = [`${DEV}-digital`, 'roland-integra7-synth']; // the same bytes, waves and effects

export function jdxaTranslator(BUILT, { PART }) {
  const extra = (family, d) => extraOf(family, 'JD-XA', d);
  const { toCommon: digitalToCommon, fromCommon: digitalFromCommon } = snSynthTranslator(BUILT.digital, { dev: DEV, model: 'JD-XA', families: FAMILIES, what: 'digital synth tone', tag: 'jdxa', waves: WAVES.pcm });

  // ---------------------------------------------------------------- analog synth tone
  const AFILTERS = ['off', 'lpf', 'lpf', 'lpf', 'hpf', 'bpf']; // BYPASS, LPF1, LPF2, LPF3, HPF, BPF
  const AC = io(BUILT.analog, 'common'), AS = io(BUILT.analog, 'synth');
  const aWaves = () => optionFeatures('osc-wave', AS.options('OSC1 Waveform'), DEV);
  const aLfo = () => optionFeatures('lfo-wave', AS.options('LFO1 Shape'), DEV);
  function analogToCommon(d) {
    const g = AS;
    const osc = (n) => ({ wave: aWaves().find((f) => f.value === g.get(d, `OSC${n} Waveform`))?.id ?? 'saw', coarse: g.get(d, `OSC${n} Pitch Coarse`), fine: g.get(d, `OSC${n} Pitch Fine`), level: unit(g.get(d, `OSC${n} Level`)), control1: unit(g.get(d, `OSC${n} Pulse Width`)) });
    return {
      model: COMMON_MODEL, kind: 'patch', name: text(d, 12),
      voice: voice(AC, d, AC.get(d, 'Unison Switch') ? 'unison' : 'mono'),
      osc: [osc(1), osc(2)],
      mix: { ring: g.get(d, 'OSC Ring Switch') ? 1 : 0, noise: unit(g.get(d, 'AUX Level')) },
      pitch: { lfo1: bipolar(g.get(d, 'LFO1 Pitch Depth'), 0, 63), envDepth: bipolar(g.get(d, 'OSC1 Pitch Env Depth'), 0, 63), env: { attack: unit(g.get(d, 'OSC1 Pitch Env Attack Time')), decay: unit(g.get(d, 'OSC1 Pitch Env Decay')) } },
      filter: {
        type: AFILTERS[g.get(d, 'Filter Type')] ?? 'lpf', slope: 24, cutoff: unit(g.get(d, 'Filter Cutoff')), resonance: unit(g.get(d, 'Filter Resonance')), keyTrack: bipolar(g.get(d, 'Filter Cutoff Keyfollow'), 0, 10),
        envDepth: bipolar(g.get(d, 'Filter Env Depth'), 0, 63), lfo1: bipolar(g.get(d, 'LFO1 Filter Depth'), 0, 63), env: env(g, d, 'Filter'),
      },
      amp: { level: unit(g.get(d, 'AMP Level')), lfo1: bipolar(g.get(d, 'LFO1 Amp Depth'), 0, 63), env: env(g, d, 'AMP') },
      lfo: [1, 2].map((n) => ({ wave: aLfo().find((f) => f.value === g.get(d, `LFO${n} Shape`))?.id ?? 'triangle', rate: unit(g.get(d, `LFO${n} Rate`)), fade: unit(g.get(d, `LFO${n} Fade Time`)) })),
      extra: extra(`${DEV}-analog`, d),
    };
  }
  function analogFromCommon(c, base) {
    const same = exact(c, `${DEV}-analog`, base, 'JD-XA analog synth tone');
    if (same) return same;
    const d = Uint8Array.from(base), report = emptyReport(), choices = [], g = AS;
    const v = c.voice ?? {};
    if (v.mode === 'poly') report.approximated.push('one voice: an analog part is monophonic');
    AC.set(d, 'Unison Switch', v.mode === 'unison' ? 1 : 0);
    setVoice(AC, d, v);
    (c.osc ?? []).slice(0, 2).forEach((o, i) => {
      const n = i + 1;
      if (o.wave !== undefined) g.set(d, `OSC${n} Waveform`, placeFeatureReported(report, choices, `Osc ${n} wave`, 'osc-wave', o.wave, aWaves(), 'saw', { param: g.p(`OSC${n} Waveform`).key }));
      g.set(d, `OSC${n} Pitch Coarse`, o.coarse ?? 0); g.set(d, `OSC${n} Pitch Fine`, o.fine ?? 0); g.set(d, `OSC${n} Level`, fromUnit(o.level ?? 1));
      if (o.control1 !== undefined) g.set(d, `OSC${n} Pulse Width`, fromUnit(o.control1));
    });
    if ((c.osc ?? []).length) report.mapped.push('oscillators');
    if ((c.osc ?? []).length === 1) g.set(d, 'OSC2 Level', 0);
    if ((c.osc ?? []).length > 2) report.dropped.push(`${c.osc.length - 2} oscillators beyond the two of an analog part`);
    if (c.mix?.ring !== undefined) g.set(d, 'OSC Ring Switch', c.mix.ring ? 1 : 0);
    if (c.mix?.noise !== undefined) g.set(d, 'AUX Level', fromUnit(c.mix.noise));
    const f = c.filter;
    if (f) {
      if (f.type && !AFILTERS.includes(f.type)) report.approximated.push(`filter ${f.type} → LPF1`);
      g.set(d, 'Filter Type', Math.max(f.type === 'off' ? 0 : 1, AFILTERS.indexOf(f.type ?? 'lpf'))); g.set(d, 'Filter Cutoff', fromUnit(f.cutoff ?? 1)); g.set(d, 'Filter Resonance', fromUnit(f.resonance));
      g.set(d, 'Filter Cutoff Keyfollow', Math.round((f.keyTrack ?? 0) * 10)); g.set(d, 'Filter Env Depth', Math.round((f.envDepth ?? 0) * 63)); g.set(d, 'LFO1 Filter Depth', Math.round((f.lfo1 ?? 0) * 63));
      setEnv(g, d, 'Filter', f.env); report.mapped.push('filter');
    }
    if (c.amp) { g.set(d, 'AMP Level', fromUnit(c.amp.level ?? 1)); g.set(d, 'LFO1 Amp Depth', Math.round((c.amp.lfo1 ?? 0) * 63)); setEnv(g, d, 'AMP', c.amp.env); report.mapped.push('amplifier'); }
    if (c.pitch) {
      g.set(d, 'LFO1 Pitch Depth', Math.round((c.pitch.lfo1 ?? 0) * 63));
      for (const n of [1, 2]) { g.set(d, `OSC${n} Pitch Env Depth`, Math.round((c.pitch.envDepth ?? 0) * 63)); if (c.pitch.env) { g.set(d, `OSC${n} Pitch Env Attack Time`, fromUnit(c.pitch.env.attack)); g.set(d, `OSC${n} Pitch Env Decay`, fromUnit(c.pitch.env.decay)); } }
    }
    (c.lfo ?? []).slice(0, 2).forEach((l, i) => {
      const n = i + 1;
      if (l.wave !== undefined) g.set(d, `LFO${n} Shape`, placeFeatureReported(report, choices, `LFO ${n} wave`, 'lfo-wave', l.wave, aLfo(), 'triangle', { param: g.p(`LFO${n} Shape`).key }));
      g.set(d, `LFO${n} Rate`, fromUnit(l.rate)); g.set(d, `LFO${n} Fade Time`, fromUnit(l.fade));
    });
    if (c.effects) report.dropped.push('effects (set the tone\'s MFX on its page)');
    return { data: d, report: tidy(report), ...(choices.length ? { choices } : {}) };
  }

  // ---------------------------------------------------------------- program: 16 parts
  const PP = PART.map((_p, n) => io(BUILT.program, `p${n}`));
  const PC = io(BUILT.program, 'common');
  function programToCommon(d) {
    const part = (n) => {
      const g = PP[n];
      return {
        on: !!g.get(d, 'Part Switch') && !g.get(d, 'Mute Switch'), channel: g.get(d, 'Receive Channel'),
        level: unit(g.get(d, 'Part Level')), pan: bipolar(g.get(d, 'Part Pan'), 64, 63), transpose: g.get(d, 'Part Coarse Tune') + 12 * g.get(d, 'Part Octave Shift'), fine: g.get(d, 'Part Fine Tune'),
        low: g.get(d, 'Keyboard Range Lower'), high: g.get(d, 'Keyboard Range Upper'), velLow: g.get(d, 'Velocity Range Lower'), velHigh: g.get(d, 'Velocity Range Upper'),
      };
    };
    return { model: COMMON_MODEL, kind: 'performance', name: text(d, 12), keyMode: 'multi', tempo: PC.get(d, 'Program Tempo') / 100, parts: PART.map((_p, n) => part(n)), extra: extra(`${DEV}-program`, d) };
  }
  function programFromCommon(c, base) {
    const same = exact(c, `${DEV}-program`, base, 'JD-XA program');
    if (same) return same;
    const d = Uint8Array.from(base), report = emptyReport();
    if (c.tempo) PC.set(d, 'Program Tempo', Math.round(c.tempo * 100));
    (c.parts ?? []).slice(0, 16).forEach((p, n) => {
      const g = PP[n];
      if (p.on !== undefined) g.set(d, 'Part Switch', p.on ? 1 : 0);
      if (typeof p.channel === 'number') g.set(d, 'Receive Channel', p.channel & 15);
      if (p.level !== undefined) g.set(d, 'Part Level', fromUnit(p.level));
      if (p.pan !== undefined) g.set(d, 'Part Pan', fromBipolar(p.pan, 64, 63));
      if (p.transpose !== undefined) g.set(d, 'Part Coarse Tune', p.transpose);
      if (p.fine !== undefined) g.set(d, 'Part Fine Tune', p.fine);
      if (p.low !== undefined) g.set(d, 'Keyboard Range Lower', p.low);
      if (p.high !== undefined) g.set(d, 'Keyboard Range Upper', p.high);
      if (p.velLow !== undefined) g.set(d, 'Velocity Range Lower', Math.max(1, p.velLow));
      if (p.velHigh !== undefined) g.set(d, 'Velocity Range Upper', p.velHigh);
      if (p.program !== undefined) report.dropped.push(`part ${n + 1}: the sound of another instrument (each part plays its own tone)`);
      report.mapped.push(`part ${n + 1}`);
    });
    if ((c.parts ?? []).length > 16) report.dropped.push(`${c.parts.length - 16} parts beyond the JD-XA's 16`);
    return { data: d, report: tidy(report) };
  }

  return { digitalToCommon, digitalFromCommon, analogToCommon, analogFromCommon, programToCommon, programFromCommon, attach: () => {} };
}
