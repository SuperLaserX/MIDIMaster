// GR-55 patches <-> the shared synth model (js/core/mainlib/common.js). GR-55 to GR-55 the whole patch travels in extra.data and is exact.
// Other instruments get the two PCM tones as oscillators with the filter, envelopes and LFO of the first tone that is on. Those settings
// are offsets on what the PCM tone holds itself, so they go over as amounts around the middle.

import { COMMON_MODEL, unit as amount, fromUnit, bipolar, emptyReport } from '../../core/mainlib/common.js';
import { tidy, optionFeatures, placeFeatureReported } from './translate-helpers.js';
import { io, exact, extra } from './roland-sn-translate.js';

const DEV = 'roland-gr55';
const FAMILY = `${DEV}-patch`;
const FILTERS = ['off', 'lpf', 'bpf', 'hpf', 'peak', 'lpf', 'lpf', null]; // the OS's list: OFF, LPF, BPF, HPF, PKG, LPF2, LPF3, TONE
const mid = (v) => amount(v + 64); // an offset of -64 to 63 as 0 to 1
const fromMid = (u) => fromUnit(u) - 64;

export function gr55Translator(built, { unit, modeOf }) {
  const T = [0, 1].map((n) => io(built, `t${n}`));
  const C = io(built, 'common');
  const tone = (n) => built.params.find((p) => p.section === `t${n}` && p.label === 'Tone');
  const waves = () => optionFeatures('osc-wave', tone(0).options.map(([v, s]) => [v, s.slice(4)]), DEV);
  const env = (g, d, pre) => ({ attack: mid(g.get(d, `${pre} Env Time 1 Offset`)), decay: mid(g.get(d, `${pre} Env Time 2 Offset`)), sustain: mid(g.get(d, `${pre} Env Level 3 Offset`)), release: mid(g.get(d, `${pre} Env Time 4 Offset`)) });
  const setEnv = (g, d, pre, e) => { if (!e) return; for (const [k, l] of [['attack', 'Time 1'], ['decay', 'Time 2'], ['sustain', 'Level 3'], ['release', 'Time 4']]) if (e[k] !== undefined) g.set(d, `${pre} Env ${l} Offset`, fromMid(e[k])); };
  const muted = (g, d) => g.get(d, 'Mute Switch') === 1;

  function toCommon(d) {
    const on = [0, 1].filter((n) => !muted(T[n], d)), g = T[on[0] ?? 0], list = waves();
    const type = FILTERS[g.get(d, 'TVF Filter Type')];
    return {
      model: COMMON_MODEL, kind: 'patch', name: String.fromCharCode(...d.slice(1, 17)).trimEnd(), tempo: C.get(d, 'Patch Tempo'),
      voice: { mode: g.get(d, 'Legato Switch') ? 'legato' : 'poly', portamento: { on: g.get(d, 'Part Portamento Switch') === 1, time: amount(g.get(d, 'Portamento Time')) } },
      osc: on.map((n) => { const v = tone(n).get(d); return { wave: list.find((f) => f.value === v)?.id ?? `rom:${(tone(n).options.find(([x]) => x === v)?.[1] ?? '').slice(4)}`, coarse: T[n].get(d, 'Part Coarse Tune') + 12 * T[n].get(d, 'Part Octave Shift'), fine: T[n].get(d, 'Part Fine Tune'), level: amount(T[n].get(d, 'Part Level')) }; }),
      filter: { ...(type ? { type } : {}), cutoff: mid(g.get(d, 'TVF Cutoff Frequency Offset')), resonance: mid(g.get(d, 'TVF Resonance Offset')), envDepth: bipolar(g.get(d, 'TVF Env Depth Offset'), 0, 63), lfo1: bipolar(g.get(d, 'LFO1 TVF Depth Offset'), 0, 63), lfo2: bipolar(g.get(d, 'LFO2 TVF Depth Offset'), 0, 63), env: env(g, d, 'TVF') },
      amp: { level: Math.min(1, C.get(d, 'Patch Level') / 100), lfo1: bipolar(g.get(d, 'LFO1 TVA Depth Offset'), 0, 63), lfo2: bipolar(g.get(d, 'LFO2 TVA Depth Offset'), 0, 63), env: env(g, d, 'TVA') },
      pitch: { lfo1: bipolar(g.get(d, 'LFO1 Pitch Depth Offset'), 0, 63), lfo2: bipolar(g.get(d, 'LFO2 Pitch Depth Offset'), 0, 63), envDepth: bipolar(g.get(d, 'Pitch Env Offset'), 0, 12) },
      extra: extra(FAMILY, 'GR-55', d),
    };
  }

  function fromCommon(c, base) {
    const same = exact(c, FAMILY, base, 'GR-55 patch');
    if (same) { if (modeOf(same.data) !== unit.mode) same.report.dropped.push(`the mode: the patch is for ${modeOf(same.data) ? 'BASS' : 'GUITAR'} mode, the GR-55 is in the other one`); return same; }
    const d = Uint8Array.from(base), report = emptyReport(), choices = [], osc = (c.osc ?? []).slice(0, 2);
    osc.forEach((o, n) => {
      const g = T[n], named = waves().find((f) => `rom:${f.label}` === o.wave); // a tone of our own list by its name
      if (named) { tone(n).set(d, named.value); report.mapped.push(`PCM tone ${n + 1}`); } else if (o.wave !== undefined) tone(n).set(d, placeFeatureReported(report, choices, `PCM tone ${n + 1}`, 'osc-wave', o.wave, waves(), 'saw', { param: tone(n).key }));
      if (typeof o.coarse === 'number') { const oct = Math.max(-3, Math.min(3, Math.trunc(o.coarse / 12))); g.set(d, 'Part Octave Shift', oct); g.set(d, 'Part Coarse Tune', o.coarse - 12 * oct); }
      g.set(d, 'Part Fine Tune', o.fine ?? 0); g.set(d, 'Part Level', fromUnit(o.level ?? 0.8)); g.set(d, 'Mute Switch', 0);
    });
    if (osc.length) report.mapped.push('oscillators');
    if (osc.length === 1) T[1].set(d, 'Mute Switch', 1);
    if ((c.osc ?? []).length > 2) report.dropped.push(`${c.osc.length - 2} oscillators beyond the two PCM tones`);
    for (const g of T.slice(0, Math.max(1, osc.length))) {
      const f = c.filter;
      if (f) {
        const t = FILTERS.indexOf(f.type); if (f.type) { g.set(d, 'TVF Filter Type', t < 0 ? 1 : t); if (t < 0) report.approximated.push(`filter ${f.type} → LPF`); }
        if (f.cutoff !== undefined) g.set(d, 'TVF Cutoff Frequency Offset', fromMid(f.cutoff)); if (f.resonance !== undefined) g.set(d, 'TVF Resonance Offset', fromMid(f.resonance));
        if (f.envDepth !== undefined) g.set(d, 'TVF Env Depth Offset', Math.round(f.envDepth * 63)); setEnv(g, d, 'TVF', f.env);
        for (const k of [1, 2]) if (f[`lfo${k}`] !== undefined) g.set(d, `LFO${k} TVF Depth Offset`, Math.round(f[`lfo${k}`] * 63));
      }
      if (c.amp) { setEnv(g, d, 'TVA', c.amp.env); for (const k of [1, 2]) if (typeof c.amp[`lfo${k}`] === 'number') g.set(d, `LFO${k} TVA Depth Offset`, Math.round(c.amp[`lfo${k}`] * 63)); }
      if (c.pitch) { for (const k of [1, 2]) if (typeof c.pitch[`lfo${k}`] === 'number') g.set(d, `LFO${k} Pitch Depth Offset`, Math.round(c.pitch[`lfo${k}`] * 63)); if (c.pitch.envDepth !== undefined) g.set(d, 'Pitch Env Offset', Math.round(c.pitch.envDepth * 12)); }
      if (c.voice?.mode) g.set(d, 'Legato Switch', c.voice.mode === 'poly' ? 0 : 1);
      if (c.voice?.portamento) { g.set(d, 'Part Portamento Switch', c.voice.portamento.on ? 1 : 0); g.set(d, 'Portamento Time', fromUnit(c.voice.portamento.time)); }
    }
    if (c.filter) report.approximated.push('filter: offsets around the PCM tone\'s own filter');
    if (c.amp) { if (c.amp.level !== undefined) C.set(d, 'Patch Level', Math.round(c.amp.level * 100)); report.approximated.push('envelopes: offsets around the PCM tone\'s own'); }
    if (c.pitch) report.mapped.push('pitch modulation');
    if (c.tempo) C.set(d, 'Patch Tempo', Math.round(c.tempo));
    if (c.effects) report.dropped.push('effects (set them on the patch\'s effect pages)');
    return { data: d, report: tidy(report), ...(choices.length ? { choices } : {}) };
  }
  return { toCommon, fromCommon };
}
