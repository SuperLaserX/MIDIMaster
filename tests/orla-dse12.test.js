// Orla DSE12 (js/devices/defs/orla-dse12*.js): messages, parameters, slots, dump, demo unit, translator. What its own program does with
// them: tests/orla-dse12-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { parse, programMsg, requestMsg, restoreMsg, PARAMS, _test } from '../js/devices/defs/orla-dse12.js';
import * as D from '../js/devices/defs/orla-dse12-voice.js';
import dx100 from '../js/devices/defs/yamaha-dx100.js';
import { DEF_IDS } from '../js/devices/registry.js';
import { deviceFamily } from '../js/devices/families.js';
import { CATALOG } from '../js/devices/catalog-data.js';
import '../js/devices/catalog-extra.js';

const [program, channels] = def.objects, ctx = { channel: 2, names: {}, loaded: new Set() };
const msgs = (m) => (Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]).map((x) => Uint8Array.from(x));
const some = (n) => { let x = 7; return Array.from({ length: n }, () => Uint8Array.from(D.MAX, (m) => { x = (x * 1103515245 + 12345) & 0x7fffffff; return (x >> 8) % (m + 1); })); };

test('DSE12: registered; every value of a program is one parameter', () => {
  assert.ok(DEF_IDS.includes('orla-dse12'));
  const seen = new Map(); for (const p of PARAMS) seen.set(p.offset, (seen.get(p.offset) ?? 0) + 1);
  D.MAX.forEach((m, i) => assert.equal(seen.get(i) ?? 0, m ? (i === D.AT.flags ? 3 : 1) : 0, `number ${i}`));
  assert.equal(new Set(PARAMS.map((p) => p.key)).size, PARAMS.length); assert.ok(D.fits(D.initVoice()));
  const d = D.initVoice(); for (const p of PARAMS.filter((x) => x.set)) { p.set(d, 1); assert.equal(p.get(d), 1); } assert.equal(d[D.AT.flags], 7);
  for (let k = 0; k < 5; k++) assert.ok(D.fits(_test.demoVoice(k, 39)));
});
test('DSE12: messages; a program number out of range is never sent', () => {
  for (const d of some(20)) { const m = programMsg(40, d); assert.equal(m.length, 73); assert.deepEqual(parse(m), { kind: 'program', n: 40, data: d }); assert.ok(m.slice(1, -1).every((b) => b < 128)); assert.ok(def.recognise(m) && def.isOwn(m)); }
  for (const f of [(n) => programMsg(n, D.initVoice()), requestMsg, restoreMsg]) for (const n of [-1, 0, 100, 127, 1.5]) assert.throws(() => f(n));
  assert.ok(!def.recognise(requestMsg(3))); assert.ok(def.isRequest(requestMsg(3))); assert.equal(parse([0xf0, 0x43, 0, 9, 0xf7]), null); assert.equal(def.describe(requestMsg(7)), 'DSE12 request: program 07');
});
test('DSE12: the page against the demo unit: edit, read, store, factory banks, dump', async () => {
  const sim = def.simulate(), send = (m) => msgs(m).flatMap((x) => sim.handle(x)), st = sim.state, said = [];
  const api = { ctx, data: null, setData(d) { api.data = d; }, send, needsConnection: () => true, toast: (t) => said.push(t), form: async () => ({ n: '7' }), request: async (b, match, decode) => { const r = send(b).find(match); assert.ok(r); return decode(r); } };
  assert.ok(program.warning(ctx)); const d = some(1)[0]; send(program.sendAll.build(d, ctx)); assert.equal(program.warning(ctx), null);
  assert.deepEqual([st.memory[99], st.program[2], st.mode[2]], [d, 99, 0]); const own = Uint8Array.from(st.memory[5]);
  d[D.AT.feedback] = 5; send(program.sendParam(PARAMS[1], 5, d, ctx)); assert.deepEqual(st.memory[99], d); assert.deepEqual(st.memory[5], own);
  send(program.slots.store(0, 6, ctx, d)); assert.deepEqual(st.memory[7], d); assert.equal(await program.slots.stored(api, 0, 6, d), true); assert.equal(await program.slots.stored(api, 0, 7, d), false);
  await program.actions[1].run(api); assert.deepEqual(st.memory[7], st.rom[1][7]); assert.equal(said.length, 1);
  const f = await program.slots.fetch(api, 3, 11); assert.deepEqual(f, st.rom[3][12]); assert.deepEqual(st.memory[99], f); assert.equal(st.mode[2], 0);
  send(program.slots.recall(2, 4, ctx)); assert.deepEqual([st.mode[2], st.program[2]], [2, 5]); assert.ok(program.warning(ctx)); assert.ok(!program.slots.writable(1));
  const all = def.fullDump.map((s) => { const r = send(s.bytes(ctx)); assert.equal(r.length, 1); assert.ok(s.accept(r[0])); return r[0]; }); assert.equal(all.length, 99);
  const other = def.simulate(); for (const m of all) other.handle(m); assert.deepEqual(other.state.memory.slice(1), st.memory.slice(1)); assert.equal(def.libraryItems(all).length, 99);
});
test('DSE12: channels: a lock keeps keyboards out, not the page', () => {
  const sim = def.simulate(), send = (m) => msgs(m).forEach((x) => sim.handle(x)), st = sim.state, d = channels.init(), P = (k) => channels.params.find((p) => p.key === k), set = (k, v) => { d[P(k).offset] = v; send(channels.sendParam(P(k), v, d, ctx)); };
  send(channels.sendAll.build(d, ctx)); assert.deepEqual([...st.program], Array(16).fill(1));
  set('c4_lock', 1); set('c4_program', 33); set('c4_bank', 2); assert.deepEqual([st.mode[4], st.program[4]], [7, 33]); sim.handle([0xc4, 9]); assert.equal(st.program[4], 33);
  set('c4_volume', 50); set('glideTime', 90); set('glidePedal', 127); assert.deepEqual([st.volume[4], st.glide, st.pedal], [50, 90, 127]);
  assert.equal(P('glideTime').format(6), '0.48 s'); assert.equal(P('glideTime').format(1), P('glideTime').format(0));
});
test('DSE12: a level that runs over is told', () => {
  const d = D.initVoice(); assert.ok(!D.overruns(d, 4)); d[D.at(4, 'level')] = 99; d[D.at(4, 'velocity')] = 50; assert.ok(D.overruns(d, 4)); d[D.at(4, 'velocity')] = 0; assert.ok(!D.overruns(d, 4));
});
test('DSE12: translator: its own programs come back whole, other FM voices keep their shape', () => {
  for (const d of some(30)) assert.deepEqual(D.fromCommon(D.toCommon(d)).data, d);
  for (const k of [0, 1, 2, 3, 4]) {
    const d = _test.demoVoice(k), v = D.toVced(d), back = D.fromVced(v); assert.ok(D.fits(back));
    for (const op of [1, 2, 3, 4]) { for (const x of ['multiple', 'detune', 'attack', 'decay', 'decay2', 'sustain']) assert.equal(back[D.at(op, x)], d[D.at(op, x)], `${k} OP${op} ${x}`); assert.ok(Math.abs(D.attenuation(back, op, 127, 60) - D.attenuation(d, op, 127, 60)) <= 2, `${k} OP${op} level`); }
    for (const x of ['algorithm', 'feedback', 'octave', 'lfoDepth', 'touch']) assert.ok(Math.abs(back[D.AT[x]] - d[D.AT[x]]) <= 1, `${k} ${x}`);
  }
  const vo = dx100.objects[0], r = D.fromCommon(vo.toCommon(vo.init())); assert.ok(D.fits(r.data)); for (const op of [1, 2, 3, 4]) assert.ok(!D.overruns(r.data, op));
  const blank = D.fromCommon({ kind: 'patch', osc: [{ wave: 'saw' }] }); assert.ok(D.fits(blank.data));
  assert.equal(deviceFamily(CATALOG.find((c) => c.id === 'orla-dse12')), 'fm');
});
