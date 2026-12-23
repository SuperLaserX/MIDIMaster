// The Rocket editor against the unit's own OS 1.01, run in tools/waldorf/rk_emu.py. Skips without the update, unpacked into
// re/waldorf/rocket, or the emulator (both stay on this computer).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import def, { PARAMS, MAPS, SIZE, initSound, reader, saws, chord, msg, _test } from '../js/devices/defs/waldorf-rocket.js';
import { writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const FW = 're/waldorf/rocket/os/RocketV1_01/rocket_fw1_01.mid';
const EMU = 'tools/waldorf/rk_emu.py';
const ok = fs.existsSync(FW) && fs.existsSync(EMU) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
const opt = { skip: !ok };
const [sound, global] = def.objects;
const ctx = { channel: 0, data: {}, loaded: new Set() };
let u;

function unit() {
  const waiting = [];
  const proc = spawn('python', ['-I', EMU, FW], { stdio: ['pipe', 'pipe', 'inherit'] });
  createInterface({ input: proc.stdout }).on('line', (l) => waiting.shift()?.(JSON.parse(l)));
  const call = async (q) => { const r = await new Promise((res) => { waiting.push(res); proc.stdin.write(`${JSON.stringify(q)}\n`); }); if (r.error) throw new Error(r.error); return r; };
  // what comes back within the pause the editor makes after a message
  const send = async (m, port = 'din', ticks = Math.ceil(Math.max(def.gapAfter(m), def.minGap) / 0.4) + 2) => (await call({ op: 'send', data: Array.from(m), port, ticks }))[port];
  const all = async (list, port) => { for (const m of typeof list[0] === 'number' ? [list] : list) await send(m, port); };
  return { call, send, all, state: () => call({ op: 'state' }), close: () => proc.kill() };
}
const split = (bytes) => { const out = []; for (const b of bytes) { if (b >= 0x80 && b !== 0xf7) out.push([]); out.at(-1)?.push(b); } return out; };
let seed = 11;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const random = () => { const d = initSound(); for (const p of PARAMS) { const { min, max } = paramRange(p); writeParam(d, p, min + rnd(max - min + 1)); } return d; };
const text = (key, d) => { const p = PARAMS.find((x) => x.key === key); return formatParam({ ...p, ...p.dynamic?.(d, ctx) }, d[p.offset]); };
async function read(port = 'din') {
  const take = reader(); let r = null;
  for (const m of split(await u.send(msg.request(), port, 80))) r = take(m) || r;
  assert.ok(r, 'the whole panel came');
  ctx.data.global = _test.learned(ctx, r); ctx.loaded.add('global');
  return r;
}

before(() => { if (ok) u = unit(); });
after(() => u?.close());

test('identity, controller tables and the first read', opt, async () => {
  for (const port of ['din', 'usb']) {
    assert.ok(def.identity(await u.send([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], port, 80)), port);
    const r = await read(port);
    const st = await u.state();
    assert.deepEqual([...r.data].filter((_, i) => i !== 18), st.panel.filter((_, i) => i !== 18));
    assert.equal(st.panel[18], 0); assert.equal(r.data[18], 91);
    assert.equal(st.vibratoStep, _test.LFO[91], 'reports 0, works with 91');
    assert.deepEqual([st.tables.slice(0, 21), st.tables.slice(22, 43)], MAPS);
  }
});

test('every value on DIN and USB, on every channel, with both controller sets', opt, async () => {
  for (const port of ['din', 'usb']) for (const map of [0, 1]) {
    const g = Uint8Array.of(rnd(16), rnd(16), map);
    await u.all(global.sendAll.build(g), port);
    let st = await u.state();
    assert.deepEqual([st.rx, st.tx, st.map, ...st.eeprom.slice(4, 7)], [...g, ...g]);
    ctx.data.global = g; ctx.loaded.add('global');
    const d = initSound(); if (map) d[20] = st.panel[20];
    await u.all(sound.sendAll.build(d, ctx), port);
    assert.deepEqual((await u.state()).panel, [...d]);
    for (const p of PARAMS) {
      const { min, max } = paramRange(p);
      for (const v of p.options ? Array.from({ length: max + 1 }, (_, i) => i) : [min, max, (min + max) >> 1]) {
        const was = d[p.offset]; writeParam(d, p, v);
        const m = sound.sendParam(p, v, d, ctx);
        if (!m) { assert.ok(map === 1 && p.key === 'detune'); d[p.offset] = was; continue; }
        await u.all(m, port);
        assert.deepEqual((await u.state()).panel, [...d], `${p.key} ${v}`);
      }
    }
    for (let i = 0; i < 8; i++) {
      const x = random(); if (map) x[20] = d[20];
      await u.all(sound.sendAll.build(x, ctx), port);
      const r = await read(port);
      assert.deepEqual([...r.data], [...x]); assert.deepEqual([r.tx, r.map], [g[1], map]); assert.deepEqual([...ctx.data.global], [...g]);
    }
    st = await u.state(); assert.equal(st.lost, 0);
  }
  for (let ch = 0; ch < 16; ch++) { await u.send(global.sendParam(global.params[0], ch)); await u.send(global.sendParam(global.params[1], 15 - ch)); const st = await u.state(); assert.deepEqual([st.rx, st.tx], [ch, 15 - ch]); }
  await u.call({ op: 'restart' });
  const st = await u.state(); assert.deepEqual([st.rx, st.tx, st.map], [15, 0, 1], 'the settings stay after power-off');
  await u.all(global.sendAll.build(Uint8Array.of(0, 0, 0)));
  ctx.data.global = Uint8Array.of(0, 0, 0);
});

test('the texts say what the OS works with', opt, async () => {
  const d = initSound(); d[10] = 1;
  await u.all(sound.sendAll.build(d, ctx));
  const set = async (i, v) => { d[i] = v; await u.all(sound.sendParam(PARAMS[i], v, d, ctx)); return u.state(); };
  for (let v = 0; v < 128; v++) {
    let st = await set(7, v); assert.equal(st.lfoStep, v ? _test.LFO[v] : 0, `LFO ${v}`);
    st = await set(11, v); assert.equal(st.decayStep, _test.DECAY[v]);
    st = await set(14, v); assert.equal(st.glide, _test.GLIDE[v]);
    st = await set(17, v); assert.equal(Math.round(80e6 / st.clock), _test.BPM[v]); // 32 MHz, 24 clocks a quarter
    st = await set(15, v); const s = text('range', d);
    assert.equal(s, st.rhythm ? `Pattern ${st.rhythm}` : `${st.octaves} octave${st.octaves > 1 ? 's' : ''}`, `range ${v}`);
    st = await set(19, v); assert.equal(st.semitone, (v - 64) * 256);
    st = await set(20, v); assert.ok(Math.abs(st.detune / 2.56 - parseInt(text('detune', d), 10)) <= 0.51);
  }
  for (const [v, w] of [[0, 2], [1, 0], [2, 3]]) assert.equal((await set(9, v)).lfoWave, w); // falling saw, triangle, square
  // saws, detune and chords
  for (const pulse of [0, 1]) for (const wave of [0, 64, 72, 88, 96, 104, 112, 127]) {
    const n = pulse ? 2 : saws(wave);
    for (const [i, v] of [[1, 40], [0, wave || 64], [2, pulse], [0, wave]]) { _test.playing.n = 8; _test.playing.until = 0; await set(i, v); await u.call({ op: 'events', ticks: 300 }); }
    for (const tune of [32, 64, 65, 72, 89, 96, 104, 126]) {
      await set(1, tune); await u.call({ op: 'events', ticks: 60 });
      const st = await u.state(); assert.equal(st.saws, n, `${pulse} ${wave}`);
      const spread = st.spread.slice(0, n).map((x) => x / 256);
      if (n === 1) continue;
      if (tune < 65) {
        // the first stays in tune, the second is the furthest away
        assert.ok(spread[0] === 0 && Math.abs(spread[1] * -100 - parseInt(text('tune', d).slice(7), 10)) <= 1, `${pulse} ${wave} ${tune}: ${spread} ${text('tune', d)}`);
      } else assert.deepEqual(spread.map((x) => Math.abs(Math.round(x))), chord(n, tune).map((x, i) => (n % 2 && n < 7 && i === 6 ? 1 : x)), `${pulse} ${wave} ${tune}`);
    }
  }
});

test('the number of saws is right after any jump, whole sounds included', opt, async () => {
  const count = async (d) => { await u.call({ op: 'events', ticks: 300 }); const st = await u.state(); assert.equal(st.saws, d[2] ? 2 : saws(d[0]), `${d.slice(0, 3)}`); assert.deepEqual(st.panel, [...d]); };
  const d = initSound(); d[0] = 127; await u.all(sound.sendAll.build(d, ctx)); await count(d);
  await u.send([0xb0, MAPS[0][0], 64]); await u.call({ op: 'events', ticks: 1000 });
  assert.equal((await u.state()).saws, 7, 'what the bare controller does');
  await u.send([0xb0, MAPS[0][0], 127]); await u.call({ op: 'events', ticks: 500 });
  for (const [i, v] of [[0, 64], [0, 120], [2, 1], [2, 0], [0, 90], [0, 20], [0, 127], [0, 70]]) {
    _test.playing.until = 0; // the emulator's clock is not this one: every step has run its time
    d[i] = v; await u.all(sound.sendParam(PARAMS[i], v, d, ctx)); await count(d);
  }
  for (let k = 0; k < 12; k++) { _test.playing.until = 0; const x = random(); if (x[2]) x[0] = Math.max(20, x[0]); await u.all(sound.sendAll.build(x, ctx)); await count(x); }
});

test('arpeggiator: 1/16 steps at the tempo shown, directions and octaves', opt, async () => {
  const d = initSound(); d[10] = 0;
  await u.all(sound.sendAll.build(d, ctx));
  const set = async (i, v) => { d[i] = v; await u.send(sound.sendParam(PARAMS[i], v, d, ctx)); };
  const notes = async (ticks) => { const out = []; for (const [t, n, on] of (await u.call({ op: 'events', ticks })).notes) if (on && out.at(-1)?.[1] !== n) out.push([t, n]); return out; };
  for (const n of [60, 64, 67]) await u.send([0x90, n, 100]);
  await notes(1500);
  for (const v of [20, 64, 100]) {
    await set(17, v); await notes(700);
    const e = (await notes(6000)).slice(1); const step = ((e.at(-1)[0] - e[0][0]) * 0.4) / (e.length - 1);
    // six clocks a step, each found late by up to one tick of the emulator
    const late = step - 15000 / _test.BPM[v]; assert.ok(late > -0.4 && late < 2.6, `${v}: ${step} ms, ${text('tempo', d)}`);
  }
  const seq = async (want) => { await notes(600); const e = (await notes(want.length * 300)).map((x) => x[1]); const s = [...e, ''].join(' '); return `${s}`.includes(want.join(' ')); };
  assert.ok(await seq([60, 64, 67, 60, 64, 67]), 'Up');
  await set(15, 20); assert.ok(await seq([60, 64, 67, 72, 76, 79, 60]), 'Up, 2 octaves');
  await set(15, 0); await set(16, 1); assert.ok(await seq([60, 64, 67, 64, 60, 64, 67]), 'Alternate');
  for (const n of [60, 64, 67]) await u.send([0x80, n, 0]);
  await set(10, 1);
});

test('knobs and switches of the panel move the editor', opt, async () => {
  let d = (await read()).data; const seen = new Set();
  const take = (bytes) => { for (const m of split(bytes)) { const x = sound.receive(m, d, ctx); if (x) { d = x; seen.add(m[1]); } } };
  for (let pot = 0; pot < 9; pot++) for (const value of [10, 100]) take((await u.call({ op: 'pot', pot, value })).usb);
  for (const [port, bits] of [['A', [8]], ['B', [0, 1, 10, 11]], ['C', [2, 13, 14, 15]]]) for (const bit of bits) for (const high of [false, true]) take((await u.call({ op: 'pin', port, bit, high })).din);
  assert.deepEqual([...d], (await u.state()).panel.map((v, i) => (i === 18 && !v ? 91 : v)));
  assert.ok(seen.size >= 15, `${[...seen]}`);
  assert.equal(d.length, SIZE);
  assert.ok(def.neverSend([0xf0, 0x3e, 0x17, 0x7f, 0x77, 0, 0x35, 0xf7]));
});
