// Roland VG-88 (from its MIDI Implementation 2.00 and owner's manuals): messages, every setting, types that share their bytes, targets,
// patches, system blocks, the shared model; all in the simulator.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/roland-vg88.js';
import * as M from '../js/devices/defs/roland-vg88-model.js';
import { readParam, writeParam, formatParam, paramRange } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';

const T = def._test, object = (key) => def.objects.find((o) => o.key === key), hex = (m) => Array.from(m, (b) => b.toString(16).padStart(2, '0')).join(' ');
const list = (out) => (Array.isArray(out?.[0]) || out?.[0] instanceof Uint8Array ? out : out?.length ? [out] : []), P = new Map(M.PARAMS.map((p) => [p.key, p])), shown = (p, d) => ({ ...p, ...p.dynamic?.(d) });
function open() {
  const S = def.simulate(), ctx = { deviceId: 0, channel: 0, data: {}, names: {}, loaded: new Set() };
  const client = { request: async (b, { collect }) => { for (const r of S.handle(b) ?? []) collect({ raw: Uint8Array.from(r) }); } };
  return { S, ctx, api: { ctx, g: { ctx, client, demo: true, objectData: ctx.data, loadedKeys: ctx.loaded }, send: (m) => list(m).forEach((x) => S.handle(x)) } };
}

test('VG-88: messages and addresses', () => {
  assert.equal(hex(def.requests[1].bytes({ deviceId: 0 })), 'f0 41 00 00 27 11 0c 00 00 00 00 00 05 40 2f f7');
  assert.deepEqual([T.patchAt(99), T.patchAt(100), T.patchAt(227), T.patchAt(228), T.patchAt(259)], [[12, 99, 0, 0], [14, 0, 0, 0], [14, 127, 0, 0], [15, 0, 0, 0], [15, 31, 0, 0]]);
  assert.equal(M.place(99), '25-4'); assert.equal(M.place(100), '26-1'); assert.equal(M.place(228), '58-1'); assert.equal(M.place(259), '65-4');
  assert.deepEqual(T.recall(1, 0, { channel: 0 }), [[0xb0, 0, 1], [0xb0, 32, 0], [0xc0, 0]]); assert.deepEqual(T.recall(1, 159, { channel: 2 }), [[0xb2, 0, 2], [0xb2, 32, 0], [0xc2, 59]]);
  assert.equal(T.BLOCKS.reduce((a, b) => a + b.size, 0), M.SYSTEM_SIZE); assert.equal(M.TARGETS.length, 248);
});

test('VG-88: every byte that the document names has a setting, for every type', () => {
  const free = new Set(Array.from({ length: M.SIZE }, (_, i) => i)); for (const p of M.PARAMS) for (let i = 0; i < (p.size || 1); i++) free.delete(p.offset + i);
  for (let i = 0; i < 8; i++) free.delete(M.NAME + i); assert.ok([...free].every((i) => [11, 43, 51, 53, 54, 55, 65, 66, 67, 74, 75, 79, 83, 86, 87, 99, 109, 110, 111, 117, 118, 119, 137, 138, 139, 141, 142, 143, 177, 178, 179, 186, 187, 194, 195, 203, 207, 285, 299, 340].includes(i)), [...free].join());
  assert.equal(P.size, M.PARAMS.length); assert.equal(new Set(M.SYSTEM.map((p) => p.key)).size, M.SYSTEM.length);
  // of the settings that share a byte one is shown, whatever the types are
  for (let g = 0; g < 32; g++) {
    const d = M.blank(); P.get('guitar_81').set(d, g % 22); P.get('mod_140').set(d, g % 12); d[M.AMP] = g; writeParam(d, P.get('fx_108'), g & 1); writeParam(d, P.get('fx_116'), (g >> 1) & 1); const seen = new Map();
    for (const p of M.PARAMS) { if (p.section === 'control' || p.section === 'patch') continue; const q = shown(p, d); if (q.hidden) continue; for (let i = 0; i < (p.size || 1); i++) { assert.ok(!seen.has(p.offset + i), `${g} ${p.key} ${seen.get(p.offset + i)}`); seen.set(p.offset + i, p.key); } const v = readParam(d, p); if (p.min !== undefined) assert.ok(v >= p.min && v <= p.max, p.key); else assert.ok(p.options.some(([x]) => x === v), p.key); }
  }
});

test('VG-88: every setting keeps both ends; texts', () => {
  for (const o of def.objects) { const d = o.init(); for (const end of [1, 0]) for (const p of o.params) { const q = { ...p, dynamic: undefined }, v = p.options ? p.options.at(end ? -1 : 0)[0] : paramRange(q)[end ? 'max' : 'min']; writeParam(d, q, v); assert.equal(readParam(d, q), v, p.key); assert.doesNotMatch(String(formatParam(q, v)), /undefined|NaN/, p.key); } }
  const F = (k, v) => formatParam({ ...P.get(k), dynamic: undefined }, v), B = (k, t) => P.get(k).parse(t, -1);
  assert.equal(F('guitar0_0', 63), '320 mm'); assert.equal(F('guitar0_1', 126), '+315'); assert.equal(F('guitar5_12', 0), '-24.00'); assert.equal(F('guitar5_12', 4800), '+24.00'); assert.equal(F('delay_180', 1800), '1800 ms'); assert.equal(F('delay_180', 1801), '1/4 x BPM'); assert.equal(F('delay_180', 1813), '4.0 x BPM');
  assert.equal(F('mod2_144', 100), '100'); assert.equal(F('mod2_144', 101), '4.0 x BPM'); assert.equal(F('mod2_144', 113), '1/4 x BPM'); assert.equal(F('mod3_150', 0), 'Off'); assert.equal(F('mod3_150', 1), '0'); assert.equal(F('mod3_150', 114), '1/4 x BPM'); assert.equal(F('mod1_144', 301), '1/4 x BPM'); assert.equal(F('bpm', 251), 'MIDI');
  assert.equal(B('delay_180', '1/2 x BPM'), 1804); assert.equal(B('delay_180', '450'), 450); assert.equal(B('mod3_150', '20'), 21); assert.equal(B('bpm', 'midi'), 251); assert.equal(B('level', '150'), 75);
});

test('VG-88: a value over 255 goes low byte first, in half bytes', () => {
  const d = M.blank(); writeParam(d, P.get('delay_180'), 0x234); const raw = T.split(d); assert.deepEqual(raw.slice(360, 364), [3, 4, 0, 2]); assert.deepEqual(T.join(raw), d); assert.equal(raw.length, 704);
  const out = T.patchMessages(3, d, 0); assert.deepEqual(out.map((m) => m.length - 12), [256, 256, 192]); assert.deepEqual(object('patch').fromSyx(out), d); assert.equal(object('patch').fromSyx(out.slice(0, 2)), null);
  assert.ok(out.slice(-1).every((m) => def.gapAfter(m) === 150)); assert.equal(def.gapAfter(out[0]), 40);
});

test('VG-88: types, amp knobs, user scale, targets, chain', () => {
  const d = M.blank(), g = P.get('guitar_81'), hid = (k) => !!shown(P.get(k), d).hidden;
  g.set(d, 21); assert.equal(hid('guitar21_0'), false); assert.equal(hid('guitar0_0'), true); assert.equal(d[1], 50);
  assert.equal(hid('amp_89'), false); assert.equal(hid('amp_89c'), true); d[M.AMP] = 21; assert.equal(hid('amp_89'), true); assert.equal(hid('amp_89c'), false); // FAT MATCH has a high cut
  P.get('mod_140').set(d, 0); const sc = M.PARAMS.find((p) => p.scale?.[0] === 1 && p.scale[1] === 'E'); assert.equal(sc.offset, 151); assert.ok(shown(sc, d).hidden); d[145] = 29; assert.equal(shown(sc, d).label, 'Voice 1 at E'); d[331] = 2; assert.equal(shown(sc, d).label, 'Voice 1 at F#');
  // the document's table: at key B the address 02 40 is Bb
  d[331] = 11; assert.equal(shown(M.PARAMS.find((p) => p.offset === 160 && p.scale), d).label, 'Voice 1 at Bb');
  const t = P.get('as1_target'), set = (name) => t.set(d, M.TARGETS.findIndex((x) => x.name === name));
  set('FX:DELAY DLY TIME'); assert.equal(readParam(d, { ...P.get('as1_max'), dynamic: undefined }), 1813); assert.equal(formatParam(shown(P.get('as1_max'), d), 1813), '4.0 x BPM');
  set('MASTER BPM(TAP)'); assert.equal(readParam(d, { ...P.get('as1_min'), dynamic: undefined }), 40); P.get('as1_group').set(d, 0); assert.equal(readParam(d, t), 0); assert.equal(shown(P.get('as1_max'), d).options.length, 2);
  for (const [i, x] of M.TARGETS.entries()) { set(x.name); assert.ok(x.param && x.text, x.name); assert.equal(readParam(d, t), i, x.name); assert.ok(shown(t, d).options.some(([v]) => v === i), x.name); }
  P.get('chain1').set(d, 9); assert.deepEqual(M.chainOf(d), [9, 1, 2, 3, 4, 5, 6, 7, 8, 0]);
  P.get('as2_lo').set(d, 90); P.get('as2_hi').set(d, 40); assert.deepEqual([d[301], d[309]], [39, 40]);
});

test('VG-88: patches, presets, names, system', async () => {
  const { S, ctx, api } = open(), o = object('patch'), s = o.slots;
  assert.equal(await s.fetchName(api, 0, 8), 'Demo 9'); assert.equal(await s.fetchName(api, 1, 159), 'Demo 260');
  const d = await s.fetch(api, 1, 5); assert.deepEqual(d, S.patch(105)); o.nameField.set(d, 'My→Tone long'); assert.equal(o.name(d), 'My→Tone'); list(s.store(0, 99, ctx, d)).forEach((m) => S.handle(m)); assert.deepEqual(S.patch(99), d); assert.equal(S.state.errors, 0);
  const y = object('system'), q = await y.fetch(api); assert.deepEqual(q, M.blankSystem());
  for (const p of y.params) writeParam(q, p, p.options ? p.options.at(-1)[0] : p.max); y.nameField[4].set(q, 'Piezo'); y.sendAll.build(q, ctx).forEach((m) => S.handle(m)); assert.deepEqual(S.system(), q); assert.equal(S.state.errors, 0); assert.ok(q.every((v) => v < 128));
  assert.equal(M.nameOf(await y.fetch(api), M.DRIVERS[4] + 5), 'Piezo'); assert.deepEqual(y.fromSyx(y.sendAll.build(q, ctx)), q);
});

test('VG-88: the complete dump', () => {
  const { S, ctx } = open(), msgs = []; for (const st of fullDumpSteps(def)) for (const b of list(st.bytes(ctx))) msgs.push(...S.handle(b).filter((r) => !st.accept || st.accept(r)));
  const all = def.libraryItems(msgs); assert.equal(all.length, 101); assert.equal(all.find((x) => x.key === 'patch7').name, 'Demo 8'); assert.ok(msgs.every(def.recognise)); assert.match(def.describe(msgs.at(-1)), /User 25-4/);
});

test('VG-88: the shared effects', () => {
  const o = object('patch'), d = o.init(), w = (k, v) => writeParam(d, { ...P.get(k), dynamic: undefined }, v);
  w('mod_103', 1); w('mod_140', 1); w('mod1_150', 31); w('delay_104', 1); w('delay_180', 1807); w('bpm', 120); w('delay_106', 1); w('amp_84', 1); w('amp_85', 11); w('fx_100', 1); w('fx_102', 1); w('fx_130', 26);
  const c = JSON.parse(JSON.stringify(o.toCommon(d))); assert.equal(c.kind, 'effect'); assert.equal(c.effects.delay.ms, 500); assert.equal(c.effects.pitch.cents, 700); assert.equal(c.effects.distortion.type, 'METAL 5150'); assert.deepEqual(o.fromCommon(c).data, d);
  delete c.extra; const r = o.fromCommon(c), g = (k) => readParam(r.data, { ...P.get(k), dynamic: undefined }); assert.equal(g('mod_140'), 1); assert.equal(g('mod1_150'), 31); assert.equal(g('delay_180'), 500); assert.equal(g('amp_85'), 11); assert.equal(g('fx_130'), 26); assert.equal(g('fx_100'), 1);
});
