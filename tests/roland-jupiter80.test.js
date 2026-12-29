// The Roland JUPITER-80 editor and its store with its simulator. The tests: helpers/jupiter-editor.js and helpers/jupiter-store.js, shared with the
// JUPITER-50. Against the unit's own OS: roland-jupiter80-emu.test.js and its neighbours.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import * as FW from '../js/devices/defs/roland-jupiter80-fw.js';
import def, { _test as T, MODEL } from '../js/devices/defs/roland-jupiter80.js';
import other from '../js/devices/defs/roland-jupiter50.js';
import { editorTests } from './helpers/jupiter-editor.js';
import { storeSimTests } from './helpers/jupiter-store.js';

const unit = {
  N: 'Jupiter-80', id: 'roland-jupiter80', def, T, MODEL, FW, minutes: 34,
  buttons: [['Upper', 10, 'OTHER'], ['Lower', 0, 'BASS'], ['Solo', 6, 'OTHER']],
  knobs: [['E1', 0, 'First setting: Cutoff, LOWER'], ['E4', 0, 'First setting: CC79 Tone Blender, UPPER'], ['E2', 31, 'CC91 Reverb'], ['E1 Part', 3, 'UPPER & LOWER'], ['E1 Part', 12, 'SOLO & PERC']],
  knobCount: 4,
};
editorTests(unit);
storeSimTests(unit);

test('voice reserves: 0 to 63 and FULL, at the addresses of the MIDI Implementation', async () => {
  const { default: unit } = await import('../js/devices/defs/roland-jupiter80.js');
  for (const [key, group, at] of [["liveset", 4, [33554465, 33554466, 33554467, 33554468]], ["registration", 2, [41943060, 41943061]]]) {
    const list = unit.objects.find((o) => o.key === key).params.filter((p) => p.group === 'Voice reserve');
    assert.deepEqual(list.map((p) => p.address), at);
    const p = list[0], d = unit.objects.find((o) => o.key === key).init();
    d[p.offset] = 64;
    assert.equal(p.read(d), 64);
    assert.equal(list.length, group);
    assert.deepEqual([p.min, p.max, p.format ? p.format(64) : p.options.find(([v]) => v === 64)[1]], [0, 64, 'FULL']);
  }
});
