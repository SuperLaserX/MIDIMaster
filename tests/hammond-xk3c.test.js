// The Hammond XK-3c editor (js/devices/defs/hammond-xk3c.js): messages, parameters, reading and storing with the demo unit,
// panel changes, files, translator. The checks against the unit's own OS: hammond-xk3c-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/hammond-xk3c.js';
import * as M from '../js/devices/defs/hammond-xk3c-memory.js';
import * as P from '../js/devices/defs/hammond-xk3c-params.js';
import * as L from '../js/devices/defs/hammond-xk3c-link.js';
import * as T from '../js/devices/defs/hammond-xk3c-translate.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { stepComplete } from '../js/devices/generic/fulldump.js';

const obj = (key) => def.objects.find((o) => o.key === key), u8 = (x) => Uint8Array.from(x), eq = (a, b, what) => assert.ok(M.same(u8(a), u8(b)), what);

/** g and api with the demo unit behind them. lose(message, count) -> true: the unit does not get it. change(reply) edits its answers. */
function device({ confirm = () => true, lose = () => false, change = (r) => r } = {}) {
  const sim = def.simulate(), sent = [], said = [], asked = [], subs = new Set(), g = { demo: true, objectData: {}, loadedKeys: new Set(), names: 0, emit() {}, setBusy() {} };
  g.ctx = { deviceId: 16, loaded: g.loadedKeys, data: g.objectData };
  g.setObjectData = (k, d) => { g.objectData[k] = u8(d); g.loadedKeys.add(k); };
  const give = (m) => queueMicrotask(() => { const r = change(u8(m)); if (r) [...subs].forEach((cb) => cb(r)); });
  const out = (b) => { sent.push(u8(b)); if (!lose(b, sent.length)) sim.handle(b).forEach(give); };
  g.client = { send: async (b) => out(b) };
  g.transport = { sim, on: (_e, cb) => { subs.add(cb); return () => subs.delete(cb); } };
  g.transport.on('sysex', (raw) => { const a = def.answer(raw, g.ctx); if (a) out(a); }); // as module.js
  const api = { g, ctx: g.ctx, confirm: async (...a) => { asked.push(a); return confirm(...a); }, toast: (t) => said.push(t), refresh() {}, send: (o) => { const l = !o ? [] : Array.isArray(o) ? o : [o]; l.forEach(out); } };
  return { sim, g, api, sent, said, asked, st: L.stateOf(g) };
}
const page = (x, key) => Object.defineProperties({ ...x.api }, { data: { get: () => x.g.objectData[key] } });
const valuesOf = (p, d) => { const q = p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p; if (q.options) return q.options.map(([v]) => v); const r = paramRange(q, d); return [r.min, r.max]; };

test('every parameter reads back what is written and touches no other; every byte has a name or is kept', () => {
  for (const [key, hidden, names] of [['preset', P.SOUND_HIDDEN, [M.NAME_AT, 10]], ['cabinet', ['11.17'], [0, 10]], ['wheels', [], [0, 11]], ['settings', P.SETTINGS_HIDDEN, [0, 0]]]) {
    const o = obj(key), ps = o.params, seen = new Map();
    assert.equal(new Set(ps.map((p) => p.key)).size, ps.length);
    assert.deepEqual([...new Set(o.layout.map((x) => x.group))].sort(), [...new Set(ps.map((p) => p.group))].sort(), key);
    for (const p of ps) {
      for (let i = 0; i < (p.size || 1); i++) { assert.ok(!seen.has(p.offset + i), `${key} ${p.key} shares a byte with ${seen.get(p.offset + i)}`); seen.set(p.offset + i, p.key); }
      const d = o.init(), before = u8(d);
      assert.ok(valuesOf(p, d).includes(readParam(d, p)) || !p.options, `${key} ${p.key}: init ${readParam(d, p)} is in the list`);
      for (const v of valuesOf(p, d)) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); assert.ok(formatParam(p, v, d)); }
      before.forEach((x, i) => { if (i < p.offset || i >= p.offset + (p.size || 1)) assert.equal(d[i], x); });
    }
    for (const id of hidden) { const at = P.offsetOf(id); assert.ok(!seen.has(at), id); seen.set(at, id); if (['29.0', '29.1', '21.7'].includes(id)) seen.set(at + 1, id); }
    for (let i = 0; i < names[1]; i++) seen.set(names[0] + i, 'name');
    const free = M.upTo(o.size).filter((i) => !seen.has(i)).map((i) => i.toString(16));
    assert.deepEqual(free, key === 'settings' ? ['7d', '83', '88', '89', '95'] : [], 'padding only'); // the compiler's, before 16-bit values
  }
});

test('live: every change reaches the demo unit as it is shown here', async () => {
  const x = device();
  await def._test.refresh(x.api);
  const live = { preset: () => x.sim.state.live.sound, cabinet: () => x.sim.state.live.cabinet, wheels: () => M.join([0], x.sim.state.live.wheels[0]), settings: () => x.sim.state.live.settings };
  for (const key of ['preset', 'wheels', 'settings', 'cabinet']) {
    const o = obj(key);
    for (const p of o.params.filter((q) => !q.readOnly && !(q.wheel && q.wheel[1] % 19))) {
      for (const v of [valuesOf(p, live[key]()).at(0), valuesOf(p, live[key]()).at(-1), readParam(live[key](), p)]) {
        const d = u8(live[key]());
        writeParam(d, p, v);
        x.g.loadedKeys.add('settings');
        x.api.send(o.sendParam(p, v, d, x.g.ctx));
        p.after?.(d, v, x.g.ctx);
        eq(live[key](), d, `${key} ${p.key} ${v}`);
      }
    }
  }
  const d = M.putText(u8(live.preset()), M.NAME_AT, 'New name');
  x.api.send(obj('preset').nameField.send(d, x.g.ctx)); eq(live.preset(), d);
  const w = M.putText(u8(live.wheels()), 1, 'My wheels');
  x.api.send(obj('wheels').nameField.send(w, x.g.ctx)); eq(live.wheels(), w);
});

test('a setting without a message of its own is not sent before the settings were read', () => {
  const x = device(), o = obj('settings'), p = o.params.find((q) => q.id === '2B.0');
  L.stateOf(x.g).api = x.api;
  assert.equal(o.sendParam(p, 1, o.init(), x.g.ctx), null);
  assert.match(x.said[0], /read the settings first/);
});

test('reading what plays now: block 0, a jump, the last 46 blocks; shared by the pages', async () => {
  const x = device();
  const [a, , c, d] = await Promise.all(['preset', 'cabinet', 'wheels', 'settings'].map((k) => obj(k).fetch(x.api)));
  assert.equal(M.soundName(a), 'Three Bars'); assert.equal(M.wheelsName(c), 'Set 1'); assert.equal(d[P.offsetOf('2B.3')], 16);
  assert.equal(x.sent.filter((m) => m[5] === 0x12).length, 1, 'one request');
  assert.equal(x.sent.length, 48);
  assert.ok(M.same(x.sent[1], M.jump(16, M.CURRENT)));
});

test('blocks the unit sent before it came to the jump are passed over', async () => {
  let x = null, n = 0;
  x = device({ change: (m) => {
    if (!M.isBlock(m) || M.parseBlock(m).n !== M.CURRENT || n) return m;
    const f = x.sim.flash ?? new Uint8Array(M.SIZE); // blocks 1 to 3 first, as the OS does when asked right after a change
    for (n = 1; n < 4; n++) L.answer(M.block(16, 2, n, f.subarray(n * M.BLOCK, (n + 1) * M.BLOCK)), x.g.ctx);
    return m;
  } });
  const m = await L.readNow(x.api);
  assert.equal(M.soundName(M.currentSound(m)), 'Three Bars');
  assert.ok(!x.st.noJump); assert.equal(x.sent.length, 48, 'no word for them');
});

test('an OS that answers "send again" as asked is read from the start instead', async () => {
  let shift = false;
  const x = device({ change: (m) => { if (!M.isBlock(m)) return m; const b = M.parseBlock(m); if (b.n === M.CURRENT && !shift) { shift = true; return M.block(16, 2, 0x20, b.data); } return m; } });
  const m = await L.readNow(x.api);
  assert.equal(M.soundName(M.currentSound(m)), 'Three Bars');
  assert.equal(x.st.noJump, true);
});

test('Edit chooses the preset and reads it; without a channel it reads the memory and sends the preset', async () => {
  const x = device(), slots = obj('preset').slots;
  const d = await slots.fetch(x.api, 0, 4);
  assert.equal(M.soundName(d), 'Dirty'); eq(x.sim.state.live.sound, d);
  assert.ok(x.sent.some((m) => m[0] === 0xc0 && m[1] === 4));
  x.sim.state.live.settings[P.offsetOf('2B.0')] = 16; x.g.loadedKeys.clear(); L.touched(x.g);
  const e = await slots.fetch(x.api, 0, 5);
  assert.equal(M.soundName(e), 'Flutes'); eq(x.sim.state.live.sound, e, 'it plays what is shown');
  assert.deepEqual(slots.names(0, x.g.ctx).slice(0, 3), ['Cancel', 'Three Bars', 'Full Organ']);
  // a bank whose switches leave something out is not read by choosing
  const y = device(); y.sim.state.live.settings[6 + 3] = 0;
  await slots.fetch(y.api, 0, 4); assert.ok(!y.sent.some((m) => m[0] === 0xc0));
});

test('Store writes only the blocks it must and leaves everything else as it was', async () => {
  const x = device(), slots = obj('preset').slots, before = u8(x.sim.state.flash);
  await def._test.refresh(x.api);
  const d = M.putText(T.initSound('X', { '00.18': 3, '0C.0': 1 }), M.NAME_AT, 'Stored');
  x.sent.length = 0;
  assert.equal(slots.store(2, 7, x.g.ctx, d), null);
  assert.equal(await slots.stored(x.api, 2, 7, d), true);
  const want = u8(before); for (const p of M.putSound(2, 7, d)) want.set(p.bytes, p.at);
  eq(x.sim.state.flash, want);
  const blocks = x.sent.filter(M.isBlock).map((m) => M.parseBlock(m).n);
  assert.equal(blocks[0], 0); assert.equal(blocks.at(-1), M.LAST); assert.ok(blocks.length <= 9, `${blocks.length} blocks`);
  assert.equal(x.sim.state.stores, 1);
  // the other pieces
  const cab = T.initCabinet('My box'), set = T.initWheels(3, 'My set'), bank = obj('bank').init();
  set[11 + 5] = 256 - 7;
  for (const [key, b, i, data, got] of [['cabinet', 0, 6, cab, () => M.cabinetOf(x.sim.state.flash, 6)], ['wheels', 3, 2, set, () => M.wheelsOf(x.sim.state.flash, 3, 2)], ['bank', 0, 5, bank, () => M.bankOf(x.sim.state.flash, 5)]]) {
    obj(key).slots.store(b, i, x.g.ctx, data);
    assert.equal(await obj(key).slots.stored(x.api, b, i, data), true); eq(got(), data, key);
  }
  assert.equal(M.soundName(M.soundOf(x.sim.state.flash, 2, 7)), 'Stored');
});

test('nothing is written when the read fails, or when the unit takes no dumps', async () => {
  const d = T.initSound('No'), slots = obj('preset').slots;
  const broken = device({ change: (m) => { if (M.isBlock(m) && M.parseBlock(m).n === 9) m[20] ^= 1; return m; } }), was = u8(broken.sim.state.flash);
  await assert.rejects(slots.stored(broken.api, 0, 1, d), /damaged/);
  assert.equal(broken.sent.filter(M.isBlock).length, 0); eq(broken.sim.state.flash, was);
  assert.ok(M.same(broken.sent.at(-1), M.cancel(16, 9)), 'the unit is told to stop');
  const shut = device(); shut.sim.state.live.settings[P.offsetOf('2A.4')] = 0;
  await assert.rejects(slots.stored(shut.api, 0, 1, d), /RECV\.DUMP/);
  assert.equal(shut.sim.state.stores, undefined);
  // a block that arrives damaged is sent again
  let hit = 0;
  const x = device({ change: (m) => { if (M.isAck(m) && !hit++) m[7] = 5; return m; } });
  assert.equal(await slots.stored(x.api, 0, 1, d), true);
});

test('the whole setup: read, replace after a question, put back', async () => {
  const x = device(), memory = obj('memory'), api = page(x, 'memory');
  x.g.setObjectData('memory', await memory.fetch(x.api));
  const m = u8(x.g.objectData.memory); assert.ok(M.isMemory(m)); eq(m, x.sim.state.flash);
  assert.equal(obj('cabinet').slots.names(0, x.g.ctx)[7], 'Cabinet 8');
  assert.equal(P.SOUND_PARAMS.find((p) => p.id === '07.7').dynamic(null, x.g.ctx).options[7][1], '8 Cabinet 8');
  M.putText(m, M.AT.preset(11, 10) + M.NAME_AT, 'LAST'); x.g.setObjectData('memory', m);
  await memory.actions[0].run(api);
  assert.equal(x.asked.length, 1); assert.equal(M.soundName(M.soundOf(x.sim.state.flash, 11, 10)), 'LAST');
  assert.ok(memory.actions[1].available(x.g));
  await memory.actions[1].run(api);
  assert.equal(M.soundName(M.soundOf(x.sim.state.flash, 11, 10)), 'Init');
  const no = device({ confirm: () => false }); no.g.setObjectData('memory', m);
  await memory.actions[0].run(page(no, 'memory')); assert.equal(no.sent.length, 0);
});

test('files: a setup splits into its pieces, and goes back as it came', () => {
  const m = def._test.emptyMemory(), msgs = obj('memory').toSyx(m, { deviceId: 16 });
  assert.equal(msgs.length, M.BLOCKS); eq(obj('memory').fromSyx(msgs), m);
  const items = def.libraryItems(msgs), n = (k) => items.filter((i) => i.object === k).length;
  assert.deepEqual([n('memory'), n('bank'), n('preset'), n('cabinet'), n('wheels'), n('settings')], [1, 12, 132, 8, 25, 1]);
  assert.equal(def.libraryItems(msgs.slice(1)).length, 0, 'incomplete: nothing');
  const d = T.initSound('One'), now = obj('preset').toSyx(d, { deviceId: 16 });
  assert.equal(now.length, 5); assert.equal(def.libraryItems(now)[0].name, 'One'); eq(obj('preset').fromSyx(now), d);
  assert.ok(def.sendQuestion(msgs)); assert.equal(def.sendQuestion(now), null);
  assert.ok(stepComplete(def.fullDump[0], msgs)); assert.ok(!stepComplete(def.fullDump[0], msgs.slice(0, 700)));
  for (const kind of [7, 8, 9, 10]) assert.ok(def.skipOnSend(u8([0xf0, 0x55, 16, 0x10, 0x19, 0x12, kind, 0xf7])), 'requests that crash the OS never go out');
  assert.ok(def.skipOnSend(u8([0xf0, 0x55, 16, 0x10, 0x19, 0x0f, 0xf7]))); assert.equal(def.skipOnSend(msgs[3]), null);
});

test('the panel: drawbars, NRPN, a temporary dump and another preset', () => {
  const x = device(), o = obj('preset'), s = obj('settings'), ctx = x.g.ctx, d = o.init();
  const rx = (raw, data = d, ob = o) => ob.receive(u8(raw), data, ctx), get = (n, id) => n[P.offsetOf(id)];
  assert.equal(get(rx([0xb0, 0x50, 9 * 3 + 5]), '00.21'), 5); assert.equal(get(rx([0xb1, 0x51, 8]), '0B.0'), 8); assert.equal(get(rx([0xb2, 0x52, 9 + 2]), '0C.1'), 2);
  const nrpn = (group, index, v, ob = o, data = d) => { rx([0xb0, 99, index], data, ob); rx([0xb0, 98, group], data, ob); return rx([0xb0, 6, v], data, ob); };
  assert.equal(get(nrpn(9, 2, 1), '07.2'), 1); assert.equal(get(nrpn(9, 0x17, 1), '0B.9'), 1); assert.equal(get(nrpn(0x40, 0x10, 1), '03.1'), 1);
  assert.equal(get(nrpn(0x30, 2, 0x3f), '02.2'), 255, 'one octave down');
  assert.equal(readParam(((rx([0xb0, 99, 2], s.init(), s), rx([0xb0, 98, 1], s.init(), s), rx([0xb0, 6, 3], s.init(), s)), rx([0xb0, 38, 58], s.init(), s)), s.params.find((p) => p.id === '23.0')), 442);
  let n = null; const e = T.initSound('Dumped');
  for (const m of M.soundDump(16, e)) n = rx(m, n ?? d) ?? n;
  eq(n, e);
  assert.ok(M.same(def.answer(M.soundDump(16, e)[2], ctx), M.ack(16, 7, 2)), 'each block is answered');
  rx([0xc0, 3]); assert.equal(o.badge(x.g).text, 'Read again');
});

test('to the Head Library and back; an organ of another make', () => {
  const o = obj('preset'), d = T.initSound('Mine', { '07.0': 1, '08.4': 1, '08.5': 9 }), c = o.toCommon(d);
  eq(o.fromCommon(c, o.init()).data, d);
  const { extra, ...plain } = c, back = o.fromCommon(plain, o.init()).data;
  assert.ok(extra); for (const id of ['00.18', '00.20', '00.23', '07.0']) assert.equal(back[P.offsetOf(id)], d[P.offsetOf(id)], id);
  assert.equal(M.soundName(back), 'Mine');
  const ep = o.fromCommon({ name: 'EP', osc: [{ on: true, wave: 'rom:Rhodes Mk I', level: 1 }], effects: { chorus: { type: 'chorus', level: 0.5 } } }, o.init()).data;
  assert.equal(ep[P.offsetOf('02.0')], 1); assert.equal(ep[P.offsetOf('07.2')], 1);
  for (const p of o.params) { const q = p.dynamic ? { ...p, ...p.dynamic(ep, {}) } : p; if (q.options && !q.hidden) assert.ok(q.options.some(([v]) => v === readParam(ep, p)), p.key); }
});
