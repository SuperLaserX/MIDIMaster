// Volumes of the SU700 on images of its SCSI hard disks (js/devices/defs/yamaha-su700-hard.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import * as HD from '../js/devices/defs/yamaha-su700-hard.js';
import * as W from '../js/devices/defs/yamaha-su700-work.js';
import { openDisk, newDisk } from '../js/devices/defs/yamaha-sfs.js';
import { volume, sameSample } from './helpers/yamaha-su700-volume.js';

const MB = 1048576, blobOf = async (x) => new Uint8Array(await x.arrayBuffer());
const names = async (hd) => (await HD.choices(hd)).map((x) => x.label);

test('the songs go to a new hard disk as one volume and come back byte for byte', async () => {
  const ws = volume('GROOVE1'); ws.others.push({ name: 'README.TXT', bytes: Uint8Array.of(1, 2, 3) });
  const out = await HD.save(ws, 'Mine', { size: 12, file: 'my.hda' }); assert.equal(out.blob.size, 12 * MB); assert.equal(out.hard.name, 'my.hda');
  const hd = await HD.open(out.blob, 'my.hda'), [o] = await HD.choices(hd); assert.equal(o.label, 'Mine'); assert.equal(hd.partitions[0].name, 'SU700 HD');
  const got = await HD.read(hd, o.value, out.blob), { ws: back, report } = W.readDisk(got.files); assert.deepEqual([got.bad, report], [[], []]); assert.equal(got.hard.volume, 'Mine');
  const a = W.volumeFiles(ws), b = W.volumeFiles(back); assert.deepEqual(b.map((f) => f.name).sort(), a.map((f) => f.name).sort());
  for (const f of a) assert.equal(Buffer.compare(Buffer.from(b.find((x) => x.name === f.name).bytes), Buffer.from(f.bytes)), 0, f.name);
  for (const t of W.usedTracks(ws.songs[2])) sameSample(back.songs[2].samples[t], ws.songs[2].samples[t]);
});

test('files stand as the unit writes them: folders, names, samples in groups of four clusters', async () => {
  const { blob } = await HD.save(volume('GROOVE1'), 'VOLUME00', { size: 12 }), p = (await openDisk(blob)).partitions[0], v = (await p.volumes())[0], top = await p.list(v.node);
  assert.deepEqual([p.cluster, p.group], [4096, 4]); assert.deepEqual(top.map((e) => e.name), ['SUSQ', 'SUSP', 'SONGCONT.DAT']);
  const smp = await p.list(top[1].node); assert.deepEqual(smp.map((e) => e.name), ['BEAT    .SSP    ', 'KICK    .SSP    ', 'LOFI    .SSP    ', 'STR+1   .SSP    ']);
  for (const e of smp) for (const [c, n] of await p.pieces(p.node(e.node))) assert.deepEqual([c % 4, n % 4], [0, 0], e.name);
});

test('a second volume, a replaced one, and the opened image as it was', async () => {
  const one = await HD.save(volume('GROOVE1'), 'One', { size: 12 }), before = await blobOf(one.blob);
  assert.equal(await HD.has(one.hard, 'Two'), false); const two = await HD.save(volume('GROOVE2'), 'Two', { hard: one.hard });
  assert.deepEqual(await names(await HD.open(two.blob)), ['One', 'Two']); assert.equal(await HD.has(two.hard, 'One'), true); assert.equal(Buffer.compare(before, await blobOf(one.blob)), 0);
  const again = await HD.save(volume('GROOVE3'), 'One', { hard: two.hard }), hd = await HD.open(again.blob), o = await HD.choices(hd); assert.deepEqual(o.map((x) => x.label), ['Two', 'One']); assert.equal(again.hard.free, two.hard.free);
  const songs = []; for (const x of o) songs.push(W.songsOf(W.readDisk((await HD.read(hd, x.value, again.blob)).files).ws)[0].name); assert.deepEqual(songs, ['GROOVE2', 'GROOVE3']);
});

test('what does not work says so', async () => {
  assert.equal(await HD.open(new Blob([new Uint8Array(MB)])), null);
  const other = newDisk(8 * MB); await assert.rejects(async () => HD.choices(await HD.open(other)), /no volume of an SU700/); await assert.rejects(HD.save(volume(), 'X', { hard: { blob: other, part: 0 } }), /another unit/);
  let hard = { blob: newDisk(3 * MB, ['a'], { cluster: 4096 }), part: 0 }; await assert.rejects(async () => { for (let i = 0; i < 9; i++) ({ hard } = await HD.save(volume(), `V${i}`, { hard })); }, /full/); assert.ok((await names(await HD.open(hard.blob))).length > 2);
  assert.equal(HD.volumeName('  '), 'VOLUME00'); assert.equal(HD.volumeName('A very long name of a volume'), 'A very long name');
});
