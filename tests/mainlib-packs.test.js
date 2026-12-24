// Factory packs in the Head Library (js/core/mainlib/packs/): Waldorf Quantum / Iridium and Groove Synthesis 3rd Wave
// files, built here in small; the makers' own files are read only where they are on the disk (Z:/firmwares).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { importFiles, IMPORTABLE } from '../js/core/mainlib/importers.js';
import { originalFile } from '../js/core/mainlib/packs/index.js';
import { readLayers, readMap, quantumSettings } from '../js/core/mainlib/packs/waldorf-quantum.js';
import { waveName, readPgdata } from '../js/core/mainlib/packs/groove-3rdwave.js';
import { words } from '../js/core/mainlib/packs/common.js';
import { fingerprint, skipKnown } from '../js/core/mainlib/dedup.js';
import { readZip } from '../js/core/disk/zip.js';
import { BytesSource } from '../js/core/disk/source.js';
import { parseWav, parseAiff, aiffToWav, writeWav } from '../js/core/wav.js';
import { readSound, frameLengthOf } from '../js/core/wavetable/files.js';

const enc = new TextEncoder();
const cat = (...p) => Uint8Array.from(p.flatMap((x) => [...x]));
const text = (s, n) => { const b = new Uint8Array(n); b.set(enc.encode(s).subarray(0, n)); return b; };
const u32 = (...v) => new Uint8Array(Uint32Array.from(v).buffer);
const f32 = (...v) => new Uint8Array(Float32Array.from(v).buffer);
const file = (name, bytes) => ({ name, blob: new Blob([bytes]) });
const samplesOf = (r) => async (id) => r.samples.find((s) => s.id === id)?.bytes;

/** One layer of a .qpat. junk fills the header bytes the unit leaves over. */
function layer({ name = 'Test Pad', author = 'Someone', attributes = ['Mine', 'Pad'], params = [], resources = [], junk = 0 } = {}) {
  const head = new Uint8Array(512).fill(junk);
  const v = new DataView(head.buffer);
  v.setUint32(0, 0x0033ecb4, true); v.setUint32(4, 11, true);
  head.set(text(name, 32), 8); head.set(text(author, 32), 0x28);
  for (let i = 0; i < 5; i++) head.set(text(attributes[i] || '', 32), 0x48 + 32 * i);
  v.setUint16(0xe8, params.length, true);
  let at = 0;
  for (let k = 0; k < 16; k++) { const r = resources[k]; [r?.[0] ?? 0, at, r?.[1].length ?? 0].forEach((x, j) => v.setUint32(0xec + 12 * k + 4 * j, x, true)); at += r?.[1].length ?? 0; }
  return cat(head, ...params.map(([k, val, t = '']) => cat(f32(val), text(k, 32), text(t, 32))), ...resources.map((r) => r[1]));
}
/** A wavetable of 3 frames of 128 samples. */
function wtrs(name = 'Ramp', level = 0.5) {
  const s = Float32Array.from({ length: 384 }, (_, i) => level * Math.sin((2 * Math.PI * (1 + Math.floor(i / 128)) * i) / 128));
  return cat(text(name, 16), u32(3, 128, 0x1002), f32(1), u32(0, 384, 96), new Uint8Array(52), new Uint8Array(s.buffer));
}
const OSC = [['Osc1Type', 2, 'Particle'], ['Osc1Vol', 0.5], ['Osc1ParticleCount', 3, '4'], ['Osc1WavetablePosition', 0.2], ['Osc2Type', 0, 'Wavetable'], ['Osc2WavetableTable', 84, 'User Osc 2'], ['Osc3Type', 5, 'Off'], ['Osc3Vol', 1],
  ['MatrixSrc1', 7, 'LFO 1'], ['MatrixDst1', 2, 'Osc1 Pitch'], ['MatrixAmount1', 0.75], ['MatrixSrc2', 0, 'Off'], ['MatrixDst2', 0, 'Off'], ['FX1Type', 5, 'Reverb'], ['ReverbTime', 0.96], ['DelayFeed', 0.5], ['SelectedSample', 0, '1']];
const MAP = '"3:samples/Set A/hit.wav"\t60.0\t0\t59\t1.0\t0\t127\t0.5\t0.0\t1.0\t0\t0.0\t1.0\t0\t0.0\n"3:samples/loop.aif"\t72.0\t60\t127\t1.0\t0\t127\t0.5\t0.0\t1.0\t1\t0.0\t1.0\t0\t0.0\n\0';
const wav = (n = 100, f = (i) => i * 7) => new Uint8Array(writeWav([Int16Array.from({ length: n }, (_, i) => f(i))], 44100));
/** A 24-bit mono AIFF with a sustain loop between two markers. */
function aiff(values, loop) {
  const be = (n, v) => Uint8Array.from({ length: n }, (_, i) => Math.floor(v / 2 ** (8 * (n - 1 - i))) & 255);
  const chunk = (id, b) => cat(enc.encode(id), be(4, b.length), b, b.length & 1 ? [0] : []);
  const comm = cat(be(2, 1), be(4, values.length), be(2, 24), [0x40, 0x0e, 0xbb, 0x80, 0, 0, 0, 0, 0, 0]); // 48000
  const mark = cat(be(2, 2), be(2, 1), be(4, loop[0]), [1, 0x41], be(2, 2), be(4, loop[1]), [1, 0x42]);
  const inst = cat([60, 0, 0, 127, 1, 127, 0, 0], be(2, 1), be(2, 1), be(2, 2), be(6, 0));
  const body = cat(enc.encode('AIFF'), chunk('COMM', comm), chunk('MARK', mark), chunk('INST', inst), chunk('SSND', cat(new Uint8Array(8), ...values.map((v) => be(3, v & 0xffffff)))));
  return cat(enc.encode('FORM'), be(4, body.length), body);
}
/** A ZIP; zip64: its sizes and offsets in ZIP64 records only. */
function zip(files, { store = false, zip64 = false } = {}) {
  const u16 = (...v) => new Uint8Array(Uint16Array.from(v).buffer);
  const u64 = (...v) => new Uint8Array(BigUint64Array.from(v.map(BigInt)).buffer);
  const parts = []; const dir = [];
  let at = 0;
  for (const [name, bytes] of files) {
    const n = enc.encode(name); const data = store ? bytes : new Uint8Array(zlib.deflateRawSync(bytes)); const m = store ? 0 : 8;
    const local = cat([0x50, 0x4b, 3, 4], u16(20, 0, m, 0, 0), u32(0, data.length, bytes.length), u16(n.length, 0), n, data);
    const extra = zip64 ? cat(u16(1, 24), u64(bytes.length, data.length, at)) : [];
    const big = 0xffffffff;
    dir.push(cat([0x50, 0x4b, 1, 2], u16(20, 20, 0, m, 0, 0), u32(0, zip64 ? big : data.length, zip64 ? big : bytes.length), u16(n.length, extra.length, 0, 0, 0), u32(0, zip64 ? big : at), n, extra));
    parts.push(local); at += local.length;
  }
  const cd = cat(...dir);
  const end64 = zip64 ? cat([0x50, 0x4b, 6, 6], u64(44), u16(45, 45), u32(0, 0), u64(files.length, files.length, cd.length, at), [0x50, 0x4b, 6, 7], u32(0), u64(at + cd.length), u32(1)) : [];
  const end = cat([0x50, 0x4b, 5, 6], u16(0, 0, files.length, files.length), u32(zip64 ? 0xffffffff : cd.length, zip64 ? 0xffffffff : at), u16(0));
  return cat(...parts, cd, end64, end);
}

test('a Quantum pack: patches find their samples and wavetables; the file comes back byte for byte', async () => {
  const two = cat(layer({ params: OSC, resources: [[4, enc.encode(MAP)], [2, wtrs()]], junk: 0xaa }), layer({ name: 'Test Pad', params: [['Osc1Type', 1, 'Waveform'], ['Osc1WaveformShape', 0, 'Sawtooth']] }));
  const inner = zip([['Patches/00012-Test Pad.qpat', two], ['Patches/00013-Same table.qpat', layer({ name: 'Same table', attributes: ['Mine', 'Atmo', 'Bass'], params: OSC, resources: [[2, wtrs()]] })],
    ['samples/Set B/hit.wav', wav(50)], ['samples/Set A/hit.wav', wav()], ['samples/deep/loop.aif', aiff([0, 5, -5, 100, -100, 3], [1, 4])], ['wavetables/Ramp.wtrs', wtrs('Ramp')],
    ['presets/delay/Echo.qpre', layer({ name: 'Echo', attributes: ['delay'], params: [['DelayFeed', 0.5]] })], ['samplemaps/Keys.map', enc.encode(MAP.replace(/3:/g, '').replace(/\0/, ''))], ['__MACOSX/._x.qpat', new Uint8Array(4)]]);
  const r = await importFiles([file('Iridium set.zip', zip([['Iridium pack.zip', inner]], { zip64: true }))]);
  assert.deepEqual(r.report.filter((x) => x.error), []);
  const by = (n) => r.patches.find((p) => p.name === n);
  const p = by('Test Pad');
  assert.equal(p.device.id, 'waldorf-iridium', 'the unit is taken from the archive\'s name');
  assert.deepEqual([p.kind, p.category.id, p.source.slot, p.source.bank], ['patch', 'soft-pad', '00012', 'Mine']);
  assert.equal(p.source.file, 'Iridium set.zip/Iridium pack.zip/Patches/00012-Test Pad.qpat');
  assert.deepEqual(p.tags, ['Mine', 'Pad', 'Someone']);
  assert.deepEqual([p.native.object, p.common.extra.family, p.common.osc[0].wave], ['patch', 'waldorf-quantum', 'rom:Particle'], 'the Quantum and Iridium editors take it');
  assert.ok(!by('Echo').common && !by('Echo').native.bytes, 'a module alone is no patch');
  // the sample by its path (two files are called hit.wav), the other by its name alone
  const setA = r.patches.find((x) => x.kind === 'sample' && x.source.file.endsWith('Set A/hit.wav'));
  assert.deepEqual(p.samples.map((s) => [s.name, s.root]), [['hit', 60], ['loop', 72]]);
  assert.equal(p.samples[0].id, setA.samples[0].id, 'the pack\'s own sample entry');
  assert.equal(p.notes.includes('not in this import'), false);
  // the wavetable: one entry for the .wtrs and both patches
  const tables = r.patches.filter((x) => x.kind === 'wavetable');
  assert.equal(tables.length, 1);
  assert.deepEqual(p.links, [{ role: 'Layer 1 / Oscillator 2', id: tables[0].id, name: 'Ramp', kind: 'wavetable' }]);
  assert.equal(by('Same table').links[0].id, tables[0].id);
  assert.equal(by('Same table').category.id, 'synth-bass', 'the telling attribute wins');
  const w = readSound(Uint8Array.from(await samplesOf(r)(tables[0].samples[0].id)).buffer);
  assert.deepEqual([frameLengthOf(w).length, frameLengthOf(w).frames, frameLengthOf(w).from], [128, 3, 'clm']);
  // settings: the unit's words, only what is in use, no leftover memory
  const s = p.settings;
  assert.deepEqual(s['Layer 1 / Oscillator 1'], { Type: 'Particle', Vol: '0.5', Count: '4' });
  assert.deepEqual(s['Layer 1 / Oscillator 3'], { Type: 'Off' });
  assert.equal(s['Layer 1 / Modulation matrix']['Slot 1'], 'LFO 1 to Osc1 Pitch, amount 0.750');
  assert.ok(s['Layer 1 / Reverb'] && !s['Layer 1 / Delay']);
  assert.deepEqual(s['Layer 2 / Oscillator 1'], { Type: 'Waveform', Shape: 'Sawtooth' });
  assert.ok(!JSON.stringify(s).includes('\u00aa'));
  assert.deepEqual([...(await originalFile(p))], [...two]);
  assert.equal(by('Echo').kind, 'module-preset');
  assert.equal(by('Keys').kind, 'sample-map');
  assert.equal(by('Keys').samples.length, 2);
  assert.ok(r.patches.every((x) => x.name !== '._x'));
});

test('Quantum patches: loose files, missing samples, damage; the same sound whatever the leftover memory', async () => {
  const a = layer({ params: OSC, resources: [[4, enc.encode(MAP)]] });
  const b = layer({ params: OSC, resources: [[4, enc.encode(MAP)]], junk: 0x55 });
  const r = await importFiles([file('00001-A.qpat', a), file('00002-B.qpat', b), file('hit.wav', wav())]);
  const [pa, pb] = r.patches.filter((p) => p.kind === 'patch');
  assert.equal(pa.device.model, 'Quantum / Iridium', 'nothing says which unit');
  assert.equal(pa.samples.length, 1, 'found although the sample came last in the list');
  assert.match(pa.notes, /not in this import: samples\/loop\.aif/);
  assert.equal(await fingerprint(pa), await fingerprint(pb));
  assert.equal((await skipKnown([pa, pb])).keep.length, 1);
  const c = (await importFiles([file('c.qpat', layer({ params: [...OSC, ['LayerVolume', 0.3]] }))])).patches[0];
  assert.notEqual(await fingerprint(pa), await fingerprint(c));
  for (const bad of [a.subarray(0, a.length - 3), a.subarray(0, 600), new Uint8Array(700), cat(a, new Uint8Array(600))]) assert.throws(() => readLayers(bad));
  assert.throws(() => readMap('hello'), /sample map/);
  const errs = await importFiles([file('x.map', enc.encode('MEMORY { }')), file('x.pro', enc.encode('QT += core')), file('x.wt', enc.encode('x')), file('x.wtrs', new Uint8Array(200)), file('x.pgdata', new Uint8Array(99))]);
  assert.equal(errs.patches.length, 0);
  assert.equal(errs.report.filter((x) => x.error).length, 5, 'other programs\' files of the same extensions are named, not imported');
  assert.equal(quantumSettings([['Osc1Type', 'Waveform'], ['Osc1WavetableTableChanged', '']].map(([key, t]) => ({ key, value: 1, text: t }))).left, 0);
  assert.equal(words('Osc1WavetablePosition'), 'Osc 1 wavetable position');
});

// ------------------------------------------------------------------ 3rd Wave
const pro = (waves, size = 5) => [size, 2, 5, 0, ...waves.flatMap((w) => [...w, 0, 0]), 1];
function sample({ name, values, rate = 22050, root = 60, loop = 1 }, kind) {
  const n = values.length;
  return cat(u32(n), kind === 1 ? [] : cat(f32(48000), [2]), text(name, 32), u32(0, n - 1, 2, n - 1), [root, 0, 127, loop], u32(0), [0], kind === 1 ? [] : f32(0, rate), kind === 5 ? f32(1) : [], new Uint8Array(Int16Array.from(values).buffer));
}
const P = Float32Array.from({ length: 16384 }, (_, i) => { const at = (k) => Math.sin((2 * Math.PI * k) / 128) * 0.5; const k = i >> 1; return i & 1 ? at(k + 1) - at(k) : at(k); });

test('3rd Wave: programs name their wavetables; a .pgdata keeps its samples as WAV and is rebuilt byte for byte', async () => {
  assert.deepEqual([0, 33, 34, 40, 41, 47, 1000, 1001, 2000, 2003, 2037, 4000, 4010].map(waveName), ['P00', 'P33', 'U00', 'U06', 'A00', 'A06', 'P34', 'P35', 'U07', 'U10', 'U44', 'S00', 'S10']);
  const values = pro([[2003, 41, 4000], [0, 0, 1000], [34, 34, 34], [41, 41, 41]]);
  const txt = enc.encode(`W3_PROG_5\r\nSoft Pad\r\n${values.join('\r\n')}\r\n-12.000000\r\n`);
  const pcm = Array.from({ length: 40 }, (_, i) => i * 100 - 2000);
  const words5 = Int32Array.from(pro([[0, 1, 2], [0, 0, 0], [0, 0, 0], [0, 0, 0]]));
  const pg = cat(text('W3_UNIPROG_1', 16), [3], [0, 4], [0xa0, 0x0f], [1, 0], [5, 0], [2, 2], [41, 0],
    [4, 0, 1, 2], text('Kit', 32), sample({ name: 'Kick', values: pcm }, 5), sample({ name: 'Again', values: pcm }, 5),
    [0, 1, 1], text('My P', 32), new Uint8Array(P.buffer), [2, 2, 0], text('Kit Program', 32), new Uint8Array(words5.buffer));
  const ms = cat(text('W3_MSAMPLE_1', 16), [1], text('Old Kit', 32), sample({ name: 'Kick', values: pcm }, 1));
  const wt = enc.encode(`PNAME\nMy P\n//waveform 0\n${[...P].map((v) => `${v}f`).join('\n')}\n`);
  const r = await importFiles([file('B01P002.pro', txt), file('B05P01_Kit.pgdata', pg), file('S001_Old Kit.bin', ms), file('05P.wt', wt)]);
  assert.deepEqual(r.report.filter((x) => x.error), []);
  const by = (n, k) => r.patches.find((p) => p.name === n && (!k || p.kind === k));
  const a = by('Soft Pad');
  assert.deepEqual([a.kind, a.device.id, a.source.bank, a.source.slot, a.category.id], ['program', 'groove-synthesis-3rd-wave', 'B01', 'P002', 'soft-pad']);
  assert.deepEqual([a.settings.Wavetables['Part 1 oscillator 1'], a.settings.Wavetables['Part 2 oscillator 3'], a.settings.File.Version], ['U10', 'P34', '5']);
  assert.match(a.notes, /version of the file is not known/);
  assert.deepEqual([...(await originalFile(a))], [...txt]);
  const k = by('Kit Program');
  assert.deepEqual([k.settings.Wavetables['Part 1 oscillator 1'], k.settings.Wavetables['Part 1 oscillator 2'], k.settings.Wavetables['Part 1 oscillator 3']], ['S00 Kit', 'P05 My P', 'A00']);
  assert.equal(k.samples.length, 1, 'the same audio is stored once');
  const w = parseWav(Uint8Array.from(await samplesOf(r)(k.samples[0].id)).buffer);
  assert.deepEqual([w.sampleRate, w.frames, w.loop, Math.round(w.channels[0][0] * 32768)], [22050, 40, { start: 2, end: 39 }, -2000]);
  assert.deepEqual([...(await originalFile(k, samplesOf(r)))], [...pg]);
  await assert.rejects(() => originalFile(k), /not reachable/);
  const m = by('Old Kit');
  assert.deepEqual([m.kind, m.samples[0].rate], ['multisample', 48000]);
  assert.deepEqual([...(await originalFile(m, samplesOf(r)))], [...ms]);
  assert.equal(r.patches.filter((p) => p.kind === 'wavetable').length, 1, 'the .wt and the program\'s wavetable are one entry');
  assert.equal(k.links[0].id, by('My P', 'wavetable').id);
  assert.throws(() => readPgdata(pg.subarray(0, 3000)));
});

test('samples are handed over as they are read; AIFF keeps its 24 bits and its loop', async () => {
  const got = [];
  const r = await importFiles([file('a.wav', wav()), file('b.aiff', aiff([0, 5, -5, 8388607, -8388608, 3], [1, 4]))], { onSample: async (s) => { got.push(s); } });
  assert.deepEqual([r.samples.length, r.streamed, got.length], [0, 2, 2]);
  const src = aiff([0, 5, -5, 8388607, -8388608, 3], [1, 4]);
  const b = parseWav(aiffToWav(src).buffer);
  assert.deepEqual([...b.channels[0]], [...parseAiff(src.buffer).channels[0]]);
  assert.deepEqual([b.sampleRate, b.loop], [48000, { start: 1, end: 3 }]);
  assert.ok(['x.qpat', 'x.qpre', 'x.wtrs', 'x.map', 'x.pro', 'x.pgdata', 'x.WT', 'x.aif'].every((n) => IMPORTABLE.test(n)));
});

test('ZIP: ZIP64 records, and an archive in an archive read as a source', async () => {
  const inner = zip([['a.txt', enc.encode('hello')]]);
  for (const store of [true, false]) {
    const z = await readZip(new BytesSource(zip([['x/in.zip', inner], ['b', new Uint8Array(3)]], { zip64: true, store })));
    assert.deepEqual(z.entries.map((e) => [e.name, e.size]), [['x/in.zip', inner.length], ['b', 3]]);
    const src = await z.source(z.entries[0]);
    assert.equal(src.size, inner.length);
    const zi = await readZip(src);
    assert.equal(new TextDecoder().decode(await zi.read(zi.entries[0])), 'hello');
  }
});

const PACKS = 'Z:/firmwares/3rd Wave/';
test('the 3rd Wave factory files: every one read and rebuilt', { skip: !fs.existsSync(PACKS) && 'the factory files are not on this disk' }, async () => {
  const names = ['3rdWaveFactoryBanks_v2b.zip', '3rdWaveSamplingIntroSounds_v1_8.zip'];
  const r = await importFiles(await Promise.all(names.map(async (n) => ({ name: n, blob: await fs.openAsBlob(PACKS + n) }))));
  assert.deepEqual(r.report.filter((x) => x.error), []);
  const n = (k) => r.patches.filter((p) => p.kind === k).length;
  assert.deepEqual([n('program'), n('multisample')], [524, 6]);
  const zips = await Promise.all(names.map(async (x) => readZip(new BytesSource(fs.readFileSync(PACKS + x), x))));
  for (const p of r.patches.filter((x) => x.native.cuts)) {
    const e = zips.flatMap((z) => z.entries.map((en) => [z, en])).find(([, en]) => p.source.file.endsWith(en.name));
    assert.ok(Buffer.from(await originalFile(p, samplesOf(r))).equals(Buffer.from(await e[0].read(e[1]))), p.source.file);
  }
});

test('the Head Library page: a pack patch shows its settings and gives its file back', async () => {
  const { installFakeDom, settle, byText } = await import('./helpers/fakedom.js');
  const { MainLibrary, MemoryFolder, KvStore } = await import('../js/core/mainlib/store.js');
  const restore = installFakeDom();
  const make = URL.createObjectURL;
  const saved = [];
  URL.createObjectURL = (b) => { saved.push(b); return 'blob:x'; };
  try {
    const src = layer({ params: OSC, resources: [[4, enc.encode(MAP)]] });
    const r = await importFiles([file('00007-Test Pad.qpat', src), file('hit.wav', wav())]);
    const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => new MemoryFolder() }).load();
    const sub = await lib.createSub('Pack');
    await lib.addPatches(sub, r.patches, r.samples);
    const { mainLibraryView } = await import('../js/shell/mainlibrary.js');
    const root = document.createElement('div');
    const errors = [];
    const v = mainLibraryView(root, { mainLibrary: async () => lib, error: (e) => errors.push(e), go() {} });
    await settle();
    byText(root, 'tr', 'Test Pad').click();
    await settle(20);
    const detail = root.findAll((e) => e.classList.contains('ml-detail'))[0];
    assert.ok(!detail.textContent.includes('No editor can load it yet.') && detail.textContent.includes('Particle'));
    byText(detail, 'button', 'Original file').click();
    await settle(20);
    assert.deepEqual(errors, []);
    assert.deepEqual([...new Uint8Array(await saved[0].arrayBuffer())], [...src]);
    v?.destroy?.();
  } finally { URL.createObjectURL = make; restore(); }
});
