// Roland SPD-S (js/devices/defs/roland-spds*.js): settings, messages, reading, storing one patch, the translator. roland-spds-emu.test.js checks the
// same against the unit's own program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test } from '../js/devices/defs/roland-spds.js';
import * as M from '../js/devices/defs/roland-spds-model.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const { upTo, D } = M, [patch, setup] = def.objects;
function open() {
  const sim = def.simulate(), sent = [], g = { ctx: { deviceId: 0x10, loaded: new Set() }, emit() {}, setBusy() {}, data: {}, setObjectData: (k, d) => { g.data[k] = d; } };
  g.loadedKeys = g.ctx.loaded;
  g.lose = null;
  g.client = { request: async (m, o) => { const got = []; sent.push(m); for (const r of sim.handle(m)) if (r !== undefined && got.length !== g.lose && o.collect(null, r)) got.push(r); else if (got.length === g.lose) break; return { messages: got }; } };
  const api = { g, ctx: g.ctx, toast() {}, refresh() {}, data: null };
  return { sim, g, api, sent, put: (list) => list.forEach((m) => sim.handle(m)) };
}

test('SPD-S settings: every value kept, nothing else moved, first values are values', () => {
  for (const [params, base] of [[M.PATCH_PARAMS, M.firstPatch()], [M.SETUP_PARAMS, M.firstSetup()]]) {
    assert.equal(new Set(params.map((p) => p.key)).size, params.length);
    for (const p of params) {
      if (p.key === `c${M.TYPE_AT}`) continue;
      const { min, max } = paramRange(p), values = p.options ? p.options.map(([v]) => v) : [min, min + 1, Math.round((min + max) / 2) + 0, max];
      for (const v of values.length > 40 ? [values[0], values[7], values.at(-1)] : values) {
        const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`);
        d.forEach((x, i) => { if (x !== base[i]) assert.ok(i >= p.offset && i < p.offset + p.size, `${p.key} moves ${i}`); });
      }
      assert.ok(p.label && p.group && p.section, p.key);
      if (p.dynamic?.(base, {}).hidden || /^e/.test(p.key)) continue;
      const v = readParam(base, p); assert.ok(p.options ? p.options.some(([x]) => x === v) : v >= min && v <= max, `${p.key} first ${v}`);
    }
  }
});

test('SPD-S effect types: each shows its own settings with its first values', () => {
  const d = M.firstPatch(), type = M.PATCH_PARAMS.find((p) => p.key === `c${M.TYPE_AT}`);
  assert.equal(type.options.length, 30);
  for (let t = 0; t < 30; t++) {
    writeParam(d, type, t);
    const mine = M.PATCH_PARAMS.filter((p) => /^e/.test(p.key) && !p.dynamic(d).hidden);
    assert.equal(mine.length, D.EFFECTS[t].length);
    mine.forEach((p, i) => { const v = readParam(d, p); assert.equal(v, D.EFFECTS[t][i][5]); assert.doesNotMatch(p.options ? p.options.find(([x]) => x === v)[1] : formatParam(p, v), /undefined|NaN/); });
  }
  writeParam(d, type, 3); assert.equal(formatParam(M.PATCH_PARAMS.find((p) => p.key === 'e3.0'), 1200), '120.0');
});

test('SPD-S trigger inputs: a rim only with one trigger of a type that has it', () => {
  const d = M.firstSetup(), hidden = (k) => !!M.SETUP_PARAMS.find((p) => p.key === k).dynamic(d).hidden;
  assert.deepEqual([hidden('i9.8'), hidden('i10.0')], [true, false]);
  d[7] = 1; assert.deepEqual([hidden('i9.8'), hidden('i10.0')], [true, true]);
  d[M.inputAt(9)] = 2; assert.equal(hidden('i9.8'), false);
  M.triggerDefaults(d); assert.deepEqual([...d.subarray(M.inputAt(9), M.inputAt(9) + 10)], [2, ...D.TRIGGER_SET[2]]); assert.equal(d[M.inputAt(11) + 10], 3);
});

test('SPD-S reading: the setup, all patches once, and a dump with a part lost', async () => {
  const x = open();
  assert.deepEqual(await setup.fetch(x.api), x.sim.state.memory.setup);
  assert.equal(patch.slots.writable(0, x.g.ctx), false);
  assert.equal(patch.name(await patch.slots.fetch(x.api, 0, 6)), 'Demo  7'); assert.equal(patch.name(await patch.slots.fetch(x.api, 0, 127)), 'Demo128');
  assert.equal(x.sent.length, 2); assert.equal(patch.slots.names(0, x.g.ctx).length, 128); assert.equal(patch.slots.writable(0, x.g.ctx), true);
  const y = open(); y.g.lose = 100; await assert.rejects(patch.fetch(y.api), /100 of 380/);
});

test('SPD-S storing: one patch moves nothing else; several go as one transfer', async () => {
  const x = open(), before = () => x.sim.state.memory.patches.slice();
  assert.throws(() => patch.slots.store(0, 3, x.g.ctx, M.firstPatch()), /Read the patches/);
  await patch.slots.fetch(x.api, 0, 0);
  for (const n of [0, 1, 64, 127]) {
    const was = before(), d = M.putName(M.firstPatch(), `Mine ${n}`), out = patch.slots.store(0, n, x.g.ctx, d);
    assert.ok(out.length <= 6); x.put(out);
    was.set(d, n * M.PATCH); assert.deepEqual(before(), was); assert.match(def.sendQuestion(out), new RegExp(`patch ${n + 1}\\.`));
  }
  assert.match(patch.slots.storeQuestion(0, 64, x.g.ctx), /patch 65 "Mine 64"/);
  const was = before(), list = [9, 10, 40], out = list.flatMap((n) => { const d = M.putName(M.firstPatch(), `Set ${n}`); was.set(d, n * M.PATCH); return patch.slots.store(0, n, x.g.ctx, d); }), one = def.tidySend(out);
  assert.ok(one.length < out.length); assert.equal(one.filter((m) => M.parse(m).block === 0).length, 1); x.put(one); assert.deepEqual(before(), was); assert.equal(x.sim.state.errors, 0);
  assert.equal(def.gapAfter(one[0]), M.GAP); assert.equal(def.gapAfter(one.at(-1)), M.SETTLE); assert.equal(def.gapAfter(M.request('setup', 16)), 0);
});

test('SPD-S setup: asks first, follows its channel', async () => {
  const x = open(), d = setup.init(), ask = setup.sendAll.question;
  assert.match(ask(d, x.g.ctx), /not been read/); d[12] = 4; d[8] = 3; assert.match(ask(d, x.g.ctx), /Device ID stays/);
  x.put(setup.sendAll.build(d, x.g.ctx)); d[12] = 16; assert.deepEqual(x.sim.state.memory.setup, d); assert.deepEqual(_test.stateOf(x.g).setup, d);
  assert.deepEqual(patch.slots.recall(0, 12, x.g.ctx), [0xc2, 12]); x.sim.handle([0xc2, 12]); assert.equal(x.sim.state.patch, 12);
  d[8] = 0; setup.sendAll.build(d, x.g.ctx); assert.deepEqual(patch.slots.recall(0, 12, x.g.ctx), []);
});

test('SPD-S files: one patch as a file stores nothing by itself; a complete dump is listed by patch', async () => {
  const x = open(), d = M.putName(M.firstPatch(), 'Alone'), file = patch.toSyx(d, x.g.ctx), was = x.sim.state.memory.patches.slice();
  assert.deepEqual(patch.fromSyx(file), d); x.put(file); assert.deepEqual(x.sim.state.memory.patches, was); assert.match(def.sendQuestion(file), /stores nothing of it/);
  const all = def.fullDump.flatMap((s) => x.sim.handle(s.bytes(x.g.ctx)).filter(s.accept)); assert.equal(all.length, def.fullDump.reduce((n, s) => n + s.expect, 0));
  const items = def.libraryItems(all); assert.equal(items.filter((i) => i.object === 'patch').length, 128); assert.equal(items.reduce((n, i) => n + i.msgs.length, 0), all.length);
  assert.match(def.sendQuestion(all), /the setup and all 128 patches/); assert.ok(all.every(def.recognise)); assert.match(def.describe(all[5]), /patches, part 4 of 380/); assert.equal(def.tidySend(all), all);
});

test('SPD-S translator: every byte to another SPD-S, notes and levels from elsewhere', () => {
  const d = def.simulate().state.memory.patches.slice(M.PATCH, 2 * M.PATCH), c = patch.toCommon(d);
  assert.deepEqual(patch.fromCommon(c).data, d); assert.equal(c.notes.length, 9); assert.deepEqual(Object.keys(c.effects), []);
  delete c.extra; const back = patch.fromCommon(c); assert.equal(patch.name(back.data), patch.name(d)); assert.ok(back.report.dropped.length);
  const r = patch.fromCommon({ kind: 'rhythm', name: 'Other', notes: [{ note: 36, level: 0.5, pan: -1 }, { note: 75 }, ...upTo(20).map((i) => ({ note: 80 + i }))] });
  assert.equal(r.data[M.padAt(7) + 14], 36); assert.equal(r.data[M.padAt(7) + 2], 64); assert.equal(r.data[M.padAt(7) + 3], 0xf1); assert.equal(r.data[M.padAt(0) + 14], 75); assert.match(r.report.dropped.join(), /more drum note/);
});
