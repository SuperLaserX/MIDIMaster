// Manual maps of Head Library translations: where each setting of another model's sound goes on this one.
// A translation goes through the shared synth model (core/mainlib/common.js); a map re-points some of its
// fields ({path, to}: to = a parameter key of the target object, or null = not used) and leaves the others
// to the translator. Maps saved as a device pair's default (core/mainlib/mappings.js) apply by themselves
// (devices/patches.js objectFromPatch); the map dialog (generic/views/mapping.js) makes them.
//
//   commonFields(common)                    [{path, label, value, kind}] the sound's own settings
//   withoutPaths(common, paths)             a copy without those fields (the translator leaves them out)
//   placements(obj, common)                 Map path -> [parameter keys the translator writes it into]
//   targetParams(obj)                       the parameters a field can be re-pointed to: [{key, label}]
//   writeField(obj, data, field, key, dev)  the field's value into that parameter, converted: text or null
//   applyMapping(obj, data, common, map, report, dev)  every re-pointed field; report lines
//   shownValue(field)                       "62%", "+12 semitones", "Super saw"

import { readParam, writeShown, parseParam, paramRange } from '../core/model/memmap.js';
import { feature, nameFor, sectionWords } from '../core/mainlib/aliases.js';
import { optionFeatures, placeFeature } from './defs/translate-helpers.js';

const SKIP = new Set(['model', 'kind', 'extra']);
const PART = { voice: 'Voice', osc: 'OSC', mix: 'Mix', pitch: 'Pitch', filter: 'Filter', amp: 'Amp', lfo: 'LFO', tone: 'Tone', effects: 'Effects', velocity: 'Velocity', controller: 'Controller' };
// fields in -1..1 (common.js: bipolar depths), and fields in their own units (semitones, cents, octaves, dB/oct)
const BIPOLAR = /(^|\.)(envDepth|lfo1|lfo2|balance|keyTrack)$|^(velocity|controller)\.depths\./;
const UNITS = { coarse: 'semitones', bendUp: 'semitones', bendDown: 'semitones', fine: 'cents', unisonDetune: 'cents', octave: 'octaves', slope: 'dB/oct' };
const unitOf = (path) => UNITS[path.split('.').pop()] || null;

/** The feature list a text field names (osc waves, LFO waves, filter types, effect kinds), or null. */
export function kindOf(path) {
  if (/^osc\.\d+\.wave$/.test(path)) return 'osc-wave';
  if (/^lfo\.\d+\.wave$/.test(path)) return 'lfo-wave';
  if (path === 'filter.type') return 'filter-type';
  if (/^effects\.[^.]+\.type$/.test(path)) return 'effect-kind';
  return null;
}

const words = (k) => k.replace(/([a-z])([A-Z0-9])/g, '$1 $2').toLowerCase();
/** "osc.0.wave" -> "OSC 1 wave", "filter.env.attack" -> "Filter env attack", "filter.lfo1" -> "Filter LFO 1". */
export function fieldLabel(path) {
  const parts = path.split('.');
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    const k = parts[i];
    if (/^\d+$/.test(k)) { out[out.length - 1] += ` ${Number(k) + 1}`; continue; }
    if (i === 0) { out.push(PART[k] || words(k)); continue; }
    if (parts[i - 1] === 'depths') { out.push(k); continue; }
    if (k === 'depths') continue;
    out.push(/^lfo\d$/.test(k) ? `LFO ${k.slice(3)}` : words(k));
  }
  const s = out.join(' ');
  return /^(Velocity|Controller) /.test(s) ? s.replace(/^(\w+) /, '$1 → ') : s;
}

/** The sound's own settings: one entry per value in the shared model (not its native data). */
export function commonFields(common) {
  const out = [];
  const walk = (v, path) => {
    if (v === null || v === undefined) return;
    if (typeof v === 'object') { for (const [k, x] of Object.entries(v)) if (path || !SKIP.has(k)) walk(x, path ? `${path}.${k}` : k); return; }
    if (['number', 'string', 'boolean'].includes(typeof v)) out.push({ path, label: fieldLabel(path), value: v, kind: kindOf(path) });
  };
  walk(common || {}, '');
  return out;
}

export function getPath(obj, path) {
  let v = obj;
  for (const k of path.split('.')) { if (v === null || typeof v !== 'object') return undefined; v = v[k]; }
  return v;
}

/** A copy of `common` without the fields at `paths` (array elements stay, so osc 2 is still osc 2). */
export function withoutPaths(common, paths) {
  const c = structuredClone(common);
  for (const path of paths) {
    const ks = path.split('.');
    let v = c;
    for (const k of ks.slice(0, -1)) { v = v?.[k]; if (v === null || typeof v !== 'object') break; }
    if (v && typeof v === 'object') delete v[ks.at(-1)];
  }
  return c;
}

/** A field's value as the dialog shows it. */
export function shownValue(f) {
  if (typeof f.value === 'boolean') return f.value ? 'On' : 'Off';
  if (typeof f.value === 'string') return f.kind && feature(f.kind, f.value) ? nameFor(f.kind, f.value) : f.value.replace(/^rom:/, '');
  const u = unitOf(f.path);
  if (u) return `${f.value > 0 && u !== 'dB/oct' ? '+' : ''}${Math.round(f.value * 10) / 10} ${u}`;
  const pct = Math.round(f.value * 100);
  return BIPOLAR.test(f.path) || f.value < 0 ? `${pct > 0 ? '+' : ''}${pct}%` : `${pct}%`;
}

const usable = (p) => !p.hidden && !p.readOnly && p.kind !== 'char' && !p.get && !p.set;

/**
 * The parameters a field can go to: [{key, label, alias}] ("Filter: CUTOFF", with the section's name when there
 * is one). alias: the label in the shared section names ("VCO-1: VCO-1 WAVE" -> "Oscillator-1: Oscillator-1 WAVE",
 * aliases.js sectionWords), so a search for "osc" finds a VCO or DCO; null when the same.
 */
export function targetParams(obj) {
  const sec = new Map((obj.sections || []).map((s) => [s.key, s.label]));
  return (obj.params || []).filter(usable).map((p) => {
    const label = [p.section !== undefined ? sec.get(p.section) : null, p.group, p.label].filter(Boolean).join(': ');
    return { key: p.key, label, alias: sectionWords(label) };
  });
}

/** A copy of `common` with the field at `path` set to `value`. */
export function withValue(common, path, value) {
  const c = structuredClone(common);
  const ks = path.split('.');
  let v = c;
  for (const k of ks.slice(0, -1)) { if (v[k] === null || typeof v[k] !== 'object') return c; v = v[k]; }
  v[ks.at(-1)] = value;
  return c;
}

// Two different values of a field, to see which parameters follow it (its own value may equal the target's
// initial one: a cutoff of 1 on a patch whose cutoff starts fully open)
const PROBE_IDS = { 'osc-wave': ['square', 'saw'], 'lfo-wave': ['square', 'sine'], 'filter-type': ['hpf', 'lpf'] };
const PROBE_UNITS = { semitones: [7, -5], cents: [25, -25], octaves: [1, -1], 'dB/oct': [12, 24] };
function probes(f) {
  if (typeof f.value === 'boolean') return [true, false];
  if (typeof f.value === 'string') return f.kind ? PROBE_IDS[f.kind] || null : null;
  const u = unitOf(f.path);
  if (u) return PROBE_UNITS[u];
  return BIPOLAR.test(f.path) || f.value < 0 ? [-0.6, 0.6] : [0.2, 0.8];
}

/** Map path -> the keys of the parameters the translator writes that field into (what changes with it). */
export function placements(obj, common) {
  const out = new Map();
  const make = (c) => { try { return obj.fromCommon(c, obj.init()).data; } catch { return null; } };
  const base = make(common);
  if (!base) return out;
  const ps = (obj.params || []).filter((p) => !p.hidden);
  const changed = (a, b, keys) => {
    if (!a || !b) return;
    let differs = false;
    for (let i = 0; i < a.length && !differs; i++) differs = a[i] !== b[i];
    if (!differs) return;
    for (const p of ps) { try { if (readParam(a, p) !== readParam(b, p)) keys.add(p.key); } catch { /* a parameter the data does not hold */ } }
  };
  for (const f of commonFields(common)) {
    const keys = new Set();
    changed(base, make(withoutPaths(common, [f.path])), keys);
    const two = probes(f);
    if (two) changed(make(withValue(common, f.path, two[0])), make(withValue(common, f.path, two[1])), keys);
    out.set(f.path, [...keys]);
  }
  return out;
}

const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** The stored value field `f` becomes in parameter `p` (null: no sensible value). */
export function valueFor(p, f, deviceId) {
  const { min, max } = paramRange(p);
  const v = f.value;
  if (typeof v === 'string') {
    if (!p.options?.length) return null;
    if (f.kind) {
      const feats = optionFeatures(f.kind, p.options, deviceId);
      const { value, exact } = placeFeature(f.kind, v, feats, null);
      if (exact) return value;
    }
    const name = norm(f.kind && feature(f.kind, v) ? nameFor(f.kind, v) : v.replace(/^rom:/, ''));
    return p.options.find(([, l]) => norm(l) === name)?.[0] ?? (f.kind ? placeFeature(f.kind, v, optionFeatures(f.kind, p.options, deviceId), null).value : null);
  }
  if (typeof v === 'boolean') return v ? max : min;
  if (unitOf(f.path)) {
    const typed = parseParam(p, String(v));
    return Number.isFinite(typed) ? Math.max(min, Math.min(max, typed)) : Math.max(min, Math.min(max, Math.round(v)));
  }
  const t = BIPOLAR.test(f.path) || v < 0 ? (Math.max(-1, Math.min(1, v)) + 1) / 2 : Math.max(0, Math.min(1, v));
  return Math.round(min + t * (max - min));
}

/** Field `f` into the parameter `key` of `obj`'s data: the text shown for it, or null when it does not fit. */
export function writeField(obj, data, f, key, deviceId) {
  const p = (obj.params || []).find((x) => x.key === key);
  if (!p) return null;
  // a list that depends on other values (a wave list following its variation): the one shown now
  let view = p;
  if (p.dynamic) { try { view = { ...p, ...p.dynamic(data, {}) }; } catch { view = p; } }
  const value = valueFor(view, f, deviceId);
  if (value === null || value === undefined) return null;
  writeShown(data, p, value, {});
  return p.label;
}

/**
 * Apply a map's re-pointed fields (to: a key) to `data`, made by the translator from the shared model without
 * those fields. Report lines: "Filter cutoff → RESONANCE (your map)", "Mix ring: not used (your map)".
 */
export function applyMapping(obj, data, common, map, report, deviceId) {
  for (const m of map || []) {
    const value = getPath(common, m.path);
    if (value === undefined) continue;
    const f = { path: m.path, label: fieldLabel(m.path), value, kind: kindOf(m.path) };
    if (m.to === null) { report?.dropped.push(`${f.label}: not used (your map)`); continue; }
    const to = writeField(obj, data, f, m.to, deviceId);
    if (to) report?.mapped.push(`${f.label} → ${to} (your map)`);
    else report?.dropped.push(`${f.label}: does not fit ${m.to} (your map)`);
  }
}
