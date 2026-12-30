// Roland GW-7: its tones, drum sets and messages, as its owner's manual prints them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { at } from '../js/devices/defs/roland-gm2-piano.js';
import * as D from '../js/devices/defs/roland-gw7-data.js';
import def from '../js/devices/defs/roland-gw7.js';

const o = def.objects[0], P = Object.fromEntries(o.params.map((p) => [p.key, p])), hex = (m) => Array.from(m, (b) => b.toString(16).padStart(2, '0')).join(' ');
const send = (key, v, d = o.init()) => { writeParam(d, P[key], v); return o.sendParam(P[key], v, d).map(hex); };
const pick = (label, key = 'tone1') => P[key].options.find(([, n]) => n === label)[0];

test('606 tones and 51 drum sets with the numbers of the unit, drum sets on channel 10', () => {
  const all = D.TONES.flatMap(([, l]) => l); assert.deepEqual([all.length, D.KITS.length], [606, 60]); assert.deepEqual(all.map((t) => t[4]), all.map((_, i) => i + 1));
  assert.deepEqual([P.tone1.options.length, P.tone10.options.length], [606 + 256, 60]);
  assert.deepEqual(send('tone1', pick('PIANO 1: St.Piano 1')), ['b0 00 08', 'b0 20 02', 'c0 00']);
  assert.deepEqual(send('tone16', pick('ACCORDION 61: Squeeze Me')), ['bf 00 05', 'bf 20 04', 'cf 15']);
  assert.deepEqual(send('tone3', pick('GM2 1: Piano 1')), ['b2 00 79', 'b2 20 00', 'c2 00']);
  assert.deepEqual(send('tone10', pick('Drums 614: Latin Perc', 'tone10')), ['b9 00 00', 'b9 20 04', 'c9 2e']);
  assert.deepEqual(send('tone10', pick('Drums GM2: Brush', 'tone10')), ['b9 00 78', 'b9 20 00', 'c9 28']);
  const d = o.init(), name = (i) => P[`tone${i}`].options.find(([v]) => v === readParam(d, P[`tone${i}`]))[1];
  assert.deepEqual([name(1), name(10)], ['PIANO 5: Piano 1', 'Drums 607: Standard 1']); assert.deepEqual([o.multi.drumPart(9, d), o.multi.drumPart(0, d)], [true, false]);
});

test('only messages of its MIDI chart: controllers, RPN 0-2, program change; no system exclusive', () => {
  const CHART = [0, 32, 5, 6, 38, 7, 10, 11, 65, 71, 72, 73, 74, 75, 76, 77, 78, 91, 93, 100, 101, 126, 127];
  for (const m of o.sendAll.build(o.init(), {})) { const s = m[0] & 0xf0; assert.ok(s === 0xc0 || (s === 0xb0 && CHART.includes(m[1])), hex(m)); }
  assert.deepEqual(send('bend1', 12), ['b0 65 00', 'b0 64 00', 'b0 06 0c', 'b0 26 00', 'b0 65 7f', 'b0 64 7f']);
  assert.deepEqual([o.params.some((p) => ['main', 'drums'].includes(p.section)), o.actions.length, def.identity], [false, 0, undefined]);
  assert.deepEqual(def.simulate().handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]), []);
});

test('Send all brings the demo unit to the page; sounds go to other units and back', () => {
  const d = o.init(), sim = def.simulate();
  o.params.forEach((p, i) => writeParam(d, p, p.options ? p.options[(i * 7) % p.options.length][0] : p.min + ((i * 13) % (p.max - p.min + 1))));
  sim.state.data.fill(1); for (const m of o.sendAll.build(d, {})) sim.handle(m);
  for (const p of o.params) assert.equal(readParam(sim.state.data, p), readParam(d, p), p.key);
  writeParam(d, P.tone10, pick('Drums 648: Power', 'tone10')); writeParam(d, P.tone2, pick('PIANO 4: Honkytonk'));
  const c = o.toCommon(d); assert.deepEqual([c.parts[9].rhythm, c.parts[9].name, c.parts[1].name], [true, 'Power', 'Honkytonk']); assert.deepEqual([...o.fromCommon(c, o.init()).data], [...d]);
  delete c.extra; const back = o.fromCommon(c, o.init()).data; assert.deepEqual([...back.slice(at(9), at(9) + 3), ...back.slice(at(1), at(1) + 3)], [0, 2, 16, 0, 2, 3]);
});
