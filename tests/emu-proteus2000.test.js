// E-mu Proteus 2000 family: messages, the demo unit, every page's changes against it, banks, setups, tunings, patterns, translators.
// The checks through the unit's own OS are in emu-proteus2000-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def from '../js/devices/defs/emu-proteus2000.js';
import * as C from '../js/devices/defs/emu-p2k-common.js';
import * as P from '../js/devices/defs/emu-p2k-params.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const M = def._model, obj = (key) => def.objects.find((o) => o.key === key), list = (x) => (x[0] instanceof Uint8Array ? x : x.length ? [x] : []);
/** The editor's page functions with the demo unit at the other end. */
function unit() {
  const sim = def.simulate(), ctx = { channel: 0, deviceId: 0x7f, settings: {}, names: {}, data: {}, loaded: new Set() }, sent = [];
  const send = (x) => list(x).flatMap((m) => { sent.push(m); return sim.handle(m) ?? []; });
  const client = { send: async (m) => { send(m); }, request: async (m, o) => { const l = send(m); if (o.collect) return { messages: l.filter((x) => o.collect(x, x)) }; const raw = l.find((x) => o.match(x, x)); if (!raw) throw new Error('No reply'); return { raw }; } };
  const g = { ctx, client, def, emit() {}, setSlotName: (k, b, i, n) => { (ctx.names[k] ??= new Map()).set(`${b}:${i}`, n); }, host: { device: { update: (x) => Object.assign(ctx.settings, x) } } };
  return { sim, ctx, send, sent, api: { g, ctx }, load: async (key) => { const o = obj(key), d = await (o.fetch ? o.fetch({ g, ctx, data: ctx.data[key] }) : o.decode(send(o.request(ctx)).find((m) => o.match(m)))); ctx.data[key] = d; ctx.loaded.add(key); return d; } };
}
const view = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });

test('messages: negative values, a damaged packet, a missing one', () => {
  assert.deepEqual(C.pairsOf(C.setMessage(0, [[897, -1], [1410, -96], [405, 300]])), [[897, -1], [1410, -96], [405, 300]]);
  const d = P.initPreset(M, 'syn:Test'), l = C.presetMessages(0, 130, d); assert.equal(l.length, 8);
  assert.deepEqual(C.presetsOf(l)[0].data, d); assert.equal(C.presetsOf(l)[0].n, 130);
  assert.equal(C.presetsOf(l.filter((_, i) => i !== 3)).length, 0); const bad = l.map((m) => Uint8Array.from(m)); bad[2][20] ^= 1; assert.equal(C.presetsOf(bad).length, 0);
  assert.equal(C.presetsOf([...bad, ...l]).length, 1);
});

test('connecting: sound ROMs, names, and what the display says about arpeggiators', async () => {
  const u = unit(); u.send(obj('preset').slots.recall(4 * 16, 0, u.ctx)); await def.connectTasks[0].run(u.api); const k = u.ctx.settings.p2k;
  assert.equal(k.user, 512); assert.deepEqual(k.roms.map((r) => [r.id, r.name, r.presets, r.instruments.length, r.arps.length, r.riffs.length]), [[4, 'DEMO', 128, 16, 2, 2]]);
  assert.equal(k.arp, false); assert.equal(k.delay, 300); assert.equal(u.ctx.names.preset.size, 640);
  assert.deepEqual(C.readScreen('C01A V127 P00 A:P  CMPSR0000 xyz'), { channel: 0, arp: true, rom: 'CMPSR' }); assert.deepEqual(C.readScreen('Ch16 Vol127 Pan00  User '), { channel: 15, arp: false, rom: 'User' }); assert.equal(C.readScreen('MIDI MODE'), null);
  assert.match(obj('pattern').warning(u.ctx), /no arpeggiator/); u.ctx.settings.p2k.arp = true; assert.match(obj('pattern').warning(u.ctx), /first/);
  const [reply] = u.send(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])); assert.ok(def.identity(reply));
});

test('names of ROM patterns come from the patterns (0C gives the user patterns\' whatever the ROM); a list kept from before is read again', async () => {
  const u = unit(), arps = () => u.ctx.settings.p2k.roms[0].arps, own = ['Demo Up', 'Demo Down'], scan = async (b) => { const l = []; await obj('pattern').slots.scanBank(u.api, b, (i, n) => { l[i] = n; }); return l; };
  await def.connectTasks[0].run(u.api); assert.deepEqual(arps(), own); assert.deepEqual(await scan(4), own); assert.equal((await scan(0)).length, 100);
  u.ctx.settings.p2k = { ...u.ctx.settings.p2k, romArps: undefined, roms: u.ctx.settings.p2k.roms.map((r) => ({ ...r, arps: ['Demo pattern', 'Blank'] })) };
  await def.connectTasks[0].run(u.api); assert.deepEqual(arps(), own);
});

test('every value of every page: in range, sent alone, and the unit then holds the page', async () => {
  for (const key of ['preset', 'setup', 'map', 'tuning', 'pattern']) {
    const u = unit(); u.ctx.settings.p2k = { ...M.layout, arp: true }; await u.load('setup'); const o = obj(key), d = await u.load(key); let k = 0;
    for (const p of o.params) {
      if (p.hidden || p.readOnly || p.kind === 'char' || (key === 'tuning' && k++ % 37)) continue;
      const q = view(p, d, u.ctx); if (q.hidden) continue;
      const v = readParam(d, p); assert.ok(q.options ? q.options.some(([x]) => x === v) : v >= p.min && v <= p.max, `${key} ${p.key}: starts at ${v}`);
      const to = q.options ? q.options[(k++ * 7) % q.options.length][0] : [q.min ?? p.min, q.max ?? p.max][k++ % 2];
      if (key === 'setup' && [139, 388].includes(p.num)) continue; // (basic channel: another preset; the ID)
      writeParam(d, p, to); p.after?.(d, to); const l = list(o.sendParam(p, readParam(d, p), d, u.ctx)); assert.ok(l.length, `${key} ${p.key}: nothing sent`); l.forEach((m) => assert.ok(m.every((b, i) => b < 128 || i === 0 || i === m.length - 1), p.key)); u.send(l);
    }
    const back = Uint8Array.from(await u.load(key)), wrong = [...back].map((x, i) => (x === d[i] ? -1 : i)).filter((i) => i >= 0);
    assert.deepEqual(wrong.map((i) => `${i}: ${o.params.find((p) => p.offset === i || p.offset + 1 === i)?.key}`).slice(0, 8), [], key);
    const again = o.fromSyx(list(o.toSyx(back, u.ctx))); assert.deepEqual(again, back, `${key}: file and back`);
  }
});

test('presets: play, read with the pause put back, store in a user bank and check it', async () => {
  const u = unit(), o = obj('preset'); await def.connectTasks[0].run(u.api); await u.load('setup');
  const banks = o.slots.banks(u.ctx); assert.deepEqual(banks.map(([b]) => o.slots.writable(b)), [true, true, true, true, false]); assert.equal(o.slots.count(banks[4][0], u.ctx), 128);
  u.send(o.slots.recall(banks[4][0], 5, u.ctx)); assert.equal(P.presetName(await u.load('preset')), u.ctx.names.preset.get(`${banks[4][0]}:5`));
  const d = await o.slots.fetch(u.api, banks[4][0], 9); u.sent.length = 0; u.send(o.slots.store(2, 7, u.ctx, d)); assert.ok(await o.slots.stored(u.api, 2, 7, d)); assert.deepEqual(u.sim.state.user[263], d);
  const delays = u.sent.flatMap((m) => (C.isP2k(m, C.CMD.set) ? C.pairsOf(m) : [])).filter(([n]) => n === 405).map(([, v]) => v); assert.deepEqual(delays, [0, 300]);
  o.setName(d, 'New name'); assert.match(P.presetName(d), /^...:New name$/); o.nameField[1].set(d, 'bas'); for (const f of o.nameField) u.send(f.send(d, u.ctx)); assert.equal(o.nameField[0].get(d), 'New name'); assert.match(P.presetName(d), /^bas:/); assert.equal(P.presetName(u.sim.state.edit), P.presetName(d));
});

test('multisetups: reading one or their names puts the settings of now back', async () => {
  const u = unit(), o = obj('setup'), now = Uint8Array.from(await u.load('setup')), x = Uint8Array.from(now); o.setName(x, 'Stage'); P.setWordAt(x, P.setupAt(M, 131, 4), 55);
  u.send(o.slots.store(0, 5, u.ctx, x)); u.send(o.sendAll.build(now, u.ctx)); const names = []; await o.slots.scanBank(u.api, 0, (i, n) => { names[i] = n; });
  assert.equal(names.length, 63); assert.equal(names[5], 'Stage'); const five = await o.slots.fetch(u.api, 0, 5); assert.equal(P.sv(M, five, 131, 4), 55);
  assert.equal(P.setupName(await u.load('setup')), P.setupName(now)); assert.equal(o.slots.writable(1), false);
  assert.equal(o.multi.count, 32); for (let i = 0; i < 32; i++) for (const c of o.multi.columns) assert.ok(c.params.every((l) => o.params.some((p) => p.section === `ch${i}` && p.label === l)), `${i} ${c.label}`);
});

test('nothing is sent over a map, tuning or pattern that was not read', () => {
  const u = unit(); u.ctx.settings.p2k = { ...M.layout, arp: true };
  for (const key of ['map', 'pattern']) { const o = obj(key), d = o.init(); assert.deepEqual(list(o.sendParam(o.params.at(-1), 1, d, u.ctx)), []); assert.match(o.warning(u.ctx), /first/); }
});

test('complete dump: bank by bank, every step answered, and back into the library', async () => {
  const u = unit(); await def.connectTasks[0].run(u.api); const all = [];
  for (const s of def.fullDump) { const got = u.send(list(s.bytes(u.ctx))).filter((m) => s.accept(m)); assert.equal(got.length, s.expect, s.label); all.push(...got); }
  assert.deepEqual([...new Set(def.fullDump.filter((s) => /^Presets/.test(s.label)).map((s) => s.entry))].length, 5); assert.equal(u.sim.state.setup.length, P.setupSize(M)); assert.equal(P.sv(M, u.sim.state.setup, 405), 300);
  const items = def.libraryItems(all, u.ctx), count = (k) => items.filter((x) => x.object === k).length; assert.deepEqual(['preset', 'setup', 'map', 'tuning'].map(count), [640, 1, 1, 1]);
  for (const x of items) assert.deepEqual(obj(x.object).fromSyx(x.msgs), x.data, x.label);
});

test('translators: a common sound and back, another unit\'s ROM, the preset whole within the family', async () => {
  const u = unit(); await def.connectTasks[0].run(u.api); const o = obj('preset');
  const c = { model: 1, kind: 'patch', name: 'Pad', osc: [{ on: true, wave: 'saw' }, { on: true, wave: 'square', coarse: 12 }], filter: { type: 'lpf', slope: 12, cutoff: 0.5, resonance: 0.25, envDepth: 0.4, env: { attack: 0.1, decay: 0.6, sustain: 0.3, release: 0.4 } }, amp: { env: { attack: 0.2, decay: 0.1, sustain: 1, release: 0.5 } }, lfo: [{ wave: 'sine', rate: 0.5 }], pitch: { lfo1: 0.1 }, effects: { reverb: { type: 'Hall 1', level: 0.4 } } };
  const r = o.fromCommon(c, o.init()), back = o.toCommon(r.data); assert.equal(back.name, 'Pad'); assert.deepEqual(back.osc.map((x) => x.wave), ['saw', 'square']); assert.equal(back.osc[1].coarse, 12);
  assert.equal(back.filter.type, 'lpf'); assert.equal(back.filter.slope, 12); for (const [a, b] of [[back.filter.cutoff, 0.5], [back.filter.envDepth, 0.4], [back.pitch.lfo1, 0.1], [back.amp.env.attack, 0.2], [back.lfo[0].rate, 0.5]]) assert.ok(Math.abs(a - b) < 0.02, `${a} ${b}`);
  assert.deepEqual(o.fromCommon(back, o.init()).data, r.data); const away = structuredClone(back); const x = Uint8Array.from(r.data); P.setPv(x, 1439, 13, 0); away.extra = { ...o.toCommon(x).extra, names: ['Saw Wave', null, null, null] };
  const near = o.fromCommon(away, o.init()); assert.equal(P.pv(near.data, 1439, 0), 4); assert.equal(P.pv(near.data, 1409, 0), 0);
});

test('the relatives: told apart by the model number, 16 or 32 channels, presets that go between them', async () => {
  const ids = ['proteus2000', 'virtuoso2000', 'b3-128', 'xtremelead1-128', 'mophatt-128', 'planetearth-128', 'orbit3', 'vintagepro', 'proteus1000', 'b3', 'xtremelead1', 'mophatt', 'planetearth'];
  const defs = await Promise.all(ids.map(async (id) => (await import(`../js/devices/defs/emu-${id}.js`)).default));
  for (const [i, a] of defs.entries()) {
    const m = a._model, [reply] = a.simulate().handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])); assert.equal(m.id, `emu-${ids[i]}`); assert.deepEqual(defs.filter((b) => b.identity(reply)), [a]);
    const setup = a.objects.find((o) => o.key === 'setup'), d = setup.init(), [msg] = list(setup.toSyx(d, { deviceId: 0x7f, settings: {} })); assert.equal(msg.length, i < 8 ? 977 : 689); assert.equal(setup.multi.count, i < 8 ? 32 : 16);
    for (const b of defs) assert.equal(b.recognise(msg), b._model.channels === m.channels); assert.ok(a.recognise(C.presetMessages(0, 0, P.initPreset(M))[0]));
    for (const p of setup.params) { const v = readParam(d, p), q = view(p, d, { settings: {}, names: {} }); assert.ok(q.options ? q.options.some(([x]) => x === v) : v >= p.min && v <= p.max, `${m.id} ${p.key}: ${v}`); }
  }
});

test('demo names are our own; the notes on this family are there', () => { assert.ok(M.layout.demo && M.layout.roms[0].instruments.every((n) => /^(syn:|...:Demo)/.test(n))); assert.ok(existsSync(new URL('../docs/devices/emu-proteus2000.md', import.meta.url))); });
