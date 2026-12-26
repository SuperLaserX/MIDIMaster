// Parameters of the Boss units that share the GT-100's OS but not all of its settings (GT-1, MS-3, KATANA), built from tables that
// say themselves where a setting goes and when it shows. The result has the shape of gt100Params (boss-gt100-params.js).
//
// D, written by tools/boss/gt100/gen_*.py:
//   PATCH, SYSTEM, MIDI: [key, section, group, when, rows]; row = [offset, bytes, min, max, default, label, values, more]
//   when: null or [[offset, [values]], ...], all of them; more: { w: when, h: help, opposite: offset of a byte that always holds the other value of a switch, x: values the unit refuses }
//   SLOTS: [key, label, section, offset of On, offset of Type, table of KINDS]; KINDS: { table: [[name, [offset per slot], rows]] }
//   SPARE, SYSTEM_SPARE: [offset, count, min, max, default, bytes]: settings the unit stores but shows nowhere; kept as they are

import { readParam, writeParam } from '../../core/model/memmap.js';
import { gtBase, hidden, once, range, slug } from './boss-gt100-base.js';

/** spec: { model, live, size, system, users, presets, patchName(v), chainAt, chainShown, chainRule, nameSize, name, assigns: { at, sources }, pairs, systemPairs, sections, systemSections, own(B, tools), chainLast, mapUnused (the program map is stored up to this entry, but the unit always uses its fixed order), written(d, from, count) } */
export function gtxParams(D, spec) {
  const { model, size: SIZE } = spec, G = gtBase(D, spec), { word, values, PARTS, CHAIN, PLACES, chainOf } = G;
  const holds = (when, base) => (d) => when.every(([o, vals]) => vals.includes(d[base + o]));

  const strict = []; // settings with values that the unit refuses
  /** The rows of a block, with what they depend on. watch collects the offsets that change what shows. */
  function block(B, watch, [key, section, group, when, rows], base = 0, slotTest = null) {
    for (const r of rows) {
      const more = r[7] ?? {}, tests = [slotTest, when && holds(when, base), more.w && holds(more.w, base)].filter(Boolean);
      for (const [o] of [...(when ?? []), ...(more.w ?? [])]) watch.add(base + o);
      const list = (r[3] - r[2] > 5 || /Function|^Type$/.test(r[5])) && r[6] != null;
      const other = more.opposite == null ? null : base + more.opposite, at = base + r[0];
      const some = more.x ? { options: values(r).options.filter(([v]) => !more.x.includes(v)) } : {}; if (more.x) strict.push([B, at, r[4], more.x]);
      B.row(key, section, more.g ?? group, r, base, { ...(other == null ? {} : { set: (d, v) => { d[at] = v; d[other] = 1 - v; }, send: (_v, ctx, d) => B.send(ctx, d, Math.min(at, other), 2) }), ...(list && values(r).options ? { control: 'list' } : {}), ...(more.h ? { help: more.h } : {}), ...(tests.length ? { dynamic: hidden((d) => tests.every((t) => t(d))) } : {}), ...some });
    }
  }
  const relayouts = (B, watch) => { for (const p of B.PARAMS) if (watch.has(p.offset) && !/^chain_/.test(p.key)) p.relayout = true; };
  const spareInto = (d, list) => { for (const [o, n, , , def, size = 1] of list) for (let i = 0; i < n; i++) if (size > 1) word(o + 2 * i).set(d, def); else d[o + i] = def; };
  const spareFit = (d, list) => { for (const [o, n, min, max, , size = 1] of list) for (let i = 0; i < n; i++) if (size > 1) { const w = word(o + 2 * i), v = w.get(d); if (v < min || v > max) w.set(d, v < min ? min : max); } else d[o + i] = Math.max(min, Math.min(max, d[o + i])); };
  const spareKnown = (known, list) => { for (const [o, n, , , , size = 1] of list) known.fill(1, o, o + n * size); };

  // ---------------------------------------------------------------- the patch
  const B = G.builder(G.patchAt), { byKey } = B, watch = new Set();
  G.nameParams(B, spec.nameSize, spec.name ?? 'INIT PATCH'); G.chainParams(B);
  const ofAssign = (b) => /^assign/.test(b[1]); D.PATCH.forEach((b) => { if (!ofAssign(b)) block(B, watch, b); });
  const FX = D.SLOTS.map(([key, label, section, on, kindAt, table]) => {
    const at = D.SLOTS.filter((s) => s[5] === table).findIndex((s) => s[0] === key), kinds = D.KINDS[table];
    watch.add(kindAt);
    kinds.forEach(([title, bases, rows], k) => { if (bases[at] != null) block(B, watch, [`${key}_${slug(title)}`, section, title, null, rows], bases[at], (d) => d[kindAt] === k); });
    return { key, label, on, kindAt, kinds: kinds.map(([t, bases]) => (bases[at] == null ? null : t)) }; // null: not in this slot
  });
  const rowAt = new Map(); // offset -> row, for the values of a target
  const note = (rows, base) => { for (const r of rows) rowAt.set(base + r[0], r); };
  D.PATCH.forEach((b) => note(b[4], 0)); D.SLOTS.forEach(([key, , , , , table]) => { const at = D.SLOTS.filter((s) => s[5] === table).findIndex((s) => s[0] === key); D.KINDS[table].forEach(([, bases, rows]) => { if (bases[at] != null) note(rows, bases[at]); }); });
  let fitAssigns = () => {}, T = { TARGETS: [], CATEGORIES: [] };
  if (spec.assigns) {
    T = G.targets(rowAt);
    fitAssigns = G.assigns(B, T, { ...spec.assigns, own: (n, r) => { const o = D.ASSIGN_OWN[n]?.[r[5]]; return o === undefined ? r : o && [r[0], r[1], ...o, r[5], r[6]]; } });
  }
  D.PATCH.forEach((b) => { if (ofAssign(b)) block(B, watch, b); }); // what belongs to one target, after the rest of its assign
  const own = spec.own?.(B, { rowAt, values, word, watch }) ?? {}; // settings with rules of their own: { fit(d), preset(d) }
  relayouts(B, watch);
  const pairs = (spec.pairs ?? []).map((l) => l.map((k) => byKey.get(k))), fitPairs = (d, list) => { for (const [a, b] of list) if (readParam(d, a) > readParam(d, b)) writeParam(d, a, readParam(d, b)); };

  // ---------------------------------------------------------------- the patch as a whole
  const KNOWN = new Uint8Array(SIZE);
  for (const p of B.PARAMS) if (!p.get || p.size) KNOWN.fill(1, p.offset, p.offset + (p.size ?? 1));
  KNOWN.fill(1, CHAIN, CHAIN + PLACES); spareKnown(KNOWN, D.SPARE); const others = (blocks, from = 0) => blocks.flatMap((b) => b[4].flatMap((r) => (r[7]?.opposite == null ? [] : [[from + r[0], from + r[7].opposite]])));
  /** The second byte of a switch action: one of the two values, never the same as the first. */
  const fitOthers = (d, list) => { for (const [a, o] of list) d[o] = 1 - d[a]; }, othersP = others(D.PATCH), othersS = others(D.SYSTEM);
  for (const [, o] of othersP) KNOWN[o] = 1;
  const blank = once(() => {
    const d = new Uint8Array(SIZE); spareInto(d, D.SPARE); d.set(D.CHAIN_ORDER, CHAIN);
    const later = []; for (const p of B.PARAMS) if (/^as\d_target$/.test(p.key)) later.unshift(p); else if (/^as\d_target_/.test(p.key)) later.push(p); else if (p.default !== undefined && !/^chain_|^as\d_group$/.test(p.key)) writeParam(d, p, p.default);
    for (const p of later) word(p.offset).set(d, p.default);
    own.preset?.(d);
    return d;
  });
  /** Any bytes as a patch the unit takes: every value inside its range, the chain whole. */
  function fit(src) {
    const d = Uint8Array.from({ length: SIZE }, (_, i) => (KNOWN[i] ? src[i] ?? 0 : 0)); d.set(chainOf(d), CHAIN);
    for (const p of B.PARAMS) if (p.min !== undefined && !/^chain_|^as\d_(group|target)/.test(p.key)) G.clampTo(d, p);
    for (const [b, at, def, no] of strict) if (b === B && no.includes(d[at])) d[at] = def;
    spareFit(d, D.SPARE); fitOthers(d, othersP); fitAssigns(d); fitPairs(d, pairs); own.fit?.(d);
    return d;
  }
  const words = [...B.PARAMS.filter((p) => p.size === 2).map((p) => [p.offset, 2]), ...D.SPARE.filter((s) => s[5] === 2).flatMap(([o, n]) => range(n).map((i) => [o + 2 * i, 2]))];
  const CUTS = G.cut(KNOWN, G.inside([[CHAIN, PLACES], ...words])); if (spec.chainLast) CUTS.push([CHAIN, PLACES]); // the unit writes the chain itself when a setting of its order arrives

  // ---------------------------------------------------------------- system settings, MIDI, program map
  const S = G.builder(G.systemAt), [, midi] = PARTS, watchS = new Set();
  for (const b of D.SYSTEM) block(S, watchS, b);
  for (const b of D.MIDI) block(S, watchS, b, midi.offset);
  for (const p of S.PARAMS) if (spec.patchNumbers?.test(p.key)) Object.assign(p, G.patchList, { control: 'list', max: G.COUNT - 1 });
  for (const p of S.PARAMS) if (p.group === 'Program changes') p.control = 'list'; // the program number that selects something
  if (!spec.mapUnused) G.mapParams(S, midi); relayouts(S, watchS);
  const SYSTEM_SIZE = PARTS.reduce((n, p) => n + p.size, 0), SYSTEM_KNOWN = new Uint8Array(SYSTEM_SIZE), spareS = [...D.SYSTEM_SPARE, ...D.MIDI_SPARE.map(([o, ...r]) => [o + midi.offset, ...r]), ...(spec.mapUnused ? G.mapSpare(midi, spec.mapUnused) : [])];
  for (const p of S.PARAMS) SYSTEM_KNOWN.fill(1, p.offset, p.offset + (p.size ?? 1));
  spareKnown(SYSTEM_KNOWN, spareS); for (const [, o] of othersS) SYSTEM_KNOWN[o] = 1;
  const SYSTEM_CUTS = G.systemCuts(SYSTEM_KNOWN, [...S.PARAMS.filter((p) => p.size === 2).map((p) => [p.offset, 2]), ...spareS.filter((s) => s[5] === 2).flatMap(([o, n]) => range(n).map((i) => [o + 2 * i, 2]))]);
  const systemPairs = (spec.systemPairs ?? []).map((l) => l.map((k) => S.byKey.get(k))); systemPairs.forEach(G.pair);
  /** Any bytes as system settings the unit takes. */
  function fitSystem(src) {
    const d = Uint8Array.from({ length: SYSTEM_SIZE }, (_, i) => (SYSTEM_KNOWN[i] ? src[i] ?? 0 : 0));
    for (const p of S.PARAMS) G.clampTo(d, p);
    spareFit(d, spareS); fitOthers(d, othersS); fitPairs(d, systemPairs); spec.fixSystem?.(d);
    return d;
  }
  const initSystem = once(() => { const d = new Uint8Array(SYSTEM_SIZE); spareInto(d, spareS); for (const p of S.PARAMS) writeParam(d, p, p.default); return d; });

  const section = ([key, label]) => ({ key, label });
  return {
    MODEL: model, SIZE, PARAMS: B.PARAMS, byKey, KNOWN, CUTS, blank, fit, change: G.patchChange, values, textOf: G.textOf, LISTS: G.LISTS, FX, SECTIONS: spec.sections.map(section),
    CHAIN, PLACES, chainOf, chainShown: (d) => G.shownOf(chainOf(d)), validChain: G.validChain, moved: G.moved, written: spec.written, placesFor: G.placesFor, TARGETS: T.TARGETS, CATEGORIES: T.CATEGORIES, patchChoices: G.patchChoices,
    SYSTEM_SIZE, SYSTEM_PARTS: PARTS, SYSTEM_PARAMS: S.PARAMS, SYSTEM_KNOWN, SYSTEM_CUTS, initSystem, fitSystem, systemAt: G.systemAt, systemChange: G.systemChange,
    SYSTEM_SECTIONS: [...spec.systemSections, ...(spec.mapUnused ? [] : range(4).map((i) => [`map${i}`, `Program map ${i}`]))].map(section),
    read: (d, key) => readParam(d, byKey.get(key)),
  };
}
