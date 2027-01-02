// The E-A7 editor: the UPG Lists, the settings, what goes out by MIDI, the translators, the demo unit.
// What the unit's own OS does with them is in roland-ea7-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { simulate } from '../js/devices/defs/roland-ea7.js';
import * as D from '../js/devices/defs/roland-ea7-data.js';
import { readParam, writeParam, writeShown, formatParam, paramRange } from '../js/core/model/memmap.js';
import { mixed } from './helpers/roland-ea7.js';

const o = def.objects[0], P = (k) => D.byKey.get(k), view = (k, d) => { const p = P(k); return p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p; }, get = (d, k) => readParam(d, P(k)), put = (d, k, v) => writeParam(d, P(k), v), shown = (k, d) => { const p = view(k, d); return formatParam(p, readParam(d, p)); };
/** Every setting: its value is one that it has, and its own value written again changes nothing. */
function check(d, what) {
  for (const p0 of D.PARAMS) {
    const p = view(p0.key, d); if (p.hidden) continue; const v = readParam(d, p); if (p.options) assert.ok(p.options.some(([x]) => x === v), `${what}: ${p.key} = ${v}`); else { const { min, max } = paramRange(p); assert.ok(v >= min && v <= max, `${what}: ${p.key} = ${v}`); }
    if (p.readOnly) continue; const e = Uint8Array.from(d); writeShown(e, p0, v, {}); assert.deepEqual(e, d, `${what}: ${p.key}, its own value changes nothing`);
  }
}

test('every setting has a text or a range for its value, writes only its own bits, and is in the file', () => {
  assert.equal(D.byKey.size, D.PARAMS.length); assert.ok(D.PARAMS.length > 420); const names = new Set(D.SECTIONS.map((s) => s.key)), filed = new Set(D.MAP); assert.deepEqual([D.MAP.length, filed.size], [D.FILED, D.FILED]);
  for (const p of D.PARAMS) { assert.ok(names.has(p.section), p.key); if (!p.readOnly) for (let i = 0; i < (p.size ?? 1); i++) assert.ok(filed.has(p.offset + i), p.key); } for (const seed of [0, 1, 2, 3]) check(seed ? mixed(seed) : o.init(), `program ${seed}`);
});

test('no two settings write the same bits', () => {
  const used = new Map(), base = mixed(5); for (const p of D.PARAMS) { if (p.readOnly || p.relayout || /group$|tone$|phrase$/.test(p.key) || view(p.key, base).hidden) continue; const bits = new Set(), v = view(p.key, base), vals = v.options ? v.options.map(([x]) => x) : [v.min, v.max, ...Array.from({ length: 12 }, (_, i) => 1 << i).filter((x) => x <= v.max)]; const zero = Uint8Array.from(base); writeParam(zero, p, vals[0]); for (const x of vals) { const e = Uint8Array.from(zero); writeParam(e, p, x); e.forEach((y, i) => { const c = y ^ zero[i]; for (let k = 0; k < 8; k++) if (c >> k & 1) bits.add(i * 8 + k); }); } for (const b of bits) { assert.ok(!used.has(b), `${p.key} and ${used.get(b)} at ${(b >> 3).toString(16)} bit ${b & 7}`); used.set(b, p.key); } }
  assert.ok(used.size > 1200);
});

test('UPG Lists: byte for byte, with all names; others are refused', () => {
  const all = [1, 2, 3].map((s) => mixed(s)), f = D.writeFile(all); assert.equal(f.length, 32 + 3 * 1574); assert.equal(String.fromCharCode(...f.slice(0, 20)), 'UPS0_KY6Ver01.00PERF'); const back = def.readFile('x.UPS', f); assert.deepEqual(back.map((x) => x.name), ['Mixed 1', 'Mixed 2', 'Mixed 3']); assert.deepEqual(D.writeFile(back.map((x) => x.data)), f);
  assert.equal(def.readFile('x.ups', f.slice(0, -1)), null); const bad = Uint8Array.from(f); bad[5] = 0x31; assert.equal(def.readFile('x.ups', bad), null); const n = o.nameField.set(all[0], 'Ä'.padEnd(60, 'b')); assert.equal(D.nameOf(n), '?'.padEnd(D.SHOWN, 'b'));
});

test('the list that the unit has from the factory: byte for byte, and every value has a text', { skip: !fs.existsSync('re/roland/arr/ea7fs/00/My UPSs/My UPS 000.UPS') }, () => {
  const b = new Uint8Array(fs.readFileSync('re/roland/arr/ea7fs/00/My UPSs/My UPS 000.UPS')), all = D.readFile(b); assert.ok(all.length > 0); assert.deepEqual(D.writeFile(all), b); for (const d of all) { check(d, D.nameOf(d)); assert.notEqual(shown('style', d), ''); }
});

test('switches, effects and pads as on the unit', () => {
  const d = o.init(), w = (at) => d[at] + 256 * d[at + 1]; put(d, 'u3on', 1); assert.equal(d[0x1f3] & 16, 16); put(d, 'mfxType', 82); assert.deepEqual([view('mfx19', d).label, shown('mfx19', d)], ['Input Type', 'Organ']); put(d, 'mfx19', 1); assert.deepEqual([shown('mfx19', d), w(0x15d + 38)], ['VTW', 1]);
  put(d, 'u1pan', 0); assert.equal(shown('u1pan', d), 'L64'); put(d, 'zone', 3); assert.equal(d[0x1f5] >> 6, 3); put(d, 'scVal3', -14); assert.deepEqual([d[0x3b9] & 127, shown('scVal3', d)], [50, '-14']);
  put(d, 'p1type', 2); assert.ok(!view('p1tone', d).hidden && view('p1phrase', d).hidden); put(d, 'p1type', 1); assert.ok(view('p1tone', d).hidden && !view('p1phrase', d).hidden); put(d, 'style', 3); assert.match(D.styleFile(d), /\.STL$/); assert.deepEqual([d[0xa7], d[0xa8]], [0, 3]);
  put(d, 'u1group', D.DRUMGROUP); assert.deepEqual([d[0x77], d[0x338] & 1], [111, 1]); put(d, 'u1group', 0); assert.equal(d[0x338] & 1, 0); d.set([99, 3, 4], 0x7a); assert.equal(D.toneName(d, 0x7a), 'Tone 99/3/5');
  for (let v = -100; v <= 100; v++) { put(d, 'u1fine', v); assert.equal(get(d, 'u1fine'), v); }
});

test('by MIDI only what the unit takes, on the channel of the part; the demo unit has it after', () => {
  const d = mixed(6), sim = simulate(), msgs = o.sendAll.build(d, {}), s = sim.state.data; for (const m of msgs) { assert.ok([0xb0, 0xc0, 0xf0].includes(m[0] & 0xf0)); assert.ok(m.every((x, i) => !i || i === m.length - 1 || (x >= 0 && x < 128))); assert.ok(def.describe(m), m.join()); sim.handle(Uint8Array.from(m)); if (m[0] === 0xf0) { assert.equal(m.slice(m[3] === 0x42 ? 5 : 8, -1).reduce((a, b) => a + b, 0) % 128, 0); assert.ok(def.isOwn(m)); } }
  for (const p of D.PARTS) for (const at of [p.i, 0x11 + p.i, 0x1a + p.i, 0x23 + p.i]) assert.equal(s[at] & 127, d[at] & 127, p.key); assert.deepEqual(s.slice(0x159, 0x15d), d.slice(0x159, 0x15d)); for (const [i, p] of D.MFXORDER[d[0x157]].entries()) if (p) assert.equal(s[0x15d + 2 * i], d[0x15d + 2 * i]);
  assert.deepEqual(P('u3vol').send(100, {}, d).map((m) => m[0]), [0xbc]); assert.deepEqual(P('tempo').send(100, {}, d), []); assert.deepEqual(P('mfxDry').send(5, {}, d)[0].slice(0, 13), [0xf0, 0x41, 0x10, 0, 0, 0, 0x1f, 0x12, 0x18, 0, 2, 1, 5]); assert.deepEqual([o.sendAll.memory, def.defaultChannel], [false, 3]);
  assert.deepEqual(sim.handle(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])), [[0xf0, 0x7e, 0x10, 6, 2, 0x41, 0x1f, 3, 0, 0, 0, 7, 1, 0, 0xf7]]);
});

test('translators: exact in the family; a sound goes to Upper 1, a split performance to upper and lower parts', () => {
  const d = mixed(7), c = o.toCommon(d); assert.deepEqual(o.fromCommon(c, o.init()).data, d); assert.deepEqual([c.kind, c.parts.length], ['performance', 4]);
  const one = o.fromCommon({ kind: 'patch', name: 'Lead', osc: [{ wave: 'rom:Clav. 2' }], voice: { mode: 'mono' }, amp: { level: 0.5 } }, o.init()); assert.match(shown('u1tone', one.data), /Clav\. ?2/); assert.deepEqual([get(one.data, 'u1mono'), get(one.data, 'u1vol'), get(one.data, 'u2on'), get(one.data, 'u3on')], [1, 64, 0, 0]);
  const two = o.fromCommon({ kind: 'performance', name: 'Split', splitPoint: 60, parts: [{ on: true, name: 'NaturalPiano', low: 60, high: 127 }, { on: true, name: 'Ac.Bass', low: 0, high: 59 }], tempo: 98 }, o.init()); assert.match(shown('u1tone', two.data), /NaturalPiano/); assert.deepEqual([get(two.data, 'kbMode'), shown('split', two.data), get(two.data, 'lwon'), get(two.data, 'tempo'), D.nameOf(two.data)], [2, 'C4', 1, 98, 'Split']);
});

test('scale tune: the messages of the MIDI Implementation, for the parts and keys that are on', () => {
  const d = o.init(); for (let i = 0; i < 12; i++) put(d, `scOn${i}`, 1); [-6, 45, -2, -12, -51, -8, 43, -4, 47, 0, -10, -49].forEach((v, i) => put(d, `scVal${i}`, v)); for (const k of ['u1', 'u2', 'u3', 'lw']) put(d, `sc${k}`, k === 'u1' ? 1 : 0);
  assert.deepEqual(P('scVal0').send(0, {}, d), [[0xf0, 0x41, 0x10, 0x42, 0x12, 0x50, 0x14, 0x40, 0x3a, 0x6d, 0x3e, 0x34, 0x0d, 0x38, 0x6b, 0x3c, 0x6f, 0x40, 0x36, 0x0f, 0x63, 0xf7]]); // the example of the document, for Upper 1
  put(d, 'scOn1', 0); assert.equal(P('scOn1').send(0, {}, d)[0][9], 64); put(d, 'scu1', 0); assert.deepEqual(P('scu1').send(0, {}, d)[0].slice(8, 20), Array(12).fill(64)); assert.deepEqual(P('scVal0').send(0, {}, d), []); assert.match(def.describe(P('scu1').send(0, {}, d)[0]), /Upper 1 scale/);
});

test('the page Remote: styles, User Programs and part switches, nothing when the channel is not set', () => {
  const r = def.objects.find((x) => x.key === 'remote'), d = r.init(), p = (k) => r.params.find((x) => x.key === k); assert.equal(d.length, r.size); assert.equal(new Set(r.params.map((x) => x.key)).size, r.params.length);
  assert.deepEqual(p('sw10').send(0, {}, d), [[0xbc, 0x63, 0x4f, 0x62, 0x10, 6, 0, 0x63, 0x7f, 0x62, 0x7f]]); assert.equal(def.describe(p('sw10').send(1, {}, d)[0]), 'E-A7 Upper 1 on');
  const style = p('rstyle').options.find(([, n]) => n === '0012 Flood Pop')[0]; writeParam(d, p('rstyle'), style); writeParam(d, p('rsection'), p('rsection').options.find(([, n]) => n === 'Variation 3')[0]); assert.deepEqual(p('rstyle').send(0, {}, d), [[0xb9, 0, 6], [0xb9, 32, 1], [0xc9, 8]]); assert.deepEqual(p('rsection').send(0, {}, d), [[0xc9, 8]]);
  writeParam(d, p('rupg'), 3); assert.deepEqual(p('rupg').send(3, {}, d), [[0xbc, 0, 122], [0xbc, 32, 0], [0xcc, 3]]); assert.equal(def.describe([0xbc, 0, 122]), 'E-A7 User Program bank');
  writeParam(d, p('bch'), 0); writeParam(d, p('sch'), 0); for (const x of r.params) assert.deepEqual(x.send(1, {}, d), [], x.key);
  const on = D.byKey.get('s2on'); assert.deepEqual(on.send(0, {}, D.initProgram()), [[0xbc, 0x63, 0x4f, 0x62, 0x1c, 6, 0, 0x63, 0x7f, 0x62, 0x7f]]);
});
