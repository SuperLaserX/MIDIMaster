// EWI4000s: bytes, controls, the demo unit, settings of both OS versions, dumps, translator. The unit's own OS: akai-ewi4000s-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asContext } from './helpers/context.js';
import def, { _test as T } from '../js/devices/defs/akai-ewi4000s.js';
import * as D from '../js/devices/defs/akai-ewi4000s-data.js';
import * as P from '../js/devices/defs/akai-ewi4000s-params.js';
import { toCommon, fromCommon } from '../js/devices/defs/akai-ewi4000s-translate.js';
import { demoSound } from '../js/devices/defs/akai-ewi4000s-sim.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const [sound, settings, keys] = def.objects, { S } = D;
const same = (a, b, m) => assert.deepEqual([...a], [...b], m), list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
function demo() {
  const sim = def.simulate(), subs = [], out = [];
  const tell = (raw) => subs.forEach((s) => { if (s.ev === 'midi' || (s.ev === 'sysex' && raw[0] === 0xf0)) s.f(Uint8Array.from(raw)); });
  const transport = { output: { name: 'MIDI' }, input: { name: 'MIDI' }, connected: true, on: (ev, f) => { const s = { ev, f }; subs.push(s); return () => subs.splice(subs.indexOf(s), 1); },
    send: (raw) => { out.push(Uint8Array.from(raw)); const back = sim.handle(Uint8Array.from(raw)); if (back.length) setTimeout(() => back.forEach(tell), 1); } };
  const client = new DeviceClient(transport, { deviceId: 0, minGap: 0, timeout: 300, bytesPerSecond: 1e6, replyBps: 1e6 }, { deviceName: 'EWI4000s' }); client.gapAfterFn = () => 0;
  const g = asContext({ client, transport, objectData: {}, toast: (t) => toasts.push(t) }), toasts = [], ctx = { channel: 0, data: g.objectData, loaded: new Set() }; g.ctx = ctx;
  const api = { g, ctx, data: null, setData: (d) => { api.data = d; }, toast: (t) => toasts.push(t), send: (o) => { for (const m of list(o)) transport.send(m); } };
  return { sim, g, ctx, api, out, tell, toasts, send: api.send };
}

test('every value of the sound has one control, each with a text for every value', () => {
  assert.equal(new Set(P.SOUND.map((p) => p.key)).size, P.SOUND.length);
  const used = new Map(); for (const p of P.SOUND) used.set(p.offset, (used.get(p.offset) ?? 0) + 1);
  for (const [g, n] of D.GROUPS) for (let i = 0; i < n; i++) assert.equal(used.get(D.place(g, i)) ?? 0, (g === 0x40 || g === 0x41) && i === 4 ? 0 : 1, `${g.toString(16)}/${i}`); // number 4 of the oscillators does nothing in the OS
  for (const [ps, init] of [[P.SOUND, () => D.initSound()], [P.SETTINGS_PARAMS, D.initSettings]]) for (const p of ps) { const d = init(); assert.ok(readParam(d, p) >= p.min && readParam(d, p) <= p.max, p.key); for (let v = p.min; v <= p.max; v++) { writeParam(d, p, v); assert.equal(readParam(d, p), v); const t = formatParam(p, v); assert.ok(t && !/undefined|NaN/.test(t), `${p.key} ${v}: ${t}`); if (p.parse && !p.options) assert.equal(p.key === 'chorusRate' ? formatParam(p, p.parse(t)) : p.parse(t), p.key === 'chorusRate' ? t : v, `${p.key} ${v}: ${t}`); } }
  const text = (key, v) => formatParam(P.SOUND.find((p) => p.key === key), v);
  assert.equal(text('f1Cutoff', 69), '440 Hz'); assert.equal(text('f1Key', 76), '+100%'); assert.equal(text('osc1Fine', 14), '-50'); assert.deepEqual([text('osc1Width', 0), text('f1Q', 7), text('chorusRate', 127), text('chorusDelay1', 20), text('delayTime', 127), text('reverbTime', 24)], ['50.0%', '0.7', '13.5 Hz', '20 ms', '1270 ms', '2.4 s']); assert.equal(D.shown(0), '01'); assert.equal(D.shown(99), '00');
});
test('messages: whole ones only; an OS, the key table and settings are never sent', () => {
  const d = demoSound(3); same(D.parse(D.storeMessage(5, d)).data, d); assert.equal(D.storeMessage(5, d).length, 206); assert.equal(D.parse(D.storeMessage(5, d).slice(0, -1)), null); assert.equal(D.parse(D.message(0, 100, ...d)), null);
  for (const c of [0x01, 0x02, 0x11, 0x21, 0x30, 0x31, 0x32, 0x38, 0x61, 0x7f]) for (const b of [[], [0], [1, 2, 3], [0, ...Array(84).fill(1)], [0x40, 0, ...Array(256).fill(1)]]) assert.ok(def.skipOnSend(D.message(c, ...b)), `${c} ${b.length}`);
  assert.equal(def.skipOnSend(D.storeMessage(5, d)), null); assert.equal(def.skipOnSend(D.askSettings()), null); assert.ok(def.skipOnSend(D.message(D.CMD.askPage, 1, 2)));
  const odd = d.slice(); odd[5] = 5; assert.ok(def.skipOnSend(D.message(0, 1, ...odd))); assert.equal(def.recognise(D.message(0, 1, ...odd)), false); assert.ok(D.isSound(D.safe(odd))); same(D.safe(d), d);
  assert.equal(D.name(D.setName(d, 'Tést lead')), 'Tst lead'); assert.equal(D.name(d).length <= 32, true);
});
test('reading, every single change, the name and the whole sound on the demo unit', async () => {
  const { sim, api, ctx, send } = demo(); const d = await sound.fetch(api); same(d, sim.state.playing);
  for (const p of P.SOUND) { writeParam(d, p, readParam(d, p) === p.max ? p.min : p.max); send(sound.sendParam(p, 0, d, ctx)); } same(sim.state.playing, d);
  D.setName(d, 'Other'); send(sound.nameField.send(d)); same(sim.state.playing, d); const x = demoSound(40); send(sound.sendAll.build(x)); same(sim.state.playing, x);
});
test('programs: names, play, edit, store, check, an empty place', async () => {
  const { sim, api, ctx, send } = demo(), s = sound.slots; assert.equal(await s.fetchName(api, 0, 2), 'Demo Triangle 03'); assert.equal(await s.fetchName(api, 0, 97), '(empty)'); await assert.rejects(s.fetch(api, 0, 97), /98 is empty/);
  same(await s.fetch(api, 0, 8), demoSound(8)); same(sim.state.playing, demoSound(8)); send(s.recall(0, 4, ctx)); same(sim.state.playing, demoSound(4));
  const x = demoSound(60); assert.equal(await s.stored(api, 0, 9, x), false); send(s.store(0, 9, ctx, x)); same(sim.state.sounds[9], x); assert.equal(await s.stored(api, 0, 9, x), true);
});
test('a store: all sounds saved once, what it replaces kept, read back, Put back', async () => {
  const { sim, api, g, ctx, send, toasts } = demo(), saved = [], put = T.putBack; g.entry = { id: 'akai-ewi4000s' }; g.host = { library: { put: async (x) => saved.push(x) } }; api.confirm = async () => true; assert.equal(put.available(g), false);
  const x = demoSound(60), out = [D.storeMessage(9, x), D.storeMessage(97, x)]; assert.equal(await def.beforeWrite(api, [D.askBuffer()]), true); assert.equal(saved.length, 0);
  assert.equal(await def.beforeWrite(api, out), true); assert.equal(saved.length, 1); assert.equal(saved[0].bytes.length, 99 * 206); assert.equal(put.available(g), true); out.forEach(send); assert.deepEqual(await def.afterSend(api, out), { lost: [], unread: [] });
  assert.deepEqual((await def.afterSend(api, [D.storeMessage(3, x)])).lost, ['program 04']); await def.beforeWrite(api, [D.storeMessage(9, demoSound(1))]); assert.equal(saved.length, 1); send(D.storeMessage(9, demoSound(1)));
  await put.run(api); same(sim.state.sounds[9], x); await put.run(api); same(sim.state.sounds[9], demoSound(9)); same(sim.state.sounds[97], x); assert.match(toasts.at(-1), /cannot delete/); assert.equal(put.available(g), false); assert.equal(await put.run(api), false);
});
test('settings: every change, kept with a program change, the sound put back, a new channel', async () => {
  const { sim, api, ctx, send, toasts } = demo(); let d = await settings.fetch(api); same(d, D.initSettings());
  for (const p of P.SETTINGS_PARAMS.filter((q) => q.key !== 'channel')) { writeParam(d, p, readParam(d, p) === p.max ? p.min : p.max); send(settings.sendParam(p, 0, d, ctx)); }
  for (const n of T.OWN) assert.equal(sim.state.settings[n], d[n], `setting ${n}`); assert.ok(!same.call(null, sim.state.kept, D.initSettings()));
  sim.state.playing = D.setName(demoSound(12), 'Not stored'); api.data = d; await settings.actions[0].run(api); for (const n of T.OWN) assert.equal(sim.state.kept[n], d[n]); assert.equal(D.name(sim.state.playing), 'Not stored'); assert.equal(sim.state.program, 0); assert.match(toasts.at(-1), /are kept/);
  d = api.data.slice(); d[S.channel] = 5; api.data = d; await settings.actions[0].run(api); assert.equal(sim.state.kept[S.channel], 5); assert.match(toasts.at(-1), /channel 5/);
  d = api.data.slice(); d[S.tuning] = 44; api.data = d; await settings.actions[0].run(api); assert.equal(sim.state.kept[S.tuning], 44); assert.equal(D.name(sim.state.playing), 'Not stored'); // the editor is still on channel 1
  sim.state.settings[S.channel] = 9; api.data = d.slice(); api.data[S.tuning] = 50; await assert.rejects(settings.actions[0].run(api), /MIDI channel/);
});
test('settings of OS 2.3: another order, four fingerings, one list for the key programs', () => {
  const d = D.initSettings(); d[D.VERSION_AT] = 3; Object.assign(d, { [S.fingering]: 5, [S.keyProgram]: 7, [S.octCC]: 70 }); const page = D.settingsPage(d, 264); assert.deepEqual([...page.slice(0, 8)], [0x45, 0x34, 2, 3, 5, 0x78, 32, 0]); assert.deepEqual([...page.slice(22, 25)], [2, 3, 70]);
  same(D.settingsIn(page), d); assert.equal(D.settingOut(d, S.receive), null); assert.deepEqual(T.settingMessages(d, S.receive, 0), []); assert.deepEqual(D.settingOut(d, S.octCC), [16, 70]); assert.deepEqual(D.settingOut(d, S.bends), [31, 0x25]);
  for (const v of [4, 5, 7]) { d[S.keyProgram] = v; assert.equal(D.settingsIn(D.settingsPage(d))[S.keyProgram], v); } for (const f of [0, 1, 4, 5]) { d[S.fingering] = f; assert.equal(D.settingsIn(D.settingsPage(d))[S.fingering], f); }
  assert.equal(P.SETTINGS_PARAMS.find((p) => p.key === 'fingering').dynamic(d).options.length, 4); page[3] = 2; assert.equal(D.settingsIn(page), null);
});
test('the whole dump, its files, the keys and a program chosen on the unit', async () => {
  const { sim, api, g, tell, toasts } = demo(), all = []; for (const s of def.fullDump) { const r = sim.handle(Uint8Array.from(s.bytes())); assert.equal(r.length, 1); assert.ok(s.accept(r[0]), s.label); assert.ok(def.isRequest(s.bytes()) && def.isOwn(r[0]) && def.describe(r[0])); all.push(r[0]); }
  const items = def.libraryItems(all); assert.deepEqual(['sound', 'settings', 'keys'].map((o) => items.filter((i) => i.object === o).length), [99, 1, 1]); assert.equal(items[1].label, 'Program 02'); same(sound.fromSyx(all), demoSound(0)); same(settings.fromSyx(all), D.initSettings());
  assert.equal(all.filter((m) => !def.skipOnSend(m)).length, 99); same(await keys.fetch(api), sim.state.keys); assert.equal(keys.sendParam, undefined); assert.equal(keys.sendAll, undefined); assert.equal(formatParam(keys.params[0], 127), 'none');
  def.status(g); tell([0xc0, 9]); assert.match(toasts.at(-1), /program 10/); T.heard.off(); T.heard.g = null;
});
test('translator: its own sounds whole, others as two oscillators, filter and effects', () => {
  for (let n = 0; n < 12; n++) { const d = demoSound(n), c = toCommon(d); same(fromCommon(structuredClone(c)).data, d); delete c.extra; const x = fromCommon(c); assert.ok(D.isSound(x.data)); assert.equal(D.name(x.data), D.name(d)); assert.equal(x.data[D.place(0x48, 1)], d[D.place(0x48, 1)]); assert.equal(x.data[D.place(0x40, 5)] > 0, d[D.place(0x40, 5)] >= 90); }
  const x = fromCommon({ name: 'Pad', osc: [{ wave: 'square', coarse: 19, fine: 80, pulseWidth: 0.25 }, { wave: 'noise', level: 0.5 }], filter: { type: 'hpf', cutoff: 0.5, resonance: 0, keyTrack: 1, envDepth: -1 }, amp: { env: {} }, effects: { reverb: { level: 0.5, time: 1 } } });
  const v = (g, i) => x.data[D.place(g, i)]; assert.deepEqual([v(0x40, 0), v(0x40, 1), v(0x40, 2), v(0x40, 7), v(0x40, 8), v(0x41, 17), v(0x50, 2), v(0x48, 0), v(0x48, 1), v(0x48, 2), v(0x48, 3), v(0x48, 4), v(0x72, 1), v(0x72, 3)], [65, 71, 114, 127, 64, 0, 64, 1, 80, 5, 76, 0, 64, 50]); assert.ok(x.report.dropped.length);
});
