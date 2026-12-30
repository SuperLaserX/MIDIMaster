// Roland GW-8: its tones, drum sets and messages, as its MIDI Implementation and owner's manual print them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { SIZE, at } from '../js/devices/defs/roland-gm2-piano.js';
import * as D from '../js/devices/defs/roland-gw8-data.js';
import def from '../js/devices/defs/roland-gw8.js';

const o = def.objects[0], P = Object.fromEntries(o.params.map((p) => [p.key, p])), hex = (m) => Array.from(m, (b) => b.toString(16).padStart(2, '0')).join(' ');
const send = (key, v, d = o.init()) => { writeParam(d, P[key], v); return o.sendParam(P[key], v, d).map(hex); };
const pick = (label) => P.tone1.options.find(([, n]) => n === label)[0];

test('1193 tones and drum sets with the numbers of the unit', () => {
  const all = [...D.TONES, ...D.GM2].flatMap(([, l]) => l);
  assert.deepEqual([all.length, D.KITS.length, P.tone1.options.length], [1152, 41, 1193]); assert.deepEqual(all.map((t) => t[4]), all.map((_, i) => i + 1));
  assert.deepEqual(send('tone1', pick('VOX 848: Beat Vox')), ['b0 00 57', 'b0 20 46', 'c0 4f']);
  assert.deepEqual(send('tone16', pick('EL.PIANO 914: EP Phase')), ['bf 00 79', 'bf 20 04', 'cf 05']);
  assert.deepEqual(send('tone10', pick('Drums 1184: Scrh&Voi&Wld')), ['b9 00 56', 'b9 20 40', 'c9 1f']);
  assert.deepEqual(send('tone10', pick('Drums 1193: GM2 SFX')), ['b9 00 78', 'b9 20 00', 'c9 38']);
});

test('drum sounds follow the drum set', () => {
  const d = o.init(), sound = (n) => { const p = P[`drum${n - 21}name`]; return p.options[readParam(d, p)][1]; }, kit = (label, ...n) => { writeParam(d, P.tone10, pick(label)); return n.map(sound); };
  assert.deepEqual(kit('Drums 1153: GW Std Kit', 27, 28, 36, 60, 103), ['-', 'Dance Kick', 'SF Kick 1', 'Conga 2H Mt', 'Crash Cym 2']);
  assert.deepEqual(kit('Drums 1184: Scrh&Voi&Wld', 34, 35, 60, 71, 72), ['-', 'Scratch 1', 'JD Gamelan 9', 'Cuica 2 Low', '-']);
  assert.deepEqual(kit('Drums 1189: GM2 ANALOG', 27, 36, 56, 87, 88), ['High Q', 'Ana.Kick 1', 'Ana.Cowbell', 'Open Surdo', '-']);
  assert.equal(o.multi.drumPart(9, d), true); writeParam(d, P.tone3, pick('Drums 1160: Rock Kit 1')); assert.deepEqual([o.multi.drumPart(2, d), o.multi.drumPart(3, d)], [true, false]);
  assert.deepEqual(o.sendParam(P.drum15level, 100, Object.assign(d, { [P.drum15level.offset]: 100 })).map(hex), ['f0 7f 7f 0a 01 09 24 07 64 f7']);
});

test('messages of the document: legato, scale, identity', () => {
  assert.deepEqual(send('legato3', 1), ['b2 44 7f']); assert.deepEqual(send('bend1', 12), ['b0 65 00', 'b0 64 00', 'b0 06 0c', 'b0 26 00', 'b0 65 7f', 'b0 64 7f']);
  assert.deepEqual(send('revType', 8)[0], 'f0 7f 7f 04 05 01 01 01 01 01 00 08 f7');
  assert.equal(send('scale00_1', 58)[0], 'f0 7e 7f 08 08 00 00 01 3a 40 40 40 40 40 40 40 40 40 40 40 f7');
  const [id] = def.simulate().handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]); assert.equal(hex(id), 'f0 7e 10 06 02 41 36 02 00 00 00 07 00 00 f7'); assert.ok(def.identity(id));
});

test('Send all brings the demo unit to the page; sounds go to other units and back', () => {
  const d = o.init(), sim = def.simulate(); assert.equal(d.length, SIZE + 16);
  o.params.forEach((p, i) => { if (p.readOnly || p.what === 'drumCh') return; const ops = p.options?.filter(([v]) => p.what !== 'ctl' || v); writeParam(d, p, ops ? ops[(i * 7) % ops.length][0] : p.min + ((i * 13) % (p.max - p.min + 1))); });
  writeParam(d, P.tone10, pick('Drums 1153: GW Std Kit'));
  sim.state.data.fill(1); for (const m of o.sendAll.build(d, {})) sim.handle(m);
  for (const p of o.params) assert.equal(readParam(sim.state.data, p), readParam(d, p), p.key);
  const c = o.toCommon(d); assert.deepEqual([c.parts[9].rhythm, c.parts[9].name], [true, 'GW Std Kit']); assert.deepEqual([...o.fromCommon(c, o.init()).data], [...d]);
  delete c.extra; const back = o.fromCommon(c, o.init()).data; assert.deepEqual([...back.slice(at(9), at(9) + 3)], [86, 64, 0]); assert.equal(back.length, d.length);
});
