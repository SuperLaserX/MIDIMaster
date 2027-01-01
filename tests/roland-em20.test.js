// Roland EM-20, EM-30, EM-50 (docs/devices/roland-em20.md) against the MIDI Implementation and the charts of their manuals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import em20, { SWITCHES } from '../js/devices/defs/roland-em20.js';
import em30 from '../js/devices/defs/roland-em30.js';
import em50 from '../js/devices/defs/roland-em50.js';
import { EM20_STYLES, EM50_STYLES, KITS, MAP_TONES, TONES } from '../js/devices/defs/roland-em20-data.js';

const ALL = [em20, em30, em50], hex = (m) => Array.from(m, (x) => x.toString(16).padStart(2, '0')).join(' ');
const page = (def) => def.objects.find((o) => o.key === 'arranger'), par = (def, k) => page(def).params.find((x) => x.key === k);

test('tones, drum sets and styles as the charts print them', () => {
  const tone = (pc, bank) => TONES[pc - 1].find(([b]) => b === bank)?.[1];
  assert.equal(TONES.length, 128); assert.equal(TONES.reduce((n, t) => n + t.length, 0), 341); assert.equal(MAP_TONES.length, 13);
  assert.deepEqual([tone(1, 16), tone(41, 64), tone(42, 66), tone(48, 65), tone(26, 9), tone(60, 68), tone(126, 9), tone(66, 71)], ['Piano1d', 'AcPiano', 'EPiano3', 'OrgChrd', 'Nyl+Stel', 'WahGtr', 'BrstNois', 'StrBras']);
  assert.deepEqual(KITS.map(([p, n]) => `${p + 1} ${n}`), ['1 STANDARD 2', '9 ROOM', '12 TECHNO', '13 HOUSE', '17 POWER', '25 ELECTRONIC', '26 TR-808', '31 TR-909', '33 JAZZ', '41 BRUSH', '49 ORCHESTRA', '57 SFX']);
  const note = (kit, n) => KITS.find(([, k]) => k === kit)[2].find(([x]) => x === n)?.[1];
  assert.deepEqual([note('SFX', 84), note('SFX', 39), note('ORCHESTRA', 53), note('HOUSE', 91), note('JAZZ', 60), note('TR-909', 90)], ['Bubble', 'High Q', 'Timpani f', 'MG Blip', 'High Bongo', undefined]);
  assert.deepEqual([EM20_STYLES[0], EM20_STYLES[45], EM50_STYLES[15], EM50_STYLES[63]], [['11 Rock1', 1, 31], ['66 PopRock', 39, 14], ['28 Pop Dance', 7, 41], ['88 P Jazz', 12, 19]]);
});

test('styles go out on channel 10, part switches on 13', () => {
  const d = page(em50).init(); d[2] = 15; assert.deepEqual(par(em50, 'style').send(15, {}, d).map(hex), ['b9 00 07', 'b9 20 29', 'c9 00']);
  assert.deepEqual(par(em20, 'sw10').send(0, {}, page(em20).init()).map(hex), ['bc 63 4f', 'bc 62 10', 'bc 06 00', 'bc 63 7f', 'bc 62 7f']); assert.equal(new Set(SWITCHES.map((s) => s[2])).size, 17);
});

test('the module: bank select LSB, tones of the SC-88, unknown drum values', async () => {
  for (const def of ALL) {
    assert.equal(def.fromDocs, true); const { GS } = def._test, parts = def.objects.find((o) => o.key === 'gsParts');
    const at = GS.PARTS.filter((p) => p.label === 'Receive bank LSB'); assert.equal(at.length, 16);
    assert.ok(GS.kitValues(0)); assert.equal(GS.kitValues(8), null);
    const sent = []; await parts.actions.find((a) => a.label === 'SC-88 tones').run({ form: async () => ({ ch: '3', tone: '1' }), send: (m) => sent.push(...m) }); assert.deepEqual(sent.map(hex), ['b3 00 10', 'b3 20 02', 'c3 05']);
    for (const s of def.unitSetup) { assert.ok(s.where.length <= 90); assert.ok((s.more ?? '').length <= 170); assert.ok(s.value.length <= 45); }
  }
});
