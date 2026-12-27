// Roland RD-88 (js/devices/defs/roland-rd88.js): addresses, tone picking, pages, scenes, complete dump and translators, in the
// simulator; expected bytes are written out from Roland's MIDI Implementation 1.12. Never run on a unit: its program is encrypted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T, ZONES, sceneInit, toneAt, toneBytes } from '../js/devices/defs/roland-rd88.js';
import { parseDt1, addrToInt, intToAddr } from '../js/core/midi/roland.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const hex = (l) => Array.from(l).map((b) => b.toString(16).toUpperCase().padStart(2, '0')).join(' ');
const addr = (m) => hex(parseDt1(m, T.MODEL).addr), data = (m) => Array.from(parseDt1(m, T.MODEL).data);
const [scene, system] = ['scene', 'system'].map((k) => def.objects.find((o) => o.key === k));
const ctx = () => ({ deviceId: 0x10, names: {}, data: {}, loaded: new Set() });
const apiOn = (S, c = ctx()) => ({ ctx: c, toast() {}, g: { demo: true, client: {
  async send(b) { S.handle(Uint8Array.from(b)); },
  async request(b, { collect, complete }) { for (const x of S.handle(Uint8Array.from(b))) { const m = Uint8Array.from(x); collect({ raw: m }, m); } if (complete && !complete()) throw new Error('No answer'); },
} } });
const par = (o, key) => o.params.find((p) => p.key === key) ?? assert.fail(`${o.key}: no ${key}`);
const view = (p, d) => ({ ...p, ...(p.dynamic ? p.dynamic(d, ctx()) : {}) });
const change = (o, d, key, v) => { const p = view(par(o, key), d); writeParam(d, p, v); return o.sendParam(p, v, d, ctx()); };

test('the example of the document: scene level 74, with its checksum', () => {
  const d = sceneInit();
  assert.deepEqual(change(scene, d, 'scene_level', 74).map(hex), ['F0 41 10 00 00 00 64 12 01 00 00 10 4A 25 F7']);
  assert.deepEqual([0, 1, 127, 128, 399].map((i) => hex(intToAddr(T.sceneAddr(i)))), ['10 00 00 00', '10 01 00 00', '10 7F 00 00', '11 00 00 00', '13 0F 00 00'], 'the scenes 001, 002 and 400 as printed');
  assert.deepEqual([399].map((i) => [addr(scene.slots.recall(0, i, ctx())), data(scene.slots.recall(0, i, ctx()))]), [['02 00 00 00', [85, 3, 15]]], 'bank select 85 / 3, program 016');
});

test('blocks: the addresses and sizes of the address map', () => {
  const map = (L) => L.requests.map(([a, n]) => `${hex(intToAddr(a)).slice(3)} ${n}`);
  assert.deepEqual(map(T.SCENE), ['00 00 00 52', '00 10 00 59', '00 11 00 59', '00 12 00 59', '00 20 00 9', '00 21 00 9', '00 22 00 9', '00 30 00 144', '00 32 00 144', '00 34 00 144', '00 40 00 68', '00 41 00 68', '00 42 00 68', '00 50 00 144', '00 52 00 84', '00 53 00 83', '00 54 00 29']);
  assert.deepEqual(map(T.SYSTEM), ['00 00 00 37', '00 01 00 24', '00 02 00 84', '00 03 00 83', '00 04 00 15', '00 05 00 21', '00 06 00 83', '00 07 00 15']);
  assert.equal(hex(T.requests[1].bytes(ctx())[7]), 'F0 41 10 00 00 00 64 11 01 00 30 00 00 00 01 10 3E F7');
  // one value of each kind of block goes to its own address
  const d = sceneInit();
  for (const [key, v, want] of [
    ['upper2_part_level', 90, ['01 00 11 03', [90]]], ['lower_part_pan', 0, ['01 00 12 04', [0]]], ['upper1_part_coarse_tune', -48, ['01 00 10 05', [16]]], ['upper1_part_portamento_time', 128, ['01 00 10 0B', [8, 0]]], ['lower_receive_channel', 16, ['01 00 12 30', [15]]],
    ['lower_eq_mid_gain', -24, ['01 00 22 02', [40]]], ['upper2_keyboard_range_lower', 60, ['01 00 41 03', [60]]], ['upper1_external_program_change_pc', 128, ['01 00 40 20', [8, 0]]], ['upper1_external_coarse_tune', 15, ['01 00 40 26', [15]]],
    ['reso_symreso_part', 3, ['01 00 54 1C', [3]]], ['reso_atkinpkg_gain', 15, ['01 00 54 06', [30]]], ['scene_tempo', 250, ['01 00 00 11', [15, 10]]], ['fc_2_function', 100, ['01 00 00 2B', [100]]],
  ]) { const m = change(scene, d, key, v); assert.deepEqual([m.length, addr(m[0]), data(m[0])], [1, ...want], key); }
  const s = system.init();
  assert.deepEqual(change(system, s, 'sys_master_tune', -1000).map((m) => [addr(m), data(m)]), [['00 00 00 00', [0, 0, 1, 8]]]);
  assert.deepEqual(change(system, s, 'ineq_eq_mid3_gain', 24).map((m) => [addr(m), data(m)]), [['00 00 07 04', [88]]]);
});

test('every setting starts inside its range or list, and has a card; nothing keeps a reserved byte of the effects', () => {
  for (const o of def.objects) {
    const d = o.init(), seen = new Set();
    for (const p0 of o.params) {
      assert.ok(!seen.has(p0.key), `${o.key}: ${p0.key} twice`); seen.add(p0.key);
      const p = view(p0, d); if (p.hidden) continue;
      const v = readParam(d, p), r = paramRange(p);
      assert.ok(p.options ? p.options.some((x) => x[0] === v) : v >= r.min && v <= r.max, `${o.key} ${p.key} = ${v}`);
      assert.ok(o.sections.some((s) => s.key === p.section), `${p.key}: section ${p.section}`);
      assert.ok(o.layout.some((l) => l.group === p.group), `${o.key} ${p.key}: card ${p.group}`);
      assert.doesNotMatch(`${p.label} ${p.group} ${formatParam(p, v)}`, /undefined|NaN|[Uu]nknown|\(CC|\(RPN/);
    }
  }
  for (const b of T.SCENE.blocks.filter((x) => x.size === 144)) assert.ok(!scene.params.some((p) => p.offset >= b.off + 4 && p.offset < b.off + 16), 'bytes 4-15 are reserved');
});

test('typed values: words and numbers come back as they were shown', () => {
  const d = sceneInit(), p = (k) => view(par(scene, k), d);
  for (const [k, stored, text] of [['upper1_external_bank_msb', 0, 'OFF'], ['upper1_external_bank_msb', 1, '0'], ['upper1_external_bank_msb', 128, '127'], ['upper1_external_pan', 1, 'L64'], ['upper1_external_pan', 65, '0'], ['upper1_external_pan', 128, '63R'],
    ['upper1_external_coarse_tune', 15, 'OFF'], ['upper1_external_coarse_tune', 16, '-48'], ['upper1_external_fine_tune', 114, '+50'], ['upper1_external_bend_range', 49, '48'], ['keyboard_velocity', 0, 'REAL'], ['keyboard_velocity', 127, '127'], ['upper1_part_portamento_time', 128, 'TONE']]) {
    assert.equal(formatParam(p(k), stored), text, k); assert.equal(p(k).parse(text), stored, `${k} ${text}`);
  }
  const pc = p('upper1_external_program_change_pc'); assert.deepEqual([pc.label, pc.options.length, pc.options[0][1], pc.options[128][1]], ['Program Change Sent', 129, 'OFF', '128']);
});

test('tones: the banks have the printed sizes; a choice sends bank and program together', () => {
  assert.deepEqual(T.GROUPS.map((g) => g.count), [9, 15, 38, 239, 459, 128, 1109, 896, 837, 128, 11]);
  for (const g of T.GROUPS) { if (g.names) assert.equal(g.names.length, g.count, g.name); for (const i of [0, g.count - 1]) assert.deepEqual([toneAt(toneBytes(g, i)).group, toneAt(toneBytes(g, i)).i], [g, i]); }
  assert.equal(toneAt([87, 93, 111]), null, 'PR-A ends at 0239');
  const own = (n) => T.GROUPS.find((g) => g.name === n).names;
  assert.deepEqual([own('SN PR-A').length, own('SN PR-B')[0], own('RD-88')[37], own('EXZ001')], [9, '1975 Tine', 'Breathy Bubbles', null]);
  const d = sceneInit(), bank = T.GROUPS.findIndex((g) => g.name === 'PR-D');
  assert.deepEqual(change(scene, d, 'lower_tone_bank', bank).map((m) => [addr(m), data(m)]), [['01 00 12 00', [87, 69, 0]]]);
  assert.deepEqual(change(scene, d, 'lower_tone', 1108).map((m) => [addr(m), data(m)]), [['01 00 12 00', [87, 77, 84]]]);
  d.set([12, 34, 56], T.TONES[2].off); // a bank that is not in the document stays as it is
  const p = view(par(scene, 'lower_tone_bank'), d); assert.equal(p.options.find(([v]) => v === readParam(d, p))[1], 'Bank 12 / 34');
  const last = T.GROUPS.findIndex((g) => g.name === 'EXZ001'); d.set(toneBytes(T.GROUPS[last], 0), T.TONES[0].off); assert.match(view(par(scene, 'upper1_tone'), d).help, /Sound List/);
});

test('effects: 91 multi-effects, 10 choruses and 8 reverbs, as the document counts them', () => {
  for (const [k, n] of [['mfx1_type', 91], ['ifx_type', 91], ['cho_type', 10], ['rev_type', 8]]) assert.equal(par(scene, k).options.length, n, k);
  for (const [k, n] of [['mfx2_type', 91], ['cho_type', 10], ['rev_type', 8]]) for (let v = 0; v < n; v++) {
    const d = sceneInit(); change(scene, d, k, v);
    for (const p0 of scene.params) if (p0.key.startsWith(k.slice(0, -4))) { const p = view(p0, d); if (!p.hidden) { const x = readParam(d, p), r = paramRange(p); assert.ok(p.options ? p.options.some(([o]) => o === x) : x >= r.min && x <= r.max, `${k} ${v}: ${p.label} = ${x}`); } }
  }
});

test('pages in the simulator: read, change, send, scenes', async () => {
  const S = def.simulate(), api = apiOn(S), d = await scene.fetch(api);
  assert.equal(scene.name(d), 'Demo Scene');
  for (const m of change(scene, d, 'reso_symreso_switch', 1)) S.handle(m);
  assert.deepEqual(await scene.fetch(api), d);
  assert.equal(await scene.slots.fetchName(api, 0, 17), 'User Scene 18');
  scene.setName(d, 'Mine');
  assert.match(scene.slots.storeQuestion(0, 17, { names: { scene: new Map([['0:17', 'User Scene 18']]) } }, d), /^Store "Mine" as Scene 018\? It holds "User Scene 18"\. .*not proven/);
  for (const m of scene.slots.store(0, 17, ctx(), d)) S.handle(m);
  assert.deepEqual(await scene.slots.fetch(api, 0, 17), d);
  S.handle(scene.slots.recall(0, 17, ctx())); assert.equal(scene.name(await scene.fetch(api)), 'Mine');
  assert.deepEqual(scene.fromSyx(scene.toSyx(d, ctx())), d); assert.equal(scene.fromSyx(scene.toSyx(d, ctx()).slice(1)), null, 'an incomplete file');
  const s = await system.fetch(api); for (const m of change(system, s, 'inrev_level', 5)) S.handle(m);
  assert.deepEqual(await system.fetch(api), s); assert.deepEqual(system.fromSyx(system.toSyx(s, ctx())), s);
});

test('complete dump: 402 areas, split into named items; messages are told apart from other Roland units', () => {
  assert.equal(def.requests.length, 402); assert.ok(def.requests.slice(2).every((r) => r.entry === 'Scenes'));
  const S = def.simulate(), got = [0, 1, 401].flatMap((i) => { const r = def.requests[i], m = r.bytes(ctx()).flatMap((b) => S.handle(b)).map((x) => Uint8Array.from(x)); assert.ok(r.expect(m) && !r.expect(m.slice(1)), r.label); return m; });
  assert.deepEqual(def.libraryItems(got).map((x) => [x.label, x.object, x.name]), [['System', 'system', ''], ['Scene being played', 'scene', 'Demo Scene'], ['Scene 400', 'scene', 'User Scene 400']]);
  assert.match(def.describe(got.at(-1)), /^RD-88 DT1 13 0F 54 00 \(29 bytes\): Scene 400$/); assert.match(def.describe(Uint8Array.from(def.requests[0].bytes(ctx())[0])), /^RD-88 RQ1 00 00 00 00 size 37: System$/);
  const other = Uint8Array.from([0xf0, 0x41, 0x10, 0, 0, 0, 0x5b, 0x12, 1, 0, 0, 0x10, 0x4a, 0x25, 0xf7]);
  assert.ok(def.recognise(got[0]) && !def.recognise(other) && def.describe(other) === null);
});

test('Head Library: a scene comes back whole; another instrument fills the three zones', () => {
  const d = sceneInit(); change(scene, d, 'upper2_keyboard_switch', 1); change(scene, d, 'upper2_part_level', 64); change(scene, d, 'upper2_keyboard_range_lower', 60);
  const c = scene.toCommon(d);
  assert.deepEqual([c.kind, c.parts.length, c.parts[1].on, c.parts[1].channel, c.parts[1].low, c.tempo], ['performance', 3, true, 1, 60, 120]);
  assert.deepEqual(scene.fromCommon(c, sceneInit()).data, d);
  const { data: e, report } = scene.fromCommon({ model: 1, kind: 'performance', tempo: 90, parts: [{ rhythm: true }, ...[0, 1, 2, 3].map((i) => ({ on: true, channel: i, level: 0.5, pan: 1, low: 10 * i }))] }, sceneInit());
  assert.deepEqual(ZONES.map((_, i) => T.get(e, `${['upper1', 'upper2', 'lower'][i]}_keyboard_range_lower`)), [0, 10, 20]);
  assert.equal(T.get(e, 'scene_tempo'), 90); assert.match(report.dropped.join(' '), /Drum parts.*1 part/);
});
