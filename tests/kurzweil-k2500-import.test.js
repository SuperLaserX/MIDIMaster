// Head Library import: which of the Kurzweil K2000, K2500, K2600 and K2661 an object file's or a SysEx dump's material goes to.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { importFiles, importSysex } from '../js/core/mainlib/importers.js';
import { splitUnits } from '../js/devices/defs/kurzweil-k2500-import.js';
import { buildDemoKrz } from '../js/devices/defs/kurzweil-k2000-demo.js';
import { readKrz } from '../js/devices/defs/kurzweil-k2000-krz.js';
import { build } from '../js/devices/defs/kurzweil-k2000-protocol.js';
import { BlobSource } from '../js/core/disk/source.js';
import { krzFile } from './helpers/kurzweil-files.js';
import * as M from '../js/devices/defs/kurzweil-k2500-model.js';
import k2500 from '../js/devices/defs/kurzweil-k2500.js';
import * as D26 from '../js/devices/defs/kurzweil-k2600-data.js';

const A = 'kurzweil-k2000', B = 'kurzweil-k2500', C = 'kurzweil-k2600', D = 'kurzweil-k2661';
const demo = await readKrz(new BlobSource(buildDemoKrz(), 'DEMO.KRZ')), plain = demo.objects.filter((o) => o.type < 137).map((o) => ({ type: o.type, id: o.id, name: o.name, data: o.data })), words = new Int16Array(demo.audioBytes / 2 + 2000);
const start = (def, key) => def.objects.find((o) => o.key === key).init(), whole = (def, key, type, id, name) => ({ type, id, name, data: M.objectForm(type, start(def, key)) });
const v3 = whole(k2500, 'program', 132, 300, 'New Kind'), setup = whole(k2500, 'setup', 137, 300, 'Eight Zones'), preset = whole(k2500, 'preset', 141, 300, 'Reverb'), studio = whole(k2500, 'studio', 140, 300, 'Room');
v3.data[1] = 3;
const triple = { type: 132, id: 301, name: 'Triple', data: M.objectForm(132, M.readObject(132, M.hexBytes(D26.TRIPLE))) };
const kdfx = (() => { const p = plain.find((o) => o.type === 132), d = [...p.data.subarray(0, 16), 0x68, 0, 0, 1, 0, 0, 0, 0, ...p.data.subarray(16)]; return { type: 132, id: 302, name: 'With KDFX', data: Uint8Array.from(d) }; })();
const devices = (r) => [...new Set(r.patches.map((p) => p.device.id))].sort();
const file = async (name, objects, opts = {}) => importFiles([{ name, bytes: krzFile(objects, words) }], opts);
const sysex = async (name, objects, device = null) => importSysex(objects.map((o) => Array.from(build.write(0, o.type, o.id, 0, o.name, o.data))), { file: name, device });

const CASES = [
  // what is in it, the file, the device named by the user -> where it goes
  ['plain material', plain, 'A.KRZ', null, [A]],
  ['plain material, said to be the K2000\'s', plain, 'A.K25', A, [A]],
  ['plain material, a .K25', plain, 'A.K25', null, [B]],
  ['plain material, a .K26', plain, 'A.K26', null, [C]],
  ['plain material, said to be the K2500\'s', plain, 'A.KRZ', B, [B]],
  ['plain material, said to be the K2600\'s', plain, 'A.KRZ', C, [C]],
  ['plain material, said to be the K2661\'s', plain, 'A.K26', D, [D]],
  ['a program of version 3', [...plain, v3], 'A.KRZ', null, [B]],
  ['a program of version 3, said to be the K2000\'s', [...plain, v3], 'A.KRZ', A, [B]],
  ['a program of version 3, said to be the K2600\'s', [v3], 'A.KRZ', C, [C]],
  ['a program of version 3, a .K26', [v3], 'A.K26', null, [C]],
  ['a program with KDFX', [kdfx], 'A.KRZ', null, [B]],
  ['a setup of type 137', [...plain, setup], 'A.KRZ', null, [B]],
  ['studios and FX presets', [studio, preset], 'A.KRZ', null, [B]],
  ['an FX preset among a K2000\'s programs', [...plain, preset], 'A.KRZ', null, [A, B]],
  ['a triple', [triple], 'A.KRZ', null, [C]],
  ['a triple, said to be the K2500\'s', [triple], 'A.K25', B, [C]],
  ['a triple, said to be the K2661\'s', [triple], 'A.K26', D, [D]],
];
for (const [what, objects, name, hint, to] of CASES) {
  test(`Kurzweil import: ${what}: ${to.map((x) => x.slice(9).toUpperCase()).join(' and ')}`, async () => {
    const f = await file(name, objects, { hint, device: hint });
    assert.deepEqual(devices(f), to, `file ${JSON.stringify(f.report)}`); assert.ok(!f.report.some((x) => x.error), JSON.stringify(f.report));
    const s = await sysex(name.replace(/\..*/, '.syx'), objects, hint ?? (/K2[56]$/i.test(name) ? (name.endsWith('5') ? B : C) : null)); // a dump has no extension that tells
    assert.deepEqual(devices(s), to, 'the same as SysEx');
    assert.equal(s.samples.length, 0);
  });
}

test('Kurzweil import: a K2500 dump: objects as editor patches, songs, replies left out, the audio not missed', async () => {
  const box = k2500.simulate(), msgs = [];
  for (const s of k2500.fullDump) msgs.push(...box.handle(s.bytes({ deviceId: 0 })));
  const sample = box.state.mem.get('134:200');
  msgs.push(build.write(0, 134, 200, 0, 'Demo Pluck', sample.data));
  const r = await importSysex(msgs.map((m) => Array.from(m)), { file: 'dump.syx' });
  assert.deepEqual(devices(r), [B]);
  const kinds = r.patches.map((p) => p.kind);
  for (const k of ['program', 'setup', 'studio', 'preset', 'song', 'keymap', 'master', 'qa']) assert.ok(kinds.includes(k), `${k} in ${kinds}`);
  assert.ok(!kinds.includes('data'), String(kinds));
  assert.ok(r.report.some((x) => /left out/.test(x.note ?? ''))); assert.ok(r.report.some((x) => x.device === 'K2500' && /audio/.test(x.note)));
  const map = r.patches.find((p) => p.name === 'Demo Samples'); assert.ok(map.native.objects.some((o) => o.type === 134 && o.id === 200), 'the keymap keeps its sample');
});

test('Kurzweil import: samples are handed over one by one when asked', async () => {
  const got = [], r = await file('A.K25', plain, { onSample: async (s) => { got.push(s); } });
  assert.equal(r.samples.length, 0); assert.equal(r.streamed, got.length); assert.equal(got.length, 2);
});

test('Kurzweil import: one unit a file', () => {
  assert.equal(splitUnits([]).unit, null);
  assert.deepEqual(splitUnits([...plain, preset], { file: 'A.K26' }), { unit: C, own: [...plain, preset], plain: [] });
});

const real = new URL('../re/tmp/erica-linn/k25/fw/', import.meta.url);
for (const [name, to] of [['OBJKB500.K25', B], ['OBJB404A.K26', C]]) {
  test(`Kurzweil import: the maker's ${name}, under a name that does not tell`, { skip: fs.existsSync(new URL(name, real)) ? false : 'the file is not here' }, async () => {
    const r = await importFiles([{ name: 'X.KRZ', bytes: new Uint8Array(fs.readFileSync(new URL(name, real))) }]);
    assert.deepEqual(devices(r), [to]); assert.ok(r.patches.filter((p) => p.kind === 'program').length >= 100);
  });
}
