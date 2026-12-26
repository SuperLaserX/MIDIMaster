// Deckard's Dream: messages, parameters, the demo unit, dumps, files and translator. The unit's own program:
// black-corporation-deckards-dream-emu.test.js.
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import def, { applyController, _test } from '../js/devices/defs/black-corporation-deckards-dream.js';
import * as X from '../js/devices/defs/black-corporation-dd-codec.js';
import * as P from '../js/devices/defs/black-corporation-dd-params.js';
import { toCommon, fromCommon, FAMILY } from '../js/devices/defs/black-corporation-dd-translate.js';
import { simulate, demoProgram } from '../js/devices/defs/black-corporation-dd-sim.js';
import { isTuning, decodeTuning, tuningName } from '../js/devices/defs/oberheim-ob6-tuning.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const obj = (k) => def.objects.find((o) => o.key === k);
const same = (a, b, what) => assert.deepEqual(Array.from(a), Array.from(b), what);
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const by = new Map(P.PARAMS.map((p) => [p.key, p]));
const seen = (p, d) => ({ ...p, ...(p.dynamic?.(d, {}) ?? {}) });
const values = (p) => (p.options ? p.options.map((o) => o[0]) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i));
afterEach(() => { X.unit.model = X.MK2; });

/** The demo unit behind the app's own message queue. */
function demo(model = X.MK2) {
  const sim = simulate(model); const heard = { sysex: new Set(), midi: new Set() }; const sent = [];
  const transport = {
    output: { name: 'Deckard\'s Dream' }, input: { name: 'Deckard\'s Dream' }, connected: true,
    on: (ev, f) => { heard[ev]?.add(f); return () => heard[ev]?.delete(f); },
    send: (raw, at) => { sent.push([raw, at]); for (const r of sim.handle(Uint8Array.from(raw)) || []) setTimeout(() => { for (const f of heard.sysex) f(Uint8Array.from(r)); }, 1); },
  };
  const client = new DeviceClient(transport, { deviceId: 0, minGap: 0, timeout: 300, bytesPerSecond: 1e6, replyBps: 1e6 }, { deviceName: 'Deckard\'s Dream' });
  client.gapAfterFn = (b) => Math.min(3, def.gapAfter(b));
  const g = { connected: true, objectData: {}, client, transport, can: () => true, emit() {} };
  const ctx = { channel: 0, data: g.objectData, loaded: new Set() }; g.ctx = ctx;
  def.status(g);
  const send = (o) => { for (const m of list(o)) { if (client.pending) client.send(Uint8Array.from(m)); else transport.send(Uint8Array.from(m)); } };
  const api = { g, ctx, data: X.initProgram(), send, setData: (d) => { api.data = d; }, toast() {} };
  const idle = async () => { while (client.pending || client.running) await new Promise((r) => { setTimeout(r, 2); }); };
  return { sim, g, ctx, api, send, sent, heard, idle };
}

test('every byte of a program has a parameter, every value a text, and is read back as set', () => {
  assert.equal(new Set(P.PARAMS.map((p) => p.key)).size, P.PARAMS.length);
  const used = new Set(P.PARAMS.map((p) => p.place)); used.add(X.PORTAMENTO_SWITCH);
  same(Array.from({ length: X.PROGRAM }, (_, i) => i).filter((i) => !used.has(i)), [67, 68, 69, 70, 71], 'the five places of panel buttons');
  const keys = new Set(P.LAYOUT.flatMap((c) => c.rows?.flatMap((r) => r.keys) ?? [])); for (const k of keys) assert.ok(by.has(k), k);
  for (const p of P.PARAMS) {
    const d = X.initProgram(); const texts = new Set();
    for (const v of values(p)) { writeParam(d, seen(p, d), v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); const t = formatParam(seen(p, d), v); assert.ok(t && !/undefined|NaN/.test(t), `${p.key} ${v}: ${t}`); texts.add(t); }
    assert.ok(texts.size > 1);
  }
  // a value left alone keeps its last bit
  const d = new Uint8Array(X.PROGRAM).fill(255); writeParam(d, by.get('l1.lpf'), 127); assert.equal(d[6], 255);
  const t = (key, v) => { const e = X.initProgram(); return formatParam(seen(by.get(key), e), v); };
  assert.equal(t('l1.feet', 101), '8\''); assert.equal(t('mix', 64), 'I + II'); assert.equal(t('coarse', 64), '0.00 st'); assert.equal(t('lfo.vco', 127), '0');
});

test('messages: both forms, and a stranger\'s are not taken for them', () => {
  const d = Uint8Array.from({ length: X.PROGRAM }, (_, i) => (i * 37) & 255);
  for (const [model, length] of [[X.MK2, 205], [X.MK1, 202]]) {
    const m = X.store(model, 8, 127, d); assert.equal(m.length, length);
    assert.deepEqual(X.programIn(Uint8Array.from(m)), { model, bank: 8, number: 127, data: d });
    assert.ok(def.recognise(m) && def.isOwn(m)); assert.match(def.describe(m), /program Bank 9, 128/);
    assert.equal(X.programIn(m.slice(0, -3).concat(0xf7)), null);
  }
  for (const m of [[0xf0, 0x01, 0x32, 0x05, 0xf7], [0xf0, 0x01, 0x13, 0, 0, 0xf7]]) assert.ok(!def.isOwn(m) && !def.isRequest(m) && !def.recognise(m), 'F0 01 is Sequential\'s number');
  assert.ok(def.isRequest(X.M.request(X.MK2, 0, 0)));
  // nothing the editor builds is the unit's update command
  const all = [...def.fullDump.flatMap((s) => list(s.bytes())), ...def.requests.flatMap((r) => list(r.bytes()))];
  for (const m of all) assert.ok([0x13, 0x15, 0x32].includes(m[5]), m.join(' '));
});

test('the model is found by its own answer; live changes, the glide switch after a program of the same position', async () => {
  for (const model of [X.MK2, X.MK1]) {
    const { sim, g, ctx, api, send, idle } = demo(model);
    await def.connectTasks[0].run(api); assert.equal(X.unit.model, model); assert.equal(X.unit.version, model === X.MK1 ? '1.5.0' : '2.3.0');
    const p = obj('program'); const d = Uint8Array.from(sim.state.playing);
    for (const q of P.PARAMS) {
      if (q.place >= X.SLIDERS) continue;
      const v = q.options ? q.options.at(-1)[0] : 37; writeParam(d, q, v); send(p.sendParam(q, v, d, ctx)); await idle(); // eslint-disable-line no-await-in-loop
      assert.equal(readParam(sim.state.playing, q), v, q.key);
    }
    await p.slots.play(api, 0, 0); await idle(); // the unit has heard Glissando; this program has it off
    assert.equal(X.glideOf(sim.state.playing), 1);
    const e = Uint8Array.from(sim.state.playing); writeParam(e, by.get('glide'), 2); send(p.sendParam(by.get('glide'), 2, e, ctx)); await idle();
    assert.equal(X.glideOf(sim.state.playing), 2);
    send(p.sendAll.build(demoProgram(3, 9), ctx)); await idle();
    for (const q of P.PARAMS) if (q.place < X.SLIDERS) assert.equal(readParam(sim.state.playing, q), readParam(demoProgram(3, 9), q), q.key);
    assert.equal(p.sendParam(by.get('attackMax'), 3, d, ctx), null); same(p.sendParam(by.get('mode'), 0, d, ctx), [0xb0, 126, 0]);
    g.client.cancelAll();
  }
});

test('programs: read, play, store and check, the factory bank left alone', async () => {
  const { sim, api, send, ctx, idle } = demo();
  const s = obj('program').slots; const d = await s.fetch(api, 4, 20); same(d, demoProgram(4, 20)); assert.deepEqual([sim.state.bank, sim.state.number], [4, 20]);
  d[98 - 1] = 1; d[6] = 77; send(s.store(4, 20, ctx, d)); await idle(); assert.equal(await s.stored(api, 4, 20, d), true); assert.equal(await s.stored(api, 4, 21, d), false);
  assert.equal(s.writable(9), false); same(s.store(9, 0, ctx, d), []); assert.equal(def.gapAfter(X.store(X.MK2, 0, 0, d)), 600);
  same(obj('program').fromSyx([Uint8Array.from(obj('program').toSyx(d))]), d);
});

test('the unit\'s sliders move the editor\'s', async () => {
  const { g, heard } = demo(); const d = X.initProgram(); g.objectData.program = d;
  for (const f of heard.midi) { f(Uint8Array.of(0xb0, 51, 99)); f(Uint8Array.of(0xb0, 71, 127)); f(Uint8Array.of(0xb1, 51, 1)); f(Uint8Array.of(0xb0, 39, 127)); }
  assert.equal(d[9], 198); assert.equal(d[75], 254, 'the MK2 sends 71 for Saw II'); assert.equal(X.glideOf(d), 2);
  X.unit.model = X.MK1; applyController(d, 71, 0); assert.equal(d[75], 0); applyController(d, 70, 0); assert.equal(d[76], 0);
  await new Promise((r) => { setTimeout(r, 100); });
});

test('microtuning: one key of the tuning that plays', async () => {
  const { sim, api, send, idle } = demo(); const t = obj('tuning'); const act = t.actions.find((a) => a.label === 'Tune one key...');
  const before = Uint8Array.from(sim.state.tuning); let data = t.init(); const sent = [];
  const page = { ...api, data, setData: (d) => { data = d; }, send: (m) => { sent.push(m); return send(m); } };
  await act.run({ ...page, form: async () => ({ key: '60', note: '61', cents: '-50' }) }); await idle();
  same(sent[0], [0xf0, 0x7f, 0, 8, 2, 0, 1, 60, 60, 64, 0, 0xf7]);
  before.set([60, 64, 0], 17 + 180); same(sim.state.tuning, before); same(data.subarray(197, 200), [60, 64, 0]);
  await act.run({ ...page, form: async () => ({ key: '0', note: '', cents: '-20' }) }); same(sent[1].slice(7, 11), [0, 0, 0, 0]);
  await act.run({ ...page, form: async () => null }); assert.equal(sent.length, 2);
});

test('microtuning: sent whole, saved tunings read, the last eight keys left out', async () => {
  const { sim, api, send, ctx, idle } = demo(); const t = obj('tuning');
  assert.equal(t.params.length, 120); const d = t.init(); const p = t.params[60]; writeParam(d, p, readParam(d, p) + 4096);
  send(t.sendParam(p, 0, d, ctx)); await idle(); same(sim.state.tuning, d); assert.equal(sim.state.micro, 1);
  assert.equal(await t.slots.fetchName(api, 0, 0), 'Demo tuning'); assert.equal(await t.slots.fetchName(api, 0, 1), '(empty)'); assert.equal(tuningName(await t.slots.fetch(api, 0, 0)), 'Demo tuning'); await assert.rejects(async () => t.slots.fetch(api, 0, 3), /empty/);
  const u = await obj('unit').fetch({ ...api, data: P.initUnit() }); assert.equal(u[P.UNIT.tuning], 1);
  const c = t.toCommon(d); assert.equal(c.extra.family, FAMILY); same(t.fromCommon(c).data.subarray(1), d.subarray(1)); same(t.fromCommon({ ...c, extra: {} }).data.subarray(17), d.subarray(17));
});

test('dump by bank, files, Head Library items', async () => {
  const { sim } = demo(); const entries = new Set(def.fullDump.map((s) => s.entry)); same([...entries], [...Array.from({ length: 9 }, (_, i) => `Bank ${i + 1}`), 'Factory', 'Tunings']);
  const msgs = def.fullDump.filter((s) => s.entry === 'Bank 2' || s.entry === 'Tunings').flatMap((s) => (sim.handle(Uint8Array.from(s.bytes())) || []).map((m) => { assert.ok(s.accept(Uint8Array.from(m))); return Uint8Array.from(m); }));
  const items = def.libraryItems(msgs); assert.equal(items.length, 129); assert.equal(items[5].label, 'Bank 2, 6'); same(items[5].data, demoProgram(1, 5)); assert.ok(isTuning(items[128].msgs[0])); assert.ok(decodeTuning(items[128].msgs[0]));
  X.unit.model = X.MK1; assert.equal(def.libraryItems(msgs)[0].msgs[0].length, 202, 'sent back in the form of the unit connected'); X.unit.model = X.MK2;
  same(def.libraryItems([Uint8Array.from(X.store(X.MK2, 9, 0, demoProgram(0, 1)))])[0].msgs, [], 'the factory bank is not written');
  const file = new Uint8Array(X.BANK_FILE); for (let i = 0; i < 128; i++) file.set(demoProgram(2, i), i * X.PROGRAM);
  const read = def.readFile('dd_bank_3.p', file); assert.equal(read.length, 128); assert.equal(read[127].label, 'Bank 3, 128'); same(read[7].data, demoProgram(2, 7));
  assert.equal(def.readFile('dd_bank_3.p', file.subarray(1)), null); assert.equal(def.readFile('other.p', file), null);
});

test('translator: the whole program back, a sound from elsewhere', () => {
  for (let k = 0; k < 40; k++) { const d = demoProgram(k % 9, k * 3); same(fromCommon(toCommon(d)).data, d); const c = toCommon(d); delete c.extra; const e = fromCommon(c).data; assert.equal(readParam(e, by.get('l1.lpf')), readParam(d, by.get('l1.lpf'))); assert.equal(readParam(e, by.get('l2.feet')), readParam(d, by.get('l2.feet')), `${k}`); }
  const { data, report } = fromCommon({ model: 1, kind: 'patch', voice: { mode: 'legato', portamento: { on: true, time: 0.5 }, bendUp: 12 }, osc: [{ on: true, wave: 'square', coarse: -12, fine: 0, level: 1 }, { on: true, wave: 'saw', coarse: -12, fine: 12, level: 0.5 }, { on: true, wave: 'triangle', level: 1 }],
    filter: { type: 'lpf', slope: 24, cutoff: 0.5, resonance: 0.25, envDepth: 0.5, env: { attack: 0, decay: 0.5, sustain: 0.5, release: 0.2 } }, amp: { env: { attack: 0.1, decay: 0.2, sustain: 0.8, release: 0.3 } }, lfo: [{ wave: 'saw', rate: 0.5 }], pitch: { lfo1: 0.1 }, effects: { reverb: { type: 'reverb', level: 0.5 } } });
  const get = (k) => readParam(data, by.get(k));
  assert.equal(get('l1.feet'), 127); assert.equal(get('l1.square'), 1); assert.equal(get('l1.saw'), 0); assert.equal(get('l2.saw'), 1); assert.ok(Math.abs(X.detune(data[79]) - 0.12) < 0.01);
  assert.equal(get('mode'), 0); assert.equal(get('monoMode'), 0); assert.equal(get('glide'), 0); assert.equal(get('bendRange'), 12); assert.equal(get('l1.s'), 102); assert.equal(get('lfo.wave'), 76);
  assert.ok(report.dropped.some((x) => /reverb/.test(x)) && report.dropped.some((x) => /oscillators 3/.test(x)) && report.approximated.some((x) => /24 dB/.test(x)));
});

test('connection: what each one carries', () => {
  const l = def.link({ output: 'Deckard\'s Dream', input: 'Deckard\'s Dream' }); assert.ok(l.can.includes('reply') && l.can.includes('sysex'));
  const m = def.link({ output: 'MIDI (interface)', input: 'MIDI (interface)' }); assert.ok(!m.can.includes('sysex') && !m.can.includes('reply') && m.can.includes('cc'));
  assert.equal(_test.live(by.get('l2.saw'), 1, X.initProgram(), { channel: 2 })[1], 70); X.unit.model = X.MK1; assert.equal(_test.live(by.get('l2.saw'), 1, X.initProgram(), { channel: 2 })[1], 71);
});
