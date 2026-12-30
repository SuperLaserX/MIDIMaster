// The Hammond XK-1c editor against the unit's own OS 1.012 in an emulator (tools/hammond/sh7205_board.mjs): the messages go
// through its MIDI receiver, and the bytes in its memory are compared. Skipped without the OS file.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/hammond-xk1c.js';
import { M } from '../js/devices/defs/hammond-xk1c-memory.js';
import { P } from '../js/devices/defs/hammond-xk1c-params.js';
import { T } from '../js/devices/defs/hammond-xk1c-translate.js';
import { stateOf, same } from '../js/devices/defs/hammond-packets.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

let board = null;
try { board = await import('../tools/hammond/sh7205_board.mjs'); if (!board.here('xk1c')) board = null; } catch { board = null; }
const opts = { skip: board ? false : 'no XK-1c OS here' };
const X = M.M, obj = (key) => def.objects.find((o) => o.key === key), STORE = 0x82c;

function unit() {
  const b = board.start('xk1c');
  b.scif[0].out.length = 0;
  const cut = (a, n) => Uint8Array.from(b.sram.subarray(a, a + n));
  return {
    b,
    now: { patch: () => cut(M.NOW.patch, M.PATCH), cabinet: () => cut(M.NOW.cabinet, M.CABINET), wheels: () => M.join([def._test.wheels.target.value()], cut(M.NOW.wheels(def._test.wheels.target.value()), M.WHEELSET)), pipes: () => cut(M.NOW.pipes, 6 * 20), settings: () => cut(0x6e2, M.GLOBAL + M.SYSTEM) },
    store: () => cut(STORE, def._test.STORED), // behind it: a copy of what plays, kept by the OS
    all: () => cut(0, 0x57ac),
  };
}
/** g and api with the emulated board on the other end of the cable. */
function connect(u) {
  const { b } = u, subs = new Set(), g = { demo: false, patience: 20, objectData: {}, loadedKeys: new Set(), emit() {}, setBusy() {} }, sent = [];
  let over = false, msg = null;
  g.ctx = { deviceId: 16, loaded: g.loadedKeys, data: g.objectData };
  g.setObjectData = (k, d) => { g.objectData[k] = Uint8Array.from(d); g.loadedKeys.add(k); };
  const out = (m) => { sent.push(Uint8Array.from(m)); b.scif[0].in.push(...m); };
  g.client = { send: async (m) => out(m) };
  g.transport = { on: (_e, cb) => { subs.add(cb); return () => subs.delete(cb); } };
  g.transport.on('sysex', (raw) => { const a = def.answer(raw, g.ctx); if (a) out(a); });
  (async () => {
    while (!over) {
      b.run(4e5);
      for (const x of b.scif[0].out.splice(0)) { if (x >= 0xf8) continue; if (x === 0xf0) msg = [x]; else if (msg) { msg.push(x); if (x === 0xf7) { const m = Uint8Array.from(msg); msg = null; [...subs].forEach((cb) => cb(m)); } } }
      await new Promise((r) => setImmediate(r));
    }
  })();
  // waiting and the time of day are the unit's (200 000 cycles a ms): what else runs on this computer does not count
  g.clock = () => b.cycles / 2e5;
  g.sleep = async (ms) => { const end = b.cycles + 2e5 * ms; while (b.cycles < end && !over) await new Promise((r) => setImmediate(r)); };
  const api = { g, ctx: g.ctx, toast() {}, confirm: async () => true, refresh() {}, stop: () => { over = true; }, sent };
  stateOf(g).api = api;
  return api;
}
const listed = (p, d) => { const q = p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p; if (q.options) return q.options.map(([v]) => v); const r = paramRange(q, d); return [r.min, r.max]; };
const differ = (a, b) => M.upTo(a.length).filter((i) => a[i] !== b[i]);

test('every change arrives in the unit\'s memory, at both ends of its range, and changes nothing else', opts, () => {
  const u = unit(), ctx = { deviceId: 16, loaded: new Set(['settings', 'cabinet', 'wheels']), data: {} }, wrong = [], st = stateOf(ctx);
  let n = 0;
  st.now = u.all().slice(0, 0x6e2); ctx.data.settings = u.now.settings();
  const feed = (out) => { const list = !out ? [] : out[0] instanceof Uint8Array ? out : [out]; assert.ok(!list.some(def._test.isLast)); for (const m of list) { u.b.scif[0].in.push(...m); u.b.run(X.isPacket(m) ? 6e6 : 2e6); } u.b.scif[0].out.length = 0; };
  const differs = (now, want) => { let bad; for (let i = 0; i < 40; i++) { const got = now(); bad = differ(want, got).map((k) => `${k.toString(16)} ${want[k]}>${got[k]}`); if (!bad.length) return bad; u.b.run(1e6); } return bad; };
  for (const key of ['patch', 'cabinet', 'pipes', 'settings']) {
    const o = obj(key);
    let held = u.now[key]();
    for (const p of o.params.filter((q) => !q.readOnly && !(key === 'pipes' && q.offset % 5) && (key !== 'cabinet' || P.LIVE.has(q.id)) && !['21.3', '21.6'].includes(q.id))) {
      if (/@/.test(p.key)) { const t = o.params.find((q) => q.key === TYPE), k = Number(p.key.split('@')[1]); if (readParam(held, t) !== k) { const d = Uint8Array.from(held); writeParam(d, t, k); feed(o.sendParam(t, k, d, ctx)); t.after(d); const bad = differs(u.now.patch, d); if (bad.length) wrong.push(`type ${k}: ${bad}`); held = u.now.patch(); } }
      const start = readParam(held, p), all = listed(p, held);
      for (const v of [all[0], all.at(-1), start]) {
        const d = Uint8Array.from(held);
        writeParam(d, p, v);
        feed(o.sendParam(p, v, d, ctx)); p.after?.(d, v, ctx); n++;
        const bad = differs(u.now[key], d); held = bad.length ? u.now[key]() : d;
        if (bad.length) wrong.push(`${key} ${p.key} ${v}: ${bad.slice(0, 5).join(', ')}`);
        if (key === 'settings') ctx.data.settings = held;
      }
    }
  }
  assert.deepEqual(wrong, []);
  assert.ok(n > 700, `${n} changes`);
  const d = M.putText(u.now.patch(), M.NAME_AT, 'Name test', M.NAME); feed(obj('patch').nameField.send(d, ctx)); assert.deepEqual(differs(u.now.patch, d), [], 'patch name');
  const e = T.initPatch('Whole one', { '00.12': 5, '07.9': -7 }); feed(obj('patch').sendAll.build(e, ctx)); assert.deepEqual(differs(u.now.patch, e), [], 'a whole patch');
  st.now = null; const f = T.initPatch('Whole one', { '00.14': 2, '09.5': 7, '09.8': 90, '07.9': 3 }); P.PATCH_HIDDEN.forEach((i) => { f[i] = e[i]; });
  feed(obj('patch').sendAll.build(f, ctx)); assert.deepEqual(differs(u.now.patch, f), [], 'the same value by value');
});
const TYPE = '09.5';

// One unit for the four tests below, with its cable: reading its whole memory takes most of the time.
let shared = null;
const linked = async () => { if (!shared) { const u = unit(), api = connect(u); shared = { u, api, want: null }; await def._test.refresh(api); } return shared; };
/** What the battery memory must hold: as it was, with the pieces stored so far. */
const wanted = (x) => (x.want ??= x.u.store());
after(() => shared?.api.stop());

test('reading, Edit and the presets: the pages show what plays', opts, async () => {
  const { u, api } = await linked();
  for (const k of ['patch', 'cabinet', 'wheels', 'pipes', 'settings']) assert.deepEqual(differ(api.g.objectData[k], u.now[k]()), [], k);
  const back = await obj('patch').slots.fetch(api, 0, 9);
  assert.deepEqual(differ(back, M.patchOf(u.store(), 9)), []); assert.deepEqual(differ(back, u.now.patch()), []);
  const preset = await obj('patch').slots.fetch(api, 1, 45); // P6-6, by the second bank of program changes
  assert.match(M.patchName(preset), /^Reflct/);
});

test('Store of a patch changes only its bytes in the battery memory; Edit brings it back', opts, async () => {
  const x = await linked(), { u, api } = x, want = wanted(x), d = T.initPatch('OURS', { '00.12': 1, '00.20': 7, '02.10': 2 });
  obj('patch').slots.store(0, 63, api.ctx, d); assert.equal(await obj('patch').slots.stored(api, 0, 63, d), true); want.set(d, M.AT.patch(63));
  assert.deepEqual(differ(u.store(), want), []);
  assert.equal(obj('patch').slots.names(0, api.ctx)[63], 'OURS');
  const again = await obj('patch').slots.fetch(api, 0, 63); assert.deepEqual(differ(again, d), []);
});

test('Store of a cabinet changes only its bytes; it is then heard', opts, async () => {
  const x = await linked(), { u, api } = x, want = wanted(x), cab = T.initCabinet('My box');
  cab[P.offsetOf('1E.18')] = 99; cab[P.offsetOf('1E.30')] = 3;
  obj('cabinet').slots.store(0, 7, api.ctx, cab); assert.equal(await obj('cabinet').slots.stored(api, 0, 7, cab), true); want.set(cab, M.AT.cabinet(7));
  assert.deepEqual(differ(u.store(), want), []); assert.deepEqual(differ(u.now.cabinet(), cab), []);
});

test('Store of tone wheels into the set in use changes only its bytes; it is then heard; the settings are as they were', opts, async () => {
  const x = await linked(), { u, api } = x, want = wanted(x);
  const type = u.now.patch()[P.offsetOf('00.3')], set = u.now.patch()[P.offsetOf(`00.${9 + type}`)], wheels = T.initWheels(type, 'My set'); wheels[40] = 0xf3;
  assert.ok(type < 3); obj('wheels').slots.store(type, set, api.ctx, wheels); assert.equal(await obj('wheels').slots.stored(api, type, set, wheels), true); want.set(wheels.slice(1), M.AT.wheels(type, set));
  assert.deepEqual(differ(u.store(), want), []); assert.deepEqual(differ(u.now.wheels(), wheels), []);
  assert.ok(!api.sent.some(def._test.isLast)); assert.deepEqual(differ(u.now.settings(), api.g.objectData.settings), [], 'the settings are as they were');
});

test('a whole ALL DUMP sent back as the Branch Library sends it: all taken, the settings stay', opts, async () => {
  const u = unit(), settings = u.now.settings(), store = u.store(), msgs = X.dump(16, M.KIND.ALL, u.all().slice(STORE, STORE + M.STORED + 64));
  shared?.api.stop();
  let taken = 0;
  for (const m of msgs.filter((x) => !def.skipOnSend(x))) { u.b.scif[0].in.push(...m); for (let i = 0; i < 60 && u.b.scif[0].out.filter((x) => x === 0xf7).length === 0; i++) u.b.run(5e5); const out = u.b.scif[0].out.splice(0).filter((x) => x < 0xf8); if (out[7] === 0 && out[5] === 0x14) taken++; }
  assert.equal(taken, 311); u.b.run(3e8);
  assert.deepEqual(differ(u.store(), store), []); assert.deepEqual(differ(u.now.settings(), settings), []);
});
