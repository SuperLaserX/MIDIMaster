// Small helpers shared by the translators written for the definitions made before translators were
// required (Matrix-1000, M1/M1R, JV-2080, K2000). Every value goes through the definition's own
// parameter (writeParam clamps to its range), so a translated sound always holds valid values.

import { readParam, writeParam } from '../../core/model/memmap.js';
import { canonicalOf, nameFor, feature, isNear, same, FEATURES, namingOf, ownName } from '../../core/mainlib/aliases.js';

export const clamp = (v, a, b) => Math.max(a, Math.min(b, Math.round(v)));

/** Read/write helpers over a parameter list, by key. A write records `what` in the report. */
export function paramIO(params, report) {
  const byKey = new Map(params.map((p) => [p.key, p]));
  const get = (d, key) => readParam(d, byKey.get(key));
  const set = (d, key, v, what) => {
    if (v === undefined || v === null || Number.isNaN(v)) return;
    const p = byKey.get(key);
    if (!p) throw new Error(`no parameter ${key}`);
    writeParam(d, p, Math.round(v));
    if (what && report) report.mapped.push(what);
  };
  return { get, set, param: (key) => byKey.get(key) };
}

/** A report without repeated lines. */
export function tidy(r) {
  r.mapped = [...new Set(r.mapped)];
  r.approximated = [...new Set(r.approximated)];
  r.dropped = [...new Set(r.dropped)];
  return r;
}

const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const words = (s) => norm(s).replace(/\d+/g, ' ').split(' ').filter((w) => w.length > 1);

/**
 * The index of the name in `names` nearest to `wanted` (a ROM wave or multisound name from another
 * instrument): the same name, else the one sharing the most words (digits ignored), else -1.
 */
export function nearestName(wanted, names) {
  const w = norm(wanted);
  let i = names.findIndex((n) => norm(n) === w);
  if (i >= 0) return i;
  const ww = new Set(words(wanted));
  if (!ww.size) return -1;
  let best = -1;
  let score = 0;
  names.forEach((n, k) => {
    const s = words(n).filter((x) => ww.has(x)).length;
    if (s > score) { score = s; best = k; }
  });
  return best;
}

// What kind of effect a type name is (any maker's naming): reverb, delay, chorus, flanger... The Head
// Library alias table's rules (core/mainlib/aliases.js): early reflections ("E.R.", "ER 1") only as a
// word, so "HYPER CHORUS" is a chorus; the user's Equivalents count too.
export { effectKind } from '../../core/mainlib/aliases.js';

/** A short hash of bytes, equal for the same data (Head Library duplicate search). */
export function hashBytes(d) {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (const x of d) { h1 = Math.imul(h1 ^ x, 16777619) >>> 0; h2 = Math.imul(h2 + x, 2246822507) >>> 0; }
  return `${h1.toString(36)}${h2.toString(36)}`;
}

/** ADSR (0..1) from a multi-stage envelope's times and levels (each 0..max). */
export const adsr = (attack, decay, sustain, release) => ({
  attack: Math.max(0, Math.min(1, attack)), decay: Math.max(0, Math.min(1, decay)),
  sustain: Math.max(0, Math.min(1, sustain)), release: Math.max(0, Math.min(1, release)),
});

// ------------------------------------------------------------------ features by the alias table
// Oscillator waves, filter types and LFO waves are named through core/mainlib/aliases.js: a
// definition's own option labels give the shared model's ids (canonicalOf with the device's naming),
// so no translator keeps a private wave table. Values without a one-to-one target become open
// choices (devices/patches.js header): the translator still writes its suggestion.

/** A parameter's options as features: [{value, label, id}] (id null when the alias table has no such name). */
export function optionFeatures(kind, options, deviceId) {
  return (options || []).map(([value, label]) => ({ value, label, id: canonicalOf(kind, label, deviceId) }));
}

/** The shared-model ids of a parameter's options, in value order ([id | null]). */
export const featureIds = (kind, options, deviceId) => optionFeatures(kind, options, deviceId).map((f) => f.id);

/**
 * An open choice for feature `id` (the shared model's id, or a plain name) that the target has no
 * exact match for. options: [[value, label]] the target offers; suggested: the value the translator
 * wrote; target: {param: key} or {apply(data, value, init)}.
 */
export function featureChoice(what, kind, id, options, suggested, target) {
  const wanted = feature(kind, id) ? nameFor(kind, id) : String(id ?? '').replace(/^rom:/, '');
  return { what, wanted, kind, id, options: options.map(([v, l]) => [v, l]), suggested, ...target };
}

/** apply() for a choice that sets one byte (value null: the initial patch's byte). */
export const byteApply = (offset) => (data, value, init) => { data[offset] = value === null ? init[offset] : value; };

/**
 * Where feature `id` goes among a parameter's options (feats: optionFeatures): {value, exact}. Exact:
 * the same feature, or one the user's Equivalents make the same. Not exact: the first option the alias
 * table calls near it (super saw -> double saw, HQ saw -> saw), else the option of feature `fallback`,
 * else the first option.
 */
export function placeFeature(kind, id, feats, fallback) {
  const hit = feats.find((f) => f.id && f.id === id) || feats.find((f) => same(kind, id, f.id ?? f.label));
  if (hit) return { value: hit.value, exact: true };
  const pick = feats.find((f) => f.id && isNear(kind, id, f.id)) || feats.find((f) => f.id === fallback) || feats[0];
  return { value: pick.value, exact: false };
}

/**
 * Place feature `id` (placeFeature) and say so: mapped when exact, else an approximated line and an
 * open choice with the suggestion. Returns the value to write. target: {param: key} | {apply}.
 */
export function placeFeatureReported(r, choices, what, kind, id, feats, fallback, target) {
  const { value, exact } = placeFeature(kind, id, feats, fallback);
  if (exact) { r.mapped.push(what); return value; }
  const shown = feature(kind, id) ? nameFor(kind, id) : String(id).replace(/^rom:/, '');
  const to = feats.find((f) => f.value === value);
  // the same word for another feature ("Pulse" -> the Matrix's "Pulse", its square): say which
  const also = to && norm(to.label) === norm(shown) && to.id ? ` (${nameFor(kind, to.id).toLowerCase()})` : '';
  r.approximated.push(`${what} ${shown} → ${to?.label ?? value}${also}`);
  choices.push(featureChoice(what, kind, id, feats.map((f) => [f.value, f.label]), value, target));
  return value;
}

// ------------------------------------------------------------------ synth waves in a ROM wave list
// Romplers (M1 multisounds, JV-2080 waves) name some ROM waves as plain synth waves; the alias table
// lists those names under the device's naming (aliases.js FEATURES: 'Saw Wave', 'JP-8 Saw A' ...).

/** The feature a ROM wave name is under the device's own naming, or null (no other maker's names). */
export function ownFeature(kind, name, deviceId) {
  const keys = namingOf(deviceId);
  const n = norm(name);
  for (const x of FEATURES[kind] || []) for (const k of keys) if ((x.names[k] || []).some((y) => norm(y) === n)) return x.id;
  return null;
}

/** The device's synth waves present in `names` (its ROM list): [[index, name, id]] in the alias table's order. */
export function ownSynthWaves(deviceId, names) {
  const out = [];
  for (const x of FEATURES['osc-wave']) {
    for (const k of namingOf(deviceId)) for (const y of x.names[k] || []) { const i = names.indexOf(y); if (i >= 0 && !out.some((o) => o[0] === i)) out.push([i, y, x.id]); }
  }
  return out;
}

/**
 * The ROM wave for shared-model wave `id` on a rompler: {index, name, exact}. Exact: the device's own
 * name of that feature; else the near feature's own name, else `fallbackName`. `names`: the ROM list.
 */
export function romSynthWave(id, deviceId, names, fallbackName) {
  const own = ownName('osc-wave', id, deviceId);
  if (own && names.includes(own)) return { index: names.indexOf(own), name: own, exact: true };
  const waves = ownSynthWaves(deviceId, names);
  const near = waves.find(([, , x]) => isNear('osc-wave', id, x) || same('osc-wave', id, x));
  const name = near ? near[1] : fallbackName;
  return { index: names.indexOf(name), name, exact: !!near && same('osc-wave', id, near[2]) };
}
