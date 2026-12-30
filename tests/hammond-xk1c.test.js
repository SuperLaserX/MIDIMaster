// The Hammond XK-1c editor (js/devices/defs/hammond-xk1c.js): messages, parameters, reading and storing with the demo unit,
// panel changes, files, translator, and the packet that must never go out. Against the unit's own OS: hammond-xk1c-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/hammond-xk1c.js';
import { M } from '../js/devices/defs/hammond-xk1c-memory.js';
import { P } from '../js/devices/defs/hammond-xk1c-params.js';
import { T } from '../js/devices/defs/hammond-xk1c-translate.js';
import { stateOf, same } from '../js/devices/defs/hammond-packets.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { stepComplete } from '../js/devices/generic/fulldump.js';

const X = M.M, { KIND } = M, obj = (key) => def.objects.find((o) => o.key === key), u8 = (x) => Uint8Array.from(x), eq = (a, b, what) => assert.ok(same(u8(a), u8(b)), what);

/** g and api with the demo unit behind them. change(reply) edits its answers. */
function device({ confirm = () => true, change = (r) => r } = {}) {
  const sim = def.simulate(), sent = [], said = [], asked = [], subs = new Set(), g = { demo: true, objectData: {}, loadedKeys: new Set(), emit() {}, setBusy() {} };
  g.ctx = { deviceId: 16, loaded: g.loadedKeys, data: g.objectData };
  g.setObjectData = (k, d) => { g.objectData[k] = u8(d); g.loadedKeys.add(k); };
  const give = (m) => queueMicrotask(() => { const r = change(u8(m)); if (r) [...subs].forEach((cb) => cb(r)); });
  const out = (b) => { sent.push(u8(b)); sim.handle(b).forEach(give); };
  g.client = { send: async (b) => out(b) };
  g.transport = { sim, on: (_e, cb) => { subs.add(cb); return () => subs.delete(cb); } };
  g.transport.on('sysex', (raw) => { const a = def.answer(raw, g.ctx); if (a) out(a); }); // as module.js
  const api = { g, ctx: g.ctx, confirm: async (...a) => { asked.push(a); return confirm(...a); }, toast: (t) => said.push(t), refresh() {}, send: (o) => { const l = !o ? [] : Array.isArray(o) ? o : [o]; l.forEach(out); } };
  return { sim, g, api, sent, said, asked, st: stateOf(g), live: { patch: () => M.nowPatch(sim.state.now), cabinet: () => M.nowCabinet(sim.state.now), wheels: () => M.nowWheels(sim.state.now, 0), pipes: () => M.cut(sim.state.now, M.NOW.pipes, obj('pipes').size), settings: () => sim.state.settings } };
}
const page = (x, key) => Object.defineProperties({ ...x.api }, { data: { get: () => x.g.objectData[key] } });
const valuesOf = (p, d) => { const q = p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p; if (q.options) return q.options.map(([v]) => v); const r = paramRange(q, d); return [r.min, r.max]; };
const lasts = (x) => x.sent.filter(def._test.isLast);

test('every parameter reads back what is written and touches no other; every byte has a name or is kept', () => {
  const kept = { patch: P.PATCH_HIDDEN, cabinet: [], wheels: [], pipes: [], settings: P.SETTINGS_HIDDEN }, named = { patch: [M.NAME_AT, M.NAME], cabinet: [0, 10], wheels: [0, 11], pipes: [0, 0], settings: [0, 0] };
  for (const key of Object.keys(kept)) {
    const o = obj(key), ps = o.params, seen = new Map(), effect = (p) => /@/.test(p.key);
    assert.equal(new Set(ps.map((p) => p.key)).size, ps.length);
    assert.deepEqual([...new Set(o.layout.map((x) => x.group))].sort(), [...new Set(ps.map((p) => p.group))].sort(), key);
    for (const p of ps) {
      for (let i = 0; i < (p.size || 1); i++) { assert.ok(effect(p) || !seen.has(p.offset + i), `${key} ${p.key} shares a byte with ${seen.get(p.offset + i)}`); seen.set(p.offset + i, p.key); }
      const d = o.init();
      if (effect(p)) d[P.offsetOf('09.5')] = Number(p.key.split('@')[1]);
      const before = u8(d);
      assert.ok(valuesOf(p, d).includes(readParam(d, p)) || !p.options || effect(p), `${key} ${p.key}: init ${readParam(d, p)} is in the list`);
      for (const v of valuesOf(p, d)) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); assert.ok(formatParam(p, v, d)); }
      before.forEach((x, i) => { if (i < p.offset || i >= p.offset + (p.size || 1)) assert.equal(d[i], x); });
    }
    for (const at of kept[key]) { assert.ok(!seen.has(at), `${key} ${at}`); seen.set(at, 'kept'); }
    for (let i = 0; i < named[key][1]; i++) seen.set(named[key][0] + i, 'name');
    assert.deepEqual(M.upTo(o.size).filter((i) => !seen.has(i)).map((i) => i.toString(16)), [], key);
  }
});

test('live: every change reaches the demo unit as it is shown here', async () => {
  const x = device();
  await def._test.refresh(x.api);
  for (const key of ['patch', 'pipes', 'settings', 'cabinet']) {
    const o = obj(key);
    for (const p of o.params.filter((q) => !q.readOnly && (key !== 'cabinet' || P.LIVE.has(q.id)))) {
      const d0 = u8(x.live[key]());
      if (/@/.test(p.key)) { const t = o.params.find((q) => q.key === '09.5'), n = Number(p.key.split('@')[1]); if (readParam(d0, t) !== n) { writeParam(d0, t, n); x.api.send(o.sendParam(t, n, d0, x.g.ctx)); t.after(d0, n, x.g.ctx); } }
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
  assert.equal(lasts(x).length, 0);
});

test('nothing that needs its neighbours goes out before a read; a patch then goes value by value', () => {
  const x = device();
  x.st.api = x.api;
  const w = obj('patch'), s = obj('settings'), p = s.params.find((q) => !P.LIVE.has(q.id) && !q.readOnly);
  assert.match(w.warning(x.g.ctx), /^Read the unit first/); assert.equal(w.nameField.send(w.init(), x.g.ctx), null); assert.equal(s.sendParam(p, 1, s.init(), x.g.ctx), null);
  assert.equal(x.said.length, 2); assert.equal(x.sent.length, 0);
  const d = T.initPatch('Any', { '00.12': 3, '07.9': 0, '09.5': 7, '09.8': 90, '0A.1': 9 });
  x.api.send(obj('patch').sendAll.build(d, x.g.ctx));
  assert.ok(!x.sent.some(X.isPacket));
  const got = M.putText(x.live.patch(), M.NAME_AT, 'Any', M.NAME); P.PATCH_HIDDEN.forEach((i) => { got[i] = d[i]; });
  eq(got, d);
});

test('reading what plays now: one dump for all pages; a damaged one is heard to its end and refused', async () => {
  const x = device();
  const [a, , c, , s] = await Promise.all(['patch', 'cabinet', 'wheels', 'pipes', 'settings'].map((k) => obj(k).fetch(x.api)));
  assert.equal(M.patchName(a), 'Three Bars'); assert.equal(M.wheelsName(c), 'Set 1'); assert.equal(s[P.offsetOf('21.6')], 16);
  assert.deepEqual(x.sent.filter(X.isAsk).map((m) => m[6]).sort((q, r) => q - r), [KIND.NOW, KIND.GLOBAL, KIND.SYSTEM]);
  assert.ok(x.sent.filter(X.isAck).every((m) => m[7] === 0), 'never another word than "taken"');
  let hit = 0;
  const y = device({ change: (m) => { if (X.isPacket(m) && X.parse(m).n === 3 && !hit++) m[20] ^= 1; return m; } });
  await assert.rejects(obj('cabinet').fetch(y.api), /damaged/);
  assert.equal(y.sent.filter(X.isAck).length, 28); assert.equal(y.sim.state.sending, null);
  assert.equal(M.cabinetName(await obj('cabinet').fetch(y.api)), 'Cabinet 1');
});

test('Edit chooses the patch and reads it; without a channel it reads the memory and sends the patch', async () => {
  const x = device(), slots = obj('patch').slots;
  const d = await slots.fetch(x.api, 0, 3);
  assert.equal(M.patchName(d), 'Dirty'); eq(x.live.patch(), d);
  assert.ok(x.sent.some((m) => m[0] === 0xc0 && m[1] === 3));
  assert.equal(M.patchName(await slots.fetch(x.api, 1, 1)), 'Dark'); assert.equal(M.patchName(await slots.fetch(x.api, 1, 63)), 'Preset 8-8');
  assert.equal(slots.writable(1), false);
  x.sim.state.settings[P.offsetOf('21.3')] = 16; x.g.loadedKeys.clear(); x.st.got = {};
  const e = await slots.fetch(x.api, 0, 4);
  assert.equal(M.patchName(e), 'Flutes'); eq(x.live.patch(), e, 'it plays what is shown');
  assert.deepEqual(slots.names(0, x.g.ctx).slice(0, 2), ['Three Bars', 'Full Organ']); assert.equal(slots.names(1, x.g.ctx), null);
  await assert.rejects(slots.fetch(x.api, 1, 0), /receive channel/);
  // no channel: a drawbar goes as the packet that holds it
  const p = P.PATCH_PARAMS.find((q) => q.id === '00.12'), n = u8(x.live.patch()); n[p.offset] = 2;
  x.sent.length = 0; x.api.send(obj('patch').sendParam(p, 2, n, x.g.ctx)); eq(x.live.patch(), n); assert.ok(x.sent.every(X.isPacket));
  assert.equal(lasts(x).length, 0);
});

test('Store writes only the packets it must and leaves everything else as it was', async () => {
  const x = device(), slots = obj('patch').slots, before = u8(x.sim.state.store);
  await def._test.refresh(x.api);
  const d = T.initPatch('Stored', { '00.12': 3, '02.10': 1 });
  x.sent.length = 0;
  assert.equal(slots.store(0, 63, x.g.ctx, d), null); assert.equal(await slots.stored(x.api, 0, 63, d), true);
  const want = u8(before); want.set(d, M.AT.patch(63)); eq(x.sim.state.store, want);
  assert.ok(x.sent.filter(X.isPacket).length <= 4);
  const cab = T.initCabinet('My box'), set = T.initWheels(2, 'My set'); cab[P.offsetOf('1E.18')] = 99; set[11 + 5] = 256 - 7;
  for (const [key, b, i, data, at, bytes] of [['cabinet', 0, 7, cab, M.AT.cabinet(7), cab], ['wheels', 2, 4, set, M.AT.wheels(2, 4), set.slice(1)]]) {
    obj(key).slots.store(b, i, x.g.ctx, data);
    assert.equal(await obj(key).slots.stored(x.api, b, i, data), true); want.set(bytes, at); eq(x.sim.state.store, want, key);
  }
  eq(x.live.cabinet(), cab, 'chosen after Store: heard with all its values');
  assert.equal(lasts(x).length, 0); assert.equal(x.sim.state.broken, false);
  const shut = device(); shut.sim.state.settings[P.offsetOf('20.5')] = 0;
  await assert.rejects(slots.stored(shut.api, 0, 1, d), /RECV\.DUMP/); eq(shut.sim.state.store, before);
  const other = device(); other.sim.state.store[0] = 0;
  await assert.rejects(slots.stored(other.api, 0, 1, d), /not the memory/); assert.equal(other.sent.filter(X.isPacket).length, 0);
});

test('the whole memory: read, replace after a question, put back; its last packet never goes out', async () => {
  const x = device(), memory = obj('memory'), api = page(x, 'memory');
  x.g.setObjectData('memory', await memory.fetch(x.api));
  const m = u8(x.g.objectData.memory); assert.ok(M.isMemory(m)); eq(m, x.sim.state.store);
  assert.equal(obj('cabinet').slots.names(0, x.g.ctx)[7], 'Cabinet 8');
  assert.equal(P.PATCH_PARAMS.find((p) => p.id === '08.3').dynamic(null, x.g.ctx).options[7][1], 'U8 Cabinet 8');
  M.putText(m, M.AT.patch(63) + M.NAME_AT, 'LAST', M.NAME); m.fill(0x5a, m.length - 64); x.g.setObjectData('memory', m);
  await memory.actions[0].run(api);
  assert.equal(x.asked.length, 1); assert.equal(M.patchName(M.patchOf(x.sim.state.store, 63)), 'LAST');
  await memory.actions[1].run(api);
  assert.equal(M.patchName(M.patchOf(x.sim.state.store, 63)), 'Init');
  assert.equal(lasts(x).length, 0); assert.equal(x.sim.state.broken, false);
  const blank = device(); blank.g.objectData.memory = T.initMemory(); await memory.actions[0].run(page(blank, 'memory')); assert.equal(blank.sent.length, 0, 'nothing read: nothing replaced');
  const no = device({ confirm: () => false }); no.g.setObjectData('memory', m);
  await memory.actions[0].run(page(no, 'memory')); assert.equal(no.sent.length, 0);
});

test('the last packet of the whole memory is held back on every path', async () => {
  const all = X.dump(16, KIND.ALL, T.initMemory()), last = all.at(-1);
  assert.equal(all.length, 312); assert.ok(def._test.isLast(last)); assert.ok(!def._test.isLast(all.at(-2)));
  // the Branch Library, Restore of a complete dump and the Head Library all send through skipOnSend; the Console through neverSend
  assert.match(def.skipOnSend(last), /last packet/); assert.match(def.neverSend(last), /last packet/);
  assert.equal(all.slice(0, 311).filter((m) => def.skipOnSend(m)).length, 0);
  // also with another device ID, with a wrong sum, and any packet behind it
  const other = u8(last); other[2] = 0; assert.ok(def.skipOnSend(other)); other[20] ^= 1; assert.ok(def.skipOnSend(other)); assert.ok(def.skipOnSend(X.packet(16, KIND.ALL, 400, new Uint8Array(64))));
  // the editor's own link refuses it before anything goes
  const x = device();
  await assert.rejects(M.L.send(x.api, KIND.ALL, [[311, new Uint8Array(64)]]), /cannot be written safely/);
  await assert.rejects(M.L.writePieces(x.api, KIND.ALL, T.initMemory(), [{ at: 100, bytes: [1] }, { at: 311 * 64 + 3, bytes: [1] }]), /cannot be written safely/);
  assert.equal(x.sent.length, 0);
  // files: this editor does not even save it; an ALL DUMP of the unit says so in one line, and asks before it goes
  assert.equal(obj('memory').toSyx(T.initMemory(), { deviceId: 16 }).length, 311);
  const items = def.libraryItems(all); assert.equal(items[0].label, def._test.LAST_LINE); assert.match(items[0].label, /left out/);
  for (const i of items.slice(1)) assert.ok(!i.msgs.some(def._test.isLast), i.key);
  assert.ok(def.sendQuestion(all).text.includes(def._test.LAST_LINE));
  for (const o of def.objects.filter((q) => q.toSyx)) assert.ok(!o.toSyx(o.init(), { deviceId: 16 }).some(def._test.isLast), o.key);
});

test('what the unit must not be sent', () => {
  const m = (...b) => u8([0xf0, ...b, 0xf7]), own = (...b) => m(0x55, 16, 0x10, 0x20, ...b);
  for (const b of [own(0x12, 8), own(0x12, 0x20), own(0x0f), own(0x14, 2, 5, 0, 0), own(0x14, 2, 6, 0, 0), m(0x42, 0x12, 0x40, 0, 0x7f, 0), m(0x41, 0x10, 0x42, 0x12, 0x40, 0, 0x7f, 0, 0x41), m(0x7e, 0x7f, 9, 1), m(0x55, 16, 0x10, 0x19, 0x12, 2)]) assert.ok(def.neverSend(b), Array.from(b).join(' '));
  for (const b of [own(0x12, 2), own(0x12, 7), own(0x12, 9), own(0x12, 10), own(0x13, 0, 9, 0, 1), m(0x7e, 0x7f, 6, 1), u8([0x90, 60, 100])]) assert.equal(def.neverSend(b), null);
});

test('files: a memory splits into its pieces, and goes back as it came', () => {
  const m = T.initMemory(), msgs = X.dump(16, KIND.ALL, m);
  eq(obj('memory').fromSyx(msgs), m); eq(obj('memory').fromSyx(msgs.slice(0, 311)).slice(0, 311 * 64), m.slice(0, 311 * 64));
  const items = def.libraryItems(msgs), n = (k) => items.filter((i) => i.object === k).length;
  assert.deepEqual([n('memory'), n('patch'), n('cabinet'), n('wheels')], [1, 64, 8, 15]);
  assert.equal(def.libraryItems(msgs.slice(1)).length, 0, 'incomplete: nothing');
  const d = T.initPatch('One'), file = obj('patch').toSyx(d, { deviceId: 16 });
  assert.equal(def.libraryItems(file)[0].name, 'One'); eq(obj('patch').fromSyx(file), d); assert.equal(def.sendQuestion(file), null);
  obj('wheels').target.set(0);
  for (const key of ['cabinet', 'wheels', 'pipes', 'settings']) { const o = obj(key), v = o.init(); eq(o.fromSyx(o.toSyx(v, { deviceId: 16 })), v, key); }
  assert.ok(stepComplete(def.fullDump[0], msgs)); assert.ok(!stepComplete(def.fullDump[0], msgs.slice(0, 300)));
});

test('the panel: drawbars, NRPN, a temporary dump and another patch', () => {
  const x = device(), o = obj('patch'), s = obj('settings'), ctx = x.g.ctx, d = o.init();
  const rx = (raw, data = d, ob = o) => ob.receive(u8(raw), data, ctx), get = (n, id) => n[P.offsetOf(id)];
  assert.equal(get(rx([0xb0, 15, 0x50]), '00.15'), 5); assert.equal(get(rx([0xb0, 21, 127]), '01.3'), 8); assert.equal(get(rx([0xb0, 35, 0x20]), '02.11'), 2);
  const nrpn = (group, index, v, ob = o, data = d) => { rx([0xb0, 99, index], data, ob); rx([0xb0, 98, group], data, ob); return rx([0xb0, 6, v], data, ob); };
  assert.equal(get(nrpn(9, 0, 1), '08.0'), 1); assert.equal(get(nrpn(7, 7, 0x3f), '07.7'), 255, 'one octave down');
  assert.equal(readParam((nrpn(1, 2, 3, s, s.init()), rx([0xb0, 38, 58], s.init(), s)), s.params.find((p) => p.id === '12.0')), 442);
  let n = null; const dump = x.sim.panel();
  for (const m of dump) n = rx(m, n ?? d) ?? n;
  eq(n, x.live.patch());
  let t = null; for (const m of dump) t = rx(m, t ?? s.init(), s) ?? t; eq(t, x.live.settings());
  assert.ok(same(def.answer(dump[2], ctx), X.ack(16, KIND.NOW, 2)), 'each packet is answered');
  rx([0xc0, 3]); assert.equal(o.badge(x.g).text, 'Read again');
});

test('to the Head Library and back; an organ of another make', () => {
  const o = obj('patch'), d = T.initPatch('Mine', { '08.0': 1, '0A.0': 1, '0A.1': 10, '09.4': 1, '09.5': 4 }), c = o.toCommon(d);
  eq(o.fromCommon(c, o.init()).data, d);
  const { extra, ...plain } = c, back = o.fromCommon(plain, o.init()).data;
  assert.ok(extra); for (const id of ['00.12', '00.14', '00.17', '08.0', '09.4', '09.5', '0A.0', '0A.1']) assert.equal(back[P.offsetOf(id)], d[P.offsetOf(id)], id);
  assert.equal(M.patchName(back), 'Mine');
  const e = o.fromCommon({ name: 'Any', osc: [{ on: true, wave: 'rom:Jazz Organ', level: 1 }], effects: { chorus: { type: 'chorus', level: 0.5 }, delay: { type: 'delay', level: 0.4 }, distortion: { type: 'fuzz', level: 1 } } }, o.init()).data;
  assert.equal(e[P.offsetOf('09.5')], 6); assert.equal(e[P.offsetOf('0A.1')], 8); assert.equal(e[P.offsetOf('09.0')], 1);
  for (const p of o.params) { const q = p.dynamic ? { ...p, ...p.dynamic(e, {}) } : p; if (q.options && !q.hidden) assert.ok(q.options.some(([v]) => v === readParam(e, p)), p.key); }
});
