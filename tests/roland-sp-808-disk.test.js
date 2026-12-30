// Disk images of the SP-808 (js/devices/defs/roland-sp808-disk.js): WAV out and in, pads, banks, effect patches, what stays
// byte for byte, and the result read by the unit's own system. A real disk image is used where one is at hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseWav } from '../js/core/wav.js';
import { readSound } from '../js/core/sample/keep.js';
import { openDisk, EffectFile } from '../js/devices/defs/roland-sp808-disk.js';
import { emptyDisk, demoDisk } from '../js/devices/defs/roland-sp808-demo.js';
import { step } from './helpers/random.js';

const TOOL = new URL('../tools/roland/sp808/sp808.mjs', import.meta.url), tool = fs.existsSync(TOOL) ? await import(TOOL) : null, emulator = tool && fs.existsSync(tool.IMAGES['sp-808']) ? tool : null;
const REAL = 'z:/MIDIMaster/re/tmp/r24/dl/hsiboy/demo.img';
const bytesOf = async (blob) => new Uint8Array(await blob.arrayBuffer()), same = (a, b) => a.length === b.length && Buffer.compare(a, b) === 0;
let k = 5; const rnd = () => { k = step(k); return k / 2147483648 - 0.5; };
const noise = (n) => { let v = 0; return Float32Array.from({ length: n }, () => (v = 0.9 * v + 0.2 * rnd())); };

/** The disk as the unit's own system sees it. */
async function byTheUnit(d) {
  if (!emulator) return; const s = d.sets[0], v = d.vol, dir = []; for (const c of v.chain(s.dir.cluster)) dir.push(...await d.image.read(v.clusterOffset(c), v.clusterSize));
  const end = v.bits === 16 ? 0xfff7 : 0xff7, fat = Array.from({ length: v.clusterCount + 2 }, (_, c) => { const e = d.entryOf(c); return e >= end ? 0xffff : e; });
  const r = emulator.waveList(s.data.waves, Uint8Array.from(dir), fat); assert.ok(same(r.table, s.data.waves), 'the list of takes is the one the unit makes from the directory'); assert.equal(r.count, (s.data.waves[0] << 8) | s.data.waves[1]);
}

for (const [ex, partition, rate] of [[false, true, 44100], [true, false, 32000]]) test(`a new disk${ex ? ' of the SP-808EX' : ''}: sounds in, out and in again`, async () => {
  const d = await openDisk(emptyDisk({ ex, partition, rate }), 'x.img'), s = d.sets[0]; assert.equal(s.rate, rate); assert.equal(d.ex, ex); assert.equal(d.pads(s).length, 0); assert.ok(!d.changed);
  const left = noise(50000), right = noise(50000), free = d.free().length;
  assert.equal(await d.putSound(s, 17, { channels: [left], rate, loop: null }), true); assert.equal(await d.putSound(s, 40, { channels: [left, right], rate, loop: { start: 16000, end: 49999 } }), true);
  await d.setBankName(s, 1, 'My Bank'); await d.setPad(s, 17, { level: 77, play: 2, mute: 3 });
  assert.equal(free - d.free().length, Math.ceil(3125 * 12 / 32760) + Math.ceil(3125 * 24 / 32760)); await byTheUnit(d);
  const again = await openDisk(d.toBlob(), 'y.img'), t = again.sets[0], [a, b] = again.pads(t);
  assert.deepEqual([a.i, a.level, a.play, a.mute, a.loopMode, a.mono, a.end], [17, 77, 2, 3, 0, true, 3125]); assert.deepEqual([b.i, b.loopMode, b.loop, b.mono, b.level], [40, 2, 1000, false, 100]); assert.equal(again.wavName(t, a), 'B02-P02 My Bank.wav');
  const w = parseWav((await again.wav(t, b)).buffer); assert.equal(w.sampleRate, rate); assert.deepEqual([w.loop.start, w.loop.end], [16000, 49999]);
  let worst = 0; for (let i = 0; i < 50000; i++) worst = Math.max(worst, Math.abs(w.channels[1][i] - right[i])); assert.ok(worst < 0.02, `${worst}`);
  // the WAV files back: nothing changes; another loop alone changes the pad only; the unit's file system stays whole
  const before = await bytesOf(again.toBlob()); for (const p of [a, b]) assert.equal(await again.putSound(t, p.i, await readSound(await again.wav(t, p))), false); assert.ok(!again.changed); assert.ok(same(await bytesOf(again.toBlob()), before));
  const sound = await readSound(await again.wav(t, b)); sound.loop = { start: 0, end: 49999 }; assert.equal(await again.putSound(t, b.i, sound), true); assert.equal(again.pad(t, b.i).loopMode, 1); assert.equal(t.takes.size, 2);
  const now = await bytesOf(again.toBlob()); assert.ok(now.filter((x, i) => x !== before[i]).length <= 4);
});

test('pad banks: D BEAM, foot switch, protection, note type and tempo, as the unit does', async () => {
  const d = await demoDisk(), s = d.sets[0], was = d.bank(s, 0); assert.deepEqual(was, { upper: 0, lower: 1, foot: 0, protect: false });
  await d.setBank(s, 0, { upper: 3, lower: 7, foot: 11 }); await d.setBank(s, 0, { protect: true });
  const again = await openDisk(d.toBlob(), 'x'), t = again.sets[0], four = t.data.banks.subarray(10, 16); assert.deepEqual([...four], [3, 7, 11, 1, 0, 0]);
  if (emulator) { assert.deepEqual(tool.bankPads(four.subarray(0, 4)), { upper: 3, lower: 7, foot: [11], protected: true }); assert.equal(tool.bankPads([3, 7, 11, 0]).protected, false); }
  const p = again.pads(t).find((q) => q.bank === 0);
  for (const f of [() => again.setPad(t, p.i, { level: 5 }), () => again.setBank(t, 0, { upper: 1 }), () => again.setBankName(t, 0, 'No'), () => again.putSound(t, p.i, { channels: [new Float32Array(64).fill(0.1)], rate: t.rate })]) await assert.rejects(f, /Bank 1 is protected/);
  assert.equal(again.changed, false); await again.setBank(t, 0, { protect: false });
  let shown = 0; for (const note of [0, 1, 2, 3, 4]) for (const beats of [0, 1, 4, 7, 16, 255]) for (const loopMode of [0, 1, 2]) for (const play of [0, 2]) {
    await again.setPad(t, p.i, { note, beats, loopMode, play, loop: loopMode === 2 ? p.start + 4 : p.start }); const q = again.pad(t, p.i), bpm = again.tempo(t, q); if (bpm) shown++;
    if (emulator) assert.ok(Math.abs(tool.padTempo(t.data.samples.subarray(32 * p.i, 32 * p.i + 32), { rate32: t.rate === 32000 }) - Math.floor((bpm ?? 0) * 100)) <= 1, `${note} ${beats} ${loopMode} ${play}`);
  }
  assert.ok(shown > 10, String(shown));
});

test('a disk with places as cluster and byte reads the same', async () => {
  const d = await demoDisk(), s = d.sets[0], pads = d.pads(s), b = Uint8Array.from(s.data.samples), v = new DataView(b.buffer);
  for (const p of pads) {
    const chain = d.vol.chain(s.takes.get(p.wave).cluster), unit = p.mono ? 12 : 24, per = 32760 / unit;
    for (const o of [0, 4, 8, 16, 20]) { const n = v.getUint32(32 * p.i + o), k = Math.min(chain.length - 1, Math.floor(n / per)), old = chain[k] * 65536 + (n - k * per) * unit; v.setUint32(32 * p.i + o, old); if (emulator) assert.equal(tool.oldPlace(old, chain, p.mono), n); }
    b[32 * p.i + 27] &= 0x7f;
  }
  await d.put(s.entry.samples, 0, b); const e = await openDisk(d.toBlob(), 'x'), l = e.pads(e.sets[0]); assert.equal(l.length, pads.length); assert.deepEqual(l, pads);
});

test('a full disk and a sound at another rate', async () => {
  const d = await openDisk(emptyDisk({ clusters: 10 }), 'x'), s = d.sets[0]; assert.ok(d.space(s) < 5); await assert.rejects(d.putSound(s, 0, { channels: [noise(3e6)], rate: 44100, loop: null }), /no space/); assert.ok(!d.changed);
  assert.equal(await d.putSound(s, 0, { channels: [noise(16000)], rate: 16000, loop: null }), true); assert.equal(Math.ceil(44100 / 16), d.pad(s, 0).end);
  await assert.rejects(openDisk(new Blob([new Uint8Array(100000)]), 'z'), /not an image/);
});

test('effect patches in the disk and in the file alone', async () => {
  const d = await openDisk(emptyDisk({ ex: true }), 'x'), s = d.sets[0], p = d.patch(s, 120); p[2] = 65; await d.putPatch(s, 120, p); await d.putPatch(s, 5, d.patch(s, 5)); const e = await openDisk(d.toBlob(), 'y'); assert.equal(e.patch(e.sets[0], 120)[2], 65); assert.equal(e.patch(e.sets[0], 20)[2], 73);
  const f = new EffectFile(e.sets[0].data.effects, 'EFFECT__.VS2'), q = f.patch(null, 7); await f.putPatch(null, 7, q); assert.ok(!f.changed); q[3] = 66; await f.putPatch(null, 7, q); assert.ok(f.changed && f.bytes[256 * 7 + 3] === 66); assert.throws(() => new EffectFile(new Uint8Array(5), 'x'), /25600/);
  assert.equal((await demoDisk()).pads((await demoDisk()).sets[0]).length, 2);
});

test('a real disk: every pad reads, unchanged WAV files leave it byte for byte, a new sound fits in', { skip: fs.existsSync(REAL) ? false : 'no disk image here' }, async () => {
  const blob = await fs.openAsBlob(REAL), d = await openDisk(blob, 'demo.img'), s = d.sets[0], pads = d.pads(s); assert.equal(pads.length, 224); assert.equal(s.takes.size, 252); await byTheUnit(d);
  for (const p of pads.filter((_, i) => i % 9 === 0)) assert.equal(await d.putSound(s, p.i, await readSound(await d.wav(s, p))), false, `pad ${p.i}`); assert.ok(!d.changed);
  const free = d.free(); if (free.length < 3) return; const last = d.pad(s, pads[0].i); await assert.rejects(d.putSound(s, pads[0].i, { channels: [noise(320)], rate: 44100, loop: null }), /protected/); await d.setBank(s, last.bank, { protect: false }); assert.equal(await d.putSound(s, pads[0].i, { channels: [noise(30000)], rate: 44100, loop: null }), true); await byTheUnit(d);
  const e = await openDisk(d.toBlob(), 'new'), t = e.sets[0]; assert.equal(t.takes.size, 253); assert.equal(e.pad(t, last.i).play, last.play); assert.equal(e.pad(t, last.i).wave, 126, 'the first free number'); for (const p of pads.slice(1, 200).filter((_, i) => i % 40 === 0)) assert.ok(same(await e.wav(t, e.pad(t, p.i)), await d.wav(s, d.pad(s, p.i))));
});
