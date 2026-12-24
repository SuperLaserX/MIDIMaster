// The Sample files page of the Ensoniq ASR-X (js/devices/defs/ensoniq-asrx-wav.js): its AIFF files as WAV files and back, byte for byte,
// and the page's ways of writing them. In the unit's own software: tests/ensoniq-asrx-wav-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, settle, answer } from './helpers/fakedom.js';
import { Emitter } from '../js/core/emitter.js';

const restore = installFakeDom();
test.after(() => restore());
const { h } = await import('../js/core/ui/dom.js');
const { default: def } = await import('../js/devices/defs/ensoniq-asrx.js');
const { toWav, toAiff, onDisk, plainRate, USE, NAME } = await import('../js/devices/defs/ensoniq-asrx-wav.js');
const { probe, readAudio, wavBytes } = await import('../js/core/sample/file.js');
const { refusal, sampleName, partName } = await import('../js/core/sample/convert.js');
const { loopInfo, carry } = await import('../js/core/sample/loops.js');
const { aiffToWav } = await import('../js/core/wav.js');
const { memoryDir, SampleFolder } = await import('../js/core/sample/folder.js');
const { apply } = await import('../js/core/sample/editor.js');
const { sources, chunksOf } = await import('./helpers/akai-wavs.js');

const tone = (n, ch = 1, rate = 44100) => wavBytes({ channels: Array.from({ length: ch }, (_, c) => Float32Array.from({ length: n }, (_x, i) => 0.5 * Math.sin(i / (7 + c)))), rate });
const hex = (s) => Uint8Array.from(Buffer.from(s.replace(/\s/g, ''), 'hex'));
/** A file as the unit saved it in the emulator: 44.1 kHz, base note 64, loop 1000 to 2499 of 3000 frames; our own sound in it. */
const unitFile = () => {
  const head = hex('464f524d00001814 41494646 4150504c00000028454e53510002c6cf0001 000000000000000000000000000000000000000000000000000000000000 434f4d4d00000012000100000bb80010400eac464fe34d298000 494e5354000000143c00007f007f0000000100000001000000000000 4d41524b00000022 0002 0000000003e8 08626567206c6f6f7000 0001000009c3 08656e64206c6f6f7000 53534e44000017780000000000000000');
  const s = readAudio(tone(3000)).channels[0]; const o = new Uint8Array(172 + 6000); o.set(head); const v = new DataView(o.buffer); s.forEach((x, i) => v.setInt16(172 + 2 * i, Math.round(x * 32768))); return o;
};
const loopsOf = (b) => { const l = loopInfo(b); return l && [l.note, l.loops.map((x) => [x.type, x.start, x.end])]; };
const rateOf = (b) => new DataView(b.buffer, b.byteOffset).getUint32(24, true);

test('no sample dump page: the unit answers none', () => { assert.equal(def.sds, false); assert.deepEqual(def.pages.map((p) => p.key), ['samplefiles']); });

test('a file of the unit becomes a WAV file with its rate, base note and loop, and the same file again', () => {
  const own = unitFile(); const w = toWav(own);
  assert.equal(rateOf(w), 44100); assert.deepEqual(loopsOf(w), [64, [[0, 1000, 2499]]]); assert.deepEqual(readAudio(w).channels, readAudio(own).channels);
  assert.deepEqual(toAiff(w), own); assert.deepEqual(onDisk('KICK.AIF', w), own); assert.equal(onDisk('KICK.AIF', own), own);
  // changed on the way: a new file, with what is in the WAV
  const loud = w.slice(); loud[44] ^= 1; assert.deepEqual(toAiff(loud).slice(0, 172), own.slice(0, 172)); // only the sound: the unit's own first bytes stay
  const moved = w.slice(); const at = Buffer.from(w).indexOf('smpl'); new DataView(moved.buffer).setUint32(at + 8 + 44, 500, true);
  const next = toAiff(moved); assert.notDeepEqual(next, own); assert.deepEqual(loopsOf(toWav(next)), [64, [[0, 500, 2499]]]);
  const bare = carry(wavBytes(readAudio(w)), w); assert.deepEqual(loopsOf(toWav(toAiff(bare))), [64, [[0, 1000, 2499]]]); // another program dropped the unit's bytes
});

test('files of our own: note, loop and pitch, also those only the unit\'s own tuning holds', () => {
  const smpl = (w, note, cents, loop) => { const n = loop ? 60 : 36; const o = new Uint8Array(w.length + 8 + n); o.set(w); o.set(Buffer.from('smpl'), w.length); const v = new DataView(o.buffer); const p = w.length + 8; v.setUint32(4, o.length - 8, true); v.setUint32(p - 4, n, true); v.setUint32(p + 12, note, true); v.setUint32(p + 16, cents, true); if (loop) { v.setUint32(p + 28, 1, true); loop.forEach((x, i) => v.setUint32(p + 40 + 4 * i, x, true)); } return o; };
  for (const [note, cents, loop, own] of [[60, 0, null, false], [21, 0, [0, 5, 900], false], [108, 0, [1, 5, 999], false], [12, 0, null, true], [120, 0, [0, 0, 999], true], [64, 0x80000000, [0, 5, 900], true], [60, 0, [2, 5, 900], true]]) {
    const a = toAiff(smpl(tone(1000, 2, 32000), note, cents, loop)); assert.equal(Buffer.from(a).includes('ENSQ'), own); const w = toWav(a); const l = loopInfo(w);
    assert.deepEqual([rateOf(w), l.note, l.cents, l.loops.map((x) => [x.type, x.start, x.end])], [32000, note, cents, loop ? [loop] : []]);
    assert.equal(new DataView(a.buffer).getUint32(4), a.length - 8); assert.deepEqual(readAudio(a).channels, readAudio(tone(1000, 2, 32000)).channels);
  }
  // rates as the unit writes them, and what they were
  for (const [unit, r] of [[7999.4, 8000], [22051.16, 22050], [31997.6, 32000], [44102.31, 44100], [47996.35, 48000], [95992.69, 96000]]) assert.equal(plainRate(unit), r); assert.equal(plainRate(37000), 37000); assert.equal(plainRate(705600), 88200);
  // the low half of the cents is no tuning: the unit's WAV reader would take it for one
  const c = onDisk('A.WAV', smpl(tone(1000), 60, 0x47ae147a, [0, 5, 900])); assert.equal(loopInfo(c).cents, 0x47ae0000); const plain = tone(10); assert.equal(onDisk('A.WAV', plain), plain);
});

test('AIFF files of other programs, and damaged ones', () => {
  const own = Buffer.from(unitFile()); const other = Buffer.concat([own.subarray(0, 12), own.subarray(60)]); other.writeUInt32BE(other.length - 8, 4); other[46] = 50; other.write('Xnd loop', other.indexOf('end loop')); // its end mark is after the loop
  assert.deepEqual(loopsOf(toWav(new Uint8Array(other))), [50, [[0, 1000, 2498]]]);
  assert.deepEqual(loopsOf(aiffToWav(new Uint8Array(other))), [60, [[0, 1000, 2498]]]);
  for (const bad of [new Uint8Array(3), new Uint8Array(40)]) assert.equal(toWav(bad), bad);
});

test('what the unit takes, as tried in its own software, and names', async () => {
  const s = sources(); const why = async (b) => refusal(await probe(new Blob([b])), USE);
  assert.equal(await why(s.PLAIN), null); assert.equal(await why(s.EIGHT), null); assert.equal(await why(s.ODD), null); assert.equal(await why(unitFile()), null);
  assert.equal(await why(s.STEREO24), '24-bit'); assert.match(await why(s.FLOAT96), /float/); assert.match(await why(s.EXT), /extended/); assert.equal(refusal({ ...(await probe(new Blob([unitFile()]))) }, { ...USE, aiff: false }), 'Not a WAV file');
  assert.equal(sampleName('My long kick.wav', NAME), 'MYLONGKI'); assert.equal(sampleName('Kick.wav', NAME, new Set(['kick'])), 'KICK2'); assert.equal(sampleName('Longkick.wav', NAME, new Set(['longkick'])), 'LONGKIC2'); assert.equal(partName('LONGKICK', 0, 4, NAME), 'LONGKI01');
});

function setup(picked) {
  const errors = []; const page = def.pages[0]; const g = Object.assign(new Emitter(), { def, entry: { id: 'ensoniq-asrx', model: 'ASR-X', maker: 'Ensoniq' }, error: (e) => errors.push(e.message), host: { shell: {} } }); const root = h('div'); globalThis.showDirectoryPicker = async () => picked; page.view(root, g);
  const click = async (label, n = 12) => { const b = root.findAll((e) => e.tagName === 'BUTTON' && (typeof label === 'string' ? e.textContent.trim() === label : label.test(e.textContent)))[0]; assert.ok(b && !b.disabled, `button ${label}`); b.click(); await settle(n); };
  const row = (re) => root.findAll((e) => e.tagName === 'TR' && re.test(e.textContent)).at(-1); const box = (re) => root.findAll((e) => e.tagName === 'LABEL' && re.test(e.textContent))[0].findAll((e) => e.tagName === 'INPUT')[0];
  return { root, errors, st: page.stateOf(g), click, row, box, drop: async (files) => { root.childNodes[1].dispatchEvent(Object.assign(new Event('drop'), { preventDefault() {}, dataTransfer: { files, items: [] } })); await settle(12); } };
}

test('the page: files of the unit out as WAV and back over themselves, new ones as the unit\'s own kind', async () => {
  const own = unitFile(); const disk = memoryDir('A', { 'WAVES/KICK.AIF': own, 'WAVES/WIDE.WAV': sources().STEREO24, 'SOUNDS/KIT.SOU': new Uint8Array(9) }); const fold = new SampleFolder(disk); const T = setup(disk);
  assert.match(T.root.textContent, /Open the ASR-X's disk/); await T.click('Open the disk...'); assert.deepEqual(T.errors, []);
  assert.match(T.row(/KICK\.AIF/).textContent, /44\.1 kHz 16-bit mono.*ASR-X$/); assert.match(T.row(/WIDE\.WAV/).textContent, /Not taken: 24-bit/); assert.match(T.row(/KIT\.SOU/).textContent, /Not a sample/);
  // the same file from this computer: beside it, then in its place
  await T.drop([new File([toWav(own)], 'Kick.wav')]); T.st.opts.into = 'WAVES'; T.st.show(); assert.match(T.row(/Kick\.wav/).textContent, /the same sound/); assert.equal(T.root.findAll((e) => e.attrs?.['aria-label'] === 'Name for Kick.wav' || e.getAttribute?.('aria-label') === 'Name for Kick.wav')[0].value, 'KICK2');
  const over = T.box(/Replace files of the same name/); over.checked = true; over.dispatchEvent(new Event('change')); await settle(4); assert.match(T.row(/Kick\.wav/).textContent, /Replaces KICK\.AIF$|Replaces KICK\.AIF[^,]/);
  await T.click(/^Copy 1 file onto the disk/, 40); assert.deepEqual(T.errors, []); assert.deepEqual(await fold.read('WAVES/KICK.AIF'), own);
  // another length: told, since a saved sound does not load with it
  await T.drop([new File([tone(500)], 'kick.wav')]); assert.match(T.row(/kick\.wav/).textContent, /Replaces KICK\.AIF, another length/); T.st.opts.over = false; T.st.show();
  await T.click(/^Copy 1 file onto the disk/, 40); assert.deepEqual(T.errors, []); const two = await fold.read('WAVES/KICK2.AIF'); assert.equal(Buffer.from(two.subarray(0, 4)).toString(), 'FORM'); assert.deepEqual(chunksOf(toWav(two)).data, chunksOf(tone(500)).data);
  // an edit in place: still the unit's kind, loop kept, the old one in the backup folder, and back again
  T.row(/KICK\.AIF/).click(); await settle(14); const e = T.st.eds.get('WAVES/KICK.AIF'); assert.equal(e.loops, 1); apply(e, 'gain'); T.st.show(); await settle(6);
  const press = T.click('Replace the file...', 6); await answer('Replace'); await press; await settle(20); assert.deepEqual(T.errors, []);
  const now = await fold.read('WAVES/KICK.AIF'); assert.equal(Buffer.from(now.subarray(8, 12)).toString(), 'AIFF'); assert.deepEqual(loopsOf(toWav(now)), [64, [[0, 1000, 2499]]]); assert.notDeepEqual(now, own);
  const kept = (await fold.list()).files.filter((f) => /^BACKUP\/WAVES\/KICK .*\.AIF$/.test(f.path)); assert.equal(kept.length, 2); assert.deepEqual(await fold.read(kept[0].path), own);
  const back = T.click('Put back...', 6); await answer('Put back'); await back; await settle(30); assert.deepEqual(T.errors, []); assert.deepEqual(await fold.read('WAVES/KICK.AIF'), own);
});
