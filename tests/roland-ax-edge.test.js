// Roland AX-Edge (js/devices/defs/roland-ax-edge.js over zencore-areas.js): addresses, tone picking, pages, stores, complete
// dump, files and translators, in the simulator; expected bytes are written out from the MIDI Implementation. Never run on a unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-ax-edge.js';
import { parseDt1, addrToInt, intToAddr, dt1, rq1 } from '../js/core/midi/roland.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { nameOf } from '../js/devices/defs/zencore-layout.js';

const hex = (n) => intToAddr(n).map((b) => b.toString(16).padStart(2, '0')).join(' ');
const bytes = (m) => Array.from(m).map((b) => b.toString(16).padStart(2, '0')).join(' ');
const obj = (k) => def.objects.find((o) => o.key === k);
const par = (o, key) => o.params.find((p) => p.key === key) ?? assert.fail(`${o.key}: no ${key}`);
const ctx = () => ({ deviceId: 0x10, names: {}, data: {}, loaded: new Set() });
const apiOn = (S, c = ctx(), lose = (m) => m) => ({ ctx: c, toast() {}, g: { demo: true, client: {
  async send(b) { S.handle(Uint8Array.from(b)); },
  async request(b, { collect, complete }) { for (const x of S.handle(Uint8Array.from(b))) { const m = lose(Uint8Array.from(x)); if (m) collect({ raw: m }, m); } if (complete && !complete()) throw new Error('No answer'); },
} } });
const view = (p, d) => ({ ...p, ...(p.dynamic ? p.dynamic(d, ctx()) : {}) });
const change = (o, d, key, v, c = ctx()) => { const p = view(par(o, key), d); writeParam(d, p, v); return o.sendParam(p, v, d, c); };
const sent = (m) => { assert.equal(m.length, 1); const p = parseDt1(m[0], T.MODEL); assert.ok(p.ok); return [hex(addrToInt(p.addr)), Array.from(p.data)]; };
const fresh = () => { T.target.part = 0; return def.simulate(); };
const PRESET = 1;

test('messages: requests and changes are the bytes the MIDI Implementation prints', () => {
  const A = T.A;
  assert.deepEqual(['program', 'programs', 'tones'].map((k) => hex(A.address(k))), ['01 00 00 00', '10 00 00 00', '20 00 00 00']);
  assert.deepEqual([hex(A.address('programs', 319)), hex(A.address('tones', 255)), hex(A.address('parttone', 4))], ['12 3f 00 00', '23 7e 00 00', '01 09 00 00']);
  assert.equal(bytes(def.requests[1].bytes(ctx())[0]), 'f0 41 10 00 00 00 52 11 01 00 00 00 00 00 00 37 48 f7');
  const o = obj('program');
  assert.deepEqual(sent(change(o, o.init(), 'part2_part_level', 90))[0].slice(0, 8), '01 00 11');
  const s = obj('system');
  assert.deepEqual(sent(change(s, s.init(), 'sys_basic_channel', 3)), ['00 00 00 07', [2]], 'channel 3 is stored as 2');
  assert.deepEqual(sent(change(s, s.init(), 'sys_program_control_channel', 16)), ['00 00 00 06', [16]], 'OFF is 16');
  assert.deepEqual([def.identity.family, def.identity.model], [[0x52, 3], [0, 0]]);
});

test('the receiver takes whole messages of its own model only', () => {
  const S = fresh();
  const rq = Array.from(rq1(T.MODEL, 0x10, [1, 0, 0, 0], 16)); const w = Array.from(dt1(T.MODEL, 0x10, [1, 0, 0, 0], [66]));
  assert.equal(S.handle(Uint8Array.from(rq)).length, 1);
  S.handle(Uint8Array.from(w));
  assert.equal(S.state.mem.get(T.TEMP)[0], 66);
  for (const i of [1, 3, 4, 5, 6]) {
    const a = [...rq]; a[i] ^= 1; const b = Array.from(dt1(T.MODEL, 0x10, [1, 0, 0, 0], [67])); b[i] ^= 1;
    assert.equal((S.handle(Uint8Array.from(a)) ?? []).length, 0, `byte ${i}`); S.handle(Uint8Array.from(b));
    assert.equal(def.recognise(Uint8Array.from(b)), false);
  }
  assert.equal(S.state.mem.get(T.TEMP)[0], 66);
});

test('every setting of every page starts inside its range or list, and has a card', () => {
  for (const o of def.objects) {
    const d = o.init(); const seen = new Set();
    for (const p0 of o.params) {
      assert.ok(!seen.has(p0.key), `${o.key}: ${p0.key} twice`); seen.add(p0.key);
      assert.ok(!p0.signed, `${o.key} ${p0.key}: the document has no value below 0 without an offset`);
      const p = view(p0, d); if (p.hidden) continue;
      const v = readParam(d, p); const r = paramRange(p);
      assert.ok(p.options ? p.options.some((x) => x[0] === v) : v >= r.min && v <= r.max, `${o.key} ${p.key} = ${v}`);
      assert.ok(!o.sections || o.sections.some((s) => s.key === p.section), `${o.key} ${p.key}: section ${p.section}`);
      assert.doesNotMatch(`${p.label} ${p.group} ${formatParam(p, v)}`, /undefined|NaN|[Uu]nknown/);
    }
  }
});

test('tones: the preset banks have the published sizes; a choice sends bank and program together', () => {
  assert.equal(T.PRESET_NAMES.length, 1296);
  assert.deepEqual([0, 458, 459, 1295].map((i) => T.toneBytes(T.BANKS[PRESET], i)), [[87, 64, 0], [87, 67, 74], [87, 85, 0], [87, 91, 68]]);
  for (const g of T.BANKS) for (let i = 0; i < g.count; i++) { const x = T.toneAt(T.toneBytes(g, i)); assert.ok(x?.group === g && x.i === i, `${g.name} ${i}`); }
  assert.equal(T.toneAt([87, 67, 75]), null, 'past the end of the first bank');
  const o = obj('program'); const d = o.init();
  assert.deepEqual(sent(change(o, d, 'part1_tone', 500)), ['01 00 10 00', [87, 85, 41]]);
  assert.deepEqual(sent(change(o, d, 'part5_tone_bank', 0)), ['01 00 14 00', [87, 0, 0]]);
  d.set([1, 2, 3], T.PART[2].off);
  assert.ok(view(par(o, 'part3_tone_bank'), d).options.some(([, n]) => n === 'Bank 1 / 2'), 'an undocumented bank is shown as it is');
});

test('tone page: follows the part; Edit on a preset puts it there first; user tones are read without that', async () => {
  const S = fresh(); const c = ctx(); const api = apiOn(S, c); const o = obj('tone');
  c.data.program = await obj('program').fetch(api); c.loaded.add('program');
  assert.equal(o.name(await o.fetch(api)), T.PRESET_NAMES[0]);
  o.target.set('4');
  assert.equal(o.name(await o.fetch(api)), T.PRESET_NAMES[400]);
  const d = await o.slots.fetch(api, PRESET, 700);
  assert.equal(o.name(d), T.PRESET_NAMES[700]);
  assert.equal(T.toneAt(c.data.program, T.PART[4].off).i, 700);
  assert.equal(o.name(await o.slots.fetch(api, 0, 9)), 'User Tone 10');
  assert.equal(T.toneAt(c.data.program, T.PART[4].off).i, 700, 'the part keeps its tone');
  assert.equal(o.slots.writable(PRESET), false);
  o.setName(d, 'Mine');
  assert.match(o.slots.storeQuestion(0, 9, { ...ctx(), names: { tone: new Map([['0:9', 'User Tone 10']]) } }, d), /Store "Mine" as user tone 0010\? It holds "User Tone 10"/);
  for (const m of o.slots.store(0, 9, c, d)) S.handle(Uint8Array.from(m));
  assert.deepEqual(await o.slots.fetch(api, 0, 9), d);
  T.target.part = 0;
});

test('Pitch Env Velocity Curve: a unit that does not send the byte is still read, and any other gap is refused', async () => {
  const b = T.Z.tone.blocks.find((x) => x.key === 'penv');
  T.target.part = 0;
  const base = T.A.address('tones', 3);
  const cutAt = (m, p, n) => Uint8Array.from(dt1(T.MODEL, 0x10, p.addr, p.data.slice(0, n)));
  const read = (n) => T.A.read(apiOn(fresh(), ctx(), (m) => { const p = parseDt1(m, T.MODEL); return addrToInt(p.addr) - base === b.addr ? cutAt(m, p, b.size - n) : m; }), T.Z.tone, base);
  assert.equal(nameOf(await read(1)), 'User Tone 4');
  await assert.rejects(read(2));
});

test('one change each way on every page', async () => {
  const S = fresh(); const api = apiOn(S);
  for (const [k, part, key, v] of [['tone', 3, 'c_level', 99], ['program', 0, 'arp_arpeggio_switch', 1], ['program', 0, 'voc_vocoder_level', 80], ['program', 0, 'ifx_type', 23], ['system', 0, 'meq_eq_switch', 1], ['system', 0, 'ctl_keyboard_velocity', 100]]) {
    const o = obj(k); o.target?.set(String(part));
    const d = await o.fetch(api);
    for (const m of change(o, d, key, v)) S.handle(Uint8Array.from(m));
    assert.deepEqual(await o.fetch(api), d, `${k} ${key}`);
    assert.equal(readParam(d, view(par(o, key), d)), v);
  }
  T.target.part = 0;
});

test('user programs: read, stored and called up; the question names both', async () => {
  const S = fresh(); const api = apiOn(S); const o = obj('program');
  const d = await o.slots.fetch(api, 0, 299);
  assert.equal(o.name(d), 'User Program 300');
  assert.equal(await o.slots.fetchName(api, 0, 299), 'User Program 300');
  o.setName(d, 'Mine');
  assert.match(o.slots.storeQuestion(0, 299, { ...ctx(), names: { program: new Map([['0:299', 'Old']]) } }, d), /Store "Mine" as program 300\? It holds "Old"/);
  for (const m of o.slots.store(0, 299, ctx(), d)) S.handle(Uint8Array.from(m));
  assert.equal(o.name(await o.slots.fetch(api, 0, 299)), 'Mine');
  const m = o.slots.recall(0, 299, ctx());
  assert.deepEqual(sent([m]), ['02 00 00 00', [84, 2, 43]]);
  S.handle(Uint8Array.from(m));
  assert.equal(o.name(await o.fetch(api)), 'Mine');
  assert.equal(o.sendAll.memory, false);
});

test('complete dump: every area, lost blocks read again, split into named library items', async () => {
  const R = def.requests;
  assert.equal(R.length, 1 + 1 + 5 + 320 + 256);
  assert.ok(R.every((r) => !r.label.includes('undefined')) && R.every((r) => !r.bytes(ctx()).some((m) => m[8] === 0x0f)), 'the Editor area is never asked');
  const S = fresh(); const c = ctx();
  const steps = [R[0], R[1], R[2], R[10], R[330]];
  const results = steps.map((step) => { const messages = step.bytes(c).flatMap((b) => S.handle(Uint8Array.from(b))).map((m) => Uint8Array.from(m)); assert.ok(step.expect(messages), step.label); return { step, label: step.label, messages, count: messages.length }; });
  assert.deepEqual(def.libraryItems(results.flatMap((r) => r.messages)).map((i) => [i.object, i.name]), [['system', ''], ['program', 'Demo Program'], ['tone', T.PRESET_NAMES[0]], ['program', 'User Program 4'], ['tone', 'User Tone 4']]);
  const [lost] = results[1].messages.splice(3, 1); results[1].count -= 1;
  assert.equal(R[1].expect(results[1].messages), false);
  await def.afterFullDump({ ctx: c, client: apiOn(S, c).g.client, results });
  assert.ok(results[1].messages.some((m) => bytes(m) === bytes(lost)));
  results[1].messages.splice(3, 1);
  await assert.rejects(async () => def.afterFullDump({ ctx: c, client: apiOn(S, c, () => null).g.client, results }), /Incomplete/);
});

test('files: what a page exports comes back the same; part of it is refused', () => {
  for (const o of def.objects.filter((x) => x.fromSyx)) {
    const d = o.init(); o.setName?.(d, 'File Test');
    const m = o.toSyx(d, ctx());
    assert.ok(m.every((x) => parseDt1(x, T.MODEL).ok && parseDt1(x, T.MODEL).data.length <= 256));
    assert.deepEqual(o.fromSyx(m), d, o.key);
    assert.equal(o.fromSyx(m.slice(1)), null, o.key);
  }
});

test('names and translators: 16 characters at the name\'s own address; the same sound comes back whole', () => {
  T.target.part = 0;
  for (const [k, a] of [['program', '01 00 00 00'], ['tone', '01 01 00 00']]) {
    const o = obj(k); const d = o.init(); o.nameField.set(d, 'Sixteen letters!!');
    const p = parseDt1(o.nameField.send(d, ctx())[0], T.MODEL);
    assert.deepEqual([hex(addrToInt(p.addr)), nameOf(Uint8Array.from(p.data))], [a, 'Sixteen letters!']);
    const c = o.toCommon(d); assert.ok(c.model && c.kind, k);
    const r = o.fromCommon(c, o.init());
    assert.deepEqual(r.data ?? r, d, k);
  }
  const o = obj('program'); const d = o.init();
  writeParam(d, par(o, 'part1_part_level'), 60); writeParam(d, par(o, 'zone2_keyboard_switch'), 1); writeParam(d, par(o, 'zone2_keyboard_range_lower'), 60);
  const c = o.toCommon(d); delete c.extra;
  const { data } = o.fromCommon(c, o.init());
  assert.deepEqual(['part1_part_level', 'zone2_keyboard_switch', 'zone2_keyboard_range_lower'].map((k) => readParam(data, par(o, k))), [60, 1, 60]);
});
