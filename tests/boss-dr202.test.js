// Boss DR-202: the numbers of its MIDI implementation, kits by bank and program, NRPNs and RPNs, dumps, translation.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { KITS, ROLLS, DRUMS, DRUM_ROWS, BASS_ROWS, areaOf, bassChannel } from '../js/devices/defs/boss-dr202.js';
import { readParam, writeShown, formatParam, paramRange, writeParam } from '../js/core/model/memmap.js';
import { param } from './helpers/cc-unknown.js';

const [drums, bass] = def.objects, ctx = { channel: 9, settings: {} };
const put = (o, d, key, v) => { const p = param(o, key); writeShown(d, p, v, ctx); p.after?.(d, v, ctx); return p.send(v, ctx, d); };
let seed = 3; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const fill = (o) => { const d = o.init(); for (const p of o.params) { const { min, max } = paramRange(p); writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : min + rnd(max - min + 1)); } return d; };

test('lists of the manual', () => {
  assert.equal(KITS.length, 128); assert.deepEqual([27, 28, 29, 34, 35, 39, 40, 48, 49, 50, 53, 54, 65, 66, 74, 75, 77, 78, 80, 82, 94, 95, 102, 103, 107, 108, 112, 116, 117, 120, 127].map((i) => KITS[i]), ['HipHop 28', 'BASS', 'Abstract 1', 'Abstract 6', 'TR-808 1', '606 DST', 'House 1', 'House 9', 'Eurobeat', 'Jungle 1', 'Jungle 4', "Drum'n'Bs 1", "Drum'n'Bs 12", 'Techno 1', 'Techno 9', 'Electro 1', 'Hardcore', 'Industrial1', 'Ambient 1', 'Acid Jazz 1', 'Acid Jazz 13', 'Latin 1', 'Latin 8', 'Big Beat 1', 'Big Beat 5', 'Rock 1', 'Hard Rock', 'Latin Rock', 'Jazz 1', 'R&B', 'Percussion']);
  assert.equal(ROLLS.length, 68); assert.deepEqual([7, 21, 26, 27, 30, 33, 35, 36, 44, 45, 56, 57, 64, 65, 67].map((i) => ROLLS[i]), ['Flat Dir', 'Lo-Fi 1', 'Hi-Fi 3', 'Lo-Fi 1 Alt', 'Lo-Fi 1 Dir 1', 'Lo-Fi 1 Dir 2', 'Lo-Fi 3 Dir 2', 'Hi-Fi 1 Alt', 'Hi-Fi 3 Dir 2', 'Phrase 1 Dir', 'Phrase 12 Dir', 'Fill 1', 'Fill 8', 'Flam 1', 'Flam 3']);
  assert.deepEqual(DRUMS.map((x) => x[2]), [36, 35, 38, 40, 42, 46, 50, 51, 47, 49, 43, 60, 61]); assert.equal(DRUM_ROWS.length, 10 + 1 + 39 - 0);
});
test('messages of the drum part', () => {
  const d = drums.init(); assert.deepEqual(drums.sendAll.build(d, ctx), []);
  assert.deepEqual(put(drums, d, 'kit', 40), [[0xb9, 0, 81], [0xb9, 32, 0], [0xc9, 40]]); assert.deepEqual(put(drums, d, 'kit', 130), [[0xb9, 0, 85], [0xb9, 32, 0], [0xc9, 2]]);
  assert.deepEqual(put(drums, d, 'snare2.reso', 14), [[0xb9, 99, 0x16], [0xb9, 98, 40], [0xb9, 6, 14]]); assert.deepEqual(put(drums, d, 'decay', 114), [[0xb9, 99, 1], [0xb9, 98, 0x64], [0xb9, 6, 114]]); assert.equal(formatParam(param(drums, 'decay'), 114), '+50');
  assert.deepEqual(put(drums, d, 'roll', 67), [[0xb9, 18, 67]]); assert.deepEqual(put(drums, d, 'rollspeed', 1), [[0xb9, 19, 1]]); assert.deepEqual(put(drums, d, 'reverb', 1), [[0xb9, 91, 1]]); assert.deepEqual(put(drums, d, 'flanger', 1), [[0xb9, 93, 1]]);
  put(drums, d, 'kit', 3); assert.ok(readParam(d, param(drums, 'snare2.reso')) < 14, 'another kit: unknown again'); assert.equal(readParam(d, param(drums, 'roll')), 67);
});
test('messages of the bass part, on its own channel', () => {
  const d = bass.init(); assert.equal(bassChannel(ctx), 1); assert.equal(bassChannel({ settings: { dr202Bass: 5 } }), 5);
  assert.deepEqual(put(bass, d, 'cutoff', 80), [[0xb1, 99, 1], [0xb1, 98, 0x20], [0xb1, 6, 80]]); assert.deepEqual(put(bass, d, 'range', 7), [[0xb1, 101, 0], [0xb1, 100, 0], [0xb1, 6, 7]]); assert.deepEqual(put(bass, d, 'tune', 8192), [[0xb1, 101, 0], [0xb1, 100, 1], [0xb1, 6, 64], [0xb1, 38, 0]]);
  assert.deepEqual(put(bass, d, 'porta', 127), [[0xb1, 65, 127]]); assert.equal(bass.sendAll.build(d, ctx).length, 11); const p = param(bass, 'tune'); for (const v of [0, 5000, 8192, 16383]) assert.equal(p.format(p.parse(p.format(v))), p.format(v));
});
test('what is sent comes back; the demo unit follows', () => {
  for (const o of [drums, bass]) for (let i = 0; i < 5; i++) { const f = fill(o); let b = o.init(); for (const m of o.sendAll.build(f, ctx)) { assert.ok(m.every((x) => Number.isInteger(x) && x >= 0 && x < 256)); b = o.receive(m, b, ctx) ?? b; } assert.deepEqual(b, f, o.key); }
  assert.equal(drums.receive([0xc1, 3], drums.init(), ctx), null); const s = def.simulate(); for (const m of [[0xb0, 0, 85], [0xb0, 32, 0], [0xc0, 4]]) assert.deepEqual(s.handle(m), []); assert.equal(readParam(s.state.drums.data, param(drums, 'kit')), 132);
});
test('dumps are kept whole and only sent whole', () => {
  const dump = (a, data) => { const body = [a, 0, 0, 0, ...data]; return [0xf0, 0x41, 0x10, 0, 0x13, 0x12, ...body, (128 - (body.reduce((x, y) => x + y, 0) & 127)) & 127, 0xf7]; };
  const k = dump(0, [1, 2, 3]), k2 = dump(0x2f, [5]), g = dump(0x40, [9]), s = dump(0x6f, [7]); assert.deepEqual([k, k2, g, s].map((m) => areaOf(m)[0]), ['kits', 'kits', 'settings', 'songs']); assert.equal(areaOf(dump(0x30, [1])), null); const bad = [...k]; bad[10] ^= 1; assert.equal(areaOf(bad), null); assert.ok(def.neverSend(bad)); assert.equal(def.neverSend(k), null);
  const items = def.libraryItems([k, k2, g, s]); assert.deepEqual(items.map((x) => [x.key, x.msgs.length]), [['kits', 2], ['settings', 1], ['songs', 1]]); assert.match(def.sendQuestion([k]).text, /replaces/); assert.equal(def.sendQuestion([[0xb0, 1, 1]]), null);
  assert.ok(def.neverSend([0xf0, 0x41, 0x10, 0, 0x13, 0x11, 0, 0, 0, 0, 0x30, 0, 0, 0, 0x50, 0xf7]));
});
test('translators', () => {
  for (const o of [drums, bass]) { const f = fill(o); assert.deepEqual(o.fromCommon(JSON.parse(JSON.stringify(o.toCommon(f))), o.init()).data, f); assert.ok(!/NaN/.test(JSON.stringify(o.toCommon(o.init())))); }
  const { data, report } = drums.fromCommon({ model: 1, kind: 'rhythm', name: 'TR-909', notes: [{ note: 36 }, { note: 56, label: 'Cowbell' }] }, drums.init()); assert.equal(readParam(data, param(drums, 'kit')), 37); assert.deepEqual(report.dropped, ['Cowbell (no such drum)']);
  const c = { model: 1, kind: 'patch', osc: [{ on: true, wave: 'saw' }], filter: { cutoff: 0.5 }, amp: { env: { decay: 0.2 } } }; assert.ok(Math.abs(bass.toCommon(bass.fromCommon(c, bass.init()).data).filter.cutoff - 0.5) < 0.02);
  assert.equal(BASS_ROWS.length, 11);
});
