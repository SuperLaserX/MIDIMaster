// The Roland TR-1000: what the editor sends, against Roland's MIDI Implementation Chart 1.50.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { hit, heard } from '../js/devices/defs/roland-tr1000.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const { KNOBS, SELECT, NOTES } = def._test, [knobs, select] = def.objects, ctx = { channel: 9 };
/** The chart, typed in from its picture: number, name. */
const CHART = `9 EXT IN|12 DELAY LEVEL|13 DELAY TIME|14 DELAY FEEDBACK|15 MASTER FX ON|16 MASTER FX CTRL1|17 MASTER FX CTRL2|18 MASTER FX CTRL3|19 ANALOG FX ON|20 ANALOG FX FILTER|21 ANALOG FX DRIVE|22 BD TUNE|23 BD DECAY|24 BD MIX|25 BD CTRL1|26 BD CTRL2|27 BD CTRL3|28 BD LEVEL|29 SD TUNE|30 SD DECAY|31 SD MIX|46 SD CTRL1|47 SD CTRL2|48 SD CTRL3|49 SD LEVEL|50 LT TUNE|51 LT DECAY|52 LT MIX|53 LT CTRL1|54 LT CTRL2|55 LT CTRL3|56 LT LEVEL|57 HT TUNE|58 HT DECAY|59 HT MIX|60 HT CTRL1|61 HT CTRL2|62 HT CTRL3|63 HT LEVEL|80 RS TUNE|81 RS DECAY|82 RS CTRL|83 RS LEVEL|84 HC TUNE|85 HC DECAY|86 HC CTRL|87 HC LEVEL|89 MORPH|90 REVERB TIME|91 REVERB LEVEL|102 CH TUNE|103 CH DECAY|104 CH CTRL|105 CH LEVEL|106 OH TUNE|107 OH DECAY|108 OH CTRL|109 OH LEVEL|110 CC TUNE|111 CC DECAY|112 CC CTRL|113 CC LEVEL|114 RC TUNE|115 RC DECAY|116 RC CTRL|117 RC LEVEL`.split('|').map((s) => [parseInt(s, 10), s.replace(/^\d+ /, '')]);
const nameOf = (p) => { const label = p.label.replace(/CTRL (\d)/, 'CTRL$1'), g = p.group.replace(/^([A-Z]{2}) (BASS|SNARE|LOW|HIGH|RIM|HAND|CLOSED|OPEN|CRASH|RIDE) .*/, '$1'); return g === label ? label : `${g} ${label}`; };
const notesWith = (more) => { const d = NOTES.init(); for (const [k, v] of Object.entries(more)) writeParam(d, NOTES.by.get(k), v); return d; };

test('every controller of the chart is a knob with its name, and there is no other', () => {
  assert.deepEqual(KNOBS.params.map((p) => [p.cc, nameOf(p)]).sort((a, b) => a[0] - b[0]), CHART);
  const d = KNOBS.init(); writeParam(d, KNOBS.by.get('bdTUNE'), 33); assert.deepEqual(knobs.sendParam(KNOBS.by.get('bdTUNE'), 33, d, ctx), [0xb9, 22, 33]);
  assert.equal(knobs.sendAll.build(d, ctx).length, CHART.length); const back = knobs.receive([0xb9, 15, 127], d, ctx); assert.equal(readParam(back, KNOBS.by.get('mfxOn')), 1); assert.equal(knobs.receive([0xb0, 15, 127], d, ctx), null);
});
test('patterns go out on the channel of the patterns, kits on their own', () => {
  const d = SELECT.init(), set = (k, v) => { writeParam(d, SELECT.by.get(k), v); return select.sendParam(SELECT.by.get(k), v, d, ctx); };
  assert.deepEqual(set('pattern', 128), [0xc9, 127]); assert.equal(SELECT.by.get('pattern').options[128][1], '8-16'); assert.deepEqual(set('kit', 1), [0xc0, 0]); assert.deepEqual(set('kitch', 4), []); assert.deepEqual(set('kit', 2), [0xc4, 1]);
  const next = select.receive([0xc9, 16], d, ctx); assert.equal(readParam(next, SELECT.by.get('pattern')), 17); assert.equal(readParam(next, SELECT.by.get('kit')), 0); assert.equal(readParam(select.receive([0xc4, 5], d, ctx), SELECT.by.get('kit')), 6);
});
test('Single Ch.: the notes of the chart, and OFF plays nothing', () => {
  const d = NOTES.init(), row = (sound) => def._test.INSTS.map(([k]) => hit(d, k, { sound }, ctx)?.[1] ?? null);
  assert.deepEqual(row(0), [36, 38, 43, 50, 37, 39, 42, 46, 49, 51, 84]); assert.deepEqual(row(1), [35, 40, 41, 48, null, null, null, null, null, null, null]); assert.deepEqual(row(2), [99, 104, 105, 112, 56, 54, 44, 58, 61, 63, null]);
  assert.equal(hit(d, 'BD', {}, ctx)[0], 9); assert.equal(hit(notesWith({ BDnote: 128 }), 'BD', {}, ctx), null); assert.equal(heard(d, [0x99, 56, 80], ctx), 'RS'); assert.equal(heard(d, [0x90, 56, 80], ctx), null);
});
test('Each Track Ch.: channels, coarse, layers and slices of the chart', () => {
  const d = notesWith({ mode: 1 }), at = (k, how) => { const x = hit(d, k, how, ctx); return x && [x[0] + 1, x[1]]; };
  assert.deepEqual([at('BD', {}), at('BD', { sound: 1 }), at('BD', { sound: 2 })], [[1, 114], [1, 115], [1, 116]]);
  assert.deepEqual([at('HT', { coarse: -24 }), at('HT', { coarse: 24 }), at('HT', { coarse: -24, sound: 1 }), at('HT', { coarse: 24, sound: 2 })], [[7, 16], [7, 64], [7, 65], [8, 113]]);
  assert.deepEqual([at('SD', { slice: 1 }), at('SD', { slice: 16 }), at('SD', { slice: 16, sound: 1 }), at('SD', { slice: 1, sound: 2 })], [[4, 16], [4, 31], [3, 15], [4, 0]]);
  assert.deepEqual([at('RS', {}), at('RS', { sound: 2 }), at('RC', { coarse: 24, sound: 2 }), at('RC', { slice: 16 }), at('RC', { slice: 1, sound: 2 }), at('TRG', {}), at('TRG', { slice: 1 })], [[9, 114], [9, 115], [14, 113], [14, 15], null, [15, 114], null]);
  assert.equal(heard(d, [0x97, 20, 80], ctx), 'HT'); assert.equal(heard(d, [0x9f, 20, 80], ctx), null);
});
test('nothing on any page is System Exclusive, and the demo unit follows', () => {
  const u = def.simulate({ channel: 9 }); u.handle([0xb9, 22, 5]); u.handle([0xc9, 3]); u.handle([0xc0, 7]); u.handle([0xfa]); u.handle([0xf8]); assert.equal(u.state.values.bdTUNE, 5); assert.equal(u.state.program, 3); assert.equal(u.state.kit, 7); assert.ok(u.state.running);
  assert.equal(def.describe([0xb9, 28, 90]), 'TR-1000 BD BASS DRUM LEVEL: 90');
});
