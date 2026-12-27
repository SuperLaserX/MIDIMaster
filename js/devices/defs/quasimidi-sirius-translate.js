// Sirius sounds <-> the shared model (core/mainlib/common.js). Synth and drum sounds have the same layout; a sound keeps
// its bytes in `extra`, so another Sirius gets every one of them.
import { COMMON_MODEL, emptyReport, unit, bipolar, fromUnit, fromBipolar } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { hashBytes, tidy } from './translate-helpers.js';
import * as L from './quasimidi-sirius-data.js';
import { KIND, SOUND, TYPES, cleanSound, initSound, soundName } from './quasimidi-sirius-params.js';

const FAMILY = 'quasimidi', LFO = ['sine', 'saw', 'saw', 'square', 'triangle', 'sample-hold'];
const WAVES = [L.WAVES_KICK, L.WAVES_SNARE, L.WAVES_HIHAT, null, L.WAVES_SYNTH], num = (v) => typeof v === 'number' && Number.isFinite(v);
const PLAIN = { sine: 0, triangle: 1, saw: 23, square: 6, pulse: 8, noise: L.WAVES_SYNTH.indexOf('Noise') };

export function toCommon(d) {
  const type = d[KIND], env = (o) => ({ attack: unit(d[o]), decay: unit(d[o + 1]), sustain: unit(d[o + 2]), release: unit(d[o + 3]) });
  const shape = type === 4 ? Object.keys(PLAIN).find((k) => PLAIN[k] === d[0x0f]) : null, target = d[0x2a] >= Math.max(d[0x29], d[0x2b]) ? 'filter' : d[0x29] >= d[0x2b] ? 'pitch' : 'amp';
  return {
    model: COMMON_MODEL, kind: 'patch', name: soundName.get(d), voice: { mode: d[8] & 4 ? 'mono' : 'poly', portamento: { on: type === 4 && d[0x12] > 0, time: unit(d[0x12]) }, bendUp: d[0x2c], bendDown: d[0x2c] },
    osc: [{ wave: shape ?? `rom:${type === 3 ? `Percussion set ${d[0x0f] + 1}` : WAVES[type][d[0x0f]] ?? ''}`, ...(type === 4 ? { coarse: 12 * (d[0x10] - 2) } : {}) }],
    filter: { type: d[0x15] === 2 ? 'hpf' : 'lpf', slope: d[0x15] === 0 ? 24 : 12, cutoff: unit(d[0x16]), resonance: unit(d[0x17]), envDepth: bipolar(d[0x20]), keyTrack: bipolar(d[0x22]), env: env(0x1c) },
    amp: { level: unit(d[0x13]), env: env(0x18) },
    pitch: { envDepth: bipolar(d[0x25]), env: { attack: unit(d[0x23]), decay: unit(d[0x24]) } },
    velocity: { on: !!d[0x2d] || d[0x21] !== 64, depths: { cutoff: bipolar(d[0x21]), level: d[0x2d] ? 1 : 0 } },
    lfo: d[0x28] ? [{ wave: LFO[d[0x26]] ?? 'sine', rate: unit(d[0x27]), depth: unit(d[0x28]), target }] : [],
    effects: {},
    extra: { family: FAMILY, model: 'quasimidi-sirius', what: 'sound', type: TYPES[type], data: toBase64(d), match: hashBytes(d) },
  };
}

/** Another sound as a synth sound. */
export function fromCommon(c) {
  const r = emptyReport();
  if (c?.extra?.family === FAMILY && c.extra.what === 'sound') { const d = fromBase64(c.extra.data); if (d.length === SOUND) { r.mapped.push('the whole sound'); return { data: cleanSound(d), report: r }; } }
  const d = initSound(4), o = c?.osc?.find((x) => x?.wave), text = String(o?.wave ?? 'saw');
  soundName.set(d, c?.name || 'Sound');
  const plain = Object.keys(PLAIN).find((k) => text.toLowerCase().includes(k)), byName = L.WAVES_SYNTH.findIndex((x) => x.toUpperCase() === text.replace(/^rom:/, '').toUpperCase());
  d[0x0f] = byName >= 0 ? byName : PLAIN[plain ?? 'saw'];
  if (byName >= 0 || plain === text) r.mapped.push('oscillator wave'); else r.approximated.push(`oscillator wave ${text.replace(/^rom:/, '')} as ${L.WAVES_SYNTH[d[0x0f]]}`);
  const oct = (num(o?.coarse) ? Math.round(o.coarse / 12) : 0) + (num(c?.voice?.octave) ? c.voice.octave : 0);
  d[0x10] = Math.max(0, Math.min(3, oct + 2));
  if ((c?.osc?.length ?? 0) > 1) r.dropped.push(`${c.osc.length - 1} more oscillator(s): a sound has one wave`);
  const f = c?.filter, env = (at, e) => { if (e) d.set([fromUnit(e.attack ?? 0), fromUnit(e.decay ?? 0), fromUnit(e.sustain ?? 1), fromUnit(e.release ?? 0)], at); };
  if (f) {
    d[0x15] = f.type === 'hpf' ? 2 : f.slope === 12 ? 1 : 0; d[0x16] = fromUnit(f.cutoff ?? 1); d[0x17] = fromUnit(f.resonance ?? 0); d[0x20] = fromBipolar(f.envDepth ?? 0);
    if (num(f.keyTrack)) d[0x22] = fromBipolar(f.keyTrack);
    env(0x1c, f.env); r.mapped.push('filter cutoff, resonance, envelope');
    if (f.type && !['lpf', 'hpf'].includes(f.type)) r.approximated.push(`filter type ${f.type} as low pass`);
  }
  if (c?.amp) { if (num(c.amp.level)) d[0x13] = fromUnit(c.amp.level); env(0x18, c.amp.env); r.mapped.push('amplifier envelope and level'); }
  if (num(c?.pitch?.envDepth)) { d[0x25] = fromBipolar(c.pitch.envDepth); d[0x23] = fromUnit(c.pitch.env?.attack ?? 0); d[0x24] = fromUnit(c.pitch.env?.decay ?? 0); }
  if (c?.velocity?.on) { if (num(c.velocity.depths?.cutoff)) d[0x21] = fromBipolar(c.velocity.depths.cutoff); d[0x2d] = (c.velocity.depths?.level ?? 1) !== 0 ? 1 : 0; }
  if (c?.voice?.mode === 'mono') d[8] |= 4;
  if (c?.voice?.portamento?.on) d[0x12] = fromUnit(c.voice.portamento.time ?? 0);
  if (num(c?.voice?.bendUp)) d[0x2c] = Math.max(0, Math.min(24, Math.round(c.voice.bendUp)));
  const lfos = (c?.lfo ?? []).filter((l) => l && (l.depth ?? 0) !== 0), l = lfos[0];
  if (l) {
    const w = LFO.indexOf(l.wave), t = String(l.target ?? '');
    d[0x26] = w < 0 ? 0 : w; if (num(l.rate)) d[0x27] = Math.min(120, fromUnit(l.rate)); d[0x28] = fromUnit(Math.abs(l.depth ?? 0));
    d[/filter|cutoff/.test(t) ? 0x2a : /amp|volume|level/.test(t) ? 0x2b : 0x29] = 127; r.approximated.push('LFO speed and depth');
  }
  if (lfos.length > 1) r.dropped.push(`${lfos.length - 1} more LFO(s): a sound has one`);
  if (Object.keys(c?.effects ?? {}).length) r.dropped.push('effects: they belong to the song');
  return { data: cleanSound(d), report: tidy(r) };
}
