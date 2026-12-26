// Checks that every editor of the Boss GT-100 family passes (boss-gt100-kit.js): parameters, chain, assigns, messages, memories, system
// settings, translator, demo unit and complete dump. What is a unit's own is in its test file.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { identityTakes } from '../../js/devices/identify.js';
import { installFakeDom } from './fakedom.js';
import { readParam, writeParam, formatParam, paramRange } from '../../js/core/model/memmap.js';

const U8 = (m) => Uint8Array.from(m), range = (n) => Array.from({ length: n }, (_, i) => i), ctx = () => ({ deviceId: 0, channel: 0, names: {} });
export const hex = (b) => Buffer.from(b).toString('hex');

/** Short ways to read and write the settings of a unit in tests. */
export function tools(def, P) {
  const K = (key) => { const p = P.byKey.get(key); assert.ok(p, `no setting ${key}`); return p; }, S = (key) => P.SYSTEM_PARAMS.find((p) => p.key === key), view = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx()) ?? {}) });
  const get = (d, k) => readParam(d, K(k)), set = (d, k, v) => { writeParam(d, K(k), v); return d; }, show = (d, k) => { const v = view(K(k), d); return formatParam(v, readParam(d, v)); };
  const shown = (d, re) => P.PARAMS.filter((p) => re.test(p.key) && !view(p, d).hidden).map((p) => p.label);
  function rig() {
    const sim = def.simulate(), told = [], sent = [];
    const client = { send: async (m) => { sent.push(m); sim.handle(U8(m)); }, request: async (m, { collect, complete }) => { let n = 0; for (const r of sim.handle(U8(m))) if (collect({ raw: r }, r)) n++; if (!n) throw new Error('No reply'); complete(); } };
    return { sim, told, sent, put: (msgs) => { for (const m of msgs) sim.handle(U8(m)); }, api: { ctx: ctx(), g: { client, ctx: {} }, toast: (t) => told.push(t), data: null } };
  }
  return { K, S, view, get, set, show, shown, rig, ctx, U8, range };
}

/** u: { name, def, P, TR (translator), T (_test), D, users, presets, first: name of the first user patch, last: of the last patch } */
export function familyChecks(u) {
  const { name, def, P, TR, T, D, users, presets } = u, { patch, system } = T, { K, S, view, get, set, shown, rig } = tools(def, P);
  let restore; before(() => { restore = installFakeDom(); }); after(() => restore?.());
  const random = (seed) => { const rnd = () => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) / 2 ** 24; }, d = P.blank(); for (const p of P.PARAMS) if (!/_group$/.test(p.key)) writeParam(d, p, p.options ? p.options[Math.floor(rnd() * p.options.length)][0] : p.min + Math.floor(rnd() * (p.max - p.min + 1))); return P.fit(d); };

  test(`${name}: every parameter writes, reads and shows a text; none lies on another`, () => {
    for (const p of [...P.PARAMS, ...P.SYSTEM_PARAMS]) {
      if (/_(group|target_min|target_max)$|^chain_/.test(p.key) || (/^map/.test(p.key) && p.offset % 64)) continue;
      const { min, max } = paramRange(p); assert.ok(p.default >= min && p.default <= max && (!p.options || p.options.some(([v]) => v === p.default) || p.hidden), `${p.key} default ${p.default}`);
      for (const v of p.options ? p.options.map(([x]) => x) : [min, max, (min + max) >> 1]) { const d = P.SYSTEM_PARAMS.includes(p) ? P.initSystem() : P.blank(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); const t = formatParam(p, v); assert.ok(t && !/undefined|NaN|[\n\x00-\x1f\x7f]/.test(t), `${p.key} ${t}`); if (p.parse) assert.equal(p.parse(t), v, `${p.key} ${t}`); }
    }
    for (const [l, size] of [[P.PARAMS, P.SIZE], [P.SYSTEM_PARAMS, P.SYSTEM_SIZE]]) { const seen = new Set(); for (const p of l) { if (/^chain_/.test(p.key)) continue; for (let i = 0; i < (p.size ?? 1); i++) { const k = `${p.offset + i}${/group$/.test(p.key) ? 'g' : ''}`; assert.ok(!seen.has(k) && p.offset + i < size, p.key); seen.add(k); } } }
    assert.equal(hex(P.fit(P.blank())), hex(P.blank())); assert.equal(hex(P.fitSystem(P.initSystem())), hex(P.initSystem())); for (const s of [1, 2, 3]) assert.equal(hex(P.fit(random(s))), hex(random(s)));
  });

  test(`${name}: each type of an effect shows its own settings, no two with one name`, () => {
    for (const f of P.FX) f.kinds.forEach((kind, k) => { if (!kind) return; if (!K(`${f.key}_type`).options.some(([v]) => v === k)) return; const l = shown(set(P.blank(), `${f.key}_type`, k), new RegExp(`^${f.key}_(?!on$|type$)`)); assert.ok(l.length && new Set(l).size === l.length, `${f.key} ${kind}: ${l}`); });
    const y = P.initSystem(); for (const p of P.SYSTEM_PARAMS) { const v = view(p, y); assert.ok(v.hidden || !/undefined/.test(formatParam(v, readParam(y, p))), p.key); }
    const d = random(9); for (const s of P.SECTIONS) { const seen = new Set(); for (const p of P.PARAMS) if (p.section === s.key && !view(p, d).hidden) { const k = `${p.group}/${p.label}`; assert.ok(!seen.has(k), `${s.key} ${k}`); seen.add(k); } }
  });

  test(`${name}: the chain keeps every element once and goes whole`, () => {
    const d = P.blank(), elements = P.chainShown(d); assert.ok(P.validChain(D.CHAIN_ORDER)); assert.deepEqual(P.chainOf(d), D.CHAIN_ORDER);
    for (const e of elements) for (const i of P.placesFor(P.chainOf(d), e)) { const c = P.moved(P.chainOf(d), e, i); assert.ok(P.validChain(c)); assert.equal(P.chainShown(Uint8Array.from([...d.slice(0, P.CHAIN), ...c, ...d.slice(P.CHAIN + P.PLACES)]))[i], e); }
    const last = P.PARAMS.filter((p) => /^chain_/.test(p.key)).at(-1), places = view(last, d).options; writeParam(d, last, places[0][0]); const { sim, put } = rig(), m = last.send(0, ctx(), d); assert.equal(m.length, P.PLACES + P.MODEL.length + 10); put([m]); assert.deepEqual(P.chainOf(sim.state.live), P.chainOf(d));
    d.fill(3, P.CHAIN, P.CHAIN + P.PLACES); assert.deepEqual(P.chainOf(P.fit(d)), D.CHAIN_ORDER); assert.ok(patch.groupInfo.Place.draw({ data: d }));
  });

  if (P.TARGETS.length) test(`${name}: assigns: every target by its own name; a new one takes its whole range`, () => {
    const d = P.blank(), free = range(P.TARGETS.length).filter((i) => !D.REFUSED.includes(i)), { show } = tools(def, P); assert.equal(new Set(free.map((i) => `${P.TARGETS[i].category}: ${P.TARGETS[i].label}`)).size, free.length, 'names');
    for (const t of free) { set(d, 'as1_target', t ? 0 : 1); set(d, 'as1_target', t); const [, , lo, hi] = P.TARGETS[t].row; assert.deepEqual([get(d, 'as1_target_min'), get(d, 'as1_target_max')], [lo, hi]); assert.ok(!/undefined/.test(show(d, 'as1_target_max') + show(d, 'as1_target'))); }
    for (const [c, k] of P.CATEGORIES.map((x, i) => [x, i])) { set(d, 'as2_group', k); assert.equal(P.TARGETS[get(d, 'as2_target')].category, c); }
  });

  test(`${name}: messages of at most 242 bytes; files come back; names`, () => {
    const d = random(4), m = T.patchMessages(d, ctx()), s = P.initSystem(), sm = T.systemMessages(s, ctx()); assert.ok([...m, ...sm].every((x) => x.length <= 242 + 14));
    assert.equal(hex(patch.fromSyx(m.map(U8))), hex(d)); assert.equal(patch.fromSyx(m.slice(1).map(U8)), null, 'incomplete'); assert.equal(hex(system.fromSyx(sm.map(U8))), hex(s)); assert.ok([...m, ...sm].every((x) => def.recognise(U8(x)) && def.describe(U8(x)).startsWith(name) && !/undefined/.test(def.describe(U8(x)))));
    patch.nameField[0].set(d, 'My patch'); assert.equal(patch.name(d), 'My patch'); const store = patch.slots.store(0, 3, ctx(), d).map(U8); assert.deepEqual(store.map((x) => def.gapAfter(x)).filter((x) => x), [500]); assert.equal(def.gapAfter(U8(m.at(-1))), 0);
    assert.ok(P.PARAMS.filter((p) => p.send && !/^name_|^chain_|_group$/.test(p.key)).every((p) => def.recognise(U8(p.send(0, ctx(), d)))));
  });

  test(`${name}: memories: Edit selects, Store is read back; the editor mode is left again`, async () => {
    const { sim, api, sent, put } = rig(), last = (users + presets - 1); assert.equal(await patch.slots.fetchName(api, 0, 1), 'CLEAN CHORUS'); assert.equal(patch.name(await patch.slots.fetch(api, 0, 2)), 'BIG LEAD'); assert.equal(sim.state.number, 2); assert.equal(sim.state.editor, 0);
    assert.equal(patch.slots.slotLabel(0, 0), u.first); assert.equal(presets ? patch.slots.slotLabel(1, presets - 1) : patch.slots.slotLabel(0, users - 1), u.last); if (presets) { await patch.slots.play(api, 1, presets - 1); assert.equal(sim.state.number, last); }
    const d = T.demoPatch(5), at = Math.min(users - 1, 7); put(patch.slots.store(0, at, api.ctx, d)); assert.equal(hex(sim.state.user[at]), hex(d)); assert.equal(await patch.slots.stored(api, 0, at, d), true); assert.equal(await patch.slots.stored(api, 0, at - 1, d), false);
    const [on, off] = patch.actions; await on.run(api); assert.equal(sim.state.editor, 1); await patch.slots.play(api, 0, 3); assert.equal(sim.state.editor, 1, 'still following'); await off.run(api); assert.equal(sim.state.editor, 0);
    const h = 4 + P.MODEL.length; assert.ok(sent.every((m) => m[h] !== 0x7f || (m[h + 1] === 0 && m[h + 2] === 0 && m[h + 3] === 1)), 'no other command is sent'); assert.ok(identityTakes({ sysex: '41' }, def, sim.handle(U8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0]));
  });

  test(`${name}: system settings and program map`, async () => {
    const { sim, api, put } = rig(), d = await system.fetch(api), n = users + presets; assert.equal(hex(d), hex(P.initSystem())); if (!S('map_0')) { put(system.sendAll.build(d, api.ctx)); assert.equal(hex(sim.state.system), hex(d)); return; } assert.deepEqual([0, 99, 127, 128].map((i) => readParam(d, S(`map_${i}`))), [0, Math.min(99, n - 1), Math.min(99, n - 1), Math.min(100, n - 1)]);
    writeParam(d, S('map_300'), n - 1); put(system.sendAll.build(d, api.ctx)); assert.equal(hex(sim.state.system), hex(d)); assert.deepEqual(S('map_300').send(0, ctx(), d).slice(4 + P.MODEL.length, 8 + P.MODEL.length), [0, 2, 5, 88]); assert.equal(formatParam({ ...S('map_300'), ...view(S('map_300'), d) }, n - 1), u.last);
  });

  test(`${name}: translator: exact within the unit; what goes in comes out; nothing is left without a word`, () => {
    for (const i of range(7)) { const x = patch.fromCommon(patch.toCommon(T.demoPatch(i))); assert.equal(hex(x.data), hex(T.demoPatch(i))); assert.ok(TR.summary(x.data)); }
    const from = (effects) => { const { data, report } = patch.fromCommon({ kind: 'effect', name: 'X', effects }); assert.equal(hex(P.fit(data)), hex(data)); return { c: patch.toCommon(data).effects, report }; };
    for (const type of u.mods) assert.equal(from({ modulation: { type, rate: 0.5, depth: 0.5, level: 1 } }).c.modulation?.type, type, type);
    const a = from({ distortion: { type: 'Fuzz', drive: 0.75, level: 1 }, delay: { ms: 357, feedback: 0.4, level: 0.5 }, reverb: { type: 'Plate', seconds: 2.5, preDelayMs: 30, level: 0.3 } }).c; assert.deepEqual([a.distortion.drive, a.delay.ms, a.delay.feedback, a.reverb.seconds, a.reverb.type], [0.75, 357, 0.4, 2.5, 'PLATE']); assert.match(a.distortion.type, /FUZZ/);
    const e = from({ eq: { bands: [{ kind: 'lowshelf', hz: 100, gain: 5 }, { kind: 'peak', hz: 3000, q: 2, gain: -4 }] } }).c.eq; assert.deepEqual([e.bands[0].gain, e.bands[2].gain, e.bands[2].q], [5, -4, 2]);
    const b = from({ pitch: { cents: -730, level: 0.5 }, dynamics: { stages: [{ type: 'compressor' }] } }).c; assert.equal(b.pitch.cents, -730); assert.equal(b.dynamics.stages[0].type, 'compressor'); assert.match(from({ exciter: { level: 1 } }).report.dropped.join(), /exciter/);
    const full = from({ modulation: { type: 'Phaser', rate: 0.5, depth: 0.5, level: 1 }, pitch: { cents: 1200, level: 1 }, dynamics: { stages: [{ type: 'limiter' }] }, eq: { bands: [{ kind: 'lowshelf', hz: 100, gain: 5 }] } }); const n = ['modulation', 'pitch', 'dynamics', 'eq'].filter((k) => full.c[k]).length; assert.ok(n === 4 || full.report.dropped.length === 4 - n, JSON.stringify(full.report));
  });

  test(`${name}: demo unit and complete dump`, () => {
    const sim = def.simulate(), got = def.fullDump.flatMap((s) => { const b = s.bytes(ctx()), r = (Array.isArray(b[0]) ? b : [b]).flatMap((m) => sim.handle(U8(m))); assert.ok(s.entry && r.every(s.accept) && s.expect(r), s.label); return r; });
    assert.equal(def.libraryItems(got).length, 1 + users + presets); assert.ok(def.unitSetup.every((x) => x.required)); for (const l of [P.PARAMS, P.SYSTEM_PARAMS]) { const secs = (l === P.PARAMS ? P.SECTIONS : P.SYSTEM_SECTIONS).map((s) => s.key); assert.ok(l.every((p) => secs.includes(p.section)), 'sections'); assert.deepEqual(secs.filter((s) => !l.some((p) => p.section === s && !p.hidden) && !(l === P.PARAMS && patch.nameField.some((f) => f.section === s))), [], 'empty sections'); }
  });
}
