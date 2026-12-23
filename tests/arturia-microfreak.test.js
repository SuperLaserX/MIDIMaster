// Arturia MicroFreak: messages, parameters, the demo unit, dumps, wavetables and translator. The unit's own program:
// arturia-microfreak-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { applyCc } from '../js/devices/defs/arturia-microfreak.js';
import * as X from '../js/devices/defs/arturia-microfreak-codec.js';
import * as P from '../js/devices/defs/arturia-microfreak-params.js';
import { presetToCommon, presetFromCommon } from '../js/devices/defs/arturia-microfreak-translate.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';
import { wavetableHook, fitTable } from '../js/core/wavetable/hook.js';
import { generate } from '../js/core/wavetable/generate.js';

const obj = (k) => def.objects.find((o) => o.key === k);
const same = (a, b, what) => assert.deepEqual(Array.from(a), Array.from(b), what);
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);

/** The demo unit behind a client; lose(raw, n) -> true drops message n. */
function demo(lose = () => false) {
  const sim = def.simulate();
  let n = 0;
  let item = null;
  const heard = new Set();
  const send = (raw) => {
    if (lose(raw, n++)) return [];
    const out = (sim.handle(Uint8Array.from(raw)) || []).map((r) => Uint8Array.from(r));
    for (const r of out) queueMicrotask(() => { for (const f of heard) f(r); item?.(r); });
    return out;
  };
  const client = {
    hold: null, sendNow: send,
    send: async (b) => { send(b); },
    request: (bytes, { match, collect, complete }) => new Promise((resolve, reject) => {
      if (client.hold) { reject(new Error(client.hold)); return; }
      const got = [];
      let timer = null;
      const arm = () => { clearTimeout(timer); timer = setTimeout(() => { item = null; reject(new Error('timeout')); }, 40); };
      const done = (r) => { clearTimeout(timer); item = null; resolve(r); };
      item = (raw) => { if (collect?.(null, raw)) { got.push(raw); if (complete(got)) done({ messages: got }); else arm(); } else if (match?.(null, raw)) done({ raw }); };
      arm(); send(bytes);
    }),
  };
  const names = {};
  const errors = [];
  const g = {
    connected: true, objectData: {}, names, slotNames: names, client, can: () => true, setBusy() {}, error: (e) => errors.push(e),
    setSlotName: (k, b, i, name) => { (names[k] ??= new Map()).set(`${b}:${i}`, name); },
    transport: { on: (ev, f) => { if (ev === 'sysex') heard.add(f); return () => heard.delete(f); } },
  };
  const ctx = { channel: 0, data: g.objectData, loaded: new Set(), names };
  g.ctx = ctx;
  def.status(g);
  const api = { g, ctx, data: X.initPreset(), send: (o) => list(o).forEach(send), setData(d) { this.data = d; } };
  return { sim, g, api, ctx, send: (o) => list(o).forEach(send), errors };
}

test('every byte of a preset has a parameter or is fixed text', () => {
  const init = X.initPreset();
  const used = new Set(P.PRESET.flatMap((p) => Array.from({ length: p.size || 1 }, (_, i) => p.offset + i)));
  for (let p = 0; p < 2; p++) for (let s = 0; s < 64; s++) for (let i = 0; i < 14; i++) used.add(X.patternAt(p) + 16 * s + i);
  for (const p of X.PARAMS) if (P.targetName(p.id)) { /* named */ assert.ok(P.PRESET.some((q) => q.id === p.id) || p.id === 0x605, p.key); }
  assert.equal(new Set(P.PRESET.map((p) => p.key)).size, P.PRESET.length);
  assert.ok(used.size > 2000);
  same(init, X.normalise(init.slice(0, 32), init.slice(32)));
});

test('every value has a text and is read back as set', () => {
  for (const [params, make] of [[P.PRESET, X.initPreset], [P.SETTING_PARAMS, P.initSettings]]) {
    for (const p of params) {
      if (p.hidden || /^q1s|^q0s([4-9]|\d\d)/.test(p.key)) continue;
      const d = make();
      const v = { ...p, ...(p.dynamic?.(d, {}) ?? {}), hidden: false };
      const all = v.options ? v.options.map((o) => o[0]) : Array.from({ length: Math.min(300, v.max - v.min + 1) }, (_, i, n = Math.min(300, v.max - v.min + 1)) => Math.round(v.min + (i * (v.max - v.min)) / Math.max(1, n - 1)));
      for (const x of all) {
        writeParam(d, v, x);
        assert.equal(readParam(d, v), x, `${p.key} ${p.label} ${x}`);
        const t = formatParam({ ...p, ...(p.dynamic?.(d, {}) ?? {}), hidden: false }, x);
        assert.ok(t && !/undefined|NaN/.test(t), `${p.key} ${x}: ${t}`);
      }
    }
  }
});

test('a live change keeps the step: every step of every list travels in seven-bit bytes', () => {
  const d = X.initPreset();
  for (const id of P.LIVE) {
    const n = X.PARAM.get(id).type;
    if (!(n > 0 && n < 128)) continue;
    for (let i = 0; i <= n; i++) { X.putValue(d, id, X.rawOf(i, n)); const v = P.liveOf(d, id); assert.ok(!(v & 0x8080), `${id}`); assert.equal(X.stepOf(v, n), i, `${id.toString(16)} step ${i}`); }
  }
  X.putValue(d, 9, (100 << 8) | 200); assert.equal(P.liveOf(d, 9) >> 8, 100);
  X.putValue(d, 0xa00, -500); assert.equal(P.liveOf(d, 0xa00), null);
});

test('presets: read, play, edit, store, names, an empty place', async () => {
  const { sim, api, send, ctx } = demo();
  const p = obj('preset');
  const d = await p.slots.fetch(api, 2, 44);
  assert.equal(sim.state.number, 300); same(d.subarray(6), sim.state.preset(300).subarray(6));
  assert.equal(await p.slots.fetchName(api, 2, 44), p.name(d));
  const cut = P.PRESET.find((q) => q.id === 0x101); writeParam(d, cut, 0x1234); send(p.sendParam(cut, 0x1234, d, ctx));
  assert.equal(X.valueOf(sim.state.live, 0x101), 0x1234);
  assert.equal(p.sendParam(P.PRESET.find((q) => q.key === 'q0s3n0'), 60, d, ctx), null, 'patterns only with Store');
  p.setName(d, 'New name'); send(p.slots.store(3, 127, ctx, d));
  same(sim.state.preset(511).subarray(6), d.subarray(6));
  assert.equal(await p.slots.fetchName(api, 3, 127), 'New name');
  same(p.fromSyx([...p.toSyx(d, ctx)].map((m) => Uint8Array.from(m))).subarray(6), d.subarray(6));
  api.data = X.initPreset();
  const now = await p.fetch(api);
  for (const id of P.LIVE) assert.equal(X.valueOf(now, id), X.valueOf(sim.state.live, id));
  sim.state.preset(9)[3] = 0x80;
  assert.equal(await p.slots.fetchName(api, 0, 9), '(empty)');
  same((await p.slots.fetch(api, 0, 9)).subarray(32), X.initPreset().subarray(32));
  clearTimeout(def._link.timer);
});

test('a lost block: the read starts again; a store is read back and written again', async () => {
  let drop = 30;
  const { sim, api, g, send, ctx } = demo((raw, n) => n === drop);
  const p = obj('preset');
  const d = await p.slots.fetch(api, 0, 5);
  same(d.subarray(6), sim.state.preset(5).subarray(6));
  X.putValue(d, 0x101, 77);
  let count = 0; const lossy = (raw) => count++ === 60;
  const msgs = p.slots.store(0, 6, ctx, d);
  for (const m of msgs) if (!lossy(m)) send(m);
  await new Promise((r) => setTimeout(r, 5));
  assert.notDeepEqual(Array.from(sim.state.preset(6).subarray(32)), Array.from(d.subarray(32)), 'the unit did not notice');
  clearTimeout(def._link.timer);
  await def._check();
  same(sim.state.preset(6).subarray(32), d.subarray(32));
  drop = -1;
  assert.equal(def._link.pending.size, 0); assert.ok(g.connected);
});

test('settings: read, changed; knobs of the unit are followed', async () => {
  const { sim, api, send, ctx } = demo();
  const s = obj('global');
  sim.state.settings[0x24] = 0;
  const d = await s.fetch(api);
  assert.equal(d[0x24], 0);
  for (const p of P.SETTING_PARAMS) { const v = p.options ? p.options.at(-1)[0] : p.max; d[p.offset] = v; send(s.sendParam(p, v, d, ctx)); assert.equal(sim.state.settings[p.offset], v); }
  same(s.fromSyx(s.toSyx(d, ctx).map((m) => Uint8Array.from(m))), d);
  const x = X.initPreset(); assert.ok(applyCc(x, 23, 127)); assert.equal(X.valueOf(x, 0x101), 0x7fff); assert.equal(applyCc(x, 7, 1), false);
});

test('complete dump: every step answered, saved in the form the unit takes back, gaps read again', async () => {
  const { sim, g, ctx, send, errors } = demo();
  sim.state.preset(1)[3] = 0x80; // an empty place
  const steps = def.fullDump.filter((s) => s.preset === undefined || s.preset < 3 || s.preset === 511);
  const results = steps.map((s) => {
    let messages = s.bytes(ctx).flatMap((b) => sim.handle(Uint8Array.from(b)) || []).map((m) => Uint8Array.from(m));
    assert.ok(messages.every((m) => s.accept(m))); assert.equal(messages.length, s.expect, s.label);
    if (s.preset === 2) messages = messages.filter((_, i) => i !== 50);
    if (s.wave === 3) messages = messages.filter((_, i) => i !== 200);
    return { label: s.label, step: s, messages, count: messages.length };
  });
  g.client.hold = 'dump';
  await def.afterFullDump({ g, results, client: g.client });
  assert.equal(g.client.hold, 'dump'); assert.equal(errors.length, 0);
  const empty = results.find((r) => r.step.preset === 1); assert.equal(empty.count, 0); assert.ok(empty.step.silentOk);
  const items = def.libraryItems(results.flatMap((r) => r.messages), ctx);
  same(items.map((i) => i.object ?? 'wave'), ['preset', 'preset', 'preset', ...Array(16).fill('wave'), 'global']);
  for (const [k, n] of [[0, 0], [1, 2], [2, 511]]) same(items[k].data.subarray(6), sim.state.preset(n).subarray(6), `preset ${n}`);
  const { sim: other } = demo();
  for (const m of results.flatMap((r) => r.messages)) other.handle(m);
  same(other.state.preset(2).subarray(6), sim.state.preset(2).subarray(6)); same(other.state.waves[3], sim.state.waves[3]);
  for (const m of results.flatMap((r) => r.messages)) { assert.ok(def.recognise(m)); assert.ok(def.describe(m)); assert.ok(def.libraryItems); }
  assert.equal(new Set(items.map((i) => i.key)).size, items.length);
  assert.ok(send);
});

test('wavetables: names, send, read, file', async () => {
  const hook = wavetableHook(def);
  const { sim, g } = demo();
  const t = fitTable({ name: 'My table', frameLength: 256, frames: generate('harmonics', { from: 1, to: 30 }, { frames: 32, frameLength: 256 }) }, hook).table;
  await hook.send(g, t, 4);
  assert.equal(sim.state.names[4], 'My table');
  const r = await hook.read(g, 4);
  assert.equal(r.frames.length, 32); assert.equal(r.name, 'My table');
  r.frames.forEach((f, i) => f.forEach((v, k) => assert.ok(Math.abs(v - t.frames[i][k]) < 1 / 16384)));
  const [again] = hook.files[0].read(hook.files[0].write(r, { slot: 4 }).buffer);
  again.frames.forEach((f, i) => same(f, r.frames[i]));
});

test('sample names and marks', async () => {
  const { sim, api, g } = demo();
  const p = obj('preset');
  await p.actions.find((a) => a.label === 'Read sample names').run(api);
  assert.equal(g.slotNames.sample.get('0:0'), 'Kick_Deep'); assert.equal(g.slotNames.sample.get('0:100'), '(empty)');
  const d = X.initPreset(); const q = P.PRESET.find((x) => x.id === 9); writeParam(d, q, 3);
  assert.equal(X.valueOf(d, 0x70b), 0x1003); assert.equal(readParam(d, q), 3); assert.equal(q.after(d, 3), null); assert.ok(q.after(d, 100));
  await p.actions.find((a) => a.label === 'Read wavetable names').run(api);
  assert.equal(g.slotNames.waveuser.get('0:2'), sim.state.names[2]);
});

test('links: DIN carries changes only', () => {
  const usb = def.link({ input: 'Arturia MicroFreak', output: 'Arturia MicroFreak' }); const din = def.link({ input: 'X', output: 'X' });
  assert.ok(usb.can.includes('reply') && usb.gap === 8); assert.ok(!din.can.includes('reply') && din.gap === undefined);
});

test('translator: exact between MicroFreaks, the shared model otherwise', () => {
  const { sim } = demo();
  for (let n = 0; n < 44; n++) {
    const d = sim.state.preset(n);
    same(presetFromCommon(presetToCommon(d)).data, d);
    const c = JSON.parse(JSON.stringify(presetToCommon(d))); delete c.extra;
    const r = presetFromCommon(c).data;
    for (const id of [0x101, 0x102, 0x502, 0x601, 0x603, 0xd01, 0xd02, 0xa02]) assert.ok(Math.abs(((X.valueOf(r, id) << 16) >> 16) - ((X.valueOf(d, id) << 16) >> 16)) <= 1, `${n} ${id.toString(16)}`);
  }
});
