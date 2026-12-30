// Jomox JazBase against its own OS 1.01, run in an emulator (tools/jomox/airbase.mjs): every value's text on the display,
// every controller, kits, stores, a restored memory, the panel's messages, the notes, the settings, the simulator.
// Skipped where the OS image and a started-up memory are not there (re/jomox).
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { firmware } from './helpers/firmware.js';
import def, { _test } from '../js/devices/defs/jomox-jazbase.js';
import * as P from '../js/devices/defs/jomox-jazbase-params.js';
import { ROM_NAMES } from '../js/devices/defs/jomox-airbase99-rom.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { step as nextSeed } from './helpers/random.js';

const RAM = new URL('../re/jomox/jazbase/factory-ram.bin', import.meta.url);
const emu = await import('../tools/jomox/airbase.mjs').catch(() => null);
const skip = !emu || !existsSync(emu.JAZBASE.file) || !existsSync(RAM);
const board = skip ? null : { image: readFileSync(emu.JAZBASE.file), mainLoop: emu.JAZBASE.mainLoop };
const { kit, global, stateOf } = _test;
const BUFFER = 0x70, SOUNDS = 63;
const factory = skip ? null : new Uint8Array(readFileSync(RAM));
// the ROM kits as a start-up copies them into Bank000: read here from the unit's memory, never kept in a tracked file
const romKit = (i) => P.kitFrom(factory, 0, i);
const start = (ram = factory) => { const u = new emu.AirBase({ ...board, ram }).boot(); u.idle(); u.takeTx(); return u; };
const memory = (u) => u.mem.slice(0x8020);
/** The unit's edit buffer; with every LFO still, so that no tune is moved by one. */
const buffer = (u) => Uint8Array.from([...u.cpu.ram[0].slice(BUFFER, BUFFER + SOUNDS), ...u.cpu.ram[1].slice(0x72, 0x77)]);
const newCtx = () => ({ channel: 0, data: {}, names: {} });
const bytes = (list) => list.flatMap((m) => Array.from(m));
const still = (d) => { d[76] = 0; d[78] = 0; return d; };
const key = (k) => kit.params.find((p) => p.key === k);
/** Status bytes and running status undone: [[status, a, b] ...]. */
let run = 0;
function messages(tx) { const out = []; for (let i = 0; i < tx.length;) { if (tx[i] & 0x80) run = tx[i++]; out.push([run, tx[i], tx[i + 1]]); i += 2; } return out; }
let seed = 11; const rnd = (n) => { seed = nextSeed(seed); return (seed >> 8) % n; };

// the unit's numbers of its parameters (the tables at 1F00 and 1F69), as its menus have them; -: Init
const MENU = {
  bd: [0, 'tune pitch decay harmonics pulse noise attack eq level velocity scale'], sd: [12, 'tune snappy decay detune noisetune level velocity'],
  lt: [20, 'tune decay level velocity'], ht: [26, 'tune decay level velocity'],
  hh: [32, 'tune chattack chpeak chdecay ohattack ohpeak ohdecay start sample reverse source cuthp cutlp reso level velocity'],
  cp: [50, 'tune attack peak decay start reverse sample level velocity'], rm: [60, 'tune attack peak decay start reverse sample level velocity'],
  cr: [70, 'tune attack peak decay start reverse sample level velocity'], rd: [80, 'tune attack peak decay start reverse sample level velocity'],
  lf: [90, 'wave1 dest1 int1 rate1 wave2 dest2 int2 rate2 sync1 sync2'],
};
const NUMBER = new Map(Object.entries(MENU).flatMap(([part, [from, list]]) => list.split(' ').map((k, i) => [`${part}.${k}`, from + i])));

test('every value shows the text the unit shows', { skip }, () => {
  const u = start(), d = still(romKit(0)); let checked = 0;
  for (const p of kit.params) {
    if (p.key.endsWith('.no') || p.key.endsWith('.protect')) continue;
    const n = NUMBER.get(p.key); assert.notEqual(n, undefined, p.key);
    const { min, max } = paramRange(p);
    const values = p.options ? p.options.map(([v]) => v) : [...new Set([min, 1, 7, 99, 100, 128, max - 1, max])].filter((v) => v >= min && v <= max);
    for (const v of values) {
      const e = Uint8Array.from(d); writeParam(e, p, v);
      u.cpu.ram[0].set(e.subarray(P.RECORD, 82), BUFFER); u.cpu.ram[1].set(e.subarray(82), 0x72); u.call(0x04db); // and into the LFOs, where the display reads LFO1
      const at = u.lcd.slice(); u.lcd.fill('#'); u.call(0x1f69, { w: n }); u.idle();
      const shown = u.lcd.filter((c) => c !== '#').join('').trim(); u.lcd = at;
      assert.equal(p.options ? shown : String(Number(shown)), formatParam(p, v).replace(/ \(.*/, ''), `${p.key} = ${v}`); checked++;
    }
  }
  assert.ok(checked > 500, `${checked}`);
});

test('every controller sets in the unit what the page holds', { skip }, () => {
  const u = start(), ctx = newCtx(); u.midi(bytes(P.select(ctx, 0, 0)));
  const d = still(romKit(0)); u.midi(bytes(P.controllers(ctx, d)));
  for (const p of kit.params.filter((x) => x.cc)) {
    const { min, max } = paramRange(p);
    const values = p.options ? p.options.map(([v]) => v) : [min, max, min + rnd(max - min + 1), min + rnd(max - min + 1)];
    if (/^lf\.int/.test(p.key)) values.push(0);
    for (const v of values) {
      const before = buffer(u); writeParam(d, p, v); u.midi(p.send(v, ctx, d));
      const e = new Uint8Array(P.SIZE); e.set(buffer(u), P.RECORD);
      const got = readParam(e, p); assert.ok(Math.abs(got - v) <= (!p.options && p.max > 63 ? 1 : 0), `${p.key} ${v}: ${got}`);
      const o = p.offset - P.RECORD;
      if (!/^lf\./.test(p.key)) before.forEach((b, i) => { if (i !== (p.key === 'hh.source' ? P.partOf('hh').at + 7 - P.RECORD : o)) assert.equal(buffer(u)[i], b, `${p.key} moves byte ${i}`); });
    }
  }
  // Send, as one run
  for (const n of [5, 40, 77]) {
    const k = still(romKit(n)); u.midi(bytes(P.controllers(ctx, k)));
    const e = new Uint8Array(P.SIZE); e.set(buffer(u), P.RECORD);
    for (const p of kit.params) if (p.cc && !p.dynamic?.(k, ctx)?.options) assert.ok(Math.abs(readParam(e, p) - readParam(k, p)) <= (p.max > 63 ? 1 : 0), `kit ${n} ${p.key}`);
  }
  assert.equal(u.cpu.lost, 0);
});

test('the ROM kits have the names in the list; Bank000 starts with their copies', { skip }, () => {
  const u = start(), ctx = newCtx();
  for (let i = 0; i < P.ROM_COUNT; i += 1) {
    u.midi(bytes(P.select(ctx, P.ROM, i))); const d = romKit(i);
    assert.match(u.line2, new RegExp(`KitNo${P.three(i)} BankROM`));
    assert.equal(Array.from(u.line1.slice(0, 8), (c) => (c.charCodeAt(0) < 127 ? c : ' ')).join('').trimEnd(), P.nameOf(d)); assert.equal(P.nameOf(d), ROM_NAMES[i]);
    // tunes and cuts may be moved by an LFO at this moment
    const moved = new Set([19, 28, 34, 37, 40, 49, 50, 52, 58, 64, 70]);
    buffer(u).forEach((b, k) => { if (!moved.has(k + P.RECORD)) assert.equal(b, d[k + P.RECORD], `kit ${i} byte ${k + P.RECORD}`); });
  }
});

test('reading, storing and choosing kits', { skip }, () => {
  const u = start(), ctx = newCtx(), st = stateOf(ctx);
  u.midi(P.ask(ctx)); u.idle(60000); const raw = Uint8Array.from(u.takeTx());
  assert.ok(P.isDump(raw)); assert.deepEqual(P.parse(raw).data.slice(0, -2), memory(u).slice(0, -2)); // the last two are the start-up test's sum
  _test.take(st, raw); assert.equal(kit.slots.names(0, ctx)[255], 'und weg!'); assert.equal(kit.slots.names(2, ctx)[9], 'Untitled');
  for (const [bank, i] of [[0, 200], [1, 3], [2, 255]]) {
    const d = P.kitFrom(st.mem, 0, 60); P.setName(d, `Kit ${bank}/${i}`); still(d);
    for (const p of kit.params) if (!p.key.endsWith('.no') && rnd(3)) { const { min, max } = paramRange(p); if (!/int/.test(p.key)) writeParam(d, p, p.options ? p.options[rnd(p.options.length)][0] : min + rnd(max - min + 1)); }
    ctx.data.kit = Uint8Array.from(d);
    const out = kit.slots.store(bank, i, ctx, d); for (const m of out) { u.midi(m); u.run(def.gapAfter(m) ? 20 : 5); }
    assert.equal(u.cpu.lost, 0); assert.deepEqual(memory(u).slice(0, P.SYSTEM), st.mem.slice(0, P.SYSTEM), 'the copy here is the unit\'s memory');
    assert.match(u.line2, new RegExp(`KitNo${P.three(i)} Bank${P.three(bank)}`)); assert.ok(u.line1.startsWith(P.nameOf(d)));
    assert.deepEqual([...buffer(u)], [...d.slice(P.RECORD)], 'loaded as stored');
  }
});

test('a ROM kit: CpyTo on the panel, turned down past 000, puts all of it into a user bank', { skip }, () => {
  const ram = factory.slice(); ram.fill(0x11, 0, 0x3f00);
  const u = start(ram); u.midi(bytes(P.select(newCtx(), P.ROM, 2))); u.press(1, 100); u.idle();
  for (let i = 0; i < 12 && !/CpyTo/.test(u.text); i++) { u.press(32, 100); u.idle(); }
  assert.match(u.text, /CpyTo/); for (let i = 0; i < 3; i++) { u.turn(-1); u.idle(); }
  assert.match(u.text, /CpyTo.*255/); u.press(8, 100); u.idle(3000); assert.match(u.text, /Are you sure\?NO/);
  u.turn(1); u.idle(); assert.match(u.text, /YES/); u.press(8, 100); u.idle(5000); assert.match(u.text, /stored/);
  const got = P.kitFrom(memory(u), 2, 255); assert.equal(P.nameOf(got), ROM_NAMES[2]); assert.deepEqual([...got.slice(P.RECORD)], [...romKit(2).slice(P.RECORD)]);
});

test('a saved memory goes back whole, block by block, and the settings stay', { skip }, () => {
  const u = start(), ctx = newCtx(); u.midi(bytes(P.select(ctx, 0, 0))); const own = memory(u).slice(P.SYSTEM, P.SYSTEM + 9), mem = new Uint8Array(P.MEMORY);
  for (let i = 0; i < P.START_AREA + 1280; i++) mem[i] = rnd(256);
  for (const m of def.rewriteOnSend(P.dumpOf(ctx, mem), ctx)) { u.midi(m, 3000); u.run(20); }
  assert.equal(u.cpu.lost, 0); const now = memory(u);
  assert.deepEqual(now.slice(0, 0x3f00), mem.slice(0, 0x3f00)); assert.deepEqual(now.slice(P.KIT_AREA, P.KIT_AREA + 768 * 19), mem.slice(P.KIT_AREA, P.KIT_AREA + 768 * 19));
  assert.deepEqual(now.slice(P.START_AREA, P.START_AREA + 1280), mem.slice(P.START_AREA, P.START_AREA + 1280));
  assert.deepEqual(now.slice(P.SYSTEM, P.SYSTEM + 9), own);
});

test('the unit\'s knobs and a kit chosen on it are followed', { skip }, () => {
  const u = start(), ctx = newCtx(); _test.take(stateOf(ctx), P.dumpOf(ctx, factory));
  u.midi(bytes(P.select(ctx, 0, 0))); const d0 = still(romKit(0)); u.midi(bytes(P.controllers(ctx, d0))); u.takeTx();
  u.reg(0, 0x31, u.reg(0, 0x31) | 0x10);
  let d = new Uint8Array(P.SIZE); d.set(buffer(u), P.RECORD); let sent = 0;
  for (const [k, n] of NUMBER) {
    if (/^lf\.int/.test(k)) continue; // an LFO that moves would move the tunes compared below
    u.reg(0, 0xf1, 0); u.reg(0, 0xd7, n); u.reg(0, 0x6a, 100); u.call(0x1f00); u.idle();
    stateOf(ctx).snap = null; // not a kit's run of controllers
    const tx = messages(u.takeTx()); if (key(k).cc && !/sync/.test(k)) assert.ok(tx.length, k); // the panel's L1Syn and L2Syn send nothing
    for (const m of tx) { sent++; d = kit.receive(m, d, ctx) ?? d; }
    const e = new Uint8Array(P.SIZE); e.set(buffer(u), P.RECORD);
    if (key(k).cc && !/sync/.test(k)) assert.ok(Math.abs(readParam(e, key(k)) - readParam(d, key(k))) <= (!key(k).options && key(k).max > 63 ? 1 : 0), k);
  }
  assert.ok(sent > 60, `${sent}`);
  // SnpSh: the run of controllers after a kit change on the panel
  for (const n of [9, 121, 201]) {
    u.midi(bytes(P.select(ctx, 0, n))); u.takeTx(); u.reg(0, 0x31, 0x20); u.reg(0, 0xd4, n); u.call(0x0c68); u.idle();
    const list = messages(u.takeTx()); assert.deepEqual(list.map((m) => m[1]), P.SNAPSHOT.map((s) => s.cc));
    const own = P.kitFrom(factory, 0, n); assert.deepEqual(list.map((m) => m[2]), P.snapshotOf(own), `kit ${n}`);
    let got = null; for (const m of list) got = kit.receive(m, d, ctx) ?? got; assert.equal(P.nameOf(got), P.nameOf(own)); u.reg(0, 0x31, 0);
  }
});

test('notes: which instrument each one plays', { skip }, () => {
  const u = start(), HIT = { 0x65f: 'bd', 0x6b8: 'sd', 0x70b: 'lt', 0x748: 'ht', 0x784: 'hh', 0x7d2: 'cp', 0x802: 'rm', 0x832: 'cr', 0x862: 'rd' };
  const step = u.cpu.step.bind(u.cpu); let hits = []; u.cpu.step = () => { if (HIT[u.cpu.pc]) hits.push(HIT[u.cpu.pc]); step(); };
  const plays = {}; for (let n = 0; n < 128; n++) { hits = []; u.midi([0x90, n, 100]); if (hits.length) plays[n] = hits.join(); }
  assert.deepEqual(plays, { 36: 'bd', 37: 'rm', 39: 'cp', 40: 'sd', 41: 'lt', 42: 'hh', 43: 'ht', 44: 'hh', 46: 'hh', 49: 'cr', 50: 'cr', 52: 'rd', 53: 'rd' });
  for (const m of kit.kit.maps(kit.init())[0].kit.notes) assert.equal(plays[m.note], kit.kit.param('kit', 'decay', m.note).section);
});

test('the simulator does what the unit does', { skip }, () => {
  const u = start(), sim = def.simulate(), ctx = newCtx(); sim.state.mem = factory.slice();
  const all = [...P.select(ctx, 0, 30), P.write(ctx, 9 * 30, Uint8Array.from([1, 2, 3])), [0xb0, 118, 9], ...P.select(ctx, 2, 130), P.write(ctx, P.KIT_AREA + 19 * 642, Uint8Array.from([65, 66])), P.write(ctx, P.SYSTEM, Uint8Array.from([0, 5, 5])), P.write({ channel: 4 }, 0, Uint8Array.from([7])), ...P.select(ctx, 0, 1), [0xb0, 62, 33], [0xb0, 107, 0x50], [0xb1, 100, 3], [0xb0, 16, 77]];
  for (const m of all) { u.midi(m); sim.handle(m); }
  assert.deepEqual(sim.state.mem.slice(0, P.SYSTEM + 7), memory(u).slice(0, P.SYSTEM + 7)); assert.equal(sim.handle(P.ask(ctx))[0].length, 65478);
  sim.state.edit.slice(P.RECORD).forEach((v, i) => { if (i) assert.equal(v, buffer(u)[i], `byte ${i}`); });
});

test('the pauses are long enough with SnpSh on, when a kit change makes the unit deaf', { skip }, () => {
  const u = start(), ctx = newCtx(); _test.take(stateOf(ctx), P.dumpOf(ctx, factory)); u.reg(0, 0x31, u.reg(0, 0x31) | 0x30);
  // as the client sends: each message at the speed of the wire, then the longer of the two pauses, whatever the unit does
  const play = (m) => { u.cpu.midi(Array.from(m)); u.run(m.length * 0.32 + Math.max(def.minGap, def.gapAfter(m))); };
  const d = still(romKit(33)); P.setName(d, 'Paced'); writeParam(d, key('sd.tune'), 11); writeParam(d, key('cr.level'), 99);
  for (const at of [70, 71]) for (const m of kit.slots.store(1, at, ctx, d)) play(m);
  play([0xb0, 100, 5]); u.idle();
  assert.equal(u.cpu.lost, 0); assert.deepEqual(P.kitFrom(memory(u), 1, 71), P.kitFrom(stateOf(ctx).mem, 1, 71)); assert.equal(P.nameOf(P.kitFrom(memory(u), 1, 70)), 'Paced');
  assert.match(u.line2, /KitNo071 Bank001/); assert.equal(buffer(u)[0], 10);
});

test('sample starts are kept by sound number for all banks: a ROM kit plays with the ones in the user memory', { skip }, () => {
  const ram = factory.slice(); P.PARTS.filter((p) => p.startAt).forEach((p, k) => { ram[p.startBase + 7] = 40 + k; });
  const u = start(ram), ctx = newCtx(); u.midi(bytes(P.select(ctx, P.ROM, 7))); assert.deepEqual([...buffer(u).slice(63)], [40, 41, 42, 43, 44]);
  u.midi(bytes(P.select(ctx, 0, 7))); assert.deepEqual([...buffer(u).slice(63)], [40, 41, 42, 43, 44]);
});

const files = firmware('Jomox/AirBase 99/AirBase99_HexBinaries.zip');
test('ROM kits from the firmware file are the ones the unit plays', { skip: skip || !files }, async () => {
  const { fw, romKit: own } = _test, u = start(), ctx = newCtx(), st = stateOf(ctx); fw.use(await fw.read(files));
  try {
    for (let i = 0; i < P.ROM_COUNT; i++) {
      u.midi(bytes(P.select(ctx, P.ROM, i))); const d = own(st, i), moved = new Set([19, 28, 34, 37, 40, 49, 50, 52, 58, 64, 70]); // moved by an LFO
      buffer(u).forEach((b, k) => { if (k < SOUNDS && !moved.has(k + P.RECORD)) assert.equal(b, d[k + P.RECORD], `kit ${i} byte ${k + P.RECORD}`); });
    }
  } finally { fw.use(null); }
});
