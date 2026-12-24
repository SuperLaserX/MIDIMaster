// The Hammond XK-3c editor against the unit's own OS 1.024 in an emulator (tools/hammond/xk3c_board.mjs): the MIDI receiver
// takes every message the editor sends, and the bytes in the unit's memory are compared. Skipped without the OS file.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/hammond-xk3c.js';
import * as M from '../js/devices/defs/hammond-xk3c-memory.js';
import * as P from '../js/devices/defs/hammond-xk3c-params.js';
import * as L from '../js/devices/defs/hammond-xk3c-link.js';
import * as T from '../js/devices/defs/hammond-xk3c-translate.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const fs = await import('node:fs');
let board = null;
try { board = await import('../tools/hammond/xk3c_board.mjs'); if (!fs.existsSync(board.IMAGE)) board = null; } catch { board = null; }
const opts = { skip: board ? false : 'no XK-3c OS here' };

/** Where what plays now lies in RAM, and the setup in flash memory. */
const RAM = { sound: 0x400b555, parts: 0x400b5fe, cabinet: 0x400b840, wheels: 0x400b85c, control: 0x400c00e, system: 0x400c098 }, FLASH = 0x150000;
function unit() {
  const b = new board.Board();
  b.reset(); b.run(1e8); b.scif.forEach((s) => { s.out.length = 0; });
  const read = (a, n) => Uint8Array.from({ length: n }, (_, i) => b.read(a + i, 1));
  return {
    b,
    now: { preset: () => M.join(read(RAM.sound, M.PRESET), read(RAM.parts, M.PARTS)), cabinet: () => read(RAM.cabinet, M.CABINET), wheels: () => M.join([def.objects[3].target.value()], read(RAM.wheels + def.objects[3].target.value() * M.WHEELSET, M.WHEELSET)), settings: () => M.join(read(RAM.control, M.CONTROL), read(RAM.system, M.SYSTEM)) },
    flash: () => Uint8Array.from(b.flash.subarray(FLASH, FLASH + M.SIZE)),
    text: () => String.fromCharCode(...read(0x400cfd4, 40).map((c) => (c >= 32 && c < 127 ? c : 32))),
  };
}
/** g and api with the emulated board on the other end of the cable. */
function connect(u) {
  const { b } = u, subs = new Set(), g = { demo: false, objectData: {}, loadedKeys: new Set(), emit() {}, setBusy() {} }, buffer = [];
  let over = false, sent = 0;
  g.ctx = { deviceId: 16, loaded: g.loadedKeys, data: g.objectData };
  g.setObjectData = (k, d) => { g.objectData[k] = Uint8Array.from(d); g.loadedKeys.add(k); };
  const out = (m) => { sent++; b.scif[0].in.push(...m); };
  g.client = { send: async (m) => out(m) };
  g.transport = { on: (_e, cb) => { subs.add(cb); return () => subs.delete(cb); } };
  g.transport.on('sysex', (raw) => { const a = def.answer(raw, g.ctx); if (a) out(a); });
  let msg = null;
  (async () => {
    while (!over) {
      b.run(2e5);
      for (const x of b.scif[0].out.splice(0)) {
        if (x === 0xfe) continue;
        if (x === 0xf0) msg = [x]; else if (msg) { msg.push(x); if (x === 0xf7) { const m = Uint8Array.from(msg); msg = null; [...subs].forEach((cb) => cb(m)); } } else buffer.push(x);
      }
      await new Promise((r) => setImmediate(r));
    }
  })();
  return { g, ctx: g.ctx, toast() {}, confirm: async () => true, refresh() {}, stop: () => { over = true; }, sent: () => sent, buffer };
}
const listed = (p, d) => { const q = p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p; if (q.options) return q.options.map(([v]) => v); const r = paramRange(q, d); return [r.min, r.max]; };

test('every change arrives in the unit\'s memory, at both ends of its range, and changes nothing else', opts, () => {
  const u = unit(), ctx = { deviceId: 16, loaded: new Set(['settings', 'cabinet', 'wheels']), data: {} }, wrong = [];
  let n = 0;
  const feed = (out) => { const list = out[0] instanceof Uint8Array ? out : [out]; for (const m of list) { u.b.scif[0].in.push(...m); u.b.run(2e5); } u.b.scif[0].out.length = 0; };
  /** Runs until the unit holds what we expect (its queue is slow after some changes); what differs in the end. */
  const differs = (now, want) => { let bad; for (let i = 0; i < 60; i++) { const got = now(); bad = M.upTo(want.length).filter((k) => got[k] !== want[k]).map((k) => `${k.toString(16)} ${want[k]}>${got[k]}`); if (!bad.length) return bad; u.b.run(2e5); } return bad; };
  for (const o of def.objects.filter((x) => u.now[x.key])) {
    let held = u.now[o.key](); // what we expect in the unit, carried on: a late effect of an earlier change shows too
    for (const p of o.params.filter((q) => !q.readOnly && !(q.wheel && q.wheel[1] % 19) && !/^(2[1-9]|3\d)L/.test(q.key))) {
      const start = readParam(held, p), all = listed(p, held);
      for (const v of [all[0], all.at(-1), start]) {
        const d = Uint8Array.from(held);
        writeParam(d, p, v);
        feed(o.sendParam(p, v, d, ctx)); p.after?.(d, v, ctx); n++;
        const bad = differs(u.now[o.key], d); held = bad.length ? u.now[o.key]() : d;
        if (bad.length) wrong.push(`${o.key} ${p.key} ${v}: ${bad.slice(0, 5).join(', ')}`);
      }
    }
    u.b.run(5e6); assert.deepEqual(differs(u.now[o.key], held), [], `${o.key}, a moment later`);
  }
  assert.deepEqual(wrong, []);
  assert.ok(n > 800, `${n} changes`);
  const d = M.putText(u.now.preset(), M.NAME_AT, 'Name test'); feed(def.objects[0].nameField.send(d, ctx)); assert.deepEqual(differs(u.now.preset, d), [], 'preset name');
  const w = M.putText(u.now.wheels(), 1, 'Wheel name'); feed(def.objects[3].nameField.send(w, ctx)); assert.deepEqual(differs(u.now.wheels, w), [], 'wheel set name');
  const e = T.initSound('Whole one', { '00.18': 5 }); feed(def.objects[0].sendAll.build(e, ctx)); assert.deepEqual(differs(u.now.preset, e), [], 'a whole preset, our own Init');
});

test('reading what plays now, and choosing a cabinet and a wheel set', opts, async () => {
  const u = unit(), api = connect(u);
  try {
    await def._test.refresh(api);
    for (const k of ['preset', 'cabinet', 'wheels', 'settings']) assert.ok(M.same(api.g.objectData[k], u.now[k]()), k);
    assert.ok(api.sent() < 60, 'the jump: 46 blocks, not 717');
    const cab = await def.objects[2].slots.fetch(api, 0, 2);
    assert.ok(M.same(cab, M.cabinetOf(u.flash(), 2))); assert.ok(M.same(cab, u.now.cabinet())); assert.equal(api.g.objectData.preset[P.offsetOf('07.7')], 2);
    const set = await def.objects[3].slots.fetch(api, 0, 3);
    assert.ok(M.same(set, M.wheelsOf(u.flash(), 0, 3)));
  } finally { api.stop(); }
});

test('Store: a few blocks, and only that preset changes in the flash memory; Edit then gives it back', opts, async () => {
  const u = unit(), api = connect(u), slots = def.objects[0].slots;
  try {
    await def._test.refresh(api);
    // the channels, for Play and Edit: sent from the Settings page as a dump
    const o = def.objects[4], p = o.params.find((q) => q.id === '2B.0'), s = api.g.objectData.settings;
    s[p.offset] = 0; for (const m of o.sendParam(p, 0, s, api.ctx)) await api.g.client.send(m);
    // asked while it still works on that change, the unit runs a few blocks ahead of our words: read right all the same
    assert.ok(M.same(M.settingsOf(await L.readNow(api, true)), u.now.settings())); assert.ok(!L.stateOf(api.g).noJump);
    const d = T.initSound('OURS', { '00.18': 1, '00.26': 7, '0C.0': 2 });
    api.g.demo = false;
    // the 350 blocks before the preset, as if read just now: reading them is minutes here (the read itself: the test above)
    const st = L.stateOf(api.g); st.copy.set(u.flash().subarray(0, 352 * M.BLOCK)); st.known.fill(1, 0, 352); st.written = Date.now();
    slots.store(0, 1, api.ctx, d);
    const before = u.flash();
    assert.equal(await slots.stored(api, 0, 1, d), true);
    const want = Uint8Array.from(before); for (const x of M.putSound(0, 1, d)) want.set(x.bytes, x.at);
    const got = u.flash(), diff = M.upTo(M.CURRENT * M.BLOCK).filter((i) => got[i] !== want[i]);
    assert.deepEqual(diff, [], 'the stored part');
    assert.ok(M.same(st.copy, got) || M.same(st.copy.subarray(0, 0x5744), got.subarray(0, 0x5744)));
    const back = await slots.fetch(api, 0, 1);
    assert.ok(M.same(back, d)); assert.ok(M.same(u.now.preset(), d)); assert.match(u.text(), /OURS/);
  } finally { api.stop(); }
});
