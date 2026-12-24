// The EVS-1 editor against the unit's own OS 1.4 run in an emulator (tools/evolution/evs1_board.mjs): its messages, its
// dumps, and what each value does to the sound chip. Skipped without the emulator (tools/) or the firmware (re/).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import def, { initSound, initGroup, tidySend } from '../js/devices/defs/evolution-evs1.js';
import * as X from '../js/devices/defs/evolution-evs1-protocol.js';
import { ALGORITHMS, PRESET_NAMES, RATE_STEPS, TICK } from '../js/devices/defs/evolution-evs1-data.js';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';

const BOARD = new URL('../tools/evolution/evs1_board.mjs', import.meta.url);
const ROM = new URL('../re/tmp/erica-linn/evs1/fw14/EVS1-IC4-OS-v1.4.BIN', import.meta.url);
const skip = existsSync(BOARD) && existsSync(ROM) ? false : 'emulator or firmware not present';
const { Evs1 } = skip ? {} : await import(BOARD.href);
const rom = skip ? null : readFileSync(ROM);
const { D, U, TYPE } = X;
const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const list = (m) => (!m?.length ? [] : Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);
const obj = (k) => def.objects.find((o) => o.key === k);
const s8 = (b) => (b & 128 ? b - 256 : b);

/** The unit behind the editor's own api: requests answered by the OS, pauses as gapAfter says. */
function unit() {
  const m = new Evs1({ rom }).boot();
  const ctx = { channel: 0, deviceId: 0, data: {}, names: {}, loaded: new Set() };
  const send = (msgs) => { const from = m.out.length; for (const b of list(msgs)) { m.send(b); while (m.cpu.rxQueue.length) m.run(0.5); m.run(def.gapAfter(b) + def.minGap); } return m.out.slice(from); };
  const api = { ctx, send, request: async (b, match, decode) => { const a = m.exchange(b, 30).find(match); if (!a) throw new Error('no answer'); return decode(a); } };
  const load = async (key) => { const o = obj(key); ctx.data[key] = Uint8Array.from(o.fetch ? await o.fetch(api) : await api.request(o.request(ctx), o.match, o.decode)); ctx.loaded.add(key); return ctx.data[key]; };
  const change = (key, p, v) => { const d = ctx.data[key]; writeShown(d, p, v, ctx); send(obj(key).sendParam(p, v, d, ctx)); };
  return { m, ctx, api, send, load, change, sound: (n) => Uint8Array.from([...m.ram.slice(0x1e00 + 10 * n, 0x1e0a + 10 * n), ...m.ram.slice(n * 256 + 128, n * 256 + 256)]),
    group: (n) => m.ram.slice(0x1700 + 82 * n, 0x1752 + 82 * n), table: () => m.ram.slice(0x1000, 0x1080), current: () => Uint8Array.from([...m.cpu.iram.slice(0x52, 0x9a), ...m.ram.slice(0x1d68, 0x1d72)]) };
}
const edges = (p) => { if (p.options) { const v = p.options.map(([x]) => x); return [...new Set([v[0], v[v.length >> 1], v.at(-1)])]; } const { min, max } = paramRange(p); return [...new Set([min, max, Math.round((min + max) / 2)])]; };

test('EVS-1 OS 1.4: the algorithms, presets and rates in the editor are the ROM\'s', { skip }, () => {
  const kinds = { 1: 'PW', 2: 'L', 3: 'L', 4: 'L', 5: 'L', 6: 'V', 7: 'F' };
  ALGORITHMS.forEach((a, i) => {
    const at = rom[0x40ab + 2 * i] << 8 | rom[0x40ac + 2 * i];
    const types = [...rom.subarray(at + 60, at + 70)].filter(Boolean);
    assert.equal(types.length, a.params.length, `algorithm ${i + 1}`);
    types.forEach((t, k) => assert.ok(kinds[t >> 4].includes(a.params[k][0]), `algorithm ${i + 1} ${a.params[k][1]}`));
  });
  PRESET_NAMES.forEach((n, i) => assert.equal(rom.toString('latin1', 0x34c7 + 10 * i, 0x34d1 + 10 * i).trim(), n));
  RATE_STEPS.forEach((v, i) => assert.equal(v, rom[0x4280 + i] << 8 | rom[0x4200 + i]));
});

test('EVS-1 OS 1.4: reading everything, and every factory sound passes the editor unchanged', { skip, timeout: 120000 }, async () => {
  const u = unit(), snd = obj('sound');
  await u.load('util'); await u.load('group'); await u.load('table');
  assert.deepEqual(u.ctx.data.group, u.current());
  assert.deepEqual(u.ctx.data.table, u.table());
  assert.deepEqual([...u.ctx.data.util], [...u.m.cpu.iram.slice(0x31, 0x38)]);
  for (const s of def.fullDump) { const a = u.m.exchange(s.bytes(u.ctx)); assert.equal(a.length, 1, s.label); assert.ok(s.accept(a[0])); assert.ok(def.libraryItems(a, u.ctx).every((x) => x.data)); }
  for (const n of upTo(98)) {
    const d = await snd.slots.fetch(u.api, n < 20 ? 0 : 1, n < 20 ? n : n - 20);
    assert.equal(u.m.cpu.iram[0x52], n, 'the program change plays it on part 1');
    assert.deepEqual(X.tidySound(d), d, `sound ${n} is within the limits`);
    assert.deepEqual(snd.fromSyx([snd.toSyx(d, u.ctx)]), d);
    if (n > 19) assert.equal(X.nameOf(d, 0), PRESET_NAMES[n - 20]);
    for (const p of snd.params) { // no value the editor has no text for
      const q = { ...p, ...p.dynamic?.(d, u.ctx) };
      if (!q.hidden && q.options) assert.ok(q.options.some(([v]) => v === readParam(d, q)), `sound ${n}: ${p.key}`);
    }
    if (n % 10 === 3) assert.deepEqual(snd.fromCommon(JSON.parse(JSON.stringify(snd.toCommon(d)))).data, d);
  }
  const names = new Map();
  await snd.slots.scanBank(u.api, 0, (i, n) => names.set(i, n));
  assert.equal(names.size, 20);
});

test('EVS-1 OS 1.4: every change lands where the editor says', { skip, timeout: 240000 }, async () => {
  const u = unit(), snd = obj('sound');
  await u.load('util'); await u.load('group'); await u.load('table');
  // sounds: written into the user sound opened, in every algorithm
  u.send(snd.slots.store(0, 7, u.ctx, initSound()));
  u.ctx.data.sound = await snd.slots.fetch(u.api, 0, 7);
  const alg = snd.params.find((p) => p.key === 'alg');
  let n = 0;
  for (const a of upTo(28)) {
    u.change('sound', alg, a);
    for (const p of snd.params) {
      if (p === alg || (a && !/^p\d/.test(p.key))) continue;
      const q = { ...p, ...p.dynamic?.(u.ctx.data.sound, u.ctx) };
      if (q.hidden) continue;
      for (const v of edges(q)) { u.change('sound', p, v); n++; assert.equal(readParam(u.sound(7), p), v, `algorithm ${a + 1} ${p.key} = ${v}`); }
    }
    assert.deepEqual(u.sound(7), u.ctx.data.sound, `algorithm ${a + 1}`);
  }
  const before = Uint8Array.from(u.ctx.data.sound);
  snd.nameField.set(u.ctx.data.sound, 'Test Name');
  u.send(snd.nameField.send(u.ctx.data.sound, u.ctx, before));
  assert.deepEqual(u.sound(7), u.ctx.data.sound);
  // a sound the unit does not hold sends nothing
  u.ctx.data.sound = initSound(); X.setName(u.ctx.data.sound, 0, 'Elsewhere');
  assert.deepEqual(snd.sendParam(alg, 3, Uint8Array.from(u.ctx.data.sound), u.ctx), []);
  // the group being played, the utilities, the table
  for (const p of obj('group').params) for (const v of edges(p)) { u.change('group', p, v); n++; assert.equal(readParam(u.current(), p), v, p.key); }
  assert.deepEqual(u.current(), u.ctx.data.group);
  for (const p of obj('util').params) for (const v of edges(p)) {
    if (p.readOnly || p.key === 'channel') continue;
    u.change('util', p, v); n++;
    assert.equal(readParam(u.m.cpu.iram.slice(0x31, 0x38), p), v, p.key);
    if (p.key === 'mode' && v === 4) u.change('util', p, 0); // CAS passes all it gets on to MIDI OUT; the core's receiver has a race there
  }
  for (const i of [0, 64, 127]) for (const v of [0, 99, 0x93]) { u.change('table', obj('table').params[i], v); assert.equal(u.table()[i], v); }
  assert.ok(n > 1350, `${n} changes`);
  // none of these values makes the unit clear its memory at the next power-up; one out of range does
  const held = u.sound(7);
  u.m.powerCycle();
  assert.deepEqual(u.sound(7), held);
  assert.deepEqual(u.current(), u.ctx.data.group);
  assert.equal(u.m.cpu.iram[0x33], 0xff, 'memory protect is on after every power-up');
  u.m.cpu.iram[0x52 + 24] = 8; // pan +8
  u.m.powerCycle();
  assert.notDeepEqual(u.sound(7), held, 'the check the limits are for');
});

test('EVS-1 OS 1.4: stores, and a library entry sent while sixteen notes sound', { skip, timeout: 240000 }, async () => {
  const u = unit(), snd = obj('sound'), grp = obj('group');
  // the memory is protected, and the utilities not read: single bytes still get in
  const d = X.setName(initSound(), 0, 'By Bytes'); d[D + 0x6a] = 22;
  u.send(snd.slots.store(0, 3, u.ctx, d));
  assert.deepEqual(u.sound(3), d);
  await u.load('util');
  assert.equal(u.ctx.data.util[U.protect], 0xff);
  assert.deepEqual(X.decode(X.dump(0, d, 4, u.ctx)).items[0].data, d);
  assert.equal(X.statusOf(u.m.exchange(X.dump(0, d, 4, u.ctx))[0]), 0, 'refused while protected');
  u.send(snd.slots.store(0, 4, u.ctx, d));
  assert.deepEqual(u.sound(4), d);
  assert.ok(await snd.slots.stored(u.api, 0, 4, d));
  const g = X.setName(initGroup(), 72, 'New Group'); g[16] = 50;
  u.send(grp.slots.store(0, 11, u.ctx, g));
  assert.deepEqual(u.group(11), g); assert.deepEqual(u.current(), g); assert.equal(u.m.cpu.iram[0x2f], 11);
  assert.ok(await grp.slots.stored(u.api, 0, 11, g));
  // a whole library entry, back after the memory was overwritten, with the heaviest load
  const kept = def.fullDump.map((s) => u.m.exchange(s.bytes(u.ctx))[0]);
  const want = [upTo(20).map(u.sound), upTo(20).map(u.group), u.table()];
  for (const heavy of [22, 75]) {
    u.m.ram.fill(1, 0x1e00, 0x1ec8); for (const i of upTo(20)) u.m.ram.fill(1, i * 256 + 128, i * 256 + 256); u.m.ram.fill(1, 0x1700, 0x1700 + 1640); u.m.ram.fill(1, 0x1000, 0x1080);
    u.send(X.poke(40, 0, heavy, u.ctx));
    for (const k of upTo(16)) u.m.send([0x90, 36 + 2 * k, 100]);
    u.m.run(100);
    let checked = 0;
    for (const b of tidySend(kept, u.ctx)) {
      const wait = def.awaitOnSend(b, u.ctx);
      if (!wait) { u.send([b]); continue; }
      const a = u.m.exchange(b, 60).find(wait.answer);
      assert.ok(a && wait.ok(a), `read back ${X.requested(b).type} ${X.requested(b).slot}`); checked++;
    }
    assert.equal(checked, 41);
    assert.deepEqual([upTo(20).map(u.sound), upTo(20).map(u.group), u.table()], want);
    u.m.boot(); u.m.cpu.iram[0x33] = 0;
  }
});

// ------------------------------------------------------------------ what the values do
test('EVS-1 OS 1.4: what each value does to the sound chip', { skip, timeout: 300000 }, () => {
  const m = new Evs1({ rom }).boot(), booted = m.save();
  const base = (a) => { const d = initSound(); d[D + 0x6a] = a; for (const e of upTo(4)) { d.fill(0xff, D + 16 * e, D + 16 * e + 12); d.set([255, 127, 127, 128], D + 16 * e); d.fill(0, D + 16 * e + 12, D + 16 * e + 16); } for (const k of upTo(4)) d[D + 0x4e + k] = 0; return d; };
  const play = (d, { key = 60, vel = 100, before = [], ms = 150 } = {}) => {
    m.load(booted); m.ram.set(d.subarray(D), 0x80); m.exchange(X.poke(40, 0, 0));
    for (const b of before) m.exchange(b, 5);
    m.send([0x90, key, vel]); m.run(ms);
    return upTo(16).map((n) => m.reg(15, n));
  };
  const semis = (a, b) => 12 * Math.log2(a / b);
  const near = (x, y, tol, what) => assert.ok(Math.abs(x - y) <= tol, `${what}: ${x} for ${y}`);
  // destinations 1-10 reach the chip register of that parameter, and the pages' own bytes reach it too
  for (const a of upTo(28)) {
    const at = rom[0x40ab + 2 * a] << 8 | rom[0x40ac + 2 * a], types = [...rom.subarray(at + 60, at + 70)], plain = play(base(a));
    ALGORITHMS[a].params.forEach(([kind, label], i) => {
      const smooth = types[i] >> 4 === 4 || types[i] >> 4 === 5; // these ramp: the target is the register before
      const reg = (types[i] & 15) - (smooth ? 1 : 0), d = base(a);
      d[D + 12] = i + 1; d[D + 13] = 127;
      const r = play(d);
      assert.deepEqual(upTo(16).filter((n) => r[n] !== plain[n]), [reg], `algorithm ${a + 1}: envelope to ${label}`);
      const x = base(a); x[D + 0x6c + 2 * i] = 9;
      const got = play(x), moved = upTo(16).filter((n) => got[n] !== plain[n]);
      assert.deepEqual(moved, 'PWV'.includes(kind) ? [reg] : [], `algorithm ${a + 1}: the byte of ${label}`);
      if (kind === 'V') { assert.equal(got[reg] >> 8, 9 << 1, 'wave 9: page 9 of the sample ROM'); assert.equal(plain[reg] >> 8, 0x200, 'wave 0: the chip\'s own sine'); }
    });
  }
  // pitch: semitones, fine, fixed note, transpose
  const p0 = play(base(21))[0];
  for (const [what, set, key, by] of [
    ['coarse +12', (d) => { d[D + 0x6d] = 76; }, 60, 12], ['coarse -7', (d) => { d[D + 0x6d] = 57; }, 60, -7], ['fine +128/256', (d) => { d[D + 0x6c] = 127; }, 60, 0.5],
    ['the key', () => {}, 67, 7], ['fixed', (d) => { d[D + 0x6d] = 0x80 | 72; }, 40, 12], ['transpose', (d) => { d[D + 0x6b] = 5; }, 60, 5]]) { const d = base(21); set(d); near(semis(play(d, { key })[0], p0), by, 0.05, what); }
  // the modulation slots: a pitch goes both ways, anything else is only taken away from
  const wave = (o) => { const d = base(20); d[D + 12] = 7; d[D + 13] = 70; d[D + 0x4e] = 7; d[D + o.at] = o.depth & 255; if (o.brk !== undefined) d[D + 0x52] = o.brk & 255; return play(d, o)[0] >> 8; };
  const full = wave({ at: 0x5a, depth: 0 });
  for (const [what, at, low, high] of [['velocity', 0x5a, { vel: 1 }, { vel: 127 }], ['wheel', 0x66, { before: [[0xb0, 1, 0]] }, { before: [[0xb0, 1, 127]] }], ['aftertouch', 0x5e, { before: [[0xd0, 1]] }, { before: [[0xd0, 127]] }],
    ['controller', 0x62, { before: [[0xb0, 6, 1]] }, { before: [[0xb0, 6, 127]] }], ['keys', 0x56, { key: 24, brk: 60 }, { key: 102, brk: 60 }]]) {
    near(wave({ at, depth: 60, ...high }), full, 1, `${what} + at the top`); assert.ok(wave({ at, depth: 60, ...low }) < full - 8, `${what} + at the bottom`);
    near(wave({ at, depth: -60, ...low }), full, 2, `${what} - at the bottom`); assert.ok(wave({ at, depth: -60, ...high }) < full - 8, `${what} - at the top`);
  }
  const bend = (depth, cc) => { const d = base(21); d[D + 0x4e] = 1; d[D + 0x66] = depth & 255; return semis(play(d, { before: [[0xb0, 1, cc]] })[0], p0); };
  assert.ok(bend(64, 127) > 3 && bend(-64, 127) < -1 && Math.abs(bend(64, 0)) < 0.05);
  const scaled = (brk, key) => { const d = base(21), z = play(d, { key })[0]; d[D + 0x4e] = 1; d[D + 0x52] = brk & 255; d[D + 0x56] = 64; return Math.abs(semis(play(d, { key })[0], z)); };
  assert.ok(scaled(60, 84) > 1 && scaled(60, 48) < 0.05 && scaled(-60, 48) > 0.5 && scaled(-60, 84) < 0.05, 'above and below the break key');
  // LFOs: wave, speed, delay
  const lfo = (l, w, speed, delay, ms) => { const d = base(21); d.set([w, delay, speed, 1, 100, 0, 0], D + 0x40 + 7 * l); play(d, { ms: 5 }); const s = []; for (let t = 0; t < ms; t += 5) { m.run(5); s.push(semis(m.reg(15, 0), p0)); } return s; };
  const slope = (s) => { let up = 0, down = 0; for (let i = 1; i < s.length; i++) { if (s[i] > s[i - 1] + 0.01) up++; else if (s[i] < s[i - 1] - 0.01) down++; } return [up, down]; };
  for (const l of [0, 1]) {
    const saw = slope(lfo(l, 3, 20, 0, 1000)), fall = slope(lfo(l, 4, 20, 0, 1000)), tri = slope(lfo(l, 1, 20, 0, 1000));
    assert.ok(saw[0] > 5 * saw[1] && fall[1] > 5 * fall[0] && Math.abs(tri[0] - tri[1]) < 8, 'saw up, saw down, triangle');
    assert.ok(Math.min(...lfo(l, 5, 20, 0, 700)) > -0.05 && Math.max(...lfo(l, 6, 20, 0, 700)) < 0.05, 'pulse up, pulse down');
    assert.equal(new Set(lfo(l, 2, 20, 0, 700).slice(8).map((x) => x.toFixed(1))).size, 2, 'square');
    const s = lfo(l, 2, 64, 0, 3000), ups = upTo(s.length).filter((i) => i && s[i] > 1 && s[i - 1] < 1);
    near((ups.at(-1) - ups[0]) * 5 / (ups.length - 1), 256 / 33 * TICK * 1000, 3, 'period at speed 64');
    near(lfo(l, 2, 64, 40, 1500).findIndex((x) => Math.abs(x) > 1) * 5, 80 * TICK * 1000, 40, 'delay 40');
  }
  // envelopes: the time of a rate, holding, release, end
  const state = (d, ms) => { play(d, { ms }); return m.voice(15, 0x13); };
  for (const r of [40, 60, 80]) {
    const d = base(21); d.set([r, 127, 0x80 | 60, 127, 60, 128], D);
    const due = 127 * 256 / RATE_STEPS[r] * TICK * 1000;
    assert.ok(state(d, due * 0.8) < 127); assert.equal(state(d, due * 1.15 + 30), 127, `rate ${r}`);
  }
  const env = base(21); env.set([127, 127, 0x80 | 90, 60, 60, 128], D); env.set([5, 127], D + 12);
  assert.equal(state(env, 1500), 60, 'holds at level 2 while the key is down');
  m.send([0x80, 60, 0]); m.run(60); assert.ok(m.voice(15, 0x13) < 60 && m.voice(15, 0) & 0x80, 'then the release');
  m.run(1500); assert.equal(m.voice(15, 0) & 0x80, 0, 'the voice is free when all four have ended');
  // the init sound sounds, and stops
  play(initSound()); assert.ok(m.voice(15, 0) & 0x80); m.send([0x80, 60, 0]); m.run(1500); assert.equal(m.voice(15, 0) & 0x80, 0);
});
