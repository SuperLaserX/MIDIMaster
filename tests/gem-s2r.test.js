// Generalmusic S2R without its firmware: messages, stores, the demo unit, names, dumps and the Head Library.
// Against the unit's own OS: gem-s2r-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom } from './helpers/fakedom.js';

const restore = installFakeDom(); test.after(() => restore());
const def = (await import('../js/devices/defs/gem-s2r.js')).default;
const X = await import('../js/devices/defs/gem-s2r-protocol.js');
const P = await import('../js/devices/defs/gem-s2r-params.js');
const D = await import('../js/devices/defs/gem-s2r-data.js');
const { readParam, writeParam } = await import('../js/core/model/memmap.js');
const { runFullDump, fullDumpSteps } = await import('../js/devices/generic/fulldump.js');
const { Emitter } = await import('../js/core/emitter.js');
const [performance, sound, kit, effect1, effect2, general, scale] = def.objects;
const by = (o, k) => o.params.find((p) => p.key === k), last = (m) => X.parseLive(m.at(-1));

/** The demo unit behind a client, with our words sent back as module.js does. */
const bench = (deviceId = 0) => {
  const unit = def.simulate(), ctx = { deviceId, data: {}, names: {} }, sent = [];
  const send = (b) => { sent.push(b); const out = (unit.handle(Uint8Array.from(b)) ?? []).map((m) => Uint8Array.from(m)); for (const r of out) { const a = def.answer(r, ctx); if (a) assert.deepEqual(unit.handle(Uint8Array.from(a)), []); } return out; };
  const client = { send: async (b) => { send(b); }, request: async (b, o) => { const got = []; for (const r of send(b)) { if (o.collect?.(null, r)) { got.push(r); if (o.complete?.(got)) return got; } else if (o.match?.(null, r)) return { raw: r }; } if (!got.length) throw new Error('no answer'); return got; } };
  return { unit, ctx, send, sent, api: { ctx, g: { client }, send: (l) => (Array.isArray(l[0]) ? l : [l]).forEach(send), form: async (_t, f) => Object.fromEntries(f.map((x) => [x.key, x.options[1].value])) } };
};
const all = (send, l) => { const list = Array.isArray(l?.[0]) ? l : l?.length ? [l] : []; list.forEach(send); return list.length; };

test('messages: packing, checksum, files', () => {
  const d = Array.from({ length: 40 }, (_, i) => (i * 37) & 255); assert.deepEqual(X.unpack(X.pack(d)).slice(0, 40), d);
  const m = X.setLive(3, 1, 2, 5, d); assert.equal(m.slice(1, -1).reduce((a, v) => a ^ v, 0), 0); assert.ok(m.slice(1, -1).every((v) => v < 128)); assert.deepEqual(X.parseLive(m), { n: 3, cmd: 4, cls: 1, sub: 2, item: 5, mode: 0, data: d });
  const bad = [...m]; bad[9] ^= 1; assert.equal(X.parseLive(bad), null); assert.deepEqual(X.parseLive(X.rechannel(m, 9)).n, 9);
  const content = Array.from({ length: 500 }, (_, i) => i & 255), f = X.buildFile(0, { kind: 7, bank: 9, program: 0, name: 'NAME      1', folder: 'BANK      0', content }), [r] = X.readFiles(f);
  assert.deepEqual([r.kind, r.bank, r.program, r.whole, r.name, r.folder], [7, 9, 0, true, 'NAME      1', 'BANK      0']); assert.deepEqual(r.content, content); assert.equal(X.readFiles(f.toSpliced(2, 1))[0].whole, false);
});

test('slots: banks and labels', () => { for (const o of def.objects) if (o.slots) assert.ok(o.slots.banks.length && o.slots.banks.every(([, t]) => t) && o.slots.slotLabel(0, 1), o.key); });

test('every list, number and switch holds its first and last value', () => {
  for (const o of def.objects) { const d = o.init(); for (const p of o.params) { const q = { ...p, ...(p.dynamic?.(d, {}) ?? {}) }; if (q.hidden) continue; for (const v of q.options ? [q.options[0][0], q.options.at(-1)[0]] : [q.min, q.max]) { const c = Uint8Array.from(d); writeParam(c, q, v); assert.equal(readParam(c, q), v, `${o.key} ${p.key}`); } } }
});

test('performance: read whole and left as it was, tracks added, sent', async () => {
  const { api, ctx, send } = bench(4), d = await performance.fetch(api); assert.equal(P.performanceName(d), 'Demo One'); assert.equal(d[P.COUNT], 16); assert.deepEqual(await performance.fetch(api), d);
  const change = (k, v) => { const p = by(performance, k); writeParam(d, p, v); return performance.sendParam(p, v, d, ctx); };
  let a = X.parseLive(change('t3.volume', 77)); assert.deepEqual([a.n, a.cls, a.sub, a.item, a.data.length, a.data[0]], [4, 1, 6, 2, 6, 77]);
  const e = change('effect1', 1); send(e); a = X.parseLive(e); assert.deepEqual([a.cls, a.sub, a.data[12]], [6, 0, 1]);
  for (const [k, v] of [['t3.volume', 78], ['t5.family', 3], ['midi.mode', 1], ['foot1', D.FOOTSWITCH[2][0]], ['t4.keys.state', 8], ['effect2.volume', 9]]) all(send, change(k, v)); assert.deepEqual(await performance.fetch(api), d);
  change('t16.used', 0); all(send, performance.sendAll.build(d, ctx)); const back = await performance.fetch(api); assert.ok(P.usesTrack(back, 15), 'the unit keeps a track until the performance is stored');
});

test('performance: stored in a bank that does not play; nothing goes out where it cannot', async () => {
  const { api, ctx, send, sent } = bench(), d = performance.init(); P.namePerformance(d, 'Changed'); writeParam(d, by(performance, 't16.used'), 0);
  assert.deepEqual(performance.slots.store(0, 1, ctx, d), []); assert.match(performance.slots.storeQuestion(0, 1, ctx), /Read the names first/);
  const names = []; await performance.slots.scanBank(api, 0, (i, n) => { names[i] = n; }); assert.deepEqual(names.slice(0, 3), ['Demo One', 'Demo Two', '']);
  assert.deepEqual(performance.slots.store(5, 0, ctx, d), []); assert.match(performance.slots.storeQuestion(5, 0, ctx), /Bank 6 is not on the S2R/); assert.match(performance.slots.storeQuestion(0, 1, ctx), /\(Demo Two\)/);
  sent.length = 0; const l = performance.slots.store(0, 1, ctx, d); assert.deepEqual(l[0], X.selectPerformance(0, 1, 0)); all(send, l);
  assert.ok(await performance.slots.stored(api, 0, 1, d)); const f = await performance.slots.fetch(api, 0, 1); assert.deepEqual(f, d); assert.equal(P.performanceName(await performance.fetch(api)), 'Changed'); await assert.rejects(performance.slots.fetch(api, 0, 7), /no performance 8/);
});

test('sound: read on the current track, changed by pieces, stored over a user sound with its own name', async () => {
  const { api, ctx, send } = bench(1), names = [], at = P.slotOf(0, 12); assert.deepEqual(sound.sendParam(by(sound, 'volume'), 5, sound.init(), ctx), [], 'nothing before it was read');
  await sound.slots.scanBank(api, 0, (i, n) => { names[i] = n; }); assert.equal(names[at.slot], 'Demo Keys'); assert.equal(names[1], 'Env_Piano');
  const d = await sound.slots.fetch(api, at.bank, at.slot); assert.equal(P.waveOf(d), 3); const set = (k, v) => { const p = by(sound, k); writeParam(d, p, v); return sound.sendParam(p, v, d, ctx); };
  assert.equal(set('volume', 50).length, 1); assert.deepEqual(set('lfoRate', 33).map((m) => X.parseLive(m).sub), [8]); const sync = set('lfoSync', 1); assert.deepEqual(sync.map((m) => X.parseLive(m).sub), [0x1e]); all(send, set('structure', 3)); all(send, set('wave2', 20)); all(send, set('volume', 51)); all(send, set('ampOn.t2', 9));
  all(send, set('lfoRate', 34)); assert.deepEqual(await sound.fetch(api), d);
  assert.match(sound.slots.storeQuestion(at.bank, 0, ctx), /1-1 holds no sound of yours/); assert.deepEqual(sound.slots.store(at.bank, 0, ctx, d), []); assert.match(sound.slots.storeQuestion(at.bank, at.slot, ctx), /Demo Keys/);
  const x = Uint8Array.from(d); P.putName(x, 0, 'Other'); all(send, sound.slots.store(at.bank, at.slot, ctx, x)); assert.ok(await sound.slots.stored(api, at.bank, at.slot, x)); assert.equal(P.soundName(await sound.fetch(api)), 'Demo Keys');
  assert.equal(last(sound.sendAll.build(d, ctx)).cmd, X.CMD.set);
});

test('kit: read, a key changed, stored; the table and its names', async () => {
  const { api, ctx, send } = bench(), { bank, slot } = P.slotOf(120, 8); await kit.slots.scanBank(api, bank, () => {}); await assert.rejects(kit.slots.fetch(api, 0, 0), /no kit/);
  const d = await kit.slots.fetch(api, bank, slot); assert.deepEqual(P.keysInUse(d), [36, 38, 42]);
  const p = kit.kit.param('kit', '1.volume', 38); writeParam(d, p, 12); all(send, kit.sendParam(p, 12, d, ctx)); assert.deepEqual(await kit.fetch(api), d);
  assert.deepEqual(kit.kit.maps(d)[0].kit.notes.map((n) => n.note), [36, 38, 42]); assert.ok(kit.kit.columns.every((c) => kit.kit.param('kit', c.key, 60)));
  writeParam(d, p, 13); all(send, kit.slots.store(bank, slot, ctx, d)); assert.ok(await kit.slots.stored(api, bank, slot, d)); await assert.rejects(sound.fetch(api), /Kit page/); assert.deepEqual(kit.sendParam(p, 13, d, ctx), [], 'read again first');
});

for (const [k, o] of [effect1, effect2].entries()) test(`${o.label}: read, changed, stored; no two with one name`, async () => {
  const { api, ctx, send } = bench(2), d = await o.fetch(api); assert.match(P.nameAt(d, 0), /^Demo/); writeParam(d, by(o, 'type'), 16 * k + 5); all(send, o.sendParam(by(o, 'type'), 0, d, ctx));
  P.putName(d, 0, k ? 'Demo Echo2' : 'Demo Hall2'); assert.deepEqual(o.slots.store(0, 9, ctx, d), []); assert.match(o.slots.storeQuestion(0, 9, ctx, d), /Effect 1 has the same name/);
  P.putName(d, 0, 'New'); all(send, o.slots.store(0, 9, ctx, d)); assert.ok(await o.slots.stored(api, 0, 9, d)); const names = []; await o.slots.scanBank(api, 0, (i, n) => { names[i] = n; }); assert.equal(names[9], 'New'); assert.equal(names[10], '');
  assert.ok(o.params[1].dynamic(d).label);
});

test('general settings and scale: read, set, kept; never the switch that turns SysEx off', async () => {
  const { api, ctx, send, sent } = bench(), d = await general.fetch(api); d[0x114] = 1; writeParam(d, by(general, 'merge'), 1); const m = general.sendParam(by(general, 'merge'), 1, d, ctx); assert.deepEqual(X.parseLive(m).data.slice(3, 5), [1, 0]); send(m); d[0x114] = 0; assert.deepEqual(await general.fetch(api), d);
  await general.actions[0].run(api); assert.deepEqual(sent.at(-1), X.command(0, 2, 0, 0, 7)); const s = await scale.fetch(api), p = by(scale, 'n61.fine'); writeParam(s, p, -19); send(scale.sendParam(p, -19, s, ctx)); assert.deepEqual(await scale.fetch(api), s);
  await scale.actions[0].run(api); assert.deepEqual(X.parseLive(sent.at(-2)).data, [13, 0]);
});

test('messages that can harm the unit are held back', async () => {
  const { api, ctx } = bench(); await sound.fetch(api); const ok = (l) => def.tidySend(l, ctx).length;
  const bad = [X.frame(0x70, 0, 1, 0), X.frame(0x50, 0, 0x0e, 0, 1, 1), X.frame(0x50, 0, 0x17, 0, 1), X.frame(0x50, 0, 0x0f, 0), X.frame(0, 0, 1, 0), X.command(0, 1, 2, 0, 4), X.command(0, 7, 0, 1, 4), X.command(0, 7, 0, 0, 5), X.command(0, 9, 4, 0, 4), X.setLive(0, 7, 0, 0, [1]), X.setLive(0, 2, 6, 0, [1, 1, 1, 0, 1, 0, 0, 0]), X.setLive(0, 8, 1, 40, Array(0x36).fill(0))];
  for (const m of bad) assert.equal(ok([m]), 0, m.map((v) => v.toString(16)).join(' ')); assert.equal(ok([X.setLive(0, 3, 2, 0, [1, 2, 3, 4])]), 1); assert.equal(ok(X.buildFile(0, { kind: 5, bank: 0, program: 0, name: 'G', folder: 'DATA', content: Array(0x16c).fill(0) })), 0);
});

test('complete dump: parts, names, and performances sent back', async () => {
  const { unit, ctx } = bench(), transport = new Emitter(), client = { send: async (b) => { for (const r of unit.handle(b) ?? []) { def.answer(r, ctx); transport.emit('sysex', Uint8Array.from(r)); } } };
  const steps = fullDumpSteps(def).filter((s) => !/^Bank ([3-9]|10),|performance [4-90]$/.test(s.label)).map((s) => ({ ...s, gap: 0, timeout: 50, quiet: 5 })), { results } = await runFullDump({ transport, client, ctx }, steps), msgs = results.flatMap((r) => r.messages);
  assert.ok(msgs.every((m) => def.recognise(m) || X.stepOf(m).cmd >= 0x7b)); const items = def.libraryItems(msgs, ctx).filter((i) => i.object);
  for (const [o, n] of [['performance', 'Demo Two'], ['sound', 'Demo Pad'], ['kit', 'Demo Kit'], ['effect1', 'Demo Hall3'], ['effect2', 'Demo Echo1']]) assert.ok(items.some((i) => i.object === o && i.name === n), n); assert.equal(items.filter((i) => i.object === 'performance').length, 3);
  const perf = results.filter((r) => /^Bank/.test(r.label)).flatMap((r) => r.messages).filter((m) => ![0x7b, 0x7c, 0x7d].includes(m[3])), b = bench(5); assert.deepEqual(def.tidySend(perf, b.ctx), [], 'names first');
  await performance.slots.scanBank(b.api, 0, () => {}); const back = def.tidySend(perf, b.ctx); assert.ok(back.length && back.every((m) => (m[2] & 15) === 5)); assert.match(def.sendQuestion(perf).text, /3 performances/);
  const sent = []; await def.afterFullDump({ ctx, send: async (m) => sent.push(m) }); assert.equal(X.parseLive(sent[0]).sub, 3);
});

test('files: sounds, kits, effects and performances out and in', async () => {
  const { api, ctx } = bench(); for (const o of [performance, sound, effect1, effect2]) { const d = await o.fetch(api); assert.deepEqual(o.fromSyx(o.toSyx(d, ctx)), d, o.key); }
  const d = kit.init(); assert.deepEqual(kit.fromSyx(kit.toSyx(d, ctx)), d);
});

test('Head Library: whole within the family; from elsewhere the nearest waves and a report', async () => {
  const { api } = bench(), d = await sound.fetch(api); assert.deepEqual(sound.fromCommon(sound.toCommon(d)).data, d);
  for (const o of [performance, sound, kit, effect1, effect2]) { const c = o.toCommon(o.init()); assert.deepEqual(o.fromCommon(c).data, o.init(), o.key); const { extra: _x, ...plain } = c, r = o.fromCommon(plain); assert.equal(r.data.length, o.size); assert.ok(Array.isArray(r.report.dropped)); }
  const r = sound.fromCommon({ kind: 'patch', name: 'Saws', osc: [{ wave: 'saw', coarse: -12 }, { wave: 'rom:Strings', fine: 50 }], amp: { env: { attack: 0.1, decay: 0.5, sustain: 0.4, release: 0.2 } }, lfo: [{ wave: 'square', rate: 0.5 }] }).data;
  assert.equal(P.structureOf(r), 3); assert.deepEqual([D.WAVES[P.waveOf(r) - 1], D.WAVES[P.waveOf(r, 1) - 1], readParam(r, by(sound, 'transpose')), readParam(r, by(sound, 'lfoRate'))], ['Saw_Wv', 'Strings', -12, 100]);
});
