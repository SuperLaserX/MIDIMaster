// The Viscount Legend Soul editors (js/devices/defs/viscount-legend-soul-common.js): messages, every control, limits, reading, storing, files, translator, against the simulator.
// The units' own program runs in viscount-legend-soul-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import soul273 from '../js/devices/defs/viscount-legend-soul-273.js';
import soul261 from '../js/devices/defs/viscount-legend-soul-261.js';
import legend273 from '../js/devices/defs/viscount-legend-273.js';
import legend261 from '../js/devices/defs/viscount-legend-261.js';
import first from '../js/devices/defs/viscount-legend.js';
import * as M from '../js/devices/defs/viscount-legend-soul-messages.js';
import * as P from '../js/devices/defs/viscount-legend-soul-params.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';
import { open } from './helpers/viscount-legend-app.js';

const DEFS = [legend273, soul273, legend261, soul261], { range } = P, bytes = (s) => Uint8Array.from(Buffer.from(s, 'hex')), hex = (b) => Buffer.from(b).toString('hex'), page = (def, key) => def.objects.find((o) => o.key === key), all = (p) => (p.options ? p.options.map(([v]) => Number(v)) : p.max - p.min > 400 ? range(41).map((i) => Math.round(p.min + (p.max - p.min) * i / 40)) : range(p.max - p.min + 1).map((i) => p.min + i));
const unit = (def) => { const sim = def.simulate(), a = open(def, async (m) => { assert.equal(M.refused(m), null, hex(m)); return sim.handle(m); }); return { sim, st: sim.state, ...a, send: async (ms) => { for (const m of [ms].flat()) await a.g.client.send(m); } }; };

test('what never goes out', () => {
  for (const s of ['f0311e3800000000f7', 'f0311e0700000000f7', 'f07e000700f7', 'f07e007b00f7', 'f0311e0a00140003f7', 'f0311e0a007b0001f7', 'f0311e0f00190005f7', 'f0311e0f00120001f7', 'f0311e0e00000000'.slice(0, 14) + 'f7', 'f0311e2b0600000100f7', 'f0311e2b00000005f7', 'f0311e1d0205000 1f7'.replace(' ', ''), 'f0311e3500160000000000f7', 'f0311e0801f7', 'f07d13f7', 'f0311e1c0000000000f7', 'f0311e02044103010700f7']) assert.ok(M.refused(bytes(s)), s);
  const d = P.initProgram(); for (const m of [M.OPEN, ...M.programMessages(127, d), ...M.presetMessages(P.initPreset(7, 8)), ...M.custom.reverb(P.initReverb(1)), ...M.custom.vc(P.initVc()), ...range(6).flatMap((k) => M.custom.fx(P.initFx(k, 1))), ...M.custom.rotary(P.initRotary()), ...M.custom.organ(P.initOrgan(5)), ...M.contactMessages(P.initContacts()), bytes('f07e7f0601f7')]) assert.equal(M.refused(m), null, hex(m));
  const bad = P.initProgram(); bad[P.P.type] = 9; assert.ok(M.refused(M.msg(0x0b, 0, 0, ...bad))); assert.throws(() => M.programMessages(128, d)); for (const v of [NaN, 1e9]) { const x = P.initOrgan(); P.putReal(P.OM, x, 5, v); assert.ok(M.refused(M.one.organ(x, 5))); }
});

for (const def of DEFS) test(`${def.inner.U.name}: every control writes, shows and sends its values, and touches nothing else`, () => {
  let n = 0; for (const o of def.objects) {
    if (o.key === 'contacts') continue; const keys = new Set(); for (const p0 of o.params) {
      assert.ok(!keys.has(p0.key), `${o.key} ${p0.key}`); keys.add(p0.key); assert.ok(p0.help && !p0.help.endsWith('.'), `${p0.key}: ${p0.help}`); const start = o.init(); if (p0.cat) { start.set(P.initFx(p0.cat)); } const views = [{}, ...(p0.dynamic ? [start, (() => { const x = start.slice(); if (o.key === 'fx') x[P.FX.head] = 1; if (o.key === 'preset') x[0] = 2; if (o.key === 'settings') x[3] = 1; return x; })()] : [])];
      for (const x of views) { const base = x.length ? x : start, p = p0.dynamic ? { ...p0, ...p0.dynamic(base, {}) } : p0; if (p.hidden) continue; for (const v of all(p)) {
        const d = base.slice(); writeParam(d, p, v); if (o.key === 'preset' && base[0] === 2) { assert.ok([0, 127].includes(d[P.PB + Number(p.key[3])])); continue; } assert.equal(readParam(d, p), v, `${o.key} ${p.key} ${v}`); n++; if (o.notLive) continue; const ms = [o.sendParam(p0, v, d, {})].flat(); assert.ok(ms.length); for (const m of ms) if (o.key !== 'settings' || P.settingAllows(m[5], m[7])) assert.equal(M.refused(m), null, `${o.key} ${p.key} ${v}: ${hex(m)}`);
        if (!p.options) { const t = p.parse(formatParam(p, v)); assert.ok(t !== null && formatParam(p, t) === formatParam(p, v), `${o.key} ${p.key} ${v}: ${formatParam(p, v)} ${t}`); }
      } }
    }
    const groups = new Set((o.layout || []).map((l) => l.group)); for (const p of o.params) assert.ok(groups.has(p.group), `${o.key} ${p.group}`);
  }
  assert.ok(n > 5000); assert.equal(page(def, 'program').params.length, def.inner.U.presets === 9 ? 46 : 45); assert.equal(!!page(def, 'contacts'), def.inner.U.nine);
});

test('reading a program leaves what plays; store with a backup, Put back, the switches of the program recall', async () => {
  const u = unit(soul273), o = u.page('program'), st = u.st; st.edit[P.P.gain] = 99; st.now = 3; st.settings[P.settingAt(0x3b)] = 0; const d = await o.fetch(u.api); assert.equal(d[P.P.gain], 99); const other = await o.slots.fetch(u.api, 0, 77); assert.equal(P.nameOf(other), 'Demo 078'); assert.equal(st.edit[P.P.gain], 99); assert.equal(st.now, 3); assert.equal(st.settings[P.settingAt(0x3b)], 0); assert.ok(u.sent.some((m) => m[3] === 0x0f && m[5] === 0x3b && m[7] === 1));
  const mine = P.setName(d.slice(), 'Mine'), msgs = o.slots.store(0, 5, u.ctx, mine); await soul273.beforeWrite(u.api, msgs); await u.send(msgs); assert.equal(await o.slots.stored(u.api, 0, 5, mine), true); assert.equal(P.nameOf(st.programs[5]), 'Mine'); assert.equal(st.settings[P.settingAt(0x3b)], 0); assert.equal(u.entries.length, 1);
  const { putBack } = soul273.inner; assert.ok(putBack.available()); assert.equal(await putBack.run(u.api), true); assert.equal(P.nameOf(st.programs[5]), 'Demo 006'); assert.ok(!putBack.available()); assert.equal(hex(await o.slots.play(u.api, 0, 9)), hex(st.programs[9]));
});

test('live: values both ways, the effect that takes the values of its preset, the pause after a whole program', async () => {
  const u = unit(legend273), o = u.page('program'); let d = await o.fetch(u.api); d[P.P.fxKind] = 5; d[P.P.fx] = 3; for (const m of o.sendParam({ key: 'fx.kind', at: P.P.fxKind }, 5, d, u.ctx)) for (const back of u.sim.handle(m)) d = o.receive(back, d, u.ctx) ?? d; assert.deepEqual([...d.slice(0x21, 0x25)], [5, 3, 55, 49]);
  d[P.P.fxOn] = 1; const a = o.receive(M.live(P.P.fxOn, 0), d, u.ctx); assert.equal(a[P.P.fxOn], 0); assert.equal(o.receive(M.live(P.P.upper, 2), a, u.ctx)[P.P.fxOn], 1); assert.equal(o.receive(M.live(P.P.gain, 5), a, u.ctx)[P.P.gain], 5); assert.equal(o.receive(M.live(P.P.gain, 5), a, u.ctx)[P.P.fxOn], 0); assert.equal(o.receive(M.live(0x7b, 0), a, u.ctx)[0x7b], 0); assert.equal(o.receive(M.live(0x7a, 5), a.slice(), u.ctx)?.[0x7a] ?? 5, 5);
  assert.equal(M.parse(o.sendParam(o.params.find((p) => p.key === 'perc.on'), 1, d, u.ctx)).what, 'program'); assert.equal(o.sendParam(o.params.find((p) => p.key === 'perc.on'), 1, d, u.ctx).sendKey, 'program');
});

test('drawbar presets go in through the organ that plays, which is put back', async () => {
  const u = unit(legend261), o = u.page('preset'); assert.equal(o.slots.count, 2); const playing = u.st.edit.slice(), d = await o.slots.fetch(u.api, 7, 1); o.params[0].set(d, 77); const msgs = o.slots.store(7, 1, u.ctx, d); await legend261.beforeWrite(u.api, msgs); await u.send(msgs); assert.equal(await o.slots.stored(u.api, 7, 1, d), true); assert.equal(u.st.presets[7][1][P.PB], 77); assert.equal(hex(u.st.edit), hex(playing));
});

test('custom presets, settings, contacts', async () => {
  const u = unit(soul261); for (const [kind, b, i] of [['fx', 2, 1], ['rotary', 0, 1], ['reverb', 0, 0], ['vc', 0, 1], ['organ', 0, 4]]) { const o = u.page(kind), d = await o.slots.fetch(u.api, b, i), p = o.params.at(-1); if (kind === 'fx') assert.deepEqual([d[0], d[1]], [2, 1]); if (o.setName) o.setName(d, 'Own'); if (kind !== 'fx') p.set ? p.set(d, p.min) : writeParam(d, p, p.min); const msgs = o.slots.store(b, i, u.ctx, d); await soul261.beforeWrite(u.api, msgs); await u.send(msgs); assert.equal(await o.slots.stored(u.api, b, i, d), true, kind); if (o.setName) assert.equal(o.name(await o.slots.fetch(u.api, b, i)), 'Own'); }
  const s = u.page('settings'); u.api.data = await s.fetch(u.api); u.api.data[P.settingAt(0x21)] = 2; u.api.data[P.settingAt(0x22)] = 1; assert.equal(await soul261.inner.storeSettings.run(u.api), true); assert.equal(u.st.keptSettings[P.settingAt(0x21)], 2);
  const c = u.page('contacts'), t = c.init(), f = c.params[70]; assert.equal(c.params.length, 122); assert.equal(f.get(t), 123456789); f.set(t, 987654321); assert.equal(f.get(t), 987654321); f.set(t, 987654320); assert.equal(f.get(t), 987654321); assert.equal(M.refused(c.sendParam(f, 0, t)), null); await u.send(c.sendAll.build(t)); assert.equal(hex(u.st.contacts), hex(t)); assert.equal(hex(c.fromSyx(c.toSyx(t))), hex(t));
});

test('files: whole things, each once; a unit of another model is refused; the first Legend is told apart', async () => {
  const d = P.initProgram('File'), msgs = [...M.programMessages(4, d), ...M.presetMessages(P.initPreset(3, 2)), ...M.custom.fx(P.initFx(1, 1)), ...page(soul273, 'settings').toSyx(P.initSettings()), M.one.reverb(P.initReverb(), 1), bytes('f0311e3800000000f7')], items = soul273.libraryItems(msgs); assert.deepEqual(items.map((x) => x.object), ['program', 'preset', 'fx', 'settings', null]); assert.equal(items[0].label, 'Program 005');
  const out = soul273.tidySend([...msgs, ...msgs]); assert.equal(hex(out[0]), hex(M.OPEN)); assert.ok(out.every((m) => !M.refused(m))); assert.deepEqual(M.things(out).things.map((t) => t.kind), ['preset', 'program', 'fx', 'settings']); assert.match(soul273.sendQuestion(msgs).text, /4 places/); assert.equal(soul273.sendQuestion([M.editMessage(d)]), null);
  const sim = legend261.simulate(), u = open(soul273, async (m) => sim.handle(m)); await assert.rejects(u.page('program').fetch(u.api), /This is a Legend 261/); for (const m of msgs.slice(0, -1)) assert.ok(soul273.recognise(m) && !first.recognise(m), hex(m)); for (const m of [first.inner.functionMessages(new Uint8Array(14))[0], ...first.objects[1].toSyx(first.objects[1].init())]) assert.ok(!soul273.recognise(m) && first.recognise(m), hex(m));
  assert.ok(soul273.identity(bytes('f07e000602311e4101000100 0700f7'.replace(' ', '')))); assert.ok(!soul273.identity(bytes('f07e000602311e41000001000700f7')));
});

test('translator: exact in the family, effects and drawbars from other sounds', () => {
  const [a, b] = [page(soul273, 'program'), page(legend261, 'program')], d = P.initProgram('One'); d[P.P.fxOn] = 1; d[P.P.vcUpper] = 1; d[P.P.gain] = 50; const c = a.toCommon(d); assert.equal(hex(a.fromCommon(c).data), hex(d)); d[P.P.setUpper] = 7; assert.equal(b.fromCommon(a.toCommon(d)).data[P.P.setUpper], 11);
  const back = a.fromCommon({ ...c, extra: undefined }).data; assert.ok(P.isClean(back)); for (const i of [P.P.vcUpper, P.P.vcType, P.P.gain, P.P.reverbLevel, P.P.fxKind, P.P.amount]) assert.ok(Math.abs(back[i] - d[i]) < 2, `${i}`);
  const o = page(soul273, 'preset'), x = P.initPreset(6, 3); range(9).forEach((i) => { x[P.PB + i] = i * 14; }); const y = o.toCommon(x); assert.equal(hex(o.fromCommon(y).data), hex(x)); assert.equal(hex(o.fromCommon({ ...y, extra: undefined }, x).data.slice(P.PB)), hex(x.slice(P.PB))); const r = o.fromCommon({ osc: [{ on: true, wave: 'noise', level: 1 }], filter: {} }); assert.ok(r.report.dropped.length >= 3);
});
