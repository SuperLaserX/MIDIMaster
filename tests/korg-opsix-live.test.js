// opsix: live editing of the Program page over the USB link (row 68e; js/devices/defs/korg-opsix-live.js, the map
// korg-opsix-live-map.js generated from the mapper's records on the unit). No instrument and no bridge are needed: a
// fake live session stands for the bridge (the bridge's own side is tests/korg-live.test.js).
//
// What must hold: every object the map names is one the bridge lets a live edit set; a page change becomes one SetValue
// per changed value in the stored form, or the whole program where the map names no single object; the page takes
// what the opsix holds after a round (a clamp) and follows the opsix's own changes but not the echoes of its sets; a
// page that holds another program sends nothing until its next change and does not follow until then; a change made
// while a round runs goes in the next round with only the latest values; without a bridge nothing is opened or sent;
// the Program page sends no MIDI (the Panel page's 22 values go by CC only).
import test from 'node:test';
import assert from 'node:assert/strict';

import def from '../js/devices/defs/korg-opsix.js';
import { Emitter } from '../js/core/emitter.js';
import { MAP } from '../js/devices/defs/korg-opsix-live-map.js';
import { liveMap, objectOf, planSync, storedOf, liveOf, editorOf, OpsixLive, ROOT, MOST_SETS } from '../js/devices/defs/korg-opsix-live.js';
import { leaves, diffLeaves } from '../js/devices/defs/korg-opsix-live-leaves.js';
import { pack, unpack, initProgram, nameOf } from '../js/devices/defs/korg-opsix-program.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import * as PB from '../js/devices/defs/korg-opsix-pb.js';
import { LinkError, bytesToB64, b64ToBytes } from '../js/core/link/korg-link.js';
import { liveRefusal, profileById } from '../server/link/korg-profiles.mjs';

const OPSIX = profileById('opsix');
const PROGRAM = def.objects.find((o) => o.key === 'program');
const PANEL = def.objects.find((o) => o.key === 'panel');
const P = (k) => PROGRAM.params.find((p) => p.key === k);
const V = ROOT + '|Tracks|0|Object|Program|Patches|0|Object|Voice';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(check, ms = 3000, what = 'condition') {
  const end = Date.now() + ms;
  for (;;) {
    if (await check()) return;
    if (Date.now() > end) assert.fail('timed out waiting for ' + what);
    await sleep(5);
  }
}
const perfOf = (d) => Uint8Array.from(unpack(d).perf);
const edited = (d, key, v) => { const x = Uint8Array.from(d); assert.ok(writeParam(x, P(key), v), key); return x; };

// ------------------------------------------------------------------ fakes: the editor, the link, the live session
class FakeEditor extends Emitter {
  constructor(d) { super(); this.objectData = d ? { program: d } : {}; this.loadedKeys = new Set(d ? ['program'] : []); this.destroyed = false; }
  setObjectData(key, data) { this.objectData[key] = Uint8Array.from(data); this.loadedKeys.add(key); this.emit('object', key); }
  get ctx() { return { data: this.objectData }; }
}
/** The opsix's edit buffer behind a fake live session: it takes every value as sent unless onSet says otherwise. */
function fakeOpsix(perf, { bridge = true } = {}) {
  const u = { perf: Uint8Array.from(perf), calls: [], opens: [], closed: 0, onEvent: null, onState: null, delay: 0, onSet: null, stop: null, g: null };
  const info = unpack(initProgram()).info;
  u.session = () => ({
    async liveOp(op, args = {}) {
      u.calls.push([op, op === 'set' ? args.values : null]);
      if (u.stop) { const e = u.stop; u.stop = null; throw e; }
      const page = op === 'set' ? perfOf(u.g.objectData.program) : null;   // what the set carries: the page when it was sent
      if (u.delay) await sleep(u.delay);
      if (op === 'backup' || op === 'read') return { buffer: bytesToB64(u.perf) };
      if (op === 'edit') {
        u.perf = b64ToBytes(args.buffer);
        if (u.fill) u.perf = u.fill(u.perf);     // a value left out: the object's own default (Unison Random: On)
        const equal = Buffer.from(u.perf).equals(Buffer.from(b64ToBytes(args.buffer)));
        return { bytes: u.perf.length, tries: 1, equal, buffer: bytesToB64(u.perf) };
      }
      if (op === 'set') {
        if (u.onSet) return { results: u.onSet(args.values) };
        u.perf = page;   // a unit that takes the page's values as sent (not the page's later changes)
        return { results: args.values.map((x) => ({ path: x.path, sent: x.stored, result: 'RESULT_OK', value: x.stored, text: 'x', taken: true })) };
      }
      throw new Error('no op ' + op);
    },
    events(onEvent, { onState } = {}) { u.onEvent = onEvent; u.onState = onState; return { stop() {} }; },
    async close() { u.closed++; },
  });
  u.link = {
    async probe() { return bridge; },
    async ensure() { if (!bridge) throw new LinkError('no-bridge', 'no bridge'); },
    unit: { address: '169.254.9.4', adapterAddress: '169.254.5.142' },
    korg: { async open(address, opt) { u.opens.push(opt); return u.session(); } },
    // the unit names its buffer (editBufferData: the stored program's info, named as the unit names it)
    async editBuffer() { return { slot: 145, name: 'Unit', data: PROGRAM.nameField.set(pack(u.perf, info), String(PB.decode(u.perf, 'Performance').name || '')) }; },
  };
  return u;
}
const sets = (u) => u.calls.filter((c) => c[0] === 'set').map((c) => c[1]);
const ops = (u) => u.calls.map((c) => c[0]);
async function liveFor(u, d) {
  const g = new FakeEditor(d);
  u.g = g;
  const L = new OpsixLive(g, PROGRAM, u.link);
  await L.start();
  return { g, L };
}

// ------------------------------------------------------------------ the map
test('opsix live: every object of the map is one the bridge lets a live edit set', () => {
  const { exact, multi } = liveMap();
  assert.ok(exact.size > 800, `${exact.size} leaves`);
  assert.ok(multi.size > 0 && multi.size < 40);
  let n = 0;
  for (const [shape, e] of exact) {
    assert.ok('fibs'.includes(e.kind), shape);
    const path = ROOT + e.object.replace(/\{(\d+)\+\}/g, '1').replace(/\{(\d+)\}/g, '0');
    assert.equal(liveRefusal(OPSIX, path), null, `${shape} -> ${path}`);
    n++;
  }
  assert.equal(n, MAP.split('\n').filter((l) => l.trim() && l.includes('\t')).length);
  // indices: an operator's number is its index + 1; an effect's index comes from its leaf's prefix
  assert.equal(objectOf('v:osc.operatorProto.2.output_level_percent.value').path, V + '|Oscillator|OPE3|Output Level');
  assert.equal(objectOf('f:name').path, ROOT + '|Name');
  assert.equal(objectOf('v:filter.four_pole_resonant_low_pass_filter.common.frequency_semitones.value').path, V + '|Filter|Object|Frequency', 'any filter kind\'s common values');
  assert.equal(objectOf('v:nothing.like.this.value'), null);
  assert.deepEqual([storedOf('f', 2.5), storedOf('f', undefined), storedOf('b', true), storedOf('i', undefined), storedOf('s', 'X'), storedOf('i', '123'), storedOf('f', 'x')],
    [{ float_value: 2.5 }, { float_value: 0 }, { int_value: 1 }, { int_value: 0 }, { string_value: 'X' }, null, null]);
});

test('opsix live: page changes become sets in the stored form, or the whole program', () => {
  const plan = (key, v, base = initProgram()) => planSync(diffLeaves(leaves(perfOf(base)), leaves(perfOf(edited(base, key, v)))));
  assert.deepEqual(plan('op1level', 80), { sets: [{ path: V + '|Oscillator|OPE1|Output Level', stored: { float_value: 80 } }], whole: false, why: [] });
  assert.deepEqual(plan('algorithm', 5).sets, [{ path: V + '|Oscillator|Algorithm', stored: { int_value: 5 } }]);
  assert.deepEqual(plan('fCutoff', 9000).sets, [{ path: V + '|Filter|Object|Frequency', stored: { float_value: 90 } }]);
  assert.deepEqual(plan('op4coarse', -3).sets, [{ path: V + '|Oscillator|OPE4|pitch|Coarse Ratio', stored: { int_value: -3 } }]);
  assert.deepEqual(plan('u1from2', 50).sets, [{ path: V + '|Oscillator|User Algorithm|Operator1|Operator2', stored: { float_value: 50 } }]);
  assert.deepEqual(plan('fx1on', 0).sets, [{ path: ROOT + '|Tracks|0|Object|Program|Effect Rack|Insert Effects|0|Object|Enable', stored: { int_value: 0 } }]);
  assert.equal(plan('unison', 4).sets[0].path, ROOT + '|Tracks|0|Object|Program|Voice Assign|Unison Voices');
  // the whole program: a filter type (refused live: its values change with it), a motion lane step (two leaves for
  // one object), the arpeggiator's mode (mode and sort in one value), a value the map does not name
  for (const [k, v] of [['fType', 6], ['sq4m1', 2500], ['arpMode', 4], ['op2attack', 1500]]) assert.equal(plan(k, v).whole, true, k);
  // the name (the box: through the 'object' event)
  const d = initProgram();
  const named = PROGRAM.nameField.set(Uint8Array.from(d), 'Live Name');
  assert.deepEqual(planSync(diffLeaves(leaves(perfOf(d)), leaves(perfOf(named)))).sets, [{ path: ROOT + '|Name', stored: { string_value: 'Live Name' } }]);
  // many values at once (another program): the whole program
  const many = Array.from({ length: MOST_SETS + 1 }, (_, i) => ({ key: `v:osc.operatorProto.0.output_level_percent.modulation_list.modulation.${i}.intensity.value`, from: undefined, to: 1 }));
  assert.equal(planSync(many).whole, true);
});

// ------------------------------------------------------------------ the controller
test('opsix live: no bridge: nothing is opened or sent, and the page is as before', async () => {
  const u = fakeOpsix(perfOf(initProgram()), { bridge: false });
  const { g, L } = await liveFor(u, initProgram());
  assert.equal(L.state, 'none');
  assert.equal(L.badge(), null);
  g.setObjectData('program', edited(g.objectData.program, 'op1level', 70));
  L.changed();
  await sleep(20);
  assert.deepEqual([u.opens.length, u.calls.length], [0, 0]);
  // the Program page sends no MIDI, live or not; the Panel page's 22 values go as CC
  for (const k of ['op1level', 'algorithm', 'fCutoff']) assert.equal(PROGRAM.sendParam(P(k), 1, g.objectData.program, g.ctx), null, k);
  assert.equal(PROGRAM.notLive, true);
  const cc = PANEL.params.filter((p) => p.cc !== undefined && p.send?.(1, { channel: 0 })?.[0] === 0xb0);
  assert.ok(cc.length >= 22, 'the panel values go as CC');
});

test('opsix live: a page change goes to the edit buffer at once and is read back', async () => {
  const d = initProgram();
  const u = fakeOpsix(perfOf(d));
  const { g, L } = await liveFor(u, d);
  assert.deepEqual([L.state, u.opens], ['on', [{ adapter: '169.254.5.142', live: true }]]);
  assert.equal(L.badge().text, 'Live');
  assert.deepEqual(ops(u), ['backup'], 'the edit buffer the session opened with');
  // a control: writeParam, then the object's sendParam (as the editor page does)
  const x = g.objectData.program;
  writeParam(x, P('op1level'), 64);
  assert.equal(PROGRAM.sendParam(P('op1level'), 64, x, g.ctx), null, 'nothing as MIDI');
  assert.equal(editorOf(g.ctx), null, 'only an editor made through liveOf is found by its ctx');
  L.changed();
  await until(() => ops(u).includes('read'), 2000, 'the round');
  assert.deepEqual(sets(u), [[{ path: V + '|Oscillator|OPE1|Output Level', stored: { float_value: 64 } }]]);
  assert.deepEqual(ops(u), ['backup', 'set', 'read']);
  assert.equal(readParam(g.objectData.program, P('op1level')), 64);
  // the name box (the 'object' event)
  g.setObjectData('program', PROGRAM.nameField.set(Uint8Array.from(g.objectData.program), 'Live'));
  await until(() => sets(u).length === 2, 2000, 'the name');
  assert.deepEqual(sets(u)[1], [{ path: ROOT + '|Name', stored: { string_value: 'Live' } }]);
  // a filter type: the whole program
  g.setObjectData('program', edited(g.objectData.program, 'fType', 6));
  await until(() => ops(u).includes('edit'), 2000, 'the whole program');
  assert.deepEqual(leaves(u.perf), leaves(perfOf(g.objectData.program)));
  L.close();
});

test('opsix live: what the opsix keeps comes into the page; its own knobs too, not the echoes', async () => {
  const d = initProgram();
  const u = fakeOpsix(perfOf(d));
  const { g, L } = await liveFor(u, d);
  // a clamp: the opsix keeps 99 where 100 was sent... the page shows 99 after the round
  u.onSet = (values) => { u.perf = perfOf(edited(g.objectData.program, 'op1level', 99)); return values.map((x) => ({ path: x.path, sent: x.stored, result: 'RESULT_OK', value: { float_value: 99 }, text: '99', taken: false })); };
  g.setObjectData('program', edited(g.objectData.program, 'op1level', 98));
  await until(() => readParam(g.objectData.program, P('op1level')) === 99, 2000, 'the clamp in the page');
  u.onSet = null;
  // the opsix's own knob: a notification, then the buffer read, then the page
  const reads = ops(u).filter((o) => o === 'read').length;
  u.perf = perfOf(edited(g.objectData.program, 'fCutoff', 7000));
  u.onEvent({ object_id: '5', path: V + '|Filter|Object|Frequency', object_value_changed: { value: { int_value: 7000 }, value_as_text: '70' } });
  await until(() => readParam(g.objectData.program, P('fCutoff')) === 7000, 2000, 'the knob in the page');
  assert.equal(ops(u).filter((o) => o === 'read').length, reads + 1);
  assert.equal(sets(u).length, 1, 'following sends nothing back');
  // echoes and the session's own notifications read nothing
  u.onEvent({ object_id: '5', path: V + '|Filter|Object|Frequency', echo: true, object_value_changed: {} });
  u.onEvent({ object_id: '999', own: true, undo_status_changed: {} });
  u.onEvent({ object_id: '7', path: '|Meters|Voice Count', object_value_changed: {} });
  await sleep(250);
  assert.equal(ops(u).filter((o) => o === 'read').length, reads + 1);
  // a program chosen on the opsix: its name and category come with it
  u.perf = perfOf(PROGRAM.nameField.set(initProgram(), 'Chosen On Unit'));
  u.onEvent({ object_id: '11', path: '|Current Performance|Select', object_value_changed: { value: { int_64_value: '600' } } });
  await until(() => nameOf(g.objectData.program) === 'Chosen On Unit', 2000, 'the chosen program');
  L.close();
});

test('opsix live: a whole program the opsix fills with a default of its own is set right value by value', async () => {
  const RANDOM = 'track.0.instrument_track.Program.voice_assignment_settings.unison_randomphase_on.value';
  const KEY = 'f:' + RANDOM;
  const d0 = initProgram(), x0 = unpack(d0), m0 = PB.decode(x0.perf, 'Performance');
  PB.setPath(m0, RANDOM, false);
  const d = pack(PB.encode(m0), x0.info, d0.length);
  const u = fakeOpsix(perfOf(d));
  u.fill = (perf) => {                          // Unison Random left out (Off): On on the opsix
    const m = PB.decode(perf, 'Performance');
    if (PB.getPath(m, RANDOM)) return perf;
    PB.setPath(m, RANDOM, true);
    return PB.encode(m);
  };
  const { g, L } = await liveFor(u, d);
  assert.notEqual(leaves(perfOf(d)).get(KEY), true, 'the page holds Off');
  g.setObjectData('program', edited(g.objectData.program, 'fType', 6));
  await until(() => ops(u).filter((o) => o === 'read').length === 1 && !L.busy, 2000, 'the whole program and its fix');
  assert.deepEqual(ops(u), ['backup', 'edit', 'set', 'read']);
  assert.deepEqual(sets(u), [[{ path: ROOT + '|Tracks|0|Object|Program|Voice Assign|Unison Random', stored: { int_value: 0 } }]]);
  assert.deepEqual([L.last.whole, L.last.equal, L.last.fixed], [true, true, 1]);
  assert.deepEqual(leaves(u.perf), leaves(perfOf(g.objectData.program)), 'the opsix holds the page');
  L.close();
});

test('opsix live: changes during a round go in the next with the latest values', async () => {
  const d = initProgram();
  const u = fakeOpsix(perfOf(d));
  const { g, L } = await liveFor(u, d);
  u.delay = 60;
  // one change starts a round; eight more while it runs (no waits between them: a slow machine gives the same rounds)
  g.setObjectData('program', edited(g.objectData.program, 'op1level', 10));
  await sleep(5);
  for (let v = 15; v <= 50; v += 5) g.setObjectData('program', edited(g.objectData.program, 'op1level', v));
  await until(() => !L.busy && readParam(g.objectData.program, P('op1level')) === 50 && leaves(u.perf).get('v:osc.operatorProto.0.output_level_percent.value') === 50, 3000, 'the last value');
  const s = sets(u);
  assert.ok(s.length <= 3, `${s.length} rounds for 9 changes`);
  assert.deepEqual(s.at(-1), [{ path: V + '|Oscillator|OPE1|Output Level', stored: { float_value: 50 } }]);
  L.close();
});

test('opsix live: another program in the page waits for its next change; the opsix is not followed until then', async () => {
  const unitProgram = edited(initProgram(), 'algorithm', 7);
  const u = fakeOpsix(perfOf(unitProgram));
  const { g, L } = await liveFor(u, initProgram());
  assert.equal(L.state, 'differs');
  assert.equal(L.badge().kind, 'warn');
  u.perf = perfOf(edited(unitProgram, 'fCutoff', 5000));
  u.onEvent({ object_id: '5', path: V + '|Filter|Object|Frequency', object_value_changed: {} });
  await sleep(250);
  assert.equal(readParam(g.objectData.program, P('fCutoff')), 13800, 'not followed');
  assert.deepEqual(sets(u), []);
  // its next change sends it (here as the few values that differ)
  g.setObjectData('program', edited(g.objectData.program, 'op2level', 50));
  await until(() => L.state === 'on' && !L.busy, 2000, 'live');
  assert.deepEqual(sets(u).at(-1).map((x) => x.path.split('|').slice(-2).join('|')).sort(), ['OPE2|Output Level', 'Object|Frequency', 'Oscillator|Algorithm'], 'the page whole: its cutoff over the one turned on the opsix');
  assert.deepEqual(leaves(u.perf), leaves(perfOf(g.objectData.program)));
  // the Generator's Play: through the live session; the page keeps its program and stops following
  const child = perfOf(edited(g.objectData.program, 'algorithm', 20));
  const r = await L.play(child);
  assert.equal(r.equal, true);
  assert.equal(L.state, 'differs');
  assert.equal(readParam(g.objectData.program, P('algorithm')), 0);
  L.close();

  // nothing of the page's own yet: the opsix's edit buffer comes in
  const u2 = fakeOpsix(perfOf(unitProgram));
  const { g: g2, L: L2 } = await liveFor(u2, null);
  assert.equal(L2.state, 'on');
  assert.equal(readParam(g2.objectData.program, P('algorithm')), 7);
  assert.deepEqual(sets(u2), []);
  L2.close();
});

test('opsix live: taken over, stopped, switched off', async () => {
  const d = initProgram();
  const u = fakeOpsix(perfOf(d));
  const { g, L } = await liveFor(u, d);
  // a lost link stopped the session: a new one (the buffer read again), and the change goes
  u.stop = new LinkError('refused', 'live set: stopped', { reason: 'stopped' });
  g.setObjectData('program', edited(g.objectData.program, 'op1level', 33));
  await until(() => u.opens.length === 2 && sets(u).length === 2 && L.state === 'on' && !L.busy, 2000, 'a new live session');
  assert.equal(leaves(u.perf).get('v:osc.operatorProto.0.output_level_percent.value'), 33);
  // another page took live editing over
  u.onEvent({ bridge: 'live-ended', why: 'another page opened live editing on this unit' });
  assert.equal(L.state, 'ended');
  g.setObjectData('program', edited(g.objectData.program, 'op1level', 34));
  await sleep(30);
  assert.equal(sets(u).length, 2, 'nothing sent');
  // the badge takes it back (the page changed meanwhile: it differs until its next change); then off
  L.toggle();
  await until(() => L.state === 'differs', 2000, 'live again');
  L.toggle();
  assert.equal(L.state, 'off');
  assert.equal(L.badge().text, 'Live off');
  const n = u.calls.length;
  g.setObjectData('program', edited(g.objectData.program, 'op1level', 35));
  await sleep(30);
  assert.equal(u.calls.length, n, 'off: nothing goes');
  L.close();
});

test('opsix live: the definition wires the Program page (badge, sendParam, the editor\'s live editing)', async () => {
  const d = initProgram();
  const u = fakeOpsix(perfOf(d));
  const g = new FakeEditor(d);
  u.g = g;
  g.opsixLink = u.link;      // linkOf(g) gives the editor's link
  const L = liveOf(g, PROGRAM, u.link);
  assert.equal(editorOf(g.ctx), g);
  const b = PROGRAM.badge(g);  // shown: starts live editing
  assert.equal(b, null, 'nothing shown before the bridge answered');
  await until(() => L.state === 'on', 2000, 'live');
  const shown = PROGRAM.badge(g);
  assert.equal(shown.text, 'Live');
  assert.equal(typeof shown.onclick, 'function');
  const x = g.objectData.program;
  writeParam(x, P('algorithm'), 9);
  PROGRAM.sendParam(P('algorithm'), 9, x, g.ctx);
  await until(() => sets(u).length === 1, 2000, 'the set');
  assert.deepEqual(sets(u)[0], [{ path: V + '|Oscillator|Algorithm', stored: { int_value: 9 } }]);
  L.close();
});
