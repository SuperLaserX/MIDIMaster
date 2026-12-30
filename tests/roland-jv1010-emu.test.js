// The JV-1010 editor against the unit's own code (flash v1.02): its SysEx receiver, answers, address and bank decoders, called
// routine by routine (tools/roland/jv1010/unit.mjs). Skipped without the flash image.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def, { _test as T } from '../js/devices/defs/roland-jv1010.js';
import { JV1010_BLOCKS } from '../js/devices/defs/roland-jv1010-fw.js';
import { JV1080_EFX } from '../js/devices/defs/roland-jv1080-fw.js';
import { PRESET_PATCHES } from '../js/devices/defs/roland-jv2080-presets.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { dt1, parseDt1, addrToInt, rq1, intToAddr } from '../js/core/midi/roland.js';
import { step } from './helpers/random.js';

const tool = new URL('../tools/roland/jv1010/unit.mjs', import.meta.url);
const { Unit, haveRom, BASE } = existsSync(tool) ? await import(tool.href) : {};
const skip = haveRom?.() ? false : 'no JV-1010 flash image';
const ctx = { deviceId: 0x10, channel: 0, data: {}, loaded: new Set(), names: {}, settings: {} };
const obj = (k) => def.objects.find((o) => o.key === k);
const A = (s) => addrToInt(s.split(' ').map((x) => parseInt(x, 16)));
const OBJECTS = [['patch', T.patchBuilt, T.PATCH_BASE, A('11 00 00 00')], ['performance', T.perfBuilt, T.PERF_BASE, A('10 00 00 00')], ['rhythm', T.rhythmBuilt, A('02 09 00 00'), A('10 40 00 00')], ['system', T.sysBuilt, 0]];
let seed = 7;
const rnd = (n) => { seed = step(seed); return (seed >> 8) % n; };
function read(u, built, base) {
  const out = new Uint8Array(built.size);
  for (const part of built.parts) {
    const a = base + part.address - built.parts[0].address;
    const got = u.request(Array.from(rq1(T.MODEL, 0x10, intToAddr(a), part.size))).map((m) => parseDt1(Uint8Array.from(m), T.MODEL));
    assert.ok(got.length && got.every((p) => p?.ok), `no answer from ${intToAddr(a)}`);
    for (const p of got) out.set(p.data, part.offset + addrToInt(p.addr) - a);
  }
  return out;
}
const diffs = (built, a, b) => built.params.filter((p) => readParam(a, p) !== readParam(b, p)).map((p) => `${p.section} ${p.label} ${readParam(b, p)} -> ${readParam(a, p)}`);
function random(built, d) {
  for (const p of built.params) {
    const q = { ...p, ...(p.dynamic?.(d, ctx) || {}) };
    if (p.group === 'Name') { writeParam(d, p, 32 + rnd(94)); continue; }
    if (q.hidden) { writeParam(d, p, 0); continue; }
    // an old group number can stay behind a new group type; that group may have no list: any number then
    writeParam(d, p, q.options?.length ? q.options[rnd(q.options.length)][0] : q.min + rnd(q.max - q.min + 1));
  }
  return d;
}

test('the unit takes every value of whole objects from the editor and gives them back, in the live copies and in memory', { skip }, () => {
  const u = new Unit();
  for (const [key, built, base, memory] of OBJECTS) {
    const o = obj(key);
    for (let k = 0; k < 6; k++) {
      const d = random(built, o.init());
      for (const m of o.sendAll.build(d, ctx)) assert.deepEqual(u.rx(Array.from(m)), [], key);
      assert.deepEqual(diffs(built, read(u, built, base), d), [], key);
      if (o.slots) {
        for (const m of o.slots.store(0, 1, ctx, d)) assert.deepEqual(u.rx(Array.from(m)), [], key);
        assert.deepEqual(diffs(built, read(u, built, memory + A('00 01 00 00')), d), [], `${key} in memory`);
      }
    }
  }
});

test('single edits land on the byte the editor means; every address and block length is the unit\'s', { skip }, () => {
  const u = new Unit();
  for (const [key, built, base] of OBJECTS) {
    for (const part of built.parts) assert.equal(u.decode(base + part.address - built.parts[0].address)?.n, part.size, `${key} ${part.address.toString(16)}`);
    const d = obj(key).init();
    for (const m of obj(key).sendAll.build(d, ctx)) u.rx(Array.from(m));
    for (let k = 0; k < 40; k++) {
      const p = built.params[rnd(built.params.length)];
      const q = { ...p, ...(p.dynamic?.(d, ctx) || {}) };
      if (q.hidden || p.group === 'Name') continue;
      const v = q.options ? q.options[rnd(q.options.length)][0] : q.max;
      writeParam(d, p, v); p.after?.(d, v, ctx);
      assert.deepEqual(u.rx(Array.from(p.send(v, ctx, d))), []);
      assert.deepEqual(diffs(built, read(u, built, base), d), [], `${key} ${p.section} ${p.label}`);
    }
  }
  assert.ok(u.rx([...Array.from(rq1(T.MODEL, 0x10, [0x03, 0, 0, 12], 1)).slice(0, 5), 3, 0, 0, 12, 40, 73, 0xf7]).some((e) => /=40/.test(e)), 'a value out of range');
  assert.deepEqual(u.rx([0xf0, 0x41, 0x10, 0x6a, 0x12, 3, 0, 0, 12, 1, 0, 0xf7]), ['checksum']);
});

test('banks: the unit\'s decoder reads the editor\'s bank numbers as the groups the editor means', { skip }, () => {
  const u = new Unit(), { c } = u;
  const group = (msb, lsb, pc) => { c.w8(0x01020100, msb); c.w8(0x01020101, lsb); c.w8(0x01020102, pc); c.call(0xdbb474, [0x01020200, 0x01020100]); return [c.r8(0x01020200), c.r8(0x01020201)]; };
  for (const b of T.PATCH_BANKS) assert.deepEqual(group(b.msb, b.lsb, 5), [b.user ? 0 : b.preset ? 2 + b.lsb : 7 + b.slot, 5 + (b.slot !== undefined && b.lsb & 1 ? 128 : 0)], b.label);
  for (const b of T.PERF_BANKS) assert.equal(group(b.msb, b.lsb, 5)[0], b.user ? 0 : 2 + b.lsb, b.label);
});

test('EFX parameters: the flash holds the ranges and first values the editor uses, for all 40 types', { skip }, async () => {
  const { efxParams } = await import(new URL('./efx.mjs', tool).href);
  let n = 0;
  efxParams().forEach((list, type) => {
    const mine = JV1080_EFX[type][2];
    for (const x of list.filter((y) => y.max)) { assert.deepEqual([mine[x.slot - 1][0], mine[x.slot - 1][1], mine[x.slot - 1][2]], [0, x.max, x.def], `${type} ${x.slot}`); n++; }
    assert.equal(mine.filter(Boolean).length, list.filter((y) => y.max).length);
  });
  assert.ok(n > 300);
});

test('the presets in the flash read into the editor with their names and values it offers', { skip }, () => {
  const u = new Unit();
  const rom = u.rom, u32 = (a) => u.c.r32(a);
  const load = (at, base, built, size, i) => {
    // a preset record has the layout of the memory: put it in user slot 1 and read it by SysEx
    const w = u.decode(base), p = 0x01020300;
    c8(p, w.area); c8(p + 1, w.part ?? 0); u.c.w16(p + 2, w.id); u.c.w8(p + 4, w.part); u.c.w8(p + 5, w.tone);
    const to = u.c.call(0xdb834a, [p]);
    for (let k = 0; k < size; k++) u.c.w8(to + k, rom[u32(at + 4) - BASE + i * size + k]);
    return read(u, built, base);
  };
  const c8 = (a, v) => u.c.w8(a, v);
  const fits = (built, d, what) => {
    for (const p of built.params) {
      const q = { ...p, ...(p.dynamic?.(d, ctx) || {}) };
      const v = readParam(d, p);
      if (!q.hidden) assert.ok(v >= q.min && v <= q.max && (!q.options || q.options.some(([x]) => x === v)), `${what}: ${p.section} ${q.label} = ${v} (group type ${/Wave/.test(p.label) ? readParam(d, built.params.find((x) => x.section === p.section && x.label === 'Wave group type')) : ''})`);
    }
  };
  for (const [bank, at] of [['PR-A', 0xd45050], ['PR-B', 0xd45058], ['PR-C', 0xd45060], ['PR-D', 0xd45068], ['PR-E', 0xd51678], [null, 0xd45070]]) {
    for (let i = 0; i < 128; i++) {
      const d = load(at, A('11 00 00 00'), T.patchBuilt, 396, i);
      if (bank) assert.equal(obj('patch').name(d).trim(), PRESET_PATCHES[bank][i].trim());
      fits(T.patchBuilt, d, `${bank ?? 'factory user'} ${i + 1}`);
    }
  }
  for (const [bank, at] of [[1, 0xd57e00], [2, 0xd57e08], [null, 0xd57e10]]) {
    for (let i = 0; i < 32; i++) {
      const d = load(at, A('10 00 00 00'), T.perfBuilt, 276, i);
      if (bank) assert.equal(obj('performance').name(d).trim(), obj('performance').slots.names(bank)[i]);
      fits(T.perfBuilt, d, `performance ${bank} ${i + 1}`);
    }
  }
  for (const [bank, at] of [[1, 0xd60300], [2, 0xd60308], [3, 0xd60310], [4, 0xd60318], [5, 0xd61840]]) {
    for (let i = 0; i < 2; i++) {
      const d = load(at, A('10 40 00 00'), T.rhythmBuilt, 2699, i);
      assert.equal(obj('rhythm').name(d).trim(), obj('rhythm').slots.names(bank, ctx)[i]);
      fits(T.rhythmBuilt, d, `rhythm ${bank} ${i + 1}`);
    }
  }
  assert.equal(JV1010_BLOCKS.system.size, 102);
});

test('the tone delay mode has eight values', { skip }, () => {
  const u = new Unit(), p = T.patchBuilt.params.find((x) => x.section === 't0' && x.label === 'Delay mode');
  assert.deepEqual(p.options.map(([v]) => v), [0, 1, 2, 3, 4, 5, 6, 7]);
  const set = (v) => u.rx(Array.from(dt1(T.MODEL, 0x10, intToAddr(p.address), [v])));
  for (const [v] of p.options) { assert.deepEqual(set(v), []); assert.equal(read(u, T.patchBuilt, T.PATCH_BASE)[p.offset], v); }
  assert.equal(set(8).length, 1);
});
