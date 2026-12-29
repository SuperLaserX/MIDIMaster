// TC Electronic Triple-C (js/devices/defs/tcelectronic-triplec.js): messages, controls, live edits, storing, settings, the SysEx ID, files, translator, against
// the simulator. The unit's own program runs in tcelectronic-triplec-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../js/devices/defs/tcelectronic-triplec.js';
import { formatParam, writeParam } from '../js/core/model/memmap.js';

const { def, SIZE } = X, [P, S] = def.objects, T = X._test, range = (n) => Array.from({ length: n }, (_, i) => i), same = (a, b, t) => assert.deepEqual(Array.from(a), Array.from(b), t);
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d) ?? {}) }), ends = (p) => (p.options ? [p.options[0][0], p.options.at(-1)[0]] : [p.min, p.max]);
function open() {
  const sim = def.simulate(), entries = [], sent = [], loaded = new Set(), send = (m) => { sent.push(Array.from(m)); return sim.handle(Uint8Array.from(m)); };
  const g = { deviceId: 0, connected: true, entry: { id: 'tcelectronic-triplec' }, get ctx() { return { deviceId: g.deviceId, channel: 0, data: {}, names: {}, loaded }; }, slotNames: {}, setSlotName(_k, bank, i, t) { g.slotNames[`${bank}:${i}`] = t; }, setObjectData() {}, host: { library: { put: async (e) => entries.push(e) } }, emit() {},
    client: { send: async (m) => { send(m); }, request: async (m, { match }) => { const r = send(m).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  return { sim, st: sim.state, entries, sent, send, g, api: { g, get ctx() { return g.ctx; }, toast() {}, confirm: async () => true } };
}
const VOICE = () => X.initPreset('Test Voice 1234567890', { threshold: -33, ratio: 12, attack: 3, release: 11, low: -7, high: 9, level: 12, style: 6, drg: 4, hiCross: 25, loCross: 8, side: 2, peak: 1, ahead: 1 });
const store = async (u, ms) => { assert.equal(await def.beforeWrite(u.api, ms), true); ms.forEach(u.send); return def.afterSend(u.api, ms); };

test('the messages: 14-bit words, the high seven first, with a check word; damaged ones are found', () => {
  same(X.askPreset(5, 150), [0xf0, 0, 0x20, 0x1f, 5, 0x47, 0x45, 1, 22, 0xf7]); same(X.setValue(0, 0, 0, -25), [0xf0, 0, 0x20, 0x1f, 0, 0x47, 0x22, 0, 0, 0x7f, 0x67, 0xf7]); const d = VOICE(), m = X.presetMessage(0, 51, d); assert.equal(m.length, 141); same(X.parse(m).data, d); assert.equal(X.parse(m).n, 51); assert.equal(X.nameOf(d), 'Test Voice 123456789');
  const bad = Uint8Array.from(m); bad[40] ^= 1; for (const x of [bad, X.setValue(0, 0, 17, 0), X.setValue(0, 2, 0, 0), X.msg(0, 0x45, 1)]) { assert.equal(X.parse(x).what, 'broken'); assert.match(def.skipOnSend(x), /damaged/); } assert.equal(def.skipOnSend(m), null); assert.match(def.skipOnSend(X.presetMessage(0, 50, d)), /factory/);
});
test('messages that could harm the unit never go out', () => { for (const m of [X.msg(0, 0x7e, 0), X.msg(0, 0x7e, 0x10, 1, 1), [0xf0, 0, 0x20, 0x1f, 0, 0x44, 0x7e, 1, 0xf7]]) assert.match(def.skipOnSend(m), /factory test/); assert.match(def.skipOnSend(X.msg(0, 0x52, 1)), /unknown/); assert.match(def.skipOnSend([0xff]), /reset/); });

test('values as the display shows them, in the three modes; typed values find their place', () => {
  const show = (k, v, o = {}) => { const d = X.initPreset('x', o), p = view(T.by(k), d); return p.options ? p.options.find(([x]) => x === v)[1] : formatParam(p, v); };
  assert.equal(show('attack', 4), '1 ms'); assert.equal(show('attack', 4, { envelope: 1 }), '4 ms'); assert.equal(show('release', 12), '2 s'); assert.equal(show('release', 0, { envelope: 1 }), '40 ms'); assert.equal(show('low', -7), '-3.5 dB'); assert.equal(show('low', -7, { envelope: 1 }), '-7 dB'); assert.equal(show('ratio', 15), 'Inf:1'); assert.equal(show('hiCross', 22), '3.15 kHz');
  for (const o of [{}, { envelope: 1 }, { full: 1 }]) for (const p0 of [...T.params, ...T.settingParams]) { const p = view(p0, X.initPreset('x', o)); if (p.parse) for (let v = p.min; v <= p.max; v++) assert.equal(p.parse(formatParam(p, v)), v, `${p.key} ${v}`); }
  assert.match(view(T.by('low'), X.initPreset('x', { full: 1 })).help, /nothing/); assert.equal(view(T.by('high'), X.initPreset('x', { envelope: 1 })).label, 'Release gain');
});

test('live: every control sends its value; the crossovers never cross; Send sends all', async () => {
  const u = open(), d = Uint8Array.from(await P.fetch(u.api)); for (const p of T.params) for (const v of ends(p)) { writeParam(d, p, v); P.sendParam(p, v, d, u.g.ctx).forEach(u.send); same(u.st.edit, d, `${p.key} ${v}`); }
  const e = X.initPreset('x', { loCross: 10, hiCross: 20 }); writeParam(e, T.by('loCross'), 25); assert.equal(X.get(e, 'loCross'), 20); writeParam(e, T.by('hiCross'), 3); assert.equal(X.get(e, 'hiCross'), 20); assert.equal(P.sendAll.memory, false); P.sendAll.build(VOICE(), u.g.ctx).forEach(u.send); same(u.st.edit, VOICE()); assert.ok(u.st.user.slice(10).every((x) => x === null));
});
test('the page follows the unit: controllers 48-64, a whole preset', () => {
  const ctx = { channel: 0 }; let d = X.initPreset(); d = P.receive([0xb0, 48, 127], d, ctx); assert.equal(X.get(d, 'threshold'), 0); d = P.receive([0xb0, 49, 100], d, ctx); assert.equal(X.get(d, 'ratio'), X.fromController(1, 100)); assert.equal(P.receive([0xb1, 49, 1], d, ctx), null); assert.equal(P.receive([0xb0, 47, 1], d, ctx), null); same(P.receive(X.presetMessage(0, 0, VOICE()), d, ctx), VOICE()); assert.equal(P.receive(X.presetMessage(0, 7, VOICE()), d, ctx), null);
  for (const k of range(17)) { const l = T.limits[k], all = range(128).map((v) => X.fromController(k, v)); assert.equal(all[0], l[0]); assert.equal(all[127], l[1]); assert.ok(all.every((v, i) => !i || v >= all[i - 1])); } assert.equal(T.inputOf(T.settingFromController(X.initSettings({ inLevel: 3 }), 16, 0)), -6); assert.equal(T.inputOf(T.settingFromController(X.initSettings(), 16, 127)), 18);
});

test('presets: lists, empty places, loading, names', async () => {
  const u = open(), names = []; await P.slots.scanBank(u.api, 1, (i, t) => { names[i] = t; }); assert.equal(names.length, 100); assert.equal(names[0], 'My Preset 1'); assert.equal(names[10], X.EMPTY); await P.slots.scanBank(u.api, 0, (i, t) => { names[i] = t; }); assert.equal(names[49], X.nameOf(u.st.factory[49]));
  same(await P.slots.fetch(u.api, 1, 3), u.st.edit); same(u.st.edit, u.st.user[3]); await assert.rejects(() => P.slots.fetch(u.api, 1, 50), /empty/); same(P.nameField.send(P.nameField.set(X.initPreset(), 'Name'), u.g.ctx)[0], X.presetMessage(0, 0, X.initPreset('Name'))); u.sim.handle = () => []; await assert.rejects(() => P.fetch(u.api), /SysEx ID/);
});
test('store: what plays stays; the backup, the read back, Put back', async () => {
  const u = open(), was = Array.from(u.st.user[2]), plays = Array.from(u.st.edit); assert.deepEqual(await store(u, P.slots.store(1, 2, u.g.ctx, VOICE())), { lost: [], unread: [] }); same(u.st.user[2], VOICE()); same(u.st.edit, plays); assert.equal(await P.slots.stored(u.api, 1, 2, VOICE()), true); assert.equal(u.entries.length, 1);
  await store(u, P.slots.store(1, 40, u.g.ctx, VOICE())); assert.equal(u.entries.length, 1); await T.putBack.run(u.api); same(u.st.user[2], was); assert.throws(() => P.slots.store(0, 1, u.g.ctx, VOICE()), /factory/); assert.match(P.slots.storeQuestion(1, 4, u.g.ctx, VOICE()), /user preset 5/);
});

test('settings: every one live, the input level over both ranges, a send with another ID and Link', async () => {
  const u = open(), d = Uint8Array.from(await S.fetch(u.api)); for (const p of T.settingParams.filter((q) => !['id', 'link'].includes(q.key))) for (const v of ends(p)) { writeParam(d, p, v); S.sendParam(p, v, d, u.g.ctx).forEach(u.send); same(u.st.settings, d, `${p.key} ${v}`); assert.equal(p.get(d), v); }
  const p = T.settingParams.find((q) => q.key === 'inputLevel'); for (const v of range(25).map((i) => i - 6)) { p.set(d, v); assert.equal(p.get(d), v); }
  const was = Array.from(u.st.settings); for (const o of [{ id: 33, channel: 3 }, { id: 9, link: 1 }, { id: 12, link: 0 }, { id: 127 }]) { const w = X.initSettings(o); assert.deepEqual(await store(u, S.sendAll.build(w, u.g.ctx)), { lost: [], unread: [] }); same(u.st.settings, w); assert.equal(u.g.deviceId, T.idFor(w)); }
  for (let i = 0; i < 4; i++) await T.putBack.run(u.api); same(u.st.settings, was); assert.equal(S.sendAll.memory, true); assert.match(S.sendAll.question(X.initSettings({ clock: 2, channel: 0 })), /Off.*no sound/);
});
test('the unit has another SysEx ID: Read finds it', async () => { const u = open(); T.sSet(u.st.settings, 'id', 77); await S.fetch(u.api); assert.equal(u.g.deviceId, 77); same(await P.fetch(u.api), u.st.edit); });

test('files: the ID of the unit, items, the settings as one item, questions, the complete dump', async () => {
  const u = open(), plan = T.dumpSpec(u.g).plan(); assert.equal(plan.length, 151); const got = []; for (const s of plan) { const b = await s.read(); if (b) got.push(b); } assert.equal(got.length, 61); const msgs = got.flatMap((b) => { const o = []; let c = []; for (const x of b) { c.push(x); if (x === 0xf7) { o.push(Uint8Array.from(c)); c = []; } } return o; }), items = def.libraryItems(msgs); assert.equal(items.length, 61); same(items[0].data, u.st.settings); assert.equal(items[1].label, 'Factory 1');
  assert.match(def.sendQuestion(msgs).text, /10 user presets and the settings/); assert.equal(def.sendQuestion([X.presetMessage(0, 0, VOICE())]), null); same(def.rewriteOnSend(X.presetMessage(3, 60, VOICE()), { deviceId: 8 })[0], X.presetMessage(8, 60, VOICE())); assert.equal(def.rewriteOnSend(X.presetMessage(8, 60, VOICE()), { deviceId: 8 }), null); same(P.fromSyx([P.toSyx(VOICE(), u.g.ctx)]), VOICE()); same(S.fromSyx(msgs), u.st.settings);
  assert.match(def.describe(X.setValue(0, 1, 5, -3)), /Output level = -3/); assert.match(def.describe(X.askPreset(0, 60)), /user 10/); assert.equal(def.recognise(msgs[0]), true); assert.equal(def.isRequest(X.askPreset(0, 0)), true); assert.equal(def.recognise(X.askPreset(0, 0)), false);
});
test('translator: exact for itself; the same compressor for others; an envelope; no compressor', () => {
  const d = VOICE(), c = X.toCommon(d); same(X.fromCommon(c).data, d); delete c.extra; const back = X.fromCommon(c).data; for (const k of ['threshold', 'ratio', 'attack', 'release', 'low', 'high', 'level', 'loCross', 'hiCross', 'full', 'envelope']) assert.equal(X.get(back, k), X.get(d, k), k);
  const e = X.initPreset('E', { envelope: 1, low: 8, high: -6, attack: 5 }), f = X.toCommon(e); delete f.extra; for (const k of ['envelope', 'low', 'high', 'attack']) assert.equal(X.get(X.fromCommon(f).data, k), X.get(e, k), k);
  const o = X.fromCommon({ effects: { dynamics: { type: 'compressor', level: 1, stages: [{ type: 'compressor', threshold: -60, ratio: 3.2 }, { type: 'gate', threshold: -50 }] }, delay: { type: 'Echo', level: 1 } } }); assert.equal(X.get(o.data, 'threshold'), -40); assert.equal(X.get(o.data, 'ratio'), 8); assert.equal(X.get(o.data, 'full'), 1); assert.equal(o.report.dropped.length, 2); assert.ok(X.fromCommon({ effects: {} }).report.dropped.length);
});
test('the limits of the Connect page texts', () => { for (const s of def.unitSetup) assert.ok(s.name.length <= 50 && s.value.length <= 45 && s.where.length <= 90 && s.need.length <= 80 && s.need.endsWith('.') && (s.more || '').length <= 170, s.name); });
