// The shared patchbay (js/core/ui/patchbay/graph.js): wiring rules, colours, grid, copy and undo, with a made-up device.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as G from '../js/core/ui/patchbay/graph.js';

const TYPES = { osc: [[], ['a', 'c'], 4], mix: [['a', 'a', 'c'], ['a'], 3], out: [['a'], [], 2] };
const kit = { pins: (t) => ({ ins: TYPES[t][0].map((kind) => ({ kind })), outs: TYPES[t][1].map((kind) => ({ kind })) }), rows: (t) => TYPES[t][2], maxIndex: 8, columns: 4, colorOf: (k) => ({ a: 0, c: 1 })[k] ?? 6, keepsColor: (c) => c === 4 };
const O = (module, pin = 0) => ({ module, out: 1, pin }), I = (module, pin = 0) => ({ module, out: 0, pin });
const area = () => ({ modules: [{ index: 1, type: 'osc', x: 0, y: 0 }, { index: 2, type: 'mix', x: 0, y: 4 }, { index: 3, type: 'mix', x: 1, y: 0 }, { index: 4, type: 'out', x: 1, y: 3 }, { index: 5, type: 'osc', x: 2, y: 0 }], cables: [] });

test('wiring: one output a chain, colour of the source, chains through inputs', () => {
  const A = area(); G.connect(A, I(2), I(3), kit); assert.equal(A.cables[0].color, 6, 'no source yet');
  G.connect(A, I(3), O(1), kit); assert.deepEqual(A.cables.map((c) => c.color), [0, 0]); assert.equal(A.cables[1].fromOut, 1, 'drawn from the output whichever end was first');
  assert.match(G.whyNot(A, I(2), O(5)), /source already/); assert.match(G.whyNot(A, O(1), O(5)), /outputs/i); assert.match(G.whyNot(A, O(1), I(2)), /already/); assert.throws(() => G.connect(A, O(5), I(2), kit));
  assert.equal(G.chainOf(A, I(2)).source.module, 1); G.disconnect(A, [A.cables[1]], kit); assert.equal(A.cables[0].color, 6);
  G.connect(A, O(1, 1), I(4), kit, 4); G.recolor(A, I(4), kit); assert.equal(A.cables.at(-1).color, 4, 'a chosen colour stays');
});
test('removing a module joins the chain that ran through it', () => {
  const A = area(); G.connect(A, O(1), I(2), kit); G.connect(A, I(2), I(3), kit); G.connect(A, I(3), I(4), kit); G.remove(A, new Set([2]), kit);
  assert.equal(A.cables.length, 2); const c = G.chainOf(A, I(4)); assert.equal(c.source.module, 1); assert.ok(c.pins.has('3:0:0'));
  G.remove(A, new Set([1]), kit); assert.equal(A.cables.length, 1); assert.equal(A.cables[0].color, 6);
});
test('grid: others make room, a group stops at the edge, nothing overlaps', () => {
  const A = area(); G.add(A, { index: 6, type: 'osc', x: 0, y: 2 }, kit); const y = Object.fromEntries(A.modules.map((m) => [m.index, m.y])); assert.equal(y[6], 2); assert.equal(y[1], 6); assert.equal(y[2], 10);
  G.move(A, new Set([1, 5]), 9, -20, kit); const at = (i) => A.modules.find((m) => m.index === i); assert.equal(at(5).x, 3); assert.equal(at(1).x, 1);
  for (const a of A.modules) for (const b of A.modules) if (a !== b && a.x === b.x) assert.ok(a.y + kit.rows(a.type) <= b.y || b.y + kit.rows(b.type) <= a.y);
  assert.equal(G.gapAt({ modules: [{ index: 1, type: 'osc', x: 0, y: 0 }] }, 'out', 0, 1, kit), 4);
});
test('copy, paste and the limit of modules', () => {
  const A = area(); G.connect(A, O(1), I(2), kit); G.connect(A, O(1), I(3), kit); const clip = G.copy(A, new Set([1, 2])); assert.equal(clip.cables.length, 1);
  const map = G.paste(A, clip, 9, 0, kit); assert.deepEqual([...map.values()], [6, 7]); assert.equal(A.modules.at(-1).x, 3); assert.equal(A.cables.at(-1).from, 6); assert.equal(G.paste(A, clip, 0, 0, kit), null); assert.equal(A.modules.length, 7);
});
test('undo and redo; a drag is one step', () => {
  let t = 0, s = { v: 0 }; const h = new G.History(3, () => t); const set = (v, key) => { h.mark(s, key); s = { v }; };
  set(1, 'k'); t = 100; set(2, 'k'); t = 5000; set(3, 'k'); s = h.undo(s); assert.equal(s.v, 2); s = h.undo(s); assert.equal(s.v, 0); assert.equal(h.undo(s), null); s = h.redo(s); s = h.redo(s); assert.equal(s.v, 3); assert.equal(h.redo(s), null);
  for (let i = 0; i < 9; i++) set(i); assert.equal(h.past.length, 3);
});
