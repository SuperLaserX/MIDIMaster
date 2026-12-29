// The Rave-O-Lution 309 editor's own calls, sent whole to the unit's OS 2.0E in the emulator (tools/quasimidi) and to
// the demo unit: both must do the same. Without the image (it is not in the project) the OS half is skipped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { groove, _test as T } from '../js/devices/defs/quasimidi-raveolution.js';
import * as P from '../js/devices/defs/quasimidi-309-params.js';
import * as G from '../js/devices/defs/quasimidi-groove.js';
import { FORMAT_309 } from '../js/devices/defs/quasimidi-common.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { bench, board, hx, playMotif } from './helpers/quasimidi-bench.js';

const real = await board('309'), { S } = T, skip = real ? false : 'no image of the OS here';
const units = [['demo unit', () => def.simulate(), false], ['its own OS', () => real, skip]];
const obj = (k) => def.objects.find((o) => o.key === k);

for (const [what, make, no] of units) test(`${what}: reads, changes, stores and puts back`, { skip: no }, async () => {
  const x = bench(def, make()), { g } = x, api = x.api;
  g.objectData.system = await obj('system').fetch(api('system'));
  assert.equal(g.objectData.system.length, P.SYSTEM);
  // every kind of change that goes out as it is made, read back
  for (const [k, keys] of [['system', ['tune', 'metro', 'txClk']], ['song', ['tempo', 'groove', 'pad3', 'mot14', 'trk11', 'f2', 'e1cutoff', 'e2wave']], ['sound', ['wave', 'cutoff', 'gate', 'lWave', 'pan']]]) {
    const o = obj(k), d = await o.fetch(api(k));
    for (const key of keys) {
      const p = o.params.find((q) => q.key === key), list = { ...p, ...(p.dynamic?.(d, g.ctx) ?? {}) }.options?.map(([v]) => v), now = readParam(d, p), v = list ? list.find((y) => y !== now) : now === 63 ? 64 : 63;
      writeParam(d, p, v); x.send(p.send(v, g.ctx, d));
    }
    assert.deepEqual(await o.fetch(api(k)), d, k);
  }
  // places of user memory: written, checked, put back
  for (const [k, i] of [['pattern', 3], ['set', 3], ['set', 12]]) {
    const o = obj(k), old = await o.slots.fetch(api(k), 0, i), d = o.init(), msgs = o.slots.store(0, i, g.ctx, d);
    if (i === 12) d[0] = 200;
    await def.beforeWrite(api(k), msgs); x.send(o.slots.store(0, i, g.ctx, d));
    assert.ok(await o.slots.stored(api(k), 0, i, d), k);
    assert.deepEqual(await o.slots.fetch(api(k), 0, i), d, k);
    await T.guard.putBack.run(api(k));
    assert.deepEqual(await o.slots.fetch(api(k), 0, i), old, `${k} put back`);
  }
  const wide = P.initSet(); wide[2] = 127; x.send(obj('set').slots.store(0, 5, g.ctx, wide)); assert.ok(await obj('set').slots.stored(api('set'), 0, 5, wide), 'OUT4 without the In/Out module');
  // a sound of each kind stored in a user place, what it plays, loaded by program change
  for (let t = 0; t < 5; t++) {
    const o = obj('sound'), d = P.initSound(t); d[0x0b] = 40 + t; d[1] = 60; d[2] = 3;
    x.send(o.slots.store(t, 60, g.ctx, d)); assert.ok(await o.slots.stored(api('sound'), t, 60, d));
    assert.equal(await o.slots.fetchName(api('sound'), t, 60), P.waveName(d));
    const got = await o.slots.fetch(api('sound'), t, 60);
    assert.deepEqual([got[1], got[2], got[0x0b], got[P.KIND]], [60, 3, 40 + t, t]);
  }
  assert.equal((await obj('sound').slots.fetch(api('sound'), 4, 100))[1], 100, 'bass sounds up to 127');
  // the parts page: a sound picked, its row read back by the same change
  const m = obj('multi'); let d = await m.fetch(api('multi'));
  const pick = m.params.find((p) => p.key === 's2'), answers = x.send(pick.send(7, g.ctx, d));
  d = m.receive(answers.at(-1), d, g.ctx); assert.equal(readParam(d, pick), 7);
  assert.deepEqual(await m.fetch(api('multi')), d);
  // a song: name, settings, Ext parts, steps
  const song = P.initSong(); P.songName.set(song, 'Hello'); song[P.X + 0x0b] = 77; song[P.X + 32 + 0x0b] = 78;
  x.send(obj('song').slots.store(0, 4, g.ctx, song)); assert.ok(await obj('song').slots.stored(api('song'), 0, 4, song)); assert.deepEqual(await obj('song').slots.fetch(api('song'), 0, 4), song);
  assert.deepEqual(await obj('song').fetch(api('song')), song, 'and it plays now');
  const steps = [{ pattern: 7, bars: 8, transpose: -5, m0: 1 }, { pattern: 99, bars: 64, transpose: 12, m4: 1 }];
  await groove.songs.write(api('song'), 4, { steps });
  const back = await groove.songs.read(api('song'), 4);
  assert.deepEqual(back.steps.map((s) => [s.pattern, s.bars, s.transpose, s.m0, s.m4]), [[7, 8, -5, 1, 0], [99, 64, 12, 0, 1]]); assert.equal(back.name, 'Hello');
  await groove.songs.write(api('song'), 5, { steps: Array.from({ length: 99 }, (_, i) => ({ pattern: i, bars: 1 + (i % 64) })) }); assert.equal((await groove.songs.read(api('song'), 5)).steps.length, 99);
  assert.equal((await groove.songs.read(api('song'), 4)).steps.length, 2);
  // motifs: a new one goes to its place, a changed one to the first free place
  const p = G.toModel(null, groove.parts, {}, FORMAT_309), add = (part, tick, note, gate) => p.events.push({ part, tick, note, vel: 100, gate });
  add('P0', 0, 36, 6); add('P2', 12, 46, 6); add('P4', 24, 60, 12); add('P4', 24, 67, 30); p.events.push({ part: 'P4', tick: 30, ctl: 16, value: 99 }); p.length = 192; p.events.find((e) => e.part === 'P4' && e.ctl === G.LEN).value = 2;
  assert.deepEqual(await groove.patterns.write(api('song'), 0, 50, p), []);
  const q = await groove.patterns.read(api('song'), 0, 50), plain = (e) => `${e.part} ${e.tick} ${e.note ?? e.ctl} ${e.gate ?? e.value}`;
  assert.deepEqual(q.events.map(plain).sort(), p.events.map(plain).sort()); assert.equal(q.length, 192);
  assert.match((await groove.patterns.write(api('song'), 0, 50, q))[0], /It is now USR \d\d/);
  // what is not for it is ignored
  const before = await obj('song').fetch(api('song'));
  const good = S.put(g.ctx, [1, 0, 0], [99]);
  for (const [at, v] of [[1, 0x3e], [2, 3], [3, 0x27], [3, 0x20], [4, 0x45]]) { const bad = [...good]; bad[at] = v; assert.deepEqual(x.out(bad), [], hx(bad)); }
  assert.deepEqual(await obj('song').fetch(api('song')), before);
});

test('its own OS and the demo unit answer every read of the editor with the same block', { skip }, () => {
  const a = bench(def, def.simulate()), b = bench(def, real), seen = new Set();
  for (const s of def.fullDump) {
    const bytes = s.bytes(a.g.ctx); if (Array.isArray(bytes[0])) continue;
    const kind = `${bytes[5]}.${bytes[5] >= 0x15 && bytes[5] <= 0x24 ? bytes[6] : 0}`; if (seen.has(kind)) continue; seen.add(kind);
    const [x] = a.out(bytes), [y] = b.out(bytes);
    assert.equal(hx(x.slice(0, 8)), hx(y.slice(0, 8))); assert.equal(x.length, y.length, hx(bytes)); assert.ok(s.accept(y));
  }
  assert.ok(seen.size > 90);
});

test('its own OS plays a motif of the editor at the times the editor shows', { skip }, async () => {
  const x = bench(def, real), p = G.toModel(null, groove.parts, {}, FORMAT_309);
  for (const [tick, note, gate] of [[0, 36, 5], [24, 40, 6], [31, 43, 1], [90, 48, 6]]) p.events.push({ part: 'P4', tick, note, vel: 100, gate });
  await groove.patterns.write(x.api('song'), 0, 60, p);
  const pat = P.initPattern(); pat[32] = 0; pat[34] = 60; x.send(T.pattern.slots.store(0, 1, x.g.ctx, pat));
  x.send(S.put(x.g.ctx, [0, 0, 2], [1])); x.send(S.put(x.g.ctx, [1, 5, 0], [3])); // external clock; the Bass part plays MIDI OUT too
  x.send(S.put(x.g.ctx, [1, 0, 0x18], [1])); // pad 2 plays pattern 1
  const got = playMotif(real.b, { channel: 4, choose: () => { real.b.press(0x36); } });
  assert.deepEqual(got.filter((e) => e.t < 96).map((e) => [e.t, e.note, e.on]), [[0, 36, 1], [5, 36, 0], [24, 40, 1], [30, 40, 0], [31, 43, 1], [32, 43, 0], [90, 48, 1]]);
});

test('the identity answer names the version', { skip }, () => {
  for (const u of [real, def.simulate()]) { const [r] = bench(def, u).out([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]); assert.ok(def.identity(r)); assert.match(def.describeIdentity(r), /OS 2\.00/); }
});
