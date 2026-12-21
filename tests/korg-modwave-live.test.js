// modwave: live editing of the Performance and Program pages over the USB link (row 71; js/devices/defs/
// korg-modwave-live.js). No instrument and no bridge are needed: a fake live session stands for the bridge (the
// bridge's own side, with the modwave profile's live config, is tests/korg-live.test.js and tests/korg-modwave-link.test.js).
//
// What must hold: a page change becomes one SetValue per changed value at the parameter's object (a value, the name
// as a string, a wavetable as its uuid, a routing's value at its route path), or the whole sound where the changes do
// not account for it (a routing added); the category sends nothing (the edit buffer has none); the Program page goes
// to layer A of the buffer and leaves the rest as the unit holds it; a type the unit rebuilt is read again; the pages
// take what the modwave holds after a round and follow its own changes but not the echoes of their sets; a page that
// holds another sound sends nothing until its next change; without a bridge nothing is opened or sent.
import test from 'node:test';
import assert from 'node:assert/strict';

import def from '../js/devices/defs/korg-modwave.js';
import { Emitter } from '../js/core/emitter.js';
import { ModwaveLive, liveOf, editorOf, leaves, leavesOf, sameLeaves, layerA, withLayerA, viewOf, planPage, valueOf, ROOT, MOST_SETS } from '../js/devices/defs/korg-modwave-live.js';
import * as M from '../js/devices/defs/korg-modwave-model.js';
import * as PB from '../js/devices/defs/korg-modwave-pb.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { LinkError, bytesToB64, b64ToBytes } from '../js/core/link/korg-link.js';

const PERF = def.objects.find((o) => o.key === 'perf');
const PROG = def.objects.find((o) => o.key === 'prog');
const OBJS = { perf: PERF, prog: PROG };
const P = (obj, k) => { const p = obj.params.find((x) => x.key === k); assert.ok(p, k); return p; };
const AMP = { perf: P(PERF, 'LA.DW.Am.LP2.Va'), prog: P(PROG, 'DW.Am.LP2.Va') };
const WT = P(PERF, 'LA.DW.Os.WTO.WTAU');
const FILTER = P(PERF, 'LA.DW.Fi#');
const ROUTE = { perf: P(PERF, 'mod.A.0.amt'), prog: P(PROG, 'mod.L.0.amt') };
const CATEGORY = P(PERF, 'category');
const LA = `${ROOT}|Tracks|0|Object|Program`;
const V = `${LA}|Patches|0|Object|Voice`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, ms = 3000, what = 'condition') {
  const end = Date.now() + ms;
  for (;;) {
    if (await check()) return;
    if (Date.now() > end) assert.fail(`timed out waiting for ${what}`);
    await sleep(5);
  }
}
const msgOf = (d) => Uint8Array.from(M.unpack(d).msg);
const edited = (obj, d, p, v) => { const x = Uint8Array.from(d); writeParam(x, p, v); assert.equal(readParam(x, p), v, p.key); return x; };
const nameIn = (perf) => String(PB.decode(perf, 'Performance').name ?? '').trim();
/** The unit's category of a sound (the editor's own category() gives the Head Library's id). */
const catOf = (d) => String(M.model(d).info.instrument_main_category?.[0] ?? '');
/** A performance's leaves without layer A's program (what a program sent as layer A must leave alone). */
const outsideLayerA = (perf) => new Map([...leaves(perf, 'Performance')].filter(([k]) => !k.startsWith('track.0.instrument_track.Program.')));

// ------------------------------------------------------------------ fakes: the editor, the link, the live session
class FakeEditor extends Emitter {
  constructor(data = {}) {
    super();
    this.objectData = {};
    for (const [k, d] of Object.entries(data)) if (d) this.objectData[k] = Uint8Array.from(d);
    this.loadedKeys = new Set(Object.keys(this.objectData));
    this.destroyed = false;
  }
  setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); this.loadedKeys.add(key); this.emit('object', key); }
  get ctx() { return { data: this.objectData }; }
}
/** The modwave's edit buffer (a Performance message) behind a fake live session: it takes every set as sent. */
function fakeModwave(perf, { bridge = true } = {}) {
  const u = { perf: Uint8Array.from(perf), calls: [], opens: [], closed: 0, onEvent: null, onState: null, delay: 0, onSet: null, stop: null, fill: null, g: null, from: 'perf' };
  // what a set carries: the page when it was sent (the Program page as layer A)
  u.taken = () => (u.from === 'prog' ? withLayerA(u.perf, msgOf(u.g.objectData.prog)) : msgOf(u.g.objectData.perf));
  u.session = () => ({
    async liveOp(op, args = {}) {
      u.calls.push([op, op === 'set' ? args.values : op === 'edit' ? b64ToBytes(args.buffer) : null]);
      if (u.stop) { const e = u.stop; u.stop = null; throw e; }
      const page = op === 'set' ? u.taken() : null;
      if (u.delay) await sleep(u.delay);
      if (op === 'backup' || op === 'read') return { buffer: bytesToB64(u.perf) };
      if (op === 'edit') {
        const sent = b64ToBytes(args.buffer);
        u.perf = u.fill ? u.fill(sent) : sent;
        return { bytes: sent.length, tries: 1, equal: Buffer.from(u.perf).equals(Buffer.from(sent)), buffer: bytesToB64(u.perf) };
      }
      if (op === 'set') {
        if (u.onSet) return { results: u.onSet(args.values, page) };
        u.perf = page;
        return { results: args.values.map((x) => ({ path: x.path, sent: x.value, result: 'RESULT_OK', value: x.value, text: 'x', taken: true })) };
      }
      throw new Error(`no op ${op}`);
    },
    events(onEvent, { onState } = {}) { u.onEvent = onEvent; u.onState = onState; return { stop() {} }; },
    async close() { u.closed++; },
  });
  u.link = {
    async probe() { return bridge; },
    async ensure() { if (!bridge) throw new LinkError('no-bridge', 'no bridge'); },
    unit: { address: '169.254.9.4', adapterAddress: '169.254.255.46' },
    korg: { async open(address, opt) { u.opens.push(opt); return u.session(); } },
    // the reads session (editBuffer: the performance in use with its name and category)
    run: (fn) => fn({ async readEditBuffer() { return { perf: u.perf, rowId: 7, info: { name: nameIn(u.perf), instrument_main_category: ['Lead'] }, name: nameIn(u.perf) }; } }),
  };
  return u;
}
const sets = (u) => u.calls.filter((c) => c[0] === 'set').map((c) => c[1]);
const ops = (u) => u.calls.map((c) => c[0]);
const count = (u, op) => ops(u).filter((o) => o === op).length;
/** An editor live on the fake (its pages started as shown). */
async function liveFor(u, data, kinds = Object.keys(data)) {
  const g = new FakeEditor(data);
  u.g = g;
  g.modwaveLink = u.link;
  const L = new ModwaveLive(g, OBJS, u.link);
  for (const k of kinds) await L.start(k);
  await until(() => !L.busy && kinds.every((k) => L.pages[k].mode !== 'idle' || L.state !== 'open'), 2000, 'live');
  return { g, L };
}
/** A control on a page: writeParam, then the page's live editing (as the object's sendParam does). */
function turn(g, L, kind, p, v) {
  const d = g.objectData[kind];
  assert.ok(writeParam(d, p, v), p.key);
  L.param(kind, p, d);
}
const settled = (L) => until(() => !L.busy, 2000, 'the round');

// ------------------------------------------------------------------ pieces
test('modwave live: leaves, layer A and the plans of page changes', () => {
  const d = PERF.init();
  const l = leavesOf(d);
  assert.ok(l.size > 1000, `${l.size} leaves`);
  assert.ok([...l.keys()].some((k) => k.startsWith('track.0.instrument_track.Program.patch.0.data<DwxModel>.')), 'a patch\'s DwxModel read as values');
  assert.equal(l.get('name'), String(PB.decode(msgOf(d), 'Performance').name), 'the name as stored');
  // the same sound encoded afresh: the same leaves; a value changed: not
  const fresh = PB.encode(PB.decode(msgOf(d), 'Performance'));
  assert.ok(sameLeaves(leaves(fresh, 'Performance'), l));
  assert.ok(!sameLeaves(leavesOf(edited(PERF, d, AMP.perf, 50)), l));
  // layer A: the Init Performance's is the Init Program; put back, the performance is as it was
  const a = layerA(msgOf(d));
  assert.ok(sameLeaves(leaves(a, 'Program'), leavesOf(PROG.init())));
  assert.ok(sameLeaves(leaves(withLayerA(msgOf(d), a), 'Performance'), l));
  const other = msgOf(edited(PROG, PROG.init(), AMP.prog, 33));
  const mixed = withLayerA(msgOf(d), other);
  assert.equal(readParam(viewOf('prog', mixed), AMP.prog), 33);
  assert.ok(sameLeaves(outsideLayerA(mixed), outsideLayerA(msgOf(d))), 'layer B and the performance\'s settings stay');
  assert.equal(catOf(viewOf('prog', mixed)), 'User', 'a program of its own: the user category');

  // plans: a value, a wavetable, a routing's intensity, the name; a routing added and many values: the whole sound
  const plan = (p, v, obj = PERF, base = d) => planPage(obj, edited(obj, base, p, v), base, new Map([[p.key, p]]));
  assert.deepEqual(plan(AMP.perf, 64), { sets: [{ path: `${V}|Amp|Level`, value: { int_value: 64 } }], whole: false, why: [] });
  assert.deepEqual(plan(AMP.prog, 64, PROG, PROG.init()).sets, [{ path: `${V}|Amp|Level`, value: { int_value: 64 } }], 'a program\'s value: layer A\'s object');
  const wt = plan(WT, WT.get(d) === 71 ? 72 : 71);
  assert.deepEqual(wt.sets, [{ path: `${V}|Oscillator 1|Wave Table|Wave Table A`, value: { uuid_value: bytesToB64(PERF.unitTarget(WT, edited(PERF, d, WT, WT.get(d) === 71 ? 72 : 71)).value) } }]);
  assert.equal(b64ToBytes(wt.sets[0].value.uuid_value).length, 16);
  assert.deepEqual(plan(ROUTE.perf, 500).sets, [{ path: `${V}|Oscillator 1|Wave Table|Position|0|Intensity`, value: { int_value: 500 } }]);
  assert.deepEqual(plan(ROUTE.prog, -700, PROG, PROG.init()).sets, [{ path: `${V}|Oscillator 1|Wave Table|Position|0|Intensity`, value: { int_value: -700 } }]);
  const named = PERF.nameField.set(Uint8Array.from(d), 'Live Name');
  assert.deepEqual(planPage(PERF, named, d, new Map()).sets, [{ path: `${ROOT}|Name`, value: { string_value: 'Live Name' } }]);
  const pnamed = PROG.nameField.set(PROG.init(), 'Layer Name');
  assert.deepEqual(planPage(PROG, pnamed, PROG.init(), new Map()).sets, [{ path: `${LA}|Name`, value: { string_value: 'Layer Name' } }]);
  // a routing added: no parameter names it
  const routed = Uint8Array.from(d);
  const m = M.model(routed);
  assert.ok(M.addModulation(m, AMP.perf.meta.leaf.segs.slice(0, -1), { source: 1, intensity: 0, float: AMP.perf.meta.leaf.ftype === 'f32' }));
  M.commit(routed, m);
  assert.equal(planPage(PERF, routed, d, new Map()).whole, true);
  // a value named but another changed too: the whole sound
  const two = edited(PERF, edited(PERF, d, AMP.perf, 10), ROUTE.perf, 100);
  assert.equal(planPage(PERF, two, d, new Map([[AMP.perf.key, AMP.perf]])).whole, true);
  assert.equal(planPage(PERF, d, d, new Map(Array.from({ length: MOST_SETS + 1 }, (_, i) => [`k${i}`, AMP.perf]))).whole, true);
  assert.deepEqual([valueOf({ kind: 'int', value: -5 }), valueOf({ kind: 'int', value: 2 ** 33 }), valueOf({ kind: 'string', value: 'A' })],
    [{ int_value: -5 }, { int_64_value: 2 ** 33 }, { string_value: 'A' }]);
});

// ------------------------------------------------------------------ the controller
test('modwave live: no bridge: nothing is opened or sent, and the pages are as before', async () => {
  const d = PERF.init();
  const u = fakeModwave(msgOf(d), { bridge: false });
  const { g, L } = await liveFor(u, { perf: d });
  assert.equal(L.state, 'none');
  assert.equal(L.badge('perf'), null);
  turn(g, L, 'perf', AMP.perf, 70);
  g.setObjectData('perf', PERF.nameField.set(Uint8Array.from(g.objectData.perf), 'X'));
  await sleep(20);
  assert.deepEqual([u.opens.length, u.calls.length], [0, 0]);
  assert.equal(readParam(g.objectData.perf, AMP.perf), 70);
  // the pages send no MIDI, live or not
  for (const obj of [PERF, PROG]) assert.equal(obj.sendParam(obj.params[5], 1, obj.init(), g.ctx), null, obj.key);
  assert.equal(PERF.notLive, true);
  L.close();
});

test('modwave live: a value, the name, a wavetable, a routing\'s intensity: one set each, read back', async () => {
  const d = PERF.init();
  const u = fakeModwave(msgOf(d));
  const { g, L } = await liveFor(u, { perf: d });
  assert.deepEqual([L.state, L.pages.perf.mode, u.opens], ['open', 'on', [{ adapter: '169.254.255.46', live: true }]]);
  assert.equal(L.badge('perf').text, 'Live');
  assert.deepEqual(ops(u), ['backup'], 'the edit buffer the session opened with');
  // a control
  turn(g, L, 'perf', AMP.perf, 64);
  await until(() => count(u, 'read') === 1, 2000, 'the round');
  assert.deepEqual(sets(u), [[{ path: `${V}|Amp|Level`, value: { int_value: 64 } }]]);
  assert.deepEqual(ops(u), ['backup', 'set', 'read']);
  await settled(L);
  // the name box (the 'object' event)
  g.setObjectData('perf', PERF.nameField.set(Uint8Array.from(g.objectData.perf), 'Live Name'));
  await until(() => sets(u).length === 2, 2000, 'the name');
  assert.deepEqual(sets(u)[1], [{ path: `${ROOT}|Name`, value: { string_value: 'Live Name' } }]);
  await settled(L);
  // a wavetable: its uuid
  const wt = WT.get(g.objectData.perf) === 71 ? 72 : 71;
  turn(g, L, 'perf', WT, wt);
  await until(() => sets(u).length === 3, 2000, 'the wavetable');
  assert.deepEqual(sets(u)[2], [{ path: `${V}|Oscillator 1|Wave Table|Wave Table A`, value: { uuid_value: bytesToB64(PERF.unitTarget(WT, g.objectData.perf).value) } }]);
  await settled(L);
  // a routing's intensity: at its route path
  turn(g, L, 'perf', ROUTE.perf, 900);
  await until(() => sets(u).length === 4, 2000, 'the intensity');
  assert.deepEqual(sets(u)[3], [{ path: `${V}|Oscillator 1|Wave Table|Position|0|Intensity`, value: { int_value: 900 } }]);
  await settled(L);
  assert.ok(sameLeaves(leaves(u.perf, 'Performance'), leavesOf(g.objectData.perf)), 'the modwave holds the page');
  assert.deepEqual([count(u, 'edit'), L.pages.perf.touched.size], [0, 0]);
  L.close();
});

test('modwave live: a routing added sends the whole performance; the category sends nothing', async () => {
  const d = PERF.init();
  const u = fakeModwave(msgOf(d));
  const { g, L } = await liveFor(u, { perf: d });
  // the category: not in the edit buffer (Store / Write over keep it)
  const other = CATEGORY.options.find(([x]) => x !== CATEGORY.get(d))[0];
  turn(g, L, 'perf', CATEGORY, other);
  await sleep(60);
  await settled(L);
  assert.deepEqual(ops(u), ['backup'], 'nothing sent');
  assert.equal(CATEGORY.get(g.objectData.perf), other);
  // a routing added (the Add modulation action: the model, then the page's data)
  const x = Uint8Array.from(g.objectData.perf);
  const m = M.model(x);
  assert.ok(M.addModulation(m, AMP.perf.meta.leaf.segs.slice(0, -1), { source: 1, intensity: 0, float: AMP.perf.meta.leaf.ftype === 'f32' }));
  M.commit(x, m);
  g.setObjectData('perf', x);
  await until(() => count(u, 'edit') === 1, 2000, 'the whole performance');
  await settled(L);
  assert.deepEqual(sets(u), []);
  assert.ok(sameLeaves(leaves(u.perf, 'Performance'), leavesOf(g.objectData.perf)));
  assert.deepEqual([L.pages.perf.last.whole, L.pages.perf.last.equal], [true, true]);
  assert.equal(CATEGORY.get(g.objectData.perf), other, 'the page keeps its category');
  L.close();
});

test('modwave live: a type the unit rebuilt is read again; what the modwave keeps comes into the page', async () => {
  const d = PERF.init();
  const u = fakeModwave(msgOf(d));
  const { g, L } = await liveFor(u, { perf: d });
  const type = FILTER.options.find(([x]) => x !== FILTER.get(d) && x < 1000)[0];
  u.onSet = (values, page) => {
    u.perf = page;
    return values.map((x) => ({ path: x.path, sent: x.value, result: 'RESULT_OK', value: x.value, text: 'x', taken: true, ...(x.path.endsWith('|Filter|Type') ? { rebuilt: x.path.slice(0, x.path.lastIndexOf('|')) } : {}) }));
  };
  turn(g, L, 'perf', FILTER, type);
  await until(() => count(u, 'read') === 1, 2000, 'the read after the set');
  assert.deepEqual(sets(u), [[{ path: `${V}|Filter|Type`, value: { int_value: type } }]]);
  // the unit's own values of the new type: in the page after the second read
  u.perf = msgOf(edited(PERF, edited(PERF, g.objectData.perf, AMP.perf, 77), FILTER, type));
  await until(() => count(u, 'read') === 2, 2000, 'the read again');
  await settled(L);
  assert.equal(readParam(g.objectData.perf, AMP.perf), 77);
  assert.equal(sets(u).length, 1, 'following sends nothing back');
  // a clamp: the modwave keeps 99 where 120 was asked... the page shows 99 after the round
  u.onSet = (values) => {
    u.perf = msgOf(edited(PERF, g.objectData.perf, ROUTE.perf, 99));
    return values.map((x) => ({ path: x.path, sent: x.value, result: 'RESULT_OK', value: { int_value: 99 }, text: '99', taken: false }));
  };
  turn(g, L, 'perf', ROUTE.perf, 120);
  await until(() => readParam(g.objectData.perf, ROUTE.perf) === 99, 2000, 'the clamp in the page');
  L.close();
});

test('modwave live: the modwave\'s own changes come into the page, not the echoes; a performance chosen brings its name and category', async () => {
  const d = PERF.init();
  const u = fakeModwave(msgOf(d));
  const { g, L } = await liveFor(u, { perf: d });
  const reads = count(u, 'read');
  u.perf = msgOf(edited(PERF, g.objectData.perf, AMP.perf, 33));
  u.onEvent({ object_id: '5', path: `${V}|Amp|Level`, object_value_changed: { value: { int_value: 33 }, value_as_text: '33' } });
  await until(() => readParam(g.objectData.perf, AMP.perf) === 33, 2000, 'the knob in the page');
  assert.equal(count(u, 'read'), reads + 1);
  assert.deepEqual(sets(u), [], 'following sends nothing back');
  // echoes, the session's own notifications and objects outside the buffer read nothing
  u.onEvent({ object_id: '5', path: `${V}|Amp|Level`, echo: true, object_value_changed: {} });
  u.onEvent({ object_id: '999', own: true, undo_status_changed: {} });
  u.onEvent({ object_id: '7', path: '|System Preferences|Master Tune', object_value_changed: {} });
  await sleep(250);
  assert.equal(count(u, 'read'), reads + 1);
  // a performance chosen on the modwave: its name and category come with it
  u.perf = msgOf(PERF.nameField.set(PERF.init(), 'Chosen On Unit'));
  u.onEvent({ object_id: '11', path: '|Current Performance|Select', object_value_changed: { value: { int_64_value: '600' } } });
  await until(() => PERF.name(g.objectData.perf) === 'Chosen On Unit', 2000, 'the chosen performance');
  assert.equal(catOf(g.objectData.perf), 'Lead');
  L.close();
});

test('modwave live: the Program page goes to layer A; the Performance page follows it', async () => {
  const perf = PERF.init();
  const u = fakeModwave(msgOf(perf));
  u.from = 'prog';
  const { g, L } = await liveFor(u, { perf, prog: PROG.init() });
  assert.deepEqual([L.pages.perf.mode, L.pages.prog.mode], ['on', 'on'], 'the Init Program is layer A of the Init Performance');
  assert.equal(u.opens.length, 1, 'one live session for both pages');
  assert.equal(L.badge('prog').text, 'Live');
  const before = outsideLayerA(u.perf);
  turn(g, L, 'prog', AMP.prog, 42);
  await until(() => sets(u).length === 1 && !L.busy, 2000, 'the set');
  assert.deepEqual(sets(u)[0], [{ path: `${V}|Amp|Level`, value: { int_value: 42 } }]);
  assert.equal(readParam(g.objectData.perf, AMP.perf), 42, 'the Performance page shows layer A as the modwave holds it');
  // a routing added on the Program page: the whole program as layer A, the rest of the buffer as the unit holds it
  const x = Uint8Array.from(g.objectData.prog);
  const m = M.model(x);
  assert.ok(M.addModulation(m, AMP.prog.meta.leaf.segs.slice(0, -1), { source: 1, intensity: 0, float: AMP.prog.meta.leaf.ftype === 'f32' }));
  M.commit(x, m);
  g.setObjectData('prog', x);
  await until(() => count(u, 'edit') === 1 && !L.busy, 2000, 'the whole program');
  assert.ok(sameLeaves(leaves(layerA(u.perf), 'Program'), leavesOf(g.objectData.prog)), 'layer A is the page\'s program');
  assert.ok(sameLeaves(outsideLayerA(u.perf), before), 'layer B and the performance\'s settings untouched');
  assert.ok(sameLeaves(leaves(layerA(msgOf(g.objectData.perf)), 'Program'), leavesOf(g.objectData.prog)), 'the Performance page followed');
  // the program's name: layer A's Name object
  g.setObjectData('prog', PROG.nameField.set(Uint8Array.from(g.objectData.prog), 'Layer Live'));
  await until(() => sets(u).length === 2 && !L.busy, 2000, 'the name');
  assert.deepEqual(sets(u)[1], [{ path: `${LA}|Name`, value: { string_value: 'Layer Live' } }]);
  L.close();
});

test('modwave live: a layer A value set on the Performance page goes once; the Program page follows it, sending nothing back', async () => {
  // found on the unit (2026-12-21): the Program page, unchanged, pushed its old layer A back after the Performance
  // page's set, so every layer A value came back as it was
  const perf = PERF.init();
  const u = fakeModwave(msgOf(perf));
  const { g, L } = await liveFor(u, { perf, prog: PROG.init() });
  assert.deepEqual([L.pages.perf.mode, L.pages.prog.mode], ['on', 'on']);
  turn(g, L, 'perf', AMP.perf, 37);
  await until(() => sets(u).length === 1 && !L.busy, 2000, 'the set');
  await sleep(50);
  await settled(L);
  assert.deepEqual(sets(u), [[{ path: `${V}|Amp|Level`, value: { int_value: 37 } }]]);
  assert.equal(count(u, 'edit'), 0, 'no whole sound sent back');
  assert.equal(readParam(g.objectData.perf, AMP.perf), 37);
  assert.equal(readParam(g.objectData.prog, AMP.prog), 37, 'the Program page shows layer A as the modwave holds it');
  assert.ok(sameLeaves(leaves(layerA(u.perf), 'Program'), leavesOf(g.objectData.prog)));
  // and a value of layer A changed on the Program page next: one set, the Performance page follows
  u.from = 'prog';
  turn(g, L, 'prog', AMP.prog, 55);
  await until(() => sets(u).length === 2 && !L.busy, 2000, 'the second set');
  await settled(L);
  assert.equal(count(u, 'edit'), 0);
  assert.equal(readParam(g.objectData.perf, AMP.perf), 55);
  L.close();
});

test('modwave live: pages with nothing of their own take the modwave\'s sound', async () => {
  const unitPerf = msgOf(PERF.nameField.set(edited(PERF, PERF.init(), AMP.perf, 21), 'On The Unit'));
  const u = fakeModwave(unitPerf);
  const { g, L } = await liveFor(u, {}, ['perf', 'prog']);
  assert.deepEqual([L.pages.perf.mode, L.pages.prog.mode], ['on', 'on']);
  assert.equal(PERF.name(g.objectData.perf), 'On The Unit');
  assert.equal(catOf(g.objectData.perf), 'Lead', 'with its category');
  assert.equal(readParam(g.objectData.prog, AMP.prog), 21, 'layer A');
  assert.equal(catOf(g.objectData.prog), 'User');
  assert.deepEqual(sets(u), []);
  assert.equal(count(u, 'edit'), 0);
  L.close();
});

test('modwave live: another sound in the page waits for its next change; Play goes through the live session', async () => {
  const unitPerf = msgOf(edited(PERF, PERF.init(), AMP.perf, 40));
  const u = fakeModwave(unitPerf);
  const { g, L } = await liveFor(u, { perf: PERF.init() });
  assert.equal(L.pages.perf.mode, 'differs');
  assert.equal(L.badge('perf').kind, 'warn');
  // not followed until then
  u.perf = msgOf(edited(PERF, edited(PERF, PERF.init(), AMP.perf, 40), ROUTE.perf, 300));
  u.onEvent({ object_id: '5', path: `${V}|Oscillator 1|Wave Table|Position|0|Intensity`, object_value_changed: {} });
  await sleep(250);
  await settled(L);
  assert.equal(readParam(g.objectData.perf, ROUTE.perf), 0, 'not followed');
  assert.deepEqual([sets(u), count(u, 'edit')], [[], 0]);
  // its next change sends it whole
  turn(g, L, 'perf', WT, WT.get(g.objectData.perf) === 71 ? 72 : 71);
  await until(() => L.pages.perf.mode === 'on' && !L.busy, 2000, 'live');
  assert.equal(count(u, 'edit'), 1);
  assert.ok(sameLeaves(leaves(u.perf, 'Performance'), leavesOf(g.objectData.perf)));
  assert.equal(readParam(g.objectData.perf, AMP.perf), 100, 'the page\'s, not the unit\'s');
  // the Generator's Play: through the live session; the page keeps its sound and stops following
  const child = edited(PERF, g.objectData.perf, AMP.perf, 5);
  const r = await L.play(child);
  assert.equal(r.equal, true);
  assert.equal(L.pages.perf.mode, 'differs');
  assert.equal(readParam(g.objectData.perf, AMP.perf), 100);
  assert.equal(nameIn(u.perf), nameIn(msgOf(child)));
  // Send to edit buffer while live: the page whole, and live again
  const sent = await L.sendWhole('perf');
  assert.equal(sent.equal, true);
  await settled(L);
  assert.equal(L.pages.perf.mode, 'on');
  assert.ok(sameLeaves(leaves(u.perf, 'Performance'), leavesOf(g.objectData.perf)));
  // a program played: layer A of the buffer
  const before = outsideLayerA(u.perf);
  await L.play(edited(PROG, PROG.init(), AMP.prog, 11));
  assert.equal(readParam(viewOf('prog', u.perf), AMP.prog), 11);
  assert.ok(sameLeaves(outsideLayerA(u.perf), before));
  L.close();
});

test('modwave live: a whole send the unit loads with other Vector EG steps (End kept at its Start Step) has them set again', async () => {
  // the unit 2026-12-21: steps 2 / 8 / 3 / 5 raised, a buffer with them all 0 loaded -> End 2, Loop End 2; End and
  // Loop End set again after the load gave the buffer byte for byte
  const ES = P(PERF, 'VE.RSG.MC3.MSC.ES2.Va'), LE = P(PERF, 'VE.RSG.MC3.MSC.LES.Va');
  const STEP = `${ROOT}|Vector EG|Master Control|Sequence Control|`;
  const u = fakeModwave(msgOf(PERF.init()));
  const { g, L } = await liveFor(u, { perf: PERF.init() });
  let last = null;
  u.fill = (sent) => { last = sent; return msgOf(edited(PERF, edited(PERF, viewOf('perf', sent), ES, 2), LE, 2)); };
  u.onSet = (values) => {
    assert.ok(values.every((x) => x.path.startsWith(STEP)), 'only the steps');
    u.perf = Uint8Array.from(last);
    return values.map((x) => ({ path: x.path, sent: x.value, result: 'RESULT_OK', value: x.value, text: '0', taken: true }));
  };
  const r = await L.play(edited(PERF, PERF.init(), AMP.perf, 5));
  assert.deepEqual(sets(u).at(-1), ['End Step', 'Loop End Step', 'Loop Start Step', 'Start Step'].map((n) => ({ path: STEP + n, value: { int_value: 0 } })));
  assert.deepEqual([r.fixed, r.equal], [4, true]);
  assert.equal(ES.get(viewOf('perf', u.perf)), 0);
  // a load that brings them: nothing more is sent
  u.fill = null;
  const n = sets(u).length;
  const r2 = await L.play(edited(PERF, PERF.init(), AMP.perf, 6));
  assert.deepEqual([sets(u).length, r2.fixed, r2.equal], [n, undefined, true]);
  L.close();
  assert.ok(g);
});

test('modwave live: changes during a round go in the next with the latest values', async () => {
  const d = PERF.init();
  const u = fakeModwave(msgOf(d));
  const { g, L } = await liveFor(u, { perf: d });
  u.delay = 60;
  turn(g, L, 'perf', AMP.perf, 10);
  await sleep(5);
  for (let v = 15; v <= 50; v += 5) turn(g, L, 'perf', AMP.perf, v);
  await until(() => !L.busy && readParam(viewOf('perf', u.perf), AMP.perf) === 50, 3000, 'the last value');
  await settled(L);
  const s = sets(u);
  assert.ok(s.length <= 3, `${s.length} rounds for 9 changes`);
  assert.deepEqual(s.at(-1), [{ path: `${V}|Amp|Level`, value: { int_value: 50 } }]);
  assert.equal(readParam(g.objectData.perf, AMP.perf), 50);
  assert.equal(count(u, 'edit'), 0);
  L.close();
});

test('modwave live: stopped, taken over, switched off', async () => {
  const d = PERF.init();
  const u = fakeModwave(msgOf(d));
  const { g, L } = await liveFor(u, { perf: d });
  // a lost link stopped the session: a new one (the buffer read again), and the change goes
  u.stop = new LinkError('refused', 'live set: stopped', { reason: 'stopped' });
  turn(g, L, 'perf', AMP.perf, 33);
  await until(() => u.opens.length === 2 && L.pages.perf.mode === 'on' && !L.busy && readParam(viewOf('perf', u.perf), AMP.perf) === 33, 2000, 'a new live session');
  // another page took live editing over
  u.onEvent({ bridge: 'live-ended', why: 'another page opened live editing on this unit' });
  assert.equal(L.state, 'ended');
  assert.equal(L.badge('perf').text, 'Not live');
  const n = u.calls.length;
  turn(g, L, 'perf', AMP.perf, 34);
  await sleep(30);
  assert.equal(u.calls.length, n, 'nothing sent');
  // the badge takes it back (the page changed meanwhile: it differs until its next change); then off
  L.toggle();
  await until(() => L.pages.perf.mode === 'differs' && !L.busy, 2000, 'live again');
  L.toggle();
  assert.equal(L.state, 'off');
  assert.equal(L.badge('perf').text, 'Live off');
  const k = u.calls.length;
  turn(g, L, 'perf', AMP.perf, 35);
  await sleep(30);
  assert.equal(u.calls.length, k, 'off: nothing goes');
  L.close();
});

test('modwave live: the definition wires both pages (badge, sendParam, the editor\'s live editing)', async () => {
  const d = PERF.init();
  const u = fakeModwave(msgOf(d));
  const g = new FakeEditor({ perf: d, prog: PROG.init() });
  u.g = g;
  g.modwaveLink = u.link;      // linkOf(g): the editor's link
  def.restore(g);
  const L = g.modwaveLive;
  assert.ok(L instanceof ModwaveLive);
  assert.equal(liveOf(g, OBJS, u.link), L, 'one per editor');
  assert.equal(editorOf(g.ctx), g);
  assert.equal(editorOf({ data: {} }), null);
  assert.equal(PERF.badge(g), null, 'nothing shown before the bridge answered');
  PROG.badge(g);
  await until(() => L.pages.perf.mode === 'on' && L.pages.prog.mode === 'on' && !L.busy, 2000, 'live');
  const shown = PERF.badge(g);
  assert.equal(shown.text, 'Live');
  assert.equal(typeof shown.onclick, 'function');
  assert.match(PERF.note, /each change goes to the modwave's edit buffer/);
  const x = g.objectData.perf;
  writeParam(x, AMP.perf, 61);
  assert.equal(PERF.sendParam(AMP.perf, 61, x, g.ctx), null, 'nothing as MIDI');
  await until(() => sets(u).length === 1, 2000, 'the set');
  assert.deepEqual(sets(u)[0], [{ path: `${V}|Amp|Level`, value: { int_value: 61 } }]);
  // the Program page's (as layer A)
  await settled(L);
  u.from = 'prog';
  const y = g.objectData.prog;
  writeParam(y, ROUTE.prog, -250);
  PROG.sendParam(ROUTE.prog, -250, y, g.ctx);
  await until(() => sets(u).length === 2, 2000, 'the program\'s set');
  assert.deepEqual(sets(u)[1], [{ path: `${V}|Oscillator 1|Wave Table|Position|0|Intensity`, value: { int_value: -250 } }]);
  // a sendParam with other data (not the page's) is not the page's change
  PERF.sendParam(AMP.perf, 3, PERF.init(), g.ctx);
  await sleep(30);
  assert.equal(sets(u).length, 2);
  // the badge switches it off
  shown.onclick();
  assert.equal(L.state, 'off');
  L.close();
});

test('modwave MIDI channels page: the layers\' channels, zones and receive switches; a change goes live as its values', async () => {
  const { installFakeDom, settle, change } = await import('./helpers/fakedom.js');
  const restore = installFakeDom();
  try {
    const { multiView } = await import('../js/devices/generic/views/multi.js');
    const d = PERF.init();
    const u = fakeModwave(msgOf(d));
    const g = new FakeEditor({ perf: d });
    Object.assign(g, { entry: { model: 'modwave' }, loading: new Set(), setBusy() {}, error: (e) => { throw e; }, nav() {} });
    u.g = g;
    g.modwaveLink = u.link;
    def.restore(g);
    const L = g.modwaveLive;
    PERF.badge(g);
    await until(() => L.pages.perf.mode === 'on' && !L.busy, 2000, 'live');
    // every column's values are the layer's own (the copies in chA / chB), as the page finds them
    const m = PERF.multi;
    assert.equal(m.count, 2);
    for (let i = 0; i < 2; i++) for (const col of m.columns) for (const label of col.params) {
      const p = PERF.params.find((x) => x.section === m.section(i) && x.label === label);
      assert.ok(p && p.hidden, `${m.partLabel(i)} ${label}`);
      for (const q of p.meta.alias) assert.match(q.unitPath, new RegExp(`^\\|Tracks\\|${i}\\|Object\\|`), `${p.key}: layer ${'AB'[i]}'s`);
    }
    assert.ok(!PERF.sections.some((s) => /^ch[AB]$/.test(s.key)), 'on no page of their own');
    const root = document.createElement('div');
    const v = multiView(root, g, {}, PERF);
    await settle(2);
    const rows = () => root.findAll((e) => e.tagName === 'TR' && e.findAll((x) => x.tagName === 'TD').length);
    const rowOf = (L0) => rows().find((tr) => tr.textContent.startsWith(`Layer ${L0}`));
    assert.equal(rows().filter((tr) => /^Layer [AB]/.test(tr.textContent)).length, 2);
    assert.ok(rowOf('A').textContent.includes('Init Program'), 'the program layer A plays');
    const selects = (tr) => tr.findAll((e) => e.tagName === 'SELECT');
    const chSel = (tr) => selects(tr).find((s) => s.getAttribute('title')?.startsWith('The MIDI channel'));
    assert.deepEqual(chSel(rowOf('A')).findAll((e) => e.tagName === 'OPTION').slice(0, 3).map((o) => o.textContent), ['Global', 'None', '1']);
    assert.equal(chSel(rowOf('A')).value, '-2', 'the Init Performance: the Global MIDI Channel');
    assert.ok(rowOf('B').classList.contains('off'), 'layer B is off in the Init Performance');
    // layer B on, then on channel 2: Enable, then Use Global MIDI Channel Off and MIDI Input Channel 2, as sets
    const T = (i, leaf) => `${ROOT}|Tracks|${i}|Object|${leaf}`;
    change(selects(rowOf('B'))[0], '1');
    await until(() => sets(u).length === 1, 2000, 'Enable');
    assert.deepEqual(sets(u)[0], [{ path: T(1, 'Enable'), value: { int_value: 1 } }]);
    await settled(L);
    change(chSel(rowOf('B')), '1');
    await until(() => sets(u).length === 2, 2000, 'the channel');
    assert.deepEqual(sets(u)[1], [{ path: T(1, 'Use Global MIDI Channel'), value: { int_value: 0 } }, { path: T(1, 'MIDI Input Channel'), value: { int_value: 1 } }]);
    await settled(L);
    assert.ok(root.textContent.includes('Layer B: Init Program'), 'By channel');
    // Global again: only Use Global MIDI Channel (the unit keeps the channel)
    change(chSel(rowOf('B')), '-2');
    await until(() => sets(u).length === 3, 2000, 'Global');
    assert.deepEqual(sets(u)[2], [{ path: T(1, 'Use Global MIDI Channel'), value: { int_value: 1 } }]);
    await settled(L);
    assert.ok(sameLeaves(leaves(u.perf, 'Performance'), leavesOf(g.objectData.perf)), 'the modwave holds the page');
    // the Head Library keeps the values once (the copies are hidden)
    const { paramsOf } = await import('../js/devices/patches.js');
    assert.ok(!Object.keys(paramsOf(PERF, g.objectData.perf)).some((k) => /^ch[AB]\./.test(k)));
    v.destroy();
    L.close();
  } finally { restore(); }
});
