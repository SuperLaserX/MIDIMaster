// Roland JS-30 (js/devices/defs/roland-js30*.js): settings, addresses, live changes, dumps, the sounds as WAV files, the translator. All from its manuals:
// no emulator and no unit is behind these tests.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { P, S } from '../js/devices/defs/roland-js30.js';
import * as W from '../js/devices/defs/roland-js30-sound.js';
import s01 from '../js/devices/defs/akai-s01.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
import { parseWav } from '../js/core/wav.js';

const { M } = P, upTo = (n) => Array.from({ length: n }, (_, i) => i), obj = (k) => def.objects.find((o) => o.key === k), hex = (t) => t.split(' ').map((x) => parseInt(x, 16)), param = (o, k) => obj(o).params.find((p) => p.key === k);
const settled = () => new Promise((r) => { setTimeout(r, 0); });
/** An open device in demo mode, with what its pages sent. */
function open() {
  const sim = def.simulate(), sent = [], heard = new Set(), g = { entry: { model: 'JS-30' }, ctx: { deviceId: 0, channel: 0, loaded: new Set() }, objectData: {}, job: null, emit() {}, on: () => () => {}, setBusy() {} }; g.loadedKeys = g.ctx.loaded;
  const take = (m) => { sent.push(m); return sim.handle(m) ?? []; };
  g.client = {
    request: async (m, o) => { const l = take(m); if (o.collect) { for (const r of l) { o.collect(null, r); if (o.complete()) break; } return null; } for (const r of l) if (o.match(null, r)) return { raw: r }; throw new Error('No reply'); },
    send: async (m) => { take(m); },
  };
  g.transport = { on: (_e, f) => { heard.add(f); return () => heard.delete(f); }, send: (m) => { const l = take(Uint8Array.from(m)); setTimeout(() => { for (const r of l) for (const f of [...heard]) f(r); }, 0); } };
  const put = (l) => { for (const m of l) take(m); }, saved = [], told = [];
  const api = { g, ctx: g.ctx, data: null, confirm: async () => true, form: async () => ({ rate: '0' }), toast: (t) => told.push(t), refresh() {}, setData: (d) => { api.data = d; }, save: (b, name) => saved.push({ b, name }), send: async (l) => put(l) };
  return { sim, g, sent, put, api, saved, told };
}

test('settings: every value kept, nothing else moved, every byte of the map has one', () => {
  const spare = { zone: [0x0e, 0x0f, ...upTo(10).map((i) => 0x26 + i)], sample: [...upTo(4).map((i) => 0x18 + i), ...upTo(8).map((i) => 0x30 + i)], setup: [0x14, 0x15, 0x1a, 0x1b] };
  for (const key of Object.keys(spare)) {
    const o = obj(key), base = key === 'sample' ? P.sampleOf({ words: 5000, segs: 1, loop: 100 }) : o.init(), seen = new Set(spare[key]); assert.equal(base.length, o.size); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    for (const p0 of o.params) {
      const p = { ...p0, ...p0.dynamic?.(base, {}) }, len = p.nibbles ?? p.size; upTo(key === 'sample' && p.readOnly ? { real: 8, where: 1, rate: 2, segs: 4 }[p.key] : len).forEach((i) => seen.add(p.offset + i)); if (p.readOnly) continue;
      const now = readParam(base, p), { min, max } = paramRange(p), values = p.options ? p.options.map(([v]) => v) : [min, Math.round((min + max) / 2), max]; assert.ok(values.includes(now) || (now >= min && now <= max), `${key} ${p.key} first ${now}`);
      for (const v of values) {
        const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${key} ${p.key} ${v}`); assert.ok(d.every((x) => x < 16)); d.forEach((x, i) => { if (x !== base[i]) assert.ok(i >= p.offset && i < p.offset + len, `${p.key} moves ${i}`); });
        assert.doesNotMatch(p.options ? String(p.options.find(([x]) => x === v)[1]) : formatParam(p, v), /undefined|NaN/, p.key);
      }
    }
    assert.equal(seen.size, o.size, `${key}: ${upTo(o.size).filter((i) => !seen.has(i))}`);
  }
});

test('addresses, sizes and values of the manual', () => {
  assert.deepEqual([...M.bulkRequest(0, 'zone', 0)].slice(0, 13), hex('F0 41 00 5F 11 00 00 00 00 00 00 00 30')); assert.deepEqual([...M.bulkRequest(0, 'zone', 3)].slice(5, 9), hex('00 00 01 10'));
  assert.deepEqual([...M.bulkRequest(0, 'sample', 71)].slice(5, 9), hex('00 00 3F 08')); assert.deepEqual([...M.bulkRequest(2, 'setup', 0)].slice(0, 13), hex('F0 41 02 5F 11 00 03 00 00 00 00 00 1C')); assert.deepEqual([...M.bulkRequest(0, 'song', 0)].slice(5, 13), hex('00 01 00 00 00 02 00 00'));
  for (const m of [M.bulkRequest(0, 'zone', 3), ...M.messages('sample', 71, P.sampleOf(), 0)]) assert.equal(m.slice(5, -1).reduce((a, v) => a + v, 0) & 127, 0);
  const d = P.firstZone(); writeParam(d, param('zone', 'shift'), -99); assert.deepEqual([d[4], d[5]], [9, 13]); writeParam(d, param('zone', 'pitch'), -125); assert.deepEqual([d[6], d[7]], [8, 3]); writeParam(d, param('zone', 'channel'), 255); assert.deepEqual([d[32], d[33]], [15, 15]);
  const x = P.sampleOf({ words: 0x12346, segs: 9 }); assert.deepEqual([...x.subarray(16, 24)], [8, 1, 2, 3, 4, 5, 0, 0]); assert.equal(P.pointAt(x, 16), 0x12345);
  assert.deepEqual([P.FACTORY.length, P.zoneNo(35), P.zoneNo(36), P.sampleNo(0), P.sampleNo(71)], [36, 'F36', 'U1', 'P01', 'r36']);
});

test('zones and setup: read, changed in place, stored; one message for a change', async () => {
  const o = obj('zone'), x = open(), own = x.sim.state.memory, d = await o.slots.fetch(x.api, 1, 4); assert.deepEqual(d, own.zone[40]);
  for (const p of o.params) {
    const was = d.slice(), now = readParam(d, p), v = p.options ? p.options[p.options[0][0] === now ? 1 : 0][0] : now === p.min ? p.max : p.min; writeParam(d, p, v); x.sent.length = 0; x.put(o.sendParam(p, v, d, x.g.ctx, was));
    assert.equal(x.sent.length, 1, p.key); assert.equal(x.sent[0].length, 13, p.key); assert.deepEqual(own.zone[40], d, p.key);
  }
  const mine = P.firstZone(); x.put(o.slots.store(0, 35, x.g.ctx, mine)); assert.deepEqual(own.zone[35], mine); assert.match(o.slots.storeQuestion(0, 35), /zone F36/);
  const s = obj('setup'), e = await s.fetch(x.api); for (const p of s.params) { const now = readParam(e, p), v = p.options ? p.options[p.options[0][0] === now ? 1 : 0][0] : now === p.min ? p.max : p.min; writeParam(e, p, v); x.put(s.sendParam(p, v, e, x.g.ctx)); assert.deepEqual(own.setup[0], e, p.key); }
  assert.equal(x.sim.state.errors, 0);
});

test('samples: only the points and tempo of a recorded one change; where its sound is stays as it is', async () => {
  const o = obj('sample'), x = open(), own = x.sim.state.memory, rom = await o.slots.fetch(x.api, 0, 0), empty = await o.slots.fetch(x.api, 1, 20);
  for (const d of [rom, empty]) assert.ok(o.params.every((p) => p.readOnly || p.dynamic(d).readOnly), 'fixed');
  const d = await o.slots.fetch(x.api, 1, 0), end = param('sample', 'end'), was = d.slice(), places = d.slice(0x18, 0x22), most = end.dynamic(d).max; assert.equal(most, 8819); assert.equal(end.dynamic(d).readOnly, undefined);
  writeParam(d, end, 6000); x.put(o.sendParam(end, 6000, d, x.g.ctx, was)); assert.deepEqual(own.sample[36], d); assert.equal(x.sent.at(-1).length, 5 + 4 + 8 + 2); assert.equal(param('sample', 'loop').dynamic(d).max, 6000); assert.deepEqual(d.slice(0x18, 0x22), places);
  assert.equal(o.slots.writable(1), false); assert.equal(o.slots.store, undefined); assert.equal(o.sendAll, undefined);
  assert.match(def.skipOnSend(M.messages('sample', 36, d, 0)[0]), /settings of samples/); assert.equal(def.skipOnSend(x.sent.at(-1)), null); assert.equal(def.skipOnSend(M.messages('zone', 1, P.firstZone(), 0)[0]), null);
});

test('sounds: read, saved as WAV, back into the unit as a new sample, word for word', async () => {
  const o = S.object, x = open(), own = x.sim.state.memory, recs = own.sample.map((d) => d.slice()); S.cur.n = 36;
  const rec = own.sample[36]; P.putNib(rec, 0x22, 48); P.putNib(rec, 0x2c, 133); P.putNib(rec, 0x2e, 1); recs[36] = rec.slice();
  x.api.data = await o.fetch(x.api); assert.deepEqual(W.wordsOf(x.api.data), x.sim.state.sound.get(36).words); assert.deepEqual(W.headOf(x.api.data), { type: 0, rate: 22050, start: 0, end: 8819 });
  o.actions[2].run(x.api); assert.match(x.saved[0].name, /JS-30_r01\.zip/); const first = x.api.data.slice();
  const [wav] = W.soundFiles(first, 'a'), w = parseWav(wav.bytes.buffer.slice(wav.bytes.byteOffset, wav.bytes.byteOffset + wav.bytes.length)); assert.equal(w.sampleRate, 22050); assert.equal(w.channels[0].length, 8820);
  x.api.data = null; x.api.pick = async () => [{ name: 'JS-30 r01.zip', arrayBuffer: async () => Uint8Array.from(x.saved[0].b).buffer }]; await o.actions[1].run(x.api); assert.deepEqual(x.api.data, first); assert.match(x.told.at(-1), /same sample/);
  assert.equal(await o.actions[0].run(x.api), true); assert.equal(S.cur.n, 39); assert.deepEqual(x.sim.state.sound.get(39).words, W.wordsOf(first)); assert.deepEqual([...own.sample[39].subarray(0x22, 0x24), ...own.sample[39].subarray(0x2c, 0x30)], [...rec.subarray(0x22, 0x24), ...rec.subarray(0x2c, 0x30)]);
  own.sample.forEach((d, i) => { if (i !== 39) assert.deepEqual(d, recs[i], `sample ${i} is as it was`); }); await settled();
  S.cur.n = 60; await assert.rejects(() => o.fetch(x.api), /r25 is empty/); assert.equal(x.g.job, null);
  for (let i = 36; i < 72; i++) own.sample[i].set(P.sampleOf({ words: 100, segs: 1, seg: i })); await assert.rejects(() => o.actions[0].run(x.api), /All 36 samples/); S.cur.n = 36;
});

test('complete dump: every step answered, sorted for the library, no sample settings in it', () => {
  const x = open(), all = [];
  for (const s of fullDumpSteps(def)) { const got = [s.bytes(x.g.ctx)].flat().flatMap((m) => x.sim.handle(m)).map((m) => Uint8Array.from(m)); assert.ok(got.length && got.every(s.accept) && s.expect(got) && !s.expect(got.slice(0, -1)), s.label); all.push(...got); }
  const items = def.libraryItems(all); assert.deepEqual([items.length, items.filter((i) => i.object === 'zone').length], [74, 72]); assert.ok(items.some((i) => i.label === 'Zone U1')); assert.ok(all.every((m) => def.recognise(m) && /^JS-30/.test(def.describe(m)) && !def.skipOnSend(m)));
  assert.match(def.sendQuestion(all), /all 72 zones/); const bad = all[2].slice(); bad[12] ^= 1; assert.equal(def.recognise(bad), false); assert.equal(def.describe(hex('F0 7E 00 03 24 00 F7')), 'JS-30: request for a sample');
});

test('translator: a zone whole; level, envelope and pitch from another sampler', () => {
  const o = obj('zone'), d = P.firstZone(50); P.putNib(d, 24, 99); assert.deepEqual(o.fromCommon(o.toCommon(d), o.init()).data, d);
  const bank = s01.objects.find((x) => x.key === 'bank'), b = bank.init(); b[2] = 50; b[4] = 5; const r = o.fromCommon(bank.toCommon(b), o.init()); assert.equal(readParam(r.data, param('zone', 'shift')), 5); assert.equal(readParam(r.data, param('zone', 'level')), 64); assert.ok(r.report.dropped.length);
  const snd = S.object, w = snd.init(); assert.deepEqual(snd.fromCommon(snd.toCommon(w), null).data, w);
});
