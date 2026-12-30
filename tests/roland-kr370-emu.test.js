// Roland KR-370: the editor against the unit's own OS (tools/roland/ra/kr370.mjs): what it sends goes in at the MIDI port, the unit's GS
// memory is compared. Skipped without its ROM or tools/. About a minute.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def, { GS, SC, _test as T } from '../js/devices/defs/roland-kr370.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { dt1, rq1 } from '../js/core/midi/roland.js';
import { wrongHeaders } from './helpers/roland-header.js';
import { step } from './helpers/random.js';

const TOOL = new URL('../tools/roland/ra/kr370.mjs', import.meta.url), tool = existsSync(TOOL) ? await import(TOOL) : null;
const opts = tool?.haveRom() ? {} : { skip: 'the KR-370 ROM or tools/ are not here' };
const ctx = { deviceId: 0x10 }, hex = (x) => Buffer.from(x).toString('hex'), list = (x) => (typeof x[0] === 'number' ? [x] : x);
const obj = (key) => def.objects.find((o) => o.key === key), KEYS = { gsSystem: 'system', gsParts: 'parts', gsDrums: 'drums' };
const DONE = 1.2e6, GAP = 640000; // instructions until everything sent has landed (it takes about 0.2 s); 40 ms in clocks
let seed = 7; const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
function unit() {
  const m = tool.powered(), feed = (raw, after = 1000) => m.midi(Array.from(raw), after);
  const paced = (msgs) => { for (const raw of msgs) { feed(raw); const to = m.cpu.cycles + GAP; while (m.cpu.cycles < to) m.run(500); } m.run(DONE); };
  const area = (key) => tool.gsMemory(m)[KEYS[key]];
  const same = (key, d, what) => { const e = Array.from(area(key), (v, i) => (v === d[i] || (key === 'gsDrums' && i % 908 >= 896) ? '' : `${i}: unit ${v} editor ${d[i]}`)).filter(Boolean); assert.deepEqual(e.slice(0, 8), [], `${key} ${what}`); };
  feed(GS.reset(ctx), 3e6);
  return { m, feed, paced, area, same };
}
const random = (d, params) => { for (const p of params) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1)); return d; };
const plain = (p) => !p.readOnly && p.group !== 'Voice reserve' && !['Tone', 'Drum part'].includes(p.label) && !/Macro/.test(p.key);

test('GS reset gives the starting values; every setting lands where the editor keeps it', opts, () => {
  const { m, feed, area, same } = unit(); for (const k in KEYS) same(k, obj(k).init(), 'after a GS reset');
  for (let round = 0; round < 3; round++) for (const o of def.objects) {
    const d = area(o.key);
    for (const p of o.params) {
      if (!plain(p) || (o.key === 'gsParts' && ![0, 1, 10].includes(p.block)) || (o.key === 'gsDrums' && (p.note * 5 + p.k + round) % 23)) continue;
      const v = p.options ? p.options[rnd(p.options.length)][0] : [p.min, p.max, p.min + rnd(p.max - p.min + 1)][round];
      for (const raw of list(o.sendParam(p, v, d, ctx))) feed(raw);
      writeParam(d, p, v);
    }
    m.run(DONE); same(o.key, d, `round ${round}`);
  }
  // the ends of the ranges are the unit's: a value below or above does not land as it is
  const edge = GS.PARTS.filter((p) => p.block === 1 && p.wire?.len === 1 && !p.options && !p.readOnly && (p.min > 0 || p.max < 127));
  for (const v of [0, 127]) { for (const p of edge) feed(dt1([0x42], 0x10, p.wire.addr, [v])); m.run(DONE); for (const p of edge) { const got = readParam(area('gsParts'), p); assert.ok(got >= p.min && got <= p.max, `${p.label}: ${v} gives ${got}`); } }
});

test('a GS reset from changed settings: a bare one leaves drum map 2 when no part plays it, the button sets all back', opts, () => {
  const { paced, feed, area, same } = unit(), all = () => def.objects.flatMap((o) => list(o.sendAll.build(random(o.init(), o.params.filter(plain)), ctx)));
  paced(all()); const map2 = hex(area('gsDrums').subarray(908)); feed(GS.reset(ctx), 3e6); same('gsSystem', obj('gsSystem').init(), 'after a reset'); same('gsParts', obj('gsParts').init(), 'after a reset');
  const now = area('gsDrums'), first = obj('gsDrums').init(); assert.equal(hex(now.subarray(0, 896)), hex(first.subarray(0, 896))); assert.equal(hex(now.subarray(908)), map2);
  for (const off of [false, true]) { paced(all()); if (off) feed(dt1([0x42], 0x10, [0x40, 0x10, 0x15], [0]), 7e5); paced(T.resetMessages(ctx)); feed([0xfe], 3e6); for (const k in KEYS) same(k, obj(k).init(), `after the button${off ? ', no drum part' : ''}`); }
});

test('effect types, tones, drum parts and kits, voice reserve', opts, () => {
  const { m, feed, same } = unit(), sim = GS.memory(), kits = SC.kits.map((k) => k.pc), tones = GS.TONE_OPTIONS.map(([v]) => v);
  const both = (addr, data) => { sim.write(addr, data); feed(dt1([0x42], 0x10, addr, data), 7e5); };
  const check = (what) => { for (const k in KEYS) same(k, sim[KEYS[k]], what); };
  for (let v = 0; v < 8; v++) { both([0x40, 1, 0x30], [v]); both([0x40, 1, 0x38], [7 - v]); check(`effect ${v}`); }
  for (const pc of kits) { both([0x40, 0x10, 0], [0, pc]); check(`kit ${pc}`); }
  for (const [b, map, what] of [[1, 1], [1, 2, 104], [2, 2], [1, 0], [2, 0]]) { both([0x40, 0x10 | b, 0x15], [map]); check(`part ${b} map ${map}`); if (what) { both([0x40, 0x10 | b, 0], [0, what]); check('kit on map 2'); } }
  for (let i = 0; i < 12; i++) { const v = tones[rnd(tones.length)]; both([0x40, 0x13, 0], [v >> 8, v & 127]); } check('tones');
  for (const r of [[20, 8], [24, 4], [20, 9], [10, 10, 10, 10], Array(15).fill(2)]) { both([0x40, 1, 0x10], [...r, ...Array(16 - r.length).fill(0)].map((x) => Math.min(x, 24))); check(`reserve ${r}`); }
  assert.ok(m.out[1].every((x) => x !== 0xf0), 'it never answers');
});

test('Send everything at the editor\'s pace: all three pages arrive', opts, () => {
  const { paced, feed, same } = unit(), d = {};
  for (const o of def.objects) d[o.key] = random(o.init(), o.params.filter(plain));
  feed(GS.reset(ctx), 3e6);
  const parts = obj('gsParts'), tone = (b) => parts.params.find((p) => p.block === b && !p.a && p.mid === 0x10);
  writeParam(d.gsParts, tone(0), 48); writeParam(d.gsParts, tone(5), 112 * 256);
  // two maps: the settings of all parts first, then the maps, as the button does
  paced([...obj('gsSystem').sendAll.build(d.gsSystem, ctx), ...parts.sendAll.build(d.gsParts, ctx), ...obj('gsDrums').sendAll.build(d.gsDrums, ctx)]);
  for (const k in KEYS) same(k, d[k], 'sent whole');
});

test('a high bank plays its own tone; a data request is taken for a write', opts, () => {
  const { m, feed, area } = unit(), at = (a) => (tool.rom[a] << 8) | tool.rom[a + 1];
  const read = new Set(), r8 = m.r8.bind(m); m.r8 = (a) => { if (a >= 0xfb0000 && a < 0xfd0000) { const x = a - 0xfb0000; read.add(x < 0x10000 ? Math.floor(x / 0xd8) : 0xe0 + Math.floor((x - 0x10000) / 0xd8)); } return r8(a); };
  feed(dt1([0x42], 0x10, [0x40, 0x11, 0], [96, 0]), 7e5); assert.deepEqual([...read], [at(0x50000 + 96 * 256)]);
  read.clear(); feed(dt1([0x42], 0x10, [0x40, 0x11, 0], [3, 4]), 7e5); assert.equal(read.size, 0, 'a missing variation loads no tone');
  feed(rq1([0x42], 0x10, [0x40, 0, 4], 1), 7e5); assert.equal(area('gsSystem')[2], 0);
});

test('whole messages with a wrong header change nothing', opts, () => {
  // no requests: this OS takes RQ1 for a write (docs/devices/roland-kr370.md)
  const { feed, same, area } = unit(), o = obj('gsParts'), p = o.params.find((x) => x.block === 1 && x.wire?.len === 1 && !x.options && x.min === 0 && x.max === 127), read = () => Uint8Array.from(area('gsParts')), was = read();
  const put = (v) => list(o.sendParam(p, v, was, ctx))[0], write = put(33); assert.notEqual(readParam(was, p), 33); assert.equal(hex(write), hex(dt1([0x42], 0x10, p.wire.addr, [33])));
  for (const [what, x] of wrongHeaders(write, [0x42])) { feed(x, DONE); if (what !== 'a wrong checksum') same('gsParts', was, `after a write with ${what}`); }
  assert.equal(readParam(read(), p), 33, 'its OS does not look at the sum'); feed(put(34), DONE); assert.equal(readParam(read(), p), 34);
});
