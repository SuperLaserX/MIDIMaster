// Korg DW-6000 (js/devices/defs/korg-dw6000*.js, on korg-dw8000-def.js): settings, messages, programs, files, the translator.
// tests/korg-dw6000-emu.test.js checks the same against the unit's own system program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/korg-dw6000.js';
import dw8 from '../js/devices/defs/korg-dw8000.js';
import { PARAMS, M, BY_KEY, initProgram, tidy, fnOf } from '../js/devices/defs/korg-dw6000-params.js';
import { readParam, writeParam, paramRange, paramBits } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';

const set = (d, o) => { for (const [k, v] of Object.entries(o)) writeParam(d, BY_KEY.get(k), v); return d; }, get = (d, k) => readParam(d, BY_KEY.get(k));
const [program] = def.objects, u8 = (m) => Uint8Array.from(m);
function open() {
  const sim = def.simulate(), data = {}, fresh = () => ({ channel: 0, names: {}, data }), said = [];
  const send = (out) => { let r = []; for (const m of Array.isArray(out[0]) ? out : [out]) r = sim.handle(u8(m)) ?? r; return r; };
  return { sim, said, get ctx() { return fresh(); }, api: { get ctx() { return fresh(); }, g: { get ctx() { return fresh(); } }, send, toast: (t) => said.push(t), request: async (b, match, decode) => { const r = send(b).find(match); assert.ok(r); return decode(r); } } };
}

test('the 35 settings: every value in its own bits, the panel numbers', () => {
  assert.equal(PARAMS.length, 35); assert.equal(BY_KEY.size, 35);
  const bits = new Set(); for (const p of PARAMS) for (let b = 0; b < paramBits(p); b++) { const at = `${p.offset}.${p.shift + b}`; assert.ok(!bits.has(at), at); bits.add(at); }
  const base = initProgram(); assert.deepEqual(tidy(base), base);
  for (const p of PARAMS) { const { min, max } = paramRange(p); for (let v = min; v <= max; v++) { const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v); assert.deepEqual(tidy(d), d); } }
  const has = (k, n) => assert.ok(BY_KEY.get(k).help.endsWith(`Panel: ${n}.`), k);
  has('oct1', 11); has('noise', 26); has('chorus', 36); has('ar', 56); has('porta', 73);
  const wild = tidy(new Uint8Array(26).fill(127)); assert.deepEqual([get(wild, 'oct1'), get(wild, 'interval'), get(wild, 'detune'), get(wild, 'assign'), get(wild, 'bendOsc')], [0, 0, 6, 0, 12], 'nothing the panel cannot set');
  assert.ok(generatorOf(program));
});

test('messages: no channel in them, packed bytes whole, no write outside the 64 programs', () => {
  const ctx = { channel: 4 }, d = initProgram(), m = program.toSyx(d, ctx);
  assert.deepEqual([m.length, ...m.slice(0, 5)], [32, 0xf0, 0x42, 0x30, 4, 0x40]); assert.deepEqual(program.fromSyx([u8(m)]), d);
  set(d, { oct1: 2, ar: 9 }); assert.deepEqual(program.sendParam(BY_KEY.get('ar'), 9, d, ctx), [0xf0, 0x42, 0x30, 4, 0x41, 19, 0x49, 0xf7]);
  assert.equal(def.describe(u8(M.value(ctx, 19, 0x49))), 'OSC 1 Octave = 2, VCA EG Release = 9'); assert.deepEqual(program.slots.recall(0, 9, ctx), [0xc4, 9]);
  for (const n of [64, -1, NaN]) assert.throws(() => M.write(ctx, n));
  assert.match(def.skipOnSend(u8([0xf0, 0x42, 0x30, 4, 0x11, 64, 0xf7])), /outside/);
  assert.ok(def.recognise(u8(m)) && !dw8.recognise(u8(m))); assert.ok(!def.recognise(u8(dw8.objects[0].toSyx(dw8.objects[0].init(), {}))));
});

test('reading, storing, the WRITE switch, Read names, a complete dump and back', async () => {
  const x = open(), s = x.sim.state, { slots } = program, keep = s.programs.map((d) => d.slice()), names = [];
  assert.deepEqual(await slots.fetch(x.api, 0, 12), keep[12]);
  const d = set(initProgram(), { cutoff: 7, wave1: 4 }); x.api.send(slots.store(0, 20, x.ctx, d)); assert.deepEqual(s.programs[20], d); assert.ok(await slots.stored(x.api, 0, 20, d));
  s.protect = true; x.api.send(slots.store(0, 21, x.ctx, d)); assert.equal(await slots.stored(x.api, 0, 21, d), false); assert.match(x.said[0], /WRITE switch on the back/); s.protect = false;
  await slots.scanBank(x.api, 0, (i, n) => { names[i] = n; }); assert.equal(names.length, 64); assert.match(names[20], /^Synth-Bass, cutoff 7$/); assert.deepEqual(s.edit, d);
  program.receive([0xc0, 9], null, { channel: 7 }); // the unit always sends on channel 1
  const all = s.programs.map((p) => p.slice()), results = def.fullDump.map((step) => ({ step, messages: x.api.send((step.bytes ?? def.requests[0].bytes)(x.ctx)).filter(step.accept) }));
  await def.afterFullDump({ results, ctx: x.ctx, send: async (m) => x.api.send(m) });
  const msgs = results.flatMap((r) => r.messages); assert.equal(msgs.length, 129); assert.equal(def.libraryItems(msgs).length, 65); assert.match(def.sendQuestion(msgs), /11 to 88 \(64\) of the DW-6000/);
  s.programs.forEach((p) => p.fill(0)); for (const m of msgs) for (const y of def.rewriteOnSend(m, x.ctx) ?? [m]) x.sim.handle(u8(y)); assert.deepEqual(s.programs, all);
  assert.equal(def.awaitOnSend(u8(M.write(x.ctx, 1))).ok(u8([0xf0, 0x42, 0x30, 4, 0x21, 0xf7])), true); assert.equal(fnOf([0xf0, 0x42, 0x30, 4, 0x22, 0xf7]), 0x22);
});

test('translator: itself exactly, from its common sound, and with the DW-8000', () => {
  const d = set(initProgram(), { wave1: 5, wave2: 7, level2: 20, interval: 4, detune: 3, assign: 2, polarity: 1, egInt: 12, chorus: 1, porta: 4, track: 2, noise: 9 }), c = program.toCommon(d);
  assert.deepEqual(program.fromCommon(c, program.init()).data, d); assert.equal(c.osc[0].wave, 'rom:DW-6000 Saxophone');
  const e = program.fromCommon({ ...c, extra: undefined }, program.init()).data;
  for (const k of ['wave1', 'wave2', 'level1', 'level2', 'interval', 'detune', 'oct1', 'oct2', 'assign', 'cutoff', 'polarity', 'egInt', 'chorus', 'porta', 'track', 'noise', 'fa', 'au', 'ar']) assert.equal(get(e, k), get(d, k), k);
  const eight = dw8.objects[0], b = eight.fromCommon(c, eight.init()); assert.ok(b.report.approximated.some((s) => /Saxophone/.test(s))); assert.ok(eight.toCommon(b.data).effects.modulation, 'its delay as the chorus');
  const r = program.fromCommon({ model: 1, kind: 'patch', name: 'X', voice: { mode: 'poly' }, osc: [{ wave: 'saw' }, { wave: 'rom:Nylon Strings' }], pitch: { envDepth: 0.5 }, lfo: [{ wave: 'square', rate: 0.5 }], velocity: { on: true, depths: { 'amp level': 1 } }, effects: { delay: { type: 'Delay', level: 0.5 } } }, program.init());
  assert.deepEqual([get(r.data, 'wave1'), get(r.data, 'wave2'), get(r.data, 'chorus')], [0, 0, 0]);
  for (const w of [/velocity/, /pitch envelope/, /LFO waveform square/, /Delay/]) assert.ok(r.report.dropped.some((s) => w.test(s)), String(w));
});
