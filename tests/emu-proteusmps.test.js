// E-mu Proteus MPS, from its owner's manual: presets with effects, performance maps, master, program maps, tunings, and the forms of
// tables the manual leaves open.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/emu-proteusmps.js';
import one from '../js/devices/defs/emu-proteus1.js';
import keys from '../js/devices/defs/emu-vintagekeys.js';
import { word, setWord } from '../js/devices/defs/emu-proteus-params.js';
import { EFFECTS_A, EFFECTS_B, ROM_PRESETS } from '../js/devices/defs/emu-proteusmps-data.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const { CMD, simulate, formOf, message } = def._codec, P = def._params, obj = (key, d = def) => d.objects.find((o) => o.key === key), param = (o, k) => o.params.find((p) => p.key === k || p.num === k);
function unit(form) {
  const sim = simulate(form), names = new Map(), ctx = { channel: 0, deviceId: 0, settings: {}, names: {}, data: {}, loaded: new Set() }, sent = [];
  const send = (l) => { for (const m of l instanceof Uint8Array ? [l] : l) { sent.push(m); sim.handle(m); } };
  const client = { async request(b, o) { const r = sim.handle(b) ?? [], m = r.find((x) => o.match(x, x)); if (!m) throw new Error('No reply'); return m; } };
  const g = { ctx, client, def, emit() {}, setSlotName: (k, b, i, n) => names.set(`${k}${b}:${i}`, n), host: { device: { update: (x) => Object.assign(ctx.settings, x) } } }, api = { ctx, g };
  return { sim, ctx, names, api, send, sent, learn: () => def.connectTasks[0].run(api), load: async (k) => { const d = await obj(k).fetch(api); ctx.data[k] = d; ctx.loaded.add(k); return d; } };
}
const view = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });

test('the messages are those the manual prints', () => {
  const u = unit(), o = obj('preset'), ctx = { ...u.ctx, deviceId: 3 };
  assert.deepEqual([...o.sendParam(param(o, 25), -1, o.init(), ctx)[0]], [0xf0, 0x18, 8, 3, 3, 25, 0, 127, 127, 0xf7]);
  assert.deepEqual([...def.fullDump.find((s) => s.label === 'Presets RAM').bytes(ctx)], [0xf0, 0x18, 8, 3, 0, 1, 8, 0xf7], 'p. 154');
  assert.ok(def.identity(Uint8Array.from([0xf0, 0x7e, 6, 6, 2, 0x18, 4, 3, 8, 3, 0x30, 0x32, 0x31, 0x31, 0xf7])), 'p. 155'); assert.ok(!def.identity(Uint8Array.from([0xf0, 0x7e, 6, 6, 2, 0x18, 4, 4, 8, 3, 0x30, 0x32, 0x31, 0x31, 0xf7])));
  const map = obj('map'); assert.deepEqual([1034, 1113, 1114, 1194, 1273, 1354, 1393].map((n) => param(map, n).key), ['q0.1p', 'q9.4c', 'q0.1ch', 'q0.1hi', 'q9.4v', 'q0.1e', 'q9.4e'], 'ten numbers a zone, forty a field');
  assert.equal(ROM_PRESETS.length, 100); assert.equal(def.fromDocs, true); assert.equal(o.params.some((p) => p.num === 126), false);
});

for (const key of ['preset', 'map', 'master', 'programs', 'tuning']) test(`${key}: every value goes to the unit and comes back`, async () => {
  const u = unit(); await u.learn(); const o = obj(key), d = await u.load(key); let k = 0;
  for (const p of o.params) {
    if (p.readOnly) continue; const q = view(p, d, u.ctx); if (q.hidden) continue; if (key === 'tuning' && k++ % 13) continue;
    const now = readParam(d, p); assert.ok(q.options ? q.options.some(([x]) => x === now) : now >= q.min && now <= q.max, `${p.key} starts at ${now}`);
    if (p.num === 259) continue;
    const to = q.options ? q.options[(k++ * 7 + 1) % q.options.length][0] : [q.min, q.max][k++ % 2]; u.send(o.sendParam(p, to, d, u.ctx)); writeParam(d, p, to);
  }
  if (o.nameField) { o.nameField.set(d, 'New name'); u.send(o.nameField.send(d, u.ctx)); }
  assert.deepEqual(await o.fetch(u.api), d, 'live');
  const init = o.init(); u.send(o.sendAll.build(init, u.ctx)); const back = await o.fetch(u.api); assert.deepEqual(back, key === 'preset' ? setWord(init, 126, word(d, 126)) : init, 'send');
  u.send(o.sendAll.build(d, u.ctx)); assert.deepEqual(await o.fetch(u.api), d); assert.deepEqual(o.fromSyx([o.toSyx(d, u.ctx)].flat()), d, 'file');
});

test('both effects: each with its own settings, in a preset and in a map', () => {
  for (const [o, at] of [[obj('preset'), 130], [obj('map'), 1475]]) for (const [list, first] of [[EFFECTS_A, at], [EFFECTS_B, at + 12]]) for (const [id, name, settings] of list) {
    const d = o.init(); if (!id) continue; const m = o.sendParam(param(o, first), id, d, { deviceId: 0 }); assert.equal(m.length, 1 + settings.length, name); writeParam(d, param(o, first), id);
    for (let i = 0; i < 10; i++) { const p = view(param(o, first + 2 + i), d); assert.equal(!!p.hidden, i >= settings.length); if (!p.hidden) { assert.equal(p.label, settings[i][0]); const v = readParam(d, p); assert.ok(v >= p.min && v <= p.max, `${name} ${p.label}`); } }
  }
});

test('memories: 100 to a bank, ROM not written, a map stored in the unit\'s own form', async () => {
  for (const form of [{}, { base: 1, withSum: true }, { base: 1, tuningLead: false }]) {
    const u = unit(form); await u.learn(); assert.equal(u.names.get('preset0:99'), 'Default Patc'); assert.equal(u.names.size, 200);
    const o = obj('preset'), m = obj('map'); assert.deepEqual(o.slots.banks(u.ctx).map(([, n]) => n), ['ROM', 'RAM']); assert.deepEqual([0, 1].map((b) => o.slots.writable(b, u.ctx)), [false, true]);
    const d = P.setPresetName(o.init(), 'Mine'); u.send(o.slots.store(1, 42, u.ctx, d)); assert.ok(await o.slots.stored(u.api, 1, 42, d)); assert.equal(P.presetName(await o.fetch(u.api)), 'Mine'); assert.equal(P.presetName(u.sim.state.presets[142]), 'Mine');
    assert.equal(m.slots.writable(0, u.ctx), true); const e = P.setMapName(m.init(), 'Live'); u.send(m.slots.store(0, 3, u.ctx, e)); assert.ok(await m.slots.stored(u.api, 0, 3, e)); assert.equal(P.mapName(u.sim.state.maps[3]), 'Live'); assert.equal(P.mapName(await m.fetch(u.api)), 'Live');
    const t = obj('tuning'), p = param(t, 't2k60'), x = await t.fetch(u.api), out = t.sendParam(p, 61, x, u.ctx); assert.equal(out.length, form.tuningLead === false ? 0 : 1); assert.equal(!!t.warning(u.ctx), form.tuningLead === false);
    u.send(t.sendParam(param(t, 't0k60'), 61, x, u.ctx)); assert.equal(word(u.sim.state.tuning, 60), 61 * 64, 'table 1 can always be sent');
  }
});

test('a unit that does not send its maps: nothing is guessed', async () => {
  const u = unit(), handle = u.sim.handle; u.sim.handle = (m) => ([CMD.askMap, CMD.askPrograms, CMD.askTuning].includes(m[4]) ? [] : handle(m)); await u.learn();
  assert.deepEqual(u.ctx.settings.mpsForms, { tuning: null, programs: null, map: null }); assert.equal(obj('map').slots.writable(0, u.ctx), false);
  for (const k of ['programs', 'tuning']) { assert.match(obj(k).warning(u.ctx), /cannot be sent/); assert.deepEqual(obj(k).sendAll.build(obj(k).init(), u.ctx), []); await assert.rejects(() => obj(k).fetch(u.api), /form is not known/); }
  assert.ok(!def.fullDump.some((s) => /map|tuning/i.test(s.label))); assert.equal(formOf('map', message(0, CMD.map, ...new Array(300).fill(0))), null);
});

test('the complete dump gives everything back', async () => {
  const u = unit({ withSum: true }); await u.learn(); const all = [];
  for (const s of def.fullDump) { const l = [s.bytes(u.ctx)].flat().flatMap((b) => u.sim.handle(b)).filter(s.accept); assert.equal(l.length, s.expect, s.label); all.push(...l); }
  const items = def.libraryItems(all, u.ctx), of = (k) => items.filter((x) => x.object === k); assert.deepEqual(['preset', 'map', 'programs', 'tuning', 'master'].map((k) => of(k).length), [200, 10, 1, 1, 1]);
  const v = unit({ withSum: true }); for (const s of v.sim.state.presets) s.fill(0); for (const i of items) for (const m of i.msgs) v.sim.handle(m);
  assert.deepEqual(v.sim.state.presets[150], u.sim.state.presets[150]); assert.deepEqual(v.sim.state.maps, u.sim.state.maps); assert.equal(items.filter((x) => /MIDI data/.test(x.label)).length, 10);
  for (const m of all) assert.ok(def.recognise(m)); assert.match(def.describe(all[142]), /preset 142/);
});

test('sounds go to and from the relatives without their other values', () => {
  const o = obj('preset'), q = obj('preset', one), vk = obj('preset', keys), d = o.init(); setWord(d, 23, 5); setWord(d, 39, 9); setWord(d, 130, 8); setWord(d, 131, 50); setWord(d, 132, 200); setWord(d, 142, 6); setWord(d, 143, 30);
  assert.deepEqual(o.fromCommon(o.toCommon(d), o.init()).data, d); assert.deepEqual(Object.keys(o.toCommon(d).effects).filter((k) => k !== 'modulation'), ['reverb', 'delay']);
  const a = q.fromCommon(o.toCommon(d), q.init()); assert.equal(word(a.data, 23), 5); assert.ok(a.report.dropped.some((x) => /effects/.test(x)));
  const f = vk.init(); setWord(f, 130, 3); setWord(f, 131, 200); const b = o.fromCommon(vk.toCommon(f), o.init()); assert.equal(word(b.data, 130), 0); assert.ok(b.report.dropped.some((x) => /Filter/.test(x)));
  const c = vk.fromCommon(o.toCommon(d), vk.init()); assert.equal(word(c.data, 130), word(vk.init(), 130));
  const e = o.fromCommon({ model: 1, kind: 'patch', name: 'Pad', osc: [{ wave: 'saw' }], effects: { reverb: { type: 'Hall', level: 0.5 }, modulation: { type: 'Chorus', level: 0.4 }, delay: { type: 'Delay', level: 0.3 } } }, o.init());
  assert.deepEqual([130, 131, 142].map((n) => word(e.data, n)), [7, 50, 6]); assert.ok(e.report.dropped.some((x) => /Chorus/.test(x)));
});
