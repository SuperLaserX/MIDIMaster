// The Roland VG-99 / VB-99 editor with its simulator: connecting, pages, the effect chain, assigns, slots, files, translators, and the
// messages the units must never get: the command that empties a patch, writes to the presets, the calibration bytes.
// What the units' own OS does with the messages: tests/roland-vg99-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1, addrToInt, intToAddr, dt1, rq1 } from '../js/core/midi/roland.js';

const list = (m) => (typeof m[0] === 'number' ? [m] : m);
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
let seed = 7;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const defs = {};
for (const id of ['vg99', 'vb99']) { const m = await import(`../js/devices/defs/roland-${id}.js`); defs[id] = { def: m.default, T: m._test }; }

for (const [id, N] of [['vg99', 'VG-99'], ['vb99', 'VB-99']]) {
  const { def, T } = defs[id], obj = (k) => def.objects.find((o) => o.key === k), patch = obj('patch');
  const ctx = () => ({ deviceId: 0, channel: 0, data: {}, loaded: {}, names: {}, settings: {} });
  const now = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx()) } : p);
  const par = (o, section, group, label) => { const p = o.params.find((x) => x.section === section && x.group === group && x.label === label); assert.ok(p, `${section} ${group} ${label}`); return p; };
  const shown = (o, d) => o.params.filter((p) => p.kind !== 'char' && !now(p, d).hidden);
  function unit() {
    const sim = def.simulate(), sent = [], c = ctx();
    const client = { request: async (bytes, { collect }) => { for (const m of sim.handle(Uint8Array.from(bytes)) ?? []) collect({ raw: Uint8Array.from(m) }); } };
    return { sim, sent, ctx: c, api: { g: { client, demo: true }, ctx: c, toast: (m) => assert.fail(m), send: (msgs) => { for (const m of list(msgs)) { sent.push(Array.from(m)); sim.handle(Uint8Array.from(m)); } } } };
  }
  function fill(o) {
    const d = o.init();
    for (let pass = 0; pass < 2; pass++) for (const p of o.params) { if (!!p.relayout !== !pass) continue; const q = now(p, d); if (q.hidden && p.kind !== 'char') continue; writeParam(d, { ...q, dynamic: undefined }, p.kind === 'char' ? 65 + rnd(26) : q.options ? q.options[rnd(q.options.length)][0] : q.min + rnd(q.max - q.min + 1)); p.after?.(d, readParam(d, p), ctx()); }
    return d;
  }

  test(`${N}: a send, a read, a file and the parameters agree for every object`, async () => {
    const u = unit();
    Object.assign(T.target, { gk: 3, global: 2, cat: 5, map: 1 });
    try {
      for (const o of def.objects) {
        const d = fill(o), held = o.key === 'system' ? T.BUILT.system.all.filter((p) => !o.params.includes(p)) : [];
        for (const p of held) p.set(d, p.default);
        u.api.send(o.sendAll.build(d, u.ctx)); assert.deepEqual(await o.fetch(u.api), d, o.key);
        const file = []; let m = []; for (const b of o.toSyx(d, u.ctx)) { m.push(b); if (b === 0xf7) { file.push(Uint8Array.from(m)); m = []; } }
        assert.deepEqual(o.fromSyx(file), d, `${o.key} file`);
        assert.ok(o.params.every((p) => p.kind === 'char' || (p.label && p.group && !/undefined/.test(p.label))), o.key);
        for (const p of o.params) if (p.options) assert.equal(new Set(p.options.map(([v]) => v)).size, p.options.length, `${p.label}: a value twice`);
      }
      assert.deepEqual(def.objects.map((o) => o.sendAll.memory), [false, true, true, true, true, true]);
    } finally { Object.assign(T.target, { gk: 0, global: 0, cat: 0, map: 0 }); }
  });

  test(`${N}: only the chosen effect and model show their settings, each label once in a card`, () => {
    const o = patch, d = o.init(), type = par(o, 'moda', 'MOD 1', 'MOD 1 Type');
    for (const [v, t] of type.options) {
      writeParam(d, type, v); const s = shown(o, d).filter((p) => p.section === 'moda' && p.group === 'MOD 1');
      assert.ok(s.length >= 3, `${t}: ${s.length}`); assert.ok(s.every((p) => p.mod === undefined || p.mod === v), t);
    }
    for (let i = 0; i < 25; i++) { const x = fill(o), seen = new Set(); for (const p of shown(o, x)) { const k = `${p.section}|${p.group}|${p.label}`; assert.ok(!seen.has(k), k); seen.add(k); } }
    const listed = new Set(o.params); assert.ok(T.BUILT.patch.all.every((p) => listed.has(p) || p.name === 'FAVORT' || p.name === ''), 'every byte with a name is on a page');
  });

  test(`${N}: the functions of the controllers have their names, and the patch range shows only where it counts`, () => {
    const o = obj('system'), d = o.init(), g = (group, l) => par(o, 'ctl', group, l);
    for (const group of ['CTL 1', 'GK S1,S2']) {
      const f = g(group, 'Function'); assert.equal(f.options[1][1], 'ASSIGNABLE (PATCH)');
      for (const [v, t] of f.options) { writeParam(d, f, v); assert.equal(!now(g(group, 'Lowest Patch'), d).hidden, /^PATCH SEL/.test(t), t); }
    }
    for (const x of def.objects) for (const p of x.params) if (p.options?.length > 2 && typeof p.options[2][1] === 'string' && !/Number|Direct Patch|^Q$/.test(p.label)) assert.ok(!p.options.every(([v, t]) => t === String(v)), `${x.key} ${p.group} ${p.label}: numbers for names`);
  });

  test(`${N}: an effect put in a new place changes places with the one there`, () => {
    const o = patch, d = o.init(), c = ctx(), ps = o.params.filter((p) => p.section === 'fxa' && p.group === 'Effect chain');
    const was = ps.map((p) => readParam(d, p)); assert.equal(new Set(was).size, T.L.links);
    writeParam(d, ps[0], was[4]);
    assert.deepEqual(ps.map((p) => readParam(d, p)), was.map((v, i) => (i === 0 ? was[4] : i === 4 ? was[0] : v)));
    const m = parseDt1(Uint8Array.from(ps[0].send(was[4], c, d)), T.MODEL); assert.equal(m.data.length, T.L.links); assert.equal(m.data[4], was[0]);
  });

  test(`${N}: a new target of an assign brings its own range and its texts`, () => {
    const o = patch, d = o.init(), g = (l) => par(o, 'as1', 'Assign 1', l), t = g('Target 1');
    const amp = o.params.find((p) => p.section === 'fxa' && /Preamp Type/.test(p.label)); assert.ok(T.TARGETS.has(amp.sx));
    writeParam(d, t, amp.sx); const m = parseDt1(Uint8Array.from(t.send(amp.sx, ctx(), d)), T.MODEL); t.after(d, amp.sx, ctx());
    assert.deepEqual([...m.data], [...d.slice(t.offset, t.offset + 6)]);
    assert.equal(readParam(d, g('Max 1')), amp.max);
    const max = now(g('Max 1'), d); assert.equal(max.options.at(-1)[1], amp.options.at(-1)[1]);
    const mod = par(o, 'moda', 'MOD 1', 'MOD 1 Type'); writeParam(d, t, mod.sx); t.after(d, mod.sx, ctx()); // counted in the unit's order
    assert.equal(readParam(d, g('Max 1')), mod.options.length - 1); assert.deepEqual(now(g('Max 1'), d).options.map(([v, n]) => [v, n]), mod.options.map(([, n], i) => [i, n]));
    assert.equal(new Set(T.TARGET_LIST.map(([, n]) => n)).size, T.TARGET_LIST.length); assert.ok(T.TARGET_LIST.length > 1400);
  });

  test(`${N}: a range pushes its other end along, as the unit does`, () => {
    const d = patch.init(), lo = par(patch, 'as1', 'Assign 1', 'Range Low 1'), hi = par(patch, 'as1', 'Assign 1', 'Range High 1');
    writeParam(d, lo, 90); writeParam(d, hi, 10); assert.deepEqual([readParam(d, lo), readParam(d, hi)], [9, 10]); writeParam(d, lo, 126); assert.deepEqual([readParam(d, lo), readParam(d, hi)], [126, 127]);
  });

  test(`${N}: presets, user patches, names and storing`, async () => {
    const u = unit(), s = patch.slots, names = []; await s.scanBank(u.api, 1, (i, n) => { names[i] = n; });
    assert.equal(names.length, 200); assert.equal(names[0], 'PRESET 201');
    assert.equal(patch.name(await s.fetch(u.api, 1, 199)), 'PRESET 400'); assert.equal(u.sim.current(), 399);
    const mine = fill(patch); patch.setName(mine, 'Mine'); const msgs = s.store(0, 130, u.ctx, mine); u.api.send(msgs);
    assert.deepEqual(u.sim.writes(), [130]); assert.equal(await s.stored(u.api, 0, 130, mine), true); assert.equal(await s.stored(u.api, 0, 131, mine), false);
    assert.equal(await s.fetchName(u.api, 0, 130), 'Mine'); assert.equal(s.writable(1), false);
    assert.ok(def.gapAfter(Uint8Array.from(msgs.at(-1))) >= 1000);
    assert.match(def.sendQuestion(msgs), /replaces a user patch/); assert.equal(def.sendQuestion(patch.sendAll.build(mine, u.ctx)), null);
    assert.match(def.sendQuestion([...T.writeParts(T.BUILT.patch, mine, 0, T.userAt(1)), ...T.writeParts(T.BUILT.patch, mine, 0, T.userAt(2))]), /2 user patches/);
  });

  test(`${N}: what must never reach the unit is held back`, () => {
    const dt = (a, d) => dt1(T.MODEL, 0, intToAddr(A(a)), d);
    assert.ok(def.skipOnSend(dt('71 00 03 00', [0])), 'INITIALIZE'); assert.ok(def.skipOnSend(rq1(T.MODEL, 0, intToAddr(A('71 00 03 00')), 1)));
    for (const a of ['72 00 01 00', '72 00 02 00', '72 00 03 00', '75 00 00 00', '73 00 00 00', '50 00 00 00', '51 47 00 00', '41 48 00 00', '61 00 00 00', '30 28 00 00']) assert.ok(def.skipOnSend(dt(a, [0, 0])), a);
    assert.ok(def.skipOnSend(dt('71 00 02 00', [1, 72])), 'a number after the last user patch'); assert.equal(def.skipOnSend(dt('71 00 02 00', [1, 71])), null);
    assert.ok(def.skipOnSend([...dt('60 00 00 00', [1]).slice(0, -2), 0, 0xf7]), 'a wrong checksum');
    const bytes = (msgs) => new Set(msgs.flatMap((m) => { const p = parseDt1(Uint8Array.from(m), T.MODEL); return [...p.data].map((_v, i) => addrToInt(p.addr) + i); }));
    for (const got of [bytes(obj('system').sendAll.build(obj('system').init(), ctx())), bytes(def.tidySend([dt('00 00 00 00', [1, 2, 3, 4, 5, 6, 7])]))]) { for (let a = 1; a <= 6; a++) assert.ok(!got.has(a), 'calibration'); assert.ok(got.has(0)); }
    const u = unit(); for (const s of def.fullDump) assert.equal(def.skipOnSend(s.bytes(u.ctx)), null, s.label);
    assert.ok(def.fullDump.every((s) => s.entry)); assert.equal(def.fullDump.filter((s) => /^User patch/.test(s.label)).length, 200);
  });

  test(`${N}: identity, own messages and the Branch Library`, () => {
    const u = unit(), other = defs[id === 'vg99' ? 'vb99' : 'vg99'];
    const answer = Uint8Array.from(u.sim.handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0]); assert.ok(def.identity(answer)); assert.ok(!other.def.identity(answer));
    const mine = patch.init(); patch.setName(mine, 'In a file'); const msgs = [...T.writeParts(T.BUILT.patch, mine, 0, T.userAt(41)), ...T.writeParts(T.BUILT.gk, obj('gk').init(), 0, T.GK + T.SETSTEP)].map((m) => Uint8Array.from(m));
    assert.ok(msgs.every((m) => def.recognise(m) && !other.def.recognise(m)));
    const items = def.libraryItems(msgs); assert.deepEqual(items.map((i) => [i.label, i.object, i.name]), [['User patch 042', 'patch', 'In a file'], ['GK set 2', 'gk', 'GK SET']]);
    assert.deepEqual(patch.fromSyx(items[0].msgs), mine); assert.match(def.describe(msgs[0]), /User patch 042/);
  });

  test(`${N}: translator: exact in the same model, effects from others`, () => {
    const mine = fill(patch); patch.setName(mine, 'Exact one'); const c = patch.toCommon(mine);
    assert.equal(c.kind, 'effect'); assert.equal(c.name, 'Exact one'); assert.deepEqual(patch.fromCommon(JSON.parse(JSON.stringify(c))).data, mine);
    const x = { kind: 'effect', name: 'From another', effects: { dynamics: { type: 'compressor', stages: [{ type: 'compressor' }, { type: 'gate' }] }, distortion: { type: 'Overdrive', drive: 0.5 }, eq: { bands: [{ kind: 'lowshelf', gain: 3 }, { kind: 'peak', hz: 500, q: 1, gain: -4 }, { kind: 'highshelf', gain: 5 }] }, modulation: { type: 'Phaser', rate: 0.4, depth: 0.6 }, pitch: { cents: 730, level: 0.5 }, delay: { ms: 420, feedback: 0.3, level: 0.4 }, reverb: { type: 'Plate', seconds: 2.5, preDelayMs: 20, level: 0.4 } } };
    const r = patch.fromCommon(x), back = patch.toCommon(r.data); assert.equal(back.name, 'From another');
    assert.equal(back.effects.delay.ms, 420); assert.equal(back.effects.pitch.cents, 730); assert.equal(back.effects.modulation.type, 'Phaser'); assert.equal(back.effects.reverb.seconds, 2.5); assert.match(back.effects.reverb.type, /PLATE/);
    assert.deepEqual(back.effects.eq.bands.map((b) => b.gain), [3, -4, 0, 5]); assert.equal(back.effects.dynamics.stages.length, 2); assert.equal(back.effects.distortion.drive, 0.5); assert.deepEqual(r.report.dropped, []);
    for (const p of patch.params) { const v = p.read ? p.read(r.data) : r.data[p.offset]; assert.ok(v >= p.min && v <= p.max, `${p.label} ${v}`); }
  });
}

test('VB-99: a send and a file bring the second place of Treble and Bass first, so that it does not change them', () => {
  const { def, T } = defs.vb99, o = def.objects[0], d = o.init(); T.BUILT.patch.bySx.get(0x1827).set(d, 90); T.BUILT.patch.bySx.get(0x1831).set(d, 20);
  const at = (msgs) => msgs.map((m) => [addrToInt(Array.from(m.slice(7, 11))) - T.PATCH, m.length - 13]).filter(([a, n]) => a <= 0x1831 && a + n > 0x1832);
  const msgs = o.sendAll.build(d, { deviceId: 0 }); assert.deepEqual(at(msgs), [[0x1831, 2], [0x1800, 150]]);
  const file = T.BUILT.patch.parts.map((p) => dt1(T.MODEL, 0, intToAddr(p.address), Array.from(d.slice(p.offset, p.offset + p.size)))); assert.deepEqual(at(def.tidySend(file)), [[0x1831, 2], [0x1800, 150]]);
});

test('a patch of the VG-99 goes to the VB-99 as effects', () => {
  const g = defs.vg99.def.objects[0], b = defs.vb99.def.objects[0], d = g.init(), sw = g.params.find((p) => p.section === 'fxa' && p.label === 'Delay Switch'); writeParam(d, sw, 1);
  const r = b.fromCommon(g.toCommon(d)); assert.equal(r.data.length, b.size); assert.ok(b.toCommon(r.data).effects.delay);
});
