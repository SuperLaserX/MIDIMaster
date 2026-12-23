// Roland SC-33: the editor against the SC-33's own OS, run whole in tools/roland/gs/machine.mjs (CPU ROM + program ROM,
// buttons, display, MIDI): Single mode (model 55h), the display and the modes. Its GS side in Multi mode:
//   SC_UNIT=sc33 node --test tests/roland-sc55-emu.test.js
// Skipped when the ROMs or the tools are not here.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { writeParam, formatParam } from '../js/core/model/memmap.js';
import { dt1, rq1, parseDt1 } from '../js/core/midi/roland.js';
import def, { GS, TONE, DRUM, SETUP, simulate, toneDefault, data as D, _test as T } from '../js/devices/defs/roland-sc33.js';

const TOOL = new URL('../tools/roland/gs/machine.mjs', import.meta.url);
const here = [TOOL, new URL('../re/roland/gs/rom/sc33_1.bin', import.meta.url), new URL('../re/roland/gs/rom/sc33_2.bin', import.meta.url)].every((f) => existsSync(f));
const opts = here ? {} : { skip: 'the SC-33 ROMs or tools/ are not here' };
const ctx = { deviceId: 0x10 };
const MS = 1667; // instructions the emulator runs in a millisecond
const gap = (raw) => Math.ceil((def.minGap + def.gapAfter(raw) - raw.length * 0.32) * MS); // from its last byte, as the app sends
const MULTI = 0xd1b4, PAGE = 0xd1b5, DRUM_PAGE = 0xd1b6, DRUM_SIDE = 0xd1a6, BULK_LOAD = 14, FUNCTION = 1 << 20;
const u8 = (x) => Uint8Array.from(x), hexOf = (x) => Buffer.from(x).toString('hex');
const list = (x) => (Array.isArray(x[0]) || x[0] instanceof Uint8Array ? x : [x]);
const obj = (key) => def.objects.find((o) => o.key === key);
const values = (p) => { const v = p.options?.map(([x]) => x); return v ? (v.length <= 8 ? v : [v[0], v[v.length >> 1], v.at(-1)]) : [p.min, (p.min + p.max) >> 1, p.max]; };

async function unit(page = BULK_LOAD) {
  const { GS: Machine } = await import(TOOL);
  const m = new Machine('sc33', { rxGap: 533 }).boot();
  m.at = (a) => m.sram[a - 0x8000];
  m.poke = (a, ...v) => { v.forEach((x, i) => { m.sram[a - 0x8000 + i] = x; }); m.run(60000); };
  m.shown = () => m.text().slice(0, 4) + m.text().slice(40, 48);
  m.push = (bit) => { m.buttons = bit >>> 0; m.run(150000); m.buttons = 0; m.run(300000); };
  m.send = (raws, after = 0) => { for (const r of list(raws)) m.midi(Array.from(r), Math.max(after, gap(r))); };
  m.settle = () => m.run(400000);
  m.ask = (raw) => {
    m.out = []; m.midi(Array.from(raw), Math.max(100000, gap(raw)));
    for (let n = -1, still = 0; still < 6;) { const c = m.out.filter((b) => b < 0xf8).length; still = c === n ? still + 1 : 0; n = c; m.run(60000); }
    const out = []; let cur = null;
    for (const b of m.out) { if (b > 0xf7) continue; if (b === 0xf0) cur = []; cur?.push(b); if (b === 0xf7 && cur) { out.push(u8(cur)); cur = null; } }
    return out;
  };
  m.read = (addr, size) => m.ask(rq1([0x55], 0x10, addr, size)).flatMap((r) => Array.from(parseDt1(r, [0x55], 3).data));
  m.engine = () => m.sram.slice(0, 72 + 1792); // what the sound engine plays from: the GS system and parts
  if (page) { for (let i = 0; i < page; i++) m.push(FUNCTION); assert.match(m.shown(), page === BULK_LOAD ? /^Bulk Load/ : /./); }
  return m;
}
const api = (m) => ({ g: { client: { request: async (raw, { collect, complete }) => { for (const r of m.ask(raw)) collect({ raw: r }, r); if (complete && !complete()) throw new Error('No reply'); } }, objectData: {} }, ctx });

test('model 55h: taken only in Single mode with the page Bulk Load; the editor says so', opts, async () => {
  const m = await unit(0);
  assert.equal(m.ask(rq1([0x55], 0x10, [0x21, 0, 0], 40)).length, 0);
  await assert.rejects(() => obj('tone').fetch(api(m)), /Bulk Load/);
  const r = m.ask(def.probe.bytes(ctx));
  assert.ok(r.length === 1 && def.probe.match(r[0]));
  assert.deepEqual(m.ask([0xf0, 0x7e, 0x10, 6, 1, 0xf7]), [], 'no identity reply');
  for (let i = 0; i < BULK_LOAD; i++) m.push(FUNCTION);
  assert.equal(m.ask(rq1([0x55], 0x10, [0x21, 0, 0], 40)).length, 1);
});

test('as it leaves the factory: the 128 tones, the drum set and the set-up are the editor\'s', opts, async () => {
  const m = await unit();
  for (let i = 0; i < 128; i++) assert.equal(hexOf(m.sram.length && m.read([0x22, i, 0], 39)), hexOf(toneDefault(i).subarray(0, 39)), `tone ${i}`);
  assert.equal(hexOf(await obj('tone').fetch(api(m))), hexOf(toneDefault(0)));
  assert.equal(hexOf(await obj('drumset').fetch(api(m))), hexOf(obj('drumset').init()));
  assert.equal(hexOf(await obj('setup').fetch(api(m))), hexOf(obj('setup').init()));
  for (const s of def.fullDump) assert.equal(m.ask(s.bytes(ctx)).filter((r) => s.accept(r)).length, s.expect, s.label);
});

test('Single mode: every byte of a tone, the drum set and the set-up; nothing else changes; out of range is ignored', opts, async () => {
  const m = await unit();
  let n = 0;
  for (const [params, addr, size, send, init] of [[TONE, [0x21, 0, 0], 40, T.sendTone, toneDefault(0)], [DRUM, [0x23, 0, 0], 12, obj('drumset').sendParam, obj('drumset').init()], [SETUP, [0x20, 0, 0], 151, T.sendSetup, obj('setup').init()]]) {
    let d = Uint8Array.from(init);
    for (const p of params) {
      for (const v of values(p)) {
        m.send(send(p, v, d, ctx));
        writeParam(d, p, v);
        p.after?.(d, v, ctx);
        m.settle();
        const got = Uint8Array.from(m.read(addr, size));
        if (addr[0] === 0x20) got[130] = m.at(0xd429) >> 4; // it sends 0 for the third digit of the tune
        assert.equal(hexOf(got), hexOf(d), `${p.key} ${p.label} = ${v}`);
        n++;
      }
    }
  }
  const at = (a, o) => m.read([a, 0, 0], a === 0x21 ? 40 : 12)[o];
  for (const [hh, params] of [[0x21, TONE], [0x23, DRUM]]) for (const p of params) {
    if (p.key === 't39') continue;
    const max = p.options ? (p.dynamic ? 9 : p.options.at(-1)[0]) : p.max, min = p.options ? 0 : p.min;
    m.send(dt1([0x55], 0x10, [hh, 0, p.offset], [max])); m.settle();
    assert.equal(at(hh, p.offset), max, p.key);
    if (max < 127) { m.send(dt1([0x55], 0x10, [hh, 0, p.offset], [max + 1])); m.settle(); assert.equal(at(hh, p.offset), max, `${p.key}: ${max + 1} is refused`); }
    if (min) { m.send(dt1([0x55], 0x10, [hh, 0, p.offset], [min - 1])); m.settle(); assert.equal(at(hh, p.offset), max, `${p.key}: ${min - 1} is refused`); }
  }
  assert.ok(n > 600, String(n));
});

test('Single mode: an edit is heard at once - the engine then has what the whole tone would give it', opts, async () => {
  const m = await unit();
  let d = toneDefault(4), changed = 0;
  m.send(T.toneMessage(d, ctx)); m.settle();
  for (const p of TONE) {
    const before = hexOf(m.engine());
    const v = p.key === 't39' ? 25 : p.options ? (p.dynamic ? p.dynamic(d).options.at(-1)[0] : p.options.at(-1)[0] === d[p.offset] ? p.options[0][0] : p.options.at(-1)[0]) : d[p.offset] === p.max ? p.min : p.max;
    m.send(T.sendTone(p, v, d, ctx)); writeParam(d, p, v); p.after?.(d, v, ctx); m.settle();
    const now = hexOf(m.engine());
    if (now !== before) changed++;
    m.send(T.toneMessage(d, ctx)); m.settle();
    assert.equal(hexOf(m.engine()), now, `${p.key} ${p.label} = ${v}`);
  }
  assert.ok(changed > 28, `${changed} of ${TONE.length}`);
  // a stored tone: played when a program change chooses it; the program map says which
  const x = toneDefault(9); x[7] = 44; x[31] = 100;
  m.send(T.storeMessage(9, x, ctx)); m.send(T.sendSetup(SETUP.find((p) => p.key === 'map3'), 9, obj('setup').init(), ctx)); m.settle();
  m.midi([0xc0, 3], 500000);
  assert.deepEqual([m.sram[72 + 112 + 1], m.at(0x80c0)], [9, 44]);
  assert.equal(hexOf(m.read([0x21, 0, 0], 40)), hexOf([...x.subarray(0, 39), 9]));
});

test('Single mode: the settings reach the sound engine, and the tune it sends wrong is mended', opts, async () => {
  const m = await unit(), d = obj('setup').init();
  d.set([0, 7, 14, 5, 0x43, 0, 1], 128); d[5] = 77;
  m.send(T.setupAndApply(d, ctx)); m.settle();
  assert.deepEqual([m.sram[0], m.sram[1], m.sram[5]], [0x07, 0xe5, 0x43]);
  assert.deepEqual(m.read([0x20, 0, 0], 151).slice(128, 132), [0, 7, 0, 5]);
  assert.equal(hexOf(await obj('setup').fetch(api(m))), hexOf(d));
  const results = def.fullDump.map((s) => ({ step: s, messages: m.ask(s.bytes(ctx)) }));
  def.afterFullDump({ results });
  assert.equal(hexOf(obj('setup').fromSyx(results[0].messages)), hexOf(d));
  // whole sends of everything at the editor's pace come back unchanged
  const t = toneDefault(48); TONE.forEach((p) => { if (!p.options) writeParam(t, p, (p.min + p.max) >> 1); });
  const r = u8([90, 3, 11, 22, 33, 44, 55, 66, 1, 1, 77, 88]);
  m.send([T.toneMessage(t, ctx), T.drumMessage(r, ctx)]); m.settle();
  assert.equal(hexOf(await obj('tone').fetch(api(m))), hexOf(t));
  assert.equal(hexOf(await obj('drumset').fetch(api(m))), hexOf(r));
});

test('Single mode: names, numbers and texts as the display shows them', opts, async () => {
  const m = await unit(0);
  const squeeze = (x) => String(x).replace(/ /g, '');
  let n = 0;
  const wait = (want, cut) => { for (let i = 0; i < 20 && squeeze(m.shown().slice(cut)) !== squeeze(want); i++) m.run(20000); assert.equal(squeeze(m.shown().slice(cut)), squeeze(want)); n++; };
  const TONE_AT = 0xd388; // the tone playing
  assert.equal(m.at(TONE_AT + 7), 100);
  const all = (p) => (p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i));
  const PAGES = { t00: [21, 7], t02: [23, 7], t04: [25, 7], t07: [31, 8], t08: [32, 3], t09: [33, 4], t10: [34, 8], t11: [35, 9], t18: [36, 7], t12: [37, 7], t13: [38, 8], t14: [39, 7], t15: [40, 9], t19: [41, 7], t20: [42, 8], t21: [43, 7], t22: [44, 7], t23: [45, 9], t25: [47, 8], t26: [48, 7], t27: [49, 7], t28: [50, 6], t29: [51, 4], t30: [52, 9], t31: [53, 8], t32: [54, 9], t33: [55, 8], t34: [56, 7], t35: [57, 9] };
  for (const p of TONE) {
    const at = PAGES[p.key];
    if (!at) continue;
    m.poke(PAGE, at[0]);
    for (const v of all(p)) { m.poke(TONE_AT + p.offset, v); wait(formatParam(p, v), at[1]); }
  }
  m.poke(PAGE, 46);
  for (const v of [0, 1]) { m.poke(TONE_AT + 24, v); m.run(200000); assert.match(m.shown(), v ? /^POLY/ : /^MONO/); }
  const P = (k) => SETUP.find((p) => p.key === k);
  m.poke(PAGE, 1);
  const KEY = 0xd257;
  for (let v = 0x28; v <= 0x58; v++) { m.poke(KEY, v); wait(formatParam(P('keyShift'), v), 9); }
  m.poke(PAGE, 7);
  // drum side
  m.poke(PAGE, 0); m.push(1 << 28);
  assert.equal(m.shown(), 'dr. Standard');
  const DRUM_AT = [...Array(0x5c00).keys()].filter((a) => a > 0x5000 && hexOf(m.sram.subarray(a, a + 12)) === hexOf(obj('drumset').init())).at(-1) + 0x8000;
  const DPAGES = { d00: [21, 8], d01: [22, 4], d02: [23, 8], d03: [24, 9], d10: [25, 7], d04: [26, 7], d05: [27, 8], d06: [28, 7], d07: [29, 9], d11: [30, 7] };
  for (const p of DRUM) { const at = DPAGES[p.key]; if (!at) continue; m.poke(DRUM_PAGE, at[0]); for (const v of all(p)) { m.poke(DRUM_AT + p.offset, v); wait(formatParam(p, v), at[1]); } }
  assert.ok(n > 3000, String(n));
  assert.equal(m.at(DRUM_SIDE), 1);
});

test('Single mode: every tone and variation by its name on the display', opts, async () => {
  const m = await unit();
  const names = D.TONES.flatMap((t, pc) => t.map(([, name], v) => [pc, v, name]));
  assert.equal(names.length, 226);
  for (const [pc, v, name] of names) {
    m.poke(PAGE, BULK_LOAD);
    m.send([dt1([0x55], 0x10, [0x21, 0, 39], [pc]), ...T.sendTone(TONE.find((p) => p.key === 't36'), v, u8([...toneDefault(pc)]), ctx)]); m.settle();
    m.poke(0xd6b8, 0, 0); m.poke(PAGE, 0); // without the seconds of "Receiving..."
    for (let i = 0; i < 20 && m.shown().trim() !== name; i++) m.run(50000);
    assert.equal(m.shown().trim(), name, `${pc + 1}, variation ${v + 1}`);
  }
});

test('the demo unit answers and stores as the SC-33 does in Single mode', opts, async () => {
  const m = await unit(), sim = simulate();
  const both = (raw) => { const a = m.ask(raw).map(hexOf), b = (sim.handle(u8(raw)) ?? []).map(hexOf); assert.deepEqual(b, a, hexOf(raw)); return a.length; };
  const reads = [...def.fullDump.filter((s) => s.silentOk).map((s) => s.bytes(ctx)), def.probe.bytes(ctx), rq1([0x55], 0x10, [0x22, 5, 0], 0x82), rq1([0x55], 0x10, [0x20, 0, 9], 1), rq1([0x55], 0x10, [0x21, 0, 5], 3), rq1([0x55], 0x10, [0x24, 0, 0], 3), rq1([0x55], 0x10, [0x23, 0, 0], 0)];
  let answered = 0;
  for (const r of reads) answered += both(r);
  assert.ok(answered > 130, String(answered));
  for (const [hh, ps] of [[0x21, TONE], [0x23, DRUM]]) for (const p of ps) for (const v of [0, 1, 3, 0x40, 0x7f]) both(dt1([0x55], 0x10, [hh, 0, p.offset], [v]));
  both(dt1([0x55], 0x10, [0x22, 7, 3], [9, 9, 9, 9])); both(dt1([0x55], 0x10, [0x21, 0, 30], Array(10).fill(2))); both(dt1([0x55], 0x10, [0x23, 0, 8], [1, 1, 5, 5, 5, 5])); both(dt1([0x55], 0x10, [0x20, 0, 126], [1, 2, 0, 4]));
  for (const r of reads) both(r);
});

test('Multi mode: the effect and part values as its pages show them', opts, async () => {
  const m = await unit(0);
  m.send(GS.reset(ctx), 2000000);
  const EDIT = 1 << 17, PART = 1 << 18, EXIT = 1 << 21, FIRST_PART = 1 << 24;
  const squeeze = (x) => String(x).replace(/ /g, ''), gs = Object.fromEntries(GS.SYSTEM.map((p) => [p.key, p]));
  const part = (a) => GS.PARTS.find((p) => p.block === 1 && p.a === a && p.mid === 0x10);
  const system = obj('gsSystem'), parts = obj('gsParts');
  let n = 0;
  const page = (o, d, p, head, keeps) => { // keeps: 0 switches the part's effect off and its page goes on showing the last level
    for (const v of values(p).concat(p.options?.map(([x]) => x) ?? [])) {
      const before = squeeze(m.shown());
      m.send(o.sendParam(p, v, d, ctx), 100000);
      if (keeps && !v) { m.settle(); assert.equal(m.sram[72 + 112 + p.offset % 112], 0); assert.equal(squeeze(m.shown()), before); continue; }
      const want = squeeze(head + formatParam(p, v));
      for (let i = 0; i < 20 && squeeze(m.shown()) !== want; i++) m.run(50000);
      assert.equal(squeeze(m.shown()), want); n++;
    }
  };
  const d = system.init();
  for (const [key, head] of [['volume', 'M:Lev'], ['revMacro', 'M:REV'], ['revTime', 'M:REVTime'], ['revFb', 'M:RVDlyFB'], ['revLevel', 'M:REV Lev'], ['choDelay', 'M:CHO Dly'], ['choRate', 'M:CHORate'], ['choDepth', 'M:CHO Dep'], ['choFb', 'M:CHO FB'], ['choLevel', 'M:CHO Lev']]) { m.push(EDIT); page(system, d, gs[key], head); }
  m.push(EXIT); m.push(FIRST_PART);
  const q = parts.init();
  for (const [a, head] of [[0x19, 'Part:Lev'], [0x1c, 'Part:Pan'], [0x22, 'REV:Lev'], [0x21, 'CHO:Lev'], [0x16, 'P:K.Shift'], [0x02, 'Part:Ch']]) { m.push(PART); page(parts, q, part(a), head, a === 0x21 || a === 0x22); }
  assert.ok(n > 50, String(n));
});

test('changing mode over MIDI', opts, async () => {
  const m = await unit(0), sim = simulate();
  const send = (raw) => { m.send(raw, 2000000); sim.handle(u8(raw)); assert.equal(m.at(MULTI), sim.state.multi ? 1 : 0); };
  send(GS.reset(ctx));
  assert.equal(m.at(MULTI), 1, 'GS reset: Multi mode');
  send(dt1([0x42], 0x10, [0x40, 0, 4], [50]));
  send(GS.reset(ctx));
  assert.equal(m.sram[2], 127, 'a GS reset in Multi mode resets again');
  send(dt1([0x42], 0x10, [0x40, 0, 0x7f], [0x7f]));
  assert.equal(m.at(MULTI), 0, 'back to Single mode');
});
