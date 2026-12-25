// The editor of the VariOS's own program: definition, pages, demo mode, the guarded send of a sample's settings, dumps,
// translators, and that it and the editors of the VariOS-8 and the VariOS 303 refuse each other's messages and files.
// What the OS does with the messages is in roland-varios-base-emu.test.js.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';

import { installFakeDom } from './helpers/fakedom.js';
import def, { changes, simulate, effectParam } from '../js/devices/defs/roland-varios-base.js';
import eight from '../js/devices/defs/roland-varios8.js';
import three from '../js/devices/defs/roland-varios303.js';
import { parseDt1, dt1 } from '../js/core/midi/roland.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { DEF_IDS, loadDef, getDevice } from '../js/devices/registry.js';
import { deviceFamily } from '../js/devices/families.js';

let restore;
before(() => { restore = installFakeDom(); });
after(() => restore());

const [perfO, sampleO, sysO] = def.objects, T = def._test, ctx = { deviceId: 0x10, data: {} }, M = [0, 0x1d];
const u8 = (m) => Uint8Array.from(m), of = (o, k) => o.params.find((p) => p.key === k);
let seed = 11;
const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
function mixed(o) {
  const d = o.init();
  for (const p of o.params) {
    if (p.readOnly) continue;
    const v = p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p;
    if (v.hidden) continue;
    const { min, max } = paramRange(v);
    writeParam(d, v, v.options ? v.options[rnd(v.options.length)][0] : min + rnd(max - min + 1));
  }
  return d;
}
/** An api on a demo unit. identity: what it says it is (default: this program). */
function api(obj, { identity, yes = true } = {}) {
  const sim = simulate(), sent = [], said = [], asked = [];
  const client = {
    identity: async () => { if (identity === null) throw new Error('No reply'); return identity || sim.handle(u8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]))[0]; },
    send: async (m) => { sent.push(Array.from(m)); return sim.handle(u8(m)) || []; },
    request: async (m, { collect }) => { const out = sim.handle(u8(m)) || []; if (!out.length) throw new Error('No reply'); for (const r of out) collect({ raw: u8(r) }, u8(r)); },
  };
  const a = { data: obj.init(), ctx, setData: (d) => { a.data = d; }, toast: (t) => said.push(t), confirm: async (t, q) => { asked.push(q); return yes; } };
  a.g = { client, objectData: {}, setBusy: () => {} };
  return { a, sim, sent, said, asked };
}
const act = (label) => sampleO.actions.find((x) => x.label === label);

test('registered as a sampler; every documented address has one parameter, inside its block', async () => {
  assert.ok(DEF_IDS.includes('roland-varios')); assert.equal(await loadDef('roland-varios'), def);
  assert.equal(getDevice('roland-varios').model, 'VariOS'); assert.equal(deviceFamily(getDevice('roland-varios')), 'sampler');
  for (const o of def.objects) {
    const seen = new Uint8Array(o.size);
    for (const p of o.params) for (let i = 0; i < (p.bytes || p.nibbles || 1); i++) { assert.equal(seen[p.offset + i], 0, p.key); seen[p.offset + i] = 1; }
  }
  // the addresses of a part and of a sample that the document leaves out: read, not shown, never sent
  const gaps = (o, from, n) => { const has = new Set(o.params.flatMap((p) => Array.from({ length: p.bytes || p.nibbles || 1 }, (_, i) => p.offset + i))); return Array.from({ length: n }, (_, i) => i).filter((i) => !has.has(from + i)); };
  assert.deepEqual(gaps(perfO, T.partAt(2), 0x62), [2, 0x10, 0x11, 0x12, 0x18, 0x22, 0x2c, 0x36, 0x40, 0x4a, 0x5a, 0x5d, 0x5e, 0x60, 0x61]);
  assert.deepEqual(gaps(sampleO, T.S, 0x2c), [0x28, 0x2a, 0x2b]); assert.deepEqual(gaps(sampleO, T.W, T.WAVE), []);
});

test('Get reads the performance, a sample and the system; what was read goes back as the same bytes', async () => {
  for (const o of def.objects) { const { a } = api(o); const d = await o.fetch(a); assert.equal(d.length, o.size); const { sim } = api(o); void sim; for (const p of o.params) { const v = { ...p, ...(p.dynamic?.(d, ctx) || {}) }; if (!v.hidden && v.options) assert.ok(v.options.some(([x]) => x === readParam(d, p)), p.key); } }
  const d = mixed(perfO), { a, sim } = api(perfO);
  for (const m of perfO.sendAll.build(d, ctx)) sim.handle(u8(m));
  const back = await perfO.fetch(a);
  for (const p of perfO.params) assert.equal(readParam(back, p), readParam(d, p), p.key);
  assert.equal(perfO.name(back), 'DEMO PERFORMANCE');
});

test('an effect type brings its own start values and labels; the unit is sent both', () => {
  const d = perfO.init(), type = of(perfO, 'mfxType');
  writeParam(d, type, 11);
  const m = parseDt1(u8(type.send(11, ctx, d)), M);
  assert.equal(m.data.length, 33); assert.equal(m.data[0], 11); assert.ok(m.data.some((x, i) => i && x));
  assert.equal(of(perfO, 'mfx2').dynamic(d).label, 'Delay Time');
  writeParam(d, type, 0); assert.ok(Array.from({ length: 32 }, (_, i) => of(perfO, `mfx${i + 1}`).dynamic(d).hidden).every(Boolean));
  assert.equal(effectParam('reverb', 20, 8).label, 'Feedback Time');
});

test('voices kept for the parts: never over 14; a key range never turns around', () => {
  const d = perfO.init(), r = (i) => ({ ...of(perfO, `p${i}_reserve`), ...of(perfO, `p${i}_reserve`).dynamic(d) });
  writeParam(d, r(0), 10); writeParam(d, r(1), 9); assert.equal(readParam(d, r(1)), 4); assert.equal(paramRange(r(2)).max, 0);
  writeParam(d, of(perfO, 'p0_keyLow'), 60); assert.equal(of(perfO, 'p0_keyHigh').dynamic(d).min, 60);
});

test('Send to sample: identity first, a copy read, a question, only what differs, read back, and Put back', async () => {
  const { a, sim, sent, said, asked } = api(sampleO);
  a.data = await sampleO.fetch({ ...a, data: Uint8Array.from([3]) });
  const was = a.data.slice();
  writeParam(a.data, of(sampleO, 'gain'), 6); writeParam(a.data, of(sampleO, 'tempo'), 1250000);
  await act('Send to sample').run(a);
  assert.equal(asked.length, 1); assert.match(asked[0], /Sample 004, "DEMO PAD": Level: Wave Gain, Original Tempo\. A copy/);
  assert.deepEqual(sent.map((m) => m.slice(6, 10)), [[0x20, 3, 0, 0], [0x30, 3, 0, 0]]); assert.equal(sent[1].length, 10 + 4 + 2);
  assert.match(said.at(-1), /Sent and checked/); assert.equal(sim.sounds[3][T.S], 6);
  assert.equal(act('Put back').disabled({ ...a.g }), 'Nothing was sent to this sample from here');
  a.g.objectData.sample = a.data; assert.equal(act('Put back').disabled(a.g), null);
  await act('Put back').run(a);
  assert.deepEqual(Array.from(sim.sounds[3]), Array.from(was)); assert.deepEqual(Array.from(a.data), Array.from(was));
  await act('Put back').run(a); assert.match(said.at(-1), /No copy/);
});

test('nothing goes to 20 nn when another program answers, when nothing answers, or when the answer is Cancel', async () => {
  const vsynth = [0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x53, 1, 0, 0, 0, 1, 0, 0, 0xf7];
  for (const opt of [{ identity: vsynth }, { identity: null }, { yes: false }]) {
    const { a, sent, said } = api(sampleO, opt); a.data[of(sampleO, 'gain').offset] = 9;
    await act('Send to sample').run(a);
    assert.equal(sent.length, 0); if (!('yes' in opt)) assert.match(said.at(-1), /Not sent/);
  }
  // no other way out: no live edits, no whole send, no store, and a dump sent back leaves them out
  assert.equal(sampleO.notLive, true); assert.equal(sampleO.sendAll, undefined); assert.equal(sampleO.slots.writable(0), false); assert.equal(sampleO.slots.store, undefined);
  assert.ok(sampleO.params.every((p) => !p.send)); assert.match(def.skipOnSend(u8(dt1(M, 0x10, [0x20, 1, 0, 0], [1]))), /samples/);
  assert.equal(def.skipOnSend(u8(dt1(M, 0x10, [0x10, 0, 0, 0], [1]))), null);
  // whole parameters only, at documented addresses
  const x = sampleO.init(), y = mixed(sampleO), documented = new Set(T.WRITABLE.map((p) => `${p.section === 'wave' ? 0x30 : 0x20}.${p.at}`));
  for (const m of changes(0, x, y, 0x10).messages) assert.ok(documented.has(`${m[6]}.${m[9]}`));
  assert.ok(!documented.has('32.40') && !documented.has('32.42') && !documented.has('32.44') && !documented.has('48.8'));
});

test('each program refuses the messages and files of the others', () => {
  const mine = [...perfO.sendAll.build(mixed(perfO), ctx), ...[sampleO, sysO, perfO].map((o) => o.toSyx(mixed(o), ctx))].flatMap((m) => { const out = []; let s = 0; m.forEach((x, i) => { if (x === 0xf7) { out.push(u8(m.slice(s, i + 1))); s = i + 1; } }); return out; });
  assert.ok(mine.length > 60 && mine.every((m) => def.recognise(m)));
  for (const other of [eight, three]) {
    const [setup, patch] = other.objects, theirs = [...patch.sendAll.build(patch.init(), ctx), setup.toSyx(setup.init(), ctx), ...patch.slots.store(0, 5, ctx, patch.init())].map(u8);
    assert.ok(theirs.every((m) => other.recognise(m)));
    for (const m of mine) { assert.equal(other.recognise(m), false); assert.equal(other.isOwn(m), false); for (const o of other.objects) assert.equal(o.receive(m, o.init(), ctx), null); }
    for (const m of theirs) { assert.equal(def.recognise(m), false); assert.equal(def.isOwn(m), false); for (const o of def.objects) assert.equal(o.receive?.(m, o.init(), ctx) ?? null, null); }
    for (const o of other.objects) assert.equal(o.fromSyx(mine), null);
    for (const o of def.objects) assert.equal(o.fromSyx(theirs), null);
    assert.ok(other.libraryItems(mine).every((x) => x.object === null)); assert.ok(def.libraryItems(theirs).every((x) => x.object === null));
    // a patch file of the VariOS-8 / VariOS 303 is no file of this program, and a base OS dump none of theirs
    assert.equal(other.readFile('x.p00', u8(mine.flatMap((m) => [...m]))), null); assert.equal(def.readFile, undefined);
    // the demo units keep to their model ID too
    const s = other.simulate(); for (const m of mine) assert.deepEqual(s.handle(m) || [], []);
    const b = simulate(), was = b.sounds.map((x) => x.join()).join(); for (const m of theirs) assert.deepEqual(b.handle(m) || [], []); assert.equal(b.sounds.map((x) => x.join()).join(), was);
  }
});

test('files: a performance, a sample and the system come back; a complete dump is one bank of 128 samples', async () => {
  for (const o of def.objects) { const d = mixed(o); if (o === sampleO) d[0] = 77; const m = []; let s = 0; const f = o.toSyx(d, ctx); f.forEach((x, i) => { if (x === 0xf7) { m.push(u8(f.slice(s, i + 1))); s = i + 1; } }); const back = o.fromSyx(m); for (const p of o.params) assert.equal(readParam(back, p), readParam(d, p), p.key); }
  const steps = def.fullDump, sim = simulate(), results = [];
  assert.equal(steps.length, 130); assert.equal(new Set(steps.map((s) => s.entry).filter(Boolean)).size, 1);
  for (const step of steps) { const b = step.bytes(ctx), messages = (typeof b[0] === 'number' ? [b] : b).flatMap((m) => sim.handle(u8(m))); assert.equal(messages.length, step.expect, step.label); results.push({ label: step.label, step, messages, count: messages.length }); }
  def.afterFullDump({ results, ctx });
  const items = def.libraryItems(results.flatMap((r) => r.messages.map(u8)));
  assert.equal(items.length, 130); assert.deepEqual(items.slice(0, 4).map((x) => x.name), ['', 'DEMO PERFORMANCE', 'DEMO VOICE', 'DEMO BEAT']);
});

test('Head Library: exact inside the family, valid values from any other sound', () => {
  const d = mixed(sampleO), back = sampleO.fromCommon(sampleO.toCommon(d), sampleO.init()).data;
  for (const p of T.WRITABLE) if (p.section === 'sample') assert.equal(readParam(back, p), readParam(d, p), p.key);
  const p = mixed(perfO); assert.deepEqual(Array.from(perfO.fromCommon(perfO.toCommon(p), perfO.init()).data), Array.from(p));
  const patch = eight.objects[1], r = sampleO.fromCommon(patch.toCommon(patch.init()), sampleO.init());
  assert.ok(r.report.mapped.includes('Portamento') && r.report.dropped.some((x) => /waves/.test(x)));
  const c = perfO.toCommon(p); delete c.extra; const q = perfO.fromCommon(c, perfO.init()).data;
  for (let i = 0; i < 6; i++) for (const k of ['channel', 'level', 'pan', 'fine', 'keyLow', 'keyHigh']) assert.equal(readParam(q, of(perfO, `p${i}_${k}`)), readParam(p, of(perfO, `p${i}_${k}`)), `${i} ${k}`);
});
