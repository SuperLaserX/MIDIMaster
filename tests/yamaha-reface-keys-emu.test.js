// Yamaha reface CP and reface YC: the editors and their simulators against the units' own program (OS 1.30), run from
// its reset by tools/yamaha/reface_cp_emu.mjs. Skipped without the images in re/. About a minute for each unit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import cp from '../js/devices/defs/yamaha-reface-cp.js';
import yc from '../js/devices/defs/yamaha-reface-yc.js';
import * as R from '../js/devices/defs/yamaha-reface-common.js';
import { TONE as CP } from '../js/devices/defs/yamaha-reface-cp-tone.js';
import { TONE as YC } from '../js/devices/defs/yamaha-reface-yc-tone.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const ROOT = new URL('../', import.meta.url), TOOL = new URL('tools/yamaha/reface_cp_emu.mjs', ROOT);
const ctx = { deviceId: 0, channel: 0, data: {} }, hex = (m) => Buffer.from(m).toString('hex');
let seed = Number(process.env.REFACE_SEED) || 7; // other random values: REFACE_SEED=8, 9...
const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 8) % n; };

for (const [model, def, T] of [['CP', cp, CP], ['YC', yc, YC]]) {
  const image = new URL(`re/yamaha/reface/${model.toLowerCase()}.bin`, ROOT), skip = existsSync(image) && existsSync(TOOL) ? false : `needs re/yamaha/reface/${model.toLowerCase()}.bin`;
  let unit = null;
  const start = async () => (unit ??= new (await import(TOOL)).Unit(readFileSync(image), model));
  const reads = [R.bulkRequest(T.model, R.SYSTEM_AT), R.soundRequest(T.model, R.EDIT)];

  test(`reface ${model}: every control of the page arrives in the unit's program`, { skip }, async () => {
    const u = await start();
    let count = 0;
    T.messages(T.init(), ctx).forEach((m) => u.ask(m));
    for (const o of def.objects) {
      const d = o.init();
      if (o.key === 'system') R.systemMessages(T.model, d, ctx).forEach((m) => u.ask(m));
      for (const p of o.params) {
        for (const v of p.options ? p.options.map(([x]) => x) : [p.min, p.max, Math.floor((p.min + p.max) / 2)]) {
          writeParam(d, p, v);
          assert.deepEqual(u.ask(p.send ? p.send(v, { ...ctx, data: { [o.key]: d } }, d) : o.sendParam(p, v, d, ctx)), []);
          assert.equal(readParam(o.fromSyx(u.ask(reads[o.key === 'system' ? 0 : 1])), p), v, `${o.key} ${p.key} = ${v}`);
          count++;
        }
      }
    }
    assert.ok(count > 60);
  });

  test(`reface ${model}: the simulator answers as the unit's program does, right and wrong messages mixed`, { skip }, async () => {
    const u = await start(), sim = def.simulate(), done = [];
    let answers = 0;
    const both = (msg) => {
      const m = Array.from(msg), want = sim.handle(m).map(hex);
      done.push(hex(m)); answers += want.length;
      assert.deepEqual(u.ask(m).map(hex), want, `message ${done.length} ${hex(m)}\nbefore: ${done.slice(-7, -1).join('\n')}`);
    };
    T.messages(sim.tone, ctx).forEach(both); R.systemMessages(T.model, sim.system, ctx).forEach(both);
    for (const n of [0, 1, 15, 127]) both([0xf0, 0x7e, n, 6, 1, 0xf7]);
    const places = def.objects.flatMap((o) => o.params.filter((p) => !p.get).map((p) => [o.key === 'system' ? 0 : 0x30, 0, p.offset]));
    const controls = [...T.params.map((p) => p.cc).filter(Boolean), 1, 121, 64, 11, 74];
    for (let i = 0; i < 1000; i++) {
      const k = rnd(20), place = places[rnd(places.length)];
      if (k < 8) both(R.change(T.model, place, [rnd(3) ? rnd(8) : rnd(128)], ctx));
      else if (k < 12) both([0xb0 | rnd(16), controls[rnd(controls.length)], rnd(128)]);
      else if (k === 12) both([0xc0 | rnd(16), rnd(40)]);
      else if (k === 13) { const m = R.change(T.model, place, [rnd(128)], ctx); m[[1, 2, 3, 4, 5][rnd(5)]] ^= 1 << rnd(4); both(m); } // a wrong head
      else if (k === 14) { const m = R.bulk(T.model, [0, 0, 0], Array.from(sim.system, (v, n) => (n < 2 ? v : rnd(3))), ctx); if (rnd(2)) m[m.length - 2] ^= 1; both(m); } // a right or a wrong sum
      else if (k === 15) T.messages(Uint8Array.from({ length: T.size }, () => rnd(rnd(2) ? 128 : 6)), ctx).forEach(both);
      else both(reads[rnd(2)]);
    }
    reads.forEach(both);
    assert.ok(answers > 300);
  });
}
