// One write and one request of an editor, whole, into the unit's own receiver: the unit takes them, and it ignores each of them when its header or sum is wrong.
import assert from 'node:assert/strict';
import { parseDt1, rq1 } from '../../js/core/midi/roland.js';
import { writeParam } from '../../js/core/model/memmap.js';
import { wrongHeaders } from './roland-header.js';

/** lax for the units whose OS does not look at the checksum: the family from the Fantom-S to the INTEGRA-7. */
export const NO_SUM = ['a request with a wrong checksum', 'a write with a wrong checksum'];

/** send(raw message): what the unit answers, as messages (what it passes on unchanged does not count). lax: what this unit's own OS takes all the same. p: a setting of one byte (without it, the first with more than 100 values). */
export async function headerCheck({ model, obj, send, lax = [], p = obj.params.find((x) => !x.options && !x.dynamic && !x.hidden && !x.nibbles && (x.size ?? 1) === 1 && x.min >= 0 && x.max > 100), ctx }) {
  const first = (m) => (typeof m[0] === 'number' ? m : m[0]), make = (v) => { const d = obj.init(); if (p.set) p.set(d, v); else writeParam(d, p, v); return Uint8Array.from(first(p.send(v, ctx, d))); };
  const [a, b] = [make(41), make(82)], at = parseDt1(a, model), n = at.data.length, ask = Uint8Array.from(rq1(model, 0x10, at.addr, n)); assert.ok(n, 'the write of the editor');
  const mine = async (m) => (await send(m)).map((x) => Uint8Array.from(x)).filter((x) => x[0] === 0xf0 && String(x) !== String(Uint8Array.from(m))), value = async () => { const l = (await mine(ask)).map((x) => parseDt1(x, model)).filter(Boolean); assert.ok(l.length, `${p.label}: no answer`); return [...l[0].data]; };
  const was = await value(), start = parseDt1(a, model).data, other = parseDt1(b, model).data;
  await send(a); assert.deepEqual(await value(), [...start], `${p.label}: the write`);
  for (const [what, m] of wrongHeaders(ask, model)) assert.equal((await mine(m)).length > 0, lax.includes(`a request with ${what}`), `a request with ${what}`);
  for (const [what, m] of wrongHeaders(b, model)) { assert.equal((await mine(m)).length, 0, `a write with ${what} got an answer`); assert.deepEqual(await value(), [...(lax.includes(`a write with ${what}`) ? other : start)], `a write with ${what}`); await send(a); }
  await send(b); assert.deepEqual(await value(), [...other], `${p.label}: the right write after them`);
  const back = Uint8Array.from(a); back.set(was, back.length - 2 - n); const c = 4 + model.length; back[back.length - 2] = (128 - (back.slice(c, -2).reduce((x, y) => x + y, 0) & 127)) & 127; await send(back);
}
