// The MP7, MP7SE, MP11 and MP11SE editors against the units' own programs (MP7 and MP11 1.16, SE 1.06), run in an emulator
// (tools/kawai/mp7_machine.mjs). Skipped without the unpacked updates (re/kawai/mpx/pkg). Messages go in at the unit's MIDI IN; what is
// expected is what the unit then holds as its live setup, or answers. The checks are here; the files tests/kawai-mp7*-emu.test.js,
// kawai-mp11*-emu.test.js each run some, so that none takes long.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../../js/core/model/memmap.js';
import * as D from '../../js/devices/defs/kawai-mp7-data.js';
import * as P from '../../js/devices/defs/kawai-mp7-params.js';
import * as M from '../../js/devices/defs/kawai-mp7-protocol.js';
import * as S from '../../js/devices/defs/kawai-mp7-system.js';

const tool = await import('../../tools/kawai/mp7_machine.mjs').catch(() => null), LIVE = { mp7: 0xfa349c, mp11: 0xfe0e64, mp7se: 0x18ee108, mp11se: 0x17b9ad0 };
const ctx = () => ({ channel: 0, data: {} }), { upTo } = M, dice = (s) => (n) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; };
const look = (p, d) => ({ ...p, ...p.dynamic?.(d) }), hex = (v) => v.toString(16);
export function unit(kind) {
  const b = tool.Machine.ready(kind), at = LIVE[kind], { size } = P.KINDS[kind]; b.run(5e7); b.scif[0].gap = 400;
  /** Sends and runs until all is taken in, and some more. */
  const send = (msgs, more = 1.5e6) => { for (const m of typeof msgs[0] === 'number' ? [msgs] : msgs) { b.send(Array.from(m)); b.run(4e5); } b.run(more); };
  return { b, send, live: () => Uint8Array.from(b.ram.slice(at, at + size)), kind };
}
/** The MP7 cannot be told over MIDI what a zone plays, and takes the knobs of a zone only when it plays inside: as set on its panel. */
const inside = (u) => { if (u.kind === 'mp7') u.b.ram.fill(1, LIVE.mp7 + 0x11, LIVE.mp7 + 0x15); };
/** Bytes that are the unit's own business: the letters of the name, what its panel shows, copies of a knob's value, and the switch of the MIDI OUT half of a zone. */
export function other(kind) {
  const K = P.KINDS[kind], skip = new Set(upTo(0x1b)); if (K.seven) for (const i of upTo(8)) skip.delete(0x11 + i); for (const p of upTo(K.parts.length)) for (const i of upTo(8)) skip.add(P.INT(kind, p) + 0x8a + i); return skip;
}
const known = (kind, def, d) => { const o = def.objects[0], s = new Set(o.params.filter((p) => !p.fileOnly && !p.dynamic?.(d).hidden).flatMap(def._test.bytesOf)); return s; };
/** The settings that differ, as "key place got / wanted". */
export function differ(kind, def, got, want) {
  const skip = other(kind), ours = known(kind, def, want), held = (i) => !M.forByte(kind, want, i, 0, () => 'piano').length && ours.has(i) && kind === 'mp11',
    // a knob that has nothing to do for this sound keeps what the unit gave it; bit 6 of SW1 and SW2 is the unit's own mark
    knob = (i) => upTo(P.KINDS[kind].parts.length).some((p) => i >= P.INT(kind, p) + 0x82 && i < P.INT(kind, p) + 0x8a && !P.knobFits(kind, p === P.bigSection(kind), P.toneOf(kind, want, p), want[i])), mark = (i) => (i === 0x3a || i === 0x3b) && (got[i] & 63) === want[i], name = (i) => def.objects[0].params.find((p) => def._test.bytesOf(p).includes(i))?.key ?? '';
  return upTo(want.length).filter((i) => got[i] !== want[i] && !skip.has(i) && ours.has(i) && !held(i) && !knob(i) && !mark(i)).filter((i) => !(P.KINDS[kind].seven && upTo(4).some((z) => i === P.EXT(kind, z) || i === P.INT(kind, z)))).map((i) => `${name(i)} ${hex(i)}: ${got[i]} / ${want[i]}`);
}
export function any(kind, def, r) {
  const o = def.objects[0], d = o.init(); for (const p0 of o.params) { if (p0.fileOnly) continue; const p = look(p0, d); if (p.hidden) continue; writeParam(d, p, p.options ? p.options[r(p.options.length)][0] : p.min + r(p.max - p.min + 1)); } return d;
}
const CHECKS = {}, defOf = async (kind) => (await import(`../../js/devices/defs/kawai-${kind}.js`)).default;
/** Runs some of the checks for one unit: setups, params1 to params4, system, reads, recall. */
export const check = async (kind, ...names) => { const skip = (!tool || !tool.have(kind)) && 'no firmware', def = await defOf(kind); for (const n of names) CHECKS[n](kind, def, skip); };

CHECKS.setups = (kind, def, skip) => test(`${kind}: whole setups go in setting by setting`, { skip, timeout: 280000 }, () => {
  const u = unit(kind), o = def.objects[0], r = dice(5); inside(u); for (const i of upTo(4)) { const d = i ? any(kind, def, r) : o.init(); u.send(o.sendAll.build(d, ctx()), 5e6); assert.deepEqual(differ(kind, def, u.live(), d), [], `setup ${i}`); if (P.KINDS[kind].seven) assert.deepEqual([...u.live().slice(0x15, 0x19)], [...d.slice(0x15, 0x19)], 'zones'); }
});
/** What makes a hidden setting show: a switch or list of its section, a sound of another sort, or both: [[setting, value], ...]. So no part of the list needs what another part left on. */
function opener(kind, o, p0, d) {
  const part = /^[pz]\d\./.exec(p0.key)?.[0] ?? '', z = part[0] === 'p' ? Number(part[1]) - 1 : -1, near = (q) => q !== p0 && !q.fileOnly && !/\.(tone|fx2?\.p\d+)$/.test(q.key) && (part ? q.key.startsWith(part) : !/^[pz]\d\./.test(q.key));
  const shows = (e) => !look(p0, e).hidden, sounds = [null], tone = z >= 0 && o.params.find((q) => q.key === `p${z + 1}.tone`);
  if (tone) for (const f of ['piano', 'epiano', 'organ', 'other']) { const t = P.tonesOf(kind, z).find((i) => { const e = Uint8Array.from(d); writeParam(e, tone, D.numberOf(kind, i)); return P.toneLabel(kind, i).includes('T.Wheel') === (f === 'organ') && P.familyOf(kind, e, z) === f; }); if (t !== undefined) sounds.push(D.numberOf(kind, t)); }
  for (const t of sounds) {
    const e = Uint8Array.from(d), first = t === null ? [] : [[tone, t]]; if (t !== null) writeParam(e, tone, t); if (shows(e)) return first;
    for (const q0 of o.params.filter(near)) { const q = look(q0, e); if (q.hidden) continue; for (const v of q.options ? q.options.map((x) => x[0]) : [q.max, q.min]) { const g = Uint8Array.from(e); writeParam(g, q, v); if (shows(g)) return [...first, [q0, v]]; } }
  }
  return null;
}
/** Every setting alone, at its lowest and highest value (lists: also one between), changes just its bytes. */
const params = (part, of) => (kind, def, skip) => test(`${kind}: each setting by itself, ${part + 1} of ${of}`, { skip, timeout: 280000 }, () => {
  const u = unit(kind), o = def.objects[0], c = ctx(), K = P.KINDS[kind], bad = [], start = o.init(), d = start; let n = 0; if (K.seven) for (const z of upTo(4)) { d[0x11 + z] = 0; d[0x15 + z] = 1; P.follow(kind, d, z); } inside(u); u.send(o.sendAll.build(d, c), 5e6);
  const list = o.params.filter((p) => !p.fileOnly && !/\.fx2?\.p\d/.test(p.key)).filter((_p, i, l) => Math.floor((i * of) / l.length) === part);
  for (const p0 of list) for (const pick of [0, 2, 1]) {
    let p = look(p0, d); if (p.hidden) { // shown only with another sort of sound, or with a switch of its section on: do that first
      const how = opener(kind, o, p0, d); if (!how) { bad.push(`${p0.key}: never seen`); break; }
      for (const [q, v] of how) { writeParam(d, look(q, d), v); u.send(o.sendParam(q, v, d, c), 3e6); } p = look(p0, d);
    }
    const v = p.options ? p.options[[0, p.options.length - 1, p.options.length >> 1][pick]][0] : [p.min, p.max, (p.min + p.max) >> 1][pick]; writeParam(d, p, v); n++; const m = o.sendParam(p, v, d, c); u.send(m, 6e5); const x = differ(kind, def, u.live(), d); if (x.length) { bad.push(`${p.key} = ${v}: ${x.slice(0, 3).join(', ')}`); d.set(u.live()); }
  }
  assert.deepEqual(bad, []); assert.ok(n > 100);
});
for (const i of upTo(4)) CHECKS[`params${i + 1}`] = params(i, 4);

/** Every type of effect, chosen as on the page, with its settings at the lowest and at the highest value. */
const effects = (part) => (kind, def, skip) => test(`${kind}: every type of effect with its settings, ${part + 1} of 4`, { skip, timeout: 280000 }, () => {
  const u = unit(kind), o = def.objects[0], c = ctx(), K = P.KINDS[kind], bad = [], seen = new Set(), by = (k) => o.params.find((p) => p.key === k), d = o.init(); if (K.seven) for (const z of upTo(4)) { d[0x11 + z] = 1; d[0x15 + z] = 1; P.follow(kind, d, z); } inside(u); u.send(o.sendAll.build(d, c), 5e6);
  const shown = (p) => { const x = look(p, d); return x.hidden ? null : x; }, set = (p, v) => { writeParam(d, look(p, d), v); u.send(o.sendParam(p, v, d, c), 0); };
  const units = [['p1.fx'], ['p2.fx'], ['p3.fx'], [K.seven ? 'p1.fx2' : 'p2.fx2']][part]; for (const f of units) for (const [cat] of shown(by(`${f}.cat`)).options) {
    set(by(`${f}.cat`), cat); const type = shown(by(`${f}.type`)); for (const [t] of type ? type.options : [[0]]) {
      if (type) set(by(`${f}.type`), t); for (const end of ['min', 'max']) { for (const i of upTo(10)) { const p = by(`${f}.p${i + 1}`), x = p && shown(p); if (!x) continue; seen.add(p.key); set(p, x.options ? (end === 'min' ? x.options[0] : x.options.at(-1))[0] : x[end]); } u.b.run(6e5); const y = differ(kind, def, u.live(), d); if (y.length) { bad.push(`${f} ${D.EFFECTS[cat].name} ${D.EFFECTS[cat].types[t]?.name} ${end}: ${y.slice(0, 3).join(', ')}`); d.set(u.live()); } }
    }
  }
  assert.deepEqual(bad, []); assert.deepEqual(o.params.filter((p) => units.some((f) => p.key.startsWith(`${f}.p`)) && !seen.has(p.key)).map((p) => p.key), [], 'settings no effect has');
});
for (const i of upTo(4)) CHECKS[`effects${i + 1}`] = effects(i);

/** What the editor's page has of the app, with the emulated unit at the other end. */
function app(u, def) {
  const hear = new Set(), out = u.b.scif[0].out, c = ctx(), take = () => { let i; while ((i = out.indexOf(0xf7)) >= 0) { const m = out.splice(0, i + 1), s = m.lastIndexOf(0xf0); if (s >= 0) for (const f of hear) f(Uint8Array.from(m.slice(s))); } };
  const g = { ctx: c, transport: { on: (_k, f) => { hear.add(f); return () => hear.delete(f); } }, client: { send: async (m) => { u.b.send(Array.from(m)); } } }; let live = true; u.b.scif[0].gap = 2560;
  (async () => { while (live) { u.b.run(3e5); take(); await new Promise((r) => setImmediate(r)); } })(); return { api: { g, ctx: c, slow: 3, wait: async (ms) => { const end = u.b.cycles + ms * 144e3; while (u.b.cycles < end) await new Promise((r) => setImmediate(r)); }, send: async (m) => g.client.send(m) }, stop: () => { live = false; } };
}
CHECKS.reads = (kind, def, skip) => test(`${kind}: reads back what plays, and changes nothing`, { skip, timeout: 280000 }, async () => {
  const u = unit(kind), o = def.objects[0], r = dice(9); for (const i of upTo(2)) {
    const d = any(kind, def, r); u.b.scif[0].gap = 400; u.send(o.sendAll.build(d, ctx()), 5e6); const was = u.live(), a = app(u, def); let got; try { got = await def._test.readSetup(a.api); } finally { a.stop(); }
    // of the triggers the MP7SE tells one only: that of the first zone, or of its MIDI OUT half
    assert.deepEqual(differ(kind, def, got, was).filter((x) => !/\.trigger /.test(x)), [], `read ${i}`); u.b.run(5e6); assert.deepEqual(differ(kind, def, u.live(), was), [], `untouched ${i}`); if (P.KINDS[kind].seven) { assert.deepEqual([...got.slice(0x11, 0x19)], [...d.slice(0x11, 0x19)], 'zones read'); assert.deepEqual([...u.live().slice(0x11, 0x19)], [...was.slice(0x11, 0x19)], 'zones as before'); }
  }
});
CHECKS.system = (kind, def, skip) => test(`${kind}: the SYSTEM page, each setting set and read back`, { skip, timeout: 280000 }, async () => {
  const u = unit(kind), o = def.objects[1], r = dice(4); for (const i of upTo(3)) {
    const d = o.init(); for (const p of o.params) d[p.offset] = i < 2 ? (p.options ? p.options[i ? p.options.length - 1 : 0][0] : i ? p.max : p.min) : p.options ? p.options[r(p.options.length)][0] : p.min + r(p.max - p.min + 1);
    const at = o.params.find((p) => p.label === 'System channel').offset; d[at] = 0; u.b.scif[0].gap = 400; u.send(o.sendAll.build(d, ctx()), 5e6); const a = app(u, def); let got; try { got = await def._test.readSystem(a.api); } finally { a.stop(); } assert.deepEqual(o.params.filter((p) => got[p.offset] !== d[p.offset]).map((p) => `${p.group}, ${p.label}: ${got[p.offset]} / ${d[p.offset]}`), [], `values ${i}`);
  }
});
/** A program change picks the setup the editor names, and the unit then holds the bytes that the editor finds in its memory (as in a backup file). */
CHECKS.recall = (kind, def, skip) => test(`${kind}: setups are chosen by number, and a backup holds them where the editor looks`, { skip, timeout: 280000 }, () => {
  const u = unit(kind), o = def.objects[0], s = o.slots, head = M.setupFile(kind, o.init()).slice(0, 16), b = new Uint8Array(16 + 0x50000); b.set(head); b[3] = 0x34; b.set(u.b.flash.m.slice(0x2c0000, 0x310000), 16); const l = M.setupsIn(kind, b); assert.equal(l.length, M.COUNT(kind));
  for (const n of [0, 1, 37, 49, 50, 130, l.length - 1]) { const c = ctx(); u.send(s.recall(s.banks[Math.floor(n / s.count)][0], n % s.count, c), 3e7); const live = u.live(); assert.equal(P.nameOf(live), P.nameOf(l[n]), `name ${n}`); assert.deepEqual(differ(kind, def, live, l[n]), [], `setup ${n}`); }
});
