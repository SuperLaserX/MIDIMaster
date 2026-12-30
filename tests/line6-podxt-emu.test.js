// The POD xt editor against the unit's own user-interface program 3.01 in an emulator (tests/helpers/line6-podxt-unit.js): connection, every live setting, models,
// programs and setups, the memory, global settings. The sound processor is a stand-in: what it does with a setting is not part of this test.
import test from 'node:test';
import assert from 'node:assert/strict';
import { M } from '../js/devices/defs/line6-podxt.js';
import { S, SET, initProgram, clean, tweaks } from '../js/devices/defs/line6-podxt-params.js';
import { writeParam } from '../js/core/model/memmap.js';
import { available, openUnit } from './helpers/line6-podxt-unit.js';

const same = (a, b, t) => assert.deepEqual(Array.from(a), Array.from(b), t), skip = available ? false : 'the program of the unit is not on this computer';
async function connect(sys) {
  const u = await openUnit(sys), ctx = { channel: 3, names: {}, loaded: new Set() }, sent = [], cycles = (m) => (m[5] === 0x73 ? 700000 + 1200000 * Math.max(1, m[9] || 0) : m[0] >> 4 === 0xc || m[5] === 0x74 ? 2500000 : 700000);
  const client = { send: async (m) => { sent.push(Array.from(m)); u.send(m, cycles(m)); }, request: async (m, { match, collect }) => { sent.push(Array.from(m)); const got = []; for (const raw of u.send(m, cycles(m))) { if (collect?.(null, raw)) got.push({ raw }); else if (match(null, raw)) return collect ? { messages: got } : { raw }; } throw new Error('no answer'); } };
  const g = { ctx, client, connected: true, entry: { id: 'line6-podxt' }, host: {} }; M.unit.dumpAt = -1e9; return { u, ctx, sent, api: { g, ctx, toast() {}, confirm: async () => true } };
}

test('connection, the edit buffer, programs, global settings', { skip }, async () => {
  const { u, api, sent } = await connect({ 0x10: 4, 0x1f: 3 }); same(await M.programObject.fetch(api), clean(u.buf)); assert.equal(M.unit.channel, 4); assert.equal(M.unit.pc, 1);
  same(await M.programObject.slots.play(api, 0, 7), clean(u.bank.slice(7 * 160, 8 * 160))); assert.deepEqual(sent.at(-2), [0xc4, 7]); same(await M.programObject.slots.play(api, 0, 70), clean(u.bank.slice(198 * 160, 199 * 160)), 'program 18C');
  const g = await M.globalObject.fetch(api); assert.equal(g[0], 3); for (const [i, v] of [[0, 1], [1, 100], [2, 33], [3, 7], [4, 2], [5, 12]]) { g[i] = v; for (const m of M.globalObject.sendParam(M.globalObject.params.find((p) => p.offset === i), v, g)) await api.g.client.send(m); assert.equal(u.sys[M.SYSTEM[i]], v); } same(await M.globalObject.fetch(api), g);
});

test('every setting by its controller: the unit has the value of the editor', { skip }, async () => {
  const { u, api, ctx } = await connect({ 0x10: 2 }), d = initProgram('Live'); await M.ready(api); await api.g.client.send(M.editMessage(d)); same(u.buf, d);
  for (const q of M.PARAMS) {
    if (q.model) continue; const p = q.dynamic ? { ...q, ...q.dynamic(d) } : q;
    for (const v of p.options ? p.options.map((o) => o[0]) : [p.min, p.max, 1 + ((p.max + p.min) >> 1)]) { M.unit.dumpAt = -1e9; writeParam(d, p, v); if (p.key === 'ampOn' && v) { for (const m of M.live(p, d, ctx)) u.send(m, 520000); assert.ok(u.buf[SET + S.ampBypass] > 63); writeParam(d, p, 0); } for (const m of M.live(p, d, ctx)) u.send(m, 520000); assert.equal(p.get ? p.get(u.buf) : u.buf[p.offset], p.get ? p.get(d) : d[p.offset], `${p.key} ${v}`); }
  }
  assert.deepEqual(Array.from(d, (v, i) => (u.buf[i] === v ? -1 : i - SET)).filter((n) => n >= 0), [S.modSpeed, S.time, S.modSpeedL, S.timeL], 'and nothing else changed, but the speed and time of the tempo notes');
});

test('models: those of every unit are taken, those of a pack are not, and the rest of the program stays', { skip }, async () => {
  const { u, api, ctx } = await connect(), d = initProgram('Models'); await M.ready(api);
  for (const p of M.PARAMS.filter((x) => x.model)) {
    const pack = p.options.filter(([, t]) => /\(pack\)$/.test(t)).map(([v]) => v), free = p.options.map(([v]) => v).filter((v) => !pack.includes(v)), pick = free.length > 32 ? free.filter((_, i) => i % 4 === 0) : free;
    for (const v of pick) { await api.g.client.send(M.editMessage(d)); const e = d.slice(); writeParam(e, p, v); for (const m of M.live(p, e, ctx)) u.send(m, 900000); assert.equal(u.buf[p.offset], v, `${p.key} ${v}`); }
    for (const v of pack.filter((_, i) => i % 9 === 0)) { const was = u.buf[p.offset], e = d.slice(); writeParam(e, p, v); for (const m of M.live(p, e, ctx)) u.send(m, 900000); assert.equal(u.buf[p.offset], was, `${p.key} ${v} needs a pack`); }
  }
});

test('Effect tweak: the unit takes what the editor offers for a model, and no other', { skip }, async () => {
  const { u, api, ctx } = await connect(); await M.ready(api);
  for (const [stomp, mod, delay, reverb] of [[0, 0, 0, 0], [5, 2, 6, 3], [30, 8, 8, 14], [27, 3, 3, 1], [9, 10, 7, 12]]) {
    const d = initProgram('Tweak'); for (const [n, v] of [[S.stomp, stomp], [S.mod, mod], [S.delay, delay], [S.reverb, reverb]]) d[SET + n] = v; await api.g.client.send(M.editMessage(d)); const offered = new Set(tweaks(d).map(([n]) => n));
    for (let v = 18; v >= 0; v--) { const was = u.buf[SET + 108]; u.send([0xb0 | ctx.channel, 108, v], 500000); assert.equal(u.buf[SET + 108], offered.has(v) ? v : was, `${stomp} ${mod} ${delay} ${reverb}: ${v}`); }
  }
});

test('the memory: reading many, storing with a backup, setups', { skip }, async () => {
  const { u, api } = await connect(), booted = u.log.length; await M.ready(api); const some = await M.readPlaces(api, 126, 5); some.forEach((d, i) => same(d, clean(u.bank.slice((126 + i) * 160, (127 + i) * 160))));
  const SL = M.programObject.slots, d = initProgram('Stored'), was = u.bank.slice(200 * 160, 201 * 160), msgs = SL.store(0, 72, api.ctx, d); assert.equal(await M.def.beforeWrite(api, msgs), true); for (const m of msgs) await api.g.client.send(m); same(u.bank.slice(200 * 160, 201 * 160), d);
  assert.equal(await SL.stored(api, 0, 72, d), true); await M.putBack.run(api); same(u.bank.slice(200 * 160, 201 * 160), clean(was));
  for (const m of SL.store(2, 70, api.ctx, d)) await api.g.client.send(m); assert.equal(u.bank[262 * 160 + SET + S.amp], 70); assert.equal(u.log.slice(booted).some((c) => [0x6c, 0x6d, 0x63, 0x69].includes(c[0])), false, 'nothing of an update');
});

test('knobs and buttons of the unit give controllers', { skip }, async () => {
  const { u } = await connect(); const p = u.pod, c = p.cpu, keys = [0xff, 0xff, 0xff]; p.readC006 = () => { const x = c.sfr[0x10]; return !(x & 0x20) ? keys[2] : !(x & 8) ? keys[0] : !(x & 0x10) ? keys[1] : 0xff; };
  p.takeMidi(); keys[0] &= ~4; p.run(400000); keys[0] |= 4; p.run(1200000); assert.deepEqual(Array.from(p.takeMidi()), [0xb0, S.stompOn, u.buf[SET + S.stompOn]]);
});
