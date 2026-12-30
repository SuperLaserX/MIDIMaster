// The Hammond XK-4, XK-7 and SK PRO / SKX PRO editors (js/devices/defs/hammond-xk4.js, hammond-xk7.js, hammond-skpro.js) with their demo
// units: values, reading, choosing patches, files, translator, and what must never go out. Against the units' own programs:
// hammond-arm-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import xk4 from '../js/devices/defs/hammond-xk4.js';
import xk7 from '../js/devices/defs/hammond-xk7.js';
import skpro from '../js/devices/defs/hammond-skpro.js';
import xk5 from '../js/devices/defs/hammond-xk5.js';
import { same } from '../js/devices/defs/hammond-packets.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { stepComplete } from '../js/devices/generic/fulldump.js';

const u8 = (x) => Uint8Array.from(x), eq = (a, b, what) => assert.ok(same(u8(a), u8(b)), what);
const valuesOf = (p, d) => { if (p.options) return p.options.map(([v]) => v); const r = paramRange(p, d); return [r.min, r.max]; };

for (const [name, def, stored, model, sizes] of [['XK-4', xk4, 'patch', 0x25, [5, 5, 10]], ['XK-7', xk7, 'patch', 0x26, [6, 11, 13]], ['SK PRO', skpro, 'patch', 0x24, [23, 23, 12]], ['XK-5', xk5, 'patch', 0x22, [21, 4373]]]) {
  const five = name === 'XK-5', SET = five ? 7 : 10; // the XK-5 has its settings in dump 07 and a dump of its whole memory
 
  const { M, P, PAGES, at, stateOf, refresh, buildNow, initSettings } = def._test, obj = (key) => def.objects.find((o) => o.key === key), pages = PAGES.map((p) => obj(p.key));

  function device({ confirm = () => true } = {}) {
    const sim = def.simulate(), sent = [], said = [], subs = new Set(), g = { demo: true, objectData: {}, loadedKeys: new Set(), emit() {}, setBusy() {}, error: (e) => said.push(e.message) };
    g.ctx = { deviceId: 16, loaded: g.loadedKeys, data: g.objectData };
    g.setObjectData = (k, d) => { g.objectData[k] = u8(d); g.loadedKeys.add(k); };
    const out = (b) => { sent.push(u8(b)); sim.handle(b).forEach((m) => queueMicrotask(() => [...subs].forEach((cb) => cb(u8(m))))); };
    g.client = { send: async (b) => out(b) };
    g.transport = { sim, on: (_e, cb) => { subs.add(cb); return () => subs.delete(cb); } };
    g.transport.on('sysex', (raw) => { const a = def.answer(raw, g.ctx); if (a) out(a); });
    const api = { g, ctx: g.ctx, confirm: async () => confirm(), toast: (t) => said.push(t), refresh() {}, send: (o) => { const l = !o ? [] : Array.isArray(o) ? o : [o]; l.forEach(out); return l.length; } };
    return { sim, g, api, sent, said, st: stateOf(g), live: (o) => (o.key === 'settings' ? sim.state.settings : sim.state.now.slice(PAGES.find((p) => p.key === o.key).from).slice(0, o.size)) };
  }

  test(`${name}: every value reads back what is written and touches no other`, () => {
    for (const o of def.objects.filter((q) => q.key !== 'memory' && !q.panel)) {
      const seen = new Map();
      assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, o.key);
      assert.deepEqual([...new Set(o.layout.map((x) => x.group))].sort(), [...new Set(o.params.map((p) => p.group))].sort(), o.key);
      for (const p of o.params) {
        const d = u8(o.init()), size = p.size || 1;
        assert.ok(p.offset >= 0 && p.offset + size <= o.size, `${o.key} ${p.key} lies inside`);
        assert.ok(p.label && !/undefined/.test(p.label), `${o.key} ${p.key} has a name`);
        for (let i = 0; i < size; i++) { const was = seen.get(p.offset + i); assert.ok(was === undefined || (p.type !== undefined && was === p.id), `${o.key} ${p.key} shares a byte with ${was}`); seen.set(p.offset + i, p.id); }
        if (p.type !== undefined) d[p.typeOf] = p.type; else assert.ok(!p.options || valuesOf(p, d).includes(readParam(d, p)), `${o.key} ${p.key}: init ${readParam(d, p)} is in the list`);
        const before = u8(d);
        for (const v of valuesOf(p, d)) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); assert.ok(formatParam(p, v, d) !== ''); }
        if (p.set) { assert.equal(d[p.offset + 100], d[p.offset], 'lower and pedal together'); d[p.offset + 100] = before[p.offset + 100]; }
        before.forEach((x, i) => { if (i < p.offset || i >= p.offset + size) assert.equal(d[i], x); });
      }
    }
  });

  test(`${name}: the numbered values of the effects show by type`, () => {
    let n = 0;
    for (const o of pages) for (const t of o.params.filter((p) => p.relayout)) {
      for (const [v] of t.options) {
        const d = u8(o.init()); d[t.offset] = v;
        const shown = o.params.filter((p) => p.type !== undefined && p.typeOf === t.offset && !p.dynamic(d).hidden);
        assert.ok(shown.length >= 3 && shown.every((p) => p.type === v), `${o.key} ${t.key} ${v}`); n += shown.length;
        assert.equal(new Set(shown.map((p) => p.offset)).size, shown.length); assert.equal(new Set(shown.map((p) => p.label)).size, shown.length);
      }
    }
    assert.ok(n > 30);
  });

  test(`${name}: live: every change reaches the demo unit as it is shown here`, async () => {
    const x = device();
    await refresh(x.api); x.g.setObjectData('settings', await obj('settings').fetch(x.api));
    for (const o of [...pages, obj('settings')]) for (const p of o.params.filter((q) => !q.readOnly)) {
      const start = readParam(x.live(o), p), all = valuesOf(p, x.live(o));
      for (const v of [all[0], all.at(-1), start]) {
        const d = u8(x.live(o)); writeParam(d, p, v); x.g.setObjectData(o.key, d);
        assert.ok(x.api.send(o.sendParam(p, v, d, x.g.ctx)), `${p.key} goes out`);
        eq(x.live(o), d, `${o.key} ${p.key} ${v}`);
      }
    }
    clearTimeout(x.st.after);
    for (const o of pages) { const d = u8(x.live(o)); o.nameField.set(d, 'New name'); assert.equal(o.name(d), 'New name'); x.api.send(o.nameField.send(d, x.g.ctx)); eq(x.live(o), d, `${o.key} name`); }
    assert.ok(x.sent.every((m) => !def.neverSend(m)));
  });

  test(`${name}: the custom sets: each value goes to an address of its own`, () => {
    const x = device(), list = def.objects.filter((o) => o.key.startsWith('custom-') && !o.panel), used = new Set();
    assert.ok(list.length >= 3);
    for (const o of list) {
      assert.match(o.note, /never sends them back|does not send the set in use/); assert.ok(!o.fetch);
      for (const p of o.params) for (const v of valuesOf(p, o.init()).slice(0, 1).concat(valuesOf(p, o.init()).slice(-1))) {
        const m = o.sendParam(p, v, o.init(), x.g.ctx);
        x.api.send(m); assert.equal(x.sim.state.custom.get(p.id), v, `${o.key} ${p.key}`); used.add(p.id);
      }
      x.sim.state.custom.clear(); assert.equal(x.api.send(o.sendAll.build(o.init(), x.g.ctx)), o.params.length); assert.equal(x.sim.state.custom.size, o.params.length);
    }
    assert.equal(used.size, list.reduce((n, o) => n + o.params.length, 0));
  });

  const { big } = def._test, grids = def.objects.filter((o) => o.panel);
  test(`${name}: the grids of the custom sets: one address for each cell, only cells that were set go out`, () => {
    const x = device(), ctx = x.g.ctx, used = new Set(), want = { 'XK-4': 60 * 36 + 4 * 96 * 95, 'SK PRO': 61 * 11 + 85 * 31, 'XK-7': 60 * 29 + 28 * 96 + 28 * 96 * 96 + 16 * 108 + 9 * 60 + 2 * 28 * 61, 'XK-5': 4 * (108 + 108 + 85) + 4 * (11 * 61 + 8 * 25) + 4 * 85 * 31 + 6 * 19 * 61 }[name];
    let cells = 0;
    for (const [k, o] of grids.entries()) {
      const s = big.sets[k]; assert.match(o.note, /never sends them back|does not send the set in use/); assert.equal(o.sendAll.build(o.init(), ctx).length, 0); assert.equal(o.toSyx(o.init(), ctx).length, 0);
      for (const t of s.tables) {
        assert.ok(t.rows.length === t.rowAt.length && t.cols.length === t.colAt.length && [...t.rows, ...t.cols].every((w) => w && !/undefined/.test(w)), t.name);
        assert.ok(t.kind.max < (t.kind.two ? 16384 : 128)); if (t.kind.off) { assert.equal(t.kind.text(t.kind.max), '4.0 dB'); assert.equal(t.kind.of(4), t.kind.max); assert.equal(t.kind.of(-500), 1); }
        for (let r = 0; r < t.rows.length; r++) for (let c = 0; c < t.cols.length; c++) { if (t.skip?.(r, c)) continue; const a = t.address(r, c); assert.ok(a.every((v) => v < 128)); assert.deepEqual(t.cell(a), [r, c]); used.add(a.reduce((n, v) => n * 128 + v, 0)); cells++; }
      }
      // some cells of each table, out and in again
      const d = o.init(), at = [];
      for (const t of s.tables) for (const [r, c, v] of [[0, 1, 0], [t.rows.length - 1, 0, t.kind.max], [1 % t.rows.length, t.cols.length - 1, 1]]) { const i = t.index(r, c); d[2 * i] = v & 255; d[2 * i + 1] = v >> 8; at.push([t, r, c, v]); }
      if (s.singles) d[2 * s.cells] = 1; const fields = [o.nameField ?? []].flat(); fields.forEach((f, i) => f.set(d, `My set ${i}`));
      const msgs = o.sendAll.build(d, ctx); assert.equal(msgs.length, new Set(at.map(([t, r, c]) => t.index(r, c))).size + (s.singles ? 1 : 0) + fields.length);
      x.sim.state.custom.clear(); x.api.send(msgs); assert.equal(x.sim.state.custom.size, msgs.length); assert.ok(msgs.every((m) => !def.neverSend(m)));
      eq(o.fromSyx(msgs), d, o.key); const item = def.libraryItems(msgs); assert.equal(item.length, 1); assert.equal(item[0].object, o.key); eq(item[0].data, d);
    }
    assert.equal(cells, want); assert.equal(used.size, cells);
    // a value past the limit of a table is never taken from a file
    const o = grids[0], bad = big.sets[0].tables[0]; assert.equal(def.libraryItems([M.set(16, ...bad.address(0, 0).slice(0, 3), ...bad.address(0, 0).slice(3), 127, 127)])[0]?.data.join() ?? o.init().join(), o.init().join()); assert.ok(o);
  });

  test(`${name}: what was sent of the custom sets is kept in the Branch Library, one entry for a page`, async (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const x = device(), put = [], off = [], g = { ...x.g, demo: false, connected: true, entry: { id: 'x' }, on: (e, f) => off.push([e, f]), host: { library: { put: async (e) => { put.push(e); return 7; } } } };
    def.opened(g);
    const o = def.objects.find((q) => q.key === 'custom-pipes'), [a, b] = o.params, d = o.init();
    o.sendParam(a, 1, d, g.ctx); o.sendParam(b, 2, d, g.ctx); o.sendParam(a, 3, d, g.ctx); t.mock.timers.tick(3500); await Promise.resolve(); await Promise.resolve();
    assert.equal(put.length, 1); assert.equal(put[0].bytes.length, 2 * o.sendParam(a, 3, d, g.ctx)[0].length); assert.match(put[0].notes, /2 values/);
    o.sendParam(b, 1, d, g.ctx); for (const [e, f] of off) if (e === 'destroyed') f(); await Promise.resolve(); await Promise.resolve();
    assert.equal(put.length, 2); assert.equal(put[1].id, 7);
    const all = []; for (let i = 0, from = 0; i < put[1].bytes.length; i++) if (put[1].bytes[i] === 0xf7) { all.push(put[1].bytes.slice(from, i + 1)); from = i + 1; }
    const [item] = def.libraryItems(all); assert.equal(item.object, 'custom-pipes'); assert.equal(readParam(item.data, a), 3); assert.equal(readParam(item.data, b), 1);
  });

  test(`${name}: reading, Edit, names, Init: nothing is stored, and what played comes back`, async () => {
    const x = device(), o = obj(stored), d = await o.fetch(x.api);
    eq(d, x.live(o)); assert.equal(o.name(d), 'Three Bars');
    const e = await o.slots.fetch(x.api, 0, 1); eq(e, x.live(o)); assert.equal(o.name(e), 'Full Organ'); assert.equal(o.slots.writable(0), five); assert.equal(!!o.slots.store, five); assert.equal(o.slots.writable(1), false);
    assert.equal(o.slots.names(0, x.g.ctx)[1], 'Full Organ');
    const got = [], playing = u8(x.sim.state.now); x.g.sleep = () => Promise.resolve();
    await o.slots.scanBank(x.api, 0, (i, t) => { got[i] = t; });
    assert.equal(got.length, 100); assert.equal(got[1], 'Full Organ'); assert.equal(got[50], five ? 'Init' : 'Patch 50'); eq(x.sim.state.now, playing, 'put back');
    const init = o.actions[0]; init.run({ ...x.api, setData: (q) => x.g.setObjectData(o.key, q) }); eq(x.live(o), o.init());
    assert.ok(x.sent.every((m) => !def.neverSend(m)));
  });

  test(`${name}: what is in the way is said: no channel, MIDI IN, Receive dump, nothing read yet`, async () => {
    const x = device(), o = obj(stored), ch = at.rx[0];
    for (const [where, v] of [[at.midiIn, 0], [at.program, 0], [ch, 16]].filter(([w]) => w !== null)) { const y = device(); y.sim.state.settings[where] = v; await assert.rejects(o.slots.fetch(y.api, 0, 1), /MIDI IN/); assert.ok(!y.sent.some((m) => (m[0] & 0xf0) === 0xc0)); }
    x.st.api = x.api; assert.match(o.warning(x.g.ctx), /Read the unit first/); assert.equal(o.sendAll.build(o.init(), x.g.ctx), null); assert.equal(x.said.length, 1); assert.equal(x.sent.length, 0);
    const s = obj('settings'), far = s.params.find((p) => !p.address || p.section === 'loads'); if (far) assert.equal(s.sendParam(far, 1, s.init(), x.g.ctx), null);
    const shut = device(); shut.sim.state.settings[at.receive] = 0; const all = device();
    await assert.rejects(o.slots.scanBank({ ...shut.api, g: Object.assign(shut.g, { sleep: () => Promise.resolve() }) }, five ? 1 : 0, () => {}), /RECEIVE DUMP/);
    assert.equal(all.sent.length, 0);
  });

  test(`${name}: panel changes and dumps from the unit show here`, async () => {
    const x = device(), o = pages[0]; await refresh(x.api); await x.st.tail;
    const p = o.params.find((q) => q.address && q.nrpn && !q.readOnly && q.size === 1 && !q.signed && !(q.max > 127)), v = valuesOf(p, o.init()).at(-1), d0 = u8(x.g.objectData[o.key]);
    const viaSet = o.receive(M.set(16, ...p.address, v), d0, x.g.ctx); assert.equal(readParam(viaSet, p), v);
    const [g, i] = p.nrpn.split(':').map(Number); let r = null;
    for (const m of [[0xb0, five ? 98 : 99, g], [0xb0, five ? 99 : 98, i], [0xb0, 6, v]]) r = o.receive(u8(m), d0, x.g.ctx) ?? r;
    assert.equal(readParam(r, p), v);
    if (five) { const t = pages[1], b = t.params.find((q) => q.id === '2c1'); assert.equal(readParam(t.receive(u8([0xb1 & 0xf0, 81, 2 * 9 + 5]), u8(x.g.objectData[t.key]), x.g.ctx), b), 5); }
    else { const bar = pages.flatMap((q) => q.params).find((q) => q.cc === 12), home = pages.find((q) => q.params.includes(bar)); assert.equal(readParam(home.receive(u8([0xb0, 12, 0x50]), u8(x.g.objectData[home.key]), x.g.ctx), bar), 5); }
    let got = null; const play = buildNow('Panel'); for (const m of M.dump(16, 7, play)) got = o.receive(m, d0, x.g.ctx) ?? got; assert.equal(o.name(got), 'Panel');
    assert.equal(o.receive(u8([0xc0, 5]), d0, x.g.ctx), null); assert.equal(o.badge(x.g).kind, 'warn');
  });

  test(`${name}: files and complete dump`, () => {
    const ctx = { deviceId: 16 }, now = buildNow('One'), sys = initSettings(), x = device(), panel = x.sim.panel();
    assert.deepEqual((five ? [7, 2] : [7, 8, 10]).map(M.count), sizes); assert.equal(M.dump(16, 7, now)[0][4], model);
    const items = def.libraryItems(panel), of = (k) => items.filter((i) => i.object === k).length;
    assert.equal(of('settings'), 1); assert.equal(of(stored), five ? 101 : name === 'XK-7' ? 3 : 2); assert.ok(items.some((i) => i.name === 'Three Bars'));
    assert.equal(def.libraryItems(M.dump(16, 7, now).slice(1)).length, 0, 'incomplete: nothing');
    for (const o of pages) { const d = u8(o.init()); eq(o.fromSyx(o.toSyx(d, ctx)), d, o.key); }
    eq(obj('settings').fromSyx(obj('settings').toSyx(sys, ctx)), sys);
    if (five) return;
    const first = panel.filter((m) => m[6] !== 10); assert.ok(stepComplete(def.fullDump[0], first)); assert.ok(!stepComplete(def.fullDump[0], first.slice(0, sizes[0]))); assert.ok(stepComplete(def.fullDump[1], panel.filter((m) => m[6] === 10)));
  });

  test(`${name}: what must not go out`, () => {
    const m = (...b) => u8([0xf0, ...b, 0xf7]), own = (...b) => m(0x55, 16, 0x10, model, ...b);
    for (const b of [own(0x12, five ? 8 : 2), own(0x12, 1), own(0x12, 0x20), own(0x0f), own(0x10, 1), own(0x14, 7, 3, 0, 5), own(0x13, 0), m(0x7e, 0x7f, 9, 1), m(0x7f, 0x7f, 9, 1), m(0x55, 16, 0x10, 0x1f, 0x12, 7), m(0x41, 0x10, 0x42, 0x12, 0x40, 0, 0x7f, 0, 0x41)]) assert.ok(def.neverSend(b), [...b].map((q) => q.toString(16)).join(' '));
    for (const b of [own(0x12, 7), own(0x12, five ? 2 : 10), m(0x7e, 0x7f, 6, 1), u8([0x90, 60, 100])]) assert.equal(def.neverSend(b), null);
    const p = u8(M.dump(16, 7, buildNow('A'))[0]); assert.equal(def.neverSend(p), null); p[20] ^= 1; assert.ok(def.neverSend(p), 'a damaged packet');
    assert.ok(def.unitSetup.length >= 4); assert.ok(!def.objects.some((o) => /factory reset|initiali[sz]e/i.test(JSON.stringify(o.actions ?? []))));
  });

  test(`${name}: to the Head Library and back`, () => {
    for (const o of pages) {
      const d = u8(o.init()); o.nameField.set(d, 'Mine'); const p = o.params.find((q) => !q.readOnly && q.size === 1 && !q.relayout); writeParam(d, p, valuesOf(p, d).at(-1));
      const c = JSON.parse(JSON.stringify(o.toCommon(d))), b = o.fromCommon(c); eq(b.data ?? b, d, o.key);
      const other = { model: c.model, kind: 'patch', name: 'Elsewhere', osc: [{ on: true, wave: 'saw', coarse: 0, fine: 0, level: 1 }], filter: { type: 'lpf', slope: 24, cutoff: 0.5, resonance: 0.2 }, amp: { env: { attack: 0.1, decay: 0.2, sustain: 0.8, release: 0.3 } } }, r = o.fromCommon(other);
      assert.equal(r.data.length, o.size); if (PAGES.find((q) => q.key === o.key).common) { assert.equal(o.name(r.data), 'Elsewhere'); assert.ok(r.report.mapped.length + r.report.approximated.length); }
      for (const q of o.params) if (q.options && q.type === undefined) assert.ok(q.options.some(([v]) => v === readParam(r.data, q)), `${o.key} ${q.key}`);
    }
  });
}

test('SK PRO: a waveform number above 127 goes as a packet, a changed patch number is read again', async () => {
  const { M, buildNow, stateOf } = skpro._test, o = skpro.objects.find((q) => q.key === 'piano'), p = o.params.find((q) => q.label === 'Waveform number'), ctx = { deviceId: 16, data: {}, loaded: new Set() };
  const d = u8(o.init()); stateOf(ctx).now = buildNow('Any'); writeParam(d, p, 200);
  const m = o.sendParam(p, 200, d, ctx), at = 474 + p.offset; assert.equal(m.length, 2); assert.ok(m.every(M.isPacket)); assert.equal(M.parse(m[0]).data[at & 63], 200); assert.equal(M.parse(m[1]).n, 22);
  assert.ok(M.isSet(o.sendParam(p, 127, d, ctx)));
  const mid = skpro.objects.find((q) => q.key === 'settings'), q = mid.params.find((x) => x.label === 'Mid Q'), s = u8(mid.init()); ctx.loaded.add('settings'); writeParam(s, q, 40);
  const l = mid.sendParam(q, 40, s, ctx); assert.ok(M.isSet(l[0])); assert.equal(M.parse(l[1]).data[q.offset & 63], 40);
});

test('XK-5: Store writes the patch, what plays and the last packet, nothing else; the last packet leaves what plays as it is', async () => {
  const { M, refresh, stateOf } = xk5._test, sim = xk5.simulate(), sent = [], subs = new Set(), g = { demo: true, objectData: {}, loadedKeys: new Set(), emit() {}, setBusy() {}, sleep: () => Promise.resolve() };
  g.ctx = { deviceId: 16, loaded: g.loadedKeys, data: g.objectData }; g.setObjectData = (k, d) => { g.objectData[k] = u8(d); g.loadedKeys.add(k); };
  const out = (b) => { sent.push(u8(b)); sim.handle(b).forEach((m) => queueMicrotask(() => [...subs].forEach((cb) => cb(u8(m))))); };
  g.client = { send: async (b) => out(b) }; g.transport = { on: (_e, cb) => { subs.add(cb); return () => subs.delete(cb); } };
  g.transport.on('sysex', (raw) => { const a = xk5.answer(raw, g.ctx); if (a) out(a); });
  const said = [], asked = [], api = { g, ctx: g.ctx, toast: (t) => said.push(t), confirm: async (_t, words) => { asked.push(words); return true; } };
  await refresh(api);
  for (const [key, at] of [['patch', [[0x20 + 7 * 0x9c, 0x9c]]], ['lower', [[0x3d10 + 7 * 0x3e, 0x3e], [0x5548 + 7 * 0x20, 0x20]]]]) {
    const o = xk5.objects.find((q) => q.key === key), d = u8(g.objectData[key]); o.nameField.set(d, 'Stored'); d[d.length - 3] ^= 1; d[20] ^= 1;
    for (const m of [].concat(o.sendAll.build(d, g.ctx))) out(m); g.setObjectData(key, d);
    const before = u8(sim.state.memory), plays = u8(sim.state.now); sent.length = 0;
    assert.match(o.slots.storeQuestion(key === 'lower' ? 2 : 0, 7, g.ctx), /U07/); assert.equal(o.slots.store(key === 'lower' ? 2 : 0, 7, g.ctx, d), null); await o.slots.stored(api, key === 'lower' ? 2 : 0, 7, d);
    const packets = sent.filter(M.isPacket).map(M.parse); assert.ok(packets.length < 32 && packets.every((p) => p.kind === 2)); assert.equal(packets.at(-1).n, 4372);
    const inside = (i) => at.some(([a, n]) => i >= a && i < a + n) || (i >= 0x348c2 && i < 0x34ddc);
    sim.state.memory.forEach((v, i) => { if (v !== before[i]) assert.ok(inside(i), i.toString(16)); });
    let k = 0; for (const [a, n] of at) { eq(sim.state.memory.slice(a, a + n), d.slice(k, k + n)); k += n; }
    eq(sim.state.now, plays, 'what plays'); assert.equal(o.slots.names(key === 'lower' ? 2 : 0, g.ctx)[7], 'Stored');
  }
  // the page of the whole memory: Replace everything keeps settings and what plays, Put back brings the old one
  const memory = xk5.objects.find((q) => q.key === 'memory'), old = u8(sim.state.memory), plays = u8(sim.state.now), mine = u8(await memory.fetch(api)); eq(mine, old);
  for (let i = 0; i < 9; i++) mine[0x20 + 3 * 0x9c + i] = 'Elsewhere'.charCodeAt(i);
  g.loadedKeys.add('memory'); await memory.actions[0].run({ ...api, data: mine }); assert.match(asked[0], /replaces all user patches/);
  assert.equal(sim.state.memory[0x20 + 3 * 0x9c], 69); eq(sim.state.now, plays);
  assert.ok(memory.actions[1].available(g)); await memory.actions[1].run(api); eq(sim.state.memory, old);
  // Get stored set: the page shows set U2 of the memory, nothing is sent
  for (const o of xk5.objects.filter((q) => q.key.startsWith('custom-'))) {
    const action = o.actions.find((a) => a.label === 'Get stored set'), data = [], form = (_t, [f]) => { assert.equal(f.options.length, o.key === 'custom-cabinet' ? 8 : 3); return { k: '1' }; };
    sent.length = 0; await action.run({ ...api, form, setData: (d) => data.push(u8(d)), refresh() {} }); assert.equal(sent.filter((m) => !M.isAsk(m) && !M.isAck(m)).length, 0);
    assert.equal(data.length, 1); assert.equal(data[0].length, o.size); for (const f of [o.nameField ?? []].flat()) assert.equal(f.get(data[0]), 'Init');
    data.length = 0; await action.run({ ...api, form: () => null, setData: (d) => data.push(d) }); assert.equal(data.length, 0);
  }
  assert.ok(sent.every((m) => !xk5.neverSend(m))); assert.ok(xk5.sendQuestion(M.dump(16, 2, old).slice(0, 1))); assert.equal(xk5.sendQuestion(M.dump(16, 7, plays)), null);
  clearTimeout(stateOf(g).after);
});
