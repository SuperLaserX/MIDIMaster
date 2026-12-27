// Nord Modular G2: keeps a slot of the unit equal to the patch on the page. The page changes the patch any way it likes; the
// difference to what the unit holds becomes the unit's own short commands, or a whole upload where that is quicker.
import * as F from './clavia-g2-format.js';
import * as X from './clavia-g2-protocol.js';
import { MODULES } from './clavia-g2-modules.js';

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const key = (t) => `${t.area}:${t.module}:${t.param}`, wire = (c) => [c.from, c.fromPin, c.fromOut, c.to, c.toPin].join(), pinByte = (pin, out) => pin | (out ? 0x40 : 0);
const cable = (cmd, area, c) => [cmd, (cmd === 0x51 ? 0 : 0x10) | (cmd === 0x51 ? area : area << 3 | c.color), c.from, pinByte(c.fromPin, c.fromOut), c.to, c.toPin];
const word = (n) => [n >> 8, n & 255];
const MOST = 400; // more commands than this: a whole upload is quicker
const modesOf = (m) => m.values.slice(m.vars[0].length);
const morphList = (p) => new Map(p.morphs.flatMap((l, v) => (l || []).map((m) => [`${v}:${key(m)}:${m.morph}`, { ...m, v }])).filter(([, m]) => m.range));
const morph = (m, range) => [0x43, m.area, m.module, m.param, m.morph, Math.abs(range), range < 0 ? 1 : 0, m.v];
/** All values of some modules in one command. */
function values(area, vars, list) {
  const b = new F.Bits().put(2, area).put(8, list.length).put(8, vars); for (const [index, all] of list) { b.put(8, index).put(7, all[0].length); all.forEach((v, i) => { b.put(8, i); for (const x of v) b.put(7, x); }); }
  b.align(); return [0x4d, b.d.length >> 8, b.d.length & 255, ...b.d];
}
/** The commands that turn patch `a` (in the unit) into `b`: [{ c: bytes } or { value: target, to, v }], or null when only an upload can. */
export function plan(a, b) {
  F.settle(a); F.settle(b); const out = [], add = (...c) => out.push({ c: c.flat() }); if (a.vars !== b.vars) return null;
  const sec = (p) => new Map(F.sectionsOf(p).map(([, k, raw]) => [k, raw])), A = sec(a), B = sec(b), differs = (k) => A.get(k).join() !== B.get(k).join();
  if (!same({ ...a.head, variation: 0 }, { ...b.head, variation: 0 })) { const v = b.head.variation; b.head.variation = a.head.variation; add(sec(b).get('33:0')); b.head.variation = v; }
  if (a.head.variation !== b.head.variation) add(0x6a, b.head.variation);
  if (a.name !== b.name) add(0x27, X.name16(b.name));
  if (differs('111:0')) add(B.get('111:0'));
  const mods = [F.FX, F.VOICE].map((x) => ({ a: new Map(a.areas[x].modules.map((m) => [m.index, m])), b: new Map(b.areas[x].modules.map((m) => [m.index, m])) }));
  const stays = (x, i) => { const p = mods[x].a.get(i), q = mods[x].b.get(i); return !!p && !!q && p.type === q.type; }, kept = (t) => t.area === F.SET || stays(t.area, t.module);
  // what points at something first goes, then the modules
  const wires = [F.FX, F.VOICE].map((x) => ({ a: new Map(a.areas[x].cables.map((c) => [wire(c), c])), b: new Map(b.areas[x].cables.map((c) => [wire(c), c])) })), lost = (x, c) => !stays(x, c.from) || !stays(x, c.to);
  for (const x of [0, 1]) for (const [k, c] of wires[x].a) if (!wires[x].b.has(k) || lost(x, c)) add(cable(0x51, x, c));
  a.knobs.forEach((t, k) => { const n = b.knobs[k]; if (t && (!n || !kept(t) || key(n) !== key(t))) add(0x26, word(k)); });
  const cc = (p) => new Map(p.controls.map((c) => [c.cc, c])), ca = cc(a), cb = cc(b); for (const [n, c] of ca) if (!F.FIXED.includes(n) && (!cb.has(n) || !kept(c) || key(cb.get(n)) !== key(c))) add(0x23, n);
  const ma = morphList(a), mb = morphList(b); for (const [k, m] of ma) if (!mb.has(k) || !kept(m)) add(morph(m, 0)); // the unit keeps the entry of a module that goes
  for (const x of [0, 1]) for (const [i] of mods[x].a) if (!stays(x, i)) add(0x32, x, i);
  const calls = [];
  for (const x of [0, 1]) {
    const many = []; let count = 0;
    for (const [i, m] of mods[x].b) {
      const old = stays(x, i) ? mods[x].a.get(i) : null, modes = modesOf(m);
      if (!old) add(0x30, m.type, x, i, m.x, m.y, m.color, m.uprate, m.leds, modes, X.name16(m.name));
      else {
        if (m.leds !== old.leds) return null;
        if (m.x !== old.x || m.y !== old.y) add(0x34, x, i, m.x, m.y); if (m.name !== old.name) add(0x33, x, i, X.name16(m.name)); if (m.color !== old.color) add(0x31, x, i, m.color); if (m.uprate !== old.uprate) add(0x2a, x, i, m.uprate);
        const was = modesOf(old); modes.forEach((v, n) => { if (v !== was[n]) add(0x2b, x, i, n, v); });
      }
      const from = old?.vars || b.settings[0].map(() => MODULES[m.type].params.map((p) => p[2])), diff = []; m.vars.slice(0, b.vars).forEach((v, n) => v.forEach((to, param) => { if (to !== from[n][param]) diff.push({ value: { area: x, module: i, param }, to, v: n }); }));
      if (diff.length > 12) { many.push([i, m.vars.slice(0, b.vars)]); count += diff.length; } else calls.push(...diff);
      if (!same(m.labels, old ? old.labels : [])) { const d = F.labelData(m.labels); if (m.labels.length || old?.labels.length) add(0x42, x, i, d.length, d); }
    }
    if (many.length) add(values(x, b.vars, many));
  }
  if (!same(a.labels, b.labels)) { const d = F.labelData(b.labels); add(0x42, F.SET, 1, d.length, d); }
  b.settings.forEach((g, i) => { const diff = []; g.slice(0, b.vars).forEach((v, n) => v.forEach((to, param) => { if (to !== a.settings[i][n][param]) diff.push({ value: { area: F.SET, module: i + 1, param }, to, v: n }); })); if (diff.length > 12) add(values(F.SET, b.vars, [[i + 1, g.slice(0, b.vars)]])); else calls.push(...diff); });
  out.push(...calls);
  for (const x of [0, 1]) for (const [k, c] of wires[x].b) { const old = wires[x].a.get(k); if (!old || lost(x, c)) add(cable(0x50, x, c)); else if (old.color !== c.color) add(cable(0x54, x, c)); }
  b.knobs.forEach((t, k) => { const old = a.knobs[k]; if (t && (!old || !kept(old) || key(old) !== key(t))) add(0x25, t.module, t.param, t.area << 6 | (t.led ? 1 : 0) << 4, word(k)); });
  for (const [n, c] of cb) { if (F.FIXED.includes(n)) continue; const old = ca.get(n); if (!old || !kept(old) || key(old) !== key(c)) add(0x22, c.area, c.module, c.param, n); }
  for (const [k, m] of mb) { const old = ma.get(k); if (!old || !kept(old) || old.range !== m.range) add(morph(m, m.range)); }
  return out.length > MOST ? null : out;
}
/** The messages for a plan; commands that need an answer go together, as long as the message stays short. */
export function messages(steps, slot, version) {
  const out = []; let now = null; for (const s of steps) {
    if (s.value) { now = null; out.push(X.edit.value(slot, version, s.value, s.to, s.v)); continue; }
    if (!now || now.length + s.c.length > 900) { now = X.edit.slot(slot, version, s.c); out.push(now); } else now.push(...s.c);
  } return out;
}
