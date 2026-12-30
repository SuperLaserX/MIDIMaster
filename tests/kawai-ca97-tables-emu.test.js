// Every value of every key in the user tables, in the own programs of the CA97 and CA67 (kawai-ca97.js); for the CA67 every fourth.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../js/devices/defs/kawai-ca97-data.js';
import * as P from '../js/devices/defs/kawai-ca97-params.js';
import { MODELS, put, skip, unit, upTo } from './helpers/kawai-ca97.js';

for (const [name, key] of MODELS) test(`${key}: every value of every key in the user tables`, { skip }, async () => {
  const M = F.MODELS[key], list = P.params(M), u = await unit(name), d = F.init(M), now = await u.state(), rest = now.slice(); const cells = list.filter((p) => p.block);
  try {
    assert.equal(cells.length, 3 * 88 + 12);
    for (const n of upTo(101).filter((i) => key === 'ca97' || i % 4 === 0)) {
      cells.forEach((p, i) => put(p, d, p.min + (n + i) % (p.max - p.min + 1))); for (const i of upTo(128)) d[F.R + 0x1c + i] = (i + 5 * n) & 127;
      const msgs = P.all(list, d).filter((b) => b[4] === 8 && [0x17, 0x0c, 0x10, 0x0e, 0x18].includes(b[7])); assert.equal(msgs.length, 9 * 3 + 1 + 8); await u.paced(msgs, 40); const got = await u.state();
      assert.deepEqual(list.filter((p) => p.block && got[p.offset] !== d[p.offset]).map((p) => p.key), []); assert.deepEqual([...got.slice(F.R + 0x1c, F.R + 0x9c)], [...d.slice(F.R + 0x1c, F.R + 0x9c)]); assert.deepEqual([...got.slice(0, F.R + 0x1c)], [...rest.slice(0, F.R + 0x1c)]);
    }
  } finally { u.close(); }
});
