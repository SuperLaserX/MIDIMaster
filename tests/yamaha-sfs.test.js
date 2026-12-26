// The hard disks of Yamaha's samplers (js/devices/defs/yamaha-sfs.js) and the Disk page of the A3000, A4000 and A5000 with them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
import { A3000, A4000, A5000 } from '../js/devices/defs/yamaha-aseries-models.js';
import { make as wire } from '../js/devices/defs/yamaha-aseries-wire.js';
import { make as soundOf } from '../js/devices/defs/yamaha-aseries-sound.js';
import { make as diskOf } from '../js/devices/defs/yamaha-aseries-disk.js';
import { make as pagesOf } from '../js/devices/defs/yamaha-aseries-pages.js';
import { openDisk, newDisk, Overlay, Partition } from '../js/devices/defs/yamaha-sfs.js';
import { BytesSource } from '../js/core/disk/source.js';

installFakeDom();
const MB = 1048576, bytesOf = async (b) => new Uint8Array(await b.arrayBuffer()), dice = (seed) => (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return Math.floor(seed / 65536) % n; };
const wave = (n, f = 0.1) => Int16Array.from({ length: n }, (_, i) => Math.round(20000 * Math.sin(i * f))), data = (n, k = 1) => Uint8Array.from({ length: n }, (_, i) => (i * k + (i >> 8)) & 255);
/** Every cluster in use belongs to one node, the two maps are the same, folders point to nodes in use and count them. -> clusters in use */
async function check(p) {
  const own = new Map(), seen = new Set(), take = (c, k, n) => { for (let i = c; i < c + k; i++) { assert.ok(!own.has(i), `cluster ${i} of ${n} is ${own.get(i)}'s too`); own.set(i, n); assert.ok(p.taken(i), `cluster ${i} of ${n} is marked`); } };
  const go = async (i, name) => { assert.ok(!seen.has(i), name); seen.add(i); const n = p.node(i), chain = [], l = await p.pieces(n, chain); assert.ok(n.used, name); assert.equal(l.reduce((a, x) => a + x[2], 0), n.size, name); assert.equal(l.reduce((a, x) => a + x[1], 0), n.clusters, name); l.forEach(([c, k]) => take(c, k, name)); chain.forEach((c) => take(c, 1, name)); if (n.folder) { const e = await p.list(i); assert.equal(n.links, 2 + e.filter((x) => p.node(x.node).folder).length, name); for (const x of e) await go(x.node, `${name}/${x.name.trimEnd()}`); } };
  await go(1, ''); let used = 0; for (let c = p.first; c < p.clusters; c++) if (p.taken(c)) { used++; assert.ok(own.has(c), `cluster ${c} is nobody's`); } for (let i = 0; i < p.nodes; i++) if (p.node(i).used) assert.ok(seen.has(i), `node ${i} is in no folder`); const n = Math.ceil(p.clusters / 8); assert.deepEqual(await p.at(p.map1, n), await p.at(p.map2, n)); return used;
}
const again = async (d) => openDisk(d.source.toBlob(), 'again');

test('a new hard disk: partitions with a head, a map and the first folder', async () => {
  const d = await openDisk(newDisk(20 * MB, ['One', 'Two']), 'new.hda'); assert.deepEqual(d.partitions.map((p) => [p.name, p.cluster, p.start / 512]), [['One', 1024, 3], ['Two', 1024, 20482]]); assert.deepEqual(d.bad, []); assert.ok(d.writable);
  for (const p of d.partitions) { assert.deepEqual(await p.volumes(), []); assert.deepEqual((await p.list(1)).map((e) => e.name), ['sfserrlog', 'sfserram']); assert.equal(await check(p), 6); assert.ok(p.free > 9 * MB); }
  assert.throws(() => newDisk(MB), /does not work/); assert.equal(await openDisk(new Blob([new Uint8Array(1474560)]), 'floppy.img'), null);
});

test('volumes: put, replace, take room back; the rest of the disk stays as it is', async () => {
  let d = await openDisk(newDisk(8 * MB)), p = d.partitions[0]; const a = [{ folder: 'SMPL', name: 'long one', bytes: data(300001) }, { folder: 'SBNK', name: 'x', bytes: data(392, 3) }], b = [{ folder: 'SMPL', name: 'long one', bytes: data(9000, 5) }];
  await p.putVolume('First', a, ['SMPL', 'SBNK', 'PROG']); await p.putVolume('Second', b); await p.putSettings({ folder: 'PRF3', name: 'SYSTEM', bytes: data(1072) }); await p.flush(); const free = p.free; await check(p); d = await again(d); p = d.partitions[0]; assert.equal(p.free, free);
  const vol = async (n) => p.files((await p.volumes()).find((v) => v.name === n).node); assert.deepEqual((await p.volumes()).map((v) => v.name), ['First', 'Second']); assert.deepEqual((await vol('First')).files.map((f) => [f.folder, f.name, f.bytes]), a.map((f) => [f.folder, f.name.padEnd(16), f.bytes])); assert.deepEqual((await p.settings())[0].bytes, data(1072));
  const before = await bytesOf(d.source.toBlob()); await p.putVolume('First', a, ['SMPL', 'SBNK', 'PROG']); await p.flush(); assert.equal(p.free, free); await check(p); assert.deepEqual((await vol('Second')).files[0].bytes, data(9000, 5)); assert.deepEqual(before, await bytesOf((await openDisk(new Blob([before]))).source.toBlob()), 'an untouched image stays the same');
  await p.putSettings({ folder: 'PRF3', name: 'SYSTEM2', bytes: data(4144) }); assert.deepEqual((await p.settings()).map((f) => f.name.trimEnd()), ['SYSTEM', 'SYSTEM2'], 'the settings of another model stay'); await assert.rejects(p.putVolume('Big', [{ folder: 'SMPL', name: 'x', bytes: new Uint8Array(9 * MB) }]), /full/);
});

test('a disk full of holes: files in many pieces', async () => {
  const d = await openDisk(newDisk(8 * MB)), p = d.partitions[0], l = []; for (let c = p.first + 6; c < p.clusters; c += 2) { p.mark(c, 1, true); l.push(c); }
  const f = [data(3000), data(4096, 3), data(5 * 1024 + 1, 5), data(84 * 1024, 7), data(85 * 1024, 9), data(200000, 11)].map((bytes, i) => ({ folder: 'SMPL', name: `f${i}`, bytes })); await p.putVolume('Holes', f); l.forEach((c) => p.mark(c, 1, false)); await p.flush();
  const q = (await again(d)).partitions[0], v = (await q.volumes())[0], r = await q.files(v.node); assert.deepEqual(r.files.map((x) => x.bytes), f.map((x) => x.bytes)); const smpl = (await q.list(v.node))[0].node, n = []; for (const e of await q.list(smpl)) n.push(q.node(e.node).count); assert.deepEqual(n, [3, 4, 6, 84, 85, 196]); await check(q);
  for (const e of await q.list(smpl)) await q.remove(e.node); assert.ok(q.free > p.free + 300000);
});

test('many changes in a row keep the disk whole', async () => {
  const rnd = dice(20), model = new Map(); let d = await openDisk(newDisk(6 * MB)); for (let step = 0; step < 60; step++) {
    const p = d.partitions[0], name = `Vol ${rnd(6)}`, files = Array.from({ length: rnd(12) }, (_, i) => ({ folder: ['SMPL', 'SBNK', 'PROG'][rnd(3)], name: `file ${i}`.padEnd(16), bytes: data(rnd(4) ? rnd(3000) : rnd(200000), 1 + rnd(200)) }));
    try { await p.putVolume(name, files, ['SMPL', 'SBNK', 'PROG']); await p.flush(); model.set(name, files); } catch (e) { assert.match(e.message, /full/); d = await openDisk(d.kept); continue; } d.kept = d.source.toBlob(); if (step % 10 === 9) { d = await openDisk(d.kept); d.kept = d.source.toBlob(); await check(d.partitions[0]); }
  }
  const p = d.partitions[0]; await check(p); const v = await p.volumes(), key = (l) => l.map((f) => [f.folder, f.name, Buffer.from(f.bytes).toString('base64')].join()).sort(); assert.deepEqual(v.map((x) => x.name).sort(), [...model.keys()].sort()); for (const x of v) assert.deepEqual(key((await p.files(x.node)).files), key(model.get(x.name)), x.name);
});

test('CD images, larger sectors, a broken head and damaged folders', async () => {
  const d = await openDisk(newDisk(8 * MB)), p = d.partitions[0]; await p.putVolume('On CD', [{ folder: 'SMPL', name: 'a', bytes: data(5000) }]); await p.flush(); const plain = await bytesOf(d.source.toBlob()), n = Math.ceil(plain.length / 2048), raw = new Uint8Array(n * 2352);
  for (let s = 0; s < n; s++) { raw.fill(255, s * 2352 + 1, s * 2352 + 11); raw[s * 2352 + 15] = 1; raw.set(plain.subarray(s * 2048, (s + 1) * 2048), s * 2352 + 16); } const c = await openDisk(new Blob([raw])); assert.equal(c.writable, false); assert.deepEqual((await c.partitions[0].files((await c.partitions[0].volumes())[0].node)).files[0].bytes, data(5000));
  const broken = plain.slice(); broken.fill(0, 0, 512); broken.fill(0, 3 * 512, 4 * 512); assert.equal((await (await openDisk(new Blob([broken]))).partitions[0].volumes())[0].name, 'On CD', 'the copies of the heads');
  const none = plain.slice(); none.fill(0, 3 * 512, 7 * 512); const x = await openDisk(new Blob([none])); assert.deepEqual([x.partitions.length, x.bad.length], [0, 1]); const loop = await openDisk(new Blob([plain])), q = loop.partitions[0], v = (await q.volumes())[0], smpl = (await q.list(v.node))[0].node; q.nodeBytes.fill(255, q.place((await q.list(smpl))[0].node), q.place((await q.list(smpl))[0].node) + 66); assert.equal((await q.files(v.node)).bad.length, 1);
  // the same partition with sectors of 1024 bytes: the heads count in them
  const big = new Uint8Array(plain.length + 8192), s = 1024; big.set(plain.subarray(0, 512)); big.set([0, 0, 4, 0], 0x9c); big.set([0, 0, 0, 3], 0xa8); big.set([0, 0, 0x1f, 0xfe], 0xac); const part = plain.slice(3 * 512); part.set([0, 0, 0, 1], 0x80); big.set(part, 3 * s); const y = await openDisk(new Blob([big])); assert.equal(y.partitions[0].cluster, 1024); await y.partitions[0].putVolume('More', [{ folder: 'SMPL', name: 'b', bytes: data(700) }]); await y.partitions[0].flush(); await check(y.partitions[0]); assert.deepEqual((await y.partitions[0].volumes()).map((v) => v.name), ['On CD', 'More']);
  const o = new Overlay(new BytesSource(plain)); assert.throws(() => o.write(5, new Uint8Array(512)), /Whole/); assert.throws(() => o.write(plain.length, new Uint8Array(512)), /outside/); await assert.rejects(new Partition(o, 512 * 9, 4096, 512).open(), /no head/);
});

for (const M of [A3000, A4000, A5000]) test(`${M.name}: a volume goes to a hard disk image and comes back byte for byte`, async () => {
  const W = wire(M), S = soundOf(M), D = diskOf(M), G = pagesOf(M), out = []; G._pages.save.file = (b, name) => out.push([name, b]);
  const { sample, waves } = S.soundToSample('Both sides', [wave(3001), wave(3001, 0.17)], 44100, { start: 1000, end: 2999 }), bank = W.addMember(S.newBank('A bank'), 'Both sides'), pg = W.addLink(S.newProgram('003'), 'A bank', W.SB), sy = S.newSystem(), all = [...waves, sample, bank, pg];
  const d = { label: 'My volume', objects: [], others: [], hard: null }; G.putOnDisk(d, [{ type: W.SY, name: D.SETTINGS, data: sy }, ...G.toItems(all)]); assert.deepEqual(await G.saveDisk(d, 'My volume', 8), ['My_volume.hda'].map(() => out[0][0])); assert.equal(out[0][1].size, 8 * MB); assert.equal(d.changed, false);
  const file = new File([out[0][1]], 'my.hda'), r = await G.openDisk([file]); assert.equal(r.label, 'My volume'); assert.equal(r.objects.length, 6); for (const x of all) assert.deepEqual(r.objects.find((o) => o.type === x[0] && o.name === W.nameOf(x)).data, x, W.nameOf(x)); assert.deepEqual(r.objects.find((o) => o.type === W.SY).data, sy); assert.deepEqual(r.others, []);
  const p = (await openDisk(file)).partitions[0], f = await p.files((await p.volumes())[0].node), w = D.volumeFiles(r.objects); assert.deepEqual(w.files.map((x) => [x.folder, x.name, x.bytes]).sort(), f.files.map((x) => [x.folder, x.name, x.bytes]).sort()); assert.ok(f.files.filter((x) => x.folder === 'SMPL').every((x) => x.bytes.length === 0x200 + waves[0].length - W.SIZE.WD));
  // a second volume on the same disk, then the first again: asked before it is replaced
  let l = null; const n = await G.openDisk([file], undefined, async (o) => { l = o; return o.at(-1).value; }); assert.deepEqual(l.map((o) => o.label), ['My volume', 'New volume']); assert.deepEqual([n.label, n.objects.length], ['MIDIMASTER', 0]); G.putOnDisk(n, G.toItems([...waves, sample])); assert.equal(await G.saveDisk(n, 'My volume', 'hard', async () => false), null); assert.equal(out.length, 1);
  await G.saveDisk(n, 'Second', 'hard'); const q = (await openDisk(out[1][1])).partitions[0]; assert.deepEqual((await q.volumes()).map((v) => v.name), ['My volume', 'Second']); await check(q); assert.deepEqual((await q.files((await q.volumes())[0].node)).files, f.files); assert.equal(n.hard.volume, 'Second'); assert.equal(await G.openDisk([file], undefined, async () => null), null);
  const old = G.imagesOf({ ...r, label: 'FLOPPY' }), back = await G.openDisk(old.map((b, i) => new File([b], `${i}.img`))); for (const x of all) assert.deepEqual(back.objects.find((o) => o.type === x[0] && o.name === W.nameOf(x)).data, x);
  const e = d.objects.find((o) => o.type === W.WD).extra, u32 = (o) => new DataView(e.buffer, e.byteOffset).getUint32(o); assert.deepEqual([e[4] << 8 | e[5], u32(30), u32(34)], [44100, 1000, 2000], 'what a sample made from the wave starts with: after 4 bytes of its own');
});
