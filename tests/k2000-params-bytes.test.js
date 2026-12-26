// Every value of every parameter of the K2000 writes the bytes that its first editor wrote, and shows the same text:
// tests/k2000-params.vectors.json was made with that editor's code before it was replaced (own made-up objects).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HEAD, T, readObject, objectForm, copyLayer, deleteLayer, segmentAt } from '../js/devices/defs/kurzweil-k2000-model.js';
import { programParams, masterParams, keymapParams, smallParams, view, idText, fwId, shown } from '../js/devices/defs/kurzweil-k2000-params.js';
import { spec, extId } from '../js/devices/defs/kurzweil-k2500-model.js';
import { LISTS, paramValues, GROUPS, LOC, MASTER_DEFAULT_BYTES, algorithmSelectors } from '../js/devices/defs/kurzweil-k2000-fwmodel.js';

const V = JSON.parse(readFileSync(new URL('./k2000-params.vectors.json', import.meta.url), 'utf8'));
const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const bytes = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));
const fnv = () => { let h = 0x811c9dc5; return { add(s) { for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } }, get hex() { return h.toString(16).padStart(8, '0'); } }; };
const diff = (a, b) => { const o = []; if (a.length !== b.length) return `len${b.length}`; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) o.push(`${i}=${b[i]}`); return o.join(','); };
const some = (row) => { const s = spec(row, LISTS), v = s.values; if (v.length <= 1100) return v; const min = Math.min(...v), max = Math.max(...v), o = [min, -1, 0, 1, max]; for (let x = min; x < max; x += 37) o.push(x); return o; };
/** The text of a stored value. Programs, setups and keymaps by number: the first editor took their names from the unit. */
const text = (row, v) => { const s = spec(row, LISTS); return s.obj ? (s.obj >= 128 && v ? String(v) : idText(s.obj, extId(s.obj, v))) : String(s.text(v)).trim(); };
/** The value a control gives for a stored value: its place in the list where the unit's values have gaps. */
const given = (row, v) => { const s = spec(row, LISTS); return !s.obj && shown(row).indexed ? s.values.indexOf(v) : v; };

/** What every value of p writes into type's object with the bytes `base`, as vectors.mjs noted it. */
function every(type, base, p, row, values = some(row)) {
  const d0 = readObject(type, base), b = fnv(), t = fnv();
  let last = '';
  for (const v of values) {
    const d = Uint8Array.from(d0);
    p.set(d, given(row, v));
    last = `${v}>${diff(base, objectForm(type, d))}`;
    b.add(`${last};`); t.add(`${v}>${text(row, v)};`);
    assert.equal(p.get(d), given(row, v), `${p.key} reads back ${v}`);
  }
  return [values.length, b.hex, t.hex, last];
}
const same = (got, want, what) => { assert.equal(got[0], want[0], `${what}: number of values`); assert.equal(got[3], want[3], `${what}: bytes of the last value`); assert.equal(got[1], want[1], `${what}: bytes`); assert.equal(got[2], want[2], `${what}: texts`); };

test('program settings: every value of every setting, in a complete and a sparse program', () => {
  const by = new Map(programParams().filter((p) => p.row).map((p) => [p.fw, p]));
  let n = 0;
  for (const name of ['full', 'sparse']) {
    const base = bytes(V.objects[name]);
    for (const [k, want] of Object.entries(V.program[name])) {
      const [L, id] = k.split('|'), p = by.get(id);
      assert.ok(p, `${name} ${k} ${want?.[1]}: no such parameter`);
      view.layer = L === 'p' ? 0 : Number(L);
      const d = readObject(T.PROGRAM, base);
      if (want === null) { assert.equal(p.dynamic?.(d, {})?.hidden, true, `${k} is hidden without its segment`); const was = Uint8Array.from(d); p.set(d, 1); assert.deepEqual(d, was); continue; }
      assert.equal(spec(p.row, LISTS).get(d, segmentAt(d, p.layered ? Number(L) : -1, LOC[p.row[0]].tag) + p.row[1]), want[2], `${k} reads ${want[1]}`);
      same(every(T.PROGRAM, base, p, p.row), want.slice(3), `${name} ${k} ${want[1]}`);
      n++;
    }
  }
  assert.ok(n > 400, `${n} settings`);
});

test('the algorithms: each change, and each function of each block with its page', () => {
  const ps = new Map(programParams().map((p) => [p.key, p])), full = bytes(V.objects.full), alg = ps.get('algorithm');
  view.layer = 1;
  for (const [a, [first, digest]] of Object.entries(V.algorithm)) {
    const d = readObject(T.PROGRAM, full);
    alg.set(d, Number(a));
    assert.equal(diff(full, objectForm(T.PROGRAM, d)), first, `algorithm ${a}`);
    const base = objectForm(T.PROGRAM, d), g = fnv();
    for (let b = 1; b <= 31; b++) { const x = Uint8Array.from(d); alg.set(x, b); g.add(`${b}>${diff(base, objectForm(T.PROGRAM, x))};`); }
    assert.equal(g.hex, digest, `every other algorithm from ${a}`);
  }
  let n = 0;
  for (const [k, pages] of Object.entries(V.dsp)) {
    const [a, block, code] = k.split('/').map(Number), base = Uint8Array.from(full), at = (tag) => segmentAt(readObject(T.PROGRAM, base), 1, tag) - HEAD;
    base[at(0x40) + 30] = a;
    for (const s of algorithmSelectors(a)) if (s.block < block) base[at(0x4f + s.block) + 1] = paramValues(s.p)[0];
    base[at(0x4f + block) + 1] = code;
    const d = readObject(T.PROGRAM, base), f = ps.get(`f${block}`);
    assert.ok(f.dynamic(d, {}).options.some(([v]) => v === code), `${k}: the list has the function`);
    const next = new Map();
    for (const [b, label, name, id, value, ...want] of pages) {
      const i = next.get(b) ?? 0; next.set(b, i + 1);
      const p = ps.get(`f${b}.${i}`), x = p.entry(d), dyn = p.dynamic(d, {});
      assert.equal(fwId(x.e.p), id, `${k}: F${b} place ${i} is ${name}`);
      assert.ok(!dyn.hidden && dyn.label.startsWith(label.replace(/\s+/g, ' ')), `${k}: ${dyn.label}`);
      assert.equal(p.get(d), given(x.row, value) < 0 ? p.get(d) : given(x.row, value));
      same(every(T.PROGRAM, base, p, x.row), want, `${k} ${label} ${name}`);
      n++;
    }
    for (const [b, i] of next) if (i < 21) assert.equal(ps.get(`f${b}.${i}`).dynamic(d, {}).hidden, true, `${k}: no more than ${i} settings`);
  }
  assert.ok(n > 300, `${n} settings of blocks`);
});

test('the Master table and its 16 channels', () => {
  const base = Uint8Array.from(MASTER_DEFAULT_BYTES), by = new Map(masterParams().map((p) => [p.fw, p]));
  base[1] |= 3;
  const find = (k) => { const [loc, off, sh, w] = k.split('|')[0].split(':'); return Object.values(GROUPS).flat().find((p) => String(p.loc) === loc && String(p.off) === off && (p.t & 8 ? `${p.sh}:${p.w}` === `${sh}:${w}` : sh === '')); };
  const left = [];
  for (const [k, [name, at, value, ...want]] of Object.entries(V.master)) {
    const p = by.get(k);
    if (!p) { left.push(`${k} ${name}`); continue; }
    assert.ok(find(k), k);
    const row = p.row, d = readObject(T.TABLE, base);
    assert.equal(spec(row, LISTS).get(d, HEAD + at), value, `${k} ${name}`);
    same(every(T.TABLE, base, p, row), want, `${k} ${name}`);
  }
  assert.deepEqual(left, []);
});

test('velocity maps, pressure maps, intonation tables and Quick Access banks', () => {
  const start = { 103: 'Equal', 104: 'Linear', 105: 'Linear' };
  for (const type of [103, 104, 105]) {
    const base = type === 103 ? new Uint8Array(24) : bytes('0f1f2f3f4f5f6f7f'), ps = smallParams[type]();
    assert.equal(ps.length, V.small[type].length, start[type]);
    ps.forEach((p, i) => same(every(type, base, p, p.row), V.small[type][i].slice(1), `${type} ${p.label}`));
    assert.deepEqual(ps.map((p) => p.label), V.small[type].map((x) => x[0]));
  }
  const base = bytes(V.qa[0]), g = fnv(), ps = new Map(smallParams[T.QABANK]().map((p) => [p.key, p]));
  for (let i = 0; i < 10; i++) for (const t of [T.PROGRAM, T.SETUP]) for (let x = 0; x < 1000; x += 7) { const d = readObject(T.QABANK, base); ps.get(`e${i}t`).set(d, t); ps.get(`e${i}`).set(d, x); g.add(`${i}/${t}/${x}>${diff(base, objectForm(T.QABANK, d))};`); }
  assert.equal(g.hex, V.qa[1]);
});

test('keymaps: each zone of each level, for five ways a keymap is laid out', () => {
  const ps = new Map(keymapParams().map((p) => [p.key, p]));
  for (const [name, { data, levels }] of Object.entries(V.keymap)) levels.forEach((zones, level) => {
    const base = bytes(data);
    view.level = level; view.range = 0;
    assert.equal(ps.get('zone').dynamic(readObject(T.KEYMAP, base)).options.length, zones.length);
    zones.forEach(([, , sample, sub, tuning, volume, a, b, c], z) => {
      view.range = z;
      const d0 = readObject(T.KEYMAP, base), run = (key, vs) => { const g = fnv(); for (const v of vs) { view.range = z; const d = Uint8Array.from(d0); ps.get(key).set(d, v); g.add(`${v}>${diff(base, objectForm(T.KEYMAP, d))};`); } view.range = z; return g.hex; };
      assert.deepEqual([ps.get('sample').get(d0), ps.get('sub').get(d0), ps.get('tuning').get(d0), ps.get('volume').get(d0)], [sample, sub ?? 0, tuning ?? 0, volume ?? 0]);
      assert.equal(run('sample', [0, 1, 150, 201, 999]), a, `${name} sample`); assert.equal(run('volume', [-128, -1, 0, 7, 127]), b, `${name} volume`);
      assert.equal(run('tuning', base[3] & 16 ? [-32768, -100, 0, 55, 32767] : [-100, 0, 55]), c, `${name} tuning`);
    });
  });
  view.level = 4; view.range = 0;
});

test('layers: a copy behind its layer, a layer taken out', () => {
  for (const [k, [length, digest]] of Object.entries(V.layers)) {
    const [name, what, L] = k.split('/'), d = (what === 'copy' ? copyLayer : deleteLayer)(readObject(T.PROGRAM, bytes(V.objects[name])), Number(L)), f = objectForm(T.PROGRAM, d), g = fnv();
    g.add(hex(f));
    assert.equal(f.length, length, k); assert.equal(g.hex, digest, k);
  }
});
