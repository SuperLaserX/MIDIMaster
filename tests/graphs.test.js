// The envelope and EQ graphs (UI 15): round handles in a large hit circle, each a slider with a name and its value; the
// arrow keys; the names of the stages; the value said while it changes; the elements stay through redraws.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import { envelopeGraph, stageNames } from '../js/core/ui/envgraph.js';
import { eqGraph } from '../js/core/ui/eqgraph.js';

const cls = (el, c) => el.findAll((e) => String(e.getAttribute?.('class') || '').split(/\s+/).includes(c) || e.classList?.contains(c));
const inDom = (fn) => () => { const restore = installFakeDom(); try { fn(); } finally { restore(); } };
const key = (el, k, more = {}) => { const e = Object.assign(new Event('keydown', { bubbles: true }), { key: k, ...more }); el.dispatchEvent(e); return e; };
function unit(rows) {
  const vals = Object.fromEntries(rows.map(([k, , v]) => [k, v])), sent = [];
  const get = (k) => { const r = rows.find((x) => x[0] === k); return r ? { v: vals[k], min: r[3] ?? 0, max: r[4] ?? 99, label: r[1], text: r[5] ? r[5](vals[k]) : String(vals[k]), format: r[5], readOnly: r[6] } : null; };
  return { vals, sent, get, set: (k, v) => { vals[k] = v; sent.push([k, v]); } };
}
const ADSR = [['a', 'EG Attack Time', 20], ['d', 'EG Decay Time', 40], ['s', 'EG Sustain Level', 50], ['r', 'EG Release Time', 30]];
const SPEC = { keys: { attack: 'a', decay: 'd', sustain: 's', release: 'r' } };

test('stage names: the words of the unit, without what all share and without Time or Rate', () => {
  assert.deepEqual(stageNames(['VCF EG Attack Time', 'VCF EG Decay Time', '']), ['Attack', 'Decay', '']);
  assert.deepEqual(stageNames(['Rate 1', 'Rate 2']), ['1', '2']);
  assert.deepEqual(stageNames(['Attack']), ['Attack']);
  assert.deepEqual(stageNames(['Time', 'Time']), ['Time', 'Time']);
});

test('envelope: a slider for each handle; arrows move it as it looks; Shift by 10; the value is said, the elements stay', inDom(() => {
  const u = unit(ADSR), draw = (prev) => envelopeGraph({ spec: SPEC, get: u.get, set: (k, v) => { u.set(k, v); draw(el); }, prev });
  const el = draw(), hs = cls(el, 'env-h');
  assert.equal(hs.length, 3);
  for (const x of hs) { assert.equal(x.getAttribute('role'), 'slider'); assert.equal(x.getAttribute('tabindex'), '0'); }
  assert.deepEqual(cls(hs[0], 'env-hit').concat(cls(hs[0], 'env-dot')).map((c) => c.getAttribute('r')), ['12', '5']);
  assert.equal(hs[1].getAttribute('aria-label'), 'EG Decay Time, EG Sustain Level'); assert.equal(hs[1].getAttribute('aria-valuetext'), '40, 50');
  assert.deepEqual(cls(el, 'env-name').map((t) => t.textContent), ['Attack', 'Decay', 'Sustain', 'Release']);
  key(hs[0], 'ArrowRight'); key(hs[0], 'ArrowUp', { shiftKey: true }); // (a handle of one setting takes both pairs)
  key(hs[1], 'ArrowUp'); key(hs[1], 'ArrowLeft', { shiftKey: true });
  assert.deepEqual(u.sent, [['a', 21], ['a', 31], ['s', 51], ['d', 30]]);
  assert.equal(cls(el, 'env-h')[1], hs[1], 'the same handle: the focus stays'); assert.equal(hs[1].getAttribute('aria-valuetext'), '30, 51');
  assert.equal(cls(el, 'env-say')[0].textContent, 'EG Decay Time 30 · EG Sustain Level 51');
  // keys with a modifier are the page's
  assert.ok(!key(hs[0], 'ArrowRight', { altKey: true }).defaultPrevented); assert.equal(u.sent.length, 4);
}));

test('envelope of rates: Right makes the stage longer, so the rate falls', inDom(() => {
  const u = unit([['r1', 'Rate 1', 50], ['r2', 'Rate 2', 50], ['l1', 'Level 1', 99], ['l2', 'Level 2', 10]]);
  const el = envelopeGraph({ spec: { rates: ['r1', 'r2'], levels: ['l1', 'l2'], sustain: 0 }, get: u.get, set: u.set });
  key(cls(el, 'env-h')[0], 'ArrowRight'); assert.deepEqual(u.sent, [['r1', 49]]);
}));

test('a graph that cannot be set has no stop for the keyboard; a light on a setting shows its handle', inDom(() => {
  const u = unit(ADSR), el = envelopeGraph({ spec: SPEC, get: u.get }), hs = cls(el, 'env-h');
  assert.ok(hs.every((x) => x.getAttribute('tabindex') === '-1' && x.getAttribute('aria-readonly') === 'true'));
  assert.ok(!key(hs[0], 'ArrowRight').defaultPrevented);
  el.light('s'); assert.deepEqual(hs.map((x) => x.classList.contains('lit')), [false, true, false]);
  el.light(null); assert.ok(hs.every((x) => !x.classList.contains('lit')));
}));

test('EQ: frequency, gain and Q with the keys; axis marks with their unit', inDom(() => {
  const u = unit([['f', 'Freq', 50, 0, 99, (v) => `${100 + v * 100} Hz`], ['g', 'Gain', 12, 0, 24, (v) => `${v - 12} dB`], ['q', 'Q', 5, 0, 9, (v) => `${(v + 1) / 2}`]]);
  const el = eqGraph({ spec: { bands: [{ type: 'peak', freq: 'f', gain: 'g', q: 'q', label: 'Mid' }] }, get: u.get, set: u.set }), [m] = cls(el, 'env-h');
  assert.equal(m.getAttribute('aria-label'), 'Mid'); assert.equal(m.getAttribute('aria-valuetext'), '5100 Hz, 0 dB, 3');
  key(m, 'ArrowRight'); key(m, 'ArrowDown'); key(m, 'PageUp');
  assert.deepEqual(u.sent, [['f', 51], ['g', 11], ['q', 6]]);
  const texts = el.findAll((e) => /^text$/i.test(e.tagName)).map((t) => t.textContent);
  for (const t of ['100 Hz', '1 kHz', '10 kHz']) assert.ok(texts.includes(t), t);
}));

test('a drag: up and down the level, left and right the time; a stage that takes no time keeps its rate', inDom(() => {
  const u = unit([['r1', 'Rate 1', 99], ['r2', 'Rate 2', 99], ['l1', 'Level 1', 0], ['l2', 'Level 2', 0]]);
  const spec = { rates: ['r1', 'r2'], levels: ['l1', 'l2'], start: 'l2', time: (v, _k, s) => (Math.abs(s.to - s.from) / 99) * (100 - v) / 10 };
  let el = null;
  const draw = () => { el = envelopeGraph({ spec, get: u.get, set: (k, v) => { u.set(k, v); draw(); }, prev: el }); };
  draw();
  const root = cls(el, 'env-svg')[0], h0 = cls(el, 'env-h').find((x) => x.getAttribute('data-pt') === '1');
  root.getBoundingClientRect = () => ({ left: 0, top: 0, width: 300, height: 118 });
  const at = cls(h0, 'env-dot')[0], x = Number(at.getAttribute('cx')), y = Number(at.getAttribute('cy'));
  const ev = (n, dx, dy) => h0.dispatchEvent(Object.assign(new Event(n, { bubbles: true }), { clientX: x + dx, clientY: y + dy, pointerId: 1 }));
  ev('pointerdown', 0, 0); ev('pointermove', 5, 0);
  assert.deepEqual(u.sent, [], 'no time at any rate: the rate stays');
  ev('pointermove', 0, -47);
  assert.deepEqual(u.sent, [['l1', 51]]); ev('pointerup', 0, -47);
  assert.equal(cls(el, 'env-say')[0].hidden, true);
}));
