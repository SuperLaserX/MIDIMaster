// The multisounds of DSM-1 disk images as WAV files, and back (korg-dsm1-disk.js). The disks are made here; what the unit's own
// program does with them: korg-dsm1-disk-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import * as D from '../js/devices/defs/korg-dsm1-disk.js';
import * as P from '../js/devices/defs/korg-dsm1-params.js';
import def from '../js/devices/defs/korg-dsm1.js';
import { writeWav, parseWav } from '../js/core/wav.js';
import { zipBytes } from '../js/core/disk/zipwrite.js';
import { work, perform, values } from './helpers/dsm1-disk.js';

const same = (a, b) => !Buffer.compare(Buffer.from(a), Buffer.from(b)), tone = (n, period) => Int16Array.from({ length: n }, (_, i) => Math.round(20000 * Math.sin((2 * Math.PI * i) / period)));
const wav = (n, period, rate, loop = null) => new Uint8Array(writeWav([tone(n, period)], rate, loop)), sounds = (s) => s.sounds.map((x) => [x.from, x.size, x.rate, x.loop && [x.loop.start, x.loop.end]]);
const put = (files, re, bytes) => { files.find((f) => re.test(f.name)).bytes = bytes; };

test('a WORK disk and a PERFORM disk: what is on them, and the same bytes again from the WAV files', async () => {
  for (const raw of [work(), perform()]) {
    const d = D.openDisk(raw.slice()), names = d.sets.map((s) => s.name); assert.deepEqual(names, d.kind === D.WORK ? ['ALPHA', 'BETA'] : ['ALPHA', 'BETA', 'GAMMA']);
    assert.deepEqual(sounds(d.sets[0]), [[0, 1000, 32000, [200, 999]], [1000, 1500, 24000, [100, 1499]], [2500, 700, 48000, null]]);
    for (const s of d.sets) assert.deepEqual([...D.wordsOf(d, s)], [...values(s.words, s.name.charCodeAt(0))], s.name);
    const files = await D.toFiles(d, 'Own'); assert.ok(same(d.b, raw), 'reading changes nothing'); assert.equal(files.length, d.kind === D.WORK ? 6 : 7);
    const w = parseWav(files[1].bytes.buffer); assert.deepEqual([w.sampleRate, w.frames, w.loop.start, w.loop.end], [24000, 1500, 100, 1499]);
    const r = await D.fromFiles([{ name: 'own.zip', bytes: zipBytes(files) }]); assert.ok(same(r.bytes, raw)); assert.deepEqual([r.name, r.changed, r.made, r.ignored], ['Own', [], [], []]);
    assert.ok(same((await D.fromFiles(files.map((f) => ({ ...f, name: f.name.replace(/^.*\//, '') })))).bytes, raw), 'loose files');
  }
});

test('changed files: longer, shorter, other rates and loops; the rest moves with them', async () => {
  for (const raw of [work(), perform()]) {
    const files = await D.toFiles(D.openDisk(raw.slice()), 'Own'), bank = raw[0x381] === D.PERFORM;
    put(files, /02 ALPHA/, wav(9000, 100, 48000, { start: 3000, end: 8999 })); put(files, /03 ALPHA/, wav(120, 12, 22050)); put(files, /01 BETA/, wav(300, 30, 32000, { start: 100, end: 250 }));
    const r = await D.fromFiles(files), [a, b] = D.openDisk(r.bytes).sets; assert.equal(r.changed.length, 3); assert.match(r.changed[0], /1500 words became 9000$/); assert.match(r.changed[1], /22050 Hz changed to 24 kHz/); assert.match(r.changed[2], /other sound and loop/);
    assert.deepEqual(sounds(a), [[0, 1000, 32000, [200, 999]], [1000, 9000, 48000, [3000, 8999]], [10000, 131, 24000, null]]); assert.equal(a.words, 10131); assert.deepEqual(sounds(b), [[0, 300, 32000, [100, 250]], [300, 5000, 32000, [4000, 4999]]]);
    const d = D.openDisk(r.bytes), old = values(3200, 65); assert.deepEqual([...D.wordsOf(d, a).subarray(0, 1000)], [...old.subarray(0, 1000)]); assert.deepEqual([...D.wordsOf(d, b).subarray(300)], [...values(5300, 66).subarray(300)]);
    if (bank) { assert.equal(b.start, 10131); assert.deepEqual([...D.wordsOf(d, d.sets[2])], [...values(900, 71)]); }
    // and back again: the settings of the sounds after the changed ones, too
    const again = await D.toFiles(D.openDisk(r.bytes.slice()), 'Own'), first = await D.toFiles(D.openDisk(raw.slice()), 'Own'); for (const re of [/02 ALPHA/, /03 ALPHA/, /01 BETA/]) put(again, re, first.find((f) => re.test(f.name)).bytes);
    const back = D.openDisk((await D.fromFiles(again)).bytes), was = D.openDisk(raw); back.sets.forEach((s, i) => { assert.ok(P.sameMultisound(s.d, was.sets[i].d), s.name); assert.deepEqual([...D.wordsOf(back, s)], [...D.wordsOf(was, was.sets[i])]); });
  }
});

test('an edited sound of the same length keeps its loop when the file has none; a sound that starts later keeps its start', async () => {
  const raw = work((d) => { d[P.SOUND_AT + 8] = 50; }), files = await D.toFiles(D.openDisk(raw), 'Own'); put(files, /01 ALPHA/, wav(1000, 50, 32000));
  const r = await D.fromFiles(files), [a] = D.openDisk(r.bytes).sets; assert.deepEqual(r.changed, ['ALPHA/01 ALPHA.wav: other sound']); assert.deepEqual(sounds(a)[0], [0, 1000, 32000, [200, 999]]); assert.equal(a.d[P.SOUND_AT + 8], 50);
});

test('other WAV files make a new WORK disk; a disk or a bank that is full is refused', async () => {
  const r = await D.fromFiles([{ name: 'b/Kick drum.wav', bytes: wav(2000, 50, 44100) }, { name: 'Kick drum.wav', bytes: wav(5, 5, 16000) }, { name: 'a.txt', bytes: new Uint8Array(3) }]), d = D.openDisk(r.bytes);
  assert.deepEqual(d.sets.map((s) => s.name), ['Kick dru', 'Kick dr2']); assert.deepEqual(r.ignored, ['a.txt']); assert.equal(d.free, D.openDisk(D.emptyDisk()).free - d.sets.length - Math.ceil((2177 - 450) / 682)); assert.equal(D.openDisk(D.emptyDisk()).free, 1595);
  await assert.rejects(D.fromFiles([{ name: 'long.wav', bytes: wav(270000, 100, 32000) }]), /270,000 words\. A multisound holds 262,144/);
  const files = await D.toFiles(D.openDisk(perform()), 'Own'); put(files, /01 BETA/, wav(256000, 100, 32000)); await assert.rejects(D.fromFiles(files), /Bank 1 is full: "BETA" is 2,056 words too long/);
  const full = await Promise.all([1, 2, 3, 4, 5].map(async (i) => ({ name: `s${i}.wav`, bytes: wav(260000, 90 + i, 32000) }))); await assert.rejects(D.fromFiles(full), /The disk is full: "s5" needs 382 KB/);
  await assert.rejects(D.fromFiles((await D.toFiles(D.openDisk(work()), 'Own')).slice(1)), /A WAV file is missing: ALPHA\/01 ALPHA\.wav/);
  assert.throws(() => D.openDisk(new Uint8Array(819200)), /800 KB/); assert.throws(() => D.openDisk(new Uint8Array(1638400)), /not a disk image of the DSM-1/); assert.throws(() => D.openDisk(new Uint8Array(9)), /not a disk image/);
});

test('start and loop start are shown from the sound itself, as on the unit\'s page F5', () => {
  const [a] = D.openDisk(work()).sets, d = a.d.slice(), get = (k) => P.MS_PARAMS.find((p) => p.key === k); assert.deepEqual(['start0', 'start1', 'loopStart1', 'start2', 'loopStart2'].map((k) => get(k).get(d)), [0, 0, 100, 0, 699]);
  get('loopStart1').set(d, 300); assert.equal(d[P.SOUND_AT + 18 + 11] | (d[P.SOUND_AT + 18 + 12] << 8), 1300);
});

test('the Disk samples page', async () => {
  const restore = installFakeDom(), { h } = await import('../js/core/ui/dom.js');
  try {
    const page = def.pages.find((p) => p.key === 'disksamples'), root = h('div'), sent = []; page.view(root, { demo: true, send: (m) => sent.push(m) }); await new Promise((r) => setTimeout(r, 50));
    assert.match(root.textContent, /WORK disk, 1,547 KB free\. 2 multisounds\./); assert.match(root.textContent, /DEMO HI: 1 sound, 16,000 words/); assert.match(root.textContent, /32\.0 kHz/); assert.equal(sent.length, 0); assert.match(def.coverage, /Disk samples page/);
  } finally { restore(); }
});
