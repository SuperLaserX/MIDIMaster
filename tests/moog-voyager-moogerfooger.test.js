// Moog Minimoog Voyager and the moogerfoogers MF-104M, MF-105M, MF-108M: the manuals' controllers, both ways, dumps, translators.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import voyager, { ROWS, initPanel, kindOf, presetName } from '../js/devices/defs/moog-minimoog-voyager.js';
import mf104 from '../js/devices/defs/moog-mf-104m.js';
import mf105 from '../js/devices/defs/moog-mf-105m.js';
import { PATTERNS } from '../js/devices/defs/moog-moogerfooger.js';
import mf108 from '../js/devices/defs/moog-mf-108m.js';
import { paramRange, writeParam } from '../js/core/model/memmap.js';

let seed = 11;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const fill = (o) => { const d = o.init(); for (const p of o.params) { const { min, max } = paramRange(p); writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : min + rnd(max - min + 1)); } return d; };
const ctx = { channel: 3, settings: {} };
const CSV = 're/docs_found/Moog/Minimoog Voyager/midi-guide.csv';

test('Voyager: the controllers of the published list', { skip: !fs.existsSync(CSV) }, () => {
  const seen = new Set(), miss = [];
  for (const l of fs.readFileSync(CSV, 'utf8').trim().split(/\r?\n/).slice(1)) {
    const c = (l.match(/("[^"]*"|[^,]*)(,|$)/g) || []).map((x) => x.replace(/,$/, '')), r = ROWS.find((x) => (c[6] === '' ? x.cc === Number(c[5]) : x.cc2?.[0] === Number(c[5]) && x.cc2[1] === Number(c[6])));
    if (r) seen.add(r.key); else miss.push(`${c[3]} ${c[5]}/${c[6]}`);
  }
  // the list prints 45 twice: it is the low half of oscillator 3's wave (13/45), so its frequency is 12/44
  assert.deepEqual(miss, ['Osc 3 Freq 12/45']); // the list has no modulation buses: those are in the manual only (p. 74-76)
  assert.deepEqual(ROWS.filter((r) => !seen.has(r.key) && !/^(mw|pd)\./.test(r.key)).map((r) => r.key), ['osc3.freq']);
});

test('every value reaches the unit and comes back; no controller twice', () => {
  for (const def of [voyager, mf104, mf105, mf108]) {
    const used = new Set();
    for (const o of def.objects) {
      const d = fill(o), msgs = o.params.flatMap((p) => p.send((d[p.offset] << 8) | d[p.offset + 1], ctx));
      for (const m of msgs) { assert.ok(m[0] === 0xb3 && m[1] < 120 && m[2] < 128); assert.ok(!used.has(m[1]), `${m[1]}`); used.add(m[1]); }
      let back = o.init(); for (const m of msgs) back = o.receive(m, back, ctx) ?? back;
      assert.deepEqual(back, d); assert.equal(o.receive([0xb4, 7, 1], d, ctx), null);
    }
  }
  assert.equal(PATTERNS.length, 24);
});

test('Voyager: dumps are kept whole, and nothing but presets is sent', () => {
  const data = Array.from({ length: 120 }, () => 0); [...'Quiet room'.padEnd(24)].forEach((c, i) => { data[84 + i] = c.charCodeAt(0); });
  const packed = []; let acc = 0, bits = 0; for (const b of data) { acc |= b << bits; bits += 8; while (bits >= 7) { packed.push(acc & 127); acc >>= 7; bits -= 7; } } if (bits) packed.push(acc & 127);
  const dump = (type, body = packed) => [0xf0, 4, 1, 0, type, ...body, 0xf7];
  assert.equal(presetName(dump(3)), 'Quiet room'); assert.equal(voyager.libraryItems([dump(3)])[0].name, 'Quiet room');
  for (const k of [1, 2, 3]) { assert.equal(kindOf(dump(k)), k); assert.equal(voyager.neverSend(dump(k)), null); assert.ok(voyager.recognise(dump(k))); }
  for (const k of [0, 4, 5, 6, 0x10, 0x7f]) { assert.equal(kindOf(dump(k)), null); assert.ok(voyager.neverSend(dump(k))); assert.deepEqual(voyager.libraryItems([dump(k)])[0].msgs, []); }
  assert.ok(voyager.neverSend(dump(3).slice(0, -1)), 'cut short'); assert.ok(voyager.neverSend(dump(3, [1, 2])));
  assert.ok(voyager.sendQuestion([dump(1)])); assert.ok(voyager.sendQuestion([dump(3)])); assert.equal(voyager.sendQuestion([dump(2)]), null);
});

test('translators: exact with themselves, sensible from other makers', () => {
  for (const def of [voyager, mf104, mf105, mf108]) { const o = def.objects[0], d = fill(o); assert.deepEqual(o.fromCommon(JSON.parse(JSON.stringify(o.toCommon(d))), o.init()).data, d); }
  const o = voyager.objects[0], T = voyager._test.T, c = o.toCommon(initPanel()); delete c.extra;
  const out = o.fromCommon({ ...c, osc: [{ on: true, wave: 'square', pulseWidth: 1, coarse: -12, fine: 0, level: 1 }, { on: true, wave: 'saw', coarse: 7, fine: 5, level: 0.5 }], filter: { ...c.filter, cutoff: 0.5 } }, o.init());
  assert.equal(T.get(out.data, 'osc1.octave'), 16); assert.equal(T.get(out.data, 'mix.osc3on'), 0); assert.ok(Math.abs(T.get(out.data, 'flt.cutoff') - 8192) < 3);
  const back = o.toCommon(out.data); assert.equal(back.osc[1].coarse * 100 + back.osc[1].fine, 705); assert.equal(back.osc[0].wave, 'square');
  for (const def of [mf104, mf105, mf108]) { const x = def.objects[0], r = x.fromCommon({ kind: 'effect', effects: { reverb: { type: 'Hall', level: 1 } } }, x.init()); assert.ok(r.report.dropped.length); }
});
