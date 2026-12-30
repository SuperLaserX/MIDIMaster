// The Hammond SK1 / SK2 and SKX editors (js/devices/defs/hammond-sk1.js, hammond-skx.js) with their demo units: messages, parameters,
// reading, storing, files, translator, and what must never go out. Against the units' own OS: hammond-sk-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import sk1 from '../js/devices/defs/hammond-sk1.js';
import skx from '../js/devices/defs/hammond-skx.js';
import { stateOf, same } from '../js/devices/defs/hammond-packets.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { stepComplete } from '../js/devices/generic/fulldump.js';

const u8 = (x) => Uint8Array.from(x), eq = (a, b, what) => assert.ok(same(u8(a), u8(b)), what);
const valuesOf = (p, d) => { const q = p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p; if (q.options) return q.options.map(([v]) => v); const r = paramRange(q, d); return [r.min, r.max]; };
const typeOf = (p) => (/@/.test(p.key) ? [`${p.id.slice(0, 2)}.5`, Number(p.key.split('@')[1])] : null);

for (const [name, def] of [['SK1 / SK2', sk1], ['SKX', skx]]) {
  const { M, P, T } = def._test, X = M.M, { KIND } = M, two = name === 'SKX', obj = (key) => def.objects.find((o) => o.key === key);
  const INSTRUMENT_IDS = new Set(P.INSTRUMENT.flat());

  /** g and api with the demo unit behind them. */
  function device({ confirm = () => true } = {}) {
    const sim = def.simulate(), sent = [], said = [], asked = [], subs = new Set(), g = { demo: true, objectData: {}, loadedKeys: new Set(), emit() {}, setBusy() {} };
    g.ctx = { deviceId: 16, loaded: g.loadedKeys, data: g.objectData };
    g.setObjectData = (k, d) => { g.objectData[k] = u8(d); g.loadedKeys.add(k); };
    const out = (b) => { sent.push(u8(b)); sim.handle(b).forEach((m) => queueMicrotask(() => [...subs].forEach((cb) => cb(u8(m))))); };
    g.client = { send: async (b) => out(b) };
    g.transport = { sim, on: (_e, cb) => { subs.add(cb); return () => subs.delete(cb); } };
    g.transport.on('sysex', (raw) => { const a = def.answer(raw, g.ctx); if (a) out(a); });
    const api = { g, ctx: g.ctx, confirm: async (...a) => { asked.push(a); return confirm(...a); }, toast: (t) => said.push(t), refresh() {}, send: (o) => { const l = !o ? [] : Array.isArray(o) ? o : [o]; l.forEach(out); } };
    return { sim, g, api, sent, said, asked, st: stateOf(g), live: { patch: () => M.nowPatch(sim.state.now), cabinet: () => M.nowCabinet(sim.state.now), settings: () => sim.state.settings } };
  }
  const page = (x, key) => Object.defineProperties({ ...x.api }, { data: { get: () => x.g.objectData[key] } });
  const heldBack = (x) => x.sent.filter((m) => X.isPacket(m) && ((two && m[6] === KIND.NOW) || (two && m[6] === KIND.ALL && ((m[7] << 7) | m[8]) > 468)));

  test(`${name}: every parameter reads back what is written and touches no other; every byte has a name or is kept`, () => {
    const kept = { patch: P.PATCH_HIDDEN, cabinet: [P.offsetOf('1E.17')], wheels: [], settings: P.SETTINGS_HIDDEN }, named = { patch: [M.NAME_AT, M.NAME], cabinet: [0, 10], wheels: [0, 11], settings: [0, 0] };
    for (const key of Object.keys(kept)) {
      const o = obj(key), ps = o.params, seen = new Map();
      assert.equal(new Set(ps.map((p) => p.key)).size, ps.length);
      assert.deepEqual([...new Set(o.layout.map((x) => x.group))].sort(), [...new Set(ps.map((p) => p.group))].sort(), key);
      for (const p of ps) {
        const type = typeOf(p), d = o.init();
        for (let i = 0; i < (p.size || 1); i++) { assert.ok(type || !seen.has(p.offset + i), `${key} ${p.key} shares a byte with ${seen.get(p.offset + i)}`); seen.set(p.offset + i, p.key); }
        if (type) d[P.offsetOf(type[0])] = type[1];
        const before = u8(d);
        assert.ok(valuesOf(p, d).includes(readParam(d, p)) || !p.options || type, `${key} ${p.key}: init ${readParam(d, p)} is in the list`);
        for (const v of valuesOf(p, d)) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); assert.ok(formatParam(p, v, d)); }
        before.forEach((x, i) => { if (i < p.offset || i >= p.offset + (p.size || 1)) assert.equal(d[i], x); });
      }
      for (const at of kept[key]) { assert.ok(!seen.has(at), `${key} ${at}`); seen.set(at, 'kept'); }
      for (let i = 0; i < named[key][1]; i++) seen.set(named[key][0] + i, 'name');
      assert.deepEqual(M.upTo(o.size).filter((i) => !seen.has(i)).map((i) => i.toString(16)), [], key);
    }
  });

  test(`${name}: live: every change reaches the demo unit as it is shown here`, async () => {
    const x = device();
    await def._test.refresh(x.api);
    for (const key of ['patch', 'settings', 'cabinet']) {
      const o = obj(key);
      for (const p of o.params.filter((q) => !q.readOnly && !INSTRUMENT_IDS.has(q.id) && (key !== 'cabinet' || P.LIVE.has(q.id)))) {
        const d0 = u8(x.live[key]()), type = typeOf(p);
        if (type) { const t = o.params.find((q) => q.key === type[0]); if (readParam(d0, t) !== type[1]) { writeParam(d0, t, type[1]); x.api.send(o.sendParam(t, type[1], d0, x.g.ctx)); t.after(d0, type[1], x.g.ctx); } }
        const start = readParam(x.live[key](), p), all = valuesOf(p, x.live[key]());
        for (const v of [all[0], all.at(-1), start]) {
          const d = u8(x.live[key]());
          writeParam(d, p, v);
          x.api.send(o.sendParam(p, v, d, x.g.ctx));
          p.after?.(d, v, x.g.ctx);
          eq(x.live[key](), d, `${key} ${p.key} ${v}`);
        }
        x.g.loadedKeys.add('settings');
      }
    }
    const o = obj('patch'), d = u8(x.live.patch());
    assert.equal(o.warning(x.g.ctx), null);
    o.nameField.set(d, 'New name'); x.api.send(o.nameField.send(d, x.g.ctx)); eq(x.live.patch(), d, 'patch name');
    // an instrument: the unit sets values around it. They are read again; the SKX, slow to read, gets them back at once
    for (const [group, number] of P.INSTRUMENT) {
      const g0 = o.params.find((q) => q.id === group), n0 = o.params.find((q) => q.id === number), e = u8(x.live.patch());
      e[P.offsetOf(group.replace('.6', '.3'))] = 5; x.sim.state.now.set(e, M.NOW.patch);
      writeParam(e, g0, 1); x.api.send(o.sendParam(g0, 1, e, x.g.ctx)); g0.after(e);
      writeParam(e, n0, 2); x.api.send(o.sendParam(n0, 2, e, x.g.ctx));
      await new Promise((r) => setTimeout(r, 200));
      if (M.LIVE_AT) { eq(x.live.patch(), e); continue; }
      eq(x.g.objectData.patch, x.live.patch()); assert.equal(x.live.patch()[n0.offset], 2); assert.equal(x.live.patch()[g0.offset], 1); assert.equal(x.g.objectData.patch[P.offsetOf(group.replace('.6', '.3'))], 0);
    }
    assert.equal(heldBack(x).length, 0); assert.equal(x.sim.state.broken, false);
  });

  test(`${name}: before a read all of a patch goes value by value, settings with neighbours do not`, () => {
    const x = device();
    x.st.api = x.api;
    const w = obj('patch'), s = obj('settings'), p = s.params.find((q) => !P.LIVE.has(q.id) && !q.readOnly);
    assert.equal(w.warning(x.g.ctx), null); assert.ok(w.nameField.send(w.init(), x.g.ctx)); assert.equal(s.sendParam(p, 1, s.init(), x.g.ctx), null);
    assert.equal(x.said.length, 1); assert.equal(x.sent.length, 0);
    const d = T.initPatch('Any', { '00.12': 3, '07.9': -9, '09.5': 7, '09.8': 90, '0A.1': 9 });
    x.api.send(w.sendAll.build(d, x.g.ctx));
    assert.ok(!x.sent.some(X.isPacket));
    const got = u8(x.live.patch()); P.PATCH_HIDDEN.forEach((i) => { got[i] = d[i]; });
    eq(got, d);
  });

  test(`${name}: reading, Edit, Store: only the wanted bytes change`, async () => {
    const x = device(), slots = obj('patch').slots, before = u8(x.sim.state.store);
    const a = await obj('patch').fetch(x.api); assert.equal(M.patchName(a), 'Three Bars');
    assert.equal((await obj('settings').fetch(x.api))[P.offsetOf('21.6')], 16);
    const d = await slots.fetch(x.api, 0, 3); assert.equal(M.patchName(d), 'Dirty'); eq(x.live.patch(), d);
    assert.equal(M.patchName(await slots.fetch(x.api, 1, 1)), 'Dark'); assert.equal(M.patchName(await slots.fetch(x.api, 1, 99)), 'Preset 100'); assert.equal(slots.writable(1), false);
    const e = T.initPatch('Stored', { '00.12': 3, '02.10': 1 });
    x.sent.length = 0;
    assert.equal(slots.store(0, 99, x.g.ctx, e), null); assert.equal(await slots.stored(x.api, 0, 99, e), true);
    const want = u8(before), now = u8(x.sim.state.now); want.set(e, M.AT.patch(99)); eq(x.sim.state.store.slice(0, M.STORED), want.slice(0, M.STORED)); eq(x.sim.state.now, now, 'what plays stays');
    assert.ok(x.sent.filter(X.isPacket).length <= 5);
    const cab = T.initCabinet('My box'), set = T.initWheels(2, 'My set'); cab[P.offsetOf('1E.17')] = 7; set[11 + 5] = 256 - 7;
    for (const [key, b, i, data, at, bytes] of [['cabinet', 0, 7, cab, M.AT.cabinet(7), cab], ['wheels', 2, 4, set, M.AT.wheels(2, 4), set.slice(1)]]) {
      obj(key).slots.store(b, i, x.g.ctx, data);
      assert.equal(await obj(key).slots.stored(x.api, b, i, data), true); want.set(bytes, at); eq(x.sim.state.store.slice(0, M.STORED), want.slice(0, M.STORED), key);
    }
    eq(x.live.cabinet(), cab);
    assert.equal(heldBack(x).length, 0); assert.equal(x.sim.state.broken, false);
    const shut = device(); shut.sim.state.settings[P.offsetOf('20.5')] = 0;
    await assert.rejects(slots.stored(shut.api, 0, 1, d), /RECV\.DUMP/); eq(shut.sim.state.store, before);
    const other = device(); other.sim.state.store[0] = 0;
    await assert.rejects(slots.stored(other.api, 0, 1, d), /not the memory/); assert.equal(other.sent.filter(X.isPacket).length, 0);
  });

  test(`${name}: without a channel Edit reads the memory and sends the patch`, async () => {
    const x = device(), slots = obj('patch').slots;
    x.sim.state.settings[P.offsetOf('21.3')] = 16;
    const e = await slots.fetch(x.api, 0, 4), got = u8(x.live.patch()); P.PATCH_HIDDEN.forEach((i) => { got[i] = e[i]; });
    assert.equal(M.patchName(e), 'Flutes'); eq(got, e, 'it plays what is shown');
    assert.deepEqual(slots.names(0, x.g.ctx).slice(0, 2), ['Three Bars', 'Full Organ']);
    await assert.rejects(slots.fetch(x.api, 1, 0), /receive channel/);
    assert.equal(heldBack(x).length, 0);
  });

  test(`${name}: what goes by NRPN only needs MIDI IN on SEQUENCE and a receive channel; the page says so`, async () => {
    const x = device(), cab = obj('cabinet'), p = cab.params.find((q) => q.id === '1E.2'), d = cab.init(); x.st.api = x.api; d[p.offset] = 11;
    await def._test.refresh(x.api); x.sent.length = 0;
    x.api.send(cab.sendParam(p, 11, d, x.g.ctx)); assert.equal(x.live.cabinet()[p.offset], 11); assert.deepEqual(x.sent.map((m) => [...m]), [[0xb0, 99, 2], [0xb0, 98, 6], [0xb0, 6, 11]]);
    for (const [id, v] of [['20.1', 1], ['21.3', 16], ['20.3', 0]]) {
      const s = u8(x.g.objectData.settings), at = P.offsetOf(id), was = s[at]; s[at] = v; x.g.setObjectData('settings', s); x.said.length = 0;
      assert.equal(cab.sendParam(p, 12, d, x.g.ctx), null, id); assert.match(x.said[0], /SEQUENCE/); s[at] = was; x.g.setObjectData('settings', s);
    }
    x.sim.state.settings[P.offsetOf('20.1')] = 0; x.g.loadedKeys.clear(); x.st.got = {};
    await assert.rejects(obj('patch').slots.fetch(x.api, 1, 0), /SEQUENCE/);
    assert.equal(M.patchName(await obj('patch').slots.fetch(x.api, 0, 4)), 'Flutes'); assert.equal(M.patchName(x.live.patch()), 'Flutes');
  });

  test(`${name}: the whole memory: read, replace after a question, put back; settings and what plays stay`, async () => {
    const x = device(), memory = obj('memory');
    x.g.setObjectData('memory', await memory.fetch(x.api));
    const m = u8(x.g.objectData.memory), settings = u8(x.live.settings()); assert.ok(M.isMemory(m));
    M.putText(m, M.AT.patch(99) + M.NAME_AT, 'LAST', M.NAME); m.fill(0x5a, M.STORED); x.g.setObjectData('memory', m);
    await memory.actions[0].run(page(x, 'memory'));
    assert.equal(x.asked.length, 1); assert.equal(M.patchName(M.patchOf(x.sim.state.store, 99)), 'LAST');
    await memory.actions[1].run(page(x, 'memory'));
    assert.equal(M.patchName(M.patchOf(x.sim.state.store, 99)), 'Init'); eq(x.live.settings(), settings);
    assert.equal(heldBack(x).length, 0); assert.equal(x.sim.state.broken, false);
    const no = device({ confirm: () => false }); no.g.setObjectData('memory', m);
    await memory.actions[0].run(page(no, 'memory')); assert.equal(no.sent.length, 0);
  });

  test(`${name}: what must not go out, on every path`, async () => {
    const m = (...b) => u8([0xf0, ...b, 0xf7]), own = (...b) => m(0x55, 16, 0x10, M.M.isOwn(m(0x55, 16, 0x10, 0x1f, 0x12, 2)) ? 0x1f : 0x23, ...b);
    for (const b of [own(0x12, 8), own(0x12, 0x20), own(0x0f), own(0x14, 2, 5, 0, 0), own(0x14, 2, 6, 0, 0), m(0x42, 0x12, 0x40, 0, 0x7f, 0), m(0x41, 0x10, 0x42, 0x12, 0x40, 0, 0x7f, 0, 0x41), m(0x7e, 0x7f, 9, 1), m(0x55, 16, 0x10, 0x20, 0x12, 2)]) assert.ok(def.neverSend(b), Array.from(b).join(' '));
    for (const b of [own(0x12, 2), own(0x12, 7), own(0x12, 9), own(0x12, 10), own(0x13, 0, 9, 0, 1), m(0x7e, 0x7f, 6, 1), u8([0x90, 60, 100])]) assert.equal(def.neverSend(b), null);
    const all = X.dump(16, KIND.ALL, T.initMemory()), left = all.filter((x) => def.skipOnSend(x)).length;
    assert.equal(all.length, two ? 505 : 468); assert.equal(left, two ? 36 : 0);
    assert.match(def.sendQuestion(all).text, two ? /left out/ : /settings are replaced too/);
    const d = T.initPatch('One', { '00.12': 5 }), file = obj('patch').toSyx(d, { deviceId: 16 }), x = device();
    assert.equal(def.libraryItems(file)[0].name, 'One'); eq(obj('patch').fromSyx(file), d);
    if (!two) return;
    // the SKX: a file with the sound that plays leaves as single values
    assert.ok(def.neverSend(file[0])); assert.match(def.libraryItems(all)[0].label, /left out/);
    const msgs = def.tidySend([own(0x12, 7), ...file, u8([0x90, 60, 0])], x.g.ctx);
    assert.ok(!msgs.some((q) => X.isPacket(q) && q[6] === KIND.NOW)); assert.equal(msgs[0][5], 0x12); assert.equal(msgs.at(-1)[0], 0x90);
    x.api.send(msgs); const got = u8(x.live.patch()); P.PATCH_HIDDEN.forEach((i) => { got[i] = d[i]; }); assert.deepEqual(got, d); assert.equal(x.sim.state.broken, false);
    await assert.rejects(M.L.send(x.api, KIND.ALL, [[469, new Uint8Array(64)]]), /cannot be written safely/);
  });

  test(`${name}: files: a memory splits into its pieces, and goes back as it came`, () => {
    const m = T.initMemory(), msgs = X.dump(16, KIND.ALL, m);
    eq(obj('memory').fromSyx(msgs), m);
    const items = def.libraryItems(msgs), n = (k) => items.filter((i) => i.object === k).length;
    assert.deepEqual([n('memory'), n('patch'), n('cabinet'), n('wheels')], M.LIVE_AT ? [1, 101, 9, 15] : [1, 100, 8, 15]); // the SKX's memory also holds what plays
    assert.equal(def.libraryItems(msgs.slice(1)).length, 0, 'incomplete: nothing');
    obj('wheels').target.set(0);
    for (const key of ['cabinet', 'wheels', 'settings']) { const o = obj(key), v = o.init(); eq(o.fromSyx(o.toSyx(v, { deviceId: 16 })), v, key); }
    assert.ok(stepComplete(def.fullDump[0], msgs)); assert.ok(!stepComplete(def.fullDump[0], msgs.slice(0, 300)));
    const x = device(), panel = x.sim.panel(), got = def.libraryItems(panel);
    assert.deepEqual(got.map((i) => i.object), M.LIVE_AT ? ['settings'] : ['patch', 'cabinet', 'settings']); // the SKX sends the start of its stored sounds instead of what plays
    let d = null; for (const r of panel) d = obj('patch').receive(r, obj('patch').init(), x.g.ctx) ?? d; if (M.LIVE_AT) assert.equal(d, null); else eq(d, x.live.patch(), 'TEMPORARY DUMP');
  });

  test(`${name}: to the Head Library and back`, () => {
    const d = T.initPatch('Mine', { '00.12': 6, '03.0': 1, '08.4': 1, '08.6': 5 }), o = obj('patch'), c = o.toCommon(d), back = o.fromCommon(c);
    const e = back?.data ?? back; for (const id of ['00.12', '03.0', '08.4', '08.6']) assert.equal(e[P.offsetOf(id)], d[P.offsetOf(id)], id);
    for (const key of ['cabinet', 'wheels', 'memory']) { const q = obj(key), v = q.init(), b = q.fromCommon(q.toCommon(v)); eq(b?.data ?? b, v, key); }
  });
}
