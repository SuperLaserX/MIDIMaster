// The Sirius editor's own calls, sent whole to the unit's OS 2.05a in the emulator (tools/quasimidi) and to the demo
// unit: both must do the same. Without the image (it is not in the project) the OS half is skipped.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { groove, _test as T } from '../js/devices/defs/quasimidi-sirius.js';
import * as P from '../js/devices/defs/quasimidi-sirius-params.js';
import * as G from '../js/devices/defs/quasimidi-groove.js';
import * as V from '../js/devices/defs/quasimidi-vocoder.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { bench, board, hx, playMotif } from './helpers/quasimidi-bench.js';

const real = await board('sirius'), { S } = T, skip = real ? false : 'no image of the OS here';
const units = [['demo unit', () => def.simulate(), false], ['its own OS', () => real, skip]];
const obj = (k) => def.objects.find((o) => o.key === k);

for (const [what, make, no] of units) test(`${what}: reads, changes, stores and puts back`, { skip: no }, async () => {
  const x = bench(def, make()), { g } = x, api = x.api;
  g.objectData.system = await obj('system').fetch(api('system'));
  assert.equal(g.objectData.system.length, P.SYSTEM);
  // every kind of change that goes out as it is made, read back
  for (const [k, keys] of [['system', ['tune', 'metro', 'beatOff']], ['song', ['tempo', 'groove', 'pad3', 'mot14', 'f2', 'vl5', 'arpGate', 'arpMode']], ['sound', ['wave', 'cutoff', 'mono', 'mw1', 'mwd1', 'arpOct', 'lWave', 'pan']]]) {
    const o = obj(k), d = await o.fetch(api(k));
    for (const key of keys) {
      const p = o.params.find((q) => q.key === key), list = { ...p, ...(p.dynamic?.(d, g.ctx) ?? {}) }.options?.map(([v]) => v), now = readParam(d, p), v = list ? list.find((y) => y !== now) : now === 33 ? 34 : 33;
      writeParam(d, p, v); x.send(p.send(v, g.ctx, d));
    }
    const back = await o.fetch(api(k));
    assert.deepEqual(k === 'song' ? back.slice(8) : back, k === 'song' ? d.slice(8) : d, k);
  }
  // places of user memory: written, checked, put back
  for (const k of ['pattern', 'set', 'vocoder', 'motion']) {
    const o = obj(k), i = 3, old = await o.slots.fetch(api(k), 0, i), d = o.init(), msgs = o.slots.store(0, i, g.ctx, d);
    await def.beforeWrite(api(k), msgs); x.send(msgs);
    assert.ok(await o.slots.stored(api(k), 0, i, d), k);
    assert.deepEqual(await o.slots.fetch(api(k), 0, i), d, k);
    await T.guard.putBack.run(api(k));
    assert.deepEqual(await o.slots.fetch(api(k), 0, i), old, `${k} put back`);
  }
  // a sound of each kind stored in a user place; its name; loaded by program change
  for (let t = 0; t < 5; t++) {
    const o = obj('sound'), d = P.initSound(t); P.soundName.set(d, `Test ${t}`); d[0x16] = 40 + t; d[9] = 0; d[10] = 90;
    x.send(o.slots.store(t, 90, g.ctx, d)); assert.ok(await o.slots.stored(api('sound'), t, 90, d));
    assert.equal(await o.slots.fetchName(api('sound'), t, 90), `Test ${t}`);
    const got = await o.slots.fetch(api('sound'), t, 90);
    assert.equal(P.soundName.get(got), `Test ${t}`); assert.equal(got[0x16], 40 + t);
    const other = await o.slots.fetch(api('sound'), 8 + t, 12); assert.equal(P.soundName.get(other), P.romName(t, 1, 12).trimEnd(), 'the name of a ROM sound');
  }
  // the parts page: a sound picked, its row read back by the same change; a mute
  const m = obj('multi'); let d = await m.fetch(api('multi'));
  const pick = m.params.find((p) => p.key === 's5'), answers = x.send(pick.send(2 << 7 | 7, g.ctx, d));
  d = m.receive(answers.at(-1), d, g.ctx); assert.equal(readParam(d, pick), 2 << 7 | 7);
  const mute = m.params.find((p) => p.key === 'm2'); x.send(mute.send(1, g.ctx, d)); writeParam(d, mute, 1);
  assert.deepEqual(await m.fetch(api('multi')), d);
  // a song: name, settings, steps
  const song = P.initSong(); P.songName.set(song, 'Hello'); x.send(obj('song').slots.store(0, 4, g.ctx, song)); assert.deepEqual(await obj('song').slots.fetch(api('song'), 0, 4), song);
  const steps = [{ pattern: 7, bars: 8, transpose: -5, m0: 1 }, { pattern: 99, bars: 64, transpose: 12, m6: 1 }];
  await groove.songs.write(api('song'), 4, { steps });
  const back = await groove.songs.read(api('song'), 4);
  assert.deepEqual(back.steps.map((s) => [s.pattern, s.bars, s.transpose, s.m0, s.m6]), [[7, 8, -5, 1, 0], [99, 64, 12, 0, 1]]); assert.equal(back.name, 'Hello');
  // motifs: a new one goes to its place, a changed one to the first free place
  const p = G.toModel(null, groove.parts), add = (part, tick, note, gate) => p.events.push({ part, tick, note, vel: 100, gate });
  add('P0', 0, 36, 6); add('P2', 12, 46, 6); add('P4', 24, 60, 12); add('P4', 24, 67, 30); p.events.push({ part: 'P4', tick: 30, ctl: 16, value: 99 }); p.length = 192; p.events.find((e) => e.part === 'P4' && e.ctl === G.LEN).value = 2;
  assert.deepEqual(await groove.patterns.write(api('song'), 0, 50, p), []);
  const q = await groove.patterns.read(api('song'), 0, 50), plain = (e) => `${e.part} ${e.tick} ${e.note ?? e.ctl} ${e.gate ?? e.value}`;
  assert.deepEqual(q.events.filter((e) => e.ctl !== G.LEN).map(plain).sort(), p.events.filter((e) => e.ctl !== G.LEN).map(plain).sort()); assert.equal(q.length, 192);
  const said = await groove.patterns.write(api('song'), 0, 50, q); assert.match(said[0], /It is now USR \d\d/);
  // what is not for it is ignored
  const before = await obj('song').fetch(api('song'));
  const good = S.put(g.ctx, [1, 0, 0], [99]);
  for (const [at, v] of [[1, 0x3e], [2, 3], [3, 0x26], [3, 0x20], [4, 0x45]]) { const bad = [...good]; bad[at] = v; assert.deepEqual(x.out(bad), [], hx(bad)); }
  assert.deepEqual(await obj('song').fetch(api('song')), before);
});

test('its own OS and the demo unit answer every read of the editor with the same block', { skip }, () => {
  const a = bench(def, def.simulate()), b = bench(def, real), seen = new Set();
  for (const s of def.fullDump) {
    const bytes = s.bytes(a.g.ctx); if (Array.isArray(bytes[0])) continue;
    if (seen.has(bytes[5]) ) continue; seen.add(bytes[5]);
    const [x] = a.out(bytes), [y] = b.out(bytes);
    assert.equal(hx(x.slice(0, 8)), hx(y.slice(0, 8))); assert.equal(x.length, y.length, hx(bytes)); assert.ok(s.accept(y));
  }
  assert.ok(seen.size > 60);
});

test('its own OS plays a motif of the editor at the times the editor shows', { skip }, async () => {
  const fresh = await board('sirius'), x = bench(def, fresh), p = G.toModel(null, groove.parts);
  for (const [tick, note, gate] of [[0, 36, 5], [24, 40, 6], [31, 43, 1], [90, 48, 6]]) p.events.push({ part: 'P4', tick, note, vel: 100, gate });
  await groove.patterns.write(x.api('song'), 0, 60, p);
  const pat = obj('pattern').init(); pat[32] = 0; pat[34] = 60; x.send(obj('pattern').slots.store(0, 9, x.g.ctx, pat));
  x.send(S.put(x.g.ctx, [0, 0, 2], [1])); // external clock
  const c = fresh.b.restart(); // it starts with pattern 9
  c.dump(1, 5, 8, [2]); // the part plays MIDI OUT
  assert.deepEqual(playMotif(c, { channel: 4 }).filter((e) => e.t < 96).map((e) => [e.t, e.note, e.on]), [[0, 36, 1], [5, 36, 0], [24, 40, 1], [30, 40, 0], [31, 43, 1], [32, 43, 0], [90, 48, 1]]);
});
