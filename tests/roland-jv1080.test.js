// The JV-1080 editor with its simulator: connecting, slots, boards, files, translators, lists. What the unit itself does with
// the messages: tests/roland-jv1080-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-jv1080.js';
import jv2080 from '../js/devices/defs/roland-jv2080.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1 } from '../js/core/midi/roland.js';

const obj = (k) => def.objects.find((o) => o.key === k);
const par = (built, section, label) => built.params.find((p) => p.section === section && p.label === label);
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const data = (m) => Array.from(parseDt1(m, [0x6a]).data);
const addr = (m) => parseDt1(m, [0x6a]).addr;

async function context() {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 3000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'roland-jv1080', model: 'JV-1080', sysex: '41' }, def);
  g.client.setSettings({ minGap: 1 }); g.client.gapAfterFn = null;
  g.renderStatus = () => {};
  return { g, errors, host };
}

test('connecting reads the objects and names; slots of every kind of bank load; boards are found; the patch comes back', async () => {
  const { objectApi } = await import('../js/devices/generic/objects.js');
  const { g, errors, host } = await context();
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect();
  await done;
  assert.deepEqual(errors, []);
  assert.deepEqual([...g.loadedKeys], ['system', 'patch', 'performance']);
  assert.equal(g.slotNames.patch.get('0:127').trim(), 'User 128');
  const patch = obj('patch');
  const api = objectApi(g, patch);
  const at = (l) => T.PATCH_BANKS.findIndex((b) => b.label === l);
  assert.equal(patch.name(await patch.slots.fetch(api, at('PR-A'), 0)).trim(), '64voicePiano');
  assert.equal(patch.name(await patch.slots.fetch(api, at('PR-D'), 127)).trim(), 'Gun Shot');
  assert.equal(patch.name(await patch.slots.fetch(api, 0, 7)).trim(), 'User 008');
  api.quiet = true;
  const boards = await T.F.findBoards(api);
  assert.deepEqual(boards, [5, 19, 0, 0]);
  assert.deepEqual(host.device.value.jvBoards, boards);
  assert.equal(patch.name(await patch.fetch(api)).trim(), 'User 008', 'the patch before the search is back');
  const with2 = { ...ctx, settings: { jvBoards: boards } };
  assert.match(patch.slots.banks(with2)[at('EXP-B 1-128')][1], /House/);
  assert.equal(patch.name(await patch.slots.fetch(api, at('EXP-A 1-128'), 1)).trim(), patch.slots.names(at('EXP-A 1-128'), with2)[1].trim());
  await assert.rejects(patch.slots.fetch(api, at('EXP-C 1-128'), 0), /board or card/);
  await assert.rejects(patch.slots.fetchName(api, at('CARD'), 0), /data card/);
  const perf = obj('performance');
  assert.equal(perf.name(await perf.slots.fetch(objectApi(g, perf), 1, 0)).trim(), 'House Set');
  const rhythm = obj('rhythm');
  assert.equal(rhythm.name(await rhythm.slots.fetch(objectApi(g, rhythm), 4, 0)).trim(), 'GM Drum Set');
  assert.equal(rhythm.name(await rhythm.slots.fetch(objectApi(g, rhythm), 0, 1)).trim(), 'UserDrums 2');
  g.destroy();
});

test('every byte has one parameter; first values and lists stay in range', () => {
  for (const [built, size, d] of [[T.sysBuilt, 40 + 17 * 12, T.R.defaults(T.sysBuilt)], [T.patchBuilt, 72 + 4 * 129, T.initPatch()], [T.perfBuilt, 64 + 16 * 19, T.initPerformance()], [T.rhythmBuilt, 12 + 64 * 58, T.initRhythm()]]) {
    assert.equal(built.size, size);
    const seen = new Uint8Array(size);
    for (const p of built.params) for (let i = 0; i < (p.nibbles || 1); i++) seen[p.offset + i]++;
    assert.ok(seen.every((n) => n === 1));
    assert.equal(new Set(built.params.map((p) => p.key)).size, built.params.length);
    for (const p of built.params) {
      const v = readParam(d, p);
      const q = { ...p, ...(p.dynamic?.(d, ctx) || {}) };
      if (q.hidden) continue;
      assert.ok(v >= q.min && v <= q.max, `${p.section} ${q.label} ${v}`);
      if (q.options) assert.ok(q.options.some(([x]) => x === v), `${p.section} ${q.label} ${v} in its list`);
      if (p.options) assert.deepEqual(p.options.map(([x]) => x), Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i), p.label);
    }
  }
});

test('a wave group, a patch group and an EFX type bring values that exist in them, in one message', () => {
  const d = T.initPatch();
  const type = par(T.patchBuilt, 't1', 'Wave group type');
  const with2 = { ...ctx, settings: { jvBoards: [5, 19, 0, 0] } };
  writeParam(d, par(T.patchBuilt, 't1', 'Wave number'), 250);
  writeParam(d, type, 2);
  const m = type.send(2, with2, d);
  assert.deepEqual(addr(m), [3, 0, 0x12, 1]);
  type.after(d, 2, with2);
  assert.deepEqual(data(m), [2, 5, ...Array.from(d.slice(type.offset + 2, type.offset + 4))]);
  const wave = par(T.patchBuilt, 't1', 'Wave number').dynamic(d, with2).options;
  assert.ok(wave.some(([v]) => v === readParam(d, par(T.patchBuilt, 't1', 'Wave number'))));
  const efx = par(T.patchBuilt, 'common', 'EFX type');
  writeParam(d, efx, 18);
  assert.deepEqual(data(efx.send(18, ctx, d)), [18, ...T.efxFirst(18)]);
  efx.after(d, 18);
  assert.deepEqual(Array.from(d.slice(12, 25)), [18, ...T.efxFirst(18)]);
  const p1 = par(T.patchBuilt, 'common', 'EFX parameter 1').dynamic(d);
  assert.deepEqual([p1.label, p1.format(0), p1.format(125)], ['Delay Left', '200', 'half']);
  assert.match(par(T.patchBuilt, 'common', 'EFX control depth 1').dynamic(d).help, /Fbk/);
  const f = T.initPerformance();
  assert.deepEqual(par(T.perfBuilt, 'p9', 'Patch number').dynamic((f.set([0, 6, 0, 1], T.perfBuilt.parts[10].offset + 2), f), ctx).options, [[0, '001 GM Drum Set'], [1, '002 BrushDrumSet']]);
  for (let i = 0; i < 16; i++) writeParam(f, par(T.perfBuilt, 'common', `Voice reserve part ${i + 1}`), 3);
  assert.equal(par(T.perfBuilt, 'common', 'Voice reserve part 2').dynamic(f).max, 19);
});

test('messages: addresses of the live copies and the memories, bank select', () => {
  const patch = obj('patch');
  const cut = par(T.patchBuilt, 't3', 'Cutoff frequency');
  const d = T.initPatch();
  assert.deepEqual(addr(cut.send(0, ctx, d)), [3, 0, 0x16, 81]);
  patch.target.set('p15');
  assert.deepEqual(addr(cut.send(0, ctx, d)), [2, 15, 0x16, 81]);
  patch.target.set('patch');
  const card = T.PATCH_BANKS.findIndex((b) => b.card);
  assert.deepEqual([addr(patch.slots.store(0, 127, ctx, d)[1]), addr(patch.slots.store(card, 1, ctx, d)[0])], [[0x11, 0x7f, 0x10, 0], [0x21, 1, 0, 0]]);
  assert.deepEqual(addr(obj('rhythm').slots.store(0, 1, ctx, T.initRhythm()).at(-1)), [0x10, 0x41, 0x62, 0]);
  assert.deepEqual(patch.slots.recall(T.PATCH_BANKS.findIndex((b) => b.lsb === 5), 9, { ...ctx, data: { system: [1] }, loaded: new Set(['system']) }).slice(-3), [[0xb0, 0, 84], [0xb0, 32, 5], [0xc0, 9]]);
  const { multi } = obj('performance');
  const f = T.initPerformance();
  const kit = multi.drumKits(ctx).find((k) => k.label === 'PR-C 2 OrchDrumSet');
  assert.deepEqual(data(multi.setDrumKit(9, kit, f, ctx)), [0, 5, 0, 1]);
  assert.equal(readParam(f, par(T.perfBuilt, 'p9', 'Patch group ID')), 5);
});

test('files: each object goes out and comes back whole, from any copy of it', () => {
  for (const [key, built, init] of [['system', T.sysBuilt, () => T.R.defaults(T.sysBuilt)], ['patch', T.patchBuilt, T.initPatch], ['performance', T.perfBuilt, T.initPerformance], ['rhythm', T.rhythmBuilt, T.initRhythm]]) {
    const o = obj(key);
    const d = init();
    for (const p of built.params) if (p.group !== 'Name') writeParam(d, p, p.max);
    for (const msgs of [o.sendAll.build(d, ctx), ...(o.slots ? [o.slots.store(0, 1, ctx, d)] : [])]) {
      assert.deepEqual(Array.from(o.fromSyx(msgs.map((m) => Uint8Array.from(m)))), Array.from(d), key);
      assert.deepEqual(def.libraryItems(msgs.map((m) => Uint8Array.from(m))).map((x) => x.object), [key]);
      assert.ok(msgs.every((m) => def.recognise(Uint8Array.from(m))));
    }
  }
  assert.equal(obj('patch').fromSyx([Uint8Array.from(obj('system').toSyx(T.R.defaults(T.sysBuilt), ctx))]), null);
});

test('translators: own data exactly; JV-2080 data both ways, block by block; other sounds land in range', () => {
  const patch = obj('patch');
  const d = T.initPatch();
  const set = (l, v, s = 't0') => writeParam(d, par(T.patchBuilt, s, l), v);
  patch.setName(d, 'Test Lead');
  set('Filter type', 1); set('Cutoff frequency', 90); set('Coarse tune', 36); set('Tone switch', 1, 't1'); set('LFO1 rate', 33);
  const c = patch.toCommon(d);
  assert.equal(c.osc.length, 2);
  assert.deepEqual([c.osc[0].coarse, c.filter.type, c.extra.model], [-12, 'lpf', 'roland-jv1080']);
  assert.deepEqual(Array.from(patch.fromCommon(c, patch.init()).data), Array.from(d));
  // to the JV-2080 and back: its two extra bytes keep their first values
  const other = jv2080.objects.find((o) => o.key === 'patch');
  const there = other.fromCommon(c, other.init());
  assert.deepEqual([Array.from(there.data.slice(0, 72)), Array.from(there.data.slice(74))], [Array.from(d.slice(0, 72)), Array.from(d.slice(72))]);
  assert.deepEqual(Array.from(patch.fromCommon(other.toCommon(there.data), patch.init()).data), Array.from(d));
  const perf2 = jv2080.objects.find((o) => o.key === 'performance');
  const perf = obj('performance');
  const f2 = perf2.init();
  f2[68 + 3] = 7; // part 1 plays PR-E, which the JV-1080 does not have
  const from2 = perf.fromCommon(perf2.toCommon(f2), perf.init());
  assert.equal(from2.data.length, 368);
  for (const p of T.perfBuilt.params) { const v = readParam(from2.data, p); assert.ok(v >= p.min && v <= p.max, p.label); }
  const { extra, ...plain } = c;
  const back = patch.fromCommon({ ...plain, effects: { modulation: { type: 'Flanger', level: 1 } } }, patch.init());
  assert.equal(readParam(back.data, par(T.patchBuilt, 'common', 'EFX type')), 14);
  assert.deepEqual(Array.from(back.data.slice(13, 25)), T.efxFirst(14));
  for (const p of T.patchBuilt.params) { const q = { ...p, ...(p.dynamic?.(back.data, ctx) || {}) }; const v = readParam(back.data, p); if (!q.hidden) assert.ok(v >= q.min && v <= q.max, q.label); }
  const f = T.initPerformance();
  assert.deepEqual(Array.from(perf.fromCommon(perf.toCommon(f), perf.init()).data), Array.from(f));
  const rhythm = obj('rhythm');
  const r = rhythm.toCommon(rhythm.init());
  assert.deepEqual(Array.from(rhythm.fromCommon(r, rhythm.init()).data), Array.from(rhythm.init()));
  const drum = rhythm.fromCommon({ kind: 'rhythm', notes: [{ note: 36, wave: 'rom:Verb Kick', level: 1 }, { note: 20, wave: 'noise' }] }, rhythm.init());
  assert.match(drum.report.dropped.join(), /Key 20/);
});

test('a dump of model 6A goes to the unit it fits: the JV-2080 keeps its own and what fits both, unless the JV-1080 was chosen', async () => {
  const { importSysex } = await import('../js/core/mainlib/importers.js');
  const { splitSysex } = await import('../js/core/midi/describe.js');
  const dump = (d, key) => { const o = d.objects.find((x) => x.key === key); return splitSysex(Uint8Array.from(o.toSyx(o.init({ settings: {} }), { deviceId: 0x10, settings: {}, data: {} }))); };
  const device = async (msgs, opts) => [...new Set((await importSysex(msgs, opts)).patches.map((p) => p.device.id))].join();
  for (const key of ['patch', 'performance']) {
    assert.equal(await device(dump(def, key)), 'roland-jv1080', key);
    assert.equal(await device(dump(jv2080, key)), 'roland-jv2080', key);
    assert.equal(await device(dump(jv2080, key), { device: 'roland-jv1080' }), 'roland-jv2080', `${key}, sizes only the JV-2080 has`);
  }
  assert.equal(await device(dump(def, 'rhythm')), 'roland-jv2080', 'the same on both');
  assert.equal(await device(dump(def, 'rhythm'), { device: 'roland-jv1080' }), 'roland-jv1080', 'chosen');
});
