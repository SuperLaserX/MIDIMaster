// A new EFX type brings its first values only when it is chosen on the page. Loaded, sent whole, translated or gone back
// to (the Generator's and the morpher's change messages), a sound keeps the values it holds. JV-1010, JV-1080, JV-2080.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { efxFirst } from '../js/devices/defs/roland-jv-efx.js';
import { changeMessages } from '../js/devices/generic/generator.js';
import { parseDt1, addrToInt } from '../js/core/midi/roland.js';
import { writeParam } from '../js/core/model/memmap.js';

const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };

for (const id of ['jv1010', 'jv1080', 'jv2080']) {
  const def = (await import(`../js/devices/defs/roland-${id}.js`)).default;
  for (const key of ['patch', 'performance']) {
    const o = def.objects.find((x) => x.key === key);
    const type = o.params.find((p) => p.label === 'EFX type');
    const at = type.offset;
    const own = (n) => { // a sound of type n whose values are not the first ones
      const d = o.init();
      d[at] = n;
      d.set(efxFirst(n).map((v) => (v > 1 ? v - 1 : v)), at + 1);
      return d;
    };
    const efx = (d) => Array.from(d.slice(at, at + 13));
    /** What the unit holds after these messages, starting with d. */
    const unit = (d, msgs) => {
      const mem = Uint8Array.from(d);
      const temp = addrToInt(type.send(0, ctx, d, d).slice(5, 9)); // where the type is in the temporary area
      for (const m of msgs) { const p = parseDt1(Uint8Array.from(m), [0x6a]); assert.ok(p.ok); mem.set(p.data, addrToInt(p.addr) - temp + at); }
      return mem;
    };

    test(`${id} ${key}: a type chosen on the page goes out with its first values`, () => {
      const d = own(3);
      writeParam(d, type, 18);
      const msg = type.send(18, ctx, d);
      type.after(d, 18, ctx);
      assert.deepEqual(Array.from(parseDt1(Uint8Array.from(msg), [0x6a]).data), [18, ...efxFirst(18)]);
      assert.deepEqual(efx(d), [18, ...efxFirst(18)]);
    });

    test(`${id} ${key}: sent whole, from a file and translated, the sound keeps its values`, () => {
      const d = own(18);
      assert.notDeepEqual(efx(d), [18, ...efxFirst(18)]);
      const msgs = o.sendAll.build(d, ctx).map((m) => Uint8Array.from(m));
      assert.deepEqual(efx(o.fromSyx(msgs)), efx(d));
      assert.deepEqual(efx(o.fromCommon(o.toCommon(d), o.init()).data), efx(d));
      let got = o.init();
      for (const m of msgs) got = o.receive?.(m, got, ctx) ?? got;
      assert.deepEqual(efx(got), efx(d), 'received');
    });

    test(`${id} ${key}: back to an earlier sound: the old type with its old values, on the unit too`, () => {
      const before = own(18);
      const after = Uint8Array.from(before);
      writeParam(after, type, 3);
      type.after(after, 3, ctx);
      // values both sounds share are not sent on their own: the type's message must carry them
      after[at + 2] = before[at + 2];
      const list = changeMessages(o, after, before, ctx, { partial: true }).flatMap((x) => x.out);
      assert.deepEqual(efx(unit(after, list)), efx(before));
    });
  }
}
