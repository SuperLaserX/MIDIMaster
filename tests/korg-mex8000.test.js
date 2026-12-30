// Korg MEX-8000 (js/devices/defs/korg-mex8000.js): the memory message, what the banks hold, sounds for the Head Library, the note recording.
// The last tests run the unit's own program when it is there (tools/korg/poly800/mex_board.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, * as X from '../js/devices/defs/korg-mex8000.js';
import * as DW8 from '../js/devices/defs/korg-dw8000-params.js';
import * as DW6 from '../js/devices/defs/korg-dw6000-params.js';
import * as DVP from '../js/devices/defs/korg-dvp1-params.js';
import * as POLY from '../js/devices/defs/korg-poly800-params.js';
import { smfNotes } from '../js/core/midi/smf.js';
import { step } from './helpers/random.js';

let seed = 5; const rnd = (n) => { seed = step(seed); return Math.floor((seed / 0x80000000) * n); };
const upTo = (n) => Array.from({ length: n }, (_, i) => i), u8 = (b) => Uint8Array.from(b);
const sounds = (P) => upTo(64).map(() => P.tidy(Uint8Array.from({ length: P.SIZE }, () => rnd(128))));
const polyMemory = (L) => { const m = POLY.initMemory(L); for (let i = 0; i < 64; i++) m.set(POLY.tidyProgram(L, Uint8Array.from({ length: L.one }, () => rnd(256))), L.prog + i * L.one); return m; };
const kinds = () => [[0, sounds(DW8)], [1, sounds(DW6)], [2, sounds(DVP)], [3, polyMemory(POLY.MODELS.ii)], [4, polyMemory(POLY.MODELS.ex)], [5, polyMemory(POLY.MODELS.mdk)]];

test('the memory message: length, form, mark; anything else is damaged and never sent', () => {
  const m = X.makeMemory([[0, 0, sounds(DW8)]]), raw = X.dump(m, 5);
  assert.equal(raw.length, 32774); assert.equal(raw[2], 0x35); assert.deepEqual(X.memoryOf(raw), m); assert.ok(raw.slice(1, -1).every((v) => v < 128));
  const bad = [raw.slice(0, -3), u8([...raw.slice(0, 900), 0xf7]), Object.assign(raw.slice(), { 700: 16 }), X.dump(new Uint8Array(0x4000)), u8([...raw.slice(0, -1), 0, 0, 0xf7])];
  for (const b of bad) { assert.equal(X.memoryOf(b), null); assert.equal(def.skipOnSend(b), 'damaged memory'); assert.equal(def.rewriteOnSend(b, {}), null); assert.match(def.describe(b), /damaged/); }
  assert.equal(def.rewriteOnSend(raw, { channel: 9 })[0][2], 0x39, 'on the channel of the unit'); assert.equal(def.skipOnSend(raw), null); assert.match(def.sendQuestion([raw]).text, /all four banks.*Press SAVE/);
  assert.deepEqual(def.libraryItems([raw, bad[0]]).map((x) => x.object), ['memory', null]);
});

test('the banks: every kind of synthesizer, empty, damaged, one free message', () => {
  for (const [t, data] of kinds()) for (const k of [0, 3]) {
    const m = X.makeMemory([[k, t, data]]), b = X.bankOf(m, k); assert.equal(b.kind, 'sounds', `kind ${t}`); assert.equal(b.count, 64); assert.match(X.bankText(m, k), /64 programs/); assert.equal(X.bankText(m, 1), 'empty');
    const hurt = m.slice(); hurt[k * 0x1010 + 26 + (t === 0 ? 25 : t === 2 ? 23 : 0)] ^= 0x81; assert.equal(X.bankOf(hurt, k).kind, 'damaged', `kind ${t}`);
  }
  const m = X.makeMemory(); m.set([0x41, 0x10, 0x20, 0xf7], 0x1010); m[0x3ffc] = 0xff; assert.deepEqual([...X.bankOf(m, 1).msgs[0]], [0xf0, 0x41, 0x10, 0x20, 0xf7]);
});

test('the sounds of the banks become patches of their own synthesizers', async () => {
  const [dw8, , dvp, , ex] = kinds(), m = X.makeMemory([[0, 0, dw8[1]], [1, 4, ex[1]], [3, 2, dvp[1]]]), list = await X.bankPatches(m);
  assert.deepEqual(list.map((x) => [x.bank, x.id]), [[0, 'korg-dw8000'], [1, 'korg-ex800'], [3, 'korg-dvp1']]);
  for (const x of list) { const p = x.patches.filter((q) => q.kind === 'program'); assert.equal(p.length, 64, x.id); assert.ok(p.every((q) => q.device.id === x.id && q.common)); }
  assert.deepEqual([...Buffer.from(list[0].patches[7].native.bytes, 'base64')], [...dw8[1][7]]);
});

test('the note recording as a MIDI file', () => {
  const m = X.makeMemory(); m[0x3fff] = 0x80; m.set([60, 100, 0xfe, 0xfe, 60, 0, 0xfe, 64, 90, 0xfe, 64, 0, 0xf7]);
  const r = X.recordingOf(m); assert.equal(r.notes, 2); assert.equal(r.end, 4); assert.match(X.bankText(m, 0), /note recording/); assert.equal(X.bankText(m, 3), 'empty');
  const f = X.recordingFile(r); assert.ok(f.length > 40 && smfNotes(f)); m[12] = 0; m.fill(1, 12, 0x3030); assert.equal(X.recordingOf(m), null);
});

const { have, Mex, IN, OUT, BANK, CANCEL } = await import('../tools/korg/poly800/mex_board.mjs').catch(() => ({ have: () => false }));
const emu = { skip: !have() && 'the program of the unit is not here' };

test('its own program: a memory goes over and comes back the same; what it does with a wrong one', emu, () => {
  const m = X.makeMemory([[0, 0, sounds(DW8)], [2, 3, polyMemory(POLY.MODELS.ii)]]), raw = X.dump(m, 2), at = (o = {}) => new Mex({ type: 7, channel: 2, ...o }).boot();
  const u = at(); u.press(IN).feed(raw); assert.deepEqual(u.nv(), m); assert.equal(u.error, false); u.press(OUT); const back = u.sent(); assert.equal(back[2], 0x30, 'always channel 1'); assert.deepEqual(X.memoryOf(back), m);
  const p = at({ protect: 1, nv: m }); p.press(IN).feed(X.dump(X.makeMemory(), 2)); assert.deepEqual(p.nv(), m); assert.ok(p.error);
  const s = at(); s.press(IN).feed([...raw.slice(0, 5005), 0xf7]); assert.equal(s.error, false, 'a short one shows no error'); assert.deepEqual(s.nv().slice(0, 2500), m.slice(0, 2500));
  const o = at({ nv: m }); o.press(IN).feed([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]); assert.ok(o.error); assert.equal(X.bankText(o.nv(), 0), 'empty', 'another message ends the wait and empties the bank');
});

test('its own program: a bank made here goes out to each synthesizer as our messages', emu, () => {
  for (const [t, data] of kinds()) {
    const m = X.makeMemory([[0, t, data]]), u = new Mex({ type: t, nv: m }).boot(), want = X.bankOf(m, 0).msgs, got = [];
    u.press(OUT, 60); // it sends one program, then waits for "written" before the next
    for (let k = 0; k < 90 && got.length < want.length; k++) {
      let cur = []; for (const v of u.sent()) { if (v === 0xf0) cur = []; cur.push(v); if (v === 0xf7) got.push(u8(cur)); }
      if (KDW.has(t)) u.feed([...got.at(-1).slice(0, 4), 0x21, 0xf7]);
    }
    assert.deepEqual(got.map((b) => [...b]), want.map((b) => [...b]), `kind ${t}`);
  }
});
const KDW = new Set([0, 1, 2]);

test('its own program: a bank saved from each synthesizer reads as it was', emu, () => {
  for (const [t, data] of kinds()) {
    const msgs = X.bankOf(X.makeMemory([[0, t, data]]), 0).msgs, u = new Mex({ type: t }).boot(); u.press(BANK); u.press(IN, 60);
    if (KDW.has(t)) for (let k = 0; k < 64; k++) { for (let w = 0; w < 40 && ![...u.sent()].includes(0xf7); w++) u.run(10); u.feed(msgs[2 * k]); } else u.feed(msgs[0]);
    u.run(50); const b = X.bankOf(u.nv(), 1); assert.equal(b.kind, 'sounds', `kind ${t}: ${X.bankText(u.nv(), 1)}`); assert.deepEqual(b.msgs.map((x) => [...x]), msgs.map((x) => [...x]), `kind ${t}`);
  }
});

test('its own program: any one message, and a recording of notes with its time', emu, () => {
  const u = new Mex({ type: 6 }).boot(); u.press(IN).feed([0xf0, 0x41, 1, 2, 3, 0xf7]); assert.deepEqual([...X.bankOf(u.nv(), 0).msgs[0]], [0xf0, 0x41, 1, 2, 3, 0xf7]);
  const r = new Mex({ type: 8 }).boot(CANCEL); r.press(IN); r.feed([0x90, 60, 100]); r.run(1000); r.feed([0x80, 60, 64, 0x90, 64, 80]); r.run(500); r.feed([0x90, 64, 0]); r.press(CANCEL);
  const x = X.recordingOf(r.nv()); assert.ok(x, 'read'); assert.equal(x.notes, 2); assert.deepEqual(x.events.map((e) => e.bytes), [[0x90, 60, 100], [0x80, 60, 0], [0x90, 64, 80], [0x80, 64, 0]]);
  const ms = x.events.map((e) => e.tick * X.STEP_MS); assert.ok(Math.abs(ms[1] - ms[0] - 1000) < 30, `${ms}`); assert.ok(Math.abs(ms[3] - ms[2] - 500) < 30, `${ms}`);
});

test('the page: read, send with the question and the comparison, the Head Library', async () => {
  const { memory } = X._test, sim = def.simulate(), said = [], subs = [], heard = new Set();
  const transport = { sim, send: (b) => sim.handle(b), _reply: (b) => setTimeout(() => heard.forEach((f) => f(b)), 1), on: (_n, f) => { heard.add(f); return () => heard.delete(f); } };
  const lib = { subs: () => [], createSub: async (name) => { subs.push([name, 0]); return name; }, addPatches: async (_s, p) => { subs.at(-1)[1] = p.length; } };
  const g = { entry: { id: 'korg-mex8000', model: 'MEX-8000' }, ctx: { channel: 0 }, loadedKeys: new Set(), transport, client: {}, emit() {}, on: () => () => {}, setBusy() {}, error: (e) => said.push(e.message), host: { shell: { mainLibrary: async () => lib } } };
  let yes = false; const asked = [], api = { g, data: memory.init(), toast: (t) => said.push(t), confirm: async (...a) => { asked.push(a); return yes; } }, [send, head] = memory.actions;
  await send.run(api); assert.match(said.at(-1), /First read/); assert.equal(asked.length, 0);
  const m = await memory.fetch(api); assert.deepEqual(m, sim.state.memory);
  api.data = X.makeMemory([[2, 0, sounds(DW8)]]); g.loadedKeys.add('memory'); await send.run(api); assert.deepEqual(sim.state.memory, m, 'no is no');
  yes = true; await send.run(api); assert.deepEqual(sim.state.memory, api.data); assert.match(said.at(-1), /the same/);
  const take = sim.handle; sim.handle = (b) => { take(b); sim.state.memory[5] ^= 1; }; await send.run(api); assert.match(said.at(-1), /different/);
  await head.run(api); assert.deepEqual(subs, [['MEX-8000 bank 3 (DW-8000 or EX-8000)', 64]]); assert.match(said.at(-1), /64 patches/);
});
