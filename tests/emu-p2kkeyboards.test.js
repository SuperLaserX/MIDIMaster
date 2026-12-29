// E-mu PK-6, MK-6, XK-6 and Ensoniq Halo: the keyboards of the Proteus 2000 family, from E-mu's SysEx text, against the demo unit in
// both of its kinds (with and without the setup dump 60). Through the relatives' own OS: tools/emu/p2k/check_kb.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import pk6 from '../js/devices/defs/emu-pk6.js';
import mk6 from '../js/devices/defs/emu-mk6.js';
import xk6 from '../js/devices/defs/emu-xk6.js';
import halo from '../js/devices/defs/ensoniq-halo.js';
import xl7 from '../js/devices/defs/emu-xl7.js';
import p1000 from '../js/devices/defs/emu-proteus1000.js';
import * as C from '../js/devices/defs/emu-p2k-common.js';
import * as P from '../js/devices/defs/emu-p2k-params.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const def = pk6, M = def._model, obj = (key, d = def) => d.objects.find((o) => o.key === key), list = (x) => (!x ? [] : x[0] instanceof Uint8Array ? x : x.length ? [x] : []);
function unit(noGroups = false) {
  const sim = def.simulate(), ctx = { channel: 0, deviceId: 0x7f, settings: {}, names: {}, data: {}, loaded: new Set() }, sent = []; sim.state.noGroups = noGroups;
  const send = (x) => list(x).flatMap((m) => { sent.push(m); return sim.handle(m) ?? []; });
  const client = { send: async (m) => { send(m); }, request: async (m, o) => { const l = send(m); if (o.collect) return { messages: l.filter((x) => o.collect(x, x)) }; const raw = l.find((x) => o.match(x, x)); if (!raw) throw new Error('No reply'); return { raw }; } };
  const g = { ctx, client, def, emit() {}, setSlotName: (k, b, i, n) => { (ctx.names[k] ??= new Map()).set(`${b}:${i}`, n); }, host: { device: { update: (x) => Object.assign(ctx.settings, x) } } };
  return { sim, ctx, send, sent, api: { g, ctx }, load: async (key) => { const d = await obj(key).fetch({ g, ctx, data: ctx.data[key] }); ctx.data[key] = d; ctx.loaded.add(key); return d; } };
}
const view = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });

test('four keyboards from a document: an unknown model number of the family, and no other editor takes it', () => {
  for (const d of [pk6, mk6, xk6, halo]) { assert.equal(d.fromDocs, true); assert.ok(d.identity(Uint8Array.from([0xf0, 0x7e, 0, 6, 2, 0x18, 4, 4, 17, 0, 0x32, 0x2e, 0x30, 0x30, 0xf7]))); assert.ok(!d.identity(xl7.simulate().handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0])); assert.match(d.coverage, /never with its own OS or on hardware/); }
  assert.deepEqual([pk6, mk6, xk6, halo].map((d) => d._model.name), ['PK-6', 'MK-6', 'XK-6', 'Halo']);
});

for (const noGroups of [false, true]) test(`the setup ${noGroups ? 'number by number' : 'from the dump and the numbers it has not'}: every value read back`, async () => {
  const u = unit(noGroups); await def.connectTasks[0].run(u.api); assert.equal(u.ctx.settings.p2k.groups, !noGroups);
  const o = obj('setup'), d = await u.load('setup'); let k = 0;
  for (const p of o.params) {
    if (p.hidden || p.readOnly) continue; const q = view(p, d, u.ctx); if (q.hidden) continue;
    const v = readParam(d, p); assert.ok(q.options ? q.options.some(([x]) => x === v) : v >= p.min && v <= p.max, `${p.key} starts at ${v}`);
    if ([139, 388].includes(p.num)) continue;
    const to = q.options ? q.options[(k++ * 7) % q.options.length][0] : [q.min ?? p.min, q.max ?? p.max][k++ % 2];
    writeParam(d, p, to); p.after?.(d, to); const l = list(o.sendParam(p, readParam(d, p), d, u.ctx)); assert.ok(l.length, `${p.key}: nothing sent`); u.send(l);
  }
  const same = (a, b, what) => assert.deepEqual([...a].map((x, i) => (x === b[i] ? -1 : i)).filter((i) => i >= 0 && i !== P.setupAt(M, 279)).slice(0, 8), [], what);
  same(await u.load('setup'), d, 'live');
  const other = o.init(); u.send(o.sendAll.build(other, u.ctx)); same(await u.load('setup'), (() => { const x = Uint8Array.from(other); P.setWordAt(x, P.setupAt(M, 388), P.sv(M, u.ctx.data.setup, 388)); return x; })(), 'send');
  same(o.fromSyx(list(o.toSyx(d, u.ctx))), (() => { const x = Uint8Array.from(d); P.setWordAt(x, P.setupAt(M, 388), P.sv(M, o.init(), 388)); return x; })(), 'file');
  assert.ok(list(o.toSyx(d, u.ctx)).every((m) => m[0] === 0xf0), 'files hold SysEx only');
});

test('without a dump 60 the ROM of each channel comes from the old dump: number 138 answers one value for all of them', async () => {
  const u = unit(true); await def.connectTasks[0].run(u.api); assert.equal(u.ctx.settings.p2k.oldDump, true); u.send(obj('preset').slots.recall(obj('preset').slots.banks(u.ctx).at(-1)[0], 5, u.ctx));
  u.sent.length = 0; const d = await u.load('setup'); assert.deepEqual([0, 1].map((c) => P.sv(M, d, 138, c)), [M.rom, 0]);
  assert.ok(!u.sent.some((m) => C.isP2k(m, C.CMD.ask) && (m[7] | (m[8] << 7)) === 138), 'number 138 is not asked');
});

test('no message of the setup sets the device ID', async () => {
  const u = unit(); await def.connectTasks[0].run(u.api); const d = await u.load('setup');
  for (const m of [...list(obj('setup').sendAll.build(d, u.ctx)), ...list(obj('setup').toSyx(d, u.ctx))]) if (C.isP2k(m, C.CMD.set)) assert.ok(C.pairsOf(m).every(([n]) => n !== 388 && n !== 279));
});

test('what a unit does not answer is not shown and not asked again', async () => {
  const u = unit(true); u.ctx.settings.p2k = { ...M.layout, groups: false, absent: [190, 191, 192, 193, 194, 416] };
  const o = obj('setup'), d = o.init(), at = (key) => view(o.params.find((p) => p.key === key), d, u.ctx); assert.equal(at('s416').hidden, true); assert.equal(at('k1.190').hidden, true); assert.equal(!!at('s415').hidden, false);
  for (const m of list(o.sendAll.build(d, u.ctx))) if (C.isP2k(m, C.CMD.set)) assert.ok(C.pairsOf(m).every(([n]) => n !== 416 && n !== 190));
});

test('a preset of a sound ROM on a channel: bank select on one kind, the ROM ID on the other', async () => {
  for (const noGroups of [false, true]) {
    const u = unit(noGroups), o = obj('preset'); await def.connectTasks[0].run(u.api); await u.load('setup'); const rom = o.slots.banks(u.ctx).at(-1)[0];
    const l = list(o.slots.recall(rom, 5, u.ctx)); assert.equal(l.some((m) => (m[0] & 0xf0) === 0xc0), !noGroups); u.send(l); const d = await u.load('setup'); assert.deepEqual([P.sv(M, d, 138, 0), P.sv(M, d, 130, 0)], [M.rom, 5]);
    u.send(o.slots.recall(0, 9, u.ctx)); const e = await u.load('setup'); assert.deepEqual([P.sv(M, e, 138, 0), P.sv(M, e, 130, 0)], [0, 9]);
  }
});

test('presets go to and from the relatives, with and without the controllers M-P', async () => {
  const o = obj('preset'), d = o.init(); P.setPv(d, 967, 33); assert.equal(o.fromSyx(C.presetMessages(0, 5, d)).length, 1502);
  const old = obj('preset', p1000), there = old.fromSyx(C.presetMessages(0, 5, d)); assert.equal(there.length, 1494); const back = o.fromSyx(C.presetMessages(0, 5, there)); assert.equal(back.length, 1502); assert.equal(P.pv(back, 967), -1);
  const u = unit(); await def.connectTasks[0].run(u.api); assert.equal(u.ctx.settings.p2k.wire, 1502); u.send(o.slots.store(1, 7, u.ctx, d)); assert.ok(await o.slots.stored(u.api, 1, 7, d));
  def.restore({ host: { device: { value: { p2k: { ...u.ctx.settings.p2k, wire: 1494 } } } } }); assert.equal(P.presetOut(d, M).length, 1494); assert.equal(view(o.params.find((p) => p.num === 967), d, { settings: { p2k: { ...M.layout, wire: 1494 } } }).hidden, true); def.restore({ host: { device: { value: {} } } });
});

test('the complete dump holds the setup once, and a few edits are no setup', async () => {
  const u = unit(true); await def.connectTasks[0].run(u.api); const d = await u.load('setup'), all = [];
  for (const s of def.fullDump.filter((x) => !/^Presets/.test(x.label))) { const got = u.send(s.bytes(u.ctx)).filter((m) => s.accept(m)); assert.equal(got.length, s.expect, s.label); all.push(...got); }
  const items = def.libraryItems(all, u.ctx).filter((x) => x.object === 'setup'); assert.equal(items.length, 1); assert.deepEqual(P.sv(M, items[0].data, 130, 3), P.sv(M, d, 130, 3)); assert.equal(items[0].name, P.setupName(d));
  assert.equal(obj('setup').fromSyx([C.setMessage(0, [[257, 100], [258, 1]])]), null); def.restore({ host: { device: { value: {} } } });
});
