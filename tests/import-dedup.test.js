// What an import leaves out (core/mainlib/dedup.js importKey / skipKnown; the user, 2026-12-03: banks that hold
// the same patches as .mid and .syx).

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { importKey, skipKnown, addKnown } from '../js/core/mainlib/dedup.js';
import { patchFromObject } from '../js/devices/patches.js';
import { getDevice } from '../js/devices/registry.js';

async function jp() {
  const jp80 = (await import('../js/devices/defs/roland-jp8080.js')).default;
  const jp00 = (await import('../js/devices/defs/roland-jp8000.js')).default;
  const o80 = jp80.objects.find((o) => o.key === 'patch');
  const o00 = jp00.objects.find((o) => o.key === 'patch');
  const make = (model, name, file, tweak = null, only80 = null) => {
    const [def, obj, entry] = model === 8080 ? [jp80, o80, getDevice('roland-jp8080')] : [jp00, o00, getDevice('roland-jp8000')];
    const d = obj.init();
    for (let i = 0; i < 16; i++) d[i] = name.padEnd(16).charCodeAt(i);
    if (tweak !== null) d[20] = tweak;
    if (only80 !== null) d[only80] = (d[only80] + 1) & 0x7f; // past the bytes both models share (jpMatch)
    return patchFromObject(entry, def, obj, d, { name, source: { file } });
  };
  return { make };
}

test('the same name and sound is the same patch, on either JP model; another sound or name is not', async () => {
  const { make } = await jp();
  const a = await importKey(make(8000, 'Same Lead', 'a.pat'));
  assert.equal(await importKey(make(8000, 'Same Lead', 'b.syx')), a, 'the same bytes from another file');
  assert.equal(await importKey(make(8080, 'Same Lead', 'c.mid')), a, 'a JP-8000 .pat and a JP-8080 .mid of the same patch');
  assert.notEqual(await importKey(make(8000, 'Same Lead', 'd.syx', 5)), a, 'another sound under the same name');
  assert.notEqual(await importKey(make(8000, 'Other Lead', 'e.syx')), a, 'another name');
  assert.equal(await importKey({ kind: 'sample', name: 'x' }), null, 'samples are never left out');
});

test('skipKnown: what the sub-library holds or another file held is left out; copies inside one file stay', async () => {
  const { make } = await jp();
  const there = make(8000, 'Already', 'old.syx');
  const known = new Map();
  await addKnown(known, there);
  const inBank = [make(8000, 'Init', 'bank.syx'), make(8000, 'Init', 'bank.syx'), make(8000, 'Lead', 'bank.syx')];
  const asMid = [make(8080, 'Init', 'bank.mid'), make(8080, 'Lead', 'bank.mid')];
  const again = make(8000, 'Already', 'bank.syx');
  const perf = { ...make(8000, 'Perf', 'bank.mid'), kind: 'performance', links: [{ role: 'Upper', id: asMid[1].id, name: 'Lead' }, { role: 'Lower', id: again.id, name: 'Already' }] };
  const { keep, dupes } = await skipKnown([...inBank, ...asMid, again, perf], known);
  assert.deepEqual(keep.map((p) => p.id), [inBank[0].id, inBank[1].id, inBank[2].id, perf.id], 'both inits of bank.syx stay; the .mid copies and the one already there go');
  assert.deepEqual(dupes.map((d) => d.same.id), [inBank[0].id, inBank[2].id, there.id]);
  assert.deepEqual(perf.links.map((l) => l.id), [inBank[2].id, there.id], 'the performance links to the patches kept');
  // the family match counts across models only: two JP-8080 patches that differ in a JP-8080-only byte stay two
  const only80 = await skipKnown([make(8080, 'Wide', 'one.mid'), make(8080, 'Wide', 'two.mid', null, 0xf5)], new Map());
  assert.equal(only80.keep.length, 2);
  assert.equal(only80.dupes.length, 0);
});
