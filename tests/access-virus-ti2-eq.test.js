// Virus TI2 (week of 11/30): the EQ card's curve (U11) and the user pattern card following Arpeggiator Pattern (U12).
import { test } from 'node:test';
import assert from 'node:assert/strict';

import ti2 from '../js/devices/defs/access-virus-ti2.js';

const single = ti2.objects.find((o) => o.key === 'single');

test('EQ: low shelf, mid peak with Q, high shelf; Hz and kHz texts read as Hz, Off as 0 dB', () => {
  const eq = single.groupInfo.EQ.eq;
  assert.deepEqual(eq.bands.map((b) => [b.type, b.freq, b.gain, b.q]), [['lowshelf', 's173', 's223', undefined], ['peak', 's221', 's220', 's222'], ['highshelf', 's174', 's224', undefined]]);
  for (const b of eq.bands) for (const k of [b.freq, b.gain, b.q].filter(Boolean)) assert.ok(single.params.some((p) => p.key === k && p.group === 'EQ'), k);
  assert.equal(eq.hz(0, 's174'), 1831, 'High Frequency "1831" is Hz');
  assert.equal(eq.hz(127, 's174'), 24000, '"24.0" is kHz');
  assert.equal(eq.hz(0, 's221'), 19);
  assert.equal(eq.hz(126, 's221'), 23900);
  assert.equal(eq.hz(0, 's173'), 32);
  assert.equal(eq.db(64, 's220'), 0, 'Off');
  assert.equal(eq.db(0, 's220'), -16);
  assert.equal(eq.db(127, 's224'), 16);
  assert.equal(eq.qv(0, 's222'), 0.28);
  // the frequencies rise with the value (the curve's handles move one way)
  for (const k of ['s173', 's174', 's221']) for (let v = 1; v < 128; v++) assert.ok(eq.hz(v, k) >= eq.hz(v - 1, k), `${k} ${v}`);
});

test('user pattern card: drawn faint with a note while a preset pattern is chosen', () => {
  const info = single.groupInfo['Arpeggiator User Pattern'];
  const d = single.init();
  d[130] = 0;
  assert.ok(info.pattern({ data: d }).lanes.every((l) => !l.muted));
  d[130] = 4;
  assert.ok(info.pattern({ data: d }).lanes.every((l) => l.muted));
  assert.ok(single.params.find((p) => p.offset === 130).relayout, 'choosing a pattern redraws the card');
  assert.equal(typeof info.draw, 'function');
});
