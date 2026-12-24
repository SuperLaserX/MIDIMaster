// Generalmusic RP200 without its firmware: the preset message, the demo unit, reading, storing, the Head Library.
// Against the unit's own operating system: gem-rp200-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';

const restore = installFakeDom(); test.after(() => restore());
const def = (await import('../js/devices/defs/gem-rp200.js')).default, P = await import('../js/devices/defs/gem-rp200-params.js');
const { readParam, writeParam } = await import('../js/core/model/memmap.js'), { Emitter } = await import('../js/core/emitter.js');
const [preset] = def.objects, by = (k) => P.PARAMS.find((p) => p.key === k), upTo = (n) => Array.from({ length: n }, (_, i) => i);

/** The demo unit behind a transport; ctx is new at every use, as in the app. */
const bench = (channel = 2) => {
  const unit = def.simulate(), transport = new Emitter(), data = {}, sent = []; transport.sim = unit;
  const send = (out) => { for (const m of Array.isArray(out[0]) ? out : out.length ? [out] : []) { sent.push(m); unit.handle(m); } };
  const g = { transport, objectData: data, emit() {}, get ctx() { return { channel, data }; } };
  return { unit, g, sent, send, api: { g, get ctx() { return g.ctx; }, get data() { return data.preset ?? P.init(); }, send, confirm: async () => true } };
};

test('every list, number and switch holds its first and last value, and only its own bytes change', () => {
  for (const mode of [0, 1, 2]) for (const p of P.PARAMS) {
    if (p.key === 'mode') continue; const d = P.init(); d[0] = mode; const q = { ...p, ...(p.dynamic?.(d, {}) ?? {}) }; if (q.hidden) continue;
    for (const v of q.options ? [q.options[0][0], q.options.at(-1)[0]] : [q.min, q.max]) { const c = Uint8Array.from(d); writeParam(c, q, v); assert.equal(readParam(c, q), v, `${mode} ${p.key}`); assert.ok(upTo(P.SIZE).filter((i) => c[i] !== d[i]).length <= 4); }
  }
  for (const t of upTo(17)) { const d = P.init(); writeParam(d, by('effectType'), t); assert.deepEqual([...d.slice(45, 50)].toSpliced(1, 1), [t, ...P.EFFECTS[t].start, t ? 0x11 : 0x10]); P.EFFECTS[t].settings.forEach((x, w) => assert.ok(P.EFFECTS[t].start[w] >= x[1] && P.EFFECTS[t].start[w] <= x[2])); }
});

test('the preset message: built, read, damaged', () => {
  const d = Uint8Array.from(upTo(128), (i) => (i * 37) & 255), m = P.buildPreset(d, 9); assert.equal(m.length, 166); assert.ok(m.slice(1, -1).every((x) => x < 128)); assert.deepEqual(P.parsePreset(m), { n: 9, data: d });
  for (const i of [3, 8, 60, 164]) { const bad = [...m]; bad[i] ^= 1; assert.equal(P.parsePreset(bad), null); } assert.equal(P.parsePreset(m.slice(0, -1)), null); assert.ok(def.recognise(m)); assert.match(def.describe(m), /El\. Piano 2/);
});

test('reading: the dump started on the panel fills the list; Edit plays the preset', async () => {
  const { unit, g, api, sent } = bench(); assert.equal(preset.slots.names(0, g.ctx), null); await assert.rejects(preset.slots.fetch(api, 0, 1), /start the dump/);
  assert.deepEqual(await preset.fetch(api), unit.bank[0]); assert.deepEqual(preset.slots.names(0, g.ctx).slice(0, 2), ['DEMO PIANO', 'DEMO PNO STR']);
  assert.deepEqual(await preset.slots.fetch(api, 0, 2), unit.bank[2]); assert.deepEqual(sent.at(-1), [0xc2, 66]); await assert.rejects(preset.slots.fetch(api, 1, 0), /Internal/); assert.equal(preset.slots.writable(1), false);
  const other = bench(); def.status(other.g); other.g.transport.emit('sysex', Uint8Array.from(P.buildPreset(unit.bank[1], 5))); assert.equal(preset.slots.names(0, other.g.ctx)[5], 'DEMO PNO STR'); def.status(null);
});

test('Send, Store and Live write a place and play it; Main volume and sends are controllers', async () => {
  const { unit, g, api, send } = bench(), d = P.init(); writeParam(d, by('main.sound'), 9); send(preset.sendAll.build(d, g.ctx)); assert.deepEqual(unit.bank[63], d); assert.deepEqual(unit.now(), d); assert.equal(preset.sendAll.memory, true);
  send(preset.slots.store(0, 4, g.ctx, d)); assert.deepEqual(unit.bank[4], d); assert.match(preset.slots.storeQuestion(0, 4, g.ctx), /Piano 5 \(INIT\)/);
  for (const [k, cc] of [['main.volume', 7], ['main.reverb', 91], ['main.effect', 93]]) { d[by(k).offset] = 11; assert.deepEqual(preset.sendParam(by(k), 11, d, g.ctx), [0xb2, cc, 11]); }
  assert.deepEqual(preset.sendParam(by('eq'), 1, d, g.ctx), []); const live = preset.actions[0]; await live.run(api); assert.equal(preset.badge(g).text, 'Live'); send(preset.sendParam(by('eq'), 1, d, g.ctx)); assert.deepEqual(unit.bank[63], d); await live.run(api); assert.equal(preset.badge(g), null);
});

test('files: a whole bank goes with one choice before and after, other messages stay out', () => {
  const { unit, g } = bench(), dump = unit.dump(), out = def.tidySend(dump, g.ctx); assert.equal(out.length, 66); assert.deepEqual([out[0], out.at(-1)], [[0xc2, 64], [0xc2, 64]]); assert.match(def.sendQuestion(out), /64 User presets/);
  assert.deepEqual(def.tidySend([[0xf0, 0x2f, 0x30, 0x70, 0, 0, 0xf7], [0xb0, 117, 0x29], [0xb0, 118, 0x29], [0xb0, 7, 1]], g.ctx), [[0xb0, 7, 1]]); assert.equal(def.tidySend([...preset.slots.store(0, 1, g.ctx, P.init())], g.ctx).length, 2);
  const items = def.libraryItems(dump); assert.equal(items.length, 64); assert.equal(items[1].name, 'DEMO PNO STR'); assert.deepEqual(items[1].msgs, [dump[1]]);
});

test('Head Library: whole at home, the two sounds and effects elsewhere', () => {
  const { bank } = bench().unit;
  for (const d of bank.slice(0, 3)) {
    const c = preset.toCommon(d); assert.deepEqual(preset.fromCommon(c).data, d); const { extra: _x, ...plain } = c, r = preset.fromCommon(plain).data;
    for (const k of ['mode', 'main.sound', 'main.volume', 'reverbType', 'effectType']) assert.equal(readParam(r, by(k)), readParam(d, by(k)), k); if (d[0] === 2) { assert.equal(r[3], d[3]); assert.deepEqual(r.slice(13, 17), d.slice(13, 17)); }
  }
  const patch = preset.fromCommon({ model: 1, kind: 'patch', name: 'Other', osc: [{ wave: 'saw' }] }); assert.equal(patch.data.length, 128); assert.ok(patch.report.dropped.length);
});
