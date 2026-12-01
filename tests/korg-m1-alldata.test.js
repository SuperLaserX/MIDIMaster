// Korg M1 all data dump (50h): split into the 100 programs, the 100 combinations and the global settings in the
// Branch Library / Head Library (week of 11/30, C12). The M1R's own replies are used when present (re/m1, not in git);
// otherwise the dump is built from the simulator's programs and combinations.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import m1, * as M1 from '../js/devices/defs/korg-m1.js';
import { sysexMessages } from '../js/core/midi/smf.js';

const ctx = { deviceId: 0x30, channel: 0 };
const file = (n) => `re/m1/${n}.syx`;
const one = (n) => sysexMessages(new Uint8Array(fs.readFileSync(file(n))))[0];

/** An all data dump as the M1 sends it: F0 42 30 19 50 bb, two bytes, then global + combis + programs + sequences packed. */
function allData(global, combis, programs, seq = new Uint8Array(32)) {
  const d = new Uint8Array(global.length + combis.length + programs.length + seq.length);
  d.set(global, 0); d.set(combis, global.length); d.set(programs, global.length + combis.length); d.set(seq, global.length + combis.length + programs.length);
  return Uint8Array.from([0xf0, 0x42, 0x30, 0x19, 0x50, 0, 0x23, 0x1c, ...M1.pack(d), 0xf7]);
}

test('all data: 100 programs, 100 combinations, the global settings and the whole dump as items', () => {
  const prog = (i) => { const d = new Uint8Array(M1.PROGRAM_SIZE); const nm = `Prog ${i}`.padEnd(10); for (let k = 0; k < 10; k++) d[k] = nm.charCodeAt(k); return d; };
  const combi = (i) => { const d = new Uint8Array(M1.COMBI_SIZE); const nm = `Comb ${i}`.padEnd(10); for (let k = 0; k < 10; k++) d[k] = nm.charCodeAt(k); return d; };
  const programs = new Uint8Array(100 * M1.PROGRAM_SIZE); for (let i = 0; i < 100; i++) programs.set(prog(i), i * M1.PROGRAM_SIZE);
  const combis = new Uint8Array(100 * M1.COMBI_SIZE); for (let i = 0; i < 100; i++) combis.set(combi(i), i * M1.COMBI_SIZE);
  const global = new Uint8Array(M1.GLOBAL_SIZE).fill(3);
  const items = m1.libraryItems([allData(global, combis, programs)], ctx);
  const progs = items.filter((x) => x.object === 'program');
  const combs = items.filter((x) => x.object === 'combination');
  assert.equal(progs.length, 100);
  assert.equal(combs.length, 100);
  assert.equal(progs[42].name, 'Prog 42');
  assert.equal(combs[99].name, 'Comb 99');
  assert.deepEqual(Array.from(progs[7].single), Array.from(prog(7)));
  const g = items.find((x) => x.object === 'global');
  assert.deepEqual(Array.from(g.single), Array.from(global));
  assert.ok(items.some((x) => /with the sequence data/.test(x.label) && x.msgs.length === 1), 'the whole dump is kept');
  // each program item stores into its own number
  assert.equal(progs[42].msgs.at(-1)[4], 0x11);
});

test('all data from the M1R: the same programs and combinations as its 4C / 4D replies', { skip: !fs.existsSync(file('live_req0f')) }, () => {
  const items = m1.libraryItems([one('live_req0f')], ctx);
  const fromAll = items.filter((x) => x.object === 'program').map((x) => Array.from(x.single));
  const fromBulk = m1.libraryItems([one('live_allprog')], ctx).filter((x) => x.object === 'program').map((x) => Array.from(x.single));
  assert.deepEqual(fromAll, fromBulk);
  const cAll = items.filter((x) => x.object === 'combination').map((x) => x.name);
  const cBulk = m1.libraryItems([one('live_allcombi')], ctx).filter((x) => x.object === 'combination').map((x) => x.name);
  assert.deepEqual(cAll, cBulk);
  assert.equal(M1.allDataParts(one('live_req0f')).sequence.length, M1.unpack(one('live_req18').slice(8, -1)).length, 'the rest is the sequence data');
});
