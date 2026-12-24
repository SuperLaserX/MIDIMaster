// Resonator Neuronium presets <-> the shared synth model (core/mainlib/common.js). Six neurons, each an analog filter with an
// envelope and a digital wave of its own that feed each other: the net, the waves and the sequences have no counterpart and
// stay in `extra`, which gives the same model every byte back.
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { paramIO, tidy, hashBytes } from './translate-helpers.js';
import { PARAMS } from './jomox-neuronium-params.js';
import { PRESET, NEURONS, NAME_AT, NAME_LENGTH, initPreset, nameOf, writeName } from './jomox-neuronium-memory.js';

export const FAMILY = 'jomox-neuronium';
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const ALL = Array.from({ length: NEURONS }, (_, i) => i + 1);

export function toCommon(d) {
  const { get } = paramIO(PARAMS), k = (x) => get(d, x) / 255;
  const env = { attack: k('n1.a'), decay: k('n1.d'), sustain: k('n1.s'), release: k('n1.r') };
  return {
    model: COMMON_MODEL, kind: 'patch', name: nameOf(d).trim(),
    voice: { mode: 'poly', octave: 0 },
    osc: ALL.map((n) => ({ on: get(d, `n${n}.VolG`) > 0, wave: 'rom:Neuronium GECO wave', coarse: 0, fine: 0, level: get(d, `n${n}.VolG`) / 15 })),
    filter: { type: 'lpf', cutoff: k('n1.cutoff'), resonance: 0, env },
    amp: { level: 1, env },
    extra: { family: FAMILY, model: FAMILY, preset: toBase64(d), match: hashBytes(d.slice(0, NAME_AT)) },
  };
}

export function fromCommon(c) {
  const r = emptyReport(), own = c?.extra?.family === FAMILY && c.extra.preset && fromBase64(c.extra.preset);
  if (own?.length === PRESET) { if (c.name && c.name !== nameOf(own).trim()) writeName(own, c.name.slice(0, NAME_LENGTH)); r.mapped.push('the whole preset (the same instrument)'); return { data: own, report: r, choices: [] }; }
  const d = initPreset(), { set: put } = paramIO(PARAMS, r);
  writeName(d, [...String(c?.name ?? 'Init')].map((ch) => (ch >= ' ' && ch <= '~' ? ch : ' ')).join('').slice(0, NAME_LENGTH));
  const every = (key, x) => { if (num(x)) for (const n of ALL) put(d, `n${n}.${key}`, Math.round(Math.max(0, Math.min(1, x)) * 255)); };
  if (num(c?.filter?.cutoff)) { every('cutoff', c.filter.cutoff); r.mapped.push('cutoff (all six neurons)'); }
  const env = c?.amp?.env ?? c?.filter?.env;
  if (env) { every('a', env.attack); every('d', env.decay); every('s', env.sustain); every('r', env.release); r.mapped.push('volume envelope (all six neurons)'); }
  if (c?.osc?.length) r.approximated.push('Oscillators: the start wave. The neurons have waves of their own');
  if (c?.filter?.resonance) r.dropped.push('resonance (a neuron\'s Net Input from itself does that)');
  if (c?.amp?.env && c?.filter?.env) r.dropped.push('filter envelope');
  if (c?.lfo?.some?.(Boolean)) r.dropped.push('LFOs');
  if (c?.effects && Object.keys(c.effects).length) r.dropped.push('effects');
  return { data: d, report: tidy(r), choices: [] };
}

/** The whole memory only goes back into a Neuronium. */
export const memoryNative = (name, size, init) => ({
  toCommon: (d) => ({ model: COMMON_MODEL, kind: 'sequence', name: name(d), extra: { family: `${FAMILY}-memory`, model: FAMILY, memory: toBase64(d), match: hashBytes(d) } }),
  fromCommon: (c, base) => {
    const r = emptyReport(), d = c?.extra?.family === `${FAMILY}-memory` && c.extra.memory ? fromBase64(c.extra.memory) : null;
    if (d?.length === size) { r.mapped.push('all of it'); return { data: d, report: r }; }
    r.dropped.push('The whole memory of another model');
    return { data: Uint8Array.from(base?.length === size ? base : init()), report: r };
  },
});
