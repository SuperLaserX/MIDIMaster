// Red Sound eleVAta (js/devices/defs/redsound-elevata*.js): settings, messages, the memory as one set, the translator.
// tests/redsound-elevata-emu.test.js checks the same against the unit's own OS.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { dumpSteps, soundWord, multiWord } from '../js/devices/defs/redsound-elevata.js';
import * as M from '../js/devices/defs/redsound-elevata-memory.js';
import { SOUND_PARAMS, MULTI_PARAMS, GLOBAL_PARAMS, detune, detuneFor } from '../js/devices/defs/redsound-elevata-data.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { generatorOf, sendMode } from '../js/devices/generic/generator.js';

const [program, multi, global] = def.objects, P = (k) => SOUND_PARAMS.find((p) => p.key === k);
const set = (d, o) => { for (const [k, v] of Object.entries(o)) writeParam(d, P(k), v); return d; };
/** An open device in demo mode, with what its pages sent. */
function open(sim = def.simulate()) {
  const on = new Set(), sent = [], said = [];
  const g = { ctx: { channel: 0, loaded: new Set() }, objectData: {}, emit() {}, setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); }, transport: { sim, on: (_t, f) => { on.add(f); return () => on.delete(f); }, _reply: (m, ms) => setTimeout(() => [...on].forEach((f) => f(m)), ms / 50) } };
  g.loadedKeys = g.ctx.loaded;
  const send = (list) => { for (const m of list) { sent.push(m); sim.handle(Uint8Array.from(m)); } };
  return { g, sim, sent, said, send, api: { g, get ctx() { return g.ctx; }, data: program.init(), setData(d) { this.data = d; }, send, toast: (t) => said.push(t), confirm: async () => true, form: async () => ({ n: '3' }), refresh() {} } };
}
const act = (obj, label) => obj.actions.find((a) => a.label === label);

test('eleVAta settings: every value kept and in its own place, start contents in range', () => {
  for (const [list, init, tidy] of [[SOUND_PARAMS, M.initSound, M.tidySound], [MULTI_PARAMS, M.initMulti, M.tidyMulti], [GLOBAL_PARAMS, M.initGlobal, M.tidyGlobal]]) {
    const base = init(); if (list === MULTI_PARAMS) for (let n = 0; n < 8; n++) base[n * 8 + 1] = 0;
    assert.deepEqual(tidy(base), base);
    assert.equal(new Set(list.map((p) => p.key)).size, list.length);
    for (const p of list) {
      const { min, max } = paramRange(p), values = p.options ? p.options.map(([v]) => v) : Array.from({ length: max - min + 1 }, (_, i) => min + i);
      for (const v of values) {
        const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`);
        if (p.dynamic?.(d)?.hidden) continue;
        if (list === GLOBAL_PARAMS && ['arpRate', 'arpClock'].includes(p.key)) continue;
        assert.deepEqual(tidy(d), d, `${p.key} ${v}`);
        for (const q of list) if (q !== p && !q.dynamic) assert.equal(readParam(d, q), readParam(base, q), `${p.key} moves ${q.key}`);
      }
    }
  }
  // every byte of a sound has a setting, but the one the unit does not use and those of the channel
  const seen = new Set(SOUND_PARAMS.map((p) => p.offset)); assert.deepEqual([...Array(71).keys()].filter((i) => !seen.has(i)), [0x2e, 0x46]);
  assert.ok(generatorOf(program)); assert.equal(sendMode(program), 'auto');
  assert.deepEqual([detune(0), detune(64), detune(127), detuneFor(0), detuneFor(200), detuneFor(-200)], [-181, 0, 181, detuneFor(0), 127, 0]); assert.equal(detune(detuneFor(0)), 0);
});

test('eleVAta messages: taken apart and put together, nothing broken taken', () => {
  const d = program.init(), m = program.toSyx(d);
  assert.deepEqual([m.length, ...m.slice(0, 8)], [135, 0xf0, 0, 0x20, 0x3b, 2, 2, 3, 8]); assert.deepEqual(program.fromSyx([m]).slice(0, 63), d.slice(0, 63));
  assert.equal(multi.toSyx(multi.init()).length, 184); assert.deepEqual(multi.fromSyx([multi.toSyx(multi.init())]), multi.init());
  for (const bad of [m.slice(0, -2), Uint8Array.from(m, (v, i) => (i === 9 ? 16 : v)), Uint8Array.from(m, (v, i) => (i === 7 ? 9 : v)), Uint8Array.from(m, (v, i) => (i === 6 ? 6 : v))]) assert.ok(!def.recognise(bad));
  const all = def.simulate().panel('all'); assert.equal(all.length, 209); assert.equal(all.reduce((n, x) => n + x.length, 0), 34392, 'as the unit\'s own dump');
  assert.equal(def.describe(all[80]), 'eleVAta PROG* 1'); assert.equal(def.describe(all[0]), 'eleVAta MULT 11');
  const items = def.libraryItems(all); assert.equal(items.length, 208); assert.deepEqual([items[0].object, items[207].label], ['multi', 'PROG* 128']);
});

test('eleVAta sends from the Branch Library: stored places only as the complete set', () => {
  const all = def.simulate().panel('all'), ctx = { channel: 0, loaded: new Set() }, m = multi.toSyx(multi.init()), s = program.toSyx(program.init());
  assert.deepEqual(def.tidySend(all.slice(0, 208), ctx), []); assert.deepEqual(def.tidySend([all[208]], ctx), []);
  assert.equal(def.sendQuestion(all.slice(1), ctx), null); assert.match(def.sendQuestion(all, ctx), /all 128 programs, all 80 multis/);
  const mixed = [...all].reverse(); assert.deepEqual(def.tidySend(mixed, ctx), all, 'in the order that starts the writing last');
  assert.equal(def.tidySend([s], ctx).length, 1); assert.equal(def.tidySend([m], ctx).length, 19, 'a multi with its programs');
  assert.equal(def.tidySend([M.soundMessage(program.init(), 0), m], ctx).length, 2, 'the unit\'s own multi dump brings its sounds');
  assert.equal(def.skipOnSend(m), null); assert.ok(def.skipOnSend(Uint8Array.from([...m.slice(0, 20), 0xf7])));
});

test('eleVAta memory: read once, a Store waits, Send changes writes the whole of it', async () => {
  const x = open(), d = set(program.init(), { freq: 11 }), before = x.sim.state.mem.progs.slice();
  assert.deepEqual(await program.slots.fetch(x.api, 1, 5), before.slice(69 * 71, 70 * 71)); assert.ok(x.said[0].includes(dumpSteps('all')));
  assert.equal(program.slots.names(0, x.g.ctx)[7], soundWord(before.slice(7 * 71, 8 * 71)));
  assert.match(program.slots.storeQuestion(0, 9, x.g.ctx, d), /PROG\* 10.*Send changes/);
  assert.equal(program.slots.store(0, 9, x.g.ctx, d), null); assert.match(program.slots.names(0, x.g.ctx)[9], /not sent/); assert.equal(x.sent.length, 0);
  const md = multi.init(); md[2] = 9; multi.slots.store(1, 3, x.g.ctx, md); assert.equal(multi.slots.slotLabel(1, 3), 'MULT 78');
  assert.ok(act(program, 'Send changes').available(x.g)); assert.ok(await act(program, 'Send changes').run(x.api));
  const want = before.slice(); want.set(d, 9 * 71); assert.deepEqual(x.sim.state.mem.progs, want); assert.deepEqual(x.sim.state.mem.multis.slice(67 * 88, 68 * 88), md);
  assert.equal(x.sent.length, 209); assert.ok(!act(program, 'Send changes').available(x.g));
});

test('eleVAta global settings: only with the memory; a stopped dump changes nothing', async () => {
  const x = open(), d = global.init(); writeParam(d, GLOBAL_PARAMS.find((p) => p.key === 'master'), 4); x.api.data = d;
  assert.ok(await act(global, 'Send with the memory').run(x.api)); assert.equal(x.sim.state.mem.global[3], 4); assert.equal(x.g.objectData.global[3], 4);
  x.api.confirm = async () => false; assert.equal(await act(global, 'Send with the memory').run(x.api), false); assert.equal(M.waitingOf(def._test.stateOf(x.g)).length, 0);
  const y = open(), all = y.sim.panel('all'); y.sim.panel = () => [...all.slice(0, 50), ...all.slice(51)];
  await assert.rejects(() => def._test.listen(y.api), /incomplete/); assert.equal(def._test.stateOf(y.g).copy, null);
});

test('eleVAta Keep on the unit: the place, then the sound, then SAVE', async () => {
  const x = open(); x.api.data = set(program.init(), { freq: 9, level: 5 });
  assert.ok(await act(program, 'Keep on the unit').run(x.api));
  assert.deepEqual(x.sent.slice(0, 2), [[0xb0, 32, 0], [0xc0, 3]]); assert.equal(x.sent[2][6], 3); assert.deepEqual(x.sent[3], [0xb0, 7, 5]); assert.match(x.said[0], /press SAVE/);
  const y = open(); y.api.data = multi.init(); assert.ok(await act(multi, 'Keep on the unit').run(y.api)); assert.deepEqual(y.sent[0], [0xc0, 13], 'MULT 14');
});

test('eleVAta multi: a program change goes to a channel of its own, never the unit\'s', () => {
  const d = multi.init(); d[0x42] = 0x85;
  for (const master of [0, 3, 15]) {
    const out = M.loadMulti(d, master), pcs = out.filter((m) => (m[0] & 0xf0) === 0xc0).map((m) => m[0] & 15);
    assert.equal(new Set(pcs).size, 8); assert.ok(!pcs.includes(master)); assert.deepEqual(out.at(-1), M.multiMessage(d)); assert.deepEqual(out[6], [0xb0 | pcs[2], 32, 1]);
  }
  assert.equal(multiWord(d).split(', ')[2], '6'); assert.ok(multi.multi.on(0, d)); d[1] = 0; assert.ok(!multi.multi.on(0, d));
  assert.equal(M.parse(multi.sendParam(MULTI_PARAMS.find((p) => p.key === 'level1'), 3, d, { channel: 0 })).type, 1);
});

test('eleVAta knobs: its controllers move the page, on its channel only', () => {
  const d = set(program.init(), { lfoSync1: 1 });
  assert.equal(readParam(program.receive([0xb0, 35, 9], d, { channel: 0 }), P('freq')), 9); assert.equal(program.receive([0xb1, 35, 9], d, { channel: 0 }), null); assert.equal(program.receive([0xb0, 1, 9], d, { channel: 0 }), null);
  const e = program.receive([0xb0, 51, 5], d, { channel: 0 }); assert.deepEqual([readParam(e, P('lfoSync1')), readParam(e, P('lfoSpeed1'))], [1, 5]);
  assert.equal(readParam(program.receive([0xb0, 58, 15], d, { channel: 0 }), P('lfoRate2')), 15);
});

test('eleVAta factory sounds: none in the editor, read from a firmware file by their form', async () => {
  const { fw } = def._test, x = open(); assert.equal(fw.tables(), null); await assert.rejects(() => program.slots.fetch(x.api, 2, 0), /does not send its factory/);
  const image = new Uint8Array(131072).fill(0xff), at = 0x4321;
  for (let i = 0; i < 128; i++) { const d = set(program.init(), { freq: i, res: i >> 1 }); image.set(d.slice(0, 63), at + 63 * i); image.set(d.slice(63), at + 8064 + 8 * i); }
  const t = await fw.read([{ name: 'eprom.bin', bytes: image }]); fw.use(t);
  assert.equal(readParam(await program.slots.fetch(x.api, 3, 3), P('freq')), 67); fw.use(null);
  await assert.rejects(() => fw.read([{ name: 'x.bin', bytes: new Uint8Array(131072) }]), /no eleVAta/);
});

test('eleVAta translator: itself exactly; another synth\'s sound', () => {
  const d = set(program.init(), { wave1: 120, pw1: 40, pitch2: 7, detune2: 90, mix: 80, freq: 71, envMod: -20, lfoWave1: 5, vel1: 9, type: 2, pitchMod1: 20, trem: 12 });
  const c = program.toCommon(d); assert.deepEqual(program.fromCommon(c, program.init()).data, d);
  const e = program.fromCommon({ ...c, extra: undefined }, program.init()).data;
  for (const k of ['pw1', 'pitch2', 'type', 'freq', 'res', 'envMod', 'a1', 's1', 'r2', 'lfoWave1', 'lfoSpeed1', 'level', 'vel1', 'pitchMod1', 'pitchSrc1', 'trem']) assert.ok(Math.abs(readParam(e, P(k)) - readParam(d, P(k))) <= 1, `${k} ${readParam(e, P(k))} ${readParam(d, P(k))}`);
  assert.ok(Math.abs(readParam(e, P('mix')) - 80) < 3); assert.ok(Math.abs(readParam(e, P('detune2')) - 90) < 2);
  const r = program.fromCommon({ model: 1, kind: 'patch', name: 'X', osc: [{ wave: 'supersaw', coarse: 0, sync: true }, { wave: 'noise' }], filter: { type: 'hpf', cutoff: 1, slope: 24 }, effects: { delay: { type: 'Echo', level: 1 } } }, program.init());
  assert.deepEqual(M.tidySound(r.data), r.data); assert.equal(readParam(r.data, P('src1')), 4); assert.equal(readParam(r.data, P('oscMode')), 2); assert.equal(readParam(r.data, P('type')), 3);
  assert.ok(r.report.approximated.some((s) => /supersaw/.test(s)) && r.report.dropped.some((s) => /Echo/.test(s)));
  const p = multi.init(); assert.deepEqual(multi.fromCommon(multi.toCommon(p), multi.init()).data, p);
});
