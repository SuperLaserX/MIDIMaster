// TC Electronic D-Two (js/devices/defs/tcelectronic-dtwo.js): messages of TC's document, the taps, the switches of the effects, storing, settings, files, translator, against the
// simulator, which is made from the same document. Nothing here proves how a real unit behaves.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../js/devices/defs/tcelectronic-dtwo.js';
import { formatParam, writeParam } from '../js/core/model/memmap.js';

const { def, SIZE } = X, [P, S] = def.objects, T = X._test, range = (n) => Array.from({ length: n }, (_, i) => i), same = (a, b, t = 'bytes') => assert.deepEqual(Array.from(a ?? []), Array.from(b), t);
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d) ?? {}) }), ends = (p) => (p.options ? [p.options[0][0], p.options.at(-1)[0]] : [p.min, p.max]), hex = (s) => s.split(' ').map((x) => Number.parseInt(x, 16)), wait = (ms) => new Promise((f) => setTimeout(f, ms));
function open(how) {
  const sim = X.simulate(how), entries = [], sent = [], toasts = [], loaded = new Set(), send = (m) => { sent.push(Array.from(m)); return sim.handle(Uint8Array.from(m)); };
  const g = { deviceId: 0, connected: true, entry: { id: 'tcelectronic-dtwo' }, get ctx() { return { deviceId: g.deviceId, channel: 0, data: {}, names: {}, loaded }; }, slotNames: {}, setSlotName(_k, bank, i, t) { g.slotNames[`${bank}:${i}`] = t; }, setObjectData() {}, host: { library: { put: async (e) => entries.push(e) } }, emit() {},
    client: { send: async (m) => { send(m); }, request: async (m, { match }) => { const r = send(m).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  return { sim, st: sim.state, entries, sent, toasts, send, g, api: { g, get ctx() { return g.ctx; }, toast(t) { toasts.push(t); }, confirm: async () => true } };
}
const VOICE = () => X.initPreset('Test Voice', { delay: 333, choFeedback: -44, on: ['chorus', 'rhythm'], taps: [[250, 6], [125, 0], [500, 3]] }), store = async (u, ms) => { assert.equal(await def.beforeWrite(u.api, ms), true); ms.forEach(u.send); return def.afterSend(u.api, ms); };

test('the messages of the document', () => {
  same(X.askPreset(5, 150), hex('f0 00 20 1f 05 45 45 01 16 f7')); same(X.setValue(0, 0, 26, -60), hex('f0 00 20 1f 00 45 22 00 1a 7f 44 f7')); same(X.askValue(0, 1, 14), hex('f0 00 20 1f 00 45 47 01 0e f7'));
  const far = X.initPreset('Far', { delay: 10000 }); same(X.parse(X.presetMessage(0, 0, far)).data, far); const d = VOICE(), m = X.presetMessage(0, 51, d); assert.equal(m.length, 7 + 2 + 74 * 2 + 2 + 1); same(m.slice(0, 11), hex('f0 00 20 1f 00 45 20 00 33 00 33')); assert.equal(-m.slice(9, -3).reduce((a, v) => a + v, 0) & 16383, m.at(-3) << 7 | m.at(-2)); same(X.parse(m).data, d); assert.equal(X.parse(m).n, 51);
  same(m.slice(9 + 2 * 22, 9 + 2 * 23), [2, 77], 'delay is the first of the 32 values'); same(m.slice(9 + 2 * 54, 9 + 2 * 55), [1, 122], 'then the ten taps');
  assert.equal(X.parse(T.msg(0, 0x46)).what, 'askRhythm'); assert.equal(def.skipOnSend(T.msg(0, 0x46)), null); assert.match(def.skipOnSend(T.msg(0, 0x7e, 0)), /unknown/); assert.match(def.skipOnSend(X.presetMessage(0, 50, d)), /factory/); const bad = Uint8Array.from(m); bad[40] ^= 1; assert.match(def.skipOnSend(bad), /damaged/);
});
test('the ranges of the manual come out of the numbers of the document', () => {
  const show = (k, v) => { const p = T.by(k); return p.options ? p.options.find(([x]) => x === v)[1] : formatParam(p, v); };
  assert.equal(show('offset', 0), '-200 ms'); assert.equal(show('offset', 400), '+200 ms'); assert.equal(show('fbHigh', 0), '20.0 Hz'); assert.equal(show('high', 60), '20.0 kHz'); assert.equal(show('speed', 208), '19.95 Hz'); assert.equal(show('choTime', 500), '50.0 ms'); assert.equal(show('release', 11), '20 ms'); assert.equal(show('release', 26), '7 s'); assert.equal(show('accent1', 0), 'Mute'); assert.equal(show('accent1', 6), '+6 dB'); assert.equal(T.by('delay').parse('120 bpm'), 500); assert.equal(T.by('tap1').parse('Off'), 0);
  for (const p of T.params) if (p.format && p.max < 5000) for (let v = p.min; v <= p.max; v++) { const t = formatParam(p, v); assert.equal(p.parse ? p.parse(t) : Number.parseFloat(t), v, `${p.key} ${v} ${t}`); }
});
test('live: every control; the switches go out as controllers and the unit is asked for its word', async () => {
  const u = open(), d = Uint8Array.from(await P.fetch(u.api)); for (const p of T.params) for (const v of ends(p).filter((x) => !(p.tap >= 0 && x))) { writeParam(d, p, v); P.sendParam(p, v, d, u.g.ctx).forEach(u.send); same(u.st.edit, d, `${p.key} ${v}`); assert.equal(p.get(d), v); }
  const n = u.sent.length; await wait(300); same(u.sent[n], X.askValue(0, 1, 20)); const p = T.by('filter.on'); writeParam(d, p, 1); same(P.sendParam(p, 1, d, u.g.ctx)[0], [0xb0, 23, 127]); same(P.receive(X.setValue(0, 1, 20, 0b1000001), d, u.g.ctx).slice(20, 22), [0, 0x41]); assert.equal(P.receive(X.setValue(0, 1, 20, 300), d, u.g.ctx), null); await wait(250);
});
test('the taps share 10 seconds', () => {
  const d = X.initPreset('x', { on: ['rhythm'], taps: [[6000, 4], [3000, 4]] }); assert.equal(view(T.by('tap3'), d).max, 1000); assert.equal(view(T.by('tap1'), d).max, 7000); writeParam(d, T.by('tap3'), 5000); assert.equal(T.by('tap3').get(d), 1000); assert.equal(T.total(d), 10000); writeParam(d, T.by('tap1'), 0); assert.equal(view(T.by('tap4'), d).max, 6000);
  const e = X.initPreset('x', { repeats: 10, delay: 800 }); assert.match(view(T.by('delay'), e).help, /Mono/); writeParam(e, T.by('delay'), 1100); assert.match(view(T.by('delay'), e).help, /fewer repeats/); writeParam(e, T.by('delay'), 100); assert.doesNotMatch(view(T.by('delay'), e).help, /fewer/);
});
test('the page follows the unit', async () => {
  const u = open(), ctx = u.g.ctx; await P.fetch(u.api); let d = X.initPreset(); d = P.receive(X.setValue(0, 0, 0, 1234), d, ctx); assert.equal(T.get(d, 'delay'), 1234); d = P.receive([0xb0, 48 + 26, 0], d, ctx); assert.equal(T.get(d, 'threshold'), -60); d = P.receive([0xb0, 28, 127], d, ctx); assert.equal(T.isOn(d, 'rhythm'), 1); d = P.receive([0xb0, 80, 64], d, ctx); assert.ok(T.by('tap1').get(d) > 4900); d = P.receive([0xb0, 90, 127], d, ctx); assert.equal(T.by('accent1').get(d), 6); assert.equal(P.receive([0xb0, 49, 5], d, ctx), null); assert.equal(P.receive([0xb0, 79, 5], d, ctx), null); same(P.receive(X.presetMessage(0, 0, VOICE()), d, ctx), VOICE()); assert.equal(P.receive(X.presetMessage(0, 7, VOICE()), d, ctx), null); await wait(250);
});
test('presets, store, the copy, Put back; both kinds of check sum', async () => {
  for (const how of [{}, { sum: 'words' }, { zero: true }]) { const u = open(how), was = Array.from(u.st.user[2]); same(await P.fetch(u.api), u.st.edit); assert.deepEqual(await store(u, P.slots.store(1, 2, u.g.ctx, VOICE())), { lost: [], unread: [] }); same(u.st.user[2], VOICE()); assert.equal(u.entries.length, 1); await T.putBack.run(u.api); same(u.st.user[2], was); }
  const u = open(), names = []; await P.slots.scanBank(u.api, 0, (i, t) => { names[i] = t; }); assert.equal(names.length, 50); same(await P.slots.fetch(u.api, 1, 3), u.st.edit); await assert.rejects(() => P.slots.fetch(u.api, 1, 50), /empty/); assert.throws(() => P.slots.store(0, 1, u.g.ctx, VOICE()), /factory/); assert.equal(P.slots.banks.length, 2);
});
test('settings: every one live, all of them with another ID, Put back', async () => {
  const u = open(), d = Uint8Array.from(await S.fetch(u.api)); for (const p of T.settingParams.filter((q) => q.key !== 'id')) for (const v of ends(p)) { writeParam(d, p, v); S.sendParam(p, v, d, u.g.ctx).forEach(u.send); same(u.st.settings, d, `${p.key} ${v}`); }
  const was = Array.from(u.st.settings), w = X.initSettings({ id: 33, outLevel: -37, reverseOffset: 150 }); assert.deepEqual(await store(u, S.sendAll.build(w, u.g.ctx)), { lost: [], unread: [] }); same(u.st.settings, w); assert.equal(u.g.deviceId, 33); await T.putBack.run(u.api); same(u.st.settings, was); same(S.receive([0xb0, 20, 127], X.initSettings(), { channel: 0 }), X.initSettings({ bypass: 1 }));
});
test('files: the complete dump, items, the ID, questions', async () => {
  const u = open(), plan = T.dumpSpec(u.g).plan(); assert.equal(plan.length, 151); const got = []; for (const s of plan) { const b = await s.read(); if (b) got.push(b); } assert.equal(got.length, 61); const msgs = got.flatMap((b) => { const o = []; let c = []; for (const x of b) { c.push(x); if (x === 0xf7) { o.push(Uint8Array.from(c)); c = []; } } return o; }), items = def.libraryItems(msgs); assert.equal(items.length, 61); same(items[0].data, u.st.settings); assert.match(def.sendQuestion(msgs).text, /10 user presets and the settings/); same(def.rewriteOnSend(msgs[0], { deviceId: 8 })[0].slice(4, 5), [8]); same(P.fromSyx([P.toSyx(VOICE(), u.g.ctx)]), VOICE()); assert.match(def.describe(X.setValue(0, 0, 33, 5)), /Tap 2 time = 5/); assert.match(def.skipOnSend(X.setValue(0, 1, 19, 5)), /no setting/);
});
test('translator: exact for itself; the delay, the taps, the chorus; the rest is named', () => {
  const d = VOICE(), c = X.toCommon(d); same(X.fromCommon(c).data, d); delete c.extra; const b = X.fromCommon(c).data; for (const k of ['tap1', 'tap2', 'tap3', 'tap4', 'accent1', 'accent2', 'accent3', 'feedback', 'speed', 'choFeedback']) assert.equal(T.by(k).get(b), T.by(k).get(d), k); assert.equal(T.isOn(b, 'rhythm') && T.isOn(b, 'chorus'), 1);
  const o = X.fromCommon({ effects: { delay: { type: 'Ping-pong delay', ms: 300, feedback: 0.5, level: 0.4 }, reverb: { type: 'Hall', level: 1 } } }); assert.equal(T.isOn(o.data, 'pingpong'), 1); assert.equal(T.get(o.data, 'level'), 40); assert.ok(o.report.dropped.some((t) => /reverb/i.test(t))); assert.ok(X.fromCommon({ effects: {} }).report.dropped.length);
});
test('the limits of the Connect page texts; from documents', () => { assert.equal(def.fromDocs, true); assert.match(def.coverage, /not checked on a unit/); for (const s of def.unitSetup) assert.ok(s.name.length <= 50 && s.value.length <= 45 && s.where.length <= 90 && s.need.length <= 80 && s.need.endsWith('.'), s.name); assert.equal(X.initPreset().length, SIZE); });
