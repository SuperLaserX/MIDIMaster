// Small Roland pianos (model ID 1A) against the messages printed in their MIDI Implementations. Nothing here was checked on a unit.
import test from 'node:test';
import assert from 'node:assert/strict';
import hp330, { _test as hp, TONES } from '../js/devices/defs/roland-hp330.js';
import hp245 from '../js/devices/defs/roland-hp245.js';
import hp530 from '../js/devices/defs/roland-hp530.js';
import fp9, { _test as fp } from '../js/devices/defs/roland-fp9.js';
import c20, { _test as harpsi, TONES as C_TONES } from '../js/devices/defs/roland-c20.js';
import c50 from '../js/devices/defs/roland-c50.js';

const ALL = [hp330, hp245, hp530, fp9, c20, c50];
const hex = (m) => Array.from(m, (b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
const at = (def, key) => def.objects[0].params.find((p) => p.key === key);
const setOne = (def, d0, key, v, ctx = { channel: 0 }) => { const d = Uint8Array.from(d0), p = at(def, key); d[p.offset] = v; return hex(p.send(v, ctx, d)); };

test('the messages are the printed ones', () => {
  assert.equal(setOne(fp9, fp.init(), 'reverb', 3), 'F0 41 00 1A 12 01 03 30 4C F7');
  assert.equal(setOne(hp330, hp.init(), 'reverb', 3), 'F0 41 00 1A 12 01 03 30 4C F7');
  assert.equal(setOne(hp330, hp.init(), 'reverb', 3, { channel: 4 }).slice(0, 8), 'F0 41 04');
  assert.equal(setOne(c20, harpsi.init(), 'decay', 2, { channel: 4 }).slice(0, 8), 'F0 41 00', 'the harpsichords have a fixed device number');
  assert.match(setOne(c20, harpsi.init(), 'multi', 1), /^F0 41 00 1A 12 00 00 00 /);
  assert.match(setOne(c20, harpsi.init(), 'multi', 0), /^F0 41 00 1A 12 00 00 7F /);
});

test('what an editor sends sets a unit with the same rules', () => {
  for (const def of ALL) {
    const [o] = def.objects, d = o.init();
    for (const p of o.params) {
      if (p.key === 'tune') { d[p.offset] = 0x21; d[p.offset + 1] = 0x15; continue; }
      if (p.bits) { d[p.offset] = (d[p.offset] & ~(((1 << p.bits) - 1) << p.shift)) | (p.options.at(-1)[0] << p.shift); continue; }
      d[p.offset] = p.options ? p.options.at(-1)[0] : 77;
    }
    const unit = def.simulate(), ctx = { channel: 0 };
    for (const m of o.sendAll.build(d, ctx)) unit.handle(Uint8Array.from(m));
    assert.deepEqual([...unit.state.data], [...d], def.deviceIds[0]);
    assert.deepEqual([...o.fromSyx([Uint8Array.from(o.toSyx(d, ctx))].flatMap((all) => { const out = []; let i = 0; while (i < all.length) { if (all[i] !== 0xf0) { let j = i; while (j < all.length && all[j] !== 0xf0) j++; out.push(all.slice(i, j)); i = j; } else { const e = all.indexOf(0xf7, i) + 1; out.push(all.slice(i, e)); i = e; } } return out; }))], [...d], `${def.deviceIds[0]} file`);
  }
});

test('every list value comes back as itself, and the ranges between count for the lower step', () => {
  for (const def of ALL) for (const p of def.objects[0].params.filter((x) => x.options && !x.bits && !/^rx|tone|On$/.test(x.key))) for (const [v] of p.options) {
    const d = def.objects[0].init(); d[p.offset] = v; const raw = Uint8Array.from(p.send(v, { channel: 0 }, d)); if (raw[0] !== 0xf0) continue;
    const other = def.objects[0].init(); other[p.offset] = (v + 1) % p.options.length;
    assert.equal(def.objects[0].receive(raw, other, { channel: 0 })[p.offset], v, `${def.deviceIds[0]} ${p.key} ${v}`);
  }
  const room = Uint8Array.from([0xf0, 0x41, 0, 0x1a, 0x12, 0, 1, 0x3f, 0x40, 0xf7]);
  assert.equal(c20.objects[0].receive(room, harpsi.init(), { channel: 0 })[at(c20, 'reverb').offset], 1);
});

test('tones, identities and texts', () => {
  assert.equal(TONES.length, 44); assert.ok(!TONES.some(([p]) => p === 2)); assert.equal(TONES.at(-1)[0], 44); assert.equal(fp9.objects[0].params[0].options.length, 24);
  assert.equal(new Set(C_TONES.map(([p]) => p)).size, C_TONES.length);
  const ask = Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]);
  const answer = (def) => def.simulate().handle(ask)?.[0];
  assert.equal(hex(answer(hp330)), 'F0 7E 00 06 02 41 1A 00 00 02 00 01 00 00 F7'); assert.equal(hex(answer(hp530)), 'F0 7E 00 06 02 41 1A 00 00 02 01 01 00 00 F7');
  assert.ok(hp330.identity(answer(hp330))); assert.ok(!hp330.identity(answer(hp530))); assert.ok(hp530.identity(answer(hp530))); assert.ok(!hp330.identity(answer(fp9)));
  assert.equal(answer(c20), undefined, 'the document of the harpsichords has no identity');
  for (const def of ALL) {
    assert.match(def.coverage, /not checked on a unit/);
    for (const s of def.unitSetup) { assert.ok(s.where.length <= 90, `${def.deviceIds[0]} ${s.where.length} ${s.name}`); assert.ok((s.more ?? '').length <= 170); assert.ok(s.value.length <= 45); }
  }
});
