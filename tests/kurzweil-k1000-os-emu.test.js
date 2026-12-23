// The Kurzweil K1000 family's object model against the units' own editing routines: every parameter, compiled effect, layer and
// module change is made by the operating system (tools/k1000/os.mjs, not in the repository) and by the editor, and the objects
// must be the same byte for byte. Skipped where the images are not.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as M from '../js/devices/defs/kurzweil-k1000-model.js';
import { NAMES } from '../js/devices/defs/kurzweil-k1000-names.js';
import { TEXTS, PARAMS } from '../js/devices/defs/kurzweil-k1000-data.js';

const at = (f) => new URL(`../tools/k1000/${f}.mjs`, import.meta.url), here = fs.existsSync(at('os')) && (await import(at('board')).then((m) => m.IMAGES.every(m.present)));
const { Os, w, l } = here ? await import(at('os')) : {}, skip = here ? false : 'the operating systems\' images are not here';
const { T, MASTER_ID } = M, hex = (a) => Buffer.from(a).toString('hex'), ALL = Object.keys(PARAMS).map(Number);
const programsOf = (img, every) => Object.keys(NAMES[img][T.PROGRAM]).map(Number).filter((id, i) => id && i % every === 0);
/** A value of a parameter the unit's own page can reach, another for every n. */
function valueOf(p, n) { const row = PARAMS[p], r = row[5][n % row[5].length], v = r[0] + (n * 13 + p) % (r[1] + 1); return typeof row[4] === 'number' && row[4] < 65 && TEXTS[row[4]][v] === '' ? 0 : v; }

/** The OS with its memory as it was at the start, and one program at a time opened in its editor. */
function editor(img) {
  const o = new Os(img), ram = Uint8Array.from(o.b.ram), seen = {};
  return {
    o, seen, load: (id, layer = 1) => { o.b.ram.set(ram); assert.ok(o.open(T.PROGRAM, id, layer), `program ${id}`); return M.readObject(T.PROGRAM, o.edited()); }, fresh: () => o.b.ram.set(ram),
    same: (what, d) => { const a = hex(o.edited()), b = hex(M.objectBytes(d)); assert.ok(a === b || `${a}00` === b || a === `${b}00`, `${img} ${what}:\n the unit ${a}\n here     ${b}`); const k = what.split(' ')[0]; seen[k] = (seen[k] ?? 0) + 1; },
  };
}

for (const [img, every] of [['pro1_8', 12], ['pro2_8', 14], ['gx8', 9], ['pro76', 25]]) test(`every value of a program, read and set as the unit does (${img})`, { skip }, () => {
  const e = editor(img), list = ALL.filter((p) => ((p >> 8 >= 0x10 && p >> 8 < 0x60) || (p >> 8 === 1 && p !== 0x100)) && p !== 0x1008), met = new Set();
  // a modular layer with every module there is, which no factory program has: made here, put into the OS's editor
  const whole = (id, layer) => { const d = e.load(id, layer); if (M.layers(d)[0].fx) M.chooseEffect(d, layer, 0); for (const page of new Set(list.map((p) => p >> 8))) if (page > 0x10 && M.moduleAt(d, page, layer) < 0) M.addModule(d, page, layer); for (const page of [0x38, 0x39]) for (const rel of [0, 1]) while (M.addSegment(d, page, layer, rel, 0)); e.o.put(e.o.g32(0xb6c), M.objectBytes(d)); return M.readObject(T.PROGRAM, e.o.edited()); };
  const all = programsOf(img, every).flatMap((id) => M.layers(e.load(id)).map((x) => [id, x.id, e.load])), full = programsOf(img, 1).filter((id) => M.layers(e.load(id)).length === 1).slice(0, 3).map((id) => [id, M.layers(e.load(id))[0].id, whole]);
  assert.ok(full.length); for (const [id, layer, open] of [...all, ...full]) for (const p of list) {
    let d = open(id, layer); const now = M.get(d, p, layer); if (now === null) continue;
    assert.equal(e.o.access(p, { layer }).value, now, `${img} program ${id} layer ${layer} ${PARAMS[p][6]}`);
    const v = valueOf(p, id); e.o.access(p, { op: 1, arg: v, layer }); M.set(d, p, v, layer); e.same(`${p.toString(16)} ${PARAMS[p][6]} = ${v}, program ${id} layer ${layer}`, d); met.add(p);
  }
  assert.deepEqual(list.filter((p) => !met.has(p)).map((p) => `${p.toString(16)} ${PARAMS[p][6]}`), [], 'every parameter met');
});

for (const [img, every] of [['pro1_8', 16], ['pro2_8', 20], ['gx8', 14]]) test(`every compiled effect and its values, compiled as the unit does (${img})`, { skip }, () => {
  const e = editor(img), effects = new Set(), values = new Set();
  for (const id of programsOf(img, every)) for (const { id: layer, fx } of M.layers(e.load(id))) {
    if (!fx) continue; // the unit's own page offers effects to a layer that has none of its own parts
    for (const x of M.EFFECTS) {
      let d = e.load(id, layer); if (x === fx || !M.possibleEffects(d, layer).includes(x)) continue;
      e.o.access(0x1008, { op: 1, arg: x, layer }); M.chooseEffect(d, layer, x); e.same(`effect ${x}, program ${id} layer ${layer}`, d); effects.add(x);
      const page = M.effectPage(x); if (page <= 0x60) continue;
      for (const p of ALL.filter((q) => q >> 8 === page)) { const v = valueOf(p, id); e.o.access(p, { op: 1, arg: v, layer }); M.set(d, p, v, layer); e.same(`effect ${x} ${PARAMS[p][6]} = ${v}, program ${id} layer ${layer}`, d); values.add(p); }
    }
  }
  assert.ok(effects.size >= M.EFFECTS.length - 2, `${effects.size} of ${M.EFFECTS.length} effects`); assert.ok(values.size > 40, `${values.size} effect values`);
});

for (const [img, every] of [['pro1_8', 8], ['pro2_8', 9], ['gx8', 7]]) test(`layers, modules and envelope segments made and taken away as the unit does (${img})`, { skip }, () => {
  const e = editor(img), call = (...a) => () => e.o.call(...a);
  for (const id of programsOf(img, every)) { const d0 = e.load(id); for (const { id: layer } of M.layers(d0)) {
    const both = (what, os, js) => { const d = e.load(id, layer); js(d); os(); e.same(`${what}, program ${id} layer ${layer}`, d); };
    { const d = e.load(id, layer), t = d0[M.layerAt(d0, layer) + 12] ? 0 : 1; if (t === 0 || M.layers(d0).length === 1) { e.o.call(0x13a2c); M.chooseEffect(d, layer, t); e.same(`toggle, program ${id} layer ${layer}`, d); } }
    both('new', call(0x10642, w(0x18)), (d) => M.newLayer(d)); both('delete', call(0x106c0, w(0x18)), (d) => M.deleteLayer(d, layer)); both('copy', call(0x1078e, w(0x18)), (d) => M.copyLayer(d, layer)); both('clean', call(0x10d14, w(0x18)), (d) => M.cleanLayer(d, layer));
    for (const [page, a] of [[0x38, 0xfec6], [0x39, 0xff4c], [0x3d, 0x100fc]]) both(`add${page}`, call(a, w(1)), (d) => M.addModule(d, page, layer));
    for (const [page, a] of [[0x38, 0xffb4], [0x3d, 0x101a6]]) both(`drop${page}`, call(a, w(0x18)), (d) => M.dropModule(d, page, layer));
    for (const page of [0x38, 0x39]) { const s = M.segments(d0, page, layer); if (!s) continue; for (const rel of [0, 1]) { const n = rel ? s.release : s.attack; for (let i = 0; i <= n; i++) {
      if (n < 7) both('segment+', call(0xef04, w(layer), w(page - 0x37), w(rel), w(i)), (d) => M.addSegment(d, page, layer, rel, i));
      if (i < n && n > (rel ? 0 : 1)) both('segment-', () => { e.o.call(0xef7a, w(layer), w(page - 0x37), w(rel), w(i)); e.o.call(0xf698, w(layer), w(page - 0x37), w(rel)); }, (d) => M.deleteSegment(d, page, layer, rel, i));
    } } }
  } }
  assert.ok(Object.values(e.seen).every((n) => n > 5), JSON.stringify(e.seen));
});

for (const img of ['pro1_8', 'gx8', 'pro76']) test(`Master, its sixteen channels, setups, maps and tables: every value read and set as the unit does (${img})`, { skip }, () => {
  const e = editor(img), { o } = e, asked = new Set(); let n = 0;
  const one = (type, id, p, zone, place, v) => {
    e.fresh(); const bytes = type === T.MASTER ? () => { const a = o.find(type, id); return o.bytes(a, 192); } : () => o.edited(); if (type !== T.MASTER) assert.ok(o.open(type, id));
    place?.(); const d = M.readObject(type, bytes()), what = `${img} ${type}:${id} ${PARAMS[p][6]}, zone ${zone}`;
    if (!asked.has(what)) { asked.add(what); assert.equal(o.access(p).value, M.get(d, p, 1, zone), what); return one(type, id, p, zone, place, v); } // looking alone already gives a setup's wheel to one zone
    o.access(p, { op: 1, arg: v }); M.set(d, p, v, 1, zone); const b = M.objectBytes(d).subarray(0, M.lengthOf(d)); assert.equal(hex(bytes().subarray(0, b.length)), hex(b), `${what} = ${v}`); n++;
  };
  const objects = { 77: [1, 2, 3], 78: [1, 2, 3], 75: [1, 2, 3], 92: [0], 95: [1], 71: [0] }, vals = (p) => (typeof PARAMS[p][4] === 'number' && PARAMS[p][4] >= 65 ? objects[PARAMS[p][4]] ?? [1] : [0, 1, 2].map((k) => valueOf(p, k * 5 + 1)));
  for (const p of ALL.filter((q) => (q >> 8 === 0 && q !== 4 && q !== 0x19) || q >> 8 === 7)) for (const v of vals(p)) one(T.MASTER, MASTER_ID, p, 0, null, v);
  for (const p of ALL.filter((q) => q >> 8 === 5)) for (let c = 0; c < 16; c++) for (const v of vals(p)) one(T.MASTER, MASTER_ID, p, c, () => o.b.w8(o.g32(0xe06) + 12 * o.g16(0xe0c), 40 + c), v);
  for (const p of ALL.filter((q) => q >> 8 === 0x0a)) for (let z = 0; z < 3; z++) for (const v of vals(p)) one(T.SETUP, 0, p, z, () => o.s16(0xe32, z), v);
  for (const [type, page] of [[T.INTONATION, 2], [T.VELOCITY, 3], [T.PRESSURE, 6]]) for (const p of ALL.filter((q) => q >> 8 === page)) for (const v of vals(p)) one(type, 1, p, 0, null, v);
  assert.ok(n > 500, String(n));
});
