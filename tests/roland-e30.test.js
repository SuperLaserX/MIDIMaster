// Roland E-30 (docs/devices/roland-e30.md) against the MIDI Implementation of its owner's manual.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/roland-e30.js';
import * as E from '../js/devices/defs/roland-e30-data.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';

const program = def.objects[0], par = (k) => { const p = program.params.find((x) => x.key === k); assert.ok(p, k); return p; };
const hex = (s) => s.split(' ').map((x) => parseInt(x, 16));

test('requests as the manual prints them', () => {
  const printed = { 0: '00 61 7F 00 00 50 50', 1: '00 62 4F 00 00 50 7F', 7: '00 66 2F 00 00 50 1B', 8: '00 66 7F 00 00 50 4B', 16: '00 6B 7F 00 00 50 46', 24: '00 70 7F 00 00 50 41', 32: '00 75 7F 00 00 50 3C', 47: '00 7F 2F 00 00 50 02' };
  for (const [n, s] of Object.entries(printed)) assert.deepEqual(E.askProgram(Number(n)), hex(`F0 41 10 33 11 ${s} F7`));
  assert.deepEqual(E.askBlock(0), hex('F0 41 10 33 11 01 40 00 00 40 00 7F F7')); assert.deepEqual(E.askBlock(6), hex('F0 41 10 33 11 07 40 00 00 40 00 79 F7'));
  assert.equal(program.slots.slotLabel(0, 47), '#68');
});

test('lists', () => {
  assert.equal(E.TONES.length, 128); for (const [n, t] of [[24, 'Trumpet 1'], [56, 'Strings 1'], [64, 'Orche Hit 1'], [80, 'Acou Bass 1'], [104, 'Lead 1'], [127, 'Triangle']]) assert.equal(E.TONES[n], t);
  assert.deepEqual([E.tonePlace(24), E.tonePlace(127)], ['A41', 'B88']); assert.equal(E.STYLES.length, 48); assert.equal(E.EFFECTS.length, 34);
  assert.deepEqual([[0, 0], [8, 0], [31, 0], [31, 1], [32, 0], [48, 0], [55, 1]].map(([v, x]) => E.styleChange(v, x)), [0, 16, 55, 63, 64, 96, 111]);
});

test('settings at the bytes and bits of the manual', () => {
  const put = (k, v) => { const d = new Uint8Array(E.SIZE); writeParam(d, par(k), v); return [...d.keys()].filter((i) => d[i]).map((i) => [i, d[i]]); };
  for (const [k, v, at, b] of [['upperOn', 1, 0, 0x80], ['acc1Volume', 77, 2, 77], ['mbassVolume', 5, 3, 5], ['drumsVolume', 5, 4, 5], ['effectVolume', 5, 5, 5], ['abassVolume', 5, 8, 5], ['mbassTone', 80, 0x0b, 80], ['style', 48, 0x0c, 48], ['pad4', 112, 0x10, 112],
    ['velocityOn', 1, 0x1a, 0x80], ['tempo', 250, 0x1b, 250], ['upperShift', -96, 0x1e, 160], ['lowerLow', 40, 0x1f, 40], ['mbassHigh', 40, 0x2f, 40], ['drumsLow', 40, 0x31, 40], ['effectShift', 12, 0x36, 12], ['rxHigh', 40, 0x38, 40], ['arrHigh', 59, 0x3b, 59],
    ['foot', 7, 0x3e, 0x70], ['upperChannel', 3, 0x3f, 3], ['abassMidi', 1, 0x44, 0x80], ['mbassChannel', 1, 0x45, 1], ['styleChannel', 9, 0x4a, 9], ['transpose', -11, 0x4b, 21 << 3], ['bend', 7, 0x4b, 7], ['balanceB', 1, 0x4c, 0x80], ['programs', 1, 0x4c, 0x20], ['thru', 1, 0x4c, 8], ['balance3', 1, 0x4c, 4],
    ['volumes', 1, 0x4d, 0x40], ['reverbType', 7, 0x4d, 0x38], ['padSync', 1, 0x4e, 0x80], ['chordInt', 1, 0x4e, 1], ['syncStart', 1, 0x4f, 0x80], ['reverb', 1, 0x4f, 0x20], ['variation', 1, 0x4f, 4], ['transposeOn', 1, 0x4f, 1]]) assert.deepEqual(put(k, v), [[at, b]], k);
  const d = E.initProgram(); for (const p of program.params) { const v = readParam(d, p), ok = p.options ? p.options.some(([x]) => x === v) : v >= p.min && v <= p.max; assert.ok(ok, `${p.key} ${v}`); }
});

test('data: low four bits first; answers cut anywhere', () => {
  const d = E.initProgram(), m = E.buildProgram(1, d); assert.equal(m.length, 5 + 3 + 160 + 2); assert.deepEqual(m.slice(5, 8), [0, 0x62, 0x4f]); assert.deepEqual(m.slice(8, 10), [0x0a, 0x0d]); // 90 and On = DA
  assert.deepEqual([...E.gather([m]).user.get(1)], [...d]); assert.equal(E.parse(m.map((v, i) => (i === 9 ? v ^ 1 : v))), null);
  const parts = E.buildBlock(2, new Uint8Array(E.BLOCK)); assert.equal(parts.length, 64); assert.deepEqual(parts[1].slice(5, 8), [3, 0x41, 0]); assert.equal(E.gather(parts).blocks.get(2).got, E.BLOCK); assert.equal(def.libraryItems(parts)[0].label, 'Song 3');
});

test('demo unit: read, store, listen, Head Library', async () => {
  const sim = def.simulate(), api = { ctx: {}, request: async (ask, match, decode) => { for (const m of sim.handle(ask)) if (match(m)) return decode(m); throw new Error('no answer'); } };
  const d = await program.slots.fetch(api, 0, 9); assert.equal(d[0x1b], 99); d[0x1b] = 111; sim.handle(program.slots.store(0, 9, {}, d)); assert.equal(sim.mem.user[9][0x1b], 111); assert.equal(sim.mem.user[8][0x1b], 98);
  assert.deepEqual(program.slots.recall(0, 9, {}), [0xcb, 9]); const l = E.listen(E.initProgram()); assert.deepEqual([l[0], l[1], l.at(-1)], [[0xc3, 0], [0xb3, 7, 114], [0xc9, 0]]);
  assert.deepEqual([...program.fromCommon(program.toCommon(d)).data], [...d]);
  const { data } = program.fromCommon({ kind: 'performance', parts: [{ name: 'Strings 1', level: 0.5 }, { name: 'Acou Bass 1', high: 50 }] }); assert.deepEqual([data[9], data[0], data[0x0a], data[0x20], data[3] & 128], [56, 0x80 | 50, 80, 50, 0]);
  for (const step of def.fullDump.slice(0, 51)) { const got = sim.handle(step.bytes()); assert.ok(got.every(step.accept) && step.expect(got), step.label); }
});
