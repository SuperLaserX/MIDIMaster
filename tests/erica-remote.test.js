// Remote pages of the Erica Synths Syntrx II and Bassline DB-01 (js/devices/defs/erica-remote.js). The values were taken from
// their own programs (docs/devices/erica-remote.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import syntrx from '../js/devices/defs/erica-syntrx2.js';
import db from '../js/devices/defs/erica-db01.js';

const ctx = { channel: 2 };
const send = (def, sim, key, value, d) => {
  const { page } = def._test, p = page.params.find((x) => x.key === key);
  d[p.offset] = value;
  const msgs = page.sendParam(p, value, d, ctx);
  for (const m of msgs) assert.deepEqual(sim.handle(m), []);
  return msgs;
};

test('Syntrx II: patches 0-255 and the three controllers', () => {
  const sim = syntrx.simulate({ channel: 2 }), d = syntrx._test.page.init();
  assert.deepEqual(send(syntrx, sim, 'patch', 135, d), [[0xb2, 0, 0], [0xb2, 32, 1], [0xc2, 7]], 'the OS loads patch 135');
  for (const n of [0, 127, 128, 255]) { send(syntrx, sim, 'patch', n, d); assert.equal(sim.state.bank * 128 + sim.state.program, n); }
  assert.deepEqual(send(syntrx, sim, 'cutoff', 100, d), [[0xb2, 1, 100]]);
  assert.deepEqual(send(syntrx, sim, 'joyx', 0, d), [[0xb2, 70, 0]]);
  assert.deepEqual(send(syntrx, sim, 'joyy', 127, d), [[0xb2, 71, 127]]);
  assert.deepEqual(sim.state.cc, { 1: 100, 70: 0, 71: 127 });
  sim.handle([0xb2, 32, 2]); sim.handle([0xc2, 5]); assert.equal(sim.state.program, 127, 'bank 2: ignored');
});

test('DB-01: banks A-H and patterns 1-16', () => {
  const sim = db.simulate({ channel: 2 }), d = db._test.page.init();
  assert.deepEqual(send(db, sim, 'bank', 7, d), [[0xb2, 0, 0], [0xb2, 32, 7], [0xc2, 0]]);
  assert.deepEqual(send(db, sim, 'pattern', 15, d).at(-1), [0xc2, 15]);
  assert.deepEqual([sim.state.bank, sim.state.program], [7, 15]);
  assert.deepEqual(send(db, sim, 'wheel', 64, d), [[0xb2, 1, 64]]);
  sim.handle([0xc2, 16]); assert.equal(sim.state.program, 15, 'program 16: ignored');
  sim.handle([0xc0, 3]); assert.equal(sim.state.program, 15, 'another channel');
});

test('neither takes SysEx', () => { for (const def of [syntrx, db]) { assert.equal(def.noSysex, true); assert.deepEqual(def.simulate().handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]), []); } });
