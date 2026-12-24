// E-mu SP-12 / SP-1200: the sounds of a MidiDisk sound disk as WAV files, and a sound disk from WAV files
// (js/devices/defs/emu-mididisk-wav.js). Made-up disks only: what the units' own programs do with these disks is in
// tests/emu-sp12-wav-emu.test.js (the emulator).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWav, writeWav } from '../js/core/wav.js';
import { wavBytes } from '../js/core/sample/file.js';
import { zipBytes } from '../js/core/disk/zipwrite.js';
import { BLOCK, describeDisk, soundBlocks } from '../js/devices/defs/emu-mididisk.js';
import { makeSounds, makeSequences } from '../js/devices/defs/emu-mididisk-unit.js';
import * as W from '../js/devices/defs/emu-mididisk-wav.js';

const w16 = (b, at) => b[at] | (b[at + 1] << 8);
const put16 = (b, at, v) => { b[at] = v & 0xff; b[at + 1] = (v >> 8) & 0xff; };
const not16 = (v) => ~v & 0xffff;
const ENTRY = 0x8f, FIRST = 0x1cf;
const noise = (n, seed) => { let x = seed * 7919 + 1; return Array.from({ length: n }, () => { x = (Math.imul(x, 1103515245) + 12345) >>> 0; return (x >>> 12) & 0xfff; }); };
const text = (bytes) => JSON.parse(new TextDecoder().decode(bytes));
const pcm = (bytes) => parseWav(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
const values = (bytes) => Array.from(pcm(bytes).channels[0], (x) => Math.round(x * 2048) + 2048);
/** Sample k of a memory part as the disk packs it. */
const sampleAt = (disk, part, k) => { const sizeA = w16(disk, 0x8b), at = 4 * BLOCK + (part ? soundBlocks(sizeA) * BLOCK : 0) + 3 * (k >> 1); return (disk[at + (k & 1)] << 4) | (k & 1 ? disk[at + 2] >> 4 : disk[at + 2] & 15); };
const tone = (rate, seconds, hz = 200, level = 0.5) => Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => level * Math.sin((2 * Math.PI * hz * i) / rate));
const wav16 = (rate, seconds, opts = {}) => new Uint8Array(writeWav([Int16Array.from(tone(rate, seconds, opts.hz, opts.level), (x) => Math.round(x * 32767))], rate, opts.loop ?? null));
const refusal = async (fn) => { try { await fn(); } catch (e) { return e.message; } return 'made'; };

/** A sound disk with what a unit's work leaves: a loop, a moved start, settings of every kind, a gap, bytes after the file. */
function workedDisk() {
  const disk = makeSounds([
    { number: 24, samples: noise(5001, 1) }, { number: 25, samples: noise(4000, 2) }, { number: 27, samples: noise(3000, 3) },
    { number: 26, samples: noise(7000, 4), part: 1 }, { number: 31, samples: noise(2501, 5), part: 1 },
  ]);
  const e = (n) => ENTRY + 10 * n;
  // User 1: plays 100-4000, loops its last 1500 samples; the 5 samples of its start are in the table
  put16(disk, e(24) + 2, 100); put16(disk, e(24) + 4, not16(3900)); put16(disk, e(24) + 6, 2500); put16(disk, e(24) + 8, not16(1500));
  disk.set([1, 0x12, 2, 0x34, 3, 0x56, 4, 0x78, 5, 0x9a], FIRST + 240);
  // User 2: decay mode, value 9, channel 3
  disk[e(25)] = 0x80 | (5 << 3) | 2; disk[e(25) + 1] = (9 << 3) | 7;
  // User 4: its place is 100 samples shorter than what follows it in the memory (a gap behind it)
  put16(disk, 1 + 4 * 27 + 2, 2900);
  // one of the unit's own sounds has settings
  put16(disk, 1 + 4 * 3, 0x1234); put16(disk, 1 + 4 * 3 + 2, 0x0800); disk.set([0x0b, 0x83, 0x34, 0x12, 0x10, 0xf8, 0, 0, 0xfd, 0xff], e(3));
  disk[0x8d] = 0x1a; disk[0x8e] = 0x11;
  const out = new Uint8Array(disk.length + 2 * BLOCK);
  out.set(disk); out.fill(0xa5, disk.length);
  return out;
}

test('the sounds of a disk: place, what plays, loop, mode, channel, memory use', () => {
  const disk = workedDisk(), table = W.soundTable(disk);
  assert.deepEqual(table.map((s) => [s.number, s.label, s.part, s.start, s.samples]), [[3, 'Sound 4', -1, 0x1234, 0x800], [24, 'User 1', 0, 0, 5001], [25, 'User 2', 0, 5001, 4000], [26, 'User 3', 1, 0, 7000], [27, 'User 4', 0, 9001, 2900], [31, 'User 8', 1, 7000, 2501]]);
  const u1 = table[1], u2 = table[2];
  assert.deepEqual([u1.from, u1.to, u1.loop, u1.mode, u1.value, u1.channel], [100, 4000, { start: 2500, samples: 1500 }, 'tune', 16, 7]);
  assert.deepEqual([u2.from, u2.to, u2.loop, u2.mode, u2.value, u2.channel], [0, 3990, null, 'decay', 9, 3]);
  const info = W.soundsInfo(disk);
  assert.deepEqual([info.turbo, info.own, info.use], [true, true, [{ part: 1, used: 12001, room: 0xfffe }, { part: 2, used: 9501, room: 0xfffe }]]);
  assert.equal(W.useText(info.use), '0.46 s of 2.51 s in part 1, 0.36 s of 2.51 s in part 2');
  assert.equal(info.sounds[1].seconds, '0.19');
  // a unit without the Turbo memory: one part
  const small = makeSounds([{ number: 24, samples: noise(3000, 1) }], { turbo: false }), si = W.soundsInfo(small);
  assert.deepEqual([si.turbo, si.own, si.use, W.useText(si.use)], [false, false, [{ part: 1, used: 3000, room: 0x7ffe }], '0.12 s of 1.25 s']);
  assert.equal(W.seconds(26040), '1.00');
  assert.equal(W.RATE, 26040);
});

test('Save sounds as WAV: one file for each user sound in the unit\'s format, and sounds.json', () => {
  const disk = workedDisk(), out = W.exportSounds(disk, { disk: 'My disk' });
  assert.deepEqual(out.files.map((f) => f.name), ['User 1.wav', 'User 2.wav', 'User 3.wav', 'User 4.wav', 'User 8.wav', 'sounds.json']);
  assert.equal(out.sounds, 5);
  const u1 = out.files[0].bytes, w = pcm(u1);
  assert.deepEqual([w16(u1, 20), w16(u1, 22), w.sampleRate, w16(u1, 34), w.channels.length, w.channels[0].length], [1, 1, 26040, 16, 1, 5001], 'PCM, one channel, 26040 Hz, 16 bits, as long as the sound\'s place');
  assert.deepEqual(values(u1), noise(5001, 1), 'the samples: 12 bits in the upper bits of 16');
  assert.equal(new DataView(u1.buffer, u1.byteOffset).getInt16(44, true), (noise(1, 1)[0] - 2048) * 16);
  assert.deepEqual(w.loop, { start: 2500, end: 3999 }, 'the loop as the WAV file\'s loop');
  assert.equal(pcm(out.files[1].bytes).loop, null);
  assert.deepEqual(values(out.files[3].bytes).length, 2900);
  const side = text(out.files[5].bytes);
  assert.deepEqual([side.format, side.version, side.disk, side.rate, side.bits], ['mididisk-sounds', 1, 'My disk', 26040, 12]);
  assert.deepEqual(side.sounds.map((s) => [s.sound, s.number, s.file, s.part, s.start, s.samples, s.plays, s.loop, s.channel]), [
    ['User 1', 24, 'User 1.wav', 1, 0, 5001, [100, 4000], [2500, 1500], 7], ['User 2', 25, 'User 2.wav', 1, 5001, 4000, [0, 3990], null, 3],
    ['User 3', 26, 'User 3.wav', 2, 0, 7000, [0, 6990], null, 7], ['User 4', 27, 'User 4.wav', 1, 9001, 2900, [0, 2990], null, 8], ['User 8', 31, 'User 8.wav', 2, 7000, 2501, [0, 2491], null, 8],
  ]);
  assert.deepEqual([side.sounds[0].tune, side.sounds[1].decay, 'tune' in side.sounds[1]], [16, 9, false]);
  assert.ok(side.rest.some((r) => r.part === 1 && r.at === 11901), 'the 100 samples behind User 4 belong to no sound: kept');
  assert.equal(atob(side.header).length, 4 * BLOCK); assert.equal(atob(side.after).length, 2 * BLOCK);
  // refusals
  assert.throws(() => W.exportSounds(makeSequences([{ number: 1, bytes: [1, 2] }])), /This disk holds no sounds\./);
  assert.throws(() => W.exportSounds(new Uint8Array(0)), /This disk holds no sounds\./);
  assert.throws(() => W.exportSounds(disk.subarray(0, 20 * BLOCK)), /The sound file on this disk is not complete\./);
  assert.equal(W.exportSounds(makeSounds([])).sounds, 0, 'a sound disk without user sounds: no WAV file');
});

test('disk -> WAV files -> disk: the same bytes (loose files, a ZIP file, any order, other files beside them)', async () => {
  const disk = workedDisk(), out = W.exportSounds(disk, { disk: 'My disk' });
  let r = await W.diskFromFiles(out.files, { model: 'sp12' });
  assert.equal(r.exact, true); assert.deepEqual(Array.from(r.bytes), Array.from(disk));
  assert.deepEqual([r.name, r.text, r.changed, r.ignored], ['My disk', 'The same disk as the one the files came from.', [], []]);
  r = await W.diskFromFiles([{ name: 'My disk-sounds.zip', bytes: zipBytes(out.files) }], { model: 'sp1200' });
  assert.equal(r.exact, true); assert.deepEqual(Array.from(r.bytes), Array.from(disk));
  const mixed = [...out.files].reverse().map((f) => ({ name: `C:\\some folder\\${f.name.toUpperCase().replace('SOUNDS.JSON', 'sounds.json')}`, bytes: f.bytes }));
  r = await W.diskFromFiles([...mixed, { name: 'notes.txt', bytes: new Uint8Array(3) }, { name: 'other.json', bytes: new TextEncoder().encode('{"a":1}') }], { model: 'sp12' });
  assert.equal(r.exact, true); assert.deepEqual(Array.from(r.bytes), Array.from(disk));
  assert.deepEqual(r.ignored.sort(), ['notes.txt', 'other.json']); assert.match(r.text, /Not used: /);
  // a disk as the unit writes it by itself, with a sound of an odd length at the end of a part
  const plain = makeSounds([{ number: 24, samples: noise(999, 7) }, { number: 30, samples: noise(1, 8), part: 1 }]);
  r = await W.diskFromFiles(W.exportSounds(plain).files, {});
  assert.equal(r.exact, true); assert.deepEqual(Array.from(r.bytes), Array.from(plain)); assert.equal(r.name, 'Disk');
});

test('a changed WAV file of the same length: the sound keeps its place and settings; the first 5 samples as the unit keeps them', async () => {
  const disk = workedDisk(), out = W.exportSounds(disk, { disk: 'My disk' });
  const files = out.files.map((f) => ({ name: f.name, bytes: f.bytes.slice() }));
  const other = noise(7000, 99);
  files[2].bytes = new Uint8Array(writeWav([Int16Array.from(other, (v) => (v - 2048) << 4)], 26040)); // User 3, sound 26
  const r = await W.diskFromFiles(files, { model: 'sp12' });
  assert.deepEqual([r.exact, r.changed, r.bytes.length], [false, ['User 3'], disk.length]);
  assert.equal(r.text, '5 sounds; changed: User 3. The other sounds and all settings are as before.');
  assert.deepEqual(Array.from(r.bytes.subarray(0, FIRST)), Array.from(disk.subarray(0, FIRST)), 'tables and settings are as before');
  // the unit keeps the 5 samples of a sound's start in its table and silence in the memory; for sound 26 at 1CFh + 4 (10 * 26 in 8 bits)
  assert.deepEqual(Array.from(r.bytes.subarray(FIRST + 4, FIRST + 14)), other.slice(0, 5).flatMap((v) => [v & 15, v >> 4]));
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6999].map((k) => sampleAt(r.bytes, 1, k)), [2048, 2048, 2048, 2048, 2048, other[5], other[6999]]);
  assert.deepEqual(Array.from(r.bytes.subarray(FIRST + 14, 4 * BLOCK)), Array.from(disk.subarray(FIRST + 14, 4 * BLOCK)));
  assert.deepEqual(values(W.exportSounds(r.bytes).files[0].bytes), noise(5001, 1), 'the other sounds are as before');
  // User 1 (sound 24) plays from 100: its 5 samples are taken from there, to 1CFh + 240
  const f2 = out.files.map((f) => ({ name: f.name, bytes: f.bytes.slice() })), u1 = noise(5001, 55);
  f2[0].bytes = new Uint8Array(writeWav([Int16Array.from(u1, (v) => (v - 2048) << 4)], 26040));
  const r2 = await W.diskFromFiles(f2, { model: 'sp12' });
  assert.deepEqual(r2.changed, ['User 1']);
  assert.deepEqual(Array.from(r2.bytes.subarray(FIRST + 240, FIRST + 250)), u1.slice(100, 105).flatMap((v) => [v & 15, v >> 4]));
  assert.deepEqual([99, 100, 104, 105].map((k) => sampleAt(r2.bytes, 0, k)), [u1[99], 2048, 2048, u1[105]]);
});

test('Make a disk from WAV files: each sound laid out as the unit lays out a sound that it samples', async () => {
  const a = Array.from({ length: 3001 }, (_, i) => 100 + i), b = Array.from({ length: 2000 }, (_, i) => 4000 - i);
  const made = W.makeDisk([{ name: 'a', samples: Uint16Array.from(a) }, { name: 'b', samples: Uint16Array.from(b), loop: { start: 500, end: 1499 } }]);
  const d = made.bytes, info = describeDisk(d);
  assert.deepEqual([info.type, info.complete, d.length % BLOCK, d[0]], ['sounds', true, 0, 0x18]);
  // 5 samples of silence, the sound, to an even count, and 10 samples that never play
  assert.deepEqual(made.sounds.map((s) => [s.label, s.number, s.part, s.start, s.samples, s.frames, s.loop]), [['User 1', 24, 1, 0, 3016, 3001, false], ['User 2', 25, 1, 3016, 2016, 2000, true]]);
  assert.deepEqual(made.use, [{ part: 1, used: 5032, room: 0xfffe }, { part: 2, used: 0, room: 0xfffe }]);
  assert.deepEqual([w16(d, 0x8b), w16(d, 0x89), d[0x8d], d[0x8e], w16(d, 0x30f)], [5032, 0, 0, 0x1f, 0xffff]);
  assert.deepEqual([0, 4, 5, 3005, 3006, 3015, 3016, 3020, 3021].map((k) => sampleAt(d, 0, k)), [2048, 2048, 100, 3100, 2048, 2048, 2048, 2048, 4000]);
  assert.deepEqual(Array.from(d.subarray(ENTRY + 240, ENTRY + 250)), [24 | 6, 0x87, 0, 0, ...[not16(3006) & 0xff, not16(3006) >> 8], 0, 0, 0xfd, 0xff], 'plays all but the last 10; tuning in the middle; the first memory part; no loop');
  // the file's loop: the sound plays to the loop's end, and the loop is the end of what plays
  const t = W.soundTable(d)[1];
  assert.deepEqual([t.from, t.to, t.loop], [0, 5 + 1500, { start: 5 + 500, samples: 1000 }]);
  assert.deepEqual(Array.from(d.subarray(FIRST + 240, FIRST + 260)), Array(10).fill([0, 0x80]).flat(), 'silence as the 5 kept samples of both');
  // a file that starts with 5 samples of silence already (one that came from the unit) gets no more
  const own = W.makeDisk([{ name: 'c', samples: Uint16Array.from([2048, 2048, 2048, 2048, 2048, ...a.slice(0, 95)]) }]);
  assert.deepEqual([own.sounds[0].samples, sampleAt(own.bytes, 0, 5)], [110, 100]);
  // User 3-8: the unit keeps their 5 samples at 1CFh + 10n - 256
  const six = W.makeDisk([24, 25, 26, 27, 28, 29].map((n) => ({ name: `s${n}`, samples: Uint16Array.from(a.slice(0, 50)) })));
  assert.deepEqual(Array.from(six.bytes.subarray(FIRST, FIRST + 44)), [0, 0, 0, 0, ...Array(20).fill([0, 0x80]).flat()]);
  assert.deepEqual(Array.from(six.bytes.subarray(FIRST + 260, FIRST + 300)), Array(40).fill(0));
});

test('placement: the unit\'s own rule (the fuller part first), then any way that fits; never over both parts', () => {
  const s = (name, n, more = {}) => ({ name, samples: new Uint16Array(n).fill(1000), ...more });
  let r = W.makeDisk([s('a', 30000), s('b', 30000), s('c', 30000)]);
  assert.deepEqual(r.sounds.map((x) => [x.part, x.start, x.samples]), [[1, 0, 30016], [1, 30016, 30016], [2, 0, 30016]]);
  // the unit's rule leaves no place for the last one here; another order of the parts does
  r = W.makeDisk([s('a', 19985), s('b', 19985), s('c', 39985), s('d', 44985)]);
  assert.equal(r.sounds.length, 4);
  assert.ok(r.use.every((u) => u.used <= 0xfffe)); assert.equal(r.use[0].used + r.use[1].used, 125000);
  for (const part of [1, 2]) { let at = 0; for (const x of r.sounds.filter((q) => q.part === part).sort((p, q) => p.start - q.start)) { assert.equal(x.start, at); at += x.samples; } }
  assert.throws(() => W.makeDisk([s('a', 40000), s('b', 40000), s('c', 40000)]), /^Error: The sounds need 4\.61 s\. The unit has 2 parts of 2\.51 s, and a sound cannot go over both\. Take fewer or shorter sounds\.$/);
  assert.throws(() => W.makeDisk([s('long one', 65520)]), /^Error: "long one" is 2\.52 s long\. One sound can be 2\.51 s at most\.$/);
  assert.equal(W.makeDisk([s('fits', 65519)]).use[0].used, 65534, 'the longest sound: 65519 samples');
  assert.throws(() => W.makeDisk(Array.from({ length: 9 }, (_, i) => s(`s${i}`, 10))), /^Error: A disk holds 8 user sounds\. 9 files were selected\.$/);
  assert.throws(() => W.makeDisk([]), /No sounds were given\./);
  assert.throws(() => W.makeDisk([s('empty', 0)]), /"empty" has no sound\./);
  // without the Turbo memory: one part of 32766 samples
  r = W.makeDisk([s('a', 20000), s('b', 12000)], { turbo: false });
  assert.deepEqual([r.use, w16(r.bytes, 0x30f), r.sounds.map((x) => x.part)], [[{ part: 1, used: 32032, room: 0x7ffe }], 0x9fff, [1, 1]]);
  assert.throws(() => W.makeDisk([s('a', 20000), s('b', 13000)], { turbo: false }), /^Error: The sounds need 1\.27 s\. The unit has 1\.25 s\. Take fewer or shorter sounds\.$/);
  // slots: a given user sound number is kept, the others fill the free ones
  r = W.makeDisk([s('x', 100), s('y', 100, { slot: 0 }), s('z', 100, { slot: 6 })]);
  assert.deepEqual(r.sounds.map((x) => [x.label, x.name]), [['User 1', 'y'], ['User 2', 'x'], ['User 7', 'z']]);
  assert.throws(() => W.makeDisk([s('x', 100, { slot: 2 }), s('y', 100, { slot: 2 })]), /Two files have the same user sound number\./);
});

test('a disk to start from: the unit\'s own 24 sounds keep their settings, its user sounds are replaced', async () => {
  const base = workedDisk();
  const r = await W.diskFromFiles([{ name: 'kick.wav', bytes: wav16(26040, 0.1) }, { name: 'User 5.wav', bytes: wav16(26040, 0.05) }], { model: 'sp12', base });
  assert.deepEqual([r.exact, r.name, r.sounds.map((s) => [s.label, s.name, s.frames])], [false, 'Sounds from WAV', [['User 1', 'kick.wav', 2604], ['User 5', 'User 5.wav', 1302]]]);
  assert.equal(r.text, '2 sounds. Memory used: 0.15 s of 2.51 s in part 1, 0.00 s of 2.51 s in part 2.');
  const d = r.bytes;
  assert.deepEqual(Array.from(d.subarray(1, 97)), Array.from(base.subarray(1, 97)), 'the places of sounds 0-23');
  assert.deepEqual(Array.from(d.subarray(ENTRY, ENTRY + 240)), Array.from(base.subarray(ENTRY, ENTRY + 240)), 'and their settings');
  assert.equal(d[0x8e], 0x11, 'the default decay of the base');
  assert.deepEqual(W.soundTable(d).filter((s) => s.number >= 24).map((s) => s.number), [24, 28], 'the base\'s user sounds are gone');
  assert.deepEqual([d[ENTRY + 250], d[ENTRY + 251], w16(d, ENTRY + 254)], [0xaa, 0x80, not16(2)], 'an empty user sound keeps channel and mode');
  assert.equal(W.soundsInfo(d).own, true);
  // an SP-12 without a disk to start from: refused; the SP-1200 starts from nothing
  assert.match(await refusal(() => W.diskFromFiles([{ name: 'kick.wav', bytes: wav16(26040, 0.1) }], { model: 'sp12' })), /^Put a sound disk of this unit in the drive first\. The new disk takes the settings of the unit's own 24 sounds from it\. To make one, save the sounds on the unit \(function 32\)\.$/);
  assert.match(await refusal(() => W.diskFromFiles([{ name: 'kick.wav', bytes: wav16(26040, 0.1) }], { model: 'sp12', base: makeSequences([{ number: 1, bytes: [1] }]) })), /^Put a sound disk of this unit/);
  const n = await W.diskFromFiles([{ name: 'kick.wav', bytes: wav16(26040, 0.1) }], { model: 'sp1200' });
  assert.deepEqual([n.sounds.length, W.soundsInfo(n.bytes).own, n.turbo], [1, false, true]);
  assert.deepEqual(Array.from(n.bytes.subarray(0, 4 * BLOCK)).filter((v, i) => i >= ENTRY && i < ENTRY + 240).slice(0, 20), [6, 0x80, 0, 0, 0xfd, 0xff, 0, 0, 0xfd, 0xff, 7, 0x80, 0, 0, 0xfd, 0xff, 0, 0, 0xfd, 0xff]);
  // a base without the Turbo memory: one part
  const small = makeSounds([{ number: 24, samples: noise(100, 1) }], { turbo: false });
  const s = await W.diskFromFiles([{ name: 'a.wav', bytes: wav16(26040, 1.0) }], { model: 'sp12', base: small });
  assert.equal(s.text, '1 sound. Memory used: 1.00 s of 1.25 s.');
  assert.equal(await refusal(() => W.diskFromFiles([{ name: 'a.wav', bytes: wav16(26040, 1.3) }], { model: 'sp12', base: small })), 'a.wav: It is 1.30 s long. One sound can be 1.25 s at most.');
});

test('the settings blocks of a unit with no sounds', () => {
  const head = W.emptyHead(true);
  assert.deepEqual([head.length, head[0], head[0x8e], w16(head, 0x30f), w16(W.emptyHead(false), 0x30f)], [4 * BLOCK, 0x18, 0x1f, 0xffff, 0x9fff]);
  for (let n = 0; n < 32; n++) assert.deepEqual(Array.from(head.subarray(ENTRY + 10 * n, ENTRY + 10 * n + 10)), [n | 6, 0x80, 0, 0, 0xfd, 0xff, 0, 0, 0xfd, 0xff]);
  assert.ok(head.subarray(1, 0x8e).every((v) => v === 0) && head.subarray(FIRST, 0x30f).every((v) => v === 0));
});

/** A WAV file with 8 bits by hand (the app's writer makes none). */
function wav8(rate, x) {
  const out = new Uint8Array(44 + x.length + (x.length & 1)), v = new DataView(out.buffer);
  const tag = (at, s) => { for (let i = 0; i < 4; i++) out[at + i] = s.charCodeAt(i); };
  tag(0, 'RIFF'); v.setUint32(4, out.length - 8, true); tag(8, 'WAVE'); tag(12, 'fmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true);
  tag(36, 'data'); v.setUint32(40, x.length, true);
  for (let i = 0; i < x.length; i++) out[44 + i] = Math.max(0, Math.min(255, Math.round(x[i] * 128) + 128));
  return out;
}
/** An AIFF file by hand: 16 bits, one channel. */
function aiff(rate, x) {
  const n = x.length, out = new Uint8Array(54 + 2 * n), v = new DataView(out.buffer);
  const tag = (at, s) => { for (let i = 0; i < 4; i++) out[at + i] = s.charCodeAt(i); };
  tag(0, 'FORM'); v.setUint32(4, out.length - 8); tag(8, 'AIFF'); tag(12, 'COMM'); v.setUint32(16, 18); v.setUint16(20, 1); v.setUint32(22, n); v.setUint16(26, 16);
  const e = Math.floor(Math.log2(rate)); v.setUint16(28, 16383 + e); v.setUint32(30, Math.round(rate * 2 ** (31 - e)));
  tag(38, 'SSND'); v.setUint32(42, 8 + 2 * n);
  for (let i = 0; i < n; i++) v.setInt16(54 + 2 * i, Math.round(x[i] * 32767));
  return out;
}

test('other sound files are converted: any rate, bit depth and channel count to 26040 Hz, one channel, 12 bits', async () => {
  const want = (k, level = 0.5, hz = 200) => Math.round(level * Math.sin((2 * Math.PI * hz * k) / 26040) * 2048) + 2048;
  const near = (got, level, tol) => { let w = 0; for (let k = 100; k < got.length - 100; k++) w = Math.max(w, Math.abs(got[k] - want(k, level))); assert.ok(w <= tol, `at most ${tol} steps off: ${w}`); };
  // 44.1 kHz, two channels, 16 bits: the channels are mixed
  const l = tone(44100, 0.2, 200, 0.8), r = tone(44100, 0.2, 200, 0.2);
  let s = await W.audioToSamples(wavBytes({ channels: [l, r], rate: 44100, bits: 16 }));
  assert.deepEqual([s.samples.length, s.lowered, s.changed, s.loop], [5208, false, true, null]); near(s.samples, 0.5, 3);
  // 48 kHz, 24 bits; 96 kHz float; 22.05 kHz, 8 bits; AIFF at 32 kHz
  s = await W.audioToSamples(wavBytes({ channels: [tone(48000, 0.2)], rate: 48000, bits: 24 })); assert.equal(s.samples.length, 5208); near(s.samples, 0.5, 3);
  s = await W.audioToSamples(wavBytes({ channels: [tone(96000, 0.2)], rate: 96000, bits: 32, float: true })); assert.equal(s.samples.length, 5208); near(s.samples, 0.5, 3);
  s = await W.audioToSamples(wav8(22050, tone(22050, 0.2))); assert.equal(s.samples.length, 5208); near(s.samples, 0.5, 24);
  s = await W.audioToSamples(aiff(32000, tone(32000, 0.2))); assert.equal(s.samples.length, 5208); near(s.samples, 0.5, 3);
  // the unit's own rate: sample for sample, 16 bits rounded to 12
  const x = tone(26040, 0.1);
  s = await W.audioToSamples(wavBytes({ channels: [x], rate: 26040, bits: 16 }));
  assert.equal(s.changed, false);
  assert.deepEqual(Array.from(s.samples.subarray(0, 300)), Array.from(pcm(wavBytes({ channels: [x], rate: 26040, bits: 16 })).channels[0].subarray(0, 300), (v) => Math.round(v * 2048) + 2048));
  // a float file louder than full level: lowered to full level, not clipped
  const loud = tone(26040, 0.1, 200, 2.0);
  s = await W.audioToSamples(wavBytes({ channels: [loud], rate: 26040, bits: 32, float: true }));
  assert.equal(s.lowered, true);
  assert.ok(Math.max(...s.samples) >= 4090 && Math.min(...s.samples) <= 6 && Math.abs(s.samples[10] - want(10, 1.0)) <= 2);
  const made = await W.diskFromFiles([{ name: 'loud.wav', bytes: wavBytes({ channels: [loud], rate: 26040, bits: 32, float: true }) }], { model: 'sp1200' });
  assert.match(made.text, /Level lowered: loud\.wav\./); assert.deepEqual(made.lowered, ['loud.wav']);
  // a loop of the file goes with the rate
  s = await W.audioToSamples(wav16(52080, 0.2, { loop: { start: 2000, end: 5999 } }));
  assert.deepEqual([s.samples.length, s.loop], [5208, { start: 1000, end: 2999 }]);
  // too long for a memory part: refused before any work, nothing cut
  assert.equal(await refusal(() => W.audioToSamples(wav16(8000, 2.6))), 'It is 2.60 s long. One sound can be 2.51 s at most.');
  assert.notEqual(await refusal(() => W.audioToSamples(new Uint8Array(100))), 'made', 'bytes that are no sound file: refused');
});

test('the files of a disk, changed in length or number: new sounds that keep their user number, channel and mode', async () => {
  const disk = workedDisk(), out = W.exportSounds(disk, { disk: 'My disk' });
  // User 2 (decay mode, value 9, channel 3) replaced by a shorter file; User 3 left out
  const files = out.files.filter((f) => f.name !== 'User 3.wav').map((f) => (f.name === 'User 2.wav' ? { name: f.name, bytes: wav16(44100, 0.05) } : f));
  const r = await W.diskFromFiles(files, { model: 'sp12' });
  assert.deepEqual([r.exact, r.name, r.sounds.map((s) => s.label)], [false, 'My disk', ['User 1', 'User 2', 'User 4', 'User 8']]);
  const t = W.soundTable(r.bytes).filter((s) => s.number >= 24);
  assert.deepEqual(t.map((s) => [s.label, s.mode, s.value, s.channel]), [['User 1', 'tune', 16, 7], ['User 2', 'decay', 9, 3], ['User 4', 'tune', 16, 8], ['User 8', 'tune', 16, 8]]);
  assert.deepEqual(Array.from(r.bytes.subarray(ENTRY, ENTRY + 240)), Array.from(disk.subarray(ENTRY, ENTRY + 240)), 'the settings of the unit\'s own sounds come from sounds.json');
  assert.deepEqual([t[0].from, t[0].to, t[0].loop], [0, 4005, { start: 2505, samples: 1500 }], 'the loop of User 1 came with its WAV file (5 samples later: the silence in front), and it plays to the loop\'s end');
  // two files named for the same user sound: the order of the names decides
  const two = await W.diskFromFiles([{ name: 'b/User 2.wav', bytes: wav16(26040, 0.02) }, { name: 'a/user 2.WAV', bytes: wav16(26040, 0.03) }], { model: 'sp1200' });
  assert.deepEqual(two.sounds.map((s) => [s.label, s.frames]), [['User 1', 521], ['User 2', 781]]);
});

test('what is refused, with a text for the user', async () => {
  const disk = workedDisk(), out = W.exportSounds(disk), side = out.files.at(-1);
  assert.equal(await refusal(() => W.diskFromFiles([side], {})), 'No WAV files were selected.');
  assert.equal(await refusal(() => W.diskFromFiles([{ name: 'a.txt', bytes: new Uint8Array(4) }], {})), 'No WAV files were selected.');
  assert.equal(await refusal(() => W.diskFromFiles([...out.files, { name: 'x/sounds.json', bytes: side.bytes }], {})), 'Select the files of one disk: 2 settings files were found.');
  const newer = new TextEncoder().encode(JSON.stringify({ ...text(side.bytes), version: 2 }));
  assert.equal(await refusal(() => W.diskFromFiles([...out.files.slice(0, 5), { name: 'sounds.json', bytes: newer }], {})), 'The settings file is from a newer version of the app, or is damaged.');
  const broken = new TextEncoder().encode(JSON.stringify({ ...text(side.bytes), header: 'AAAA' }));
  assert.equal(await refusal(() => W.diskFromFiles([...out.files.slice(0, 5), { name: 'sounds.json', bytes: broken }], {})), 'The settings file is damaged.');
  const junk = new TextEncoder().encode(JSON.stringify({ ...text(side.bytes), header: '***' }));
  assert.equal(await refusal(() => W.diskFromFiles([...out.files.slice(0, 5), { name: 'sounds.json', bytes: junk }], {})), 'The settings file is damaged.');
  // the same when the WAV files are not the disk's own (new sounds would start from that header)
  assert.equal(await refusal(() => W.diskFromFiles([{ name: 'User 1.wav', bytes: wav16(26040, 0.01) }, { name: 'sounds.json', bytes: broken }], {})), 'The settings file is damaged.');
  assert.equal(W.readSidecar(new TextEncoder().encode('{"format":"other"}')), null);
  assert.equal(W.readSidecar(new Uint8Array([1, 2, 3])), null);
  assert.match(await refusal(() => W.diskFromFiles([{ name: 'bad.wav', bytes: new Uint8Array(64) }], { model: 'sp1200' })), /^bad\.wav: /);
  assert.equal(await refusal(() => W.diskFromFiles(Array.from({ length: 9 }, (_, i) => ({ name: `s${i}.wav`, bytes: wav16(26040, 0.01) })), { model: 'sp1200' })), 'A disk holds 8 user sounds. 9 files were selected.');
  assert.equal(await refusal(() => W.diskFromFiles([1, 2, 3].map((i) => ({ name: `s${i}.wav`, bytes: wav16(26040, 2.0) })), { model: 'sp1200' })), 'The sounds need 6.00 s. The unit has 2 parts of 2.51 s, and a sound cannot go over both. Take fewer or shorter sounds.');
});
