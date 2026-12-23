// The FAT12 floppy image writer (js/core/disk/fatwrite.js), read back with the FAT reader. The QY700's own disk routines, run in
// an interpreter, take both formats (tests/yamaha-qy700-emu.test.js); no real disk has been written yet.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildFloppy, dosName, floppyRoom, floppyUse, FLOPPY_FORMATS } from '../js/core/disk/fatwrite.js';
import { openVolume } from '../js/core/disk/image.js';
import { BytesSource } from '../js/core/disk/source.js';

const bytes = (n, k) => Uint8Array.from({ length: n }, (_, i) => (i * k + 7) & 255);

test('floppy images: every file comes back byte for byte, in both formats', async () => {
  const files = [{ name: 'SONG1.Q7S', bytes: bytes(20000, 3) }, { name: 'EMPTY.TXT', bytes: new Uint8Array(0) }, { name: 'ALL.Q7A', bytes: bytes(1024, 5) }, { name: 'X', bytes: bytes(1025, 11) }];
  for (const format of Object.keys(FLOPPY_FORMATS)) {
    const img = buildFloppy(files, format);
    assert.equal(img.length, FLOPPY_FORMATS[format].sectors * 512, format);
    const vol = await openVolume(new BytesSource(img));
    const root = await vol.list();
    assert.deepEqual(root.map((e) => e.name).sort(), files.map((f) => f.name).sort(), format);
    for (const f of files) {
      const e = root.find((x) => x.name === f.name);
      assert.equal(e.size, f.bytes.length);
      assert.deepEqual(Array.from((f.bytes.length ? await vol.fileSource(e).read(0, f.bytes.length) : [])), Array.from(f.bytes), `${format} ${f.name}`);
    }
  }
});

test('floppy images: names in 8.3, no more than fits, no name twice', () => {
  assert.equal(dosName('my_song.q7s').name, 'MY_SONG.Q7S');
  for (const bad of ['My long song name.q7s', 'a b.q7s', '.Q7S', 'A.LONG']) assert.throws(() => dosName(bad), undefined, bad);
  assert.throws(() => buildFloppy([{ name: 'a.q7s', bytes: bytes(3, 1) }, { name: 'A.Q7S', bytes: bytes(3, 1) }]), /Two files are named A\.Q7S/);
  assert.throws(() => buildFloppy([{ name: 'A.Q7S', bytes: new Uint8Array(floppyRoom('720').bytes + 1) }], '720'));
  assert.ok(floppyUse([{ name: 'A', bytes: new Uint8Array(1) }], '720') > 0);
});
