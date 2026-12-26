// The G-70 editor: the User Program file, its settings, what goes out by MIDI, the translators, the demo unit.
// What the unit's own OS does with them is in roland-g70-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { simulate } from '../js/devices/defs/roland-g70.js';
import * as D from '../js/devices/defs/roland-g70-data.js';
import { readParam, writeParam, writeShown, formatParam, paramRange } from '../js/core/model/memmap.js';
import { mixed } from './helpers/roland-g70.js';

const o = def.objects[0], P = (k) => D.byKey.get(k), view = (k, d) => { const p = P(k); return p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p; }, get = (d, k) => readParam(d, P(k)), put = (d, k, v) => writeParam(d, P(k), v), shown = (k, d) => { const p = view(k, d); return formatParam(p, readParam(d, p)); };

test('every setting has a text or a range for its value and writes only its own bits', () => {
  assert.equal(new Set(D.PARAMS.map((p) => p.key)).size, D.PARAMS.length); assert.ok(D.PARAMS.length > 650); const names = new Set(D.SECTIONS.map((s) => s.key));
  for (const seed of [0, 1, 2, 3]) {
    const d = seed ? mixed(seed) : o.init();
    for (const p0 of D.PARAMS) {
      assert.ok(names.has(p0.section), p0.key); const p = view(p0.key, d); if (p.hidden) continue; const v = readParam(d, p); if (p.options) assert.ok(p.options.some(([x]) => x === v), `${p.key} = ${v}`); else { const { min, max } = paramRange(p); assert.ok(v >= min && v <= max, `${p.key} = ${v}`); }
      if (p.readOnly) continue; const e = Uint8Array.from(d); writeShown(e, p0, v, {}); assert.deepEqual(e, d, `${p.key}: its own value changes nothing`);
    }
  }
});

test('effect values: a new type starts with its values, two bytes with the low one first', () => {
  const d = o.init(); put(d, 'mfxType', 17); D.MFX[17][1].forEach((p, i) => { assert.equal(d[0x15d + 2 * i] + 256 * d[0x15e + 2 * i], p[3]); }); assert.equal(d[0x159], 17); const delay = D.MFX[73][1].findIndex((p) => p[2] > 255); put(d, 'mfxType', 73); assert.ok(delay >= 0); put(d, `mfx${delay}`, 700); assert.deepEqual([d[0x15d + 2 * delay], d[0x15e + 2 * delay]], [700 & 255, 2]);
  for (const [name, list] of [...D.MFX, ...D.REVERB, ...D.CHORUS]) for (const [label, min, max, first] of list) assert.ok(label && first >= min && first <= max, `${name} ${label}`); assert.deepEqual([D.MFX.length, D.REVERB.length, D.CHORUS.length], [84, 12, 6]);
  // places of the sound engine that no page shows, and the delay of the chorus: the unit keeps them in another order than its page
  const w = (at) => d[at] + 256 * d[at + 1]; put(d, 'mfxType', 35); assert.deepEqual([view('mfx3', d).hidden, view('mfx4', d).label, w(0x15d + 8), w(0x15d + 10)], [true, 'Chorus Balance', 50, 106]); put(d, 'choType', 5); assert.deepEqual(Array.from({ length: 14 }, (_, i) => w(0x12f + 2 * i)), [1, 200, 12, 1, 400, 12, 1, 600, 12, 62, 17, 32, 32, 32]);
  put(d, 'revType', 9); assert.deepEqual([d[0x100], d[0x101], d[0x102], view('rev0', d).hidden, view('rev1', d).label], [1, 64, 5, true, 'Time']); put(d, 'revType', 3); assert.deepEqual([d[0x100], d[0x102], shown('rev0', d)], [5, 4, 'HALL2'.replace('HALL', 'Hall')]);
});

test('tones: the group and the tone of each part, drum sets, a tone from the style, one that the unit does not know', () => {
  const d = o.init(); assert.equal(shown('u1tone', d), 'The Grand X'); put(d, 'u1group', D.GROUPS.length - 1); assert.deepEqual([d[0x77], d[0x338] & 1], [120, 1]); put(d, 'u1group', 0); assert.equal(d[0x338] & 1, 0); assert.equal(view('u1tone', d).options.length < 120, true);
  assert.equal(get(d, 's2group'), -2); assert.equal(view('s2tone', d).hidden, true); put(d, 's2group', 9); assert.equal(d[0x95] & 128, 0); put(d, 's2group', -2); assert.equal(d[0x95] & 128, 128); d.set([99, 3, 4], 0x7a); assert.equal(shown('u2tone', d), 'Tone 99/3/5'); const e = Uint8Array.from(d); writeShown(e, P('u2tone'), -1, {}); assert.deepEqual(e, d); assert.equal(D.STYLEPARTS.length, 8);
});

test('vocal harmonist, guitar mode, harmonic bars, fine tune as on the unit', () => {
  const d = o.init(); put(d, 'harmony', 2); put(d, 'enType', 0x2e); assert.deepEqual([d[0x2c0], view('smType', d).hidden, view('eng0', d).hidden], [0x2e, true, false]); put(d, 'enrm', 0x77); assert.deepEqual([d[0x2ff], d[0x300]], [0x40, 8]);
  const s = o.init(); put(s, 'gMode', 1); assert.deepEqual([s[0x33d], s[0x77], s[0x79], s[0x1ed], s[0x1f1]], [0x80, 0x18, 0x1c, 0x23, 0x46]); put(s, 'elTone', 5); assert.deepEqual([s[0x33d], s[0x77], s[0x7a]], [0x85, 0x30, 0x31]); put(s, 'gMode', 0); assert.equal(view('gMute', s).hidden, true);
  put(d, 'hu3', 5); assert.deepEqual([d[0x31e] >> 4, d[0x31e] & 15, P('hu3').control], [5, o.init()[0x31e] & 15, 'drawbar']);
  for (let v = -99; v <= 99; v++) { put(d, 'fine', v); assert.equal(get(d, 'fine'), v); } put(d, 'fine', -4); assert.deepEqual([d[0x1eb], d[0x1ec]], [0x3d, 0x35]); put(d, 'fine', 12); assert.deepEqual([d[0x1eb], d[0x1ec]], [0x47, 0x61]);
});

test('its file: byte for byte, with the name of the file as the name of the program', async () => {
  const d = mixed(5), f = D.writeFile(d); assert.equal(f.length, 0x35e); assert.equal(String.fromCharCode(...f.slice(0, 8)), 'UPG70v10'); const [it] = def.readFile('C:\\x\\My Song 1.UPG', f); assert.equal(it.name, 'My Song 1'); assert.deepEqual(it.data.slice(0, D.RECORD), d.slice(0, D.RECORD)); assert.deepEqual(D.writeFile(it.data), f);
  assert.equal(def.readFile('a.upg', f.slice(1)), null); const bad = Uint8Array.from(f); bad[0] = 0; assert.equal(def.readFile('a.upg', bad), null); const n = o.nameField.set(d, 'Ä'.padEnd(60, 'b')); assert.equal(n.length, D.SIZE); assert.equal(D.nameOf(n).length, 36);
});

test('by MIDI only what the unit takes, on the channel of the part; the demo unit has it after', () => {
  const d = mixed(6), sim = simulate(), msgs = o.sendAll.build(d, {}); for (const m of msgs) { assert.ok([0xb0, 0xc0].includes(m[0] & 0xf0)); assert.ok(m.every((x, i) => !i || (x >= 0 && x < 128))); assert.ok(def.describe(m), m.join()); assert.equal(sim.handle(Uint8Array.from(m)), null); }
  for (const p of D.PARTS) { assert.deepEqual([sim.state.data[p.i], sim.state.data[0x11 + p.i], sim.state.data[0x1a + p.i], sim.state.data[0x23 + p.i]], [d[p.i], d[0x11 + p.i], d[0x1a + p.i], d[0x23 + p.i]], p.key); if (p.n < 6) assert.equal(sim.state.data[0xd6 + p.n], d[0xd6 + p.n]); }
  assert.deepEqual(P('u3vol').send(100, {}, d), [[0xbc, 7, 100]]); d[0xd6 + 3] = 70; assert.deepEqual(P('l1e32').send(6, {}, d), [[0xba, 0x63, 1, 0x62, 0x20, 6, 70]]); assert.deepEqual(P('tempo').send(100, {}, d), []); assert.equal(o.sendAll.memory, false);
});

test('translators: exact in the family; a sound goes to Upper 1, a split performance to upper and lower parts', () => {
  const d = mixed(7), c = o.toCommon(d); assert.deepEqual(o.fromCommon(c, o.init()).data, d); assert.equal(c.kind, 'performance'); assert.equal(c.parts.length, 6);
  const one = o.fromCommon({ kind: 'patch', name: 'Lead', osc: [{ wave: 'rom:Church Org.1' }], voice: { mode: 'mono' }, amp: { level: 0.5 } }, o.init()); assert.match(shown('u1tone', one.data), /^Church Org.1/); assert.deepEqual([get(one.data, 'u1mono'), one.data[0], get(one.data, 'u2on')], [1, 64, 0]);
  const two = o.fromCommon({ kind: 'performance', name: 'Split', splitPoint: 60, parts: [{ on: true, name: 'Stereo Piano', low: 60, high: 127 }, { on: true, name: 'Ac.Bass', low: 0, high: 59 }], tempo: 98 }, o.init()); assert.deepEqual([shown('u1tone', two.data), get(two.data, 'kbMode'), get(two.data, 'split'), get(two.data, 'l1on'), get(two.data, 'tempo')], ['Stereo Piano', 2, 36, 1, 98]); assert.equal(D.nameOf(two.data), 'Split');
});
