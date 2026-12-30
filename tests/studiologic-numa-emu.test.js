// The Numa Compact editors against the units' own programs (tools/studiologic/numa_emu.mjs): the controllers, the key ranges, the stored
// programs and the File Dump both ways. Skipped where the update files are not on this computer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import * as M from '../js/devices/defs/studiologic-numa-format.js';
import { SOUNDS } from '../js/devices/defs/studiologic-numa-data.js';

const TOOL = new URL('../tools/studiologic/numa_emu.mjs', import.meta.url);
const tool = existsSync(TOOL) ? await import(TOOL) : null;
const DEF = { '2x': 'studiologic-numa-compact-2x', 2: 'studiologic-numa-compact-2', se: 'studiologic-numa-compact-se' };
const K = {
  '2x': { event: 0xc98f, near: [0x1968, 0x4bdb], def: 0x734c, load: 0x7412, table: 0x34a9, map: 0x11841, mapPage: 0x41, list: 0x40, part: 0x3dfb, common: 0x3ca4, setCommon: 0x7560, setPart: 0x77f3, setZone: 0x839f, global: 0x6c3a, bulk: 0x24, buf: 0x4aa0, send: 0x5ebc, obj: 0x1841, init: [0x10c0b, 0x10c57], files: 0x17f7, rx: 0x10ee5 },
  2: { event: 0x1faf, near: [0xcf8, 0x39b9], def: 0x6d05, load: 0x6dc7, table: 0x3901, map: 0x819f, mapPage: 0x25, list: 0x24, part: 0x405e, common: 0x3f07, setCommon: 0x6f11, setPart: 0x7145, setZone: 0x7638, global: 0x6715, bulk: 0x21, buf: 0x3942, send: 0x5bab, obj: 0xbf9, init: [0x20e3, 0x212f], files: 0xbaf, rx: 0x23c9 },
  se: { event: 0xcf9f, near: [0x191a, 0x4c7d], def: 0x7885, load: 0x7948, table: null, map: 0x11851, mapPage: 0x41, list: 0x40, part: 0x44d6, common: 0x3fa5, setCommon: 0x7a92, setPart: 0x7d25, setZone: 0x89b4, global: 0x7146, bulk: 0x24, buf: 0x4b8c, send: 0x6475, obj: 0x17dc, init: [0x10cc3, 0x10d0f], files: 0x17b6, rx: 0x10f9d },
};
/** A sound list for the SE, whose own comes with its sound memory: a sound of each kind, names and values ours. */
const LIST = [['Test Piano', 1, 0, 0, 0], ['Test Organ', 5, 0, 17, 1], ['Test Synth', 6, 3, 89, 2]];

class Unit {
  constructor(model) {
    this.k = K[model]; this.L = M.MODELS[model]; const k = this.k, n = this.numa = new tool.Numa(model), c = this.c = n.cpu;
    this.regs = [...c.r];
    c.hooks.set(k.event, (m) => { m.r[0] = 0; m.how = 'C'; m.retC(6); });
    this.sent = []; c.hooks.set(k.send, (m) => { const s = m.r[14], a = m.near[s + 2], l = m.near[s + 3]; this.sent.push([...m.near.slice(a, a + l)]); m.r[0] = 0; m.how = 'C'; m.retC(2); });
    c.near[k.near[0]] = k.near[1];
    const table = c.page(k.list);
    if (k.table) { c.near[0xd010] = 0; c.call(k.table, [0xd010]); } else {
      LIST.forEach(([name, family, bank, pc, engine], i) => { const o = 0x8000 + i * 0x2f; [...name].forEach((x, j) => { table[o + j] = x.charCodeAt(0); }); table.set([family, 0, family, 0, 0, i, 0, bank, pc, 0, 0, engine], o + 0x10); for (let j = 0; j < 9; j++) table[o + 0x1f + j] = engine === 1 ? 8 - j % 9 : 10 * j; });
      table[0xde00] = 3;
    }
    if (k.table) c.page(k.mapPage).fill(0xffff);
    c.call(k.map); c.call(k.def); c.call(k.load, [0]);
    c.call(k.init[0], [k.obj]); c.call(k.init[1], [k.obj, k.files]);
  }
  go(at, ...args) { this.c.call(at, args); }
  receive(m) {
    const at = 0xd000, put = (...x) => { x.forEach((v, i) => { this.c.near[at + i] = v; }); return at; }, ch = m[0] & 15, common = ch === 15;
    if (m[0] === 0xf0) return this.sysex(m);
    if ((m[0] & 0xf0) === 0xc0) { if (common) this.go(this.k.load, m[1]); else this.go(this.k.part, put(4, ch, m[1], 0), 0xffff); return []; }
    if (common) this.go(this.k.common, put(3, 0x72, m[1], m[2]), 0xffff);
    else if (m[1] === 0) this.go(this.k.part, put(7, ch, 0, m[2]), 0xffff);
    else this.go(this.k.part, put(3, ch, m[1], m[2]), 0xffff);
    return [];
  }
  sysex(b) {
    const { c, k } = this, at = 0xc000; b.forEach((v, i) => { c.near[at + i] = v; });
    c.near[k.obj + 0x1b] = at; c.near[k.obj + 0x1c] = b.length; this.sent = [];
    this.error = c.call(k.rx, [k.obj]);
    return this.sent;
  }
  bulk(v) { this.go(this.k.global, this.k.bulk, v); }
  file() { return this.c.page(0x27).slice(0, M.fileSize(this.L)); }
  buffer() { return Uint8Array.from(this.c.near.slice(this.k.buf, this.k.buf + this.L.size)); }
  /** The flash writing after the last packet is not in the emulator: go on behind it. */
  finish(num) { try { this.sysex(M.hand('eof', num)); } catch { const c = this.c; this.regs.forEach((v, i) => { c.r[i] = v; }); c.pg = 0; c.w = c.views[0]; } }
}
const line = (u) => { const got = []; let want = null; return { send: (b) => { got.push(...u.receive(Array.from(b))); const i = want ? got.findIndex((m) => want.match(m)) : -1; if (i >= 0) { const [m] = got.splice(i, 1), w = want; want = null; w.done(m); } }, wait: async () => {}, waitFor: (match) => new Promise((done) => { want = { match, done: (m) => done(m) }; }) }; };

for (const model of ['2x', '2', 'se']) {
  const skip = !tool?.haveNuma(model) && 'the update file is not here';
  const load = async () => (await import(`../js/devices/defs/${DEF[model]}.js`)).default;
  const ctxFor = (def) => { const ctx = { loadedKeys: new Set() }; if (model === 'se') def._test.stateOf(ctx).sounds = LIST.map(([name, family, bank, program, engine], number) => ({ name, family, bank, program, engine, number })); return ctx; };

  test(`${model}: each setting that is heard at once arrives in its place, for every kind of sound`, { skip, timeout: 280000 }, async () => {
    const def = await load(), u = new Unit(model), obj = def.objects[0], ctx = ctxFor(def), { P, L, stateOf } = def._test;
    const sounds = stateOf(ctx).sounds ?? SOUNDS[model]; let checks = 0;
    const kinds = model === '2' ? [0] : [0, 1, 2];
    for (const engine of kinds) for (const i of [0, L.parts - 1]) {
      const s = sounds.find((x) => x.engine === engine);
      const d = u.buffer(), at = M.partAt(L, i); d[at + P.low] = s.number & 127; d[at + P.high] = s.number >> 7;
      if (P.slider) d.set(engine === 1 ? [8, 7, 6, 5, 4, 3, 2, 1, 0, 2, 1, 1] : [11, 22, 33, 44, 55, 66, 77, 88, 99, 0, 0, 1], at + P.slider);
      for (const m of def._test.partMsgs(d, i, ctx)) u.receive(m);
      const got = u.buffer(), here = obj.params.filter((p) => p.part === i && (p.live || p.sound || p.slider !== undefined || p.button !== undefined));
      for (const p of here) if (!(p.dynamic && p.dynamic(d, ctx).hidden) && !(p.key.endsWith('.glide'))) { const read = p.get ?? ((x) => x[p.offset]); assert.equal(read(got), read(d), `${p.key} of kind ${engine}`); checks++; }
      // each one alone, over its values
      for (const p of here) {
        if (p.sound || p.dynamic?.(d, ctx).hidden) continue;
        const values = p.options ? p.options.map(([v]) => v) : p.max === 8 ? [0, 3, 8] : [0, 1, 64, 127];
        for (const v of values) { const e = Uint8Array.from(got); e[p.offset] = v; const out = obj.sendParam(p, v, e, ctx); if (!out) continue; u.receive([0xb0 | i, 7, 100]); for (const m of out) u.receive(m); assert.equal(u.buffer()[p.offset], v, `${p.key} = ${v}`); checks++; }
      }
    }
    for (const [k, v] of [['volume', 33], ['reverb', 4], ['reverbLevel', 77]]) { const p = obj.params.find((x) => x.key === k), d = u.buffer(); d[p.offset] = v; for (const m of obj.sendParam(p, v, d, ctx)) u.receive(m); assert.equal(u.buffer()[p.offset], v, k); checks++; }
    assert.ok(checks > (model === '2' ? 50 : 200), String(checks));
  });

  test(`${model}: every sound of the list is the one the unit selects`, { skip: skip || (model === 'se' && 'its list is in its sound memory') }, () => {
    const u = new Unit(model), P = M.PART[model], at = M.partAt(M.MODELS[model], 0);
    for (const s of SOUNDS[model]) { u.receive([0xb0, 0, s.bank]); u.receive([0xc0, s.program]); const b = u.buffer(); assert.equal(b[at + P.low] | (b[at + P.high] << 7), s.number, s.name); }
  });

  test(`${model}: the key ranges follow the split settings as on the unit`, { skip }, async () => {
    const def = await load(), u = new Unit(model), { P, Z, L, ranges } = def._test;
    for (const point of [0x21, 0x3c, 0x47, 0x6c]) for (const split of [1, 0]) for (const assign of [0, 1, 2]) {
      u.go(u.k.setCommon, 1, split); u.go(u.k.setCommon, 2, point);
      for (let i = 0; i < L.parts; i++) u.go(u.k.setPart, i, P.assign, (assign + i) % 3);
      for (let i = 0; i < 2; i++) u.go(u.k.setZone, i, Z.assign, (assign + i) % 3);
      u.go(u.k.setCommon, 2, point); // (ranges follow the point too)
      const want = u.buffer(), d = Uint8Array.from(want);
      for (let i = 0; i < L.parts; i++) d.fill(1, M.partAt(L, i) + P.keyLow, M.partAt(L, i) + P.keyHigh + 1);
      for (let i = 0; i < 2; i++) d.fill(1, M.zoneAt(L, i) + Z.keyLow, M.zoneAt(L, i) + Z.keyHigh + 1);
      ranges(d); assert.deepEqual([...d], [...want], `split ${split} at ${point}, ${assign}`);
    }
  });

  test(`${model}: the programs are read, one is changed, and the unit takes the file back`, { skip, timeout: 280000 }, async () => {
    const def = await load(), u = new Unit(model), { L, P, readFile } = def._test, io = line(u);
    const file = await readFile(io, 'program'), again = await readFile(io, 'program');
    assert.deepEqual([...file], [...u.file()].map((x) => x & 127)); assert.deepEqual([...again], [...file], 'two reads in a row');
    const d = M.programOf(L, file, 7); M.setName(d, 'Changed'); d[M.partAt(L, 1) + P.on] = 0; d[M.COMMON + M.COM.point] = 0x40;
    const msgs = M.fileMessages(L, M.withProgram(L, file, 7, d));
    assert.deepEqual(u.receive(msgs[0]), [], 'after a read PROGRAMS BULK is on SEND: the header gets no answer');
    u.bulk(0);
    const ack = (m) => m?.length === 1 && M.parse(m[0])?.kind === 'ack';
    assert.ok(ack(u.receive(msgs[0])), 'RECEIVE: the header is taken');
    u.receive(M.hand('cancel', 0)); // the editor's question is over
    for (const m of msgs.slice(0, -1)) { const r = u.receive(m); assert.ok(ack(r), JSON.stringify(r)); }
    u.finish(msgs.length - 2);
    assert.deepEqual([...u.file()].map((x) => x & 127), [...M.withProgram(L, file, 7, d)]);
    u.receive([0xcf, 7]);
    const b = u.buffer(); assert.equal(M.nameOf(b), 'Changed'); assert.equal(b[M.partAt(L, 1) + P.on], 0); assert.equal(b[M.NUMBER], 7);
  });

  test(`${model}: the editor's own program file and a file of another model leave the unit as it is`, { skip }, async () => {
    const u = new Unit(model), L = M.MODELS[model], was = [...u.file()], other = M.MODELS[model === '2x' ? 2 : '2x']; u.bulk(0);
    for (const m of [M.programSyx(model, M.initProgram(model)), M.header(other), M.packet(0, new Uint8Array(64).fill(5)), M.packet(1, new Uint8Array(64).fill(5))]) assert.deepEqual(u.receive(m), []);
    assert.deepEqual([...u.file()], was); assert.equal(L.count, model === 'se' ? 120 : 99);
  });

  test(`${model}: the sound list is read as a file`, { skip }, async () => {
    const def = await load(), u = new Unit(model), list = await def._test.readFile(line(u), 'sounds');
    assert.equal(list.length, def._test.L.list.size);
    const got = M.parseSounds(def._test.L, list);
    if (model === 'se') assert.deepEqual(got.map((s) => [s.name, s.family, s.bank, s.program, s.engine]), LIST); else assert.equal(got.length, 0, 'no names in the table of this OS');
  });

  test(`${model}: a new program of the editor loads as it is`, { skip }, () => {
    const u = new Unit(model), L = M.MODELS[model], d = M.initProgram(model); d[M.NUMBER] = 3;
    u.c.page(0x27).set(d, L.head + 3 * L.size); u.receive([0xcf, 3]);
    assert.deepEqual([...u.buffer()], [...d]);
  });
}
