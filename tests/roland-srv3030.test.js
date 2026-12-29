// Roland SRV-3030: the memory map and the tables against its MIDI Implementation, the messages, the page, files, the translator
// and demo mode. From documents only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeShown, formatParam } from '../js/core/model/memmap.js';
import def, { _test as S } from '../js/devices/defs/roland-srv3030.js';
import { toCommon, fromCommon } from '../js/devices/defs/roland-srv3030-translate.js';

const { P, program, system, ez } = S, { upTo, ADDR, T } = P;
const view = (p, d) => ({ ...p, ...p.dynamic?.(d, {}) }), change = (d, key, v) => { const p = S.byKey.get(key); assert.ok(p, key); writeShown(d, p, v, {}); return program.sendParam(p, v, d, { deviceId: 0 }).map(P.parse); };
const fakeApi = (sim) => { const sent = []; const client = { send: async (m) => { sent.push([...m]); sim.handle(m); }, request: async (m, { collect, complete }) => { sent.push([...m]); for (const r of sim.handle(m)) collect({ raw: r }, r); assert.ok(complete()); } }; return { sent, api: { ctx: { deviceId: 0, channel: 2 }, toasts: [], toast(t) { this.toasts.push(t); }, g: { client, demo: true } } }; };

test('SRV-3030: messages and addresses of the manual', () => {
  assert.deepEqual(P.set(ADDR.live + 0x25, [50], { deviceId: 3 }).slice(0, 12), [0xf0, 0x41, 3, 0, 0x12, 0x12, 0x50, 0, 0, 0x25, 50, 128 - 0x50 - 0x25 - 50 + 128]);
  assert.deepEqual(P.ask(P.place(99), P.SIZE).slice(6, 14), [0, 3, 0x10, 0, 0, 0, 2, 0x44]); assert.deepEqual(P.ask(P.place(1), 1).slice(6, 10), [0, 0, 8, 0]); assert.deepEqual(P.save().slice(6, 11), [0x60, 0, 0, 0, 0]); assert.equal(P.set(ADDR.load, [0])[6], 0x20);
  const m = P.set(ADDR.temp, [1, 2]); assert.deepEqual(P.parse(m), { dev: 0, ask: false, addr: ADDR.temp, data: [1, 2] }); assert.equal(P.parse(m.with(-2, m.at(-2) ^ 1)), null); assert.equal(P.parse(m.with(4, 0x13)), null);
});

test('SRV-3030: the tables have the ends of the manual', () => {
  const at = (l, ...x) => x.forEach(([i, t]) => assert.equal(l[i], t, `${i}`));
  assert.deepEqual(['volume', 'lowPass', 'highPass', 'delay', 'lowDamp', 'highDamp', 'damp', 'cutOff', 'gate', 'cut', 'low', 'mid', 'high', 'gain', 'shelfQ', 'time'].map((k) => T[k].length - 1), [0x5b, 0x17, 0x29, 0x5d, 0x19, 0x17, 0x64, 0x1b, 0x64, 0x1a, 0x28, 0x20, 0x16, 0x5c, 0x35, 0x7f]);
  at(T.volume, [0, 'Mute'], [0x0b, '-20.0 dB'], [0x15, '-10.0 dB'], [0x1f, '-6.0 dB'], [0x29, '-3.0 dB'], [0x37, '-0.2 dB'], [0x38, '-0.1 dB'], [0x39, '0.0 dB'], [0x3f, '0.0 dB'], [0x40, '+0.1 dB'], [0x42, '+0.4 dB'], [0x54, '+4.0 dB'], [0x55, '+4.2 dB'], [0x5b, '+6.0 dB']);
  at(T.delay, [1, '1 ms'], [0x0a, '10 ms'], [0x23, '60 ms'], [0x2b, '100 ms'], [0x53, '500 ms'], [0x5d, '700 ms']); at(T.gate, [0x0b, '10 ms'], [0x1e, '200 ms'], [0x45, '980 ms'], [0x46, '1.0 s'], [0x64, '4.0 s']);
  at(T.damp, [0x3c, '-6.0 dB'], [0x46, '-3.0 dB'], [0x64, '0.0 dB']); at(T.gain, [0x10, '-4.0 dB'], [0x1a, '-2.0 dB'], [0x2e, '0.0 dB'], [0x42, '+2.0 dB'], [0x4c, '+4.0 dB'], [0x5c, '+12.0 dB']); at(T.shelfQ, [1, '0.3'], [8, '1.0'], [9, '1.2'], [0x35, '10.0']);
  at(T.lowPass, [0, '1.6 kHz'], [0x17, 'Off']); at(T.mid, [0, '200 Hz'], [0x20, '8.0 kHz']); at(T.highDamp, [0x0d, '10 kHz'], [0x17, '20 kHz']); at(T.lowDamp, [0x12, '1.0 kHz']); at(T.cut, [0x17, '10 kHz']); at(T.time, [9, '0.10 s'], [0x1a, '0.95 s'], [0x1b, '1.00 s'], [0x38, '3.90 s'], [0x76, '11 s'], [0x7f, '100 s']);
});

test('SRV-3030: each byte that the manual names is on the page once, for every reverb type', () => {
  for (const type of upTo(4)) {
    const d = P.setType(P.setType(P.first(), 0, type), 1, type), seen = upTo(14); for (const p of program.params) if (!/Target$|Min|Max$/.test(p.key) && !view(p, d).hidden) for (let i = 0; i < p.size; i++) seen.push(p.offset + i);
    for (const a of P.ASSIGNS) seen.push(a.at + 1, a.at + 2, a.at + 3); assert.equal(new Set(seen).size, seen.length, `type ${type}`);
    const ezs = ez.params.flatMap((p) => p.from), all = new Set([...seen, ...ezs]); assert.equal(all.size, seen.length + ezs.length);
    const lack = upTo(P.SIZE).filter((o) => !all.has(o) && !P.RESERVED.has(o)), inBlock = (o) => o >= 56 && o < 224; assert.deepEqual(lack.filter((o) => !inBlock(o)), []);
    const size = [50, 22, 79, 22][type]; assert.deepEqual(upTo(size).filter((o) => !all.has(56 + o) || !all.has(140 + o)), []); assert.ok(lack.every((o) => (o - 56) % 84 >= size));
    assert.deepEqual(P.used(d).filter((o) => !seen.includes(o)), []); assert.deepEqual(seen.filter((o) => !P.used(d).includes(o)), []);
    for (const p of program.params) { const x = view(p, d), v = readParam(d, p); if (x.hidden) continue; if (x.options) assert.ok(x.options.some(([o]) => o === v), `${p.key} ${v}`); else assert.ok(v >= x.min && v <= x.max, `${p.key} ${v}`); assert.doesNotMatch(formatParam(x, v), /undefined|NaN/); }
  }
});

test('SRV-3030: changes go out one setting a message', () => {
  const d = P.first(); assert.deepEqual(change(d, 'mix', 70).map((m) => [m.addr - ADDR.live, m.data]), [[0x25, [70]]]);
  assert.deepEqual(change(d, 'A0.time', 345).map((m) => [m.addr - ADDR.live, m.data[0]]), [[0x39, 3], [0x3a, 45]]); assert.equal(formatParam(S.byKey.get('A0.time'), 345), '3.45 s');
  let l = change(d, 'A0.variation', 2); assert.deepEqual(l.slice(0, 2).map((m) => [m.addr - ADDR.live, m.data[0]]), [[0x38, 2], [0x46, 8]]); l = change(d, 'A0.variation', 1); assert.equal(d[0x46], 8); change(d, 'A0.variation', 5); assert.deepEqual([view(S.byKey.get('A0.size'), d).min, view(S.byKey.get('A0.size'), d).max], [4, 38]);
  l = change(d, 'typeA', 2); assert.equal(l[0].addr, ADDR.live + 0x22); assert.ok(l.length > 79 && l.every((m) => m.data.length === 1 && !P.RESERVED.has(m.addr - ADDR.live)));
  // Stereo: unit B follows
  change(d, 'structure', 3); assert.deepEqual([...d.slice(140, 224)], [...d.slice(56, 140)]); assert.equal(d[35], 2); l = change(d, 'A2.level', 33); assert.deepEqual(l.map((m) => m.addr - ADDR.live), [57, 141]); assert.equal(d[141], 33); assert.ok(view(S.byKey.get('B2.level'), d).hidden);
  assert.deepEqual(program.sendParam({ key: 'name' }, 'x', d, {}).length, 14); assert.equal(program.sendAll.build(d, {}).length, P.used(d).length); assert.ok(!program.sendAll.build(d, {}).some((m) => ez.params.some((p) => p.from.includes(P.parse(m).addr - ADDR.live))));
});

test('SRV-3030: a target opens the range of its setting', () => {
  const d = P.first(), p = (k) => view(S.byKey.get(k), d); change(d, 'ctl1Block', 2); assert.equal(p('ctl1Target').options.length, 43); assert.deepEqual([d[298], d[299]], [0, 127]); assert.equal(p('ctl1Min').format(0x1b), '1.00 s');
  change(d, 'ctl1Target', 9); assert.deepEqual([d[298], d[299]], P.SIZES[3]); change(d, 'A0.variation', 7); assert.ok(d[299] <= 10); change(d, 'typeA', 1); assert.equal(p('ctl1Target').options.length, 19); assert.ok(d[297] < 19);
  change(d, 'knob2BBlock', 4); assert.deepEqual(p('knob2BTarget').options.map(([, t]) => t).slice(0, 3), ['Separation', 'Manual', 'Manual dynamics']); assert.equal(p('knob2BTarget').options.length, 11); change(d, 'ctl2Block', 1); assert.equal(p('ctl2Target').options.length, 10); change(d, 'ctl2Target', 3); assert.ok(p('ctl2Min').options);
});

test('SRV-3030: demo mode opens, stores, and tells when the unit does not take a store', async () => {
  const sim = def.simulate(), { api, sent } = fakeApi(sim), d = await program.slots.fetch(api, 1, 4); assert.deepEqual(sent.slice(0, 2), [[0xb2, 0, 1], [0xc2, 4]]); assert.deepEqual(d, sim.users[4]); assert.equal(P.nameOf(await program.slots.fetch(api, 2, 6)), 'Demo preset 7');
  P.writeName(d, 'Mine'); d[P.AT.mix] = 77; const msgs = program.slots.store(1, 9, api.ctx, d); assert.deepEqual(P.parse(msgs.at(-1)).addr, ADDR.save); for (const m of msgs) sim.handle(m); assert.ok(await program.slots.stored(api, 1, 9, d)); assert.equal(await program.slots.fetchName(api, 1, 9), 'Mine');
  sim.bulk = false; d[P.AT.mix] = 5; for (const m of program.slots.store(1, 9, api.ctx, d)) sim.handle(m); assert.equal(await program.slots.stored(api, 1, 9, d), false); assert.match(api.toasts[0], /BULK LOAD RECEIVE/);
  // live messages work all the same
  for (const m of program.sendAll.build(d, api.ctx)) sim.handle(m); assert.equal(sim.now[P.AT.mix], 5); assert.equal(P.nameOf(await program.fetch(api)), 'Mine');
  const s = await system.fetch(api); s[20] = 16; for (const m of system.sendAll.build(s, api.ctx)) { assert.ok(!P.SYSTEM_RESERVED.has(P.parse(m).addr - ADDR.liveSystem)); sim.handle(m); } assert.equal(sim.system[20], 16); assert.ok(sim.saved);
  const e = await ez.fetch(api); assert.equal(e.length, 16); assert.deepEqual(ez.sendParam(ez.params[0], 0, e, api.ctx).map((m) => P.parse(m).addr - ADDR.live), [14, 15]);
});

test('SRV-3030: a complete dump comes back as programs and goes back whole', () => {
  const sim = def.simulate(), got = []; for (const s of def.fullDump) { const r = sim.handle(s.bytes({ deviceId: 0 })); assert.ok(r.every((m) => s.accept(m))); assert.ok(s.expect(r)); got.push(...r); }
  const items = def.libraryItems(got); assert.equal(items.length, 101); assert.deepEqual(items[3].data, sim.users[3]); assert.ok(items.every((i) => P.parse(i.msgs.at(-1)).addr === ADDR.save));
  const to = def.simulate(); to.users[7][37] = 1; const back = def.tidySend(got, { deviceId: 5 }); assert.ok(back.every((m) => m[2] === 5)); for (const m of back) to.handle(m); assert.deepEqual(to.users, sim.users); assert.ok(to.saved); assert.match(def.sendQuestion(got), /100 user programs and the system settings/);
  const now = sim.handle(P.ask(ADDR.temp, P.SIZE)); assert.equal(def.sendQuestion(now), null); assert.deepEqual(P.parse(def.tidySend(now, {}).at(-1)).addr, ADDR.load); assert.ok(def.recognise(now[0]) && def.isOwn(now[0])); assert.match(def.describe(now[0]), /program in use/);
  assert.deepEqual(program.fromSyx([program.toSyx(sim.users[2], {})].flatMap((b) => { const o = []; let s = 0; b.forEach((x, i) => { if (x === 0xf7) { o.push(b.slice(s, i + 1)); s = i + 1; } }); return o; })), sim.users[2]);
});

test('SRV-3030: programs translate', () => {
  for (const type of upTo(4)) { const d = P.first('Test', type), c = toCommon(d); assert.deepEqual(fromCommon(c).data, d); delete c.extra; const { data } = fromCommon(c); assert.equal(P.typeOf(data, 0), type); assert.equal(P.nameOf(data), 'Test'); }
  const { data, report } = fromCommon({ name: 'Big Plate', effects: { reverb: { type: 'Plate', seconds: 3.21, preDelayMs: 33, damping: 0.5, level: 0.4 }, chorus: { type: 'Phaser', rate: 0.3, depth: 0.6 }, eq: { bands: [{ name: 'LOW', hz: 100, gain: 3, kind: 'lowshelf' }, { name: 'HI', hz: 8000, gain: -6, kind: 'peak', q: 1 }] }, delay: { level: 1, ms: 300 } } });
  assert.deepEqual([...data.slice(56, 59)], [7, 3, 21]); assert.equal(T.damp[data[56 + 25]], '-18.0 dB'); assert.equal(data[37], 40); assert.deepEqual([data[38], data[242], data[253], data[256]], [3, 1, 30, 60]); assert.deepEqual([T.low[data[224]], T.gain[data[225]], data[226]], ['100 Hz', '+3.0 dB', 0]); assert.deepEqual([T.high[data[230]], T.gain[data[231]], T.shelfQ[data[232]]], ['8.0 kHz', '-6.0 dB', '1.0']); assert.match(report.dropped.join(), /delay/);
  assert.match(toCommon(data).effects.reverb.type, /Plate/);
});
