// Quasimidi Sirius: its editor against the demo unit. The same calls against its own OS: quasimidi-sirius-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { groove, _test as T } from '../js/devices/defs/quasimidi-sirius.js';
import * as P from '../js/devices/defs/quasimidi-sirius-params.js';
import * as V from '../js/devices/defs/quasimidi-vocoder.js';
import { readMotif, writeMotif, readTrack, writeTrack, systemChannel } from '../js/devices/defs/quasimidi-common.js';
import { toCommon, fromCommon } from '../js/devices/defs/quasimidi-sirius-translate.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { bench } from './helpers/quasimidi-bench.js';

const { S } = T, values = (p, d) => { const x = { ...p, ...(p.dynamic?.(d) ?? {}) }; return x.options ? x.options.map(([v]) => v) : [x.min ?? 0, x.max ?? (p.bits ? (1 << p.bits) - 1 : 127)]; };

test('every setting takes and shows its whole range and changes only its own bytes', () => {
  for (const o of def.objects) for (const type of o.key === 'sound' ? [0, 1, 2, 3, 4] : [0]) {
    const base = o.key === 'sound' ? P.initSound(type) : o.init(), keys = new Set();
    assert.equal(base.length, o.size, o.key);
    for (const p of o.params) {
      assert.ok(!keys.has(p.key), `${o.key} ${p.key} twice`); keys.add(p.key);
      if (o.key === 'vocoder' && /^[ac]\d/.test(p.key)) continue;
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

test('a motif: long pauses, controllers with high values, an empty part', () => {
  const list = [{ t: 0, note: 5, vel: 63 }, { t: 3, note: 5, vel: 0 }, { t: 130, ctl: 27, value: 127 }, { t: 131, ctl: 5, value: 64 }, { t: 700, note: 60, vel: 1 }, { t: 767, note: 60, vel: 0 }], bytes = Uint8Array.from(writeTrack({ list, end: 768 }));
  assert.deepEqual(readTrack(bytes, 0), { list, end: 768 });
  const m = { head: Array(44).fill(0), tracks: Array.from({ length: 7 }, (_, i) => (i === 3 ? { list, end: 768 } : i ? { list: [], end: 96 } : { list: [], end: 96, none: true })) };
  assert.deepEqual(readMotif(writeMotif(m), 7), m);
});

test('the vocoder filters: frequency and Q as set', () => {
  const d = V.initVocoder(), before = Uint8Array.from(d);
  for (const [f, q] of [[160, 50], [1000, 3], [9000, 20]]) { V.putFilter(d, 36, { shape: 'band', freq: f, q, gain: 0.9 }); const r = V.filterAt(d, 36); assert.ok(Math.abs(r.freq - f) <= 1 && Math.abs(r.q - q) < q * 0.02, `${f} ${q}: ${r.freq} ${r.q}`); assert.equal(r.shape, 'band'); }
  V.putFilter(d, 51, { shape: 'high', freq: 5000, q: 2, gain: 0.5 }); assert.deepEqual([V.filterAt(d, 51).shape, V.filterAt(d, 51).freq], ['high', 5000]);
  assert.deepEqual(d.slice(0, 36), before.slice(0, 36)); assert.deepEqual(d.slice(72), before.slice(72));
});

test('sounds: another Sirius gets every byte; others come back near', () => {
  const d = P.initSound(4); d.set([20, 1, 0, 0, 90, 0, 0, 30, 80, 5, 60, 70, 40], 0x0f);
  assert.deepEqual(fromCommon(toCommon(d)).data, P.cleanSound(d));
  const c = toCommon(d); delete c.extra;
  const { data, report } = fromCommon(c);
  assert.equal(data[0x0f], 20, 'the wave by its name'); assert.equal(data[0x16], d[0x16]); assert.deepEqual(data.slice(0x18, 0x20), d.slice(0x18, 0x20)); assert.ok(report.mapped.length);
  for (let t = 0; t < 4; t++) assert.equal(toCommon(P.initSound(t)).extra.type, P.TYPES[t]);
});

test('messages: only its own, never the one that clears the motifs', () => {
  const m = S.put({ channel: 0 }, [0x77, 0x7f, 0x7f], []);
  assert.ok(def.neverSend(m)); assert.ok(def.skipOnSend(m)); assert.equal(def.neverSend(S.put({ channel: 0 }, [0x77, 3], [8, 12])), null);
  assert.equal(def.describe([0xf0, 0x3f, 0, 0x26, 0x44, 0, 0, 0, 1, 0xf7]), null);
  assert.match(def.describe(m), /clear all/);
});

test('a unit on another system channel is found, and a change of the channel is followed', async () => {
  const sim = def.simulate(), x = bench(def, sim);
  sim.state.mem.system[0] = 5;
  const d = await T.system.fetch(x.api('system'));
  assert.equal(d[0], 5); assert.equal(systemChannel(x.g.ctx), 5);
  const p = T.system.params.find((q) => q.key === 'chan');
  x.send(p.send(9, x.g.ctx, d));
  assert.equal(sim.state.mem.system[0], 9);
  assert.equal((await T.system.fetch(x.api('system')))[0], 9);
});

test('library: a dump becomes its sounds, sets, songs and presets', async () => {
  const x = bench(def, def.simulate()), msgs = [];
  for (const s of def.fullDump) { const out = s.bytes(x.g.ctx); for (const m of Array.isArray(out[0]) ? out : [out]) for (const r of x.out(m)) if (s.accept(r)) msgs.push(r); }
  const items = def.libraryItems(msgs), count = (k) => items.filter((i) => i.object === k).length;
  assert.deepEqual(['sound', 'set', 'song', 'pattern', 'vocoder', 'motion', 'system'].map(count), [480, 20, 16, 100, 16, 9, 1]);
  assert.ok(items.some((i) => i.name === 'DemoBass') && items.some((i) => i.name === 'DemoSong'));
  for (const o of def.objects.filter((q) => q.toSyx && q.fromSyx)) { const d = o.init(), out = o.toSyx(d, x.g.ctx), back = o.fromSyx(Array.isArray(out[0]) ? out : [out]); assert.deepEqual(o.key === 'song' ? back.slice(8) : back, o.key === 'song' ? d.slice(8) : d, o.key); }
  assert.ok(groove.songs.patternChoices().length === 100);
});
