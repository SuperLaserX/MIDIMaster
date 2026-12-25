// HFE files (js/core/disk/hfe.js): tracks of MFM into sectors and back, and what is said about sectors that cannot be read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fromHfe, toHfe, sectorsOf, badText, rawSize, isHfe, touches } from '../js/core/disk/hfe.js';
import * as M from '../js/devices/defs/ensoniq-mirage-disk.js';
import * as K from '../js/devices/defs/korg-dsm1-disk.js';
import { work, perform } from './helpers/dsm1-disk.js';

const same = (a, b) => a.length === b.length && !Buffer.compare(Buffer.from(a), Buffer.from(b)), noise = (n) => Uint8Array.from({ length: n }, (_, i) => Math.imul(i + 1, 2654435761) >>> 19);
const DD = M.LAYOUT, HD = K.LAYOUT;
/** The bytes of one side of a track, changed by `f` (cells in the order of the disk) and put back. */
function change(b, track, side, f) {
  const l = 512 + 4 * track, at = (b[l] | (b[l + 1] << 8)) * 512, n = (b[l + 2] | (b[l + 3] << 8)) / 2, place = (i) => at + (i >> 8) * 512 + side * 256 + (i & 255);
  const bits = Array.from({ length: n * 8 }, (_, i) => (b[place(i >> 3)] >> (i & 7)) & 1), out = f(bits) ?? bits; for (let i = 0; i < n; i++) b[place(i)] = out.slice(8 * i, 8 * i + 8).reduce((v, x, k) => v | (x << k), 0);
}
/** Where the marks of a track are: [{ p: the first cell after 3 x 4489, id }]. */
function marks(bits) { const t = bits.join(''), sync = '0100010010001001'.repeat(3), o = []; for (let p = t.indexOf(sync); p >= 0; p = t.indexOf(sync, p + 48)) o.push(p + 48); return o; }

test('double and high density: every sector back, also when the track starts anywhere', () => {
  for (const l of [DD, HD]) {
    const raw = noise(rawSize(l)), b = toHfe(raw, l); assert.ok(isHfe(b)); assert.equal(b.length, 1024 + 80 * 512 * Math.ceil((l.rate * 50) / 256));
    const r = fromHfe(b, l); assert.deepEqual(r.bad, []); assert.ok(same(r.bytes, raw));
    // turned: the index in the middle of a sector's data, of its head, of a sync mark
    [[3, 20011], [4, 32 * 16 + 12 * 16 + 5], [5, 32 * 16 + 12 * 16 + 50], [6, 99999]].forEach(([t, by], i) => change(b, t, i % l.sides, (x) => { const n = by % x.length; return [...x.slice(n), ...x.slice(0, n)]; }));
    const s = fromHfe(b, l); assert.deepEqual(badText(s.bad), []); assert.ok(same(s.bytes, raw));
  }
});

test('MFM as a floppy controller writes it: the bits of a small track', () => {
  const l = { tracks: 1, sides: 1, sectors: [[1, 512]], order: [1], rate: 250, gap: [2, 2], drive: 7 }, b = toHfe(new Uint8Array(512).fill(0xe5), l);
  const [s] = sectorsOf(Uint8Array.from({ length: 12500 }, (_, i) => b[1024 + (i >> 8) * 512 + (i & 255)])); assert.deepEqual([s.track, s.side, s.no, s.size, s.ok, s.data[5]], [0, 0, 1, 512, true, 0xe5]);
  // 4E = 1001 0010 0101 0100 after a 0; a zero after a zero is a clock alone; the checksum of the head 00 00 01 02 is CA 6F, as on every PC disk
  let bits; change(b, 0, 0, (x) => { bits = x.join(''); }); assert.equal(bits.slice(0, 32), '10010010010101001001001001010100'); assert.equal(bits.slice(32, 64), '10'.repeat(16));
  const [head] = marks([...bits]), byte = (n) => parseInt([...bits.slice(head + 16 * n, head + 16 * n + 16)].filter((_, i) => i & 1).join(''), 2); assert.deepEqual([0, 1, 2, 3, 4, 5, 6].map(byte), [0xfe, 0, 0, 1, 2, 0xca, 0x6f]);
});

test('sectors that cannot be read are zeros and are named by track and side', () => {
  const raw = noise(rawSize(HD)), b = toHfe(raw, HD);
  change(b, 12, 1, (x) => { x[marks(x)[5] + 16 * 100 + 1] ^= 1; }); // a wrong bit in the data of sector 3
  change(b, 12, 1, (x) => { x[marks(x)[8] + 16 * 3 + 1] ^= 1; }); // and in the head of sector 5
  change(b, 40, 0, (x) => { const m = marks(x); x.fill(0, m[3] - 200, m[3] - 1); }); // the data of sector 2 has no mark
  change(b, 41, 0, (x) => x.fill(0)); change(b, 50, 0, (x) => { const m = marks(x), one = x.slice(m[0] - 48, m[0] + 60 * 16); x.splice(m[2] - 48, one.length, ...one); }); // the head of sector 1 again, in the place of 2
  b.set([0, 0], 512 + 4 * 79);
  const r = fromHfe(b, HD), t = badText(r.bad);
  assert.deepEqual(t.slice(0, 3), ['Track 12, side 1: sector 3 (wrong checksum), sector 5 (missing)', 'Track 40, side 0: sector 2 (no data)', 'Track 41, side 0: sectors 1, 2, 3, 4, 5, 6, 7, 8, 9, 10 (missing)']);
  assert.deepEqual(t.slice(-2).map((x) => x.slice(0, 16)), ['Track 79, side 0', 'Track 79, side 1']); assert.ok(t.some((x) => /^Track 50, side 0: sector 2/.test(x)));
  const want = raw.slice(); for (const x of r.bad) want.fill(0, x.at, x.at + x.size); assert.ok(same(r.bytes, want)); assert.ok(touches(r.bad, (12 * 20 + 12) * 1024 + 1023, 1)); assert.ok(!touches(r.bad, (12 * 20 + 13) * 1024, 1024));
});

test('Mirage and DSM-1: an HFE file opens like the raw image; sounds with sectors that cannot be read are left out', async () => {
  const b = M.emptyDisk(), x = { v: noise(5000).map((v) => v || 1), loop: null, pages: 20, rate: 22050, note: 60, top: 30 }; M.putSound(b, 0, [x]); M.putSound(b, 2, [x]); const h = toHfe(b, M.LAYOUT);
  const d = M.openDisk(h); assert.ok(same(d.b, b)); assert.deepEqual((await M.toFiles(d)).map((f) => f.name), (await M.toFiles(M.openDisk(b.slice()))).map((f) => f.name));
  change(h, 5, 0, (c) => { c[marks(c)[1] + 999] ^= 1; }); const e = M.openDisk(h); assert.deepEqual(e.sounds.map((s) => [s.ok, s.unread]).slice(0, 3), [[false, true], [false, false], [true, false]]); assert.deepEqual((await M.toFiles(e)).map((f) => f.name), ['Lower 2/Wavesample 1-8.wav']);
  change(h, 32, 0, (c) => { c[marks(c)[11] + 999] ^= 1; }); const o = M.openDisk(h); assert.equal(o.noList, true); assert.deepEqual(o.sounds.map((s) => s.ok), [false, true, true, true, true, true]); // the list of the sounds: their settings decide
  assert.throws(() => M.openDisk(toHfe(work(), HD)), /does not hold a disk of the Mirage: \d+ of 480 sectors/); assert.throws(() => K.openDisk(h), /does not hold a disk of the DSM-1: 1280 of 1600/);
  for (const raw of [work(), perform()]) {
    const f = toHfe(raw, HD), k = K.openDisk(f); assert.ok(same(k.b, raw)); const all = k.sets, first = all[0], at = first.id ? k.b.subarray(1024, 2624).findIndex((v, i) => i < 800 && v === first.id) : 60 + Math.floor(first.start / 682);
    change(f, Math.floor(at / 20), at % 20 >= 10 ? 1 : 0, (c) => { c[marks(c)[(at % 10) * 2 + 1] + 999] ^= 1; }); const n = K.openDisk(f), gone = n.sets.filter((s) => s.unread).map((s) => s.name); assert.equal(n.sets.length, all.length); assert.ok(gone.includes('ALPHA'), gone.join()); assert.ok(!gone.includes('GAMMA'));
    const files = (await K.toFiles(n)).map((s) => s.name); assert.ok(files.length && files.every((s) => /\.wav$/.test(s) && !/ALPHA/.test(s)));
    change(f, 0, 0, (c) => { c[marks(c)[3] + 999] ^= 1; }); assert.throws(() => K.openDisk(f), /The list of what is on the disk cannot be read\. Track 0, side 0: sector 2 \(wrong checksum\)\./);
  }
});

test('two good sectors with one number and different contents are not chosen from; other files are refused', () => {
  const l = { ...DD, sectors: [[0, 512], [1, 512]], order: [0, 1] }, raw = noise(rawSize(l)), b = toHfe(raw, l), turned = toHfe(raw, { ...l, sectors: [[1, 512], [0, 512]], order: [1, 0] }), second = 16 * (32 + 512 + 62 + 30);
  assert.deepEqual(fromHfe(b, l).bad, []); const two = b.slice(); let other; change(turned, 7, 0, (x) => { other = x; }); change(two, 7, 0, (x) => x.map((v, i) => (i < second ? v : other[i])));
  assert.deepEqual(badText(fromHfe(two, l).bad), ['Track 7, side 0: sector 0 (two with different contents), sector 1 (missing)']); const v3 = b.slice(); v3.set(new TextEncoder().encode('HXCHFEV3')); assert.throws(() => fromHfe(v3, l), /version 3\. Save it as HFE version 1/);
  for (const [at, v, re] of [[8, 1, /revision 1/], [11, 2, /a disk in FM/]]) { const x = b.slice(); x[at] = v; assert.throws(() => fromHfe(x, l), re); }
  assert.throws(() => fromHfe(new Uint8Array(2000), l), /not an HFE file/); assert.throws(() => toHfe(new Uint8Array(9), l), /another size/);
});
