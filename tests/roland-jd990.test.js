// The JD-990 editor with its simulator: connecting, modes, slots, files, translators, lists. What the unit itself does with the
// messages: tests/roland-jd990-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T, JD990_WAVES } from '../js/devices/defs/roland-jd990.js';
import { JD990_PATCHES, JD990_RHYTHMS } from '../js/devices/defs/roland-jd990-fw.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { parseDt1 } from '../js/core/midi/roland.js';
import { objectApi } from '../js/devices/generic/objects.js';
import { GenericContext } from '../js/devices/generic/module.js';

const obj = (k) => def.objects.find((o) => o.key === k);
const par = (built, section, label) => built.params.find((p) => p.section === section && p.label === label);
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const parse = (m) => parseDt1(m, [0x57], 4);

function context(simulate = def.simulate) {
  const errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 3000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'roland-jd990', model: 'JD-990', sysex: '41' }, { ...def, simulate });
  g.client.setSettings({ minGap: 1 }); g.renderStatus = () => {};
  return { g, errors };
}
const connected = async (g) => { const done = new Promise((r) => g.on('standard-loaded', r)); await g.connect(); await done; };

test('connecting reads the system, the patch and the internal names; every page reads, presets too', async () => {
  T.setPatchTarget('patch');
  const { g, errors } = context();
  await connected(g);
  assert.deepEqual(errors, []);
  assert.deepEqual([...g.loadedKeys], ['system', 'patch']);
  assert.equal(g.slotNames.patch.size, 64); assert.equal(g.slotNames.patch.get('0:0').trim(), 'Init');
  const api = objectApi(g, obj('patch')); const patch = obj('patch');
  assert.equal(patch.name(await patch.slots.fetch(api, 3, 1)).trim(), JD990_PATCHES[65]);
  await assert.rejects(patch.slots.fetch(api, 1, 0), /DATA card/);
  const perf = await obj('performance').fetch(objectApi(g, obj('performance')));
  assert.equal(perf.length, 144); assert.equal(g.ctx.data.system[0], 1, 'the mode the editor switched to');
  const list = par(T.perfBuilt, 'p0', 'Patch').dynamic(perf, g.ctx).options;
  assert.deepEqual([list[1][1], list[64][1], list[130][1]], [`I12 ${g.slotNames.patch.get('0:1').trim()}`, 'C11', `A13 ${JD990_PATCHES[2]}`]);
  await patch.fetch(api); assert.equal(patch.target.value(), 'p0', 'the patch page follows the unit');
  const rhythm = await obj('rhythm').slots.fetch(objectApi(g, obj('rhythm')), 2, 0);
  assert.equal(rhythm.length, 6524); assert.equal(obj('rhythm').name(rhythm).trim(), JD990_RHYTHMS[0]);
  patch.target.set('patch'); await patch.fetch(api); assert.equal(g.ctx.data.system[0], 0);
  g.destroy();
});

test('every byte has its parameter; ranges, defaults and lists', () => {
  // bytes the unit does not use: the last of a performance's common block, byte 11 of a part, for part 8 also 8-10; the sync slave of a key
  for (const [built, size, skip] of [[T.sysBuilt, 38, () => false], [T.patchBuilt, 486, () => false], [T.perfBuilt, 144, (i) => i === 47 || i >= 48 && ((i - 48) % 12 === 11 || i >= 140)], [T.rhythmBuilt, 6524, (i) => i >= 58 && (i - 58) % 106 === 19]]) {
    assert.equal(built.size, size);
    const seen = new Uint8Array(size);
    for (const p of built.params) for (let i = 0; i < (p.size || 1); i++) seen[p.offset + i] = 1;
    assert.deepEqual([...seen].map((x, i) => (x || skip(i) ? -1 : i)).filter((i) => i >= 0), []);
    assert.equal(new Set(built.params.map((p) => p.key)).size, built.params.length);
    const d = T.R.defaults(built);
    for (const p of built.params) { const v = readParam(d, p); assert.ok(v >= p.min && v <= p.max, `${p.label} ${v}`); if (p.options && p.label !== 'Patch') assert.equal(p.options.length, p.max - p.min + 1, `${p.label} list`); }
  }
  const d = T.initPatch(); const wave = par(T.patchBuilt, 't0', 'WG waveform');
  assert.equal(JD990_WAVES.length, 195); assert.equal(new Set(JD990_WAVES).size, 195);
  assert.equal(wave.dynamic(d, ctx).options.length, 195);
  assert.deepEqual(wave.dynamic(d, ctx).options[2], [2, '3 FAT Saw']);
  writeParam(d, par(T.patchBuilt, 't0', 'WG source'), 2); writeParam(d, wave, 200);
  assert.deepEqual([...d.slice(0x77, 0x79)], [1, 72], 'the number in two bytes of 7 bits');
  assert.equal(wave.dynamic(d, ctx).options.length, 256);
  assert.match(wave.dynamic(d, { settings: { jd990Board: 1 } }).options[0][1], /^1 \S/, 'the names of the board chosen');
  const reserve = T.initPerf(); for (let i = 0; i < 8; i++) reserve[0x11 + i] = 0; reserve[0x11] = 20;
  assert.deepEqual([par(T.perfBuilt, 'common', 'Part 1 voices').dynamic(reserve).max, par(T.perfBuilt, 'common', 'Part 2 voices').dynamic(reserve).max], [24, 4]);
  assert.equal(formatParam(par(T.sysBuilt, 'common', 'Master tune'), 0), '427.5Hz');
});

test('messages: what is being played, the memories, modes, program changes', () => {
  const patch = obj('patch'); const d = T.initPatch(); T.setPatchTarget('patch');
  const cut = par(T.patchBuilt, 't1', 'TVF cutoff freq'); writeParam(d, cut, 5);
  assert.deepEqual([...parse(cut.send(5, ctx, d)).addr, ...parse(cut.send(5, ctx, d)).data], [3, 0, 1, 0x6b, 5]);
  patch.target.set('p2');
  assert.deepEqual(parse(cut.send(5, ctx, d)).addr, [2, 2, 1, 0x6b]);
  assert.deepEqual(patch.sendAll.build(d, ctx).map((m) => parse(m).data.length), [256, 230], 'no mode change for a part');
  assert.deepEqual(Array.from(parse(patch.slots.recall(2, 3, ctx)[0]).data), [1, 3], 'part 3 plays A14');
  patch.target.set('patch');
  assert.deepEqual(patch.sendAll.build(d, ctx).map((m) => parse(m).data.length), [1, 256, 230]);
  assert.deepEqual(patch.slots.recall(3, 9, ctx).slice(1), [[0xb0, 0, 81], [0xc0, 73]]);
  assert.deepEqual(patch.slots.recall(0, 9, ctx).slice(1), [[0xb0, 0, 80], [0xc0, 9]]);
  assert.deepEqual(patch.slots.store(1, 63, ctx, d).map((m) => parse(m).addr), [[10, 63, 0, 0], [10, 63, 2, 0]]);
  assert.equal(patch.slots.slotLabel(3, 63), 'B88');
  assert.deepEqual([0, 1, 2, 3].map((b) => patch.slots.writable(b)), [true, true, false, false]);
  const kit = obj('rhythm').slots.store(0, 0, ctx, T.initRhythm()).map((m) => parse(m).data.length);
  assert.deepEqual([kit.length, kit[0], new Set(kit.slice(1))], [62, 58, new Set([106])], 'no message across the common block');
  const sys = T.R.defaults(T.sysBuilt); const msgs = obj('system').sendAll.build(sys, ctx);
  assert.deepEqual([msgs.length, parse(msgs[0]).addr[3], parse(msgs[0]).data.length], [1, 1, 37], 'the mode is left alone');
  assert.equal(def.gapAfter(patch.sendAll.build(d, ctx)[0]), 300); assert.equal(def.gapAfter(msgs[0]), 0);
  const off = { ...ctx, data: { system: Uint8Array.from(sys) }, loaded: new Set(['system']) }; off.data.system[0x11] = 16;
  assert.equal(obj('performance').slots.recall(0, 0, off), null); assert.match(obj('performance').slots.note(0, off), /OFF/);
});

test('files: each object goes out and comes back whole, from any copy of it', () => {
  T.setPatchTarget('patch');
  for (const [key, built, init] of [['system', T.sysBuilt, () => T.R.defaults(T.sysBuilt)], ['patch', T.patchBuilt, T.initPatch], ['performance', T.perfBuilt, T.initPerf], ['rhythm', T.rhythmBuilt, T.initRhythm]]) {
    const o = obj(key); const d = init();
    for (const p of built.params) if (p.group !== 'Name') writeParam(d, p, p.max);
    for (const bytes of [o.toSyx(d, ctx), ...(o.slots ? [o.slots.store(0, 0, ctx, d).flat(), o.slots.store(1, 0, ctx, d).flat()] : [])]) {
      const list = split(bytes);
      assert.deepEqual(Array.from(o.fromSyx(list)), Array.from(d), key);
      assert.deepEqual(def.libraryItems(list).map((x) => x.object), [key]);
      assert.ok(list.every((m) => def.recognise(m)));
    }
  }
  assert.equal(obj('patch').fromSyx(split(obj('system').toSyx(T.R.defaults(T.sysBuilt), ctx))), null);
  function split(b) { const out = []; let at = 0; b.forEach((x, i) => { if (x === 0xf7) { out.push(Uint8Array.from(b.slice(at, i + 1))); at = i + 1; } }); return out; }
});

test('translators: own data comes back exactly; a plain sound lands on the tones; the round trip is stable', () => {
  const patch = obj('patch'); const d = T.initPatch();
  const set = (l, v, s = 't0') => writeParam(d, par(T.patchBuilt, s, l), v);
  patch.setName(d, 'Test Lead'); set('TVF cutoff freq', 70); set('WG pitch coarse', 36); set('Tone B', 1, 'common'); set('WG waveform', JD990_WAVES.indexOf('Kalimba'), 't1'); set('LFO1 waveform', 7); set('LFO1 rate', 33); set('Chorus', 1, 'effects');
  const c = patch.toCommon(d);
  assert.deepEqual([c.osc.length, c.osc[0].wave, c.osc[0].coarse, c.osc[1].wave, c.filter.type], [2, 'saw', -12, 'rom:Kalimba', 'lpf']);
  assert.deepEqual(Array.from(patch.fromCommon(c, patch.init()).data), Array.from(d));
  const { extra, ...plain } = c; assert.equal(extra.family, 'roland-jd990');
  const c2 = patch.toCommon(patch.fromCommon(plain, patch.init()).data);
  assert.deepEqual([c2.osc, c2.filter, c2.lfo, c2.amp], [c.osc, c.filter, c.lfo, c.amp]);
  const five = patch.fromCommon({ osc: Array.from({ length: 5 }, () => ({ wave: 'supersaw' })) }, patch.init());
  assert.match(five.report.dropped.join(), /beyond the 4 tones/);
  const perf = obj('performance'); const p = perf.init(); const pc = perf.toCommon(p);
  assert.equal(pc.parts.length, 8); assert.deepEqual(Array.from(perf.fromCommon(pc, perf.init()).data), Array.from(p));
  const nine = perf.fromCommon({ kind: 'performance', keyMode: 'multi', parts: Array.from({ length: 9 }, (_, i) => ({ channel: i, level: 0.5, rhythm: i === 3 })) }, perf.init());
  assert.equal(readParam(nine.data, par(T.perfBuilt, 'p7', 'Rx channel')), 3, 'the rhythm part goes to part 8');
  assert.match(nine.report.dropped.join(), /Part 9/);
  const rhythm = obj('rhythm'); const s = rhythm.init();
  assert.deepEqual(Array.from(rhythm.fromCommon(rhythm.toCommon(s), rhythm.init()).data), Array.from(s));
  const drum = rhythm.fromCommon({ kind: 'rhythm', notes: [{ note: 36, wave: 'rom:Cowbell', level: 1 }, { note: 20, wave: 'noise' }] }, rhythm.init());
  assert.equal(readParam(drum.data, par(T.rhythmBuilt, 'k36', 'WG waveform')), JD990_WAVES.indexOf('Cowbell'));
  assert.match(drum.report.dropped.join(), /Key 20/);
});
