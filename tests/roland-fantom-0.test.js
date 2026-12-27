// Roland FANTOM-06/07/08 (js/devices/defs/roland-fantom-0.js over zencore-fantom.js): addresses, tone picking, the pages of
// every engine, scenes, complete dump, files and translators, in the simulator; expected bytes are written out from the
// MIDI Implementation. The simulator is ours, not Roland's receiver. Never run on a unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-fantom-0.js';
import { parseDt1, addrToInt, intToAddr, dt1, rq1 } from '../js/core/midi/roland.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { nameOf } from '../js/devices/defs/zencore-layout.js';
import { wrongHeaders } from './helpers/roland-header.js';

const hex = (n) => intToAddr(n).map((b) => b.toString(16).padStart(2, '0')).join(' ');
const bytes = (m) => Array.from(m).map((b) => b.toString(16).padStart(2, '0')).join(' ');
const obj = (k) => def.objects.find((o) => o.key === k);
const par = (o, key) => o.params.find((p) => p.key === key) ?? assert.fail(`${o.key}: no ${key}`);
const ctx = () => ({ deviceId: 0x10, names: {}, data: {}, loaded: new Set() });
const apiOn = (S, c = ctx(), lose = (m) => m) => ({ ctx: c, toast() {}, g: { demo: true, client: {
  async send(b) { S.handle(Uint8Array.from(b)); },
  async request(b, { collect, complete }) { for (const x of S.handle(Uint8Array.from(b)) ?? []) { const m = lose(Uint8Array.from(x)); if (m) collect({ raw: m }, m); } if (complete && !complete()) throw new Error('No answer'); },
} } });
const view = (p, d) => ({ ...p, ...(p.dynamic ? p.dynamic(d, ctx()) : {}) });
const change = (o, d, key, v, c = ctx()) => { const p = view(par(o, key), d); writeParam(d, p, v); return o.sendParam(p, v, d, c); };
const sent = (m) => { assert.equal(m.length, 1); const p = parseDt1(m[0], T.MODEL); assert.ok(p.ok); return [hex(addrToInt(p.addr)), Array.from(p.data)]; };
const fresh = () => { T.target.zone = 0; T.target.key = 15; T.target.chosen = false; return def.simulate(); };
const ENGINES = { tone: 0, organ: 1, sna: 2, modeltone: 4, exsn: 5, kit: 9 }; // page -> its zone in the simulator

test('messages: requests and changes are the bytes the MIDI Implementation prints', () => {
  const A = T.A;
  assert.deepEqual(['zcore', 'kit', 'inst3', 'sna', 'vtw', 'exsn', 'model'].map((k) => hex(A.address(k, k === 'vtw' ? 0 : 3))),
    ['02 13 00 00', '02 36 00 00', '03 0c 0f 00', '04 03 00 00', '04 40 00 00', '05 03 00 00', '05 23 00 00']);
  assert.equal(hex(A.address('inst15', 87)), '03 3f 33 00');
  // Scene Common: 02 00 00 00, 150 = 01 16h bytes
  const scene = def.requests.find((r) => r.area.base === T.SCENE_AT);
  assert.equal(bytes(scene.bytes(ctx())[0]), 'f0 41 10 00 00 00 5b 11 02 00 00 00 00 00 01 16 67 f7');
  const o = obj('scene');
  assert.deepEqual(sent(change(o, o.init(), 'z3_zone_level', 90))[0].slice(0, 8), '02 00 12');
  assert.deepEqual(sent(change(o, o.init(), 'k16_keyboard_switch', 1))[0].slice(0, 8), '02 00 3f');
  assert.deepEqual([def.identity.family, def.identity.model], [[0x5b, 3], [0, 1]]);
});

test('the receiver takes whole messages of its own model only', () => {
  const S = fresh();
  const rq = rq1(T.MODEL, 0x10, [2, 0, 0, 0], 150); const w = (v) => dt1(T.MODEL, 0x10, [2, 0, 0, 0], [v]);
  assert.equal(S.handle(Uint8Array.from(rq)).length, 1);
  S.handle(Uint8Array.from(w(66)));
  assert.equal(S.state.mem.get(T.SCENE_AT)[0], 66);
  for (const [, m] of wrongHeaders(rq, T.MODEL)) assert.equal((S.handle(Uint8Array.from(m)) ?? []).length, 0, bytes(m));
  for (const [, m] of wrongHeaders(w(67), T.MODEL)) { S.handle(Uint8Array.from(m)); assert.equal(S.state.mem.get(T.SCENE_AT)[0], 66, bytes(m)); }
  assert.equal(def.describeIdentity(Uint8Array.from([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x5b, 3, 0, 1, 2, 3, 0, 0, 0xf7])), 'Roland FANTOM-08, revision 03 00 00');
  assert.equal(def.describeIdentity(Uint8Array.from([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x5b, 3, 0, 0, 2, 3, 0, 0, 0xf7])), null, 'the FANTOM 8 has the same model ID');
});

test('every setting of every page starts inside its range or list, and has a card', () => {
  for (const o of def.objects) {
    const d = o.init(); const seen = new Set(); const cards = new Set((o.layout ?? []).map((l) => l.group));
    for (const p0 of o.params) {
      assert.ok(!seen.has(p0.key), `${o.key}: ${p0.key} twice`); seen.add(p0.key);
      assert.ok(!p0.signed, `${o.key} ${p0.key}: the document has no value below 0 without an offset`);
      const p = view(p0, d); if (p.hidden) continue;
      const v = readParam(d, p); const r = paramRange(p);
      assert.ok(p.options ? p.options.some((x) => x[0] === v) : v >= r.min && v <= r.max, `${o.key} ${p.key} = ${v}`);
      assert.ok(!o.sections || o.sections.some((s) => s.key === p.section), `${o.key} ${p.key}: section ${p.section}`);
      assert.ok(!cards.size || cards.has(p.group), `${o.key} ${p.key}: card ${p.group}`);
      assert.doesNotMatch(`${p.label} ${p.group} ${formatParam(p, v)}`, /undefined|NaN|[Uu]nknown/);
    }
  }
});

test('tones: the banks have the published sizes; a choice sends bank and program together', () => {
  const size = (n) => T.GROUPS.find((g) => g.name === n).count;
  assert.deepEqual(['User tones', 'PR-A', 'PR-B', 'PR-C', 'PR-D', 'PR-E', 'CMN', 'User kits', 'PR-A drums', 'CMN drums', 'User SN-A tones', 'SN-A', 'User organ tones', 'Organ'].map(size), [2048, 239, 459, 128, 1109, 896, 837, 128, 17, 74, 256, 70, 128, 25]);
  for (const g of T.GROUPS) for (let i = 0; i < g.count; i++) { const x = T.toneAt(T.toneBytes(g, i)); assert.ok(x?.group === g && x.i === i, `${g.name} ${i}`); }
  const o = obj('scene'); const d = o.init(); const bank = (n) => T.GROUPS.findIndex((g) => g.name === n);
  assert.deepEqual(sent(change(o, d, 'z1_tone_bank', bank('PR-D'))), ['02 00 10 00', [87, 69, 0]]);
  assert.deepEqual(sent(change(o, d, 'z1_tone', 1108)), ['02 00 10 00', [87, 77, 84]]);
  assert.equal(view(par(o, 'z1_tone_lsb'), d).hidden, true);
  assert.deepEqual(sent(change(o, d, 'z5_tone_bank', bank('Model tones (97)'))), ['02 00 14 00', [97, 0, 0]]);
  assert.equal(view(par(o, 'z5_tone_lsb'), d).hidden, false, 'a bank whose LSB is not published asks for it');
  assert.deepEqual(sent(change(o, d, 'z5_tone_lsb', 65)), ['02 00 14 00', [97, 65, 0]]);
  assert.deepEqual(sent(change(o, d, 'z5_tone', 9)), ['02 00 14 00', [97, 65, 9]]);
  d.set([1, 2, 3], T.ZONE[2].off);
  assert.ok(view(par(o, 'z3_tone_bank'), d).options.some(([, n]) => n === 'Bank 1 / 2'), 'an undocumented bank is shown as it is');
});

test('zone switches: four nibbles, the lowest bit is zone 1', () => {
  const o = obj('scene'); const d = o.init();
  const on = (g) => Array.from({ length: 16 }, (_, z) => readParam(d, par(o, `kbd${g}_${z + 1}`)));
  for (let g = 1; g <= 16; g++) assert.deepEqual(on(g), Array.from({ length: 16 }, (_, z) => (z === g - 1 ? 1 : 0)), `group ${g} holds zone ${g} at first`);
  const [a, data] = sent(change(o, d, 'kbd1_16', 1));
  assert.deepEqual([a, data], ['02 00 41 04', [8, 0, 0, 1]]);
  assert.deepEqual(sent(change(o, d, 'voc_zone5', 1))[1], [0, 0, 1, 0]);
});

test('tone pages: each reads the zone with its engine and says where the others are', async () => {
  for (const [key, zone] of Object.entries(ENGINES)) {
    const S = fresh(); const o = obj(key); const api = apiOn(S);
    const d = await o.fetch(api); // no zone chosen: the first with this engine
    assert.equal(o.target ? T.target.zone : 1, zone, key);
    assert.ok(o.name(d).length, key);
    if (!o.target) continue;
    o.target.set(String(zone === 0 ? 1 : 0));
    await assert.rejects(o.fetch(api), /Zone \d+ plays .* Its settings are on the .* page\./, key);
  }
  const S = fresh(); const api = apiOn(S);
  assert.equal(obj('inst').name(await obj('inst').fetch(api)), 'INIT INST');
  assert.equal(T.target.zone, 9);
  S.handle(Uint8Array.from(T.A.setBytes(0x10, addrToInt([2, 0, 0x11, 0]), [87, 92, 0])));
  await assert.rejects(obj('organ').fetch(api), /Zone 2 plays PR-A 0001/);
  fresh();
});

test('tone lists: Play puts the tone in the zone, Edit reads it; nothing is stored', async () => {
  const S = fresh(); const c = ctx(); const api = apiOn(S, c);
  c.data.scene = await obj('scene').fetch(api); c.loaded.add('scene');
  for (const [key, bank, i, zone] of [['tone', 'PR-E', 895, 3], ['kit', 'CMN drums', 73, 4], ['sna', 'SN-A', 69, 5], ['organ', 'Organ', 24, 1]]) {
    const o = obj(key); const b = T.GROUPS.findIndex((g) => g.name === bank); o.target?.set(String(zone));
    const d = await o.slots.fetch(api, b, i);
    assert.equal(o.name(d), T.GROUPS[b].names[i], key);
    assert.equal(T.toneAt(c.data.scene, T.ZONE[zone].off).i, i);
    assert.equal(o.slots.writable(b), false); assert.equal(o.slots.store, undefined);
    assert.equal(o.sendAll.memory, false);
  }
  fresh();
});

test('one change each way on every page', async () => {
  const cases = [['tone', 0, 'c_level', 99], ['kit', 9, 'k36_level', 55], ['inst', 9, 'w2_coarse_tune', -5], ['inst', 9, 'i_tvf_env_level2', 700], ['sna', 2, 'c_variation', 2], ['organ', 1, 'od_type', 3], ['organ', 1, 'rot_p1', 1], ['exsn', 5, 'c_level', 12], ['modeltone', 4, 'filter_freq', 321], ['modeltone', 4, 'c_category', 5],
    ['scene', 0, 'z9_zone_level', 12], ['scene', 0, 'ifx1_type', 23], ['scene', 0, 'rev_type', 3], ['scene', 0, 'x_arpeggio_style', 77], ['vocoder', 0, 'v_band_32', 9], ['system', 0, 'meq_eq_switch', 1], ['system', 0, 'tfx_type', 9]];
  const S = fresh(); const api = apiOn(S);
  for (const [k, zone, key, v] of cases) {
    T.target.zone = zone; T.target.chosen = true;
    const o = obj(k); const d = await o.fetch(api);
    if (!o.params.some((p) => p.key === key)) assert.fail(`${k}: no ${key}; ${o.params.map((p) => p.key).filter((x) => x.includes(key.split('_').pop())).slice(0, 8)}`);
    for (const m of change(o, d, key, v)) S.handle(Uint8Array.from(m));
    assert.deepEqual(await o.fetch(api), d, `${k} ${key}`);
    assert.equal(readParam(d, view(par(o, key), d)), v);
  }
  fresh();
});

test('organ: overdrive and rotary keep their own lists; drawbars are 0 to 8', () => {
  const o = obj('organ'); const d = o.init();
  const shown = () => o.params.filter((p) => p.group === 'Overdrive').map((p) => view(p, d)).filter((p) => !p.hidden).map((p) => [p.label, formatParam(p, readParam(d, p))]);
  assert.deepEqual(shown().slice(-2), [['Drive', '4'], ['Level', '100']]);
  change(o, d, 'od_type', 2);
  assert.deepEqual(shown().slice(-3), [['Distortion', '35'], ['LPF Freq', '8000Hz'], ['Level', '127']]);
  change(o, d, 'od_type', 3);
  assert.deepEqual(shown().slice(3), [['Pre Amp Sw', 'ON'], ['Pre Amp Type', 'METAL LEAD'], ['Pre Amp Drive', '50'], ['Pre Amp Master', '90'], ['Pre Amp Gain', 'LOW'], ['Pre Amp Bass', '64'], ['Pre Amp Middle', '64'], ['Pre Amp Treble', '64'], ['Pre Amp Presence', '0'], ['Pre Amp Bright', 'OFF'], ['Speaker Sw', 'ON'], ['Speaker Type', 'METAL STACK'], ['Mic Setting', '1'], ['Mic Level', '100'], ['Direct Level', '93'], ['Level', '127']]);
  assert.deepEqual(T.BARS.map((k) => paramRange(par(o, k)).max), Array(9).fill(8));
});

test('scenes: called up through the setup area and read; the memo is 64 characters of the scene', async () => {
  const S = fresh(); const api = apiOn(S); const o = obj('scene');
  assert.deepEqual(sent([o.slots.recall(3, 127, ctx())]), ['01 00 00 00', [85, 3, 127]]);
  assert.equal(o.name(await o.slots.fetch(api, 3, 127)), 'Scene D128');
  assert.equal(o.slots.writable(0), false);
  const d = o.init();
  T.setMemo(d, 'x'.repeat(70));
  assert.equal(T.memoOf(d), 'x'.repeat(64));
  assert.equal(nameOf(d), 'INIT SCENE');
});

test('Read names plays each one in turn and puts back what was there', async () => {
  const S = fresh(); const api = apiOn(S);
  let names = [];
  await obj('scene').slots.scanBank(api, 1, (i, n) => { names[i] = n; }, () => names.length === 3);
  assert.deepEqual(names, ['Scene B001', 'Scene B002', 'Scene B003']);
  assert.equal(obj('scene').name(await obj('scene').fetch(api)), 'Scene A001');
  const zone = () => Array.from(S.state.mem.get(T.SCENE_AT + T.ZONE[2].addr).subarray(0, 3));
  const was = zone(); names = []; T.target.zone = 2; T.target.chosen = true;
  await obj('sna').slots.scanBank(api, T.GROUPS.findIndex((g) => g.name === 'User SN-A tones'), (i, n) => { names[i] = n; }, () => names.length === 2);
  assert.deepEqual([names, zone()], [['User 0001', 'User 0002'], was]);
  fresh();
});

test('complete dump: the tone of each zone from the area of its engine, lost blocks read again', async () => {
  const S = fresh(); const c = ctx(); const R = def.requests;
  assert.equal(R.length, 3 + 16);
  const results = R.map((step) => { const messages = step.bytes(c).flatMap((b) => S.handle(Uint8Array.from(b)) ?? []).filter((m) => step.accept(m)).map((m) => Uint8Array.from(m)); assert.ok(step.expect(messages), step.label); return { step, label: step.label, messages, count: messages.length }; });
  const items = def.libraryItems(results.flatMap((r) => r.messages));
  const n = {}; for (const i of items) n[i.object] = (n[i.object] ?? 0) + 1;
  assert.deepEqual(n, { system: 1, vocoder: 1, scene: 1, tone: 11, organ: 1, sna: 1, modeltone: 1, exsn: 1, kit: 1, inst: 88 });
  const r = results[3]; const [lost] = r.messages.splice(3, 1); r.count -= 1;
  assert.equal(r.step.expect(r.messages), false);
  await def.afterFullDump({ ctx: c, client: apiOn(S, c).g.client, results });
  assert.ok(r.messages.some((m) => bytes(m) === bytes(lost)));
  r.messages.splice(3, 1);
  await assert.rejects(async () => def.afterFullDump({ ctx: c, client: apiOn(S, c, () => null).g.client, results }), /Incomplete/);
});

test('files: what a page exports comes back the same; part of it is refused', () => {
  fresh();
  for (const o of def.objects.filter((x) => x.fromSyx)) {
    const d = o.init(); o.setName?.(d, 'File Test');
    const m = o.toSyx(d, ctx());
    assert.ok(m.every((x) => parseDt1(x, T.MODEL).ok && parseDt1(x, T.MODEL).data.length <= 256));
    assert.deepEqual(o.fromSyx(m), d, o.key);
    assert.equal(o.fromSyx(m.slice(1)), null, o.key);
  }
});

test('names and translators: 16 characters at the name\'s own address; the same sound comes back whole', () => {
  fresh();
  for (const [k, a] of [['scene', '02 00 00 00'], ['tone', '02 10 00 00'], ['kit', '02 30 00 00'], ['sna', '04 00 00 00'], ['organ', '04 40 00 00'], ['exsn', '05 00 00 00'], ['modeltone', '05 20 04 00']]) {
    const o = obj(k); const d = o.init(); o.nameField.set(d, 'Sixteen letters!!');
    const p = parseDt1(o.nameField.send(d, ctx())[0], T.MODEL);
    assert.deepEqual([hex(addrToInt(p.addr)), nameOf(Uint8Array.from(p.data))], [a, 'Sixteen letters!']);
    const c = o.toCommon(d); assert.ok(c.model && c.kind, k);
    const r = o.fromCommon(c, o.init());
    assert.deepEqual(r.data ?? r, d, k);
  }
  const o = obj('organ'); const d = o.init(); writeParam(d, par(o, T.BARS[8]), 5);
  const c = o.toCommon(d); delete c.extra;
  assert.equal(readParam((o.fromCommon(c, o.init())).data, par(o, T.BARS[8])), 5);
  const s = obj('sna'); const e = s.init(); writeParam(e, par(s, 'c_inst_number'), 12);
  const n = s.toCommon(e); delete n.extra;
  const back = s.fromCommon(n, s.init()); assert.equal(readParam(back.data ?? back, par(s, 'c_inst_number')), 12);
});
