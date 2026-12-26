// Yamaha PTX8 editor (js/devices/defs/yamaha-ptx8*.js) and the editor of a memory that travels whole (yamaha-lm.js). The checks against
// the unit's own OS: yamaha-ptx8-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/yamaha-ptx8.js';
import * as P from '../js/devices/defs/yamaha-ptx8-data.js';
import { lmBulk } from '../js/devices/defs/yamaha-lm.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const { E } = T, eq = (a, b, m = 'the same bytes') => assert.deepEqual(Array.from(a), Array.from(b), m);
const obj = (key) => def.objects.find((o) => o.key === key), ctx0 = { deviceId: 0 };
export function device(sim = def.simulate(), { confirm = true } = {}) {
  const sent = [], said = [], run = (b) => { sent.push(Array.from(b)); return (sim.handle(Uint8Array.from(b)) || []).map((x) => Uint8Array.from(x)); };
  const g = { objectData: {}, loadedKeys: new Set(), setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); }, emit() {}, setBusy() {} };
  g.client = { request: async (b, { match }) => { const r = run(b).find((x) => match(null, x)); if (!r) throw new Error('no reply'); return { raw: r }; }, send: async (b) => { run(b); } };
  const ctx = { loaded: g.loadedKeys, data: g.objectData, deviceId: 0 };
  return { sim, g, ctx, sent, said, api: { g, ctx, confirm: async () => confirm, toast: (t) => said.push(t), refresh() {} } };
}
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, _ms, ...a) => real(cb, 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }
/** As the page does: read into the page, or pick another one. */
async function get(d, key) { const o = obj(key); const data = await o.fetch(d.api); d.g.setObjectData(key, data); o.warning(d.ctx); return d.g.objectData[key]; }
async function pick(d, key, no) { const o = obj(key); o.target.options(d.ctx); o.target.set(String(no)); d.g.loadedKeys.delete(key); return get(d, key); }

test('PTX8: parameters read back what is written and touch no other', () => {
  for (const o of def.objects.filter((x) => x.key !== 'memory')) for (const p of o.params) {
    const d = o.init(), before = o.params.map((q) => readParam(d, q)), r = paramRange(p);
    for (const v of p.options ? [p.options[0][0], p.options.at(-1)[0]] : [r.min, r.max]) { writeParam(d, p, v); assert.equal(readParam(d, p), v, `${o.key} ${p.key} ${v}`); }
    o.params.forEach((q, i) => { if (q !== p) assert.equal(readParam(d, q), before[i], `${p.key} changed ${q.key}`); });
  }
});
test('PTX8: every byte has a control, but the one that the unit does not use', () => {
  for (const [key, free] of [['voice', [11]], ['program', []], ['chains', []]]) {
    const o = obj(key), used = new Set(o.params.flatMap((p) => p.covers ?? [p.offset]));
    eq([...used].sort((a, b) => a - b), P.each(o.size, (i) => i).filter((i) => !free.includes(i)), key);
  }
  assert.equal(P.VOICE_AT + 16 * P.VOICES, P.BULK.size);
});
test('Yamaha drum bulk: blocks, sums and damage', () => {
  const b = P.emptyImage(), m = Uint8Array.from(P.BULK.message({ deviceId: 3 }, b));
  assert.equal(m.length, 8876); assert.equal(m[2], 3); assert.ok(m.every((x, i) => x < 128 || i === 0 || i === m.length - 1)); eq(P.BULK.bytesOf(m), b);
  const bad = Uint8Array.from(m); bad[500] ^= 1; assert.equal(P.BULK.bytesOf(bad), null); assert.equal(P.BULK.bytesOf(m.slice(0, 5000)), null);
  assert.match(def.describe(bad), /damaged/); assert.ok(def.recognise(m) && !def.recognise(bad)); assert.ok(def.isRequest(Uint8Array.from(P.BULK.ask(ctx0))));
  assert.equal(lmBulk({ id: 'LM  8464  ' }).bytesOf(m), null, 'another unit');
});
test('PTX8 values as its display shows them', () => {
  assert.deepEqual([1, 2, 37, 38, 91, 92].map(P.gateMs), [100, 125, 1000, 1100, 6400, 6500]);
  const d = new Uint8Array(96); P.setPadPitch(d, 0, -260); eq(d.slice(16, 18), [130, 20]); assert.equal(P.padPitch(d, 0), -260); P.setPadPitch(d, 0, -1); eq(d.slice(16, 18), [128, 1]);
  const v = P.plainVoice(0); for (const [w, b] of [[0, [2, 0, 0x15, 0]], [13, [3, 0, 0x15, 13]], [14, [0, 0, 0x14, 14]], [25, [1, 0, 0x14, 25]]]) { P.setWave(v, w); eq([v[2] & 3, v[13], v[14], v[15]], b); }
  v[13] = 1; v[15] = 3; assert.equal(P.waveName(v), 'Cartridge 4'); const was = Array.from(v); P.setWave(v, 103); eq(v, was, 'a cartridge wave stays');
  const c = P.emptyImage(); assert.equal(P.lastStep(c, 0), 1); P.setLastStep(c, 0, 5); assert.equal(P.lastStep(c, 0), 5); eq(c.slice(0, 32).map((x) => x >> 7), P.each(32, (i) => (i === 4 ? 1 : 0)));
  const pp = obj('program').params.find((p) => p.key === 'p1.pitch'); assert.deepEqual(pp.dynamic(P.plainMemory(), undefined), { min: -3600, max: 2400 });
});
test('PTX8: pages are windows, their changes wait and go together', async () => {
  const d = device(); await fast(async () => {
    assert.match(obj('voice').warning(d.ctx), /Get from device first/); assert.equal(await E.sendChanges(d.api), null);
    let v = await get(d, 'voice'); assert.equal(obj('voice').warning(d.ctx), null); v[12] = 5;
    v = await pick(d, 'voice', 9); assert.equal(d.sent.length, 1, 'another voice comes from the copy'); assert.equal(obj('voice').target.value(), 9); v[12] = 6;
    v = await pick(d, 'voice', 0); assert.equal(v[12], 5, 'the change is kept');
    const c = await get(d, 'chains'); c[1] = 7;
    assert.deepEqual(E.pending(d.g).map((x) => x.label), ['Voice 1', 'Voice 10', 'Chains']);
    E.pending(d.g)[0].undo(); assert.equal(d.g.objectData.voice[12], 27);
    d.sim.state.bytes[P.VOICE_AT + 16 * 40] = 1; // changed at the unit meanwhile
    assert.deepEqual(await E.sendChanges(d.api), []); const got = d.sim.state.bytes;
    eq([got[P.VOICE_AT + 12], got[P.VOICE_AT + 16 * 9 + 12], got[1], got[P.VOICE_AT + 640]], [27, 6, 7, 1]); assert.equal(E.pending(d.g).length, 0);
    assert.match(d.said.at(-1), /Memory key/);
  });
});
test('PTX8: Copy and Paste, Get drops only this page\'s change, a protected unit is told', async () => {
  const d = device(); await fast(async () => {
    let m = await get(d, 'program'); m[0] = 44; d.api.data = m; const act = (l) => obj('program').actions.find((a) => a.label === l);
    await act('Copy').run(d.api); await pick(d, 'program', 31); await act('Paste').run(d.api); assert.deepEqual(E.pending(d.g).map((x) => x.label), ['INT 1', 'INT 32']);
    await get(d, 'program'); assert.deepEqual(E.pending(d.g).map((x) => x.label), ['INT 1']);
    d.sim.state.protect = true; const r = await E.sendChanges(d.api); assert.match(r[0], /did not take it.*Memory Protect key/); assert.equal(E.pending(d.g).length, 1);
    const no = device(d.sim, { confirm: false }); await get(no, 'chains'); no.g.objectData.chains[0] = 0x81; assert.equal(await E.sendChanges(no.api), null);
    d.sim.state.protect = false; d.api.data = P.emptyImage().fill(3, P.VOICE_AT, P.VOICE_AT + 3); assert.equal(await obj('memory').actions.find((a) => /Replace/.test(a.label)).run(d.api), true);
    await obj('memory').actions.find((a) => a.label === 'Put back').run(d.api); eq(d.sim.state.bytes, P.emptyImage());
  });
});
test('PTX8 library and translator', () => {
  const b = P.emptyImage(), items = def.libraryItems([Uint8Array.from(P.BULK.message(ctx0, b))]);
  assert.equal(items.length, 97);
  for (const o of def.objects) { const d = items.find((x) => x.object === o.key)?.data ?? o.init(), r = o.fromCommon(o.toCommon(d), o.init()); eq(r.data, d, o.key); }
  const v = obj('voice'), x = v.fromCommon({ model: 1, kind: 'patch', name: 'Snare 1', osc: [{ wave: 'rom:Kik Rev1', fine: 20 }], amp: { level: 0.5, env: { attack: 0, decay: 0.5, sustain: 0.2, release: 0.1 } } }, v.init());
  assert.equal(P.waveName(x.data), 'BD 1'); assert.equal(P.voicePitch(x.data), 2); assert.equal(x.data[3], 99);
  const k = obj('program').fromCommon({ model: 1, kind: 'rhythm', name: 'x', notes: [{ note: 36, name: 'Kick 2' }, { note: 38, name: 'Snare' }, { note: 42, name: 'Closed HH' }, { note: 41, name: 'Low Tom' }] }, P.plainMemory());
  eq([...k.data.slice(0, 3), ...k.data.slice(0x48, 0x4b)], [0, 4, 14, 36, 38, 41]); assert.equal(k.report.dropped.length, 1);
});
