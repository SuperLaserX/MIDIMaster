// Device objects <-> Head Library patches (js/core/mainlib/format.js).
//
// patchFromObject: an object's data (a patch, performance, program...) becomes a patch file with
// every setting by its label and shown value, the raw values, the exact data (for a bit-exact
// restore on the same model) and, when the definition has a translator, the shared synth model.
// objectFromPatch: the reverse, natively for the same model, or through the shared model
// (obj.fromCommon) for another model of the same family.
//
// Definition hooks used here (all optional):
//   def.deviceIds: [catalog ids that share this definition's native format]
//   obj.category(data) -> category id (core/mainlib/categories.js)
//   obj.toCommon(data) -> shared model;  obj.fromCommon(common, base) -> {data, report}
//   obj.patchKinds: [patch kinds this object accepts] (default: [obj.key]; patch and program,
//                   performance and combination are taken as the same, see kindsOf)
//   obj.setName(data, name): write a name (a translated patch keeps the Head Library patch's name)
//   obj.setCategory(data, categoryId): write the device's nearest category
//
// Open choices: fromCommon may return {data, report, choices} for values without a one-to-one target:
//   choices: [{what, wanted, options: [[value, label]], suggested, param | apply, kind?, id?}]
//     what       'Osc 1 wave' (the report's words)       wanted     'SUPER SAW' (the source's value, shown)
//     options    the target's values for it               suggested  the value the translator wrote into data
//     param      key of the object's parameter it sets, or apply(data, value, init) for anything else
//                (value null: init's value is put back: "None (decide later)")
//     kind, id   the alias kind and the feature wanted (core/mainlib/aliases.js: 'osc-wave', 'supersaw'), so
//                "Always use this" can store an equivalent and the user's equivalents can answer it
//   objectFromPatch answers each choice (the Head Library patch's stored decision for this device, else
//   the user's equivalents, else the suggestion), applies it and returns the choices with `value` and
//   `source`; value null is an open choice. Patch files keep the decisions per device:
//   patch.choices = {<device id>: [{what, wanted, kind, id, options, suggested, value}]} (setChoices).
//   Translation reports also get `same`: features that arrived under another name
//   ("Osc 1 wave: SUPER SAW -> HyperSaw (the same feature)", aliases.js).

import { readParam, writeParam, formatParam } from '../core/model/memmap.js';
import { makePatch, toBase64, fromBase64, sharedKind } from '../core/mainlib/format.js';
import { categorize } from '../core/mainlib/categories.js';
import { deviceTypes } from '../core/mainlib/devicetypes.js';
import { feature, nameFor, same, isNear, sameLine, resolveChoice } from '../core/mainlib/aliases.js';
import { savedMapping } from '../core/mainlib/mappings.js';
import { withoutPaths, applyMapping } from './mapping.js';

/** Label -> shown value for every parameter, grouped (section and group). */
export function settingsOf(obj, data, ctx = {}) {
  const out = {};
  const sections = new Map((obj.sections || []).map((s) => [s.key, s.label]));
  const first = obj.sections?.[0]?.key;
  const multi = sections.size > 1;
  for (const p0 of obj.params || []) {
    if (p0.hidden || p0.kind === 'char') continue;
    let p = p0;
    try { if (p0.dynamic) p = { ...p0, ...p0.dynamic(data, ctx) }; } catch { /* needs device context */ }
    if (p.hidden) continue;
    let v;
    try { v = readParam(data, p); } catch { continue; }
    const shown = p.options?.find(([x]) => x === v)?.[1] ?? formatParam(p, v);
    const group = `${multi && p.section && p.section !== first && sections.get(p.section) ? `${sections.get(p.section)} / ` : ''}${p.group || 'Settings'}`;
    const g = (out[group] ??= {});
    let label = p.label || p.key;
    if (label in g) label = `${label} (${p.key})`;
    g[label] = String(shown);
  }
  return out;
}

/**
 * Raw parameter values by key. obj.libraryParams = 'shown' (opt-in, for very large objects such as the modwave's
 * performance): leave out what is hidden or what dynamic() hides, as settingsOf does. Without it every parameter is
 * kept as before, so the duplicate fingerprints of patches already stored do not change.
 */
export function paramsOf(obj, data) {
  const out = {};
  const shown = obj.libraryParams === 'shown';
  for (const p0 of obj.params || []) {
    let p = p0;
    if (shown) {
      if (p0.hidden) continue;
      try { if (p0.dynamic) p = { ...p0, ...p0.dynamic(data, {}) }; } catch { /* needs device context */ }
      if (p.hidden) continue;
    }
    try { out[p.key] = readParam(data, p); } catch { /* skip */ }
  }
  return out;
}

/** A Head Library patch from an object's data. meta: {name, source: {file, bank, slot}, tags}. */
export function patchFromObject(entry, def, obj, data, meta = {}) {
  const d = Uint8Array.from(data);
  const name = (meta.name || obj.name?.(d) || entry.model).trim() || entry.model;
  let devCat = null;
  try { devCat = obj.category?.(d) ?? null; } catch { /* none */ }
  let common = null;
  try { common = obj.toCommon?.(d) ?? null; } catch { /* no translation */ }
  return makePatch({
    name, kind: obj.key,
    device: { id: entry.id, maker: entry.maker, model: entry.model, types: deviceTypes(entry) },
    category: categorize(name, devCat),
    tags: meta.tags || [],
    notes: meta.notes || '',
    source: meta.source || {},
    settings: settingsOf(obj, d),
    params: paramsOf(obj, d),
    native: { object: obj.key, bytes: toBase64(d) },
    common,
  });
}

/** A patch holding SysEx that no editor object reads (motions, sequences, all-data dumps): kept as is. */
// meta: {name, source, and (opt-in, a definition's libraryItems item) kind, settings, notes}: stored SysEx of a kind of
// its own that no object reads, e.g. a groovebox's named drum kit (kind 'drum-kit', js/devices/generic/groove/kits.js)
export function dataPatch(entry, label, msgs, meta = {}) {
  const bytes = new Uint8Array(msgs.reduce((n, m) => n + m.length, 0));
  let o = 0;
  for (const m of msgs) { bytes.set(m, o); o += m.length; }
  return makePatch({
    name: meta.name || label, kind: meta.kind || 'data',
    device: { id: entry.id, maker: entry.maker, model: entry.model, types: deviceTypes(entry) },
    category: { id: 'none', label: 'No category', source: 'none' },
    source: meta.source || {},
    settings: meta.settings || { Data: { Contents: label, Messages: String(msgs.length), Bytes: String(bytes.length) } },
    native: { object: null, syx: toBase64(bytes) },
    notes: meta.notes || '',
  });
}

/** Kinds that name the same thing on different makers' instruments (a Korg "program", a Yamaha
 *  "voice" and an Access "single" are a Roland "patch"; a "combination" or a "multi" is a "performance"). */
// micro tunings (shared as kind 'tuning': each key's pitch in cents): the DX7II's, the TX81Z's two, the Prophet-T8's
const SAME_KIND = [['patch', 'program', 'voice', 'single'], ['performance', 'combination', 'multi'], ['microtuning', 'microtune-oct', 'microtune-full', 'temperament']];
/** Patch kinds an object takes: its own (obj.patchKinds or obj.key) and their equivalents. */
export const kindsOf = (obj) => [...new Set((obj.patchKinds || [obj.key]).flatMap((k) => SAME_KIND.find((g) => g.includes(k)) || [k]))];

/**
 * True when a patch of kind `kind`, saved from the unit itself, holds this object's own data: the object's key (what
 * patchFromObject writes, whatever patchKinds lists), a kind it lists by that word, or an equivalent word that is not the key of
 * another object of the unit (`keys`: the keys of all of them). The OB-12's "program" is not its "timbre".
 */
export const ownKind = (obj, kind, keys = []) => obj.key === kind || (obj.patchKinds || []).includes(kind) || (kindsOf(obj).includes(kind) && !keys.includes(kind));

const shared = new WeakMap();
/** What an object holds in the shared model's terms ('sound', 'rhythm' or null), whatever its key is (format.js sharedKind). */
export function sharedKindOf(obj) {
  if (!obj.toCommon || !obj.fromCommon) return null;
  if (!shared.has(obj)) { let k = null; try { k = sharedKind(obj.toCommon(obj.init())); } catch { /* none */ } shared.set(obj, k); }
  return shared.get(obj);
}

/** How (if at all) `patch` can be loaded into object `obj` of device `entry`: 'native' | 'translate' | null. */
export function loadMode(entry, def, obj, patch) {
  return modeFor(entry, def, { kinds: kindsOf(obj), own: (kind) => ownKind(obj, kind, (def.objects || []).map((o) => o.key)), common: !!obj.fromCommon, native: !!obj.fromNative, get as() { return sharedKindOf(obj); } }, patch);
}
/** The same from what is known of an object: {kinds, own(kind): ownKind, common: it has fromCommon, native: fromNative, as: its shared kind}
 *  (deviceindex.js has that of every editor's objects). */
export function modeFor(entry, def, obj, patch) {
  const native = patch.device.id === entry.id || (def.deviceIds || []).includes(patch.device.id);
  // obj.fromNative(patch) -> {data, dropped: [texts]} | null: patches that keep the unit's own objects, not the editor's data
  if (native && obj.own(patch.kind) && (patch.native?.bytes || (patch.native && obj.native))) return 'native';
  if (!obj.kinds.includes(patch.kind)) {
    const as = sharedKind(patch.common); // another word for the same thing: a "sound", a "preset", a "tone"
    return as && patch.device.id !== entry.id && obj.as === as ? 'translate' : null;
  }
  if (patch.common && obj.common) return 'translate';
  return null;
}

/**
 * {data, mode, report: {mapped, approximated, dropped, same}, choices, mapping} for loading `patch` into `obj`, or null.
 * opts.answers: {<what>: value | null} decided in a dialog (they win over the stored decisions).
 * opts.mapping: a manual map ([{path, to}], devices/mapping.js) for this load; without it the map saved as the
 * default of this device pair (core/mainlib/mappings.js) applies. The translator gets the shared model without
 * the mapped fields; each is then written where the map says (to null: left out).
 */
export function objectFromPatch(entry, def, obj, patch, opts = {}) {
  const mode = loadMode(entry, def, obj, patch);
  if (mode === 'native' && !patch.native.bytes) {
    const r = obj.fromNative(patch);
    return r && { data: r.data, mode, report: { mapped: ['all settings (native data)'], approximated: [], dropped: r.dropped || [], same: [] }, choices: [] };
  }
  if (mode === 'native') {
    const raw = fromBase64(patch.native.bytes);
    // obj.beyond() names what a compatible unit's longer data holds past this object's end
    // obj.anyLength: its data has no fixed length (the 3rd Wave's programs), so it is taken whole
    const data = obj.anyLength ? Uint8Array.from(raw) : obj.init();
    if (!obj.anyLength) data.set(raw.subarray(0, data.length), 0);
    const report = { mapped: ['all settings (native data)'], approximated: [], dropped: raw.length > data.length ? [obj.beyond?.() ?? `${raw.length - data.length} bytes beyond this object`] : [], same: [] };
    return { data, mode, report, choices: [] };
  }
  if (mode === 'translate') {
    const mapping = opts.mapping !== undefined ? opts.mapping || [] : savedMapping(patch.device?.id, entry.id, obj.key) || [];
    const { lfo } = patch.common; // Prophet-6, OB-6 and Prophet-5 sounds stored before 2026-12-24 have one LFO outside a list
    const whole = lfo && !Array.isArray(lfo) ? { ...patch.common, lfo: [lfo] } : patch.common;
    const common = mapping.length ? withoutPaths(whole, mapping.map((m) => m.path)) : whole;
    const res = obj.fromCommon(common, obj.init());
    const { data } = res;
    const report = { mapped: [], approximated: [], dropped: [], ...res.report };
    report.same = [...(report.same || [])];
    // the shared model carries no name: the patch's own (obj.setName(data, name) when the object has one)
    if (obj.setName && patch.name) obj.setName(data, patch.name);
    if (obj.setCategory && patch.category?.id) obj.setCategory(data, patch.category.id);
    const choices = answerChoices(entry, res.choices, patch, opts.answers);
    applyChoices(obj, data, choices);
    featureReport(report, common, obj, data, patch.device?.id, entry.id, choices);
    applyMapping(obj, data, whole, mapping, report, entry.id);
    return { data, mode, report, choices, mapping };
  }
  return null;
}

// ------------------------------------------------------------------ open choices
const choiceKey = (c) => `${c.what}\u0000${c.wanted}`;

/** The translator's choices, each with `value` (null: open) and `source` ('answer' | 'stored' | 'equivalent' | 'suggested'). */
export function answerChoices(entry, choices, patch = null, answers = null) {
  const stored = new Map((patch?.choices?.[entry.id] || []).map((c) => [choiceKey(c), c]));
  const has = (c, v) => v === null || (c.options || []).some(([x]) => x === v);
  return (choices || []).map((c0) => {
    const c = { ...c0 };
    if (answers && c.what in answers && has(c, answers[c.what])) return { ...c, value: answers[c.what], source: 'answer' };
    const s = stored.get(choiceKey(c));
    if (s && has(c, s.value)) return { ...c, value: s.value, source: 'stored' };
    const eq = resolveChoice(c, entry.id);
    if (eq) return { ...c, value: eq.value, source: 'equivalent' };
    return { ...c, value: c.suggested, source: 'suggested' };
  });
}

/**
 * Write each choice's value into `data` (its `param`, or its apply(data, value, init)); value null puts
 * back the object's initial value ("None (decide later)"). Returns the open ones: [{what, wanted}].
 */
export function applyChoices(obj, data, choices) {
  let init = null;
  const initData = () => (init ??= obj.init());
  for (const c of choices || []) {
    const value = c.value === undefined ? c.suggested : c.value;
    if (c.apply) { c.apply(data, value, initData()); continue; }
    const p = (obj.params || []).find((x) => x.key === c.param);
    if (!p) continue;
    writeParam(data, p, value === null ? readParam(initData(), p) : value);
  }
  return (choices || []).filter((c) => c.value === null).map(({ what, wanted }) => ({ what, wanted }));
}

/** The decisions kept in a Head Library patch file for a device (what is stored and shown later). */
export function storedChoices(choices) {
  return (choices || []).map(({ what, wanted, kind, id, options, suggested, value }) => ({ what, wanted, ...(kind ? { kind } : {}), ...(id ? { id } : {}), options, suggested, value: value === undefined ? suggested : value }));
}

/** Keep the decisions for device `deviceId` in `patch` (patch.choices); returns the patch. */
export function setChoices(patch, deviceId, choices) {
  const list = storedChoices(choices);
  if (list.length) (patch.choices ??= {})[deviceId] = list;
  else if (patch.choices) { delete patch.choices[deviceId]; if (!Object.keys(patch.choices).length) delete patch.choices; }
  return patch;
}

/** Open choices per device in a patch file: {<device id>: n} (only devices with some). */
export function openChoices(patch) {
  const out = {};
  for (const [dev, list] of Object.entries(patch?.choices || {})) {
    const n = (list || []).filter((c) => c.value === null).length;
    if (n) out[dev] = n;
  }
  return out;
}

// ------------------------------------------------------------------ the same feature under another name
const said = (s) => String(s).toLowerCase().replace(/oscillator/g, 'osc').replace(/waveform/g, 'wave').replace(/[^a-z0-9]+/g, '');

/** Named values of a shared model compared after a translation: [[key, what, kind, value, part]]
 *  (key: the words a report line uses, squeezed; part: the line's subject without the feature word). */
function namedValues(c) {
  const out = [];
  (c?.osc || []).forEach((o, i) => { if (o && o.on !== false && typeof o.wave === 'string') out.push([`osc${i + 1}wave`, `Osc ${i + 1} wave`, 'osc-wave', o.wave, `osc${i + 1}`]); });
  if (typeof c?.filter?.type === 'string') out.push(['filtertype', 'Filter type', 'filter-type', c.filter.type, 'filter']);
  (c?.lfo || []).forEach((l, i) => { if (typeof l?.wave === 'string') out.push([`lfo${i + 1}wave`, `LFO ${i + 1} wave`, 'lfo-wave', l.wave, `lfo${i + 1}`]); });
  return out;
}

const shownAs = (kind, v, deviceId) => (feature(kind, v) ? nameFor(kind, v, deviceId) : String(v).replace(/^rom:/, ''));

/**
 * Compare the source's waves and filter type with what the target now holds (its own toCommon): the
 * same feature under another name is listed in report.same; a different one the translator did not
 * mention is moved from mapped to approximated. Values an open choice covers are left to it.
 */
function featureReport(report, src, obj, data, from, to, choices) {
  if (!src || !obj.toCommon) return;
  let back = null;
  try { back = obj.toCommon(data); } catch { return; }
  const got = new Map(namedValues(back).map(([key, , , v]) => [key, v]));
  const covered = (key) => (choices || []).some((c) => said(c.what).includes(key));
  // a line about this value already: "OSC1 wave x → SAW", or "OSC1 supersaw → Saw Wave"
  const about = (x, key, part, v) => said(x).includes(key) || (said(x).startsWith(part) && said(x).includes(said(v)));
  const mentioned = (key, part, v, list) => list.some((x) => about(x, key, part, v));
  for (const [key, what, kind, v, part] of namedValues(src)) {
    const b = got.get(key);
    if (b === undefined || covered(key)) continue;
    if (v === b || same(kind, v, b)) {
      const line = sameLine(what, kind, v, b, from, to);
      if (!line) continue;
      report.same.push(line);
      if (v !== b) report.approximated = report.approximated.filter((x) => !about(x, key, part, v));
      continue;
    }
    if (mentioned(key, part, v, report.approximated) || mentioned(key, part, v, report.dropped)) continue;
    report.mapped = report.mapped.filter((x) => said(x) !== key);
    report.approximated.push(`${what}: ${shownAs(kind, v, from)} -> ${shownAs(kind, b, to)} (${isNear(kind, v, b) ? 'close' : 'nearest'})`);
  }
}

/** The SysEx of a 'data' patch. */
export function dataMessages(patch) { return patch.native?.syx ? fromBase64(patch.native.syx) : new Uint8Array(0); }
