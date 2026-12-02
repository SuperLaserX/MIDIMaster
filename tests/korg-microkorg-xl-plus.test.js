// Korg microKORG XL+ (korg-microkorg-xl-plus.js over korg-microkorg-xl.js). No XL+ OS is published, so nothing runs
// the XL+ receiver: the editor sends the XL editor's messages under the XL+ model ID (checked here message for
// message), and those are the messages validated against the XL OS 1.04 in the emulator (korg-microkorg-xl.test.js).
// With Korg's XL+ Sound Editor and Owner's Manual present (re/, not in git) the PCM/DWGS names, genres, value lists,
// global records and factory programs are checked against them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';

import { readParam, writeParam } from '../js/core/model/memmap.js';
import def, * as XLP from '../js/devices/defs/korg-microkorg-xl-plus.js';
import xl, * as XL from '../js/devices/defs/korg-microkorg-xl.js';
import { FX_TYPES } from '../js/devices/defs/korg-microkorg-xl-os.js';
import m1 from '../js/devices/defs/korg-m1.js';
import mks from '../js/devices/defs/korg-microkorg-s.js';
import mk from '../js/devices/defs/korg-microkorg.js';
import { deviceFamily } from '../js/devices/families.js';
import { getDevice } from '../js/devices/registry.js';

const SE = 're/microkorg-xl/se-plus/cab/mkxl_plus_soundeditor.exe';
const SE_XL = 're/microkorg-xl/se/cab/mkxl_soundeditor.exe';
const PRESET = 're/microkorg-xl/se-plus/cab/_D629B963C50677AFF8F50C5A5C8AC3A7'; // microKORG_XL+_FactoryPreset.mkxlp_all
const OM = 're/microkorg-xl/dl/microKORG_XL_plus_OM_E1.txt';
const ctx = { deviceId: 0, channel: 0 };
const prog = def.objects.find((o) => o.key === 'program');
const glob = def.objects.find((o) => o.key === 'global');
const xlProg = xl.objects.find((o) => o.key === 'program');
const u8 = (m) => Uint8Array.from(m);
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d) } : p);
/** An XL+ message with the XL header (7E in place of 00 01 19). */
const asXl = (m) => [...m.slice(0, 3), 0x7e, ...m.slice(6)];

/** Korg Sound Editor value lists (*Name, one value per line) and parameter records (48 bytes: name, 1, byte, bit,
 *  mask, min, max, 0, 0, kind, -1, list name) of its static tables. */
function soundEditor(file) {
  const b = readFileSync(file);
  const lists = {};
  for (const m of b.toString('latin1').matchAll(/\r\n\*(\w+)\r\n((?:[^\r\n*;][^\r\n]*\r\n)+)/g)) lists[m[1]] ??= m[2].trim().split('\r\n');
  const pe = b.readUInt32LE(0x3c), n = b.readUInt16LE(pe + 6), opt = pe + 24, base = b.readUInt32LE(opt + 28), secs = [];
  for (let i = 0; i < n; i++) { const o = opt + b.readUInt16LE(pe + 20) + i * 40; secs.push([base + b.readUInt32LE(o + 12), Math.max(b.readUInt32LE(o + 8), b.readUInt32LE(o + 16)), b.readUInt32LE(o + 20)]); }
  const str = (va) => { const s = secs.find(([v, size]) => va >= v && va < v + size); if (!s) return null; const f = s[2] + va - s[0]; const e = b.indexOf(0, f); const t = b.toString('latin1', f, e); return e > f && /^[\x20-\x7e]+$/.test(t) ? t : null; };
  const records = {};
  for (let o = 0; o + 48 <= b.length; o += 4) {
    if (b.readInt32LE(o + 4) !== 1 || b.readInt32LE(o + 40) !== -1) continue;
    const name = str(b.readUInt32LE(o)), list = str(b.readUInt32LE(o + 44));
    if (!name || !list) continue;
    records[`${name}@${b.readInt32LE(o + 8)}`] = { name, byte: b.readInt32LE(o + 8), bit: b.readInt32LE(o + 12), mask: b.readInt32LE(o + 16), min: b.readInt32LE(o + 20), max: b.readInt32LE(o + 24), list };
    o += 44;
  }
  return { lists, records };
}
/** The programs and global of a Sound Editor library file (chunks "6141PrgD": 32-byte header, the 346-byte program). */
function library(file) {
  const b = readFileSync(file);
  const programs = [];
  let global = null;
  for (let o = 0; o + 32 <= b.length;) {
    const tag = b.toString('latin1', o + 4, o + 8), hsize = b.readUInt16LE(o + 8), size = b.readUInt16LE(o + 10);
    if (tag === 'PrgD') programs.push(Uint8Array.from(b.subarray(o + hsize, o + hsize + 346)));
    if (tag === 'GlbD') global = Uint8Array.from(b.subarray(o + hsize, o + hsize + 100));
    o += tag === 'AllD' || tag === 'PrgS' ? hsize : hsize + size;
  }
  return { tag: b.toString('latin1', 0, 4), programs, global };
}

test('microKORG XL+: model ID 00 01 19, identity family 19 01; the XL, M1, microKorg and microKORG S do not claim it', () => {
  const id = u8([0xf0, 0x7e, 0x00, 0x06, 0x02, 0x42, 0x19, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0xf7]);
  assert.ok(def.identity(id));
  assert.equal(def.describeIdentity(id), 'Korg microKORG XL+ (OS 1.01)');
  assert.ok(def.identity(u8([...id.slice(0, 8), 0x05, 0x00, ...id.slice(10)])), 'any member (Korg\'s XL+ Sound Editor checks the family only)');
  for (const other of [xl, mk, mks]) { assert.equal(other.identity(id), false); assert.equal(other.describeIdentity(id), null); }
  assert.equal(m1.describeIdentity?.(id) ?? null, null);
  const xlId = u8([0xf0, 0x7e, 0x00, 0x06, 0x02, 0x42, 0x7e, 0x00, 0x00, 0x00, 0x04, 0x01, 0x01, 0x00, 0xf7]);
  const m1Id = u8([0xf0, 0x7e, 0x00, 0x06, 0x02, 0x42, 0x19, 0x00, 0x01, 0x00, 0x0f, 0x00, 0x01, 0x00, 0xf7]);
  for (const r of [xlId, m1Id]) { assert.equal(def.identity(r), false); assert.equal(def.describeIdentity(r), null); }
  assert.deepEqual(def.sysex.model, [0x00, 0x01, 0x19]);
  assert.deepEqual(XLP.msg.programRequest(ctx), [0xf0, 0x42, 0x30, 0x00, 0x01, 0x19, 0x10, 0xf7]);
  assert.deepEqual(XLP.msg.oneProgramRequest({ deviceId: 3 }, 77), [0xf0, 0x42, 0x33, 0x00, 0x01, 0x19, 0x1c, 77, 0, 0xf7]);
  assert.deepEqual(XLP.msg.writeProgram(ctx, 127), [0xf0, 0x42, 0x30, 0x00, 0x01, 0x19, 0x11, 127, 0, 0xf7]);
  assert.equal(XLP.msg.program(ctx, XLP.initProgram()).length, 7 + 396 + 1);
  assert.equal(XLP.msg.oneProgram(ctx, 1, XLP.initProgram()).length, 9 + 396 + 1);
  assert.equal(XLP.msg.global(ctx, XLP.initGlobal()).length, 7 + 115 + 1);
  // each editor takes only its own messages (the M1's model ID is 19: F0 42 3g 19)
  const plusProg = u8(XLP.msg.program(ctx, XLP.initProgram())), xlProgMsg = u8(XL.msg.program(ctx, XL.initProgram()));
  assert.ok(def.recognise(plusProg) && !def.recognise(xlProgMsg));
  assert.ok(xl.recognise(xlProgMsg) && !xl.recognise(plusProg));
  assert.ok(!mks.recognise(plusProg) && !m1.recognise?.(plusProg));
  assert.ok(!def.recognise(u8([0xf0, 0x42, 0x30, 0x19, 0x40, 0xf7])), 'an M1 message');
  assert.equal(def.describe(u8(XLP.msg.oneProgramRequest(ctx, 9))), 'microKORG XL+ program request A22');
  assert.equal(deviceFamily({ id: 'korg-microkorg-xl-plus' }), 'va');
  assert.ok(getDevice('korg-microkorg-xl-plus')?.hasDef);
});

test('microKORG XL+: every message is the XL editor message under the XL+ model ID (what the XL OS emulator checked)', () => {
  const d = XL.initProgram();
  for (const [a, b] of [
    [XLP.msg.programRequest(ctx), XL.msg.programRequest(ctx)], [XLP.msg.globalRequest(ctx), XL.msg.globalRequest(ctx)],
    [XLP.msg.oneProgramRequest(ctx, 100), XL.msg.oneProgramRequest(ctx, 100)], [XLP.msg.writeProgram(ctx, 5), XL.msg.writeProgram(ctx, 5)],
    [XLP.msg.program(ctx, d), XL.msg.program(ctx, d)], [XLP.msg.oneProgram(ctx, 3, d), XL.msg.oneProgram(ctx, 3, d)],
    [XLP.msg.global(ctx, XL.initGlobal()), XL.msg.global(ctx, XL.initGlobal())], [XLP.msg.param(ctx, 0x29, 3, -40), XL.msg.param(ctx, 0x29, 3, -40)],
  ]) assert.deepEqual(asXl(a), b);
  // every program parameter at its ends and middle (effect parameters with every type): the same 41 or the same 40
  assert.deepEqual(XLP.PROGRAM.map((p) => p.key), XL.PROGRAM.map((p) => p.key));
  let n = 0;
  for (const [i, p] of XLP.PROGRAM.entries()) {
    const q0 = XL.PROGRAM[i];
    const fx = p.key.match(/^fx(\d)_/);
    for (const t of fx ? FX_TYPES.map((x) => x.t) : [null]) {
      const a = XL.initProgram();
      if (t !== null) a[[286, 310][+fx[1] - 1]] = t;
      const q = view(p, a);
      if (q.hidden || p.readOnly) continue;
      const vals = q.options ? q.options.map((o) => o[0]) : [q.min, q.max, Math.round((q.min + q.max) / 2)];
      for (const v of [...new Set([vals[0], vals[vals.length - 1], vals[vals.length >> 1]])]) {
        const x = Uint8Array.from(a), y = Uint8Array.from(a);
        if (p.set) p.set(x, v); else writeParam(x, q, v);
        if (q0.set) q0.set(y, v); else writeParam(y, view(q0, y), v);
        assert.deepEqual(x, y, p.key);
        assert.deepEqual(prog.sendParam(p, v, x, ctx).map(asXl), xlProg.sendParam(q0, v, y, ctx), `${p.key} = ${v}`);
        n++;
      }
    }
  }
  assert.ok(n > 1000, `${n} values`);
  // Store, Play, the complete dump and the global Send: the XL messages
  assert.deepEqual(prog.slots.store(3, 9, ctx, d).map(asXl), xlProg.slots.store(3, 9, ctx, d));
  assert.deepEqual(prog.slots.recall(3, 9, ctx), xlProg.slots.recall(3, 9, ctx));
  assert.deepEqual(def.fullDump.filter((f) => f.bytes).map((f) => asXl(f.bytes(ctx))), xl.fullDump.filter((f) => f.bytes).map((f) => f.bytes(ctx)));
  const g = XLP.initGlobal();
  assert.deepEqual(asXl(glob.sendAll.build(g, ctx)), xl.objects.find((o) => o.key === 'global').sendAll.build(g, ctx));
});

test('microKORG XL+: PCM/DWGS names, genres and the program (the XL bytes)', () => {
  assert.equal(XLP.PCM_NAMES.length, 64);
  assert.deepEqual(XLP.PCM_NAMES.slice(0, 5), ['SG PIANO', 'ROSE EP', 'DYNO EP', 'WURLY EP', 'E GRAND']);
  assert.deepEqual(XLP.PCM_NAMES.slice(28), XL.PCM_NAMES.slice(28), 'SYNSINE1 ... NOISE4 at the XL numbers');
  const pcm = XLP.PROGRAM.find((p) => p.key === 't2_58');
  assert.deepEqual([pcm.options[25], pcm.options[63]], [[25, '26 CHOIR'], [63, '64 NOISE4']]);
  assert.equal(XL.PROGRAM.find((p) => p.key === 't2_58').options[25][1], '26 SYNPAD1');
  assert.deepEqual(prog.slots.banks.map((b) => b[1]), ["1 70'S VINTAGE", '2 ROCK', '3 POP', '4 HIPHOP', '5 DANCE', '6 DUBSTEP', '7 ELECTRONICA', '8 FAVORITE']);
  // the same bytes, bits and ranges as the XL program; help texts name the XL OS
  for (const [i, p] of XLP.PROGRAM.entries()) {
    const q = XL.PROGRAM[i];
    assert.deepEqual([p.offset, p.shift, p.bits, p.min, p.max, p.id, p.sub, p.label], [q.offset, q.shift, q.bits, q.min, q.max, q.id, q.sub, q.label], p.key);
    if (p.help) assert.ok(!/(^|[^L] )OS 1\.04|[^L] OS (keeps|reads)/.test(p.help), `${p.key}: ${p.help}`);
  }
  assert.equal(XLP.PROGRAM.find((p) => p.key === 'p28').label, 'Category');
});

test('microKORG XL+: the global is the XL global with Auto Power Off (byte 99 bit 0); one owner per bit', () => {
  const owner = new Array(XLP.GLOBAL_SIZE).fill(0);
  for (const p of XLP.GLOBAL) {
    const mask = p.bits && p.bits < 8 ? ((1 << p.bits) - 1) << p.shift : 0xff;
    assert.equal(owner[p.offset] & mask, 0, `${p.key} overlaps`);
    owner[p.offset] |= mask;
  }
  assert.equal(XLP.GLOBAL.length, XL.GLOBAL.length + 1);
  const apo = XLP.GLOBAL.find((p) => p.key === 'gApo');
  assert.deepEqual([apo.offset, apo.shift, apo.bits, apo.options], [99, 0, 1, [[0, 'DISABLE'], [1, '4 HOURS']]]);
  const thru = XLP.GLOBAL.find((p) => p.key === 'g2');
  assert.deepEqual([thru.label, thru.offset, thru.shift, thru.bits, thru.max, thru.options[1]], ['Audio In Thru', 2, 0, 2, 1, [1, 'Ext 1+2']]);
  // the default global of Korg's XL+ Sound Editor: the XL factory global, Auto Power Off on (the factory setting)
  const g = XLP.initGlobal();
  assert.equal(readParam(g, apo), 1);
  const x = XL.initGlobal();
  assert.deepEqual([...g].map((v, i) => (v !== x[i] ? i : -1)).filter((i) => i >= 0), [97, 99]);
  for (const p of XLP.GLOBAL) { const v = readParam(g, p); assert.ok(v >= p.min && v <= p.max, `${p.key} = ${v}`); }
  assert.ok(glob.notLive);
  for (const k of ['g5', 'g8', 'g9', 'g18']) assert.ok(XLP.GLOBAL.find((p) => p.key === k).readOnly, k);
});

test('microKORG XL+: Korg\'s XL+ Sound Editor lists and records', { skip: !existsSync(SE) && 'no XL+ Sound Editor (re/microkorg-xl/se-plus)' }, () => {
  const se = soundEditor(SE);
  assert.deepEqual(se.lists.SynthPcm, XLP.PCM_NAMES);
  assert.deepEqual(se.lists.ProgramGenre, XLP.GENRES);
  assert.deepEqual(se.lists.Category, XL.CATEGORIES);
  assert.deepEqual(se.lists.AutoPowerOff, ['Disable', '4 Hours']);
  assert.deepEqual(se.lists.AudioInThru, ['Off', 'Ext 1+2']);
  assert.deepEqual(se.records['Auto Power Off@99'], { name: 'Auto Power Off', byte: 99, bit: 0, mask: 1, min: 0, max: 1, list: 'AutoPowerOff' });
  assert.deepEqual(se.records['Audio In Thru@2'], { name: 'Audio In Thru', byte: 2, bit: 0, mask: 3, min: 0, max: 1, list: 'AudioInThru' });
  assert.deepEqual(se.records['Category@15'], { name: 'Category', byte: 15, bit: 0, mask: 15, min: 0, max: 15, list: 'Category' });
  if (existsSync(SE_XL)) {
    // the XL Sound Editor 1.1: the same records but Auto Power Off, the same lists but genres, PCM names, AutoPowerOff
    const x = soundEditor(SE_XL);
    assert.deepEqual(Object.keys(se.records).filter((k) => JSON.stringify(se.records[k]) !== JSON.stringify(x.records[k])), ['Auto Power Off@99']);
    assert.deepEqual(Object.keys(se.lists).filter((k) => JSON.stringify(se.lists[k]) !== JSON.stringify(x.lists[k])).sort(), ['AutoPowerOff', 'ProgramGenre', 'SynthPcm']);
    assert.deepEqual(x.lists.SynthPcm.map((s) => s.toUpperCase().replace('.', '').replace('FULLORGAN', 'FULORGAN').replace('PIPEORGAN', 'PIPEORG')), XL.PCM_NAMES);
  }
});

test('microKORG XL+: the factory programs (Korg\'s XL+ preset file) are XL programs in range, named as the Program List', { skip: !existsSync(PRESET) && 'no XL+ preset file (re/microkorg-xl/se-plus)' }, () => {
  const lib = library(PRESET);
  assert.equal(lib.tag, '6141');
  assert.equal(lib.programs.length, 128);
  // its global is the one of the XL preset file: the XL factory global with byte 97 (a dummy byte) FFh and Auto Power
  // Off 0, where the XL+ Sound Editor's own default global (initGlobal) has 1
  const x = XL.initGlobal();
  assert.deepEqual([...lib.global].map((v, i) => (v !== x[i] ? i : -1)).filter((i) => i >= 0), [97]);
  for (const [n, d] of lib.programs.entries()) {
    for (const p of XLP.PROGRAM) {
      const q = view(p, d);
      // band pans of 0 and effect parameters with bit 7 set (as in the XL factory programs) read clamped, as the XL OS
      // getters read them
      if (q.hidden || p.readOnly) continue;
      const v = p.get ? p.get(d) : readParam(d, q);
      assert.ok(v >= q.min && v <= q.max, `${XLP.progLabel(n)} ${p.key} = ${v}`);
    }
    assert.ok(d[35] < 64 && d[131] < 64);
  }
  if (existsSync(OM)) {
    const t = readFileSync(OM, 'latin1');
    const i = t.indexOf('2. Program List', t.indexOf('2. Program List') + 1), j = t.indexOf('3. Demo Song', i);
    const names = {};
    for (const m of t.slice(i, j).matchAll(/\b([AB][1-8][1-8]) (\S.*?)\s{2,}/g)) names[m[1]] ??= m[2]; // the list, not the NOTE after it
    assert.deepEqual(lib.programs.map((d, n) => XLP.nameOf(d).trimEnd()), Array.from({ length: 128 }, (_, n) => names[XLP.progLabel(n)]));
  }
});

/** An api whose client answers from the simulator. */
function simApi(sim) {
  const client = {
    s: { timeout: 50, bytesPerSecond: 1e9 },
    request: async (bytes, { match }) => {
      const r = (sim.handle(u8(bytes)) || []).map(u8).find((x) => match(null, x));
      if (!r) throw new Error('no answer');
      return { raw: r };
    },
  };
  return { g: { client }, ctx };
}

test('microKORG XL+: live edits, Store, fetch, names and the global against the simulator', async () => {
  const sim = def.simulate();
  const api = simApi(sim);
  const id = sim.handle(u8([0xf0, 0x7e, 0x7f, 0x06, 0x01, 0xf7]))[0];
  assert.ok(def.identity(u8(id)));
  const search = sim.handle(u8([0xf0, 0x42, 0x50, 0x00, 0x2a, 0xf7]))[0];
  assert.deepEqual(search.slice(5, 8), [0x2a, 0x19, 0x01]);
  const d = await prog.fetch(api);
  assert.deepEqual(d, sim.state.edit);
  const mine = Uint8Array.from(d);
  for (const key of ['p25', 'p28', 't1_83', 't2_221', 'p271', 'fx1_type', 'fx2_p2', 'p422', 't1_58']) {
    const p = XLP.PROGRAM.find((x) => x.key === key);
    const q = view(p, mine);
    const v = q.min + ((q.max - q.min) >> 1);
    if (p.set) p.set(mine, v); else writeParam(mine, q, v);
    for (const m of prog.sendParam(p, v, mine, ctx)) sim.handle(u8(m));
  }
  assert.deepEqual(sim.state.edit, mine);
  for (const m of prog.slots.store(7, 15, ctx, mine)) assert.deepEqual(sim.handle(u8(m)).map((r) => r[6]), [m[6] === 0x40 ? 0x23 : 0x21]);
  assert.deepEqual(await prog.slots.fetch(api, 7, 15), mine);
  const names = [];
  await prog.slots.scanBank(api, 0, (i, n) => names.push(n));
  assert.equal(names[8], 'Prog B11');
  const g = await glob.fetch(api);
  assert.equal(g[99], 1);
  // Send: Auto Power Off taken, the unit keeps its Memory Protect, channel, routing and SysEx filter (the XL OS rule)
  const sent = Uint8Array.from(g); sent[99] = 0; sent[5] ^= 0x30;
  assert.deepEqual(sim.handle(u8(glob.sendAll.build(sent, ctx))).map((r) => r[6]), [0x23]);
  assert.deepEqual([sim.glob[99], sim.glob[5] & 0x30], [0, g[5] & 0x30]);
});

test('microKORG XL+: Branch Library items, send-back answers', () => {
  const d = XLP.initProgram();
  XLP.setName(d, 'TestXL+');
  const items = def.libraryItems([u8(XLP.msg.oneProgram(ctx, 5, d)), u8(XLP.msg.global(ctx, XLP.initGlobal())), u8(XLP.msg.program(ctx, d)), u8(XL.msg.program(ctx, d))]);
  assert.deepEqual(items.map((i) => i.label), ['Program A16', 'microKORG XL+ global dump', 'Other message', 'Program (edit buffer)']);
  assert.equal(items[0].name, 'TestXL+');
  assert.equal(items[1].single[99], 1);
  assert.equal(def.skipOnSend(u8([0xf0, 0x42, 0x30, 0x00, 0x01, 0x19, 0x23, 0xf7])), 'answers of the microKORG XL+ (not data it takes)');
  assert.equal(def.skipOnSend(u8(XLP.msg.programRequest(ctx))), 'requests (they ask the microKORG XL+ for data)');
  assert.ok(def.awaitOnSend(u8(XLP.msg.writeProgram(ctx, 1))).ok(u8([0xf0, 0x42, 0x30, 0x00, 0x01, 0x19, 0x21, 0xf7])));
  const r = def.rewriteOnSend(u8(XLP.msg.program({ deviceId: 4 }, d)), ctx);
  assert.deepEqual([r[0][2], r[0][6]], [0x30, 0x40]);
  assert.deepEqual(prog.fromSyx([u8(XLP.msg.oneProgram(ctx, 9, d))]), d);
});

test('microKORG XL+: translator: XL+ programs whole; XL programs whole with the PCM/DWGS wave moved to the same name', () => {
  const d = XLP.initProgram();
  XLP.setName(d, 'PLUS');
  const c = prog.toCommon(d);
  assert.deepEqual([c.extra.family, c.extra.model], ['korg-microkorg-xl', 'korg-microkorg-xl-plus']);
  assert.deepEqual(prog.fromCommon(c).data, d);
  // an XL program: timbre 1 PCM/DWGS WURLY EP (XL wave 3), timbre 2 APIANO (not on the XL+), LAYER
  const x = XL.initProgram();
  XL.setName(x, 'XL EP');
  x[8] = (x[8] & 0x3f) | (1 << 6);
  x[16 + 16] = 6; x[16 + 19] = 2; x[112 + 16] = 6; x[112 + 19] = 0;
  const fromXl = prog.fromCommon(xlProg.toCommon(x));
  assert.equal(fromXl.data[35], 3, 'WURLY EP is XL+ wave 4');
  assert.equal(fromXl.data[131], 0, 'APIANO: the number is kept (SG PIANO)');
  assert.deepEqual([...fromXl.data].map((v, i) => (v !== x[i] ? i : -1)).filter((i) => i >= 0), [35]);
  assert.ok(fromXl.report.mapped.some((s) => /WURLY EP \(wave 3 -> 4\)/.test(s)), fromXl.report.mapped.join('; '));
  assert.ok(fromXl.report.approximated.some((s) => /APIANO: not on the microKORG XL\+, wave 1 plays SG PIANO/.test(s)), fromXl.report.approximated.join('; '));
  // and back: XL+ SYNPAD1 (wave 27) is XL wave 26; CHOIR has no XL wave
  const y = XLP.initProgram();
  y[16 + 16] = 6; y[16 + 19] = 26;
  const toXl = xlProg.fromCommon(prog.toCommon(y));
  assert.equal(toXl.data[35], 25);
  y[16 + 19] = 25;
  assert.ok(xlProg.fromCommon(prog.toCommon(y)).report.approximated.some((s) => /CHOIR/.test(s)));
  // XL -> XL+ -> XL gives the XL program back when the waves exist on both
  x[112 + 19] = 16; // BRASS on both
  assert.deepEqual(xlProg.fromCommon(prog.toCommon(prog.fromCommon(xlProg.toCommon(x)).data)).data, x);
  // a program from another synthesizer: through the shared model
  const foreign = prog.fromCommon({ ...c, extra: undefined }).data;
  assert.equal(foreign.length, XLP.PROGRAM_SIZE);
  assert.equal(foreign[16 + 30], d[16 + 30]);
});
