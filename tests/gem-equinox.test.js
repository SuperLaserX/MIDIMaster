// GEM Equinox without its firmware: messages, the sound codec on sounds of our own, the parameters, the demo unit, stores and dumps.
// Against the unit's own OS: gem-equinox-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';

const restore = installFakeDom(); test.after(() => restore());
const def = (await import('../js/devices/defs/gem-equinox.js')).default;
const { tidySend, performanceMessages } = await import('../js/devices/defs/gem-equinox.js');
const X = await import('../js/devices/defs/gem-equinox-protocol.js');
const S = await import('../js/devices/defs/gem-equinox-sound.js');
const P = await import('../js/devices/defs/gem-equinox-params.js');
const { readParam, writeParam } = await import('../js/core/model/memmap.js');
const { runFullDump, fullDumpSteps } = await import('../js/devices/generic/fulldump.js');
const { Emitter } = await import('../js/core/emitter.js');

const [sound, performance, global] = def.objects;
/** The editor's `api` against the demo unit. */
function bench(deviceId = 0) {
  const unit = def.simulate(), ctx = { deviceId, data: {}, names: {} };
  const send = (b) => (unit.handle(Uint8Array.from(b)) ?? []).map((m) => Uint8Array.from(m));
  const client = { request: async (b, o) => { const L = send(b), got = []; for (const r of L) { if (o.collect?.(null, r)) { got.push(r); if (o.complete?.(got)) return { messages: got }; } else if (o.match?.(null, r)) return { raw: r }; } throw new Error('No reply'); } };
  return { unit, ctx, send, api: { ctx, g: { client }, request: async (b, match, decode) => { const r = send(b).find((x) => match(x)); assert.ok(r); return decode(r); } } };
}
const shown = (p, d) => { const x = p.dynamic?.(d, {}) ?? {}; return x.hidden ? null : { ...p, ...x }; };

test('messages: packing, checksums, another Sysex I.D.', () => {
  const data = Array.from({ length: 105 }, (_, i) => (i * 37) & 255);
  assert.deepEqual(X.unpack7(X.pack7(data)), data);
  const files = [{ bank: 1, program: 5, content: data }, { bank: 1, program: 0x85, content: data.concat(data) }], L = X.buildDump(1, files, 'Two');
  assert.ok(L.every((m) => m[0] === 0xf0 && m.at(-1) === 0xf7 && m.slice(1, -1).every((v) => v < 128)));
  assert.deepEqual(X.readDumps(L)[0].files.map((f) => [f.bank, f.program, f.content]), files.map((f) => [f.bank, f.program, f.content]));
  const moved = L.map((m) => X.rechannel(m, 9));
  assert.ok(moved.map(X.parseMessage).every((m) => m.channel === 9 && m.ok !== false));
  assert.throws(() => X.readDumps(L.slice(0, -1)), /cut short/);
  const bad = L.map((m) => [...m]); bad[1][20] ^= 1; assert.throws(() => X.readDumps(bad), /Damaged/);
});

test('a setting of a sound with layers of its own size goes in and comes back; the others stay', () => {
  let d = P.initSound();
  d = P.editSound(d, (s) => { const e = s.layers[0].elements[0]; e.zones = [[0x7f, 3]]; e.data = [9, 8, 7, 6, 5]; s.layers[0].head[3] = 4; s.layers[0].elements.push(structuredClone(e)); s.layers.push(structuredClone(s.layers[0])); });
  assert.ok(P.oscAt(d, 0, 1) && P.oscAt(d, 1, 1) && !P.oscAt(d, 2, 0));
  assert.ok(P.hasWaves(d));
  let n = 0;
  for (const p of sound.params) {
    const q = shown(p, d); if (!q || q.readOnly) continue; n++;
    for (const v of q.options ? q.options.map(([x]) => x).filter((_, i, a) => i < 2 || i === a.length - 1) : [q.min ?? 0, q.max ?? 127]) {
      const c = Uint8Array.from(d); writeParam(c, q, v);
      if (!/\.(x|y)\d$|lfo\.|velHigh|velLow/.test(p.key)) assert.equal(readParam(c, q), v, `${p.key} ${v}`);
      const s = S.parseSound(P.soundBytes(c)); assert.equal(s.layers.length, 2);
      assert.deepEqual(s.layers[1].elements[1].data, [9, 8, 7, 6, 5], p.key);
      for (const o of s.layers.flatMap((l) => l.elements)) assert.deepEqual(o.zones, [[0x7f, 3]], p.key);
    }
  }
  assert.ok(n > 300, String(n));
});

test('reading, naming and storing a user sound: two files for its place', async () => {
  const { api, ctx, send } = bench(3), names = [];
  await sound.slots.scanBank(api, 0, (i, n) => { names[i] = n; });
  assert.deepEqual(names.slice(0, 4), ['Demo Keys', 'Demo Pad', 'Demo Duo', '']);
  const d = await sound.slots.fetch(api, 0, 1); P.nameSound(d, 'Changed');
  const out = sound.slots.store(2, 7, ctx, d);
  assert.ok(out.every((m) => (m[2] & 15) === 3));
  const [dump] = X.readDumps(out); assert.deepEqual(dump.files.map((f) => [f.bank, f.program]), [[2, 7], [2, 0x87]]);
  out.forEach(send);
  ctx.data = {}; // a new session
  assert.equal(P.soundName(await sound.slots.fetch(api, 2, 7)), 'Changed');
  await assert.rejects(sound.slots.fetch(api, 5, 5), /empty/);
});

test('a sound without a wave is not sent; Take wave gives it one', async () => {
  const { api, ctx } = bench(), init = sound.init();
  assert.deepEqual(sound.slots.store(0, 0, ctx, init), []);
  let got = null;
  await sound.actions[1].run({ ...api, data: init, form: async (_t, f) => ({ from: f[0].options[0].value, to: f[1].options[0].value }), setData: (d) => { got = d; } });
  assert.ok(P.hasWaves(got)); assert.ok(sound.slots.store(0, 0, ctx, got).length > 2);
});

test('performances: nothing is stored before they were read, then all of them go together', async () => {
  const { api, ctx, send } = bench();
  assert.deepEqual(performance.slots.store(0, 5, ctx, performance.init()), []);
  await performance.slots.scanBank(api, 0, () => {});
  const L = performance.slots.store(1, 5, ctx, performance.init());
  assert.deepEqual(X.readDumps(L)[0].files.map((f) => [f.bank, f.program]), [[0, 0], [0, 1], [1, 5]]);
  L.forEach(send);
  assert.equal(P.nameAt(await performance.slots.fetch(api, 1, 5), 7), 'Init');
  assert.equal(P.nameAt(await performance.slots.fetch(api, 0, 1), 7), 'Demo Stage');
  const eight = performanceMessages(new Map([[0, performance.init()], [7 * 16, performance.init()]]), 7, ctx);
  assert.deepEqual(X.readDumps(eight).map((d) => [d.type, d.files.length]), [[4, 1]], 'bank 8 is a kind of its own');
});

test('a changed setting of a performance: its own message, or none for what only a store brings', () => {
  const d = performance.init(), ctx = { deviceId: 2 }, P2 = (k) => performance.params.find((p) => p.key === k);
  const sent = (k, v) => { writeParam(d, P2(k), v); return performance.sendParam(P2(k), v, d, ctx); };
  assert.deepEqual(sent('t3.volume', 0x5a), [0xf0, 0x2f, 0x32, 1, 1, 4, 2, 0x17, 0, 5, 10, 0xf7]);
  assert.deepEqual(sent('t1.delay', 0x123), [0xf0, 0x2f, 0x32, 1, 1, 4, 0, 0x17, 2, 0, 1, 2, 3, 0xf7]);
  assert.deepEqual(sent('t16.pan', -3), [0xf0, 0x2f, 0x32, 1, 1, 4, 15, 0x18, 10, 15, 13, 0xf7]);
  assert.deepEqual(sent('t1.program', 5), []);
  assert.equal(P.nameAt(d, P.TRACK + 4), 'FatAttak1');
});

test('global settings: read and set one by one', async () => {
  const { api, ctx, send } = bench();
  const d = await global.fetch(api);
  assert.equal(d[0], 0); assert.equal(d[2], 3);
  const p = global.params.find((x) => x.label === 'Scale'); writeParam(d, p, 4);
  send(global.sendParam(p, 4, d, ctx));
  assert.equal((await global.fetch(api))[1], 4);
  assert.ok(!P.GLOBALS.some(([o, f]) => o === 10 && (f === 8 || f === 9)), 'the switch and the number of the SysEx itself are never written');
});

test('a complete dump: kinds the unit holds, each a whole dump; it goes back one kind at a time', async () => {
  const { unit } = bench(), transport = new Emitter();
  const client = { send: async (b) => { for (const r of unit.handle(b) ?? []) transport.emit('sysex', Uint8Array.from(r)); } };
  const steps = fullDumpSteps(def).filter((s) => ['User sounds', 'User performances'].includes(s.label)).map((s) => ({ ...s, gap: 0 }));
  const { results } = await runFullDump({ transport, client, ctx: { deviceId: 0 } }, steps);
  assert.deepEqual(results.map((r) => X.readDumps(r.messages)[0].files.length), [6, 2]);
  const items = def.libraryItems(results.flatMap((r) => r.messages), { deviceId: 0 });
  assert.deepEqual(items.map((i) => i.name), ['Demo Keys', 'Demo Pad', 'Demo Duo', 'Demo Split', 'Demo Stage']);
  assert.deepEqual(tidySend(results.flatMap((r) => r.messages), { deviceId: 0 }), []);
  assert.equal(tidySend(results[0].messages, { deviceId: 5 }).length, results[0].messages.length);
  assert.match(def.sendQuestion(results[1].messages).text, /banks 1 to 7/);
});

test('Head Library: whole within the family; a sound from elsewhere has settings, a report and no wave', async () => {
  const { api } = bench(), d = await sound.slots.fetch(api, 0, 2), c = sound.toCommon(d);
  assert.deepEqual(sound.fromCommon(c).data, d);
  const { extra: _x, ...plain } = c, r = sound.fromCommon(plain);
  assert.equal(r.data.length, sound.size); assert.ok(r.report.dropped.some((x) => /Take wave/.test(x)));
  const f = await performance.slots.fetch(api, 0, 0); assert.deepEqual(performance.fromCommon(performance.toCommon(f)).data, f);
});
