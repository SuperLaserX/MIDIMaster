// GEM Equinox sounds and performances <-> the shared model of the Head Library (core/mainlib/common.js).
// A sound of the unit carries its bytes (family "gem-equinox") and comes back whole. For other instruments the first layer is described:
// its waves by name, filter, envelopes and LFO. A sound from elsewhere arrives without a wave (the unit's waves cannot be asked for one by
// one): its settings are filled in, and "Take wave" on the page gives it one.

import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { clamp, hashBytes, tidy } from './translate-helpers.js';
import { REVERBS, SOUND_NAMES } from './gem-equinox-data.js';
import * as P from './gem-equinox-params.js';
import * as S from './gem-equinox-sound.js';

const FAMILY = 'gem-equinox';
const LFO_TO = ['sine', 'triangle', 'saw', 'square', 'random', 'sample-hold'];
const LFO_FROM = { sine: 0, triangle: 1, 'triangle-mod': 1, saw: 2, 'saw-up': 2, 'saw-down': 2, square: 3, pulse: 3, random: 4, 'sample-hold': 5, 'sample-glide': 4, noise: 4 };
const FILTER_TO = [null, 'lpf', 'hpf', 'bpf', 'bpf', 'bpf'];
const T = P.TRACK;

function own(c, key, r) {
  if (c?.extra?.family !== FAMILY || !c.extra[key]) return null;
  const d = fromBase64(c.extra[key]);
  if (key === 'performance' ? d.length !== P.PERFORMANCE : d.length < P.PROGRAM + 0x40) return null;
  r.mapped.push('every setting and wave');
  return { data: key === 'performance' ? d : P.joinSound(d.subarray(0, P.PROGRAM), d.subarray(P.PROGRAM)), report: r };
}
/** Key on and key off stages as attack, decay, sustain, release. */
function adsr(on, off, full) {
  const steps = on.steps, peak = steps.reduce((k, s, i) => (s.level > steps[k].level ? i : k), 0), sum = (l) => Math.min(1, l.reduce((a, s) => a + s.time, 0) / 127);
  return { attack: steps.length ? sum(steps.slice(0, peak + 1)) : 0, decay: sum(steps.slice(peak + 1)), sustain: steps.length ? Math.max(0, steps[steps.length - 1].level / full) : 0, release: sum(off.steps) };
}

/** What the shared model holds of the first layer of a parsed sound. */
export function layerToCommon(s, transpose = 0) {
  const l = s.layers[0], e = l.elements[0], g = (id) => S.getField(e, id), type = FILTER_TO[g('filter.type')];
  const env = (id, full) => adsr(e.envelopes[`${id}On`], e.envelopes[`${id}Off`], full);
  return {
    osc: l.elements.map((x, i) => ({ wave: `rom:${S.waveName(x) || 'none'}`, coarse: S.getField(x, 'wave.transpose') + transpose, fine: Math.round((S.getField(x, 'wave.fine') * 100) / 64), level: S.usesSample(x) ? 1 : i && [3, 4].includes(l.head[3]) ? 1 : S.getField(x, 'amp.volume') / 127 })),
    ...(type ? { filter: { type, cutoff: g('filter.cutoff') / 191, resonance: g('filter.resonance') / 127, envDepth: g('filter.depth') / 10, lfo1: g('lfo.filter') / 7, env: env('filter', 50) } } : {}),
    pitch: { lfo1: g('lfo.pitch') / 7, envDepth: g('pitch.depth') / 7 },
    amp: { level: 1, lfo1: g('lfo.amp') / 7, env: env('amp', 100) },
    lfo: [{ wave: LFO_TO[g('lfo.wave')] ?? 'sine', rate: g('lfo.rate') / 200, fade: g('lfo.delay') / 64 }],
    velocity: { on: g('amp.velocity') !== 0, depths: { amp: g('amp.velocity') / 7 } },
  };
}

export function soundToCommon(d) {
  const bytes = Uint8Array.from([...d.subarray(0, P.PROGRAM), ...P.soundBytes(d)]);
  const track = P.trackParams(T), t = (key) => { const p = track.find((x) => x.key === key), v = d[p.offset]; return p.signed && v > 127 ? v - 256 : v; };
  const layer = layerToCommon(S.parseSound(P.soundBytes(d)), t('transpose'));
  return {
    model: COMMON_MODEL, kind: 'patch', name: P.soundName(d),
    voice: { mode: d[T + 0x26] ? 'mono' : 'poly', portamento: { on: d[T + 0x39] > 0, time: d[T + 0x3a] / 127 }, bendUp: t('bendUp'), bendDown: -t('bendDown') },
    ...layer, amp: { ...layer.amp, level: d[T + 0x20] / 127 },
    effects: d[0x47] && d[T + 0x2b] ? { reverb: { type: REVERBS[d[0x46]] ?? 'Hall1', level: (d[0x47] / 127) * (d[T + 0x2b] / 127) } } : {},
    extra: { family: FAMILY, model: FAMILY, sound: toBase64(bytes), match: hashBytes(d.subarray(P.PROGRAM + 0x12)) },
  };
}

/** Fills the first oscillator of a parsed sound from the shared model; `r` is the report. */
export function layerFromCommon(s, c, r) {
  const e = s.layers[0].elements[0], set = (id, v) => S.setField(e, id, v), o = c.osc?.find((x) => x && x.on !== false) || {};
  if (typeof o.coarse === 'number') { set('wave.transpose', o.coarse); r.mapped.push('Oscillator 1 pitch'); }
  if (o.fine) set('wave.fine', (o.fine * 64) / 100);
  const f = c.filter;
  if (f) {
    set('filter.type', { lpf: 1, hpf: 2, bpf: 3 }[f.type || 'lpf'] ?? 1); set('filter.cutoff', (f.cutoff ?? 1) * 191); set('filter.resonance', (f.resonance ?? 0) * 127); set('filter.depth', (f.envDepth ?? 0) * 10); set('lfo.filter', (f.lfo1 ?? 0) * 7);
    r.mapped.push('Filter');
  }
  const stages = (env, id, full) => {
    if (!env) return;
    const t = (v) => clamp((v ?? 0) * 127, 0, 127), level = clamp((env.sustain ?? 1) * full, 0, full);
    e.envelopes[`${id}On`] = { steps: [{ time: t(env.attack), level: full }, { time: t(env.decay), level }], loop: 0 };
    e.envelopes[`${id}Off`] = { steps: [{ time: t(env.release), level: 0 }], loop: 0 };
    r.approximated.push(`${id === 'amp' ? 'Amplifier' : 'Filter'} envelope as stages`);
  };
  stages(c.amp?.env, 'amp', 100); stages(f?.env, 'filter', 50);
  set('pitch.depth', (c.pitch?.envDepth ?? 0) * 7); set('lfo.pitch', (c.pitch?.lfo1 ?? 0) * 7); set('lfo.amp', (c.amp?.lfo1 ?? 0) * 7);
  const l = c.lfo?.[0];
  if (l) { set('lfo.wave', LFO_FROM[l.wave] ?? 1); if (l.rate !== undefined) set('lfo.rate', l.rate * 200); if (l.fade !== undefined) set('lfo.delay', l.fade * 64); r.mapped.push('LFO 1'); }
  if (typeof c.velocity?.depths?.amp === 'number') set('amp.velocity', c.velocity.depths.amp * 7);
}

export function soundFromCommon(c) {
  const r = emptyReport(), whole = own(c, 'sound', r);
  if (whole) return whole;
  const d = P.initSound(), put = (at, v) => { d[at] = v & 255; };
  P.editSound(d, (s) => layerFromCommon(s, c, r));
  if (c.amp?.level !== undefined) put(T + 0x20, clamp(c.amp.level * 127, 0, 127));
  const v = c.voice || {};
  if (v.mode && v.mode !== 'poly') { put(T + 0x26, 1); r.mapped.push('Mono'); }
  if (v.portamento?.on) { put(T + 0x39, 2); put(T + 0x3a, clamp((v.portamento.time ?? 0.3) * 127, 0, 127)); r.mapped.push('Portamento'); }
  if (typeof v.bendUp === 'number') put(T + 0x4e, clamp(v.bendUp, -12, 12));
  if (typeof v.bendDown === 'number') put(T + 0x4d, clamp(-v.bendDown, -12, 12));
  r.dropped.push('Waves: use Take wave to give it one of a sound of the Equinox, then store it');
  if ((c.osc || []).filter(Boolean).length > 1) r.dropped.push('Oscillators after the first');
  if (c.lfo?.[1]) r.dropped.push('LFO 2');
  if (Object.values(c.effects || {}).some((x) => x?.type)) r.dropped.push('Effects');
  P.nameSound(d, String(c.name ?? '').replace(/[^ -~]/g, ' '));
  return { data: d, report: tidy(r) };
}

export function performanceToCommon(d) {
  const params = P.trackParams(0, { midi: true }), byKey = new Map(params.map((p) => [p.key, p]));
  const parts = Array.from({ length: P.TRACKS }, (_, i) => {
    const o = T + i * P.TRACK_SIZE, v = (key) => { const p = byKey.get(key), x = d[o + p.offset]; return p.signed && x > 127 ? x - 256 : x; }, bank = P.getBank(d, o), program = Math.max(0, d[o + 0x10] - 1);
    return { on: d[o + 0x1a] > 0, channel: d[o + 0x1b] - 1, bank: bank >= 16 ? 'user' : 'preset', program, name: SOUND_NAMES[bank]?.[program] || P.nameAt(d, o + 4), low: d[o + 0x53], high: d[o + 0x54], level: v('volume') / 127, pan: v('pan') / 31, transpose: v('transpose'), fine: v('detune') };
  });
  return { model: COMMON_MODEL, kind: 'performance', name: P.nameAt(d, 7), keyMode: 'multi', parts, extra: { family: FAMILY, model: FAMILY, performance: toBase64(d), match: hashBytes(d.subarray(0x12)) } };
}
export function performanceFromCommon(c) {
  const r = emptyReport(), whole = own(c, 'performance', r);
  if (whole) return whole;
  const d = P.initPerformance(), parts = (c.parts || []).filter((p) => p && p.on !== false);
  P.putName(d, 7, String(c.name ?? '').replace(/[^ -~]/g, ' '));
  if (parts.length > P.TRACKS) r.dropped.push(`${parts.length - P.TRACKS} part(s) beyond sixteen`);
  parts.slice(0, P.TRACKS).forEach((p, i) => {
    const o = T + i * P.TRACK_SIZE, put = (at, v, lo, hi) => { if (typeof v === 'number') d[o + at] = clamp(v, lo, hi) & 255; };
    if (Number.isInteger(p.channel) && p.channel >= 0) put(0x1b, p.channel + 1, 1, 16);
    if (typeof p.level === 'number') put(0x20, p.level * 127, 0, 127);
    if (typeof p.pan === 'number') put(0x30, p.pan * 31, -31, 31);
    put(0x21, p.transpose, -60, 60); put(0x28, p.fine, -63, 63); put(0x53, p.low, 21, 108); put(0x54, p.high, 21, 108);
  });
  if (parts.length) { r.mapped.push('Parts: channel, keys, volume, pan, transpose, detune'); r.approximated.push("Sounds left to choose (another instrument's program numbers do not apply)"); }
  return { data: d, report: tidy(r) };
}
