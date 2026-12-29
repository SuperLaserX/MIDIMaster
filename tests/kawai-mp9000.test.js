// Kawai MP9000 and MP9500 (docs/devices/kawai-mp9000.md) against the MIDI Implementation of their manuals.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import mp9000 from '../js/devices/defs/kawai-mp9000.js';
import mp9500 from '../js/devices/defs/kawai-mp9500.js';
import * as F from '../js/devices/defs/kawai-mp9-data.js';
import { rateText, setupAsSound, soundAsSetup } from '../js/devices/defs/kawai-mp9-params.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const DEFS = [['mp9000', mp9000], ['mp9500', mp9500]], obj = (def, k) => def.objects.find((o) => o.key === k), par = (def, k, o = 'setup') => { const p = obj(def, o).params.find((x) => x.key === k); assert.ok(p, k); return p; };
const byte = (def, k, v, o = 'setup') => { const d = obj(def, o).init(), was = Uint8Array.from(d); writeParam(d, par(def, k, o), v); return [...d.keys()].filter((i) => d[i] !== was[i]).map((i) => [i, d[i]]); };

test('sizes: common + sections + sounds, as the tables count them', () => {
  assert.equal(F.sizeOf('mp9000'), 22 + 27 * 2 + 51 * 2 + 272); assert.equal(F.sizeOf('mp9500'), 32 + 28 * 4 + 53 * 4 + 64 * 12);
  assert.deepEqual([F.INT('mp9000', 1), F.EXT('mp9000', 0), F.EXT('mp9000', 1), F.SOUNDS('mp9000')], [49, 76, 127, 178]); assert.deepEqual([F.INT('mp9500', 3), F.EXT('mp9500', 0), F.EXT('mp9500', 3), F.SOUNDS('mp9500')], [116, 144, 303, 356]);
  assert.equal(F.MODEL.mp9000.tones.length, 16); assert.equal(F.MODEL.mp9500.tones.length, 64);
});

test('settings at the numbers of the manual', () => {
  const nth = (def, start, k, v, no) => assert.deepEqual(byte(def, k, v), [[start + no - 1, v]], k);
  for (const [k, v, no] of [['transpose', 70, 3], ['split', 72, 5], ['eq3', 70, 10], ['effectType', 13, 11], ['reverbTime', 99, 14]]) nth(mp9000, 0, k, v, no);
  for (const [k, v, no] of [['tone', 9, 1], ['velSense', 90, 6], ['level', 50, 16], ['coarse', 70, 18], ['bendRange', 7, 22], ['voicing', 3, 27]]) nth(mp9000, 22, `il.${k}`, v, no);
  for (const [k, v, no] of [['channel', 9, 13], ['level', 50, 16], ['msb', 4, 19], ['ccA', 74, 21], ['valueD', 3, 31], ['pan', 30, 32], ['release', 100, 41], ['soloMode', 2, 43], ['sendRelease', 1, 51]]) nth(mp9000, 127, `eu.${k}`, v, no);
  for (const [k, v, no] of [['transpose', 70, 7], ['eq0', 58, 17], ['effectType', 20, 21], ['reverbTime', 3, 24]]) nth(mp9500, 0, k, v, no);
  for (const [k, v, no] of [['tone', 63, 1], ['velSense', 0, 6], ['level', 50, 17], ['fine', 70, 20], ['voicing', 2, 28]]) nth(mp9500, 32 + 28, `z2.${k}`, v, no);
  for (const [k, v, no] of [['channel', 9, 13], ['msb', 4, 18], ['level', 50, 21], ['ccA', 74, 23], ['valueD', 3, 33], ['fine', 70, 36], ['release', 100, 43], ['sendFine', 1, 48], ['sendRelease', 1, 53]]) nth(mp9500, 144 + 53 * 3, `z4.out.${k}`, v, no);
  // the zone switch and its mode also set which sections play
  const d = F.initSetup('mp9500'), at = (z, ext) => d[ext ? F.EXT('mp9500', z) + 6 : F.INT('mp9500', z) + 7]; writeParam(d, par(mp9500, 'z2.on'), 1); assert.deepEqual([d[12], at(1), at(1, true)], [1, 1, 0]); writeParam(d, par(mp9500, 'z2.mode'), 0); assert.deepEqual([d[8], at(1), at(1, true)], [0, 1, 1]); writeParam(d, par(mp9500, 'z2.mode'), 2); assert.deepEqual([d[8], d[2], at(1), at(1, true)], [2, 2, 0, 1]);
});

test('messages', () => {
  const d9 = F.initSetup('mp9000'), d5 = F.initSetup('mp9500'); assert.deepEqual(F.buildSetup('mp9000', d9, 2).slice(0, 6), [0xf0, 0x40, 2, 0x20, 0, 0x0b]); assert.deepEqual(F.buildChoose('mp9500', 64, 0), [0xf0, 0x40, 0, 0x30, 0, 0x0c, 64, 0xf7]);
  const all = F.buildAll('mp9000', Array(65).fill(d9)), half = F.buildAll('mp9500', Array(32).fill(d5), 0, 1); assert.equal(all.length, 7 + 65 * 450); assert.equal(half.length, 8 + 32 * 1124); assert.equal(half[6], 0x41);
  assert.equal(F.parse('mp9500', half).from, 32); assert.equal(F.parse('mp9000', all).list.length, 64); assert.equal(F.parse('mp9000', all.slice(0, -9)), null); assert.equal(F.parse('mp9000', F.buildSetup('mp9500', d5)), null);
  for (const [kind, def] of DEFS) { for (const p of obj(def, 'setup').params) assert.ok(p.offset < F.sizeOf(kind), p.key); assert.ok(F.initSetup(kind).every((v) => v < 128)); }
  assert.deepEqual([rateText(0, 127), rateText(13, 0), rateText(7, 127)], ['12.7 Hz', 'Slow', '100 %']);
});

test('sounds: a byte of the MP9000 is by setting, of the MP9500 by sound', () => {
  const nine = F.putSound('mp9000', F.initSetup('mp9000'), 3, Uint8Array.from({ length: 18 }, (_, i) => i + 1)); assert.deepEqual([nine[178 + 3], nine[178 + 16 + 3], nine[178 + 256 + 3]], [1, 2, 17]);
  const five = F.putSound('mp9500', F.initSetup('mp9500'), 3, Uint8Array.from({ length: 13 }, (_, i) => i + 1)); assert.deepEqual([five[356 + 36], five[356 + 47]], [1, 12]);
  for (const [kind, def] of DEFS) { const s = F.initSound(kind, 5); s[0] = 100; assert.deepEqual([...F.soundOf(kind, F.putSound(kind, F.initSetup(kind), 5, s), 5)], [...s]); assert.deepEqual([...setupAsSound(kind, soundAsSetup(kind, s))], [...s]); assert.equal(obj(def, 'sound').name(s), F.MODEL[kind].tones[5]); }
  const s = F.initSound('mp9500'); writeParam(s, par(mp9500, 'effectOn', 'sound'), 1); assert.equal(s[4], 3); writeParam(s, par(mp9500, 'reverbOn', 'sound'), 0); assert.equal(s[4], 2); assert.equal(readParam(s, par(mp9500, 'effectOn', 'sound')), 1);
});

test('read from the panel, store and the demo unit', async () => {
  for (const [kind, def] of DEFS) {
    const sim = def.simulate(), on = new Set(), sent = [], transport = { sim, on: (_e, f) => { on.add(f); return () => on.delete(f); }, emit: (_e, m) => { for (const f of [...on]) f(m); } }, ctx = { channel: 0, data: {} };
    const api = { g: { transport, ctx, emit() {} }, ctx, toast() {}, send: (m) => { for (const x of Array.isArray(m[0]) ? m : [m]) { sent.push(x); sim.handle(x); } } }, setup = obj(def, 'setup'), sound = obj(def, 'sound'), b = kind === 'mp9000' ? 0 : 1;
    assert.throws(() => setup.slots.store(b, 3, ctx, setup.init())); await setup.actions[b].run(api); assert.equal(setup.slots.names(b, ctx).length, kind === 'mp9000' ? 64 : 32);
    const d = await setup.slots.fetch(api, b, 3); assert.equal(setup.name(d), kind === 'mp9000' ? 'Demo 1-4' : 'Demo 5-4'); assert.equal(sent.at(-1)[6], kind === 'mp9000' ? 3 : 64 + 35); assert.deepEqual([...sim.now()], [...d]);
    F.putName(kind, d, 'Stored'); const msg = setup.slots.store(b, 3, ctx, d); api.send(msg); assert.equal(setup.name(sim.mem.stored[b * 32 + 3]), 'Stored'); assert.equal(setup.name(sim.mem.stored[b * 32 + 4]), kind === 'mp9000' ? 'Demo 1-5' : 'Demo 5-5'); assert.equal(def.gapAfter(msg), 8000);
    await sound.fetch(api); const s = await sound.slots.fetch(api, 0, 7); s[0] = 80; api.send(sound.slots.store(0, 7, ctx, s)); assert.equal(F.soundOf(kind, sim.mem.sounds, 7)[0], 80); assert.equal(def.libraryItems([sim.panel(b)[0]]).length, kind === 'mp9000' ? 80 : 32);
    const back = setup.fromCommon(setup.toCommon(d)); assert.deepEqual([...back.data], [...d]);
  }
  const other = obj(mp9500, 'setup').fromCommon(obj(mp9000, 'setup').toCommon(mp9000.simulate().mem.stored[1])).data; assert.equal(readParam(other, par(mp9500, 'z1.tone')), 0); assert.equal(readParam(other, par(mp9500, 'z2.on')), 1);
});
