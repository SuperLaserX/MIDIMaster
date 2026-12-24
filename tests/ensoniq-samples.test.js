// The samples of EPS, EPS-16 PLUS and ASR-10 disk images as WAV files, and back. The disks and sounds are made here;
// what the units' own OSes do with them: ensoniq-samples-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { installFakeDom } from './helpers/fakedom.js';
import { EnsoniqDisk, emptyDisk, unpack, isDisk, KIND } from '../js/core/disk/ensoniq.js';
import { openDisk, toFiles, fromFiles, wavesOf, pieces, rateFor, rateOf } from '../js/devices/defs/ensoniq-samples.js';
import { zipBytes } from '../js/core/disk/zipwrite.js';
import { writeWav, parseWav } from '../js/core/wav.js';
import { loopInfo } from '../js/core/sample/loops.js';
import { ownInstrument, tone } from './helpers/ensoniq-disk.js';
import * as T from '../js/devices/defs/ensoniq-eps.js';
import P from '../js/devices/defs/ensoniq-eps-params.js';

const KIT = { T, P }, wav = (x, rate, loop = null) => new Uint8Array(writeWav([x], rate, loop)), same = (a, b) => !Buffer.compare(Buffer.from(a), Buffer.from(b));
function disk(blocks = 1600) { const d = emptyDisk(blocks); d.add(KIND.INSTRUMENT, 'OWN SOUNDS', ownInstrument(KIT)); d.add(5, 'A SEQUENCE', new Uint8Array(900).fill(7)); d.add(KIND.INSTRUMENT, 'A/B*C', ownInstrument(KIT, 'A/B*C')); return d; }
const counted = (d) => { let n = 0; for (let i = 0; i < d.blocks; i++) n += d.next(i) ? 0 : 1; return n; };

test('the disk: files are added, get longer and shorter, and the count of free blocks stays right', () => {
  const d = disk(), [a, s, b] = d.list(), seq = d.read(s), second = d.read(b); assert.equal(isDisk(d.b), true); assert.equal(d.free, counted(d));
  d.write(a, new Uint8Array(512 * 200).fill(3)); assert.equal(a.blocks, 200); assert.equal(d.free, counted(d)); assert.ok(d.chain(a).some((n, i, l) => i && n !== l[i - 1] + 1), 'in more than one piece');
  assert.ok(same(d.read(s), seq) && same(d.read(b), second)); d.write(a, new Uint8Array(512 * 3)); assert.equal(d.free, counted(d)); assert.equal(d.list()[0].blocks, 3);
  assert.throws(() => d.write(a, new Uint8Array(512 * 1600)), /The disk is full: "OWN SOUNDS" needs \d+ blocks more/); assert.throws(() => unpack(new Uint8Array(5000)), /not a disk image/);
});

test('WAV files have the rate, key and loop of the wavesamples; a copy has no file', async () => {
  const files = await toFiles(openDisk(disk().b), 'Own'); assert.deepEqual(files.map((f) => f.name), ['OWN SOUNDS/001 LOOP.wav', 'OWN SOUNDS/002 PING.wav', 'OWN SOUNDS/003 SHOT.wav', 'A-B-C/001 LOOP.wav', 'A-B-C/002 PING.wav', 'A-B-C/003 SHOT.wav', 'disk.json']);
  const [a, b, c] = files, x = parseWav(a.bytes.buffer); assert.equal(x.sampleRate, 29762); assert.equal(x.frames, 6000); assert.deepEqual(loopInfo(a.bytes).loops.map((l) => [l.type, l.start, l.end]), [[0, 1000, 4999]]); assert.equal(loopInfo(a.bytes).note, 60);
  assert.deepEqual(loopInfo(b.bytes).loops.map((l) => [l.type, l.start, l.end]), [[1, 1024, 4000]]); assert.equal(loopInfo(b.bytes).note, 72); assert.equal(loopInfo(c.bytes)?.loops.length ?? 0, 0); assert.equal(rateOf(rateFor(44100)), 44100); assert.equal(rateOf(rateFor(32000)), 31250);
});

test('unchanged files make the same disk, from a ZIP file, loose files and a packed single file', async () => {
  for (const size of [1600, 3200]) {
    const image = disk(size).b, keep = image.slice(), files = await toFiles(openDisk(image), 'Own'); assert.ok(same(image, keep), 'reading changes nothing');
    const r = await fromFiles([{ name: 'own.zip', bytes: zipBytes(files) }]); assert.ok(same(r.bytes, keep)); assert.deepEqual([r.changed, r.ignored, r.name, r.kind], [[], [], 'Own', 'disk']);
  }
  const one = ownInstrument(KIT), head = new Uint8Array(512); 'xxEPS File: OWN'.split('').forEach((c, i) => { head[i] = c.charCodeAt(0); }); head[0] = 13; head[1] = 10; head[0x30] = 0x1a; 'OWN SOUNDS  '.split('').forEach((c, i) => { head[0x12 + i] = c.charCodeAt(0); }); head[0x32] = 3; head[0x35] = one.length / 512;
  const packed = new Uint8Array([...head, ...one]), files = await toFiles(openDisk(packed), 'One'), r = await fromFiles(files.map((f) => ({ name: f.name, bytes: f.bytes }))); assert.equal(r.kind, 'file'); assert.ok(same(r.bytes, packed));
  files[0].bytes = wav(tone(9000, 1 / 90), 29762); const c = await fromFiles(files); assert.equal(openDisk(c.bytes).files[0].waves[0].frames, 9000);
});

test('changed files: other lengths, loops and rates; the rest of the disk stays', async () => {
  const d = disk(), files = await toFiles(openDisk(d.b.slice()), 'Own'), set = (i, b) => { files[i].bytes = b; };
  set(0, wav(tone(20000, 1 / 80), 29762, { start: 4000, end: 19999 })); set(1, wav(tone(1000, 1 / 50), 44100)); set(5, wav(tone(9001, 1 / 41, 9000), 22050));
  const r = await fromFiles(files); assert.deepEqual(r.changed, ['OWN SOUNDS/001 LOOP.wav: 6000 samples became 20000', 'OWN SOUNDS/002 PING.wav: 4096 samples became 1000, no loop in the file', 'A-B-C/003 SHOT.wav: other sound']);
  const e = openDisk(r.bytes), [a, seq, b] = e.files; assert.equal(e.disk.free, counted(e.disk)); assert.ok(same(e.disk.read(seq), d.read(d.list()[1])));
  const [one, two, three, copy] = a.waves; assert.ok(pieces(a.bytes)); assert.equal(two.mode, 0); assert.equal(two.end, 999); assert.equal(three.frames, 9001);
  // the loop reaches the last frame: the unit's loop end is one further, so one sample is added, the loop's first one
  assert.deepEqual([one.end, one.loopStart, one.loopEnd, one.mode, one.own], [20000, 4000, 20000, 2, 20008]); const v = new DataView(a.bytes.buffer, a.bytes.byteOffset + one.at + 288); assert.equal(v.getInt16(2 * 20000), v.getInt16(2 * 4000));
  assert.deepEqual([copy.source, copy.end, copy.loopStart, copy.loopEnd, copy.root], [1, 20000, 4000, 20000, 48]); assert.equal(b.waves[2].rate, 28); assert.equal(b.waves[2].root, 90); // 22321 Hz, the nearest rate, and
  assert.equal(b.waves[2].fine, -27); // the fine tuning makes up for it
  const again = await fromFiles(await toFiles(openDisk(r.bytes.slice()), 'Own')); assert.ok(same(again.bytes, r.bytes)); assert.deepEqual(again.changed, []);
});

test('errors: a missing file, no disk.json, a damaged one, a full disk', async () => {
  const files = await toFiles(openDisk(disk().b), 'Own'); await assert.rejects(fromFiles(files.slice(1)), /A WAV file is missing: OWN SOUNDS\/001 LOOP.wav\./); await assert.rejects(fromFiles(files.slice(0, -1)), /disk\.json is missing/);
  const side = JSON.parse(new TextDecoder().decode(files.at(-1).bytes)); side.rest = Buffer.from(gzipSync(Buffer.from('short'))).toString('base64'); await assert.rejects(fromFiles([...files.slice(0, -1), { name: 'disk.json', bytes: new TextEncoder().encode(JSON.stringify(side)) }]), /disk\.json is damaged/);
  files[0].bytes = wav(tone(500000, 1 / 90), 29762); await assert.rejects(fromFiles(files), /The disk is full/);
});

test('the page: the demo disk is listed, and nothing goes to the unit', async () => {
  const restore = installFakeDom(), { h } = await import('../js/core/ui/dom.js');
  try {
    for (const id of ['ensoniq-eps', 'ensoniq-epsm', 'ensoniq-eps16plus', 'ensoniq-asr10']) {
      const def = (await import(`../js/devices/defs/${id}.js`)).default, page = def.pages.find((p) => p.key === 'disksamples'), root = h('div'), sent = []; page.view(root, { demo: true, send: (m) => sent.push(m) });
      const text = root.textContent; assert.match(text, /DEMO TONES: 2 samples, 2 wavesamples/); assert.match(text, /TONE LOW/); assert.match(text, /29\.8 kHz/); assert.equal(sent.length, 0); assert.match(def.coverage, /Disk samples page/);
    }
  } finally { restore(); }
});
