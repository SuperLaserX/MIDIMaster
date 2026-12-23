// Second part of clavia-nordlead4-emu.test.js: stores, performances, program changes, sounds of older formats.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/clavia-nordlead4.js';
import { D } from '../js/devices/defs/clavia-nordlead4-data.js';
import { theUnit, range, ctx, same, rnd, randomProgram, randomPerf, rawMessage } from './helpers/clavia-nordlead4-unit.mjs';

const { opt, call, send, ask, edit, perfNow, settled } = theUnit(), [O, Q] = def.objects;

test('stores: read back byte for byte, places in every bank, nothing with Memory Protect on', opt, async () => {
  const kept = [];
  for (const [b, i] of [[0, 0], [1, 98], [3, 98], [2, 10]]) { const d = randomProgram(`P${b}-${i}`); await send(O.slots.store(b, i, ctx(), d), 20); kept.push([b, i, d]); }
  for (const [b, i, d] of kept) assert.deepEqual(await ask(D.ask(3, b, i), 10), D.encodeStored(b, i, d));
  for (const [b, i] of [[0, 0], [1, 49]]) { const d = randomPerf(`Perf ${b}-${i}`); await send(Q.slots.store(b, i, ctx(), d), 40); const r = await ask(D.ask(7, b, i), 20); assert.deepEqual(r, D.encodeStoredPerf(b, i, d)); same(d, D.decodePerf(r)); }
  assert.deepEqual(await send(D.ask(3, 3, 4), 20), [], 'an empty place does not answer'); assert.deepEqual(await send(D.ask(7, 1, 2), 20), []);
  for (const n of ['a.b', 'Tom & Jerry', '~#1', '', '0123456789 -abXYZ']) { const d = D.withName(D.initProgram(), D.BODY, n); await send(D.encodeStored(3, 5, d), 20); assert.equal((await send(D.ask(3, 3, 5), 10)).length, 1, `name "${n}"`); }
  await call({ protect: 1 }); await send(D.encodeStored(3, 4, randomProgram('No')), 20); assert.deepEqual(await send(D.ask(3, 3, 4), 20), []);
  await call({ protect: 0 }); await send(D.encodeStored(3, 4, randomProgram('Yes')), 20); assert.equal((await send(D.ask(3, 3, 4), 20)).length, 1);
});

test('performances: sent to the slots in both modes; program changes load programs or performances', opt, async () => {
  const some = async (mode) => { for (let k = 0; k < 5; k++) { const d = randomPerf(`Mode ${mode} ${k}`); for (const m of Q.sendAll.build(d, ctx())) await send(m, Math.ceil(def.gapAfter(m) / 5)); same(d, await perfNow(), `mode ${mode}, ${k}`); await send([], 100); same(d, await perfNow(), 'and it stays'); } };
  const q = randomProgram('By change'); await send(D.encodeStored(2, 12, q), 20); def._test.unit.slot = 2; await send(O.slots.recall(2, 12, ctx()), 180); same(q, await settled(q, () => edit(2)), 'a program by program change'); def._test.unit.slot = 0;
  await some(0);
  const p = randomPerf('Stored'); await send(D.encodeStoredPerf(1, 5, p), 40); await call({ perf: 1 });
  await send([[0xb0, 0, 0], [0xb0, 32, 1], [0xc0, 5]], 180); same(p, await settled(p, perfNow), 'a performance by program change');
  await some(1);
  await call({ perf: 0 });
  const c = ctx(), d = await perfNow(); c.data.performance = d; c.loaded.add('performance');
  for (const p1 of Q.params) if (p1.perf != null) { const vs = p1.options ? [p1.options.at(-1)[0], p1.options[0][0]] : [300, 30]; for (const v of vs) { if (p1.set) p1.set(d, v); else d[p1.offset] = p1.bits ? (d[p1.offset] & ~(1 << p1.shift)) | (v << p1.shift) : v; for (const m of [Q.sendParam(p1, v, d, c)].flatMap((m) => (Array.isArray(m[0]) ? m : [m]))) await send(m, 12); same(d, await perfNow(), `${p1.key} ${v}`); } }
});

test('sounds of older formats become what the unit makes of them', opt, async () => {
  const put = (s, at, n, v) => { for (let i = 0; i < n; i++) s[at + i] = (v >> (n - 1 - i)) & 1; };
  // formats 6 and 7: the reverb's own Dry / Wet (effect field 7), with morphs
  const old = () => { const s = D.soundBits(randomProgram('')); put(s, 2048 + 27, 7, rnd(128)); const n = s.slice(2048 + 83, 2048 + 88).reduce((v, b) => v * 2 + b, 0); for (let i = 0; i < n; i++) if (rnd(4) === 0) put(s, 2048 + 88 + 16 * i, 4, 7); return s; };
  for (const v of [6, 7]) for (let k = 0; k < 12; k++) {
    const raw = rawMessage(D.encodeStored(3, 20 + k, D.initProgram()), v, old()), mine = D.decodeProgram(raw);
    await send(raw, 20); await send(O.slots.recall(3, 20 + k, ctx()), 100); same(mine, await settled(mine, () => edit(0)), `format ${v}, ${k}`);
  }
  await call({ perf: 1 });
  for (const v of [6, 7, 8]) for (let k = 0; k < 2; k++) {
    const p = randomPerf('Old'), head = D.perfBits(p).slice(0, 56), raw = rawMessage(D.encodeStoredPerf(1, 20 + k, D.initPerf()), v, [...head, ...range(4).flatMap(() => (v < 8 ? old() : D.soundBits(randomProgram(''))))]), mine = D.decodePerf(raw);
    await send(raw, 40); await send([[0xb0, 0, 0], [0xb0, 32, 1], [0xc0, 20 + k]], 180); same(mine, await settled(mine, perfNow), `performance format ${v}, ${k}`);
  }
});
