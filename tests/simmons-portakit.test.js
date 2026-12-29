// Simmons Portakit: the editor's objects, messages, sequences, dumps and translator with its simulator. Its own program: simmons-portakit-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test } from '../js/devices/defs/simmons-portakit.js';
import * as F from '../js/devices/defs/simmons-portakit-format.js';
import * as P from '../js/devices/defs/simmons-portakit-params.js';
import * as Q from '../js/devices/defs/simmons-portakit-sequences.js';
import { simulate, demoSeq, IDENTITY } from '../js/devices/defs/simmons-portakit-sim.js';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';

const object = (key) => def.objects.find((o) => o.key === key), hex = (a) => Buffer.from(a).toString('hex'), same = (a, b, what) => assert.equal(hex(a), hex(b), what);
const shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, {}) ?? {}) });
/** The simulator behind the client's calls. */
function unit(opts) {
  const s = simulate(opts), sent = [], ask = (b) => (s.handle(Uint8Array.from(b)) ?? []).map((m) => Uint8Array.from(m));
  const client = {
    send: async (b, o) => { sent.push([Array.from(b), o?.gapAfter]); ask(b); },
    request: async (b, { match, collect, complete }) => { const l = ask(b).map((raw) => ({ raw })); if (collect) { const got = l.filter((m) => collect(m, m.raw)); if (complete(got)) return { messages: got }; } else { const r = l.find((m) => match(m, m.raw)); if (r) return r; } throw new Error('no reply'); },
  };
  const g = { client, objectData: {}, setObjectData(k, d) { this.objectData[k] = d; }, emit() {} }, ctx = { channel: 0, data: g.objectData };
  return { s, g, sent, ask, api: { g, ctx, client, confirm: async () => true, toast() {}, send: async (m) => { for (const x of Array.isArray(m[0]) ? m : [m]) ask(x); } } };
}

test('Portakit: every byte of a kit, a song and the trigger settings has a control or a name', () => {
  for (const [key, from] of [['kit', 8], ['song', 9], ['system', 0]]) {
    const o = object(key), base = o.init(), hit = new Set(); if (key === 'song') base[8] = 19;
    for (const p of o.params) for (const start of [0, 1, 3]) {
      const d = Uint8Array.from(base); if (key === 'kit') { d.fill(start, F.at('mode', 0), F.at('mode', 0) + 14); d[11] = start ? 80 : 201; } const q = shown(p, d), was = Uint8Array.from(d); if (q.hidden) continue;
      const { min, max } = paramRange(q); for (const v of q.options ? q.options.map(([x]) => x) : [min, max]) { writeShown(d, q, v, {}); assert.equal(readParam(d, q), v, `${p.key} ${v}`); d.forEach((x, i) => { if (x !== was[i]) hit.add(i); }); }
    }
    const left = []; for (let i = from; i < o.size; i++) if (!hit.has(i)) left.push(i); assert.deepEqual(left, [], key);
    assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length); assert.ok(o.params.every((p) => o.sections.some((s) => s.key === p.section)));
  }
});

test('Portakit: messages: packed data, the byte the unit keeps for itself, places and sizes it does not check', () => {
  for (const n of [0, 1, 6, 7, 8, 24, 89, 208]) { const d = Uint8Array.from({ length: n }, (_x, i) => (i * 37 + 129) & 255); same(F.unpack(F.pack(Array.from(d))), d); }
  const d = object('kit').init(); assert.equal(F.kitMessage(3, d).length, 9 + 2 + 208 + 30); d[207] = F.UNKNOWN; assert.equal(F.parse(F.kitMessage(3, d)).data.length, 207); assert.equal(F.collect([F.kitMessage(3, d)]).kits.get(3)[207], F.UNKNOWN);
  assert.throws(() => F.kitMessage(50, d)); assert.throws(() => F.songMessage(20, object('song').init())); assert.throws(() => F.message(F.T.data, 12, [0])); assert.throws(() => F.message(F.T.data, 0, new Uint8Array(209)));
  const m = F.kitMessage(3, d); assert.equal(def.skipOnSend(m), null); for (const [i, v] of [[6, 50], [8, 3], [5, 9]]) { const x = [...m]; x[i] = v; assert.ok(def.skipOnSend(x), `${i}`); } assert.ok(def.skipOnSend([...m.slice(0, 40), 0xf7])); assert.ok(def.skipOnSend(F.seqMessages(0, demoSeq())[0])); assert.equal(def.skipOnSend(F.ask(3)), null);
  const wild = new Uint8Array(208).fill(255), t = F.tidyKit(wild); assert.deepEqual([t[F.at('sequence', 0)], t[F.at('chord', 0)], t[F.at('note', 0)], t[9], t[11]], [11, 3, 127, 5, 255]); wild.fill(2, F.at('mode', 0), F.at('mode', 0) + 14); assert.equal(F.tidyKit(wild)[F.at('note', 0)], 115);
});

test('Portakit: one program for the pads of a channel', () => {
  const o = object('kit'), d = o.init(), p = (k) => o.params.find((x) => x.key === k); writeShown(d, p('program0'), 9, {}); assert.ok(d.slice(F.at('program', 0), F.at('program', 14)).every((v) => v === 9));
  writeShown(d, p('channel3'), 2, {}); writeShown(d, p('program3'), 40, {}); assert.equal(d[F.at('program', 0)], 9); writeShown(d, p('channel0'), 2, {}); assert.equal(d[F.at('program', 0)], 40);
});

test('Portakit: times between events: those the unit plays wrong go out as others', () => {
  const plays = (b) => { let v = 0; for (const x of b.slice(0, -1)) v = v * 128 + (x & 127); v = v * 128 + b.at(-1); return b.length > 1 && b.at(-1) === 0 ? v + 1 : v; };
  for (const v of [0, 1, 127, 128, 129, 255, 256, 12800, 16383, 16384, 16385, 16500, 16512, 16513, 32768, 32900, 400000]) { const { bytes, left } = F.delta(v); assert.equal(plays(bytes) + left, v, `${v}`); assert.ok(left >= 0 && left < 130); if (bytes.length > 1) assert.ok(bytes.at(-1) && bytes.slice(0, -1).every((x) => x & 127)); }
  const head = F.initSeq(); head[F.Q.bars] = 60; const ev = [0, 128, 128, 256, 300, 16812, 17000].map((tick, i) => ({ tick, bytes: [0xb0, 1, i] })), d = F.encodeEvents(head, ev), r = F.decodeEvents(d);
  assert.ok(r.ok); assert.deepEqual(r.events.map((e) => e.bytes[2]), [0, 1, 2, 3, 4, 5, 6]); r.events.forEach((e, i) => assert.ok(ev[i].tick - e.tick >= 0 && ev[i].tick - e.tick <= 129 && (i === 5 || ev[i].tick - e.tick <= 1), `${i}: ${e.tick}`)); assert.equal(r.tick, 60 * 384);
});

test('Portakit: a sequence and the Pattern page, there and back; notes past the end', () => {
  const d = demoSeq(), m = Q.toModel(d); assert.equal(m.length, 768); assert.equal(m.events.length, 24); assert.ok(m.events.every((e) => e.part === 'c9' && e.gate === 12)); same(Q.fromModel(m, d), d);
  const more = { ...m, tempo: 133, events: [...m.events, { part: 'c0', tick: 700, note: 60, vel: 80, gate: 500 }, { part: 'c0', tick: 5, ctl: 'bend', value: 9000 }, { part: 'c1', tick: 6, ctl: 'prog', value: 5 }, { part: 'c1', tick: 7, ctl: 'press', value: 6 }, { part: 'c2', tick: 8, ctl: 74, value: 7 }] };
  const b = Q.fromModel(more, d), back = Q.toModel(b); assert.equal(back.tempo, 133); assert.equal(back.events.length, 29); assert.equal(back.events.find((e) => e.note === 60).gate, 67); assert.deepEqual(back.events.filter((e) => e.ctl !== undefined).map((e) => [e.ctl, e.value]), [['bend', 9000], ['prog', 5], ['press', 6], [74, 7]]);
  const cut = Uint8Array.from(b); cut[F.Q.bars] = 1; const c = F.decodeEvents(F.cleanSeq(cut)); assert.ok(c.ok); assert.equal(c.tick, 384); const on = new Map(); for (const { bytes: [s, n, v] } of c.events) if (s >> 4 === 9 || s >> 4 === 8) on.set(`${s & 15} ${n}`, s >> 4 === 9 && v); assert.ok([...on.values()].every((v) => !v), 'no note stays on');
});

const make = (n, size) => { const d = F.initSeq(); F.setName(d, `S${n}`); return Uint8Array.from([...d, ...Array.from({ length: size }, (_x, i) => (i * 7 + n) & 255)]); };
test('Portakit: replacing sequences leaves the others whole; the plain way does not', () => {
  const place = () => { const u = unit(); u.s.state.seqs = u.s.state.seqs.map(() => F.initSeq()); u.s.state.mem = new F.Memory(); for (const [i, size] of [[2, 700], [0, 300], [3, 500], [1, 900]]) for (const m of F.seqMessages(i, make(i, size))) u.ask(m); return u; };
  const u = place(), read = () => F.collect(u.ask(F.ask(F.T.all))).seqs, ends = () => u.s.state.mem.seqs.slice(0, 4).map((s) => s.end - s.start);
  const now = Array.from({ length: 12 }, (_x, i) => read().get(i)); assert.deepEqual(ends(), [300, 900, 700, 500]);
  const plan = F.replacePlan(now, new Map([[0, make(0, 1200)], [7, make(7, 100)]])); for (const p of plan) { assert.ok(p.wait >= 4 && p.wait < 1200); u.ask(p.bytes); }
  assert.deepEqual(u.s.state.mem.seqs.map((s) => s.end - s.start), [1200, 900, 700, 500, 0, 0, 0, 100, 0, 0, 0, 0]); assert.ok(!plan.some((p) => F.parse(p.bytes).n === 2), 'what lies below stays');
  const bad = place(); for (const m of F.seqMessages(0, make(0, 1200))) bad.ask(m); assert.notDeepEqual(bad.s.state.mem.seqs.slice(1, 4).map((s) => s.end - s.start), [900, 700, 500]);
  assert.throws(() => F.replacePlan(now, new Map([[5, make(5, 44000)]])), /do not fit/); const broken = now.map((d) => Uint8Array.from(d)); broken[0][18] ^= 64; assert.equal(F.replacePlan(broken, new Map([[5, make(5, 10)]])), null);
});

test('Portakit: sequences through the page: read, edit, store, checked; off the SysEx page nothing is lost', async () => {
  const u = unit(), P0 = Q.groove.patterns, m = await P0.read(u.api, 'S', 0); assert.equal(m.name, 'Demo'); const p = { ...m, events: m.events.slice(1) }; P0.keep(u.api, 'S', 0, p);
  assert.equal(Q.pending(u.api).length, 1); assert.deepEqual(await Q.groove.batch.send(u.api), []); assert.equal(Q.pending(u.api).length, 0); assert.equal(Q.toModel(u.s.state.seqs[0]).events.length, 23); assert.ok(u.sent.every(([, gap]) => gap > 4));
  const off = unit({ page: false }), m2 = await P0.read(off.api, 'S', 0), had = off.s.state.seqs[0]; P0.keep(off.api, 'S', 0, { ...m2, events: [] }); await assert.rejects(Q.groove.batch.send(off.api), /SysEx page/); assert.equal(off.sent.length, 1); same(off.s.state.seqs[0], had); assert.equal(Q.pending(off.api).length, 1); Q.pending(off.api)[0].undo(); assert.equal(Q.pending(off.api).length, 0);
});

test('Portakit: kits, songs and trigger inputs are read, stored and read back', async () => {
  const u = unit(); assert.deepEqual(u.ask([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]).map((m) => Array.from(m)), [IDENTITY]);
  for (const key of ['kit', 'song']) { const o = object(key), d = await o.slots.fetch(u.api, 0, 1); o.setName(d, 'Mine'); await u.api.send(o.slots.store(0, 7, u.api.ctx, d)); assert.ok(await o.slots.stored(u.api, 0, 7, d)); assert.equal(o.name(await o.slots.fetch(u.api, 0, 7)), 'Mine'); u.s.state.page = false; o.setName(d, 'Lost'); await u.api.send(o.slots.store(0, 7, u.api.ctx, d)); assert.equal(await o.slots.stored(u.api, 0, 7, d), false); u.s.state.page = true; }
  const s = object('system'), d = await s.fetch(u.api); d[2] = 96; await u.api.send(s.sendAll.build(d)); same(await s.fetch(u.api), d); assert.equal(s.sendAll.memory, true);
});

test('Portakit: a dump of everything gives its items; translators keep a kit and a sequence whole', () => {
  const u = unit(), msgs = def.fullDump.flatMap((s) => { const got = u.ask(s.bytes).filter((m) => s.accept(m)); assert.ok(typeof s.expect === 'function' ? s.expect(got) : got.length === s.expect, s.label); assert.ok(s.entry); return got; }), items = def.libraryItems(msgs);
  assert.deepEqual(['kit', 'song', 'sequence', 'system'].map((k) => items.filter((i) => i.object === k).length), [50, 20, 12, 1]); assert.equal(items.flatMap((i) => i.msgs).length, msgs.length); assert.ok(msgs.every((m) => def.recognise(m) && def.describe(m))); assert.match(def.sendQuestion(msgs).text, /50 kits and 20 songs and the trigger settings/);
  const k = object('kit'), d = k.init(), q = object('sequence'); same(k.fromCommon(k.toCommon(d), null).data, d); same(q.fromCommon(q.toCommon(demoSeq()), null).data, demoSeq());
  const r = k.fromCommon({ kind: 'rhythm', name: 'Other', notes: [{ note: 35 }, { note: 40 }, { note: 44 }] }, null); assert.deepEqual([3, 8, 12].map((p) => r.data[F.at('note', p)]), [35, 40, 44]); assert.equal(k.name(r.data), 'Other'); assert.ok(r.report.mapped.length);
});
void P; void _test;
