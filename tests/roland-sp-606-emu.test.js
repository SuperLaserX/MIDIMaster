// Roland SP-606: the editor against the unit's own operating system 1.09, run in tools/roland/sp606/sp606.mjs (V850).
// Skipped without the tool or the image from the update SP606v109.zip.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import def, { heldValue } from '../js/devices/defs/roland-sp-606.js';

const TOOL = new URL('../tools/roland/sp606/sp606.mjs', import.meta.url), tool = existsSync(TOOL) ? await import(TOOL.href) : null, image = tool?.loadImage();
const opt = image ? { timeout: 110000 } : { skip: 'the tool or the update file is not here' };
const { TYPES, VIEW, T } = def._test, o = def.objects[0], P = (k) => T.by.get(k), get = (d, k) => readParam(d, P(k)), clean = (s) => s.replace(/\s+/g, ' ').trim(), K = [1, 2, 3];
const unit = (more) => new tool.Sp606(image, more), shown = (m, n) => { const f = m.fx(n); return [f.type, ...f.ctrl, Number(f.on)]; }, paged = (d, n) => [get(d, `type${n}`), ...K.map((k) => get(d, `ctrl${n}${k}`)), get(d, `on${n}`)];
/** Messages as the editor sends them: the unit gets its pause after a type. */
const play = (m, messages) => { for (const x of messages) { m.feed(x); if (def.gapAfter(x)) m.settle(); } m.settle(); };

test('names, labels, first values and every value text', opt, () => {
  const m = unit(); let n = 0; assert.equal(tool.TYPES, TYPES.length);
  TYPES.forEach(([name, ...ctrls], type) => {
    assert.equal(clean(m.typeName(type)), `${type + 1} ${name}`); assert.deepEqual(m.labels(type).map(clean), ctrls.map(([l]) => l));
    for (const fx of [1, 2]) assert.deepEqual(m.ranges(type, fx), ctrls.map(([, first]) => [first, 0, 127]), name);
    for (const k of K) for (let v = 0; v < 128; v++) { const p = { ...P(`ctrl1${k}`), ...VIEW[type][k - 1] }; assert.equal(formatParam(p, heldValue(type, k, v)), clean(m.text(type, k, v)), `${name} ${k} ${v}`); n++; }
  });
  assert.equal(n, 45 * 3 * 128);
});

test('the unit after switching on has the types and values of the first page, both effects off', opt, () => { const m = unit(), d = o.init(); for (const n of [1, 2]) { assert.deepEqual(shown(m, n).slice(0, 4), paged(d, n).slice(0, 4)); assert.equal(m.fx(n).on, false); } });

test('every type and every value of the page arrives', opt, () => {
  const m = unit(), d = T.init({ on1: 0, on2: 0 }), ctx = { channel: 5 };
  const change = (k, v) => { const p = P(k); if (!writeParam(d, p, v)) return; const out = o.sendParam(p, v, d, ctx); p.after?.(d, v, ctx); play(m, Array.isArray(out[0]) ? out : [out]); };
  for (const n of [1, 2]) for (const type of TYPES.keys()) {
    change(`type${n}`, type); assert.deepEqual(shown(m, n), paged(d, n), `MFX${n} ${type}`);
    for (const k of K) for (const v of VIEW[type][k - 1].options?.map(([x]) => x) ?? [0, 1, 63, 64, 126, 127]) { change(`ctrl${n}${k}`, v); assert.equal(m.fx(n).ctrl[k - 1], v); }
    change(`on${n}`, type & 1); assert.deepEqual(shown(m, n), paged(d, n));
  }
  // back to a type the unit has other values for: the page wins
  change('type1', 0); assert.deepEqual(shown(m, 1), [0, 127, 0, 0, get(d, 'on1')]);
});

test('Send all, and why the pause after a type is needed', opt, () => {
  const d = T.init({ type1: 3, ctrl11: 1, ctrl12: 2, ctrl13: 3, on1: 0, type2: 40, ctrl21: 4, ctrl22: 5, ctrl23: 6 }), all = o.sendAll.build(d, { channel: 0 });
  const m = unit(); play(m, all); for (const n of [1, 2]) assert.deepEqual(shown(m, n), paged(d, n));
  const hurried = unit(); for (const x of all) hurried.feed(x); hurried.settle(); assert.deepEqual(hurried.fx(1).ctrl, [64, 64, 100], 'the values the unit kept for the type');
});

test('the demo unit does what the unit does', opt, () => {
  const sim = def.simulate({ channel: 2 }), m = unit({ effectChannel: 2 });
  for (const n of [1, 2]) assert.deepEqual(shown(m, n), [sim.state.fx[n].type, ...sim.state.ctrl(n), sim.state.fx[n].on]);
  for (const x of [[0xb2, 12, 7], [0xb2, 13, 99], [0xb2, 12, 60], [0xb2, 15, 3], [0xb2, 12, 7], [0xb3, 12, 1], [0xb2, 20, 127], [0xb2, 24, 63], [0xb2, 25, 64], [0xb2, 25, 0], [0xb2, 24, 64], [0xb2, 16, 50], [0xb2, 21, 0]]) {
    play(m, [x]); sim.handle(x); for (const n of [1, 2]) assert.deepEqual(shown(m, n), [sim.state.fx[n].type, ...sim.state.ctrl(n), sim.state.fx[n].on], String(x));
  }
});
