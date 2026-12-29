// Every value of every setting that a message sets, sent as the editor sends it and compared with what the unit's own program keeps.
// Skipped without the unit's program or without Python with unicorn (tests/helpers/kawai-es920.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as H from './helpers/kawai-es920.js';
import def from '../js/devices/defs/kawai-es920.js';
import * as P from '../js/devices/defs/kawai-es920-params.js';
import * as F from '../js/devices/defs/kawai-es920-data.js';

const [sound] = def.objects, modeOf = (key) => (/^layer/.test(key) ? 1 : /^(lower|split)/.test(key) ? 2 : /^four/.test(key) ? 3 : 0), acks = (msgs, out) => assert.deepEqual(out, msgs.map((m) => (m[3] === 0x7e ? [0xf0, 0x40, 0x7f, 0x7e, 4, 0x21, 2, 0, 0, 0xf7] : [0xf0, 0x40, 0x7f, 7, 4, 0x21, ...m.slice(6, 9), 0xf7])));
/** Settings that the unit keeps only in their own mode, or that no message sets. */
const sent = (d) => P.PARAMS.filter((p) => p.msg && (modeOf(p.key) === 0 || modeOf(p.key) === d[1]) && !(p.key === 'curve' && !d[0xc0]));

test('es920: the unit takes every value of every setting, and changes nothing else, part 2', { skip: H.skip }, async () => {
  const u = await H.unit();
  try {
    let count = 0; const ctx = { data: {} }; await u.send([P.OPEN]); await u.ask('keep');
    for (const p of P.PARAMS) {
      if (!p.msg || /^fx\d/.test(p.key) || /^(main|layer|lower|four)/.test(p.key) || !['sound', 'effects', 'tone', 'midi'].includes(p.section)) continue; await u.ask('back'); def._test.stateOf(ctx).open = false; const { d } = H.numbered(5, F.init(), P.initSystem()); d[1] = modeOf(p.key); d[9] = d[13] = d[15] = 64; const first = P.message(H.by('mode'), d); if (p.key === 'curve') d[0xc0] = 1; await u.send([P.OPEN, first, ...P.all(d)], 60, 999);
      const values = H.valuesOf(p, d); for (const v of [...values, values[0]]) { // the first one again: it may be what the unit started with
        if (p.key === 'stretch' && v === 2) continue; H.put(p, d, v); const msgs = sound.sendParam(p, v, d, ctx), out = await u.send(msgs); count++;
        acks(msgs, out); assert.deepEqual(H.differ(d, await u.state(), sent(d)), [], `${p.key} ${v}`);
      }
    }
    assert.ok(count > 150, String(count));
  } finally { u.close(); }
});
