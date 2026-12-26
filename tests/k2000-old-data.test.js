// What the K2000's first editor (its own module, replaced 2026-12-25 by the definition js/devices/defs/kurzweil-k2000.js) kept still opens:
// Head Library patches, Branch Library dumps, the device's settings and its page names. tests/k2000-old-data.vectors.json was
// written by the old code from our own made-up objects.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { installFakeDom, settle, answer, openDialog } from './helpers/fakedom.js';
import { k2Module, k2Unit, waitFor, tag, button } from './helpers/k2000-unit.js';
import def from '../js/devices/defs/kurzweil-k2000.js';
import { objectForm, idOf, T } from '../js/devices/defs/kurzweil-k2000-model.js';
import { krzFromPatches, patchObjects } from '../js/devices/defs/kurzweil-k2000-mainlib.js';
import { getDevice } from '../js/devices/registry.js';
import { loadMode, objectFromPatch, patchFromObject } from '../js/devices/patches.js';
import { fitFor } from '../js/devices/generic/sendto.js';

const V = JSON.parse(fs.readFileSync(new URL('./k2000-old-data.vectors.json', import.meta.url), 'utf8'));
const b64 = (s) => Uint8Array.from(Buffer.from(s, 'base64')), entry = getDevice('kurzweil-k2000');
const obj = (key) => def.objects.find((o) => o.key === key), old = (name) => structuredClone(V.patches.find((p) => p.name === name));
let restore;
before(() => { restore = installFakeDom(); });
after(() => restore());

test('Head Library patches of the first editor open on their pages, byte for byte', () => {
  for (const [name, key] of [['Old Program', 'program'], ['Old Keymap', 'keymap'], ['Old Velocity', 'velocity-map'], ['Old Pressure', 'pressure-map'], ['Old Tuning', 'intonation-table'], ['Old Bank', 'qa-bank']]) {
    const p = old(name), o = obj(key), first = p.native.objects[0];
    assert.equal(p.kind, key); assert.equal(p.native.bytes, undefined, 'the old form: the objects as in a disk file');
    assert.equal(loadMode(entry, def, o, p), 'native', name);
    const { data } = objectFromPatch(entry, def, o, p);
    assert.equal(o.name(data), name); assert.equal(idOf(data), first.id);
    assert.deepEqual(objectForm(first.type, data), b64(first.data), name);
    const out = o.toSyx(data, { deviceId: 0 }), msgs = out[0]?.length ? out : [out];
    assert.deepEqual(o.fromSyx(msgs).slice(24), data.slice(24), `${name}: into a message and back`);
  }
  // a program written with fewer segments, as disk files have them: complete, or the unit stores an empty program
  const { data } = objectFromPatch(entry, def, obj('program'), old('Old Sparse'));
  assert.equal(obj('program').name(data), 'Old Sparse'); assert.ok(objectForm(T.PROGRAM, data).length > b64(old('Old Sparse').native.objects[0].data).length);
  // what comes with a program is said
  assert.match(objectFromPatch(entry, def, obj('program'), old('Old Program')).report.dropped.join(), /2 keymaps and samples of its own.*Objects page/);
});

test('patches of the first editor and of this one join into one disk file', async () => {
  const made = patchFromObject(entry, def, obj('program'), objectFromPatch(entry, def, obj('program'), old('Old Sparse')).data);
  assert.equal(made.native.objects, undefined); assert.equal(patchObjects(made)[0].id, 201);
  const krz = await krzFromPatches([...V.patches.map((p) => structuredClone(p)), made], async (id) => (id === V.sample.id ? { bytes: b64(V.sample.bytes) } : null), 'Mixed');
  assert.deepEqual(krz.warnings.filter((w) => !/used twice/.test(w)), []);
  const count = (type) => krz.objects.filter((o) => o.type === type).length;
  assert.deepEqual([T.PROGRAM, T.KEYMAP, T.SOUNDBLOCK, T.VELMAP, T.PRESSMAP, T.INTONATION, T.QABANK].map(count), [3, 2, 1, 1, 1, 1, 1]);
  assert.ok(krz.audioBytes > 0, 'with the sample\'s audio');
  assert.equal(krz.objects.filter((o) => o.name === 'Old Song' || o.name === 'Old Setup' || o.name === 'Old Effect').length, 3);
});

test('the Library page: old patches and one made on a page go to Disk Import, and from there into the unit', async () => {
  const u = await k2Unit(), went = [];
  u.host.nav = (page) => went.push(page);
  const sub = await u.lib.createSub('Old sounds');
  const id = sub.id ?? sub, made = patchFromObject(entry, def, obj('velocity-map'), obj('velocity-map').init());
  made.name = 'Made Here';
  await u.lib.addPatches(id, [old('Old Sparse'), old('Old Velocity'), made]);
  const root = document.createElement('div');
  def.pages.find((p) => p.key === 'library').view(root, u.g, {});
  await settle(10);
  button(root, 'Load from Head Library...').click();
  assert.ok(await waitFor(() => !!openDialog())); await answer('Next');
  assert.ok(await waitFor(() => openDialog()?.textContent.includes('Open in Disk Import')));
  assert.ok(openDialog().textContent.includes('Made Here'));
  for (const c of tag(openDialog(), 'INPUT')) c.checked = true;
  await answer('Open in Disk Import');
  assert.ok(await waitFor(() => went.includes('import')));
  assert.deepEqual(u.errors.map((e) => e.message), []);
});

test('Branch Library dumps of the first editor: named, sent back and read as before', () => {
  const msgs = V.dump.map((m) => Array.from(b64(m))), items = def.libraryItems(msgs, { deviceId: 0 });
  assert.equal(items.length, msgs.length - 1, 'the ENDOFBANK an older dump holds is no object');
  assert.ok(items.some((x) => x.label === 'Program 200' && x.name === 'Old Program'));
  assert.ok(items.some((x) => x.label === 'Master'));
  const end = msgs.find((m) => m[4] === 0x0e || !def.recognise(m));
  assert.ok(def.skipOnSend(end, {}), 'not sent back');
  for (const m of msgs.filter((x) => def.recognise(x))) assert.ok(def.awaitOnSend(m, {}), 'the next one after the unit has answered');
  assert.equal(def.rewriteOnSend(msgs[0], { deviceId: 3 })[0][2], 3, 'to the ID the unit has now');
});

test('the device\'s own settings and page names of the first editor', async () => {
  const u = await k2Module({ device: structuredClone(V.device) }), { g } = u;
  assert.equal(g.deviceId, 3); assert.equal(g.channel, 2);
  assert.equal(g.clientSettings().minGap, 180); assert.equal(g.clientSettings().timeout, 4000);
  const pages = new Set(u.inst.pages.map((p) => p.key));
  for (const [was, now] of Object.entries({ intro: 'intro', program: 'program', library: 'library', samples: 'samples', songs: 'songs', import: 'import', master: 'master', keymaps: 'keymap', velmaps: 'velocity-map', pressmaps: 'pressure-map', intonation: 'intonation-table', qabanks: 'qa-bank', librarian: 'librarian', inputs: 'inputs', console: 'console', connect: 'intro', discover: 'program', remote: 'program' })) {
    const key = u.inst.oldPages[was] ?? was;
    assert.equal(key, now, was); assert.ok(pages.has(key), `${was}: ${key} is a page`);
  }
  u.inst.destroy();
});

test('keymaps, maps, tables and banks go through the shared model whole, and nothing else becomes one', async () => {
  const { default: def } = await import('../js/devices/defs/kurzweil-k2000.js');
  for (const key of ['keymap', 'velocity-map', 'pressure-map', 'intonation-table', 'qa-bank']) {
    const obj = def.objects.find((o) => o.key === key), d = obj.init(), p = obj.params.find((x) => x.key === { keymap: 'volume', 'qa-bank': 'e0' }[key]) ?? obj.params[1];
    p.set(d, p.get(d) === 3 ? 2 : 3);
    const c = obj.toCommon(d), back = obj.fromCommon(c, null);
    assert.deepEqual(Buffer.from(obj.toSyx(back.data, {})), Buffer.from(obj.toSyx(d, {})), key);
    const other = obj.fromCommon({ kind: 'patch', name: 'Else' }, null);
    assert.deepEqual(other.data, obj.init()); assert.equal(other.report.dropped.length, 1);
  }
});
