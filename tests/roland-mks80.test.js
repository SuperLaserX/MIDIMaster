// MKS-80 (js/devices/defs/roland-mks80*.js): settings, messages, memory records, the transfers with their acknowledgements in
// demo mode, the translator. tests/roland-mks80-emu.test.js checks the same against the unit's own OS.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../js/devices/defs/roland-mks80-data.js';
import def from '../js/devices/defs/roland-mks80.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { LoopbackTransport } from '../js/core/midi/loopback.js';
import { DeviceClient } from '../js/core/midi/device-client.js';
import { generatorOf } from '../js/devices/generic/generator.js';

const [patch, tone] = def.objects, T = (k) => M.PARAMS.find((p) => p.key === k), P = (k) => M.PATCH_PARAMS.find((p) => p.key === k);
const values = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : M.upTo(max - min + 1).map((i) => min + i); };
const at = (params, d, o) => { const x = Uint8Array.from(d); for (const [k, v] of Object.entries(o)) writeParam(x, params.find((p) => p.key === k), v); return x; };
const asList = (m) => (m == null ? [] : Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);
/** The editor's side as the module wires it: the client's queue, def.answer past it. */
function open({ slow = 10 } = {}) {
  const t = new LoopbackTransport({ sysex: '41', model: 'MKS-80' }, def), said = [], ctx = { channel: 0, loaded: new Set(), data: {} }, client = new DeviceClient(t, { minGap: 0, timeout: 1000, bytesPerSecond: 1e6 });
  client.gapAfterFn = (b) => def.gapAfter(b, ctx) / slow; // the unit's own times are checked in the emulator
  const all = []; t.on('sysex', (raw) => { all.push(raw); const a = def.answer(raw, ctx); if (a) t.send(a); });
  const g = { ctx, client, transport: t, loadedKeys: ctx.loaded, objectData: ctx.data, names: {}, setSlotName(k, b, i, n) { g.names[`${k}${i}`] = n; }, emit() {}, setObjectData(k, d) { ctx.data[k] = Uint8Array.from(d); } };
  const send = (out) => { for (const m of asList(out)) client.send(Uint8Array.from(m)).catch(() => {}); };
  return { g, t, ctx, sim: t.sim, said, all, send, api: { g, ctx, send, toast: (x) => said.push(x) } };
}

test('MKS-80 settings: 48 of a tone, 27 of a patch, every value kept through the message and the memory', () => {
  assert.equal(M.PARAMS.length, 48); assert.equal(M.PATCH_PARAMS.length, 27);
  for (const [params, init, tidy, there] of [[M.PARAMS, M.initTone, M.tidyTone, (d) => M.unpackTone(M.packTone(d))], [M.PATCH_PARAMS, M.initPatch, M.tidyPatch, (d) => M.unpackPatch(M.packPatch(d))]]) {
    const base = init(); assert.deepEqual(tidy(base), base); assert.deepEqual(there(base), base);
    for (const p of params) for (const v of values(p)) {
      const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v); assert.deepEqual(tidy(d), d, `${p.key} ${v}`); assert.deepEqual(there(d), d, `${p.key} ${v}`);
    }
  }
  assert.equal(M.packTone(M.initTone()).length, 39); assert.equal(M.packPatch(M.initPatch()).length, 23);
  assert.deepEqual(new Set(tone.layout.flatMap((c) => c.rows.flatMap((r) => r.keys))), new Set(M.PARAMS.map((p) => p.key)));
  assert.deepEqual(new Set(patch.layout.flatMap((c) => c.rows.flatMap((r) => r.keys))), new Set(M.PATCH_PARAMS.map((p) => p.key)));
  assert.ok(generatorOf(tone));
});

test('MKS-80 messages', () => {
  const ctx = { channel: 2, loaded: new Set(), data: {} }, d = M.initTone(), p = M.initPatch();
  tone.target.set(1); assert.deepEqual(tone.sendParam(T('cutoff'), 5, at(M.PARAMS, d, { cutoff: 5 }), ctx), [0xf0, 0x41, 0x36, 2, 0x20, 0x20, 1, 24, 5, 0xf7]);
  tone.target.set(2); assert.deepEqual(tone.toSyx(d, ctx).slice(0, 7), [0xf0, 0x41, 0x35, 2, 0x20, 0x20, 2]); assert.equal(tone.receive(M.toneMsg(0, 1, d), d), null, 'the other section'); tone.target.set(1);
  assert.deepEqual(patch.sendParam(P('l_glide'), 9, at(M.PATCH_PARAMS, p, { l_glide: 9 }), ctx), [[0xf0, 0x41, 0x36, 2, 0x20, 0x30, 2, 8, 9, 0xf7]]);
  const q = at(M.PATCH_PARAMS, p, { mode: 1, split: 50, u_tone: 7, l_tone: 63, l_rate: 99, u_hold: 2 }); assert.deepEqual(patch.fromSyx(patch.toSyx(q, ctx)), q);
  assert.deepEqual(patch.receive(M.iprMsg(0, 'patch', 2, 14, 33), q), at(M.PATCH_PARAMS, q, { l_rate: 33 })); assert.deepEqual(patch.receive([0xf0, 0x41, 0x34, 0, 0x20, 0x30, 2, 0, 5, 0, 0xf7], q), at(M.PATCH_PARAMS, q, { l_tone: 5 }));
  assert.equal(def.describe(M.iprMsg(0, 'tone', 2, 21, 0)), 'MKS-80 Lower VCO2 WF Noise (NIS) (channel 1)'); assert.equal(def.describe(M.rqfMsg(3)), 'MKS-80 memory request (channel 4)');
  const dat = M.datMsg(0, M.pagesOf({ tone: Array(64).fill(d), patch: Array(64).fill(p) })[0]); assert.equal(dat.length, 255); assert.ok(M.parseDat(dat)); dat[9] ^= 1; assert.equal(M.parseDat(dat), null); assert.equal(def.skipOnSend(dat), 'damaged page');
});

test('MKS-80 memory: read whole with one request, each page acknowledged', async () => {
  const x = open(), mem = x.sim.memory();
  assert.deepEqual(await patch.slots.fetch(x.api, 0, 17), mem.patch[17]); assert.deepEqual(await tone.slots.fetch(x.api, 0, 63), mem.tone[63]);
  assert.equal(x.all.filter((m) => m[2] === M.OP.dat).length, 16, 'read once'); assert.equal(x.g.names.performance1, 'DUAL 12 / 23'); assert.equal(x.g.names.performance0, 'WHOL 11');
  const items = def.libraryItems(x.all); assert.equal(items.length, 128); assert.deepEqual([items[0].label, items[127].label], ['Patch 11', 'Tone 88']); assert.deepEqual(items.filter((i) => i.object === 'patch').map((i) => i.data), mem.tone);
  // a patch chosen here: the pages follow it
  await patch.slots.play(x.api, 0, 21); assert.equal(x.sim.state.at, 21); assert.deepEqual(x.ctx.data.performance, mem.patch[21]); assert.deepEqual(x.ctx.data.patch, mem.tone[21]);
  tone.target.set(2); assert.deepEqual(await tone.fetch(x.api), mem.tone[30], 'the Lower tone is known already'); tone.target.set(1);
  await tone.slots.play(x.api, 0, 5); await x.g.client.drain(); assert.deepEqual(x.sim.state.tone[1], mem.tone[5]); assert.equal(x.sim.state.patch[3], 5); assert.equal(x.ctx.data.performance[3], 5);
  // the number of a tone in a patch takes the tone along
  x.send(patch.sendParam(P('u_tone'), 9, at(M.PATCH_PARAMS, x.ctx.data.performance, { u_tone: 9 }), x.ctx)); await x.g.client.drain(); assert.deepEqual(x.sim.state.tone[1], mem.tone[9]);
});

test('MKS-80 choosing on the panel: heard by the pages, also those not open', async () => {
  const x = open(); x.sim.handle([0xc0, 6]); const got = await patch.fetch(x.api); assert.deepEqual(got, x.sim.memory().patch[6]); assert.match(x.said[0], /Select a patch/);
  assert.deepEqual(x.ctx.data.patch, x.sim.memory().tone[6]);
  x.t.emit('sysex', Uint8Array.from(M.iprMsg(0, 'tone', 1, 24, 3))); assert.equal(x.ctx.data.patch[24], 3); x.t.emit('sysex', Uint8Array.from(M.iprMsg(0, 'patch', 2, 6, 44))); assert.equal(x.ctx.data.performance[18], 44);
  // our own message come back changes nothing
  const mine = tone.sendParam(T('cutoff'), 80, at(M.PARAMS, x.ctx.data.patch, { cutoff: 80 }), x.ctx); x.t.emit('sysex', Uint8Array.from(mine)); assert.equal(x.ctx.data.patch[24], 3);
});

test('MKS-80 storing: read, changed, written back up to its page; nothing is written after an incomplete read', async () => {
  const x = open(), mem = x.sim.memory(), d = at(M.PARAMS, M.initTone(), { cutoff: 11 }), pages = () => x.all.filter((m) => m[2] === M.OP.ack).length;
  x.send(tone.slots.store(0, 9, x.ctx, d)); assert.equal(await tone.slots.stored(x.api, 0, 9, d), true); assert.equal(pages(), 5, 'the start, three pages, the end');
  mem.tone[9] = d; assert.deepEqual(x.sim.memory(), mem); await x.g.client.drain();
  // several at once (the Head Library): one read, one write
  const p = at(M.PATCH_PARAMS, M.initPatch(), { u_tone: 3 }); const list = def.tidySend([...tone.slots.store(0, 1, x.ctx, d), ...tone.slots.store(0, 62, x.ctx, d), ...patch.slots.store(0, 20, x.ctx, p)].map((m) => Uint8Array.from(m)), x.ctx); assert.equal(list.length, 2);
  x.send(list); await patch.slots.stored(x.api); mem.tone[1] = mem.tone[62] = d; mem.patch[20] = p; assert.deepEqual(x.sim.memory(), mem); await x.g.client.drain();
  // two after another, the second while the first is under way
  x.send(tone.slots.store(0, 0, x.ctx, d)); const first = tone.slots.stored(x.api); await new Promise((r) => { const off = x.t.on('sysex', (m) => { if (m[2] === M.OP.ack) { off(); r(); } }); });
  x.send(patch.slots.store(0, 0, x.ctx, p)); await first; await patch.slots.stored(x.api); mem.tone[0] = d; mem.patch[0] = p; assert.deepEqual(x.sim.memory(), mem); await x.g.client.drain();
  // protect on
  x.sim.state.protect = true; x.send(tone.slots.store(0, 5, x.ctx, d)); await assert.rejects(() => tone.slots.stored(x.api), /Protect switch to OFF/); x.sim.state.protect = false; assert.deepEqual(x.sim.memory(), mem); await x.g.client.drain();
  // a page damaged on the way
  const handle = x.sim.handle; let n = 0; x.sim.handle = (b) => (handle(b) || []).map((m) => (m[2] === M.OP.dat && ++n === 4 ? m.map((v, i) => (i === 40 ? v ^ 1 : v)) : m));
  x.send(tone.slots.store(0, 5, x.ctx, d)); await assert.rejects(() => tone.slots.stored(x.api), /Nothing was written/); await x.g.client.drain(); assert.deepEqual(x.sim.memory(), mem); assert.equal(x.sim.state.loading, null, 'the load was ended');
});

test('MKS-80 reading: what a unit on MIDI Function I or II does is said', async () => {
  const x = open(); x.sim.handle = (b) => [Array.from(b)]; await assert.rejects(() => patch.slots.fetch(x.api, 0, 0), /sent the request back.*MIDI Function to III/);
  const y = open(); y.sim.handle = () => []; await assert.rejects(() => patch.slots.fetch(y.api, 0, 0), /MIDI Function to III/);
});

test('MKS-80 whole dump back: framed again, asked first', () => {
  const x = open(), pages = M.pagesOf(x.sim.memory()).map((b) => Uint8Array.from(M.datMsg(5, b))), msgs = [M.eofMsg(5), ...pages].map((m) => Uint8Array.from(m)), kept = msgs.filter((m) => !def.skipOnSend(m)).flatMap((m) => def.rewriteOnSend(m, x.ctx)), out = def.tidySend(kept, x.ctx);
  assert.equal(out.length, 18); assert.deepEqual([out[0][2], out[17][2], out[3][3]], [M.OP.wsf, M.OP.eof, 0]); assert.match(def.sendQuestion(out), /all 64 patches and 64 tones/); assert.match(def.sendQuestion(out.slice(0, 3)), /11 to 18/); assert.equal(def.sendQuestion([M.toneMsg(0, 1, M.initTone())]), null);
  const w = def.awaitOnSend(out[0], x.ctx); assert.ok(w.answer(M.ackMsg(0)) && w.ok(M.ackMsg(0)) && !w.answer(M.wsfMsg(0))); assert.equal(def.answer(Uint8Array.from(M.ackMsg(0)), x.ctx), null, 'the sender waits for it, not the store');
  def.awaitOnSend(out[17], x.ctx).ok(M.ackMsg(0));
});

test('MKS-80 translator: itself exactly, other synths by meaning', () => {
  const d = M.makeTone({ wave1: 1, pw: 60, pwm: 30, range1: 48, range2: 67, tune: 43, wave2: 2, sync: 2, mixer: 30, xmod: 20, cutoff: 71, reso: 20, vcfEnv: 50, vcfPolarity: 0, a1: 5, d1: 50, s1: 64, r1: 33, a2: 7, d2: 9, s2: 80, r2: 41, lfoRate: 80, lfoWave: 1, vcoLfo: 9, level: 66, dynLevel: 40, eg2Dyn: 1 });
  const c = M.toCommon(d); assert.deepEqual(M.fromCommon(c, M.initTone()).data, d);
  const e = M.fromCommon({ ...c, extra: undefined }, M.initTone()).data;
  for (const k of ['wave1', 'pw', 'pwm', 'range1', 'range2', 'tune', 'wave2', 'sync', 'mixer', 'xmod', 'cutoff', 'reso', 'vcfEnv', 'vcfPolarity', 'a1', 'd1', 's1', 'r1', 'a2', 'd2', 's2', 'r2', 'lfoRate', 'lfoWave', 'vcoLfo', 'level', 'dynLevel', 'eg2Dyn']) assert.equal(readParam(e, T(k)), readParam(d, T(k)), k);
  const r = M.fromCommon({ model: 1, kind: 'patch', osc: [{ wave: 'supersaw', coarse: 0 }, { wave: 'noise', level: 0.5 }, { wave: 'saw', coarse: 7 }], filter: { type: 'hpf', cutoff: 1 }, effects: { delay: { type: 'Echo', level: 0.5 } } }, M.initTone());
  assert.equal(readParam(r.data, T('wave2')), 0, 'noise in VCO-2'); assert.ok(r.report.approximated.some((s) => /supersaw/.test(s)) && r.report.dropped.some((s) => /Echo/.test(s)) && r.report.dropped.some((s) => /1 more oscillator/.test(s)));
  const p = at(M.PATCH_PARAMS, M.initPatch(), { mode: 2, u_tone: 40 }); assert.deepEqual(patch.fromCommon(patch.toCommon(p), patch.init()).data, p);
});
