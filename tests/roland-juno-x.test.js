// Roland Juno-X (js/devices/defs/roland-juno-x.js over zencore-synth.js): addresses, tone picking, pages, complete dump,
// files and translators, in the simulator; expected bytes are written out from the MIDI Implementation. Never run on a unit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/roland-juno-x.js';
import { parseDt1, addrToInt, intToAddr } from '../js/core/midi/roland.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { nameOf } from '../js/devices/defs/zencore-layout.js';
import { MFX } from '../js/devices/defs/zencore-data.js';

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
const text = (o, d, key) => { const p = view(par(o, key), d); const v = readParam(d, p); return p.options ? p.options.find((x) => x[0] === v)?.[1] : formatParam(p, v); };
const change = (o, d, key, v, c = ctx()) => { const p = view(par(o, key), d); writeParam(d, p, v); return o.sendParam(p, v, d, c); };
const fresh = () => { T.target.part = 0; T.target.chosen = false; return def.simulate(); };

test('messages: the request and the change are the bytes the MIDI Implementation prints', () => {
  assert.equal(hex(T.TEMP_SCENE), '01 00 00 00');
  assert.equal(hex(T.sceneAddr(1)), '40 05 00 00');
  assert.equal(hex(T.sceneAddr(255)), '49 7b 00 00');
  assert.equal(hex(T.userToneAddr(255)), '53 7e 00 00');
  assert.equal(bytes(T.requests[1].bytes(ctx())[0]).slice(0, 41), 'f0 41 10 00 00 00 00 12 11 01 00 00 00 00');
  const o = obj('scene'); const d = o.init();
  const [m] = change(o, d, 'part2_part_level', 90);
  const p = parseDt1(m, T.MODEL);
  assert.ok(p.ok); assert.deepEqual([hex(addrToInt(p.addr)).slice(0, 8), Array.from(p.data)], ['01 00 11', [90]]);
  assert.ok(def.recognise(m) && def.isOwn(m) && !def.isRequest(m));
  assert.equal(def.recognise(Uint8Array.from([0xf0, 0x41, 0x10, 0, 0, 0, 0, 0x65, 0x12, 1, 0, 0, 0, 1, 0x7e, 0xf7])), false, 'a Jupiter-X message');
});

test('every setting of every page starts inside its range or list, and has a card', () => {
  for (const o of def.objects) {
    const d = o.init(); const seen = new Set();
    for (const p0 of o.params) {
      assert.ok(!seen.has(p0.key), `${o.key}: ${p0.key} twice`); seen.add(p0.key);
      const p = view(p0, d); if (p.hidden) continue;
      const v = readParam(d, p); const r = paramRange(p);
      assert.ok(p.options ? p.options.some((x) => x[0] === v) : v >= r.min && v <= r.max, `${o.key} ${p.key} = ${v}`);
      assert.ok(!o.sections || o.sections.some((s) => s.key === p.section), `${o.key} ${p.key}: section ${p.section}`);
      assert.doesNotMatch(`${p.label} ${p.group} ${formatParam(p, v)}`, /undefined|NaN|[Uu]nknown/);
    }
  }
});

test('tones: the banks have the published sizes and every tone a name; a choice sends bank and program together', () => {
  for (const g of T.GROUPS) if (g.kind !== 'user') assert.equal(g.names.length, g.count, g.name);
  const o = obj('scene'); const d = o.init();
  const at = T.PART[0].off + 2;
  const pick = (key, v) => { const m = change(o, d, key, v); assert.equal(m.length, 1); const p = parseDt1(m[0], T.MODEL); return [hex(addrToInt(p.addr)), Array.from(p.data)]; };
  const bank = T.GROUPS.findIndex((g) => g.name === 'PR-D');
  assert.deepEqual(pick('part1_tone_bank', bank), ['01 00 10 02', [87, 69, 0]]);
  assert.deepEqual(pick('part1_tone', 1108), ['01 00 10 02', [87, 77, 84]]);
  assert.equal(T.toneAt(d, at).i, 1108);
  assert.match(text(o, d, 'part1_tone'), /^1109 \S/);
  assert.ok(par(o, 'part5_tone_bank').options.every(([, n]) => /DRUM|User/.test(n)), 'part R plays kits');
});

test('values below 0 of two\'s complement fields stay on the unit: never sent, and said', () => {
  const o = obj('scene'); const d = o.init();
  assert.equal(o.sendAll.question(d).includes('below 0'), false);
  const whole = o.sendAll.build(d, ctx()).length;
  assert.equal(change(o, d, 'arp1_grid_offset', 5).length, 1);
  const p = par(o, 'arp1_grid_offset');
  assert.equal(view(p, d).min, 0, 'not to be chosen');
  writeParam(d, p, -5); // as a unit's own scene may have it
  assert.equal(view(p, d).min, -5, 'shown');
  assert.equal(o.sendParam(p, -5, d, ctx()).length, 0);
  assert.equal(readParam(d, par(o, 'arp1_grid_offset')), -5, 'the editor and its files keep it');
  assert.match(o.sendAll.question(d), /1 value below 0 cannot be sent and stays/);
  const parts = o.sendAll.build(d, ctx());
  assert.equal(parts.length, whole + 1, 'the block is sent in two parts around it');
  const file = o.toSyx(d, ctx());
  assert.deepEqual(o.fromSyx(file), d, 'a file keeps the value');
  assert.equal(def.rewriteOnSend(file[0]), null);
  assert.deepEqual(file.flatMap((m) => def.rewriteOnSend(m) ?? [m]).map(bytes), parts.map(bytes), 'a dump sent back leaves it out too');
});

test('effects: the screen\'s numbering is shown, the engine\'s number is stored', () => {
  const o = obj('scene'); const d = o.init();
  for (const [key, stored, shown] of [['mfx1_type', 87, '29 JUNO Chorus'], ['mfx1_type', 90, '16 Script 100'], ['mfx1_type', 37, '53 Delay'], ['mfx1_type', 93, '93 JD Multi'], ['cho_type', 10, '10 JV Chorus'], ['dly_type', 7, '04 2Tap PanDly'], ['rev_type', 8, '08 GatedReverb']]) {
    change(o, d, key, stored); assert.equal(text(o, d, key), shown);
  }
  assert.deepEqual(par(o, 'mfx1_type').options.map(([v]) => v).sort((a, b) => a - b), MFX.map((_, i) => i));
  assert.deepEqual(par(o, 'dly_type').options.map(([v]) => v), [0, 4, 5, 6, 7, 8]);
  assert.deepEqual(['cho_p1', 'cho_p3', 'cho_p8', 'rev_p1', 'rev_p3'].map((k) => [view(par(o, k), d).label, text(o, d, k)].join(' ')), ['Filter Type OFF', 'Pre Delay 2.0 ms', 'Phase 180°', 'Type NORMAL', 'Gate Time 400 ms']);
  assert.deepEqual(['dly_p1', 'dly_p2', 'dly_p6'].map((k) => view(par(o, k), d).label), ['Dly Sync', 'Dly Msec', 'Dly1 Pan']);
  change(o, d, 'mfx1_type', 87);
  assert.equal(view(par(o, 'mfx1_p1'), d).options.length, 9);
});

test('pages: a tone page follows the parts, says where another tone\'s settings are, and never reads a wrong area', async () => {
  const S = fresh(); const api = apiOn(S);
  assert.equal(obj('junox').name(await obj('junox').fetch(api)), 'Deep Saw Time');
  assert.equal(obj('junotone').name(await obj('junotone').fetch(api)), 'Heater Pad');
  assert.equal(obj('junotone').target.value(), '1');
  obj('junotone').target.set('0');
  await assert.rejects(obj('junotone').fetch(api), /Part 1 plays JUNO-X 0001 .*on the JUNO-X page/);
  await assert.rejects(obj('rdpiano').fetch(api), /Part 1 plays/);
  // Edit on a preset puts it on the part and reads it; the open scene follows
  const c = ctx(); const api2 = apiOn(S, c);
  c.data.scene = await obj('scene').fetch(api2); c.loaded.add('scene');
  const o = obj('tone'); const b = T.GROUPS.findIndex((g) => g.name === 'COMMON');
  const d = await o.slots.fetch(api2, b, 5);
  assert.equal(o.name(d), T.GROUPS[b].names[5]);
  assert.equal(T.toneAt(c.data.scene, T.PART[0].off + 2).i, 5);
  assert.equal(o.slots.writable(b), false);
});

test('tones and system: one change each way in the simulator', async () => {
  const S = fresh(); const api = apiOn(S);
  for (const [k, part, key, v] of [['tone', 3, 'c_level', 99], ['junox', 0, 'filter_cutoff_freq', 700], ['junotone', 1, 'filter_freq', 600], ['junotone', 1, 'mfx_type', 23], ['system', 0, 'meq_switch', null]]) {
    const o = obj(k); o.target?.set(String(part));
    const d = await o.fetch(api);
    const p = v === null ? o.params.find((x) => x.control === 'switch') : par(o, key);
    for (const m of change(o, d, p.key, v ?? 1)) S.handle(Uint8Array.from(m));
    assert.deepEqual(await o.fetch(api), d, `${k} ${p.key}`);
    assert.equal(readParam(d, p), v ?? 1);
  }
});

test('user scenes: read, stored and called up; the question names both', async () => {
  const S = fresh(); const api = apiOn(S); const o = obj('scene');
  const d = await o.slots.fetch(api, 0, 17);
  assert.equal(o.name(d), 'User Scene 18');
  assert.equal(await o.slots.fetchName(api, 0, 17), 'User Scene 18');
  o.setName(d, 'Mine');
  assert.match(o.slots.storeQuestion(0, 17, { ...ctx(), names: { scene: new Map([['0:17', 'User Scene 18']]) } }, d), /Store "Mine" as Scene 02-02\? It holds "User Scene 18"/);
  for (const m of o.slots.store(0, 17, ctx(), d)) S.handle(Uint8Array.from(m));
  assert.equal(o.name(await o.slots.fetch(api, 0, 17)), 'Mine');
  const m = o.slots.recall(0, 200, ctx());
  assert.deepEqual([hex(addrToInt(parseDt1(m, T.MODEL).addr)), Array.from(parseDt1(m, T.MODEL).data)], ['00 10 00 00', [85, 1, 72]]);
  S.handle(Uint8Array.from(o.slots.recall(0, 17, ctx())));
  assert.equal(o.name(await o.fetch(api)), 'Mine');
});

test('complete dump: every area, lost blocks read again, split into named library items', async () => {
  assert.equal(T.requests.length, 2 + 256 + 256);
  assert.equal(def.fullDump.length, T.requests.length);
  const S = fresh(); const c = ctx();
  const steps = [T.requests[0], T.requests[1], T.requests[5], T.requests[260]];
  const results = steps.map((step) => { const messages = step.bytes(c).flatMap((b) => S.handle(Uint8Array.from(b))).map((m) => Uint8Array.from(m)); assert.ok(step.expect(messages), step.label); return { step, label: step.label, messages, count: messages.length }; });
  const all = results.flatMap((r) => r.messages);
  const items = def.libraryItems(all);
  assert.deepEqual(items.map((i) => [i.object, i.name]), [['system', ''], ['scene', 'Demo Scene'], ['scene', 'User Scene 4'], [null, 'User Tone 3']]);
  const lost = results[1].messages.splice(3, 2); results[1].count -= 2;
  assert.equal(T.requests[1].expect(results[1].messages), false);
  await def.afterFullDump({ ctx: c, client: apiOn(S, c).g.client, results });
  assert.ok(results[1].messages.some((m) => bytes(m) === bytes(lost[0])));
  assert.ok(T.requests[1].expect(results[1].messages));
  results[1].messages.splice(3, 1);
  await assert.rejects(async () => def.afterFullDump({ ctx: c, client: apiOn(S, c, () => null).g.client, results }), /Incomplete/);
});

test('files: what a page exports comes back the same; part of it is refused', () => {
  for (const o of def.objects.filter((x) => x.fromSyx)) {
    const d = o.init(); o.setName?.(d, 'File Test');
    const m = o.toSyx(d, ctx());
    assert.deepEqual(o.fromSyx(m), d, o.key);
    if (m.length > 1) assert.equal(o.fromSyx(m.slice(1)), null, o.key);
  }
});

test('names: 16 characters on every sound, sent to the name\'s own address', () => {
  for (const [k, at] of [['scene', '01 00 00 00'], ['tone', '02 00 00 00'], ['junox', '02 40 04 00'], ['junotone', '02 10 04 00']]) {
    T.target.part = 0;
    const o = obj(k); const d = o.init(); o.nameField.set(d, 'Sixteen letters!!');
    assert.equal(o.name(d), 'Sixteen letters!');
    const p = parseDt1(o.nameField.send(d, ctx())[0], T.MODEL);
    assert.deepEqual([hex(addrToInt(p.addr)), nameOf(Uint8Array.from(p.data))], [at, 'Sixteen letters!']);
  }
});

test('translators: exact on the same block, and the sound\'s main settings through the shared model', () => {
  for (const k of ['junox', 'junotone', 'tone', 'scene']) {
    const o = obj(k); const d = o.init(); o.setName(d, 'Trans');
    const c = o.toCommon(d); assert.ok(c.model && c.kind, k);
    const r = o.fromCommon(c, o.init());
    assert.deepEqual(r.data ?? r, d, k);
  }
  const from = obj('junotone'); const d = from.init();
  writeParam(d, par(from, 'filter_freq'), 512); writeParam(d, par(from, 'env2_release'), 300);
  const c = from.toCommon(d); delete c.extra;
  const x = obj('junox'); const r = x.fromCommon(c, x.init()); const got = r.data ?? r;
  assert.equal(readParam(got, par(x, 'env_release')), 300);
  assert.ok(Math.abs(readParam(got, par(x, 'filter_cutoff_freq')) - 512) < 40);
});
