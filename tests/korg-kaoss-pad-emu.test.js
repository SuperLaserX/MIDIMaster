// The Kaoss Pad KP3+ editor against the unit's own program in our emulator (tools/korg/kopro/machine.mjs); skipped without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/korg-kaoss-pad-kp3-plus.js';
import * as D from '../js/devices/defs/korg-kaosspad-data.js';
import * as S from '../js/devices/defs/korg-kaosspad-sample.js';
import { asKept } from '../js/devices/defs/korg-kaosspad-sim.js';
import { TURN } from '../js/devices/defs/korg-kaoss-banks.js';
import { readParam, writeShown } from '../js/core/model/memmap.js';
import { change } from './helpers/app-order.js';

let E = null; try { E = await import('../tools/korg/kopro/machine.mjs'); if (!E.have('kp3')) E = null; } catch { /* not here */ }
const skip = !E && 'needs the unit\'s program', T = def._test, RAM = 0xffc088, PROGRAM = 0xffe096, u8 = (x) => Uint8Array.from(x), one = (o, key) => o.params.find((p) => p.key === key);
function boot() { const m = new E.KoproMachine('kp3').factoryKp3(); m.boot(); m.run(1e6); m.takeOut(); return m; }
function connect(m, channel = 0) {
  const g = { channel, client: { request: async (q, o) => { const r = u8(m.ask([...q], 2e8)); if (r.length && o.match(null, r)) return { raw: r }; throw new Error('no answer'); } } };
  return { g, ctx: { channel, data: {} }, send: (l) => { for (const b of l) m.send([...b], 3e6); }, toast() {} };
}
function ioOf(m) { let want = null; return { waitFor: (match) => new Promise((ok) => { want = { match, ok }; }), send: (b) => { const w = want, r = u8(m.ask([...b], 4e8)); w.ok(r.length && w.match(r) ? r : null); } }; }
const button = (m, n) => { m.takeOut(); m.keys[0] &= ~(1 << n); m.run(1e7); m.keys[0] |= 1 << n; m.run(1e7); return m.takeOut().filter((b) => b < 0xf8); };

test('KP3+: who it is, its global settings', { skip }, async () => {
  const m = boot(), api = connect(m), who = [0xf0, 0x7e, 0x7f, 6, 1, 0xf7], id = u8(m.ask(who, 2e7)); assert.ok(def.identity(id)); assert.deepEqual([...id], [...def.simulate().handle(u8(who))[0]]);
  const g = await T.globalObj.fetch(api); assert.deepEqual([...g], [...m.rom.subarray(0x2d05e, 0x2d15e)]);
  for (const p of D.GLOBAL) { const v = { ...p, ...p.dynamic?.(g) }; if (v.options && !v.hidden) assert.ok(v.options.some(([x]) => x === readParam(g, p)), p.key); }
  const d = u8(g); let k = 0; for (const p of D.GLOBAL) { const v = { ...p, ...p.dynamic?.(d) }; if (v.hidden || ['channel', 'inSys', 'pad'].includes(p.key)) continue; writeShown(d, p, v.options ? v.options.at(-1 - (k++ % 2))[0] : 100 - (k++ % 50) + (v.min ?? 0), api.ctx); }
  T.globalObj.nameField.set(d, 'AZ az 09!~'); m.eeWrites.length = 0; const [out] = T.globalObj.sendAll.build(d, api.ctx); assert.equal(def.awaitOnSend(out).ok(u8(m.ask([...out], 4e7))), true);
  assert.deepEqual([...m.mem.subarray(RAM, RAM + 256)], [...d]); assert.deepEqual([...await T.globalObj.fetch(api)], [...d]); m.run(3e7); assert.ok(m.eeWrites.length, 'kept in the settings chip');
});

test('KP3+: memories are written, read back and called by the unit\'s own button', { skip }, async () => {
  const m = boot(), api = connect(m);
  for (const n of [0, 3, 7]) {
    const x = D.initMemory(); x[0] = 149 - 9 * n; x[6] = 20 + n; D.setMotion(x, Array.from({ length: 60 }, (_, i) => ({ x: 2 * i, y: 127 - i, touch: true })));
    const [w] = T.program.slots.store(0, n, api.ctx, x); assert.equal(def.awaitOnSend(w).ok(u8(m.ask([...w], 4e7))), true); assert.equal(await T.program.slots.stored(api, 0, n, x), true);
    m.run(3e7); const said = button(m, n); assert.equal(m.mem[PROGRAM], x[0]); assert.ok(Buffer.from(said).includes(Buffer.from([...T.select(x[0], 0)[1], ...T.select(x[0], 0)[2]])) || Buffer.from(said).includes(Buffer.from([...T.select(x[0], 0)[2]])), `button ${n + 1}: ${said}`);
  }
});

test('KP3+: messages that are not for it are ignored, damaged ones refused', { skip }, () => {
  const m = boot(), good = [...T.M.globalReq(0)]; assert.ok(m.ask(good, 3e7).length > 200);
  for (const [i, v] of [[1, 0x41], [2, 0x31], [3, 1], [4, 0], [5, 0x72]]) { const b = [...good]; b[i] = v; assert.equal(m.ask(b, 1e7).length, 0, `byte ${i}`); }
  m.eeWrites.length = 0; const short = [...T.M.global(0, D.initGlobal())]; short.splice(100, 8); assert.match(def.refusal(u8(m.ask(short, 3e7))), /refused/); assert.equal(m.eeWrites.length, 0);
});

test('KP3+: the page Play: programs and controllers', { skip }, () => {
  const m = boot(), api = connect(m), d = D.initMemory(); for (const v of [40, 127, 128, 149]) { change(T.program, one(T.program, 'program'), v, d, api.ctx, (b) => api.send([b])); assert.equal(m.mem[PROGRAM], v); }
  // each controller changes something that a controller without a function leaves alone, and changes it back
  const cc = (n, v) => { api.send([[0xb0, n, v]]); return m.mem.slice(0xffb000, 0xffefc0); }, moved = (n) => { const a = cc(n, 1), b = cc(n, 126), c = cc(n, 1); cc(n, 0); return a.reduce((l, x, i) => (x !== b[i] && x === c[i] ? [...l, i] : l), []); }, other = new Set([3, 70].flatMap(moved));
  for (const what of Object.keys(D.LIVE)) assert.ok(moved(D.liveCC(null, what)).some((i) => !other.has(i)), what);
});

test('KP3+: a drawn pad motion plays with the unit\'s own button', { skip }, () => {
  const m = boot(), x = D.setMotion(D.initMemory(), Array.from({ length: 60 }, (_, i) => ({ x: 2 * i, y: 127 - 2 * i, touch: i < 50 }))); m.ask([...T.M.memory(0, 2, x)], 4e7); m.run(3e7); button(m, 2);
  m.keys[1] &= ~2; m.run(6e6); m.keys[1] |= 2; m.run(4e7); const said = m.takeOut().filter((b) => b < 0xf8), of = (n) => said.flatMap((b, i) => (b === 0xb0 && said[i + 1] === n ? [said[i + 2]] : []));
  assert.deepEqual(of(92).slice(0, 3), [127, 0, 127], 'touched, let go, touched again'); const once = of(12).slice(0, of(12).indexOf(0, 1)); assert.ok(Math.abs(once.at(-1) - 98) <= 1 && once.every((v, i) => !i || v > once[i - 1]), `X: ${once}`); assert.ok(of(13).slice(0, 90).every((v, i, l) => !i || v < l[i - 1]), 'Y falls');
});

test('KP3+: a controller that is Off sends nothing; the ends of FX DEPTH: byte 2 the low one', { skip }, () => {
  const x = D.setMotion(D.initMemory(), Array.from({ length: 60 }, (_, i) => ({ x: 2 * i, y: 127 - 2 * i, touch: true }))), motion = (off) => {
    const m = boot(), g = m.rom.slice(0x2d05e, 0x2d15e); for (const key of off) one(T.globalObj, key).set(g, 128); m.ask([...T.M.global(0, g)], 4e7); m.run(3e7); m.ask([...T.M.memory(0, 2, x)], 4e7); m.run(3e7); button(m, 2);
    m.keys[1] &= ~2; m.run(6e6); m.keys[1] |= 2; m.run(3e7); const said = m.takeOut().filter((b) => b < 0xf8); return [12, 13, 92].map((n) => said.some((b, i) => b === 0xb0 && said[i + 1] === n));
  };
  assert.deepEqual(motion([]), [true, true, true]); assert.deepEqual(motion(['x']), [false, true, true]); assert.deepEqual(motion(['x', 'y', 'touch']), [false, false, false]);
  const m = boot(), g = m.rom.slice(0x2d05e, 0x2d15e); for (const [key, v] of [['vlo', 10], ['vhi', 100]]) one(T.globalObj, key).set(g, v); m.ask([...T.M.global(0, g)], 4e7); m.run(3e7); m.mem[0xffffcf] |= 0x80; // External Control
  const end = (v) => { m.adc[2] = v; m.run(6e6); return m.takeOut().filter((b) => b < 0xf8).at(-1); }; assert.equal(end(30), 10); assert.ok(end(990) > 90);
});

test('KP3+: samples go in and come back', { skip }, async () => {
  const m = boot(), io = ioOf(m), t = T.talk(0); m.midiOutTime = 1000; // a faster cable for the answers
  const wave = Float32Array.from({ length: 900 }, (_, i) => Math.sin(i / 7) * 0.7), sound = { channels: [wave, wave.map((x) => -x)], rate: 48000 }; assert.equal((await S.readBankHead(io, t, 2)).head, null);
  const s = await S.soundSample(sound, { mode: 3 }); await S.writeBank(io, t, 2, s); const back = await S.readBank(io, t, 2); assert.equal(Buffer.compare(back.data, s.data), 0); assert.deepEqual([...back.head], [...asKept(s.head)]);
  const again = S.fromWav(S.toWav(back)); assert.equal(Buffer.compare(again.data, back.data), 0); for (const [i, b] of back.msgs.entries()) assert.equal(def.awaitOnSend(b).ok(u8(m.ask([...b], 4e8))), true, `message ${i}`);
  // a loop of one beat at 300 BPM: the unit keeps exactly what the editor made
  const l = { channels: [Float32Array.from({ length: 9600 }, (_, i) => Math.sin(i / 11) * 0.5)], rate: 48000 }, loop = await S.soundSample(l, { beats: 1, mode: 1 }); await S.writeBank(io, t, 0, loop); const kept = await S.readBank(io, t, 0);
  assert.deepEqual([...kept.head], [...asKept(loop.head)]); assert.equal(Buffer.compare(kept.data, loop.data), 0); assert.equal(m.ask([...S.bankMessages(t, 1, { head: S.shotHead(S.MAX_FRAMES), data: new Uint8Array(4) })[0]], 1e8)[6], TURN, 'the longest sample');
});
