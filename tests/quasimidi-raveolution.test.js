// Quasimidi Rave-O-Lution 309: its editor against the demo unit. The same calls against its own OS:
// quasimidi-raveolution-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { groove, _test as T } from '../js/devices/defs/quasimidi-raveolution.js';
import * as P from '../js/devices/defs/quasimidi-309-params.js';
import * as G from '../js/devices/defs/quasimidi-groove.js';
import { FORMAT_309, readMotif, systemChannel } from '../js/devices/defs/quasimidi-common.js';
import { toCommon, fromCommon } from '../js/devices/defs/quasimidi-309-translate.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { bench } from './helpers/quasimidi-bench.js';

const { S } = T, values = (p, d) => { const x = { ...p, ...(p.dynamic?.(d) ?? {}) }; return x.options ? x.options.map(([v]) => v) : [x.min ?? 0, x.max ?? (p.bits ? (1 << p.bits) - 1 : 127)]; };

test('every setting takes and shows its whole range and changes only its own bytes', () => {
  for (const o of def.objects) for (const type of o.key === 'sound' ? [0, 1, 2, 3, 4] : [0]) {
    const base = o.key === 'sound' ? P.initSound(type) : o.init(), keys = new Set();
    assert.equal(base.length, o.size, o.key);
    for (const p of o.params) {
      assert.ok(!keys.has(p.key), `${o.key} ${p.key} twice`); keys.add(p.key);
      if (p.dynamic?.(base)?.hidden) continue;
      for (const v of values(p, base)) {
        const d = Uint8Array.from(base); writeParam(d, p, v);
        assert.equal(readParam(d, p), v, `${o.key} ${p.key} ${v}`);
        const own = p.bytes ?? [p.offset]; d.forEach((x, i) => { assert.ok(x < 256); if (!own.includes(i)) assert.equal(x, base[i], `${o.key} ${p.key} moves byte ${i}`); });
        assert.notEqual(formatParam({ ...p, ...(p.dynamic?.(d) ?? {}) }, v), undefined);
      }
    }
  }
});

test('the boards of the identity answer decide what is shown', () => {
  const x = bench(def, def.simulate()), id = (drum, synth, io) => [0xf0, 0x7e, 0, 6, 2, 0x3f, 0x25, drum, synth, io, 0x32, 0x2e, 0x30, 0x30, 0xf7];
  assert.ok(def.identity(id(0, 0, 0))); assert.equal(def.identity([0xf0, 0x7e, 0, 6, 2, 0x3f, 0x27, 0, 0, 0, 0x32, 0x2e, 0x30, 0x30, 0xf7]), false);
  assert.match(def.describeIdentity(id(1, 0, 1)), /OS 2\.00, drum expansion, In\/Out module/);
  const count = () => { const f = (k, o, d) => { const p = T[o].params.find((q) => q.key === k); return p.dynamic(d, x.g.ctx); }; return [f('wave', 'sound', P.initSound(0)).options.length, f('wave', 'sound', P.initSound(4)).options.length, f('wave', 'sound', P.initSound(3)).options.length, f('fType', 'sound', P.initSound(4)).hidden, f('lDepth', 'sound', P.initSound(0)).hidden, f('e1cutoff', 'song', P.initSong()).hidden]; };
  assert.deepEqual(count(), [40, 65, 20, false, false, false], 'not known: everything');
  P.setBoards(x.g.ctx, P.readBoards(id(0, 0, 0))); assert.deepEqual(count(), [26, 28, 10, true, true, true]);
  P.setBoards(x.g.ctx, P.readBoards(id(1, 1, 0))); assert.deepEqual(count(), [40, 65, 20, false, false, false]);
});

test('motifs: the time follows the event; the head keeps the sounds', () => {
  const p = G.toModel(null, groove.parts, {}, FORMAT_309);
  p.events.push({ part: 'P4', tick: 6, note: 40, vel: 100, gate: 3 }); p.events.find((e) => e.part === 'P4' && e.ctl === G.SOUND).value = 9;
  const { data } = G.toMotif(p, FORMAT_309), at = data[18] << 8 | data[19], m = readMotif(data, FORMAT_309);
  assert.equal(data[9], 9);
  assert.deepEqual([...data.slice(at)], [0x3d, 0x80, 6, 0xc4, 50, 0x04, 0x80, 87, 0x3f, 0]);
  assert.deepEqual(m.tracks[4], { list: [{ t: 6, note: 4, vel: 50 }, { t: 9, note: 4, vel: 0 }], end: 96 });
});

test('sounds: another 309 gets every byte; others come back near', () => {
  const d = P.initSound(4); d.set([60, 30, 20, 0, 40, 60, 70, 40, 0, 50, 20], 0x0b); d[2] = 15;
  assert.deepEqual(fromCommon(toCommon(d)).data, P.cleanSound(d));
  const c = toCommon(d); delete c.extra;
  const { data, report } = fromCommon(c);
  assert.deepEqual([...data.slice(0x0b, 0x11)], [...d.slice(0x0b, 0x11)]); assert.equal(data[2], 15, 'the wave by its name'); assert.ok(report.mapped.length);
  for (let t = 0; t < 4; t++) assert.equal(toCommon(P.initSound(t)).extra.type, P.TYPES[t]);
});

test('messages: only its own; never the ones that clear motifs or put a master track into a user place', () => {
  const ctx = { channel: 0 }, m = S.put(ctx, [0x77, 0x7f, 0x7f], []);
  assert.ok(def.neverSend(m)); assert.ok(def.skipOnSend(m)); assert.match(def.describe(m), /clear all/);
  for (const n of [0x64, 0x73]) assert.ok(def.neverSend(S.put(ctx, [0x77, n], [0, 1])));
  assert.equal(def.neverSend(S.put(ctx, [0x77, 99], [8, 12])), null); assert.equal(def.neverSend(S.ask(ctx, [0x77, 0x64])), null);
  assert.equal(def.describe([0xf0, 0x3f, 0, 0x27, 0x44, 0, 0, 0, 1, 0xf7]), null, 'a Sirius');
});

test('a unit on another system channel is found, and a change of the channel is followed', async () => {
  const sim = def.simulate(), x = bench(def, sim);
  sim.state.mem.system[0] = 5;
  const d = await T.system.fetch(x.api('system'));
  assert.equal(d[0], 5); assert.equal(systemChannel(x.g.ctx), 5);
  const p = T.system.params.find((q) => q.key === 'chan');
  x.send(p.send(9, x.g.ctx, d));
  assert.equal((await T.system.fetch(x.api('system')))[0], 9);
});

test('library: a dump becomes its sounds, sets, songs and patterns', async () => {
  const x = bench(def, def.simulate()), msgs = [];
  for (const s of def.fullDump) { const out = s.bytes(x.g.ctx); for (const m of Array.isArray(out[0]) ? out : [out]) for (const r of x.out(m)) if (s.accept(r)) msgs.push(r); }
  const items = def.libraryItems(msgs), count = (k) => items.filter((i) => i.object === k).length;
  assert.deepEqual(['sound', 'set', 'song', 'pattern', 'system'].map(count), [640, 20, 16, 100, 1]);
  assert.ok(items.some((i) => i.name === 'DemoSong')); assert.equal(items.filter((i) => /^Motif/.test(i.label)).length, 1);
  for (const o of def.objects.filter((q) => q.toSyx && q.fromSyx)) { const d = o.init(), out = o.toSyx(d, x.g.ctx), back = o.fromSyx(Array.isArray(out[0]) ? out : [out]); assert.deepEqual(back, d, o.key); }
});
