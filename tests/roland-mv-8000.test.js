// Roland MV-8000 and MV-8800 (js/devices/defs/roland-mv8000-*.js): the pages, the messages, the patch file with its samples as WAV,
// the translator. tests/roland-mv-8000-emu.test.js checks the values and the file against the units' own systems.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, writeShown, formatParam } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';
import { readSound } from '../js/core/sample/keep.js';
import { writeWav } from '../js/core/wav.js';
import mv from '../js/devices/defs/roland-mv-8000.js';
import mv88 from '../js/devices/defs/roland-mv-8800.js';
import * as P from '../js/devices/defs/roland-mv8000-patch.js';
import { readFile, writeFile, makeSample, pcmOf, replaceSound, missing, isFile } from '../js/devices/defs/roland-mv8000-file.js';
import { placeSamples, wavOf, wavName, freeNumber, newFile } from '../js/devices/defs/roland-mv8000-page.js';
import { demoFile } from '../js/devices/defs/roland-mv8000-demo.js';
import { installFakeDom, settle } from './helpers/fakedom.js';

const obj = (d, k) => d.objects.find((o) => o.key === k), patch = obj(mv, 'patch'), by = new Map(patch.params.map((p) => [p.key, p])), S = mv._test.S;
const view = (k, d) => ({ ...by.get(k), ...by.get(k).dynamic?.(d) });

test('every setting reads back what it writes, on the partial that is shown', () => {
  const d = patch.init(); let n = 0;
  for (const shown of [0, 95]) {
    S.shown.partial = shown;
    for (const p of patch.params) { if (/^shown/.test(p.key)) continue; const now = readParam(d, p); for (const v of p.options ? [p.options[0][0], p.options.at(-1)[0]] : [p.min, p.max]) { writeParam(d, p, v); assert.equal(readParam(d, p), v, p.key); assert.ok(formatParam(p, v), p.key); n++; } writeParam(d, p, now); }
  }
  assert.ok(n > 700); assert.deepEqual(d, patch.init());
  S.shown.partial = 0; writeParam(d, by.get('p-cutoff'), 11); assert.equal(P.partial(d, 0, 'cutoff'), 11); writeParam(d, by.get('shown-filter'), 3); assert.equal(S.shown.partial, 3); assert.equal(readParam(d, by.get('p-cutoff')), 127); assert.equal(readParam(d, by.get('shown-lfo')), 3); S.shown.partial = 0;
  const f = (k, v) => formatParam(by.get(k), v); assert.equal(f('p-lRate', 134), '1/16'); assert.equal(by.get('p-lRate').parse('2/1'), 149); assert.equal(f('s1-pan', 38), 'Alternate'); assert.equal(f('s1-pan', -32), 'L32'); assert.equal(f('s1-kf', 8), 'Norm'); assert.equal(f('key60', -1), 'Off'); assert.equal(f('p-aKey', 60), 'C4');
});

test('names, keys and partials', async () => {
  const [name, part, bank] = patch.nameField, d = name.set(patch.init(), 'My patch #12345'); assert.equal(patch.name(d), 'My patch #12'); S.shown.partial = 5; const e = part.set(d, 'Snare'); assert.equal(P.partialName(e, 5), 'Snare'); assert.equal(P.bankName(bank.set(e, 'Kit'), 0), 'Kit'); S.shown.partial = 0;
  let out = null; const api = (form) => ({ data: e, g: { setObjectData: (_, x) => { out = x; } }, formDialog: async () => form }), [keys, copy] = patch.actions;
  await keys.run(api({ from: '40', to: '36', partial: '2', step: '1' })); assert.deepEqual([35, 36, 40, 41].map((k) => P.keyPartial(out, k)), [-1, 2, 6, -1]); await keys.run(api({ from: '21', to: '116', partial: '-1', step: '0' })); assert.ok(out.subarray(44, 140).every((v) => v === 127));
  await copy.run(api({ from: '5', to: '95' })); assert.equal(P.partialName(out, 95), 'Snare'); assert.equal(S.shown.partial, 95); S.shown.partial = 0; assert.equal(P.place(95), '6-16');
  assert.equal(patch.kit.maps(patch.init())[0].kit.notes.length, 96); assert.equal(patch.kit.param('keys', 'partial', 21).label, 'A0');
});

test('messages of the Control page', () => {
  for (const def of [mv, mv88]) {
    const o = obj(def, 'control'), { T } = def._test, sim = def.simulate({ channel: 3 }), d = T.init(), ctx = { channel: 3 }, go = (k, v) => { const p = T.by.get(k); writeParam(d, p, v); const m = o.sendParam(p, v, d, ctx); sim.handle(m); return m; };
    assert.deepEqual(go('program', 127), [0xc3, 127]); assert.equal(sim.state.program, 127); assert.deepEqual(go('pan', -64), [0xb3, 10, 0]); assert.deepEqual(go('cutoff', 63), [0xb3, 74, 127]); assert.deepEqual(go('legato', 1), [0xb3, 68, 127]); assert.equal(sim.state.values.cutoff, 63);
    assert.equal(o.sendAll.build(d, ctx).length, 13); assert.equal(o.sendAll.memory, false);
  }
});

test('patch file: read, write, samples as WAV and back', async () => {
  const { patch: d, samples } = demoFile(), b = writeFile({ patch: d, part: 4, samples }), x = readFile(b); assert.deepEqual(x.patch, d); assert.deepEqual(writeFile(x), b); assert.ok(isFile(b)); assert.throws(() => readFile(new Uint8Array(99)), /not a patch file/); assert.throws(() => readFile(b.subarray(0, 9000)), /not complete/);
  for (const s of x.samples) { const wav = wavOf(s, d), before = s.record.slice(), y = await pcmOf(await readSound(wav)); assert.equal(replaceSound(s, y), false, s.name); assert.deepEqual(s.record, before); assert.equal(!!y.loop, s.number === 4); }
  assert.deepEqual(writeFile({ patch: d, part: 4, samples: x.samples }), b); assert.equal(wavName(x.samples[0]), 'S0001 Demo Kick.wav');
  const stereo = await pcmOf(await readSound(new Uint8Array(writeWav([Int16Array.from({ length: 4800 }, (_, i) => i), Int16Array.from({ length: 4800 }, (_, i) => -i)], 48000, { start: 480, end: 4799 }))));
  assert.equal(stereo.pcm[0].length, 4410); assert.deepEqual(stereo.loop, { start: 441, end: 4410 }); const s = x.samples[0]; assert.equal(replaceSound(s, stereo), true); assert.deepEqual([s.stereo, s.start, s.loop, s.end, s.frames, s.name], [true, 0, 441, 4410, 4410, 'Demo Kick']);
  assert.equal(freeNumber(samples), 5); P.setLayer(d, 9, 2, 'smp', 77); assert.deepEqual(missing(d, samples), [77]);
});

test('new samples get partials and keys; the sample list follows the file', () => {
  const pcm = [new Int16Array(50).fill(5)], list = [5, 6, 7].map((n) => makeSample(n, `Hit ${n} \u00e9`, { pcm, loop: null })), d = P.init(); P.setKeyPartial(d, 37, 0); assert.equal(list[0].name, 'Hit 5');
  assert.equal(placeSamples(d, list, 'keys', 36), 3); assert.deepEqual([36, 37, 38, 39].map((k) => P.keyPartial(d, k)), [1, 0, 2, 3]); assert.deepEqual([P.layer(d, 1, 0, 'smp'), P.layer(d, 1, 0, 'on'), P.layer(d, 1, 0, 'end'), P.partialName(d, 3)], [5, 1, 50, 'Hit 7']);
  const all = P.init(); assert.equal(placeSamples(all, [makeSample(1, 'Saw', { pcm, loop: { start: 10, end: 40 } })], 'all'), 1); assert.equal(P.keysOf(all, 0).length, 96); assert.deepEqual([P.layer(all, 0, 0, 'mode'), P.layer(all, 0, 0, 'kf'), P.layer(all, 0, 0, 'loop'), P.layer(all, 0, 0, 'end')], [0, 8, 10, 40]);
  const was = S.file; S.file = newFile({ samples: list }); S.shown.partial = 1; assert.deepEqual(view('s1-smp', d).options.map(([, t]) => t), ['None', '5 Hit 5', '6 Hit 6', '7 Hit 7']); writeShown(d, by.get('s2-smp'), 7); assert.deepEqual([P.layer(d, 1, 1, 'smp'), P.layer(d, 1, 1, 'end')], [7, 50]);
  P.setLayer(d, 1, 2, 'smp', 99); assert.match(view('s3-smp', d).options.at(-1)[1], /not in the file/); S.file = was; S.shown.partial = 0;
});

test('translator and generator', () => {
  const { patch: d } = demoFile(), c = patch.toCommon(d), back = patch.fromCommon(c, patch.init()); assert.deepEqual(back.data, d); assert.equal(c.kind, 'patch'); assert.ok(generatorOf(patch)); assert.ok(back.report.dropped.length);
  const kit = P.init(); for (let k = 0; k < 16; k++) { P.setKeyPartial(kit, 36 + k, k); P.setPartialName(kit, k, `Drum ${k}`); } P.setPartial(kit, 2, 'group', 3); const r = patch.toCommon(kit); assert.equal(r.kind, 'rhythm'); assert.equal(r.notes.length, 16);
  const other = patch.fromCommon({ ...r, extra: {} }, patch.init()).data; assert.equal(P.keyPartial(other, 40), 4); assert.equal(P.partialName(other, 4), 'Drum 4'); assert.equal(P.partial(other, 2, 'group'), 3);
  const far = patch.fromCommon({ model: 1, kind: 'patch', name: 'Pad', voice: { mode: 'mono', bendUp: 12 }, filter: { type: 'hpf', cutoff: 0.5, resonance: 0.1 }, amp: { env: { attack: 1, decay: 0, sustain: 1, release: 0.5 } }, lfo: [{ wave: 'square', rate: 0.5 }] }, patch.init()).data;
  assert.deepEqual([P.nameOf(far), P.common(far, 'mono'), P.common(far, 'bendUp'), P.partial(far, 0, 'fType'), P.partial(far, 0, 'cutoff'), P.partial(far, 0, 'aT1'), P.partial(far, 0, 'lWave'), P.keyPartial(far, 60)], ['Pad', 1, 12, 3, 64, 127, 4, 0]);
  const f = mv.files[0], b = writeFile({ patch: d }); assert.ok(f.identify(b, 'x.MV0')); assert.equal(f.identify(new Uint8Array(40), 'x'), null); assert.deepEqual(f.patches(b)[0].data, d);
});

test('the Patch file page', async () => {
  const restore = installFakeDom();
  try {
    const show = async (g) => { const root = document.createElement('div'); mv88.pages[0].view(root, g); await settle(); return root.textContent; }, g = { objectData: {}, setObjectData(k, d) { this.objectData[k] = d; } };
    assert.match(await show(g), /The file has no samples/); const t = await show({ ...g, demo: true }); assert.match(t, /4 samples/); assert.match(t, /1-01 Demo Kick/);
  } finally { restore(); }
});
