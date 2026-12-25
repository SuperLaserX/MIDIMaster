// The 16 user tunings of the Prophet 12, the Pro 2 and the Prophet Rev2 (js/devices/defs/dsi-mts-tuning.js). What the
// units do with the messages was run in their own OSes: tools/sequential/check_dsi_tunings.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import p12 from '../js/devices/defs/dsi-prophet12.js';
import pro2 from '../js/devices/defs/dsi-pro2.js';
import rev2 from '../js/devices/defs/dsi-rev2.js';
import * as T from '../js/devices/defs/oberheim-ob6-tuning.js';

const UNITS = [['Prophet 12', p12, 25, 'dsi-prophet12-tuning'], ['Pro 2', pro2, 42, 'dsi-pro2-tuning'], ['Prophet Rev2', rev2, 16, 'dsi-rev2-tuning']];
const JUST = [0, 11.73, 3.91, 15.64, -13.69, -1.96, -9.78, 1.96, 13.69, -15.64, 17.6, -11.73];
const just = (slot) => { const d = T.tuningFromTemperament(JUST, T.tuningInit(), 'Just C'); d[0] = slot; return d; };

for (const [unit, def, global, family] of UNITS) {
  const page = def.objects.find((o) => o.key === 'tuning');
  test(`${unit}: a user tuning goes as one MTS dump into its slot, after a question`, () => {
    const d = just(9), f = page.sendAll.build(d);
    assert.equal(f.length, 5 + T.TUNING_SIZE + 2);
    assert.deepEqual(f.slice(0, 6), [0xf0, 0x7e, 0, 8, 1, 9]);
    assert.equal(f.slice(1, -1).reduce((a, b) => a ^ b, 0), 0, 'the checksum');
    const q = page.sendAll.question(d);
    assert.match(q, /replaces Tuning 9 \(shown as "10\."\)/);
    assert.match(q, /cannot keep a copy/);
    assert.equal(page.sendAll.memory, true, 'never an audition');
    assert.match(page.warning(), /manual does not describe/);
    assert.deepEqual(page.fromSyx([f]), d);
    assert.deepEqual(page.params[0].options.length, 16);
  });
  test(`${unit}: only slots 1-16 are ever sent`, () => {
    for (const slot of [0, 17, 64, 127]) {
      const raw = T.tuningFrame(just(slot));
      assert.match(def.skipOnSend(raw), /slot/, `slot ${slot}`);
      assert.equal(page.fromSyx([raw])[0], 1);
      assert.equal(def.libraryItems([raw])[0].data[0], 1);
      assert.equal(page.sendAll.build(just(slot))[5], 1);
    }
    for (const slot of [1, 16]) assert.equal(def.skipOnSend(T.tuningFrame(just(slot))), null);
    assert.equal(def.skipOnSend([0xf0, 1, 2, 0xf7]), null);
  });
  test(`${unit}: the Branch Library knows tunings and asks before they go`, () => {
    const msgs = [T.tuningFrame(just(1)), T.tuningFrame(just(2))];
    assert.ok(def.recognise(msgs[0]) && def.isOwn(msgs[0]));
    assert.equal(def.describe(msgs[1]), `${unit} user tuning 2 Just C`);
    assert.deepEqual(def.libraryItems(msgs).map((x) => [x.label, x.name, x.object, x.msgs.length]), [['User tuning 1', 'Just C', 'tuning', 1], ['User tuning 2', 'Just C', 'tuning', 1]]);
    assert.match(def.sendQuestion(msgs).text, /replaces 2 user tunings/);
    assert.equal(def.sendQuestion([[0xf0, 1, 2, 0xf7]]), null);
  });
  test(`${unit}: the demo unit stores and selects a tuning, and ignores a slot it does not have`, () => {
    const sim = def.simulate();
    assert.equal(sim.handle(T.tuningFrame(just(12))), null);
    assert.equal(sim.state.globals[global], 12);
    assert.equal(T.tuningName(sim.state.tunings.get(12)), 'Just C');
    sim.handle(T.tuningFrame(just(17)));
    assert.equal(sim.state.globals[global], 12);
    assert.ok(def.objects.find((o) => o.key === 'global').params.find((p) => p.offset === global), 'the global that selects it is on the Global page');
  });
  test(`${unit}: tunings in the Head Library, exact in the same family`, () => {
    const c = page.toCommon(just(3));
    assert.deepEqual([c.kind, c.extra.family], ['tuning', family]);
    const back = page.fromCommon(c, just(7)).data;
    assert.equal(back[0], 7, 'the slot stays the target\'s');
    assert.deepEqual(back.slice(1), just(3).slice(1));
    const other = page.fromCommon({ kind: 'tuning', name: 'X', cents: c.cents }, T.tuningInit()).data;
    for (let k = 0; k < 128; k++) assert.ok(Math.abs(T.keyPitch(other, k) - T.keyPitch(just(3), k)) <= 1, `key ${k}`);
  });
}
