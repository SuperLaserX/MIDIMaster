// The Streichfett editor against the unit's own OS 1.14, run in tools/waldorf/sf_emu.py. Skips without the update, unpacked
// into re/waldorf/step6, or the emulator (both stay on this computer).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import def, { PARAMS, initSound, kindOf, decodeSettings, msg } from '../js/devices/defs/waldorf-streichfett.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const FW = 're/waldorf/step6/streichfett/Streichfett-V114.mid';
const EMU = 'tools/waldorf/sf_emu.py';
const ok = fs.existsSync(FW) && fs.existsSync(EMU) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
const opt = { skip: !ok };
const TICK = 0.4; // ms
const sound = def.objects.find((o) => o.key === 'sound');
const global = def.objects.find((o) => o.key === 'global');
const ctx = { deviceId: 0x7f, channel: 0, data: {}, loaded: new Set() };
let u;

function unit() {
  const waiting = [];
  const proc = spawn('python', ['-I', EMU, FW], { stdio: ['pipe', 'pipe', 'inherit'] });
  createInterface({ input: proc.stdout }).on('line', (l) => waiting.shift()?.(JSON.parse(l)));
  const call = async (q) => { const r = await new Promise((res) => { waiting.push(res); proc.stdin.write(`${JSON.stringify(q)}\n`); }); if (r.error) throw new Error(r.error); return r; };
  // what comes back within the pause the editor makes after a message
  const send = async (m, port = 'din', ticks = Math.ceil(Math.max(def.gapAfter(m), def.minGap) / TICK)) => (await call({ op: 'send', data: Array.from(m), port, ticks }))[port];
  const ask = async (m, port) => { const r = await send(m, port, 150); return r; };
  return { call, send, ask, state: () => call({ op: 'state' }), close: () => proc.kill() };
}
const split = (bytes) => { const out = []; for (const b of bytes) { if (b >= 0x80 && b !== 0xf7) out.push([]); out.at(-1)?.push(b); } return out; };
let seed = 11;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const random = () => { const d = initSound(); for (const p of PARAMS) { const { min, max } = paramRange(p); writeParam(d, p, min + rnd(max - min + 1)); } return d; };
const used = (d) => Array.from(d).slice(0, 18);
const learn = async () => { const m = await u.ask(global.request(ctx)); assert.ok(global.match(m)); ctx.data.global = global.decode(m); ctx.loaded.add('global'); };

before(() => { if (ok) u = unit(); });
after(() => u?.close());

test('identity and the settings of a unit that never stored any', opt, async () => {
  for (const port of ['din', 'usb']) assert.ok(def.identity(await u.ask([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], port)), port);
  await learn();
  assert.deepEqual([...ctx.data.global], (await u.state()).global, 'read as what the unit works with');
});

test('every value, as a controller and as a whole sound, on DIN and USB', opt, async () => {
  for (const port of ['din', 'usb']) {
    const d = initSound();
    await u.send(sound.sendAll.build(d, ctx), port);
    assert.deepEqual((await u.state()).edit, used(d));
    for (const p of PARAMS) {
      const { min, max } = paramRange(p);
      for (const v of p.options ? Array.from({ length: max - min + 1 }, (_, i) => min + i) : [min, max, (min + max) >> 1]) {
        writeParam(d, p, v);
        const m = sound.sendParam(p, readParam(d, p), d, ctx);
        assert.equal(m.length, 3);
        await u.send(m, port);
        assert.deepEqual((await u.state()).edit, used(d), `${p.key} ${v}`);
      }
    }
    for (let i = 0; i < 10; i++) {
      const x = random();
      await u.send(sound.sendAll.build(x, ctx), port);
      const back = await u.ask(sound.request(ctx), port);
      assert.ok(sound.match(back)); assert.deepEqual(used(sound.decode(back)), used(x));
    }
  }
});

test('stores one after another with the editor\'s pause: nothing lost, all kept after a restart', opt, async () => {
  for (const port of ['din', 'usb']) {
    const all = Array.from({ length: 12 }, random);
    for (let n = 0; n < 12; n++) await u.send(sound.slots.store(n >> 2, n & 3, ctx, all[n]), port);
    const g = Uint8Array.of(port === 'din' ? 4 : 18, 70, 60, 5, 9, 0, 0, 0);
    await u.send(global.toSyx(g, ctx), port);
    assert.equal((await u.state()).lost, 0);
    await u.call({ op: 'restart' });
    await learn();
    assert.deepEqual([...ctx.data.global], [...g]);
    for (let n = 0; n < 12; n++) {
      const m = await u.ask(msg.request(0, ctx, n), port);
      assert.equal(m[5], n); assert.deepEqual(used(sound.decode(m)), used(all[n]));
      await u.send(sound.slots.recall(n >> 2, n & 3, ctx), port);
      assert.deepEqual((await u.state()).edit, used(all[n]), 'recall');
    }
  }
});

test('live edits follow the unit\'s channel; settings reach the unit', opt, async () => {
  for (let ch = 0; ch < 32; ch++) {
    const g = Uint8Array.of(ch, 64, 64, 2, 0, 0, 0, 0);
    await u.send(global.sendParam(null, 0, g, ctx));
    await learn();
    assert.equal(ctx.data.global[0], ch);
    const d = sound.decode(await u.ask(sound.request(ctx)));
    const p = PARAMS.find((x) => x.key === 'reverb'); writeParam(d, p, 20 + ch);
    await u.send(sound.sendParam(p, 20 + ch, d, ctx));
    assert.equal((await u.state()).edit[16], 20 + ch, `channel ${ch}`);
  }
  for (const p of global.params.filter((x) => !x.readOnly && x.key !== 'channel')) {
    const { min, max } = paramRange(p);
    for (const v of [min, max]) {
      const g = global.init(); writeParam(g, p, v);
      await u.send(global.sendParam(p, v, g, ctx));
      assert.deepEqual((await u.state()).global.slice(0, 5), [...g].slice(0, 5), `${p.key} ${v}`);
    }
  }
  await u.send(global.toSyx(global.init(), ctx)); await learn();
});

test('a complete dump sent back to a changed unit', opt, async () => {
  const results = [];
  for (const s of def.fullDump) {
    const m = await u.ask((s.bytes || def.requests.find((r) => r.label === s.request).bytes)(ctx));
    assert.ok(s.accept(m), s.label || s.request); results.push({ messages: [Uint8Array.from(m)] });
  }
  await def.afterFullDump({ results });
  const was = (await u.state()).flash;
  for (let n = 0; n < 12; n++) await u.send(sound.slots.store(n >> 2, n & 3, ctx, random()));
  assert.notDeepEqual((await u.state()).flash, was);
  for (const i of def.libraryItems(results.flatMap((r) => r.messages))) for (const m of i.msgs) await u.send(m);
  const now = (await u.state()).flash;
  for (let n = 0; n < 12; n++) assert.deepEqual(now.slice(24 * n, 24 * n + 18), was.slice(24 * n, 24 * n + 18));
});

test('the unit\'s knobs and switches move the editor', opt, async () => {
  await learn();
  let d = sound.decode(await u.ask(sound.request(ctx)));
  const seen = new Set();
  for (let pot = 0; pot < 9; pot++) for (const value of [10, 100]) {
    const out = split((await u.call({ op: 'panel', pot, value, ticks: 200 })).din || []);
    for (const m of out) { const x = sound.receive(m, d, ctx); if (x) { d = x; seen.add(m[1]); } }
    assert.deepEqual(used(d), (await u.state()).edit, `pot ${pot}`);
  }
  for (let k = 0; k < 5; k++) for (const value of [0, 1, 2]) {
    const out = split((await u.call({ op: 'panel', switch: k, value, ticks: 200 })).din || []);
    for (const m of out) { const x = sound.receive(m, d, ctx); if (x) { d = x; seen.add(m[1]); } }
    assert.deepEqual(used(d), (await u.state()).edit, `switch ${k}`);
  }
  assert.ok(seen.size >= 12, `${[...seen]}`);
});

test('OS update messages are never let through', () => {
  for (const f of [0x70, 0x75, 0x77]) assert.ok(def.neverSend([0xf0, 0x3e, 0x19, 0x7f, f, 0, 0, 0xf7]));
  assert.equal(kindOf([0xf0, 0x3e, 0x19, 0x7f, 0x70, 0, 0xf7]), null);
  assert.equal(decodeSettings(msg.settings([32, 0, 0, 0, 0], ctx))[0], 16);
});
