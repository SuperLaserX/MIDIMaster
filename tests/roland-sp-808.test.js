// Roland SP-808 and SP-808EX (js/devices/defs/roland-sp808-*.js): the definitions, the effect patch page, the messages, the demo
// unit, the translator. tests/roland-sp-808-emu.test.js and -disk.test.js check them against the units' own systems.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, writeShown, formatParam } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';
import { deviceFamily } from '../js/devices/families.js';
import sp from '../js/devices/defs/roland-sp-808.js';
import ex from '../js/devices/defs/roland-sp-808ex.js';
import { convert, nameOf } from '../js/devices/defs/roland-sp808-patch.js';
import { places, openFor } from '../js/devices/defs/roland-sp808-disk-page.js';
import { emptyDisk, demoDisk } from '../js/devices/defs/roland-sp808-demo.js';
import { openDisk, EffectFile } from '../js/devices/defs/roland-sp808-disk.js';
import { installFakeDom, settle } from './helpers/fakedom.js';

const DEFS = [['sp-808', sp], ['sp-808ex', ex]], obj = (d, k) => d.objects.find((o) => o.key === k);
const shown = (o, d) => o.params.map((p) => ({ ...p, ...p.dynamic?.(d) })).filter((p) => !p.hidden);

for (const [model, def] of DEFS) test(`${model}: every algorithm shows its own settings only`, () => {
  const { M } = def._test, o = obj(def, 'patch'), d = o.init(); assert.equal(M.layout.length, model === 'sp-808' ? 20 : 25);
  M.layout.forEach((a, n) => {
    const p = M.by.get('algorithm'); writeParam(d, p, n); p.after(d); const own = shown(o, d).filter((q) => q.section === 'Effect' && q.group !== 'Patch'), sync = a.params.filter((q) => q.kind === 'sync').length;
    const switches = a.blocks.filter((b) => !b.from && ![23, 24, 25, 26, 27, 35, 36, 37, 46].includes(b.block.n)).length, order = a.params.filter((q) => q.label === 'L-R Order').length, drive = a.blocks.some((b) => b.block.n === 43) ? 3 : 0;
    assert.equal(own.length, a.params.length + switches - order - drive, a.name); assert.ok(own.every((q) => q.help), a.name);
    for (const q of own) if (q.default !== undefined) assert.equal(readParam(d, q), q.default, `${a.name} ${q.label}`);
    assert.deepEqual(M.tidyPatch(d), d); if (sync) { const s = own.find((q) => /Sync$/.test(q.label)); writeParam(d, s, 5); assert.ok(shown(o, d).length <= own.length + 40); }
  });
  for (const q of shown(o, d)) { const lo = q.options ? q.options[0][0] : q.min, hi = q.options ? q.options.at(-1)[0] : q.max; for (const v of [lo, hi]) assert.ok(formatParam(q, v), q.label); }
});

test('the knobs and the step modulator name their setting', () => {
  const { M } = sp._test, o = obj(sp, 'patch'), d = M.init(5, 'DELAY'), c = M.by.get('c0'), view = (k) => ({ ...M.by.get(k), ...M.by.get(k).dynamic?.(d) });
  assert.equal(formatParam(view('c0'), readParam(d, c)), 'EZ Delay: Time'); assert.equal(formatParam(view('c0v1'), readParam(d, view('c0v1'))), '1200 ms');
  writeParam(d, view('c0'), 5); c.after(d, 5); assert.deepEqual(['c0v0', 'c0v1'].map((k) => formatParam(view(k), readParam(d, view(k)))), ['OFF', '1 bar']);
  writeParam(d, view('c0'), -1); assert.ok(view('c0v0').hidden); assert.ok(view('a5b0p3').hidden); writeShown(d, M.by.get('a5b0p5'), 4); assert.ok(!view('a5b0p3').hidden && view('a5b0p1').hidden);
  const s = M.init(19, 'SYNTH'); writeParam(s, M.by.get('c6'), 2); s[69] = 60; s[68] = 1; const step = { ...M.by.get('step2'), ...M.by.get('step2').dynamic(s) }; assert.equal(step.format(60), 'C4'); assert.equal(step.format(1), 'TIE');
  assert.equal(formatParam(M.by.get('bpm'), 0), 'SONG'); assert.equal(formatParam(M.by.get('bpm'), 1), '20.0'); assert.equal(formatParam(M.by.get('bpm'), 4801), '500.0'); assert.equal(M.by.get('bpm').parse('120'), 1001);
  assert.equal(o.name(o.nameField.set(d, 'Hello World')), 'Hello Worl');
});

test('messages: the mixer, the patches and the pad banks', () => {
  for (const [model, def] of DEFS) {
    const o = obj(def, 'control'), { T, patchOptions } = def._test, sim = def.simulate({ channel: 4 }), d = T.init(), ctx = { channel: 4 };
    const go = (k, v) => { const p = T.by.get(k); writeParam(d, p, v); const out = o.sendParam(p, v, d, ctx), l = Array.isArray(out[0]) ? out : [out]; l.forEach((m) => sim.handle(m)); return l; };
    assert.deepEqual(go('s0level', 90), [[0xba, 7, 90]]); assert.deepEqual(go('s2fx', 12), [[0xbc, 91, 12]]); assert.deepEqual(go('s6balance', 5), [[0xb4, 10, 5]]); assert.equal(sim.state.mixer.s6balance, 5);
    assert.deepEqual(go('patch', 128 + 4), [[0xba, 0, model === 'sp-808' ? 64 : 1], [0xca, 4]]); assert.deepEqual(sim.state.patch, { set: model === 'sp-808' ? 64 : 1, program: 4 });
    go('patch', patchOptions.at(-1)[0]); assert.deepEqual(sim.state.patch, { set: 'master', program: 1 }); go('bank', 63); assert.equal(sim.state.bank, 63);
    assert.ok(def.gapAfter([0xca, 1]) > 0); assert.equal(o.sendAll.build(d, ctx).length, 25); assert.equal(o.sendAll.memory, false);
    const r = o.receive([0xba, 7, 3], d, ctx); assert.equal(readParam(r, T.by.get('s0level')), 3); assert.equal(o.receive([0xb7, 7, 3], d, ctx), null); assert.equal(def.describe([0xbf, 92, 7]), `${model.toUpperCase()} MIC/LINE AUX Send: 7`);
    if (model === 'sp-808ex') { go('fxch', 2); assert.deepEqual(go('k80', 9), [[0xb2, 80, 9]]); }
  }
});

test('translator, files, the two models', () => {
  for (const [model, def] of DEFS) {
    const o = obj(def, 'patch'), { M } = def._test, d = M.init(3, 'ROOM'), c = o.toCommon(d); assert.ok(generatorOf(o)); assert.deepEqual(o.fromCommon(c, o.init()).data, d); assert.equal(c.effects.reverb.type, 'Reverb+Gate');
    const far = o.fromCommon({ ...c, extra: {} }, o.init()); assert.equal(far.data[1], 3); assert.ok(far.report.approximated.length); assert.equal(nameOf(far.data), 'ROOM');
    assert.ok(o.fromCommon({ model: 1, kind: 'patch' }, o.init()).report.dropped.length); assert.equal(deviceFamily({ id: `roland-${model}`, maker: 'Roland', type: 'smp' })?.key ?? deviceFamily({ id: `roland-${model}`, maker: 'Roland', type: 'smp' }), 'groovebox');
    const f = def.files[0], file = new Uint8Array(25600); for (let i = 0; i < 100; i++) file.set(M.init(i % 20, i ? `P ${i}` : 'SYSPATCH00'), 256 * i); assert.ok(f.identify(file, 'EFFECT__.VS2')); assert.equal(f.identify(new Uint8Array(3), 'x'), null); assert.equal(f.patches(file, 'EFFECT__.VS2').length, 99);
  }
  const { M } = ex._test, synth = M.init(19, 'SY'), five = synth.subarray(2 * 116, 2 * 121); assert.ok(five.some(Boolean)); writeParam(synth, M.by.get('c3'), 68); const back = convert(synth, 'sp-808ex', 'sp-808'); assert.ok(sp._test.M.isPatch(back)); assert.deepEqual(sp._test.M.tidyPatch(back), back); assert.equal(readParam(back, sp._test.M.by.get('c3')), -1);
  assert.equal(convert(M.init(22, 'V'), 'sp-808ex', 'sp-808'), null); assert.ok(obj(sp, 'patch').fromCommon(obj(ex, 'patch').toCommon(M.init(24, 'V')), obj(sp, 'patch').init()).data.length === 256);
});

test('Put into the disk writes the open disk', async () => {
  const o = obj(ex, 'patch'), a = o.actions[0], g = {}; assert.match(a.disabled(g), /Open a disk image/);
  const d = await openDisk(emptyDisk({ ex: true }), 'x'); assert.equal(places(d, d.sets[0], true).length, 149); assert.equal(places(d, d.sets[0], false).length, 99);
  const said = [], put = (n, data) => a.run({ g, data, toast: (t) => said.push(t), formDialog: async (_t, fields) => (n === null ? null : { n: fields[0].options.find((x) => x.value === String(n)).value }) });
  openFor(g, { d, set: 0 }); assert.equal(a.disabled(g), null); const p = ex._test.M.init(21, 'MICS'); await put(null, p); assert.ok(!d.changed); await put(149, p); assert.deepEqual(d.patch(d.sets[0], 149), p); assert.equal(said.length, 1);
  const f = new EffectFile(d.sets[0].data.effects1, 'EFFECT1_.VS2'); openFor(g, { d: f, set: 0 }); await put(0, p); assert.deepEqual(f.patch(null, 0), p); assert.ok(f.changed);
});

test('the Zip disk page shows a disk, an effect file, and nothing', async () => {
  const restore = installFakeDom();
  try {
    const page = sp.pages[0], textOf = async (x, g = {}) => { if (x) openFor(g, x); const root = document.createElement('div'); page.view(root, g); await settle(); return root.textContent; }, d = await demoDisk();
    assert.match(await textOf(null), /No disk image is open/); const t = await textOf({ d, set: 0, bank: 0, name: 'Mine' }); assert.match(t, /2 pads with sound/); assert.match(t, /INIT 99/); assert.match(t, /TRIGGER/);
    assert.match(await textOf({ d: new EffectFile(d.sets[0].data.effects, 'EFFECT__.VS2'), set: 0, name: 'EFFECT__' }), /Effect file "EFFECT__"/);
  } finally { restore(); }
});
