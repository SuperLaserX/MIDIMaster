// The DeepMind tables (js/devices/defs/behringer-deepmind-data.js) against the parameter tables of the maker's own
// DeepMind application 1.0.7 (Windows), read as data from the copy in re/. Skipped when that file is not here.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { PARAMS, GLOBALS } from '../js/devices/defs/behringer-deepmind.js';
import { FX, L, DEFAULT_PROGRAM, GLOBAL_MAX, GLOBAL_INIT } from '../js/devices/defs/behringer-deepmind-data.js';

const EXE = new URL('../re/behringer/deepmind/app/DeepMind12.exe', import.meta.url);
const skip = fs.existsSync(EXE) ? false : 'no DeepMind application in re/';
const b = skip ? null : fs.readFileSync(EXE);
// .rdata: address 0x1404D7000 is file offset 0x4D5800
const at = (va) => Number(va - 0x1404d7000n) + 0x4d5800;
const text = (va) => { const o = at(va); return b.toString('latin1', o, b.indexOf(0, o)); };
const ptr = (o) => b.readBigUInt64LE(o);

test('the effects: names in order, every parameter\'s range, steps, start value and whether it is a destination', { skip }, () => {
  for (let t = 1; t < 36; t++) {
    const o = 0x521748 + 40 * (t - 1); // short name, name, group, count | type | mix, parameters
    const n = b.readUInt32LE(o + 24);
    assert.equal(b[o + 28], t);
    assert.equal(b[o + 29], FX[t].mix < 0 ? 255 : FX[t].mix, `${FX[t].name} mix`);
    assert.equal(n, FX[t].params.length);
    for (let k = 0; k < n; k++) {
      const q = at(ptr(o + 32)) + 56 * k;
      const [name, min, max, steps, , , start, dest] = FX[t].params[k];
      assert.equal(text(ptr(q + 32)), name.padEnd(text(ptr(q + 32)).length));
      assert.ok(Math.abs(b.readFloatLE(q) - min) < 0.001 && Math.abs(b.readFloatLE(q + 4) - max) < 0.001, `${FX[t].name} ${name}`);
      assert.equal(b.readInt32LE(q + 8), steps); assert.equal(b.readInt32LE(q + 28), start);
      assert.equal(b.readUInt32LE(q + 48), dest, `${FX[t].name} ${name}: destination`);
    }
  }
});

test('the program: the largest value of every listed parameter, the lists\' lengths, the default program', { skip }, () => {
  for (let i = 0; i < 72; i++) {
    const [n, max] = [b.readUInt16LE(0x520f20 + 4 * i), b.readUInt16LE(0x520f22 + 4 * i)];
    const p = PARAMS.find((x) => x.offset === n);
    assert.equal(p.options ? Math.max(...p.options.map((o) => o[0])) : n === 36 || n === 37 ? p.max + 24 : p.max, max, `${p.group} ${p.label}`);
  }
  const strings = (o, n) => Array.from({ length: n }, (_, i) => text(ptr(o + 8 * i)));
  const dest = strings(0x86d1b0, 133);
  assert.deepEqual([dest[0], dest[17], dest[78], dest[129], dest[132]], ['None', 'VCF Freq', 'Fx 1 Param1', 'Fx 4 Level', 'Osc2 Fine']);
  assert.equal(L.modDest.length, dest.length);
  assert.deepEqual(DEFAULT_PROGRAM, [...b.subarray(0x51de4f - 223, 0x51de4f + 19)]);
});

test('the globals: every one shown keeps to the application\'s range', { skip }, () => {
  assert.deepEqual(GLOBAL_MAX, [...b.subarray(at(0x1405216e8n), at(0x1405216e8n) + 55)]);
  assert.deepEqual(GLOBAL_INIT, [...b.subarray(at(0x1405224e8n), at(0x1405224e8n) + 55)]);
  for (const p of GLOBALS) { const max = p.options ? Math.max(...p.options.map((o) => o[0])) : p.max; assert.ok(max === GLOBAL_MAX[p.offset] || (p.offset === 53 && max === 96), `${p.group} ${p.label}: ${max} / ${GLOBAL_MAX[p.offset]}`); }
});
