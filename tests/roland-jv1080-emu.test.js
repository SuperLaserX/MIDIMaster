// The JV-1080 editor against the unit's own code (program ROM v1.02): its SysEx receiver, its answers and its display routines,
// called routine by routine (tools/roland/jv1080/unit.mjs; the OS cannot boot without its on-chip ROM). Skipped without the ROM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import def, { _test as T } from '../js/devices/defs/roland-jv1080.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { dt1, parseDt1, addrToInt, rq1, intToAddr } from '../js/core/midi/roland.js';
import { step } from './helpers/random.js';

const tool = new URL('../tools/roland/jv1080/unit.mjs', import.meta.url);
const { Unit, haveRom, DIR, TABLE } = existsSync(tool) ? await import(tool.href) : {};
const skip = haveRom?.() ? false : 'no JV-1080 ROM';
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const obj = (k) => def.objects.find((o) => o.key === k);
const OBJECTS = [['patch', T.patchBuilt, T.PATCH_BASE], ['performance', T.perfBuilt, T.PERF_BASE], ['rhythm', T.rhythmBuilt, T.RHY_BASE], ['system', T.sysBuilt, 0]];
const shown = (p, d) => { const q = { ...p, ...(p.dynamic?.(d, ctx) || {}) }; const v = readParam(d, p); return { q, v, text: q.options ? q.options.find(([x]) => x === v)?.[1] : q.format ? q.format(v) : String(v) }; };
/** The unit in performance mode with boards 5 and 19 in EXP-A and B. */
const unit = () => { const u = new Unit(); u.boards([5, 19, 0xff, 0xff]); return u; };
let seed = 7;
const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
/** Read an object back through the unit's answers to the editor's own requests. */
function read(u, built, base) {
  const out = new Uint8Array(built.size);
  for (const part of built.parts) {
    const a = base + part.address - built.parts[0].address;
    const got = u.request(a, part.size).map((m) => parseDt1(Uint8Array.from(m), T.MODEL));
    assert.ok(got.every((p) => p.ok));
    for (const p of got) out.set(p.data, part.offset + addrToInt(p.addr) - a);
  }
  return out;
}
const diffs = (built, a, b) => built.params.filter((p) => readParam(a, p) !== readParam(b, p)).map((p) => `${p.section} ${p.label} ${readParam(b, p)} -> ${readParam(a, p)}`);
/** Every parameter at a value the editor offers. */
function random(built, init) {
  const d = init();
  for (const p of built.params) {
    if (p.group === 'Name') continue;
    if (/range lower$/.test(p.label)) { const hi = built.params.find((q) => q.offset === p.offset + 1); writeParam(d, hi, 64 + rnd(64)); writeParam(d, p, 1 + rnd(60)); continue; }
    if (/range upper$/.test(p.label) || p.label === 'Panel mode') continue;
    const q = { ...p, ...(p.dynamic?.(d, ctx) || {}) };
    if (q.hidden) { writeParam(d, p, 0); continue; }
    const list = q.options?.filter(([v]) => p.label !== 'Wave group ID' || v !== T.STORE_ONLY);
    writeParam(d, p, list ? list[rnd(list.length)][0] : q.min + rnd(q.max - q.min + 1));
    p.after?.(d, readParam(d, p), ctx);
  }
  return d;
}

test('the unit takes every value of whole objects from the editor and gives them back', { skip }, () => {
  const u = unit();
  for (const [key, built, base] of OBJECTS) {
    const o = obj(key);
    for (let k = 0; k < 6; k++) {
      const d = random(built, o.init);
      if (key === 'system') u.c.w8(0x090138e6, 1); // the current patch is taken in patch mode only
      for (const m of o.sendAll.build(d, ctx)) assert.equal(u.rx(m) & ~1, 0, `${key}: a value is refused (${m.slice(5, 9)})`);
      assert.deepEqual(diffs(built, read(u, built, base), d).filter((x) => !/Current performance/.test(x)), [], key);
      if (o.slots) {
        for (const m of o.slots.store(0, 1, ctx, d)) assert.equal(u.rx(m) & ~1, 0);
        const at = { patch: T.memPatch, performance: T.memPerf, rhythm: T.memRhythm }[key](0, 1);
        assert.deepEqual(diffs(built, read(u, built, at), d), [], `${key} in memory`);
      }
    }
  }
});

test('single edits: the EFX type brings the unit\'s own first values; limits between two values are the unit\'s', { skip }, () => {
  const u = unit();
  for (const [built, base, init] of [[T.patchBuilt, T.PATCH_BASE, T.initPatch], [T.perfBuilt, T.PERF_BASE, T.initPerformance]]) {
    const d = init();
    for (const m of T.R.writeParts(built, d, 0x10, base)) u.rx(m);
    const type = built.params.find((p) => p.label === 'EFX type');
    for (let t = 39; t >= 0; t--) {
      u.rx(T.R.writeParts(built, d, 0x10, base)[0]);
      const [head, , ...rest] = [type.send(t, ctx, d), 0];
      assert.equal(u.rx(head) & ~1, 0); assert.equal(rest.length, 0);
      writeParam(d, type, t); type.after(d, t, ctx);
      assert.deepEqual(Array.from(read(u, built, base)), Array.from(d), `EFX type ${t}`);
    }
  }
  const f = T.initPerformance();
  const res = (n) => T.perfBuilt.params.find((p) => p.label === `Voice reserve part ${n}`);
  for (let i = 1; i <= 16; i++) writeParam(f, res(i), 3);
  for (const m of T.R.writeParts(T.perfBuilt, f, 0x10)) u.rx(m);
  const max = res(2).dynamic(f).max;
  assert.equal(max, 19);
  const one = (v) => { const x = Uint8Array.from(f); writeParam(x, res(2), v); return u.rx(res(2).send(v, ctx, x)); };
  assert.equal(one(max) & 2, 0); assert.equal(one(max + 1) & 2, 2);
});

test('texts: every parameter and EFX parameter reads as the unit\'s display routines print it', { skip: skip || !existsSync(`${DIR}texts.json`) }, () => {
  const u = unit();
  const list = JSON.parse(readFileSync(`${DIR}texts.json`));
  const efx = JSON.parse(readFileSync(`${DIR}efx.json`));
  const plain = (s) => s.trim().replace(/^([A-G]#?)<4>$/, '$1-1').replace(/<\d+>/g, '').trim();
  // shown otherwise on purpose: EFX types without their number, structures as text, Hz on the master tune, names of groups
  const own = /^(EFX type|Structure type|Master tune|Wave|Patch (group|number)|Current)/;
  let n = 0;
  const FIRST = { patchCommon: 0xbf, tone: 0x10a, perfCommon: 0x69, part: 0xab, note: 0x199, system: 0 };
  for (const [, built] of OBJECTS) {
    for (const [k, b] of built.blocks.entries()) {
      if (FIRST[b.block] === undefined || !['common', 't0', 'p0', 'k35'].includes(b.section)) continue;
      const d = built === T.patchBuilt ? T.initPatch() : built === T.perfBuilt ? new Uint8Array(built.size) : T.R.defaults(built);
      for (const p of built.params.filter((x) => x.blockOffset === built.parts[k].offset)) {
        const id = FIRST[b.block] + p.blockAt;
        const t = list[id.toString(16)];
        if (!t || own.test(p.label) || p.section === 'scale') continue;
        const r = TABLE + id * 12;
        const bias = (u.rom[r + 4] << 24) >> 24;
        for (let v = p.min; v <= p.max; v++) {
          writeParam(d, p, v);
          assert.equal(shown(p, d).text, plain(u.show(t.disp, v + bias, t.arg)), `${p.offset} ${p.section} ${p.label} ${v}`);
          n++;
        }
      }
    }
  }
  assert.ok(n > 9000, `${n} texts`);
  const d = T.initPatch();
  const at = (l) => T.patchBuilt.params.find((p) => p.label === l);
  let m = 0;
  efx.forEach((e, type) => {
    writeParam(d, at('EFX type'), type);
    e.slots.forEach((s, i) => {
      const p = at(`EFX parameter ${i + 1}`);
      if (!s) { assert.ok(p.dynamic(d).hidden); return; }
      for (let v = s.lo; v <= s.hi; v++) {
        writeParam(d, p, v);
        const raw = u.show(s.disp, v, s.arg);
        const { q, text } = shown(p, d);
        assert.deepEqual([q.min, q.max], [s.lo, s.hi]);
        if (/<(12)>/.test(raw)) assert.match(text, /16th|8th|quarter|half/); else assert.equal(text, plain(raw), `EFX ${type} ${q.label} ${v}`);
        m++;
      }
    });
  });
  assert.ok(m > 20000, `${m} EFX texts`);
});

test('the preset patches, performances and rhythm sets of the ROM read into the editor with values it offers', { skip }, () => {
  const u = unit();
  const load = (rom, ram, n) => { for (let i = 0; i < n; i++) u.c.w8(ram + i, u.rom[rom + i]); };
  const with0 = (built, d, what) => {
    for (const p of built.params) {
      const { q, v, text } = shown(p, d);
      if (q.hidden) continue;
      assert.ok(v >= q.min && v <= q.max && text !== undefined, `${what}: ${p.section} ${q.label} = ${v}`);
    }
  };
  for (const [bank, rom] of [[1, 0x85be0], [2, 0x92460], [3, 0x9ece0], [4, 0xab560]]) {
    load(rom, 0x2382000, 401 * 128);
    for (let i = 0; i < 128; i++) {
      const d = read(u, T.patchBuilt, T.memPatch(0, i));
      assert.equal(T.R.nameOf(d).trim(), obj('patch').slots.names(bank)[i].trim());
      with0(T.patchBuilt, d, `patch ${bank}/${i}`);
    }
  }
  for (const [bank, rom] of [[1, 0x80000], [2, 0x81ea0]]) {
    load(rom, 0x2380100, 245 * 32);
    for (let i = 0; i < 32; i++) {
      const d = read(u, T.perfBuilt, T.memPerf(0, i));
      assert.equal(T.R.nameOf(d).trim(), obj('performance').slots.names(bank)[i].trim());
      with0(T.perfBuilt, d, `performance ${bank}/${i}`);
    }
  }
  for (const [bank, rom] of [[1, 0xb7de0], [2, 0xb92f6], [3, 0xba80c], [4, 0xbbd22]]) {
    load(rom, 0x238e900, 2699 * 2);
    for (let i = 0; i < 2; i++) {
      const d = read(u, T.rhythmBuilt, T.memRhythm(0, i));
      assert.equal(T.R.nameOf(d).trim(), obj('rhythm').slots.names(bank)[i].trim());
      with0(T.rhythmBuilt, d, `rhythm set ${bank}/${i}`);
    }
  }
});

test('banks, protect, card and GM mode as the unit decides them', { skip }, () => {
  const u = unit();
  const { c } = u;
  // bank select decoder 14EF6 (channel, MSB, LSB; result written where the stack argument points) with the bank numbers of its tables
  const memory = (b) => (b.user ? 0 : b.card ? 1 : b.preset ? b.group - 1 : 8 + b.slot);
  for (const b of T.PATCH_BANKS) {
    c.call(0x0a014ef6, [5, b.msb, b.lsb, 0, 0x09050000], 1e4);
    assert.deepEqual([c.r32(0x09050000), c.r32(0x09050004)], [memory(b), 5 + (b.slot !== undefined && b.lsb & 1 ? 128 : 0)], b.label);
  }
  const d = T.initPatch();
  const store = (bank) => obj('patch').slots.store(bank, 0, ctx, d).map((m) => u.rx(m));
  assert.ok(store(0).every((f) => !(f & ~1)));
  c.w8(0x09013913, 1); // UTILITY, PROTECT, Exclusive
  assert.ok(store(0).every((f) => f === 4), 'refused with Protect on');
  assert.ok(T.R.writeParts(T.patchBuilt, d, 0x10, T.PATCH_BASE).every((m) => !(u.rx(m) & ~1)), 'the temporary patch is not protected');
  c.w8(0x09013913, 0);
  const card = T.PATCH_BANKS.findIndex((b) => b.card);
  assert.ok(store(card).every((f) => f === 8), 'no card');
  c.w8(0x09013816, 2);
  assert.ok(store(card).every((f) => !(f & ~1)), 'a formatted card');
  // (the card's memory chips are not emulated: what they hold is not read back)
  assert.equal(u.request(T.memPatch(0, 0), addrToInt(rq1(T.MODEL, 0x10, intToAddr(0), 0x7f1800 >> 0).slice(9, 13))).length > 5, true);
  // wave group ID 3 (SR-JV80-03): refused in the sound being played, taken by the memories
  const w = Uint8Array.from(d); const t0 = T.patchBuilt.parts[1].offset; w[t0 + 1] = 2; w[t0 + 2] = T.STORE_ONLY;
  assert.ok(T.R.writeParts(T.patchBuilt, w, 0x10, T.PATCH_BASE).some((m) => u.rx(m) & 2));
  assert.ok(T.R.writeParts(T.patchBuilt, w, 0x10, T.memPatch(0, 7)).every((m) => !(u.rx(m) & ~1)));
  for (const m of T.R.writeParts(T.patchBuilt, d, 0x10, T.PATCH_BASE)) u.rx(m);
  // the patches of parts are taken in performance mode only
  const f = T.initPerformance(); f[T.perfBuilt.parts[1].offset + 3] = 4;
  c.w8(0x090138e6, 1); for (const m of T.R.writeParts(T.perfBuilt, f, 0x10, T.PERF_BASE)) u.rx(m);
  assert.notEqual(read(u, T.perfBuilt, T.PERF_BASE)[T.perfBuilt.parts[1].offset + 3], 4);
  c.w8(0x090138e6, 0); for (const m of T.R.writeParts(T.perfBuilt, f, 0x10, T.PERF_BASE)) u.rx(m);
  assert.equal(read(u, T.perfBuilt, T.PERF_BASE)[T.perfBuilt.parts[1].offset + 3], 4);
  // GM mode: everything is ignored
  u.rx(def.templates[0].bytes(ctx));
  c.w8(0x090138e6, 2);
  const cut = T.patchBuilt.params.find((p) => p.section === 't0' && p.label === 'Cutoff frequency');
  const before = c.r8(0x090138e6);
  u.rx(cut.send(0, ctx, new Uint8Array(588)));
  assert.equal(c.r8(0x090138e6), before);
  c.w8(0x090138e6, 1);
  assert.equal(read(u, T.patchBuilt, T.PATCH_BASE)[cut.offset], d[cut.offset], 'the edit sent in GM mode was not taken');
});

test('the current performance is taken in performance mode, the current patch in patch mode', { skip }, () => {
  const u = unit();
  const select = 0x0a010ec0; // selects a performance: outside the SysEx module, so only its call is seen
  const head = (mode) => { u.c.w8(0x090138e6, mode); u.skipped.clear(); u.rx(dt1(T.MODEL, 0x10, [0, 0, 0, 1], [40, 0, 5, 1, 2])); return [u.skipped.has(select), ...read(u, T.sysBuilt, 0).slice(2, 6)]; };
  assert.deepEqual(head(0), [true, 0, 0, 0, 0]);
  assert.deepEqual(head(1), [false, 0, 5, 1, 2]);
});
