// The fixed patch panel (js/core/ui/patchbay/panel.js) with a made-up instrument: what a cord from one jack to another
// does, how the cords and the connections inside the instrument are drawn, pointing, the keyboard.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom } from './helpers/fakedom.js';
import { PatchPanel, joinOf, cordPath } from '../js/core/ui/patchbay/panel.js';

const KIT = { label: 'Test', rows: [
  { jacks: 'bottom', modules: [{ id: 'osc', title: 'OSC', ins: [{ id: 'osc.fm', name: 'FM IN' }], outs: [{ id: 'osc.out', name: 'OUT' }] }, { id: 'vcf', title: 'VCF', ins: [{ id: 'vcf.in', name: 'IN' }, { id: 'vcf.cv', name: 'CV IN' }], outs: [{ id: 'vcf.out', name: 'OUT' }] }] },
  { jacks: 'top', modules: [{ id: 'lfo', title: 'LFO', ins: [], outs: [{ id: 'lfo.out', name: 'OUT', full: 'LFO OUTPUT' }] }, { id: 'vca', title: 'VCA', ins: [{ id: 'vca.in', name: 'IN' }], outs: [] }] },
  { jacks: null, modules: [{ id: 'kbd', title: 'KEYS' }] },
] };

function make(cords = []) {
  const calls = [], said = [], bodies = [];
  const host = {
    body: (m, el) => bodies.push([m.id, el]), cords: () => cords, normals: () => [{ from: 'osc.out', to: 'vcf.in' }, { from: 'vcf.out', to: 'vca.in' }],
    plug: (from, to) => { calls.push(['plug', from, to]); const i = cords.findIndex((c) => c.to === to); if (i >= 0) cords.splice(i, 1); cords.push({ from, to, color: 2 }); panel.refresh(); },
    unplug: (to) => { calls.push(['unplug', to]); cords.splice(cords.findIndex((c) => c.to === to), 1); panel.refresh(); },
    move: (to, to2) => { calls.push(['move', to, to2]); cords.find((c) => c.to === to).to = to2; panel.refresh(); },
    menu: (ev, j) => calls.push(['menu', j.id]), say: (t) => said.push(t),
  };
  const panel = new PatchPanel(KIT, host); panel.refresh();
  return { panel, calls, said, bodies, cords, j: (id) => panel.jacks.get(id) };
}
const classes = (panel, tag) => panel.wires.childNodes.filter((x) => x.tagName === tag).map((x) => x.getAttribute('class'));
const key = (k) => ({ key: k, preventDefault() { this.stopped = true; } });

test('joinOf: an output and an input join either way, a plugged input moves its cord, the rest is refused', () => {
  const a = { id: 'a', out: true }, b = { id: 'b', out: true }, x = { id: 'x', out: false }, y = { id: 'y', out: false };
  const none = () => null, inX = (id) => (id === 'x' ? { from: 'a', to: 'x' } : null);
  assert.deepEqual(joinOf(a, x, none), { plug: ['a', 'x'] });
  assert.deepEqual(joinOf(x, a, none), { plug: ['a', 'x'] });
  assert.deepEqual(joinOf(x, b, inX), { plug: ['b', 'x'] }, 'a plugged input dropped on an output takes that output');
  assert.deepEqual(joinOf(x, y, inX), { move: ['x', 'y'] });
  assert.match(joinOf(a, b, none).no, /output to an input/);
  assert.match(joinOf(x, y, none).no, /no cord to move/);
  assert.equal(joinOf(a, a, none).no, '');
});

test('cordPath: an arc into the field for jacks on one edge, an S for jacks that face each other, lanes apart', () => {
  const nums = (d) => d.match(/-?\d+(\.\d+)?/g).map(Number);
  const arc = nums(cordPath([0, 100], [200, 100], 1, 1));
  assert.ok(arc[3] > 100 && arc[5] > 100, 'both ends leave downwards');
  const up = nums(cordPath([0, 100], [200, 100], -1, -1));
  assert.ok(up[3] < 100 && up[5] < 100, 'jacks on a top edge: upwards');
  const s = nums(cordPath([0, 100], [200, 200], 1, -1));
  assert.ok(s[3] > 100 && s[5] < 200, 'facing jacks: each end leaves into the field');
  assert.notEqual(cordPath([0, 100], [200, 200], 1, -1, -1), cordPath([0, 100], [200, 200], 1, -1, 1));
  const open = nums(cordPath([0, 100], [50, 160], 1, 0));
  assert.deepEqual(open.slice(4), [50, 160, 50, 160], 'an open end at the pointer has no pull');
});

test('the panel: modules, jacks in reading order, one tab stop, what each jack says', () => {
  const undo = installFakeDom();
  try {
    const { panel, bodies, j } = make([{ from: 'lfo.out', to: 'vcf.cv', color: 3 }]);
    assert.deepEqual(bodies.map(([id]) => id), ['osc', 'vcf', 'lfo', 'vca', 'kbd'], 'the host fills each module once');
    assert.deepEqual(panel.order.map((x) => x.id), ['osc.fm', 'osc.out', 'vcf.in', 'vcf.cv', 'vcf.out', 'lfo.out', 'vca.in']);
    assert.deepEqual(panel.order.map((x) => x.el.tabIndex), [0, -1, -1, -1, -1, -1, -1]);
    assert.equal(j('vcf.cv').dir, 1); assert.equal(j('lfo.out').dir, -1);
    assert.equal(j('vcf.cv').el.getAttribute('aria-label'), 'VCF CV IN: cord from LFO OUTPUT.');
    assert.equal(j('lfo.out').el.getAttribute('aria-label'), 'LFO OUTPUT: cord to VCF CV IN.');
    assert.equal(j('vcf.in').el.getAttribute('aria-label'), 'VCF IN: no cord. Internal connection from OSC OUT.');
    assert.equal(j('osc.out').el.getAttribute('aria-label'), 'OSC OUT: no cord. Internal connection to VCF IN.');
    assert.equal(j('osc.fm').el.getAttribute('aria-label'), 'OSC FM IN: no cord.');
    assert.ok(j('vcf.cv').el.classList.contains('plugged') && j('lfo.out').el.classList.contains('plugged'));
    assert.ok(j('vcf.in').el.classList.contains('inner') && !j('vcf.cv').el.classList.contains('inner'));
  } finally { undo(); }
});

test('cords in their colours, the internal connections only where no cord is in, show / hide, the pointed jack', () => {
  const undo = installFakeDom();
  try {
    const { panel, said, j } = make([{ from: 'lfo.out', to: 'vcf.in', color: 3 }, { from: 'osc.out', to: 'vcf.cv', color: 11 }]);
    assert.deepEqual(classes(panel, 'PATH'), ['inner', 'q3', 'q11'], 'vcf.in has a cord: only the connection into vca.in is drawn');
    assert.equal(classes(panel, 'CIRCLE').length, 4, 'a plug at each end');
    panel.showNormals(false); assert.deepEqual(classes(panel, 'PATH'), ['q3', 'q11']);
    panel.showNormals(true); panel.showCords('hide'); assert.deepEqual(classes(panel, 'PATH'), ['inner']);
    panel.point(j('lfo.out'));
    assert.deepEqual(classes(panel, 'PATH'), ['inner', 'q3 hot'], 'hidden cords show for the jack pointed at');
    assert.ok(j('vcf.in').el.classList.contains('lit') && !j('lfo.out').el.classList.contains('lit'), 'the far end lights');
    assert.equal(said.at(-1), 'LFO OUTPUT: cord to VCF IN.');
    panel.point(null); panel.showCords('dim');
    assert.ok(panel.wires.classList.contains('dim')); assert.deepEqual(classes(panel, 'PATH'), ['inner', 'q3', 'q11']);
    panel.showNormals(false); panel.point(j('vca.in'));
    assert.deepEqual(classes(panel, 'PATH'), ['inner hot', 'q3', 'q11'], 'the internal connection of the jack pointed at shows');
  } finally { undo(); }
});

test('a cord in the hand: which jacks take it, plug, replace, move, refuse, cancel', () => {
  const undo = installFakeDom();
  try {
    const { panel, calls, said, cords, j } = make([{ from: 'lfo.out', to: 'vcf.cv', color: 3 }]);
    const ok = () => panel.order.filter((x) => x.el.classList.contains('ok')).map((x) => x.id);
    panel.begin(j('osc.out'));
    assert.deepEqual(ok(), ['osc.fm', 'vcf.in', 'vcf.cv', 'vca.in'], 'from an output: every input');
    assert.ok(panel.sheet.classList.contains('wiring') && j('osc.out').el.classList.contains('from'));
    assert.match(said.at(-1), /^OSC OUT: select an input\. Esc cancels\.$/);
    panel.draft([5, 5], j('vcf.cv')); assert.equal(said.at(-1), 'Connect OSC OUT to VCF CV IN. This replaces the cord there.');
    assert.equal(panel.line.getAttribute('class'), 'draft good');
    assert.equal(panel.drop(j('vcf.cv')), true);
    assert.deepEqual(calls.at(-1), ['plug', 'osc.out', 'vcf.cv']); assert.equal(cords.length, 1, 'one cord per input');
    assert.ok(!panel.carry && !panel.sheet.classList.contains('wiring') && !ok().length);

    panel.begin(j('vcf.cv')); // a plugged input: its plug is in the hand
    assert.deepEqual(ok(), ['osc.fm', 'osc.out', 'vcf.in', 'vcf.out', 'lfo.out', 'vca.in'], 'other inputs (move) and outputs (another source)');
    assert.ok(classes(panel, 'PATH').includes('q2 leaving'));
    panel.drop(j('vca.in')); assert.deepEqual(calls.at(-1), ['move', 'vcf.cv', 'vca.in']);
    panel.begin(j('vca.in')); panel.drop(j('lfo.out')); assert.deepEqual(calls.at(-1), ['plug', 'lfo.out', 'vca.in']);

    const n = calls.length;
    panel.begin(j('osc.fm')); assert.deepEqual(ok(), ['osc.out', 'vcf.out', 'lfo.out'], 'from an input without a cord: outputs only');
    assert.equal(panel.drop(j('vcf.in')), false); assert.match(said.at(-1), /no cord to move/);
    panel.begin(j('osc.out')); assert.equal(panel.drop(j('lfo.out')), false); assert.equal(said.at(-1), 'Connect an output to an input.');
    panel.begin(j('osc.out')); panel.cancel(); assert.equal(panel.carry, null);
    assert.equal(calls.length, n, 'nothing changed by what was refused or given up');
  } finally { undo(); }
});

test('the keyboard: arrows between the jacks, Enter takes a cord and connects it, Delete removes it, Esc cancels', () => {
  const undo = installFakeDom();
  try {
    const { panel, calls, j } = make([]);
    let focus = null; for (const x of panel.order) x.el.focus = () => { focus = x.id; panel.focused(x); };
    panel.key(key('ArrowRight'), j('osc.fm')); assert.equal(focus, 'osc.out');
    assert.deepEqual(panel.order.map((x) => x.el.tabIndex), [-1, 0, -1, -1, -1, -1, -1], 'the tab stop follows');
    panel.key(key('End'), j('osc.out')); assert.equal(focus, 'vca.in');
    panel.key(key('Home'), j('vca.in')); assert.equal(focus, 'osc.fm');
    panel.key(key('ArrowLeft'), j('osc.fm')); assert.equal(focus, 'osc.fm', 'no jack before the first');
    panel.key(key('Enter'), j('lfo.out')); assert.equal(panel.carry.from.id, 'lfo.out');
    panel.key(key('Enter'), j('vcf.cv')); assert.deepEqual(calls.at(-1), ['plug', 'lfo.out', 'vcf.cv']); assert.equal(panel.carry, null);
    panel.key(key(' '), j('vcf.cv')); assert.equal(panel.carry.from.id, 'vcf.cv');
    panel.key(key('Escape'), j('vcf.cv')); assert.equal(panel.carry, null);
    panel.key(key('Delete'), j('lfo.out')); assert.deepEqual(calls.at(-1), ['plug', 'lfo.out', 'vcf.cv'], 'Delete on an output does nothing');
    panel.key(key('Delete'), j('vcf.cv')); assert.deepEqual(calls.at(-1), ['unplug', 'vcf.cv']);
    const n = calls.length; panel.key(key('Backspace'), j('vcf.cv')); assert.equal(calls.length, n, 'no cord, nothing to remove');
  } finally { undo(); }
});

test('zoom: limits, the fit of a width, the host hears it', () => {
  const undo = installFakeDom();
  try {
    const { panel } = make([]); const heard = []; panel.host.zoomed = (z, by) => heard.push([z, by]);
    assert.equal(panel.setZoom(1.234, true), 1.23); assert.equal(panel.setZoom(9), 2); assert.equal(panel.setZoom(0.1), 0.5);
    assert.deepEqual(heard, [[1.23, true], [2, false], [0.5, false]]);
    Object.defineProperty(panel.sheet, 'offsetWidth', { value: 1200 });
    assert.equal(panel.fit(1098), 0.91); assert.equal(panel.fit(2000), 1, 'never larger than life'); assert.equal(panel.fit(500), 0.8, 'not below what reads: the panel scrolls');
  } finally { undo(); }
});
