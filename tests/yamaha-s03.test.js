// Yamaha S03 (from its Data List): messages, every setting, sounds by name, memories, the dump, its XG side and the shared model.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { fullDumpSteps } from '../js/devices/generic/fulldump.js';
import { xgPlace } from '../js/devices/defs/yamaha-s03-map.js';
import * as X from '../js/devices/defs/yamaha-s03-xg.js';

const def = (await import('../js/devices/defs/yamaha-s03.js')).default, F = def.format;
const ctx = { deviceId: 0, channel: 0, data: {}, names: {}, loaded: new Set() }, list = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);
const object = (key) => def.objects.find((o) => o.key === key), shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) }), param = (o, label, start = '') => o.params.find((p) => p.label === label && p.key.startsWith(start)), text = (p, d) => formatParam(shown(p, d), readParam(d, p));
const MULTI = [0xf0, 0x43, 0x10, 0x6c, 0x0a, 0, 0, 1, 0xf7], VOICE = [0xf0, 0x43, 0x10, 0x6c, 0x0a, 0, 1, 1, 0xf7];
function open() {
  const sim = def.simulate(), handle = (b) => (sim.handle(Uint8Array.from(b)) ?? []).map((x) => Uint8Array.from(x));
  const request = async (b, { match, collect, complete }) => {
    const messages = handle(b).filter((x) => (collect ?? match)(null, x)).map((raw) => ({ raw }));
    if (!messages.length || (complete && !complete(messages))) throw new Error('no reply');
    return complete ? { messages } : messages[0];
  };
  const api = { g: { objectData: {}, client: { request } }, ctx, send: async (out) => { list(out).forEach(handle); }, request: async (b, match, map) => map(handle(b).find(match)) };
  return { sim, handle, api };
}

test('S03: its messages as the Data List prints them', () => {
  const b = F.bulk(ctx, [0x40, 0, 0], [1, 2, 3]);
  assert.deepEqual(F.ask(ctx, [0x0e, 0x08, 5]), [0xf0, 0x43, 0x20, 0x6c, 0x0e, 0x08, 5, 0xf7]);
  assert.deepEqual(F.change({ deviceId: 2 }, [0x41, 1, 0x16], [36]), [0xf0, 0x43, 0x12, 0x6c, 0x41, 1, 0x16, 36, 0xf7]);
  assert.deepEqual(b, [0xf0, 0x43, 0, 0x6c, 0, 3, 0x40, 0, 0, 1, 2, 3, (-(3 + 0x40 + 6)) & 127, 0xf7]);
  assert.deepEqual([F.change(ctx, [0x0a, 0, 1], [0]), F.change(ctx, [0x0a, 0, 1], [1])], [MULTI, VOICE]);
  const [id] = def.simulate().handle(Uint8Array.of(0xf0, 0x7e, 0x7f, 6, 1, 0xf7)); assert.deepEqual(id, [0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x77, 4, 0, 0, 0, 1, 0xf7]); assert.deepEqual([...def.identity.family, ...def.identity.model], id.slice(6, 10));
  for (const [key, n] of [['voice', 9], ['drum', 80], ['performance', 20]]) { const o = object(key), m = o.toSyx(o.init(), ctx); assert.equal(m.length, n + 2 + (key === 'voice' ? 1 : 0), key); assert.deepEqual([m[0].slice(4, 9), m.at(-1).slice(4, 9)], [[0, 0, 0x0e, F.KIND[key].header[0], 0], [0, 0, 0x0f, F.KIND[key].header[0], 0]]); }
});

test('S03: the tables have no gaps; the effect blocks also with the counts the Data List prints', () => {
  const size = { 0: 1, 1: 2, 3: 2, 4: 4 };
  for (const b of Object.values(F.BLOCK)) { let at = 0; for (const r of b.rows) { assert.equal(r[0], at, b.base); at += size[r[1]]; } assert.equal(at, b.len, b.base); }
  const o = object('performance'), d = o.init(), msgs = o.toSyx(d, ctx).map((raw) => { const x = F.parseBulk(raw), n = { '48,1,32': 53, '48,1,64': 103 }[x.addr.join()]; return Uint8Array.from(n ? F.bulk(ctx, x.addr, [...x.data, ...Array(n - x.data.length).fill(0)]) : raw); });
  assert.deepEqual(o.fromSyx(msgs), d); assert.ok(F.objectsIn(msgs)[0].whole);
});

test('S03: objects; every setting has a page', () => {
  assert.deepEqual(def.objects.map((o) => o.key), ['voice', 'drum', 'performance', 'parts', 'drums', 'system']);
  for (const o of def.objects) {
    assert.deepEqual(o.fromSyx(o.key === 'parts' || o.key === 'drums' ? X.objectMessages(o.key, o.init(), ctx).map((x) => Uint8Array.from(x)) : list(o.toSyx(o.init(), ctx)).map((x) => Uint8Array.from(x))), o.init(), o.key);
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length, o.key); assert.deepEqual(o.params.filter((p) => !p.group || (o.sections && !o.sections.some((s) => s.key === p.section))).map((p) => p.key), []);
    assert.deepEqual((o.sections ?? []).filter((s) => s.key !== 'keys' && !o.params.some((p) => p.section === s.key)), []);
  }
  for (const r of def.requests) assert.ok(def.isRequest(Uint8Array.from(r.bytes(ctx))));
  assert.ok(def.fromDocs && def.unitSetup.length === 5 && def.coverage.includes('not checked on a unit'));
});

test('S03: every setting goes into the unit; both ends', async () => {
  let n = 0;
  for (const o of def.objects.filter((q) => !['parts', 'drums'].includes(q.key))) {
    const { sim, handle, api } = open(), d = o.init();
    if (F.KIND[o.key].header) for (const m of o.sendAll.build(d, ctx)) handle(m); else for (const m of list(o.sendAll.build(d, ctx))) handle(m);
    const l = o.params.filter((p) => o.key !== 'drum' || !/^k\d/.test(p.key) || /^k(0|78)_/.test(p.key)), all = [...l.filter((p) => p.effectType), ...l.filter((p) => !p.effectType && p.label !== 'Program' && p.label !== 'Part mode')];
    for (const end of [-1, 0]) for (const p of all) {
      const v = shown(p, d);
      if (v.hidden) continue;
      const x = v.options ? v.options.at(end)[0] : paramRange(v)[end ? 'max' : 'min'];
      writeShown(d, p, x, ctx); await api.send(o.sendParam(p, x, d, {}));
      assert.equal(readParam(d, p), x, `${p.key} ${v.label}`); assert.ok(String(formatParam(shown(p, d), x)).length, p.key); n++;
      if (p.label === 'Bank') d.set(sim.mem.edit.performance.subarray(p.offset, p.offset + 6), p.offset); // a kit changes the part mode with it
    }
    assert.deepEqual(d, Uint8Array.from(sim.mem.edit[o.key]), o.key);
  }
  assert.ok(n > 1800, String(n));
});

test('S03: a part of a Multi goes as XG messages; bank and program in three', () => {
  const o = object('performance'), d = o.init(), sent = (label, k, v) => { const p = param(o, label, k); writeShown(d, p, v, ctx); return o.sendParam(p, v, d, {}); };
  assert.deepEqual(sent('Volume', 'p3_', 90), [0xf0, 0x43, 0x10, 0x4c, 8, 2, 0x0b, 90, 0xf7]);
  assert.deepEqual(sent('Detune', 'p1_', 130), [0xf0, 0x43, 0x10, 0x4c, 8, 0, 9, 8, 2, 0xf7]);
  assert.deepEqual(sent('Bank', 'p1_', 63 << 7 | 8).map((m) => m.slice(3, -1)), [[0x4c, 8, 0, 1, 63], [0x4c, 8, 0, 2, 8], [0x4c, 8, 0, 3, 0]]);
  assert.deepEqual(sent('Volume', '', 100), [0xf0, 0x43, 0x10, 0x6c, 0x30, 0, 9, 100, 0xf7]);
  const type = param(o, 'Variation type'), m = sent('Variation type', '', type.options.find(([, t]) => t === 'Distortion')[0]);
  assert.deepEqual(m[0], [0xf0, 0x43, 0x10, 0x4c, 2, 1, 0x40, 73, 0, 0xf7]); assert.equal(m.length, 11); assert.deepEqual(m.at(-1).slice(4, 7), [2, 1, 0x70]);
  assert.deepEqual([xgPlace({ base: '310000', i: 15 }, 42), xgPlace({ base: '300140' }, 0x26), xgPlace({ base: '300000' }, 0)], [[8, 15, 0x6e], [2, 1, 0x75], null]);
  // and back, as the unit may send them
  const got = o.receive(Uint8Array.from([0xf0, 0x43, 0x10, 0x4c, 8, 4, 0x0e, 20, 0xf7]), d); assert.equal(text(param(o, 'Pan', 'p5_'), got), 'L44'); assert.equal(o.receive(Uint8Array.from([0xf0, 0x43, 0x10, 0x4c, 8, 4, 0x30, 0, 0xf7]), d), null);
});

test('S03: memories, the dump and its parts', async () => {
  const o = open();
  for (const x of def.objects) assert.equal((await x.fetch(o.api)).length, x.size, x.key);
  for (const x of def.objects.filter((q) => q.slots)) for (const [bank] of x.slots.banks.filter(([b]) => x.slots.writable(b))) {
    const n = x.slots.count(bank), d = x.setName(x.init(), 'Kept');
    x.slots.store(bank, n - 1, ctx, d).forEach(o.handle);
    assert.deepEqual(await x.slots.fetch(o.api, bank, n - 1), d, `${x.key} ${bank}`);
  }
  const steps = fullDumpSteps(def), msgs = [];
  for (const s of steps) { const got = list(s.bytes(ctx)).flatMap((b) => o.handle(b)).filter((r) => s.accept(r)); assert.ok(typeof s.expect === 'function' ? s.expect(got) : got.length === s.expect, s.label); msgs.push(...got); }
  const all = def.libraryItems(msgs), want = 1 + 128 + 2 + 32 + 128 + 8;
  assert.equal(all.length, want); assert.equal(new Set(all.map((x) => x.key)).size, want); assert.ok(all.every((x) => x.object));
  assert.deepEqual([...new Set(steps.map((s) => s.group))], ['System', 'Voices', 'Drum voices', 'Multis', 'Preset voices', 'Preset drum voices']);
  const xg = def.libraryItems([...msgs.slice(0, 1), ...X.objectMessages('parts', X.partsInit(), ctx).map((m) => Uint8Array.from(m)), ...X.objectMessages('effects', X.effectsInit(), ctx).map((m) => Uint8Array.from(m))]);
  assert.deepEqual(xg.map((x) => x.object), ['system', 'parts', null]);
});

test('S03: the other voices and kits are read while they play, by their program numbers', async () => {
  const { api } = open(), sent = [], send = api.send; api.send = async (m) => { sent.push(...list(m).map((x) => Array.from(x))); await send(m); };
  for (const [key, label, name, want] of [['voice', /^GM/, 'BritePno', [0, 0, 1]], ['voice', /^XG 008/, null, [0, 8, null]], ['drum', /^GM/, 'Room Kit', [127, 0, 8]], ['drum', /effect/, 'SFX Kit 2', [126, 0, 1]]]) {
    const s = object(key).slots, bank = s.banks.find(([, t]) => label.test(t))[0], i = name ? s.names(bank).indexOf(name) : 1; sent.length = 0;
    assert.equal(s.writable(bank), false); assert.equal((await s.fetch(api, bank, i)).length, object(key).size);
    assert.deepEqual(sent[0], VOICE); assert.deepEqual(sent.slice(1, 3), [[0xb0, 0, want[0]], [0xb0, 32, want[1]]]); if (want[2] !== null) assert.equal(sent[3][1], want[2]); assert.equal(s.slotLabel(bank, i), String(sent[3][1] + 1).padStart(3, '0'));
  }
  const k = object('drum').slots; assert.deepEqual([k.names(0x7f)[0], k.slotLabel(0x7f, 0)], ['NwStndKt', '121']); assert.equal(object('voice').slots.names(8), null); assert.equal(object('voice').slots.names(0)[0], 'StPiano1');
});

test('S03: waves, voices, kits and effects by name; what a choice hides', () => {
  const o = object('voice'), d = o.init(), at = (label, k) => o.params.find((p) => p.label === label && p.key.startsWith(k)), hidden = (label, k = 'e1_41') => !!shown(at(label, k), d).hidden, wave = at('Wave', 'e1_410000_02');
  assert.equal(o.name(d), 'Init Vce'); assert.equal(text(wave, d), '030 Pf: PianoL'); assert.equal(wave.options.length, 453); assert.deepEqual([text(at('Level', '400000'), d), d[0], d[1]], ['127', 0, 0]);
  const TWO = ['Pan', 'Cutoff', 'Offset 1']; assert.deepEqual(TWO.map((l) => hidden(l)), [false, false, false]); writeShown(d, wave, 0, ctx); assert.deepEqual([...TWO.map((l) => hidden(l)), hidden('Note shift'), hidden('Pitch scaling'), hidden('Velocity limit low')], [true, true, true, false, false, false]); writeShown(d, wave, 60, ctx);
  writeShown(d, at('Scaling by', 'e1_'), 1, ctx); assert.ok(hidden('Offset 1')); writeShown(d, at('Scaling by', 'e1_'), 0, ctx);
  writeShown(d, at('Offset 1', 'e1_'), -1, ctx); assert.deepEqual([d[at('Offset 1', 'e1_').offset], d[at('Offset 1', 'e1_').offset + 1]], [1, 127]);
  writeShown(d, at('Level', '400000'), 0, ctx); assert.deepEqual([d[0], d[1]], [1, 127]); writeShown(d, at('Sustain level', 'e1_410000_64'), 0, ctx); assert.equal(at('Sustain level', 'e1_410000_64').get(d), 0);
  const type = at('Variation type', ''); assert.equal(text(type, d), '2Band EQ(Stereo)'); assert.equal(text(at('Parameter 1', '400010'), d), '500Hz'); writeShown(d, type, 0, ctx); assert.ok(hidden('Parameter 1', '400010'));
  const q = object('performance'), e = q.init(), bank = param(q, 'Bank', 'p1_'), program = param(q, 'Program', 'p1_'); assert.equal(text(program, e), '001 GrandPno'); writeShown(e, bank, 63 << 7, ctx); assert.equal(text(program, e), '001 StPiano1'); writeShown(e, bank, 126 << 7, ctx); assert.deepEqual(shown(program, e).options, [[0, '001 SFX Kit 1'], [1, '002 SFX Kit 2']]);
  assert.equal(text(param(q, 'Program', 'p10_'), e), '001 StndKit1'); assert.equal(text(param(q, 'Filter', 'p1_310000_1a'), e), '0 cents');
  const k = object('drum'), kit = k.init(), names = (x) => new Map(k.kit.maps(x)[0].kit.notes.map((n) => [n.note, n.label])); assert.equal(names(kit).get(36), 'Kick'); writeShown(kit, param(k, 'Sounds of'), 10, ctx); assert.equal(names(kit).get(35), 'Kick Hard'); assert.equal(k.kit.param('keys', 3, 42).get?.(kit) ?? kit[k.kit.param('keys', 3, 42).offset], 1);
});

test('S03: part settings and drum setups over XG, in Multi mode only', async () => {
  const { api, handle, sim } = open(), parts = object('parts'), drums = object('drums');
  assert.deepEqual(handle(X.xgRequest(ctx, [8, 0, 0])), []);
  const d = await parts.fetch(api); assert.equal(sim.multi, true);
  for (const [label, k, v] of [['Element reserve', 'p2_', 30], ['Pitch', 'p2_1d', 66], ['Receive hold 1', 'p2_', 0], ['Controller', 'p2_60', 74]]) { const p = param(parts, label, k); writeShown(d, p, v, ctx); await api.send(parts.sendParam(p, v, d, {})); }
  assert.deepEqual(await parts.fetch(api), d);
  const e = await drums.fetch(api), p = drums.params.find((q) => q.key === 'd1_36_2'); writeShown(e, p, 50, ctx); await api.send(drums.sendParam(p, 50, e, {})); assert.deepEqual(await drums.fetch(api), e);
  assert.ok(!parts.params.some((q) => ['Volume', 'Pan', 'Bank'].includes(q.label))); assert.deepEqual([parts, drums].map((q) => q.sendAll.memory), [false, false]); assert.deepEqual(parts.sendAll.build(d, ctx)[0], MULTI);
});

test('S03: name fields; the shared model and back', () => {
  for (const key of ['voice', 'drum', 'performance']) {
    const o = object(key), d = o.setName(o.init(), 'A Name12'), before = o.init(); assert.equal(o.name(d), 'A Name12'); assert.equal(o.nameField.length, 8);
    const m = o.nameField.send(d, { ...ctx, data: undefined }, before); assert.ok(m.length > 4 && m.every((x) => x[4] === { voice: 0x40, drum: 0x46, performance: 0x30 }[key]));
    const c = o.toCommon(d), again = o.fromCommon(c, o.init()); assert.deepEqual(again.data, d, key); assert.equal(c.name, 'A Name12');
    const other = o.fromCommon({ ...c, extra: null }, o.init()); assert.equal(other.data.length, d.length); assert.equal(o.name(other.data), 'A Name12');
  }
  const v = object('voice'), c = { model: 1, kind: 'patch', name: 'Bass', osc: [{ wave: 'saw', level: 1 }, { wave: 'square', level: 0.5, coarse: -12 }], filter: { type: 'lpf', cutoff: 0.5, resonance: 0.5, envDepth: 0.5, env: { attack: 0, decay: 0.5, sustain: 0.5, release: 0.2 } }, amp: { env: { attack: 0.25, decay: 0.5, sustain: 0.5, release: 0.5 } }, effects: { reverb: { type: 'Hall', level: 0.4 } } };
  const x = v.toCommon(v.fromCommon(c, v.init()).data); assert.equal(x.osc.length, 2); assert.match(String(x.osc[0].wave), /saw/i); assert.equal(x.osc[1].coarse, -12); for (const [a, b] of [[x.filter.cutoff, 0.5], [x.amp.env.attack, 0.25], [x.amp.env.sustain, 0.5], [x.filter.envDepth, 0.5], [x.effects.reverb.level, 0.4]]) assert.ok(Math.abs(a - b) < 0.01, `${a} ${b}`);
});

test('S03: reads in different modes go one after the other; a change after the other mode goes with its whole object', async () => {
  const { api, sim } = open(), all = ['parts', 'voice', 'drums', 'performance'].map((k) => object(k).fetch(api));
  assert.deepEqual((await Promise.all(all)).map((d) => d.length), ['parts', 'voice', 'drums', 'performance'].map((k) => object(k).size)); assert.equal(sim.multi, true);
  const own = { ...ctx, data: {} }, v = object('voice'), d = v.init(), p = param(v, 'Volume'), count = () => list(v.sendParam(p, 5, d, own)).length; assert.equal(count(), 1);
  v.sendAll.build(d, own); assert.equal(count(), 1); object('performance').sendAll.build(object('performance').init(), own); const m = v.sendParam(p, 5, d, own); assert.deepEqual(m[0], VOICE); assert.equal(m.length, 13); assert.equal(count(), 1);
  const x = object('parts'), q = param(x, 'Dry level', 'p1_'), sent = x.sendParam(q, 3, x.init(), own); assert.deepEqual(sent[0], MULTI); assert.equal(sent.length, 33); assert.deepEqual(object('voice').slots.recall(0, 3, own), [VOICE, [0xb0, 0, 63], [0xb0, 32, 0], [0xc0, 3]]);
});
