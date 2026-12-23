// The JV-1010 editor with its simulator: connecting, banks, the built-in Session board, files, translators. What the unit
// itself does with the messages: tests/roland-jv1010-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-jv1010.js';
import jv2080 from '../js/devices/defs/roland-jv2080.js';
import { efxFirst } from '../js/devices/defs/roland-jv-efx.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1 } from '../js/core/midi/roland.js';

const obj = (k) => def.objects.find((o) => o.key === k);
const par = (built, section, label) => built.params.find((p) => p.section === section && p.label === label);
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const OBJECTS = [['system', T.sysBuilt], ['patch', T.patchBuilt], ['performance', T.perfBuilt], ['rhythm', T.rhythmBuilt]];

async function context() {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 3000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'roland-jv1010', model: 'JV-1010', sysex: '41' }, def);
  g.client.setSettings({ minGap: 1 }); g.client.gapAfterFn = null;
  g.renderStatus = () => {};
  return { g, errors, host };
}

test('connecting reads the objects; every kind of bank loads; the Session board is known, the other slot is found', async () => {
  const { objectApi } = await import('../js/devices/generic/objects.js');
  const { g, errors, host } = await context();
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect();
  await done;
  assert.deepEqual(errors, []);
  assert.deepEqual([...g.loadedKeys], ['system', 'patch', 'performance']);
  const patch = obj('patch');
  const api = objectApi(g, patch);
  const at = (l) => T.PATCH_BANKS.findIndex((b) => b.label === l);
  assert.deepEqual(T.PATCH_BANKS.map((b) => b.label), ['USER', 'PR-A', 'PR-B', 'PR-C', 'PR-D (GM)', 'PR-E', 'XP-A 1-128', 'XP-A 129-256', 'XP-B 1-128', 'XP-B 129-256']);
  assert.match(patch.slots.banks(ctx)[at('XP-A 1-128')][1], /Session/);
  assert.equal(patch.slots.names(at('XP-A 129-256'), ctx).length, 127);
  assert.equal(patch.name(await patch.slots.fetch(api, at('PR-E'), 0)).trim(), 'Echo Piano');
  assert.equal(patch.name(await patch.slots.fetch(api, at('XP-A 129-256'), 126)).trim(), 'DEMO Crowd');
  await assert.rejects(patch.slots.fetch(api, at('XP-A 129-256'), 127));
  api.quiet = true;
  await def.connectTasks[0].run(api);
  assert.deepEqual(host.device.value.jvBoards, [9, 5]);
  const perf = obj('performance');
  assert.equal(perf.slots.banks.length, 3);
  assert.equal(perf.name(await perf.slots.fetch(objectApi(g, perf), 1, 1)).trim(), 'Analectro');
  const rhythm = obj('rhythm');
  const rb = T.RHYTHM_BANKS.findIndex((b) => b.slot === 0);
  assert.equal(rhythm.name(await rhythm.slots.fetch(objectApi(g, rhythm), rb, 7)).trim(), 'Demo Drum');
  g.destroy();
});

test('every byte has a parameter in range; no card, PCM or performance numbers of a card are offered', () => {
  for (const [key, built] of OBJECTS) {
    assert.equal(built.size, { system: 102 + 17 * 12, patch: 74 + 4 * 129, performance: 66 + 16 * 25, rhythm: 12 + 64 * 58 }[key]);
    const seen = new Uint8Array(built.size);
    const d = obj(key).init();
    for (const p of built.params) {
      for (let i = 0; i < (p.nibbles || 1); i++) seen[p.offset + i]++;
      const q = { ...p, ...(p.dynamic?.(d, ctx) || {}) };
      const v = readParam(d, p);
      if (q.hidden) continue;
      assert.ok(v >= q.min && v <= q.max, `${p.section} ${q.label} ${v}`);
      if (q.options) assert.ok(q.options.some(([x]) => x === v), `${p.section} ${q.label} ${v} in its list`);
      assert.ok(!/JV-2080|CARD/.test(JSON.stringify([q.label, q.help, q.options])), `${q.label}: a text of the JV-2080`);
    }
    assert.ok(seen.every((n) => n === 1), key);
  }
  assert.deepEqual(['C3 assign', 'C3 output mode', 'C4 assign', 'C4 output mode'].map((l) => par(T.sysBuilt, 'common', l).offset), [0x62, 0x63, 0x64, 0x65]);
});

test('a new EFX type goes out with its first values; its parameters have their own ranges and texts', () => {
  const d = obj('patch').init();
  const type = par(T.patchBuilt, 'common', 'EFX type');
  writeParam(d, type, 18);
  type.after(d, 18, ctx);
  assert.deepEqual(Array.from(parseDt1(type.send(18, ctx, d), [0x6a]).data), [18, ...efxFirst(18)]);
  assert.deepEqual(Array.from(d.slice(12, 25)), [18, ...efxFirst(18)]);
  const one = par(T.patchBuilt, 'common', 'EFX parameter 1').dynamic(d, ctx);
  assert.deepEqual([one.max, one.format(0), one.format(125)], [125, '200', 'half']);
  d[12] = 23;
  assert.deepEqual(par(T.patchBuilt, 'common', 'EFX parameter 1').dynamic(d, ctx).options.map(([, l]) => l), ['ROOM1', 'ROOM2', 'STAGE1', 'STAGE2', 'HALL1', 'HALL2']);
});

test('files and translators: own data comes back whole; patches pass to the JV-2080 unchanged; imports go to the unit they fit', async () => {
  for (const [key, built] of OBJECTS) {
    const o = obj(key);
    const d = o.init();
    for (const p of built.params) if (p.group !== 'Name' && !/^EFX param/.test(p.label)) writeParam(d, p, p.max);
    const msgs = o.sendAll.build(d, ctx).map((m) => Uint8Array.from(m));
    assert.deepEqual(Array.from(o.fromSyx(msgs)), Array.from(d), key);
    assert.deepEqual(def.libraryItems(msgs).map((x) => x.object), [key]);
    if (o.toCommon) { const i = o.init(); assert.deepEqual(Array.from(o.fromCommon(o.toCommon(i), o.init()).data), Array.from(i), key); }
  }
  const patch = obj('patch');
  const other = jv2080.objects.find((o) => o.key === 'patch');
  const d = patch.init();
  patch.setName(d, 'Test Lead');
  writeParam(d, par(T.patchBuilt, 't0', 'Cutoff frequency'), 90);
  const c = patch.toCommon(d);
  assert.equal(c.extra.model, 'roland-jv1010');
  assert.deepEqual(Array.from(other.fromCommon(c, other.init()).data), Array.from(d));
  const { importSysex } = await import('../js/core/mainlib/importers.js');
  const { splitSysex } = await import('../js/core/midi/describe.js');
  const dump = (x, key) => { const o = x.objects.find((y) => y.key === key); return splitSysex(Uint8Array.from(o.toSyx(o.init(ctx), ctx))); };
  const device = async (msgs, opts) => [...new Set((await importSysex(msgs, opts)).patches.map((p) => p.device.id))].join();
  assert.equal(await device(dump(def, 'performance')), 'roland-jv1010');
  assert.equal(await device(dump(jv2080, 'performance')), 'roland-jv2080');
  assert.equal(await device(dump(def, 'patch')), 'roland-jv2080', 'the same on both');
  assert.equal(await device(dump(def, 'patch'), { device: 'roland-jv1010' }), 'roland-jv1010', 'chosen');
});
