// E-mu Proteus/1 and /2: messages, the demo unit, names, the translator. The checks through the units' own OS are in
// emu-proteus1-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import one from '../js/devices/defs/emu-proteus1.js';
import two from '../js/devices/defs/emu-proteus2.js';
import { pairsOf, presetNumber, masterFrom, readLayout, readNames, CMD } from '../js/devices/defs/emu-proteus-common.js';
import * as P from '../js/devices/defs/emu-proteus-params.js';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';

const { isPreset, isProteus, presetData, presetMessage, message } = one._codec;
const obj = (def, key) => def.objects.find((o) => o.key === key);
const param = (o, num) => o.params.find((p) => p.num === num);
const ctx = (more) => ({ channel: 0, deviceId: 2, settings: {}, names: {}, data: {}, loaded: new Set(), ...more });

test('a preset travels as 128 values of two bytes and a sum', () => {
  const o = obj(one, 'preset'), d = o.init();
  writeParam(d, param(o, 25), -12); writeParam(d, param(o, 12), P.OFF);
  P.setPresetName(d, 'Two pianos!!!');
  const m = presetMessage(2, 70, d);
  assert.equal(m.length, 265); assert.deepEqual(Array.from(m.subarray(0, 7)), [0xf0, 0x18, 4, 2, 1, 70, 0]);
  assert.ok(isPreset(m)); assert.equal(presetNumber(m), 70); assert.deepEqual(presetData(m), d);
  assert.equal(P.presetName(d), 'Two pianos!!');
  assert.deepEqual(Array.from(d.subarray(50, 52)), [0x74, 0x7f], '-12 as 14 bits');
  const broken = Uint8Array.from(m); broken[60] ^= 1; assert.ok(!isPreset(broken));
  assert.deepEqual(o.fromSyx([m]), d);
});

test('changes, the whole sound and channel settings as the unit takes them', () => {
  const o = obj(one, 'preset'), d = o.init(), c = ctx();
  assert.deepEqual(Array.from(o.sendParam(param(o, 68), -128, d, c)[0]), [0xf0, 0x18, 4, 2, 3, 68, 0, 0, 0x7f, 0xf7]);
  const all = o.sendAll.build(d, c); assert.ok(all.every((m) => m.length < 512)); assert.equal(all.flatMap(pairsOf).length, 128);
  const m = obj(one, 'master'), md = m.init(); P.setWord(md, P.masterAt(256), 4);
  const vol = m.params.find((p) => p.key === 'c10.257');
  assert.deepEqual(pairsOf(m.sendParam(vol, 99, md, c)[0]), [[256, 9], [257, 99], [256, 4]], 'the channel shown stays');
  P.setWord(md, P.masterAt(257, 9), 99);
  assert.deepEqual(masterFrom(m.sendAll.build(md, c)), md); assert.deepEqual(m.fromSyx(m.toSyx(md, c)), md);
});

test('the demo unit: names, layout, store, program change, tables', () => {
  for (const def of [one, two]) {
    const sim = def.simulate(), say = (cmd, ...x) => sim.handle(message(0, cmd, ...x));
    const l = readLayout(say(CMD.askLayout)[0], say(CMD.askInstruments)[0]);
    assert.deepEqual(l, def._model.layout); assert.equal(readNames(say(CMD.askNames)[0]).length, 192);
    const o = obj(def, 'preset'), d = o.init(); P.setPresetName(d, 'Mine');
    say(CMD.preset, ...presetMessage(0, 64, d).subarray(5, -1)); assert.equal(P.presetName(presetData(say(CMD.askPreset, 64, 0)[0])), 'Mine');
    say(CMD.preset, ...presetMessage(0, 3, d).subarray(5, -1)); assert.notEqual(P.presetName(presetData(say(CMD.askPreset, 3, 0)[0])), 'Mine', 'ROM');
    assert.equal(say(CMD.askPreset, 1, 8).length, 64); assert.deepEqual(sim.handle(message(5, CMD.askLayout)), [], 'another ID');
    sim.handle([0xc0, 64]); assert.equal(P.presetName(sim.state.edit), 'Mine');
    assert.equal(say(CMD.askMaster).length, 3); assert.equal(isProteus(say(CMD.askTuning)[0], CMD.tuning), true);
    assert.equal(def.libraryItems(say(CMD.askPreset, 1, 8), ctx()).length, 64);
  }
});

test('an XR and other sound banks change the lists', () => {
  const o = obj(one, 'preset'), xr = { proteusLayout: { presets: 384, banks: [[0, 125], [3, 70]], list: P.layoutFor(384, one._model.names, [0, 3]).list } }, c = ctx({ settings: xr });
  assert.deepEqual(o.slots.banks(c).map(([, l]) => l), ['000-063 User', '064-127 User', '128-191 User', '192-255 User', '256-319 ROM', '320-383 ROM']);
  assert.deepEqual([0, 3, 4].map((b) => o.slots.writable(b, c)), [true, true, false]); assert.deepEqual([0, 1, 2].map((b) => o.slots.writable(b, ctx())), [false, true, false]);
  const list = param(o, P.P.pri).dynamic(o.init(), c).options; assert.equal(list.length, 196); assert.deepEqual(list[126], [769, 'I126 Rock Organ1']);
  assert.equal(param(o, 12).dynamic(o.init(), c).options.length, 385);
  assert.deepEqual(param(obj(two, 'preset'), P.P.pri).options[15], [513, 'I015 Solo Cello'], 'the /2 numbers its banks in its own order');
});

test('only what counts is shown', () => {
  const o = obj(one, 'preset'), d = o.init(), hidden = (n) => !!param(o, n).dynamic?.(d, ctx()).hidden;
  assert.ok(hidden(P.P.sec + P.I.volume)); writeParam(d, param(o, P.P.sec), 9); assert.ok(!hidden(P.P.sec + P.I.volume));
  assert.ok(hidden(61) && hidden(63) && hidden(16)); writeParam(d, param(o, 59), 2); assert.ok(hidden(61) && !hidden(63) && !hidden(60));
  assert.equal(formatParam(param(o, 63), 64), '064 (E3)');
});

test('the translator: both ways, the other model, other makers\' sounds', () => {
  const o = obj(one, 'preset'), q = obj(two, 'preset'), d = o.init(), put = (n, v) => writeParam(d, param(o, n), v);
  P.setPresetName(d, 'Pad'); put(23, 5); put(41, 9); put(43, 12); put(37, 1); put(32, 50); put(36, 40); put(68, 30); put(99, 7); put(107, 1); put(39, 1);
  const c = o.toCommon(d);
  assert.deepEqual(c.osc.map((x) => [x.on, x.wave, x.coarse]), [[true, 'rom:Strings', 0], [true, 'rom:Voices', 12]]);
  assert.ok(Math.abs(c.pitch.lfo1 - 30 / 127) < 0.01 && Math.abs(c.amp.env.attack - 50 / 99) < 0.01);
  assert.deepEqual(o.fromCommon(c, o.init()).data, d, 'the same unit: every value');
  const to2 = q.fromCommon(c, q.init()); assert.ok(P.word(to2.data, 23) > 255); assert.equal(P.word(to2.data, 39), 8); assert.ok(to2.report.approximated.length);
  const bare = { ...c, extra: undefined }, back = o.fromCommon(bare, o.init()); assert.deepEqual([23, 41, 43, 32, 36, 37].map((n) => P.word(back.data, n)), [5, 9, 12, 50, 40, 1]);
  const synth = q.fromCommon({ model: 1, kind: 'patch', name: 'Lead', osc: [{ wave: 'saw' }, { wave: 'square', coarse: -12 }], filter: { cutoff: 0.4 }, amp: { env: { attack: 0, decay: 0.3, sustain: 0.5, release: 0.2 } } }, q.init());
  assert.deepEqual([23, 41].map((n) => P.instrumentName(two._model.layout, P.word(synth.data, n))), ['Sawtooth', 'Square Wave']); assert.ok(synth.report.dropped.some((x) => /Filter/.test(x)));
  const kit = o.fromCommon({ model: 1, kind: 'rhythm', name: 'Kit', notes: [] }, o.init()); assert.equal(P.instrumentName(one._model.layout, P.word(kit.data, 23)), 'Standard 1');
  for (const p of o.params) { const v = readParam(back.data, p); const lim = p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max; assert.ok(lim, p.key); }
});

test('connecting: what the unit holds; software without the question', async () => {
  for (const old of [false, true]) {
    const sim = one.simulate(), settings = {}, names = new Map();
    const ask = (b) => { const r = old && b[4] > 0x0b ? [] : sim.handle(b); return old && b[4] === CMD.askVersion ? [message(0, CMD.version, 1, 50, 48, 51)] : r; };
    const api = { ctx: ctx({ deviceId: 0, settings }), g: { emit() {}, setSlotName: (k, b, i, n) => names.set(`${b}:${i}`, n), host: { device: { update: (x) => Object.assign(settings, x) } },
      client: { request: async (b, o) => { const r = ask(b); if (o.collect) { const l = r.filter((m) => o.collect(m, m)); assert.ok(o.complete(l)); return { messages: l }; } const m = r.find((x) => o.match(x, x)); if (!m) throw new Error('no reply'); return m; } } } };
    await one.connectTasks[0].run(api);
    assert.equal(settings.proteusLayout.presets, old ? 384 : 192); assert.equal(names.size, old ? 0 : 192); assert.equal(one.fullDump.length, old ? 9 : 6);
    const seen = []; await obj(one, 'preset').slots.scanBank(api, 1, (i, n) => { seen[i] = n; }); assert.equal(seen.length, 64); assert.ok(seen.every(Boolean));
  }
});
