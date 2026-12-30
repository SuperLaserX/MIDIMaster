// The Red Sound eleVAta's definition against its own OS 1.13 in an emulator (tools/redsound/elevata_emu.mjs). Skips without the ROM.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Elevata, haveRom, ROM } from '../tools/redsound/elevata_emu.mjs';
import { readFileSync } from 'node:fs';
import def from '../js/devices/defs/redsound-elevata.js';
import * as M from '../js/devices/defs/redsound-elevata-memory.js';
import { SOUND_PARAMS, MULTI_PARAMS, detune, pan } from '../js/devices/defs/redsound-elevata-data.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const skip = haveRom() ? false : 'no OS image';
const [program, multi] = def.objects, ctx = { channel: 0, loaded: new Set() };
const SOUND = 0x25928, PARTRAM = 0x256d8, STEP = 0x4a, MULTI = 0x2ee3c;
let kept = null; // the memory as the unit's own test start makes it
function unit() {
  const m = new Elevata();
  if (!kept) { assert.equal(m.init(), 'EE0 PASS'); kept = m.ee.mem.slice(); }
  const u = new Elevata(); u.ee.mem.set(kept); u.reset(); u.ms(4000);
  return u;
}
const u = skip ? null : unit();
/** The sound in the work memory; its 8 bytes of channel and voices start at an even address. */
const now = () => Uint8Array.from([...u.bytes(SOUND, M.PROG), ...u.bytes(SOUND + 0x40, M.EXT)]);
/** What the editor sends, with its pauses. */
const send = (m, list) => { for (const b of [list].flat(typeof (Array.isArray(list) ? list[0] : 0) === 'number' ? 0 : 1)) one(m, b); };
const one = (m, b) => { m.send(b); m.ms(b.length * 0.32 + def.gapAfter(b, ctx)); };
/** A program as the unit has it after loading: two bytes of the panel lose bits that mean nothing. */
const loaded = (d) => { const o = Uint8Array.from(d); o[0x3c] &= 1; o[0x3d] &= 3; return o; };
const split = (bytes) => { const out = []; let c = []; for (const b of bytes) { c.push(b); if (b === 0xf7) { out.push(Uint8Array.from(c)); c = []; } } return out; };
const press = (m, n) => { m.key(n); m.ms(900); };

test('eleVAta: every setting of a sound lands in the unit as the page shows it', { skip }, () => {
  let d = program.init(), n = 0;
  for (const p of SOUND_PARAMS) {
    if (p.offset >= M.PROG && p.key !== 'level' && p.key !== 'pan') continue;
    const { min, max } = paramRange(p), values = p.options ? [p.options[0][0], p.options.at(-1)[0]] : [min, max];
    for (const v of values) {
      const e = d.slice(); writeParam(e, p, v);
      one(u, program.sendParam(p, v, e, ctx)); u.ms(80);
      if (p.key === 'level' || p.key === 'pan') assert.equal(u.mem[SOUND + p.offset + 1], v, p.key); else assert.deepEqual(u.bytes(SOUND, M.PROG), e.slice(0, M.PROG), `${p.key} ${v}`);
      n++;
    }
  }
  assert.ok(n > 180);
});

test('eleVAta: the controllers of its knobs move the page as they move the sound', { skip }, () => {
  one(u, M.soundMessage(program.init())); u.ms(100);
  let d = now();
  for (const n of [...Object.keys(def._test.CCS).map(Number), 53, 54, 57, 58]) for (const v of [n === 53 || n === 57 ? 5 : 11, 2]) {
    const raw = [0xb0, n, v]; one(u, raw); u.ms(30);
    const next = program.receive(raw, d, ctx); assert.ok(next, `CC ${n}`); d = next;
    assert.deepEqual(now(), d, `CC ${n} ${v}`);
  }
});

test('eleVAta: its three dumps are read, and the whole set is what the editor writes', { skip }, () => {
  u.ms(3000);
  const [one1] = split(u.dump('sound')); assert.ok(def.recognise(one1)); assert.deepEqual(program.receive(one1, program.init(), ctx).slice(0, 63), u.bytes(SOUND, 63));
  u.ms(5000);
  const all = split(u.dump('all')), m = M.memoryOf(all);
  assert.equal(all.length, M.SET); assert.ok(m);
  assert.deepEqual(M.setMessages(m).map((x) => [...x]), all.map((x) => [...x]), 'byte for byte, in the same order');
  assert.deepEqual(m.progs.slice(5 * 71, 5 * 71 + 63), u.ee.mem.slice(5 * 63, 6 * 63));
  assert.deepEqual(m.multis.slice(88, 176), u.ee.mem.slice(0x2380 + 88, 0x2380 + 176));
  const fac = M.findFactory(new Uint8Array(readFileSync(ROM))); assert.equal(fac.length, M.FACTORY);
  assert.deepEqual(fac.slice(0, 63), u.ee.mem.slice(0, 63)); assert.deepEqual(fac.slice(63, 71), u.ee.mem.slice(0x1f80, 0x1f88));
  for (let i = 0; i < 128; i++) { const s = fac.slice(i * 71, (i + 1) * 71), t = M.tidySound(s); for (const p of SOUND_PARAMS) if (p.key !== 'panSrc' || i !== 123) assert.equal(readParam(t, p), readParam(s, p), `${p.key} of factory ${i + 1}`); }
});

test('eleVAta: a sound kept on a place with SAVE', { skip }, async () => {
  const x = unit(), sent = [], d = M.initSound(); d[0x27] = 33; d[M.LEVEL] = 77;
  const api = { g: { loadedKeys: ctx.loaded, emit() {} }, ctx, data: d, form: async () => ({ n: '20' }), send: (l) => sent.push(...l), toast() {} };
  assert.ok(await program.actions.find((a) => a.label === 'Keep on the unit').run(api));
  const before = x.ee.mem.slice(); send(x, sent); x.ms(300); press(x, 9); x.ms(2000);
  assert.deepEqual(x.ee.mem.slice(20 * 63, 21 * 63), d.slice(0, 63)); assert.equal(x.ee.mem[0x1f80 + 20 * 8 + 2], 77);
  const others = [...x.ee.mem.keys()].filter((i) => x.ee.mem[i] !== before[i] && !(i >= 20 * 63 && i < 21 * 63) && !(i >= 0x1f80 + 160 && i < 0x1f80 + 168) && i < 0x3f80);
  assert.deepEqual(others, []);
});

test('eleVAta: a multi loads its programs, and SAVE keeps it', { skip }, async () => {
  const x = unit(); press(x, 7); assert.equal(x.mem[0x28064], 1, 'Multi mode');
  const d = M.initMulti(); for (let p = 0; p < 8; p++) { d[0x40 + p] = 30 + 3 * p; d[p * 8] = p & 1; } d[0x40 + 6] = 0x80 | 9; d[0x4e] = 2; d[1] = 1;
  assert.deepEqual(M.tidyMulti(d), d); assert.equal(M.tidyMulti(Uint8Array.from(d, (v, i) => (i === 1 ? 2 : v)))[57], 1, 'the effect takes a voice');
  const sent = [], api = { g: { loadedKeys: ctx.loaded, emit() {} }, ctx, data: d, form: async () => ({ n: '5' }), send: (l) => sent.push(...l), toast() {} };
  assert.ok(await multi.actions.find((a) => a.label === 'Keep on the unit').run(api));
  const before = x.ee.mem.slice(); send(x, sent); x.ms(300);
  for (let p = 0; p < 8; p++) { const n = d[0x40 + p] & 127; assert.deepEqual(x.bytes(PARTRAM + p * STEP, 63), loaded(kept.slice(n * 63, (n + 1) * 63)), `program of part ${p + 1}`); }
  const now = () => [...x.bytes(MULTI, 0x53)].map((v, i) => (i < 64 && i % 8 === 0 ? v & 0x3f : v)); // (bit 7: the part selected)
  assert.deepEqual(now(), [...d.slice(0, 0x53)]);
  for (let p = 0; p < 8; p++) assert.deepEqual([...x.bytes(PARTRAM + 0x40 + p * STEP, 7)].map((v, i) => (i ? v : v & 0x3f)), [...d.slice(p * 8, p * 8 + 7)], `part ${p + 1}`);
  press(x, 9); x.ms(2000);
  assert.deepEqual([...x.ee.mem.slice(0x2380 + 5 * 88 + 1, 0x2380 + 5 * 88 + 0x53)], [...x.bytes(MULTI + 1, 0x52)]);
  const changed = new Set([...x.ee.mem.keys()].filter((i) => x.ee.mem[i] !== before[i] && i < 0x3f80 && !(i >= 0x2380 + 440 && i < 0x2380 + 528)).map((i) => Math.floor(i / 63)));
  assert.deepEqual([...changed], [], 'nothing else');
  // one program changed on the page
  const p3 = MULTI_PARAMS.find((p) => p.key === 'prog3'), e = d.slice(); writeParam(e, p3, 99); send(x, multi.sendParam(p3, 99, e, ctx)); x.ms(200);
  assert.deepEqual(x.bytes(PARTRAM + 2 * STEP, 63), loaded(kept.slice(99 * 63, 100 * 63))); assert.deepEqual(x.bytes(PARTRAM + 3 * STEP, 63), loaded(kept.slice(39 * 63, 40 * 63)));
  assert.deepEqual(now(), [...e.slice(0, 0x53)]);
});

test('eleVAta: the whole memory written back with a change', { skip }, () => {
  const x = unit(); x.ee.writeTime = 16000 * 5;
  const m = M.memoryOf(split(x.dump('all'))), d = M.initSound(); d[0x27] = 5; x.ms(1000);
  m.progs.set(d, 100 * M.SOUND); m.global[5] = 3;
  for (const b of M.setMessages(m)) one(x, b);
  x.ms(110000);
  const want = kept.slice(); want.set(d.slice(0, 63), 100 * 63); want[0x3f80 + 5] = 3;
  const wrong = [...want.keys()].filter((i) => x.ee.mem[i] !== want[i] && i < 0x3f80); // (the 8 bytes of a program are not written: a fault of OS 1.13)
  assert.deepEqual(wrong, []); assert.equal(x.ee.mem[0x3f85], 3);
});

test('eleVAta: numbers as its display has them', { skip }, () => {
  const text = (at, v) => { const ram = (u.mem[at + 14] << 24 | u.mem[at + 15] << 16 | u.mem[at + 16] << 8 | u.mem[at + 17]) >>> 0; for (let k = 0; k < 2; k++) { u.mem[ram] = v; u.mem[at + 0x12] = v; u.mem[at + 0x14] = 0; u.mem[at + 0x15] = v; u.live((u.mem[at + 4] << 24 | u.mem[at + 5] << 16 | u.mem[at + 6] << 8 | u.mem[at + 7]) >>> 0, at); u.ms(130); } return u.text(); };
  for (const v of [0, 1, 20, 40, 56, 57, 64, 70, 71, 90, 126, 127]) assert.equal(Number(text(0x204fc, v).slice(4)), detune(v), `detune ${v}`);
  u.ms(1500); text(0x206a0, 64); u.ms(1500); // (the display holds the last knob for a moment)
  for (const v of [0, 1, 59, 60, 68, 69, 127]) assert.equal(text(0x206a0, v).slice(4).replace(/\s+/g, ' ').trim().toUpperCase(), pan(v).toUpperCase());
});
