// The DPM-SP editor against the units' own programs, OS 1.4, 1.47 and 2.10 (SP+), in an emulator (tools/peavey/dpmsp/board.mjs). No port
// is opened. Skipped without the OS files or the processor core.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { installFakeDom } from './helpers/fakedom.js';
import def, { _test as T } from '../js/devices/defs/peavey-dpmsp.js';
import * as D from '../js/devices/defs/peavey-dpmsp-data.js';
import * as S from '../js/devices/defs/peavey-dpmsp-samples.js';
import { startTransfer } from '../js/devices/generic/dumpjob.js';
import { writeWav } from '../js/core/wav.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { readZip } from '../js/core/disk/zip.js';
import { BytesSource } from '../js/core/disk/source.js';

installFakeDom();
const file = new URL('../tools/peavey/dpmsp/board.mjs', import.meta.url), B = existsSync(file) ? await import(file.href) : null;
const opt = (m) => ({ skip: B?.present(m) ? false : 'needs the OS files', timeout: 170000 }), list = (o) => (typeof o[0] === 'number' ? [o] : o), same = (a, b, m) => assert.deepEqual([...a], [...b], m), buf = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
const { M } = D, obj = (k) => def.objects.find((o) => o.key === k);
/** The unit after its start, with the editor's own client calls at the pace of the cable. */
function unit(model) {
  const b = new B.Board(model); b.boot(); const toasts = [], errors = [], saved = [], subs = [], ctx = { channel: 0, data: {}, loaded: new Set() };
  const split = (o) => { const out = []; for (let i = 0; i < o.length;) { const j = o.indexOf(0xf7, i); if (j < 0) break; out.push(Uint8Array.from(o.slice(i, j + 1))); i = j + 1; } return out; };
  const heard = (l) => { for (const r of l) { assert.ok(r.subarray(1, -1).every((x) => x < 128)); for (const s of subs.slice()) if (s.ev === 'midi' || s.ev === 'sysex') s.f(r); } return l; };
  const put = (m) => { b.take(); b.send([...m]); b.run(m.length * 0.32 + def.gapAfter(Uint8Array.from(m)) + 1); };
  const all = (ms) => { let o = [], quiet = 0; for (let k = 0; k < ms / 10 && quiet < 6; k++) { b.run(10); const t = b.take(); if (t.length) { o = o.concat(t); quiet = 0; } else if (o.length && o.at(-1) === 0xf7) quiet++; } return split(o); };
  const client = { drain: async () => {}, send: async (m) => put(m), request: async (m, o) => { b.take(); b.send([...m]); b.run(m.length * 0.32); const r = all(4000).find((x) => o.match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } };
  // the sample page: the messages go out and the answers come back as they would at a port
  const transport = { output: { name: 'MIDI' }, input: { name: 'MIDI' }, connected: true, on: (ev, f) => { const s = { ev, f }; subs.push(s); return () => subs.splice(subs.indexOf(s), 1); }, send: (m) => { b.take(); b.send([...m]); b.run(m.length * 0.32); const l = all(m[1] === 0x7e && m[3] === 0x7d ? 40 : 3000); (async () => { for (const r of l) { await new Promise((go) => setImmediate(go)); heard([r]); } })(); } };
  const g = { client: Object.assign(client, { hold: null }), transport, objectData: {}, entry: { id: 'peavey-dpmsp', model: 'DPM SP' }, job: null, emit() {}, on: () => () => {}, setBusy() {}, error: (e) => errors.push(e.message), toast: (t) => toasts.push(t), host: { library: { put: async (x) => saved.push(x) } }, ctx, def };
  const api = { g, ctx, data: null, setData: (d) => { api.data = d; }, toast: (t) => toasts.push(t), confirm: async () => true };
  const store = async (kind, n, d) => { const r = await client.request(obj(kind).slots.store(0, n, ctx, d), { match: (_n, x) => D.parse(x)?.kind === 'answer' }); return D.parse(r.raw).code; };
  return { b, g, ctx, api, toasts, errors, saved, store, client, transport };
}
const flip = (o, d, skip = () => false) => { for (const p of o.params) if (!p.readOnly && !skip(p) && !p.dynamic?.(d).hidden) { const { min, max } = paramRange(p); writeParam(d, p, readParam(d, p) === max ? min : max); } return d; };
const OS1 = (p) => /^(res|aRes|bRes|zones)$/.test(p.key) || /^poly\d$/.test(p.key);
async function sample(x, wav, answer = {}) {
  const form = async (_t, fields) => ({ ...Object.fromEntries(fields.map((f) => [f.key, f.value])), ...answer }), tools = S.sampleTools();
  return { tools, n: await tools.add(x.g, { form, pick: async () => [{ name: 'Tone A.wav', arrayBuffer: async () => buf(wav) }] }) };
}
const WAV = new Uint8Array(writeWav([Int16Array.from({ length: 700 }, (_, i) => Math.round(12000 * Math.sin(i / 7)) + i)], 44100, { start: 100, end: 650, alternate: true }));

for (const model of ['147', '14', '210']) {
  const plus = model === '210';
  test(`OS ${model}: every value of a tone, a map, a preset and a multi is stored as it is sent; settings; backup and Put back`, opt(model), async () => {
    const x = unit(model), { g, api, ctx } = x, steady = { tone: (d) => d, map: (d) => d, preset: (d) => d, multi: (d) => d };
    const { n } = await sample(x, WAV, { make: 'preset' }); assert.deepEqual(x.errors, []); assert.equal(n, 0);
    for (const kind of ['tone', 'map', 'preset', 'multi']) {
      const o = obj(kind), d = kind === 'map' ? (() => { const y = o.init(), z = o.params[0]; writeParam(y, z, 3); [[1, 0, 20], [2, 21, 60], [3, 70, 127]].forEach(([i, a, b]) => { writeParam(y, o.params.find((p) => p.key === `z${i}Low`), a); writeParam(y, o.params.find((p) => p.key === `z${i}High`), b); }); return y; })() : o.init();
      const e = flip(o, d.slice(), (p) => (!plus && OS1(p)) || p.key === 'zones' || (kind === 'map' && /Low$|High$/.test(p.key)));
      assert.equal(await x.store(kind, 9, e), 0, `${kind}: every value the other way`); const back = await T.readItem(g, kind, 9); assert.ok(D.same(kind, back, steady[kind](e)), kind); assert.equal(await o.slots.stored(api, 0, 9, e), true);
      assert.equal(await x.store(kind, 8, o.init()), 0, `${kind}: a new one`); assert.equal((await T.readList(g, kind)).find((i) => i.n === 8).name, D.nameOf(o.init()));
    }
    // one value at a time, at both ends
    for (const kind of ['tone', 'preset', 'multi']) for (const p of obj(kind).params.filter((q) => !q.readOnly && (plus || !OS1(q)) && !/Point/.test(q.key))) {
      const { min, max } = paramRange(p); for (const v of [min, max]) { const d = obj(kind).init(); writeParam(d, p, v); assert.equal(await x.store(kind, 7, d), 0, `${kind} ${p.key} = ${v}`); }
    }
    if (!plus) { const d = obj('tone').init(); d[0x3e] = 5; assert.equal(await x.store('tone', 7, d), 0x0b); assert.ok(def.refusal(M.long(0, 0, [])) === null); }
    // the effects of OS 2: sent by the unit, not taken back, its own kept
    const p0 = await T.readItem(g, 'preset', 8); assert.equal(D.hasFx(p0), plus); if (plus) { assert.equal(await x.store('preset', 8, p0), 0); same(await T.readItem(g, 'preset', 8), p0); const raw = M.dump('preset', 8, p0); assert.equal(def.rewriteOnSend(raw), null); }
    // wave header
    const w = await T.readItem(g, 'wave', 0), wo = obj('wave'); for (const [k, v] of [['loop', 0], ['loopStart', 50], ['loopEnd', 600], ['loopFrac', 250], ['start', 10], ['end', 690], ['pitch', 6150], ['fine', -12]]) writeParam(w, wo.params.find((p) => p.key === k), v); D.setName(w, 'Other name');
    assert.equal(await x.store('wave', 0, w), 0); assert.ok(D.same('wave', await T.readItem(g, 'wave', 0), w)); assert.equal(await x.store('wave', 77, w), 4);
    // settings
    const so = obj('settings'), s0 = await so.fetch(api); for (const p of so.params.filter((q) => q.key !== 'limit')) for (const v of [paramRange(p).min, paramRange(p).max, readParam(s0, p)]) { const d = s0.slice(); writeParam(d, p, v); const r = await x.client.request(so.sendParam(p, v, d), { match: (_n, q) => !!D.parse(q) }); assert.ok(!(D.parse(r.raw).code), `${p.key} = ${v}`); same((await so.fetch(api)).slice(0, 12), d.slice(0, 12), p.key); }
    D.setName(s0.subarray(D.BANK_AT), 'My bank'); for (const m of so.sendAll.build(s0)) await x.client.send(m); same(await so.fetch(api), s0);
    // backup, store, read back, Put back
    const out = [obj('tone').slots.store(0, 9, ctx, obj('tone').init()), obj('tone').slots.store(0, 60, ctx, obj('tone').init())], was = await T.readItem(g, 'tone', 9);
    assert.equal(await def.beforeWrite(api, out), true); assert.equal(x.saved.length, 1); for (const m of out) await x.client.send(m); assert.deepEqual(await def.afterSend(api, out), { lost: [], unread: [] }); await T.putBack.run(api); same(await T.readItem(g, 'tone', 9), was); assert.match(x.toasts.at(-1), /undone/);
    // the backup goes into an empty unit
    const y = unit(model), msgs = []; for (let i = 0, a = x.saved[0].bytes; i < a.length;) { const e = a.indexOf(0xf7, i) + 1; msgs.push(a.slice(i, e)); i = e; } for (const m of msgs) for (const z of def.rewriteOnSend(m) ?? [m]) { assert.equal(def.skipOnSend(z), null); await y.client.send(z); }
    for (const kind of ['tone', 'map', 'preset', 'multi']) for (const i of await T.readList(g, kind)) if (!(kind === 'tone' && i.n === 60)) assert.ok(D.same(kind, await T.readItem(y.g, kind, i.n), await T.readItem(g, kind, i.n)), `${kind} ${i.n} from the backup`); same(await so.fetch(y.api), await so.fetch(api));
  });
  test(`OS ${model}: samples as WAV both ways, byte for byte; a program change selects a preset; the complete dump`, opt(model), async () => {
    const x = unit(model), one = await sample(x, WAV, { make: 'preset', check: 'yes' }), { tools } = one; assert.deepEqual(x.errors, []); assert.equal(one.n, 0);
    let l = await startTransfer(x.g, { title: 'list', done: () => null, run: tools.readList }); assert.deepEqual(l.waves.map((w) => [w.n, w.name, w.words, w.rate, w.loop]), [[0, 'Tone A', 700, 44100, { start: 100, end: 650, alternate: true }]]); assert.ok(l.free > 1000);
    const files = await tools.save(x.g, l.waves, { save: (bytes, name) => { x.zip = bytes; x.name = name; } }); assert.equal(x.name, '000 Tone A.zip'); assert.equal((await readZip(new BytesSource(x.zip, 'a.zip'))).entries.length, 2);
    const n = await tools.add(x.g, { form: async (_t, f) => ({ ...Object.fromEntries(f.map((q) => [q.key, q.value])), make: 'none', check: 'yes' }), pick: async () => [{ name: 'a.zip', arrayBuffer: async () => buf(x.zip) }] }); assert.deepEqual(x.errors, []); assert.equal(n, 1);
    const [a, b] = [await T.readItem(x.g, 'wave', 0), await T.readItem(x.g, 'wave', 1)]; assert.ok(D.same('wave', a, b)); same(b.slice(0x30, 0x34), a.slice(0x30, 0x34)); assert.equal(files.length, 2);
    // merging makes one stereo wave of two
    assert.equal(await tools.merge(x.g, (await startTransfer(x.g, { title: 'list', done: () => null, run: tools.readList })).waves, async () => ({ left: '0', right: '1' })), true); l = await startTransfer(x.g, { title: 'list', done: () => null, run: tools.readList }); assert.deepEqual(l.waves.map((q) => [q.n, q.stereo]), [[0, true]]);
    // a program change shows the preset
    const p = obj('preset'); await x.store('preset', 5, D.setName(p.init(), 'Number five')); await x.client.send(M.button(0)); await x.client.send(p.slots.recall(0, 5, x.ctx)); x.b.run(400); assert.match(x.b.screen(), /Number five/);
    for (const s of def.fullDump) if (!/ (\d\d+)$/.test(s.label)) { const r = await x.client.request(s.bytes(x.ctx), { match: () => true }); assert.ok(s.accept(r.raw) !== s.end(r.raw), s.label); }
  });
}
test('OS 1.20 knows sample dumps only', opt('120'), async () => { const x = unit('120'); await assert.rejects(T.readItem(x.g, 'tone', 0), /did not answer/); });
