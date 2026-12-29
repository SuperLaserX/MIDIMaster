// Orban 787A (js/devices/defs/orban-787a.js): messages, controls, live edits, loading, storing, files, translator, against the simulator.
// The unit's own program runs in orban-787a-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../js/devices/defs/orban-787a.js';
import { formatParam, writeParam } from '../js/core/model/memmap.js';

const { def, N, SIZE, F, T, unit } = X, [A, B] = def.objects, { putBack, presetOf } = X._test;
const range = (n) => Array.from({ length: n }, (_, i) => i), by = (key) => X.params.find((p) => p.key === key), same = (a, b, t) => assert.deepEqual(Array.from(a), Array.from(b), t);
function open() {
  const sim = def.simulate(), toasts = [], entries = [], sent = [], ctx = { channel: 0, data: {}, names: {}, loaded: new Set() }, send = (m) => { sent.push(Array.from(m)); return sim.handle(Uint8Array.from(m)); };
  const g = { ctx, connected: true, entry: { id: 'orban-787a' }, objectData: {}, names: {}, host: { library: { put: async (e) => entries.push(e) } }, emit() {}, on() {}, setSlotName(k, bank, i, t) { this.names[`${k}:${bank}:${i}`] = t; }, setObjectData(k, d) { this.objectData[k] = d; },
    client: { send: async (m) => { send(m); }, request: async (m, { match }) => { const r = send(m).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  return { sim, st: sim.state, toasts, entries, sent, ctx, send, g, api: { g, ctx, toast: (t) => toasts.push(t), confirm: async () => true, send: (l) => l.forEach(send) } };
}
const VOICE = () => { const d = X.initPreset(); for (const [k, v] of [['input', 40], ['release', 12], ['noise', 1], ['gate', 30], ['depth', 25], ['eq', 1], ['lowGain', 20], ['midGain', 44], ['midFreq', 100], ['midWidth', 4], ['deessOn', 1], ['deess', 33]]) writeParam(d, by(k), v); return d; };
const store = async (u, ms) => { assert.equal(await def.beforeWrite(u.api, ms), true); ms.forEach(u.send); return def.afterSend(u.api, ms); };

test('the messages: a byte as its low 7 bits and bit 7, all kinds, one channel or both', () => {
  same(X.askPanel(0, 0), [0xf0, 0, 0, 0x21, 0, 1, 0x42, 1, 0xf7]); same(X.askMemory(4, 1), [0xf0, 0, 0, 0x21, 4, 1, 0x41, 2, 0xf7]); const d = VOICE(), m = X.panelMessage(2, 1, d); assert.equal(m.length, 9 + 2 * SIZE); const p = X.parse(m); assert.equal(p.what, 'panel'); assert.equal(p.ch, 2); same(p.data[1], d); assert.equal(p.data[0], null);
  const both = X.msg(0, 0x21, 3, [...m.slice(8, -1), ...m.slice(8, -1)]); same(X.parse(both).data[0], d); same(X.storeMessage(0, 0, 99), [0xf0, 0, 0, 0x21, 0, 1, 0x62, 1, 98, 0xf7]); assert.equal(X.parse(X.storeMessage(0, 0, 7)).n, 7);
  for (const bad of [X.msg(0, 0x62, 1, [99]), X.msg(0, 2, 1, [1, 2]), X.msg(0, 0x41, 4), X.msg(0, 2, 1, range(40).map(() => 2))]) { assert.equal(X.parse(bad).what, 'broken'); assert.match(def.skipOnSend(bad), /damaged/); } assert.equal(def.skipOnSend(m), null); same(X.recallMessage(3, 5), [0xc3, 4]); same(X.recallMessage(3, 0), [0xc3, 127]);
});
test('the bit that mutes the output never goes out', () => { const d = VOICE(); d[0] |= 0x80; for (const m of [X.panelMessage(0, 0, d), ...X.storeMessages(0, 0, 1, d).slice(0, 1), ...A.sendAll.build(d, { channel: 0 }), ...def.rewriteOnSend(X.memoryMessage(0, 0, Uint8Array.from(range(N).flatMap(() => Array.from(d)))), { channel: 0 }).slice(0, 1)]) assert.equal(X.parse(m).data[0][0] & 0x80, 0); });

test('values as the unit shows them; typed values find their place', () => {
  const show = (k, v) => formatParam(by(k), v); assert.equal(show('input', 0), '-25.0 dB'); assert.equal(show('input', 55), '+5.0 dB'); assert.equal(show('release', 0), '1.0 dB/s'); assert.equal(show('gate', 0), 'OFF'); assert.equal(show('lowGain', 0), '-∞ dB'); assert.equal(show('lowGain', T.level.length - 1), '+16.0 dB'); assert.equal(show('lowWidth', 0), '0.1 oct'); assert.equal(show('lowFreq', 100), '250 Hz'); assert.equal(show('midFreq', 34), '1.02 kHz'); assert.equal(show('highFreq', 255), '15.3 kHz');
  for (const p of X.params) if (p.parse) for (let v = p.min; v <= p.max; v++) assert.equal(show(p.key, p.parse(show(p.key, v))), show(p.key, v), `${p.key} ${v}`);
  assert.equal(X.summary(VOICE()), `${show('input', 40)}, ${show('release', 12)}, EQ, gate, de-ess`);
});

test('live: each control sends the front panel of its channel; Send; Send to the other channel', async () => {
  const u = open(); for (const [o, side] of [[A, 0], [B, 1]]) { const d = await o.fetch(u.api), other = Array.from(u.st.panels[1 - side]); for (const p of X.params) { const v = p.options ? 1 : p.max; writeParam(d, p, v); const ms = o.sendParam(p, v, d, u.ctx); assert.equal(ms.sendKey, `${o.key}:panel`); ms.forEach(u.send); same(u.st.panels[side], d, p.key); } same(u.st.panels[1 - side], other); assert.equal(o.sendAll.memory, false); o.sendAll.build(VOICE(), u.ctx).forEach(u.send); same(u.st.panels[side], VOICE()); }
  const d = VOICE(); d[F.input] = 8; A.actions[0].run({ ...u.api, data: d }); same(u.st.panels[1], d); same(u.g.objectData.b, d);
});

test('loading: a program change for A, a front panel for B; the presets stay', async () => {
  const u = open(), was = u.st.presets.map((x) => Uint8Array.from(x)); u.st.channels[1] = 7; same(await A.slots.fetch(u.api, 0, 41), presetOf(was[0], 42)); same(u.sent[0], [0xc0, 41]); const a = Array.from(u.st.panels[0]); same(await B.slots.fetch(u.api, 0, 9), presetOf(was[1], 10)); same(u.st.panels[0], a); same(await A.slots.fetch(u.api, 1, 0), presetOf(was[0], 0)); was.forEach((x, s) => same(u.st.presets[s], x));
  const names = []; await A.slots.scanBank(u.api, 0, (i, t) => { names[i] = t; }); assert.equal(names.length, 99); assert.equal(u.g.names['a:1:0'], X.summary(presetOf(was[0], 0))); assert.ok(!u.sent.some((m) => m[6] === 0x62));
  assert.equal(B.slots.recall(0, 3, { ...u.ctx }).length, 0 + (unit.presets[1] ? 1 : 0)); u.sim.handle = () => []; await assert.rejects(() => A.fetch(u.api), /MIDI channel/);
});

test('store: the front panel, then the number; a backup once, read back, Put back', async () => {
  const u = open(), was = Uint8Array.from(u.st.presets[1]), ms = B.slots.store(0, 59, u.ctx, VOICE()); assert.equal(ms.length, 2); assert.match(B.slots.storeQuestion(0, 59, u.ctx), /preset 60 of channel B\?/); assert.deepEqual(await store(u, ms), { lost: [], unread: [] }); const want = Uint8Array.from(was); want.set(VOICE(), 60 * SIZE); same(u.st.presets[1], want); assert.equal(await B.slots.stored(u.api, 0, 59, VOICE()), true);
  assert.equal(u.entries.length, 1); await store(u, B.slots.store(0, 1, u.ctx, VOICE())); assert.equal(u.entries.length, 1, 'one backup for a connection'); await putBack.run(u.api); await putBack.run(u.api); same(u.st.presets[1], was); assert.throws(() => A.slots.store(1, 0, u.ctx, VOICE()), /Preset 0/);
  u.st.receive = false; assert.deepEqual((await def.afterSend(u.api, A.slots.store(0, 4, u.ctx, VOICE()))).lost, ['channel A: preset 5']); await def.beforeWrite(u.api, [X.panelMessage(0, 0, VOICE())]); assert.equal(unit.undo.length, 0, 'edits need no backup');
});

test('files: presets one by one or all, for another channel, both channels in one message', async () => {
  const u = open(), bank = Uint8Array.from(u.st.presets[0]), lib = X.memoryMessage(0, 0, bank), items = def.libraryItems([lib, X.panelMessage(0, 1, VOICE())]); assert.equal(items.length, N + 2); assert.match(def.sendQuestion(items[5].msgs).text, /preset 5 of channel A/); assert.match(def.sendQuestion([lib]).text, /presets 0-99 of channel A/); assert.equal(def.sendQuestion([X.panelMessage(0, 0, VOICE())]), null); assert.equal(def.sendQuestion(items[0].msgs), null);
  const both = X.msg(0, 2, 3, [...X.panelMessage(0, 0, VOICE()).slice(8, -1), ...X.panelMessage(0, 1, X.initPreset()).slice(8, -1)]), out = def.rewriteOnSend(both, { channel: 3 }); assert.equal(out.length, 2); same(X.parse(out[1]).data[1], X.initPreset()); assert.equal(X.parse(out[0]).ch, 3); assert.equal(def.rewriteOnSend(lib, { channel: 0 }), null); assert.equal(X.parse(def.rewriteOnSend(X.storeMessage(0, 0, 9), { channel: 2 })[0]).n, 9);
  same(A.fromSyx([lib, X.panelMessage(0, 0, VOICE())]), VOICE()); assert.match(def.describe(X.storeMessage(0, 1, 9)), /store what plays as preset 9, channel B/); assert.match(def.describe(lib), /100 presets/); assert.equal(def.recognise(X.panelMessage(0, 0, VOICE())), true); assert.deepEqual(await store(u, items[7].msgs), { lost: [], unread: [] }); same(presetOf(u.st.presets[0], 7), presetOf(bank, 7));
});

test('translator: exact for itself; equaliser, compressor, gate and de-esser from others', () => {
  const d = VOICE(), c = X.toCommon(d); assert.match(c.effects.dynamics.type, /compressor \+ gate \+ de-esser/); assert.equal(c.effects.eq.bands.length, 3); same(X.fromCommon(c).data, d); delete c.extra; same(X.fromCommon(c, X.initPreset()).data, d); const q = X.qOf(1); assert.ok(Math.abs(q - 1.414) < 0.001);
  const o = X.fromCommon({ effects: { eq: { bands: [{ hz: 100, gain: 3, q: 1 }, { hz: 9000, gain: -4, q: 2 }] }, reverb: { type: 'Hall', level: 1 } } }); assert.deepEqual(X.bandsOf(o.data).map((b) => b.gain), [3, 0, -4]); assert.ok(o.report.dropped.some((t) => /reverb/.test(t))); assert.ok(X.fromCommon({ effects: {} }).report.dropped.length);
});
test('the limits of the Connect page texts', () => { for (const s of def.unitSetup) { assert.ok(s.name.length <= 50 && s.value.length <= 45 && s.where.length <= 90 && s.need.length <= 80 && s.need.endsWith('.') && (s.more || '').length <= 170, s.name + ' ' + (s.more || '').length); } });
