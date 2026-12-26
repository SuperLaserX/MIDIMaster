// Roland VariOS-8 1.20 and VariOS 303 1.20: the editors' messages, tables and texts against the programs' own code.
//
// tools/roland/varios/unit.mjs runs each program's image on an SH-4 core: its start-up code, then its SysEx parser for
// every message, its replies taken where it hands them to MIDI OUT. Expected values are the program's: its answers, the
// packed patch it keeps, its display routine. Not in the emulator: the flash drive (selecting a patch loads nothing, a
// store writes no file). Skipped without the images (tools/ and re/ are not in the repository).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import eight from '../js/devices/defs/roland-varios8.js';
import three from '../js/devices/defs/roland-varios303.js';
import { MODEL, NOT_READ, slotNo } from '../js/devices/defs/roland-varios.js';
import { parseDt1, rq1, dt1, addrToInt, intToAddr } from '../js/core/midi/roland.js';
import { paramRange, writeParam } from '../js/core/model/memmap.js';
import { headerCheck } from './helpers/roland-header-check.js';

const TOOL = new URL('../tools/roland/varios/unit.mjs', import.meta.url);
const tool = fs.existsSync(TOOL) ? await import(TOOL.href) : {};
const skip = !tool.haveImages && 'needs the program images (re/roland/varios) and tools/roland/varios';
const ctx = { deviceId: 0x10 }, TEMP = addrToInt([0x10, 0, 0, 0]);
const units = {};
const unit = (k) => (units[k] ??= new tool.Unit(k));
const KINDS = [['8', eight], ['3', three]];
const list = (x) => (typeof x[0] === 'number' ? [x] : x);
const tell = (u, msgs) => list(msgs).flatMap((m) => (m.length ? u.send(Uint8Array.from(m)) : []));
let seed = 7;
const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };

/** The temporary (or a user) patch as the program answers it, in the editor's layout. */
function ask(u, def, base = TEMP) {
  const { lay } = def._test, d = new Uint8Array(lay.size);
  for (const p of lay.parts) {
    const out = tell(u, rq1(MODEL, 0x10, intToAddr(base + p.id * 128), p.size));
    assert.equal(out.length, 1, `block ${p.id}: one answer`);
    const got = parseDt1(out[0], MODEL);
    assert.ok(got.ok); assert.equal(got.data.length, p.size);
    d.set(got.data, p.offset);
  }
  return d;
}
/** Any patch: every value in its range. */
function mixed(def) {
  const patch = def.objects[1], d = patch.init();
  for (const p of patch.params) { const { min, max } = paramRange(p); writeParam(d, p, min + rnd(max - min + 1)); }
  return d;
}
const expected = (def, d) => { const w = def._test.quantise(d); if (def._test.lay.unread !== undefined) w[def._test.lay.unread] = 0; return w; };

for (const [k, def] of KINDS) {
  const name = k === '8' ? 'VariOS-8' : 'VariOS 303';
  const [setup, patch] = def.objects;

  test(`${name}: every parameter, sent on its own, is answered as the editor expects`, { skip }, () => {
    const u = unit(k), { lay } = def._test;
    const base = patch.init();
    tell(u, patch.sendAll.build(base, ctx));
    let n = 0;
    for (const p of patch.params) {
      if (/^p[2-6]/.test(p.key) && rnd(8)) continue; // patterns 2-6: a sample here, all in whole patches
      const { min, max } = paramRange(p), values = max - min < 6 ? Array.from({ length: max - min + 1 }, (_, i) => min + i) : [min, max, min + rnd(max - min), min + rnd(max - min)];
      for (const v of values) {
        const d = Uint8Array.from(base);
        writeParam(d, p, v);
        tell(u, p.send(v, ctx, d));
        const want = expected(def, d), len = p.nibbles || 1, addr = intToAddr(TEMP + p.block * 128 + p.at);
        const got = parseDt1(tell(u, rq1(MODEL, 0x10, addr, len))[0], MODEL).data;
        assert.deepEqual([...got], [...want.slice(p.offset, p.offset + len)], `${p.key} = ${v}`);
        n++;
      }
      tell(u, p.send(p.def, ctx, base));
    }
    assert.deepEqual([...ask(u, def)], [...expected(def, base)], 'and nothing else changed');
    assert.ok(n > 400, `${n} values`);
  });

  /** What the program answers for the parts of a user patch that the editor asks for. */
  const askUser = (u, n) => def._test.safe.flatMap(([block, at, count]) => {
    const out = tell(u, rq1(MODEL, 0x10, [0x20, n, block, at], count)), got = parseDt1(out[0], MODEL);
    assert.ok(out.length === 1 && got?.ok && got.data.length === count, `user patch ${n}, block ${block}`);
    return [...got.data];
  });
  const safeOf = (d) => def._test.safe.flatMap(([block, at, count]) => { const o = def._test.lay.part(block).offset + at; return [...d.slice(o, o + count)]; });
  // the packed user patches in the program's memory
  const USERS = k === '8' ? 0x8c6e4d60 : 0x8c6e3c00, STRIDE = 0x146c;
  // byte 0 of a patch marks it as changed
  const held = (u, n) => Buffer.from(u.m.bytes(USERS + n * STRIDE + 1, 5227));

  test(`${name}: whole patches: sent, read back, stored; a send touches the temporary patch only`, { skip }, () => {
    const u = unit(k), sim = def.simulate();
    for (let i = 0; i < 12; i++) {
      const d = mixed(def), slot = rnd(128), memory = () => Buffer.from(u.m.bytes(USERS, 128 * STRIDE)), was = memory();
      tell(u, patch.sendAll.build(d, ctx));
      const got = ask(u, def);
      assert.deepEqual([...got], [...expected(def, d)]);
      assert.ok(memory().equals(was), 'a send leaves the user patches alone');
      const again = patch.fromSyx(list(patch.sendAll.build(got, ctx)).map((m) => Uint8Array.from(m)));
      tell(u, patch.sendAll.build(again, ctx));
      assert.deepEqual(ask(u, def), got, 'what the program answers stays the same when it is sent back');
      tell(u, patch.slots.store(0, slot, ctx, d));
      const packed = Buffer.from(u.packed.slice(1)), now = memory();
      assert.ok(held(u, slot).equals(packed), `user patch ${slotNo(slot)} is the temporary patch, byte for byte`);
      was.copy(now, slot * STRIDE, slot * STRIDE, (slot + 1) * STRIDE);
      assert.ok(now.equals(was), 'no other patch changed');
      assert.deepEqual(askUser(u, slot), safeOf(def._test.keptBy(d)), 'the check after a store');
      if (k === '3') assert.equal(ask(u, def)[0x12], Math.min(1, d[0x12]), 'a store stops the pattern');
      // demo mode answers the same
      for (const m of patch.slots.store(0, slot, ctx, d)) sim.handle(Uint8Array.from(m));
      const asks = [...def._test.lay.parts.map((p) => rq1(MODEL, 0x10, [0x10, 0, p.id, 0], p.size)), ...def._test.safe.map(([b, at, n]) => rq1(MODEL, 0x10, [0x20, slot, b, at], n))];
      for (const m of asks.map((x) => Uint8Array.from(x))) assert.deepEqual(sim.handle(m).map((x) => [...x]), u.send(m).map((x) => [...x]));
    }
  });

  test(`${name}: the fault at 20 nn, for which the editor never writes there and reads only the right parts`, { skip }, () => {
    const u = unit(k), d = mixed(def);
    tell(u, patch.slots.store(0, 20, ctx, d));
    const safe = new Set(def._test.safe.flatMap(([b, a, n]) => Array.from({ length: n }, (_, i) => `${b}.${a + i}`)));
    let wrong = 0;
    const want = def._test.keptBy(d);
    for (const p of def._test.lay.parts) for (let i = 0; i < p.size; i++) {
      const got = tell(u, rq1(MODEL, 0x10, [0x20, 20, p.id, i], 1))[0], right = got[10] === want[p.offset + i];
      if (safe.has(`${p.id}.${i}`)) assert.ok(right, `${p.id}.${i}`); else if (!right) wrong++;
    }
    assert.ok(wrong > 10, `${wrong} values answered wrong at 20 nn`);
    // the same patch written to 20 nn: it is not what the patch then holds, and other patches change
    const all = Buffer.from(u.m.bytes(USERS, 128 * STRIDE));
    tell(u, patch.sendAll.build(patch.init(), ctx));
    tell(u, def._test.write(patch.init(), 0x10, addrToInt([0x20, 20, 0, 0])));
    assert.ok(!held(u, 20).equals(Buffer.from(u.packed.slice(1))));
    const now = Buffer.from(u.m.bytes(USERS, 128 * STRIDE));
    all.copy(now, 20 * STRIDE, 20 * STRIDE, 21 * STRIDE);
    assert.ok(!now.equals(all), 'a DT1 to one user patch changes others');
    for (const m of [...patch.slots.store(0, 5, ctx, d), ...list(patch.sendAll.build(d, ctx))]) assert.notEqual(m[6], 0x20);
  });

  test(`${name}: Roland's patch files read as the program holds them`, { skip }, () => {
    const u = unit(k), files = u.files(), { lay } = def._test, other = k === '8' ? three : eight;
    if (!files.length) return;
    assert.equal(files.length, 128);
    for (const [file, bytes] of files) {
      const d = def._test.readP00(bytes);
      assert.ok(d, file);
      assert.equal(other._test.readP00(bytes), null, 'not a patch of the other program');
      assert.equal(patch.name(d).replace(/[^\w]/g, ''), file.slice(4, -4).replace(/[^\w]|_/g, ''), file);
      u.packed = bytes.slice(32);
      const got = ask(u, def);
      if (lay.unread !== undefined) { // the filter type: a DT1 of the type read from the file leaves the packed patch as it is
        assert.ok(d[lay.unread] !== NOT_READ, file);
        const p = patch.params.find((x) => x.key === 'slope'), was = u.packed;
        tell(u, p.send(d[lay.unread], ctx, d));
        assert.deepEqual(u.packed, was, `${file}: filter type`);
        got[lay.unread] = d[lay.unread];
      }
      assert.deepEqual([...d], [...got], file);
      for (const p of patch.params) { const { min, max } = paramRange(p), v = p.nibbles ? d[p.offset] * 16 + d[p.offset + 1] : d[p.offset]; assert.ok(v >= min && v <= max, `${file}: ${p.key} ${v}`); }
    }
  });

  test(`${name}: the setup, and what is not answered`, { skip }, () => {
    const u = unit(k), sim = def.simulate();
    const both = (m) => { const b = Uint8Array.from(m), a = u.send(b).map((x) => [...x]); assert.deepEqual((sim.handle(b) || []).map((x) => [...x]), a, `demo mode: ${[...b].map((x) => x.toString(16)).join(' ')}`); return a; };
    for (let i = 0; i < 60; i++) {
      const d = setup.init();
      for (const p of setup.params) { const { min, max } = paramRange(p); writeParam(d, p, min + rnd(max - min + 1)); }
      for (const p of setup.params) both(p.send(0, ctx, d));
      assert.deepEqual(parseDt1(both(rq1(MODEL, 0x10, [1, 0, 0, 0], 9))[0], MODEL).data, Array.from(d));
    }
    // out of range: limited the same way
    both(dt1(MODEL, 0x10, [1, 0, 0, 0], [87, 0, 5, 15, 15, 15, 15, 9, 99])); both(rq1(MODEL, 0x10, [1, 0, 0, 0], 9));
    both(dt1(MODEL, 0x10, [1, 0, 0, 0], [87, 0, 5, 0, 0, 0, 0, 0, 0])); both(rq1(MODEL, 0x10, [1, 0, 0, 0], 9));
    both(rq1(MODEL, 0x10, [1, 0, 0, 2], 3)); both([0xf0, 0x7e, 0x10, 6, 1, 0xf7]); both([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]); both([0xf0, 0x7e, 0x11, 6, 1, 0xf7]);
    const reply = both([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0];
    assert.match(def.describeIdentity(Uint8Array.from(reply)), /VariOS/);
    both(rq1([0, 0x53], 0x10, [0x10, 0, 0, 0], 4)); // the V-Synth's own model: silent
    const foreign = k === '8' ? 0x10 : 0x00;
    assert.deepEqual(both(rq1(MODEL, 0x10, [0x10, 0, foreign, 0], 12)), [], 'the other program\'s blocks: silent, so a scan tells the two apart');
  });
}

test('VariOS: the store command takes only bank 87 / 0, whole', { skip }, () => {
  for (const [k, def] of KINDS) {
    const u = unit(k), patch = def.objects[1], block = def._test.lay.parts[0], name = () => String.fromCharCode(...parseDt1(tell(u, rq1(MODEL, 0x10, [0x20, 9, block.id, 0], 12))[0], MODEL).data);
    const named = (t) => def._test.setName(mixed(def), t);
    tell(u, patch.slots.store(0, 9, ctx, named('FIRST')));
    assert.equal(name(), 'FIRST       ');
    tell(u, patch.sendAll.build(named('SECOND'), ctx));
    for (const body of [[87, 1, 9], [0, 0, 9], [87, 0]]) { tell(u, dt1(MODEL, 0x10, [0x7f, 0, 0, 0], body)); assert.equal(name(), 'FIRST       '); }
    tell(u, dt1(MODEL, 0x10, [0x7f, 0, 0, 0], [87, 0, 9]));
    assert.equal(name(), 'SECOND      ');
  }
});

test('VariOS: the editors show values as the programs do', { skip }, () => {
  // [key, parameter id of the program's display routine] (the KEYBOARD MULTI / BASS MULTI, chorus, reverb and delay types)
  const IDS = {
    8: { ringFreq: 1706, ringBal: 1707, eqLowF: 1708, eqLowG: 1709, eqMidF: 1710, eqMidG: 1712, eqHighF: 1713, eqHighG: 1714, psGrade: 1715, psCoarse: 1716, psFine: 1717, psBal: 1718, phManual: 1719, phRate: 1720, phDepth: 1721, phReso: 1722, phMix: 1723, dlyFb: 1725, dlyLow: 1727, dlyHigh: 1729, dlyLevel: 1730, choPre: 1825, choRate: 1828, choDepth: 1829, choFb: 1830, choType: 1831, revLow: 1906, revHigh: 1907, revPre: 1909, revDensity: 1910, revSize: 1911, revLowDamp: 1915, revHighDamp: 1917, revPost: 1918, revChorus: 1920 },
    3: { compOn: 1654, compThres: 1655, compAttack: 1656, compRelease: 1657, compRatio: 1658, compGain: 1659, distOn: 1660, distMode: 1661, drive: 1662, eqLowF: 1666, eqLowG: 1667, eqMidF: 1668, eqMidG: 1670, eqHighF: 1671, eqHighG: 1672, choMode: 1673, choRate: 1674, choDepth: 1675, choFb: 1678, choLevel: 1681, dlyFb: 2020, dlyBal: 2025 },
  };
  const DELAY = { 8: 1724, 3: 2017 };
  for (const [k, def] of KINDS) {
    const u = unit(k), by = new Map(def.objects[1].params.map((p) => [p.key, p]));
    const shown = (p, v) => (p.options ? p.options.find(([x]) => x === v)[1] : p.format ? p.format(v) : String(v));
    const bare = (s) => String(s).trim().replace(/ ?(Hz|dB|%|ms|m|s)$/, '').replace(/^0(\d)/, '$1');
    let n = 0;
    for (const [key, id] of Object.entries(IDS[k])) {
      const p = by.get(key), { min, max } = paramRange(p);
      for (let v = min; v <= max; v++) { assert.equal(bare(shown(p, v)), bare(u.show(id, v)), `${key} ${v}`); n++; }
    }
    // the delay time: the program's text is half the time (its manual and the V-Synth GT: 0-1300 ms)
    for (let v = 0; v <= 105; v++) assert.equal(parseInt(by.get('dlyTime').format(v), 10), 2 * Number(u.show(DELAY[k], v)));
    assert.ok(n > 1000, `${n} texts`);
  }
});

// both programs take a message for any Device ID and with any sum: they only see that each byte is below 80
test('VariOS: a whole message for another model or maker changes nothing and gets no answer', { skip }, async () => {
  const lax = ['a request with another device ID', 'a write with another device ID', 'a request with a wrong checksum', 'a write with a wrong checksum'];
  for (const [k, def] of KINDS) await headerCheck({ model: MODEL, obj: def.objects[1], ctx: { ...ctx, data: {} }, lax, send: (m) => unit(k).send(Uint8Array.from(m)) });
});
