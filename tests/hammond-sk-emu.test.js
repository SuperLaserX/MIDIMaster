// The Hammond SK1 / SK2 and SKX editors against the units' own OS (1.625, 1.037) in an emulator (tools/hammond/sh7205_board.mjs): the
// messages go through their MIDI receiver, and the bytes in their memory are compared. Skipped without the OS files. All of it takes
// about 40 minutes: EMU_LONG=1 runs it; without that only the changes, every fifth value.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import sk1 from '../js/devices/defs/hammond-sk1.js';
import skx from '../js/devices/defs/hammond-skx.js';
import { stateOf } from '../js/devices/defs/hammond-packets.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const LONG = !!process.env.EMU_LONG;
let board = null;
try { board = await import('../tools/hammond/sh7205_board.mjs'); } catch { board = null; }
const has = (u) => { try { return !!board?.here(u); } catch { return false; } };
const listed = (p, d) => { const q = p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p; if (q.options) return q.options.map(([v]) => v); const r = paramRange(q, d); return [r.min, r.max]; };
const typeOf = (p) => (/@/.test(p.key) ? [`${p.id.slice(0, 2)}.5`, Number(p.key.split('@')[1])] : null);

for (const [name, key, def, NOW0, STORE] of [['SK1 / SK2', 'sk', sk1, 0, 0x888], ['SKX', 'skx', skx, 0x74ee, 0]]) {
  const { M, P, T } = def._test, X = M.M, two = key === 'skx', obj = (k) => def.objects.find((o) => o.key === k), opts = { skip: has(key) ? false : `no ${name} OS here` }, long = { skip: opts.skip || (LONG ? false : 'takes long: set EMU_LONG=1') };
  const NOW_SIZE = M.NOW.wheels(M.TYPES), INSTRUMENT_IDS = new Set(P.INSTRUMENT.flat()), differ = (a, b) => M.upTo(a.length).filter((i) => a[i] !== b[i]);

  function unit() {
    const b = board.start(key);
    b.scif[0].out.length = 0;
    b.sram[NOW0 + NOW_SIZE + P.offsetOf('20.1')] = 3; // MIDI IN: SEQUENCE (the SKX starts with PEDAL)
    // no sound library here: the OS would hold every instrument number at 0
    for (const [at, x] of two ? [[0x1498de, 0x4ee75e], [0x149ea8, 0x4ee75f]] : [[0x1497d8, 0x4ebbb2]]) b.breaks.set(at, () => { b.ram[x] = 99; });
    const cut = (a, n) => Uint8Array.from(b.sram.subarray(a, a + n));
    return {
      b, whole: () => cut(NOW0, NOW_SIZE), store: () => cut(STORE, M.STORED),
      now: { patch: () => cut(NOW0 + M.NOW.patch, M.PATCH), cabinet: () => cut(NOW0 + M.NOW.cabinet, M.CABINET), wheels: () => M.join([def._test.wheels.target.value()], cut(NOW0 + M.NOW.wheels(def._test.wheels.target.value()), M.WHEELSET)), settings: () => cut(NOW0 + NOW_SIZE, M.GLOBAL + M.SYSTEM) },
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
  const bad = (m) => X.isPacket(m) && two && (m[6] === M.KIND.NOW || (m[6] === M.KIND.ALL && ((m[7] << 7) | m[8]) > 468));

  /** A patch without what its effects do not have: when the OS loads a patch, it leaves the wave of types 4 to 6 and the source of all but 2 and 3 as they were. */
  const used = (d) => { const e = Uint8Array.from(d); for (const g of ['09', '19']) { const t = d[P.offsetOf(`${g}.5`)]; if (t > 3 && t < 7) e[P.offsetOf(`${g}.6`)] = 0; if (t !== 2 && t !== 3) e[P.offsetOf(`${g}.7`)] = 0; } return e; };

  test(`${name}: every change arrives in the unit's memory, at both ends of its range, and changes nothing else`, opts, () => {
    const u = unit(), ctx = { deviceId: 16, loaded: new Set(['settings', 'cabinet', 'wheels']), data: {} }, wrong = [], st = stateOf(ctx);
    let n = 0;
    st.now = u.whole(); ctx.data.settings = u.now.settings();
    const feed = (out) => { const list = !out ? [] : out[0] instanceof Uint8Array ? out : [out]; assert.ok(!list.some(bad)); for (const m of list) { u.b.scif[0].in.push(...m); u.b.run(X.isPacket(m) ? 6e6 : 2e6); } u.b.scif[0].out.length = 0; };
    const differs = (now, want) => { let r; for (let i = 0; i < 40; i++) { const got = now(); r = differ(want, got).map((k) => `${k.toString(16)} ${want[k]}>${got[k]}`); if (!r.length) return r; u.b.run(1e6); } return r; };
    for (const k of ['patch', 'cabinet', 'settings']) {
      const o = obj(k);
      let held = u.now[k]();
      for (const p of o.params.filter((q) => !q.readOnly && !INSTRUMENT_IDS.has(q.id) && (k !== 'cabinet' || P.LIVE.has(q.id)) && !['21.3', '21.6'].includes(q.id)).filter((_, i) => LONG || i % 5 === 0)) {
        const type = typeOf(p);
        if (type) { const t = o.params.find((q) => q.key === type[0]); if (readParam(held, t) !== type[1]) { const d = Uint8Array.from(held); writeParam(d, t, type[1]); feed(o.sendParam(t, type[1], d, ctx)); t.after(d); const r = differs(u.now.patch, d); if (r.length) wrong.push(`type ${type}: ${r}`); held = u.now.patch(); } }
        const start = readParam(held, p), all = listed(p, held);
        for (const v of [all[0], all.at(-1), start]) {
          if (v === readParam(held, p)) continue;
          const d = Uint8Array.from(held);
          writeParam(d, p, v);
          feed(o.sendParam(p, v, d, ctx)); p.after?.(d, v, ctx); n++;
          const r = differs(u.now[k], d); held = r.length ? u.now[k]() : d;
          if (r.length) wrong.push(`${k} ${p.key} ${v}: ${r.slice(0, 5).join(', ')}`);
          if (k === 'settings') ctx.data.settings = held;
        }
      }
    }
    assert.deepEqual(wrong, []);
    assert.ok(n > (LONG ? 700 : 140), `${n} changes`);
    // the SKX takes ten letters of a name; the others only with Store
    const keep = u.now.patch(), hide = (x) => { [...P.PATCH_HIDDEN, ...(two ? [10, 11, 12, 13, 14].map((i) => M.NAME_AT + i) : [])].forEach((i) => { x[i] = keep[i]; }); return x; };
    const d = hide(M.putText(u.now.patch(), M.NAME_AT, 'Name test', M.NAME)); feed(obj('patch').nameField.send(d, ctx)); assert.deepEqual(differs(u.now.patch, d), [], 'patch name');
    if (two) for (const [id, v] of [['EV.6', 1], ['EV.7', 6], ['X2.7', 5]]) { // the unit sets values around an instrument: the editor sets them back
      const p = obj('patch').params.find((q) => q.id === id), next = u.now.patch(); writeParam(next, p, v); feed(obj('patch').sendParam(p, v, next, ctx)); p.after?.(next, v, ctx); assert.deepEqual(differs(u.now.patch, next), [], id);
    }
    for (const v of [T.initPatch('Whole one', { '00.12': 5, '07.9': -7 }), T.initPatch('Whole two', { '00.14': 2, '09.5': 7, '09.8': 90, '07.9': 3 })]) { hide(v); feed(obj('patch').sendAll.build(v, ctx)); assert.deepEqual(differs(() => used(u.now.patch()), used(v)), [], M.patchName(v)); }
    st.now = null; const f = hide(T.initPatch('By values', { '00.15': 1, '07.9': 5 })); feed(obj('patch').sendAll.build(f, ctx)); assert.deepEqual(differs(() => used(u.now.patch()), used(f)), [], 'value by value');
  });

  // One unit for the three tests below, with its cable: reading its whole memory takes most of the time.
  let shared = null;
  const linked = async () => { if (!shared) { const u = unit(), api = connect(u); shared = { u, api, want: null }; await def._test.refresh(api); } return shared; };
  const wanted = (x) => (x.want ??= x.u.store());
  after(() => shared?.api.stop());

  test(`${name}: reading, Edit and the presets: the pages show what plays`, long, async () => {
    const { u, api } = await linked();
    for (const k of ['patch', 'cabinet', 'wheels', 'settings']) assert.deepEqual(differ(api.g.objectData[k], u.now[k]()), [], k);
    for (const i of [9, 99]) { const back = await obj('patch').slots.fetch(api, 0, i); assert.deepEqual(differ(used(back), used(M.patchOf(u.store(), i))), []); assert.deepEqual(differ(used(back), used(u.now.patch())), []); }
    const p1 = await obj('patch').slots.fetch(api, 1, 0), p2 = await obj('patch').slots.fetch(api, 1, 99);
    assert.ok(differ(p1, p2).length > 3); assert.deepEqual(differ(p2, u.now.patch()), []);
  });

  test(`${name}: Store of a patch changes only its bytes in the battery memory; Edit brings it back`, long, async () => {
    const x = await linked(), { u, api } = x, want = wanted(x), d = T.initPatch('OURS', { '00.12': 1, '00.20': 7, '02.10': 2 }), playing = u.now.patch();
    obj('patch').slots.store(0, 99, api.ctx, d); assert.equal(await obj('patch').slots.stored(api, 0, 99, d), true); want.set(d, M.AT.patch(99));
    assert.deepEqual(differ(u.store(), want), []); assert.deepEqual(differ(u.now.patch(), playing), []);
    assert.equal(obj('patch').slots.names(0, api.ctx)[99], 'OURS');
    assert.deepEqual(differ(used(await obj('patch').slots.fetch(api, 0, 99)), used(d)), []);
    assert.notEqual(M.patchName(await obj('patch').slots.fetch(api, 1, 99)), 'OURS', 'the second bank is the presets'); // from the factory both banks hold the same
  });

  test(`${name}: Store of a cabinet and of tone wheels changes only their bytes; they are then heard; the settings are as they were`, long, async () => {
    const x = await linked(), { u, api } = x, want = wanted(x), settings = u.now.settings(), cab = T.initCabinet('My box'), set = T.initWheels(0, 'My set');
    cab[P.offsetOf('1E.2')] = 9; set[40] = 0xf3;
    obj('cabinet').slots.store(0, 7, api.ctx, cab); assert.equal(await obj('cabinet').slots.stored(api, 0, 7, cab), true); want.set(cab, M.AT.cabinet(7));
    assert.deepEqual(differ(u.store(), want), []); assert.deepEqual(differ(u.now.cabinet(), cab), []);
    for (const v of [0xf4, 0xf5]) { // the second time into the set in use
      set[41] = v; obj('wheels').slots.store(0, 3, api.ctx, set); assert.equal(await obj('wheels').slots.stored(api, 0, 3, set), true); want.set(set.slice(1), M.AT.wheels(0, 3));
      assert.deepEqual(differ(u.store(), want), []); assert.deepEqual(differ(u.now.wheels(), set), []);
    }
    assert.ok(!api.sent.some(bad)); assert.deepEqual(differ(u.now.settings(), settings), []);
  });

  test(`${name}: a whole ALL DUMP sent back as the Branch Library sends it: all taken, stored sounds and settings stay`, long, async () => {
    shared?.api.stop();
    const u = unit(), settings = u.now.settings(), store = u.store(), api = connect(u);
    try {
      const mem = await M.L.read(api, M.KIND.ALL, { fresh: true });
      const list = X.dump(16, M.KIND.ALL, mem).filter((m) => !def.skipOnSend(m)); let taken = 0;
      api.stop(); await new Promise((r) => setImmediate(r)); u.b.scif[0].out.length = 0;
      for (const m of list) { u.b.scif[0].in.push(...m); for (let i = 0; i < 60 && u.b.scif[0].out.filter((x) => x === 0xf7).length === 0; i++) u.b.run(5e5); const out = u.b.scif[0].out.splice(0).filter((x) => x < 0xf8); if (out[7] === 0 && out[5] === 0x14) taken++; }
      assert.equal(taken, two ? 469 : 468); u.b.run(3e8);
      assert.deepEqual(differ(u.store(), store), []); assert.deepEqual(differ(u.now.settings(), settings), []);
    } finally { api.stop(); }
  });
}
