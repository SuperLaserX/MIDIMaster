// The OSCar editor's data against the unit's own programs (M2 and M1A) in the emulator. Skipped without the firmware archive.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { have } from '../tools/oscar/emu.mjs';
import * as C from '../tools/oscar/check.mjs';
import def, { _test as T } from '../js/devices/defs/oxford-oscar.js';
import * as P from '../js/devices/defs/oxford-oscar-data.js';

const skip = have() ? false : 'no firmware archive';
for (const sw of ['m2', 'm1a']) {
  test(`OSCar ${sw}: dumps both ways, knobs, switches, times, waveforms, sequences`, { skip }, () => {
    assert.deepEqual(C.checkMemory(sw), { bad: [], lost: 0, resets: 0 });
    assert.deepEqual(C.checkKnobs(sw, 5), []); assert.deepEqual(C.checkSwitches(sw), []); assert.deepEqual(C.checkSequence(sw), []);
    for (const [name, v, ran, want] of C.checkTimes(sw)) assert.ok(Math.abs(ran - want) <= Math.max(2, want * 0.02), `${name} ${v}: ${ran} ${want}`);
    assert.equal(C.checkWave(sw, P.initWave()), 0); assert.deepEqual(C.checkRestarts(sw, C.AFTER, 20), { bad: 0, wrong: 0 });
  });
  test(`OSCar ${sw}: what the editor sends does what it says`, { skip }, () => {
    const o = C.start(sw), a = C.AT[sw], v = def.objects[0], ctx = { channel: 0 }, sound = def.simulate({ software: sw }), put = (list) => { for (const b of list) o.midi([...b], 0); o.run(150); };
    T.on({ transport: {} }); C.dumpAll(o); const own = Uint8Array.from({ length: 1152 }, (_, i) => (i % 32 < 26 ? (i * 29) & 255 : [0x01, 0x22, 0x00, 0x00, 0x77, 0x47][(i % 32) - 26]));
    put([P.message(2, own), C.AFTER]); T.take(P.message(2, own));
    for (const i of [0, 11, 12, 35]) { const d = P.initVoice(); d[3] = 60 + i; put(v.slots.store(0, i, ctx, d)); own.set(d, 32 * i); assert.equal(o.ram[a.voice + 3], 60 + i, `voice ${i} selected`); }
    own.forEach((b, i) => assert.equal(o.ram[a.voices + i], b)); put(v.sendAll.build(P.initVoice(), ctx)); assert.equal(o.ram[a.voice + 3], 200);
    for (const m of sound.dump()) put([m, C.AFTER]); C.dumpAll(o).forEach((m, i) => assert.deepEqual([...m], [...sound.dump()[i]])); assert.equal(o.resets, 0); assert.equal(o.lost, 0);
    o.midi([0xff], 100); assert.equal(o.resets > 0, sw === 'm2', 'System Reset restarts M2, M1A ignores it');
  });
}
