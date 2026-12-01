// SuperNova II (week of 11/30, U18): bank names shown while the bank dump arrives, the power-up sound and the
// arpeggio pattern numbers as lists.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { writeParam } from '../js/core/model/memmap.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { LoopbackTransport } from '../js/core/midi/loopback.js';
import { controlKind } from '../js/core/model/memmap.js';
import sn2, * as SN from '../js/devices/defs/novation-supernova2.js';

const obj = (key) => sn2.objects.find((o) => o.key === key);
const ctx = { deviceId: 0x7f, channel: 15, names: {} };
const P = (o, label) => obj(o).params.find((p) => p.label === label);
const view = (p, d, c = ctx) => (p.dynamic ? { ...p, ...p.dynamic(d, c) } : p);

test('Pattern no. and the part arp pattern no. are lists (000-063 mono, 064-127 poly)', () => {
  for (const p of [P('program', 'Pattern no.'), P('performance', 'Part arp pattern no.')]) {
    assert.equal(p.control, 'list');
    assert.equal(controlKind(p), 'select');
    assert.equal(p.options.length, 128);
    assert.equal(p.options[64][1], '064 (poly)');
  }
});

test('Power-up program / performance: lists of the chosen bank, with the names read into the slot lists', () => {
  const g = obj('global');
  const d = g.init();
  writeParam(d, P('global', 'Power-up program bank'), 6); // Prog bank B
  const names = { program: new Map([['6:0', 'Init Bass'], ['6:5', 'Pad 2']]), performance: new Map([['2:3', 'Split Me']]) };
  const prog = view(P('global', 'Power-up program'), d, { ...ctx, names });
  assert.equal(controlKind(prog), 'select');
  assert.equal(prog.options.length, 128);
  assert.equal(prog.options[5][1], '005 Pad 2');
  assert.equal(prog.options[7][1], '007', 'a slot whose name was not read shows its number');
  writeParam(d, P('global', 'Power-up program bank'), 20); // drum map c: 50 sounds
  assert.equal(view(P('global', 'Power-up program'), d, { ...ctx, names }).options.length, 50);
  writeParam(d, P('global', 'Power-up performance bank'), 2);
  assert.equal(view(P('global', 'Power-up performance'), d, { ...ctx, names }).options[3][1], '003 Split Me');
  assert.ok(P('global', 'Power-up program bank').relayout && P('global', 'Power-up performance bank').relayout);
});

test('Read names: each name appears as the bank dump comes in, with a busy line first', async () => {
  const t = new LoopbackTransport({ id: 'novation-supernova2', model: 'SuperNova II', sysex: '00 20 29' }, sn2);
  const c = new DeviceClient(t, { minGap: 1, timeout: 400 });
  const busy = [];
  const api = { g: { client: c, setBusy: (on, text) => busy.push([on, text]) }, ctx };
  // the client's request resolves after the whole dump; names given before that prove the live progress
  let resolved = false;
  const request = c.request.bind(c);
  c.request = async (...a) => { const r = await request(...a); resolved = true; return r; };
  const order = [];
  await obj('program').slots.scanBank(api, 18, (i) => order.push([i, resolved]));
  assert.equal(order.length, 50, 'each drum map sound once');
  assert.ok(order.every(([, r]) => r === false), 'every name was given while the dump was still coming in');
  assert.match(busy[0][1], /Drum map a/);
});
