// The display of the own programs of the CA97 and CA67 against what the editor shows (kawai-ca97.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ca97 from '../js/devices/defs/kawai-ca97.js';
import ca67 from '../js/devices/defs/kawai-ca67.js';
import * as F from '../js/devices/defs/kawai-ca97-data.js';
import { MODELS, any, differ, display, openFile, put, same, shown, skip, unit, upTo } from './helpers/kawai-ca97.js';
const DEFS = { ca97, ca67 }, both = (what, f) => { for (const [name, key] of MODELS) test(`${key}: ${what}`, { skip }, async () => { const u = await unit(name), M = F.MODELS[key], list = DEFS[key]._test.PARAMS; try { await f({ u, M, list, def: DEFS[key], by: (k) => list.find((p) => p.key === k) }); } finally { u.close(); } }); };

both('the display shows what the editor shows', async ({ u, M, list, by }) => {
  for (const seed of upTo(14)) {
    await u.ask('fresh'); const d = any(list, M, 200 + seed); put(by('mode'), d, seed > 9 ? seed % 4 : 0); put(by('tone'), d, seed < 7 ? seed : 6); put(by('voicing'), d, seed % 7); put(by('temperament'), d, seed % 8); put(by('keyVolume'), d, seed % 6); put(by('touch'), d, seed % 7); await openFile(u, d, M); assert.deepEqual(differ(d, await u.state(), list), []);
    const got = Object.entries(await display(u, d, M)); assert.deepEqual(got.filter(([k, v]) => !same(v, shown(by(k), d))).map(([k, v]) => `${k}: ${v} / ${shown(by(k), d)}`), []); assert.ok(got.length >= (d[F.S] ? 11 : 34), String(got.length));
  }
  await u.ask('fresh'); let t = await u.hold(16); for (const [i, e] of F.EFFECTS.entries()) { if (i) t = await u.push(22); const v = await u.state(), row = t[0].replace(/^Type/, ''); { assert.ok(same(row, e.name), `${row} ${e.name}`); assert.deepEqual([...v.slice(F.R + 1, F.R + 4)], [i, ...e.start]); e.settings.forEach((s, k) => assert.equal(t[k + 1].replace(/[\d~]+\s*$/, '').replace(/\W/g, '').toLowerCase(), s.replace(/\W/g, '').toLowerCase())); } }
  await u.ask('fresh'); await u.hold(18); for (const n of upTo(5)) { const t = await u.push(22), v = await u.state(); if (v[F.R + 5] > 5) break; assert.ok(same(t[0].replace(/^Type/, ''), F.REVERBS[v[F.R + 5]])); assert.deepEqual([...v.slice(F.R + 6, F.R + 8)], F.REVERB_START[v[F.R + 5]], String(n)); }
});
