// MEGAfm: bytes, controls, the demo unit, storing, dumps, files, translator. The unit's own firmware: twisted-electrons-megafm-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { soundMessages, sendQuestion, _test } from '../js/devices/defs/twisted-electrons-megafm.js';
import * as M from '../js/devices/defs/twisted-electrons-megafm-data.js';
import * as P from '../js/devices/defs/twisted-electrons-megafm-params.js';
import { toCommon, fromCommon, toVced, fromVced } from '../js/devices/defs/twisted-electrons-megafm-translate.js';
import { demoSound } from '../js/devices/defs/twisted-electrons-megafm-sim.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const [sound, half, global] = def.objects;
const { AT } = M;
const same = (a, b, what) => assert.deepEqual(Array.from(a), Array.from(b), what);
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const seen = (p, d, ctx = {}) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });

/** The demo unit behind the app's own message queue. */
function demo() {
  const sim = def.simulate(), heard = { sysex: new Set(), midi: new Set() };
  const transport = {
    output: { name: 'MIDI' }, input: { name: 'MIDI' }, connected: true, on: (ev, f) => { heard[ev]?.add(f); return () => heard[ev]?.delete(f); },
    send: (raw) => { for (const r of sim.handle(Uint8Array.from(raw)) || []) setTimeout(() => { for (const f of heard[r[0] === 0xf0 ? 'sysex' : 'midi']) f(Uint8Array.from(r)); }, 1); },
  };
  const client = new DeviceClient(transport, { deviceId: 0, minGap: 0, timeout: 300, bytesPerSecond: 1e6, replyBps: 1e6 }, { deviceName: 'MEGAfm' });
  client.gapAfterFn = () => 0;
  const g = { objectData: { sound: M.initSound(), global: M.initSettings() }, client, transport, can: () => true, emit() {} };
  const ctx = { channel: 0, data: g.objectData, loaded: new Set() }; g.ctx = ctx; def.status(g);
  const send = (o) => { for (const m of list(o)) transport.send(m); };
  const api = { g, ctx, send, setData: (d) => { api.data = d; }, toasts: [], toast: (t) => api.toasts.push(t), confirm: async () => true };
  return { sim, g, ctx, api, send, heard };
}

test('every byte of a sound has a control, every value a text, and is read back as set', () => {
  for (const [ps, layout, init] of [[P.SOUND, P.LAYOUT, M.initSound], [P.SETTINGS, P.SETTINGS_LAYOUT, M.initSettings]]) {
    const by = new Map(ps.map((p) => [p.key, p])); assert.equal(by.size, ps.length);
    for (const c of layout) { assert.ok(ps.some((p) => p.group === c.group), c.group); for (const k of c.rows?.flatMap((r) => r.keys) ?? []) assert.ok(by.has(k), k); }
    for (const p of ps) {
      assert.ok(layout.some((c) => c.group === p.group), p.group);
      const d = init(); d[M.VERSION_AT] = 5;
      for (let v = p.min; v <= p.max; v++) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); const t = formatParam(seen(p, d), v); assert.ok(t && !/undefined|NaN/.test(t), `${p.key} ${v}: ${t}`); }
    }
  }
  const used = new Set(P.SOUND.map((p) => p.offset)); same(Array.from({ length: M.SOUND_SIZE }, (_, i) => i).filter((i) => !used.has(i)), [44, 45, 92, 99, 106].filter((i) => !used.has(i)));
  assert.equal(P.SOUND.filter((p) => p.section === 'links').length, 135);
});

test('a preset keeps what the unit keeps: 79 bytes, there and back', () => {
  for (let n = 0; n < 40; n++) {
    const d = demoSound(n), raw = M.toRaw(d); assert.equal(raw.length, 79); same(M.toRaw(M.fromRaw(raw), raw), raw); same(M.fromRaw(raw), M.asStored(d)); assert.ok(M.volumeOk(raw));
  }
  const d = M.initSound(); d[AT.volume] = 254; assert.equal(M.toRaw(d)[77], 1); d[AT.volume] = 0; assert.equal(M.toRaw(d)[77], 128);
  const raw = M.toRaw(demoSound(3)); raw[4] &= 0x1f; raw[39] = 0x28; assert.equal(M.fromRaw(raw)[AT.arp], 0); raw[39] = 0x2b; assert.equal(M.fromRaw(raw)[AT.arp], 5); // presets from before 4.0
});

test('a sound as messages: one for a file, short ones for the unit, the settings not among them', () => {
  const d = demoSound(5), one = M.loadMessage(d); same(M.soundOf(M.parse(one)), d); assert.equal(M.parse(one).kind, 'load');
  const parts = soundMessages(d); assert.ok(parts.every((m) => m.length <= 61));
  const e = parts.flatMap((m) => M.parse(m).entries ?? []); assert.deepEqual(e, M.soundEntries(d)); assert.ok(!e.some(([n]) => M.SETTINGS.some((s) => s.n === n)));
  const { sim, send } = demo(); send(parts); same(sim.state.sound, d);
  for (const bad of [one.slice(0, -1), one.map((x, i) => (i === 3 ? 0x45 : x)), Uint8Array.from([...one.slice(0, -2), 0xf7]), Uint8Array.from([...M.HEAD, 0x5b, 17, 0xf7]), Uint8Array.from([0xf0, 0x64, 1, 0, 0xf7])]) assert.equal(M.parse(bad), null);
});

test('live changes, presets and settings on the demo unit', async () => {
  const { sim, g, ctx, api, send } = demo();
  api.data = await sound.fetch({ ...api, data: M.initSound() }); same(api.data, sim.state.sound);
  for (const p of P.SOUND) { const v = readParam(api.data, p) === p.max ? p.min : p.max; writeParam(api.data, p, v); send(sound.sendParam(p, v, api.data, ctx)); }
  same(sim.state.sound, api.data);
  const got = await sound.slots.fetch(api, 2, 57); same(got, sim.get(257)); assert.equal(sim.state.place, 257);
  for (const p of P.SETTINGS) { const d = g.objectData.global; d[M.VERSION_AT] = 5; const v = p.key === 'channel' ? 1 : p.max; writeParam(d, p, v); send(global.sendParam(p, v, d, ctx)); assert.equal(sim.state.settings[p.offset], v, p.key); }
  const s = await global.fetch({ ...api, data: M.initSettings() }); assert.equal(s[M.SETTING.get('priority').at], 2);
  api.data = s; await _test.readToolSettings(api); assert.equal(api.data[M.SETTING.get('bendUp').at], 48); same(api.data.slice(M.VERSION_AT), [5, 3]); assert.deepEqual(api.toasts, []);
  writeParam(sim.state.settings, P.SETTINGS.find((p) => p.key === 'fatMode'), 0); await _test.readToolSettings(api); assert.equal(sim.state.settings[M.SETTING.get('fatMode').at], 0); assert.equal(api.data[M.SETTING.get('fatMode').at], 0);
  sim.state.settings[M.SETTING.get('channel').at] = 3; await _test.readToolSettings(api); assert.match(api.toasts[0], /channel 3/);
  await assert.rejects(global.fetch({ ...api, data: s }), /did not answer/);
});

test('the settings the tool mode holds stay closed until they are read, and on channel 16', () => {
  const p = P.SETTINGS.find((x) => x.key === 'bendUp'), d = M.initSettings();
  assert.equal(p.dynamic(d, {}).hidden, true); d[M.VERSION_AT] = 5; assert.ok(!p.dynamic(d, { channel: 0 }).hidden); assert.ok(!p.dynamic(d, { channel: 0 }).readOnly); assert.equal(p.dynamic(d, { channel: 15 }).readOnly, true);
  assert.ok(!global.sendAll.build(d, { channel: 15 }).some((m) => m[1] === 19 && m[2] === 82)); assert.ok(!global.sendAll.build(d, { channel: 0 }).some((m) => m[0] === 0xbf && m[1] === 15));
});

test('storing: only into the half bank that was read, whole, with the rest as it was', async () => {
  const { sim, g, ctx, api } = demo(); const d = demoSound(123), before = Uint8Array.from(sim.state.sound);
  assert.throws(() => sound.slots.store(3, 61, ctx, d), /Random 50 to 99/);
  half.target.set(7); const mem = await half.fetch({ ...api, data: M.initHalf() }); g.objectData.half = mem; ctx.loaded.add('half'); same(sim.state.sound, before, 'the sound that played is back');
  for (let i = 0; i < 50; i++) same(M.rawAt(mem, i), M.toRaw(sim.get(350 + i)));
  const old = Uint8Array.from(mem), out = sound.slots.store(3, 61, ctx, d); assert.ok(M.isHalf(out)); const sent = M.decodeHalf(out);
  same(M.rawAt(sent, 11), M.toRaw(d, M.rawAt(old, 11))); sent.set(M.rawAt(old, 11), 11 * 79); same(sent, old); assert.match(sound.slots.storeQuestion(3, 61), /Random 50 to 99.*rA.*clock/s);
  assert.throws(() => sound.slots.store(3, 11, ctx, d), /Random 00 to 49/); assert.match(half.note(ctx), /Held: Random 50 to 99/);
  mem[77] = 0; assert.throws(() => half.sendAll.build(mem), /preset 00/); mem[77] = 129; assert.throws(() => M.encodeHalf(mem), /volume/); // the unit would not start with it
  half.receive(M.encodeHalf(M.initHalf()), mem, ctx); assert.equal(_test.halfFor(ctx, 3, 61), null); half.target.set(0);
  for (let n = 0; n < 9; n++) { const r = M.toRaw(demoSound(n)), at = (k) => readParam(Uint8Array.from([...r, ...new Uint8Array(M.HALF_BYTES - 79)]), half.params.find((p) => p.key === k)); assert.deepEqual([at('alg0'), at('mode0'), at('vol0')], [demoSound(n)[42] >> 5, demoSound(n)[AT.voice], 128 - r[77]].map((x, i) => (i === 2 ? r[77] : x))); }
});

test('a dump of every preset becomes the twelve half banks the unit takes', async () => {
  const { sim, g, ctx, heard } = demo(); const before = Uint8Array.from(sim.state.sound), results = [];
  assert.equal(def.fullDump.length, 601); assert.equal(new Set(def.fullDump.map((s) => s.entry)).size, 7); assert.ok(def.fullDump.every((s) => s.entry));
  for (const step of def.fullDump) { const out = list(step.bytes(ctx)).flatMap((m) => sim.handle(Uint8Array.from(m))); assert.equal(out.length, 1); assert.ok(step.accept(out[0])); results.push({ step, messages: out, count: 1 }); }
  results[120].messages = []; results[120].count = 0; // one did not come: its half stays as it is
  await def.afterFullDump({ g, results, client: g.client });
  const got = results.flatMap((r) => r.messages); assert.equal(got.filter((m) => M.isHalf(m)).length, 11); assert.equal(got.length, 1 + 11 + 49); same(sim.state.sound, before);
  assert.ok(results.every((r) => r.count === r.messages.length && (r.count || r.step.silentOk || r === results[120]))); assert.ok(heard.sysex.size);
  const bank = results.filter((r) => r.step.entry === 'Bank Saw').flatMap((r) => r.messages), items = def.libraryItems(bank); assert.equal(items.length, 102);
  assert.deepEqual([items[0].label, items[1].label, items[51].label, items[101].label], ['Half bank 00 to 49', 'Preset 00', 'Half bank 50 to 99', 'Preset 99']); same(items[101].data, sim.get(299));
  assert.match(sendQuestion(bank).text, /2 are selected/); assert.match(sendQuestion(bank).more, /clock/); assert.equal(sendQuestion([M.loadMessage(before)]), null);
});

test('files: a sound, a dump with the settings, half a bank; the TherapSID\'s memory is not one', () => {
  const { sim, ctx } = demo(); const [dump] = M.nrpn(10, 1).flatMap((m) => sim.handle(Uint8Array.from(m)));
  const items = def.libraryItems([dump]); assert.deepEqual(items.map((i) => i.object), ['sound', 'global']); assert.ok(items[0].msgs.length > 10); assert.ok(def.recognise(dump));
  same(sound.fromSyx([sound.toSyx(items[0].data, ctx)]), items[0].data); const mem = M.initHalf(); same(half.fromSyx([half.toSyx(mem)]), mem); same(sound.fromSyx([M.encodeHalf(mem)]), M.asStored(M.initSound()));
  for (const n of [8195, 8003]) { const other = new Uint8Array(n); other[0] = 0xf0; other[1] = 0x64; other[n - 1] = 0xf7; assert.ok(!def.recognise(other)); }
});

test('the panel: its messages reach the sound and the settings, not while the unit passes on ours', () => {
  const { g, heard } = demo(); const hear = (m) => { for (const x of list(m)) for (const f of heard.midi) f(Uint8Array.from(x)); };
  hear(M.nrpn(2002, 200)); assert.equal(g.objectData.sound[2], 200); hear(M.nrpn(207, 1)); assert.equal(g.objectData.global[M.SETTING.get('fatMode').at], 0); hear(M.nrpn(207, 0)); assert.equal(g.objectData.global[M.SETTING.get('fatMode').at], 1);
  hear(M.nrpn(2002, 10, 3)); assert.equal(g.objectData.sound[2], 200); hear([[0xb0, 38, 4], [0xb0, 99, 15], [0xb0, 6, 1], [0xb0, 38, 4]]); assert.equal(g.objectData.sound[2], 200);
  g.objectData.global[M.SETTING.get('thru').at] = 1; hear(M.nrpn(2002, 10)); assert.equal(g.objectData.sound[2], 200);
  g.objectData.global[M.SETTING.get('thru').at] = 0; hear(M.nrpn(2002, 10)); const d = g.objectData.sound;
  assert.equal(list(_test.change(228, 10, { loaded: new Set(['sound']) }, d))[0][0], 0xf0); assert.equal(list(_test.change(228, 11, { loaded: new Set(['sound']) }, d)).length, 4);
});

test('translator: a MEGAfm sound comes back whole; other FM voices keep algorithm, levels, envelopes', () => {
  for (let n = 0; n < 12; n++) { const d = demoSound(n); same(fromCommon(toCommon(d)).data, d); }
  const d = M.asStored(demoSound(4)); d[AT.voice] = 0; const back = fromVced(toVced(d));
  assert.equal(back[42], d[42]); assert.equal(back[43], d[43]);
  for (const { at, rs } of M.OPS) { for (const x of [1, 4, 5, 6, 7]) assert.equal(back[at + x], d[at + x], `${at + x}`); assert.equal(back[rs], d[rs]); assert.ok(Math.abs((back[at + 2] >> 1) - (d[at + 2] >> 1)) <= 1); assert.equal(P.DETUNE_HEARD[back[at] >> 5], P.DETUNE_HEARD[d[at] >> 5]); }
  const { data, report } = fromCommon({ model: 1, kind: 'patch', osc: [{ wave: 'saw', level: 1 }], amp: { env: { attack: 0, decay: 0.5, sustain: 0.8, release: 0.3 } }, filter: { type: 'lpf', cutoff: 0.6 } });
  assert.equal(data.length, M.SOUND_SIZE); assert.ok(report.approximated.length); assert.equal(data[42] >> 5, 4);
  const h = M.initHalf(); same(half.fromCommon(half.toCommon(h)).data, h);
});
