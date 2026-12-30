// Behringer Poly D and Wasp Deluxe: every setting, the examples of Behringer's guides, files, the demo unit, what is never sent.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import poly, { _test as P } from '../js/devices/defs/behringer-poly-d.js';
import wasp, { _test as W } from '../js/devices/defs/behringer-wasp-deluxe.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), ...(m ? [m] : []));
const hex = (s) => s.split(' ').map((x) => parseInt(x, 16));
const send = (def, T, vals) => { const d = def.objects[0].init(); let p; for (const [k, v] of Object.entries(vals)) { p = T.rows.find((x) => x.key === k); d[p.offset] = v; } return def.objects[0].sendParam(p, 0, d); };

for (const [name, def, T] of [['Poly D', poly, P], ['Wasp Deluxe', wasp, W]]) test(`${name}: settings, files, demo unit`, () => {
  const obj = def.objects[0], random = rng(7), pick = (l) => l[Math.floor(random() * l.length)][0];
  assert.equal(new Set(T.rows.map((p) => p.key)).size, T.rows.length);
  for (const p of T.rows) {
    assert.ok(p.options.some(([v]) => v === p.start), p.key); assert.ok(p.help);
    for (const [v] of p.options) {
      const d = obj.init(); writeParam(d, p, v); assert.equal(readParam(d, p), v); assert.ok(!/undefined|NaN/.test(formatParam(p, v)));
      const m = obj.sendParam(p, v, d); assert.ok(m.every((b, i) => i === 0 || i === m.length - 1 || b < 0x80)); assert.ok(def.recognise(m)); eq(obj.receive(m, obj.init()), d, `${p.key} ${v}`);
    }
  }
  const sim = def.simulate();
  for (let i = 0; i < 20; i++) {
    const d = Uint8Array.from(T.rows, (p) => pick(p.options)), file = obj.toSyx(d); eq(obj.fromSyx(file), d);
    for (const m of file) { assert.ok(def.describe(m).startsWith(name)); assert.equal(def.skipOnSend(m), null); eq(sim.handle(m), []); } eq(sim.state.d, d);
  }
  const file = obj.toSyx(obj.init()), items = def.libraryItems([...file, [0xf0, 0x43, 0xf7]]); assert.equal(items.length, 1); assert.equal(items[0].msgs.length, file.length);
  assert.ok(def.sendQuestion(file)); assert.equal(def.describe([0xf0, 0x43, 0xf7]), null); assert.equal(obj.fromSyx([[0xf0, 0x43, 0xf7]]), null); eq(def.libraryItems([]), []);
});

test('Poly D: the examples of the data sheet', () => {
  for (const [vals, text] of [[{ id: 1 }, '00 01'], [{ tx: 3, rx: 4 }, '0E 01 03 04'], [{ transpose: 24 }, '0F 18'], [{ bend: 8 }, '11 08 00'], [{ priority: 1 }, '12 01'], [{ multi: 1 }, '14 01 00'], [{ curve: 2 }, '15 02'], [{ zero: 0x3c }, '16 3C'],
    [{ clockOut: 0 }, '17 00'], [{ edge: 0 }, '19 00'], [{ rate: 2 }, '1A 02'], [{ source: 2 }, '1B 02'], [{ range: 2 }, '20 02'], [{ oMod: 0 }, '21 00'], [{ oPitch: 1 }, '22 01'], [{ oKeys: 2 }, '23 02'], [{ oTouch: 3 }, '24 03'], [{ oSeq: 2 }, '25 02'], [{ oArp: 1 }, '26 01']])
    eq(send(poly, P, vals), hex(`F0 00 20 32 00 01 0C 00 ${text} F7`), text);
  assert.ok(poly.skipOnSend(hex('F0 00 20 32 00 01 0C 00 7D F7'))); assert.ok(poly.recognise(hex('F0 00 20 32 00 01 0C 05 12 01 F7')), 'a file made for one device ID'); assert.ok(!poly.recognise(hex('F0 00 20 32 00 01 0C 00 12 03 F7')));
});

test('Wasp Deluxe: the examples of the guide', () => {
  for (const [vals, text] of [[{ channel: 12 }, '00 00 0C'], [{ priority: 2 }, '01 00 02'], [{ multi: 1 }, '02 00 01'], [{ bend: 11 }, '03 00 0B'], [{ transpose: 20 }, '06 00 14'], [{ zero: 72 }, '07 00 48'], [{ chain: 1 }, '08 00 01'], [{ place: 5 }, '09 00 05'],
    [{ switches: 1 }, '0A 00 01'], [{ curve: 1 }, '0B 00 01'], [{ bendOwn: 1 }, '0C 00 01'], [{ style: 1 }, '0D 00 01']]) eq(send(wasp, W, vals), hex(`F0 00 20 32 00 7F 0A ${text} F7`), text);
  const row = (k) => W.rows.find((p) => p.key === k), d = wasp.objects[0].init(); assert.equal(formatParam(row('transpose'), 20), '+8 semitones'); assert.equal(formatParam(row('zero'), 72), 'C5');
  assert.equal(row('bend').dynamic(d).readOnly, true); d[row('bendOwn').offset] = 1; assert.equal(row('bend').dynamic(d).readOnly, false);
  for (const c of [0x0b, 0x0e, 0x0f]) assert.ok(wasp.skipOnSend([0xf0, 0, 0x20, 0x32, 0, 0x7f, c, 0, 0, 0, 0xf7]));
});
