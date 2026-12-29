// TC Electronic M-One (js/devices/defs/tcelectronic-mone.js): messages of TC's document, both engines, storing, settings, files, the M-One XL, translator, against the
// simulator, which is made from the same document. Nothing here proves how a real unit behaves.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../js/devices/defs/tcelectronic-mone.js';
import { formatParam, writeParam } from '../js/core/model/memmap.js';

const { def, SIZE } = X, [P, S] = def.objects, T = X._test, range = (n) => Array.from({ length: n }, (_, i) => i), same = (a, b, t = "bytes") => assert.deepEqual(Array.from(a ?? []), Array.from(b), t);
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d) ?? {}) }), ends = (p) => (p.options ? [p.options[0][0], p.options.at(-1)[0]] : [p.min, p.max]), hex = (s) => s.split(' ').map((x) => Number.parseInt(x, 16));
function open(how) {
  const sim = X.simulate(how), entries = [], sent = [], toasts = [], loaded = new Set(), send = (m) => { sent.push(Array.from(m)); return sim.handle(Uint8Array.from(m)); };
  const g = { deviceId: 0, connected: true, entry: { id: 'tcelectronic-mone' }, get ctx() { return { deviceId: g.deviceId, channel: 0, data: {}, names: {}, loaded }; }, slotNames: {}, setSlotName(_k, bank, i, t) { g.slotNames[`${bank}:${i}`] = t; }, setObjectData() {}, host: { library: { put: async (e) => entries.push(e) } }, emit() {},
    client: { send: async (m) => { send(m); }, request: async (m, { match }) => { const r = send(m).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  return { sim, st: sim.state, entries, sent, toasts, send, g, api: { g, get ctx() { return g.ctx; }, toast(t) { toasts.push(t); }, confirm: async () => true } };
}
const VOICE = () => X.initPreset('Test Voice 1234567890', { type1: 15, type2: 8, routing: 2, feed: 33, set: { '0.2': -73, '1.0': 3999, '1.7': -12 } });
const store = async (u, ms) => { assert.equal(await def.beforeWrite(u.api, ms), true); ms.forEach(u.send); return def.afterSend(u.api, ms); };

test('the messages of the document', () => {
  same(X.askPreset(5, 200), hex('f0 00 20 1f 05 44 45 01 48 f7')); same(X.setValue(0, 0, 2, -25), hex('f0 00 20 1f 00 44 22 00 02 7f 67 f7')); same(X.askValue(0, 2, 16), hex('f0 00 20 1f 00 44 47 02 10 f7'));
  const d = VOICE(), m = X.presetMessage(0, 101, d), body = m.slice(10, -3); assert.equal(m.length, 7 + 1 + 2 + 64 * 2 + 2 + 1); same(m.slice(0, 10), hex('f0 00 20 1f 00 44 20 00 00 65')); assert.equal(-body.reduce((a, v) => a + v, 0) & 16383, m.at(-3) << 7 | m.at(-2)); same(X.parse(m).data, d); assert.equal(X.parse(m).n, 101); assert.equal(P.name(d), 'Test Voice 123456789');
  const bad = Uint8Array.from(m); bad[40] ^= 1; assert.match(def.skipOnSend(bad), /damaged/); assert.match(def.skipOnSend(X.setValue(0, 0, 16, 0)), /damaged/); assert.match(def.skipOnSend(T.msg(0, 0x7e, 0)), /unknown/); assert.match(def.skipOnSend([0xff]), /reset/); assert.match(def.skipOnSend(X.presetMessage(0, 100, d)), /factory/); assert.equal(def.skipOnSend(m), null);
});
test('the ranges of the manual come out of the numbers of the document', () => {
  const show = (type, label, v) => { const d = X.initPreset('x', { type1: type }), p = T.params.find((q) => q.engine === 0 && q.label === label && q.types.includes(type)); assert.ok(!view(p, d).hidden); return p.options ? p.options.find(([x]) => x === v)[1] : formatParam(p, v); };
  assert.equal(show(0, 'Decay', 1), '0.02 s'); assert.equal(show(0, 'Decay', 240), '20.0 s'); assert.equal(show(1, 'Decay', 65), '2.5 s'); assert.equal(show(0, 'High cut', 112), '501 Hz'); assert.equal(show(0, 'High cut', 240), '20.0 kHz'); assert.equal(show(9, 'Speed', 0), '0.050 Hz'); assert.equal(show(15, 'Low shelf frequency', 192), '5.01 kHz'); assert.equal(show(15, 'Band 1 width', 0), '0.1 oct'); assert.equal(show(15, 'Band 1 width', 16), '4 oct'); assert.equal(show(15, 'Low shelf gain', -120), '-12.0 dB');
  assert.equal(show(17, 'Attack', 0), '0.3 ms'); assert.equal(show(17, 'Attack', 15), '100 ms'); assert.equal(show(18, 'Attack', 1), '0.5 ms'); assert.equal(show(19, 'Attack', 13), '50 ms'); assert.equal(show(17, 'Release', 11), '20 ms'); assert.equal(show(17, 'Release', 26), '7 s'); assert.equal(show(19, 'Frequency', 136), '1.00 kHz'); assert.equal(show(7, 'Pan', -50), '50L');
  for (const p of T.params) if (p.format && p.max - p.min < 5000) for (let v = p.min; v <= p.max; v++) { const t = formatParam(p, v), back = p.parse ? p.parse(t) : Number.parseFloat(t); assert.equal(back, v, `${p.key} ${v} ${t}`); }
});
test('live: every control of every effect in both engines', async () => {
  const u = open(), d = Uint8Array.from(await P.fetch(u.api)); writeParam(d, T.byKey.get('routing'), 1);
  for (const e of [0, 1]) for (const type of range(24)) {
    const t = T.byKey.get(`e${e + 1}.type`); writeParam(d, t, type); P.sendParam(t, type, d, u.g.ctx).forEach(u.send); same(u.st.edit, d); const shown = T.params.filter((p) => p.engine === e && !view(p, d).hidden); assert.equal(shown.length, X.ROWS[type].length, X.TYPES[type]);
    for (const p of shown) for (const v of ends(p)) { writeParam(d, p, v); const ms = P.sendParam(p, v, d, u.g.ctx); assert.equal(ms.length, 1); assert.equal(ms[0].length, 12); ms.forEach(u.send); same(u.st.edit, d, `${p.key} ${v}`); assert.equal(p.get(d), v); }
  }
  for (const k of ['routing', 'feed']) for (const v of ends(T.byKey.get(k))) { writeParam(d, T.byKey.get(k), v); P.sendParam(T.byKey.get(k), v, d, u.g.ctx).forEach((m) => { const r = X.parse(m); if (r.at === 30) assert.equal(r.v, v); else u.send(m); }); }
});
test('Stereo linked: engine 2 follows engine 1', () => {
  const d = VOICE(), r = T.byKey.get('routing'), p = T.params.find((q) => q.key === 'e1.lowshelfgain'), q = T.params.find((x) => x.key === 'e2.lowshelfgain'); writeParam(d, r, 4); assert.equal(T.algo(d, 1), 15); same(range(16).map((i) => T.word(d, T.SLOT(1, i))), range(16).map((i) => T.word(d, T.SLOT(0, i)))); writeParam(d, p, 55); assert.equal(q.get(d), 55); assert.equal(view(q, d).readOnly, true); assert.equal(P.sendParam(p, 55, d, { deviceId: 0 }).length, 2); writeParam(d, T.byKey.get('e1.type'), 3); assert.equal(T.algo(d, 1), 3); writeParam(d, r, 1); assert.ok(!view(T.byKey.get('e2.type'), d).readOnly);
});
test('an effect that only the XL has: its values stay and are plain numbers', () => { const d = VOICE(); T.setWord(d, 0, 25); T.setWord(d, T.SLOT(0, 4), -300); const t = view(T.byKey.get('e1.type'), d); assert.deepEqual(t.options.at(-1), [25, 'Type 25 (M-One XL)']); const p = T.byKey.get('e1.x4'); assert.ok(!view(p, d).hidden); assert.equal(p.get(d), -300); assert.ok(view(p, VOICE()).hidden); same(X.parse(X.presetMessage(0, 0, d)).data, d); same(X.fromCommon(X.toCommon(d)).data, d); });
test('the page follows the unit: values, controllers, a preset; then it asks for the exact value', async () => {
  const u = open(), ctx = u.g.ctx; await P.fetch(u.api); let d = X.initPreset('x', { type1: 7, type2: 0 }); u.st.edit = Uint8Array.from(d); d = P.receive(X.setValue(0, 0, 0, 1234), d, ctx); assert.equal(T.word(d, T.SLOT(0, 0)), 1234); d = P.receive([0xb0, 16, 127], d, ctx); assert.equal(T.word(d, T.SLOT(0, 0)), 4000); d = P.receive([0xb0, 48 + 6, 0], d, ctx); assert.equal(T.word(d, T.SLOT(1, 6)), -100); assert.equal(P.receive([0xb1, 16, 1], d, ctx), null); assert.equal(P.receive([0xb0, 17, 1], d, ctx), null); same(P.receive(X.presetMessage(0, 0, VOICE()), d, ctx), VOICE());
  const n = u.sent.length; await new Promise((f) => setTimeout(f, 300)); same(u.sent[n], X.askValue(0, 0, 0)); same(u.sent[n + 1], X.askValue(0, 1, 6));
});

test('presets: lists, empty places, loading; the M-One has no places above 200', async () => {
  const u = open(), names = []; await P.slots.scanBank(u.api, 1, (i, t) => { names[i] = t; }); assert.equal(names.length, 100); assert.equal(names[0], 'My Preset 1'); assert.equal(names[10], '(empty)'); same(await P.slots.fetch(u.api, 1, 3), u.st.edit); same(u.st.edit, u.st.user[3]); await assert.rejects(() => P.slots.fetch(u.api, 1, 50), /empty/); u.sim.handle = () => []; await assert.rejects(() => P.fetch(u.api), /SysEx ID/); await assert.rejects(() => P.slots.scanBank(u.api, 1, () => {}), /No answer/);
});
test('the way a unit packs a preset is learned: check sum of bytes or of words, with or without the zero', async () => {
  for (const how of [{}, { sum: 'words' }, { zero: false }, { zero: false, sum: 'words' }]) {
    const u = open(how), first = P.slots.store(1, 40, u.g.ctx, VOICE()), ok = await def.beforeWrite(u.api, first), ms = P.slots.store(1, 40, u.g.ctx, VOICE()); if (!ok) assert.match(u.toasts[0], /send again/); assert.deepEqual(await store(u, ms), { lost: [], unread: [] }); same(u.st.user[40], VOICE());
    const file = X.presetMessage(0, 142, VOICE(), { zero: true, sum: 'bytes' }), out = def.rewriteOnSend(file, u.g.ctx) ?? [file]; assert.deepEqual(await store(u, out), { lost: [], unread: [] }); same(u.st.user[41], VOICE());
  }
  const u = open(), h = u.sim.handle; u.sim.handle = (b) => h(b).map((r) => { if (r[6] === 0x20) r[r.length - 2] ^= 5; return r; }); same(await P.fetch(u.api), u.st.edit); assert.equal(await def.beforeWrite(u.api, P.slots.store(1, 1, u.g.ctx, VOICE())), false); assert.match(u.toasts.at(-1), /Nothing is stored/); const v = open(); await P.fetch(v.api);
});
test('store: what plays stays; the copy, the read back, Put back', async () => {
  const u = open(), was = Array.from(u.st.user[2]), plays = Array.from(u.st.edit); await P.fetch(u.api); assert.deepEqual(await store(u, P.slots.store(1, 2, u.g.ctx, VOICE())), { lost: [], unread: [] }); same(u.st.user[2], VOICE()); same(u.st.edit, plays); assert.equal(await P.slots.stored(u.api, 1, 2, VOICE()), true); assert.equal(u.entries.length, 1);
  await T.putBack.run(u.api); same(u.st.user[2], was); assert.throws(() => P.slots.store(0, 1, u.g.ctx, VOICE()), /factory/); assert.match(P.slots.storeQuestion(1, 4, u.g.ctx, VOICE()), /user 5/); const x = open({ xl: true }); await P.fetch(x.api); assert.deepEqual(await store(x, P.slots.store(2, 60, x.g.ctx, VOICE())), { lost: [], unread: [] }); same(x.st.user[160], VOICE());
});

test('settings: every one live, levels as controllers, a send with another ID, Put back', async () => {
  const u = open(), d = Uint8Array.from(await S.fetch(u.api)); assert.equal(d[0], 1); for (const p of T.settingParams.filter((q) => q.key !== 'id')) for (const v of p.options ? ends(p) : range(p.max - p.min + 1).map((i) => p.min + i).filter((_, i, a) => a.length < 200 || i % 97 === 0)) { writeParam(d, p, v); S.sendParam(p, v, d, u.g.ctx).forEach((m) => { u.send(p.key === 'cc' || p.key === 'channel' ? X.setValue(0, 2, X.parse(m).at, 17) : m); }); if (p.key !== 'cc' && p.key !== 'channel') same(u.st.settings, d, `${p.key} ${v}`); else { T.sSet(d, 'cc', 1); T.sSet(d, 'channel', 17); } }
  assert.equal(S.sendParam(T.settingParams.find((p) => p.key === 'outLevel'), 0, d, u.g.ctx)[0][0], 0xb0); const was = Array.from(u.st.settings); for (const o of [{ id: 33, outLevel: -37, mix: 41, balance: 12 }, { id: 9, tapTime: 777 }]) { const w = X.initSettings(o); assert.deepEqual(await store(u, S.sendAll.build(w, u.g.ctx)), { lost: [], unread: [] }); same(u.st.settings, w); assert.equal(u.g.deviceId, o.id); }
  await T.putBack.run(u.api); await T.putBack.run(u.api); same(u.st.settings, was); assert.match(S.sendAll.question(X.initSettings({ clock: 2, channel: 0 })), /Off.*no sound/);
});
test('a unit that does not tell its levels: they stay as they are', async () => {
  const u = open({ levels: false }), d = await S.fetch(u.api); assert.equal(d[0], 0); T.sSet(u.st.settings, 'outLevel', -40); S.sendAll.build(d, u.g.ctx).forEach((m) => { assert.equal(m[0], 0xf0); u.send(m); }); assert.equal(T.sGet(u.st.settings, 'outLevel'), -40); T.settingParams.find((p) => p.key === 'mix').set(d, 50); assert.equal(d[0], 1); same(S.receive([0xb0, 73, 127], X.initSettings({ mix: 0 }), { channel: 0 }), X.initSettings({ mix: 100 }));
});

test('files: items, the ID, levels go out as controllers, questions, the complete dump with and without XL places', async () => {
  for (const xl of [false, true]) {
    const u = open({ xl }), plan = T.dumpSpec(u.g).plan(); assert.equal(plan.length, 301); const got = []; for (const s of plan) { const b = await s.read(); if (b) got.push(b); } assert.equal(got.length, 111); const msgs = got.flatMap((b) => { const o = []; let c = []; for (const x of b) { c.push(x); if (x === 0xf7) { o.push(Uint8Array.from(c)); c = []; } } return o; }), items = def.libraryItems(msgs); assert.equal(items.length, 111); same(items[0].data, u.st.settings); assert.ok(msgs.every((m) => def.recognise(m)));
    assert.match(def.sendQuestion(msgs).text, /10 user presets and the settings/); same(S.fromSyx(msgs), u.st.settings); if (xl) continue; const level = msgs.find((m) => X.parse(m).at === 5 && X.parse(m).what === 'value'); same(def.rewriteOnSend(level, u.g.ctx)[0], [0xb0, 70, 127]);
  }
  same(def.rewriteOnSend(X.askPreset(3, 1), { deviceId: 8 })[0], X.askPreset(8, 1)); same(P.fromSyx([P.toSyx(VOICE(), { deviceId: 0 })]), VOICE()); assert.match(def.describe(X.askPreset(0, 160)), /User 60/); assert.equal(def.isRequest(X.askPreset(0, 0)), true); assert.equal(def.gapAfter(X.presetMessage(0, 101, VOICE())), 500);
});
test('translator: exact for itself; every effect comes back; what has no engine is named', () => {
  const d = VOICE(); same(X.fromCommon(X.toCommon(d)).data, d); for (const type of range(24)) { const a = X.initPreset('A', { type1: type, type2: type === 0 ? 7 : 0, routing: 1 }), c = X.toCommon(a); delete c.extra; const b = X.fromCommon(c).data, types = [T.algo(b, 0), T.algo(b, 1)]; if (type === 15) assert.ok(!types.includes(15)); else assert.ok(types.includes(type), X.TYPES[type]); }
  const o = X.fromCommon({ name: 'Mix', effects: { reverb: { type: 'Hall', seconds: 30, level: 0.5 }, delay: { type: 'Echo', ms: 5000, feedback: 0.4, level: 0.3 }, modulation: { type: 'Phaser', hz: 1, level: 1 } } }); assert.deepEqual([T.algo(o.data, 0), T.algo(o.data, 1)], [7, 0]); assert.equal(T.word(o.data, T.SLOT(0, 0)), 4000); assert.equal(T.word(o.data, T.SLOT(1, 0)), 240); assert.ok(o.report.dropped.some((t) => /Phaser/.test(t))); assert.ok(X.fromCommon({ effects: {} }).report.dropped.length);
  const eq = X.fromCommon({ effects: { eq: { type: 'EQ', bands: [{ kind: 'low shelf', hz: 100, gain: 3 }, { kind: 'peak', hz: 1000, gain: -4, q: 1.4 }] }, dynamics: { stages: [{ type: 'gate', threshold: -50 }] } } }).data; assert.ok(range(2).some((e) => T.algo(eq, e) === 15) && range(2).some((e) => T.algo(eq, e) === 18));
});
test('the limits of the Connect page texts; from documents', () => { assert.equal(def.fromDocs, true); assert.match(def.coverage, /not checked on a unit/); for (const s of def.unitSetup) assert.ok(s.name.length <= 50 && s.value.length <= 45 && s.where.length <= 90 && s.need.length <= 80 && s.need.endsWith('.'), s.name); assert.equal(X.initPreset().length, SIZE); });
