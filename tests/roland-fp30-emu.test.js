// Roland FP-30: the editor against the unit's own OS (tools/roland/fp30): what it sends goes in at the USB port, the unit's memory and its
// answers are compared. Skipped without its OS image or tools/. About two minutes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def, { _test as T } from '../js/devices/defs/roland-fp30.js';
import { EFFECTS } from '../js/devices/defs/roland-fp30-data.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { partOfBlock } from '../js/devices/defs/roland-gs.js';
import { wrongHeaders } from './helpers/roland-header.js';

const TOOL = new URL('../tools/roland/fp30/usb.mjs', import.meta.url), BOOT = new URL('../re/roland/sn/fp30-boot.bin', import.meta.url);
const tool = existsSync(TOOL) && existsSync(BOOT) ? await import(TOOL) : null, opts = tool ? {} : { skip: 'the FP-30 OS image or tools/ are not here' };
const { GS } = T, ctx = { deviceId: 0x10 }, list = (x) => (typeof x[0] === 'number' ? [x] : x), hex = (x) => Buffer.from(x).toString('hex');
const obj = (key) => def.objects.find((o) => o.key === key);
let seed = 11; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const some = (p, d) => { const x = { ...p, ...(p.dynamic?.(d) ?? {}) }; return x.options ? x.options[rnd(x.options.length)][0] : x.min + rnd(x.max - x.min + 1); };
const FAST = 2e5, AFTER = 2e7; // cycles of silence after a message: the next one comes at once; all is done (a tenth of a second)

// where the OS keeps its GS settings
const PART = 0x0c91e9b0, PART_BYTES = 0xac, SYS = { 0: 0x0c91e64e, 4: 0x0c91e650, 5: 0x0c91e651, 6: 0x0c91e652 }, DRUM_MAPS = [0x0c92860c, 0x0c9276e8], EFFECT = 0x0c91e1a9;
const DRUM_AT = [1, 0, 2, 3, 4, 5, 7, 7]; // tables of 128: level, pitch, group, pan, reverb, chorus, delay, switches
const SINGLE = { 2: 0x0a, 0x13: 0x0e, 0x14: 0x0f, 0x15: 0x10, 0x16: 0x11, 0x19: 0x13, 0x1a: 0x14, 0x1b: 0x15, 0x1c: 0x16, 0x1d: 0x17, 0x1e: 0x18, 0x1f: 0x19, 0x20: 0x1a, 0x21: 0x1b, 0x22: 0x1c };
function unit() {
  const u = tool.unit(), r8 = (a) => u.c.r8(a) & 255, many = (a, n) => Array.from({ length: n }, (_, i) => r8(a + i));
  let waiting = 0; // messages it may not have worked through yet
  const send = (msgs, after = AFTER) => { const all = list(msgs), out = []; if (after !== FAST) waiting += all.length; all.forEach((m, i) => out.push(...u.send(Array.from(m), i < all.length - 1 || after === FAST ? Math.max(FAST, def.gapAfter(m) * 2e5) : after + 1e6 * waiting, 1e9)));
    if (after !== FAST) out.push(...u.send([0xfe], AFTER)); // (the board's port sometimes wakes the OS for a message only when the next one comes)
    waiting = after === FAST ? waiting + all.length : 0; return out.map((m) => Uint8Array.from(m)); };
  const partWire = (b, mid, a) => {
    const at = PART + PART_BYTES * partOfBlock(b);
    if (mid === 0x20) return [r8(at + 0x35 + 11 * (a >> 4) + (a & 15))];
    if (a === 0) return many(at + 8, 2);
    if (a >= 3 && a <= 0x12) return [((r8(at + 0x0c) << 8 | r8(at + 0x0d)) >> (0x12 - a)) & 1];
    if (a === 0x17) return [r8(at + 0x12) >> 4, r8(at + 0x12) & 15];
    if (a === 0x23 || a === 0x24) return [r8(at + 0x1d) >> (a === 0x23 ? 7 : 6) & 1];
    if (a >= 0x30 && a < 0x38) return [r8(at + 0x21 + a - 0x30)];
    return a >= 0x40 ? many(at + 0x29, 12) : [r8(at + SINGLE[a])];
  };
  const sysWire = ([, mm, ll], n) => (mm === 0 ? (ll ? [r8(SYS[ll])] : many(SYS[0], 2).flatMap((x) => [x >> 4, x & 15])) : ll === 0x10 ? many(0x0c91e552, 16) : many(0x0c91e562 + ll - 0x30 - (ll > 0x37 ? 1 : 0), n));
  const drumWire = (m, k, n) => { const v = r8(DRUM_MAPS[m] + 128 * DRUM_AT[k] + n); return k < 6 ? v : v >> (k === 6 ? 0 : 4) & 1; };
  /** The unit's memory against the data of a page. */
  function same(key, d, what) {
    const bad = [], check = (p, got, want) => { if (hex(got) !== hex(want)) bad.push(`${p.key} ${p.label}: unit ${hex(got)} editor ${hex(want)}`); };
    if (key === 'gsParts') for (const p of GS.PARTS) { if (p.wire && !p.hidden) check(p, partWire(p.block, p.mid, p.a), p.wire.get(d)); }
    if (key === 'gsSystem') for (const p of GS.SYSTEM) if (p.wire && !p.hidden) check(p, sysWire(p.wire.addr, p.wire.len), p.wire.get(d));
    if (key === 'gsDrums') for (const p of GS.DRUMS) if (p.wire) check(p, [drumWire(p.map, p.k, p.note)], p.wire.get(d));
    if (key === 'gsEffect') {
      const x = many(EFFECT, 29); check({ key, label: 'effect' }, x, [...d.subarray(0, 2), ...d.subarray(3, 0x19), 0, ...d.subarray(0x1b, 0x1f)]);
      for (let b = 0; b < 16; b++) check({ key, label: `part of block ${b}` }, many(PART + PART_BYTES * partOfBlock(b) + 0x94, 2), d[32 + b] ? d.subarray(0, 2) : [0, 0]);
    }
    assert.deepEqual(bad.slice(0, 8), [], `${key} ${what}`);
  }
  send([[0xfe]], 2e8); send(GS.reset(ctx), 6e7);
  return { u, send, same, r8, many };
}

test('GS: starting values, single settings and whole sends land in the unit\'s memory', opts, () => {
  const { send, same } = unit(), now = Object.fromEntries(def.objects.map((o) => [o.key, o.init()])), KEYS = ['gsSystem', 'gsParts', 'gsDrums', 'gsEffect'];
  for (const k of KEYS) same(k, now[k], 'after a GS reset');
  for (const [key, use] of [['gsSystem', () => true], ['gsParts', (p) => [0, 1, 10].includes(p.block)], ['gsDrums', (p) => (p.note * 5 + p.k) % 23 === 0], ['gsEffect', () => true]]) {
    const o = obj(key), d = now[key];
    for (const p of o.params) {
      if (p.readOnly || !use(p) || ['Tone', 'Drum part'].includes(p.label) || p.dynamic?.(d).hidden || p.group === 'Voice reserve') continue;
      const v = some(p, d); writeParam(d, p, v); send(p.send ? p.send(v, ctx, d) : o.sendParam(p, v, d, ctx), FAST); p.after?.(d, v, ctx);
    }
    send([[0xfe]]); same(key, d, 'one by one');
  }
  for (const key of KEYS) {
    const o = obj(key), d = o.init();
    for (const p of o.params) if (!p.readOnly && p.group !== 'Voice reserve' && !['Tone', 'Drum part'].includes(p.label) && !p.dynamic?.(d).hidden) { const v = some(p, d); writeParam(d, p, v); p.after?.(d, v, ctx); }
    if (key === 'gsSystem') for (let b = 0; b < 16; b++) d[0x18 + b] = 8;
    if (key === 'gsParts') for (let b = 0; b < 16; b++) if (b && b !== 5) { d[b * 112] = 0; d[b * 112 + 1] = rnd(120); }
    send(o.sendAll.build(d, ctx)); same(key, d, 'whole send'); now[key] = d;
  }
  // a GS reset sets the three pages back and leaves the insertion effect as it is
  send(T.resetMessages(ctx), 6e7); for (const k of KEYS.slice(0, 3)) same(k, obj(k).init(), 'after another GS reset'); same('gsEffect', now.gsEffect, 'after a GS reset');
  // a kit brings its own values into the map
  for (const pc of [8, 25, 56]) { const d = obj('gsDrums').init(); send(obj('gsParts').sendParam(GS.PARTS.find((p) => !p.block && !p.a && p.mid === 0x10), pc, obj('gsParts').init(), ctx), 4e7); d.set(GS.kitValues(pc)); same('gsDrums', d, `kit ${pc}`); }
});

test('a tone of the list plays its own voice after another bank number, and every effect starts with the editor\'s values', opts, () => {
  const { send, r8, u, many } = unit(), LSB = PART + PART_BYTES + 0x82, tone = GS.PARTS.find((p) => p.block === 1 && !p.a && p.mid === 0x10);
  const bright = () => { send([[0xb0, 0, 24], [0xb0, 32, 119], [0xc0, 48]], 4e7); assert.equal(r8(LSB), 119); };
  bright(); send(obj('gsParts').sendParam(tone, 48, obj('gsParts').init(), ctx), 4e7); assert.deepEqual([r8(LSB), ...many(PART + PART_BYTES + 8, 2)], [0, 0, 48]);
  bright(); send(T.partsMessages(obj('gsParts').init()), 4e7); assert.equal(r8(LSB), 0);
  for (const e of EFFECTS) { send([[0xf0, 0x41, 0x10, 0x42, 0x12, 0x40, 3, 0, ...e.type, (128 - (0x43 + e.type[0] + e.type[1]) % 128) % 128, 0xf7]], 3e7); assert.equal(hex(many(EFFECT, 22)), hex([...e.type, ...e.start]), e.name); }
  assert.ok(u);
});

test('piano page: reads, every setting, commands, reports and a whole send', opts, () => {
  const { send } = unit(), o = obj('piano'), P = (k) => o.params.find((p) => p.key === k), apply = (d, msgs) => msgs.reduce((x, m) => o.receive(m, x, ctx) ?? x, d);
  const read = (d = o.init()) => [T.ask(2, 0, 36), T.ask(1, 0, 17), T.ask(3, 0, 12)].reduce((x, m) => { let got = []; for (let i = 0; i < 4 && !got.length; i++) got = send(m, 4e7); assert.ok(got.length, 'no answer'); return apply(x, got); }, d);
  send(T.own(2, 0x13, [33])); assert.notEqual(read()[0x13], 33, 'nothing is taken before the connection');
  send(T.CONNECT); let d = read(); assert.equal(hex(d.subarray(0, 32)), hex(o.init().subarray(0, 32)), 'starting values');
  const who = send([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0]; assert.deepEqual([...who.slice(4, 10)], [2, 0x41, ...def.identity.family, ...def.identity.model]);
  const COMMANDS = ['playAll', 'playing', 'accompaniment', 'leftPart', 'rightPart', 'metronome'];
  for (let round = 0; round < 2; round++) for (const p of o.params) {
    if (p.readOnly || COMMANDS.includes(p.key) || p.dynamic?.(d).readOnly) continue;
    const v = some(p, d); writeParam(d, p, v); p.after?.(d, v, ctx); d = apply(d, send(p.send(v, ctx, d), 3e7)); const now = read(); assert.equal(readParam(now, p), v, `${p.key} ${v}`); if (p.key === 'song') d = now;
  }
  const again = read(); assert.equal(hex(again.subarray(0, 36)), hex(d.subarray(0, 36)), 'nothing else moved');
  for (const key of COMMANDS) { // each turns over, and the unit says so
    const p = P(key), before = readParam(read(), p); if (before > 1 || key === 'playAll') continue;
    const got = apply(read(), send(p.send(1 - before, ctx, d), 4e7)); assert.equal(readParam(got, p), 1 - before, key); send(p.send(before, ctx, d), 4e7); assert.equal(readParam(read(), p), before, `${key} back`);
  }
  for (let round = 0; round < 3; round++) {
    const x = o.init(); x[0] = [0, 3, 2][round]; P('mode').after(x); for (const p of o.params) if (!p.readOnly && p.key !== 'mode' && !COMMANDS.includes(p.key) && !p.dynamic?.(x).readOnly) { const v = some(p, x); writeParam(x, p, v); p.after?.(x, v, ctx); }
    send(o.sendAll.build(x), 4e7); const got = read(); for (const p of o.params) if (!p.readOnly && !COMMANDS.includes(p.key)) assert.equal(readParam(got, p), readParam(x, p), `whole send ${round}: ${p.key}`);
  }
  // messages of a wrong header
  send(T.own(2, 0x13, [20])); for (const [what, m] of wrongHeaders(T.own(2, 0x13, [21]), T.MODEL)) { send(m); assert.equal(read()[0x13], 20, what); } send(T.own(2, 0x13, [21])); assert.equal(read()[0x13], 21);
});

test('GS messages of a wrong header: it takes a wrong checksum, nothing else', opts, () => {
  const { send, r8 } = unit(), level = PART + PART_BYTES + 0x13, [good] = list(GS.sendParam(GS.PARTS.find((p) => p.block === 1 && p.a === 0x19), 33, obj('gsParts').init(), ctx));
  for (const [what, m] of wrongHeaders(good, [0x42])) { send(m); assert.equal(r8(level), /checksum/.test(what) ? 33 : 100, what); }
});
