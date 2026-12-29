// Roland FP-30X, FP-90X, FP-60X (js/devices/defs/roland-gm2-piano.js): the messages their MIDI Implementations print, the demo unit,
// the translators. The programs of these pianos are encrypted: nothing here is checked against them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { KITS, GM2 } from '../js/devices/defs/roland-gm2-piano-data.js';
import { F, at } from '../js/devices/defs/roland-gm2-piano.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const DEFS = {}; for (const k of ['30x', '90x', '60x']) DEFS[k] = (await import(`../js/devices/defs/roland-fp${k}.js`)).default;
const open = (k) => { const def = DEFS[k], o = def.objects[0], P = Object.fromEntries(o.params.map((p) => [p.key, p])), d = o.init(); return { def, o, P, d, set: (key, v) => { writeParam(d, P[key], v); return o.sendParam(P[key], v, d, {}); } }; };
const hex = (m) => Array.from(m, (b) => b.toString(16).padStart(2, '0')).join(' ');

test('FP-30X: the messages of the document', () => {
  const { set } = open('30x');
  assert.deepEqual(set('tone3', (16 << 14) | (67 << 7)), [[0xb2, 0, 16], [0xb2, 32, 67], [0xc2, 0]], 'Ballad Piano');
  assert.deepEqual(set('bend1', 12), [[0xb0, 101, 0], [0xb0, 100, 0], [0xb0, 6, 12], [0xb0, 38, 0], [0xb0, 101, 127], [0xb0, 100, 127]]);
  assert.deepEqual(set('mod1', 192).slice(1, 4), [[0xb0, 100, 5], [0xb0, 6, 1], [0xb0, 38, 64]]);
  assert.equal(hex(set('masterVolume', 100)[0]), 'f0 7f 7f 04 01 00 64 f7');
  assert.equal(hex(set('masterFine', 8193)[0]), 'f0 7f 7f 04 03 01 40 f7');
  assert.equal(hex(set('masterCoarse', 0x4c)[0]), 'f0 7f 7f 04 04 00 4c f7');
  assert.deepEqual(set('revType', 8).map(hex), ['f0 7f 7f 04 05 01 01 01 01 01 00 08 f7', 'f0 7f 7f 04 05 01 01 01 01 01 01 32 f7']);
  assert.equal(set('choType', 5).length, 4); assert.equal(hex(set('toReverb', 9)[0]), 'f0 7f 7f 04 05 01 01 01 01 02 04 09 f7');
  assert.equal(hex(set('press02', 0x42)[0]), 'f0 7f 7f 09 01 01 00 42 f7');
  assert.deepEqual(set('dest33', 5), [], 'no controller chosen yet'); assert.equal(set('ctl3', 1).length, 6); assert.equal(hex(set('dest33', 20)[0]), 'f0 7f 7f 09 03 02 01 03 14 f7');
  assert.equal(hex(set('scale00_16', 74)[0]), `f0 7e 7f 08 08 02 00 00 4a${' 40'.repeat(11)} f7`); assert.equal(hex(set('scale00_8', 64)[0]).slice(15, 23), '00 01 00'); assert.equal(hex(set('scale00_7', 64)[0]).slice(15, 23), '00 00 40');
  assert.equal(hex(set('drum15pan', 10)[0]), 'f0 7f 7f 0a 01 09 24 0a 0a f7', 'note 36 on channel 10'); assert.deepEqual(set('drum15pan', 128), []);
});

test('FP pianos: GM2 reset gives the page\'s first values, and Send all brings the demo unit to the page', () => {
  for (const [k, def] of Object.entries(DEFS)) {
    const { o, d, P } = open(k), sim = def.simulate(), T = def._test;
    sim.handle(T.GM2_ON); assert.deepEqual(Array.from(sim.state.data), Array.from(d), k);
    o.params.forEach((p, i) => { if (p.readOnly || p.what === 'drumCh') return; const ops = p.options?.filter(([v]) => p.what !== 'ctl' || v); writeParam(d, p, ops ? ops[(i * 7) % ops.length][0] : p.min + ((i * 13) % (p.max - p.min + 1))); });
    writeParam(d, P.tone10, (120 << 14) | 40);
    sim.state.data.fill(1); for (const m of o.sendAll.build(d, {})) { assert.ok(m.every((b, i) => (b < 128) === (i > 0 && !(b === 0xf7 && i === m.length - 1))), hex(m)); sim.handle(m); }
    for (const p of o.params) assert.equal(readParam(sim.state.data, p), readParam(d, p), `${k} ${p.key}`);
  }
});

test('FP pianos: tones, kits, identity', () => {
  for (const def of Object.values(DEFS)) assert.equal(new Set(def.objects[0].params.map((p) => p.key)).size, def.objects[0].params.length);
  assert.equal(GM2.length, 256); assert.ok(KITS.length === 9 && KITS.every(([, , s]) => s.length === 88));
  const { P, d, set } = open('90x'), sound = (n) => P[`drum${n - 21}name`].options[readParam(d, P[`drum${n - 21}name`])][1];
  assert.equal(sound(35), 'Kick Drum 1'); set('tone10', (120 << 14) | 40); assert.equal(sound(38), 'Brush Swish'); assert.notEqual(sound(35), 'Kick Drum 1');
  set('drumCh', 0); assert.equal(sound(35), '-', 'channel 1 has no kit'); assert.deepEqual(set('drumCh', 1), []);
  d[at(0)] = 3; assert.match(P.tone1.dynamic(d).options.at(-1)[1], /^Bank 3 \/ 0, program 1$/);
  assert.ok(P.tone1.options.some(([, n]) => n === 'Piano 2: Stage Grand') && !open('60x').P.tone1.options.some(([, n]) => /Stage Grand/.test(n)));
  assert.ok(!open('60x').P.revType && P.revType, 'the FP-60X ignores the reverb messages');
  for (const [k, def] of Object.entries(DEFS)) { const [id] = def.simulate().handle([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]); for (const [j, other] of Object.entries(DEFS)) assert.equal(other.identity(id), j === k, `${j} for ${k}`); assert.ok(def.fromDocs && def.gapAfter(def._test.GM2_ON) >= 50 && !def.gapAfter([0xc0, 1])); }
});

test('FP pianos: translators', () => {
  const { o, d, set } = open('30x'); set('tone1', (0 << 14) | (68 << 7) | 5); set('tone10', (120 << 14) | 32); set('pan1', 40); set('volume2', 20);
  const c = o.toCommon(d); assert.deepEqual(Array.from(o.fromCommon(c, o.init()).data), Array.from(d));
  assert.equal(c.parts[0].name, "80's FM EP"); assert.equal(c.parts[9].name, 'Jazz');
  delete c.extra; const other = open('90x').o, r = other.fromCommon(c, other.init()).data;
  assert.deepEqual([r[at(0)], r[at(0, 1)], r[at(0, 2)], r[at(9, F.prog)], r[at(0, F.pan)], r[at(1, F.volume)]], [0, 68, 5, 32, 40, 20]);
  c.parts[0].name = 'My Own Sound'; assert.ok(o.fromCommon(c, o.init()).report.dropped.length);
});
