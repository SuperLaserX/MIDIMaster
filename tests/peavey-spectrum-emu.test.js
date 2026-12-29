// The Spectrum Synth editor against the unit's own program, OS 1.00, in an emulator (tools/peavey/spectrum/board.mjs). No port is opened.
// Skipped without the EPROM file or the processor core.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { installFakeDom } from './helpers/fakedom.js';
import def, { _test as T } from '../js/devices/defs/peavey-spectrumsynth.js';
import * as D from '../js/devices/defs/peavey-spectrum-data.js';
import { demoProgram } from '../js/devices/defs/peavey-spectrum-sim.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

installFakeDom();
const file = new URL('../tools/peavey/spectrum/board.mjs', import.meta.url), B = existsSync(file) ? await import(file.href) : null, opt = { skip: B?.present() ? false : 'needs the EPROM file', timeout: 110000 };
const [program] = def.objects, s = program.slots, same = (a, b, m) => assert.deepEqual([...a], [...b], m), list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
let factory = null;
/** The unit after its start, played by the editor's own client calls at the pace of the cable. */
function unit() {
  if (!factory) { const b0 = new B.Board(); b0.run(3000); factory = b0.keep(); }
  const b = new B.Board({ keep: factory }); b.run(1300); const split = (o) => { const out = []; for (let i = 0; i < o.length;) { const j = o.indexOf(0xf7, i); if (j < 0) break; out.push(Uint8Array.from(o.slice(i, j + 1))); i = j + 1; } return out; };
  const send = (m) => { assert.equal(def.skipOnSend(Uint8Array.from(m)), null); b.send([...m]); b.run(m.length * 0.32 + def.gapAfter(Uint8Array.from(m))); }, toasts = [], saved = [], ctx = { channel: 0, data: {}, loaded: new Set() };
  const client = { send: async (m) => send(m), request: async (m, o) => { const from = b.out.length; send(m); let r; for (let k = 0; k < 200 && !(r = split(b.out.slice(from)).find((x) => o.match(null, x))); k++) b.run(20); if (!r) throw new Error('no answer'); assert.ok(r.subarray(1, -1).every((x) => x < 128)); return { raw: r }; } };
  const g = { client, entry: { id: 'peavey-spectrumsynth' }, ctx, host: { library: { put: async (x) => saved.push(x) } } }, api = { g, ctx, data: null, setData: (d) => { api.data = d; }, toast: (t) => toasts.push(t), confirm: async () => true };
  return { b, g, ctx, api, toasts, saved, split, send: (o) => { for (const m of list(o)) send(m); } };
}
const kept = (a, b) => T.same(a, b), user = (b, n) => b.user(n);

test('every control lands in its own byte; the whole program; the new program is the unit\'s own', opt, () => {
  const { b, ctx, send } = unit(), x = demoProgram(9); send(s.recall(0, 9, ctx)); assert.equal(b.program, 9); send(program.sendAll.build(x, ctx)); b.run(50); assert.ok(kept(b.edit, x));
  for (const p of program.params) { const { min, max } = paramRange(p), top = p.options ? p.options.at(-1)[0] : max; writeParam(x, p, readParam(x, p) === top ? p.options?.[0][0] ?? min : top); send(program.sendParam(p, 0, x, ctx)); } b.run(50); assert.ok(kept(b.edit, x));
  send([Uint8Array.from([0xf0, 0, 0, 0x1b, 2, 9, 0, 9, 0xf7])]); b.run(60); same(b.edit, D.initProgram()); assert.equal(b.restarts, 0); assert.equal(b.lost, 0);
});
test('a store: a copy of all 64 first, read back, Put back; the copy fills another unit', opt, async () => {
  const { b, api, ctx, send, saved, split } = unit(), was = user(b, 40), x = demoProgram(63), out = s.store(0, 40, ctx, x); send(s.recall(2, 9, ctx)); assert.equal(b.program, 137);
  assert.equal(await def.beforeWrite(api, out), true); assert.equal(saved.length, 1); send(s.recall(2, 9, ctx)); send(out); assert.deepEqual(await def.afterSend(api, out), { lost: [], unread: [] }); assert.ok(kept(user(b, 40), x)); assert.equal(b.program, 40); assert.equal(await s.stored(api, 0, 40, x), true);
  await T.putBack.run(api); assert.ok(kept(user(b, 40), was)); const f = unit(); for (let n = 0; n < 64; n++) f.b[n < 49 ? 'low' : 'ram'].fill(0, (n % 49) * 330, (n % 49) * 330 + 329); const all = split([...saved[0].bytes]); assert.equal(all.length, 64); f.send(s.recall(0, 0, ctx)); for (const m of all) f.send([m]); f.b.run(50); for (let n = 0; n < 64; n++) assert.ok(kept(user(f.b, n), user(b, n)), `${n}`);
});
test('after a preset of bank 1 the unit loses a store that comes alone; the editor selects first', opt, async () => {
  const { b, api, ctx, send } = unit(), was = user(b, 5), x = demoProgram(5); send(s.recall(2, 0, ctx)); send([D.program(0, 5, x)]); b.run(50); same(user(b, 5), was); send(s.store(0, 5, ctx, x)); b.run(50); assert.ok(kept(user(b, 5), x)); assert.ok(kept(await s.fetch(api, 0, 5), x));
});
test('presets: 128 to 191 from the unit, all from the EPROM file, each with its name; the factory\'s user programs are known', opt, async () => {
  const { b, api, ctx, send } = unit(), at = (n) => b.rom.slice(0xeb4c + 330 * (n - 64), 0xeb4c + 330 * (n - 63)); for (const n of [128, 150, 191]) { same(await s.fetch(api, 2, n - 128), at(n)); assert.equal(b.program, n); }
  await assert.rejects(s.fetch(api, 2, 64), /does not send/); T.fw.use(await T.fw.read([{ name: 'ss.bin', bytes: Uint8Array.from(b.rom) }])); try { for (const n of [64, 127, 192, 255]) { const k = n < 128 ? 1 : 2; same(await s.fetch(api, k, n - 64 * k), at(n)); assert.equal(b.program, n); assert.equal(s.name(at(n)), D.PRESETS[n - 64]); } } finally { T.fw.clear(); }
  for (let n = 64; n < 256; n++) assert.ok(D.isSafe(at(n))); const names = []; await s.scanBank(api, 0, (i, n) => { names[i] = n; }); assert.deepEqual([names[0], names[1], names[2], names[63]], ['Low Oct Bass', 'Lucky Charm', 'Poly Rub', 'Perky Organ']); send(s.store(0, 1, ctx, demoProgram(1))); assert.equal(D.presetName(user(b, 1)), '');
});
test('the steps of the complete dump; another channel and other headers get no answer', opt, () => {
  const { b, ctx, split } = unit(), ask = (m, ms) => { const from = b.out.length; for (const x of list(m)) b.send([...x]); b.run(ms); return split(b.out.slice(from)); }; b.play([0xb0, 32, 1, 0xc0, 3]);
  for (const step of def.fullDump.filter((_, i) => i % 21 === 0)) { const r = ask(step.bytes(ctx), 400); assert.equal(r.length, 1, step.label); assert.ok(step.accept(r[0])); } assert.equal(ask(def.requests[0].bytes(ctx), 15500).length, 64);
  const good = [...D.askProgram(0, 4)]; for (const i of [3, 4, 5, 6]) { const m = good.slice(); m[i] ^= 1; assert.equal(ask([m], 400).length, 0, `byte ${i}`); } assert.equal(ask([good], 400).length, 1);
});
test('programs with any safe value play without a restart; Control Change 27 and unknown values are what the editor holds back', opt, () => {
  let seed = 5; const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >> 8) % n; }, { b, ctx, send } = unit();
  for (let k = 0; k < 30; k++) { const d = D.safe(Uint8Array.from({ length: 330 }, () => rnd(256))); if (k % 2) for (const [o, max] of D.LIMITS) d[o] = rnd(max + 1); send(s.store(0, 3, ctx, d)); for (let j = 0; j < 4; j++) b.play([0x90, rnd(128), 1 + rnd(127)], 20); b.play([0xe0, rnd(128), rnd(128), 0xb0, 1, rnd(128), 0xd0, rnd(128)], 20); b.play([0xb0, 123, 0], 20); assert.equal(b.restarts, 0, `${k}`); }
  const mine = demoProgram(20); send(s.store(0, 20, ctx, mine)); b.run(50); assert.ok(kept(user(b, 20), mine)); b.play([0xb0, 27, 64], 3000); assert.ok(b.restarts > 0); assert.ok(!kept(user(b, 20), mine)); assert.ok(def.skipOnSend(Uint8Array.from([0xb0, 27, 64])));
});
test('Semitone steps: a small bend and Fine do nothing, a large bend does', opt, () => {
  /** What goes to the sound processor for one note of the new program. */
  const play = (steps, fine, bend) => { const { b, ctx, send } = unit(), d = D.initProgram(), w = [], ow = b.ow.bind(b); D.OSC.forEach((o) => { d[o + 7] = steps; d[o + 2] = fine; }); send(s.recall(0, 3, ctx)); send(program.sendAll.build(d, ctx)); b.run(100); b.play([0xe0, 0, bend], 50); b.ow = (a, v) => { if (a >= 0xffc041 && a <= 0xffc04f) w.push(a & 15, v); ow(a, v); }; b.play([0x90, 60, 100], 200); return w.join(); };
  const [a, bent, tuned] = [play(0, 0, 64), play(0, 0, 70), play(0, 30, 64)]; assert.notEqual(a, bent); assert.notEqual(a, tuned); const x = play(1, 0, 64); assert.equal(play(1, 0, 70), x); assert.equal(play(1, 30, 64), x); assert.notEqual(play(1, 0, 127), x);
});
