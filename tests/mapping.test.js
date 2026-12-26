// Manual maps of Head Library translations (devices/mapping.js, core/mainlib/mappings.js, the store's
// mappings.json): the fields of a sound, where the translator puts them, re-pointed loads, saved defaults.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { loadDef, getDevice } from '../js/devices/registry.js';
import { patchFromObject, objectFromPatch } from '../js/devices/patches.js';
import { readParam } from '../js/core/model/memmap.js';
import { commonFields, fieldLabel, shownValue, placements, valueFor, withoutPaths, targetParams } from '../js/devices/mapping.js';
import { setSavedMappings, savedMapping, pairKey } from '../js/core/mainlib/mappings.js';
import { MainLibrary, MemoryFolder, KvStore } from '../js/core/mainlib/store.js';

afterEach(() => setSavedMappings({}));

async function jpPatch() {
  const jp = await loadDef('roland-jp8080');
  const o = jp.objects.find((x) => x.key === 'patch');
  const d = o.init();
  d[0x1e] = 0; // OSC1 SUPER SAW
  return patchFromObject(getDevice('roland-jp8080'), jp, o, d, { name: 'Map me' });
}
async function system8() {
  const def = await loadDef('roland-system8');
  const obj = def.objects.find((x) => x.key === 'patch');
  return { def, obj, entry: getDevice('roland-system8'), P: (k) => obj.params.find((p) => p.key === k) };
}

test('fields of a sound: labels, shown values, a copy without some', async () => {
  assert.equal(fieldLabel('osc.0.wave'), 'OSC 1 wave');
  assert.equal(fieldLabel('filter.env.attack'), 'Filter env attack');
  assert.equal(fieldLabel('filter.lfo1'), 'Filter LFO 1');
  assert.equal(fieldLabel('velocity.depths.Cutoff'), 'Velocity → Cutoff');
  const p = await jpPatch();
  const fields = commonFields(p.common);
  const wave = fields.find((f) => f.path === 'osc.0.wave');
  assert.equal(wave.value, 'supersaw');
  assert.equal(shownValue(wave), 'Super saw');
  assert.ok(!fields.some((f) => f.path.startsWith('extra')), 'not the native data');
  assert.equal(shownValue({ path: 'osc.1.coarse', value: 12 }), '+12 semitones');
  assert.equal(shownValue({ path: 'filter.envDepth', value: -0.5 }), '-50%');
  const less = withoutPaths(p.common, ['osc.0.wave', 'filter.cutoff']);
  assert.equal(less.osc[0].wave, undefined);
  assert.equal(less.filter.cutoff, undefined);
  assert.equal(p.common.osc[0].wave, 'supersaw', 'the patch itself is untouched');
});

test('values into any parameter: unit, bipolar, units, on/off, names', () => {
  const p = { key: 'x', offset: 0, min: 0, max: 127, format: (v) => String(v - 64) };
  assert.equal(valueFor(p, { path: 'filter.cutoff', value: 0.5 }), 64);
  assert.equal(valueFor(p, { path: 'filter.envDepth', value: -1 }), 0);
  assert.equal(valueFor(p, { path: 'filter.envDepth', value: 1 }), 127);
  assert.equal(valueFor(p, { path: 'osc.1.coarse', value: 12 }), 76, 'semitones as the knob shows them');
  assert.equal(valueFor(p, { path: 'osc.0.sync', value: true }), 127);
  const list = { key: 'w', offset: 0, options: [[0, 'Saw'], [1, 'Square'], [2, 'Super Saw']] };
  assert.equal(valueFor(list, { path: 'osc.0.wave', value: 'supersaw', kind: 'osc-wave' }, 'roland-system8'), 2);
  assert.equal(valueFor(p, { path: 'osc.0.wave', value: 'supersaw', kind: 'osc-wave' }), null, 'a name into a knob: no value');
});

test('a re-pointed load: the translator without the mapped fields, each written where the map says', async () => {
  const p = await jpPatch();
  const { def, obj, entry, P } = await system8();
  const where = placements(obj, p.common);
  assert.ok(where.get('filter.cutoff').includes('filter_cutoff'), 'the translator puts the cutoff on CUTOFF');
  assert.ok(where.get('osc.0.wave').includes('osc1_wave'));
  assert.ok(targetParams(obj).some((t) => t.key === 'filter_resonance' && /RESONANCE/.test(t.label)));
  const plain = objectFromPatch(entry, def, obj, p);
  const res = objectFromPatch(entry, def, obj, p, { mapping: [{ path: 'filter.cutoff', to: 'filter_resonance' }, { path: 'osc.0.wave', to: null }] });
  const reso = P('filter_resonance');
  assert.equal(readParam(res.data, reso), Math.round(reso.min + p.common.filter.cutoff * (reso.max - reso.min)), 'the cutoff, scaled to RESONANCE');
  assert.equal(readParam(res.data, P('osc1_wave')), readParam(obj.init(), P('osc1_wave')), 'not used: the initial wave');
  assert.equal(readParam(plain.data, P('osc1_wave')), 3, 'without the map: Super Saw');
  assert.ok(res.report.mapped.includes('Filter cutoff → FILTER RESONANCE (your map)'), res.report.mapped.join('; '));
  assert.ok(res.report.dropped.includes('OSC 1 wave: not used (your map)'));
  assert.equal(res.mapping.length, 2);
});

test('a saved default applies by itself; an empty map in the dialog turns it off for that load', async () => {
  const p = await jpPatch();
  const { def, obj, entry, P } = await system8();
  setSavedMappings({ [pairKey('roland-jp8080', 'roland-system8', 'patch')]: [{ path: 'osc.0.wave', to: 'osc2_wave' }] });
  const res = objectFromPatch(entry, def, obj, p);
  assert.equal(res.mapping.length, 1);
  assert.equal(readParam(res.data, P('osc2_wave')), 3, 'the super saw on OSC 2 (Super Saw)');
  assert.ok(res.report.mapped.includes('OSC 1 wave → OSC2 WAVE (your map)'));
  assert.equal(objectFromPatch(entry, def, obj, p, { mapping: [] }).mapping.length, 0);
  assert.equal(savedMapping('roland-jp8080', 'roland-system8', 'performance'), null, 'per object');
});

test('Head Library store: mappings.json in the library folder', async () => {
  const kv = new KvStore(null);
  const folder = new MemoryFolder();
  const lib = await new MainLibrary(kv, { pickFolder: async () => folder }).load();
  await lib.setMapping('roland-jp8080', 'roland-vsynthxt', 'patch', [{ path: 'filter.cutoff', to: 'tvf_cutoff' }, { path: 'mix.ring', to: null }]);
  assert.deepEqual(savedMapping('roland-jp8080', 'roland-vsynthxt', 'patch'), [{ path: 'filter.cutoff', to: 'tvf_cutoff' }, { path: 'mix.ring', to: null }], 'in use at once');
  assert.ok(await lib.chooseFolder());
  const doc = JSON.parse(folder.files.get('mappings.json'));
  assert.equal(doc.format, 'midimaster-mappings');
  assert.ok(doc.pairs['roland-jp8080>roland-vsynthxt/patch']);
  setSavedMappings({});
  const again = await new MainLibrary(kv, { pickFolder: async () => folder, wrap: (hd) => hd }).load();
  assert.equal(again.mappings()['roland-jp8080>roland-vsynthxt/patch']?.length, 2, 'read back');
  await again.setMapping('roland-jp8080', 'roland-vsynthxt', 'patch', null);
  assert.equal(savedMapping('roland-jp8080', 'roland-vsynthxt', 'patch'), null, 'forgotten');
  assert.deepEqual(JSON.parse(folder.files.get('mappings.json')).pairs, {});
});

test('the map dialog: where each setting goes now, re-pointed by name, saved', async () => {
  const { installFakeDom, settle, answer } = await import('./helpers/fakedom.js');
  const restore = installFakeDom();
  try {
    const { mapDialog } = await import('../js/devices/generic/views/mapping.js');
    const p = await jpPatch();
    const { obj } = await system8();
    const done = mapDialog({ obj, patch: p, fromModel: 'JP-8080', toModel: 'SYSTEM-8', mapping: [{ path: 'mix.ring', to: null }] });
    await settle(2);
    const dlg = document.body.findAll((e) => e.tagName === 'WA-DIALOG').pop();
    const row = (label) => dlg.findAll((e) => e.tagName === 'TR').find((tr) => tr.childNodes[0]?.childNodes[0]?.textContent === label);
    assert.equal(row('Filter cutoff').childNodes[2].textContent, 'Panel: Filter: FILTER CUTOFF', 'where the translator puts it (section, card, setting)');
    const input = (label) => row(label).findAll((e) => e.tagName === 'INPUT')[0];
    assert.equal(input('Mix ring').value, 'Not used', 'the map in use');
    assert.equal(input('OSC 1 wave').value, 'As translated');
    input('Filter cutoff').value = 'panel: filter: filter resonance';
    input('OSC 1 wave').value = 'no such setting';
    dlg.findAll((e) => e.tagName === 'INPUT' && e.getAttribute('type') === 'checkbox')[0].checked = true;
    await answer('Apply');
    const res = await done;
    assert.equal(res.mapping.length, 2, 'an unknown name is left as translated');
    assert.ok(res.mapping.some((m) => m.path === 'filter.cutoff' && m.to === 'filter_resonance'), 'typed in any case');
    assert.ok(res.mapping.some((m) => m.path === 'mix.ring' && m.to === null));
    assert.ok(res.save);
  } finally { restore(); }
});

test('map targets: a VCO or DCO setting is also found by its shared name (Oscillator)', () => {
  const obj = { params: [
    { key: 'v1', label: 'VCO-1 WAVE', group: 'VCO-1', offset: 0, options: [[0, 'SAW'], [1, 'SQR']] },
    { key: 'd', label: 'DCO RANGE', group: 'DCO', offset: 1, min: 0, max: 3 },
    { key: 'c', label: 'CUTOFF', group: 'VCF', offset: 2, min: 0, max: 127 },
  ] };
  const t = Object.fromEntries(targetParams(obj).map((x) => [x.key, x]));
  assert.equal(t.v1.alias, 'Oscillator-1: Oscillator-1 WAVE');
  assert.equal(t.d.alias, 'Oscillator: Oscillator RANGE');
  assert.equal(t.c.alias, null);
});
