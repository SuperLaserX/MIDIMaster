// A patchbay's data: modules with connectors on a grid of columns and rows, and the cables between them. No screen, no
// device. A device gives a kit that knows its modules; the area is a plain object the device can store as it likes.
//
//   area    { modules: [{ index, type, x, y, ... }], cables: [{ from, fromPin, fromOut, to, toPin, color }] }
//           a cable runs from an output (fromOut 1) or an input (fromOut 0) to an input
//   kit     { pins(type) -> { ins: [{ kind }], outs: [{ kind }] }, rows(type) -> height, maxIndex, colorOf(kind or null) -> cable colour,
//             keepsColor(color) -> true for a colour the user chose, columns, maxRow }
//   pin     { module, out: 0 | 1, pin }

export const pinKey = (p) => `${p.module}:${p.out ? 1 : 0}:${p.pin}`;
export const endsOf = (c) => [{ module: c.from, out: c.fromOut ? 1 : 0, pin: c.fromPin }, { module: c.to, out: 0, pin: c.toPin }];
export const moduleAt = (area, index) => area.modules.find((m) => m.index === index);
const samePin = (a, b) => a.module === b.module && !!a.out === !!b.out && a.pin === b.pin;
export const cablesAt = (area, pin) => area.cables.filter((c) => endsOf(c).some((e) => samePin(e, pin)));

/** Everything wired to this connector: { pins: Map(key -> pin), cables: Set, source: the output that feeds it, or null }. */
export function chainOf(area, start) {
  const pins = new Map([[pinKey(start), start]]), cables = new Set(), todo = [start];
  while (todo.length) for (const c of cablesAt(area, todo.pop())) {
    if (cables.has(c)) continue; cables.add(c);
    for (const e of endsOf(c)) if (!pins.has(pinKey(e))) { pins.set(pinKey(e), e); todo.push(e); }
  }
  return { pins, cables, source: [...pins.values()].find((p) => p.out) || null };
}

/** Why these two cannot be wired, or '' when they can. One chain has one output at most. */
export function whyNot(area, a, b) {
  if (samePin(a, b)) return 'Choose another connector.';
  const A = chainOf(area, a); if (A.pins.has(pinKey(b))) return 'These are connected already.';
  if (A.source && chainOf(area, b).source) return a.out && b.out ? 'Two outputs cannot be connected.' : 'This input has a source already. Remove its cable first.';
  return '';
}

/** Gives the cables of a chain the colour of its source, except colours the user chose. */
export function recolor(area, pin, kit) {
  const { cables, source } = chainOf(area, pin), kind = source ? kit.pins(moduleAt(area, source.module)?.type)?.outs[source.pin]?.kind ?? null : null;
  for (const c of cables) if (!kit.keepsColor?.(c.color)) c.color = kit.colorOf(kind);
}
/** Wires two connectors; throws the reason when that is not possible. */
export function connect(area, a, b, kit, color = null) {
  const no = whyNot(area, a, b); if (no) throw new Error(no);
  if (b.out || (!a.out && !chainOf(area, a).source && chainOf(area, b).source)) [a, b] = [b, a];
  const c = { from: a.module, fromPin: a.pin, fromOut: a.out ? 1 : 0, to: b.module, toPin: b.pin, color: color ?? kit.colorOf(null) };
  area.cables.push(c); if (color == null) recolor(area, a, kit); return c;
}
/** Takes cables away; what is left of their chains gets its colour again. */
export function disconnect(area, cables, kit) {
  const gone = new Set(cables); area.cables = area.cables.filter((c) => !gone.has(c));
  for (const c of gone) for (const e of endsOf(c)) if (moduleAt(area, e.module)) recolor(area, e, kit);
}

export const freeIndex = (area, kit, taken = new Set()) => { for (let i = 1; i <= kit.maxIndex; i++) if (!taken.has(i) && !moduleAt(area, i)) return i; return null; };
const overlaps = (a, b, kit) => a.x === b.x && a.y < b.y + kit.rows(b.type) && b.y < a.y + kit.rows(a.type);
/** The modules named in `fixed` stay where they are put; others in their way move down, and push on. */
export function makeRoom(area, fixed, kit) {
  const held = area.modules.filter((m) => fixed.has(m.index)), rest = area.modules.filter((m) => !fixed.has(m.index)).sort((a, b) => a.y - b.y), done = [...held];
  for (const m of rest) { for (let hit; (hit = done.find((o) => overlaps(m, o, kit)));) m.y = hit.y + kit.rows(hit.type); done.push(m); }
}
/** Modules that overlap in a loaded patch, or lie outside the grid, are put in order. */
export function tidy(area, kit) { for (const m of area.modules) { m.x = Math.max(0, Math.min(kit.columns - 1, m.x)); m.y = Math.max(0, m.y); } makeRoom(area, new Set(), kit); }
/** A place for a module of this height in column x from row y down (the first gap). */
export function gapAt(area, type, x, y, kit) { const m = { type, x, y: Math.max(0, y) }; for (let hit; (hit = area.modules.find((o) => overlaps(m, o, kit)));) m.y = hit.y + kit.rows(hit.type); return m.y; }

export function add(area, module, kit) { area.modules.push(module); makeRoom(area, new Set([module.index]), kit); return module; }
/** Moves modules together by whole columns and rows, as far as the grid lets the group go. */
export function move(area, indexes, dx, dy, kit) {
  const list = area.modules.filter((m) => indexes.has(m.index)); if (!list.length) return;
  dx = Math.max(-Math.min(...list.map((m) => m.x)), Math.min(kit.columns - 1 - Math.max(...list.map((m) => m.x)), dx)); dy = Math.max(-Math.min(...list.map((m) => m.y)), dy);
  for (const m of list) { m.x += dx; m.y += dy; }
  makeRoom(area, indexes, kit);
}
/** Removes modules. Where a chain ran through an input of one, its two sides are joined again. */
export function remove(area, indexes, kit) {
  const gone = new Set(indexes), join = [];
  for (const m of area.modules) if (gone.has(m.index)) kit.pins(m.type).ins.forEach((_, pin) => {
    const at = { module: m.index, out: 0, pin }, near = cablesAt(area, at).flatMap(endsOf).filter((e) => !gone.has(e.module)); if (near.length > 1) join.push(near);
  });
  const touched = area.cables.filter((c) => gone.has(c.from) || gone.has(c.to)).flatMap(endsOf).filter((e) => !gone.has(e.module));
  area.cables = area.cables.filter((c) => !gone.has(c.from) && !gone.has(c.to)); area.modules = area.modules.filter((m) => !gone.has(m.index));
  for (const near of join) { const head = near.find((e) => e.out) || near[0]; for (const e of near) if (e !== head && !whyNot(area, head, e)) connect(area, head, e, kit); }
  for (const e of touched) recolor(area, e, kit);
}
/** The chosen modules with the cables between them, for the clipboard. */
export function copy(area, indexes) {
  return structuredClone({ modules: area.modules.filter((m) => indexes.has(m.index)), cables: area.cables.filter((c) => indexes.has(c.from) && indexes.has(c.to)) });
}
/** Puts copied modules at column x, row y. Returns Map(old index -> new index), or null when there are too many modules. */
export function paste(area, clip, x, y, kit) {
  const map = new Map(), taken = new Set();
  for (const m of clip.modules) { const i = freeIndex(area, kit, taken); if (i == null) return null; taken.add(i); map.set(m.index, i); }
  const left = Math.min(...clip.modules.map((m) => m.x)), top = Math.min(...clip.modules.map((m) => m.y)), wide = Math.max(...clip.modules.map((m) => m.x)) - left; x = Math.max(0, Math.min(kit.columns - 1 - wide, x));
  for (const m of clip.modules) area.modules.push({ ...structuredClone(m), index: map.get(m.index), x: m.x - left + x, y: m.y - top + y });
  for (const c of clip.cables) area.cables.push({ ...c, from: map.get(c.from), to: map.get(c.to) });
  makeRoom(area, new Set(map.values()), kit); return map;
}

/** Undo and redo by whole states: before a change call mark(state); changes with the same key close together are one step. */
export class History {
  constructor(limit = 200, now = () => Date.now()) { Object.assign(this, { past: [], next: [], limit, now, key: null, at: 0 }); }
  mark(state, key = null) {
    const t = this.now(); if (key && key === this.key && t - this.at < 1000) { this.at = t; return; }
    this.past.push(structuredClone(state)); if (this.past.length > this.limit) this.past.shift(); this.next = []; this.key = key; this.at = t;
  }
  undo(state) { if (!this.past.length) return null; this.next.push(structuredClone(state)); this.key = null; return this.past.pop(); }
  redo(state) { if (!this.next.length) return null; this.past.push(structuredClone(state)); this.key = null; return this.next.pop(); }
  clear() { this.past = []; this.next = []; this.key = null; }
}
