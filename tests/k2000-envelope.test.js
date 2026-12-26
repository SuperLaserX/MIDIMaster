// The K2000's envelopes on the shared graph, as the Program page draws them (js/devices/defs/kurzweil-k2000-params.js).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import { envelopeGraph } from '../js/core/ui/envgraph.js';
import def from '../js/devices/defs/kurzweil-k2000.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore?.());
const obj = def.objects.find((o) => o.key === 'program');
/** The graph of an envelope card with these stored values (times: the K2000's own numbers of Att1-3, Dec1, Rel1-3). */
function graph(times = [4, 0, 0, 20, 40, 0, 0], levels = [100, 0, 0, 50, 0, 0], card = 'AMPENV') {
  const d = obj.init(), all = obj.params.filter((p) => p.group === card), told = [], STAGES = ['Att1', 'Att2', 'Att3', 'Dec1', 'Rel1', 'Rel2', 'Rel3'];
  const by = (label) => all.find((p) => p.label === label), mode = by('Mode');
  mode?.set(d, 0); // User
  const time = (i, v) => { const p = by(`${STAGES[i]} Time`), n = Array.from({ length: p.max + 1 }, (_, x) => x).find((x) => { p.set(d, x); return raw(i) === v; }); assert.notEqual(n, undefined, `${STAGES[i]}: the unit has time ${v}`); };
  const raw = (i) => d[timeByte(d, by(`${STAGES[i]} Time`))];
  times.forEach((v, i) => time(i, v));
  levels.forEach((v, i) => by(`${STAGES[i]} Level`).set(d, v));
  const get = (key) => { const p = all.find((x) => x.key === key); return p ? { v: p.get(d), min: p.min, max: p.max, text: p.format(p.get(d)), label: p.label } : null; };
  let el = null;
  const draw = () => { el = envelopeGraph({ spec: def.objects[0].groupInfo[card].envelope(all, d), get, set: (key, v) => { all.find((x) => x.key === key).set(d, v); told.push([all.find((x) => x.key === key).label, v]); draw(); }, prev: el, label: card }); };
  draw();
  return { el, told, d, get, by, st: el.envGraph, handle: (name) => el.envGraph.handles.find((x) => x.g.getAttribute('aria-label').startsWith(name)).g };
}
/** The byte a time parameter writes: the one that changes between its two ends. */
function timeByte(d, p) {
  const a = Uint8Array.from(d), b = Uint8Array.from(d);
  p.set(a, 0); p.set(b, p.max);
  return a.findIndex((x, i) => x !== b[i]);
}
const key = (el, g, k, more = {}) => { const e = new Event('keydown'); Object.assign(e, { key: k, target: g, ...more }); el.envGraph.root.dispatchEvent(e); };
const turn = () => new Promise((r) => queueMicrotask(r));

test('seven handles with the names and values of the unit; a stage that is not used holds the level before it', () => {
  const { st, handle } = graph();
  assert.equal(st.handles.length, 7);
  assert.equal(handle('Att2').getAttribute('aria-label'), 'Att2 Time, Att2 Level');
  assert.equal(handle('Att1').getAttribute('aria-valuetext'), '0.02s, 100%');
  const y = (n) => st.places.find((p) => p.label.startsWith(n)).y;
  assert.equal(y('Att2'), y('Att1')); assert.ok(y('Dec1') > y('Att3'));
  assert.deepEqual(st.places.map((p) => p.off), [false, true, true, false, false, true, true]);
});

test('the arrow keys: the next time the K2000 has, one per cent; each writes its own byte', async () => {
  const { el, told, handle, d } = graph([5, 0, 0, 20, 40, 0, 0]), g = handle('Att1'), start = Uint8Array.from(d);
  const changed = () => Array.from(d.keys()).filter((i) => d[i] !== start[i]).length, at = told.length;
  key(el, g, 'ArrowRight'); await turn(); assert.equal(told.at(-1)[0], 'Att1 Time'); assert.equal(g.getAttribute('aria-valuetext'), '0.06s, 100%'); assert.equal(changed(), 1);
  key(el, g, 'ArrowDown'); await turn(); assert.deepEqual(told.at(-1), ['Att1 Level', 99]); assert.equal(changed(), 2);
  key(el, g, 'ArrowLeft', { shiftKey: true }); await turn(); assert.equal(g.getAttribute('aria-valuetext'), '0s, 99%');
  assert.equal(handle('Att1'), g, 'the handle stays: the focus goes on'); assert.equal(told.length, at + 3);
});

test('ENV2 and ENV3 have levels below zero, and a level for the last release', () => {
  for (const card of ['ENV2', 'ENV3']) {
    const { st, handle } = graph([20, 0, 0, 20, 40, 0, 0], [-40, 0, 0, 50, 0, 0, 25], card);
    assert.equal(handle('Att1').getAttribute('aria-valuetext'), '0.34s, -40%');
    assert.equal(handle('Rel3').getAttribute('aria-label'), 'Rel3 Time, Rel3 Level');
    const y = (n) => st.places.find((p) => p.label.startsWith(n)).y;
    assert.ok(y('Att1') > y('Rel1') && y('Rel1') > y('Dec1'), 'below, at and above the middle');
  }
});
