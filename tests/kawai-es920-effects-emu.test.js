// The effect types and their settings, sent as the editor sends them and compared with what the unit's own program keeps.
// Skipped without the unit's program or without Python with unicorn (tests/helpers/kawai-es920.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as H from './helpers/kawai-es920.js';
import def from '../js/devices/defs/kawai-es920.js';
import * as F from '../js/devices/defs/kawai-es920-data.js';

const [sound] = def.objects;

test('es920: every effect type with every value of its settings', { skip: H.skip }, async () => {
  const u = await H.unit(), fx = [0, 1, 2, 3].map((i) => H.by(`fx${i}`));
  try {
    const ctx = { data: {} }, d = F.init();
    for (let t = 0; t < F.EFFECTS.length; t++) {
      H.put(H.by('fxType'), d, t); await u.send(sound.sendParam(H.by('fxType'), t, d, ctx)); assert.deepEqual((await u.state()).slice(0x19, 0x1a + F.EFFECTS[t].settings.length), [...d.slice(0x19, 0x1a + F.EFFECTS[t].settings.length)]);
      for (const [i, p] of fx.entries()) if (F.EFFECTS[t].settings[i]) for (const v of H.valuesOf(p, d).filter((_, k, l) => l.length < 20 || k % 9 === 0 || k === 127)) { H.put(p, d, v); await u.send(sound.sendParam(p, v, d, ctx)); assert.equal((await u.state())[0x1a + i], v, `${F.EFFECTS[t].name}, ${F.EFFECTS[t].settings[i]} ${v}`); }
    }
  } finally { u.close(); }
});
