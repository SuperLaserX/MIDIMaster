// UDO DMNO (udo-dmno.js) and the Drive page of the four UDO units (udo-drive*.js). The program of the units is encrypted: these tests prove the
// file rules and the order of writing on a made-up drive, not the units. The files here are made up too.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import dmno from '../js/devices/defs/udo-dmno.js';
import s6 from '../js/devices/defs/udo-super-6.js';
import gemini from '../js/devices/defs/udo-super-gemini.js';
import { wavetableHook } from '../js/core/wavetable/hook.js';
import { memoryDir } from '../js/core/sample/folder.js';
import * as F from '../js/devices/defs/udo-drive-files.js';
import { openFolder, writePlace, putBack, setDrive, writeAsked, backup } from '../js/devices/defs/udo-drive.js';
import { demoTree, emptyFile } from '../js/devices/defs/udo-drive-demo.js';

const ALL = ['ud4', 'xd4', 's6', 'usg', 'xsg'], noise = (k, name, seed = 1) => { const b = emptyFile(k, name); for (let i = k === 'ud4' ? 0x40 : 0x91; i < b.length; i++) if (!b[i] && (k !== 'xsg' && k !== 'xd4')) b[i] = (i * 7 + seed) & 255; return b; };
/** Every file of a folder in memory: path -> bytes. */
async function tree(dir, at = '', out = {}) { for await (const [n, x] of dir.entries()) if (x.kind === 'directory') await tree(x, `${at}${n}/`, out); else out[at + n] = [...new Uint8Array(await (await x.getFile()).arrayBuffer())]; return out; }
/** A drive with things that must never change, and handles that can fail: fail(name, step) -> error or null. */
async function rig(kinds = ['ud4', 'xd4'], fail = () => null) {
  const root = memoryDir('DMNO', { ...demoTree(kinds), 'dom_v1.72.bin': Uint8Array.of(1, 2, 3), 'init_patch.ud4': emptyFile('ud4', 'Init'), 'waveforms/w1_Sine.wd4': new Uint8Array(4096), [`${F.KINDS[kinds[0]].folder}/a1/notes.txt`]: Uint8Array.of(9) }), log = [];
  const wrapFile = (x) => ({ kind: 'file', name: x.name, getFile: () => x.getFile(), createWritable: async () => { const e = fail(x.name, 'open'); if (e) throw e; const w = await x.createWritable(); return { write: async (b) => { const e2 = fail(x.name, 'write'); if (e2) throw e2; await w.write(b); }, close: async () => { const e3 = fail(x.name, 'close'); if (e3) throw e3; await w.close(); log.push(`wrote ${x.name}`); }, abort: async () => {} }; } });
  const wrapDir = (d) => ({ kind: 'directory', name: d.name, async* entries() { for await (const [n, x] of d.entries()) yield [n, x.kind === 'directory' ? wrapDir(x) : wrapFile(x)]; }, getFileHandle: async (n, o) => wrapFile(await d.getFileHandle(n, o)), getDirectoryHandle: async (n, o) => wrapDir(await d.getDirectoryHandle(n, o)), removeEntry: async (n) => { log.push(`removed ${n}`); await d.removeEntry(n); } });
  const d = await openFolder(wrapDir(root), kinds), kept = []; return { d, root, log, kept, keep: async (x) => { log.push(`kept ${x.name}`); kept.push(x); } };
}

test('only files of a known size and version are taken', () => {
  for (const k of ALL) { const b = emptyFile(k, 'Test'); assert.equal(b.length, F.KINDS[k].size); assert.equal(F.problem(k, b), ''); assert.equal(F.kindOf(b), k); const v = Uint8Array.from(b); v[0x24] = 77; assert.match(F.problem(k, v), /version/); assert.match(F.problem(k, b.subarray(1)), /bytes/); }
  assert.deepEqual(F.parseFile('ud4', 'P3_Big_Pad.UD4'), { slot: 3, name: 'Big_Pad' }); for (const bad of ['p9_x.ud4', 'x1_a.ud4', 'p1_a.xd4', 'init_patch.ud4', 'p1_a.ud4.bak']) assert.equal(F.parseFile('ud4', bad), null, bad);
  assert.equal(F.cleanName('  My / odd: näme  '), 'My__odd_nme'); assert.ok(F.cleanName('x'.repeat(60)).length <= F.LONGEST);
});

test('a write: copy, new file, read back, and only then the old file goes; nothing else changes', async () => {
  for (const kinds of [['ud4', 'xd4'], ['s6'], ['usg', 'xsg']]) for (const k of kinds) {
    const { d, root, log, kept, keep } = await rig(kinds), before = await tree(root), old = d.at(k, 'a1', 2), bytes = noise(k, 'New_One'), dir = `${F.KINDS[k].folder}/a1/`, file = F.fileName(k, 2, 'New_One');
    await writePlace(d, k, 'a1', 2, 'New_One', bytes, keep); assert.deepEqual(log, [`kept ${old.name}`, `wrote ${file}`, `removed ${old.file}`]); assert.deepEqual([...kept[0].bytes], before[dir + old.file]);
    const want = { ...before, [dir + file]: [...bytes] }; delete want[dir + old.file]; assert.deepEqual(await tree(root), want); assert.deepEqual([...await d.read(k, 'a1', 2)], [...bytes]);
    assert.equal(await putBack(d, keep), 'A1-2'); assert.deepEqual(await tree(root), before); assert.equal(await putBack(d, keep), null);
  }
});

test('an empty place, the same name, and places that are not there', async () => {
  const { d, root, log, keep } = await rig(), before = await tree(root), b = noise('ud4', 'Solo');
  await writePlace(d, 'ud4', 'a1', 8, 'Solo', b, keep); assert.deepEqual(log, ['wrote p8_Solo.ud4']); await putBack(d, keep); assert.deepEqual(await tree(root), before);
  const same = noise('ud4', 'demo_a11'); log.length = 0; await writePlace(d, 'ud4', 'a1', 1, 'demo_a11', same, keep); assert.deepEqual(log, ['kept Demo_A11', 'wrote p1_Demo_A11.ud4'], 'one file for the drive, whatever the capitals'); await putBack(d, keep); assert.deepEqual(await tree(root), before);
  await assert.rejects(writePlace(d, 'ud4', 'c1', 1, 'X', b, keep), /not on the drive/); await assert.rejects(writePlace(d, 'ud4', 'a1', 9, 'X', b, keep), /1 to 8/); await assert.rejects(writePlace(d, 'ud4', 'a1', 1, 'X', b.subarray(2), keep), /cannot go/); await assert.rejects(writePlace(d, 'ud4', 'a1', 1, 'X', emptyFile('xd4'), keep), /cannot go/);
  assert.deepEqual(await tree(root), before);
});

test('when something fails the old file is still there: the copy, a full drive, a write that breaks off, a wrong read back', async () => {
  const b = noise('ud4', 'New_One'), full = () => Object.assign(new Error('The disk is full'), { name: 'QuotaExceededError' });
  { const { d, root, log } = await rig(), before = await tree(root); await assert.rejects(writePlace(d, 'ud4', 'a1', 1, 'New_One', b, async () => { throw new Error('no room'); }), /Nothing was written.*no room/); assert.deepEqual(log, []); assert.deepEqual(await tree(root), before); assert.equal(d.before, null); }
  for (const step of ['open', 'write', 'close']) for (const name of ['New_One', 'Demo_A11']) {
    const { d, root, keep, log } = await rig(['ud4', 'xd4'], (n, s) => (n.includes(name) && s === step ? full() : null)), before = await tree(root);
    await assert.rejects(writePlace(d, 'ud4', 'a1', 1, name, b, keep), /was not written: The disk is full\. p1_Demo_A11\.ud4 is still there/); assert.deepEqual(await tree(root), before, `${step} ${name}`); assert.ok(!log.includes('removed p1_Demo_A11.ud4')); assert.equal(d.before, null);
  }
  { // the drive takes fewer bytes than it was given
    const { d, root, keep } = await rig(); const before = await tree(root), dir = d.banks.ud4.get('a1').dir, get = dir.getFileHandle; dir.getFileHandle = async (n, o) => { const x = await get(n, o); return { ...x, createWritable: async () => { const w = await x.createWritable(); return { ...w, write: (y) => w.write(y.subarray(0, 100)) }; } }; };
    const scan = d.scan; d.scan = async () => {}; await assert.rejects(writePlace(d, 'ud4', 'a1', 1, 'New_One', b, keep), /read back the same/); d.scan = scan; assert.deepEqual(await tree(root), before);
  }
});

test('the second memory group of the Super Gemini and Super 8; the two versions of the Super 6', async () => {
  const root = memoryDir('SUPER 8', { ...demoTree(['usg', 'xsg']), 'patch_banks_b/a1/p1_Other.usg': emptyFile('usg'), 'performances_b/h1/x8_Last.xsg': emptyFile('xsg') }), d = await openFolder(root, ['usg', 'xsg']), before = await tree(root), keep = async () => {};
  assert.deepEqual([...d.banks.usg.keys()], ['a1', 'b1', 'b/a1']); assert.equal(d.at('usg', 'b/a1', 1).name, 'Other'); assert.equal(F.placeText('b/a1', 1), 'group B, A1-1'); assert.equal(F.folderOf('xsg', 'b/h1'), 'performances_b/h1');
  await writePlace(d, 'usg', 'b/a1', 1, 'New', noise('usg'), keep); const now = await tree(root); assert.ok(now['patch_banks_b/a1/p1_New.usg'] && !now['patch_banks_b/a1/p1_Other.usg'] && now['patch_banks_a/a1/p1_Demo_A11.usg']); await putBack(d, keep); assert.deepEqual(await tree(root), before);
  const b = emptyFile('s6', 'Five'); b[0x24] = b[0x84] = 5; assert.equal(F.problem('s6', b), ''); b[0x84] = 4; assert.match(F.problem('s6', b), /version/);
});

test('Put back leaves a place alone that changed since; two files in one place are refused', async () => {
  const { d, root, keep } = await rig(); await writePlace(d, 'ud4', 'a1', 1, 'One', noise('ud4', 'One'), keep); const dir = await (await root.getDirectoryHandle('patch_banks_a')).getDirectoryHandle('a1'); dir.put('p1_One.ud4', emptyFile('ud4', 'Else')); await assert.rejects(putBack(d, keep), /changed since/);
  dir.put('p1_Two.ud4', emptyFile('ud4', 'Two')); await assert.rejects(writePlace(d, 'ud4', 'a1', 1, 'Three', noise('ud4', 'Three'), keep), /2 files/);
  await assert.rejects(openFolder(memoryDir('X', { 'music/a.wav': new Uint8Array(4) }), ['ud4']), /no folder patch_banks_a/);
});

test('the question names both files; No writes nothing; the backup holds every file and comes back', async () => {
  const { d, root } = await rig(), entries = [], g = { entry: { id: 'udo-dmno' }, host: { library: { put: async (e) => { entries.push(e); } } } }, before = await tree(root); setDrive(g, d); const asked = [];
  const item = { kind: 'ud4', name: 'Fresh', bytes: noise('ud4', 'Other') }, form = async () => ({ bank: 'b1', slot: '3', name: 'Fresh Air' });
  assert.equal(await writeAsked(g, ['ud4', 'xd4'], item, { form, confirm: async (_t, q) => { asked.push(q); return false; } }), null); assert.match(asked[0], /p3_Demo_B13\.ud4.*p3_Fresh_Air\.ud4.*copy/); assert.deepEqual(await tree(root), before); assert.equal(entries.length, 0);
  assert.equal(await backup(g), 6 + 4 + 6 + 4); assert.equal(entries.length, 4); const file = dmno.files.find((f) => f.kind === 'mmudo'); assert.deepEqual(entries.map((e) => file.identify(e.bytes).notes), ['6 files of the drive', '4 files of the drive', '6 files of the drive', '4 files of the drive']);
  const got = F.unpack(entries[0].bytes); assert.deepEqual(got.map((x) => [x.bank, x.slot, x.name]), [1, 2, 3, 4, 5, 6].map((n) => ['a1', n, `Demo_A1${n}`])); assert.deepEqual(file.patches(entries[0].bytes).map((p) => p.label)[2], 'Patch A1-3');
  assert.equal(F.unpack(entries[0].bytes.subarray(0, 900)), null); assert.equal(gemini.files.find((f) => f.kind === 'mmudo').identify(entries[0].bytes), null, 'files of another unit');
});

test('DMNO: names, matrix slots at their places, and no other byte moves', () => {
  const [patch, perf] = dmno.objects, P = (o, k) => o.params.find((p) => p.key === k);
  for (const [o, at, pre] of [[patch, 0, ''], [perf, 0x40, 'a'], [perf, 0x3a0, 'b']]) for (let i = 0; i < 7; i++) for (const [k, off, v, lo, hi] of [['src', 0, 10, 10, 0], ['dst', 2, 15, 15, 0], ['amt', 4, -22, 0xea, 0xff]]) {
    const d = noise(o === patch ? 'ud4' : 'xd4', 'Keep'), was = [...d], p = P(o, `${pre}${k}${i + 1}`), a = at + 0x222 + 16 * i + off; p.set(d, v); assert.equal(p.get(d), v); was[a] = lo; was[a + 1] = hi; assert.deepEqual([...d], was, p.key);
  }
  assert.equal(P(patch, 'src1').format(12), 'Newer source 12'); const d = noise('ud4', 'Keep'), tail = [...d.subarray(32)]; patch.setName(d, 'A new name'); assert.equal(patch.name(d), 'A_new_name'); assert.deepEqual([...d.subarray(32)], tail);
  for (const o of [patch, perf]) { const x = noise(o === patch ? 'ud4' : 'xd4', 'Whole'); assert.deepEqual([...o.fromCommon(o.toCommon(x)).data], [...x]); assert.match(o.fromCommon({ name: 'Bass 1' }).report.dropped[0], /only the name/); }
});

test('DMNO: a start page is not written to a unit', async () => {
  const { empty } = dmno._test, act = (o, l) => o.actions.find((a) => a.label === l), [patch, perf] = dmno.objects;
  for (const [o, k] of [[patch, 'ud4'], [perf, 'xd4']]) { assert.ok(empty(k)(o.init())); await assert.rejects(act(o, 'Write to the drive...').run({ g: {}, data: o.init() }), /no sound here/); await assert.rejects(act(o, 'Save file').run({ g: {}, data: o.init() }), /no sound here/); }
  assert.ok(!empty('ud4')(Uint8Array.from(patch.init(), (v, i) => (i === 0x41 ? 2 : v))));
  const p = noise('ud4', 'Inner'), x = Uint8Array.from(perf.init()); let out = null; await act(perf, 'Copy a patch in').run({ g: { objectData: { patch: p } }, data: x, form: async () => ({ n: '1' }), setData: (d) => { out = d; } });
  assert.deepEqual([...out.subarray(0x3a0, 0x700)], [...p]); assert.deepEqual([...out.subarray(0, 0x3a0)], [...x.subarray(0, 0x3a0)]); assert.equal(F.problem('xd4', out), '');
  let back = null; await act(perf, 'Copy a patch out').run({ g: { setObjectData: (k, d) => { back = [k, d]; } }, data: out, form: async () => ({ n: '1' }) }); assert.equal(back[0], 'patch'); assert.deepEqual([...back[1]], [...p]);
});

test('DMNO live: program change, CC 12 and CC 105, both modules', () => {
  const o = dmno.objects[2], d = o.init(), ctx = { channel: 4 }, go = (k, v) => { const p = o.params.find((x) => x.key === k); d[p.offset] = v; return o.sendParam(p, v, d, ctx); };
  assert.deepEqual(go('program', 128), [[0xc4, 127]]); assert.deepEqual(go('delay1', 1), [[0xb4, 12, 0]]); assert.deepEqual(go('delay2', 128), [[0xb5, 12, 127]]); assert.deepEqual(go('lfo2', 6), [[0xb5, 105, 107]]); assert.deepEqual(go('lfo1', 0), []);
  let x = o.init(); for (const m of [[0xb4, 105, 50], [0xb5, 12, 3], [0xc4, 9], [0xb6, 12, 9], [0xb4, 74, 9]]) x = o.receive(m, x, ctx) ?? x; assert.deepEqual([...x], [10, 0, 3, 4, 0]);
});

test('waveform files of the DMNO: 2048 samples; the Super 6 keeps its 4096', () => {
  const tri = (n) => ({ name: 'w1_x', frameLength: n, frames: [Float32Array.from({ length: n }, (_, i) => Math.sin(2 * Math.PI * i / n))] });
  for (const [def, n, ext] of [[dmno, 2048, '.wd4'], [s6, 4096, '.ws6']]) { const f = wavetableHook(def).files[0], b = new Uint8Array(f.write(tri(n))); assert.equal(f.ext, ext); assert.equal(b.length, 2 * n); assert.equal(f.read(b.buffer, `w2_a${ext}`)[0].frameLength, n); }
});

test('the drive module names no other place of the drive', async () => {
  const { readFileSync } = await import('node:fs'), src = readFileSync(new URL('../js/devices/defs/udo-drive.js', import.meta.url), 'utf8').replace(/^\/\/.*$/gm, '');
  assert.ok(!/waveforms|\.bin|init_patch|recursive|sequence/i.test(src)); assert.equal(src.match(/removeEntry\(/g).length, 3, 'the old file, a broken new one, Put back on an empty place');
});
