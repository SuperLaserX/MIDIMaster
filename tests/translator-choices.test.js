// Translators name oscillator waves, filter types and LFO waves through the Head Library alias table
// (core/mainlib/aliases.js) and return open choices where a value has no exact target
// (devices/patches.js header; translate-helpers.js placeFeature / placeFeatureReported / romSynthWave).
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { setUserEquivalents } from '../js/core/mainlib/aliases.js';
import { applyChoices } from '../js/devices/patches.js';
import { effectKind, placeFeature, optionFeatures } from '../js/devices/defs/translate-helpers.js';
import { NOVA_LABELS } from '../js/devices/defs/novation-supernova2-translate.js';
import { VIRUS_LABELS as TI_LABELS } from '../js/devices/defs/access-virus-ti2-translate.js';
import { VIRUS_LABELS as ABC_LABELS } from '../js/devices/defs/access-virus-abc-translate.js';

afterEach(() => setUserEquivalents([]));
const load = async (id) => (await import(`../js/devices/defs/${id}.js`)).default;
const labels = (o, pred) => o.params.find(pred).options.map(([, l]) => l);

// a sound from another synth with waves and types few devices have exactly
const FOREIGN = { model: 1, kind: 'patch', osc: [{ wave: 'supersaw' }, { wave: 'feedback' }], filter: { type: 'peak', slope: 24 }, lfo: [{ wave: 'chaos' }, { wave: 'saw-down' }] };

const CASES = [
  ['roland-jp8000', 'patch', ['OSC2 wave', 'Filter type', 'LFO1 wave']],
  ['roland-jp8080', 'patch', ['OSC2 wave', 'Filter type', 'LFO1 wave']],
  ['novation-supernova2', 'program', ['Osc 1 wave', 'Osc 2 wave', 'Filter type', 'LFO 1 wave', 'LFO 2 wave']],
  ['novation-supernova', 'program', ['Osc 1 wave', 'Osc 2 wave', 'Filter type', 'LFO 1 wave', 'LFO 2 wave']],
  ['roland-system8', 'patch', ['OSC2 wave', 'Filter type', 'LFO wave']], // Super Saw exact (SAW2 on its screen)
  ['access-virus-ti2', 'single', ['Osc 2 wave', 'Filter type', 'LFO 1 wave', 'LFO 2 wave']],
  ['access-virus-b', 'single', ['Osc 1 wave', 'Osc 2 wave', 'Filter type', 'LFO 1 wave', 'LFO 2 wave']],
  ['roland-vsynthxt', 'patch', []], // every one of them exact (SUPER-SAW, FBACK-OSC, PEAK24, CHS)
  ['roland-vsynthxt-vc1', 'patch', ['OSC 1 wave', 'OSC 2 wave', 'LFO 1 wave']],
  ['korg-m1', 'program', ['OSC1 wave', 'OSC2 wave']],
  ['roland-jv2080', 'patch', ['LFO 2 wave', 'OSC 1 wave', 'OSC 2 wave']], // PKG and CHS exact
  ['oberheim-matrix1000', 'patch', ['DCO 1 wave', 'DCO 2 wave', 'LFO 1 wave']],
];

test('Translators: open choices for values without an exact target, the suggestion written', async () => {
  for (const [id, key, whats] of CASES) {
    const def = await load(id);
    const obj = def.objects.find((o) => o.key === key);
    const res = obj.fromCommon(structuredClone(FOREIGN), obj.init());
    assert.deepEqual(res.choices.map((c) => c.what), whats, id);
    for (const c of res.choices) {
      assert.ok(c.options.some(([v]) => v === c.suggested), `${id} ${c.what}: the suggestion is an option`);
      assert.ok(c.param || c.apply, `${id} ${c.what}: param or apply`);
      assert.ok(c.kind && c.id && c.wanted, `${id} ${c.what}: kind, id, wanted`);
      assert.ok(res.report.approximated.some((x) => x.startsWith(c.what)), `${id} ${c.what}: said in the report`);
    }
    // applying the suggestions changes nothing; None puts back the initial value
    const d = Uint8Array.from(res.data);
    applyChoices(obj, d, res.choices);
    assert.deepEqual(Array.from(d), Array.from(res.data), `${id}: suggestions already written`);
    applyChoices(obj, d, res.choices.map((c) => ({ ...c, value: null })));
    const back = obj.fromCommon(structuredClone({ ...FOREIGN, osc: [], filter: undefined, lfo: [] }), obj.init());
    assert.ok(d.length === back.data.length, id);
  }
});

test('Translators: exact features are mapped without a choice', async () => {
  const jp = await load('roland-jp8000');
  const o = jp.objects.find((x) => x.key === 'patch');
  const res = o.fromCommon({ osc: [{ wave: 'supersaw' }, { wave: 'saw' }], filter: { type: 'bpf' }, lfo: [{ wave: 'sample-hold' }] }, o.init());
  assert.deepEqual(res.choices, []);
  assert.deepEqual([res.data[0x1e], res.data[0x21], res.data[0x27], res.data[0x10]], [0, 2, 1, 3]);
  // the JP-8080's OSC2 NOISE on the JP-8000: a choice
  const jp80 = await load('roland-jp8080');
  const p80 = jp80.objects.find((x) => x.key === 'patch');
  const d80 = p80.init(); d80[0x21] = 3;
  const r = o.fromCommon(p80.toCommon(d80), o.init());
  assert.deepEqual(r.choices.map((c) => [c.what, c.id, c.suggested]), [['OSC2 wave', 'noise', 0]]);
  // V-Synth XT: a pulse is near its SQUARE, a narrower filter list at 12 dB
  const vs = (await load('roland-vsynthxt')).objects.find((x) => x.key === 'patch');
  const rv = vs.fromCommon({ osc: [{ wave: 'pulse' }], filter: { type: 'notch', slope: 12 }, lfo: [{ wave: 'saw-down' }] }, vs.init());
  assert.deepEqual(rv.choices.map((c) => [c.what, c.options.find(([v]) => v === c.suggested)[1]]), [['OSC 1 wave', 'SQUARE'], ['LFO 1 wave', 'SAW']]);
});

test('Translators: the user\'s Equivalents make a feature exact', async () => {
  const nova = await load('novation-supernova2');
  const o = nova.objects.find((x) => x.key === 'program');
  assert.equal(o.fromCommon({ osc: [{ wave: 'supersaw' }] }, o.init()).choices.length, 1);
  setUserEquivalents([{ kind: 'osc-wave', names: ['SUPER SAW', 'Double saw'] }]);
  const r = o.fromCommon({ osc: [{ wave: 'supersaw' }] }, o.init());
  assert.equal(r.choices.length, 0);
  assert.equal(r.data[22], 4, 'Double saw');
  assert.deepEqual(placeFeature('osc-wave', 'supersaw', optionFeatures('osc-wave', [[0, 'Saw'], [1, 'Double saw']], 'novation-supernova2'), 'saw'), { value: 1, exact: true });
});

test('Translators: the definitions\' own lists are the ones the translators name', async () => {
  const sn2 = (await load('novation-supernova2')).objects.find((o) => o.key === 'program');
  assert.deepEqual(labels(sn2, (p) => p.offset === 22), NOVA_LABELS.OSC_WAVE_LABELS);
  assert.deepEqual(labels(sn2, (p) => p.offset === 161), NOVA_LABELS.LFO_WAVE_LABELS);
  assert.deepEqual(labels(sn2, (p) => p.offset === 207), NOVA_LABELS.FILTER_TYPE_LABELS);
  const ti = (await load('access-virus-ti2')).objects.find((o) => o.key === 'single');
  assert.deepEqual(labels(ti, (p) => p.offset === 51), TI_LABELS.filter);
  assert.deepEqual(labels(ti, (p) => p.offset === 68).slice(0, 6), TI_LABELS.lfo);
  assert.deepEqual(labels(ti, (p) => p.offset === 169).slice(0, 6), TI_LABELS.osc3);
  const b = (await load('access-virus-b')).objects.find((o) => o.key === 'single');
  assert.deepEqual(labels(b, (p) => p.offset === 51).slice(0, 4), ABC_LABELS.filter);
  assert.deepEqual(labels(b, (p) => p.offset === 68).slice(0, 6), ABC_LABELS.lfo);
  assert.deepEqual(labels(b, (p) => p.offset === 169).slice(0, 6), ABC_LABELS.osc3);
});

test('effectKind: the alias table\'s rules (HYPER CHORUS is a chorus)', () => {
  assert.equal(effectKind('HYPER CHORUS'), 'chorus');
  assert.equal(effectKind('E.R. 1'), 'reverb');
  assert.equal(effectKind('STEREO-DELAY'), 'delay');
});
