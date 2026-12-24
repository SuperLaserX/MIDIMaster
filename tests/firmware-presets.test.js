// "Load from firmware" (js/devices/defs/firmware-presets.js): differences, finding tables, files and archives, keeping. Made-up data only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { packDiffs, unpackDiffs, findBytes, findRecords, firmwarePresets, withFirmware, firmwareFiles, intelHex, images } from '../js/devices/defs/firmware-presets.js';

const SIZE = 20, COUNT = 3, NAMES = ['ONE ', 'TWO ', 'TREE'];
const table = () => { const t = new Uint8Array(SIZE * COUNT); NAMES.forEach((n, i) => { t.set([...n].map((c) => c.charCodeAt(0)), SIZE * i + 2); t.fill(10 + i, SIZE * i + 8, SIZE * i + 12); }); return t; };
const image = (at = 300) => { const b = new Uint8Array(1024).fill(0xff); b.set([0x4f, 0x4e], 50); b.set(table(), at); return b; };
const make = (more) => firmwarePresets({ id: 'test-unit', unit: 'Test', what: 'presets', file: 'its EPROM', size: SIZE * COUNT, find: (b) => { const at = findRecords(b, NAMES, SIZE, 2); return at < 0 ? null : b.slice(at, at + SIZE * COUNT); }, ...more });
/** A .zip of [name, bytes], deflated. */
function zip(list) {
  const parts = [], dir = []; let at = 0;
  for (const [name, bytes] of list) {
    const n = Buffer.from(name), d = deflateRawSync(bytes), h = Buffer.alloc(30), c = Buffer.alloc(46);
    h.writeUInt32LE(0x04034b50); h.writeUInt16LE(8, 8); h.writeUInt32LE(d.length, 18); h.writeUInt32LE(bytes.length, 22); h.writeUInt16LE(n.length, 26);
    c.writeUInt32LE(0x02014b50); c.writeUInt16LE(8, 10); c.writeUInt32LE(d.length, 20); c.writeUInt32LE(bytes.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, n, d); dir.push(c, n); at += 30 + n.length + d.length;
  }
  const cd = Buffer.concat(dir), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50); e.writeUInt16LE(list.length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, cd, e]));
}
const api = (files, more = {}) => ({ confirm: async () => true, pickFiles: async () => files, toast() {}, ...more });

test('differences: every record comes back, long gaps and runs too', () => {
  const base = new Uint8Array(1200).fill(5), a = Uint8Array.from(base), b = Uint8Array.from(base), c = Uint8Array.from(base);
  a[0] = 1; a[2] = 9; a[1199] = 3; for (let i = 100; i < 900; i++) b[i] = i & 255;
  const back = unpackDiffs(packDiffs([a, b, c], base), 3, base);
  assert.deepEqual([back.slice(0, 1200), back.slice(1200, 2400), back.slice(2400)], [a, b, c]);
  const own = (n) => new Uint8Array(1200).fill(n); assert.deepEqual(unpackDiffs(packDiffs([a, b], own), 2, own).slice(1200), b);
  assert.throws(() => unpackDiffs('AAAA', 1, base));
});

test('tables are found by their names, not by a first match', () => {
  assert.equal(findRecords(image(), NAMES, SIZE, 2), 300); assert.equal(findBytes(image(), 'TREE'), 342); assert.equal(findBytes(image(), 'FOUR'), -1);
  assert.equal(findRecords(image(), ['ONE ', 'ONE '], SIZE, 2), -1); assert.equal(findRecords(image(), [null, 'TWO '], SIZE, 2), 300);
});

test('a plain image, a .zip, one in another, two chips, swapped bytes', async () => {
  const fw = make(), b = image(301), odd = b.filter((_, i) => i & 1), even = b.filter((_, i) => !(i & 1)), swapped = b.map((_, i) => b[i ^ 1]);
  const z = zip([['readme.txt', Uint8Array.from([65, 66])], ['u1.bin', b]]);
  for (const files of [[{ name: 'a', bytes: b }], [{ name: 'a.zip', bytes: z }], [{ name: 'b.zip', bytes: zip([['a.zip', z]]) }], [{ name: 'o', bytes: odd }, { name: 'e', bytes: even }], [{ name: 's', bytes: swapped }]]) assert.deepEqual(await fw.read(files), table());
  assert.deepEqual((await firmwareFiles([{ name: 'a.zip', bytes: z }])).map((f) => f.name), ['readme.txt', 'u1.bin']);
  await assert.rejects(fw.read([{ name: 'other.bin', bytes: new Uint8Array(4096) }]), /other\.bin: no Test presets in it\. Choose its EPROM/);
  await assert.rejects(fw.read([{ name: 'x.rar', bytes: new Uint8Array(64) }]), /unpack/);
});

test('shipped values until the user loads a file; only the tables are kept, once, and opened again', async () => {
  const shipped = new Uint8Array(SIZE * COUNT), fw = make({ shipped: () => shipped }), items = [];
  const library = { list: async () => items.slice(), put: async (e) => { items.push({ ...e, id: `i${items.length}${Math.random()}`, created: items.length }); }, remove: async (id) => { items.splice(items.findIndex((e) => e.id === id), 1); } };
  const g = { entry: { id: 'test-unit' }, host: { library } };
  assert.equal(fw.tables(), shipped); assert.equal(fw.own, false);
  assert.equal(await fw.load(api([], { g })), false); await assert.rejects(fw.load(api([{ name: 'n', bytes: new Uint8Array(99) }], { g }))); assert.equal(fw.own, false);
  for (let i = 0; i < 2; i++) assert.equal(await fw.load(api([{ name: 'rom', bytes: image() }], { g })), true);
  assert.deepEqual(fw.tables(), table()); assert.equal(items.length, 1); assert.ok(items[0].bytes.length < 100);
  const later = make(); assert.equal(later.tables(), null);
  const def = withFirmware({ objects: [{ key: 'a' }, { key: 'b', actions: [{ label: 'X' }] }] }, later, ['b']); await def.restore(g);
  assert.deepEqual(later.tables(), table()); assert.deepEqual(def.objects.map((x) => x.actions?.map((a) => a.label)), [undefined, ['X', 'Presets of your firmware in use…']]);
  assert.ok(def.files[0].identify(items[0].bytes)); assert.ok(def.files[0].identify(image())); assert.equal(def.files[0].identify(new Uint8Array(500)), null);
  const demo = make(); await demo.load(api([{ name: 'rom', bytes: image() }], { g: { ...g, demo: true } })); assert.equal(items.length, 1); assert.ok(demo.own);
});

test('an Intel HEX file is read as its bytes; words with the table in one half', async () => {
  const image = Uint8Array.from({ length: 64 }, (_, i) => (i * 7) & 255), lines = [];
  for (let at = 0; at < 64; at += 16) { const b = [16, 0, at, 0, ...image.subarray(at, at + 16)]; lines.push(`:${[...b, -b.reduce((s, v) => s + v, 0) & 255].map((v) => v.toString(16).padStart(2, '0')).join('')}`); }
  const hex = new TextEncoder().encode(`${lines.join('\r\n')}\r\n:00000001FF\r\n`);
  assert.deepEqual(intelHex(hex), image); assert.equal(intelHex(image), null); assert.equal(intelHex(new TextEncoder().encode(':not a hex file at all')), null);
  const words = new Uint8Array(128); image.forEach((v, i) => { words[2 * i] = v; words[2 * i + 1] = 255; });
  assert.ok([...images(await firmwareFiles([{ name: 'a.hex', bytes: words }]))].some((b) => Buffer.from(b).equals(Buffer.from(image))));
});
