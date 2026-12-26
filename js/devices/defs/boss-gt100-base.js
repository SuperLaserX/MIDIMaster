// What the parameter builders of the Boss GT-100 family share (boss-gt100-params.js for the GT-100 and GT-001, boss-gtx-params.js for
// the units with their own layout): values and texts of a row, the bytes of an object, the chain, the control assignments, the
// program map and the cutting into messages.

import { readParam, writeParam } from '../../core/model/memmap.js';
import { dt1, intToAddr } from '../../core/midi/roland.js';
import { programChoices } from '../generic/program-list.js';

export const range = (n, from = 0) => Array.from({ length: n }, (_, i) => from + i);
export const slug = (t) => t.toLowerCase().replace('#', 's').replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
export const hidden = (test) => (d) => (test(d) ? {} : { hidden: true });
export const once = (make) => { let d; return () => Uint8Array.from(d ??= make()); };
const NOTES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

/** D: the tables of a unit; spec: { model, live, system (parts), users, presets, patchName(v), chainAt, chainRule(c) } */
export function gtBase(D, spec) {
  const { model, live, system: PARTS, users, presets, patchName, chainAt: CHAIN } = spec, COUNT = users + presets;
  const LISTS = D.LISTS.map((s) => s.split('|').flatMap((t) => {
    const m = /^\{(\+?)(-?\d+)~(-?\d+)\}(.*)$/.exec(t);
    return m ? range(m[3] - m[2] + 1, Number(m[2])).map((n) => `${m[1] && n > 0 ? '+' : ''}${n}${m[4]}`) : [t];
  }));

  // ---------------------------------------------------------------- values
  /** Range and text of one row: options for a short list, a text per value otherwise. */
  function values([, , min, max, def, , spec2]) {
    const p = { min, max, default: def };
    if (typeof spec2 === 'number') {
      const names = LISTS[spec2];
      if (names.length <= 40 || names.some((n) => /^CC#1$|^U01$|^COMP |^FX1 /.test(n))) p.options = names.slice(0, max - min + 1).map((n, i) => [min + i, n]);
      else {
        p.format = (v) => names[v - min] ?? String(v);
        const low = names.map((n) => n.toLowerCase()), bare = low.map((n) => n.replace(/^bpm /, ''));
        p.parse = (t) => { const s = String(t).trim().toLowerCase(), k = low.indexOf(s) >= 0 ? low.indexOf(s) : bare.indexOf(s.replace(/^bpm\s*/, '')); return k < 0 ? undefined : min + k; };
      }
    } else if (spec2) { // the interval a harmony plays for one note, with the note it gives
      const n = Number(spec2.slice(1));
      p.options = range(49).map((v) => [v, `${v > 24 ? '+' : ''}${v - 24} (${NOTES[(n + v) % 12]})`]);
    }
    return p;
  }
  const word = (o) => ({ size: 2, get: (d) => d[o] * 128 + d[o + 1], set: (d, v) => { d[o] = v >> 7; d[o + 1] = v & 127; } });
  /** The text of value v of a parameter. */
  const textOf = (p, v) => (p.options ? p.options.find(([x]) => x === v)?.[1] : p.format?.(v)) ?? String(v);
  const isSwitch = (o) => o?.length === 2 && o[0][1] === 'OFF' && o[1][1] === 'ON';
  /** Where a byte of an object is in the unit: the patch being played, or a part of the system settings. */
  const patchAt = (o) => live + o, systemAt = (o) => { const b = PARTS.findLast((x) => x.offset <= o); return b.address + o - b.offset; };
  const change = (where) => (ctx, d, at, n) => dt1(model, ctx?.deviceId ?? 0, intToAddr(where(at)), Array.from(d.slice(at, at + n)));
  const patchChange = change(patchAt), systemChange = change(systemAt);
  function builder(where) {
    const PARAMS = [], byKey = new Map(), send = change(where);
    const add = (p) => { if (byKey.has(p.key)) throw new Error(`Two settings named ${p.key}`); PARAMS.push(p); byKey.set(p.key, p); return p; };
    const row = (key, section, group, r, base = 0, extra = {}) => {
      const o = base + r[0], v = values(r);
      return add({ key: `${key}_${slug(r[5])}`, label: r[5], section, group, offset: o, ...v, ...(r[1] > 1 ? word(o) : {}), ...(isSwitch(v.options) ? { control: 'switch' } : {}), send: (_v, ctx, d) => send(ctx, d, o, r[1]), ...extra });
    };
    return { PARAMS, byKey, add, row, send };
  }
  const nameParams = (B, length, text) => range(length).forEach((i) => B.add({ key: `name_${i}`, label: `Name ${i + 1}`, section: 'main', group: 'Name', offset: i, min: 32, max: 125, default: text.charCodeAt(i) || 32, hidden: true, generator: false, send: (_v, ctx, d) => patchChange(ctx, d, i, 1) }));

  // ---------------------------------------------------------------- patches as a list
  const slotOf = (v) => (v < users ? [0, v] : [1, v - users]);
  const patchChoices = (ctx) => programChoices(null, { values: range(COUNT), label: patchName, slot: slotOf, names: ctx?.names?.patch ?? new Map() });
  const patchList = { format: undefined, parse: undefined, options: patchChoices(null), dynamic: (_d, ctx) => ({ options: patchChoices(ctx) }) };
  const mapDefault = (i) => Math.min(COUNT - 1, 100 * (i >> 7) + Math.min(i & 127, 99)), mapSpare = (midi, n) => range(n).map((i) => [midi.offset + 0x80 + 2 * i, 1, 0, COUNT - 1, mapDefault(i), 2]);
  const mapParams = (S, midi) => range(512).forEach((i) => { const o = midi.offset + 0x80 + 2 * i, n = i & 127; S.add({ key: `map_${i}`, label: `Program ${n + 1}`, section: `map${i >> 7}`, group: `Bank ${i >> 7}: ${(n >> 5) * 32 + 1}-${(n >> 5) * 32 + 32}`, offset: o, ...word(o), min: 0, max: COUNT - 1, default: mapDefault(i), ...patchList, control: 'list', generator: false, send: (_v, ctx, d) => systemChange(ctx, d, o, 2) }); });

  // ---------------------------------------------------------------- the chain
  const PLACES = D.CHAIN.length, rule = spec.chainRule ?? (() => true);
  /** The unit takes a chain only whole: every element once, with a few in a fixed order. */
  const validChain = (c) => c.length === PLACES && new Set(c).size === PLACES && c.every((x) => x < PLACES) && rule(c);
  const chainOf = (d) => { const c = Array.from(d.slice(CHAIN, CHAIN + PLACES)); return validChain(c) ? c : [...D.CHAIN_ORDER]; };
  // elements the unit shows; the others keep their places among them
  const shown = spec.chainShown ?? range(PLACES), shownOf = (c) => c.filter((x) => shown.includes(x));
  /** The chain with an element at a place of the shown ones, the others moved up; an order the unit refuses stays as it was. */
  const place = (c, element, to) => { const l = shownOf(c).filter((x) => x !== element); l.splice(to, 0, element); let i = 0; return c.map((x) => (shown.includes(x) ? l[i++] : x)); };
  const moved = (c, element, to) => { const l = place(c, element, to); return validChain(l) ? l : c; };
  /** The places an element can take. */
  const placesFor = (c, element) => range(shown.length).filter((i) => validChain(place(c, element, i)));
  const chainParams = (B, labelOf = (l) => l) => shown.forEach((e) => {
    const label = D.CHAIN[e], at = (d) => shownOf(chainOf(d));
    B.add({
      key: `chain_${slug(label)}`, label: labelOf(label), section: 'chain', group: 'Place', offset: CHAIN + e, min: 0, max: shown.length - 1, default: shownOf(D.CHAIN_ORDER).indexOf(e), control: 'list', relayout: true, generator: false,
      options: range(shown.length).map((i) => [i, String(i + 1)]), get: (d) => at(d).indexOf(e), set: (d, v) => { d.set(moved(chainOf(d), e, v), CHAIN); },
      dynamic: (d) => { const c = at(d); return { options: placesFor(chainOf(d), e).map((i) => [i, i === c.indexOf(e) ? `${i + 1}` : `${i + 1} (${i < c.indexOf(e) ? 'before' : 'after'} ${D.CHAIN[c[i]]})`]) }; },
      send: (_v, ctx, d) => patchChange(ctx, d, CHAIN, PLACES),
    });
  });

  // ---------------------------------------------------------------- control assignments
  /** rowAt: offset -> row, for the values of a target. */
  function targets(rowAt) {
    const TARGETS = [];
    for (const [category, list] of D.TARGETS) for (const t of list) {
      const at = Array.isArray(t) ? null : t.o ?? t, row = at == null ? [null, 1, 0, LISTS[t[1]].length - 1, 0, t[0], t[1]] : rowAt.get(at); // a parameter, or [label, values]
      TARGETS.push({ category, label: t.l ?? row[5], row, at });
    }
    const taken = (i) => i < TARGETS.length && !D.REFUSED.includes(i), CATEGORIES = [...new Set(TARGETS.filter((_t, i) => taken(i)).map((t) => t.category))];
    return { TARGETS, CATEGORIES, taken, inCategory: CATEGORIES.map((c) => TARGETS.flatMap((t, i) => (t.category === c && taken(i) ? [[i, t.label]] : []))) };
  }
  /**
   * at: offsets of the assigns; sources: { continuous: [...], internal, wave }; own(n, row): the row of assign n, null = one value only
   * (kept, not shown); more: { label: { test(d, base), help } } for settings that belong to some targets
   */
  function assigns(B, T, { at, sources, own = (_n, r) => r, sectionOf = (n) => (n < 4 ? 'assign1' : 'assign2') }) {
    const { TARGETS, CATEGORIES, taken, inCategory } = T, F = Object.fromEntries(D.ASSIGN.map((r) => [r[5], r]));
    at.forEach((base, n) => {
      const key = `as${n + 1}`, section = sectionOf(n), group = `Assign ${n + 1}`;
      const target = word(base + F.Target[0]), low = word(base + F['Target min'][0]), high = word(base + F['Target max'][0]), of = (d) => TARGETS[target.get(d)] ?? TARGETS[0];
      const choose = (d, t) => { target.set(d, t); const r = TARGETS[t].row; low.set(d, r[2]); high.set(d, r[3]); }, send = (_v, ctx, d) => patchChange(ctx, d, base + F.Target[0], 6);
      const source = base + F.Source[0], shownFor = (l) => (l === 'Switch action' ? (d) => !sources.continuous.includes(d[source]) : /^Internal/.test(l) ? (d) => d[source] === sources.internal : /^Wave/.test(l) ? (d) => d[source] === sources.wave : null);
      for (const row of D.ASSIGN) {
        const r = own(n, row), l = row[5]; if (!r) continue;
        if (l === 'Target') {
          const both = { section, group, offset: base + r[0], relayout: true, send, generator: false, control: 'list' };
          B.add({ ...both, key: `${key}_group`, label: 'Target group', min: 0, max: CATEGORIES.length - 1, default: CATEGORIES.indexOf(TARGETS[r[4]].category), options: CATEGORIES.map((c, i) => [i, c]), get: (d) => CATEGORIES.indexOf(of(d).category), set: (d, v) => { if (CATEGORIES.indexOf(of(d).category) !== v) choose(d, inCategory[v][0][0]); } });
          B.add({ ...both, ...word(base + r[0]), key: `${key}_target`, label: 'Target', min: 0, max: TARGETS.length - 1, default: r[4], options: TARGETS.map((t, i) => [i, `${t.category}: ${t.label}`]).filter(([i]) => taken(i)), set: (d, v) => { if (target.get(d) !== v) choose(d, v); }, dynamic: (d) => ({ options: inCategory[CATEGORIES.indexOf(of(d).category)] }) });
        } else if (/^Target m/.test(l)) {
          B.row(key, section, group, r, base, { generator: false, dynamic: (d) => { const v = values(of(d).row); return { min: v.min, max: v.max, options: v.options, format: v.format, parse: v.parse }; } });
        } else if (/^Active/.test(l)) { // the unit keeps the lower end below the upper one
          const lo = base + F['Active from'][0], hi = base + F['Active to'][0];
          B.row(key, section, group, r, base, { relayout: true, dynamic: (d) => (l === 'Active from' ? { min: 0, max: Math.max(0, d[hi] - 1) } : { min: Math.min(127, d[lo] + 1), max: 127 }) });
        } else { const test = shownFor(l); B.row(key, section, group, r, base, { ...(l === 'Source' ? { relayout: true, control: 'list' } : /trigger/.test(l) ? { control: 'list' } : {}), ...(test ? { dynamic: hidden(test) } : {}) }); }
      }
    });
    /** The values of an assign: those of its target; the lower end below the upper one. */
    return (d) => at.forEach((base) => {
      const o = (l) => base + F[l][0], to = word(o('Target')); if (!taken(to.get(d))) to.set(d, F.Target[4]);
      const [, , min, max] = TARGETS[to.get(d)].row;
      for (const l of ['Target min', 'Target max']) { const w = word(o(l)), v = w.get(d); if (v < min || v > max) w.set(d, v < min ? min : max); }
      if (d[o('Active from')] >= d[o('Active to')]) d[o('Active from')] = d[o('Active to')] - 1;
    });
  }

  // ---------------------------------------------------------------- messages
  // messages of at most 240 bytes that cut no value in two; longer unused places are left out
  function cut(known, words) {
    const out = []; let i = 0;
    while (i < known.length) {
      if (!known[i]) { i++; continue; }
      let j = i; while (j < known.length && j - i < 240 && known.slice(j, j + 18).some((x) => x)) j++;
      while (!known[j - 1]) j--;
      while (words.has(j)) j--;
      out.push([i, j - i]); i = j;
    }
    return out;
  }
  const inside = (list) => { const s = new Set(); for (const [o, n] of list) for (let k = 1; k < n; k++) s.add(o + k); return s; };
  const systemCuts = (known, words) => PARTS.flatMap((part) => cut(known.slice(part.offset, part.offset + part.size), inside(words.map(([o, n]) => [o - part.offset, n]))).map(([o, n]) => [part.offset + o, n]));
  /** The unit keeps the first of two settings at or below the second: each offers only what the other allows. */
  function pair([a, b]) {
    const limit = (p, ends) => { const inner = p.dynamic; p.relayout = true; p.dynamic = (d, ctx) => { const [min, max] = ends(d), list = inner?.(d, ctx).options ?? p.options; return { min, max, ...(list ? { options: list.filter(([v]) => v >= min && v <= max) } : {}) }; }; };
    limit(a, (d) => [a.min, readParam(d, b)]); limit(b, (d) => [readParam(d, a), b.max]);
  }
  const clampTo = (d, p) => { const v = p.get ? p.get(d) : d[p.offset]; if (v < p.min || v > p.max) writeParam(d, p, v < p.min ? p.min : p.max); };
  return { LISTS, COUNT, CHAIN, PLACES, PARTS, values, word, textOf, patchAt, systemAt, patchChange, systemChange, builder, nameParams, patchChoices, patchList, mapParams, mapSpare, validChain, chainOf, shownOf, moved, placesFor, chainParams, targets, assigns, cut, inside, systemCuts, pair, clampTo };
}
