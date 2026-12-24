// Head Library alias table (core/mainlib/aliases.js), the user's equivalents (aliases.json) and the
// translation report's "same feature, another name" lines.

import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import {
  canonicalOf, nameFor, ownName, namesFor, same, isNear, sameLine, setUserEquivalents, userEquivalents, resolveChoice, effectKind, FEATURES,
} from '../js/core/mainlib/aliases.js';
import { MainLibrary, MemoryFolder, KvStore } from '../js/core/mainlib/store.js';
import { loadDef, getDevice } from '../js/devices/registry.js';
import { patchFromObject, objectFromPatch, loadMode } from '../js/devices/patches.js';

afterEach(() => setUserEquivalents([]));

test('Alias table: every maker\'s name finds its feature, and each device gets its own name back', () => {
  assert.equal(canonicalOf('osc-wave', 'HyperSaw'), 'supersaw');
  assert.equal(canonicalOf('osc-wave', 'SUPER SAW'), 'supersaw');
  assert.equal(canonicalOf('osc-wave', 'super-saw'), 'supersaw', 'spacing and case ignored');
  assert.equal(canonicalOf('osc-wave', 'supersaw'), 'supersaw', 'an id is its own name');
  assert.equal(canonicalOf('osc-wave', 'Pulse'), 'pulse');
  assert.equal(canonicalOf('osc-wave', 'Pulse', 'access-virus-ti2'), 'square', 'the device\'s own names first (the Virus Classic pulse is its square)');
  assert.equal(canonicalOf('filter-type', 'Band Stop'), 'notch');
  assert.equal(canonicalOf('lfo-wave', 'S&G'), 'sample-glide');
  assert.equal(canonicalOf('osc-wave', 'Wobble'), null);

  assert.equal(nameFor('osc-wave', 'supersaw', 'access-virus-ti2'), 'HyperSaw');
  assert.equal(nameFor('osc-wave', 'supersaw', 'roland-jp8080'), 'SUPER SAW');
  assert.equal(nameFor('osc-wave', 'supersaw', 'roland-vsynth-xt'), 'SUPER-SAW');
  assert.equal(nameFor('osc-wave', 'supersaw', 'roland-vsynth'), 'SUPER-SAW', 'the keyboard has the XT\'s names');
  assert.equal(nameFor('osc-wave', 'supersaw', 'roland-vsynth-xt-vc1'), 'Super saw', 'the VC-1 is not named like the V-Synth');
  assert.equal(nameFor('filter-type', 'lpf', 'roland-vsynth-xt-vc1'), 'TVF');
  assert.equal(nameFor('osc-wave', 'pulse', 'roland-system8-jupiter8'), 'PWM', 'a plug-out\'s own name');
  assert.equal(nameFor('osc-wave', 'saw', 'roland-system8-jupiter8'), 'SAW', 'else the SYSTEM-8\'s');
  assert.equal(ownName('osc-wave', 'saw', 'yamaha-dx7'), null);
  assert.equal(nameFor('osc-wave', 'saw', 'yamaha-dx7'), 'Saw', 'no name: the feature label');

  assert.ok(same('osc-wave', 'SUPER SAW', 'HyperSaw'));
  assert.ok(!same('osc-wave', 'supersaw', 'double-saw'));
  assert.ok(isNear('osc-wave', 'supersaw', 'Double saw'));
  assert.equal(sameLine('Osc 1 wave', 'osc-wave', 'supersaw', 'supersaw', 'roland-jp8080', 'access-virus-ti2'), 'Osc 1 wave: SUPER SAW -> HyperSaw (the same feature)');
  assert.equal(sameLine('Osc 1 wave', 'osc-wave', 'supersaw', 'supersaw', 'roland-jp8080', 'roland-vsynth-xt'), null, 'SUPER SAW and SUPER-SAW are the same name');
  assert.equal(effectKind('HALL1'), 'reverb');
  assert.equal(effectKind('Hyper Chorus'), 'chorus');
  assert.equal(effectKind('Rotary Speaker'), 'rotary');

  // every name is listed once per feature, and no two features of a kind share an id
  for (const [kind, list] of Object.entries(FEATURES)) assert.equal(new Set(list.map((x) => x.id)).size, list.length, kind);
});

test('Alias table: the user\'s equivalents are merged with the built-in names and answer open choices', () => {
  setUserEquivalents([
    { kind: 'osc-wave', id: 'supersaw', names: ['Union Saw'] },
    { kind: 'osc-wave', names: ['FEEDBACK OSC', 'SAW'], note: 'Always use this' },
    { kind: 'osc-wave', names: ['only one'] }, // dropped: a group without a feature needs two names
    { kind: 'nonsense', names: ['a', 'b'] }, // dropped: unknown kind
  ]);
  assert.equal(userEquivalents().length, 2);
  assert.equal(canonicalOf('osc-wave', 'Union Saw'), 'supersaw');
  assert.ok(same('osc-wave', 'Union Saw', 'HyperSaw'));
  assert.ok(namesFor('osc-wave', 'supersaw').includes('Union Saw'));
  assert.ok(same('osc-wave', 'feedback', 'saw'), 'a group of names makes their features one');
  assert.ok(same('osc-wave', 'FBACK-OSC', 'JP-8 Saw A'), 'through every maker\'s names');
  assert.ok(!same('osc-wave', 'feedback', 'square'));
  assert.equal(sameLine('Osc 1 wave', 'osc-wave', 'feedback', 'saw', 'roland-jp8080', 'roland-system8'), 'Osc 1 wave: FEEDBACK OSC -> SAW (the same in your equivalents)');

  const choice = { kind: 'osc-wave', id: 'feedback', wanted: 'FEEDBACK OSC', options: [[1, 'SQR'], [0, 'SAW'], [2, 'TRI']], suggested: 1 };
  assert.deepEqual(resolveChoice(choice, 'roland-system8')?.value, 0);
  assert.equal(resolveChoice({ ...choice, id: 'xmod', wanted: 'X-MOD-OSC' }, 'roland-system8'), null, 'no group: no answer');
  // a group of plain names (kind 'other') answers choices that are not features
  setUserEquivalents([{ kind: 'other', names: ['Room 2', 'Small room'] }]);
  assert.equal(resolveChoice({ kind: 'other', wanted: 'Room 2', options: [[0, 'Big room'], [1, 'Small room']] })?.value, 1);
});

test('Translation report: the same feature under another name, and a hidden approximation', async () => {
  const jp = await loadDef('roland-jp8080');
  const o = jp.objects.find((x) => x.key === 'patch');
  const d = o.init();
  d[0x1e] = 0; // OSC1 SUPER SAW
  d[0x27] = 2; // filter LPF
  const p = patchFromObject(getDevice('roland-jp8080'), jp, o, d, { name: 'Test' });
  const into = async (id) => {
    const def = await loadDef(id);
    const e = getDevice(id);
    const obj = def.objects.find((x) => loadMode(e, def, x, p));
    return objectFromPatch(e, def, obj, p).report;
  };
  const virus = await into('access-virus-ti2');
  assert.ok(virus.same.includes('Osc 1 wave: SUPER SAW -> HyperSaw (the same feature)'), virus.same.join('; '));
  assert.ok(virus.same.includes('Filter type: LPF -> Low Pass (the same feature)'));
  assert.ok(!virus.approximated.some((x) => /osc 1 wave/i.test(x)), 'not a loss');
  // the Nova has no super saw: its translator writes Double saw (the alias table's near feature), says
  // so and leaves an open choice
  const nova = await into('novation-supernova2');
  assert.ok(nova.approximated.includes('Osc 1 wave Super saw → Double saw'), nova.approximated.join('; '));
  assert.ok(!nova.mapped.includes('Osc 1 wave'), 'not listed as mapped');
  // the user says they are the same: no longer an approximation
  setUserEquivalents([{ kind: 'osc-wave', names: ['SUPER SAW', 'Double saw'] }]);
  const nova2 = await into('novation-supernova2');
  assert.ok(nova2.same.includes('Osc 1 wave: SUPER SAW -> Double saw (the same in your equivalents)'), nova2.same.join('; '));
  assert.ok(!nova2.approximated.some((x) => /osc 1 wave/i.test(x)));
  // the translator's own line is not repeated (M1: "OSC1 supersaw → Saw Wave")
  const m1 = await into('korg-m1');
  assert.equal(m1.approximated.filter((x) => /osc ?1/i.test(x) && /saw/i.test(x)).length, 1, m1.approximated.join('; '));
});

test('Head Library store: aliases.json in the library folder, in the cache before one is chosen', async () => {
  const kv = new KvStore(null);
  const folder = new MemoryFolder();
  await folder.writeText('aliases.json', JSON.stringify({ format: 'midimaster-aliases', version: 1, groups: [{ kind: 'filter-type', id: 'lpf', names: ['Ladder'] }] }));
  const lib = await new MainLibrary(kv, { pickFolder: async () => folder }).load();
  await lib.addEquivalents([{ kind: 'osc-wave', id: 'supersaw', names: ['Union Saw'] }]);
  assert.equal(canonicalOf('osc-wave', 'Union Saw'), 'supersaw', 'in use at once');
  assert.equal(await lib.pendingCount(), 0, 'no folder yet: the cache is its home');
  assert.ok(await lib.chooseFolder());
  const doc = JSON.parse(folder.files.get('aliases.json'));
  assert.equal(doc.format, 'midimaster-aliases');
  assert.deepEqual(doc.groups.map((g) => g.names[0]).sort(), ['Ladder', 'Union Saw'], 'merged with the folder\'s');
  await lib.addEquivalents([{ kind: 'osc-wave', id: 'supersaw', names: ['Union Saw'] }]);
  assert.equal(lib.aliases().length, 2, 'not repeated');

  // a later session with the folder's permission lapsed: changes wait, and are merged on Reconnect
  setUserEquivalents([]);
  let granted = false;
  const lapsed = Object.assign(Object.create(folder), { permission: async (req) => (req ? (granted = true, 'granted') : granted ? 'granted' : 'prompt') });
  const lib2 = await new MainLibrary(kv, { pickFolder: async () => lapsed, wrap: (hd) => (hd === folder ? lapsed : hd) }).load();
  assert.equal(lib2.state, 'disconnected');
  assert.equal(canonicalOf('filter-type', 'Ladder'), 'lpf', 'read from the cache');
  await folder.writeText('aliases.json', JSON.stringify({ format: 'midimaster-aliases', version: 1, groups: [...doc.groups, { kind: 'lfo-wave', id: 'random', names: ['Smooth random'] }] }));
  await lib2.setAliases([...lib2.aliases(), { kind: 'osc-wave', names: ['FEEDBACK OSC', 'SAW'] }]);
  assert.equal(await lib2.pendingCount(), 1);
  assert.ok(await lib2.reconnect());
  const after = JSON.parse(folder.files.get('aliases.json')).groups;
  assert.equal(after.length, 4, 'the folder\'s new group and the pending one');
  assert.equal(await lib2.pendingCount(), 0);
});

test('patch sections: VCO = DCO = OSC = Oscillator (built in), and labels in the shared section names', async () => {
  const { canonicalOf, same, sectionWords, KINDS, FEATURES } = await import('../js/core/mainlib/aliases.js');
  assert.ok(KINDS.some(([k]) => k === 'section'), 'a kind of its own on the Equivalents page');
  for (const n of ['VCO', 'DCO', 'OSC', 'Osc', 'Oscillator', 'vco']) assert.equal(canonicalOf('section', n), 'oscillator', n);
  assert.ok(same('section', 'VCO', 'DCO') && same('section', 'DCO', 'Oscillator'));
  assert.equal(canonicalOf('section', 'VCF'), null, 'only the oscillator group so far');
  assert.ok(FEATURES.section.find((x) => x.id === 'oscillator'));
  assert.equal(sectionWords('VCO-1 WAVE'), 'Oscillator-1 WAVE');
  assert.equal(sectionWords('DCO RANGE'), 'Oscillator RANGE');
  assert.equal(sectionWords('OSC3 EXT IN'), 'Oscillator 3 EXT IN', 'the number after the word kept');
  assert.equal(sectionWords('FILTER CUTOFF'), null);
  assert.equal(sectionWords('VCOX'), null, 'whole words only');
  assert.equal(canonicalOf('osc-wave', 'SAW'), 'saw', 'the wave names are a kind of their own');
});
