// User units of the logue SDK 2 (korg-logue-units2.js): files made here, read, described and refused.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { PLATFORMS, makeUnit2, readUnit2, refused2, shown2 } from '../js/devices/defs/korg-logue-units2.js';

const all = Object.values(PLATFORMS).flatMap((P) => P.modules.map((m) => [P, m])), set = [['Tone', 0, 100, 1, 50], ['Pan', -50, 50, 3, 0]];
test('a unit of each kind is read and taken', () => {
  for (const [P, m] of all) {
    const b = makeUnit2(P, m, 'Demo One', set, { version: [1, 2, 3] }), r = readUnit2(b, P); assert.equal(refused2(b, P, m), null);
    assert.deepEqual([r.head.name, r.head.version, r.head.module, r.head.platform, r.head.count], ['Demo One', '1.2.3', m, P.id, 2]); assert.deepEqual(r.head.params.map((p) => [p.name, p.min, p.max, p.type, p.init]), set);
  }
});
test('another platform, module or system, and older files, are refused', () => {
  for (const [P, m] of all) {
    for (const [Q, n] of all) if (Q !== P || n !== m) assert.equal(typeof refused2(makeUnit2(Q, n, 'x', set), P, m), 'string', `${Q.name} ${n} in ${P.name} ${m}`);
    assert.match(refused2(makeUnit2(P, m, 'x', set, { api: 0x30000 }), P, m), /newer system/); assert.match(refused2(makeUnit2(P, m, 'x', set, { api: 0x20100 }), P, m), /newer system/); assert.match(refused2(makeUnit2(P, m, 'x', [['a', 5, 1]]), P, m), /range/);
    assert.match(refused2(Uint8Array.from([0x50, 0x4b, 3, 4, ...Array(60).fill(0)]), P, m), /older/); for (const x of [null, new Uint8Array(0), new Uint8Array(100)]) assert.equal(typeof refused2(x, P, m), 'string');
  }
});
test('a file cut short or with a missing function is refused', () => {
  const P = PLATFORMS.drumlogue, b = makeUnit2(P, 5, 'x', set); for (let n = 0; n < b.length; n += 7) assert.equal(typeof refused2(b.slice(0, n), P, 5), 'string', `${n} bytes`);
  const c = Uint8Array.from(b), at = String.fromCharCode(...c).indexOf('unit_render'); c[at] = 0x55; assert.match(refused2(c, P, 5), /unit_render is missing/);
  for (let i = 0; i < b.length; i++) { const d = Uint8Array.from(b); d[i] ^= 0xff; const r = refused2(d, P, 5); assert.ok(r === null || typeof r === 'string'); } // never an exception
});
test('a unit too big for its slot is refused', () => {
  const P = PLATFORMS.nts1mkii, b = makeUnit2(P, 1, 'x', set), v = new DataView(b.buffer); v.setUint32(52 + 20, 16 * 1024 + 1, true); assert.match(refused2(b, P, 1), /too big/); v.setUint32(52 + 20, 16 * 1024, true); assert.equal(refused2(b, P, 1), null);
});
test('values as the unit shows them', () => {
  const p = (type, x = {}) => ({ type, min: 0, frac: 0, decimal: 0, ...x }); assert.equal(shown2(p(1), 40), '40%'); assert.equal(shown2(p(3, { min: -50 }), 7), '+7 ct'); assert.equal(shown2(p(17), 1), 'On'); assert.equal(shown2(p(18), 60), 'C4'); assert.equal(shown2(p(2, { frac: 1, decimal: 1, min: -240 }), 15), '+1.5 dB'); assert.equal(shown2(p(0, { frac: 2 }), 5), '1.25');
});
const REAL = 'z:/MIDIMaster/re/korg/logue2/units/'; // units of others, for this check only
test('real units are taken where they belong only', { skip: fs.existsSync(REAL) ? false : 'none here' }, () => {
  const l = fs.readdirSync(REAL).filter((f) => /\.(drmlg|nts1mkii|nts3)unit$/.test(f)); assert.ok(l.length > 2);
  for (const f of l) { const b = new Uint8Array(fs.readFileSync(REAL + f)), ok = all.filter(([P, m]) => refused2(b, P, m) === null); assert.equal(ok.length, 1, f); assert.ok(f.endsWith(ok[0][0].file), f); }
});
