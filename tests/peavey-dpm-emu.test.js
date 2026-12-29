// The DPM V3 and DPM 4 editor against the units' own programs, OS 1.40 and 1.02, in an emulator (tools/peavey/dpm/board.mjs). No port is
// opened. Skipped without the OS files or the processor core.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { installFakeDom } from './helpers/fakedom.js';
import v3, { _test as T3 } from '../js/devices/defs/peavey-dpm3.js';
import v4, { _test as T4 } from '../js/devices/defs/peavey-dpm4.js';
import * as D from '../js/devices/defs/peavey-dpm-data.js';
import * as S from '../js/devices/defs/peavey-dpm-samples.js';
import { demoProgram, demoKits, demoGlobal } from '../js/devices/defs/peavey-dpm-sim.js';
import { startTransfer } from '../js/devices/generic/dumpjob.js';
import { writeWav } from '../js/core/wav.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

installFakeDom();
const file = new URL('../tools/peavey/dpm/board.mjs', import.meta.url), B = existsSync(file) ? await import(file.href) : null;
const opt = (m) => ({ skip: B?.present(m) ? false : 'needs the OS files', timeout: 110000 }), list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const BOTH = [['v3', v3, T3], ['dpm4', v4, T4]], same = (a, b, m) => assert.deepEqual([...a], [...b], m), buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
/** The unit after its start, its filters open, played by the editor's own client calls at the pace of the cable. */
function unit(model) {
  const def = model === 'v3' ? v3 : v4, b = new B.Board(model); b.run(2600); if (model === 'v3') b.ram[0xf1] = b.ram[0xf2] = 0xff; else { b.ram[0xe8] = 1; b.ram[0xeb] = 1; b.ram[0xe4] = 1; }
  const split = (o) => { const out = []; for (let i = 0; i < o.length;) { const j = o.indexOf(0xf7, i); if (j < 0) break; out.push(Uint8Array.from(o.slice(i, j + 1))); i = j + 1; } return out; }, toasts = [], ctx = { channel: 0, data: {}, loaded: new Set() };
  const send = (m) => { assert.equal(def.skipOnSend(Uint8Array.from(m)), null); b.send([...m]); b.run(m.length * 0.32 + def.gapAfter(Uint8Array.from(m)) + 0.5); };
  const client = { send: async (m) => send(m), request: async (m, o) => { const from = b.out.length; send(m); let r; for (let k = 0; k < 2000 && !(r = split(b.out.slice(from)).find((x) => o.match(null, x))); k++) b.run(20); if (!r) throw new Error('no answer'); assert.ok(r.subarray(1, -1).every((x) => x < 128), 'a byte that MIDI does not allow'); return { raw: r }; } };
  const saved = [], g = { client, entry: { id: def.deviceIds[0] }, host: { library: { put: async (x) => saved.push(x) } } }; g.ctx = ctx; const api = { g, ctx, data: null, setData: (d) => { api.data = d; }, toast: (t) => toasts.push(t), confirm: async () => true };
  return { b, def, g, ctx, api, toasts, saved, split, send: (o) => { for (const m of list(o)) send(m); } };
}
const full = (o, d, skip = () => false) => { for (const p of o.params) if (!p.readOnly && !skip(p) && !p.dynamic?.(d).hidden) { const { min, max } = paramRange(p); writeParam(d, p, readParam(d, p) === max ? min : max); } return d; };

test('V3: every control lands in its own byte of the edit buffer; the name; an effect that is too heavy', opt('v3'), async () => {
  const { def, api, ctx, send } = unit('v3'), [o] = def.objects, { M } = T3; const x = demoProgram(M, 5); send(o.sendAll.build(x, ctx)); let d = await o.fetch(api); assert.ok(T3.same('program', d, x));
  for (const p of o.params.filter((q) => !/^fx[12]Type$/.test(q.key))) { const { min, max } = paramRange(p); writeParam(d, p, readParam(d, p) === max ? min : max); send(o.sendParam(p, 0, d, ctx)); } let back = await o.fetch(api); assert.ok(T3.same('program', back, d));
  D.setName(M, d, 'New name 12~'); send(o.nameField.send(d, ctx)); back = await o.fetch(api); assert.equal(D.nameOf(M, back), 'New name 12~');
  const type = o.params.find((p) => p.key === 'fx1Type'), other = o.params.find((p) => p.key === 'fx2Type'); writeParam(d, type, 8); writeParam(d, other, 3); for (const p of [type, other]) send(o.sendParam(p, 0, d, ctx)); d = await o.fetch(api); assert.deepEqual([d[182], d[183]], [8, 3]);
  writeParam(d, other, 8); send(o.sendParam(other, 0, d, ctx)); assert.equal((await o.fetch(api))[183], 0); assert.match(other.after(d), /bypasses|too heavy|Too much/);
});
test('V3: the programs of all banks in one message, back again; no bank while the unit selects none', opt('v3'), async () => {
  const { b, def, api, ctx, send } = unit('v3'), { M, P } = T3, d = D.joined(Array.from({ length: 200 }, (_, n) => demoProgram(M, n))); send([P.programs(0, d)]); const [s] = def.fullDump, from = b.out.length; b.send([...s.bytes(ctx)]); b.run(32000);
  const raw = Uint8Array.from(b.out.slice(from)); assert.ok(s.accept(raw)); for (let n = 0; n < 200; n++) assert.ok(T3.same('program', P.parse(raw).data.slice(n * 238, n * 238 + 238), demoProgram(M, n)), `${n}`);
  for (const [at, v, text] of [[0xf1, 0xf7, /PROGRAMS/], [0x217, 1, /map/], [0xee, 2, /MULTI1/]]) { const was = b.ram[at]; b.ram[at] = v; const bank = b.r16(0xff82a2); send([[0xb0, 32, 1 - bank]]); assert.equal(b.r16(0xff82a2), bank); await assert.rejects(def.objects[0].slots.fetch(api, 1, 9), text); b.ram[at] = was; }
});
test('V3: names of both banks, programs selected, stored in both banks, and the edit buffer', opt('v3'), async () => {
  const { def, api, ctx, send } = unit('v3'), s = def.objects[0].slots, { M } = T3;
  for (const [bank, i] of [[0, 0], [0, 7], [1, 99], [1, 50]]) { const x = demoProgram(M, bank * 100 + i); send(s.store(bank, i, ctx, x)); assert.equal(await s.stored(api, bank, i, x), true); } assert.equal(await s.stored(api, 0, 8, demoProgram(M, 7)), false);
  const names = []; await s.scanBank(api, 1, (i, n) => { names[i] = n; }); assert.equal(names[50], D.nameOf(M, demoProgram(M, 150))); assert.equal(await s.fetchName(api, 0, 7), D.nameOf(M, demoProgram(M, 7)));
  send(s.recall(0, 7, ctx)); assert.equal(D.nameOf(M, await def.objects[0].fetch(api)), D.nameOf(M, demoProgram(M, 7))); send(s.recall(1, 99, ctx)); assert.equal(D.nameOf(M, await def.objects[0].fetch(api)), D.nameOf(M, demoProgram(M, 199)));
});
for (const [model, def0, T] of BOTH) test(`${T.M.name}: a store saves everything first, Put back, and the backup fills an empty unit`, opt(model), async () => {
  const { def, api, ctx, send, saved, toasts } = unit(model), { M } = T, s = def.objects[0].slots, bank = M.banks - 1, was = demoProgram(M, 40); void def0; send(s.store(bank, 40, ctx, was)); send([T.P.kits(0, demoKits(M))]);
  const x = demoProgram(M, 63); if (!M.v3) { x[0xcb] = 28; x[0xe3] = 77; } const out = s.store(bank, 40, ctx, x); assert.equal(await def.beforeWrite(api, out), true); assert.equal(saved.length, 1); send(out); assert.deepEqual(await def.afterSend(api, out), { lost: [], unread: [] }); if (!M.v3) assert.match(toasts.at(-1), /FX2 B: Reverb, Time/);
  await T.putBack.run(api); assert.equal(await s.stored(api, bank, 40, was), true); assert.match(toasts.at(-1), /undone/);
  const other = unit(model); for (const m of other.split([...saved[0].bytes])) if (T.P.parse(m)) other.send([m]); assert.equal(await s.stored(other.api, bank, 40, was), true); assert.ok(T.same('kits', await def.objects[1].fetch(other.api), demoKits(M)));
});
for (const [model, , T] of BOTH) test(`${T.M.name}: every value of the kits and the settings, written and read back; another channel`, opt(model), async () => {
  const { def, api, ctx, toasts, send } = unit(model), { M } = T, [, kits, settings] = def.objects; send([T.P.global(0, demoGlobal(M))]); // (backups are checked above)
  const k = full(kits, demoKits(M)); const out = [T.P.kits(0, k)]; send(out); assert.deepEqual(await def.afterSend(api, out), { lost: [], unread: [] });
  api.data = full(settings, demoGlobal(M), (p) => p.key === 'channel'); def.objects[0].slots; const key = T.storesOf([T.P.global(0, api.data)]); assert.ok(key.has('global')); send([T.P.global(0, api.data)]); assert.ok(T.same('global', await settings.fetch(api), api.data));
  const d = api.data.slice(); d[1] = 9; const now = [T.P.global(0, d)]; send(now); assert.deepEqual(await def.afterSend(api, now), { lost: [], unread: [] }); ctx.channel = 9; assert.equal((await settings.fetch(api))[1], 9); void toasts;
});
test('DPM 4: every control of a program is kept by a store, and a program is selected', opt('dpm4'), async () => {
  const { b, def, api, ctx, send } = unit('dpm4'), [o] = def.objects, { M } = T4; for (const [n, types] of [[3, [0, 0]], [51, [11, 0]], [52, [24, 6]], [99, [39, 2]]]) { const d = demoProgram(M, n); types.forEach((t, i) => writeParam(d, o.params.find((p) => p.key === `fx${i + 1}Type`), t)); full(o, d, (p) => /^fx[12]Type$/.test(p.key)); send(o.slots.store(0, n, ctx, d)); assert.equal(await o.slots.stored(api, 0, n, d), true); }
  for (const n of [5, 99, 0]) { send(o.slots.recall(0, n, ctx)); assert.equal(b.r16(0xff83b2), n); }
});
for (const [model, , T] of BOTH) test(`${T.M.name}: the steps of the complete dump, wrong headers, other messages`, opt(model), async () => {
  const { b, def, ctx, split } = unit(model), { P } = T, ask = (m, ms) => { const from = b.out.length; for (const x of list(m)) b.send([...x]); b.run(ms); return split(b.out.slice(from)); };
  for (const s of def.fullDump.filter((s, i, all) => (i % 37 === 3 || i > all.length - 3) && s.timeout < 9999)) { const r = ask(s.bytes(ctx), 3500); assert.equal(r.length, 1, s.label); assert.ok(s.accept(r[0]), s.label); }
  const good = [...P.askProgram(0, 4)]; for (const at of [3, 4, 5, 6]) { const m = good.slice(); m[at] ^= 1; assert.equal(ask([m], 600).length, 0, `byte ${at}`); } assert.equal(ask([good], 600).length, 1);
  const ram = b.ram.slice(0, 0x100); ask([P.program(3, 5, demoProgram(T.M, 5))], 600); assert.deepEqual([...b.ram.slice(0, 0x80)], [...ram.slice(0, 0x80)]); // (another channel)
});
/** A page's context on the emulated unit: its time runs on until it has answered. */
function desk(model) {
  const { b, def } = unit(model), subs = new Set(), x = { b, def, errors: [], notes: [], answer: {} }, tools = S.sampleTools(def === v3 ? T3.M : T4.M); let at = b.out.length;
  const go = (m) => { b.send([...m]); b.run(m.length * 0.32); const done = (l) => l.some((r) => r[3] !== 0x7c); for (let ms = 0; ms < (m[3] === 0x7d ? 40 : 1500); ms += 5) { const l = parts(b.out.slice(at)); if (done(l)) break; b.run(5); } for (const r of parts(b.out.slice(at))) { at += r.length; setImmediate(() => { for (const f of [...subs]) f(Uint8Array.from(r)); }); } };
  const parts = (o) => { const out = []; for (let i = 0; i < o.length;) { const j = o.indexOf(0xf7, i); if (j < 0) break; out.push(o.slice(i, j + 1)); i = j + 1; } return out; };
  const g = { entry: { model: 'DPM' }, ctx: { channel: 0 }, job: null, client: { hold: null, drain: async () => {} }, emit() {}, on: () => () => {}, setBusy() {}, error: (e) => x.errors.push(e.message), transport: { send: go, on: (_e, f) => { subs.add(f); return () => subs.delete(f); } } };
  const form = async (_t, fields, _ok, note) => { x.notes.push(note); return { ...Object.fromEntries(fields.map((f) => [f.key, f.value])), ...x.answer }; };
  return Object.assign(x, { g, tools, read: () => startTransfer(g, { title: 'list', done: () => null, run: (io) => tools.readList(g, io) }), add: (name, bytes, have = null) => tools.add(g, { list: have, form, pick: async () => [{ name, arrayBuffer: async () => buf(bytes) }] }) });
}
for (const [model, , T] of BOTH) test(`${T.M.name}: WAV files into the sample RAM and back, the same words`, opt(model), async () => {
  const x = desk(model), wav = (n, rate, loop) => new Uint8Array(writeWav([Int16Array.from({ length: n }, (_, i) => Math.round(20000 * Math.sin(i / 7)) + (i % 5))], rate, loop)); assert.deepEqual(await x.read(), []); assert.deepEqual(x.errors, []);
  x.answer = { check: 'yes' }; const a = wav(700, 44100), l = wav(500, 32000, { start: 120, end: 499 }); let list_ = await x.add('a.wav', a); assert.deepEqual(x.errors, []); assert.equal(list_.length, 1); list_ = await x.add('l.wav', l, list_); assert.deepEqual(x.errors, []); list_ = await x.add('m.wav', wav(300, 22050, { start: 10, end: 99, alternate: true }), list_); assert.deepEqual(x.errors, []);
  const now = await x.read(); assert.deepEqual(now, list_); assert.deepEqual(now.map((s) => [s.words, s.loop]), [[700, null], [500, { start: 120, end: 499 }], [188, { start: 10, end: 187 }]]);
  const files = await x.tools.save(x.g, now.slice(0, 2), { save: () => {} }); same(files[1].bytes, l); assert.equal(files[0].bytes.length, a.length); same(files[0].bytes.slice(44), a.slice(44));
});
