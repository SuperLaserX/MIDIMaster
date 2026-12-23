// The Nord Lead 4 editor's own code against the unit's OS 1.32 in Unicorn: programs, live edits, the texts. Skipped
// without the unpacked firmware or the emulator (both stay on this computer). More in -emu2 to -emu5.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/clavia-nordlead4.js';
import { D } from '../js/devices/defs/clavia-nordlead4-data.js';
import * as P from '../js/devices/defs/clavia-nordlead4-params.js';
import { theUnit, range, ctx, same, randomProgram, liveEdits } from './helpers/clavia-nordlead4-unit.mjs';

const u = theUnit(), { opt, call, send, ask } = u, [O] = def.objects;

test('programs in the four slots come back as they were sent, names, chords and all morphs too', opt, async () => {
  for (let k = 0; k < 16; k++) { const d = randomProgram(`Sound ${k} abcdefgh`.slice(0, 16)); def._test.unit.slot = k & 3; await send(O.sendAll.build(d, ctx()), 6); const r = await ask(O.request()); assert.ok(O.match(r)); same(d, O.decode(r, ctx()), `slot ${k & 3}`); }
  def._test.unit.slot = 0;
});

test('every live edit of a setting sets its value in the chosen slot and nothing else', opt, () => liveEdits(u, (p) => !p.morph, 330));

test('the texts of the editor are the unit\'s', opt, async () => {
  const t = async (items) => (await call({ text: items })).text.map((x) => x?.trim());
  let n = 0;
  for (const p of O.params) if (p.field != null && p.format) { const [kind, id] = p.field < D.nS ? [0, p.field] : [1, p.field - D.nS]; assert.deepEqual(await t(range(p.max + 1).map((v) => [kind, id, v])), range(p.max + 1).map((v) => p.format(v)), p.key); n++; }
  assert.equal(n, 32);
  assert.deepEqual(await t(range(18).map((v) => [0, 11, v])), P.LFO_CLOCK); assert.deepEqual(await t(range(18).map((v) => [0, 19, v])), P.LFO_CLOCK); assert.deepEqual(await t(range(10).map((v) => [0, 68, v])), P.ARP_CLOCK); assert.deepEqual(await t(range(17).map((v) => [1, 2, v])), P.DELAY_CLOCK);
  assert.deepEqual(await t(range(13).map((v) => [0, 71, v])), [...P.BENDS.slice(0, 11), '-12', '-24']); assert.deepEqual(await t(range(4).map((v) => [0, 62, v])), ['1', '2', '3', '4']);
  const { waves } = await call({ waves: 98 }); assert.deepEqual(waves.slice(0, 97).map(([l, k]) => `${l}${k}`), P.WAVETABLES.map(([x]) => x)); assert.equal(waves[97][2], 'None');
});
