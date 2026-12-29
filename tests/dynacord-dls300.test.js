// Dynacord DLS 300 (js/devices/defs/dynacord-dls300.js): messages, controls, live edits, loading, storing, assignments, settings, files, translator, against
// the simulator. The unit's own program runs in dynacord-dls300-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as X from '../js/devices/defs/dynacord-dls300.js';
import { formatParam, writeParam } from '../js/core/model/memmap.js';

const { def, SIZE, unit } = X, [P, A, S] = def.objects, T = X._test;
const range = (n) => Array.from({ length: n }, (_, i) => i), same = (a, b, t) => assert.deepEqual(Array.from(a), Array.from(b), t), lo = (p) => p.min ?? p.options[0][0], hi = (p) => p.max ?? p.options.at(-1)[0];
function open() {
  const sim = def.simulate(), entries = [], sent = [], ctx = { channel: 0, data: {}, names: {}, loaded: new Set() }, send = (m) => { sent.push(Array.from(m)); return sim.handle(Uint8Array.from(m)); };
  const g = { ctx, connected: true, entry: { id: 'dynacord-dls300' }, objectData: {}, names: {}, host: { library: { put: async (e) => entries.push(e) } }, emit() {}, on() {}, setSlotName(k, bank, i, t) { this.names[`${k}:${bank}:${i}`] = t; }, setObjectData(k, d) { this.objectData[k] = d; },
    client: { send: async (m) => { send(m); }, request: async (m, { match }) => { const r = send(m).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  return { sim, st: sim.state, entries, sent, ctx, send, g, api: { g, ctx, toast() {}, confirm: async () => true, send: (l) => l.forEach(send) } };
}
const VOICE = () => X.initProgram({ rotors: 1, effect: 1, front: 0, balance: -30, crossover: 2, bassSpeed: 33, trebleSpeed: 101, bassPan: -7, treblePan: 7, trebleEdge: 15, bassDir: 1, trebleRoom: 7, distortion: 11, output: -8, room: 99, roomSize: 13, toneBass: -5, tone48: 5, tone87: 3, tone125: -2, tone1500: 1, toneTreble: 4, passBass: -5, passMid: -1, passTreble: -3 });
const store = async (u, ms) => { assert.equal(await def.beforeWrite(u.api, ms), true); ms.forEach(u.send); return def.afterSend(u.api, ms); };

test('the messages: blocks of 7 bytes in 8 with a check byte; damaged ones are found', () => {
  same(X.askEdit(0), [0xf0, 0x30, 0, 0x1e, 0x11, 0xf7]); same(X.setMessage(3, 0, 5), [0xf0, 0x30, 3, 0x1e, 0x30, 0, 5, 0xf7]); same(X.setMessage(0, 17, -7), [0xf0, 0x30, 0, 0x1e, 0x30, 17, 121, 0xf7]);
  const d = VOICE(), m = X.editMessage(0, d); assert.equal(m.length, 6 + 33); assert.equal(m.slice(5, -1).reduce((a, x) => a + x, 0) & 127, 0); same(X.parse(m).data, d); same(X.parse(X.storeMessage(0, 2, d)).data, d); assert.equal(X.parse(X.storeMessage(0, 2, d)).n, 2);
  const bad = Uint8Array.from(m); bad[9] ^= 1; for (const x of [bad, X.storeMessage(0, 4, d), X.loadMessage(0, 17), X.loadMessage(0, 0), X.setMessage(0, 38, 1, 1), X.msg(0, 0x15, [4])]) { assert.equal(X.parse(x).what, 'broken'); assert.match(def.skipOnSend(x), /damaged/); } assert.equal(def.skipOnSend(m), null);
});
test('messages that could harm the unit never go out', () => { for (const fn of [0x50, 0x52, 0x54, 0x56, 0x77, 0x78]) assert.match(def.skipOnSend(X.msg(0, fn, [1, 2, 3])), /program memory/); assert.match(def.skipOnSend([0xff]), /reset/); });

test('values as the display shows them; typed values find their place', () => {
  const show = (k, v) => formatParam(T.by(k), v); assert.equal(show('bassSpeed', 0), '0'); assert.equal(show('bassSpeed', 127), '99'); assert.equal(show('room', 127), '15'); assert.equal(show('balance', -64), '-9'); assert.equal(show('balance', 0), '0'); assert.equal(show('balance', 63), '+9'); assert.equal(show('output', -8), '--'); assert.equal(show('output', 3), '+3 dB');
  for (const p of [...X.params, ...T.settingParams]) if (p.parse) for (let v = p.min; v <= p.max; v++) assert.equal(formatParam(p, p.parse(formatParam(p, v))), formatParam(p, v), `${p.key} ${v}`); assert.equal(new Set(X.params.map((p) => p.idx)).size, X.params.length);
});

test('live: every control sends its parameter; Send sends all', async () => {
  const u = open(); const d = Uint8Array.from(await P.fetch(u.api)); for (const p of X.params) for (const v of [lo(p), hi(p)]) { writeParam(d, p, v); P.sendParam(p, v, d, u.ctx).forEach(u.send); assert.ok(X.same28(u.st.edit, d), `${p.key} ${v}`); }
  assert.equal(P.sendAll.memory, false); P.sendAll.build(VOICE(), u.ctx).forEach(u.send); same(u.st.edit, VOICE()); assert.equal(u.sent.filter((m) => [0x34, 0x32, 0x15].includes(m[4])).length, 0);
});
test('changes on the panel come to the page: one value, several, a whole program', () => {
  let d = X.initProgram(); d = P.receive(X.setMessage(127, 36, 0, 1), d); assert.equal(T.by('rotors').get(d), 0); d = P.receive(X.setMessage(127, 38, 1), d); assert.equal(T.by('effect').get(d), 0); d = P.receive(X.setMessage(127, 17, -5, 6), d); assert.equal(T.by('bassPan').get(d), -5); assert.equal(T.by('treblePan').get(d), 6); same(P.receive(X.editMessage(127, VOICE()), d), VOICE()); assert.equal(P.receive(X.askEdit(0), d), null);
});

test('loading keeps stop, slow, fast and bypass; the list of programs', async () => {
  const u = open(); P.sendAll.build(X.initProgram({ rotors: 0, effect: 0 }), u.ctx).forEach(u.send); const d = await P.slots.fetch(u.api, 0, 1); assert.ok(X.same28(d, u.st.users[1], true)); assert.equal(T.by('rotors').get(d), 0); assert.equal(T.by('effect').get(d), 0); same(await P.slots.fetch(u.api, 1, 12), u.st.edit); same(u.sent.at(-2), X.loadMessage(0, 16)); same(P.slots.recall(1, 0, u.ctx)[0], X.loadMessage(0, 4));
  const names = []; await P.slots.scanBank(u.api, 0, (i, t) => { names[i] = t; }); assert.deepEqual(names, u.st.users.map((x) => X.summary(x))); await P.slots.scanBank(u.api, 1, (i, t) => { names[i] = t; }); assert.equal(names.length, 13); u.sim.handle = () => []; await assert.rejects(() => P.fetch(u.api), /MIDI channel/);
});
test('store: one program, what plays stays; a backup of everything once; read back; Put back', async () => {
  const u = open(), was = u.st.users.map((x) => Array.from(x)), plays = Array.from(u.st.edit); assert.match(P.slots.storeQuestion(0, 1, u.ctx), /program 2\?/); assert.deepEqual(await store(u, P.slots.store(0, 1, u.ctx, VOICE())), { lost: [], unread: [] }); same(u.st.users[1], VOICE()); same(u.st.users[0], was[0]); same(u.st.edit, plays); assert.equal(await P.slots.stored(u.api, 0, 1, VOICE()), true);
  assert.equal(u.entries.length, 1); await store(u, P.slots.store(0, 2, u.ctx, VOICE())); assert.equal(u.entries.length, 1); await T.putBack.run(u.api); await T.putBack.run(u.api); u.st.users.forEach((x, i) => same(x, was[i])); assert.equal(unit.undo.length, 0); assert.throws(() => P.slots.store(1, 0, u.ctx, VOICE()), /presets/);
});

test('MIDI assignments: event, value and match; hidden where they do nothing', async () => {
  const u = open(), m = X.initMap(), p = (k) => T.mapParams.find((q) => q.key === k), view = (k) => ({ ...p(k), ...p(k).dynamic(m) }); assert.equal(view('v1').hidden, true); writeParam(m, p('f1'), 2); same(m.slice(2, 4), [2, 121]); assert.equal(view('v1').label, 'Note'); assert.equal(view('v1').options[60][1], '60 C4'); writeParam(m, p('f4'), 6 + 64); writeParam(m, p('v4'), 0); writeParam(m, p('x4'), 0); same(m.slice(8, 10), [70, 0]);
  writeParam(m, p('f2'), 0x7f); assert.equal(view('v2').label, 'Program change'); assert.equal(view('v2').options[0][1], '1'); writeParam(m, p('f0'), 70); writeParam(m, p('x0'), 0); assert.equal(view('v0').hidden, true); writeParam(m, p('f8'), 0x80); same(m.slice(16, 18), [0x80, 0]); writeParam(m, p('f8'), 255); same(m.slice(16, 18), [255, 255]); assert.ok(p('f7').options.some(([v, t]) => v === 7 && /CC 1 Mod/.test(t)));
  assert.equal(A.sendAll.memory, true); const was = Array.from(u.st.map); assert.deepEqual(await store(u, A.sendAll.build(m, u.ctx)), { lost: [], unread: [] }); same(await A.fetch(u.api), m); await T.putBack.run(u.api); same(u.st.map, was);
});
test('settings: channel, start program, peak; MIDI is never switched off', async () => {
  const u = open(), d = Uint8Array.from(await S.fetch(u.api)), p = (k) => T.settingParams.find((q) => q.key === k); writeParam(d, p('channel'), 4); assert.equal(d[1] & 0x30, 0); writeParam(d, p('start'), 12); assert.equal(d[0] & 31, 12); assert.match(S.sendAll.question(d), /channel 5/); u.ctx.channel = 4; assert.deepEqual(await store(u, S.sendAll.build(d, u.ctx)), { lost: [], unread: [] }); u.ctx.channel = 3; await assert.rejects(() => S.fetch(u.api)); assert.equal(p('start').options.length, 13); d[0] = 0x4e; assert.match(p('start').dynamic(d).options.at(-1)[1], /test/);
  const off = Uint8Array.from(d); off[1] |= 0x20; assert.equal(X.parse(def.rewriteOnSend(X.settingsMessage(0, off), { channel: 0 })[0]).data[1] & 0x30, 0x10);
});

test('files: programs one by one, another channel, the whole memory as its parts', () => {
  const progs = Uint8Array.from([1, 2, 3].flatMap((n) => Array.from(T.demo(n)))), lib = X.programsMessage(0, progs), items = def.libraryItems([lib, X.mapMessage(0, X.initMap()), X.settingsMessage(0, X.initSettings()), X.editMessage(0, VOICE())]); assert.equal(items.length, 6); assert.match(def.sendQuestion(items[1].msgs).text, /program 2 of/); assert.match(def.sendQuestion([lib]).text, /programs 1, 2, 3/); assert.equal(def.sendQuestion([X.editMessage(0, VOICE())]), null);
  const e = new Uint8Array(128); e.set(X.initMap(), 0); e.set(X.initSettings(), 26); range(3).forEach((i) => e.set(progs.slice(SIZE * i, SIZE * (i + 1)), 34 + 30 * i)); const raw = X.msg(127, 0x79, X.pack(e)), out = def.rewriteOnSend(raw, { channel: 6 }); assert.deepEqual(out.map((m) => X.parse(m).what), ['programs', 'map', 'settings']); same(X.parse(out[0]).data, progs); assert.equal(X.parse(out[2]).ch, 6); assert.match(def.sendQuestion([raw]).text, /programs 1, 2, 3, the MIDI assignments, the settings/); assert.equal(def.libraryItems([raw]).length, 5);
  assert.equal(def.rewriteOnSend(lib, { channel: 0 }), null); assert.equal(X.parse(def.rewriteOnSend(lib, { channel: 2 })[0]).ch, 2); unit.target = 2; same(P.fromSyx([lib]), T.demo(2)); same(P.fromSyx([raw]), T.demo(2)); same(A.fromSyx([raw]), X.initMap()); assert.match(def.describe(X.loadMessage(0, 5)), /load preset 2/); assert.equal(def.recognise(raw), true); assert.equal(def.isRequest(X.askPrograms(0)), true);
});

test('translator: exact for itself; a rotary speaker, distortion, room and tone from others', () => {
  const d = VOICE(), c = X.toCommon(d); assert.equal(c.effects.modulation.type, 'Rotary'); same(X.fromCommon(c).data, d); delete c.extra; const back = X.fromCommon(c, X.initProgram()).data; for (const k of ['bassSpeed', 'trebleSpeed', 'bassRatio', 'trebleUp', 'distortion', 'room', 'roomSize', 'balance', 'rotors', 'toneBass']) assert.equal(T.by(k).get(back), T.by(k).get(d), k);
  const o = X.fromCommon({ effects: { modulation: { type: 'LESLIE', rate: 0.5, depth: 1, level: 1 }, delay: { type: 'Echo', level: 1 } } }); assert.equal(T.by('trebleSpeed').get(o.data), 64); assert.equal(T.by('trebleVibrato').get(o.data), 15); assert.ok(o.report.dropped.some((t) => /delay/.test(t))); assert.ok(X.fromCommon({ effects: { modulation: { type: 'Phaser', level: 1 } } }).report.dropped.length);
});
test('the limits of the Connect page texts', () => { for (const s of def.unitSetup) assert.ok(s.name.length <= 50 && s.value.length <= 45 && s.where.length <= 90 && s.need.length <= 80 && s.need.endsWith('.') && (s.more || '').length <= 170, s.name); });
