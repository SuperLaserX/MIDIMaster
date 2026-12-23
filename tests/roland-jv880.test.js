// The JV-880 editor with its simulator: connecting, slots, files, translators, lists. What the unit itself does with the
// messages: tests/roland-jv880-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-jv880.js';
import { JV880_WAVES, JV880_PATCHES } from '../js/devices/defs/roland-jv880-fw.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { parseDt1 } from '../js/core/midi/roland.js';

const obj = (k) => def.objects.find((o) => o.key === k);
const par = (built, section, label) => built.params.find((p) => p.section === section && p.label === label);
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };

async function context() {
  const { GenericContext } = await import('../js/devices/generic/module.js');
  const errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 3000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'roland-jv880', model: 'JV-880', sysex: '41' }, def);
  g.client.setSettings({ minGap: 1 }); g.client.gapAfterFn = null;
  g.renderStatus = () => {};
  return { g, errors };
}

test('connecting reads the system, patch and performance and the internal names; slots play, edit and store', async () => {
  const { objectApi } = await import('../js/devices/generic/objects.js');
  const { g, errors } = await context();
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect();
  await done;
  assert.deepEqual(errors, []);
  assert.deepEqual([...g.loadedKeys], ['system', 'patch', 'performance']);
  assert.equal(g.slotNames.patch.get('0:0').trim(), 'JV Strings');
  assert.equal(g.slotNames.patch.get('0:63').trim(), 'REVERSE MAD');
  assert.equal(g.slotNames.performance.get('0:15').trim(), 'TUTORIAL');
  const patch = obj('patch');
  const api = objectApi(g, patch);
  assert.equal(patch.name(await patch.slots.fetch(api, 2, 0)).trim(), 'A.Piano 1');
  assert.equal(patch.name(await patch.slots.fetch(api, 0, 7)).trim(), 'DooWah Diddy');
  const perf = obj('performance');
  assert.equal(perf.name(await perf.slots.fetch(objectApi(g, perf), 3, 9)).trim(), 'Introduction');
  const d = await obj('rhythm').slots.fetch(objectApi(g, obj('rhythm')), 2, 0);
  assert.equal(d.length, 61 * 52);
  await assert.rejects(patch.slots.fetchName(api, 1, 0), /data card/);
  g.destroy();
});

test('every byte has its parameter; ranges, defaults and lists', () => {
  for (const [built, size] of [[T.sysBuilt, 144], [T.patchBuilt, 34 + 4 * 116], [T.perfBuilt, 31 + 8 * 35], [T.rhythmBuilt, 61 * 52]]) {
    assert.equal(built.size, size);
    const seen = new Uint8Array(size);
    for (const p of built.params) for (let i = 0; i < (p.nibbles || 1); i++) seen[p.offset + i]++;
    assert.ok(seen.every((n) => n === 1));
    assert.equal(new Set(built.params.map((p) => p.key)).size, built.params.length);
    const d = T.R.defaults(built);
    for (const p of built.params) { const v = readParam(d, p); assert.ok(v >= p.min && v <= p.max, `${p.label} ${v}`); if (p.options) assert.ok(p.options.every(([x]) => x >= p.min && x <= p.max) && p.options.length === p.max - p.min + 1, `${p.label} list`); }
  }
  const d = T.initPatch();
  const wave = par(T.patchBuilt, 't0', 'Wave');
  assert.equal(wave.dynamic(d, ctx).options.length, 129);
  assert.deepEqual(wave.dynamic(d, ctx).options[0], [0, '01 Ac Piano 1']);
  writeParam(d, par(T.patchBuilt, 't0', 'Wave group'), 1);
  assert.equal(wave.dynamic(d, ctx).options.length, 255, 'no board chosen: numbers');
  assert.deepEqual(wave.dynamic(d, { settings: { jv880Board: 4 } }).options[2], [2, '03 Sys700 Saw'], 'as the LCD shows with that board in the unit');
  const number = par(T.perfBuilt, 'p0', 'Patch').dynamic(null, { names: { patch: new Map([['0:4', 'SA Rhodes !!']]) } }).options;
  assert.deepEqual([number[4], number[64], number[128], number[255]], [[4, 'I05 SA Rhodes !!'], [64, 'C01'], [128, 'A01 A.Piano 1'], [255, `B64 ${JV880_PATCHES.B[63]}`]]);
  assert.deepEqual(par(T.perfBuilt, 'p7', 'Patch').dynamic(null, ctx).options.map(([, l]) => l), ['INT', 'CARD', 'PRESET A', 'PRESET B']);
  // limits the unit enforces between two values
  const p = T.initPerformance();
  writeParam(p, par(T.perfBuilt, 'common', 'Voice reserve part 1'), 20);
  assert.equal(par(T.perfBuilt, 'common', 'Voice reserve part 2').dynamic(p).max, 8);
});

test('messages: addresses of the live copies and the memories; program changes as the unit numbers them', () => {
  const patch = obj('patch');
  const cut = par(T.patchBuilt, 't1', 'TVF cutoff freq');
  const d = T.initPatch();
  assert.deepEqual(parseDt1(cut.send(0, ctx, d), [0x46]).addr, [0, 8, 0x29, 0x4a]);
  patch.target.set('p6');
  assert.deepEqual(parseDt1(cut.send(0, ctx, d), [0x46]).addr, [0, 6, 0x29, 0x4a]);
  patch.target.set('patch');
  assert.deepEqual(patch.slots.store(0, 63, ctx, d).map((m) => parseDt1(m, [0x46]).addr[1]), [0x7f, 0x7f, 0x7f, 0x7f, 0x7f]);
  assert.deepEqual(parseDt1(obj('rhythm').slots.store(1, 0, ctx, T.R.defaults(T.rhythmBuilt)).at(-1), [0x46]).addr, [2, 0x7f, 0x7c, 0]);
  assert.deepEqual([T.select(2, 0, 5), T.select(2, 1, 5), T.select(2, 2, 5), T.select(2, 3, 5)], [[[0xb2, 0, 80], [0xc2, 5]], [[0xb2, 0, 80], [0xc2, 69]], [[0xb2, 0, 81], [0xc2, 5]], [[0xb2, 0, 81], [0xc2, 69]]]);
  const kit = obj('performance').multi;
  const f = T.initPerformance();
  assert.deepEqual(Array.from(parseDt1(kit.setDrumKit(7, kit.drumKits(ctx)[3], f, ctx), [0x46]).data), [12, 0]);
  assert.equal(readParam(f, par(T.perfBuilt, 'p7', 'Patch')), 192);
  assert.equal(obj('patch').nameField.length, 12);
});

test('files: each object goes out and comes back whole, from any copy of it', () => {
  for (const [key, built, init] of [['system', T.sysBuilt], ['patch', T.patchBuilt, T.initPatch], ['performance', T.perfBuilt, T.initPerformance], ['rhythm', T.rhythmBuilt]]) {
    const o = obj(key);
    const d = (init || (() => T.R.defaults(built)))();
    for (const p of built.params) if (p.group !== 'Name') writeParam(d, p, p.max);
    for (const msgs of [o.sendAll.build(d, ctx), ...(o.slots ? [o.slots.store(0, 0, ctx, d), o.slots.store(1, 0, ctx, d)] : [])]) {
      assert.deepEqual(Array.from(o.fromSyx(msgs.map((m) => Uint8Array.from(m)))), Array.from(d), key);
      const items = def.libraryItems(msgs.map((m) => Uint8Array.from(m)));
      assert.deepEqual(items.map((x) => x.object), [key]);
      assert.ok(msgs.every((m) => def.recognise(Uint8Array.from(m))));
    }
  }
  assert.equal(obj('patch').fromSyx([Uint8Array.from(obj('system').toSyx(T.R.defaults(T.sysBuilt), ctx))]), null);
});

test('translators: own data comes back exactly; a plain sound lands on the tones; the round trip is stable', () => {
  const patch = obj('patch');
  const d = T.initPatch();
  const set = (l, v, s = 't0') => writeParam(d, par(T.patchBuilt, s, l), v);
  patch.setName(d, 'Test Lead');
  set('Wave', JV880_WAVES.indexOf('Synth Saw 1')); set('TVF type', 1); set('TVF cutoff freq', 90); set('Pitch coarse', 52); set('Tone switch', 1, 't1'); set('Wave', 6, 't1'); set('LFO1 rate', 33);
  const c = patch.toCommon(d);
  assert.equal(c.osc.length, 2);
  assert.deepEqual([c.osc[0].wave, c.osc[0].coarse, c.osc[1].wave, c.filter.type], ['saw', -12, 'rom:Organ 1', 'lpf']);
  const same = patch.fromCommon(c, patch.init());
  assert.deepEqual(Array.from(same.data), Array.from(d));
  const { extra, ...plain } = c;
  assert.equal(extra.family, 'roland-jv80');
  const back = patch.fromCommon(plain, patch.init());
  const c2 = patch.toCommon(back.data);
  assert.deepEqual([c2.osc.map((o) => o.wave), c2.filter.cutoff.toFixed(2), c2.lfo[0].rate.toFixed(2)], [c.osc.map((o) => o.wave), c.filter.cutoff.toFixed(2), c.lfo[0].rate.toFixed(2)]);
  for (const p of T.patchBuilt.params) { const v = readParam(back.data, p); assert.ok(v >= p.min && v <= p.max, p.label); }
  const five = patch.fromCommon({ osc: Array.from({ length: 5 }, () => ({ wave: 'supersaw' })), effects: { delay: { level: 1, type: 'mono' } } }, patch.init());
  assert.match(five.report.dropped.join(), /beyond the 4 tones/);
  assert.ok(five.choices.length);
  const perf = obj('performance');
  const f = T.initPerformance();
  const pc = perf.toCommon(f);
  assert.equal(pc.parts.length, 8);
  assert.deepEqual(Array.from(perf.fromCommon(pc, perf.init()).data), Array.from(f));
  const pr = perf.fromCommon({ kind: 'performance', keyMode: 'multi', parts: Array.from({ length: 9 }, (_, i) => ({ channel: i, level: 0.5, rhythm: i === 3 })) }, perf.init());
  assert.equal(readParam(pr.data, par(T.perfBuilt, 'p7', 'Rx channel')), 3, 'the rhythm part goes to part 8');
  assert.match(pr.report.dropped.join(), /Part 9/);
  const rhythm = obj('rhythm');
  const r = rhythm.toCommon(rhythm.init());
  assert.equal(r.notes.length, 61);
  assert.deepEqual(Array.from(rhythm.fromCommon(r, rhythm.init()).data), Array.from(rhythm.init()));
  const drum = rhythm.fromCommon({ kind: 'rhythm', notes: [{ note: 36, wave: 'rom:Verb Kick', level: 1 }, { note: 20, wave: 'noise' }] }, rhythm.init());
  assert.equal(readParam(drum.data, par(T.rhythmBuilt, 'k36', 'Wave')), JV880_WAVES.indexOf('Verb Kick'));
  assert.match(drum.report.dropped.join(), /Key 20/);
});
