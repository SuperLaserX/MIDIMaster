// The wavesamples of Mirage disk images as WAV files, and back (ensoniq-mirage-disk.js). The disks are made here; what the Mirage's own
// OS does with them: ensoniq-mirage-disk-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import * as D from '../js/devices/defs/ensoniq-mirage-disk.js';
import def from '../js/devices/defs/ensoniq-mirage.js';
import { writeWav, parseWav } from '../js/core/wav.js';
import { loopInfo } from '../js/core/sample/loops.js';
import { zipBytes } from '../js/core/disk/zipwrite.js';

const same = (a, b) => !Buffer.compare(Buffer.from(a), Buffer.from(b)), noise = (n, seed) => Uint8Array.from({ length: n }, (_, i) => ((Math.imul(i + seed * 7919, 2654435761) >>> 13) % 255) + 1);
const wav = (n, period, rate, loop = null) => new Uint8Array(writeWav([Int16Array.from({ length: n }, (_, i) => Math.round(20000 * Math.sin((2 * Math.PI * i) / period)))], rate, loop)), put = (files, name, bytes) => { files.find((f) => f.name === name).bytes = bytes; };
const at = (w) => 1 + 24 * w;
/** Lower 1: two wavesamples side by side (the second looped), a third over the pages of both, a fourth like the first. Upper 2: one of all pages. */
function disk() {
  const b = D.emptyDisk(); b.set(Uint8Array.from({ length: 512 }, (_, i) => i), 11 * D.TRACK + 5120);
  const x = [{ v: noise(10 * 256 - 16, 1), loop: null, pages: 10, rate: 29412, note: 60, top: 20 }, { v: noise(20 * 256 - 16, 2), loop: { start: 12, end: 15, fine: 0x90 }, pages: 20, rate: 22050, note: 48, top: 30 }];
  D.putSound(b, 0, x); const d = D.settingsOf(b, 0); D.setPages(d, 0, 2, { start: 2, end: 29, loop: null }); d.set(d.slice(at(0), at(1)), at(3)); D.setPages(d, 0, 3, { start: 0, end: 9, loop: null }); D.putSettings(b, 0, d);
  D.putSound(b, 3, [{ v: noise(65520, 3), loop: null, pages: 256, rate: 29412, note: 60, top: 60 }]); return b;
}

test('a disk: what is on it, and the same bytes again from the WAV files', async () => {
  const raw = disk(), d = D.openDisk(raw.slice()); assert.deepEqual(d.sounds.map((s) => s.ok), [true, false, false, true, false, false]); assert.equal(d.os, null);
  const [a] = d.sounds; assert.deepEqual(a.waves.slice(0, 4).map((x) => [x.start, x.end, x.loop]), [[0, 9, null], [10, 29, { start: 12, end: 15, fine: 0x90 }], [2, 29, null], [0, 9, null]]);
  const files = await D.toFiles(d, 'Own'), names = files.map((f) => f.name); assert.ok(same(d.b, raw), 'reading changes nothing'); assert.deepEqual(names.slice(0, 3), ['Lower 1/Wavesample 1+4.wav', 'Lower 1/Wavesample 2+5-8.wav', 'Lower 1/Wavesample 3.wav']);
  // the 16 samples that wait at the end of the pages are in their place again, and the end marks are left out
  const w = parseWav(files[1].bytes.buffer), v = noise(20 * 256 - 16, 2); assert.equal(w.frames, v.length); assert.deepEqual([w.loop.start, w.loop.end], [512, 5 * 256 + 0x90]); assert.deepEqual([...w.channels[0].slice(1400, 1460)].map((s) => Math.round(s * 128) + 128), [...v.slice(1400, 1460)]);
  assert.equal(parseWav(files[0].bytes.buffer).frames, 2544); assert.equal(loopInfo(files[0].bytes).note, 60); assert.equal(loopInfo(files[0].bytes).loops.length, 0); assert.ok(Math.abs(w.sampleRate / 2 ** ((loopInfo(files[1].bytes).note - 48) / 12) / 22050 - 1) < 0.003);
  const r = await D.fromFiles([{ name: 'own.zip', bytes: zipBytes(files) }]); assert.ok(same(r.bytes, raw)); assert.deepEqual([r.name, r.changed, r.made, r.ignored], ['Own', [], [], []]);
});

test('changed files: other sound, loop and length, inside the pages of the wavesample', async () => {
  const raw = disk(), files = await D.toFiles(D.openDisk(raw.slice()), 'Own'), rate = parseWav(files[1].bytes.buffer).sampleRate; put(files, 'Lower 1/Wavesample 2+5-8.wav', wav(3000, 100, rate, { start: 1000, end: 1299 }));
  const r = await D.fromFiles(files), d = D.openDisk(r.bytes), x = d.sounds[0].waves[1], m = D.memoryOf(r.bytes, 0), s = D.samplesOf(m, x); assert.deepEqual(r.changed, ['Lower 1/Wavesample 2+5-8.wav: 5,104 samples became 1,324. It shares memory with wavesample 3']);
  assert.deepEqual([x.start, x.end, x.loop], [10, 29, { start: 14, end: 15, fine: 43 }]); assert.ok(m.subarray(15 * 256 + 44, 15 * 256 + 60).every((y) => !y), 'the sound chip stops after the loop');
  for (let i = 0; i < 300; i++) assert.equal(s.v[1024 + i], s.v[1024 + (i % 300)]); for (let i = 0; i < 1300; i++) assert.equal(s.v[i], Math.min(255, Math.round((20000 / 32768) * Math.sin((2 * Math.PI * (i % 100)) / 100) * 128) + 128) || 1, `sample ${i}`);
  assert.ok(same(m.subarray(0, 2560), D.memoryOf(raw, 0).subarray(0, 2560))); assert.ok(same(D.memoryOf(r.bytes, 3), D.memoryOf(raw, 3))); assert.ok(same(r.bytes.subarray(11 * D.TRACK + 5120, 12 * D.TRACK), raw.subarray(11 * D.TRACK + 5120, 12 * D.TRACK)));
  // and back again, by the disk made from the changed one
  const again = await D.toFiles(D.openDisk(r.bytes.slice()), 'Own'), first = await D.toFiles(D.openDisk(raw.slice()), 'Own'); put(again, 'Lower 1/Wavesample 2+5-8.wav', first[1].bytes);
  const back = await D.fromFiles(again), y = D.openDisk(back.bytes).sounds[0].waves[1]; assert.deepEqual(y, D.openDisk(raw).sounds[0].waves[1]); assert.ok(same(D.memoryOf(back.bytes, 0), D.memoryOf(raw, 0)));
});

test('an edited sound of the same length keeps every other byte; a long one gets a lower rate and the same pitch', async () => {
  const raw = disk(), files = await D.toFiles(D.openDisk(raw.slice()), 'Own'), rate = parseWav(files[0].bytes.buffer).sampleRate; put(files, 'Lower 1/Wavesample 1+4.wav', wav(2544, 50, rate)); put(files, 'Upper 2/Wavesample 1-8.wav', wav(90000, 100, 44100));
  const r = await D.fromFiles(files), was = D.openDisk(raw), d = D.openDisk(r.bytes); assert.match(r.changed[0], /1\+4\.wav: other sound\. It shares memory with wavesample 3$/); assert.match(r.changed[1], /44,100 Hz changed to 29,\d\d\d Hz$/); assert.ok(same(d.sounds[0].d, was.sounds[0].d));
  put(files, 'Upper 2/Wavesample 1-8.wav', wav(200000, 100, 44100)); const q = D.openDisk((await D.fromFiles(files)).bytes).sounds[3].waves[0], o = was.sounds[3].waves[0]; assert.ok(q.note > o.note, 'its natural speed is on a higher key');
  const hz = (x, n) => x.rate * 2 ** ((n - x.note) / 12), len = 200000 * (hz(q, 60) / hz(o, 60)) * (o.rate / 44100); assert.ok(len < 65536 && len > 64000, String(len));
  put(files, 'Upper 2/Wavesample 1-8.wav', wav(500000, 100, 44100)); await assert.rejects(D.fromFiles(files), /Upper 2\/Wavesample 1-8\.wav is too long: 11\.34 s\. 65,520 samples fit, 8\.19 s at 8\.0 kHz\./);
  await assert.rejects(D.fromFiles(files.slice(1)), /A WAV file is missing: Lower 1\/Wavesample 1\+4\.wav/);
  const two = await D.toFiles(D.openDisk(raw.slice()), 'Own'); put(two, 'Lower 1/Wavesample 2+5-8.wav', wav(3000, 100, 22050)); put(two, 'Lower 1/Wavesample 3.wav', wav(3000, 90, 29412)); await assert.rejects(D.fromFiles(two), /"Lower 1\/Wavesample 2\+5-8\.wav" and "Lower 1\/Wavesample 3\.wav" share memory/);
});

test('other WAV files make a new sound disk: over the whole keyboard, or side by side', async () => {
  const one = await D.fromFiles([{ name: 'x/Low.wav', bytes: wav(20000, 100, 44100, { start: 5000, end: 14999 }) }, { name: 'a.txt', bytes: new Uint8Array(3) }]), d = D.openDisk(one.bytes); assert.deepEqual(d.sounds.map((s) => s.there), [true, true, false, false, false, false]); assert.deepEqual(one.ignored, ['a.txt']);
  const [a, b] = d.sounds.map((s) => s.waves[0]); assert.deepEqual([a.top, b.top], [30, 60]); assert.deepEqual([a.start, a.end, a.loop], [b.start, b.end, b.loop]); const hz = (x) => x.rate * 2 ** ((60 - x.note) / 12); assert.ok(Math.abs(hz(a) / 29412 - 1) < 0.002 && Math.abs(hz(b) / 29412 - 1) < 0.002, 'one pitch over both halves');
  const kit = await D.fromFiles(Array.from({ length: 20 }, (_, i) => ({ name: `d${i + 1}.wav`, bytes: wav(9000, 40 + i, 44100) }))), k = D.openDisk(kit.bytes); assert.equal(kit.made.length, 20); assert.deepEqual(k.sounds.map((s) => s.ok), [true, true, true, true, false, false]);
  const tops = [...k.sounds[0].waves, ...k.sounds[1].waves].map((x) => x.top); assert.deepEqual(tops, [2, 5, 8, 11, 14, 17, 20, 23, 26, 29, 32, 35, 38, 41, 44, 60]); assert.match(kit.made[8], /^d9\.wav: Upper 1, wavesample 1, up to key 27\. 6,002 samples, 44,100 Hz changed to 29,412 Hz$/);
  await assert.rejects(D.fromFiles([{ name: 'long.wav', bytes: wav(400000, 100, 44100) }]), /long\.wav: too long\. A sound holds 65,536 samples, 8\.2 s at 8\.0 kHz\./);
  assert.throws(() => D.openDisk(new Uint8Array(819200)), /not a disk image of the Mirage. A raw image has 450,560 bytes/); assert.throws(() => D.openDisk(new TextEncoder().encode('HXCPICFE....')), /HFE file/);
});

test('a loop starts on a page and ends where the OS allows it, and sounds the same', () => {
  const v = noise(5000, 9);
  for (const [start, end, from] of [[0, 255, 0], [700, 790, 3], [1, 40, 7], [1000, 3999, 0], [255, 2303, 64]]) {
    const r = D.fitLoop(v, { start, end }, 20 * 256, from), n = end - start + 1, first = (r.loop.start - from) * 256, last = (r.loop.end - from) * 256 + r.loop.fine; assert.equal((last - first + 1) % n, 0); assert.equal(r.v.length, last + 1);
    for (let i = 0; i <= last; i++) assert.equal(r.v[i], i <= end ? v[i] : v[start + ((i - start) % n)]);
  }
  assert.equal(D.fitLoop(v, { start: 1000, end: 3999 }, 15 * 256), null);
});

test('the Disk samples page', async () => {
  const restore = installFakeDom(), { h } = await import('../js/core/ui/dom.js');
  try {
    const page = def.pages.find((p) => p.key === 'disksamples'), root = h('div'), sent = []; page.view(root, { demo: true, send: (m) => sent.push(m) }); await new Promise((r) => setTimeout(r, 80));
    assert.match(root.textContent, /A sound disk: the Mirage cannot start from it\./); assert.match(root.textContent, /Lower 2: 1 sample/); assert.match(root.textContent, /Lower 3: not on this disk\./); assert.match(root.textContent, /29\.\d kHz at C4/); assert.equal(sent.length, 0); assert.match(def.coverage, /Disk samples page/);
  } finally { restore(); }
});
