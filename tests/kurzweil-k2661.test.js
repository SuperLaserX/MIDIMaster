// Kurzweil K2661: what it has of its own (tests/kurzweil-k2500*.test.js run the shared parts for all three units): its digital
// outputs, its General MIDI sounds, its identity reply, and the K2600's triples and material.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/kurzweil-k2661.js';
import k2500 from '../js/devices/defs/kurzweil-k2500.js';
import k2600 from '../js/devices/defs/kurzweil-k2600.js';
import * as M from '../js/devices/defs/kurzweil-k2500-model.js';
import { NAMES } from '../js/devices/defs/kurzweil-k2661-names.js';
import { NAMES as K2600_NAMES } from '../js/devices/defs/kurzweil-k2600-names.js';
import { describe as contents, typeText } from '../js/devices/defs/kurzweil-k2500-files.js';
import { view } from '../js/devices/defs/kurzweil-k2500-params.js';

const obj = (d, key) => d.objects.find((o) => o.key === key), api = { data: null, setData(d) { this.data = d; }, send() {}, confirm: async () => true, ctx: {} };

test('the Master page has this unit\'s two digital settings, and they keep to their bits', () => {
  const master = obj(def, 'master'), digital = (d) => obj(d, 'master').params.filter((p) => /digital|dither|cable|aes/i.test(p.label)).map((p) => p.label);
  const own = master.params.filter((p) => /^Digital Output/.test(p.label));
  assert.deepEqual(own.map((p) => p.label), ['Digital Output Format', 'Digital Output Length']);
  assert.ok(digital(k2600).length > 2 && !digital(k2600).includes('Digital Output Format'));
  assert.deepEqual(own[0].options.map((o) => o[1] ?? o), ['ADAT', 'AES Pro', 'AES Cons']);
  assert.deepEqual(own[1].options.map((o) => o[1] ?? o), ['16 Bit', '20 Bit', '24 Bit']);
  const d = def.simulate().state.mem.get(`${M.T.MASTER}:16`)?.data ?? master.init?.();
  assert.ok(d, 'the demo unit has a Master');
  const m = M.readObject(M.T.MASTER, d);
  for (const [p, at, mask] of [[own[0], 0x1e, 0x30], [own[1], 0x10, 0xe0]]) for (const [v] of p.options) {
    const e = Uint8Array.from(m); p.set(e, v); assert.equal(p.get(e), v);
    assert.ok([...e].every((x, i) => (i === M.HEAD + at ? !((x ^ m[i]) & ~mask) : x === m[i])), `${p.label} ${v}: only its own bits`);
  }
});

test('the General MIDI programs and keymaps are named, the K2600\'s are where that unit has them', () => {
  for (const [type, more] of [[M.T.PROGRAM, 139], [M.T.KEYMAP, 96], [M.T.SAMPLE, 88], [M.T.STUDIO, 7], [M.T.SETUP, 0], [M.T.PRESET, 0]]) {
    const own = Object.entries(NAMES[type]), before = K2600_NAMES[type];
    assert.equal(own.filter(([id]) => !(id in before)).length, more, typeText(type));
    assert.deepEqual(Object.keys(before).filter((id) => before[id] !== NAMES[type][id]), [], typeText(type));
  }
  assert.equal(NAMES[M.T.PROGRAM][430], 'Distorted Guitar');
});

test('an FXMod on a bus the unit has no name for keeps its values', () => {
  const P = obj(def, 'program'), d = P.init(), by = (key) => P.params.find((p) => p.key === key);
  by('studio').set(d, 1); const a = by('fxmod6.2');
  d[a.offset - 2] = 16; d[a.offset - 1] = 9; d[a.offset] = 221;
  const now = a.dynamic(d, { names: {} }); assert.equal(a.get(d), 221); assert.ok(now.max >= 221);
});

test('it is told from the K2500 and K2600 by its identity reply', () => {
  const reply = (d) => d.simulate().handle(Uint8Array.of(0xf0, 0x7e, 0x7f, 6, 1, 0xf7)).map((r) => Uint8Array.from(r))[0];
  assert.match(def.describeIdentity(reply(def)), /^K2661 \(OS 1\.30\)$/);
  assert.match(def.describeIdentity(reply(k2600)), /^K2500 or K2600 \(OS 4\.11\)$/);
});

test('it takes programs with triples, as the K2600 does and the K2500 does not', async () => {
  const P = obj(def, 'program'); view.layer = 0; api.data = P.init();
  await P.actions.find((a) => a.label === 'Add triple').run(api);
  assert.deepEqual([1, 2, 3].map((n) => M.tripleAt(api.data, n)), [1, 2, 3]);
  const krz = { objects: [{ type: M.T.PROGRAM, id: 300, name: 'Three', data: M.objectForm(M.T.PROGRAM, api.data) }, { type: 145, id: 528, name: 'GMExcl01 Kit', data: new Uint8Array(128) }], sampleOffset: 0, size: 0 };
  assert.deepEqual([def, k2600, k2500].map((d) => contents(d, krz)[0].status), ['ok', 'ok', 'unsupported']);
  assert.equal(contents(def, krz)[1].status, 'unsupported');
  assert.ok(typeText(145));
});
