// Analog Heat: bytes, controls, the demo unit, presets over USB, dumps, files, translator. The unit's own OS: elektron-analog-heat-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asContext } from './helpers/context.js';
import def, { itemsIn, sendQuestion, _test } from '../js/devices/defs/elektron-analog-heat.js';
import * as M from '../js/devices/defs/elektron-heat-data.js';
import { toCommon, fromCommon, circuitFor } from '../js/devices/defs/elektron-heat-translate.js';
import { demoSound } from '../js/devices/defs/elektron-heat-sim.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const [sound, settings] = def.objects, same = (a, b, what) => assert.deepEqual(Array.from(a), Array.from(b), what), list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
function demo({ usb = true } = {}) {
  const sim = def.simulate({ usb }), heard = { sysex: new Set(), midi: new Set() }, out = [], drawn = [];
  const answer = (r) => { for (const f of [...heard[r[0] === 0xf0 ? 'sysex' : 'midi']]) f(Uint8Array.from(r)); };
  const transport = { output: { name: 'MIDI' }, input: { name: 'MIDI' }, connected: true, on: (ev, f) => { heard[ev]?.add(f); return () => heard[ev]?.delete(f); },
    send: (raw) => { out.push(Uint8Array.from(raw)); const back = sim.handle(Uint8Array.from(raw)) || []; if (back.length) setTimeout(() => back.forEach(answer), 1); } };
  const client = new DeviceClient(transport, { deviceId: 0, minGap: 0, timeout: 100, bytesPerSecond: 1e6, replyBps: 1e6 }, { deviceName: 'Analog Heat' }); client.gapAfterFn = () => 0;
  const g = asContext({ objectData: { sound: M.initSound(), global: M.initSettings() }, client, transport, can: (w) => usb || w !== 'reply', emit: (e, k) => drawn.push([e, k]), names: new Map(), setSlotName: (_k, _b, i, n) => g.names.set(i + 1, n), toast: () => {} });
  const ctx = { channel: 0, data: g.objectData, loaded: new Set(), names: {}, link: { can: usb ? ['reply'] : [] } }; g.ctx = ctx;
  const api = { g, ctx, data: g.objectData.sound, setData: (d) => { api.data = d; }, toasts: [], asked: [], toast: (t) => api.toasts.push(t), confirm: async (_t, q) => { api.asked.push(q); return true; }, form: async () => api.next };
  return { sim, g, ctx, api, out, answer, drawn, send: (o) => { for (const m of list(o)) transport.send(m); } };
}

test('every value has one control, every control a text, and is read back as set', () => {
  for (const obj of def.objects) {
    assert.equal(new Set(obj.params.map((p) => p.key)).size, obj.params.length);
    for (const c of obj.layout) assert.ok(obj.params.some((p) => p.group === c.group), c.group);
    for (const p of obj.params) {
      assert.ok(obj.layout.some((c) => c.group === p.group), p.group); const d = obj.init(), step = Math.max(1, Math.floor((p.max - p.min) / 997));
      for (let v = p.min; v <= p.max; v += step) {
        if (p.options && !p.options.some(([o]) => o === v)) continue;
        writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); const t = formatParam(p, v); assert.ok(t && !/undefined|NaN/.test(t), `${p.key} ${v}: ${t}`);
        if (p.parse && step === 1) assert.equal(p.parse(t), v, `${p.key} ${v}: ${t}`);
      }
    }
  }
  const shown = new Set(sound.params.map((p) => p.value.key)); assert.deepEqual(M.VALUES.filter((x) => !shown.has(x.key)), []);
  const set = new Set(settings.params.map((p) => p.offset)); assert.deepEqual(M.SETTINGS.filter((x) => !set.has(x.at)), []);
});
test('the texts of the display', () => {
  const t = (key, v) => formatParam(sound.params.find((p) => p.key === key), v), s = (key, v) => formatParam(settings.params.find((p) => p.key === key), v);
  assert.deepEqual([t('drive', 0), t('drive', 8192), t('drive', 16256), t('mix', 0), t('volume', 100), t('envDepth1', 8192), t('envSens', 41), t('eqLow', 0)], ['0.00', '64.00', '127.00', '-64.00', '100', '0.00', '+61.5', '-64.00']);
  assert.deepEqual([s('tempo', 14400), s('cvMaxA', 5000), s('slot', -1), s('slot', 4), s('channel', -1), s('fxToUsb', 5)], ['120.0', '5.000 V', '---', '005', 'OFF', '+30dB']);
});
test('messages: what the unit refuses is refused here', () => {
  const d = demoSound(3), m = M.slotDump(7, d); assert.equal(M.parse(m).slot, 7); same(M.parse(m).data, d); assert.equal(m.length, 178);
  for (const i of [1, 4, 5, 7, 20, 100, m.length - 5, m.length - 2]) { const x = Uint8Array.from(m); x[i] ^= 1; assert.equal(M.parse(x), null, `byte ${i}`); }
  const wild = new Uint8Array(M.SOUND_SIZE).fill(255), safe = M.parse(M.editDump(wild)).data; for (const x of M.VALUES) assert.equal(M.legal(x, M.raw(safe, x)), M.raw(safe, x), x.key);
});
test('every control on the demo unit: controllers where they are exact, else the whole preset', () => {
  const { sim, send, ctx } = demo(), d = M.initSound(); send(sound.sendAll.build(d));
  for (const p of sound.params) for (const v of p.options ? p.options.map(([o]) => o) : [p.max, p.min, Math.floor(p.max / 3)]) { writeParam(d, p, v); send(sound.sendParam(p, v, d, ctx)); for (const x of M.VALUES) assert.equal(M.raw(sim.state.edit, x), M.raw(d, x), `${p.key} ${v}: ${x.key}`); }
});
test('the list of presets: names, read, store, 128, arrange', async () => {
  const { sim, g, api, ctx } = demo(), names = new Map(); await sound.slots.scanBank({ g }, 0, (i, n) => names.set(i, n));
  assert.equal(names.size, 128); assert.equal(names.get(4), 'DEMO 005'); assert.equal(names.get(60), '');
  same(await sound.slots.fetch({ g }, 0, 4), demoSound(5)); same(sim.state.edit, demoSound(5)); await assert.rejects(sound.slots.fetch({ g }, 0, 60), /061 is empty/);
  sim.state.slots.set(127, demoSound(77)); for (const m of sound.slots.store(0, 127, ctx, demoSound(50))) await g.client.send(m);
  same(sim.state.slots.get(128), demoSound(50)); same(sim.state.slots.get(127), demoSound(77)); assert.ok(await sound.slots.stored({ g }, 0, 127, demoSound(50))); assert.equal(await sound.slots.stored({ g }, 0, 127, demoSound(51)), false);
  assert.throws(() => sound.slots.store(0, 127, demo({ usb: false }).ctx, demoSound(1)), /USB/);
  api.next = { from: '1', what: 'copy', to: '2' }; await _test.arrange(api); same(sim.state.slots.get(2), demoSound(1)); assert.match(api.asked.pop(), /replaces 002 DEMO 002/); assert.equal(g.names.get(2), 'DEMO 001');
  api.next = { from: '1', what: 'clear', to: '2' }; await _test.arrange(api); assert.ok(!sim.state.slots.has(1)); assert.match(api.asked.pop(), /001 DEMO 001 is lost/);
  await sound.actions[1].run(api); assert.ok(sim.state.slots.has(1));
  assert.equal(sound.slots.storeQuestion(0, 4, { names: { sound: new Map([['0:4', 'DEMO 005']]) } }), 'Replace preset 005 (DEMO 005) in the unit?');
});
test('without USB: a clear reason, and no reading', async () => {
  const { g } = demo({ usb: false }); await assert.rejects(_test.readList(g), /USB port/); assert.throws(() => def.completeDump(g), /USB port/); assert.ok(await sound.slots.stored({ g }, 0, 3, demoSound(1)));
  assert.equal(def.link({ input: 'Elektron Analog Heat MKII', output: 'Elektron Analog Heat MKII' }).key, 'usb'); assert.equal(def.link({ input: 'MIDI 1', output: 'MIDI 1' }).key, 'din');
});
test('a dump and its files: preset 128 comes first and goes back to 128', async () => {
  const { sim, g } = demo(); sim.state.slots.set(127, demoSound(77)); sim.state.slots.set(128, demoSound(78)); const msgs = [];
  for (const s of await _test.dumpSpec(g).plan()) { const b = await s.read(); let a = 0; b.forEach((v, i) => { if (v === 0xf7) { msgs.push(b.slice(a, i + 1)); a = i + 1; } }); }
  const was = new Map(sim.state.slots); sim.state.slots.clear(); for (const m of msgs) { assert.ok(def.recognise(m)); await g.client.send(m); } assert.equal(sim.state.slots.size, 26); for (const [n, d] of was) same(sim.state.slots.get(n), d);
  const items = def.libraryItems([...msgs, M.settingsDump(M.initSettings())]); assert.equal(items.length, 27); assert.equal(items[0].label, 'Preset 128'); assert.equal(items.at(-1).object, 'global'); assert.equal(itemsIn(msgs).length, 26);
  assert.match(sendQuestion(msgs).text, /26 presets, 001 to 128/); assert.match(sendQuestion(msgs).more, /127/); assert.equal(sendQuestion([M.editDump(demoSound(1))]), null);
});
test('settings: read when the unit sends them, sent whole', async () => {
  const { sim, g, answer, send, ctx } = demo(), p = settings.fetch({ g }); answer(M.settingsDump(sim.state.settings)); same(await p, sim.state.settings);
  const d = M.initSettings(); M.setUnitName(d, 'STUDIO HEAT'); writeParam(d, settings.params.find((x) => x.key === 'tempo'), 15000); send(settings.sendAll.build(d)); same(sim.state.settings, d);
  assert.match(settings.sendAll.question(d, ctx), /did not come from your unit/); assert.equal(M.unitName((await _test.rpc(g, M.OP.ping), sim.state.settings)), 'STUDIO HEAT');
});
test('the knobs of the unit, as controllers and as NRPN; another channel is not ours', () => {
  const { g } = demo(), d = g.objectData.sound, at = (k) => M.raw(d, M.valueOf(k));
  for (const m of [[0xb0, 12, 0x41], [0xb0, 37, 1]]) _test.take(g, m); assert.equal(at('drive'), 0x4102);
  _test.take(g, [0xb1, 12, 5]); assert.equal(at('drive'), 0x4102); const wet = at('wet');
  for (const m of [[0xb0, 99, 0], [0xb0, 98, 12], [0xb0, 6, 0x22], [0xb0, 38, 4]]) _test.take(g, m); assert.equal(at('drive'), 0x2208); assert.equal(at('wet'), wet);
});
test('the translator: its own preset exactly, another unit by its distortion', () => {
  const d = demoSound(8); same(fromCommon(toCommon(d)).data, d);
  const r = fromCommon({ kind: 'effect', name: 'LEAD', effects: { distortion: { type: 'Muff Fuzz', drive: 1, level: 0.5 }, reverb: { level: 1 } } }); assert.equal(M.raw(r.data, M.valueOf('circuit')) >> 8, 6); assert.equal(M.raw(r.data, M.valueOf('drive')), 0x7f00); assert.match(r.report.dropped.join(), /Reverb/);
  assert.deepEqual(['OD-1', 'Overdrive', 'Clean Boost', 'Metal', 'Distortion', undefined].map(circuitFor), [3, 3, 0, 7, 5, 5]);
  assert.match(fromCommon({ kind: 'effect', effects: {} }, d).report.dropped.join(), /No distortion/);
});
test('nothing of the blocked kind is in the editor', () => { for (const op of Object.values(M.OP)) assert.ok(op < 0x50 || op > 0x52); assert.ok(def.unitSetup.length); });
