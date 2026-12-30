// Every value of every setting that a message sets, in the own programs of the CA97 and CA67 (kawai-ca97.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../js/devices/defs/kawai-ca97-data.js';
import * as P from '../js/devices/defs/kawai-ca97-params.js';
import { MODELS, any, differ, hidden, places, put, skip, unit, valuesOf } from './helpers/kawai-ca97.js';

for (const [name, key] of MODELS) test(`${key}: every value changes its own place and nothing else`, { skip }, async () => {
  const M = F.MODELS[key], list = P.params(M), u = await unit(name), by = (k) => list.find((p) => p.key === k); let n = 0;
  try {
    for (const mode of [0, 1, 2, 3]) {
      const d = any(list, M, mode + 1); put(by('mode'), d, mode); put(by('multi'), d, 0); put(by('local'), d, 1); await u.ask('fresh'); await u.paced(P.all(list, d), 300);
      let now = await u.state(); for (const p of list) if (!p.msg) d[p.offset] = now[p.offset]; for (const i of [1, 2, 3, 6, 7, 5, 9, 4, 8, 0x0a, 0x0b]) if (![[1], [1, 2, 5], [1, 3, 4, 5, 0x0a], [6, 7, 8, 9, 0x0b]][mode].includes(i)) d[F.S + i] = now[F.S + i];
      for (const i of [0x17, 0x1a, 0x1b, 0x1d, 0x1f, 0x33, 0x34, 0x35, 0x36, 0x37]) d[F.S + i] = now[F.S + i]; assert.deepEqual(places(d, now), [], `mode ${mode}`);
      const own = list.filter((p) => p.msg && !p.sound && !p.block && !p.reads && !hidden(p, d) && (!mode || p.balance || p.follow));
      for (const p of own) for (const v of valuesOf(p, d)) { if (p.key === 'minTouch' && v === 20) continue; const e = d.slice(); put(p, e, v); await u.paced(P.messagesFor(list, p, e), 40); assert.deepEqual(places(e, now = await u.state()), [], `${p.key} ${v}`); d.set(e); n++; }
    }
    assert.ok(n > 350, String(n)); const d = await u.state(), whole = list.filter((p) => p.item !== undefined || p.block), smart = by('smart');
    for (const v of [...F.SMART.keys()].reverse()) { put(smart, d, v); for (const m of await u.paced(P.messagesFor(list, smart, d))) P.apply(m, d, M); assert.deepEqual(differ(d, await u.state(), whole), [], `smart mode ${v}`); assert.equal(d[F.R + 8], v); }
  } finally { u.close(); }
});
