// Whole registrations written and read back, and the session, with the unit's own program. Skipped as kawai-es920-write-a-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as H from './helpers/kawai-es920.js';
import def from '../js/devices/defs/kawai-es920.js';
import * as P from '../js/devices/defs/kawai-es920-params.js';
import * as F from '../js/devices/defs/kawai-es920-data.js';

const [sound, system] = def.objects;
test('es920: settings written together are kept, and read back whole', { skip: H.skip }, async () => {
  const u = await H.unit();
  try {
    for (const n of [0, 3, 5, 10]) { // one for each mode; 0 to 11 passed on 2026-12-29 (9 minutes)
      await u.ask('fresh'); const { d, s } = H.numbered(n, F.init(), P.initSystem()), { ctx, api, talk } = H.editor(u, def);
      await talk(sound.sendAll.build(d, ctx)); await talk(system.sendAll.build(s, ctx)); assert.deepEqual(H.differ(d, await u.state()), [], `written ${n}`);
      for (let again = 0; again < (n ? 1 : 2); again++) {
        const got = await sound.fetch(api); assert.deepEqual(H.differ(got, d, P.PARAMS.filter((p) => !p.quiet && p.msg && p.key !== 'stretch' && !(p.key === 'transpose' && !d[0x55]))), [], `read ${n}`); // off: its value is reported as 0 assert.equal(got[0xc0] > 0, d[0xc0] > 0);
        assert.deepEqual(await system.fetch(api), s, `system ${n}`);
      }
      api.data = d; assert.deepEqual(H.differ(await sound.fetch(api), d), [], 'settings that are not reported keep the value of the editor');
    }
  } finally { u.close(); }
});
test('es920: the session', { skip: H.skip }, async () => {
  const u = await H.unit(), half = H.by('halfPedal'), d = F.init(); d[half.offset] = 9; const m = P.message(half, d), now = async () => (await u.state())[half.offset], was = await now();
  try {
    await u.ask('keep'); assert.deepEqual(await u.send([m], 200, 1), [], 'no connection'); assert.equal(await now(), was);
    assert.equal((await u.send([P.OPEN, m])).length, 2); assert.equal(await now(), 9);
    for (const [at, v] of [[1, 0x41], [2, 5], [3, 0x11], [4, 9], [5, 3]]) { await u.ask('back'); await u.send([P.OPEN]); const w = [...m]; w[at] = v; assert.deepEqual(await u.send([w], 200, 1), [], `byte ${at}`); assert.equal(await now(), was, `byte ${at}`); }
    await u.ask('back'); await u.send([P.OPEN]); await u.ask('run', { ms: 8000 }); await u.send([m]); assert.equal(await now(), 9, 'after 8 s');
    assert.match(await u.push(H.BUTTON.sounds), /Disconnected/); d[half.offset] = 3; assert.deepEqual(await u.send([P.message(half, d)], 200, 1), []); assert.equal(await now(), 9, 'a button ends it');
    const ctx = { data: {} }; assert.equal(def.answer(Uint8Array.from([0xf0, 0x40, 0x7f, 0x7e, 4, 0x21, 1, 0, 0xf7]), ctx), null); await u.send(sound.sendParam(half, 3, d, ctx)); assert.equal(await now(), 3, 'the editor opens it again');
  } finally { u.close(); }
});
