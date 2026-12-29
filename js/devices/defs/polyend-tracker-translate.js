// Instruments of the Polyend Tracker family to and from the shared model (core/mainlib/common.js). An instrument plays a sample, so a sound
// from another unit brings its envelopes, filter and LFOs and keeps the sample of the instrument it goes into.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import * as T from './polyend-tracker-data.js';
import * as X from './polyend-tracker-protocol.js';
import { PARAMS, kindOf } from './polyend-tracker-instrument.js';

const FAMILY = 'polyend-tracker', BY = new Map(PARAMS.map((p) => [p.key, p])), clamp = (v, a, b) => Math.max(a, Math.min(b, v)), get = (d, k) => BY.get(k).get(d), put = (d, k, v) => { const p = BY.get(k); p.set(d, p.options ? v : clamp(Math.round(v), p.min, p.max)); };
const timeUp = (ms) => Math.log(1 + ms) / Math.log(10001), timeDown = (t) => 10001 ** clamp(t, 0, 1) - 1; // 0 to 10 s over the whole way of a knob, fine at its start
const TYPES = ['lpf', 'hpf', 'bpf'], WAVES = ['saw-down', 'saw', 'triangle', 'square', 'sample-hold'], VOLUME = 0, PANNING = 1, CUTOFF = 2, FINETUNE = 5, speeds = (k) => (k ? T.SPEEDS : T.VOLUME_SPEEDS).length - 1;
const env = (d, k) => ({ attack: timeUp(get(d, `a${k}attack`)), decay: timeUp(get(d, `a${k}decay`)), sustain: get(d, `a${k}sustain`) / 100, release: timeUp(get(d, `a${k}release`)) });

export function toCommon(d) {
  const on = get(d, 'filter'), lfos = [CUTOFF, FINETUNE, VOLUME, PANNING].filter((k) => kindOf(d, k) === 2).slice(0, 2), depth = (k) => { const i = lfos.indexOf(k); return i < 0 ? {} : { [`lfo${i + 1}`]: get(d, `a${k}depth`) / 100 }; }, name = X.instrumentName(d);
  return {
    model: COMMON_MODEL, kind: 'patch', name, voice: { mode: 'mono' }, osc: [{ wave: `sample:${name || 'tracker'}`, coarse: get(d, 'tune'), fine: get(d, 'finetune'), level: 1 }],
    pitch: { ...depth(FINETUNE), ...(kindOf(d, FINETUNE) === 1 ? { envDepth: get(d, 'a5amount') / 100, env: env(d, FINETUNE) } : {}) },
    filter: { type: TYPES[Math.max(0, on - 1)], cutoff: on ? get(d, 'cutoff') / 100 : 1, resonance: on ? get(d, 'resonance') / 100 : 0, envDepth: kindOf(d, CUTOFF) === 1 ? get(d, 'a2amount') / 100 : 0, ...depth(CUTOFF), ...(kindOf(d, CUTOFF) === 1 ? { env: env(d, CUTOFF) } : {}) },
    amp: { level: get(d, 'volume') / 100, panning: get(d, 'panning') / 50, ...depth(VOLUME), env: kindOf(d, VOLUME) === 1 ? env(d, VOLUME) : { attack: 0, decay: 0, sustain: 1, release: 0 } },
    lfo: lfos.map((k) => ({ wave: WAVES[get(d, `a${k}shape`)], rate: get(d, `a${k}speed`) / speeds(k) })), effects: { reverb: { type: 'hall', level: get(d, 'reverb') / 100 }, delay: { level: get(d, 'delay') / 100 } },
    extra: { family: FAMILY, model: FAMILY, instrument: toBase64(d), match: hashBytes(d) },
  };
}
export function fromCommon(c, base) {
  const r = emptyReport(), x = c.extra;
  if (x?.family === FAMILY && x.instrument) { const d = fromBase64(x.instrument); if (d.length === X.INSTRUMENT_SIZE) { r.mapped.push('the whole instrument (same family)'); if (!X.soundOf(d)) r.dropped.push('its sample: open the .pti file again or load a WAV'); return { data: d, report: r }; } }
  const d = base?.length === X.INSTRUMENT_SIZE ? Uint8Array.from(base) : X.initInstrument(), o = (c.osc ?? []).find((q) => q && q.on !== false) ?? {}, f = c.filter ?? {}, a = c.amp ?? {}, has = Number.isFinite;
  if (c.name) { X.setInstrumentName(d, c.name); r.mapped.push('name'); }
  if (has(o.coarse) || has(c.voice?.octave)) { put(d, 'tune', (has(o.coarse) ? o.coarse : 0) + 12 * (c.voice?.octave || 0)); r.mapped.push('tune'); } if (has(o.fine)) { put(d, 'finetune', o.fine); r.mapped.push('finetune'); }
  const envelope = (k, e, amount) => { put(d, `a${k}type`, 1); put(d, `a${k}amount`, 100 * amount); put(d, `a${k}delay`, 0); put(d, `a${k}hold`, 0); for (const n of ['attack', 'decay', 'release']) if (has(e[n])) put(d, `a${k}${n}`, timeDown(e[n])); if (has(e.sustain)) put(d, `a${k}sustain`, 100 * e.sustain); };
  if (a.env) { envelope(VOLUME, a.env, 1); r.mapped.push('amp envelope'); } if (has(a.level)) { put(d, 'volume', 100 * a.level); r.mapped.push('level'); } if (has(a.panning)) put(d, 'panning', 50 * a.panning);
  if (has(f.cutoff)) { const type = TYPES.indexOf(f.type ?? 'lpf'); put(d, 'filter', Math.max(0, type) + 1); put(d, 'cutoff', 100 * f.cutoff); put(d, 'resonance', 100 * (f.resonance ?? 0)); r.mapped.push('filter'); if (type < 0) r.approximated.push(`filter type ${f.type} as low-pass`); }
  put(d, 'a2type', 0); if (f.env && f.envDepth) { envelope(CUTOFF, f.env, Math.abs(f.envDepth)); r.mapped.push('filter envelope'); if (f.envDepth < 0) r.approximated.push('filter envelope turned up instead of down'); }
  put(d, 'a5type', 0); if (c.pitch?.env && c.pitch.envDepth) { envelope(FINETUNE, { sustain: 0, release: 0, ...c.pitch.env }, Math.abs(c.pitch.envDepth)); r.approximated.push('pitch envelope: Finetune, one semitone at most'); }
  for (const [k, from, what] of [[CUTOFF, f, 'filter'], [FINETUNE, c.pitch ?? {}, 'pitch'], [VOLUME, a, 'volume']]) for (const i of [0, 1]) {
    const amount = from[`lfo${i + 1}`], l = c.lfo?.[i]; if (!amount || !l) continue; if (kindOf(d, k) !== 0) { r.dropped.push(`LFO ${i + 1} to ${what}: its envelope takes the place`); continue; }
    put(d, `a${k}type`, 2); put(d, `a${k}depth`, 100 * Math.abs(amount)); const w = WAVES.indexOf({ sine: 'triangle', tri: 'triangle', sawtooth: 'saw', pulse: 'square', random: 'sample-hold', 's&h': 'sample-hold' }[l.wave] ?? l.wave); if (w >= 0) put(d, `a${k}shape`, w); if (has(l.rate)) put(d, `a${k}speed`, Math.round(clamp(l.rate, 0, 1) * speeds(k))); r.approximated.push(`LFO ${i + 1} to ${what}: in steps of the tempo`);
  }
  if (has(c.effects?.reverb?.level)) { put(d, 'reverb', 100 * c.effects.reverb.level); r.mapped.push('reverb send'); } if (has(c.effects?.delay?.level)) { put(d, 'delay', 100 * c.effects.delay.level); r.mapped.push('delay send'); }
  r.dropped.push('the waves: it plays the sample of the instrument it goes into'); return { data: d, report: tidy(r) };
}
