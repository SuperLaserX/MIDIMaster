// The BK-5 editor: the Performance Lists, the settings, what goes out by MIDI, the translators, the demo unit.
// What the unit's own OS does with them is in roland-bk5-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { simulate } from '../js/devices/defs/roland-bk5.js';
import { moved } from '../js/devices/defs/roland-bk5-page.js';
import * as D from '../js/devices/defs/roland-bk5-data.js';
import { readParam, writeParam, writeShown, formatParam, paramRange } from '../js/core/model/memmap.js';
import { mixed } from './helpers/roland-bk5.js';

const o = def.objects[0], P = (k) => D.byKey.get(k), view = (k, d) => { const p = P(k); return p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p; }, get = (d, k) => readParam(d, P(k)), put = (d, k, v) => writeParam(d, P(k), v), shown = (k, d) => { const p = view(k, d); return formatParam(p, readParam(d, p)); };
/** Every setting: its value is one that it has, and its own value written again changes nothing. */
function check(d, what) {
  for (const p0 of D.PARAMS) {
    const p = view(p0.key, d); if (p.hidden) continue; const v = readParam(d, p); if (p.options) assert.ok(p.options.some(([x]) => x === v), `${what}: ${p.key} = ${v}`); else { const { min, max } = paramRange(p); assert.ok(v >= min && v <= max, `${what}: ${p.key} = ${v}`); }
    if (p.readOnly) continue; const e = Uint8Array.from(d); writeShown(e, p0, v, {}); assert.deepEqual(e, d, `${what}: ${p.key}, its own value changes nothing`);
  }
}

test('every setting has a text or a range for its value, writes only its own bits, and is in the file', () => {
  assert.equal(D.byKey.size, D.PARAMS.length); assert.ok(D.PARAMS.length > 240); const names = new Set(D.SECTIONS.map((s) => s.key)), filed = new Set(D.MAP); assert.deepEqual([D.MAP.length, filed.size], [D.FILED, D.FILED]);
  for (const p of D.PARAMS) { assert.ok(names.has(p.section), p.key); if (!p.readOnly) for (let i = 0; i < (p.size ?? 1); i++) assert.ok(filed.has(p.offset + i), p.key); } for (const seed of [0, 1, 2, 3]) check(seed ? mixed(seed) : o.init(), `performance ${seed}`);
});

test('Performance Lists: byte for byte, with all names; others are refused', () => {
  const all = [1, 2, 3].map((s) => mixed(s)), f = D.writeFile(all); assert.equal(f.length, 32 + 3 * 1252); assert.equal(String.fromCharCode(...f.slice(0, 20)), 'PRFS_BK5Ver01.00PERF'); const back = def.readFile('x.UPS', f); assert.deepEqual(back.map((x) => x.name), ['Mixed 1', 'Mixed 2', 'Mixed 3']); assert.deepEqual(D.writeFile(back.map((x) => x.data)), f);
  assert.equal(def.readFile('x.ups', f.slice(0, -1)), null); const bad = Uint8Array.from(f); bad[5] = 0; assert.equal(def.readFile('x.ups', bad), null); const n = o.nameField.set(all[0], 'Ä'.padEnd(60, 'b')); assert.equal(D.nameOf(n), '?'.padEnd(31, 'b')); assert.deepEqual([moved([1, 2, 3], 0, 2), moved([1, 2, 3], 2, 1), moved([1, 2], 0, -1)], [[2, 3, 1], [1, 3, 2], [1, 2]]);
});

test('the lists from the update of the unit: byte for byte, and every value has a text', { skip: !fs.existsSync('re/roland/arr/bk5fs') }, () => {
  for (const [name, n] of [['Music Assistant', 565], ['Factory Songs', 5]]) { const b = new Uint8Array(fs.readFileSync(`re/roland/arr/bk5fs/MASSIST.__${name}.UPS`)), all = D.readFile(b); assert.equal(all.length, n); assert.deepEqual(D.writeFile(all), b); for (const d of all) { check(d, D.nameOf(d)); assert.notEqual(shown('rhythm', d), ''); } }
});

test('effects: a new type starts with its values at the places of the sound engine', () => {
  const d = o.init(), w = (at) => d[at] + 256 * d[at + 1]; put(d, 'mfxType', 35); assert.deepEqual([d[0x157], d[0x159], view('mfx3', d).hidden, view('mfx4', d).label, w(0x15d + 8)], [35, 35, true, 'Chorus Balance', 50]); put(d, 'mfxType', 17); D.MFX[17][1].forEach((p, i) => assert.equal(w(0x15d + 2 * i), p[3]));
  put(d, 'choType', 5); assert.deepEqual([d[0x12c], ...Array.from({ length: 14 }, (_, i) => w(0x12f + 2 * i))], [2, 1, 200, 12, 1, 400, 12, 1, 600, 12, 62, 17, 32, 32, 32]); assert.deepEqual([3, 9, 13].map((i) => view(`cho${i}`, d).label), ['R Delay Sync', 'C Feedback', 'C Level']); put(d, 'revType', 9); assert.deepEqual([d[0x100], d[0x101], w(0x102), view('rev0', d).hidden, view('rev1', d).label], [1, 64, 5, true, 'Time']);
});

test('tones, Melody Intelligence, rhythm, tuning and the arranger as on the unit', () => {
  const d = o.init(); assert.match(shown('u1tone', d), /NaturalPiano/); put(d, 'u1group', 9); assert.deepEqual([d[0x77], d[0x338] & 1], [111, 1]); put(d, 'u1group', 0); assert.equal(d[0x338] & 1, 0); d.set([48, 4, 26], 0x7a); assert.equal(shown('u2tone', d), 'Jazz Gt.'); d.set([99, 3, 4], 0x7a); assert.equal(shown('u2tone', d), 'Tone 99/3/5');
  put(d, 'mitone', -2); const was = D.toneName(d, 0x8c); put(d, 'miType', 1); assert.equal(d[0x8c] & 128, 128); assert.notEqual(D.toneName(d, 0x8c), was); put(d, 'migroup', 3); assert.equal(d[0x8c] & 128, 0); const tone = [...d.slice(0x8c, 0x8f)]; put(d, 'miType', 5); assert.deepEqual([...d.slice(0x8c, 0x8f)], tone);
  for (let v = -100; v <= 100; v++) { put(d, 'u1fine', v); assert.equal(get(d, 'u1fine'), v); } put(d, 'rhythm', 3); assert.match(D.rhythmFile(d), /\.STL$/); assert.equal(D.rhythmName(d), shown('rhythm', d)); put(d, 'arrType', 4); assert.deepEqual([(d[0x1f1] >> 2) & 7, d[0x1f3] >> 7], [0, 1]); put(d, 'arrType', 1); assert.deepEqual([(d[0x1f1] >> 2) & 7, d[0x339] & 2, d[0x1f3] >> 7], [2, 2, 0]);
});

test('by MIDI only what the unit takes, on the channel of the part; the demo unit has it after', () => {
  const d = mixed(6), sim = simulate(), msgs = o.sendAll.build(d, {}), s = sim.state.data; for (const m of msgs) { assert.ok([0xb0, 0xc0, 0xf0].includes(m[0] & 0xf0)); assert.ok(m.every((x, i) => !i || i === m.length - 1 || (x >= 0 && x < 128))); assert.ok(def.describe(m), m.join()); sim.handle(Uint8Array.from(m)); if (m[0] === 0xf0) { assert.equal(m.slice(7, -1).reduce((a, b) => a + b, 0) % 128, 0); assert.ok(def.isOwn(m)); } }
  for (const p of D.PARTS) for (const at of [p.i, 0x11 + p.i, 0x1a + p.i, 0x23 + p.i]) assert.equal(s[at], d[at], p.key); assert.deepEqual(s.slice(0x159, 0x15d), d.slice(0x159, 0x15d)); for (const [i, p] of D.MFXORDER[d[0x157]].entries()) if (p) assert.equal(s[0x15d + 2 * i], d[0x15d + 2 * i]);
  assert.deepEqual(P('u2vol').send(100, {}, d), [[0xb5, 7, d[1] & 127]].map(([a, b]) => [a, b, 100])); assert.deepEqual(P('tempo').send(100, {}, d), []); assert.deepEqual(P('mfxDry').send(5, {}, d)[0].slice(7, -2), [0x18, 0, 2, 1, 5]); assert.deepEqual([o.sendAll.memory, def.defaultChannel], [false, 3]); assert.deepEqual(P('mfx29').send(0, {}, d)[0].slice(7, 11), [0x18, 0, 3, 5]);
});

test('translators: exact in the family; a sound goes to Upper 1, a split performance to upper and lower parts', () => {
  const d = mixed(7), c = o.toCommon(d); assert.deepEqual(o.fromCommon(c, o.init()).data, d); assert.deepEqual([c.kind, c.parts.length], ['performance', 3]);
  const one = o.fromCommon({ kind: 'patch', name: 'Lead', osc: [{ wave: 'rom:Clav. 2' }], voice: { mode: 'mono' }, amp: { level: 0.5 } }, o.init()); assert.match(shown('u1tone', one.data), /Clav\. 2/); assert.deepEqual([get(one.data, 'u1mono'), get(one.data, 'u1vol'), get(one.data, 'u2on')], [1, 64, 0]);
  const two = o.fromCommon({ kind: 'performance', name: 'Split', splitPoint: 60, parts: [{ on: true, name: 'NaturalPiano', low: 60, high: 127 }, { on: true, name: 'Ac.Bass', low: 0, high: 59 }], tempo: 98 }, o.init()); assert.match(shown('u1tone', two.data), /NaturalPiano/); assert.deepEqual([get(two.data, 'kbMode'), get(two.data, 'split'), get(two.data, 'lwon'), get(two.data, 'tempo'), D.nameOf(two.data)], [2, 36, 1, 98, 'Split']);
});

test('the page Remote: rhythm, section, performance, switches and scale tune; nothing when a channel is not set', () => {
  const r = def.objects.find((x) => x.key === 'remote'), d = r.init(), p = (k) => r.params.find((x) => x.key === k); assert.equal(d.length, r.size); assert.equal(new Set(r.params.map((x) => x.key)).size, r.params.length);
  assert.deepEqual([readParam(d, p('rch')), readParam(d, p('bch'))], [10, 13]); assert.deepEqual([p('rhythm').options.length, p('rhythm').options[0]], [305, [0, '001 Flood Pop']]); assert.deepEqual(p('rhythm').send(0, {}, d), [[0xb9, 0, 6], [0xb9, 32, 1], [0xc9, 0]]);
  writeParam(d, p('section'), 2); assert.deepEqual(p('section').send(2, {}, d), [[0xc9, 64]]); assert.deepEqual(p('rvol').send(90, {}, d), [[0xb9, 7, 90]]); writeParam(d, p('perf'), 1023); assert.deepEqual(p('perf').send(1023, {}, d), [[0xbc, 0, 122], [0xbc, 32, 7], [0xcc, 127]]); assert.match(def.describe([0xbc, 0, 122]), /performance/);
  assert.equal(p('sw25'), undefined); assert.deepEqual(p('sw26').send(0, {}, d), [[0xbc, 0x63, 0x4f, 0x62, 0x26, 6, 0, 0x63, 0x7f, 0x62, 0x7f]]); assert.equal(def.describe(p('sw26').send(0, {}, d)[0]), 'BK-5 Melody Intelligence off');
  writeParam(d, p('sc1'), -10); const m = p('sc1').send(-10, {}, d); assert.deepEqual(m.map((q) => q[6]), [0x14, 0x16, 0x1a]); assert.deepEqual([m[0][8], m[0][9]], [64, 54]); assert.equal(def.describe(m[2]), 'BK-5 Lower scale tune');
  writeParam(d, p('rch'), 0); writeParam(d, p('bch'), 0); for (const x of r.params) if (!/^sc/.test(x.key)) assert.deepEqual(x.send(1, {}, d), [], x.key); assert.ok(p('rhythm').dynamic(d).hidden);
});

test('the numbers of the tones are those of the tone list in the manual', () => {
  const at = (n) => D.FLAT.find((t) => t[5] === n)?.slice(0, 4); assert.deepEqual([at(64), at(144), at(1037), at(1175)], [['B3 Sermon', 12, 4, 16], ['Warm Drive', 65, 4, 29], ['Steel Drums', 0, 4, 114], ['Footsteps', 5, 4, 126]]); assert.deepEqual(D.FLAT.map((t) => t[5]).filter(Boolean), Array.from({ length: 1175 }, (_, i) => i + 1)); assert.equal(D.FLAT.find((t) => t[0] === 'Pro Stage' && t[2] === 4 && t[3] === 4 && t[1] === 83)[4], 10);
});
