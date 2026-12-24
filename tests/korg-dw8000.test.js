// Korg DW-8000 and EX-8000 (js/devices/defs/korg-dw8000*.js, korg-ex8000.js): settings, messages, programs, files, the translator.
// tests/korg-dw8000-emu.test.js checks the same against the units' own system programs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import dw from '../js/devices/defs/korg-dw8000.js';
import ex from '../js/devices/defs/korg-ex8000.js';
import { PARAMS, M, BY_KEY, initProgram, tidy, isDump, fnOf, soundOf, sameSound } from '../js/devices/defs/korg-dw8000-params.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';

const set = (d, o) => { for (const [k, v] of Object.entries(o)) writeParam(d, BY_KEY.get(k), v); return d; }, get = (d, k) => readParam(d, BY_KEY.get(k));
/** An open device in demo mode, with what its pages sent. */
function open(def) {
  const sim = def.simulate(), sent = [], data = {}, fresh = () => ({ channel: 0, names: {}, data }), said = [];
  const send = (out) => { let r = []; for (const m of Array.isArray(out[0]) ? out : [out]) { sent.push(m); r = sim.handle(Uint8Array.from(m)) ?? r; } return r; };
  return { sim, sent, said, get ctx() { return fresh(); }, api: { get ctx() { return fresh(); }, g: { get ctx() { return fresh(); } }, send, toast: (t) => said.push(t), request: async (b, match, decode) => { const r = send(b).find(match); assert.ok(r); return decode(r); } } };
}

test('the 51 settings: every value kept, in its own place, with the panel number', () => {
  assert.equal(PARAMS.length, 51); assert.equal(new Set(PARAMS.map((p) => p.key)).size, 51); assert.deepEqual(PARAMS.map((p) => p.offset), PARAMS.map((_, i) => i));
  const base = initProgram(); assert.deepEqual(tidy(base), base);
  for (const p of PARAMS) {
    const { min, max } = paramRange(p), values = p.options ? p.options.map(([v]) => v) : Array.from({ length: max - min + 1 }, (_, i) => min + i);
    for (const v of values) { const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v); assert.deepEqual(tidy(d), d); }
    if (p.key !== 'shown') assert.match(p.help, /Panel: [1-8][1-8]\.$/);
  }
  const has = (k, n) => assert.ok(BY_KEY.get(k).help.endsWith(`Panel: ${n}.`), k);
  has('oct1', 11); has('oct2', 21); has('cutoff', 31); has('fa', 41); has('aa', 51); has('mgWave', 61); has('dTime', 71); has('atVca', 83);
  assert.deepEqual([...tidy(new Uint8Array(51).fill(63))].slice(0, 7), [0, 0, 31, 0, 0, 31, 31], 'nothing the panel cannot set');
  assert.ok(generatorOf(dw.objects[0]));
});

test('messages, and no write outside the 64 programs', () => {
  const [p] = dw.objects, ctx = { channel: 4 }, d = initProgram(), m = p.toSyx(d, ctx);
  assert.deepEqual([m.length, ...m.slice(0, 5)], [57, 0xf0, 0x42, 0x34, 3, 0x40]); assert.deepEqual(p.fromSyx([Uint8Array.from(m)]), d);
  assert.deepEqual(p.sendParam(BY_KEY.get('cutoff'), 20, set(d, { cutoff: 20 }), ctx), [0xf0, 0x42, 0x34, 3, 0x41, 15, 20, 0xf7]);
  assert.deepEqual(p.slots.recall(0, 9, ctx), [0xc4, 9]);
  assert.deepEqual(p.slots.store(0, 63, ctx, d)[1], [0xf0, 0x42, 0x34, 3, 0x11, 63, 0xf7]);
  for (const n of [64, -1, 127, NaN]) assert.throws(() => M.write(ctx, n));
  const bad = Uint8Array.from([0xf0, 0x42, 0x30, 3, 0x11, 64, 0xf7]); assert.match(dw.skipOnSend(bad), /outside/); assert.equal(dw.rewriteOnSend(bad, ctx), null);
  assert.ok(dw.skipOnSend(Uint8Array.from([0xf0, 0x42, 0x30, 3, 0x40, 1, 0xf7])));
  assert.ok(!dw.recognise(Uint8Array.from([0xf0, 0x42, 0x30, 0x19, 0x40, 0xf7]))); assert.ok(dw.recognise(Uint8Array.from(m)));
  assert.equal(dw.describe(Uint8Array.from(M.value(ctx, 15, 20))), 'VCF Cutoff = 20'); assert.equal(dw.describe(Uint8Array.from(M.write(ctx, 8))), 'write into program 21');
});

test('reading, storing, and what the write protection does', async () => {
  for (const def of [dw, ex]) {
    const x = open(def), [p] = def.objects, s = x.sim.state, keep = s.programs.map((d) => d.slice());
    assert.deepEqual(await p.slots.fetch(x.api, 0, 12), keep[12]); assert.equal(s.at, 12);
    const d = set(initProgram(), { cutoff: 7, wave1: 4 }), put = () => x.api.send(p.slots.store(0, 20, x.ctx, d));
    put(); assert.deepEqual(s.programs[20], d); assert.ok(await p.slots.stored(x.api, 0, 20, d));
    s.protect = true; x.api.send(p.slots.store(0, 21, x.ctx, d)); assert.equal(await p.slots.stored(x.api, 0, 21, d), false);
    assert.deepEqual(s.programs[21], keep[21]); assert.deepEqual(s.edit, d, 'the edit is heard again'); assert.match(x.said[0], def === ex ? /write protection/ : /WRITE switch/);
    const w = def.awaitOnSend(Uint8Array.from(M.write(x.ctx, 1))), a = (c) => Uint8Array.from([0xf0, 0x42, 0x30, 3, c, 0xf7]);
    assert.ok(w.answer(a(0x22)) && !w.ok(a(0x22)) && w.ok(a(0x21))); assert.equal(def.awaitOnSend(Uint8Array.from(M.dump(x.ctx, d))), null);
  }
});

test('Read names walks the memory and puts back what was there', async () => {
  const x = open(dw), [p] = dw.objects, s = x.sim.state, names = [];
  await p.slots.fetch(x.api, 0, 5); s.edit[15] = 33; const edit = s.edit.slice();
  await p.slots.scanBank(x.api, 0, (i, n) => { names[i] = n; });
  assert.equal(names.length, 64); assert.match(names[1], /^Waves \d+ \+ \d+, cutoff \d+$/); assert.equal(s.at, 5); assert.deepEqual(s.edit, edit);
  assert.match(p.slots.scanNote(), /all 64/);
  p.receive([0xc0, 9], null, x.ctx); await p.slots.scanBank(x.api, 0, () => {}, () => true); assert.equal(s.at, 9, 'the program chosen on the unit counts');
});

test('a complete dump can be sent back, program by program', async () => {
  const x = open(dw), s = x.sim.state, results = [], req = dw.requests[0]; x.api.send([dw.objects[0].slots.recall(0, 5, x.ctx)]); s.edit[15] = 1; const edit = s.edit.slice(), keep = s.programs.map((d) => d.slice());
  for (const step of dw.fullDump) { const b = (step.bytes ?? req.bytes)(x.ctx); const r = x.api.send(b); results.push({ step, messages: r.filter(step.accept), count: 1 }); }
  await dw.afterFullDump({ results, ctx: x.ctx, send: async (m) => x.api.send(m) }); assert.equal(s.at, 5); assert.deepEqual(s.edit, edit);
  const msgs = results.flatMap((r) => r.messages); assert.equal(msgs.length, 129); assert.ok(msgs.every((m) => !dw.skipOnSend(m)));
  const items = dw.libraryItems(msgs); assert.equal(items.length, 65); assert.deepEqual([items[0].label, items[1].label, items[64].label], ['Program', 'Program 11', 'Program 88']);
  assert.match(dw.sendQuestion(msgs), /11 to 88 \(64\)/); assert.equal(dw.sendQuestion(msgs.slice(0, 1)), null);
  s.programs.forEach((d) => d.fill(0)); for (const m of msgs) for (const y of dw.rewriteOnSend(m, x.ctx) ?? [m]) x.sim.handle(Uint8Array.from(y));
  assert.deepEqual(s.programs, keep);
});

test('translator: itself and each other exactly; another synth\'s sound', () => {
  const [a] = dw.objects, [b] = ex.objects, d = set(initProgram(), { wave1: 8, wave2: 11, level2: 20, interval: 4, detune: 3, assign: 3, abSelect: 2, abMode: 1, abInt: 9, polarity: 1, egInt: 12, mgWave: 1, dLevel: 9, dTime: 6, dFactor: 5, porta: 4, fv: 3 });
  const c = a.toCommon(d); assert.deepEqual(b.fromCommon(c, b.init()).data, d); assert.equal(c.osc[0].wave, 'rom:DW-8000 wave 9');
  const e = a.fromCommon({ ...c, extra: undefined }, a.init()).data;
  for (const k of ['wave1', 'wave2', 'interval', 'detune', 'oct1', 'oct2', 'level1', 'level2', 'abSelect', 'abMode', 'abInt', 'cutoff', 'polarity', 'egInt', 'mgWave', 'dTime', 'dFactor', 'dLevel', 'porta', 'fv', 'fa', 'au', 'ar']) assert.equal(get(e, k), get(d, k), k);
  const r = a.fromCommon({ model: 1, kind: 'patch', name: 'X', voice: { mode: 'mono' }, osc: [{ wave: 'supersaw', coarse: 0 }, { wave: 'square', coarse: -4 }, { wave: 'noise', level: 0.5 }], filter: { type: 'hpf', cutoff: 1 },
    lfo: [{ wave: 'sample-hold' }], pitch: { lfo1: 0.5 }, effects: { reverb: { type: 'Hall', level: 0.5 }, modulation: { type: 'Chorus', level: 1 } } }, a.init());
  // the square a third below becomes OSC 1
  assert.deepEqual([get(r.data, 'wave1'), get(r.data, 'wave2'), get(r.data, 'interval'), get(r.data, 'assign')], [1, 0, 2, 2]);
  assert.ok(get(r.data, 'noise') > 10 && get(r.data, 'dInt') > 0 && get(r.data, 'cutoff') === 63);
  for (const w of [/supersaw/, /hpf/, /chorus/]) assert.ok(r.report.approximated.some((s) => w.test(s)), String(w));
  for (const w of [/Hall/, /sample-hold/]) assert.ok(r.report.dropped.some((s) => w.test(s)), String(w));
  assert.deepEqual(tidy(r.data), r.data);
});

test('equal sounds: the parameter on the display does not count', () => {
  const d = initProgram(), e = set(d.slice(), { shown: 16 }); assert.ok(sameSound(d, e)); assert.ok(!sameSound(d, set(e, { reso: 1 })));
  const m = Uint8Array.from(M.dump({}, d)); assert.ok(isDump(m) && fnOf(m) === 0x40); assert.deepEqual(soundOf(m), d);
  assert.ok(!ex.objects[0].params.find((p) => p.key === 'shown').options.some(([v]) => v === 0x3e));
});
