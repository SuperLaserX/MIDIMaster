// Nord Modular: keeps a slot of the unit equal to the patch on the page. The page changes the patch any way it likes; the
// difference to what the unit holds becomes the unit's own short edits, one at a time, each waiting for its answer, or a
// whole upload where the short edits cannot say it. docs/devices/clavia-nordmodular.md, "What the design has to respect".
import * as D from './clavia-nordmodular-data.js';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const cableKey = (c) => [c.from, c.fromPin, c.fromOut, c.to, c.toPin, c.color].join();
const target = (t) => `${t.area}:${t.module}:${t.param}`;
export const clone = (p) => structuredClone(p);
const MOST_STEPS = 40, MOST_VALUES = 150; // more than this and a whole upload is quicker

/** The edits that turn patch `a` (in the unit) into `b`: [{ bytes, quiet?, done(a) }], or null when only an upload can. */
export function plan(a, b, slot, id) {
  const steps = [], values = [], add = (bytes, done) => steps.push({ bytes, done }), E = D.edit;
  if (!same(a.head, b.head)) add(E.header(slot, b), (u) => { u.head = { ...b.head }; });
  if (a.name !== b.name) add(E.name(slot, id, b.name), (u) => { u.name = b.name; });
  const mods = [0, 1].map((x) => ({ a: new Map(a.areas[x].modules.map((m) => [m.index, m])), b: new Map(b.areas[x].modules.map((m) => [m.index, m])) }));
  const stays = (x, i) => { const p = mods[x].a.get(i), q = mods[x].b.get(i); return !!p && !!q && p.type === q.type; };
  const kept = (t) => t.area === 2 || stays(t.area, t.module);
  // what points at something first goes, then the modules
  const wires = [0, 1].map((x) => ({ a: new Map(a.areas[x].cables.map((c) => [cableKey(c), c])), b: new Map(b.areas[x].cables.map((c) => [cableKey(c), c])) }));
  const lost = (x, c) => !stays(x, c.from) || !stays(x, c.to);
  for (const x of [0, 1]) for (const [k, c] of wires[x].a) if (!wires[x].b.has(k) || lost(x, c)) add(E.cableOff(slot, id, x, c), (u) => { u.areas[x].cables = u.areas[x].cables.filter((o) => cableKey(o) !== k); });
  const knobGone = (k) => a.knobs[k] && (!b.knobs[k] || !kept(a.knobs[k]) || target(a.knobs[k]) !== target(b.knobs[k]));
  a.knobs.forEach((t, k) => { if (knobGone(k)) add(E.knobOff(slot, id, k), (u) => { u.knobs[k] = null; }); });
  const ccB = new Map(b.controls.map((c) => [c.cc, c])), ccKeep = new Set();
  for (const c of a.controls) { const o = ccB.get(c.cc); if (o && kept(c) && target(o) === target(c)) ccKeep.add(c.cc); else add(E.controlOff(slot, id, c.cc), (u) => { u.controls = u.controls.filter((y) => y.cc !== c.cc); }); }
  const morphB = new Map(b.morphMap.map((m) => [target(m), m])), morphA = new Map(a.morphMap.map((m) => [target(m), m]));
  for (const m of a.morphMap) if (!kept(m) || morphB.get(target(m))?.group !== m.group) return null; // no short edit takes a morph away
  for (const x of [0, 1]) {
    const A = mods[x].a, B = mods[x].b;
    for (const i of A.keys()) if (!stays(x, i)) add(E.remove(slot, id, x, i), (u) => { u.areas[x].modules = u.areas[x].modules.filter((m) => m.index !== i); });
    for (const [i, m] of B) {
      const o = A.get(i);
      if (!stays(x, i)) { add(E.insert(slot, b, x, m), (u) => { u.areas[x].modules.push(clone(m)); }); continue; }
      const mine = (u) => u.areas[x].modules.find((y) => y.index === i);
      if (o.x !== m.x || o.y !== m.y) add(E.move(slot, id, x, m), (u) => { Object.assign(mine(u), { x: m.x, y: m.y }); });
      if (o.name !== m.name) add(E.title(slot, id, x, m), (u) => { mine(u).name = m.name; });
      m.values.forEach((v, n) => { if (v !== o.values[n]) values.push({ quiet: true, bytes: E.param(slot, id, x, i, n, v), done: (u) => { mine(u).values[n] = v; } }); });
    }
  }
  for (const x of [0, 1]) for (const [k, c] of wires[x].b) if (!wires[x].a.has(k) || lost(x, c)) add(E.cable(slot, id, x, c), (u) => { u.areas[x].cables.push({ ...c }); });
  b.knobs.forEach((t, k) => { if (t && (!a.knobs[k] || knobGone(k))) add(E.knob(slot, id, t, k), (u) => { u.knobs[k] = { ...t }; }); });
  for (const c of b.controls) if (!ccKeep.has(c.cc)) add(E.control(slot, id, c, c.cc), (u) => { u.controls.push({ ...c }); });
  for (const [k, m] of morphB) if (!morphA.has(k)) add(E.assign(slot, id, m.area, m.module, m.param, m.group), (u) => { u.morphMap.push({ ...m, range: 0 }); });
  for (const [k, m] of morphB) if ((morphA.get(k)?.range ?? 0) !== m.range) values.push({ quiet: true, bytes: E.range(slot, id, m.area, m.module, m.param, m.range), done: (u) => { u.morphMap.find((o) => target(o) === k).range = m.range; } });
  b.morphKeys.forEach((v, g) => { if (v !== a.morphKeys[g]) add(E.morphKey(slot, id, g, v), (u) => { u.morphKeys[g] = v; }); });
  b.morphs.forEach((v, g) => { if (v !== a.morphs[g]) values.push({ quiet: true, bytes: E.param(slot, id, 2, 1, g, v), done: (u) => { u.morphs[g] = v; } }); });
  if (steps.length > MOST_STEPS || values.length > MOST_VALUES) return null;
  return [...steps, ...values];
}

/**
 * One slot. io: { ask(bytes, match, ms) -> the answer that matches; send(bytes) -> resolves once it is on its way }.
 * on: { change(why), busy(text or ''), error(err), even() (the unit has all of the patch) }.
 */
export class Slot {
  constructor(slot, io, on = {}) { Object.assign(this, { slot, io, on, id: 0, unit: null, want: D.emptyPatch(), known: false, fresh: false, left: 0, live: true, given: null, tail: Promise.resolve() }); }
  /** One job after another: nothing is sent while an answer is awaited. */
  job(fn) { const p = this.tail.then(fn); this.tail = p.catch(() => {}); return p; }
  async answer(bytes, ok = D.isAck, ms = 3000) {
    const r = await this.io.ask(bytes, (m) => (ok(m) && D.slotOf(m) === this.slot) || D.isError(m), ms);
    if (D.isError(r)) throw new Error(`The unit refused this (error ${r[6] ?? '?'}).`);
    return r;
  }
  async readNow() {
    const a = await this.answer(D.askPatch(this.slot)), id = a[6], p = D.emptyPatch('');
    for (const part of D.PARTS) {
      let data = [], m = await this.answer(D.askPart(this.slot, id, part), D.isPacket, 5000); data.push(...D.packetData(m));
      while (!(D.commandOf(m) & 2)) { m = await this.io.ask(null, (x) => D.isPacket(x) && D.slotOf(x) === this.slot, 3000); data.push(...D.packetData(m)); }
      D.readSections(data, p);
    }
    this.left = D.sweep(p); return { id, p };
  }
  /** Reads the slot; the page's patch becomes the unit's. */
  read() {
    return this.job(async () => {
      this.on.busy?.('Reading the patch');
      try { const { id, p } = await this.readNow(); const old = this.want; if (old.name === p.name) p.text = old.text; Object.assign(this, { id, unit: p, want: clone(p), known: true }); this.on.change?.('read'); return this.want; } finally { this.on.busy?.(''); }
    });
  }
  async uploadNow() {
    const p = clone(this.want); this.on.busy?.('Sending the patch'); this.unit = null;
    try {
      let first = true; for (const m of D.upload(this.slot, p)) { const r = await this.answer(m, D.isAck, 6000); if (first) { this.id = r[4]; first = false; } }
      this.unit = p; this.left = 0; this.known = true;
      // knob lights stay as they were after an upload: say the knobs again
      for (const [k, t] of p.knobs.entries()) if (t) await this.answer(D.edit.knob(this.slot, this.id, t, k));
    } finally { this.on.busy?.(''); }
  }
  /** The patch changed: send what the unit does not have yet. Many calls while it runs make one more look at the end. */
  sync() {
    if (!this.live || this.waiting) return this.tail;
    this.waiting = true;
    return this.job(async () => {
      this.waiting = false;
      try {
        for (;;) {
          if (!this.unit || this.fresh) { this.fresh = false; await this.uploadNow(); continue; }
          const steps = plan(this.unit, this.want, this.slot, this.id), adds = steps?.some((s) => !s.quiet);
          if (!steps || (this.left && adds)) { await this.uploadNow(); continue; }
          if (!steps.length) { this.on.even?.(); return; }
          const s = steps[0]; if (s.quiet) await this.io.send(s.bytes); else await this.answer(s.bytes);
          if (this.unit) s.done(this.unit); // null: messages went past this object meanwhile
        }
      } catch (err) { this.unit = null; this.live = false; this.on.error?.(err); }
    });
  }
  /** A whole patch into the slot. */
  load(p) { this.want = p; this.fresh = true; this.live = true; return this.sync(); }
  /** The unit moved a value itself (a knob on its panel). True when it is ours. */
  heard({ id, param: t }) {
    if (!this.unit || id !== this.id) return false;
    for (const p of [this.unit, this.want]) { if (t.area === 2) p.morphs[t.param] = t.value; else { const m = p.areas[t.area]?.modules.find((x) => x.index === t.module); if (m && t.param < m.values.length) m.values[t.param] = t.value; } }
    this.on.change?.('heard'); return true;
  }
}
