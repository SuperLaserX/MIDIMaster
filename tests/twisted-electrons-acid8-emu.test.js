// Twisted Electrons ACID8 MKII: the editor against the unit's own firmware 3.0 in an emulator. Skipped without the firmware.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const HARNESS = new URL('../tools/twisted/acid8.mjs', import.meta.url), H = fs.existsSync(HARNESS) ? await import(HARNESS) : null, skip = H?.ready() ? false : 'the firmware is not here';
import def, { _test as T, gapAfter, waveToTable } from '../js/devices/defs/twisted-electrons-acid8.js';
import * as A from '../js/devices/defs/twisted-electrons-acid8-data.js';
import { demoPattern } from '../js/devices/defs/twisted-electrons-acid8-sim.js';
import { writeParam } from '../js/core/model/memmap.js';

const patternOf = (n) => { const d = demoPattern(n); return [...d]; };
/** The editor joined to the emulated unit, each message with its own pause. */
function unit(opt = {}) {
  const u = H.power(H.memory({ channelIn: 1, channelOut: 2, pattern: patternOf, ...opt })).boot(), ears = new Set(), g = { ctx: { channel: 0 }, objectData: {}, emit() {} };
  const flush = () => { const o = u.take().filter((b) => b < 0xf8); for (let i = 0; i < o.length;) { let n = 1; while (i + n < o.length && o[i + n] < 128) n++; const m = Uint8Array.from(o.slice(i, i + n)); for (const f of [...ears]) f(m); i += n; } };
  g.transport = { on: (k, f) => { if (k === 'midi') ears.add(f); return () => ears.delete(f); } };
  // a little longer than the pause of an answer, so that all of it is in
  g.client = { async send(b) { const gap = gapAfter(b); u.midi([...b], gap + (gap >= 300 || b[1] === 100 ? 250 : 0)); flush(); } };
  return { u, g, api: { g, ctx: g.ctx }, flush, async all(l) { for (const m of l) await g.client.send(m); u.ms(200); flush(); } };
}
const play = (u, clocks) => { u.take(); u.midi([0xfa], 20); for (let i = 0; i < clocks; i++) u.midi([0xf8], 20); u.midi([0xfc], 60); return u.take().filter((b) => b < 0xf8); };

test('a pattern is read, changed and stored as the unit keeps it', { skip }, async () => {
  const { u, api, g, all } = unit();
  const d = await T.pattern.slots.fetch(api, 2, 5); assert.deepEqual(d, demoPattern(37)); g.objectData.pattern = d; assert.equal(u.ram('bank') * 16 + u.ram('slot'), 37);
  for (const [key, v] of [['pitch6', 12], ['octave6', 3], ['rest6', 1], ['slide6', 1], ['accent6', 1], ['skip6', 1], ['shape', 14], ['envPitch', 1], ['swing', 7]]) { const p = T.pattern.params.find((x) => x.key === key); writeParam(d, p, v); await all(T.pattern.sendParam(p, v, d)); }
  assert.deepEqual(u.pattern(37), [...d]); assert.equal(u.ram('pitch', 5), 12); assert.equal(u.ram('octave', 5), 3);
  await all(T.pattern.slots.store(6, 9, g.ctx, d)); assert.deepEqual(u.pattern(105), [...d]); assert.deepEqual(u.pattern(37), [...d]); assert.deepEqual(u.pattern(104), patternOf(104));
});
test('every value of every step and of the pattern, one write each', { skip }, async () => {
  const { u, all } = unit(), d = demoPattern(0);
  for (const i of A.upTo(16)) for (const [k, top] of [['pitch', 12], ['octave', 3], ['rest', 1], ['slide', 1], ['accent', 1], ['skip', 1]]) A.set(d, k, i, top - (i % 2 ? Math.min(top, i) : 0) || 0);
  await all(A.patternMessages(d)); assert.deepEqual(u.pattern(0), [...d]);
  for (const s of A.upTo(16)) { A.set(d, 'shape', 0, s); A.set(d, 'swing', 0, s & 7); await all([A.patternMessage(d, 'shape'), A.patternMessage(d, 'swing')]); assert.deepEqual(u.pattern(0), [...d]); assert.equal(u.ram('shape'), s); }
});
test('the unit moves to another pattern: the next change brings it back; the other one stays as it was', { skip }, async () => {
  const { u, api, g, all, flush } = unit(); g.objectData.pattern = await T.pattern.slots.fetch(api, 0, 3);
  u.midi([0xc0, 70], 200); flush(); assert.equal(T.seen.moved, true);
  const p = T.pattern.params.find((x) => x.key === 'pitch1'), d = g.objectData.pattern, v = (A.get(d, 'pitch', 0) + 1) % 12; writeParam(d, p, v); await all(T.pattern.sendParam(p, v, d));
  assert.equal(A.get(d, 'pitch', 0), v); assert.deepEqual(u.pattern(3), [...d]); assert.deepEqual(u.pattern(70), patternOf(70));
});
test('chains: read and written, and the unit plays them never empty', { skip }, async () => {
  const { u, api, all } = unit(); T.chosen.chain = 3; const d = await T.chain.fetch(api); assert.deepEqual([...d], [0, 0, 0, 0, 0, 0, 0, 0, 1]);
  const e = Uint8Array.from([127, 1, 64, 3, 90, 5, 6, 77, 0xa4]); await all(T.chain.sendAll.build(e)); assert.deepEqual([...u.eeprom.slice(0xf5a + 27, 0xf5a + 36)], [...e]);
  assert.deepEqual(await T.chain.fetch(api), e); await all(A.maskMessages(0x80)); assert.equal(u.eeprom[0xf5a + 35], 0x80); await all(A.maskMessages(1)); assert.equal(u.eeprom[0xf5a + 35], 1);
  await all([A.note(126, 0)]); assert.equal(u.eeprom[0xf5a + 35], 1); T.chosen.chain = 0;
});
test('a user wave is sent, checked and read; the pattern keeps its shape', { skip }, async () => {
  const { u, g } = unit(), w = Uint8Array.from({ length: 200 }, (_, i) => (i * 53 + 7) % 255), before = u.pattern(0);
  await def.wavetables.send(g, waveToTable(w, 'x'), 1); assert.deepEqual([...u.eeprom.slice(0xc00 + 200, 0xc00 + 400)], [...w]);
  const near = [...u.eeprom.slice(0xc00, 0xc00 + 200), ...u.eeprom.slice(0xc00 + 400, 0xc00 + 800)]; assert.deepEqual(near, A.upTo(600).map((i) => i % 200));
  assert.deepEqual(u.pattern(0), before); assert.equal(u.ram('shape'), A.get(before, 'shape'));
});
test('playing: rests, slides, accents, skipped steps and the transposition', { skip }, async () => {
  const d = A.initPattern(); for (const i of A.upTo(16)) { A.set(d, 'octave', i, 0); A.set(d, 'pitch', i, i % 12); A.set(d, 'skip', i, +(i > 5)); } A.set(d, 'rest', 1, 1); A.set(d, 'slide', 2, 1); A.set(d, 'accent', 4, 1);
  const { u, all } = unit({ pattern: () => [...d] }), on = () => { const o = play(u, 60), r = []; for (let i = 0; i < o.length; i++) if (o[i] === 0x91) r.push([o[i + 1], o[i + 2]]); return r; };
  const a = on().slice(1); const at = a.findIndex(([n]) => n === 26); assert.deepEqual(a.slice(at, at + 4), [[26, 64], [27, 64], [28, 127], [29, 64]]); assert.ok(!a.some(([n]) => n === 25 || n > 29));
  await all([[0xb0, 102, 7]]); assert.equal(u.ram('transpose'), 7); assert.ok(on().slice(1).some(([n]) => n === 33));
});
test('firmware, MIDI thru and the options; a key released on channel 16 changes a pattern', { skip }, async () => {
  const { u, api, g, all } = unit(); const d = await T.play.fetch({ g, data: null }); assert.deepEqual([...d], [0, 0, 3, 0, 1]);
  await all([A.note(115, A.OPTION.thru)]); assert.equal((await T.play.fetch({ g, data: d }))[4], 2); assert.equal(u.eeprom[0xf42], 1);
  const p = await T.pattern.slots.fetch(api, 1, 1); assert.deepEqual(p, demoPattern(17)); // with its echo too
  await all([A.note(115, A.OPTION.syncOut)]); assert.equal(u.ram('clockOut'), 1); await all([A.note(115, A.OPTION.channelIn)]); assert.equal(u.u.data[0x252c], 1); u.press(20, 100); assert.equal(u.u.data[0x252c], 0);
  await all([[0x9f, 2, 0]]); assert.equal(A.get(Uint8Array.from(u.pattern(17)), 'pitch', 2), 0);
});
test('messages the editor does not have, and values out of range, change nothing', { skip }, async () => {
  const { u, all } = unit(), e = [...u.eeprom];
  await all([[0x8f, 97, 3], [0x8f, 98, 3], [0x8f, 99, 3], [0x8f, 101, 3], [0x8f, 102, 3], [0x8e, 3, 9], [0x9f, 3, 9], [0xbf, 3, 9], [0xb0, 7, 9], [0xf0, 0x7d, 1, 2, 0xf7]]); assert.deepEqual([...u.eeprom], e);
});
