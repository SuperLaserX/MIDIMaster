// E-mu Command Stations (XL-7, MP-7, PX-7, Proteus 2500: OS 2.00): what differs from the Proteus 2000 family, against the demo unit.
// The checks through the units' own OS are in emu-commandstation-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def from '../js/devices/defs/emu-xl7.js';
import mp7 from '../js/devices/defs/emu-mp7.js';
import px7 from '../js/devices/defs/emu-px7.js';
import p2500 from '../js/devices/defs/emu-proteus2500.js';
import p2000 from '../js/devices/defs/emu-proteus2000.js';
import * as C from '../js/devices/defs/emu-p2k-common.js';
import * as P from '../js/devices/defs/emu-p2k-params.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const M = def._model, obj = (key, d = def) => d.objects.find((o) => o.key === key), list = (x) => (x[0] instanceof Uint8Array ? x : x.length ? [x] : []);
/** The editor's page functions with the demo unit at the other end. */
function unit() {
  const sim = def.simulate(), ctx = { channel: 0, deviceId: 0x7f, settings: {}, names: {}, data: {}, loaded: new Set() }, sent = [];
  const send = (x) => list(x).flatMap((m) => { sent.push(m); return sim.handle(m) ?? []; });
  const client = { send: async (m) => { send(m); }, request: async (m, o) => { const l = send(m); if (o.collect) return { messages: l.filter((x) => o.collect(x, x)) }; const raw = l.find((x) => o.match(x, x)); if (!raw) throw new Error('No reply'); return { raw }; } };
  const g = { ctx, client, def, emit() {}, setSlotName: (k, b, i, n) => { (ctx.names[k] ??= new Map()).set(`${b}:${i}`, n); }, host: { device: { update: (x) => Object.assign(ctx.settings, x) } } };
  return { sim, ctx, send, sent, api: { g, ctx }, load: async (key) => { const o = obj(key), d = await o.fetch({ g, ctx, data: ctx.data[key] }); ctx.data[key] = d; ctx.loaded.add(key); return d; } };
}
const view = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });

test('the four models are told apart by their number, and from the Proteus 2000', () => {
  const all = [def, mp7, px7, p2500, p2000];
  for (const [a, number] of [[def, 13], [mp7, 14], [px7, 24], [p2500, 15]]) {
    const [reply] = a.simulate().handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])); assert.equal(reply[9 - 1], number); assert.deepEqual(all.filter((b) => b.identity(reply)), [a]);
    const setup = obj('setup', a), d = setup.init(), [m] = list(setup.toSyx(d, { deviceId: 0x7f, settings: {} })); assert.equal(m.length, 1373); assert.ok(a.recognise(m)); assert.ok(!p2000.recognise(m)); assert.equal(setup.multi.count, 32);
    for (const p of setup.params) { const v = readParam(d, p), q = view(p, d, { settings: {}, names: {} }); assert.ok(q.options ? q.options.some(([x]) => x === v) : v >= p.min && v <= p.max, `${a.id} ${p.key}: ${v}`); }
  }
});

test('presets: four more controllers, eight packets, and to and from a Proteus 2000', () => {
  const o = obj('preset'), d = o.init(), l = C.presetMessages(0, 5, d); assert.equal(l.length, 8); assert.equal(P.presetOut(d).length, 1502);
  for (let n = 963; n <= 970; n++) P.setPv(d, n, n - 940); const again = o.fromSyx(C.presetMessages(0, 5, d)); assert.deepEqual(again, d); assert.equal(P.pv(again, 970), 30);
  const q = obj('preset', p2000), there = q.fromSyx(C.presetMessages(0, 5, d)); assert.equal(there.length, 1494); assert.equal(P.presetName(there), P.presetName(d));
  const back = o.fromSyx(C.presetMessages(0, 5, there)); assert.equal(back.length, d.length); assert.equal(P.pv(back, 966), 26); assert.equal(P.pv(back, 967), -1);
});

test('every value of the setup and the sequencer page: in range, and the unit then holds the page', async () => {
  for (const key of ['setup', 'seq']) {
    const u = unit(); await def.connectTasks[0].run(u.api); await u.load('setup'); const o = obj(key), d = await u.load(key); let k = 0;
    for (const p of o.params) {
      if (p.hidden || p.readOnly || p.kind === 'char') continue; const q = view(p, d, u.ctx); if (q.hidden) continue;
      const v = readParam(d, p); assert.ok(q.options ? q.options.some(([x]) => x === v) : v >= p.min && v <= p.max, `${key} ${p.key}: starts at ${v}`);
      if (key === 'setup' && [139, 388].includes(p.num)) continue;
      const to = q.options ? q.options[(k++ * 7) % q.options.length][0] : [q.min ?? p.min, q.max ?? p.max][k++ % 2];
      writeParam(d, p, to); p.after?.(d, to); const l = list(o.sendParam(p, readParam(d, p), d, u.ctx)); assert.ok(l.length, `${p.key}: nothing sent`); u.send(l);
    }
    const back = await u.load(key); assert.deepEqual([...back].map((x, i) => (x === d[i] ? -1 : i)).filter((i) => i >= 0).slice(0, 8), [], key);
  }
});

test('a preset of a sound ROM: chosen with bank select, or with the whole setup', async () => {
  const u = unit(), o = obj('preset'), s = obj('setup'); await def.connectTasks[0].run(u.api); await u.load('setup'); const rom = o.slots.banks(u.ctx).at(-1)[0];
  const at = async (c) => { const d = await u.load('setup'); return [P.sv(M, d, 138, c), P.sv(M, d, 130, c)]; };
  u.send(o.slots.recall(rom, 5, u.ctx)); assert.deepEqual(await at(0), [14, 5]); assert.equal(P.presetName(await u.load('preset')), u.ctx.names.preset.get(`${rom}:5`));
  u.send(o.slots.recall(0, 5, u.ctx)); assert.deepEqual(await at(0), [0, 5]); u.send(o.slots.recall(2, 9, u.ctx)); assert.deepEqual(await at(0), [0, 265]);
  P.setWordAt(u.ctx.data.setup, P.setupAt(M, 139), 20); u.send(s.sendAll.build(u.ctx.data.setup, u.ctx)); await u.load('setup'); u.send(o.slots.recall(rom, 7, u.ctx)); assert.deepEqual(await at(20), [14, 7]); assert.deepEqual(await at(0), [0, 265]);
  // the channel's own list: the number alone while the ROM stays, the setup when it changes
  const p = s.params.find((x) => x.num === 130 && x.index === 3), d = u.ctx.data.setup, change = (v) => { const from = Uint8Array.from(d); writeParam(d, p, v); return list(s.sendParam(p, readParam(d, p), d, u.ctx, from)); };
  const options = view(p, d, u.ctx).options.map(([v]) => v), of = (r) => options.filter((v) => P.refRom(v) === r);
  let l = change(of(14)[9]); assert.ok(C.isP2k(l[0], C.CMD.group)); u.send(l); assert.deepEqual(await at(3), [14, 9]); l = change(of(14)[4]); assert.ok(C.isP2k(l[0], C.CMD.set)); u.send(l); assert.deepEqual(await at(3), [14, 4]);
});

test('patterns and songs: listed, chosen, copied; an empty one is never copied over another', async () => {
  const u = unit(), o = obj('seq'); await def.connectTasks[0].run(u.api); const d = await u.load('seq'), told = [];
  assert.ok(o.slots.banks(u.ctx).length > 12); u.send(o.slots.recall(P.seqBankOf(false, 0, 200), 200 & 127, u.ctx)); assert.deepEqual(C.pairsOf(u.sent.at(-1)), [[4231, 200]]);
  const run = (label, from, to, yes = true) => { u.sent.length = 0; return o.actions.find((a) => a.label === label).run({ ...u.api, data: d, form: async () => ({ from: String(from), to: String(to) }), confirm: async (_t, q) => { told.push(q); return yes; }, toast: (t) => told.push(t) }); };
  const copies = () => u.sent.filter((m) => C.isP2k(m, C.CMD.copyPattern) || C.isP2k(m, C.CMD.copySong));
  await run('Copy pattern', 500, 1); assert.equal(copies().length, 0); assert.match(told.at(-1), /empty/); await run('Copy song', 9, 0); assert.equal(copies().length, 0);
  await run('Copy pattern', 0, 1, false); assert.equal(copies().length, 0); assert.match(told.at(-1), /over user pattern/);
  await run('Copy pattern', 0, 9); assert.deepEqual([...copies()[0].subarray(5, 12)], [0x2d, 0, 0, 9, 0, 0, 0]); assert.equal(u.sim.state.seqs[0][9], u.sim.state.seqs[0][0]);
  assert.ok([...copies()].every((m) => m[7] < 64)); // (-1 as the source would erase too)
});

test('complete dump: every step answered, and back into the library', async () => {
  const u = unit(); await def.connectTasks[0].run(u.api); const all = [];
  for (const s of def.fullDump) { const got = u.send(list(s.bytes(u.ctx))).filter((m) => s.accept(m)); assert.equal(got.length, s.expect, s.label); all.push(...got); }
  const items = def.libraryItems(all, u.ctx), count = (k) => items.filter((x) => x.object === k).length; assert.deepEqual(['preset', 'setup', 'map', 'tuning', 'pattern'].map(count), [640, 1, 1, 1, 100]);
  for (const x of items) assert.deepEqual(obj(x.object).fromSyx(x.msgs), x.data, x.label);
});

test('the notes on this family are there', () => { assert.ok(existsSync(new URL('../docs/devices/emu-commandstation.md', import.meta.url))); });
