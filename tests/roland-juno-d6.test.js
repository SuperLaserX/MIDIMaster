// Roland JUNO-D6/D7/D8 (js/devices/defs/roland-juno-d6.js): addresses, tone picking, sequences, vocoder, scenes, complete dump,
// files and translators, in the simulator; expected bytes are written out from the MIDI Implementation. The simulator is
// ours, not Roland's receiver. Never run on a unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-juno-d6.js';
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
const fresh = () => { T.target.part = 0; T.target.seq = 0; return def.simulate(); };
const bank = (name, kind) => T.GROUPS.findIndex((g) => g.name === name && g.kind === kind);

test('messages: the printed example, the addresses of the map and whole blocks', () => {
  const o = obj('scene');
  assert.equal(bytes(change(o, o.init(), 'scene_level', 74)[0]), 'f0 41 10 01 05 0a 12 01 00 00 11 4a 24 f7', 'the example of the MIDI Implementation');
  assert.deepEqual(T.SCENE.blocks.map((b) => hex(T.SCENE_AT + b.addr)).filter((x, i) => [0, 1, 8, 9, 17, 24, 25, 32, 33, 34, 35, 36, 37, 38, 45].includes(i)),
    ['01 00 00 00', '01 00 01 00', '01 00 08 00', '01 00 09 00', '01 00 11 00', '01 00 1f 00', '01 00 21 00', '01 00 28 00', '01 00 29 00', '01 00 2b 00', '01 00 2c 00', '01 00 2d 00', '01 00 2e 00', '01 00 2f 00', '01 00 36 00']);
  assert.deepEqual([0, 6].map((i) => hex(T.A.address('tone', i))), ['02 00 00 00', '02 06 00 00']);
  assert.deepEqual([0, 1, 7].map((i) => [hex(T.seqAt(i)), hex(T.seqAt(i) + T.SEQS[i].requests[1][0])]), [['01 00 37 00', '01 00 47 00'], ['01 00 39 00', '01 00 67 00'], ['01 00 45 00', '01 02 27 00']]);
  assert.deepEqual(T.SYSTEM.requests, [[0, 47], [128, 51], [256, 84], [384, 83], [512, 15]]);
});

test('the receiver takes whole messages of its own model only; the three models answer differently', () => {
  const S = fresh();
  const rq = rq1(T.MODEL, 0x10, [1, 0, 0, 0], 50); const w = (v) => dt1(T.MODEL, 0x10, [1, 0, 0, 0], [v]);
  assert.equal(S.handle(Uint8Array.from(rq)).length, 1);
  S.handle(Uint8Array.from(w(66)));
  assert.equal(S.state.mem.get(T.SCENE_AT)[0], 66);
  for (const [, m] of wrongHeaders(rq, T.MODEL)) assert.equal((S.handle(Uint8Array.from(m)) ?? []).length, 0, bytes(m));
  for (const [, m] of wrongHeaders(w(67), T.MODEL)) { S.handle(Uint8Array.from(m)); assert.equal(S.state.mem.get(T.SCENE_AT)[0], 66, bytes(m)); }
  const id = (n) => def.describeIdentity(Uint8Array.from([0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x0a, 5, 0, 0, n, 3, 0, 0, 0xf7]));
  assert.deepEqual([0, 1, 2, 3].map(id), ['Roland JUNO-D6, revision 03 00 00', 'Roland JUNO-D7, revision 03 00 00', 'Roland JUNO-D8, revision 03 00 00', null]);
});

test('every setting of every page starts inside its range or list, and has a card', () => {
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

test('tones: the banks have the published sizes; a choice sends bank and program together', () => {
  assert.deepEqual(T.GROUPS.map((g) => `${g.name} ${g.msb}/${g.lsb} ${g.count}`), ['USER 71/24 128', 'PR-A 71/109 451', 'PR-B 87/64 459', 'PR-C 87/68 128', 'PR-D 87/69 1109', 'PR-E 87/78 896', 'COMMON 87/85 837', 'USER 70/7 16', 'PR-A 70/74 37', 'COMMON 86/65 74']);
  for (const g of T.GROUPS) for (let i = 0; i < g.count; i++) { const x = T.toneAt(T.toneBytes(g, i)); assert.ok(x?.group === g && x.i === i, `${g.name} ${i}`); assert.ok(g.user || g.names[i], `${g.name} ${i} has a name`); }
  const o = obj('scene'); const d = o.init();
  assert.deepEqual(sent(change(o, d, 'z1_tone_bank', bank('PR-D', 'tone'))), ['01 00 01 02', [87, 69, 0]]);
  assert.deepEqual(sent(change(o, d, 'z1_tone', 1108)), ['01 00 01 02', [87, 77, 84]]);
  assert.deepEqual(sent(change(o, d, 'z8_tone_bank', bank('COMMON', 'kit'))), ['01 00 08 02', [86, 65, 0]]);
  d.set([1, 2, 3], T.PART[0].off + 2); // a bank the document does not have is shown and kept
  assert.equal(formatParam(view(par(o, 'z1_tone_bank'), d), readParam(d, view(par(o, 'z1_tone_bank'), d))), 'Bank 1 / 2');
});

test('sequences: 64 steps of 64 bytes for each part, at the part\'s own address', () => {
  const o = obj('sequence'); const d = o.init(); fresh();
  assert.deepEqual(sent(change(o, d, 's1_note1', 128 + 60)), ['01 00 47 00', [11, 12]]);
  assert.deepEqual(sent(change(o, d, 's64_gate8', 101)), ['01 00 66 5f', [101]]);
  assert.deepEqual(sent(change(o, d, 's2_cc4', 128 + 74)), ['01 00 47 66', [12, 10]]);
  T.target.seq = 7;
  assert.deepEqual(sent(change(o, d, 's1_sub1', 1)), ['01 02 27 38', [1]]);
  assert.deepEqual(sent(change(o, d, 'q_step_length', 32)), ['01 00 45 00', [31]]);
  assert.equal(o.params.filter((p) => /^s\d/.test(p.key)).length, 64 * (8 * 4 + 4 * 2));
  fresh();
});

test('vocoder: each type has its own settings; the effects end where the document ends', () => {
  const o = obj('scene'); const d = o.init();
  const labels = (n) => { change(o, d, 'voc_type', n); return o.params.filter((p) => p.section === 'vocoder' && p.group === 'Vocoder').map((p) => view(p, d)).filter((p) => !p.hidden).map((p) => p.label); };
  assert.deepEqual(labels(1).slice(2), ['Envelope', 'Mic Dry Level', 'Mic Sens', 'Pan', 'Level']);
  assert.equal(labels(2).length, 14);
  assert.deepEqual(['mfx1_type', 'cho_type', 'rev_type'].map((k) => par(o, k).options.at(-1)[0]), [93, 10, 8]);
});

test('one change each way on every page', async () => {
  const cases = [['tone', 'c_level', 99], ['kit', 'k36_level', 55], ['inst', 'w2_coarse_tune', -5], ['sequence', 's5_velo3', 33], ['sequence', 'q_shuffle', -12], ['scene', 'z8_part_level', 12], ['scene', 'ifx_type', 23], ['scene', 'rev_type', 8], ['scene', 'cho_type', 10], ['scene', 'voc_type', 2], ['scene', 'a3_arp_style', 77], ['scene', 'k2_keyboard_range_lower', 60], ['system', 'eq_eq_switch', 1], ['system', 'ctl_pad_8_part', 8]];
  const S = fresh(); const api = apiOn(S);
  for (const [k, key, v] of cases) {
    const o = obj(k); const d = await o.fetch(api);
    for (const m of change(o, d, key, v)) S.handle(Uint8Array.from(m));
    assert.deepEqual(await o.fetch(api), d, `${k} ${key}`);
    assert.equal(readParam(d, view(par(o, key), d)), v);
  }
});

test('lists: scenes and tones are called up, read and put back', async () => {
  const S = fresh(); const api = apiOn(S); const o = obj('scene');
  assert.deepEqual(sent([o.slots.recall(3, 72, ctx())]), ['00 10 00 00', [85, 66, 72]]);
  assert.equal(o.name(await o.slots.fetch(api, 3, 72)), 'Scene PR-C 073');
  let names = [];
  await o.slots.scanBank(api, 1, (i, n) => { names[i] = n; }, () => names.length === 2);
  assert.deepEqual(names, ['Scene PR-A 001', 'Scene PR-A 002']);
  assert.equal(o.name(await o.fetch(api)), 'Scene PR-C 073');
  T.target.part = 2;
  const part = () => Array.from(S.state.mem.get(T.SCENE_AT + T.PART[2].addr).subarray(2, 5)); const was = part(); names = [];
  const t = obj('tone'); const pr = T.GROUPS[bank('PR-A', 'tone')];
  await t.slots.scanBank(api, bank('USER', 'tone'), (i, n) => { names[i] = n; }, () => names.length === 2);
  assert.deepEqual([names, part()], [['User 001', 'User 002'], was]);
  assert.equal(nameOf(await t.slots.fetch(api, pr.index, 450)), pr.names[450]);
  assert.deepEqual(part(), [71, 112, 66]);
  const kits = T.GROUPS[bank('PR-A', 'kit')];
  assert.equal(nameOf(await obj('kit').slots.fetch(api, kits.index, 36)), kits.names[36]);
  assert.ok([o, t, obj('kit')].every((x) => x.slots.writable(0) === false));
  fresh();
});

test('complete dump: every part, lost blocks read again', async () => {
  const S = fresh(); const c = ctx(); const R = def.requests;
  const results = R.map((step) => { const messages = step.bytes(c).flatMap((b) => S.handle(Uint8Array.from(b)) ?? []).filter((m) => step.accept(m)).map((m) => Uint8Array.from(m)); assert.ok(step.expect(messages), step.label); return { step, label: step.label, messages, count: messages.length }; });
  const n = {}; for (const i of def.libraryItems(results.flatMap((r) => r.messages))) n[i.object] = (n[i.object] ?? 0) + 1;
  assert.deepEqual(n, { system: 1, scene: 1, sequence: 8, tone: 7, kit: 1, inst: 1 });
  const r = results[1]; const [lost] = r.messages.splice(3, 1); r.count -= 1;
  assert.equal(r.step.expect(r.messages), false);
  await def.afterFullDump({ ctx: c, client: apiOn(S, c).g.client, results });
  assert.ok(r.messages.some((m) => bytes(m) === bytes(lost)));
  r.messages.splice(3, 1);
  await assert.rejects(async () => def.afterFullDump({ ctx: c, client: apiOn(S, c, () => null).g.client, results }), /Incomplete/);
});

test('files, names and translators: the same sound comes back whole', () => {
  fresh();
  for (const o of def.objects.filter((x) => x.fromSyx)) {
    const d = o.init(); o.setName?.(d, 'File Test');
    const m = o.toSyx(d, ctx());
    assert.ok(m.every((x) => parseDt1(x, T.MODEL).ok && parseDt1(x, T.MODEL).data.length <= 256));
    assert.deepEqual(o.fromSyx(m), d, o.key);
    assert.equal(o.fromSyx(m.slice(1)), null, o.key);
    if (o.toCommon) { const c = o.toCommon(d); assert.ok(c.model && c.kind, o.key); const r = o.fromCommon(c, o.init()); assert.deepEqual(r.data ?? r, d, o.key); }
  }
  for (const [k, a] of [['scene', '01 00 00 00'], ['tone', '02 00 00 00'], ['kit', '03 00 00 00'], ['inst', '03 30 00 00']]) {
    const o = obj(k); const d = o.init(); o.nameField.set(d, 'Sixteen letters!!');
    const p = parseDt1(o.nameField.send(d, ctx())[0], T.MODEL);
    assert.deepEqual([hex(addrToInt(p.addr)), nameOf(Uint8Array.from(p.data))], [a, 'Sixteen letters!']);
  }
  const o = obj('scene'); const d = o.init(); change(o, d, 'z2_part_level', 41); change(o, d, 'k2_keyboard_range_lower', 60);
  const c = o.toCommon(d); delete c.extra; const r = o.fromCommon(c, o.init()); const e = r.data ?? r;
  assert.deepEqual(['z2_part_level', 'k2_keyboard_range_lower'].map((k) => readParam(e, par(o, k))), [41, 60]);
});

test('names of the Parameter Guide and the Sound List', () => {
  const p = (key, label, group) => obj(key).params.find((x) => x.label === label && (!group || x.group === group));
  const ends = (x) => [x.options.length, x.options[0], x.options.at(-1)];
  assert.deepEqual(ends(p('scene', 'Rhythm Group')), [30, [0, '001 Pop 1'], [29, '030 Trap']]);
  assert.deepEqual(ends(p('scene', 'Form', 'Chord memory')), [17, [1, '01 Pop 1'], [17, '17 Scale Set']]);
  assert.deepEqual(ends(p('scene', 'Key', 'Chord memory')), [12, [-5, 'G'], [6, 'F#']]);
  assert.deepEqual(ends(p('scene', 'Style', 'Arpeggio part')), [128, [1, '001 SIMPLE'], [128, '128 PLEXI 4']]);
  const s = obj('scene').slots;
  assert.deepEqual([0, 1, 2, 3].map((b) => s.names(b)?.length ?? 0), [0, 128, 128, 73]);
  assert.deepEqual([s.slotLabel(0, 0), s.slotLabel(3, 72), s.names(1)[0], s.names(3)[72]], ['U001', 'C073', 'Studio Piano', 'Step Beat']);
  assert.ok(def.ports.input.test('JUNO-D') && !def.ports.input.test('JUNO-DS') && !def.ports.input.test('JUNO-Di'));
});
