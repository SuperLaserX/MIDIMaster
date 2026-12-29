// Roland VT-4 (js/devices/defs/roland-vt4*.js): the definition, its messages, the demo unit behind the app's own client, the
// complete dump, backup files and the translator. tests/roland-vt4-emu.test.js checks the same against the unit's own OS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { LoopbackTransport } from '../js/core/midi/loopback.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { TYPES, TABLES } from '../js/devices/defs/roland-vt4-data.js';
import { LINES, readBackup, writeBackup, fileKind } from '../js/devices/defs/roland-vt4-files.js';
import def, { ccValue } from '../js/devices/defs/roland-vt4.js';

const list = (o) => (o == null || !o.length ? [] : typeof o[0] === 'number' ? [o] : o), u8 = (m) => Uint8Array.from(m);
const sum = (b) => (128 - (b.reduce((a, v) => a + v, 0) & 127)) & 127, msg = (cmd, ...body) => [0xf0, 0x41, 0x10, 0, 0, 0, 0x51, cmd, ...body, sum(body), 0xf7];
const O = Object.fromEntries(def.objects.map((o) => [o.key, o])), P = (o, k) => o.params.find((p) => p.key === k), X = def._test, ctx = { channel: 2 };
const make = (o, values, name) => { const d = o.init(); for (const [k, v] of Object.entries(values)) writeParam(d, P(o, k), v); return name && o.nameField ? o.nameField.set(d, name) : d; };
const view = (o, d, k, c = {}) => { const p = P(o, k); return { ...p, ...p.dynamic?.(d, c) }; };
function open() {
  const t = new LoopbackTransport({ sysex: '41', model: 'VT-4' }, def), client = new DeviceClient(t, { minGap: 0, timeout: 1000, bytesPerSecond: 1e6 });
  const x = { channel: 0, loaded: new Set(), data: {}, names: {} };
  return { sim: t.sim, client, ctx: x, send: async (out) => { for (const m of list(out)) await client.send(u8(m)); await client.drain?.(); }, api: { g: { client, objectData: x.data }, ctx: x } };
}

test('VT-4: every value has its own bytes and one place on its page', () => {
  assert.deepEqual(def.objects.map((o) => [o.key, o.size, o.params.length]), [['patch', 39, 16], ['robot', 24, 4], ['harmony', 36, 9], ['vocoder', 29, 5], ['megaphone', 29, 5], ['reverb', 29, 5], ['equalizer', 33, 11], ['system', 16, 12]]);
  for (const o of def.objects) {
    const laid = o.layout.flatMap((c) => c.rows?.flatMap((r) => r.keys) ?? o.params.filter((p) => p.group === c.group).map((p) => p.key)); assert.deepEqual(laid.sort(), o.params.map((p) => p.key).sort(), o.key);
    const used = new Set(), d = o.init();
    for (const p of o.params) { for (let b = 0; b < (p.nibbles ?? 1); b++) { assert.ok(!used.has(p.offset + b), p.key); used.add(p.offset + b); } assert.equal(typeof formatParam(p, readParam(d, p)), 'string'); }
  }
  assert.deepEqual([O.equalizer, O.robot].map((o) => [Array.from(make(o, { [o.params[0].key]: 1 })).slice(0, 12), !!o.nameField]), [[[1, 0, 20, 0, 0, 20, 0, 0, 20, 0, 20, 1], true], [[1, 0, 12, 8, 12, 8, 0, 0, 0, 0, 0, 0], false]], 'the second address of the switch; no name of a robot variation');
  assert.equal(TABLES.FREQ.length, 128); assert.equal(TABLES.Q.length, 128);
});

test('VT-4: messages', () => {
  const d = make(O.patch, { pitch: 0xa5, robotType: 6 });
  assert.deepEqual(P(O.patch, 'pitch').send(0, ctx, d), msg(0x12, 0x10, 0, 0, 9, 10, 5));
  assert.deepEqual(P(O.patch, 'robotType').send(6, ctx, d), [[0xb2, 79, 6], msg(0x12, 0x10, 0, 0, 4, 6)], 'the controller that loads the variation, and the number');
  assert.deepEqual(O.patch.sendAll.build(d, ctx).slice(0, 5), [[0xb2, 79, 6], [0xb2, 82, 0], [0xb2, 81, 0], [0xb2, 80, 0], [0xb2, 83, 0]]);
  assert.deepEqual(O.patch.slots.recall(0, 7, ctx), [[0xc2, 8]], 'program 1 (0) is MANUAL'); assert.deepEqual(O.reverb.slots.recall(0, 7, ctx), [[0xb2, 83, 6], [0xb2, 83, 7]]);
  assert.deepEqual(O.harmony.slots.store(0, 5, ctx, O.harmony.init())[0].slice(8, 12), [0x31, 5, 0, 0]);
  const n = O.patch.nameField.set(d, 'Az ~'); assert.equal(O.patch.name(n), 'Az ~'); assert.deepEqual(O.patch.nameField.send(n)[0].slice(8, 16), [0x10, 0, 0, 0x16, 4, 1, 7, 10]);
  for (const [why, m] of [[/service/, msg(0x12, 0x71, 0, 0, 0, 0)], [/service/, msg(0x11, 0x71, 0, 0, 0, 0, 0, 0, 1)], [/service/, msg(0x12, 0x70, 0, 0, 0, 0)], [/does not have/, msg(0x12, 0x11, 8, 0, 0, 0)], [/does not have/, msg(0x11, 0x63, 1, 0, 0, 0, 0, 0, 1)], [/longer/, msg(0x12, 0, 0, 0, 11, 0, 0, 0, 0, 0, 0)]]) assert.match(def.skipOnSend(u8(m)) ?? '', why);
  assert.equal(def.skipOnSend(u8(msg(0x12, 0x10, 0, 0, 9, 1, 1))), null); assert.equal(def.skipOnSend(u8([0xb0, 79, 1])), null);
  assert.equal(def.describe(u8(msg(0x12, 0x11, 2, 0, 9, 10, 5))), 'VT-4 Scene 3: Pitch 165'); assert.equal(def.recognise(u8(msg(0x12, 0x10, 0, 0, 9, 1, 1))), true); assert.equal(def.recognise([0xf0, 0x41, 0x10, 0, 0, 0, 0x44, 0x12, 5, 0, 0, 0, 1, 0x7a, 0xf7]), false, 'the SE-02');
});

test('VT-4: the four settings follow the type', () => {
  for (const key of ['megaphone', 'vocoder', 'reverb']) {
    const o = O[key]; assert.equal(readParam(o.init(), P(o, 'type')), 0x7f); assert.ok(view(o, o.init(), 'p1').hidden, 'no type, no settings');
    for (const [n, [, four]] of Object.entries(TYPES[key]).filter(([k]) => k !== 'title')) { const d = make(o, { type: n - 1 }); assert.equal(four.length, 4); four.forEach((x, i) => { const p = view(o, d, `p${i + 1}`); if (x.unused) assert.ok(p.hidden); else assert.equal(p.label, x.label); for (const v of [0, 77, 255]) if (p.format) assert.equal(typeof p.format(v), 'string'); }); }
  }
  const r = make(O.reverb, { type: 2, p2: 10, p1: 9, p3: 255 }); assert.equal(view(O.reverb, r, 'p2').options[10][1], '1/4'); assert.deepEqual(view(O.reverb, r, 'p1').options.at(-1), [9, 'Pattern 4 (9)'], 'a value the unit limits stays'); assert.equal(view(O.reverb, r, 'p3').format(255), '800 Hz'); assert.equal(view(O.megaphone, make(O.megaphone, { type: 0 }), 'p1').format(255), '+30.0 dB');
  assert.equal(view(O.patch, O.patch.init(), 'robotType', { names: { robot: new Map([['0:3', 'Ringing']]) } }).options[3][1], '4 Ringing');
});

test('VT-4: the MIDI jack is an input only', () => {
  assert.ok(def.link({ input: 'VT-4', output: 'VT-4' }).can.includes('reply')); assert.ok(!def.link({ input: 'MIDI', output: 'MIDI' }).can.includes('reply')); assert.ok(def.link({ input: 'MIDI', output: 'MIDI' }).can.includes('sysex'));
});

test('VT-4: the panel moves the page', () => {
  const d = O.patch.init(), get = (m, k, from = d) => { const x = O.patch.receive(u8(m), from, ctx); return x && readParam(x, P(O.patch, k)); };
  assert.deepEqual([ccValue(0), ccValue(64), ccValue(65), ccValue(127)], [0, 128, 131, 255]);
  assert.equal(get([0xb2, 54, 127], 'formant'), 255); assert.equal(get([0xb2, 48, 5], 'key'), 5); assert.equal(get([0xe2, 64, 80], 'pitch'), 161); assert.equal(get([0xb1, 54, 127], 'formant'), null, 'another channel'); assert.equal(get([0xb2, 48, 12], 'key'), null);
  assert.equal(get([0xb2, 57, 64], 'reverbLevel', make(O.patch, { reverbLevel: 129 })), null, 'the finer value stays');
});

test('VT-4: the demo unit behind the app\'s client: read, edit, store, play', async () => {
  const x = open(), st = x.sim.state; assert.deepEqual(Array.from(await x.client.identity(0x7f, 500)).slice(5, 10), [0x41, 0x51, 3, 0, 0]);
  for (const o of def.objects) {
    const d = await o.fetch(x.api); for (const p of o.params) { if (o === O.system && p.key === 'channel') continue; writeParam(d, p, p.max); await x.send(p.send(p.max, x.ctx, d)); assert.equal(readParam(st.now[o.key], p), readParam(d, p), p.key); }
    if (!o.slots) continue;
    const n = o.slots.count - 1; await x.send(o.slots.store(0, n, x.ctx, d)); assert.deepEqual(await o.slots.fetch(x.api, 0, n), d); await x.send(o.sendAll.build(o.init(), x.ctx)); assert.deepEqual(await o.fetch(x.api), o.init());
  }
  await x.send(O.patch.slots.recall(0, 3, x.ctx)); assert.deepEqual(await O.patch.fetch(x.api), st.store.patch[3]); assert.deepEqual(await O.robot.fetch(x.api), st.store.robot[3], 'a scene brings its variations');
  const got = []; for (const s of def.fullDump) for (const m of list(s.bytes(x.ctx))) { const a = x.sim.handle(u8(m)); assert.equal(a.length, 1, s.label); assert.ok(s.accept(a[0])); got.push(a[0]); }
  const items = def.libraryItems(got); assert.equal(items.length, 57); assert.equal(items.find((i) => i.key === 'patch3').name, 'Radio'); for (const i of items) assert.ok(O[i.object].fromSyx(i.msgs), i.label);
  x.client.dispose?.();
});

test('VT-4: backup files', () => {
  for (const key of Object.keys(LINES)) {
    const o = O[key], d = make(o, Object.fromEntries(o.params.map((p, i) => [p.key, p.options ? p.options[i % p.options.length][0] : 3 + 7 * i])), 'A(b);c'), text = writeBackup(d, key, o, readParam);
    assert.equal(LINES[key].filter(Boolean).length, o.params.length); assert.equal(fileKind(text, `VT4_${key.toUpperCase()}3.PRM`), key); assert.deepEqual(readBackup(text, key, o, o.init), d);
  }
  assert.equal(fileKind('PRM_TYPE(1);\r\nPRM_4(0);', 'x.prm'), null, 'three effects have the same lines'); assert.equal(readParam(readBackup('PRM_OCTAVE(9);', 'robot', O.robot, O.robot.init), P(O.robot, 'octave')), 2, 'out of range: the first value');
});

test('VT-4: the translator', () => {
  for (const key of ['patch', 'robot', 'harmony', 'vocoder', 'megaphone', 'reverb']) { const o = O[key], d = make(o, { [o.params[1].key]: 1 }, 'Mine'); assert.deepEqual(o.fromCommon(o.toCommon(d), null).data, d); assert.notDeepEqual(O.system, o); }
  const c = { model: 1, kind: 'effect', name: 'Big Reverb', effects: { reverb: { type: 'HALL', preDelayMs: 30, level: 1 } } }, r = O.reverb.fromCommon(c, null);
  assert.deepEqual(['type', 'p1'].map((k) => readParam(r.data, P(O.reverb, k))), [0, 30]); assert.equal(O.reverb.name(r.data), 'Big Reve'); assert.equal(readParam(O.patch.fromCommon(c, null).data, P(O.patch, 'reverbLevel')), 255);
  assert.equal(readParam(O.reverb.fromCommon({ model: 1, effects: { delay: { feedback: 0.5 } } }, null).data, P(O.reverb, 'type')), 3); assert.equal(O.robot.fromCommon(c, null).report.mapped.length, 0);
});

test("VT-4: names of Roland's documents: types, their parameters, the settings", () => {
  const names = (k) => Object.fromEntries(Object.entries(TYPES[k]).filter(([n]) => n !== 'title').map(([, [t, four]]) => [t, four.filter((x) => !x.unused).map((x) => x.label).join(', ')]));
  assert.deepEqual(names('megaphone'), { Megaphone: 'Clip Gain, Direct Level, Volume', Radio: 'Drive, Sampling Rate, Low Cut, High Cut', 'BBD Chorus': 'Mode, Depth, Effect Level, Noise Level', Strobo: 'Wave Shape, Rate, Depth, Level' });
  assert.deepEqual(names('vocoder'), { Vintage: 'Release, Tone, Consonant, Effect Level', Advanced: 'Release, Tone, OSC Color, Effect Level', 'Talk Box': 'Release, Formant Depth, OSC Color, Effect Level', 'Spell Toy': 'Release, Tone, OSC Color, Effect Level' });
  assert.deepEqual(Object.keys(names('reverb')), ['Reverb', 'Echo', 'Delay', 'Dub echo', 'Deep reverb', 'VT reverb']); assert.equal(names('reverb').Delay, 'Mode, Sync Note, Low Cut, High Cut');
  assert.match(P(O.system, 'midiInMode').help, /holds/); assert.equal(P(O.system, 'routing').label, 'PITCH & FORMANT ROUTING'); assert.match(P(O.system, 'mute').help, /BYPASS/); assert.match(P(O.system, 'monitor').help, /PHONES/);
});
