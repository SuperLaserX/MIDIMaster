// Sound generator: new sounds made from an object's own parameters, for any editor that opts in (obj.generator, see
// views/editor.js). Pure functions over a definition object and its data, no DOM; the page is views/generator.js.
//
//   Genetics      child(obj, a, b, how) / brood(): how = 'mix' (each parameter from the mother a or the father b),
//                 'morph' (from a at t = 0 to b at t = 1), 'mutate' (a value between theirs, plus a spread), 'random'
//                 (anything in range); parts listed in `keep` stay the mother's.
//   Morpher       child(obj, a, b, 'morph', {t}) and morph4() (four sounds at the corners of a pad); changeMessages()
//                 gives the messages that take the unit from the last sound sent to the next one.
//   Patch Maker   patchMaker(obj, base, sources, choice): each part taken from the sound its choice names.
//
// Which parameters take part (genes): every parameter of the object except hidden, read-only and typed raw values
// (input: 'number'), the name (obj.nameField: bred on its own), the cards of raw bytes (groupInfo table), parameters
// marked generator: false and the definition's own exclude list. A parameter's range is its view: dynamic(data) on the
// child as it is being made, so a list follows the type chosen before it (and a parameter whose meaning differs between
// the parents follows the parent whose setting the child took). Lists and switches pick one of their values; knobs
// (and long lists of plain amounts shown as knobs) take a number. Values are written with writeParam, so a definition's
// own get / set (16-bit values, bit fields, signed and biased formats) applies; parameters with relayout or an after()
// hook go first and their after() runs as the editor runs it; then the definition's fix(data, ctx), then a last pass
// brings every generated value into its range.

import { readParam, writeParam, paramRange, controlKind, listOptions } from '../../core/model/memmap.js';
import { sysexMessages } from '../../core/midi/smf.js';
import { cleanName } from './namefield.js';

const DEFAULT_CTX = { channel: 0, deviceId: 0, data: {}, names: {}, loaded: new Set(), settings: {} };

/** The object's generator settings ({} for `generator: true`), or null when it has none. */
export function generatorOf(obj) {
  const c = obj?.generator;
  return c ? (c === true ? {} : c) : null;
}

/** A seeded random source (mulberry32): the same seed gives the same children. */
export function rng(seed = Date.now()) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ------------------------------------------------------------------ genes and parts
const names = (obj) => [].concat(obj.nameField || []);
const inName = (obj, p) => names(obj).some((f) => f.keys?.includes(p.key) || (!!f.group && p.group === f.group));

function excluded(obj, cfg, p) {
  const ex = cfg.exclude;
  if (typeof ex === 'function') return !!ex(p);
  return Array.isArray(ex) && (ex.includes(p.key) || ex.includes(p.group));
}

/** True when parameter p takes part in the generator (before its view on the data is looked at). */
export function isGene(obj, p, cfg = generatorOf(obj) || {}) {
  if (!p || p.hidden || p.readOnly || p.input === 'number' || p.control === 'number' || p.kind === 'char' || p.generator === false) return false;
  if (inName(obj, p) || obj.groupInfo?.[p.group]?.table) return false;
  return !excluded(obj, cfg, p);
}

function matcher(spec) {
  if (typeof spec.test === 'function') return spec.test;
  const sets = ['keys', 'groups', 'sections', 'offsets'].filter((k) => spec[k]).map((k) => [k, new Set(spec[k])]);
  return (p) => sets.some(([k, s]) => s.has(k === 'keys' ? p.key : k === 'groups' ? p.group : k === 'sections' ? p.section : p.offset));
}

const cache = new WeakMap();
/**
 * The object's genes and parts: {genes, order (relayout / after() first), parts: [{key, label}], partOf: key -> part}.
 * Parts: the definition's own list (generator.parts: [{key, label, keys | groups | sections | offsets | test(p)}]),
 * else the object's sections (two or more), else its groups in layout order; genes no part names go to "Other"; an
 * object with a name box gets a "Name" part.
 */
export function genesOf(obj) {
  if (cache.has(obj)) return cache.get(obj);
  const cfg = generatorOf(obj) || {};
  const genes = (obj.params || []).filter((p) => isGene(obj, p, cfg));
  let specs;
  if (cfg.parts) specs = cfg.parts.map((s) => ({ key: s.key, label: s.label, has: matcher(s) }));
  else if ((obj.sections || []).length > 1) specs = obj.sections.map((s) => ({ key: `section:${s.key}`, label: s.label, has: (p) => p.section === s.key }));
  else {
    const order = [...(obj.layout || []).map((l) => l.group), ...genes.map((p) => p.group)].filter((x, i, a) => x != null && a.indexOf(x) === i);
    specs = order.map((group) => ({ key: `group:${group}`, label: String(group), has: (p) => p.group === group }));
  }
  const partOf = new Map();
  for (const p of genes) partOf.set(p.key, specs.find((s) => s.has(p))?.key ?? 'other');
  const used = new Set(partOf.values());
  const parts = specs.filter((s) => used.has(s.key)).map(({ key, label }) => ({ key, label }));
  if (used.has('other')) parts.push({ key: 'other', label: 'Other' });
  if (names(obj).length) parts.push({ key: 'name', label: 'Name' });
  const first = (p) => !!(p.relayout || p.after);
  const out = { genes, order: [...genes.filter(first), ...genes.filter((p) => !first(p))], parts, partOf };
  cache.set(obj, out);
  return out;
}

// ------------------------------------------------------------------ a parameter's values on some data
function viewOf(p, d, ctx) {
  if (!p.dynamic) return p;
  try { return { ...p, ...p.dynamic(d, ctx) }; } catch { return p; }
}
const sigOf = (v) => JSON.stringify([v.label, v.min, v.max, v.options?.map((o) => o[0]), !!v.hidden, !!v.readOnly]);
const DISCRETE = new Set(['select', 'cc', 'switch']);

/** What a parameter (its view) may hold: {list: [values]} or {min, max, snap: [values]} for a knob. */
function spaceOf(view, d, cfg) {
  const kind = controlKind(view);
  if (DISCRETE.has(kind)) return { list: listOptions(view).map((o) => o[0]) };
  const r = cfg.range?.(view, d) || paramRange(view);
  // a long list of plain amounts shown as a knob: a number, then the nearest of its values
  return { min: r.min, max: r.max, snap: view.options ? view.options.map((o) => o[0]) : null };
}
const nearest = (vals, v) => vals.reduce((a, x) => (Math.abs(x - v) < Math.abs(a - v) ? x : a), vals[0]);
function fit(sp, v) {
  if (sp.list) return !sp.list.length || sp.list.includes(v) ? v : nearest(sp.list, v);
  const x = Math.max(sp.min, Math.min(sp.max, Math.round(v)));
  const snap = sp.snap?.filter((s) => s >= sp.min && s <= sp.max);
  return snap?.length ? nearest(snap, x) : x;
}
const inSpace = (sp, v) => (sp.list ? sp.list.includes(v) : v >= sp.min && v <= sp.max && (!sp.snap || sp.snap.includes(v)));

function newValue(how, va, vb, sp, { t, random, spread }) {
  if (sp.list) {
    if (how === 'mix') return random() < 0.5 ? va : vb;
    if (how === 'morph') return t < 0.5 ? va : vb;
    if (how === 'mutate') return spread && random() < spread ? sp.list[Math.floor(random() * sp.list.length)] : random() < 0.5 ? va : vb;
    return sp.list[Math.floor(random() * sp.list.length)];
  }
  if (how === 'mix') return random() < 0.5 ? va : vb;
  if (how === 'morph') return va + (vb - va) * t;
  if (how === 'mutate') {
    const v = Math.min(va, vb) + random() * Math.abs(vb - va);
    return spread ? v + (random() * 2 - 1) * spread * (sp.max - sp.min) : v;
  }
  return sp.min + random() * (sp.max - sp.min);
}

/** Write v into d as the editor does (the definition's set rules), running the parameter's after() when it changed. */
function put(d, view, p, v, ctx) {
  if (!writeParam(d, view, v)) return false;
  try { p.after?.(d, readParam(d, view), ctx); } catch { /* a follow-up that needs the page */ }
  return true;
}

/** The last pass: every generated value inside its range (as a unit limits values on a load). */
function settle(obj, d, done, ctx, cfg) {
  for (const p of genesOf(obj).order) {
    if (!done.has(p.key)) continue;
    const v = viewOf(p, d, ctx);
    if (v.hidden) continue;
    const sp = spaceOf(v, d, cfg);
    const x = readParam(d, v);
    if (typeof x === 'number' && !inSpace(sp, x)) put(d, v, p, fit(sp, x), ctx);
  }
}

/** d as the unit would hold it: through the object's own .syx export and import (its load fix-ups), when they read it
 *  back whole; else d. */
export function normalise(obj, d, ctx = DEFAULT_CTX) {
  if (!obj.toSyx || !obj.fromSyx) return d;
  try {
    let bytes = obj.toSyx(d, ctx);
    if (Array.isArray(bytes) && (Array.isArray(bytes[0]) || bytes[0] instanceof Uint8Array)) bytes = bytes.flatMap((m) => Array.from(m));
    const back = obj.fromSyx(sysexMessages(Uint8Array.from(bytes)), ctx);
    return back && back.length === d.length ? Uint8Array.from(back) : d;
  } catch { return d; }
}

function finish(obj, d, done, ctx, cfg) {
  if (cfg.fix) { const r = cfg.fix(d, ctx); if (r) d = Uint8Array.from(r); }
  settle(obj, d, done, ctx, cfg);
  return cfg.normalise === false ? d : normalise(obj, d, ctx);
}

const copy = (x) => Uint8Array.from(x);

// ------------------------------------------------------------------ names
/** "A>B" from the start of each name (and " 25%" when there is room), within the name's length. */
function morphLabel(nf, a, b, t = null) {
  const pct = t == null ? '' : ` ${Math.round(t * 100)}%`;
  const withPct = nf.length - 1 - pct.length >= 6; // room for three characters of each name
  const half = Math.max(1, Math.floor((nf.length - 1 - (withPct ? pct.length : 0)) / 2));
  const head = (d) => String(nf.get(d) ?? '').trim().slice(0, half).trimEnd();
  return `${head(a)}>${head(b)}${withPct ? pct : ''}`;
}
/** A child's name: the parents' characters mixed (mix, mutate), the mother's or father's at the ends of a morph and
 *  "A>B 25%" between, "Random n" for a random one. */
function nameText(nf, a, b, how, t, random) {
  if (how === 'random') return `Random ${Math.floor(random() * 1000)}`;
  if (how === 'morph') return t <= 0 ? nf.get(a) : t >= 1 ? nf.get(b) : morphLabel(nf, a, b, t);
  const L = nf.length;
  const na = String(nf.get(a) ?? '').padEnd(L).slice(0, L);
  const nb = String(nf.get(b) ?? '').padEnd(L).slice(0, L);
  let s = '';
  for (let i = 0; i < L; i++) s += random() < 0.5 ? na[i] : nb[i];
  return s.trimEnd();
}
function setNameText(nf, d, text) {
  const clean = cleanName(text, nf).trimEnd();
  if (clean === String(nf.get(d) ?? '').trimEnd()) return d;
  return copy(nf.set(copy(d), clean) || d);
}

// ------------------------------------------------------------------ genetics and the morpher
/**
 * One child of mother a and father b (Uint8Arrays of the object). how: 'mix' | 'morph' | 'mutate' | 'random'.
 * opts: t (morph, 0 = a, 1 = b), random (a 0..1 source, e.g. rng(seed)), keep (part keys left as the mother's,
 * 'name' for the name), spread (mutate: 0..1 of a knob's range added either way; a list's chance of any value),
 * ctx (the editor's ctx, for dynamic parameters).
 */
export function child(obj, a, b, how, { t = 0.5, random = Math.random, keep = [], spread = 0, ctx = DEFAULT_CTX } = {}) {
  const cfg = generatorOf(obj) || {};
  const { order, partOf } = genesOf(obj);
  const kept = new Set(keep);
  if (how === 'morph' && cfg.morph?.keep) for (const k of cfg.morph.keep) kept.add(k);
  let d = copy(a);
  b = b || a;
  const done = new Set();
  for (const p of order) {
    if (kept.has(partOf.get(p.key))) continue;
    const vc = viewOf(p, d, ctx);
    if (vc.hidden || vc.readOnly) continue;
    const sp = spaceOf(vc, d, cfg);
    let va = readParam(a, viewOf(p, a, ctx));
    let vb = readParam(b, viewOf(p, b, ctx));
    if (typeof va !== 'number' || typeof vb !== 'number') continue;
    if (p.dynamic && how !== 'random') {
      // a parameter whose meaning depends on others follows the parent whose setting the child took
      const s = sigOf(vc);
      const ma = sigOf(viewOf(p, a, ctx)) === s, mb = sigOf(viewOf(p, b, ctx)) === s;
      if (ma && !mb) vb = va;
      else if (mb && !ma) va = vb;
      else if (!ma && !mb) { const own = readParam(d, vc); va = vb = typeof own === 'number' ? fit(sp, own) : fit(sp, va); }
    }
    put(d, vc, p, fit(sp, newValue(how, va, vb, sp, { t, random, spread })), ctx);
    done.add(p.key);
  }
  if (!kept.has('name')) for (const nf of names(obj).slice(0, 1)) d = setNameText(nf, d, nameText(nf, a, b, how, t, random));
  return finish(obj, d, done, ctx, cfg);
}

/** n children; a morph brood spreads t from 0 (the mother) to 1 (the father). */
export function brood(obj, a, b, how, n = 16, opts = {}) {
  return Array.from({ length: n }, (_, i) => child(obj, a, b, how, { ...opts, t: n > 1 ? i / (n - 1) : 0.5 }));
}

/** Four sounds at the corners of a pad (a bottom left, b bottom right, c top left, d top right) at x, y (0..1). */
export function morph4(obj, [a, b, c, d], x, y, opts = {}) {
  const o = { ...opts, keep: [...(opts.keep || []), 'name'] };
  const low = child(obj, a, b, 'morph', { ...o, t: x });
  const high = child(obj, c || a, d || c || b, 'morph', { ...o, t: x });
  return child(obj, low, high, 'morph', { ...o, t: y });
}

/** A name for a morph between a and b: the start of each, "A>B", within the device's length. */
export function morphName(obj, a, b) {
  const nf = names(obj)[0];
  return nf ? cleanName(morphLabel(nf, a, b), nf) : null;
}
/** d with the name text (cleaned for the device), or d when the object has no name box. */
export function withName(obj, d, text) {
  const nf = names(obj)[0];
  return nf && text != null ? setNameText(nf, d, text) : d;
}

// ------------------------------------------------------------------ the patch maker
/**
 * A sound put together part by part: base gives everything no part takes; choice: {partKey: sourceKey}, sources:
 * {sourceKey: data}. A part whose source is missing keeps the base's values.
 */
export function patchMaker(obj, base, sources, choice, { ctx = DEFAULT_CTX } = {}) {
  const cfg = generatorOf(obj) || {};
  const { order, partOf } = genesOf(obj);
  let d = copy(base);
  const done = new Set();
  for (const p of order) {
    const src = sources[choice[partOf.get(p.key)]];
    if (!src || src === base) continue;
    const vc = viewOf(p, d, ctx);
    if (vc.hidden || vc.readOnly) continue;
    const v = readParam(src, viewOf(p, src, ctx));
    if (typeof v !== 'number') continue;
    put(d, vc, p, fit(spaceOf(vc, d, cfg), v), ctx);
    done.add(p.key);
  }
  const nsrc = sources[choice.name];
  if (nsrc) for (const nf of names(obj).slice(0, 1)) d = setNameText(nf, d, nf.get(nsrc));
  return finish(obj, d, done, ctx, cfg);
}

// ------------------------------------------------------------------ the pad and sending
/** Knob genes the morpher's pad can move (not those drawn as step grids). */
export function padParams(obj) {
  return genesOf(obj).genes.filter((p) => !p.dynamic && ['knob', 'fader'].includes(controlKind(p)) && !obj.groupInfo?.[p.group]?.pattern
    && paramRange(p).max - paramRange(p).min > 1);
}
/** d with pad parameters set: pairs [[param key, 0..1]]. */
export function withPad(obj, d, pairs, { ctx = DEFAULT_CTX } = {}) {
  const cfg = generatorOf(obj) || {};
  const out = copy(d);
  for (const [key, f] of pairs) {
    const p = key && obj.params.find((q) => q.key === key);
    if (!p) continue;
    const v = viewOf(p, out, ctx);
    const sp = spaceOf(v, out, cfg);
    put(out, v, p, fit(sp, sp.list ? sp.list[Math.round(f * (sp.list.length - 1))] : sp.min + f * (sp.max - sp.min)), ctx);
  }
  return out;
}

/**
 * How results go to the unit: generator.send, else 'auto' (the whole object through sendAll first, then each changed
 * parameter's own message) for a live object with sendAll, 'all' (the whole object each time) for one changed only by
 * actions, 'params' (changed parameters) without sendAll, 'none' when nothing can carry it.
 */
export function sendMode(obj) {
  const cfg = generatorOf(obj) || {};
  if (cfg.send) return cfg.send;
  if (obj.notLive) return obj.sendAll ? 'all' : 'none';
  if (obj.sendAll) return 'auto';
  return obj.params?.some((p) => p.send) || obj.sendParam ? 'params' : 'none';
}

const asMsgs = (out) => (!out ? [] : Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
/**
 * The changes that take the unit from `from` to `to`: [{key, out}] with each changed parameter's own message(s) (key:
 * its sendKey or key; the name box's as 'name'), or null when they do not account for every changed byte or a change
 * has no message (then send the whole object). partial: true gives the messages there are, without that check.
 */
export function changeMessages(obj, from, to, ctx = DEFAULT_CTX, { partial = false } = {}) {
  const scratch = copy(from);
  const out = [];
  const seen = new Set();
  const add = (key, msgs) => {
    const list = asMsgs(msgs).map((m) => Array.from(m)).filter((m) => { const k = m.join(','); if (seen.has(k)) return false; seen.add(k); return true; });
    if (list.length) out.push({ key, out: list });
  };
  for (const p of obj.params || []) {
    if (p.readOnly || p.hidden) continue;
    const v = viewOf(p, to, ctx);
    const x = readParam(to, v);
    if (x === readParam(from, viewOf(p, from, ctx)) || typeof x !== 'number') continue;
    const msg = p.send ? p.send(x, ctx, to) : obj.sendParam?.(p, x, to, ctx);
    if (!msg) { if (partial) continue; return null; }
    writeParam(scratch, v, x);
    add(p.sendKey || p.key, msg);
  }
  for (const nf of names(obj).slice(0, 1)) {
    if (nf.get(to) === nf.get(from)) continue;
    if (!nf.send) { if (partial) continue; return null; }
    const next = nf.set(copy(scratch), nf.get(to));
    if (next) scratch.set(next.subarray ? next.subarray(0, scratch.length) : next);
    add('name', nf.send(to, ctx, from));
  }
  if (!partial) for (let i = 0; i < to.length; i++) if (scratch[i] !== to[i]) return null;
  return out;
}
