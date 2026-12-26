// "Show a picture" of the Sound Canvas editors (roland-sc-picture.js). The layout was read from the display of each unit's
// own OS: docs/devices/roland-sc55.md, "Messages".

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pictureBytes, pictureField, pictureAction } from '../js/devices/defs/roland-sc-picture.js';
import { installFakeDom } from './helpers/fakedom.js';

test('the 64 bytes: four columns of 16 rows, bit 4 on the left', () => {
  const one = (x, y) => { const d = new Uint8Array(256); d[16 * y + x] = 1; return pictureBytes(d).map((b, i) => [i, b]).filter(([, b]) => b); };
  assert.deepEqual(one(0, 0), [[0, 16]]);
  assert.deepEqual(one(4, 2), [[2, 1]]);
  assert.deepEqual(one(5, 15), [[31, 16]]);
  assert.deepEqual(one(14, 3), [[35, 1]]);
  assert.deepEqual(one(15, 9), [[57, 16]]);
  assert.deepEqual(pictureBytes(new Uint8Array(256).fill(1)), [...Array(48).fill(31), ...Array(16).fill(16)]);
});

test('drawing with the keyboard, Clear and Invert', () => {
  const restore = installFakeDom();
  try {
    const dots = new Uint8Array(256), el = pictureField(dots);
    const grid = el.findAll((e) => e.getAttribute?.('role') === 'application')[0];
    const key = (k) => { const ev = { type: 'keydown', key: k, preventDefault() {} }; (grid.listeners?.keydown ?? []).forEach((f) => f(ev)); };
    for (const k of [' ', 'ArrowRight', 'ArrowDown', ' ', 'ArrowUp', 'ArrowUp', ' ']) key(k);
    assert.deepEqual([...dots].flatMap((v, i) => (v ? [i] : [])), [0, 17, 241]);
    const [clear, invert] = el.findAll((e) => e.tagName === 'BUTTON');
    clear.click(); assert.ok(dots.every((v) => v === 0));
    invert.click(); assert.ok(dots.every((v) => v === 1));
  } finally { restore(); }
});

test('sent as one message, only after Send, on the units with such a display', async () => {
  const sent = [], api = { ctx: { deviceId: 0x10 }, send: (m) => sent.push(m) };
  await pictureAction('X', (b) => b, async () => null).run(api);
  assert.equal(sent.length, 0);
  await pictureAction('X', (b) => b, async (dots) => { dots[0] = 1; return true; }).run(api);
  assert.equal(sent[0].length, 64);
  assert.equal(sent[0][0], 16);
  for (const [id, has] of [['sc55', 1], ['sc155', 1], ['sc55mk2', 1], ['sc50', 1], ['scc1', 0], ['scb55', 0], ['sc88', 1], ['sc88vl', 1], ['sc88pro', 1], ['sk88pro', 1], ['sc8850', 1], ['sc8820', 0]]) {
    const { default: def } = await import(`../js/devices/defs/roland-${id}.js`);
    assert.equal(def.objects.find((o) => o.key === 'gsParts').actions.filter((a) => a.label === 'Show a picture').length, has, id);
  }
});
