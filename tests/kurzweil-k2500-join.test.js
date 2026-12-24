// Kurzweil K2500, K2600 and K2661: Head Library patches of different files, joined into one file for sending (fileFromPatches).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import k2500 from '../js/devices/defs/kurzweil-k2500.js';
import k2600 from '../js/devices/defs/kurzweil-k2600.js';
import k2661 from '../js/devices/defs/kurzweil-k2661.js';
import * as F from '../js/devices/defs/kurzweil-k2500-files.js';
import * as M from '../js/devices/defs/kurzweil-k2500-model.js';
import { programKeymaps, keymapSamples } from '../js/devices/kurzweil-k2000/disk/importer.js';
import { readAudio } from '../js/devices/kurzweil-k2000/disk/krz.js';
import { Soundblock } from '../js/devices/kurzweil-k2000/model/soundblock.js';
import { put32be } from '../js/core/bits.js';
import { importFiles } from '../js/core/mainlib/importers.js';
import { krzFile } from './helpers/kurzweil-files.js';

const { T } = M;
for (const [UNIT, def] of [['K2500', k2500], ['K2600', k2600], ['K2661', k2661]]) {
  const obj = (key) => def.objects.find((o) => o.key === key), ext = UNIT === 'K2500' ? 'K25' : 'K26';
  const param = (key, label) => obj(key).params.find((p) => p.label === label);
  /** A file with a program -> keymap -> sample, program -> studio -> preset, a setup -> program and a velocity map, all from ID 200. */
  async function load(seed, name) {
    const words = Int16Array.from({ length: 300 }, (_, i) => ((i * seed) % 500) * 8), d = Uint8Array.from(def.simulate().state.mem.get(`${T.SAMPLE}:200`).data);
    for (const [f, v] of [[8, 50], [12, 50], [16, 50], [20, 249]]) put32be(d, 12 + f, v);
    const preset = obj('preset').init(), studio = obj('studio').init(), prog = obj('program').init(), setup = obj('setup').init(), vel = obj('velocity').init();
    preset[M.HEAD + 6] = seed; vel[M.HEAD + 1] = seed;
    param('studio', 'FX Preset').set(studio, 200);
    M.put16(prog, M.layerAt(0) + 0x9c, 200);
    obj('program').params.find((p) => p.key === 'studio').set(prog, 200);
    obj('setup').params.find((p) => /^z1\./.test(p.key) && p.label === 'Program').set(setup, 200);
    const form = (type, x) => M.objectForm(type, x);
    const bytes = krzFile([
      { type: T.PROGRAM, id: 200, name: `Prog ${seed}`, data: form(T.PROGRAM, prog) }, { type: T.KEYMAP, id: 200, name: `Map ${seed}`, data: form(T.KEYMAP, F.keymapFor(def, [{ id: 200, root: 60 }])) },
      { type: T.SAMPLE, id: 200, name: 'Smp', data: d }, { type: T.STUDIO, id: 200, name: `Studio ${seed}`, data: form(T.STUDIO, studio) }, { type: T.PRESET, id: 200, name: `Preset ${seed}`, data: form(T.PRESET, preset) },
      { type: T.SETUP, id: 200, name: `Setup ${seed}`, data: form(T.SETUP, setup) }, { type: T.VELOCITY, id: 96, name: `Vel ${seed}`, data: form(T.VELOCITY, vel) },
    ], words);
    const r = await importFiles([{ name: `${name}.${ext}`, bytes }], { device: def.unitId });
    return { ...r, words, seed };
  }
  const join = (list, patches = list.flatMap((x) => x.patches)) => { const files = new Map(list.flatMap((x) => x.samples).map((s) => [s.id, s])); return F.fileFromPatches(def, patches, async (id) => files.get(id) ?? null, 'Joined'); };

  test(`${UNIT}: patches of two files with the same IDs keep their own objects, references and audio`, async () => {
    const a = await load(3, 'A'), b = await load(7, 'B'), krz = await join([a, b], [...a.patches, ...b.patches, ...a.patches]);
    assert.equal(new Set(krz.objects.map((o) => `${o.type}:${o.id}`)).size, krz.objects.length);
    const items = F.describe(def, krz), one = (type, name) => { const l = items.filter((i) => i.type === type && i.name === name); assert.equal(l.length, 1, `${name} is there once`); return l[0]; }, at = (type, id) => items.find((i) => i.type === type && i.id === id);
    assert.ok(items.every((i) => i.status === 'ok'), JSON.stringify(items.map((i) => i.issue)));
    for (const { seed, words } of [a, b]) {
      const prog = one(T.PROGRAM, `Prog ${seed}`), form = M.objectForm(T.PROGRAM, prog.d), map = at(T.KEYMAP, programKeymaps(form).find((k) => at(T.KEYMAP, k)));
      assert.equal(map.name, `Map ${seed}`);
      const part = new Soundblock(at(T.SAMPLE, keymapSamples(map.data).find((k) => at(T.SAMPLE, k))).data).headers[0];
      assert.deepEqual([...await readAudio(krz, part.start, part.frames)], [...words.subarray(50, 250)], 'its own audio');
      const studio = at(T.STUDIO, obj('program').params.find((p) => p.key === 'studio').get(prog.d));
      assert.equal(studio.name, `Studio ${seed}`);
      assert.equal(at(T.PRESET, param('studio', 'FX Preset').get(studio.d)).name, `Preset ${seed}`);
      const setup = one(T.SETUP, `Setup ${seed}`);
      assert.equal(obj('setup').params.find((p) => /^z1\./.test(p.key) && p.label === 'Program').get(setup.d), prog.id, 'the setup plays its own program');
    }
    assert.deepEqual(items.filter((i) => i.type === T.VELOCITY).map((i) => [i.name, i.id]), [['Vel 3', 200], ['Vel 7', 201]]);
    assert.match(krz.warnings.join(' '), /Velocity Map 200 "Vel 7" is now 201/i);
  });

  test(`${UNIT}: one file's patches come back as they were`, async () => {
    const a = await load(3, 'A'), krz = await join([a]);
    assert.deepEqual(krz.objects.map((o) => o.id), krz.objects.map(() => 200));
    assert.equal(krz.objects.length, 7); assert.deepEqual(krz.warnings, []);
    assert.deepEqual([...await readAudio(krz, 50, 200)], [...a.words.subarray(50, 250)]);
  });

  test(`${UNIT}: a sample whose audio is missing does not get another one's`, async () => {
    const a = await load(3, 'A'), b = await load(7, 'B'); b.samples = [];
    const items = F.describe(def, await join([a, b])).filter((i) => i.type === T.SAMPLE);
    assert.deepEqual(items.map((i) => i.status), ['ok', 'unsupported']);
  });
}
