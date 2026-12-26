// TC-Helicon VoiceLive (js/devices/defs/tchelicon-voicelive*.js): messages, controls, live edits, storing, files, translator, against the simulator.
// The unit's own OS runs in tchelicon-voicelive-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { def, M } from '../js/devices/defs/tchelicon-voicelive.js';
import * as X from '../js/devices/defs/tchelicon-voicelive-common.js';
import { presetParams, setMode, setupParams, songParams, toCommon, fromCommon, panText } from '../js/devices/defs/tchelicon-voicelive-preset.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const { range, val } = X, view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p), same = (a, b, t) => assert.deepEqual(Array.from(a), Array.from(b), t), by = (key, l = presetParams) => l.find((p) => p.key === key), wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
function open(id = 0) {
  const sim = def.simulate(), toasts = [], entries = [], sent = [], traffic = [], on = {}, ctx = { channel: 0, deviceId: id, names: {}, loaded: new Set() }, tell = (dir, m) => traffic.forEach((f) => f({ dir, data: Uint8Array.from(m) })); sim.state.id = id;
  const u = { sim, toasts, entries, sent, ctx, on, tell }; u.send = (m) => { sent.push(Array.from(m)); tell('out', m); const r = sim.handle(Uint8Array.from(m)); r.forEach((x) => tell('in', x)); return r; };
  const g = { ctx, connected: true, entry: { id: 'tchelicon-voicelive' }, unitHolds: new Set(), set: [], setObjectData(k, d, how) { g.set.push([k, d, how]); }, host: { library: { put: async (e) => entries.push(e) } }, emit() {}, on: (k, f) => { on[k] = f; }, transport: { on: (what, f) => { if (what === 'traffic') traffic.push(f); return () => {}; } },
    client: { send: async (m) => { u.send(m); }, request: async (m, { match }) => { const r = u.send(m).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  u.g = g; u.api = { g, ctx, toast: (t) => toasts.push(t), confirm: async () => true }; M.unit.dumpAt = -1e9; M.unit.sentAt = 0; return u;
}
const values = (q) => (q.options ? q.options.map((o) => o[0]) : [q.min, Math.round((q.min + q.max) / 2), q.max]);

test('the messages: lengths, packing, checksums, both ways', () => {
  const d = X.initPreset('Lead'); d[X.AT.maps] = 53; d[X.AT.maps + 1] = 54; X.setVal(d, 2, -50); const m = X.presetMessage(5, 0, d); assert.equal(m.length, 404); same(m.slice(0, 9), [0xf0, 0, 1, 0x38, 5, 0x4e, 0x20, 0, 0]); same(M.parse(m).data, d); assert.equal(val(M.parse(m).data, 2), -50);
  same(m.slice(38, 42), [53, 54 << 1 & 127, (50 << 2 & 127) | (54 >> 6), 50 >> 5], 'three entries in a word, the first one low');
  const s = X.demoSong(3), t = X.songMessage(0, 49, s); assert.equal(t.length, 150); same(M.parse(t).data, s); const u = X.initSetup(), w = X.setupMessage(0, u); assert.equal(w.length, 229); same(M.parse(w).data, u);
  for (const x of [m, t, w]) { const bad = Uint8Array.from(x); bad[60] ^= 1; assert.equal(M.parse(bad).what, 'broken'); assert.match(def.skipOnSend(bad), /damaged/); assert.equal(def.skipOnSend(x), null); }
  assert.match(def.skipOnSend(X.msg(0, 0x31, 1)), /maps/); assert.match(def.skipOnSend(X.msg(0, 0x33, 1)), /unknown/); assert.deepEqual([M.parse(X.valueMessage(0, 0, 57, -21)).v, M.parse(X.valueMessage(0, 0, 56, 1800)).v], [-21, 1800]); assert.equal(M.parse([0xf0, 0, 1, 0x38, 0, 2, 0xf7, 1, 0xf7]), null);
});

test('live: each control of the preset and the setup, and the unit has the value of the editor', () => {
  const u = open(3), d = X.initPreset('Live'); X.setVal(d, 61, 5); M.presetObject.sendAll.build(d, u.ctx).forEach(u.send); same(u.sim.state.edit, d); const seen = new Set();
  for (const mode of range(4)) {
    writeParam(d, by('mode'), mode); M.live(by('mode'), mode, d, u.ctx).forEach(u.send); same(u.sim.state.edit, d, `mode ${mode}`);
    for (const p of presetParams) { if (p.key === 'mode') continue; if (p.key === 'cor0') writeParam(d, by('corscale'), 5); for (const v of values(view(p, d))) { const q = view(p, d); if (q.hidden) break; seen.add(p.key); writeParam(d, q, v); M.unit.dumpAt = -1e9; const out = M.live(p, v, d, u.ctx); assert.equal(out[0].length, p.id === null ? 404 : 12); out.forEach(u.send); same(u.sim.state.edit, d, `${p.key} ${v}`); } }
  }
  assert.equal(seen.size + 1, presetParams.length, 'every control was visible'); const s = X.initSetup(); u.send(X.setupMessage(3, s));
  for (const p of setupParams) for (const v of values(view(p, s))) { writeParam(s, p, v); M.liveSetup(p, v, s, u.ctx).forEach(u.send); same(u.sim.state.setup, s, p.key); }
  assert.equal(new Set(presetParams.filter((p) => p.id !== null).map((p) => p.id)).size, 74, 'all 75 values but the mode have their own message');
});

test('after a whole send, everything goes whole for a moment', () => {
  const u = open(), d = X.initPreset(); assert.equal(M.live(by('hlevel'), 0, d, u.ctx)[0].length, 12); M.live(by('mode'), 0, d, u.ctx); assert.equal(M.live(by('hlevel'), 0, d, u.ctx).sendKey, 'preset:edit'); M.unit.dumpAt = -1e9;
});

test('the mode decides the names of the voicings, and a change keeps the interval', () => {
  const d = X.initPreset(), v = by('v1voicing'), t = () => formatParam(view(v, d), val(d, 1)); assert.equal(t(), '3rd up'); setMode(d, 2); assert.equal(t(), '+4'); assert.equal(view(v, d).label, 'Shift, semitones'); setMode(d, 0); assert.equal(t(), '3rd up'); X.setVal(d, 1, 14); setMode(d, 1); assert.equal(t(), 'Unison'); setMode(d, 3); assert.ok(view(v, d).hidden);
  const s = by('v1voicing').options; assert.deepEqual([s[0][1], s[7][1], s[13][1], s[14][1], s[21][1], s[28][1]], ['2 octaves down', 'Octave down', '2nd down', 'Unison', 'Octave up', '2 octaves up']); assert.equal(view(by('type'), (setMode(d, 1), d)).options.length, 17); assert.ok(view(by('root'), (setMode(d, 2), d)).hidden);
});

test('values as text, and typed ones', () => {
  const d = X.initPreset(), t = (key) => { const p = view(by(key), d); return formatParam(p, readParam(d, p)); }, type = (key, s) => { const p = by(key); writeParam(d, p, p.parse(s)); return t(key); };
  assert.equal(type('v1level', '-6 dB'), '-6 dB'); assert.equal(type('v1level', 'off'), 'Off'); assert.equal(type('rev0', 'off'), 'Off'); assert.equal(val(d, 43), -20); assert.equal(type('rev0', '-31'), '-31 dB'); assert.equal(type('v1pan', 'L30'), 'L30'); assert.equal(type('v1pan', 'r7'), 'R7'); assert.equal(type('v1pan', 'c'), 'Center'); assert.deepEqual([0, 1, 49, 50, 58, 59, 107, 108].map(panText), ['Left', 'L49', 'L1', 'Center', 'Center', 'R1', 'R49', 'Right']);
  assert.equal(type('decay', '2.5'), '2.5 s'); const s = X.initSetup(), tune = by('tune', setupParams); assert.equal(formatParam(tune, readParam(s, tune)), '440.0 Hz'); assert.equal(tune.parse('442'), 44); assert.equal(formatParam(by('split', setupParams), 60), 'C4');
});

test('the custom correction scale is a list of its notes, never empty', () => {
  const d = X.initPreset(); X.setVal(d, 61, 5); for (const i of range(12)) writeParam(d, by(`cor${i}`), 0); assert.equal(d[X.AT.count], 1); writeParam(d, by('cor0'), 1); writeParam(d, by('cor7'), 1); writeParam(d, by('cor11'), 0); assert.equal(d[X.AT.count], 2); same(d.slice(X.AT.scale, X.AT.scale + 3), [50, 57, 0]);
});

test('presets, songs and the setup: names, store with a backup, Put back', async () => {
  const u = open(9), S = M.presetObject.slots, names = [], d = X.initPreset('Mine'); await M.presetObject.fetch(u.api); await S.scanBank(u.api, 0, (i, t) => { names[i] = t; }); assert.equal(names.length, 99); assert.equal(names[0], 'Third Above');
  const was = Uint8Array.from(u.sim.state.presets[98]), ms = S.store(0, 98, u.ctx, d); assert.equal(await def.beforeWrite(u.api, ms), true); assert.equal(u.entries.length, 1); ms.forEach(u.send); same(u.sim.state.presets[98], d); assert.equal(await S.stored(u.api, 0, 98, d), true); await M.putBack.run(u.api); same(u.sim.state.presets[98], was); assert.ok(!M.putBack.available());
  const s = X.initSong('Tune'), T = M.songObject.slots; T.store(0, 48, u.ctx, s).forEach(u.send); same(u.sim.state.songs[48], s); same(await T.fetch(u.api, 0, 48), s); M.songObject.sendAll.build(s, u.ctx).forEach(u.send); same(u.sim.state.song, s); assert.equal(M.songObject.sendAll.memory, false);
  const set = await M.setupObject.fetch(u.api); X.setSetup(set, 11, 44); const w = [M.setupObject.sendAll.build(set, u.ctx)]; await def.beforeWrite(u.api, w); w.forEach(u.send); assert.deepEqual(await def.afterSend(u.api, w), { lost: [], unread: [] }); assert.ok(M.putBack.available());
  S.recall(0, 4, u.ctx).forEach(u.send); same(u.sim.state.edit, u.sim.state.presets[4]); const old = u.sim.handle; u.sim.handle = (b) => (M.parse(b)?.what === 'preset' ? [] : old(b)); assert.deepEqual(await def.afterSend(u.api, ms), { lost: ['preset 99'], unread: [] });
  u.sim.state.id = 1; await assert.rejects(M.presetObject.fetch(u.api), /SYXID/);
});

test('a knob on the unit: the editor reads the edit buffer again', async () => {
  const u = open(); await M.presetObject.fetch(u.api); u.g.unitHolds.add('preset'); X.setVal(u.sim.state.edit, 27, 3); u.tell('in', [0xb0, 12, 12]); await wait(650); assert.equal(u.g.set.length, 1); assert.equal(val(u.g.set[0][1], 27), 3); u.g.unitHolds.add('setup'); u.tell('in', [0xb0, 13, 12]); await wait(650); assert.deepEqual(u.g.set.map((x) => x[0]), ['preset', 'preset', 'setup']);
  M.live(by('hlevel'), 0, X.initPreset(), u.ctx); u.tell('in', [0xb0, 12, 12]); await wait(900); assert.equal(u.g.set.length, 3, 'not after the editor\'s own change'); u.on.destroyed();
});

test('songs: length, steps with their scale or chord', () => {
  const d = X.initSong(), q = (k) => by(k, songParams); assert.equal(X.stepsOf(d), 1); writeParam(d, q('length'), 5); assert.equal(X.stepsOf(d), 5); assert.ok(view(q('p6'), d).hidden); assert.ok(!view(q('p5'), d).hidden); writeParam(d, q('p5'), 99); for (const v of range(25)) { writeParam(d, q('h5'), v); assert.equal(readParam(d, q('h5')), v); same(X.cleanSong(d), d); same(M.parse(X.songMessage(0, 1, d)).data, d); }
  writeParam(d, q('length'), 2); same(X.cleanSong(d), d); writeParam(d, q('length'), 30); assert.equal(X.stepsOf(d), 30); same(M.parse(X.songMessage(0, 1, d)).data, d);
});

test('what is out of range is made right before it goes out, and the ID of the unit is set', () => {
  const c = X.clean(new Uint8Array(X.SIZE).fill(255)); same(X.clean(c), c); const d = X.initPreset(); X.setVal(d, 26, 99); const out = def.rewriteOnSend(X.presetMessage(0, 4, d), { deviceId: 7 }); const m = M.parse(out[0]); assert.deepEqual([m.id, m.n, val(m.data, 26)], [7, 4, 6]); assert.equal(def.rewriteOnSend(X.presetMessage(0, 4, X.initPreset()), { deviceId: 0 }), null);
  assert.match(def.sendQuestion([X.presetMessage(0, 4, d), X.songMessage(0, 1, X.initSong())]).text, /1 preset, 1 song/); assert.equal(def.sendQuestion([X.presetMessage(0, 0, d)]), null);
});

test('files: the list of what is in one', () => {
  const l = def.libraryItems([X.presetMessage(0, 3, X.demoPreset(2)), X.songMessage(0, 2, X.demoSong(1)), X.setupMessage(0, X.initSetup()), X.ask.setup(0)]); assert.deepEqual(l.map((i) => [i.label, i.object]), [['Preset 3', 'preset'], ['Song 2', 'song'], ['Setup', 'setup'], ['VoiceLive request: setup', null]]); assert.equal(def.describe(Uint8Array.of(0xf0, 1, 0xf7)), null); assert.ok(!setupParams.find((p) => p.key === 'filter').options.some(([v]) => v > 1), 'the filter that ignores SysEx is not offered');
});

test('translator: exact within the unit, near for others', () => {
  for (const n of range(30)) { const d = X.demoPreset(n), c = toCommon(d); same(fromCommon(c).data, d); delete c.extra; const r = fromCommon(c); assert.equal(X.nameOf(r.data), X.nameOf(d)); if (val(d, 24) === 2) range(4).filter((v) => val(d, 65 + v)).forEach((v) => { assert.equal(val(r.data, 6 * v + 1), val(d, 6 * v + 1)); assert.equal(val(r.data, 6 * v), val(d, 6 * v)); assert.ok(Math.abs(val(r.data, 6 * v + 5) - val(d, 6 * v + 5)) < 2); }); assert.equal(val(r.data, 50), val(d, 50)); }
  const r = fromCommon({ name: 'Bass', effects: { distortion: { level: 1 } } }); assert.match(r.report.dropped.join(), /distortion/); assert.equal(X.nameOf(r.data), 'Init');
});

test('a complete dump: one part for every preset, song and the setup, each one a message that goes back as it is', async () => {
  const u = open(), parts = M.dumpSpec(u.g).plan(); assert.equal(parts.length, X.PRESETS + X.SONGS + 1); assert.equal(new Set(parts.map((p) => p.label)).size, parts.length);
  for (const p of [parts[0], parts[98], parts[99], parts.at(-1)]) { const m = X.parse(await p.read()), [kind, n] = p.label.toLowerCase().split(' '); assert.equal(m.what, kind); if (n) assert.equal(m.n, Number(n)); assert.equal(M.refused(await p.read()), null); }
  assert.equal(typeof def.missingParts, 'function');
});
