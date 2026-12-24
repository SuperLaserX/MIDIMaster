// E-mu Audity 2000 (OS 2.01): what differs from the Proteus 2000 family, against the demo unit. The checks through the unit's own OS are
// in emu-audity2000-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def from '../js/devices/defs/emu-audity2000.js';
import p2000 from '../js/devices/defs/emu-proteus2000.js';
import p1000 from '../js/devices/defs/emu-proteus1000.js';
import * as C from '../js/devices/defs/emu-p2k-common.js';
import * as P from '../js/devices/defs/emu-p2k-params.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const M = def._model, obj = (key, d = def) => d.objects.find((o) => o.key === key), list = (x) => (x[0] instanceof Uint8Array ? x : x.length ? [x] : []);
/** The editor's page functions with the demo unit at the other end. */
function unit() {
  const sim = def.simulate(), ctx = { channel: 0, deviceId: 0x7f, settings: {}, names: {}, data: {}, loaded: new Set() }, sent = [];
  const send = (x) => list(x).flatMap((m) => { sent.push(m); return sim.handle(m) ?? []; });
  const client = { send: async (m) => { send(m); }, request: async (m, o) => { const l = send(m); if (o.collect) return { messages: l.filter((x) => o.collect(x, x)) }; const raw = l.find((x) => o.match(x, x)); if (!raw) throw new Error('No reply'); return { raw }; } };
  const g = { ctx, client, def, emit() {}, setSlotName: (k, b, i, n) => { (ctx.names[k] ??= new Map()).set(`${b}:${i}`, n); }, host: { device: { update: (x) => Object.assign(ctx.settings, x) } } };
  return { sim, ctx, send, sent, api: { g, ctx }, load: async (key) => { const o = obj(key), d = await (o.fetch ? o.fetch({ g, ctx, data: ctx.data[key] }) : o.decode(send(o.request(ctx)).find((m) => o.match(m)))); ctx.data[key] = d; ctx.loaded.add(key); return d; } };
}
const view = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });

test('told apart from the family by its number and its setup', () => {
  const [reply] = def.simulate().handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])); assert.deepEqual([...reply.subarray(5)], [0x18, 4, 4, 2, 0, 0x32, 0x2e, 0x30, 0x31, 0xf7]);
  assert.ok(def.identity(reply)); assert.ok(!p2000.identity(reply)); assert.ok(!p1000.identity(reply));
  const setups = [def, p2000, p1000].map((d) => list(obj('setup', d).toSyx(obj('setup', d).init(), { deviceId: 0x7f, settings: {} }))[0]); assert.equal(setups[0].length, 757);
  [def, p2000, p1000].forEach((d, i) => setups.forEach((m, k) => assert.equal(d.recognise(m), i === k, `${d._model.id} ${k}`)));
});

test('a preset: 1492 bytes on the wire, and to and from a Proteus 2000', () => {
  const o = obj('preset'), q = obj('preset', p2000), d = o.init(), l = C.presetMessages(0, 5, d, M); assert.equal(l.length, 8); assert.deepEqual([...l[0].subarray(9, 11)], [0x54, 0x0b]);
  P.setPv(d, 1042, 3); P.setPv(d, 1153, 7); P.setPv(d, 1922, 86, 0); P.setPv(d, 1992, -44, 3); const back = o.fromSyx(C.presetMessages(0, 5, d, M)); assert.deepEqual(back, d);
  const there = q.fromSyx(C.presetMessages(0, 5, d, M)); assert.equal(there.length, 1494); assert.equal(P.pv(there, 1153), 7); assert.equal(P.pv(there, 1922, 0), 0); assert.equal(P.pv(there, 1992, 3), -44);
  const p = q.init(); [[931, 160], [932, 128], [1036, 2], [1043, 5], [1284, 60]].forEach(([n, v]) => P.setPv(p, n, v)); [[1921, 28], [1922, 76], [1429, -90]].forEach(([n, v]) => P.setPv(p, n, v, 1));
  const here = o.fromSyx(C.presetMessages(0, 5, p)); assert.deepEqual([931, 932, 1036, 1043, 1284].map((n) => P.pv(here, n)), [0, 0, 1, 0, 24]); assert.deepEqual([1921, 1922, 1429].map((n) => P.pv(here, n, 1)), [0, 0, -36]);
  for (const x of o.params) if (!x.hidden && x.rom === undefined) { const v = readParam(here, x); assert.ok(x.options ? x.options.some(([y]) => y === v) : v >= x.min && v <= x.max, `${x.key}: ${v}`); }
  const r = o.fromCommon(q.toCommon(p), o.init()); assert.equal(P.pv(r.data, 1036), 1); assert.ok(r.report.dropped.some((t) => /only the other unit/.test(t)));
  assert.equal(P.pv(q.fromCommon(o.toCommon(d), q.init()).data, 1922, 0), 0); assert.deepEqual(o.fromCommon(o.toCommon(d), o.init()).data, d);
});

test('every value of every page: in range, sent alone, and the unit then holds the page', async () => {
  for (const key of ['preset', 'setup', 'map', 'tuning', 'pattern']) {
    const u = unit(); await def.connectTasks[0].run(u.api); await u.load('setup'); const o = obj(key), d = await u.load(key); let k = 0;
    for (const p of o.params) {
      if (p.hidden || p.readOnly || (key === 'tuning' && k++ % 37)) continue;
      const q = view(p, d, u.ctx); if (q.hidden) continue;
      const v = readParam(d, p); assert.ok(q.options ? q.options.some(([x]) => x === v) : v >= p.min && v <= p.max, `${key} ${p.key}: starts at ${v}`);
      const to = q.options ? q.options[(k++ * 7) % q.options.length][0] : [q.min ?? p.min, q.max ?? p.max][k++ % 2];
      if (key === 'setup' && [139, 388].includes(p.num)) continue; // (basic channel: another preset; the ID)
      writeParam(d, p, to); p.after?.(d, to); const l = list(o.sendParam(p, readParam(d, p), d, u.ctx)); assert.ok(l.length, `${key} ${p.key}: nothing sent`); u.send(l);
    }
    const back = Uint8Array.from(await u.load(key)), wrong = [...back].map((x, i) => (x === d[i] ? -1 : i)).filter((i) => i >= 0);
    assert.deepEqual(wrong.map((i) => `${i}: ${o.params.find((p) => p.offset === i || p.offset + 1 === i)?.key}`).slice(0, 8), [], key);
    assert.deepEqual(o.fromSyx(list(o.toSyx(back, u.ctx))), back, `${key}: file and back`);
  }
});

test('a channel takes the ROM with the number; Play makes the display follow', async () => {
  const u = unit(), o = obj('preset'), s = obj('setup'); await def.connectTasks[0].run(u.api); await u.load('setup'); const rom = o.slots.banks(u.ctx).at(-1)[0];
  const at = async (c) => { const d = await u.load('setup'); return [P.sv(M, d, 138, c), P.sv(M, d, 130, c)]; };
  u.send(C.setMessage(0x7f, [[129, 4], [138, 3]])); assert.deepEqual(await at(4), [0, 4]); // (alone it changes nothing)
  u.sent.length = 0; u.send(o.slots.recall(rom, 5, u.ctx)); assert.deepEqual(C.pairsOf(u.sent[0]), [[129, 0], [138, 3], [130, 5], [139, 1], [139, 0]]); assert.deepEqual(await at(0), [3, 5]); assert.equal(P.presetName(await u.load('preset')), u.ctx.names.preset.get(`${rom}:5`));
  const p = s.params.find((x) => x.num === 130 && x.index === 7), d = u.ctx.data.setup; writeParam(d, p, P.ref(3, 9)); u.send(s.sendParam(p, P.ref(3, 9), d, u.ctx)); assert.deepEqual(await at(7), [3, 9]);
});

test('the setup after a program map: cut short by the unit, and read all the same', async () => {
  const u = unit(), o = obj('setup'), before = Uint8Array.from(await u.load('setup')); await u.load('map');
  const [m] = u.send(Uint8Array.from([0xf0, 0x18, 0x0f, 0x7f, 0x55, 0x1d, 0xf7])); assert.equal(m.length, 519); assert.ok(def.recognise(m)); assert.deepEqual(o.fromSyx([m]), before); assert.deepEqual(await u.load('setup'), before);
  const dirty = Uint8Array.from(m); dirty.fill(9, 468, 518); assert.deepEqual(o.fromSyx([dirty]), before); assert.equal(def.libraryItems([dirty], u.ctx)[0].msgs[0].length, 757);
});

test('sixteen multisetups: reading one or their names puts the settings of now back', async () => {
  const u = unit(), o = obj('setup'), now = Uint8Array.from(await u.load('setup')), x = Uint8Array.from(now); o.setName(x, 'Stage'); P.setWordAt(x, P.setupAt(M, 131, 4), 55);
  u.send(o.slots.store(0, 5, u.ctx, x)); u.send(o.sendAll.build(now, u.ctx)); const names = []; await o.slots.scanBank(u.api, 0, (i, n) => { names[i] = n; });
  assert.equal(names.length, 15); assert.equal(names[5], 'Stage'); assert.equal(P.sv(M, await o.slots.fetch(u.api, 0, 5), 131, 4), 55); assert.deepEqual(await u.load('setup'), now);
  assert.deepEqual([o.slots.count(0), o.slots.count(1), o.slots.slotLabel(1, 0), o.slots.writable(1)], [15, 1, '15', false]); assert.deepEqual([...o.slots.recall(1, 0, u.ctx).subarray(6, 10)], [15, 0, 127, 127]);
  assert.equal(o.multi.count, 16); for (let i = 0; i < 16; i++) for (const c of o.multi.columns) assert.ok(c.params.every((l) => o.params.some((p) => p.section === `ch${i}` && p.label === l)), `${i} ${c.label}`);
});

test('no beats, riffs or post-delay; ROM pattern names come from the patterns', async () => {
  const labels = [...obj('preset').params, ...obj('setup').params].filter((p) => !p.hidden).map((p) => `${p.group} ${p.label}`); assert.deepEqual(labels.filter((t) => /beat|riff|post-delay/i.test(t)), []); assert.ok(!P.setupSections(M).some((s) => s.key === 'beats'));
  const u = unit(); await def.connectTasks[0].run(u.api); assert.deepEqual(u.ctx.settings.p2k.roms.map((r) => [r.id, r.instruments.length, r.arps, r.riffs]), [[3, 16, ['Demo Up', 'Demo Down'], []]]);
});

test('complete dump: every step answered, and back into the library', async () => {
  const u = unit(); await def.connectTasks[0].run(u.api); const all = [];
  for (const s of def.fullDump) { assert.ok(s.entry || /^(Setup|Program map)$/.test(s.label), s.label); const got = u.send(list(s.bytes(u.ctx))).filter((m) => s.accept(m)); assert.equal(got.length, s.expect, s.label); all.push(...got); }
  const items = def.libraryItems(all, u.ctx), count = (k) => items.filter((x) => x.object === k).length; assert.deepEqual(['preset', 'setup', 'map', 'tuning', 'pattern'].map(count), [640, 1, 1, 1, 100]);
  for (const x of items) assert.deepEqual(obj(x.object).fromSyx(x.msgs), x.data, x.label);
});

test('the notes on this device are there', () => { assert.ok(existsSync(new URL('../docs/devices/emu-audity2000.md', import.meta.url))); });
