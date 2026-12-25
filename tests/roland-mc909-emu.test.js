// The Roland MC-909 editor against the unit's own OS 1.23: tests/helpers/mc-emu.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-mc909.js';
import { rq1, dt1, parseDt1, addrToInt } from '../js/core/midi/roland.js';
import { Unit, haveImage } from '../tools/roland/fantom/unit.mjs';
import { mcEmu } from './helpers/mc-emu.js';

mcEmu({
  id: 'mc909', def, T,
  at: { identity: 0x8c0563f0, sendIdentity: 0x8c068010, boot: 0x8c0669c0, changed: 0x8c0560a0, protect: 0x8c72a1a6, protectAtStart: 1 },
});

const opts = { skip: haveImage('mc909') ? false : 'no OS image' };
/** An object API whose requests the unit's OS answers. */
const osApi = (u) => ({ ctx: { deviceId: 0x10 }, g: { client: { request: async (bytes, o) => {
  assert.equal(bytes[5], 0x11);
  const d = Array.from(bytes.slice(6, 14));
  for (const x of u.read(d.slice(0, 4), addrToInt(d.slice(4)))) { const a = Uint8Array.from(dt1(T.MODEL, 0x10, x.addr, x.data)); if (o.match(null, a)) return a; o.collect?.(null, a); }
  return null;
} } } });

test('the OS names its expansion board as the editor reads it', opts, async () => {
  const u = new Unit('mc909'), { m } = u, S = 0x8c8a1aa0; // what the OS keeps of the board
  assert.deepEqual((await T.NAMES.askBoard(osApi(u))).id, 0, 'none');
  m.w16(S + 2, 5); m.put(S + 0x88, Buffer.from('SRX-05 Dance    ')); m.put(S + 0x98, Buffer.from('ABCDE'));
  assert.deepEqual(await T.NAMES.askBoard(osApi(u)), { id: 5, name: 'SRX-05 Dance' });
});

test('the OS lists its samples as the editor reads them: USER in one answer, PRESET and CARD 50 at a time', opts, async () => {
  const u = new Unit('mc909'), { m } = u, there = [1, 5, 50, 51, 2000];
  let now = 0;
  m.stub(0x8c028c40, 0, (_m, _r4, _group, n) => (there.includes(n) ? 1 : 0)); // the sample memory: is there a sample?
  for (const a of [0x8c028cb0, 0x8c056050]) m.stub(a, 0, (_m, _r4, group, n) => { now = group * 10000 + n; return 0; });
  m.stub(0x8c068830, 0, (_m, _a, to) => { m.put(to, Buffer.from(`Smp ${now}`.padEnd(16))); return 0; });
  const names = async (group, from, count) => (await T.NAMES.sampleNames(osApi(u), group, from, count)).flatMap((n, i) => (n ? [from + i + 1] : []));
  assert.deepEqual(await names(2, 0, 2000), there);
  assert.deepEqual(await names(1, 0, 50), [1, 5, 50]);
  assert.deepEqual(await names(3, 0, 128), [1, 5, 50, 51]);
});

test('no 0F message and no setting opens the user memories (a brute force over their addresses)', opts, () => {
  const u = new Unit('mc909'), { m } = u, PROTECT = 0x8c72a1a6;
  m.w8(PROTECT, 1);
  for (let c = 0; c < 8; c++) for (const d of [0, 1, 0x7f]) for (const v of [0, 1]) u.write([0x0f, 0, c, d], [v]);
  for (const b of [[1, 0], [2, 0], [2, 1]]) for (let d = 0; d < 128; d++) for (const v of [0, 1]) u.write([...b, 0, d], [v]);
  assert.equal(m.r8(PROTECT), 1);
});
