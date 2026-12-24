// The Sample files page of the Akai S5000 / S6000, Z4 / Z8 and MPC4000 (js/devices/defs/akai-sample-files.js): what each takes,
// loops and base notes kept through every way of writing a file. In the units' own OS: tests/akai-sample-files-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, answer } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';

const restore = installFakeDom();
test.after(() => restore());
const { h } = await import('../js/core/ui/dom.js');
const { default: s5000 } = await import('../js/devices/defs/akai-s5000.js');
const { default: z4 } = await import('../js/devices/defs/akai-z4.js');
const { default: mpc } = await import('../js/devices/defs/akai-mpc4000.js');
const { _test: U, NAME, demoFiles } = await import('../js/devices/defs/akai-sample-files.js');
const { probe, readAudio, wavBytes } = await import('../js/core/sample/file.js');
const { refusal, target } = await import('../js/core/sample/convert.js');
const { loopInfo, carry } = await import('../js/core/sample/loops.js');
const { memoryDir, SampleFolder } = await import('../js/core/sample/folder.js');
const { apply } = await import('../js/core/sample/editor.js');
const { sources, made, chunksOf } = await import('./helpers/akai-wavs.js');

const loopsOf = (b) => { const l = loopInfo(b); return l && [l.note, l.loops.map((x) => [x.type, x.start, x.end])]; };
/** A looped file as the units save it: Akai's own 18 bytes at the end of the smpl chunk. */
const akaiFile = (n = 1000) => {
  const b = wavBytes({ channels: [Float32Array.from({ length: n }, (_, i) => 0.5 * Math.sin(i / 7))], rate: 44100 }); const o = new Uint8Array(b.length + 86); o.set(b); const v = new DataView(o.buffer); const p = b.length;
  o.set([0x73, 0x6d, 0x70, 0x6c, 78, 0, 0, 0, 0x47, 0, 0, 1, 0x5e], p); v.setUint32(p + 8 + 8, 22676, true); v.setUint32(p + 8 + 12, 64, true); v.setUint32(p + 8 + 28, 1, true); v.setUint32(p + 8 + 32, 18, true); v.setUint32(p + 8 + 44, 200, true); v.setUint32(p + 8 + 48, 799, true);
  o.set([2, 0, 64, 1, 5, 0, 2, 0, 0, 1], p + 68); v.setUint32(p + 78, 0, true); v.setUint32(p + 82, n, true); v.setUint32(4, o.length - 8, true); return o;
};

test('what each unit takes, as tried in its own OS', async () => {
  const src = sources(); const why = async (n, u) => refusal(await probe(new Blob([src[n]])), u);
  assert.equal(await why('PLAIN', U.S5000), null); assert.equal(await why('EIGHT', U.S5000), null); assert.equal(await why('STEREO24', U.S5000), '24-bit'); assert.equal(await why('FLOAT96', U.S5000), '96 kHz');
  assert.match(await why('EXT', U.S5000), /extended/); assert.match(await why('ODD', U.S5000), /header/);
  assert.equal(await why('STEREO24', U.Z48), null); assert.equal(await why('EIGHT', U.Z48), '8-bit'); assert.equal(await why('ODD', U.Z48), null); assert.match(await why('EXT', U.Z48), /extended/); assert.equal(await why('LOOP192', U.MPC), '192 kHz');
  const eight = target(await probe(new Blob([src.EIGHT])), U.S5000); assert.deepEqual([eight.bits, eight.same], [16, false]); // the unit itself makes it 16-bit
  for (const u of [U.S5000, U.Z48]) for (const [n, b] of Object.entries(src)) assert.equal(refusal(await probe(new Blob([await made(b, u)])), u), null, n);
  assert.equal(await made(src.PLAIN, U.S5000), src.PLAIN);
});

test('loops and base note: exact at the same rate, moved along at another, left out when the length was edited', async () => {
  const src = sources();
  assert.deepEqual(loopsOf(src.LOOP), [64, [[0, 1000, 2499]]]); assert.deepEqual(loopsOf(src.PING), [57, [[1, 512, 2900]]]); assert.equal(loopInfo(src.PLAIN), null);
  const slow = await made(src.LOOP192, U.Z48); assert.equal(new DataView(slow.buffer).getUint32(24, true), 96000); assert.deepEqual(loopsOf(slow), [48, [[0, 2000, 3999]]]);
  const own = akaiFile(); const again = carry(wavBytes(readAudio(own)), own); assert.deepEqual(again, own);
  const half = carry(wavBytes({ channels: [new Float32Array(500)], rate: 22050 }), own); const x = loopInfo(half); assert.deepEqual([x.note, x.loops[0].start, x.loops[0].end], [64, 100, 399]); assert.deepEqual([...x.own], [2, 0, 64, 1, 5, 0, 2, 0, 0, 1, 0, 0, 0, 0, 0xf4, 1, 0, 0]);
  const cut = loopInfo(carry(wavBytes({ channels: [new Float32Array(300)], rate: 44100 }), own, false)); assert.deepEqual([cut.note, cut.loops, cut.own], [64, [], null]);
  for (const bad of [new Uint8Array(3), own.slice(0, own.length - 40), new Uint8Array(200).fill(255)]) assert.doesNotThrow(() => loopInfo(bad));
});

function setup(def, picked) {
  const errors = []; const page = def.pages.find((p) => p.key === 'samplefiles');
  const g = Object.assign(new Emitter(), { def, entry: { id: def.id, model: def.model, maker: 'Akai' }, error: (e) => errors.push(e.message), host: { shell: {} } }); const root = h('div'); globalThis.showDirectoryPicker = async () => picked; page.view(root, g);
  const find = (label) => root.findAll((e) => e.tagName === 'BUTTON' && (typeof label === 'string' ? e.textContent.trim() === label : label.test(e.textContent)))[0];
  const click = async (label, n = 12) => { const b = find(label); assert.ok(b && !b.disabled, `button ${label}`); b.click(); await settle(n); };
  const row = (re) => root.findAll((e) => e.tagName === 'TR' && re.test(e.textContent)).at(-1);
  return { root, errors, st: page.stateOf(g), click, row, drop: async (files) => { root.childNodes[1].dispatchEvent(Object.assign(new Event('drop'), { preventDefault() {}, dataTransfer: { files, items: [] } })); await settle(12); } };
}

test('the page: any folder of a disk, copying, converting and replacing keep the loop', async () => {
  const src = sources(); const own = akaiFile();
  const disk = memoryDir('A', { 'PIANO.AKP': new Uint8Array(9), 'Looped.wav': own, 'Bad/Wide.wav': src.STEREO24, 'Bad/A name with more than 20 letters.wav': src.PLAIN });
  const T = setup(s5000, disk); assert.match(T.root.textContent, /Open the S5000\/S6000's disk/); assert.doesNotMatch(T.root.textContent, /card/i);
  await T.click('Open the disk...'); assert.deepEqual(T.errors, []); const fold = new SampleFolder(disk);
  assert.match(T.row(/Looped\.wav/).textContent, /S5000\/S6000$/); assert.match(T.row(/Wide\.wav/).textContent, /Not taken: 24-bit/); assert.match(T.row(/more than 20/).textContent, /name over 20 characters/); assert.match(T.row(/PIANO/).textContent, /Not a sample/);
  // from this computer onto the disk
  await T.drop([new File([src.LOOP192], 'Far too long a name for this unit.wav')]); assert.match(T.root.textContent, /MB of the S5000\/S6000's wave memory/);
  await T.click(/^Copy 1 file onto the disk/, 40); assert.deepEqual(T.errors, []); const name = 'Far too long a name'; const put = await fold.read(`${name}.wav`);
  assert.ok(name.length <= NAME.length); assert.equal(new DataView(put.buffer, put.byteOffset).getUint32(24, true), 48000); assert.deepEqual(loopsOf(put), [48, [[0, 1000, 1999]]]);
  // an edit of the same length keeps the loop and the unit's own bytes; one that cuts tells
  const open = async (path) => { T.row(new RegExp(path)).click(); await settle(14); return T.st.eds.get(path); };
  let e = await open('Looped.wav'); apply(e, 'gain'); T.st.show(); await settle(6); const press = T.click('Replace the file...', 6); await answer('Replace'); await press; await settle(20);
  const now = await fold.read('Looped.wav'); assert.deepEqual(T.errors, []); assert.deepEqual(chunksOf(now).smpl, chunksOf(own).smpl); assert.notDeepEqual(chunksOf(now).data, chunksOf(own).data);
  const kept = (await fold.list()).files.find((f) => f.path.startsWith('MIDIMaster backup/Looped')); assert.deepEqual(await fold.read(kept.path), own);
  e = await open('Looped.wav'); e.sel = [0, 500]; apply(e, 'keep'); T.st.show(); await settle(6); assert.match(T.root.textContent, /The length changed: the loop of the file is left out/);
  assert.deepEqual((await fold.list()).files.filter((f) => f.name === 'PIANO.AKP').length, 1);
});

test('a file of the same name is replaced when asked: the old one goes into the backup folder, the new one keeps its own loop', async () => {
  const src = sources(); const own = akaiFile(); const disk = memoryDir('A', { 'PIANO.AKP': new Uint8Array(9), 'Looped.WAV': own }); const T = setup(z4, disk); await T.click('Open the disk...'); const fold = new SampleFolder(disk);
  const box = () => T.root.findAll((e) => e.tagName === 'LABEL' && /Replace files of the same name/.test(e.textContent))[0].findAll((e) => e.tagName === 'INPUT')[0];
  await T.drop([new File([src.PING], 'Looped.wav')]); assert.equal(box().checked, false); assert.equal(T.st.opts.over ?? false, false);
  box().checked = true; box().dispatchEvent(new Event('change')); await settle(6); assert.match(T.root.textContent, /Replaces Looped\.WAV/); assert.doesNotMatch(T.root.textContent, /another length/);
  await T.click(/^Copy 1 file onto the disk/, 40); assert.deepEqual(T.errors, []); const files = (await fold.list()).files.map((f) => f.path); assert.equal(files.length, 3, files.join());
  assert.deepEqual(loopsOf(await fold.read(files.find((f) => /^Looped\.wav$/i.test(f)))), [57, [[1, 512, 2900]]]); assert.deepEqual(await fold.read(files.find((f) => /^MIDIMaster backup/.test(f))), own);
  assert.match(setup(s5000, null).root.textContent, /already is not loaded again/); assert.doesNotMatch(T.root.textContent, /already is not loaded again/);
});

test('the three definitions have the page, in their own words', () => {
  for (const [d, m] of [[s5000, 'S5000/S6000'], [z4, 'Z4/Z8'], [mpc, 'MPC4000']]) { const T = setup(d, null); assert.match(T.root.textContent, new RegExp(`Open the ${m.replace('/', '\\/')}'s disk`)); assert.match(d.coverage, /Samples as WAV files on its disks/); assert.equal(d.sds, false); }
  assert.equal(Object.keys(demoFiles()).length, 4);
});
