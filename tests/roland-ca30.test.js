// Roland CA-30 (docs/devices/roland-ca30.md) against the MIDI Implementation of its manual.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatParam, readParam } from '../js/core/model/memmap.js';
import def, { question, table, initSetup } from '../js/devices/defs/roland-ca30.js';

const hex = (m) => Array.from(m, (x) => x.toString(16).padStart(2, '0')).join(' '), bytes = (s) => Uint8Array.from(s.split(' ').map((x) => parseInt(x, 16)));
const obj = (k) => def.objects.find((o) => o.key === k), par = (o, k) => { const p = obj(o).params.find((x) => x.key === k); assert.ok(p, k); return p; };
/** An api whose client is the demo unit. */
function apiOf(sim) {
  return { ctx: { data: {} }, g: { client: { send: async (m) => { sim.handle(m); }, request: async (m, o) => { for (const r of sim.handle(m) ?? []) { const raw = Uint8Array.from(r); if (o.collect({ raw }, raw) && o.complete()) break; } } } } };
}

test('texts and requests as the manual prints them', () => {
  assert.deepEqual(question('STYLE').map(hex), ['f0 41 1f 2d 12 20 00 00 53 54 59 4c 45 3f 10 f7', 'f0 41 1f 2d 12 20 00 00 1a 46 f7']); assert.equal(hex(question('LENGTH OF INTRO')[0]), 'f0 41 1f 2d 12 20 00 00 4c 45 4e 47 54 48 20 4f 46 20 49 4e 54 52 4f 3f 7e f7');
  assert.deepEqual(table('0:ROCK 1       : 1:ROCK 2 :14:ROCK\'N\'ROLL :'), [[0, 'ROCK 1'], [1, 'ROCK 2'], [14, "ROCK'N'ROLL"]]);
  assert.ok(def.requests.some((r) => hex(r.bytes()).startsWith('f0 41 1f 2d 11 60 00 00 00 01 00 1f')), 'the map of the Upper part'); assert.equal(def._test.TONES.length, 128); assert.equal(def._test.TONES[84], 'Schooldaze'); assert.equal(def._test.TONES[108], 'Brass Sect 2');
});

test('styles, functions and tones go out as program changes on the channels of the parts', () => {
  const ctx = { data: {} }; assert.deepEqual(par('arranger', 'style').send(31, ctx), [0xc0, 31]); assert.deepEqual(par('arranger', 'arranger').send(1, ctx), [0xc0, 127]); assert.deepEqual(par('arranger', 'rhythm').send(0, ctx), [0xc0, 116]); assert.deepEqual(par('arranger', 'hold').send(1, ctx), [0xc0, 125]);
  assert.deepEqual(['upper', 'lower', 'bass'].map((k) => par('arranger', k).send(5, ctx)[0]), [0xc3, 0xc2, 0xc1]); const midi = initSetup(); midi[6] = 0x7a; assert.deepEqual(par('arranger', 'style').send(0, { data: { midi } }), [0xca, 0]);
  assert.deepEqual(['0.0.Channel', '1.0.Channel', '2.0.Channel', '3.1.Channel', '4.1.Channel', '5.1.Channel', '6.1.Channel', '7.1.Channel'].map((k) => readParam(initSetup(), par('midi', k)) + 1), [4, 3, 1, 4, 3, 10, 2, 5]); assert.ok(!obj('midi').params.some((p) => /Expansion/.test(p.label)));
});

test('the demo unit: the style and the card are read', async () => {
  const sim = def.simulate(), api = apiOf(sim); sim.handle(Uint8Array.from([0xc0, 65])); const d = await obj('arranger').fetch(api); assert.equal(d[0], 65);
  const p = par('arranger', 'style'); assert.equal(formatParam({ ...p, ...p.dynamic(d, api.ctx) }, 65), '66 Card: CARD STYLE 2');
  assert.deepEqual(await obj('midi').fetch(api), initSetup());
  const m = par('midi', '0.0.Channel'), s = initSetup(); m.set(s, 8); sim.handle(Uint8Array.from(m.send(8, api.ctx, s))); assert.equal((await obj('midi').fetch(api))[0], 0x78);
  assert.equal((await obj('map').fetch(api))[130], 2); assert.equal(def.describe(bytes('f0 41 1f 2d 12 20 00 00 53 54 59 4c 45 3f 10 f7')), 'CA-30 text: STYLE?');
  assert.equal(def.libraryItems([Uint8Array.from(m.send(8, api.ctx, s))])[0].data[0], 0x78);
});
