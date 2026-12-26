// TC-Helicon VoiceWorks (js/devices/defs/tchelicon-voiceworks*.js): the document's messages, controls, live edits, storing, files, translator, against the simulator.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { def, M } from '../js/devices/defs/tchelicon-voiceworks.js';
import * as X from '../js/devices/defs/tchelicon-voiceworks-common.js';
import * as L from '../js/devices/defs/tchelicon-voicelive-common.js';
import * as P from '../js/devices/defs/tchelicon-voiceworks-preset.js';
import * as VL from '../js/devices/defs/tchelicon-voicelive-preset.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const { range, val } = L, view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p), same = (a, b, t) => assert.deepEqual(Array.from(a), Array.from(b), t), by = (key, l = P.presetParams) => l.find((p) => p.key === key);
function open(id = 0, low = false) {
  X.order.low = false; const sim = X.simulate(low), toasts = [], entries = [], sent = [], ctx = { channel: 0, deviceId: id, names: {}, loaded: new Set() }; sim.state.id = id; const u = { sim, toasts, entries, sent, ctx }; u.send = (m) => { sent.push(Array.from(m)); return sim.handle(Uint8Array.from(m)); };
  u.g = { ctx, connected: true, entry: { id: 'tchelicon-voiceworks' }, host: { library: { put: async (e) => entries.push(e) } }, emit() {}, client: { send: async (m) => { u.send(m); }, request: async (m, { match }) => { const r = u.send(m).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  u.api = { g: u.g, ctx, toast: (t) => toasts.push(t), confirm: async () => true }; M.unit.dumpAt = -1e9; return u;
}
const values = (q) => (q.options ? q.options.map((o) => o[0]) : [q.min, Math.round((q.min + q.max) / 2), q.max]);

test('the messages of the document: its own examples, lengths, checksums', () => {
  X.order.low = false; same(X.valueMessage(0, 0, 0x44, 0), [0xf0, 0, 1, 0x38, 0, 0x4c, 0x22, 0, 0x44, 0, 0, 0xf7]); same(X.valueMessage(0, 0, 1, 169).slice(9, 11), [1, 0x29]); same(X.valueMessage(0, 0, 1, -43).slice(9, 11), [0x7f, 0x55]);
  same(X.ask.preset(0, 148).slice(7, 9), [0x14, 1]); same(X.ask.preset(0, 67).slice(7, 9), [0x43, 0]); same(X.ask.song(0, 1).slice(6, 8), [0x14, 0]);
  const d = X.initPreset('Lead'), m = X.presetMessage(5, 148, d); assert.equal(m.length, 7 + 388 + 1); same(M.parse(m).data, d); assert.equal(M.parse(m).n, 148);
  // the scale 0 2 4 5 7 9 11 of the document: words 323436 and 37393B, low bits first
  const w = (v) => [v & 127, v >> 7 & 127, v >> 14 & 127, v >> 21]; same(m.slice(22, 30), [...w(0x323436), ...w(0x37393b)]);
  assert.equal(X.songMessage(0, 50, X.demoSong(3)).length, 7 + 138 + 1); assert.equal(X.songMessage(0, 50, X.demoSong(3))[7], 49); assert.equal(X.setupMessage(0, X.initSetup()).length, 7 + 197 + 1);
  for (const x of [m, X.songMessage(0, 2, X.demoSong(3)), X.setupMessage(0, X.initSetup())]) { const bad = Uint8Array.from(x); bad[60] ^= 1; assert.equal(M.parse(bad).what, 'broken'); assert.match(def.skipOnSend(bad), /damaged/); }
  const s = X.demoSong(6); same(M.parse(X.songMessage(0, 7, s)).data, s); const u = X.initSetup(); same(M.parse(X.setupMessage(0, u)).data, u);
});

test('the order of the scale in a word follows the unit', async () => {
  const d = X.initPreset('Order'); d[L.AT.maps] = 53; for (const low of [false, true]) { X.order.low = !low; const m = M.parse(X.presetMessage(0, 0, d, low)); assert.equal(m.low, low); same(m.data, d); }
  const u = open(0, true); await M.presetObject.fetch(u.api); assert.equal(X.order.low, true); M.presetObject.sendAll.build(d, u.ctx).forEach(u.send); assert.equal(M.parse(Uint8Array.from(u.sent.at(-1))).low, true); same(u.sim.state.edit, d);
  for (const count of [1, 2, 3, 12]) { const c = X.initPreset(); c[L.AT.count] = count; range(12).forEach((i) => { c[L.AT.scale + i] = i < count ? 50 + i : 0; }); for (const low of [false, true]) assert.equal(M.parse(X.presetMessage(0, 0, c, low)).low, low, `${count} notes`); } X.order.low = false;
});

test('live: each control of the preset and the setup, and the unit has the value of the editor', () => {
  const u = open(3), d = X.initPreset('Live'); L.setVal(d, 61, 5); M.presetObject.sendAll.build(d, u.ctx).forEach(u.send); same(u.sim.state.edit, d); const seen = new Set();
  for (const mode of range(4)) {
    writeParam(d, by('mode'), mode); M.live(by('mode'), mode, d, u.ctx).forEach(u.send); same(u.sim.state.edit, d, `mode ${mode}`);
    for (const p of P.presetParams) { if (p.key === 'mode') continue; if (p.key === 'cor0') writeParam(d, by('corscale'), 5); for (const v of values(view(p, d))) { const q = view(p, d); if (q.hidden) break; seen.add(p.key); writeParam(d, q, v); M.unit.dumpAt = -1e9; const out = M.live(p, v, d, u.ctx); assert.equal(out[0].length, p.id === null ? 396 : 12); out.forEach(u.send); same(u.sim.state.edit, d, `${p.key} ${v}`); } }
  }
  assert.equal(seen.size + 1, P.presetParams.length, 'every control was visible'); assert.equal(new Set(P.presetParams.filter((p) => p.id !== null).map((p) => p.id)).size, X.VALUES - 1);
  const s = X.initSetup(); u.send(X.setupMessage(3, s));
  for (const p of P.setupParams) for (const v of values(view(p, s))) { const [a, b] = X.SETUP_LIMITS[p.id]; assert.ok(v >= a && v <= b, `${p.key} ${v}`); if (p.readOnly) { same(M.liveSetup(p, v, s, u.ctx), []); continue; } writeParam(s, p, v); M.liveSetup(p, v, s, u.ctx).forEach(u.send); same(u.sim.state.setup, s, p.key); }
  assert.deepEqual(P.hiddenSettings, [34, 35, 36, 40, 41, 43]);
});

test('values as text, and typed ones', () => {
  const d = X.initPreset(), pan = by('v1pan'); assert.deepEqual([0, 1, 100, 101, 200].map(P.panText), ['L100', 'L99', 'Center', 'R1', 'R100']); assert.deepEqual(['L30', 'c', 'right'].map(pan.parse), [70, 100, 200]); assert.equal(formatParam(pan, readParam(d, pan)), 'L44');
  const dry = by('dry', P.setupParams); assert.deepEqual([-1, 0, 31].map((v) => formatParam(dry, v)), ['Off', '-31 dB', '0 dB']); assert.equal(dry.parse('-6'), 25); assert.ok(!by('filter', P.setupParams).options.some(([v]) => v > 1));
});

test('presets, songs and the setup: names, store with a backup, Put back', async () => {
  const u = open(9), S = M.presetObject.slots, names = [], d = X.initPreset('Mine'); await S.scanBank(u.api, 1, (i, t) => { names[i] = t; }); assert.equal(names.length, 100); assert.ok(S.writable(1) && !S.writable(0)); same(await S.fetch(u.api, 1, 47), u.sim.state.presets[147]);
  const was = Uint8Array.from(u.sim.state.presets[199]), ms = S.store(1, 99, u.ctx, d); assert.equal(await def.beforeWrite(u.api, ms), true); assert.equal(u.entries.length, 1); ms.forEach(u.send); same(u.sim.state.presets[199], d); assert.equal(await S.stored(u.api, 1, 99, d), true); await M.putBack.run(u.api); same(u.sim.state.presets[199], was); assert.ok(!M.putBack.available());
  // the unit loses a preset while it tidies its memory: the editor sends it again
  assert.deepEqual(await def.afterSend(u.api, ms), { lost: [], unread: [] }); same(u.sim.state.presets[199], d); const old = u.sim.handle; u.sim.handle = (b) => (M.parse(b)?.what === 'preset' ? [] : old(b)); u.sim.state.presets[199] = was; assert.deepEqual(await def.afterSend(u.api, ms), { lost: ['User 100'], unread: [] }); u.sim.handle = old;
  const s = X.initSong('Tune'), T = M.songObject.slots; T.store(0, 49, u.ctx, s).forEach(u.send); same(u.sim.state.songs[49], s); same(await T.fetch(u.api, 0, 49), s);
  const set = await M.setupObject.fetch(u.api), keep = Uint8Array.from(set); L.setSetup(set, 20, 44); const w = M.setupObject.sendAll.build(set, u.ctx); await def.beforeWrite(u.api, w); w.forEach(u.send); assert.deepEqual(await def.afterSend(u.api, w), { lost: [], unread: [] }); assert.equal(L.setupVal(u.sim.state.setup, 20), 44); await M.putBack.run(u.api); same(u.sim.state.setup, keep);
  u.sim.state.id = 1; await assert.rejects(M.presetObject.fetch(u.api), /SysEx ID/);
});

test('what never goes out: MIDI dump, erase song, restore, SysEx ID, 48 V, the whole setup, factory presets', () => {
  for (const i of [34, 35, 36, 40, 41, 43, 46]) { const m = X.valueMessage(0, 1, i, 1); assert.ok(def.neverSend(m), String(i)); assert.match(def.skipOnSend(m), /setting/); }
  assert.ok(def.neverSend(X.setupMessage(0, X.initSetup()))); const out = def.rewriteOnSend(X.setupMessage(0, X.initSetup()), { deviceId: 4 }); assert.equal(out.length, X.SETTINGS - X.NEVER.length); assert.ok(out.every((m) => !def.neverSend(m) && m[4] === 4 && M.parse(m).what === 'value'));
  assert.match(def.skipOnSend(X.presetMessage(0, 100, X.initPreset())), /factory/); assert.equal(def.skipOnSend(X.presetMessage(0, 101, X.initPreset())), null); assert.equal(def.neverSend(X.presetMessage(0, 0, X.initPreset())), null); assert.match(def.skipOnSend(X.msg(0, 0x33, 1)), /unknown/);
  assert.match(def.sendQuestion([X.presetMessage(0, 104, X.initPreset()), X.songMessage(0, 1, X.initSong())]).text, /1 preset, 1 song/); assert.equal(def.sendQuestion([X.presetMessage(0, 0, X.initPreset())]), null);
});

test('songs and files', () => {
  const d = X.initSong(), q = (k) => by(k, P.songParams); writeParam(d, q('length'), 5); writeParam(d, q('p5'), 200); for (const v of range(25)) { writeParam(d, q('h5'), v); same(X.cleanSong(d), d); same(M.parse(X.songMessage(0, 1, d)).data, d); } assert.equal(q('p5').options[147][1], 'User 48');
  const l = def.libraryItems([X.presetMessage(0, 103, X.demoPreset(2)), X.songMessage(0, 2, X.demoSong(1)), X.setupMessage(0, X.initSetup()), X.ask.setup(0)]); assert.deepEqual(l.map((i) => [i.label, i.object]), [['User 3', 'preset'], ['Song 2', 'song'], ['Setup', 'setup'], ['VoiceWorks request: setup', null]]);
  const c = X.clean(new Uint8Array(L.SIZE).fill(255)); same(X.clean(c), c);
});

test('translator: exact within the unit, value by value with the VoiceLive', () => {
  for (const n of range(30)) { const d = X.demoPreset(n); same(P.fromCommon(P.toCommon(d)).data, d); const v = L.demoPreset(n), r = P.fromCommon(VL.toCommon(v)).data; range(X.VALUES).filter((i) => !X.PAN.includes(i)).forEach((i) => assert.equal(val(r, i), val(v, i))); X.PAN.forEach((i) => assert.ok(Math.abs(val(r, i) * 0.54 - Math.min(108, val(v, i))) < 1)); }
});

test('a complete dump: one part for every preset, song and the setup', async () => {
  const u = open(), parts = M.dumpSpec(u.g).plan(); assert.equal(parts.length, 251); assert.equal(new Set(parts.map((p) => p.label)).size, 251); for (const [i, what, n] of [[0, 'preset', 1], [199, 'preset', 200], [200, 'song', 1], [250, 'setup']]) { const m = M.parse(await parts[i].read()); assert.deepEqual([m.what, m.n], [what, n]); }
});

test('registry and doc', () => {
  assert.ok(fs.readFileSync(new URL('../js/devices/registry.js', import.meta.url), 'utf8').includes("'tchelicon-voiceworks'")); const doc = new URL('../docs/devices/tchelicon-voiceworks.md', import.meta.url); if (fs.existsSync(doc)) assert.match(fs.readFileSync(doc, 'utf8'), /No hardware check yet/);
});

// the VoiceLive's own OS takes the editor's preset message (skipped without the emulator: tools/ and re/ are not in git)
const tool = await import('../tools/tchelicon/voiceworks/on_voicelive.mjs').catch(() => null);
test('the preset message at the VoiceLive\'s own OS', { timeout: 600000, skip: !tool || !tool.ready() }, async () => assert.deepEqual(await tool.check(), []));
