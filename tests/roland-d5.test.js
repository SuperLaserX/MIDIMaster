// Roland D-5 editor against the examples and tables of its owner's manual (docs/devices/roland-d5.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const def = (await import('../js/devices/defs/roland-d5.js')).default;
const d10 = (await import('../js/devices/defs/roland-d10.js')).default;
const { readParam, writeParam } = await import('../js/core/model/memmap.js');
const obj = (k, d = def) => d.objects.find((o) => o.key === k);
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const hx = (l) => Array.from(l, (b) => b.toString(16).padStart(2, '0')).join(' ').toUpperCase();
const split = (s) => { const out = []; for (const v of s) { if (v === 0xf0) out.push([]); out.at(-1).push(v); } return out.map((m) => Uint8Array.from(m)); };

test('the examples of the manual: requests and the partial reserve', () => {
  const all = def.requests.map((r) => hx([r.bytes(ctx)].flat(2)));
  assert.ok(all.includes('F0 41 10 16 11 04 01 76 00 01 76 0E F7'));
  assert.ok(all.includes('F0 41 10 16 11 03 04 00 00 00 26 53 F7'));
  const o = obj('performance'), d = o.init(); d.set([8, 10, 0, 0, 0, 0, 0, 0, 8], 13);
  const p = o.params.find((x) => x.key === 'reserve0');
  assert.equal(hx([p.send(8, ctx, d)].flat(2)), 'F0 41 10 16 12 10 00 04 08 0A 00 00 00 00 00 00 08 52 F7');
});

test('what the D-5 has not: reverb, patterns, track', () => {
  for (const o of def.objects) for (const p of o.params) assert.doesNotMatch(`${p.label} ${p.group}`, /reverb/i);
  assert.equal(def.groove, undefined);
  assert.ok(!def.requests.some((r) => /track|pattern/i.test(r.label)));
  assert.match(def.describe(d10.requests.find((r) => /track/.test(r.label)) && Uint8Array.from([0xf0, 0x41, 0x10, 0x16, 0x12, 0x0d, 0, 6, 1, 0x6c, 0xf7])), /effect of patch I-A12/);
});

test('a patch with its effect: every setting once through a file, the memory and the demo unit', () => {
  const o = obj('d10patch'), d = o.init();
  assert.equal(d.length, 44);
  for (const p of o.params) writeParam(d, p, p.options ? p.options.at(-1)[0] : p.max);
  const got = o.fromSyx(split(o.toSyx(d, ctx)));
  assert.deepEqual(Array.from(got), Array.from(d));
  for (const [key, max] of [['effect', 4], ['rate', 100], ['harmony', 12], ['chaseShift', 24], ['chaseLevel', 100], ['arpeggio', 3]]) { const p = o.params.find((x) => x.key === key); assert.equal(readParam(d, p), max, key); }
  const sim = def.simulate(), msgs = [o.slots.store(0, 127, ctx, d)].flat();
  assert.deepEqual(msgs.map((m) => hx(m.slice(5, 8))), ['07 25 5A', '0D 05 7A']); // the last addresses of the manual's table
  for (const m of msgs) sim.handle(Uint8Array.from(m));
  assert.deepEqual(Array.from(sim.get(0x0d * 16384 + 0x05 * 128 + 0x7a, 6)), [4, 100, 12, 24, 100, 3]);
});

test('patches pass to the D-10 and back; the effect stays behind', () => {
  const o = obj('d10patch'), t = obj('d10patch', d10), d = o.init(); d[38] = 4;
  const there = t.fromCommon(o.toCommon(d), t.init());
  assert.equal(there.data.length, 38);
  assert.ok(there.report.dropped.includes('Patch effect'));
  const back = o.fromCommon(t.toCommon(there.data), o.init());
  assert.equal(back.data.length, 44);
  assert.equal(back.data[38], 0);
});
