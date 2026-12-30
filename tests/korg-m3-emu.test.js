// The M3 editor against the unit's own program in an emulator (tests/helpers/korg-m50-emu.js, tools/korg/m3). Needs re/korg/m3; skipped without it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import def, { _test } from '../js/devices/defs/korg-m3.js';
import { banksOf } from '../js/devices/defs/korg-m50-layout.js';
import * as P from '../js/devices/defs/korg-m50-params.js';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';
import { GE_SIZE, TEMPLATE_SIZE, GE_NAME, GE_DATA, sealed, readKge, writeKge } from '../js/devices/defs/korg-m3-kge.js';
import { emulatorTests, at, SEED } from './helpers/korg-m50-emu.js';
import { step } from './helpers/random.js';

const FILE = { program: (b) => `PROGI${b}.BIN`, combi: (b) => `COMBI${b}.BIN` };
/** Its memory: INT-A to F, three GM banks, USER-A to G. */
const slot = (kind, id) => (kind === 'program' && id >= 17 ? id - 8 : banksOf(_test.T, kind).findIndex((b) => b.id === id));
const { skip, real, obj, same, factory } = emulatorTests(def, _test, { program: at('re/korg/m3/img/m3app.elf'), tools: '../m3/', slot, badBank: 6, facFile: (kind, bank) => (FILE[kind] ? { path: at(`re/korg/m3/pkg_m3_200/M3XPSYS/${FILE[kind](bank)}`), skip: 64 } : null) });

const { M, T, init, unit } = _test, noise = (n, seed) => Uint8Array.from({ length: n }, () => ((seed = step(seed)) >> 16) & 255);
const aGe = (seed, name) => { const d = noise(GE_SIZE, seed); P.putText(d, 0, name, 32); d[GE_NAME] = d[GE_NAME + 1] = 0; return sealed(d); };
const codeOf = (r) => M.parse(r.replies.at(-1)).code;

test('RADIAS programs: the unit has what the page shows', { skip, timeout: 3000000 }, async (t) => {
  const u = await real(), o = obj('program');
  try {
    await u.os.put('edit:program', 0, factory('program', 'F', 3)); const d = await o.fetch(u.api); u.ctx.data.program = d;
    let n = 0; const bad = [], now = async () => u.os.get('edit:program', 0);
    for (const [i, p] of o.params.entries()) {
      if (i % (Number(process.env.CHANGES_EVERY) || 3) || p.g === undefined || p.readOnly || p.whole) continue;
      const v = { ...p, ...p.dynamic?.(d, u.ctx) }; if (v.hidden || v.readOnly || v.whole) continue;
      const { min, max } = paramRange(v), was = readParam(d, p), x = v.options ? v.options[(i * 7 + SEED) % v.options.length][0] : min + ((i * 13 + 29 * SEED) % (max - min + 1));
      if (x === was || !writeShown(d, p, x, u.ctx)) continue;
      await u.send(o.sendParam(p, x, d, u.ctx)); n++; const has = await now(), i2 = has.findIndex((b, k) => b !== d[k]); if (i2 >= 0) { bad.push(`${p.group} ${p.label} = ${x}: ${i2.toString(16)}: ${has[i2]} not ${d[i2]}`); d.set(has); }
    }
    t.diagnostic(`${n} changes`); assert.deepEqual(bad, []); assert.ok(n > 60, String(n));
  } finally { u.os.end(); }
});

test('programs of both kinds: stored in the banks of their kind, refused in the others', { skip }, async () => {
  const u = await real(), o = obj('program');
  try {
    const radias = factory('program', 'F', 3), eds = factory('program', 'A', 3), put = async (bank, d) => { const r = []; for (const m of o.slots.store(bank, 9, u.ctx, d)) r.push(codeOf(await u.os.send(m))); return r; };
    assert.deepEqual(await put(5, radias), [0, 0]); assert.equal(await o.slots.stored(u.api, 5, 9, radias), true); assert.deepEqual(await put(1, eds), [0, 0]); assert.equal(await o.slots.stored(u.api, 1, 9, eds), true);
    for (const [bank, d] of [[1, radias], [5, eds]]) { const was = await u.os.get('program', slot('program', bank) * 128 + 9); assert.notEqual((await put(bank, d))[0], 0); same(await u.os.get('program', slot('program', bank) * 128 + 9), was); }
  } finally { u.os.end(); }
});

test('user GEs, templates and formant motions: stored, read back, kept', { skip, timeout: 120000 }, async () => {
  const u = await real();
  try {
    const motion = noise(T.size.formant, 5); P.putText(motion, 0, 'My motion'); motion.set([0, 0, 0x0c, 0x80], 24);
    for (const [kind, bank, i, d] of [['ge', 6, 77, aGe(4, 'My GE')], ['formant', 0, 11, motion]]) {
      for (const m of obj(kind).slots.store(bank, i, u.ctx, d)) assert.equal(codeOf(await u.os.send(m)), 0, kind);
      assert.equal(await obj(kind).slots.stored(u.api, bank, i, d), true, kind);
    }
    const t = sealed(noise(TEMPLATE_SIZE, 8)); assert.equal(codeOf(await u.os.send(M.data(u.ctx, 'geTemplate', 2, 0, t))), 0); same(await _test.talk.readItem(u.api, 'geTemplate', 2, 0), t);
    const broken = aGe(4, 'My GE'); broken[100] ^= 1; assert.notEqual(codeOf(await u.os.send([...M.data(u.ctx, 'ge', 6, 78, sealed(broken))].map((x, k, l) => (k === l.length - 2 ? x ^ 1 : x)))), 0);
  } finally { u.os.end(); }
});

test('.KGE files: byte for byte as the OS saves them, and its loader takes ours', { skip, timeout: 300000 }, async () => {
  const u = await real('files.py'), dir = mkdtempSync(at('re/korg/m3/t-')), both = async (n) => Buffer.concat([await u.os.get('gename', n), await u.os.get('ge', n)]);
  try {
    const ges = new Map(), templates = new Map(); for (let b = 0; b < 8; b++) ges.set(b, Array.from({ length: 128 }, (_, n) => (n % 9 ? sealed(new Uint8Array(GE_SIZE).fill(255, GE_NAME, GE_NAME + 2)) : aGe(b * 128 + n, `GE ${b} ${n}`)))); for (let b = 0; b < 4; b++) templates.set(b, sealed(noise(TEMPLATE_SIZE, b + 1)));
    const put = async (f) => { for (const [b, l] of ges) for (const [n, d] of l.entries()) { await u.os.put('gename', b * 128 + n, f(d.slice(0, GE_NAME))); await u.os.put('ge', b * 128 + n, f(d.slice(GE_NAME, GE_NAME + GE_DATA))); } for (const [b, d] of templates) await u.os.put('template', b, f(d.slice(0, -4))); };
    await put((d) => d); assert.ok((await u.os.ask({ more: 'saveKge', path: `${dir}/a.kge` })).ok); const mine = Buffer.from(writeKge({ ges, templates })); assert.ok(mine.equals(readFileSync(`${dir}/a.kge`)));
    assert.equal(readKge(new Uint8Array(mine)).ges.size, 8); await put((d) => new Uint8Array(d.length)); writeFileSync(`${dir}/b.kge`, mine); assert.deepEqual(await u.os.ask({ more: 'loadKge', path: `${dir}/b.kge` }), { ok: 1, code: 1000 });
    for (const [b, l] of ges) for (const n of [0, 1, 9, 127]) assert.ok((await both(b * 128 + n)).equals(Buffer.from(l[n].slice(0, -4))), `GE ${b} ${n}`); for (const [b, d] of templates) assert.ok(Buffer.from(await u.os.get('template', b)).equals(Buffer.from(d.slice(0, -4))));
  } finally { u.os.end(); rmSync(dir, { recursive: true }); }
});

test('Bank Select: each bank of the pages is the one that the unit takes', { skip }, async () => {
  const u = await real('files.py');
  try { for (const kind of ['program', 'combi']) for (const b of banksOf(T, kind)) { const [[, , msb], [, , lsb]] = M.select(u.ctx, b.id, 0, false, kind); assert.deepEqual(await u.os.ask({ more: 'bank', kind, value: msb * 256 + lsb }), { taken: 1, bank: b.id }, `${kind} ${b.label}`); } } finally { u.os.end(); }
});
