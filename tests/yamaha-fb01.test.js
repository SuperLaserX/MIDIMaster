// Yamaha FB-01 (js/devices/defs/yamaha-fb01*.js): messages, parameters, slots, dump, demo unit and translators.
// What its own OS does with them: tests/yamaha-fb01-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import def, { initVoice, initConfig, _test } from '../js/devices/defs/yamaha-fb01.js';
import * as X from '../js/devices/defs/yamaha-fb01-sysex.js';
import { VOICE, CONFIG, SYSTEM, instAt, shareNotes, noteName } from '../js/devices/defs/yamaha-fb01-params.js';
import { toVced, fromVced, outToTl, tlToOut } from '../js/devices/defs/yamaha-fb01-translate.js';
import dx100 from '../js/devices/defs/yamaha-dx100.js';
import dx7 from '../js/devices/defs/yamaha-dx7.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { DEF_IDS } from '../js/devices/registry.js';

const [voice, config, system] = def.objects;
const ctx = { deviceId: 0, channel: 0, names: {}, loaded: new Set() };
const asList = (m) => (!m ? [] : Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);
const P = (list, key) => list.find((p) => p.key === key);
const valid = (list, d) => { for (const p of list) { const v = readParam(d, p); if (p.options) assert.ok(p.options.some(([x]) => x === v), `${p.key} = ${v}`); else { const { min, max } = paramRange(p); assert.ok(v >= min && v <= max, `${p.key} = ${v}`); } } };
// a repeatable set of odd voices
const some = (n) => { let x = 7; const r = (m) => { x = (x * 1103515245 + 12345) & 0x7fffffff; return (x >> 8) % m; }; return Array.from({ length: n }, () => { const d = initVoice(); for (const p of VOICE) { if (p.readOnly || p.hidden) continue; const { min, max } = paramRange(p); writeParam(d, p, p.options ? p.options[r(p.options.length)][0] : min + r(max - min + 1)); } return d; }); };

test('FB-01: registered; every bit of a voice and byte of a configuration is a parameter, once', () => {
  assert.ok(DEF_IDS.includes('yamaha-fb01'));
  const seen = new Uint8Array(64);
  const mark = (o, mask, key) => { assert.equal(seen[o] & mask, 0, `${key} at ${o.toString(16)}`); seen[o] |= mask; };
  for (const p of VOICE) if (p.bytes) p.bytes.forEach((o) => mark(o, 0x80, p.key)); else mark(p.offset, (p.bits ? (1 << p.bits) - 1 : 0xff) << (p.shift || 0), p.key);
  seen.forEach((m, o) => assert.equal(m, 0xff, `voice byte ${o.toString(16)}`));
  assert.deepEqual(CONFIG.map((p) => p.offset).sort((a, b) => a - b), Array.from({ length: 160 }, (_, i) => i));
  for (const list of [VOICE, CONFIG, SYSTEM]) assert.equal(new Set(list.map((p) => p.key)).size, list.length);
  valid(VOICE, initVoice()); valid(CONFIG, initConfig());
  assert.equal(noteName(60), 'C3'); assert.equal(noteName(127), 'G8');
});

test('FB-01: messages are built and read back; a damaged one is told', () => {
  const v = some(1)[0]; const c = initConfig();
  const bank = { name: Uint8Array.from('Bank one', (x) => x.charCodeAt(0)), voices: some(48) };
  for (const [m, kind, len] of [[X.voiceDump(3, 5, v), 'voice', 139], [X.currentDump(0, c), 'current', 171], [X.configDump(0, 4, c), 'config', 171], [X.configsDump(0, Array(16).fill(c)), 'configs', 2616], [X.bankDump(0, 1, bank), 'bank', 6363]]) {
    const p = X.parse(m);
    assert.equal(p.kind, kind); assert.equal(m.length, len);
    assert.ok(def.recognise(m) && def.isOwn(m)); assert.ok(m.slice(1, -1).every((b) => b < 128)); assert.ok(def.describe(m).startsWith('FB-01 '));
    const bad = m.slice(); bad[30] ^= 1; assert.equal(X.parse(bad).kind, 'bad'); assert.equal(X.parse([...m.slice(0, -4), 0xf7]).kind, 'bad');
  }
  assert.deepEqual(X.parse(X.voiceDump(3, 5, v)).data, v);
  assert.deepEqual(X.parse(X.bankDump(0, 1, bank)).voices, bank.voices);
  assert.equal(X.parse([0xf0, 0x43, 0x00, 0x0c, ...X.bankDump(0, 0, bank).slice(7)]).kind, 'bank', 'the older bank message');
  assert.deepEqual(voice.sendParam(P(VOICE, 'op1_klt'), 3, v, ctx).length, 2, 'the scaling curve sits in two bytes');
  for (const m of [[0xf0, 0x43, 0x00, 0x09, 0x20, 0, 0xf7], [0xf0, 0x43, 0x10, 0x12, 1, 2, 0xf7], [0xf0, 0x43, 0x10, 0x4c, 0, 0, 0x7e, 0, 0xf7]]) assert.ok(!def.recognise(m), 'other Yamaha messages');
});

test('FB-01: the configuration keeps the unit\'s rules (8 notes, key limits)', () => {
  const c = initConfig();
  const set = (k, v) => { const p = P(CONFIG, k); writeParam(c, p, v); p.after?.(c, v, ctx); };
  set('i1_notes', 3); set('i2_notes', 8); assert.equal(c[instAt(1)], 5);
  set('i3_notes', 1); assert.equal(c[instAt(2)], 0);
  set('i1_high', 50); set('i1_low', 80); assert.deepEqual([c[instAt(0) + 2], c[instAt(0) + 3]], [80, 80]);
  set('i1_high', 20); assert.deepEqual([c[instAt(0) + 2], c[instAt(0) + 3]], [20, 20]);
  for (let i = 0; i < 8; i++) c[instAt(i)] = 3;
  assert.deepEqual([...shareNotes(c)].filter((_, k) => k >= 32 && !((k - 32) % 16)), [3, 3, 2, 0, 0, 0, 0, 0]);
  const names = new Map([['0:4', 'Mine']]);
  const q = P(CONFIG, 'i1_voice'); c[instAt(0) + 4] = 0;
  assert.equal(q.dynamic(c, { names: { voice: names } }).options[4][1], '5 Mine');
  c[instAt(0) + 4] = 6; assert.equal(q.dynamic(c, {}).options[47][1], '48 SineWav');
});

test('FB-01: the demo unit answers, stores and gives a complete dump that goes back in', () => {
  const sim = def.simulate();
  const send = (m) => asList(m).flatMap((x) => sim.handle(Uint8Array.from(x)) || []);
  const ask = (m) => X.parse(send([m])[0]);
  _test.unit.inst = 2;
  send(voice.slots.recall(4, 7, ctx));
  const v = ask(X.requestVoice(0, 2)).data; assert.equal(voice.name(v), voice.slots.names(4)[7]);
  sim.state.system[0x21] = 1;
  const mine = voice.setName(some(1)[0], 'Mine');
  assert.deepEqual(send(voice.slots.store(1, 9, ctx, mine)), [X.answer(0, 2), X.answer(0, 2)]);
  assert.deepEqual(ask(X.requestBank(0, 1)).voices[9], mine);
  send(config.slots.recall(1, 2, ctx)); assert.equal(config.name(ask(X.requestCurrent(0)).data), 'dual');
  send(config.slots.store(0, 3, ctx, config.setName(initConfig(), 'Kept'))); assert.equal(config.name(ask(X.requestConfigs(0)).list[3]), 'Kept');
  const c = ask(X.requestCurrent(0)).data;
  const q = P(CONFIG, 'i3_voice'); c[q.offset] = 1; assert.equal(X.parse(send(config.sendParam(q, 1, c, ctx))[0]).kind, 'current', 'a new voice: the configuration is read again');
  const dump = () => { const results = def.fullDump.map((s) => { const r = def.requests.find((x) => x.label === s.request); const got = send([r.bytes(ctx)]); assert.ok(got.length === 1 && s.accept(got[0]), s.request); return { messages: got, count: 1 }; }); return results; };
  const results = dump(); const before = JSON.stringify(results);
  def.afterFullDump({ results });
  const all = results.flatMap((r) => r.messages);
  const other = def.simulate(); other.state.system[0x21] = 0;
  for (const m of all) other.handle(m);
  other.state.system[0x21] = 1;
  const again = def.fullDump.map((s) => ({ messages: other.handle(def.requests.find((x) => x.label === s.request).bytes(ctx)), count: 1 }));
  assert.equal(JSON.stringify(again), before);
  const items = def.libraryItems(all);
  assert.deepEqual([items.filter((x) => x.object === 'voice').length, items.filter((x) => x.object === 'config').length, items.length], [104, 17, 121]);
  _test.unit.inst = 0;
});

test('FB-01: a note between the keys goes to the instrument\'s channel and ends', async () => {
  const sent = [], d = initConfig(), voice = def.objects[0];
  d[instAt(0) + 1] = 4;
  const run = voice.actions.find((a) => a.label === 'Play between keys').run, api = { ctx: { deviceId: 0 }, send: (m) => sent.push(m), form: async () => ({ key: '60', cents: '50', ms: '0' }), request: async (_b, ok, decode) => { const raw = X.currentDump(0, d); assert.ok(ok(raw)); return decode(raw); } };
  await run(api); await new Promise((r) => { setTimeout(r, 20); });
  assert.deepEqual(sent, [[0xf0, 0x43, 0x75, 0x70, 0x14, 60, 64, 100, 0xf7], [0xf0, 0x43, 0x75, 0x70, 0x04, 60, 64, 0, 0xf7]]);
  await run({ ...api, form: async () => null });
  assert.equal(sent.length, 2);
});

test('FB-01: files and the System page', () => {
  const v = some(1)[0]; assert.deepEqual(voice.fromSyx([voice.toSyx(v, ctx)]), v);
  const c = initConfig(); assert.deepEqual(config.fromSyx([config.toSyx(c, ctx)]), c);
  const s = system.init(); writeParam(s, P(SYSTEM, 'tune'), -20); writeParam(s, P(SYSTEM, 'level'), 90); assert.deepEqual(system.fromSyx(system.toSyx(s, ctx)), s);
  assert.deepEqual(system.sendParam(P(SYSTEM, 'tune'), -20, s, ctx), [0xf0, 0x43, 0x75, 0, 0x10, 0x23, 108, 0xf7]);
});

test('FB-01 translators: its own sounds come back whole; DX sounds and configurations become valid', () => {
  for (const d of some(20)) {
    const c = voice.toCommon(d);
    assert.deepEqual(voice.fromCommon(c, voice.init()).data, d);
    // through the 4-operator DX voice and back: everything but the bytes a DX voice has no place for
    const back = fromVced(toVced(d), initVoice());
    const same = ['alg', 'fb', 'lfw', 'pms', 'ams', 'mono', 'bend', ...[1, 2, 3, 4].flatMap((o) => ['mul', 'dt2', 'ar', 'd1r', 'd2r', 'sl', 'krs', 'vel'].map((k) => `op${o}_${k}`))];
    for (const k of same) assert.equal(readParam(back, P(VOICE, k)), readParam(d, P(VOICE, k)), k);
    const dx = dx100.objects[0].fromCommon(c, dx100.objects[0].init()).data;
    assert.equal(dx[52], d[0x0c] & 7, 'the algorithm on a DX100');
  }
  for (let out = 0; out < 100; out++) assert.equal(tlToOut(outToTl(out)), out);
  for (const src of [dx100, dx7]) {
    const o = src.objects[0]; const r = voice.fromCommon(o.toCommon(o.init()), voice.init());
    valid(VOICE, r.data); assert.ok(r.report.mapped.length + r.report.approximated.length);
  }
  const bare = voice.toCommon(some(1)[0]); delete bare.extra; valid(VOICE, voice.fromCommon(bare, voice.init()).data);
  const c = initConfig(); c[instAt(0)] = 4; c[instAt(1)] = 4; assert.deepEqual(config.fromCommon(config.toCommon(c), config.init()).data, c);
  const r = config.fromCommon({ kind: 'performance', parts: Array.from({ length: 10 }, (_, i) => ({ on: true, channel: i, level: 0.5, pan: i % 3 - 1, transpose: 7, low: 30, high: 90 })) }, config.init());
  valid(CONFIG, r.data); assert.equal(r.data[instAt(7)], 1); assert.ok(r.report.dropped.length);
});
