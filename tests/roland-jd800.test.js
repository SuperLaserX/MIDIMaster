// The JD-800 editor with its simulator: connecting, slots, files, translators, lists. What the unit itself does with the
// messages: tests/roland-jd800-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-jd800.js';
import { JD800_WAVES } from '../js/devices/defs/roland-jd800-fw.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { parseDt1 } from '../js/core/midi/roland.js';
import { objectApi } from '../js/devices/generic/objects.js';
import { GenericContext } from '../js/devices/generic/module.js';

const obj = (k) => def.objects.find((o) => o.key === k);
const par = (built, section, label) => built.params.find((p) => p.section === section && p.label === label);
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const parse = (m) => parseDt1(m, [0x3d], 3);

function context(simulate = def.simulate) {
  const errors = [];
  const host = {
    demo: true, transport: null, useTransport(tr) { this.transport = tr; },
    settings: { on: () => () => {}, value: { midi: { sysexGap: 0, replyTimeout: 400, bytesPerSecond: 3000 } } },
    device: { value: {}, update(v) { Object.assign(this.value, v); } },
    setBusy() {}, error: (e) => errors.push(e), setStatus() {}, setOnline() {}, connectPorts: async () => {}, shell: { real: {} },
  };
  const g = new GenericContext(host, { id: 'roland-jd800', model: 'JD-800', sysex: '41' }, { ...def, simulate });
  g.client.setSettings({ minGap: 1 }); g.renderStatus = () => {};
  return { g, errors };
}

test('connecting reads the system, the patch and the internal names; every page reads; slots edit and store', async () => {
  T.setPatchTarget('single');
  const { g, errors } = context();
  const done = new Promise((r) => g.on('standard-loaded', r));
  await g.connect(); await done;
  assert.deepEqual(errors, []);
  assert.deepEqual([...g.loadedKeys], ['system', 'patch']);
  assert.equal(g.slotNames.patch.get('0:0').trim(), 'Init');
  assert.equal(g.slotNames.patch.size, 64);
  const multi = await obj('multi').fetch(objectApi(g, obj('multi')));
  assert.deepEqual([0, 1, 2, 3, 4].map((n) => readParam(multi, par(T.multiBuilt, `p${n}`, 'Patch'))), [0, 1, 2, 3, 4]);
  const list = par(T.multiBuilt, 'p0', 'Patch').dynamic(multi, g.ctx).options;
  assert.deepEqual([list.length, list[1][1], list[64][1], list[128][1]], [129, `I-12 ${g.slotNames.patch.get('0:1').trim()}`, 'C-11', 'Not known']);
  const api = objectApi(g, obj('patch'));
  await assert.rejects(obj('patch').slots.fetch(api, 1, 0), /DATA card/);
  assert.equal((await obj('special').fetch(objectApi(g, obj('special')))).length, 10 + 61 * 88);
  g.destroy();
});

test('the unit in the other mode: the patch page follows it, the MULTI pages say what to press', async () => {
  T.setPatchTarget('single');
  let { g } = context(() => T.simulate({ mode: 'multi' }));
  await g.connect(); await new Promise((r) => { if (g.loadedKeys.has('patch')) r(); else g.on('standard-loaded', r); });
  assert.equal(obj('patch').target.value(), 'p0');
  assert.equal(par(T.patchBuilt, 'effects', 'Chorus').dynamic().hidden, true, 'a part\'s patch has no effects');
  g.destroy();
  ({ g } = context(() => T.simulate({ mode: 'single' })));
  await g.connect();
  await assert.rejects(obj('multi').fetch(objectApi(g, obj('multi'))), /press MULTI/);
  g.destroy();
  T.setPatchTarget('single');
});

test('every byte has its parameter; ranges, defaults and lists', () => {
  const unused = new Set([0x31, 0x5f]); // the receiver keeps only 0 there
  for (const [built, size, skip] of [[T.sysBuilt, 25, () => false], [T.patchBuilt, 0x180, (i) => unused.has(i)], [T.multiBuilt, 39, (i) => i === 33], [T.specialBuilt, 5378, (i) => i >= 10 && (i - 10) % 88 === 15]]) {
    assert.equal(built.size, size);
    const seen = new Uint8Array(size);
    for (const p of built.params) for (let i = 0; i < (p.size || 1); i++) seen[p.offset + i] = 1;
    assert.deepEqual([...seen].map((x, i) => (x || skip(i) ? -1 : i)).filter((i) => i >= 0), []);
    assert.equal(new Set(built.params.map((p) => p.key)).size, built.params.length);
    const d = T.R.defaults(built);
    for (const p of built.params) { const v = readParam(d, p); assert.ok(v >= p.min && v <= p.max, `${p.label} ${v}`); if (p.options) assert.equal(p.options.length, p.max - p.min + 1, `${p.label} list`); }
  }
  const d = T.initPatch(); const wave = par(T.patchBuilt, 't0', 'WG waveform');
  assert.equal(wave.dynamic(d, ctx).options.length, 108);
  assert.deepEqual(wave.dynamic(d, ctx).options[2], [2, '003 FAT Saw']);
  writeParam(d, par(T.patchBuilt, 't0', 'WG source'), 1); writeParam(d, wave, 200);
  assert.deepEqual([...d.slice(0x6f, 0x71)], [1, 72], 'the number in two bytes of 7 bits');
  assert.equal(wave.dynamic(d, ctx).options.length, 255);
  const tune = par(T.sysBuilt, 'common', 'Master tune'); // as the LCD showed them
  assert.deepEqual([0, 1, 12, 50, 51, 99, 100].map((v) => formatParam(tune, v)), ['427.5Hz', '427.7Hz', '430.4Hz', '440.0Hz', '440.3Hz', '452.6Hz', '452.9Hz']);
});

test('messages: the copies being edited, the memories, program changes', () => {
  const patch = obj('patch'); const d = T.initPatch();
  const cut = par(T.patchBuilt, 't1', 'TVF cutoff freq');
  assert.deepEqual(cut.send(0, ctx, d), [0xf0, 0x41, 0x10, 0x3d, 0x12, 0, 1, 0x4d, 100, 0x4e, 0xf7]);
  patch.target.set('p2');
  assert.deepEqual(parse(cut.send(0, ctx, d)).addr, [0, 0x16, 0x43]);
  assert.deepEqual(par(T.patchBuilt, 'effects', 'Chorus').send(1, ctx, d), []);
  assert.deepEqual(patch.sendAll.build(d, ctx).map((m) => parse(m).data.length), [0x32, 256, 32]);
  assert.deepEqual(patch.slots.recall(1, 2, ctx), [0xc2, 66], 'part 3 on channel 3');
  patch.target.set('single');
  assert.deepEqual(patch.slots.recall(0, 9, ctx), [0xc0, 9]);
  assert.deepEqual(patch.slots.store(0, 63, ctx, d).map((m) => parse(m).addr), [[6, 0x3d, 0], [6, 0x3f, 0]]);
  assert.equal(patch.slots.slotLabel(1, 63), 'C-88');
  const tone = par(T.patchBuilt, 'common', 'Tone C'); writeParam(d, tone, 1);
  assert.equal(parse(tone.send(1, ctx, d)).data[0], 5, 'four switches in a byte');
  const m = T.initMulti(); const pick = par(T.multiBuilt, 'p4', 'Patch'); writeParam(m, pick, 70);
  assert.deepEqual(pick.send(70, ctx, m), [0xc4, 70]);
  assert.equal(obj('multi').sendAll.build(m, ctx).length, 1, 'the patch choice is not part of the setup');
});

test('Show a text: one message of two lines of 22 characters, nothing without a text', async () => {
  const show = obj('system').actions.find((a) => a.label === 'Show a text');
  const run = async (r) => { const sent = []; await show.run({ ctx, send: (m) => sent.push(m), form: async () => r }); return sent; };
  assert.deepEqual([await run(null), await run({ a: '', b: ' ' })], [[], []]);
  const [m] = await run({ a: 'Hello \u00e9 and much more than 22', b: 'two' }), p = parse(m);
  assert.deepEqual(p.addr, [7, 0, 0]);
  assert.equal(String.fromCharCode(...p.data), `Hello   and much more ${'two'.padEnd(22)}`);
});

test('files: each object goes out and comes back whole, from any copy of it', () => {
  for (const [key, built, init] of [['system', T.sysBuilt, () => T.R.defaults(T.sysBuilt)], ['patch', T.patchBuilt, T.initPatch], ['multi', T.multiBuilt, T.initMulti], ['special', T.specialBuilt, T.initSpecial]]) {
    const o = obj(key); const d = init();
    for (const p of built.params) if (p.group !== 'Name' && p.label !== 'Patch') writeParam(d, p, p.max);
    for (const msgs of [o.sendAll.build(d, ctx), o.toSyx(d, ctx), ...(o.slots ? [o.slots.store(0, 0, ctx, d)] : [])]) {
      const flat = Array.isArray(msgs[0]) ? msgs : [msgs];
      const list = flat.length === 1 && typeof flat[0][0] === 'number' ? split(flat[0]) : flat.map((m) => Uint8Array.from(m));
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
  patch.setName(d, 'Test Lead'); set('TVF cutoff freq', 70); set('WG pitch coarse', 36); set('Tone B', 1, 'common'); set('WG waveform', JD800_WAVES.indexOf('Kalimba'), 't1'); set('LFO1 rate', 33); set('Chorus', 1, 'effects');
  const c = patch.toCommon(d);
  assert.deepEqual([c.osc.length, c.osc[0].wave, c.osc[0].coarse, c.osc[1].wave, c.filter.type], [2, 'saw', -12, 'rom:Kalimba', 'lpf']);
  assert.deepEqual(Array.from(patch.fromCommon(c, patch.init()).data), Array.from(d));
  const { extra, ...plain } = c;
  assert.equal(extra.family, 'roland-jd800');
  const back = patch.fromCommon(plain, patch.init()); const c2 = patch.toCommon(back.data);
  assert.deepEqual([c2.osc, c2.filter, c2.lfo, c2.amp], [c.osc, c.filter, c.lfo, c.amp]);
  assert.ok(Math.abs(c2.effects.chorus.level - c.effects.chorus.level) < 0.01);
  const five = patch.fromCommon({ osc: Array.from({ length: 5 }, () => ({ wave: 'supersaw' })), effects: { modulation: { type: 'Phaser', level: 0.5 } } }, patch.init());
  assert.match(five.report.dropped.join(), /beyond the 4 tones/); assert.ok(five.choices.length);
  assert.equal(readParam(five.data, par(T.patchBuilt, 'effects', 'Phaser')), 1);
  const multi = obj('multi'); const m = T.initMulti(); const mc = multi.toCommon(m);
  assert.equal(mc.parts.length, 6);
  assert.deepEqual(Array.from(multi.fromCommon(mc, multi.init()).data), Array.from(m));
  const seven = multi.fromCommon({ kind: 'performance', keyMode: 'multi', parts: Array.from({ length: 7 }, (_, i) => ({ channel: i, level: 0.5, rhythm: i === 3 })) }, multi.init());
  assert.equal(readParam(seven.data, par(T.multiBuilt, 'ps', 'Rx channel')), 3, 'the rhythm part goes to the special part');
  assert.match(seven.report.dropped.join(), /Part 7/);
  const special = obj('special'); const s = special.init();
  assert.deepEqual(Array.from(special.fromCommon(special.toCommon(s), special.init()).data), Array.from(s));
  const drum = special.fromCommon({ kind: 'rhythm', notes: [{ note: 36, wave: 'rom:Cowbell', level: 1 }, { note: 20, wave: 'noise' }] }, special.init());
  assert.equal(readParam(drum.data, par(T.specialBuilt, 'k36', 'WG waveform')), JD800_WAVES.indexOf('Cowbell'));
  assert.match(drum.report.dropped.join(), /Key 20/);
});
