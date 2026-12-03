// Head Library clean-up (the user, 2026-12-02): unregister many sub-libraries at once, and find the files no
// sub-library uses (folders of unregistered sub-libraries, patch files no index lists, unused samples) and delete them.

import { test } from 'node:test';
import assert from 'node:assert/strict';

import { MainLibrary, MemoryFolder, KvStore } from '../js/core/mainlib/store.js';
import { makePatch } from '../js/core/mainlib/format.js';

const patch = (name) => makePatch({ name, device: { id: 'roland-jp8080', maker: 'Roland', model: 'JP-8080', types: ['Synthesizer'] } });

test('Head Library: unregister many, then find and delete the detached files (nothing else in the folder)', async () => {
  const folder = new MemoryFolder();
  const lib = await new MainLibrary(new KvStore(null), { pickFolder: async () => folder }).load();
  assert.ok(await lib.chooseFolder());
  assert.equal(lib.state, 'connected');
  const keep = await lib.createSub('Keep');
  await lib.addPatches(keep, [patch('A'), patch('B')]);
  const ids = [];
  for (const n of ['Voice 1', 'Voice 2', 'Voice 3']) { const id = await lib.createSub(n); await lib.addPatches(id, [patch(n)]); ids.push(id); }
  const keepPath = lib.subs().find((s) => s.id === keep).path;
  // files a person put there, and a stray patch file in a kept sub-library
  await folder.writeText('notes.txt', 'mine');
  await folder.writeText('Backups/old.syx', 'F0 F7');
  await folder.writeText(`${keepPath}/patches/stray.json`, '{}');
  await folder.writeText(`${keepPath}/samples/gone.wav`, 'RIFF');

  await lib.unregisterMany(ids);
  assert.deepEqual(lib.subs().map((s) => s.name), ['Keep'], 'one list write for all three');

  const found = await lib.findDetached();
  const kinds = (k) => found.filter((x) => x.kind === k);
  assert.deepEqual(kinds('folder').map((x) => x.name).sort(), ['Voice 1', 'Voice 2', 'Voice 3']);
  assert.deepEqual(kinds('folder').map((x) => x.patches), [1, 1, 1]);
  assert.deepEqual(kinds('patch').map((x) => x.path), ['patches/stray.json']);
  assert.deepEqual(kinds('sample').map((x) => x.path), ['samples/gone.wav']);
  assert.ok(!found.some((x) => /notes|Backups/.test(x.path)), 'files the library did not write are not listed');

  const n = await lib.deleteDetached(found);
  assert.equal(n, found.length);
  assert.deepEqual(await lib.findDetached(), [], 'nothing left');
  assert.equal(await folder.readText('notes.txt'), 'mine', 'other files stay');
  assert.equal(await folder.readText('Backups/old.syx'), 'F0 F7');
  assert.equal((await lib.getSub(keep)).patches.length, 2, 'the kept sub-library is untouched');
  for (const r of (await lib.getSub(keep)).patches) assert.ok(await lib.getPatch(keep, r.id), 'its patches are still there');
});
