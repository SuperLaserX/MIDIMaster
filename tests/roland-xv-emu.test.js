// The Roland XV family against the units' own code, run from their flash images (tools/roland/xv; skipped without them):
// the address decoders of all four units find every block of the editor's map at its place and length, and the XV-5050's
// parameter routines take, keep and give back what the editor sends.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { intToAddr } from '../js/core/midi/roland.js';
import { rowsOf } from '../js/devices/defs/roland-xv-map.js';

const tool = new URL('../tools/roland/xv/unit.mjs', import.meta.url);
const { cpu, haveRom, helpers } = existsSync(tool) ? await import(tool) : { haveRom: () => false };
const MODELS = { 5050: 0x64b534, 3080: 0xeafe98, 88: 0xec0418, 5080: 0xdc8130 };
const CTX = 0x01202000;

for (const [m, decoder] of Object.entries(MODELS)) {
  test(`XV-${m}: its address decoder knows every block of the map`, { skip: !haveRom(m) && 'no image' }, async () => {
    const { _test: T } = await import(`../js/devices/defs/roland-xv-${m}.js`);
    const c = cpu(m);
    helpers(c);
    c.low.set(0, () => 0); // the decoder ends by calling the receiver of the block found: none here
    const at = (a) => { for (let i = 0; i < 16; i += 4) c.w32(CTX + i, 0); c.w32(CTX + 12, CTX + 64); c.call(decoder, [CTX, a], 1e6); return c.r32(CTX + 4) | 0; }; // bytes left in the block from this address, 0 in a gap
    let n = 0;
    for (const b of Object.values(T.BUILT)) {
      for (const p of b.parts) {
        const first = at(p.address);
        const last = at(p.address + p.size - 1);
        const past = at(p.address + p.size);
        const where = `${p.fw} at ${intToAddr(p.address).map((x) => x.toString(16)).join(' ')}`;
        assert.equal(first, p.size, `${where} starts there`);
        assert.equal(last, 1, `${where} ends there`);
        assert.ok(past <= 0, `${where} is no longer`);
        n++;
      }
    }
    assert.equal(n, Object.values(T.BUILT).reduce((s, b) => s + b.parts.length, 0));
    assert.ok(n > 200);
  });
}

test('XV-5050: its parameter routines keep every value the editor sends', { skip: !haveRom('5050') && 'no image' }, async () => {
  const c = cpu('5050');
  helpers(c);
  const TABLE = 0x56fa70;
  const [SET, GET] = [0x64be86, 0x64bd58];
  const FIRST = { system: 0, eq: 0x3c, scale: 0x5e, keyboard: 0x6b, perform: 0x98, pMfx: 0xd2, pChorus: 0x164, pReverb: 0x199, midi: 0x1ed, part: 0x1fa, pKeyboard: 0x220, zone: 0x22f, patch: 0x23e, tmt: 0x3ab, tone: 0x3d5, split: 0x45f, rhythm: 0x489, key: 0x5b8 };
  const [OBJ, DATA, OUT] = [0x01210000, 0x01220000, 0x01221000];
  const bytesOf = (v, n) => (n === 1 ? [v] : Array.from({ length: n }, (_, i) => (v >> ((n - 1 - i) * 4)) & 15));
  let seed = 7;
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  let values = 0;
  for (const [block, id] of Object.entries(FIRST)) {
    const rows = rowsOf('5050', block);
    const size = rows.reduce((s, r) => s + r[1], 0);
    for (const pick of [(r) => r[2], (r) => r[3], (r) => r[4], ...Array(6).fill((r) => r[2] + rnd(r[3] - r[2] + 1))]) {
      const data = rows.flatMap((r) => bytesOf(pick(r), r[1]));
      data.forEach((b, i) => { c.w8(DATA + i, b); c.w8(OUT + i, 0xff); });
      c.call(SET, [OBJ, TABLE + id * 12, DATA, size], 4e6);
      c.call(GET, [OBJ, TABLE + id * 12, OUT, size], 4e6);
      assert.deepEqual(Array.from({ length: size }, (_, i) => c.r8(OUT + i)), data, block);
      values += rows.length;
    }
  }
  assert.ok(values > 5000);
});
