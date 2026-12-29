// def.neverCC: controllers that harm a unit (erase, restart) never leave the app, whatever page or controller sends them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MidiTransport, withoutCC } from '../js/core/midi/transport.js';
import { LoopbackTransport } from '../js/core/midi/loopback.js';
import { GenericContext } from '../js/devices/generic/module.js';

test('withoutCC leaves out only the listed controllers, on every channel', () => {
  const never = new Set([27]), u = (...b) => Uint8Array.from(b);
  assert.equal(withoutCC(u(0xb3, 27, 1), never), null);
  assert.deepEqual(withoutCC(u(0xb3, 7, 27), never), u(0xb3, 7, 27));
  assert.deepEqual(withoutCC(u(0xb0, 99, 1, 0xb0, 27, 5, 0xb0, 6, 2), never), u(0xb0, 99, 1, 0xb0, 6, 2));
  for (const m of [u(0x90, 27, 1), u(0xc0, 27), u(0xf0, 0x7d, 27, 0xf7)]) assert.deepEqual(withoutCC(m, never), m);
  assert.deepEqual(withoutCC(u(0xb0, 27, 1), null), u(0xb0, 27, 1));
});

test('both transports drop them', () => {
  const t = new MidiTransport(), sent = []; t.output = { send: (d) => sent.push([...d]) }; t.neverCC = new Set([27]);
  t.send([0xb0, 27, 64]); t.send([0xb0, 7, 64]); assert.deepEqual(sent, [[0xb0, 7, 64]]);
  const l = new LoopbackTransport({ model: 'x', sysex: '7D' }, { simulate: () => ({ handle: (d) => { sent.push([...d]); return null; } }) }); l.neverCC = new Set([27]);
  l.send([0xb0, 27, 64]); l.send([0xb1, 8, 1]); assert.deepEqual(sent.at(-1), [0xb1, 8, 1]); assert.equal(sent.length, 2);
});

test('the units with such controllers say so, and an open unit sets the guard', async () => {
  for (const [file, want] of [['peavey-spectrumsynth', [27]], ['siel-dk600', [124, 126]], ['roland-sp-404mkii', [87]]]) assert.deepEqual((await import(`../js/devices/defs/${file}.js`)).default.neverCC, want, file);
  assert.match(GenericContext.toString(), /this\.transport\.neverCC = new Set\(def\?\.neverCC/);
});
