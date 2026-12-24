// Generalmusic WK2 HD / WK2000 HD / WK1 without their firmware: messages, dumps, the demo unit, reading, the Head Library.
// Against the units' own operating systems: gem-wk2-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';

const restore = installFakeDom(); test.after(() => restore());
const defs = Object.fromEntries(await Promise.all(['gem-wk2', 'gem-wk2000', 'gem-wk1'].map(async (id) => [id, (await import(`../js/devices/defs/${id}.js`)).default]))), def = defs['gem-wk2'];
const X = await import('../js/devices/defs/gem-wk2-protocol.js'), P = await import('../js/devices/defs/gem-wk2-params.js'), D = await import('../js/devices/defs/gem-wk2-data.js');
const { readParam, writeParam } = await import('../js/core/model/memmap.js'), { Emitter } = await import('../js/core/emitter.js');
const upTo = (n) => Array.from({ length: n }, (_, i) => i), by = (o, k) => o.params.find((p) => p.key === k);

/** The demo unit behind a transport and a client. */
const bench = (d = def, channel = 15) => {
  const unit = d.simulate(), transport = new Emitter(), ctx = { channel, data: {}, names: {} }, sent = [];
  const send = (b) => { sent.push(Array.from(b)); for (const r of unit.handle(Uint8Array.from(b)) ?? []) setTimeout(() => transport.emit(r[0] === 0xf0 ? 'sysex' : 'midi', Uint8Array.from(r)), 1); };
  const g = { transport, client: { send: async (b) => send(b) }, objectData: ctx.data, ctx, emit() {} };
  transport.sim = unit; return { unit, ctx, g, sent, send, api: { g, ctx, send: (l) => (Array.isArray(l[0]) ? l : [l]).forEach(send) } };
};

test('sound names: three full banks, 58 sounds and a kit in the fourth', () => {
  assert.deepEqual([...D.BANKS.values()].map((b) => b.names.size), [128, 128, 128, 60]); assert.equal(new Set([...D.BANKS.values()].flatMap((b) => [...b.names.values()]).filter((n) => n.length > 12)).size, 0);
  assert.equal(D.soundName(1, 112), 'Dk_Stand.1'); assert.equal(D.soundName(2, 119), 'Dk_SY77'); assert.equal(D.soundName(6, 58), 'Explosin'); assert.equal(D.KITS.length, 16);
  for (const [k] of D.KITS) assert.ok(D.kitSelect(k, 0), `kit ${k}`);
});

test('every list, number and switch holds its first and last value', () => {
  for (const o of def.objects) { const d = o.init(); assert.equal(d.length, o.size); for (const p of o.params) { const q = { ...p, ...(p.dynamic?.(d, {}) ?? {}) }; if (q.hidden) continue; for (const v of q.options ? [q.options[0][0], q.options.at(-1)[0]] : [q.min, q.max]) { const c = Uint8Array.from(d); writeParam(c, q, v); assert.equal(readParam(c, q), v, `${o.key} ${p.key}`); } } }
});

test('effects: no step that the unit would take as 0, none twice', () => {
  for (const t of upTo(22)) { for (const w of [0, 1]) { const l = D.effectSteps(t, w); assert.equal(new Set(l.map((x) => x.value)).size, l.length); assert.ok(l.every((x) => x.value < 128 && (x.step === null ? x.value === D.EFFECTS[t].start[w] : x.step >= 0 && x.step < 16)) && l.some((x) => x.value === D.EFFECTS[t].start[w])); } assert.ok(D.reverbSteps(t).length > 8); }
});

test('a dump: built, read, split, damaged', () => {
  const unit = bench().unit, m = unit.dump(), [x] = X.readDumps(m); assert.equal(m.length, 2 + 312); assert.equal(m.reduce((n, a) => n + a.length, 0), 39885, 'as long as the dump of the unit');
  const list = P.split(x.data); assert.equal(list.length, 64); assert.deepEqual(list.slice(0, 3).map(P.nameOf), ['Demo Pno', 'Demo Str', 'Demo Lam']); assert.deepEqual(list[1], unit.bank[1]);
  assert.equal(X.readDumps(m.toSpliced(5, 1)).length, 0); const bad = m.map((a) => [...a]); bad[9][20] ^= 1; assert.equal(X.readDumps(bad).length, 0);
  const items = def.libraryItems(m); assert.equal(items.length, 64); assert.equal(items[1].name, 'Demo Str'); assert.ok(m.every((a) => def.recognise(a) && def.describe(a)));
  const one = P.init(); one[P.toneAt(2, 7)] = 99; assert.deepEqual(def.objects[0].fromSyx(def.objects[0].toSyx(one)), one);
});

test('a dump is not sent: one performance goes as live messages', () => {
  const { unit, ctx } = bench(), one = unit.bank[1]; assert.deepEqual(def.tidySend(unit.dump(), ctx), []); assert.deepEqual(def.tidySend(X.buildDump(one), ctx), def.objects[0].sendAll.build(one, ctx)); assert.deepEqual(def.tidySend([[0xfa]], ctx), [[0xfa]]);
  assert.ok(def.objects[0].sendAll.build(one, ctx).every((m) => m[0] !== 0xf0 || X.isLive(m) || String(m) === String(X.ENSEMBLE_1)));
});

for (const [id, d] of Object.entries(defs)) test(`${id}: a whole send reaches every setting of the demo unit`, () => {
  const { unit, ctx, send } = bench(d), [performance] = d.objects;
  for (const from of [0, 1, 2]) { const want = Uint8Array.from(unit.bank[from]); if (from === 1) { for (const [k, v] of [['t7.cutoff', -20], ['t3.decay', 7], ['t2.fine', -9], ['t0.kit', 2 * 128 + 118], ['effectType', 10], ['reverbTime', 3], ['t4.bend', 12]]) writeParam(want, { ...by(performance, k), ...(by(performance, k).dynamic?.(want, ctx) ?? {}) }, v); }
    performance.sendAll.build(want, ctx).forEach(send); const now = Uint8Array.from(unit.now()); P.putName(now, P.nameOf(want)); assert.deepEqual(now, want); }
});

test('reading: a slot chooses the performance and hears its tracks; names and effects from a dump', async () => {
  const { unit, ctx, g, api } = bench(), [performance] = def.objects; def.status(g);
  let d = await performance.slots.fetch(api, 0, 1); assert.equal(P.soundLabel(d, 7), 'Strings'); assert.equal(d[P.trackAt(6) + 10], 12); assert.equal(P.nameOf(d), ''); assert.equal(performance.slots.names(0, ctx), null);
  for (const m of unit.dump()) g.transport.emit('sysex', Uint8Array.from(m)); assert.equal(performance.slots.names(0, ctx)[1], 'Demo Str'); assert.equal(performance.slots.names(0, ctx).length, 63);
  d = await performance.slots.fetch(api, 0, 1); assert.deepEqual(d, unit.bank[1]); ctx.data.performance = d;
  assert.equal(P.soundLabel(await performance.fetch(api), 7), 'Piano1');
  g.transport.emit('midi', Uint8Array.from([0xb7, 7, 33])); assert.equal(d[P.trackAt(7) + 1], 33, 'a change on the unit shows'); assert.equal(performance.slots.writable(0), false); assert.equal(performance.slots.store, undefined);
  const deaf = bench(def); deaf.unit.handle = () => []; await assert.rejects(performance.slots.fetch(deaf.api, 0, 0), /Common channel/); def.status(null);
});

test('styles, switches, master and drum notes', () => {
  const { ctx } = bench(), [, drums, styles, master] = def.objects; assert.deepEqual(by(styles, 'style').send(9, ctx), [[0xbf, 0, 32], [0xbf, 32, 0], [0xcf, 9]]); assert.equal(by(styles, 'style').options[9][1], '16 Beat, 2'); assert.deepEqual(by(styles, 'styleLock').send(1, ctx), [0xbf, 81, 113]);
  const out = []; for (const a of styles.actions) a.run({ ctx, send: (m) => out.push(m) }); assert.deepEqual(out[0], [0xfa]); assert.deepEqual(out[4], [0xbf, 80, 24]); assert.equal(out.length, 14);
  assert.deepEqual(by(master, 'transpose').send(99), [0xf0, 0x2f, 0x30, 1, 0, 0, 0, 9, 2, 48, 0xf7]); const d = drums.init(), p = by(drums, 'n36.pan'); writeParam(d, p, 1); assert.deepEqual(drums.sendParam(p, 1, d, ctx), [[0xb9, 99, 0x1c], [0xb9, 98, 36], [0xb9, 6, 2]]);
});

test('Head Library: whole between the family, the main settings from elsewhere', () => {
  const [performance] = def.objects, { unit } = bench(), d = unit.bank[1], c = performance.toCommon(d); assert.equal(c.name, 'Demo Str'); assert.deepEqual(performance.fromCommon(c).data, d); assert.deepEqual(defs['gem-wk1'].objects[0].fromCommon(c).data, d);
  const { extra: _x, ...plain } = c, r = performance.fromCommon(plain); assert.ok(r.report.approximated.length); assert.equal(P.nameOf(r.data), 'Demo Str'); assert.ok(upTo(16).some((t) => P.soundLabel(r.data, t) === 'Strings')); assert.equal(P.reverbType(r.data), P.reverbType(d));
  const patch = performance.fromCommon({ model: 1, kind: 'patch', name: 'Other', osc: [{ wave: 'saw' }] }); assert.equal(patch.data.length, P.SIZE); assert.ok(patch.report.dropped.length);
});
