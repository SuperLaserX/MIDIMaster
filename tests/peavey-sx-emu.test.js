// The DPM SX editor against the unit's own program 2.02 in an emulator (tools/peavey/sx/board.mjs). No port is opened. Skipped without
// the program file or the processor core.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asContext } from './helpers/context.js';
import { existsSync } from 'node:fs';
import { installFakeDom } from './helpers/fakedom.js';
import def, { _test as T } from '../js/devices/defs/peavey-sx.js';
import * as D from '../js/devices/defs/peavey-sx-data.js';
import * as P from '../js/devices/defs/peavey-sx-page.js';
import { startTransfer } from '../js/devices/generic/dumpjob.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

installFakeDom();
const file = new URL('../tools/peavey/sx/board.mjs', import.meta.url), B = existsSync(file) ? await import(file.href) : null, opt = { skip: B?.present() ? false : 'needs the program file', timeout: 170000 };
const { M } = D, o = def.objects[0], par = (k) => o.params.find((p) => p.key === k), same = (a, b, m) => assert.deepEqual([...a], [...b], m);
function unit(options) {
  const b = new B.Board(options); b.boot(); const subs = [], toasts = [], errors = [];
  const split = (l) => { const out = []; for (let i = 0; i < l.length;) { const j = l.indexOf(0xf7, i); if (j < 0) break; out.push(Uint8Array.from(l.slice(i, j + 1))); i = j + 1; } return out; };
  const go = (m) => { b.take(); b.send([...m]); b.run(m.length * 0.32 + 5); let r = b.take(); for (let i = 0; i < 60 && (r.length ? r.at(-1) !== 0xf7 : i < 12); i++) { b.run(5); r = r.concat(b.take()); } b.run(def.gapAfter(Uint8Array.from(m))); return split(r.concat(b.take())); };
  const transport = { output: { name: 'MIDI' }, input: { name: 'MIDI' }, connected: true, on: (_e, f) => { subs.push(f); return () => subs.splice(subs.indexOf(f), 1); }, send: (m) => { for (const r of go(m)) setTimeout(() => { for (const f of subs.slice()) f(r); }, 0); } };
  const client = { hold: null, drain: async () => {}, send: async (m) => { go(m); }, request: async (m, q) => { const r = go(m).find((x) => q.match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } };
  const g = asContext({ client, transport, objectData: {}, entry: { id: 'peavey-sx', model: 'DPM SX' }, job: null, emit() {}, on: () => () => {}, setBusy() {}, error: (e) => errors.push(e.message), toast: (t) => toasts.push(t), ctx: {}, def });
  return { b, g, go, toasts, errors };
}
const record = (x, ms) => { x.go(M.arm()); assert.equal(x.b.state, 1); x.go(M.start()); assert.equal(x.b.state, 2); x.b.run(ms); const r = x.go(M.stop()); x.b.run(1500); assert.equal(x.b.state, 0); return r; };

test('every setting is taken and read back, at both ends, alone and all together', opt, async () => {
  const x = unit(), first = await T.readSettings(x.g); same(first, D.init(), 'the state after power on');
  for (const p of o.params.filter((q) => !q.readOnly && q.key !== 'length')) for (const v of [paramRange(p).min, paramRange(p).max, readParam(first, p)]) { const d = (await T.readSettings(x.g)).slice(); writeParam(d, p, v); await x.g.client.send(o.sendParam(p, v, d, x.g.ctx)); same(await T.readSettings(x.g), d, `${p.key} ${v}`); }
  for (const v of [1, 1000, 524288]) { const d = first.slice(); writeParam(d, par('length'), v); await x.g.client.send(o.sendParam(par('length'), v, d, x.g.ctx)); assert.equal(x.b.cpu.iram[0x2e] | (x.b.cpu.iram[0x2f] << 8) | (x.b.cpu.iram[0x30] << 16), v); same(await T.readSettings(x.g), d); }
  const d = first.slice(); for (const p of o.params.filter((q) => !q.readOnly && q.key !== 'number')) { const r = { ...paramRange(p), ...p.dynamic?.(d) }; writeParam(d, p, readParam(d, p) === r.max ? r.min : r.max); } await x.g.client.send(o.sendAll.build(d, x.g.ctx)); same(await T.readSettings(x.g), d);
  const [raw] = x.go(M.status()), y = unit(); for (const m of def.rewriteOnSend(raw)) await y.g.client.send(m); same((await T.readSettings(y.g)).slice(8), d.slice(8)); assert.equal(def.identity(x.go([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0]), true);
});
test('what starts an armed unit, as the settings say', opt, async () => {
  const x = unit(), d = D.init(); d[D.NUMBER] = 2; await x.g.client.send(M.number(2)); const sim = def.simulate(); sim.handle(M.number(2));
  for (const mode of [0, 1, 2, 3]) for (const [m, name] of [[[0x92, 60, 90], 'note'], [[0x92, 61, 90], 'other note'], [[0x91, 60, 90], 'other channel'], [[0xb2, 1, 9], 'cc'], [[0xb2, 7, 9], 'other cc'], [[0xb2, 121, 0], 'cc 121'], [[0xb2, 32, 0], 'cc 32']]) {
    d.set([mode | (mode << 2), 60, 1], 11); await x.g.client.send(M.one(d, 11)); sim.handle(M.one(d, 11)); x.go(M.arm()); sim.handle(M.arm()); x.go(m); sim.handle(Uint8Array.from(m)); assert.equal(x.b.state === 2, sim.state.state === 'records', `mode ${mode}: ${name}`); x.go(M.stop()); sim.handle(M.stop()); x.b.run(1500); assert.equal(x.b.state, 0);
  }
  x.go(M.arm()); x.b.level = 0x7e; x.b.run(100); assert.equal(x.b.state, 2); assert.equal(D.parse(x.go(M.level())[0]).kind, 'level'); assert.equal(D.parse(x.go(M.stop())[0]).kind, 'clips');
});
test('the recording as a WAV file, whole and in parts, word for word', opt, async () => {
  const sound = (i) => (i * 2654435761 >>> 11) & 0xffff, x = unit({ sound }), tools = P.recordingTools(); x.b.run(100);
  await assert.rejects(async () => { let e; x.g.error = (z) => { e = z; }; await tools.save(x.g, { save() {} }); throw e; }, /sent no recording/); x.g.error = (e) => x.errors.push(e.message);
  record(x, 60); let file; const r = await tools.save(x.g, { save: (b) => { file = b; } }); assert.deepEqual(x.errors, []); assert.ok(r.values.length > 1000 && r.values.length % 128 === 0, String(r.values.length)); same(r.values, Array.from(r.values, (_v, i) => sound(i))); assert.equal(r.rate, 48000); assert.ok(file.length > r.values.length * 2); x.b.run(1500);
  const d = await T.readSettings(x.g); D.put7(d, 8, 3, 1000); d[15] = 1; await x.g.client.send(M.one(d, 8)); await x.g.client.send(M.one(d, 15)); const q = await startTransfer(x.g, { title: 'x', done: () => null, run: tools.read }); assert.deepEqual(x.errors, []); assert.equal(q.values.length, r.values.length); same(await T.readSettings(x.g), d, 'the part is set again');
  // a sound for the unit is refused
  x.b.run(1500); const h = x.go([0xf0, 0x7e, 0, 1, 0, 0, 16, 20, 49, 1, 100, 0, 0, 0, 0, 0, 99, 0, 0, 0x7f, 0xf7]); assert.equal(h[0]?.[3], 0x7d);
});
