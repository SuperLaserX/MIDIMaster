// TC-Helicon VoicePrism Plus (js/devices/defs/tchelicon-voiceprism*.js): messages, controls, live edits, the unit's own dumps, storing, files,
// translator, against the simulator. The unit's own OS runs in tchelicon-voiceprism-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { def, M } from '../js/devices/defs/tchelicon-voiceprism.js';
import * as X from '../js/devices/defs/tchelicon-voiceprism-common.js';
import { presetParams, setupParams, setMode, HARMONY, STYLES, toCommon, fromCommon } from '../js/devices/defs/tchelicon-voiceprism-preset.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const { range, at } = X, songParams = M.songObject.params, view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p), same = (a, b, t) => assert.deepEqual(Array.from(a), Array.from(b), t), by = (key, l = presetParams) => l.find((p) => p.key === key), values = (q) => (q.options ? [q.options[0][0], q.options[q.options.length >> 1][0], q.options.at(-1)[0]] : [q.min, Math.round((q.min + q.max) / 2), q.max]);
function open() {
  const sim = def.simulate(), toasts = [], entries = [], sent = [], traffic = [], sysex = new Set(), ctx = { channel: 0, names: {}, loaded: new Set() }; const u = { sim, toasts, entries, sent, ctx };
  u.send = (m) => { sent.push(Array.from(m)); traffic.forEach((f) => f({ dir: 'out', data: Uint8Array.from(m) })); assert.equal(sim.handle(Uint8Array.from(m)).length, 0); }; u.dump = (what) => sim.panel(what).forEach((m) => [...sysex].forEach((f) => f(m)));
  const g = { ctx, connected: true, entry: { id: 'tchelicon-voiceprism' }, host: { library: { put: async (e) => entries.push(e) } }, emit() {}, on() {}, transport: { on: (what, f) => { if (what === 'traffic') traffic.push(f); if (what === 'sysex') { sysex.add(f); return () => sysex.delete(f); } return () => {}; } }, client: { send: async (m) => u.send(m) } };
  u.g = g; u.api = { g, ctx, toast: (t) => toasts.push(t), confirm: async () => true }; M.presetObject.sendParam(by('leadlevel'), 0, X.initPreset(), ctx); M.unit.edit = null; return u;
}

test('the layout: 278 bytes in 21 groups, words even, and the messages of the unit', () => {
  assert.deepEqual([X.SIZE, X.SONG_SIZE, X.SETUP_SIZE], [278, 226, 84]); const d = X.initPreset('LEAD'); X.write(d, X.PRESET.groups[12].list.find((q) => q.p === 9), 1999); const m = X.storePreset(5, d); assert.equal(m.length, 22); assert.deepEqual(m.map((x) => x.length), [63, 29, 25, 20, 29, 29, 25, 29, 20, 29, 70, 20, 45, 43, 25, 25, 22, 22, 22, 22, 27, 8]);
  same(m[0].slice(0, 13), [0xf0, 0, 1, 0x38, 2, 1, 1, 5, 1, 1, 0, 42, 0]); same(m[21], [0xf0, 0, 1, 0x38, 2, 2, 5, 0xf7]); const [q] = X.collect(m).items; assert.deepEqual([q.kind, q.n, X.nameOf(q.data)], ['preset', 5, 'LEAD']); d[0] = 5; same(q.data, d); const s = X.demoSong(7); same(X.collect(X.storeSong(7, s)).items[0].data, s); assert.equal(X.storeSong(7, s)[1].length, 244);
  const bad = Uint8Array.from(m[3]); bad[14] ^= 1; assert.match(def.skipOnSend(bad), /damaged/); for (const x of m) assert.equal(def.skipOnSend(x), null);
});

test('the system upgrade stays out', () => { for (const b of [[0xf0, 0, 1, 0x38, 2, 4, 1, 0xf7], [0xf0, 0, 1, 0x38, 2, 5, 1, 0xf7], [0xf0, 0, 1, 0x38, 2, 6, 0xf7], [0xf0, 0, 0, 0x0b, 0, 0x3f, 0, 0x12, 0, 0x23, 0xf7]]) assert.match(def.skipOnSend(Uint8Array.from(b)), /upgrade/); });

test('live: the whole preset first, then only what differs, and the unit has the values of the editor', () => {
  const u = open(), d = X.initPreset('LIVE'), seen = new Set(), go = (p) => { const out = M.live(p, 0, d, u.ctx); assert.equal(out.sendKey, null); out.forEach(u.send); same(u.sim.state.edit, d, p.key); return out; };
  assert.equal(go(by('leadlevel')).length, 21); d[at(7, 10)] = 9; const one = go(by('leadlevel')); assert.deepEqual(one.map((m) => m.length), [18]); assert.equal(go(by('leadlevel')).length, 0);
  for (const mode of range(8)) for (const fx of range(11)) {
    if (mode && fx) continue; writeParam(d, by('mode'), mode); writeParam(d, by('fx1'), fx % 8); writeParam(d, by('fx2'), fx); for (const k of ['leadeq1', 'leadeq2', 'harmonyeq1', 'harmonyeq2']) writeParam(d, by(k), fx % 5); go(by('mode'));
    for (const p of presetParams) { if (['mode', 'fx1', 'fx2', 'leadeq1', 'leadeq2', 'harmonyeq1', 'harmonyeq2'].includes(p.key)) { seen.add(p.key); continue; } if (seen.has(p.key) && !p.dynamic) continue; for (const v of values(view(p, d))) { const q = view(p, d); if (q.hidden) break; seen.add(p.key); writeParam(d, q, v); go(p); assert.equal(readParam(d, view(p, d)), v, p.key); } }
  }
  assert.deepEqual(presetParams.filter((p) => !seen.has(p.key)).map((p) => p.key), []); X.setName(d, 'A NEW NAME'); assert.deepEqual(M.presetObject.nameField.send(d, u.ctx).map((m) => m.length), [42]); M.presetObject.slots.recall(0, 3, u.ctx).forEach(u.send); same(u.sim.state.edit, u.sim.state.presets[3]); assert.equal(M.live(by('leadlevel'), 0, d, u.ctx).length, 21, 'after a program change the whole preset again');
});

test('a delay time goes with its whole group: the unit turns the bytes of a single one around', () => { const u = open(), d = X.initPreset(); writeParam(d, by('fx1'), 2); M.live(null, 0, d, u.ctx).forEach(u.send); writeParam(d, by('adtime'), 1234); const [m, ...more] = M.live(by('adtime'), 0, d, u.ctx); assert.equal(more.length, 0); assert.equal(m[5], 1); u.send(m); assert.equal(readParam(u.sim.state.edit, by('adtime')), 1234); });

test('an assignment is written for the lead and for the harmony', () => {
  const d = X.initPreset(), l = by('leadcomp'), h = by('harmonycomp'), show = () => [d[at(15, 0)], d[at(14, 0)]]; writeParam(d, l, 1); assert.deepEqual(show(), [1, 0]); writeParam(d, h, 1); assert.deepEqual(show(), [3, 2]); writeParam(d, l, 0); assert.deepEqual(show(), [2, 2]); writeParam(d, h, 0); assert.deepEqual(show(), [0, 0]); writeParam(d, by('harmonyeq2on'), 1); assert.deepEqual([d[at(19, 1)], d[at(17, 1)], d[at(18, 1)]], [2, 2, 0]);
});

test('names of the voicings follow the mode, a change keeps the interval', () => {
  const d = X.initPreset(), v = by('v1voicing'), t = () => formatParam(view(v, d), readParam(d, view(v, d))); assert.equal(t(), '3rd up'); setMode(d, 2); assert.equal(t(), '+4'); setMode(d, 3); assert.equal(t(), '3rd up'); d[at(9, 7)] = 7; assert.equal(t(), 'Unison'); setMode(d, 5); assert.equal(t(), 'Unison'); setMode(d, 6); assert.ok(view(v, d).hidden); assert.equal(view(v, X.initPreset()).options.length, 29); assert.deepEqual(STYLES.map(([, l]) => l.length), [36, 25, 17, 25, 17]);
  const s = (key, x) => { const p = view(by(key), d); writeParam(d, p, p.parse(x)); return formatParam(p, readParam(d, p)); }; assert.equal(s('v1pan', 'L 45'), 'L 45 %'); assert.equal(s('v1pan', 'c'), 'Center'); assert.equal(s('v1level', '-30'), '-30 dB'); assert.equal(s('v1level', 'off'), 'Off'); assert.equal(s('v1vibrate', '5.5'), '5.5 Hz'); assert.equal(s('leadgate', 'off'), 'Off'); assert.equal(s('v2gender', '-20'), '-20'); assert.equal(s('leadeq1gain', '+3'), '+3 dB');
});

test('reading: the dump that is started on the unit', async () => {
  const u = open(), one = M.presetObject.fetch(u.api); u.dump('preset'); same(await one, u.sim.state.presets[0]); assert.match(u.toasts[0], /UTILITY/); const S = M.presetObject.slots, names = [], all = S.scanBank(u.api, 0, (i, t) => { names[i] = t; }); u.dump('presets'); await all; assert.equal(names.length, 128); assert.equal(names[1], 'WIDE QUARTET'); same(await S.fetch(u.api, 0, 77), u.sim.state.presets[77]);
  const s = M.songObject.fetch(u.api); u.dump('song'); same(await s, u.sim.state.songs[0]); const T = M.songObject.slots.fetch(u.api, 0, 49); u.dump('songs'); same(await T, u.sim.state.songs[49]);
});

test('storing: the number goes with it, a backup when the editor has the old one, Put back', async () => {
  const u = open(), S = M.presetObject.slots, d = X.initPreset('MINE'); assert.match(S.storeQuestion(0, 99, u.ctx, d), /has not received/); let ms = S.store(0, 99, u.ctx, d); assert.equal(await def.beforeWrite(u.api, ms), true); assert.equal(u.entries.length, 0); ms.forEach(u.send); assert.equal(X.nameOf(u.sim.state.presets[99]), 'MINE'); assert.equal(u.sim.state.refused, 0); assert.ok(!M.putBack.available());
  const all = M.need(u.api, 'preset'); u.dump('presets'); await all; const was = Uint8Array.from(u.sim.state.presets[4]); assert.match(S.storeQuestion(0, 4, u.ctx, d), /replaces "STUDIO DOUBLE"\.$/); ms = S.store(0, 4, u.ctx, d); await def.beforeWrite(u.api, ms); assert.equal(u.entries.length, 1); ms.forEach(u.send); await M.putBack.run(u.api); same(u.sim.state.presets[4], was); u.send(X.storeMessage(9)); assert.equal(u.sim.state.refused, 1);
  const s = X.initSong('TUNE'), T = M.songObject.slots.store(0, 12, u.ctx, s); await def.beforeWrite(u.api, T); T.forEach(u.send); assert.equal(X.nameOf(u.sim.state.songs[12]), 'TUNE'); assert.equal(u.sim.state.songs[12][0], 12); assert.equal(M.presetObject.sendAll.memory, false);
});

test('songs: length, harmony of a step, the mode of a known preset', () => {
  open(); const d = X.initSong(), q = (k) => by(k, songParams); assert.ok(view(q('p2'), d).hidden); writeParam(d, q('length'), 50); assert.ok(!view(q('p50'), d).hidden); for (const v of range(HARMONY.length)) { writeParam(d, q('h50'), v); assert.equal(readParam(d, q('h50')), v); } same(X.cleanSong(d), d); same(X.collect(X.storeSong(0, d)).items[0].data, d); assert.equal(HARMONY.length, 36);
  M.unit.presets.set(3, X.demoPreset(3)); writeParam(d, q('p7'), 3); assert.equal(HARMONY[readParam(d, q('h7'))][1], 3); M.unit.presets.clear();
});

test('the setup: each control by its own message; the filter that ignores SysEx is not offered', () => {
  const u = open(), d = X.initSetup(); for (const p of setupParams) { if (p.key === 'channel' || p.key === 'filter') continue; for (const v of values(view(p, d))) { writeParam(d, p, v); M.setupObject.sendParam(p, v, d, u.ctx).forEach(u.send); same(u.sim.state.setup, d, p.key); } } assert.equal(M.setupObject.sendAll.build(d).length, setupParams.length); assert.deepEqual(by('filter', setupParams).options.map((o) => o[0]), [0, 2]); same(M.setupObject.fromSyx(M.setupObject.toSyx(d)), d); assert.equal(new Set(setupParams.map((p) => p.offset)).size, setupParams.length);
});

test('files: the list of what is in one', () => {
  const st = def.simulate(), l = def.libraryItems([...st.panel('presets'), ...st.panel('songs'), X.presetMessages(X.initPreset())[3], ...X.presetMessages(X.initPreset('E'))]); assert.equal(l.length, 128 + 50 + 1 + 1); assert.deepEqual([l[4].label, l[4].name, l[4].msgs.length, l[130].label, l[178].label, l[179].object], ['Preset 5', 'STUDIO DOUBLE', 22, 'Song 3', 'Edit buffer', null]); assert.match(def.sendQuestion(st.panel('presets')).text, /128 presets/); assert.equal(def.sendQuestion(X.presetMessages(X.initPreset())), null); assert.equal(def.describe(Uint8Array.of(0xf0, 1, 0xf7)), null); assert.match(def.describe(st.panel('presets')[0]), /THIRD ABOVE/);
  const c = X.clean(new Uint8Array(X.SIZE).fill(255)); same(X.clean(c), c);
});

test('translator: exact within the unit, near for others', () => {
  for (const n of range(48)) { const d = X.demoPreset(n), c = toCommon(d); same(fromCommon(c).data, d); delete c.extra; const r = fromCommon(c); assert.equal(X.nameOf(r.data), X.nameOf(d)); if (d[at(9, 0)] === 1) range(4).filter((v) => d[at(1, 1, v)]).forEach((v) => { for (const o of [at(9, 7 + v), at(1, 0, v), at(1, 2, v), at(2, 0, v), at(3, 0, v)]) assert.equal(r.data[o], d[o]); }); if (d[at(13, 0)] > 5) { assert.equal(r.data[at(13, 0)], d[at(13, 0)]); assert.equal(r.data[at(13, 1)], d[at(13, 1)]); } }
  const r = fromCommon({ name: 'x', effects: { reverb: { type: 'PLATE', time: 1.4, level: 0.5 }, delay: { type: 'DELAY', time: 0.4, feedback: 0.5, level: 0.5 }, chorus: { hz: 1 } } }); assert.deepEqual([r.data[at(13, 0)], r.data[at(12, 0)]], [7, 2]); assert.equal(readParam(r.data, by('adtime')), 400); assert.match(r.report.dropped.join(), /chorus/);
});
