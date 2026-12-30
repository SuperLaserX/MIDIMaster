// Roland V-Piano Grand: the V-Piano's engine with what its own MIDI implementation says.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseDt1, dt1, intToAddr } from '../js/core/midi/roland.js';
import def from '../js/devices/defs/roland-vpiano-grand.js';
import first from '../js/devices/defs/roland-vpiano.js';
import { connect, tools } from './helpers/roland-ckp.js';

const T = def._test, { ctx, obj, par, everyByte } = tools(def), S = obj('tone'), U = obj('setup'), Y = obj('system');
const parse = (m) => parseDt1(Uint8Array.from(m), T.MODEL);

test('connecting loads the tone, the setup and the system; presets and user tones are read and selected', async () => {
  const { g, errors, api } = await connect(def, 'roland-vpiano-grand', 'V-Piano Grand');
  assert.deepEqual(errors, []); assert.deepEqual([...g.loadedKeys].sort(), ['setup', 'system', 'tone']);
  const a = api('tone'); assert.equal(S.name(await S.slots.fetch(a, 0, 29)), 'V-Concert Mellow'); assert.equal(S.name(await S.slots.fetch(a, 1, 2)), 'Demo Metal');
  await a.send(S.slots.recall(0, 28, g.ctx)); assert.equal(S.name(await S.fetch(a)), 'V-Concert Grand');
  await assert.rejects(S.slots.fetch(a, 1, 50), /empty/); assert.equal(S.slots.writable(1), false); assert.equal(S.slots.count(0), 30);
  g.destroy();
});

test('a tone has the 1720 bytes of the manual, and every byte one parameter', () => { assert.equal(S.size, 1720); everyByte(); });

test('what its manual adds or leaves out', () => {
  for (const o of [U, Y]) assert.deepEqual(par(o, 'Ambience', 'Type').options.slice(-3), [[12, 'S.Hall 1'], [13, 'S.Hall 2'], [14, 'S.Hall 3']]);
  const d = Y.init(), p = par(Y, 'Ambience', 'Type'); d[p.offset] = 14; assert.equal(T.safe('system', d)[p.offset], 14);
  assert.deepEqual(Y.params.filter((x) => x.group === 'Visual Control' && !x.hidden).map((x) => x.label), ['Switch', 'Transmit Channel', 'Lowest key', 'Highest key', 'Local Switch']);
  for (const k of ['piano', 'punch', 'stretchV']) assert.equal(S.params.some((x) => x.key === k), false, k);
  assert.equal(def.fromDocs, true); assert.equal(first.fromDocs, undefined); assert.equal(first._test.SIZE, 1736);
});

test('a tone without a piano never writes one; user tones and memory commands are not sent', () => {
  const at = (m) => m.slice(7, 11).reduce((a, b) => a * 128 + b, 0) - T.TEMP, holds = (msgs) => msgs.some((m) => at(m) <= 16 && at(m) + parse(m).data.length > 16);
  const d = S.init(); assert.equal(holds(T.write('tone', d, 16)), false); d[16] = 64; d[17] = 5; assert.equal(holds(T.write('tone', d, 16)), true);
  assert.match(def.skipOnSend(Uint8Array.from(dt1(T.MODEL, 16, intToAddr(T.userAt(3)), [1]))), /user tones/);
  assert.match(def.skipOnSend(Uint8Array.from(T.keep(16))), /memory/);
});

test('sounds go to other instruments and back', () => {
  const d = T.demo(1), c = S.toCommon(d), back = S.fromCommon(c, S.init()); assert.deepEqual([...back.data], [...T.safe('tone', d)]);
  const other = S.fromCommon({ name: 'Upright', osc: [{ on: true, wave: 'rom:Upright Piano', level: 1 }] }, d); assert.deepEqual([...other.data.slice(16, 20)], [...d.slice(16, 20)]); assert.ok(other.report.dropped.some((x) => /piano/i.test(x)));
  assert.ok(ctx);
});
