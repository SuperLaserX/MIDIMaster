// The Viscount Legend editors (js/devices/defs/viscount-legend-common.js): messages, every control, limits, reading, storing, files, translator, against the simulator.
// The units' own programs run in viscount-legend-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import legend from '../js/devices/defs/viscount-legend.js';
import live from '../js/devices/defs/viscount-legend-live.js';
import solo from '../js/devices/defs/viscount-legend-solo.js';
import exp from '../js/devices/defs/viscount-legend-exp.js';
import { parse, refused, valueMessage, functionMessage, soundMessages, OPEN, STORE, IDENTITY, ask } from '../js/devices/defs/viscount-legend-common.js';
import { COUNT, DEF, LIMITS, SOUND_PARAMS, allowed, cleanSound, initSound, initPanel, putReal, real, offsetOf } from '../js/devices/defs/viscount-legend-params.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';
import { open } from './helpers/viscount-legend-app.js';

const DEFS = [legend, live, solo, exp], bytes = (s) => Uint8Array.from(Buffer.from(s, 'hex')), hex = (b) => Buffer.from(b).toString('hex'), by = (def, page, key) => def.objects.find((o) => o.key === page).params.find((p) => p.key === key), ends = (p) => (p.options ? p.options.map((o) => Number(o[0])) : [p.min, p.max, Math.round((p.min + p.max) / 2)]);
const unit = (def) => { const sim = def.simulate(); return { sim, ...open(def, async (m) => sim.handle(m)) }; };

test('messages: numbers as the unit writes them, and what never goes out', () => {
  assert.equal(hex(valueMessage(0x17, 8)), 'f0311e0117000000000804f7'); assert.equal(hex(valueMessage(0x17, Math.fround(2.2))), 'f0311e0117004d19330004f7'); assert.deepEqual([parse(bytes('f0311e0117000000000804f7')).i, parse(bytes('f0311e0117000000000804f7')).v], [0x17, 8]);
  for (const s of ['f0311e0801f7', 'f0311e0a01f7', 'f0311e1000f7', 'f0311e1100f7', 'f0311e047bf7', 'f0311e047ff7', 'f0311e0304f7', 'f0311e0503f7'.replace('0503', '0901'), 'f03117' + '01f7', 'f07d13000000201604f7', 'f07e000700f7', 'f07e007b00f7', 'f0311e010700f7', 'f0311e020e00f7', 'f0311e020c06f7', 'f0311e020002f7']) assert.ok(refused(bytes(s)), s);
  for (const m of [OPEN, STORE, IDENTITY, ask(0x7c), ask(0x7d), ask(0x7e), functionMessage(12, 5), ...soundMessages(initSound())]) assert.equal(refused(m), null, hex(m));
  for (const v of [NaN, Infinity, -Infinity, 1e9, -1e9]) assert.ok(refused(valueMessage(6, v)), String(v)); assert.ok(refused(valueMessage(85, 0)));
});

test('sound settings: every control writes and reads its values, stays in the limits, and leaves the others', () => {
  const seen = new Set(); assert.equal(DEF.length, COUNT);
  for (const p of SOUND_PARAMS) {
    p.ids.forEach((i) => seen.add(i)); const list = p.options ? ends(p).slice(0, -1) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i);
    for (const v of list) { const d = initSound(), was = initSound(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); if (p.parse) assert.equal(p.parse(formatParam(p, v)), v, `${p.key} ${formatParam(p, v)}`); for (let i = 0; i < COUNT; i++) { if (!p.ids.includes(i)) assert.equal(real(d, i), real(was, i)); else assert.ok(allowed(i, real(d, i)), `${p.key} ${i} ${real(d, i)}`); } }
  }
  assert.equal(seen.size, COUNT); const d = initSound(); putReal(d, 6, NaN); putReal(d, 7, 900); putReal(d, 8, -900); const c = cleanSound(d); assert.equal(real(c, 6), 5000); assert.ok(allowed(7, real(c, 7)) && allowed(8, real(c, 8))); assert.equal(LIMITS.length, COUNT);
  const mix = SOUND_PARAMS.find((p) => p.key === 'chorus.mix'), level = SOUND_PARAMS.find((p) => p.key === 'chorus.level'), e = initSound(); writeParam(e, mix, 130); writeParam(e, level, -25); assert.deepEqual([readParam(e, mix), readParam(e, level)], [130, -25]);
});

for (const def of DEFS) test(`${def.objects[0].params.length} panel settings: each sends its own controller, and the unit's controllers come back`, () => {
  const [page] = def.objects, keys = new Set(); for (const p of page.params) {
    assert.ok(!keys.has(p.key)); keys.add(p.key); const q = p.dynamic ? { ...p, ...p.dynamic(initPanel(), {}) } : p;
    for (const v of ends(q)) { const d = initPanel(); writeParam(d, q, v); assert.equal(readParam(d, q), v, `${p.key} ${v}`); const m = page.sendParam(p, v, d, {}); assert.equal(m.length, 3); assert.equal(refused(m), null); const back = page.receive(m, initPanel(), {}); assert.equal(readParam(back, q), v, p.key); }
  }
  assert.equal(page.sendAll.memory, false); assert.equal(page.sendAll.build(initPanel()).length, new Set(page.params.map((p) => p.at)).size);
});

test('each model has what its own panel has', () => {
  const has = (def, key) => !!by(def, 'panel', key), n = (def, key) => by(def, 'panel', key).options.length; assert.deepEqual([n(legend, 'preset.u'), n(legend, 'preset.l'), n(live, 'preset.u'), n(solo, 'preset.u')], [12, 12, 5, 5]); assert.ok(!has(solo, 'preset.l') && !has(exp, 'preset.u') && !has(exp, 'pedal.lower') && has(exp, 'reverb.place') && !has(solo, 'soft'));
  assert.equal(exp.objects.length, 2); assert.equal(legend.objects[2].params.length, 13); assert.equal(solo.objects[2].params.length, 11);
});

test('reading: the panel over controller 119, with USB MIDI put back as it was', async () => {
  for (const def of [legend, live, solo]) {
    const u = unit(def), st = u.sim.state; st.real[offsetOf(0, 12)] = 77; st.functions[1] = 0; const d = await u.page('panel').fetch(u.api); assert.equal(d[offsetOf(0, 12)], 77); assert.equal(st.functions[1], 0); assert.deepEqual(by(def, 'panel', 'wheels').dynamic().options.slice(3).map((o) => o[1]), ['Demo A', 'Demo B', 'Demo C']);
    st.functions[1] = 1; u.sent.length = 0; await u.page('panel').fetch(u.api); assert.ok(!u.sent.some((m) => m[3] === 2 && m[0] === 0xf0));
  }
  const x = unit(exp); await assert.rejects(def_read(x), /cannot send its panel/); function def_read(u) { return exp.inner.readPanel(u.api); }
});

test('another organ of the family is not taken for this one', async () => { const sim = live.simulate(), u = open(legend, async (m) => sim.handle(m)); await assert.rejects(u.page('sound').fetch(u.api), /This is a Legend Live/); });

test('settings and functions: reading, live changes, Store with a backup of what was there', async () => {
  const u = unit(legend), st = u.sim.state, sound = u.page('sound'), fn = u.page('functions'); putReal(st.sound, 61, 1.25); const d = await sound.fetch(u.api); assert.equal(real(d, 61), 1.25); assert.equal(st.open, true);
  const p = by(legend, 'sound', 'hall.time'); writeParam(d, p, 35); for (const m of sound.sendParam(p, 35, d, u.ctx)) await u.g.client.send(m); assert.equal(real(st.sound, 23).toFixed(1), '3.5');
  const f = await fn.fetch(u.api); f[0] = 1; await u.g.client.send(fn.sendParam(by(legend, 'functions', 'f0'), 1, f, u.ctx)); assert.equal(st.functions[0], 1); assert.equal(st.stored, null);
  assert.equal(await legend.inner.store.run(u.api), true); assert.equal(real(st.stored.sound, 23).toFixed(1), '3.5'); assert.equal(u.entries.length, 1); const msgs = [...hexSplit(u.entries[0].bytes)], back = sound.fromSyx(msgs); assert.equal(real(back, 23).toFixed(1), '2.2'); assert.equal(fn.fromSyx(msgs)[0], 0);
  const no = unit(legend); no.api.confirm = async () => false; assert.equal(await legend.inner.store.run(no.api), false); assert.ok(!no.sent.some((m) => m[3] === 3)); assert.equal(no.sim.state.stored, null);
});
function* hexSplit(b) { let a = 0; for (let i = 0; i < b.length; i++) if (b[i] === 0xf7) { yield b.slice(a, i + 1); a = i + 1; } }

test('files: items, each setting once, damaged values left out, the unit opened first', () => {
  const s = initSound(), all = [...soundMessages(s), functionMessage(0, 1)]; assert.deepEqual(legend.libraryItems(all).map((x) => x.object), ['sound', 'functions']); const out = legend.tidySend([...all, valueMessage(6, 9e9), valueMessage(23, 3), bytes('f0311e0801f7')]); assert.ok(out.every((m) => !refused(m)));
  assert.equal(hex(out[0]), hex(OPEN)); assert.equal(out.length, 1 + COUNT + 1); assert.equal(parse(out.find((m) => parse(m).i === 23 && m[3] === 1)).v, 3); assert.equal(legend.objects[1].fromSyx([OPEN]), null);
});

test('translator: exact in the family, drawbars from sine partials', () => {
  const [a] = legend.objects, [b] = solo.objects, d = initPanel(); d[offsetOf(0, 12)] = 90; d[offsetOf(0, 91)] = 70; const c = a.toCommon(d); assert.deepEqual(Array.from(a.fromCommon(c).data), Array.from(d)); d[offsetOf(0, 25)] = 7; assert.equal(b.fromCommon(a.toCommon(d)).data[offsetOf(0, 25)], 11);
  const plain = { ...c, extra: undefined }, back = a.fromCommon(plain).data; for (const cc of [12, 13, 14, 15, 91]) assert.ok(Math.abs(back[offsetOf(0, cc)] - d[offsetOf(0, cc)]) < 2, `${cc}`); const r = a.fromCommon({ osc: [{ on: true, wave: 'noise', level: 1 }], effects: { x: { type: 'phaser', level: 1 } }, filter: {} }); assert.ok(r.report.dropped.length >= 3);
  const bad = a.fromCommon({ ...c, extra: { ...c.extra, panel: Buffer.from(new Uint8Array(d.length).fill(255)).toString('base64') } }).data; assert.ok(bad.every((v) => v < 128) && bad[offsetOf(0, 22)] < 6 && bad[offsetOf(0, 25)] < 12);
});
