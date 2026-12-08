// Yamaha TG33 vectors (js/devices/defs/yamaha-tg33-vector-data.js and the Vector page, yamaha-tg33-vector.js): the
// meters against the TG33's own vector pages (run in the emulator, tools/yamaha/tg33_vector.mjs; skipped when the
// sweep is absent), reading and writing the steps, the tools, recordings, and the page in a small DOM.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import def, { initVoice } from '../js/devices/defs/yamaha-tg33.js';
import * as V from '../js/devices/defs/yamaha-tg33-vector-data.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { Emitter } from '../js/core/emitter.js';
import { installFakeDom, change } from './helpers/fakedom.js';

const sweep = (kind) => new URL(`../re/tg33/work/vector_${kind}.json`, import.meta.url);

for (const kind of ['level', 'detune']) {
  test(`TG33 vector meters: mixAt equals the ${kind} page of the TG33 at every position swept`, { skip: !existsSync(sweep(kind)) && 'no sweep in re/tg33/work' }, () => {
    const rows = JSON.parse(readFileSync(sweep(kind), 'utf8'));
    assert.ok(rows.length >= 1000);
    for (const r of rows) assert.deepEqual(V.mixAt(r.x, r.y), { A: r.A, B: r.B, C: r.C, D: r.D }, `X ${r.x} Y ${r.y}: ${r.top}`);
  });
}

test('TG33 vector meters: each element is loudest at its own side and silent at the opposite one', () => {
  const sides = { A: [0, 31], B: [0, -31], C: [31, 0], D: [-31, 0] };
  const opposite = { A: 'B', B: 'A', C: 'D', D: 'C' };
  for (const [e, [x, y]] of Object.entries(sides)) {
    const m = V.mixAt(x, y);
    assert.equal(m[e], Math.max(...Object.values(m)), `${e} loudest at its side`);
    assert.equal(m[opposite[e]], 0, `${opposite[e]} silent opposite ${e}`);
  }
});

const vecOf = (steps, loop = false) => ({ steps: steps.map(([x, y, time]) => ({ x, y, time })), loop, rate: 160 });
function written(kind, steps, loop) {
  const d = initVoice();
  for (const [o, v] of V.vectorWrites(d, kind, steps, loop)) d[o] = v;
  return d;
}

test('TG33 vectors: steps written are read back, with End or Rpt on the last one and the top bits kept', () => {
  for (const kind of ['level', 'detune']) {
    const d0 = initVoice();
    const init = V.readVector(d0, kind);
    assert.ok(init.steps.length >= 1 && !init.loop, `${kind}: the init voice ends`);
    const steps = vecOf([[0, 0, 9], [31, -31, 0], [-31, 31, 253], [5, -7, 0]]).steps;
    for (const loop of [false, true]) {
      const d = written(kind, steps, loop);
      const back = V.readVector(d, kind);
      assert.equal(back.loop, loop);
      assert.deepEqual(back.steps.map((s) => [s.x, s.y]), steps.map((s) => [s.x, s.y]));
      assert.deepEqual(back.steps.slice(0, -1).map((s) => s.time), steps.slice(0, -1).map((s) => s.time));
      assert.equal(back.steps[3].time, loop ? V.RPT : V.END);
      const f = V.KINDS[kind].first;
      for (let i = 0; i < 4; i++) for (const k of [1, 2]) assert.equal(d[f + i * 3 + k] & 0xc0, d0[f + i * 3 + k] & 0xc0, 'top bits kept');
      // the other vector is not touched
      const other = kind === 'level' ? 'detune' : 'level';
      assert.deepEqual(V.readVector(d, other), V.readVector(d0, other));
    }
    // a vector already holding these steps needs no writes
    assert.deepEqual(V.vectorWrites(written(kind, steps, false), kind, steps, false), []);
  }
});

test('TG33 vectors: 50 steps end, a looping vector keeps 49 (step 50 is always End)', () => {
  const fifty = Array.from({ length: 60 }, (_, i) => ({ x: (i % 63) - 31, y: 0, time: 1 }));
  const end = V.readVector(written('level', fifty, false), 'level');
  assert.equal(end.steps.length, 50);
  assert.equal(end.loop, false);
  const rpt = V.readVector(written('level', fifty, true), 'level');
  assert.equal(rpt.steps.length, 49);
  assert.equal(rpt.loop, true);
  assert.equal(V.maxSteps(true), 49);
  assert.equal(V.maxSteps(false), 50);
});

test('TG33 vectors: timing and the position between steps', () => {
  const v = vecOf([[0, 0, 9], [20, 0, 4], [20, 20, 0]]);
  const { at, total } = V.timing(v);
  assert.deepEqual(at, [0, 1600, 2400]); // (9 + 1) and (4 + 1) units of 160 ms
  assert.equal(total, 2400);
  assert.deepEqual(V.positionAt(v, 800), { x: 10, y: 0, step: 0 });
  assert.deepEqual(V.positionAt(v, 5000), { x: 20, y: 20, step: 2 }, 'an End vector stays');
  const loop = { ...v, loop: true };
  assert.deepEqual(V.positionAt(loop, 2400 + 800), { x: 10, y: 0, step: 0 }, 'a Rpt vector starts again');
  assert.equal(V.rateMs(Uint8Array.from({ length: 0x90 }, (_, i) => (i === 0x8e ? 3 : 0)), 'level'), 30);
});

test('TG33 vector tools: undo themselves where they should, keep the total time', () => {
  const v = vecOf([[0, 0, 9], [31, -20, 4], [-10, 25, 19], [3, 3, 0]]);
  const same = (a, b) => assert.deepEqual(a.steps, b.steps);
  same(V.tools.reverse(V.tools.reverse(v)), v);
  same(V.tools.mirrorX(V.tools.mirrorX(v)), v);
  same(V.tools.mirrorY(V.tools.mirrorY(v)), v);
  let r = v;
  for (let i = 0; i < 4; i++) r = V.tools.rotate(r);
  same(r, v);
  assert.equal(V.timing(V.tools.reverse(v)).total, V.timing(v).total);
  assert.deepEqual(V.tools.reverse(v).steps.map((s) => [s.x, s.y]), [[3, 3], [-10, 25], [31, -20], [0, 0]]);
  const even = V.tools.evenTimes(v);
  assert.ok(even.steps.slice(0, -1).every((s) => s.time === even.steps[0].time));
  assert.ok(V.tools.grow(v).steps.every((s) => Math.abs(s.x) <= 31 && Math.abs(s.y) <= 31));
  assert.ok(V.timing(V.tools.slower(v)).total > V.timing(v).total);
  assert.ok(V.timing(V.tools.faster(v)).total < V.timing(v).total);
  for (const s of V.SHAPES) {
    const sv = s.vec();
    assert.ok(sv.steps.length >= 1 && sv.steps.length <= V.maxSteps(sv.loop), s.key);
    assert.ok(sv.steps.every((p) => Math.abs(p.x) <= 31 && Math.abs(p.y) <= 31 && p.time >= 0 && p.time <= V.MAX_TIME), s.key);
  }
});

test('TG33 vector recordings: thinned to 50 (49 looping) steps, the time of the movement kept', () => {
  // a slow circle: 600 samples, one per time unit
  const samples = Array.from({ length: 600 }, (_, i) => ({ x: 31 * Math.sin(i / 60), y: 31 * Math.cos(i / 60) }));
  for (const loop of [false, true]) {
    const out = V.stepsFromRecording(samples, loop);
    assert.ok(out.steps.length <= V.maxSteps(loop) && out.steps.length > 10, `${out.steps.length} steps`);
    const units = out.steps.slice(0, -1).reduce((a, s) => a + s.time + 1, 0);
    assert.ok(units <= 600 && units >= 590, `${units} time units of 600`);
  }
  // a long hold is split into steps of at most 254 units
  const hold = [...Array(700).fill({ x: 0, y: 0 }), { x: 31, y: 0 }];
  const held = V.stepsFromRecording(hold);
  assert.deepEqual(held.steps.map((s) => s.time), [253, 253, 191, 0]);
  assert.deepEqual(V.stepsFromRecording([]).steps, [{ x: 0, y: 0, time: 0 }]);
});

// ------------------------------------------------------------------ the page
function fakeEditor() {
  const g = new Emitter();
  const sent = [];
  Object.assign(g, {
    def, sent,
    objectData: { voice: initVoice() }, slotNames: {},
    connected: true, channel: 0, host: { shell: null },
    get ctx() { return { channel: 0, deviceId: 0, data: this.objectData }; },
    client: { pending: 0, send: async (b) => { sent.push(Array.from(b)); }, sendNow: (b) => sent.push(Array.from(b)) },
    error: (err) => { throw err; },
    setParam(obj, p, v) {
      const d = this.objectData[obj.key];
      writeParam(d, p, v);
      const out = obj.sendParam?.(p, readParam(d, p), d, this.ctx);
      if (out) for (const m of Array.isArray(out[0]) ? out : [out]) sent.push(Array.from(m));
      return true;
    },
    setObjectData(key, d) { this.objectData[key] = Uint8Array.from(d); this.emit('object', key); },
  });
  return g;
}
const find = (root, pred) => root.findAll(pred);
const selectWith = (root, text) => find(root, (e) => e.tagName === 'SELECT' && e.textContent.includes(text))[0];

test('TG33 Vector page: draws the six parts and sends each change at once', async () => {
  const restore = installFakeDom();
  try {
    globalThis.window ??= { addEventListener() {}, removeEventListener() {} };
    const { vectorView } = await import('../js/devices/defs/yamaha-tg33-vector.js');
    const g = fakeEditor();
    const root = document.createElement('div');
    const view = vectorView(root, g);
    const text = root.textContent;
    for (const t of ['Level vector', 'Rate', 'End: stays', 'Play', 'Record...', 'Tools...', 'Mix', 'Across:']) assert.ok(text.includes(t), t);
    assert.ok(find(root, (e) => e.tagName === 'SVG').length >= 2, 'the joystick and the timeline');
    const rows = () => find(root, (e) => e.tagName === 'TR').length - 1;
    const before = V.readVector(g.objectData.voice, 'level').steps.length;
    assert.equal(rows(), before);

    // a shape: many writes, so the whole voice goes as one bulk
    change(selectWith(root, 'Tools...'), 'shape:circle');
    const circle = V.readVector(g.objectData.voice, 'level');
    assert.equal(circle.steps.length, 16);
    assert.equal(circle.loop, true);
    assert.equal(rows(), 16);
    const bulk = g.sent.pop();
    assert.deepEqual(bulk.slice(0, 4), [0xf0, 0x43, 0x00, 0x7e], 'a voice bulk');

    // one time typed in the table: one parameter change
    g.sent.length = 0;
    const timeInput = find(root, (e) => e.tagName === 'INPUT' && String(e.attributes.title || '').startsWith('Time'))[0];
    change(timeInput, '20');
    assert.equal(V.readVector(g.objectData.voice, 'level').steps[0].time, 19);
    assert.equal(g.sent.length, 1);
    assert.deepEqual(g.sent[0].slice(0, 4), [0xf0, 0x43, 0x10, 0x26], 'a parameter change');

    // End instead of Rpt, then a step removed
    change(selectWith(root, 'End: stays'), 'end');
    assert.equal(V.readVector(g.objectData.voice, 'level').loop, false);
    find(root, (e) => e.tagName === 'BUTTON' && e.textContent === '−')[0].click();
    assert.equal(V.readVector(g.objectData.voice, 'level').steps.length, 15);

    // the detune vector: copied from the level vector
    change(selectWith(root, 'Tools...'), 'copy');
    assert.deepEqual(V.readVector(g.objectData.voice, 'detune').steps.map((s) => [s.x, s.y]), V.readVector(g.objectData.voice, 'level').steps.map((s) => [s.x, s.y]));
    change(selectWith(root, 'Level vector'), 'detune');
    assert.ok(root.textContent.includes('detuned'));
    view.destroy();
  } finally { restore(); }
});
