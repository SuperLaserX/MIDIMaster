// JD-Xi sounds <-> the shared synth model (js/core/mainlib/common.js). Within the family the whole object travels in extra.data, so
// JD-Xi -> JD-Xi is exact; other instruments get the semantic sections: a digital synth tone as up to three oscillators with the filter,
// amplifier and LFO of its first partial that is on, an analog synth tone as one oscillator with a sub oscillator, a program as a
// performance of four parts, a drum kit by its keys' names, levels and pans.

import { readParam, writeParam } from '../../core/model/memmap.js';
import { COMMON_MODEL, unit, fromUnit, bipolar, fromBipolar, emptyReport } from '../../core/mainlib/common.js';
import { tidy, hashBytes, optionFeatures, placeFeatureReported, clamp } from './translate-helpers.js';

const DEV = 'roland-jdxi';
const hex = (d) => Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
const unhex = (s) => Uint8Array.from(s.match(/../g).map((x) => parseInt(x, 16)));
const text = (d, n) => String.fromCharCode(...d.slice(0, n)).trimEnd();

export function jdxiTranslator(BUILT, { PART, partPick, MSB, OWN }) {
  const io = (built, section) => {
    const find = (plain) => built.params.find((p) => p.section === section && p.plain === plain);
    return {
      p: find,
      get: (d, plain) => { const p = find(plain); return p ? readParam(d, p) : 0; },
      set: (d, plain, v) => { const p = find(plain); if (p && v !== undefined && v !== null && !Number.isNaN(v)) writeParam(d, p, clamp(v, p.min, p.max)); },
      options: (plain) => find(plain)?.options ?? [],
    };
  };
  const exact = (c, family, base, what) => {
    if (c?.extra?.family !== family || !c.extra.data) return null;
    const src = unhex(c.extra.data);
    if (src.length !== base.length) return null;
    const report = emptyReport();
    report.mapped.push(`the whole ${what}`);
    return { data: src, report };
  };
  const extra = (family, d) => ({ family, model: 'JD-Xi', data: hex(d), match: hashBytes(d) });
  const env = (g, d, pre) => ({ attack: unit(g.get(d, `${pre} Env Attack Time`)), decay: unit(g.get(d, `${pre} Env Decay Time`)), sustain: unit(g.get(d, `${pre} Env Sustain Level`)), release: unit(g.get(d, `${pre} Env Release Time`)) });
  const setEnv = (g, d, pre, e) => { if (!e) return; g.set(d, `${pre} Env Attack Time`, fromUnit(e.attack)); g.set(d, `${pre} Env Decay Time`, fromUnit(e.decay)); g.set(d, `${pre} Env Sustain Level`, fromUnit(e.sustain)); g.set(d, `${pre} Env Release Time`, fromUnit(e.release)); };
  const FILTERS = ['off', 'lpf', 'hpf', 'bpf', 'peak', 'lpf', 'lpf', 'lpf']; // BYPASS, LPF, HPF, BPF, PKG, LPF2, LPF3, LPF4

  // ---------------------------------------------------------------- digital synth tone
  const DC = io(BUILT.digital, 'common');
  const DP = [0, 1, 2].map((n) => io(BUILT.digital, `t${n}`));
  const waveIds = () => optionFeatures('osc-wave', DP[0].options('OSC Wave'), DEV);
  const lfoIds = () => optionFeatures('lfo-wave', DP[0].options('LFO Shape'), DEV);
  function digitalToCommon(d) {
    const on = [0, 1, 2].filter((n) => DC.get(d, `Partial${n + 1} Switch`));
    const g = DP[on[0] ?? 0];
    const wave = (h) => waveIds().find((f) => f.value === h.get(d, 'OSC Wave'))?.id ?? `jdxi:${h.get(d, 'OSC Wave')}`;
    return {
      model: COMMON_MODEL, kind: 'patch', name: text(d, 12),
      voice: { mode: DC.get(d, 'Mono Switch') ? 'mono' : DC.get(d, 'Unison Switch') ? 'unison' : 'poly', portamento: { on: !!DC.get(d, 'Portamento Switch'), time: unit(DC.get(d, 'Portamento Time')) }, bendUp: DC.get(d, 'Pitch Bend Range Up'), bendDown: DC.get(d, 'Pitch Bend Range Down') },
      osc: on.map((n) => ({ wave: wave(DP[n]), coarse: DP[n].get(d, 'OSC Pitch'), fine: DP[n].get(d, 'OSC Detune'), level: unit(DP[n].get(d, 'AMP Level')), control1: unit(DP[n].get(d, 'OSC Pulse Width')) })),
      mix: { ring: DC.get(d, 'RING Switch') === 2 ? 1 : 0 },
      pitch: { lfo1: bipolar(g.get(d, 'LFO Pitch Depth'), 0, 63), envDepth: bipolar(g.get(d, 'OSC Pitch Env Depth'), 0, 63), env: { attack: unit(g.get(d, 'OSC Pitch Env Attack Time')), decay: unit(g.get(d, 'OSC Pitch Env Decay')) } },
      filter: {
        type: FILTERS[g.get(d, 'FILTER Mode')] ?? 'lpf', slope: g.get(d, 'FILTER Slope') ? 24 : 12, cutoff: unit(g.get(d, 'FILTER Cutoff')), resonance: unit(g.get(d, 'FILTER Resonance')),
        keyTrack: bipolar(g.get(d, 'FILTER Cutoff Keyfollow'), 0, 10), envDepth: bipolar(g.get(d, 'FILTER Env Depth'), 0, 63), lfo1: bipolar(g.get(d, 'LFO Filter Depth'), 0, 63), env: env(g, d, 'FILTER'),
      },
      amp: { level: unit(DC.get(d, 'Tone Level')), lfo1: bipolar(g.get(d, 'LFO Amp Depth'), 0, 63), env: env(g, d, 'AMP') },
      lfo: [{ wave: lfoIds().find((f) => f.value === g.get(d, 'LFO Shape'))?.id ?? 'triangle', rate: unit(g.get(d, 'LFO Rate')), fade: unit(g.get(d, 'LFO Fade Time')) }],
      extra: extra(`${DEV}-digital`, d),
    };
  }
  function digitalFromCommon(c, base) {
    const same = exact(c, `${DEV}-digital`, base, 'JD-Xi digital synth tone');
    if (same) return same;
    const d = Uint8Array.from(base), report = emptyReport(), choices = [];
    const v = c.voice ?? {};
    DC.set(d, 'Mono Switch', v.mode === 'mono' ? 1 : 0); DC.set(d, 'Unison Switch', v.mode === 'unison' ? 1 : 0);
    if (v.portamento) { DC.set(d, 'Portamento Switch', v.portamento.on ? 1 : 0); DC.set(d, 'Portamento Time', fromUnit(v.portamento.time)); }
    if (v.bendUp !== undefined) DC.set(d, 'Pitch Bend Range Up', v.bendUp);
    if (v.bendDown !== undefined) DC.set(d, 'Pitch Bend Range Down', v.bendDown);
    report.mapped.push('voice mode, portamento, bend range');
    const oscs = (c.osc ?? []).slice(0, 3);
    if ((c.osc ?? []).length > 3) report.dropped.push(`${c.osc.length - 3} oscillators beyond the three partials`);
    [0, 1, 2].forEach((n) => {
      const o = oscs[n], g = DP[n];
      DC.set(d, `Partial${n + 1} Switch`, o || (!oscs.length && n === 0) ? 1 : 0); DC.set(d, `Partial${n + 1} Select`, o || n === 0 ? 1 : 0);
      if (!o) return;
      const p = g.p('OSC Wave');
      if (o.wave !== undefined) g.set(d, 'OSC Wave', placeFeatureReported(report, choices, `Osc ${n + 1} wave`, 'osc-wave', o.wave, waveIds(), 'saw', { param: p.key }));
      g.set(d, 'OSC Pitch', o.coarse ?? 0); g.set(d, 'OSC Detune', o.fine ?? 0); g.set(d, 'AMP Level', fromUnit(o.level ?? 1));
      if (o.control1 !== undefined) g.set(d, 'OSC Pulse Width', fromUnit(o.control1));
      const f = c.filter;
      if (f) {
        g.set(d, 'FILTER Mode', Math.max(0, FILTERS.indexOf(f.type === 'notch' ? 'peak' : f.type ?? 'lpf'))); g.set(d, 'FILTER Slope', (f.slope ?? 24) >= 18 ? 1 : 0);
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
    if (c.effects) report.dropped.push('effects (they belong to the program)');
    return { data: d, report: tidy(report), ...(choices.length ? { choices } : {}) };
  }

  // ---------------------------------------------------------------- analog synth tone
  const AC = io(BUILT.analog, 'common');
  const aWaves = () => optionFeatures('osc-wave', AC.options('OSC Waveform'), DEV);
  const aLfo = () => optionFeatures('lfo-wave', AC.options('LFO Shape'), DEV);
  function analogToCommon(d) {
    const g = AC;
    return {
      model: COMMON_MODEL, kind: 'patch', name: text(d, 12),
      voice: { mode: 'mono', portamento: { on: !!g.get(d, 'Portamento Switch'), time: unit(g.get(d, 'Portamento Time')) }, bendUp: g.get(d, 'Pitch Bend Range Up'), bendDown: g.get(d, 'Pitch Bend Range Down') },
      osc: [{ wave: aWaves().find((f) => f.value === g.get(d, 'OSC Waveform'))?.id ?? 'saw', coarse: g.get(d, 'OSC Pitch Coarse'), fine: g.get(d, 'OSC Pitch Fine'), level: 1, control1: unit(g.get(d, 'OSC Pulse Width')) }],
      mix: { sub: g.get(d, 'Sub Oscillator Type') ? 1 : 0 },
      pitch: { lfo1: bipolar(g.get(d, 'LFO Pitch Depth'), 0, 63), envDepth: bipolar(g.get(d, 'OSC Pitch Env Depth'), 0, 63), env: { attack: unit(g.get(d, 'OSC Pitch Env Attack Time')), decay: unit(g.get(d, 'OSC Pitch Env Decay')) } },
      filter: {
        type: g.get(d, 'Filter Switch') ? 'lpf' : 'off', slope: 24, cutoff: unit(g.get(d, 'Filter Cutoff')), resonance: unit(g.get(d, 'Filter Resonance')), keyTrack: bipolar(g.get(d, 'Filter Cutoff Keyfollow'), 0, 10),
        envDepth: bipolar(g.get(d, 'Filter Env Depth'), 0, 63), lfo1: bipolar(g.get(d, 'LFO Filter Depth'), 0, 63), env: env(g, d, 'Filter'),
      },
      amp: { level: unit(g.get(d, 'AMP Level')), lfo1: bipolar(g.get(d, 'LFO Amp Depth'), 0, 63), env: env(g, d, 'AMP') },
      lfo: [{ wave: aLfo().find((f) => f.value === g.get(d, 'LFO Shape'))?.id ?? 'triangle', rate: unit(g.get(d, 'LFO Rate')), fade: unit(g.get(d, 'LFO Fade Time')) }],
      extra: extra(`${DEV}-analog`, d),
    };
  }
  function analogFromCommon(c, base) {
    const same = exact(c, `${DEV}-analog`, base, 'JD-Xi analog synth tone');
    if (same) return same;
    const d = Uint8Array.from(base), report = emptyReport(), choices = [], g = AC;
    const v = c.voice ?? {};
    if (v.mode && v.mode !== 'mono') report.approximated.push('one voice: the analog synth is monophonic');
    if (v.portamento) { g.set(d, 'Portamento Switch', v.portamento.on ? 1 : 0); g.set(d, 'Portamento Time', fromUnit(v.portamento.time)); }
    if (v.bendUp !== undefined) g.set(d, 'Pitch Bend Range Up', v.bendUp);
    if (v.bendDown !== undefined) g.set(d, 'Pitch Bend Range Down', v.bendDown);
    const o = c.osc?.[0];
    if (o) {
      if (o.wave !== undefined) g.set(d, 'OSC Waveform', placeFeatureReported(report, choices, 'Osc wave', 'osc-wave', o.wave, aWaves(), 'saw', { param: g.p('OSC Waveform').key }));
      g.set(d, 'OSC Pitch Coarse', o.coarse ?? 0); g.set(d, 'OSC Pitch Fine', o.fine ?? 0);
      if (o.control1 !== undefined) g.set(d, 'OSC Pulse Width', fromUnit(o.control1));
      report.mapped.push('oscillator');
    }
    if ((c.osc ?? []).length > 1) report.dropped.push(`${c.osc.length - 1} oscillators beyond the one of the analog synth`);
    g.set(d, 'Sub Oscillator Type', c.mix?.sub ? 1 : 0);
    const f = c.filter;
    if (f) {
      if (f.type && !['lpf', 'off'].includes(f.type)) report.approximated.push(`filter ${f.type} → LPF`);
      g.set(d, 'Filter Switch', f.type === 'off' ? 0 : 1); g.set(d, 'Filter Cutoff', fromUnit(f.cutoff ?? 1)); g.set(d, 'Filter Resonance', fromUnit(f.resonance)); g.set(d, 'Filter Cutoff Keyfollow', Math.round((f.keyTrack ?? 0) * 10));
      g.set(d, 'Filter Env Depth', Math.round((f.envDepth ?? 0) * 63)); g.set(d, 'LFO Filter Depth', Math.round((f.lfo1 ?? 0) * 63)); setEnv(g, d, 'Filter', f.env); report.mapped.push('filter');
    }
    if (c.amp) { g.set(d, 'AMP Level', fromUnit(c.amp.level ?? 1)); g.set(d, 'LFO Amp Depth', Math.round((c.amp.lfo1 ?? 0) * 63)); setEnv(g, d, 'AMP', c.amp.env); report.mapped.push('amplifier'); }
    if (c.pitch) { g.set(d, 'LFO Pitch Depth', Math.round((c.pitch.lfo1 ?? 0) * 63)); g.set(d, 'OSC Pitch Env Depth', Math.round((c.pitch.envDepth ?? 0) * 63)); if (c.pitch.env) { g.set(d, 'OSC Pitch Env Attack Time', fromUnit(c.pitch.env.attack)); g.set(d, 'OSC Pitch Env Decay', fromUnit(c.pitch.env.decay)); } }
    const l = c.lfo?.[0];
    if (l) { if (l.wave !== undefined) g.set(d, 'LFO Shape', placeFeatureReported(report, choices, 'LFO wave', 'lfo-wave', l.wave, aLfo(), 'triangle', { param: g.p('LFO Shape').key })); g.set(d, 'LFO Rate', fromUnit(l.rate)); g.set(d, 'LFO Fade Time', fromUnit(l.fade)); }
    if (c.effects) report.dropped.push('effects (they belong to the program)');
    return { data: d, report: tidy(report), ...(choices.length ? { choices } : {}) };
  }

  // ---------------------------------------------------------------- program: four parts
  const PP = [0, 1, 2, 3].map((n) => io(BUILT.program, `p${n}`));
  const PC = io(BUILT.program, 'common');
  function programToCommon(d) {
    const part = (n) => {
      const g = PP[n], at = partPick[n].at;
      return {
        on: !!g.get(d, 'Part Switch') && !g.get(d, 'Mute Switch'), channel: g.get(d, 'Receive Channel'),
        program: d[at + 1] === OWN ? undefined : { msb: d[at], lsb: d[at + 1], pc: d[at + 2] },
        level: unit(g.get(d, 'Part Level')), pan: bipolar(g.get(d, 'Part Pan'), 64, 63), transpose: g.get(d, 'Part Coarse Tune') + 12 * g.get(d, 'Part Octave Shift'), fine: g.get(d, 'Part Fine Tune'),
        low: g.get(d, 'Keyboard Range Lower'), high: g.get(d, 'Keyboard Range Upper'), velLow: g.get(d, 'Velocity Range Lower'), velHigh: g.get(d, 'Velocity Range Upper'),
      };
    };
    return { model: COMMON_MODEL, kind: 'performance', name: text(d, 16), keyMode: 'multi', tempo: PC.get(d, 'Program Tempo') / 100, parts: [0, 1, 2, 3].map(part), extra: extra(`${DEV}-program`, d) };
  }
  function programFromCommon(c, base) {
    const same = exact(c, `${DEV}-program`, base, 'JD-Xi program');
    if (same) return same;
    const d = Uint8Array.from(base), report = emptyReport();
    if (c.tempo) PC.set(d, 'Program Tempo', Math.round(c.tempo * 100));
    (c.parts ?? []).slice(0, 4).forEach((p, n) => {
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
      if (p.program !== undefined) report.dropped.push(`part ${n + 1}: the sound of another instrument (select a tone on the part)`);
      report.mapped.push(`part ${n + 1}`);
    });
    if ((c.parts ?? []).length > 4) report.dropped.push(`${c.parts.length - 4} parts beyond the JD-Xi's four`);
    return { data: d, report: tidy(report) };
  }

  // ---------------------------------------------------------------- drum kit
  const KP = BUILT.kit.parts.filter((p) => p.fw === 'drum');
  const KG = KP.map((p) => io(BUILT.kit, p.section));
  function kitToCommon(d) {
    const notes = KP.map((p, i) => ({ note: 21 + i, name: String.fromCharCode(...d.slice(p.offset, p.offset + 12)).trimEnd(), on: !!KG[i].get(d, 'WMT1 Wave Switch'), level: unit(KG[i].get(d, 'Partial Level')), pan: bipolar(KG[i].get(d, 'Partial Pan'), 64, 63) }));
    return { model: COMMON_MODEL, kind: 'rhythm', name: text(d, 12), notes, extra: extra(`${DEV}-kit`, d) };
  }
  function kitFromCommon(c, base) {
    const same = exact(c, `${DEV}-kit`, base, 'JD-Xi drum kit');
    if (same) return same;
    const d = Uint8Array.from(base), report = emptyReport();
    for (const n of c.notes ?? []) {
      const i = n.note - 21;
      if (i < 0 || i >= KP.length) continue;
      if (n.level !== undefined) KG[i].set(d, 'Partial Level', fromUnit(n.level));
      if (n.pan !== undefined) KG[i].set(d, 'Partial Pan', fromBipolar(n.pan, 64, 63));
    }
    if ((c.notes ?? []).length) report.mapped.push('levels and pans of the keys');
    report.dropped.push('the sounds of the keys: another instrument\'s waves are not in the JD-Xi');
    return { data: d, report: tidy(report) };
  }

  return { digitalToCommon, digitalFromCommon, analogToCommon, analogFromCommon, programToCommon, programFromCommon, kitToCommon, kitFromCommon, attach: () => {}, _parts: PART, _msb: MSB };
}
