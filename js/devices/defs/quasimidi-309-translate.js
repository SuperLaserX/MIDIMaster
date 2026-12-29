// Rave-O-Lution 309 sounds <-> the shared model (core/mainlib/common.js). One envelope moves the filter and, unless
// VCAGate is on, the level. A sound keeps its bytes in `extra`, so another 309 gets every one of them.
import { COMMON_MODEL, emptyReport, unit, bipolar, fromUnit, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy } from './translate-helpers.js';
import * as L from './quasimidi-309-data.js';
import { KIND, SOUND, TYPES, cleanSound, initSound, waveName } from './quasimidi-309-params.js';

const FAMILY = 'quasimidi', LFO = ['sine', 'saw', 'saw', 'square', 'sample-hold'], num = (v) => typeof v === 'number' && Number.isFinite(v);
const at = (name) => L.WAVES_BASS.indexOf(name), PLAIN = { saw: at('Sawtoth1'), square: at('Square_1'), pulse: at('Square_1'), triangle: at('D_Trian1'), sine: at('Sine_1'), noise: at('Noise') };

export function toCommon(d) {
  const type = d[KIND], env = { attack: unit(d[0x0d]), decay: unit(d[0x0e]), sustain: unit(d[0x0f]), release: unit(d[0x10]) };
  const target = d[0x18] >= Math.max(d[0x17], d[0x19]) ? 'filter' : d[0x17] >= d[0x19] ? 'pitch' : 'amp';
  return {
    model: COMMON_MODEL, kind: 'patch', name: waveName(d) || TYPES[type], voice: { mode: 'mono', portamento: { on: type === 4 && d[0x1b] > 0, time: unit(d[0x1b]) } },
    osc: [{ wave: `rom:${waveName(d)}`, ...(type === 4 ? { coarse: 12 * (Math.floor((d[8] + 15) / 32) - 2) } : {}) }],
    filter: { type: d[9] === 2 ? 'hpf' : 'lpf', slope: d[9] === 0 ? 24 : 12, cutoff: unit(d[0x0b]), resonance: unit(d[0x0c]), envDepth: unit(d[0x12]), env },
    amp: { level: unit(d[3]), env: d[0x11] ? { attack: 0, decay: 0, sustain: 1, release: 0 } : env },
    velocity: { on: d[0x1d] > 0 || d[0x13] > 0, depths: { cutoff: unit(d[0x13]), level: Math.min(1, d[0x1d] / 64) } },
    lfo: d[0x16] ? [{ wave: LFO[d[0x14]] ?? 'sine', rate: unit(d[0x15]), depth: unit(d[0x16]), target }] : [],
    effects: {},
    extra: { family: FAMILY, model: 'quasimidi-raveolution', what: 'sound', type: TYPES[type], data: toBase64(d), match: hashBytes(d) },
  };
}

/** Another sound as a bass sound. */
export function fromCommon(c) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.model === 'quasimidi-raveolution' && c.extra.what === 'sound') { const d = fromBase64(c.extra.data); if (d.length === SOUND) { r.mapped.push('the whole sound'); return { data: cleanSound(d), report: r }; } }
  const d = initSound(4), o = c?.osc?.find((x) => x?.wave), text = String(o?.wave ?? 'saw').replace(/^rom:/, '');
  const byName = L.WAVES_BASS.findIndex((x) => x.toUpperCase() === text.toUpperCase()), plain = Object.keys(PLAIN).find((k) => text.toLowerCase().includes(k));
  d[2] = byName >= 0 ? byName : PLAIN[plain ?? 'saw'];
  if (byName >= 0 || (plain === text && plain !== 'pulse')) r.mapped.push('oscillator wave'); else r.approximated.push(`oscillator wave ${text} as ${L.WAVES_BASS[d[2]]}`);
  const oct = (num(o?.coarse) ? Math.round(o.coarse / 12) : 0) + (num(c?.voice?.octave) ? c.voice.octave : 0);
  d[8] = Math.max(0, Math.min(127, 32 * (oct + 2)));
  if ((c?.osc?.length ?? 0) > 1) r.dropped.push(`${c.osc.length - 1} more oscillator(s): a sound has one wave`);
  const f = c?.filter, a = c?.amp?.env, fe = f?.env, open = a && (a.sustain ?? 1) > 0.95 && (a.attack ?? 0) < 0.05 && fe && (f.envDepth ?? 0) !== 0, e = open ? fe : a ?? fe;
  if (f) {
    d[9] = f.type === 'hpf' ? 2 : f.slope === 12 ? 1 : 0; d[0x0b] = fromUnit(f.cutoff ?? 1); d[0x0c] = fromUnit(f.resonance ?? 0); d[0x12] = fromUnit(Math.max(0, f.envDepth ?? 0));
    r.mapped.push('filter cutoff and resonance');
    if ((f.envDepth ?? 0) < 0) r.dropped.push('a negative envelope amount');
    if (d[9]) r.approximated.push('filter type: it needs the synth expansion');
    if (f.type && !['lpf', 'hpf'].includes(f.type)) r.approximated.push(`filter type ${f.type} as low pass`);
  }
  if (e) { d.set([fromUnit(e.attack ?? 0), fromUnit(e.decay ?? 0), fromUnit(e.sustain ?? 1), fromUnit(e.release ?? 0)], 0x0d); d[0x11] = open ? 1 : 0; if (a && fe) r.approximated.push('two envelopes as one'); else r.mapped.push('envelope'); }
  if (num(c?.amp?.level)) d[3] = fromUnit(c.amp.level);
  if (c?.velocity) { d[0x13] = fromUnit(Math.max(0, c.velocity.on === false ? 0 : c.velocity.depths?.cutoff ?? 0)); d[0x1d] = c.velocity.on === false ? 0 : Math.round(64 * Math.max(0, Math.min(1, c.velocity.depths?.level ?? 1))); }
  if (c?.voice?.portamento?.on) d[0x1b] = fromUnit(c.voice.portamento.time ?? 0);
  if (c?.voice?.mode === 'poly') r.approximated.push('one voice: the Bass part plays one note at a time');
  const lfos = (c?.lfo ?? []).filter((l) => l && (l.depth ?? 0) !== 0), l = lfos[0];
  if (l) {
    const w = LFO.indexOf(l.wave), t = String(l.target ?? '');
    d[0x14] = w < 0 ? 0 : w; if (num(l.rate)) d[0x15] = Math.min(120, fromUnit(l.rate)); d[0x16] = fromUnit(Math.abs(l.depth ?? 0));
    d.set([0, 0, 0], 0x17); d[/filter|cutoff/.test(t) ? 0x18 : /amp|volume|level/.test(t) ? 0x19 : 0x17] = 127; r.approximated.push('LFO speed and depth');
  }
  if (lfos.length > 1) r.dropped.push(`${lfos.length - 1} more LFO(s): a sound has one`);
  if (Object.keys(c?.effects ?? {}).length) r.dropped.push('effects: they belong to the song');
  return { data: cleanSound(d), report: tidy(r) };
}
