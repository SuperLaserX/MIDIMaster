// The Roland JUPITER-50 editor and its store with its simulator. The tests: helpers/jupiter-editor.js and helpers/jupiter-store.js, shared with the
// JUPITER-80. Against the unit's own OS: roland-jupiter50-emu.test.js and its neighbours.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import * as FW from '../js/devices/defs/roland-jupiter50-fw.js';
import def, { _test as T, MODEL } from '../js/devices/defs/roland-jupiter50.js';
import other from '../js/devices/defs/roland-jupiter80.js';
import { editorTests } from './helpers/jupiter-editor.js';
import { storeSimTests } from './helpers/jupiter-store.js';

const unit = {
  N: 'Jupiter-50', id: 'roland-jupiter50', def, T, MODEL, FW, minutes: 35,
  buttons: [['Upper', 14, 'OTHER'], ['Lower', 0, 'PIANO'], ['Lower', 14, 'OTHER'], ['Solo', 1, 'TRUMPET/SAX'], ['Solo', 3, 'OTHER']],
  knobs: [['C1', 0, 'First setting: Cutoff, UPPER & SOLO & PERC'], ['C2', 0, 'First setting: Resonance, UPPER & SOLO & PERC'], ['C2', 31, 'CC91 Reverb'], ['C1 Part', 13, 'UPPER & SOLO & PERC']],
  knobCount: 2,
};
editorTests(unit);
storeSimTests(unit);

test('sounds of the Jupiter-80 and back: the same bytes, only the tone buttons and the voice reserves of a registration are the unit\'s own', () => {
  for (const o of def.objects.filter((x) => x.toCommon)) {
    const from = other.objects.find((x) => x.key === o.key), d = from.init(), level = from.params.find((p) => p.key === 'level' || /Level$/.test(p.label));
    writeParam(d, level, 77);
    const button = from.params.find((p) => p.plain === 'Upper Rainbow Switch Number'); if (button) d[button.offset] = 9;
    const r = o.fromCommon(from.toCommon(d), o.init()), bad = [];
    assert.equal(readParam(r.data, o.params.find((p) => p.key === level.key)), 77);
    r.data.forEach((v, i) => { if (v !== d[i]) bad.push(i); });
    assert.ok(bad.length <= (o.key === 'registration' ? 3 : 0), `${o.key} ${bad}`);
    if (button) assert.equal(r.data[button.offset], 0);
  }
});
