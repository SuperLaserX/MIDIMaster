// Boss DS-330: the editor against the DS-330's own code. Its ROM (C1.00 R1.00) runs in the H8/500 emulator
// (tools/boss/ds330_machine.mjs): every message the editor sends goes through the ROM's message handler, every value
// shown is compared with the panel page the ROM draws, and the demo unit must answer as the ROM does.
// Skipped when the ROM dump or the tools are not here.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import { dt1, rq1, parseDt1 } from '../js/core/midi/roland.js';
import def, { GS, TONE, DRUM, SETUP, simulate, toneDefault, _test as T } from '../js/devices/defs/boss-ds330.js';
import * as D from '../js/devices/defs/boss-ds330-data.js';

const here = ['../re/boss/ds330/ds330_rom2.bin', '../tools/boss/ds330_machine.mjs', '../tools/yamaha/h8500.mjs'].every((f) => existsSync(new URL(f, import.meta.url)));
const opts = here ? {} : { skip: 'the DS-330 ROM or tools/ are not here' };
const ctx = { deviceId: 0x10 };
const MULTI = 0xd1c4;

async function unit(multi) {
  const { Ds330Machine } = await import('../tools/boss/ds330_machine.mjs');
  const m = new Ds330Machine();
  m.gsDefaults();
  for (let b = 0; b < 16; b++) m.ram[0x8000 + 72 + b * 112 + 4] = (b === 0 ? 10 : b <= 9 ? b : b + 1) - 1;
  // its drum maps and user memory as it leaves the factory
  D.KIT_VALUES[0] && [0, 1].forEach((k) => m.ram.set(Buffer.from(D.KIT_VALUES[0], 'base64'), 0x8748 + 0x100 + k * 0x48c));
  m.ram[MULTI] = multi ? 1 : 0;
  m.ram[0xd1c0] = 1; // GSresetRX On
  m.feed = (raw) => m.message(Array.from(raw).slice(5, -2), { cmd: raw[4], model: raw[3] });
  return m;
}
const list = (x) => (Array.isArray(x[0]) ? x : [x]);
const hexOf = (raw) => Buffer.from(raw).toString('hex');
const obj = (key) => def.objects.find((o) => o.key === key);
const values = (p) => { const list2 = p.options?.map(([v]) => v); return list2 ? (list2.length <= 8 ? list2 : [list2[0], list2[list2.length >> 1], list2.at(-1)]) : [p.min, (p.min + p.max) >> 1, p.max]; };
const AREAS = { gsSystem: (m) => m.ram.slice(0x8000, 0x8048), gsParts: (m) => m.ram.slice(0x8048, 0x8048 + 1792), gsDrums: (m) => { const d = new Uint8Array(1816); for (const k of [0, 1]) d.set(m.ram.subarray(0x8848 + k * 0x48c, 0x8848 + k * 0x48c + 908), k * 908); return d; } };

test('GS: every setting of the system, the parts and the drum maps lands where the editor keeps it', opts, async () => {
  const m = await unit(true);
  let checked = 0;
  for (const key of ['gsSystem', 'gsParts', 'gsDrums']) {
    const o = obj(key);
    for (const p of o.params) {
      if (p.readOnly && !p.wire) continue;
      if (key === 'gsDrums' && (p.note * 5 + p.k) % 7) continue; // a seventh of the 2048 cells, every column
      for (const v of values(p)) {
        const d = AREAS[key](m);
        // the sixteen reserves share 28 voices
        if (p.group === 'Voice reserve') { d.fill(0, 0x18, 0x28); }
        const raws = list(o.sendParam(p, v, d, ctx));
        writeParam(d, p, v);
        p.after?.(d, v, ctx);
        for (const raw of raws) assert.deepEqual(m.feed(raw), [], `${key} ${p.key}: no answer`);
        assert.equal(hexOf(AREAS[key](m)), hexOf(d), `${key} ${p.key} = ${v} (${raws.map(hexOf)})`);
        checked++;
      }
    }
  }
  assert.ok(checked > 6300, String(checked));
});

test('GS: whole sends and reads go through the 48 and 49 bulks unchanged', opts, async () => {
  const m = await unit(true);
  const rnd = (() => { let s = 7; return (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; }; })();
  const client = { request: async (raw, { collect, complete }) => { for (const r of m.feed(raw)) collect({ raw: Uint8Array.from(r) }, Uint8Array.from(r)); if (!complete()) throw new Error('No reply'); } };
  for (const key of ['gsParts', 'gsDrums', 'gsSystem']) { // parts first: they load the kits
    const o = obj(key), d = o.init();
    for (const p of o.params) if (!p.readOnly && p.group !== 'Voice reserve' && p.label !== 'Drum part' && p.label !== 'Tone' && !/Macro/.test(p.key)) { const r = p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd(p.max - p.min + 1); writeParam(d, p, r); }
    o.nameField && [o.nameField].flat().forEach((f, i) => f.set(d, `Name ${i}`));
    for (const raw of list(o.sendAll.build(d, ctx))) assert.deepEqual(m.feed(raw), []);
    assert.equal(hexOf(AREAS[key](m)), hexOf(d), `${key} sent whole`);
    const back = await o.fetch({ g: { client, objectData: {} }, ctx });
    assert.equal(hexOf(back), hexOf(d), `${key} read back`);
    assert.equal(hexOf(o.fromSyx(list(o.sendAll.build(d, ctx)).map((x) => Uint8Array.from(x)))), hexOf(d), `${key} from a file`);
  }
});

test('Single mode: every byte of a tone, the drum set and the set-up; nothing else changes', opts, async () => {
  const m = await unit(false);
  // the DS-330 sends its own settings with the third digit of the tune missing (the test after this one)
  const ask = (addr, size) => { const d = m.feed(rq1([0x55], 0x10, addr, size)).flatMap((r) => Array.from(parseDt1(Uint8Array.from(r), [0x55], 3).data)); if (addr[0] === 0x20) d[130] = m.ram[0xd437] >> 4; return d; };
  for (let i = 0; i < 128; i++) m.feed(T.storeMessage(i, toneDefault(i), ctx));
  m.feed(T.toneMessage(toneDefault(0), ctx));
  T.setupMessages(obj('setup').init(), ctx).forEach((x) => m.feed(x));
  for (const [params, addr, size, send] of [[TONE, [0x21, 0, 0], 40, T.sendTone], [DRUM, [0x23, 0, 0], 12, obj('drumset').sendParam], [SETUP, [0x20, 0, 0], 151, T.sendSetup]]) {
    for (const p of params) {
      if (p.key === 't39') continue; // the tone itself: below
      for (const v of values(p)) {
        const d = Uint8Array.from(ask(addr, size));
        assert.equal(d.length, size);
        const msgs = list(send(p, v, d, ctx)).filter((x) => x[3] === 0x55);
        writeParam(d, p, v);
        p.after?.(d, v, ctx);
        msgs.forEach((x) => m.feed(x));
        assert.equal(hexOf(ask(addr, size)), hexOf(d), `${p.key} ${p.label} = ${v}`);
      }
    }
  }
  // out of range is ignored: the editor's ranges are the unit's
  for (const p of TONE.filter((x) => x.key !== 't39')) {
    const max = p.options ? (p.dynamic ? 2 : p.options.at(-1)[0]) : p.max;
    if (max < 127) { m.feed(dt1([0x55], 0x10, [0x21, 0, p.offset], [max])); m.feed(dt1([0x55], 0x10, [0x21, 0, p.offset], [max + 1])); assert.equal(ask([0x21, 0, 0], 40)[p.offset], max, `${p.key}: ${max + 1} is refused`); }
  }
  // a stored tone, and the 128 of a complete dump
  const d = toneDefault(9); d[31] = 100; d[7] = 90;
  m.feed(T.storeMessage(9, d, ctx));
  assert.equal(hexOf(ask([0x22, 9, 0], 39)), hexOf(d.subarray(0, 39)));
  const step = def.fullDump.find((s) => /128 tones/.test(s.label));
  assert.equal(m.feed(step.bytes(ctx)).filter((r) => step.accept(Uint8Array.from(r))).length, step.expect);
});

test('Single mode: the settings reach the sound engine, and the tune the DS-330 sends wrong is mended', opts, async () => {
  const m = await unit(false);
  const d = obj('setup').init();
  d.set([0, 7, 14, 5, 0x43, 0, 1], 128);
  T.setupAndApply(d, ctx).forEach((x) => m.feed(x));
  assert.deepEqual([m.ram[0x8000], m.ram[0x8001], m.ram[0x8005]], [0x7e, 0x5, 0x43].map((x, i) => [0x07, 0xe5, 0x43][i]));
  const rxPc = (b) => m.ram[0x8048 + b * 112 + 2] & 0x10; // receive program change
  const engine = m.ram.slice(0x8000, 0x8048 + 1792);
  assert.deepEqual([1, 4, 5].map(rxPc), [0, 0, 0]);
  // the panel's own routines for the three settings give the same engine memory
  m.ram[0x8000] = 4; m.ram[0x8001] = 0; m.ram[0x8005] = 0x40; for (const b of [1, 4, 5]) m.ram[0x8048 + b * 112 + 2] |= 0x10;
  for (const f of [0x4604b, 0x46055, 0x4603c]) m.call(f);
  assert.equal(hexOf(m.ram.slice(0x8000, 0x8048 + 1792)), hexOf(engine));
  // read back: the ROM sends 0 for the third digit (0 7 0 5), the editor takes it from the GS memory
  const sent = m.feed(rq1([0x55], 0x10, [0x20, 1, 0], 23));
  assert.deepEqual(sent[1].slice(8, 12), [0, 7, 0, 5]);
  const client = { request: async (raw, { collect }) => { for (const r of m.feed(raw)) collect({}, Uint8Array.from(r)); } };
  assert.equal(hexOf(await obj('setup').fetch({ g: { client }, ctx })), hexOf(d));
  // and in a complete dump
  const results = def.fullDump.map((s) => ({ step: s, messages: m.feed(s.bytes(ctx)).map((x) => Uint8Array.from(x)) }));
  def.afterFullDump({ results });
  assert.equal(hexOf(obj('setup').fromSyx(results[0].messages)), hexOf(d));
});

test('Single mode: the values as the panel pages draw them', opts, async () => {
  const m = await unit(false);
  const shown = (kind, page, cut) => m.page(kind, page).slice(cut).trim();
  // [parameter, page, characters before the value]
  const TONE_PAGES = { t00: [21, 7], t02: [23, 7], t04: [25, 7], t07: [31, 8], t08: [32, 3], t09: [33, 4], t10: [34, 8], t11: [35, 9], t18: [36, 7], t12: [37, 7], t13: [38, 8], t14: [39, 7], t15: [40, 9], t19: [41, 7], t20: [42, 8], t21: [43, 7], t22: [44, 7], t23: [45, 9], t25: [47, 8], t26: [48, 7], t27: [49, 7], t28: [50, 6], t29: [51, 4], t30: [52, 9], t31: [53, 8], t32: [54, 9], t33: [55, 8], t34: [56, 7], t35: [57, 9] };
  let n = 0;
  const same = (p, v, text) => { assert.equal(formatParam(p, v).replace(/ /g, ''), text.replace(/ /g, ''), `${p.label} ${v}`); n++; };
  for (const p of TONE) {
    const at = TONE_PAGES[p.key];
    if (!at) continue;
    const all = p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i);
    for (const v of all) { m.ram[0xd396 + p.offset] = v; same(p, v, shown('tone', at[0], at[1])); }
  }
  for (const v of [0, 1]) { m.ram[0xd396 + 24] = v; assert.match(m.page('tone', 46), v ? /^POLY/ : /^MONO/); }
  const DRUM_PAGES = { d00: [21, 8], d01: [22, 4], d02: [23, 8], d03: [24, 9], d10: [25, 7], d04: [26, 7], d05: [27, 8], d06: [28, 7], d07: [29, 9], d11: [30, 7] };
  for (const p of DRUM) { const at = DRUM_PAGES[p.key]; if (at) for (const v of values(p)) { m.ram[0xd502 + p.offset] = v; same(p, v, shown('drum', at[0], at[1])); } }
  const P = (k) => SETUP.find((p) => p.key === k);
  for (let v = 0x28; v <= 0x58; v++) { m.ram[0xd265] = v; same(P('keyShift'), v, shown('tone', 1, 9)); }
  for (let v = 0x18; v <= 0x7e8; v++) { m.ram[0xd436] = v >> 8; m.ram[0xd437] = v & 255; same(P('tune'), v, `${shown('tone', 2, 4)} Hz`); }
  // the program map: group-number
  for (let v = 0; v < 128; v++) { m.ram[0xd1c9] = 9; m.ram[0xd296 + 9] = v; assert.equal(m.page('tone', 7).split('~')[1].trim(), P('map9').options[v][1].split(' ')[0], `tone ${v}`); }
  assert.ok(n > 4500, String(n));
});

test('the demo unit answers and stores as the DS-330 does, in both modes', opts, async () => {
  for (const multi of [true, false]) {
    const m = await unit(multi), sim = simulate();
    sim.state.multi = multi;
    const both = (raw) => { const a = m.feed(raw).map(hexOf), b = (sim.handle(Uint8Array.from(raw)) ?? []).map(hexOf); assert.deepEqual(b, a, `${multi ? 'Multi' : 'Single'}: ${hexOf(raw)}`); return a.length; };
    // the same start: what the editor sends as defaults
    if (!multi) { for (let i = 0; i < 128; i++) both(T.storeMessage(i, toneDefault(i), ctx)); both(T.toneMessage(toneDefault(0), ctx)); T.setupMessages(obj('setup').init(), ctx).forEach(both); both(T.drumMessage(obj('drumset').init(), ctx)); }
    const reads = [...def.fullDump.map((s) => s.bytes(ctx)), def.probe.bytes(ctx),
      ...[...GS.SYSTEM, ...GS.PARTS.filter((p) => p.block < 3), ...GS.DRUMS.filter((p) => p.note === 40)].filter((p) => p.wire).map((p) => rq1([0x42], 0x10, p.wire.addr, p.wire.len))];
    let answered = 0;
    reads.forEach((r) => { answered += both(r); });
    // writes in and out of range, then everything read again
    for (const p of [...GS.SYSTEM, ...GS.PARTS.filter((x) => x.block < 2), ...GS.DRUMS.filter((x) => x.note === 40)]) {
      if (!p.wire || p.wire.len !== 1) continue;
      for (const v of [0, 1, 0x20, 0x7f]) both(dt1([0x42], 0x10, p.wire.addr, [v]));
    }
    // tones and drum parts in any order: the kits follow as they do in the DS-330
    for (let i = 0, s = 5; i < 400; i++) {
      s = (s * 1103515245 + 12345) & 0x7fffffff;
      const b = (s >> 8) & 3, pc = [0, 8, 25, 26, 48, 60, 127, 5][(s >> 11) & 7], bank = (s >> 15) & 3 ? 0 : 8;
      both((s >> 18) & 1 ? dt1([0x42], 0x10, [0x40, 0x10 | b, 0x15], [(s >> 20) % 3]) : dt1([0x42], 0x10, [0x40, 0x10 | b, 0], [bank, pc]));
      both(rq1([0x42], 0x10, [0x41, 1, 40], 1));
      for (let x = 0; x < 4; x++) both(rq1([0x42], 0x10, [0x40, 0x10 | x, 0], 2));
    }
    for (const p of [...TONE, ...DRUM]) both(dt1([0x55], 0x10, [TONE.includes(p) ? 0x21 : 0x23, 0, p.offset], [3]));
    reads.forEach((r) => both(r));
    assert.ok(answered > 100);
  }
});

test('changing mode over MIDI', opts, async () => {
  const m = await unit(false);
  m.feed(GS.reset(ctx));
  assert.equal(m.ram[MULTI], 1, 'GS reset: Multi mode');
  m.ram[0xd25f] = 0; // switched on in Single mode
  m.feed(dt1([0x42], 0x10, [0x40, 0, 0x7f], [0x7f]));
  assert.equal(m.ram[MULTI], 0, 'back to Single mode');
});
