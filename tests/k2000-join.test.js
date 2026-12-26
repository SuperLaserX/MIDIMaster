// The three K2000 faults: sample numbers of dump requests, a file's 8-bit IDs, patches of different files joined.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readKrz, readAudio, shownIds } from '../js/devices/defs/kurzweil-k2000-krz.js';
import { describeObjects, soundblockRanges, keymapSamples, programKeymaps } from '../js/devices/defs/kurzweil-k2000-importer.js';
import { krzFromPatches, k2000Patch, k2000Sample } from '../js/devices/defs/kurzweil-k2000-mainlib.js';
import { Soundblock } from '../js/devices/defs/kurzweil-k2000-soundblock.js';
import { sdsRequestNumber, sdsRequested } from '../js/devices/defs/kurzweil-k2000-sds-ids.js';
import { getDevice } from '../js/devices/registry.js';
import { BlobSource } from '../js/core/disk/source.js';
import { buildDemoKrz } from '../js/devices/defs/kurzweil-k2000-demo.js';

const entry = getDevice('kurzweil-k2000');
const demo = await readKrz(new BlobSource(buildDemoKrz(), 'DEMO.KRZ'));

test('a dump request names the sample as OS 3.87J reads it', () => {
  for (const id of [200, 201, 500, 999]) for (const part of [0, 1, 15]) assert.deepEqual(sdsRequested(sdsRequestNumber(id, part)), { id, part });
  assert.throws(() => sdsRequestNumber(199));
});

test('a file keeps 8-bit IDs: effect 48 is effect 200, velocity map 96 is 200', () => {
  assert.deepEqual(shownIds([{ type: 113, id: 48 }, { type: 104, id: 96 }, { type: 113, id: 5 }, { type: 132, id: 48 }]).map((o) => o.id), [200, 200, 5, 48]);
});

// a "file" of one program, keymap and sample: the demo file's first ones, with audio of its own
async function patchOf(seed, file, from = 0) {
  const items = describeObjects(demo);
  const prog = items.find((i) => i.type === 132 && i.deps.length);
  const km = items.find((i) => i.key === prog.deps[0]);
  const sb = items.find((i) => i.key === km.deps[0]);
  const r = soundblockRanges(new Soundblock(sb.data))[0];
  const pcm = Int16Array.from({ length: r.hi - r.lo + 1 }, (_, i) => ((i * seed) % 2000) - 1000 + from);
  const s = k2000Sample(pcm, { rate: 44100, name: sb.name, soundblock: sb.id, lo: r.lo });
  return { patch: k2000Patch(entry, { name: prog.name, kind: 'program', file, objs: [prog, km, sb], samples: [s.ref] }), files: [s.file], pcm };
}
const audioOf = async (krz, id) => { const b = new Soundblock(krz.objects.find((o) => o.type === 134 && o.id === id).data).headers[0]; return readAudio(krz, b.start, b.end - b.start + 1); };

test('patches of two files with the same IDs keep their own keymaps, samples and audio', async () => {
  const a = await patchOf(3, 'A.KRZ'), b = await patchOf(7, 'B.KRZ');
  const files = new Map([...a.files, ...b.files].map((f) => [f.id, f]));
  const krz = await krzFromPatches([a.patch, b.patch, a.patch], async (id) => files.get(id));
  const progs = krz.objects.filter((o) => o.type === 132);
  assert.equal(progs.length, 2, 'the same patch twice is one program');
  assert.equal(new Set(krz.objects.map((o) => `${o.type}:${o.id}`)).size, krz.objects.length);
  for (const [i, x] of [a, b].entries()) {
    const kid = programKeymaps(progs[i].data).find((k) => krz.objects.some((o) => o.type === 133 && o.id === k));
    const sid = keymapSamples(krz.objects.find((o) => o.type === 133 && o.id === kid).data)[0];
    assert.deepEqual(await audioOf(krz, sid), x.pcm.subarray(0, (await audioOf(krz, sid)).length));
  }
  assert.ok(describeObjects(krz).every((i) => i.status === 'ok'));
});

test('a sample whose audio is not reachable never gets another one\'s', async () => {
  const a = await patchOf(3, 'A.KRZ'), b = await patchOf(7, 'B.KRZ');
  const krz = await krzFromPatches([a.patch, b.patch], async (id) => a.files.find((f) => f.id === id) || null);
  assert.deepEqual(describeObjects(krz).filter((i) => i.type === 134).map((i) => i.status), ['ok', 'unsupported']);
});

test('older patches of a file get the shown IDs, newer ones keep theirs', async () => {
  const old = { source: { file: 'X.KRZ' }, native: { objects: [{ type: 113, id: 48, name: 'Fx', data: 'AAAA' }] } };
  assert.equal((await krzFromPatches([old], async () => null)).objects[0].id, 200);
  const now = { source: { file: 'X.KRZ' }, native: { ids: 'shown', objects: [{ type: 113, id: 100, name: 'Fx', data: 'AAAA' }] } };
  assert.equal((await krzFromPatches([now], async () => null)).objects[0].id, 100);
});

test('effects of two files under one number: the second gets another, and it is said', async () => {
  const fx = (data) => ({ source: { file: 'unit' }, native: { ids: 'shown', objects: [{ type: 113, id: 200, name: 'Fx', data }] } });
  const krz = await krzFromPatches([fx('AAAA'), fx('BBBB'), fx('AAAA')], async () => null);
  assert.deepEqual(krz.objects.map((o) => o.id), [200, 201]);
  assert.match(krz.warnings.join(), /is now 201/);
});
