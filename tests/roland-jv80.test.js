// JV-80, JV-90 and JV-1000 with their simulators: addresses and sizes from Roland's MIDI Implementations, slots, files,
// translators between the family (docs/devices/roland-jv80.md). The JV-880, whose data they share: tests/roland-jv880*.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import jv80, { _test as T80 } from '../js/devices/defs/roland-jv80.js';
import jv90, { _test as T90 } from '../js/devices/defs/roland-jv90.js';
import jv1000, { _test as T1000 } from '../js/devices/defs/roland-jv1000.js';
import jv880, { _test as T880 } from '../js/devices/defs/roland-jv880.js';
import { JV90_WAVES } from '../js/devices/defs/roland-jv80-docs.js';
import { SRJV80_BOARDS } from '../js/devices/defs/roland-srjv80.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1 } from '../js/core/midi/roland.js';

const UNITS = [['roland-jv80', 'JV-80', jv80, T80], ['roland-jv90', 'JV-90', jv90, T90], ['roland-jv1000', 'JV-1000', jv1000, T1000]];
const obj = (def, k) => def.objects.find((o) => o.key === k);
const par = (built, section, label) => { const p = built.params.find((x) => x.section === section && x.label === label); assert.ok(p, `${section} ${label}`); return p; };
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const addr = (m) => parseDt1(m, [0x46]).addr;
const u8 = (list) => list.map((m) => Uint8Array.from(m));

async function context(id, model, def) {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 3000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id, model, sysex: '41' }, def);
  g.client.setSettings({ minGap: 1 }); g.client.gapAfterFn = null; g.renderStatus = () => {};
  return { g, errors };
}

test('sizes and addresses of the manuals\' tables', () => {
  const sizes = [[T80, 33, 34 + 4 * 115, 31 + 8 * 34, 61 * 51], [T90, 146, 34 + 4 * 117, 31 + 8 * 37, 76 * 52], [T1000, 144, 34 + 4 * 117, 31 + 8 * 37, 61 * 52]];
  for (const [T, ...want] of sizes) {
    assert.deepEqual([T.sysBuilt, T.patchBuilt, T.perfBuilt, T.rhythmBuilt].map((b) => b.size), want);
    for (const built of [T.sysBuilt, T.patchBuilt, T.perfBuilt, T.rhythmBuilt]) {
      const seen = new Uint8Array(built.size);
      for (const p of built.params) for (let i = 0; i < (p.nibbles || 1); i++) seen[p.offset + i]++;
      assert.ok(seen.every((n) => n === 1), 'every byte has one parameter');
      const d = T.R.defaults(built);
      for (const p of built.params) { const v = readParam(d, p); assert.ok(v >= p.min && v <= p.max, `${p.label} ${v}`); if (p.options) assert.equal(p.options.length, p.max - p.min + 1, `${p.label} list`); }
    }
  }
  const at = (T, built, s, l) => addr(par(T[built], s, l).send(0, ctx, T.R.defaults(T[built])));
  assert.deepEqual(at(T90, 'sysBuilt', 'common', 'Master volume'), [0, 0, 1, 0x11]);
  assert.deepEqual(at(T90, 'perfBuilt', 'p7', 'Patch group'), [0, 0, 0x1f, 0x23]);
  assert.deepEqual(at(T1000, 'patchBuilt', 't3', 'Redamper switch'), [0, 8, 0x2b, 0x74]);
  assert.deepEqual([28, 35, 36, 96, 97, 103].map((k) => at(T90, 'rhythmBuilt', `k${k}`, 'Wave group')), [[0, 0x20, 0x38, 0], [0, 0x20, 0x3f, 0], [0, 7, 0x40, 0], [0, 7, 0x7c, 0], [0, 0x20, 0x40, 0], [0, 0x20, 0x46, 0]]);
  assert.deepEqual(obj(jv90, 'rhythm').slots.store(0, 0, ctx, T90.R.defaults(T90.rhythmBuilt)).filter((_, i) => [0, 61, 75].includes(i)).map(addr), [[1, 0x7f, 0x40, 0], [1, 0x20, 0x38, 0], [1, 0x20, 0x46, 0]]);
  // the manuals' example: reverb type of the temporary performance = DELAY
  assert.deepEqual(par(T80.perfBuilt, 'common', 'Reverb type').send(6, ctx, (() => { const d = T80.initPerformance(); d[0x0d] = 6; return d; })()).flat(), [0xf0, 0x41, 0x10, 0x46, 0x12, 0, 0, 0x10, 0x0d, 6, 0x5d, 0xf7]);
});

test('bank select and program change as the manuals number the memories', () => {
  assert.deepEqual([0, 1, 2, 3].map((b) => T80.select(2, b, 5)), [[[0xb2, 0, 80], [0xc2, 5]], [[0xb2, 0, 80], [0xc2, 69]], [[0xb2, 0, 81], [0xc2, 5]], [[0xb2, 0, 81], [0xc2, 69]]]);
  const by = (label) => T90.BANKS.findIndex((b) => b.label === label);
  const sel = (label) => T90.select(0, by(label), 3).map((m) => m.at(-1));
  assert.deepEqual([sel('Internal'), sel('Data card'), sel('JV-80 preset b'), sel('Preset A'), sel('Preset D'), sel('Expansion board ED'), sel('PCM card PB')], [[80, 0, 3], [80, 0, 67], [81, 0, 67], [81, 1, 3], [81, 2, 67], [84, 1, 67], [83, 0, 67]]);
  const patch = obj(jv90, 'patch');
  assert.equal(patch.slots.slotLabel(0, 63), 'I88'); assert.equal(patch.slots.slotLabel(by('Preset B'), 8), 'B21');
  assert.equal(patch.slots.names(by('Expansion board EA'), ctx), null);
  assert.equal(patch.slots.names(by('Expansion board EB'), { settings: { jv880Board: 4 } })[0], SRJV80_BOARDS[4].patches[64]);
  assert.equal(patch.slots.names(by('JV-80 preset b'), ctx)[63], 'INITIAL DATA');
  const d = T90.initPerformance();
  const [group, number] = ['Patch group', 'Patch'].map((l) => par(T90.perfBuilt, 'p0', l));
  assert.equal(number.dynamic(d, ctx).options[128][1], 'JV-80 a11 A.Piano 1');
  writeParam(d, group, 1); assert.equal(number.dynamic(d, ctx).options[255][1], 'D88 RevCymBend');
  writeParam(d, group, 3); assert.equal(number.dynamic(d, ctx).options.length, 128);
  assert.equal(par(T90.patchBuilt, 't0', 'Wave').dynamic(T90.initPatch(), ctx).options.length, 152);
  assert.equal(JV90_WAVES[151], 'AcP 2 Up TH');
  assert.equal(par(T80.patchBuilt, 't0', 'LFO1 pitch depth').format(4), '-600');
});

for (const [id, model, def, T] of UNITS) {
  test(`${model}: connects, plays presets, stores; a preset kit goes on part 8`, async () => {
    const { objectApi } = await import('../js/devices/generic/objects.js');
    const { g, errors } = await context(id, model, def);
    const done = new Promise((r) => g.on('standard-loaded', r));
    await g.connect(); await done;
    assert.deepEqual(errors, []);
    const patch = obj(def, 'patch'); const api = objectApi(g, patch);
    for (const [k, b] of T.BANKS.entries()) if (b.patches) assert.equal(patch.name(await patch.slots.fetch(api, k, 9)).trim(), b.patches[9]);
    const perf = obj(def, 'performance');
    const last = T.BANKS.findLastIndex((b) => b.performances);
    assert.equal(perf.name(await perf.slots.fetch(objectApi(g, perf), last, 15)).trim(), T.BANKS[last].performances[15]);
    const rhythm = obj(def, 'rhythm');
    assert.equal((await rhythm.slots.fetch(objectApi(g, rhythm), last, 0)).length, T.rhythmBuilt.size);
    await assert.rejects(patch.slots.fetchName(api, 1, 0), /data card/);
    if (id !== 'roland-jv80') await assert.rejects(patch.slots.fetchName(api, T.BANKS.findIndex((b) => b.exp), 1), /did not select EA12/);
    const d = T.initPatch(); patch.setName(d, 'Stored');
    for (const m of patch.slots.store(0, 5, api.ctx, d)) api.send(m);
    assert.equal((await patch.slots.fetchName(api, 0, 5)).trim(), 'Stored');
    g.destroy();
  });

  test(`${model}: files keep every byte; the messages of a memory find their object`, () => {
    for (const [key, built, init] of [['system', T.sysBuilt], ['patch', T.patchBuilt, T.initPatch], ['performance', T.perfBuilt, T.initPerformance], ['rhythm', T.rhythmBuilt]]) {
      const o = obj(def, key); const d = (init || (() => T.R.defaults(built)))();
      for (const p of built.params) if (p.group !== 'Name') writeParam(d, p, p.max);
      for (const msgs of [o.sendAll.build(d, ctx), ...(o.slots ? [o.slots.store(0, 0, ctx, d), o.slots.store(1, 0, ctx, d)] : [])]) {
        assert.deepEqual(Array.from(o.fromSyx(u8(msgs))), Array.from(d), key);
        assert.deepEqual(def.libraryItems(u8(msgs)).map((x) => x.object), [key]);
      }
    }
    assert.ok(def.fromDocs);
  });

  test(`${model}: translators keep own data, and what both have between the family`, () => {
    for (const [key, init] of [['patch', T.initPatch], ['performance', T.initPerformance], ['rhythm', () => T.R.defaults(T.rhythmBuilt)]]) {
      const o = obj(def, key); const d = init();
      const other = obj(jv880, key);
      assert.deepEqual(Array.from(o.fromCommon(o.toCommon(d), o.init()).data), Array.from(d));
      const there = other.fromCommon(o.toCommon(d), other.init()).data;
      const back = o.fromCommon(other.toCommon(there), o.init());
      assert.deepEqual(Array.from(back.data), Array.from(d), `${key} by way of the JV-880`);
      assert.match(back.report.mapped.join(), /every setting both units have/);
      if (key === 'patch') assert.equal(o.toCommon(d).extra.match, other.toCommon(there).extra.match, 'the same sound on both');
    }
    const plain = obj(def, 'patch').fromCommon({ osc: [{ wave: 'saw' }], filter: { type: 'lpf', cutoff: 0.5 }, amp: { env: { attack: 0.2 } } }, T.initPatch());
    for (const p of T.patchBuilt.params) { const v = readParam(plain.data, p); assert.ok(v >= p.min && v <= p.max, p.label); }
  });
}

test('from a JV-90 to a JV-880: a wave it lacks and a preset group it lacks are reported', () => {
  const d = T90.initPatch(); writeParam(d, par(T90.patchBuilt, 't0', 'Wave'), 141);
  const x = obj(jv880, 'patch').fromCommon(obj(jv90, 'patch').toCommon(d), T880.initPatch());
  assert.match(x.report.approximated.join(), /Wave Ride 2 → Ride 1/);
  assert.ok(readParam(x.data, par(T880.patchBuilt, 't0', 'Wave')) < 129);
  const p = T90.initPerformance(); writeParam(p, par(T90.perfBuilt, 'p2', 'Patch group'), 1);
  assert.match(obj(jv880, 'performance').fromCommon(obj(jv90, 'performance').toCommon(p), T880.initPerformance()).report.approximated.join(), /part 3 left to choose/);
  const r = obj(jv880, 'rhythm').fromCommon(obj(jv90, 'rhythm').toCommon(T90.R.defaults(T90.rhythmBuilt)), T880.R.defaults(T880.rhythmBuilt));
  assert.match(r.report.dropped.join(), /Keys outside 36-96/);
});

test('files: the lengths of the blocks tell the four apart (they share a model ID)', () => {
  const all = [['roland-jv880', 'JV-880', jv880, T880], ...UNITS];
  for (const [id, , def, T] of all) {
    const o = obj(def, 'patch');
    const msgs = u8(o.toSyx(T.initPatch(), ctx).reduce((out, b) => { if (b === 0xf0) out.push([]); out.at(-1).push(b); return out; }, []));
    assert.equal(def.prefer(msgs), 1, id);
    for (const [other, , d2] of all) if (other !== id && !(/90|1000/.test(id) && /90|1000/.test(other))) assert.equal(d2.prefer(msgs), 0, `${id} read as ${other}`);
  }
});

test('JV-90 and JV-1000 load each other\'s data; the rhythm keys the JV-1000 lacks are cut and named', async () => {
  const { objectFromPatch } = await import('../js/devices/patches.js');
  const { toBase64 } = await import('../js/core/mainlib/format.js');
  const load = (from, to, key, d) => objectFromPatch({ id: to[0], model: to[1] }, to[2], obj(to[2], key), { kind: key, device: { id: from[0] }, native: { bytes: toBase64(d) }, common: obj(from[2], key).toCommon(d) });
  const [, u90, u1000] = UNITS;
  const level = (T, k) => par(T.rhythmBuilt, `k${k}`, 'TVA level');
  const d = T90.R.defaults(T90.rhythmBuilt);
  for (let k = 28; k <= 103; k++) writeParam(d, level(T90, k), k);
  const cut = load(u90, u1000, 'rhythm', d);
  assert.equal(cut.mode, 'native'); assert.equal(cut.data.length, 61 * 52);
  for (let k = 36; k <= 96; k++) assert.equal(readParam(cut.data, level(T1000, k)), k);
  assert.deepEqual(cut.report.dropped, ['Keys 28-35 and 97-103 (the rhythm set has keys 36-96)']);
  const back = load(u1000, u90, 'rhythm', cut.data);
  assert.deepEqual([28, 36, 96, 103].map((k) => readParam(back.data, level(T90, k))), [127, 36, 96, 127]);
  assert.deepEqual(back.report.dropped, []);
  const p = T90.initPatch(); writeParam(p, par(T90.patchBuilt, 't0', 'Wave'), 150);
  assert.deepEqual(Array.from(load(u90, u1000, 'patch', p).data), Array.from(p));
  assert.deepEqual(obj(jv90, 'rhythm').sections.map((x) => Number(x.key.slice(1))), Array.from({ length: 76 }, (_, i) => 28 + i));
});
