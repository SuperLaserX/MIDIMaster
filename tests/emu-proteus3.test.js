// E-mu Proteus/3: sound bank 4, the names from the unit, what is recognised, the translator. The rest is the family's (emu-proteus1.test.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/emu-proteus3.js';
import one from '../js/devices/defs/emu-proteus1.js';
import { CMD, readLayout } from '../js/devices/defs/emu-proteus-common.js';
import * as P from '../js/devices/defs/emu-proteus-params.js';

const o = def.objects[0], { message, presetMessage } = def._codec, ctx = (settings = {}) => ({ channel: 0, deviceId: 0, settings, names: {}, data: {}, loaded: new Set() });

test('its instruments are bank 4; presets of another unit are not taken for its own', () => {
  const d = o.init(); assert.equal(P.word(d, P.P.pri), 1025); assert.equal(P.word(d, P.P.sec) & 255, 0);
  assert.ok(def.recognise(presetMessage(0, 64, d))); assert.ok(!def.recognise(presetMessage(0, 64, one.objects[0].init()))); assert.ok(def.recognise(message(0, CMD.version, 0, 50, 48, 48)));
  assert.equal(def._model.presets.length, 192); assert.equal(o.slots.banks(ctx()).length, 3);
});

test('connecting reads the names of the instruments, and the translator then finds them', async () => {
  const sim = def.simulate(), settings = {}, real = ['Sitar 1', 'Bagpipe Dr', 'Koto'];
  const api = { ctx: ctx(settings), g: { emit() {}, setSlotName() {}, host: { device: { value: settings, update: (x) => Object.assign(settings, x) } }, client: { request: async (b, want) => {
    let r = sim.handle(b); if (b[4] === CMD.askInstruments) r = r.map((m) => { const x = Uint8Array.from(m); real.forEach((n, i) => [...n.padEnd(11)].forEach((c, k) => { x[5 + 14 * i + 2 + k] = c.charCodeAt(0); })); return x; });
    const hit = r.filter((m) => (want.match ? want.match(null, m) : want.collect(null, m))); if (!hit.length) throw new Error('no answer'); return want.match ? { raw: hit[0] } : { messages: hit.map((raw) => ({ raw })) };
  } } } };
  await def.connectTasks[0].run(api); assert.equal(settings.proteusLayout.list.length, 192);
  const c = ctx(settings), p = o.params.find((x) => x.num === P.P.pri); assert.deepEqual(p.dynamic(o.init(), c).options.slice(1, 4), [[1025, 'I001 Sitar 1'], [1026, 'I002 Bagpipe Dr'], [1027, 'I003 Koto']]);
  const d = o.init(); P.setWord(d, P.P.pri, 1027); const x = o.toCommon(d); assert.equal(x.osc[0].wave, 'rom:Koto'); assert.deepEqual(o.fromCommon({ ...x, extra: undefined }, o.init()).data[2 * P.P.pri], 1027 & 127);
  const fromOne = o.fromCommon(one.objects[0].toCommon(one.objects[0].init()), o.init()).data; assert.equal(P.word(fromOne, P.P.pri) >> 8, 4);
  const l = readLayout(sim.handle(message(0, CMD.askLayout))[0], sim.handle(message(0, CMD.askInstruments))[0]); assert.equal(l.banks[0][0], 4);
});
