// The SP-808 and SP-808EX editors against the units' own operating systems, in an emulator (tools/roland/sp808/sp808.mjs):
// every shown value, the effect files read and written, the messages of the Control page. Skipped where the images are not there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { patchModel, layoutOf, _test, SYNC, setName } from '../js/devices/defs/roland-sp808-patch.js';
import { ALGORITHMS, PRESETS, PRESETS_B, FIXED } from '../js/devices/defs/roland-sp808-data.js';

const TOOL = new URL('../tools/roland/sp808/sp808.mjs', import.meta.url);
const tool = fs.existsSync(TOOL) ? await import(TOOL) : null, skip = !tool || Object.values(tool.IMAGES).some((f) => !fs.existsSync(f)) ? 'the operating systems are not here' : false;
const MODELS = ['sp-808', 'sp-808ex'], def = async (m) => (await import(`../js/devices/defs/roland-${m}.js`)).default;
/** The unit's text in our writing: spaces out, its note signs as names, its arrow as >. */
const GLYPH = { '\u00bb\u00bd': SYNC[1], '\u00bb\u00bc': SYNC[2], '\u00bb\u00c4': SYNC[3], '\u00b8\u00ba': SYNC[4], '\u00b8\u00b9': SYNC[5], '\u00b8\u00c3': SYNC[6], '\u00b6\u00b7': SYNC[7], '\u00b6': SYNC[8], '\u00b6\u00c2': SYNC[9], '\u00b5\u00b7': SYNC[10], '\u00b5': SYNC[11], '\u00b5\u00c2': SYNC[12], '\u00b4x1': SYNC[13], '\u00b4x2': SYNC[14], '\u00b4x3': SYNC[15], '\u00b4x4': SYNC[16] };
const plain = (t) => GLYPH[t.trim()] ?? t.replace(/ +/g, '');

for (const model of MODELS) {
  test(`${model}: the blocks, the ranges and every shown value`, { skip }, () => {
    const m = new tool.Machine(model), B = tool.blocks(m), A = tool.algorithms(m), L = layoutOf(model === 'sp-808ex'); let values = 0;
    assert.deepEqual(ALGORITHMS.slice(0, A.length).map(([, ...n]) => n), A); assert.equal(L.length, A.length);
    m.ram[0x421f10] = 0x82; m.ram[0x421d90] = 0x80; // Tempo Sync settled and a driver with Tone: no dashes
    B.forEach((b, i) => {
      const ours = _test.BLOCK[i]; assert.equal(b.params.length, i === 22 && model === 'sp-808' ? 5 : ours.params.length, `block ${i + 1}`);
      b.params.forEach((p, k) => {
        const q = ours.params[k]; assert.deepEqual([q.min, q.max], [p.min, p.max], `${b.name} ${p.name}`);
        if (/ Gain$/.test(q.label) && i === 42) m.ram[0x421f10] = 0x80;
        for (let v = p.min; v <= p.max; v++) { const shown = q.unit ? q.text(v).replace(new RegExp(` ${q.unit}$`), '') : q.text(v); assert.equal(plain(shown).replace(/ /g, ''), plain(m.show(p.routine, v, p.width)).replace(/ /g, ''), `${b.name} ${p.name} ${v}`); values++; }
        m.ram[0x421f10] = 0x82;
      });
    });
    assert.ok(values > 20000, String(values));
  });

  test(`${model}: its presets fit the layout, and it takes edited patches byte for byte`, { skip }, () => {
    const ex = model === 'sp-808ex', M = patchModel(model), m = new tool.Machine(model), table = ex ? 0x161ba4 : 0x1576bc, n = ex ? 150 : 100, words = ex ? 0x161ec4 : 0x15784c;
    M.layout.forEach((a, i) => assert.equal(a.words, m.ram[words + i], a.name));
    const names = [null, ...PRESETS, ...PRESETS_B], patches = [];
    for (let i = 0; i < n; i++) {
      const at = m.r32(table + 4 * i), d = new Uint8Array(256); d.set(m.ram.subarray(at, at + 2 * m.ram[words + m.ram[at + 1]])); patches.push(d); if (i) assert.equal(M.toCommon(d).name, names[i]);
      for (const p of M.params) { const v = { ...p, ...p.dynamic?.(d) }; if (v.hidden) continue; const now = readParam(d, p), lo = v.options ? Math.min(...v.options.map(([x]) => x)) : v.min, hi = v.options ? Math.max(...v.options.map(([x]) => x)) : v.max; assert.ok(now >= lo && now <= hi, `preset ${i} ${p.key} ${p.label} ${now}`); }
      M.of(d).blocks.forEach((b, j) => b.from || assert.equal(FIXED.has(b.block.n), d[87 + 2 * j] === 2 && b.block.n !== 1, `preset ${i} block ${j}`));
    }
    // a file of all presets, each with changes made as the page makes them; the unit loads, stores and saves the same bytes
    let k = 7; const rnd = (a, b) => { k = (k * 1103515245 + 12345) % 2147483648; return a + (k % (b - a + 1)); };
    for (const [i, d] of patches.entries()) {
      if (!i) continue; setName(d, `T${rnd(100, 999)}`); for (let c = 0; c < 6; c++) { const p = M.params[rnd(1, M.params.length - 1)], v = { ...p, ...p.dynamic?.(d) }; if (v.hidden) continue; const val = v.options ? v.options[rnd(0, v.options.length - 1)][0] : rnd(v.min, v.max); writeParam(d, v, val); p.after?.(d, val); }
      if (rnd(0, 3) === 0) M.setAlgorithm(d, rnd(0, M.layout.length - 1)); d.set(M.tidyPatch(d));
    }
    const files = ex ? [0, 100].map((a) => { const f = new Uint8Array(25600); patches.slice(a, a + 100).forEach((d, i) => f.set(d, 256 * i)); return f; }) : [new Uint8Array(patches.flatMap((d) => [...d]))];
    const out = tool.effectFiles(model, files); assert.equal(out.length, files.length); out.forEach((f, i) => { const at = f.findIndex((b, k) => b !== files[i][k]); assert.equal(at, -1, `file ${i}: patch ${at >> 8} byte ${at & 255}: ${f[at]}, not ${files[i][at]}; algorithm ${files[i][(at & ~255) + 1]}`); });
    // patch 0, the master effect, is the one the unit has now (here its first one), never that of the file
    const other = files.map((f) => Uint8Array.from(f)); other[0].fill(99, 14, 60); assert.equal(Buffer.compare(tool.effectFiles(model, other)[0], files[0]), 0);
  });

  test(`${model}: C1-C6 and the step modulator take every setting; the fields of a pad bank`, { skip }, async () => {
    const M = (await def(model))._test.M, mm = new tool.Machine(model), B = tool.blocks(mm); let n = 0;
    tool.algorithms(mm).forEach((list, i) => {
      const shown = list.flatMap((x) => B[x - 1].params), a = tool.assignments(model, i), ours = M.of(M.init(i, 'X')).params, seen = new Set(); assert.equal(a.last, shown.length - 1); assert.equal(ours.length, shown.length);
      shown.forEach((p, s) => { for (const slot of [0, 5, 7]) { const [k, lo, hi] = a.words(s, slot), q = ours[k]; assert.deepEqual([lo, hi], [q.min, q.max], `${i} ${p.name}`); assert.deepEqual([lo, hi], [p.min, p.max]); seen.add(k); n++; } });
      assert.equal(seen.size, shown.length); assert.deepEqual(a.words(-1), [-1, 0, 0]);
    });
    assert.ok(n > 900, String(n));
    assert.deepEqual(tool.bankFields(model), [{ label: 'FootSwAssign', byte: 12, min: 0, max: 15 }, { label: 'BeamAsgn Upper(L)', byte: 10, min: 0, max: 15 }, { label: 'Lower(R)', byte: 11, min: 0, max: 15 }]);
  });

  test(`${model}: the messages of the Control page do what the page says`, { skip }, async () => {
    const d = await def(model), { T, SETS, patchOptions, sendParam } = d._test, ex = model === 'sp-808ex', unit = tool.midiInput(model, { pads: 3, fx: 11 }), ctx = { channel: 2 }, page = T.init();
    const send = (key, v) => { const p = T.by.get(key); writeParam(page, p, v); const out = sendParam(p, v, page, ctx); let r = { events: [], strips: [] }; for (const x of Array.isArray(out[0]) ? out : [out]) { const s = unit.send(x); r.events.push(...s.events); r.strips.push(...s.strips); } return r; };
    const seen = new Set();
    for (const [v, name] of patchOptions) { const e = send('patch', v).events.filter(([w]) => w === 'patch'); assert.equal(e.length, 1, name); seen.add(e[0][1]); }
    assert.equal(seen.size, patchOptions.length, 'every choice is another patch'); assert.equal(SETS.length, ex ? 4 : 2);
    for (let v = 0; v < 64; v++) { const e = send('bank', v).events; assert.deepEqual(e.map(([w, a]) => [w, a]), [['bank', v]]); }
    const strips = new Set(); for (const p of T.params.filter((q) => q.cc !== undefined && q.ch !== 'fx')) { const r = send(p.key, 77); assert.equal(r.strips.length, 1, `${p.group} ${p.label}`); assert.equal(r.strips[0][2], 77); strips.add(r.strips[0].slice(0, 2).join()); }
    assert.equal(strips.size, 25);
    for (const p of T.params.filter((q) => q.ch === 'fx')) assert.ok(send(p.key, 33).events.length, p.label);
  });
}
