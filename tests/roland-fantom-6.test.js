// Roland FANTOM-6/7/8 (js/devices/defs/roland-fantom-6.js over zencore-fantom.js): what it has beyond the FANTOM-0: V-Piano tones,
// analog filter, second input, third pedal, S3 and CV/Gate. Expected bytes are written out from the MIDI Implementation.
// The simulator is ours, not Roland's receiver. Never run on a unit; the values and texts are compared with the unit's own
// program by tools/roland/fantom/fan6.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-fantom-6.js';
import small from '../js/devices/defs/roland-fantom-0.js';
import { identityTakes } from '../js/devices/identify.js';
import { parseDt1, addrToInt, intToAddr, dt1, rq1 } from '../js/core/midi/roland.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { wrongHeaders } from './helpers/roland-header.js';

const hex = (n) => intToAddr(n).map((b) => b.toString(16).padStart(2, '0')).join(' ');
const bytes = (m) => Array.from(m).map((b) => b.toString(16).padStart(2, '0')).join(' ');
const obj = (k) => def.objects.find((o) => o.key === k);
const par = (o, key) => o.params.find((p) => p.key === key) ?? assert.fail(`${o.key}: no ${key}`);
const ctx = () => ({ deviceId: 0x10, names: {}, data: {}, loaded: new Set() });
const apiOn = (S, c = ctx()) => ({ ctx: c, toast() {}, g: { demo: true, client: {
  async send(b) { S.handle(Uint8Array.from(b)); },
  async request(b, { collect, complete }) { for (const x of S.handle(Uint8Array.from(b)) ?? []) { const m = Uint8Array.from(x); collect({ raw: m }, m); } if (complete && !complete()) throw new Error('No answer'); },
} } });
const view = (p, d) => ({ ...p, ...(p.dynamic ? p.dynamic(d, ctx()) : {}) });
const change = (o, d, key, v, c = ctx()) => { const p = view(par(o, key), d); writeParam(d, p, v); return o.sendParam(p, v, d, c); };
const sent = (m) => { assert.equal(m.length, 1); const p = parseDt1(m[0], T.MODEL); assert.ok(p.ok); return [hex(addrToInt(p.addr)), Array.from(p.data)]; };
const fresh = () => { T.target.zone = 0; T.target.key = 15; T.target.chosen = false; return def.simulate(); };

test('identity: the two Fantom families share the model ID and are told apart by the reply', () => {
  const reply = (big, m) => Uint8Array.from([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x5b, 3, 0, big ? 0 : 1, m, 3, 0, 0, 0xf7]);
  const entry = { sysex: '41' };
  for (const m of [0, 1, 2]) {
    assert.equal(def.describeIdentity(reply(true, m)), `Roland FANTOM-${6 + m}, revision 03 00 00`);
    assert.equal(small.describeIdentity(reply(false, m)), `Roland FANTOM-0${6 + m}, revision 03 00 00`);
    assert.deepEqual([identityTakes(entry, def, reply(true, m)), identityTakes(entry, def, reply(false, m)), identityTakes(entry, small, reply(false, m)), identityTakes(entry, small, reply(true, m))], [true, false, true, false]);
  }
  assert.deepEqual([def.ports.input.test('FANTOM-6'), def.ports.input.test('FANTOM-06'), small.ports.input.test('FANTOM-06'), small.ports.input.test('FANTOM-6')], [true, false, true, false]);
});

test('the receiver takes whole messages of its own model only', () => {
  const S = fresh(); const at = addrToInt([4, 0x20, 0, 0x10]);
  const rq = rq1(T.MODEL, 0x10, [4, 0x20, 0, 0], 24); const w = (v) => dt1(T.MODEL, 0x10, [4, 0x20, 0, 0x10], [v]);
  const level = () => S.state.mem.get(at - 16)[16];
  assert.equal(S.handle(Uint8Array.from(rq)).length, 1);
  S.handle(Uint8Array.from(w(66))); assert.equal(level(), 66);
  for (const [, m] of wrongHeaders(rq, T.MODEL)) assert.equal((S.handle(Uint8Array.from(m)) ?? []).length, 0, bytes(m));
  for (const [, m] of wrongHeaders(w(67), T.MODEL)) { S.handle(Uint8Array.from(m)); assert.equal(level(), 66, bytes(m)); }
});

test('pages: no organ and no model tones; every setting starts inside its range and has a card', () => {
  assert.deepEqual(def.objects.map((o) => o.key), ['scene', 'tone', 'kit', 'inst', 'sna', 'vpiano', 'exsn', 'vocoder', 'system']);
  for (const o of def.objects) {
    const d = o.init(); const seen = new Set(); const cards = new Set((o.layout ?? []).map((l) => l.group));
    for (const p0 of o.params) {
      assert.ok(!seen.has(p0.key), `${o.key}: ${p0.key} twice`); seen.add(p0.key);
      const p = view(p0, d); if (p.hidden) continue;
      const v = readParam(d, p); const r = paramRange(p);
      assert.ok(p.options ? p.options.some((x) => x[0] === v) : v >= r.min && v <= r.max, `${o.key} ${p.key} = ${v}`);
      assert.ok(!o.sections || o.sections.some((s) => s.key === p.section), `${o.key} ${p.key}: section ${p.section}`);
      assert.ok(!cards.size || cards.has(p.group), `${o.key} ${p.key}: card ${p.group}`);
      assert.doesNotMatch(`${p.label} ${p.group} ${formatParam(p, v)}`, /undefined|NaN|[Uu]nknown/);
    }
  }
});

test('addresses of the additional settings', () => {
  const s = obj('scene'); const y = obj('system'); const k = obj('kit');
  const cases = [
    [s, 'af_analog_filter_amp_sw', 1, '02 00 43 01', [1]], [s, 'af_analog_filter_cutoff_2', 0x3a5, '02 00 43 08', [0, 3, 10, 5]], [s, 'af_analog_filter_noise_suppressor_sw', 0, '02 00 43 22', [0]],
    [s, 'z16_zone_output_assign', 5, '02 00 1f 25', [5]], [s, 'k2_control_pedal_3', 0, '02 00 31 12', [0]], [s, 'k2_control_s3', 0, '02 00 31 30', [0]], [s, 'ifx1_output_assign', 3, '02 00 00 30', [3]],
    [s, 'x_pedal_3_assign', 114, '02 00 40 0a', [114]], [s, 'x_s3_sw_assign', 127, '02 00 40 68', [127]], [s, 'x_cv_gate_1_control_zone', 16, '02 00 41 64', [16]], [s, 'x_cv_3_assign', 97, '02 00 41 68', [97]],
    [y, 'ctl_pedal_3_polarity', 1, '00 00 02 0a', [1]], [y, 'ctl_cv_1_scale', -63, '00 00 03 35', [1]], [y, 'ctl_cv_2_fine_tune_for_0v', 50, '00 00 03 3d', [114]], [y, 'ctl_cv_3_assign', 97, '00 00 03 40', [97]], [y, 'ieq2_eq_switch', 1, null, [1]],
    [k, 'comp6_output_assign', 5, null, [5]],
  ];
  for (const [o, key, v, a, data] of cases) { const [where, what] = sent(change(o, o.init(), key, v)); if (a) assert.equal(where, a, key); assert.deepEqual(what, data, key); }
  assert.match(sent(change(y, y.init(), 'ieq2_eq_switch', 1))[0], /^00 00 0a /);
  const [a] = sent(change(y, y.init(), 'imfx2_switch', 1)); assert.match(a, /^00 00 14 /);
  const p = par(s, 'z1_zone_output_assign'); assert.deepEqual(p.options.map((x) => x[1]), ['MAIN', 'IFX1', 'IFX2', 'SUB1', 'SUB2', 'AFX']);
  assert.deepEqual(par(k, 'comp1_output_assign').options.map((x) => x[1]), ['DRY', 'MFX', 'MAIN', 'SUB1', 'SUB2', 'AFX']);
  assert.deepEqual(sent(change(s, s.init(), 'sel_zone5', 1)), ['02 00 01 02', [0, 0, 1, 0]]);
});

test('V-Piano: published addresses and stored values, one value for each of 128 keys', () => {
  const o = obj('vpiano'); const d = o.init();
  assert.equal(d.length, 24 + 144 + 13 + 512 + 128 + 128);
  assert.deepEqual(sent(change(o, d, 'd_lid', 6)), ['04 20 03 01', [6]]);
  assert.deepEqual(sent(change(o, d, 'd_hammer_noise', -2)), ['04 20 03 04', [62]]);
  assert.deepEqual(sent(change(o, d, 'tune0', -500)), ['04 20 04 00', [0, 0, 0, 12]]);
  assert.deepEqual(sent(change(o, d, 'tune127', 500)), ['04 20 07 7c', [0, 3, 15, 4]]);
  assert.deepEqual(sent(change(o, d, 'level60', -50)), ['04 20 08 3c', [14]]);
  assert.deepEqual(sent(change(o, d, 'char127', 5)), ['04 20 09 7f', [69]]);
  assert.equal(formatParam(par(o, 'tune0'), -123), '-12.3');
  assert.equal(readParam(o.init(), par(o, 'tune60')), 0);
  for (const g of ['Tuning of the keys', 'Level of the keys', 'Character of the keys']) {
    const m = o.groupInfo[g].pattern({ params: o.params.filter((p) => p.group === g) });
    assert.equal(m.lanes.length, 6); assert.equal(m.lanes[5].blank(7), false); assert.equal(m.lanes[5].blank(8), true);
    assert.ok(m.lanes.every((l) => l.steps.length === m.length && l.steps.every(Boolean)));
  }
  const tune = o.groupInfo['Tuning of the keys'].pattern({ params: o.params }).lanes[0];
  assert.deepEqual([tune.show(-123), tune.parse('+3.4'), tune.parse('99'), tune.parse('x')], ['-12.3', 34, 500, null]);
});

test('V-Piano: read from the unit in more messages than blocks, presets by name, only while zone 1 plays one', async () => {
  const S = fresh(); const c = ctx(); const api = apiOn(S, c); const o = obj('vpiano');
  assert.equal(o.name(await o.fetch(api)), 'Stage Grand');
  const g = T.GROUPS.findIndex((x) => x.name === 'V-Piano');
  assert.deepEqual([T.GROUPS[g].count, T.GROUPS.find((x) => x.name === 'User V-Piano tones').count], [16, 128]);
  assert.equal(o.name(await o.slots.fetch(api, g, 15)), 'Aco Grand10');
  assert.deepEqual(Array.from(S.state.mem.get(T.SCENE_AT + T.ZONE[0].addr).subarray(0, 3)), [90, 64, 15]);
  assert.equal(o.slots.writable(g), false); assert.equal(o.sendAll.memory, false);
  const d = await o.fetch(api); for (const [k, v] of [['tune127', -7], ['level0', -3], ['char64', 4], ['mfx_type', 9]]) { for (const m of change(o, d, k, v)) S.handle(Uint8Array.from(m)); assert.deepEqual(await o.fetch(api), d, k); }
  S.handle(Uint8Array.from(T.A.setBytes(0x10, T.SCENE_AT + T.ZONE[0].addr, [87, 92, 0])));
  await assert.rejects(o.fetch(api), /Zone 1 plays PR-A 0001.* Its settings are on the Tone page/);
  fresh();
});

test('complete dump: the V-Piano tone of zone 1 comes whole and becomes one library item', () => {
  const S = fresh(); const c = ctx();
  const got = def.requests.map((step) => { const m = step.bytes(c).flatMap((b) => S.handle(Uint8Array.from(b)) ?? []).filter((x) => step.accept(x)).map((x) => Uint8Array.from(x)); assert.ok(step.expect(m), step.label); return m; });
  const n = {}; for (const i of def.libraryItems(got.flat())) n[i.object] = (n[i.object] ?? 0) + 1;
  assert.deepEqual(n, { system: 1, vocoder: 1, scene: 1, vpiano: 1, tone: 12, sna: 1, exsn: 1, kit: 1, inst: 88 });
  const piano = got[3]; assert.equal(def.requests[3].expect(piano.slice(0, -1)), false, 'a lost part is seen');
  assert.ok(piano.every((m) => parseDt1(m, T.MODEL).data.length <= 256));
});

test('files, names and translators: whole both ways', () => {
  fresh();
  for (const o of def.objects.filter((x) => x.fromSyx)) {
    const d = o.init(); o.setName?.(d, 'File Test'); const m = o.toSyx(d, ctx());
    assert.deepEqual(o.fromSyx(m), d, o.key); assert.equal(o.fromSyx(m.slice(1)), null, o.key);
  }
  const o = obj('vpiano'); const d = o.init(); o.nameField.set(d, 'Sixteen letters!!');
  assert.equal(sent(o.nameField.send(d, ctx()))[0], '04 20 00 00');
  change(o, d, 'c_original_preset_number', 21); change(o, d, 'c_level', 64);
  const c = o.toCommon(d); assert.equal(c.osc[0].wave, 'rom:Piano Eastcoast Studio');
  assert.deepEqual(o.fromCommon(c, o.init()).data, d);
  delete c.extra; const back = o.fromCommon(c, o.init());
  assert.deepEqual([readParam(back.data, par(o, 'c_original_preset_number')), readParam(back.data, par(o, 'c_level'))], [21, 64]);
});
