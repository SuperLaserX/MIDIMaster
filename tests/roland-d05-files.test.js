// The backup files of the D-05 on their pages: patches, reverb types and patterns (js/devices/defs/roland-d05-files.js).
// The same files through the D-05's own OS: tests/roland-air-small-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';
installFakeDom();
const { default: d05 } = await import('../js/devices/defs/roland-d05.js');
const { default: d50 } = await import('../js/devices/defs/roland-d50.js');
const { writeParam, readParam, paramRange } = await import('../js/core/model/memmap.js');
const { nameOf } = await import('../js/devices/defs/roland-vsynthxt-vc1.js');

const page = (key) => d05.objects.find((o) => o.key === key), K = d05._test.KINDS, action = (o, label) => o.actions.find((a) => a.label === label);
const bytes = (x) => (typeof x === 'string' ? Uint8Array.from(x, (c) => c.charCodeAt(0)) : x);
const fileOf = (data, name) => ({ name, arrayBuffer: async () => bytes(data).slice().buffer });

test('Save and Open on each page: the unit\'s name for the file, the same data back, another file refused', async () => {
  const made = { [d05.objects[0].key]: ['3', '7', 'D05_PATCH_37.PRM', 472], [d05.objects[1].key]: ['32', null, 'D05_REVERB_32.PRM', 212], pattern: ['8', '2', 'D05_PTN8_02.PRM', null] }, saved = {};
  for (const [key, [a, b, file, size]] of Object.entries(made)) {
    const o = page(key), data = o.init();
    if (key === 'pattern') o.params.forEach((p, i) => { if (p.key !== 'view') { const { min, max } = paramRange(p); writeParam(data, p, min + (i * 37 + 11) % (max - min + 1)); } });
    await action(o, 'Save .PRM').run({ data, formDialog: async () => ({ n0: a, n1: b }), download: (x, name) => { assert.equal(name, file); saved[key] = bytes(x); } });
    if (size) assert.equal(saved[key].length, size);
    let got; await action(o, 'Open .PRM').run({ pickFiles: async () => [fileOf(saved[key], file)], setData: (d) => { got = d; }, toast() {} });
    assert.deepEqual(key === 'pattern' ? K.pattern.write(got) : got, key === 'pattern' ? K.pattern.write(data) : data);
  }
  await assert.rejects(action(page('pattern'), 'Open .PRM').run({ pickFiles: async () => [fileOf(saved[d05.objects[0].key], 'x.PRM')] }), /not a pattern/);
  const [f] = d05.files; for (const key of Object.keys(made)) { assert.ok(f.identify(saved[key])); assert.deepEqual(f.patches(saved[key], 'x').map((p) => p.object), [key]); }
  assert.equal(f.identify(bytes('something')), null); assert.equal(f.patches(saved[d05.objects[0].key], 'x')[0].name.trim(), nameOf(d05.objects[0].init()).trim());
});

test('the pattern page: a name of 16 characters, 64 steps in four parts, off means the unit keeps its own', () => {
  const o = page('pattern'), d = o.init(), put = (k, v) => writeParam(d, o.params.find((p) => p.key === k), v), text = () => K.pattern.write(d);
  assert.match(text(), /^NAME\t= Init Pattern\nLENGTH\t= 16\nSCALE\t= 2\nTEMPO\t= OFF\nSHUFFLE\t= OFF\nPATCH\t= OFF\nSTEP 1\t= REST=1 TIE=0 GATE=100\n/);
  assert.equal(o.nameField.set(d, 'A name that is too long'), d); assert.equal(o.name(d), 'A name that is t');
  put('ownTempo', 1); put('patch', 513); put('on1', 1); assert.match(text(), /TEMPO\t= 12000\n[^]*PATCH\t= 512\nSTEP 1\t= REST=1/); put('vel1_1', 90); assert.match(text(), /STEP 1\t= REST=0 TIE=0 GATE=100 NOTE=60:90\n/);
  const patch = o.params.find((p) => p.key === 'patch'); assert.deepEqual([patch.options.length, patch.options[1][1], patch.options[512][1], patch.options[513][1]], [897, 'U1-11', 'U8-88', 'P1-11 Fantasia']);
  const tempo = o.params.find((p) => p.key === 'tempo'); assert.equal(tempo.dynamic(d).hidden, false); assert.equal(tempo.dynamic(o.init()).hidden, true); assert.equal(tempo.parse('123.5'), 12350);
  const seen = new Set(); for (let v = 0; v < 4; v++) { put('view', v); const g = o.groupInfo.Steps.pattern({ data: d }); assert.equal(g.length, 16); for (const l of g.lanes) for (const p of l.steps) seen.add(p.key); }
  assert.equal(seen.size, 64 * 19); assert.equal(readParam(d, o.params.find((p) => p.key === 'length')), 16);
});

test('a patch file reaches a D-50 through the translator, and a D-50 patch a D-05 file', () => {
  const o = d05.objects[0], from = d05.simulate().st.mem.slice(0, 448), c = o.toCommon(K[o.key].read(Array.from(K[o.key].write(from), (b) => String.fromCharCode(b)).join('')));
  const there = d50.objects[0].fromCommon(c, d50.objects[0].init()).data; assert.deepEqual(there, d50._test.clean(from));
  assert.deepEqual(K[o.key].write(d05._test.clean(there)).slice(24), d05._test.clean(there));
  assert.equal(d50.files, undefined);
});
