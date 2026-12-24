// The STVC editor against the unit's own OS 1.30, run in tools/waldorf/stvc_emu.py. Skips without the update, unpacked into
// re/waldorf/step6, or the emulator (both stay on this computer).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import def, { PARAMS, COUNT, initSound, kindOf, editMsgs, decodeSettings, _test } from '../js/devices/defs/waldorf-stvc.js';
import streichfett from '../js/devices/defs/waldorf-streichfett.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const FW = 're/waldorf/step6/stvc/stvc130.mid';
const EMU = 'tools/waldorf/stvc_emu.py';
const ok = fs.existsSync(FW) && fs.existsSync(EMU) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
const opt = { skip: !ok };
const TICK = 16 / 44.1; // ms
const sound = def.objects.find((o) => o.key === 'sound');
const global = def.objects.find((o) => o.key === 'global');
const ctxOf = (port) => ({ deviceId: 0x7f, channel: 0, data: {}, loaded: new Set(), link: { key: port } });
let u;

function unit() {
  const waiting = [];
  const proc = spawn('python', ['-I', EMU, FW], { stdio: ['pipe', 'pipe', 'inherit'] });
  createInterface({ input: proc.stdout }).on('line', (l) => waiting.shift()?.(JSON.parse(l)));
  const call = async (q) => { const r = await new Promise((res) => { waiting.push(res); proc.stdin.write(`${JSON.stringify(q)}\n`); }); if (r.error) throw new Error(r.error); return r; };
  // one message or a list, each with the pause the editor makes after it; what comes back over USB
  const send = async (m, port = 'usb', ctx = ctxOf(port)) => {
    const out = [];
    for (const x of Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]) {
      const pause = x[0] === 0xf0 ? Math.max(def.gapAfter(x, ctx), def.minGap) : 2;
      // the emulator lets the unit finish its flash before it goes on: only DIN needs the editor's pause to be long enough
      out.push(...(await call({ op: 'send', data: [Array.from(x)], port, ticks: Math.ceil(Math.min(pause, 60) / TICK) })).usb);
    }
    return split(out);
  };
  return { call, send, state: () => call({ op: 'state' }), close: () => proc.kill() };
}
const split = (bytes) => { const out = []; for (const b of bytes) { if (b >= 0x80 && b !== 0xf7) out.push([]); out.at(-1)?.push(b); } return out; };
let seed = 11;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
const random = () => { const d = initSound(); for (const p of PARAMS) { const { min, max } = paramRange(p); writeParam(d, p, min + rnd(max - min + 1)); } sound.nameField.set(d, `SOUND ${rnd(10000)}`); return d; };
/** The unit's System menu, Action...: 1 sound buffer, 2 all sounds, 3 globals. */
const action = async (n, ticks = 600) => split((await u.call({ op: 'action', n, ticks })).usb);
const solo = async () => { const b = (await u.call({ op: 'peek', at: 0x2001dbac + 0x868, n: 4 })).data; return b[2]; }; // the tone the Solo section works with

before(() => { if (ok) u = unit(); });
after(() => u?.close());

test('identity comes over USB, whichever port asked', opt, async () => {
  for (const port of ['din', 'usb']) assert.ok(def.identity((await u.send([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], port))[0]), port);
});

test('every value, as a controller and as a whole sound, on DIN and USB', opt, async () => {
  for (const port of ['din', 'usb']) {
    const ctx = { ...ctxOf(port), data: { global: Uint8Array.from((await u.state()).global) }, loaded: new Set(['global']) };
    const d = initSound();
    await u.send(editMsgs(d, ctx), port);
    assert.deepEqual((await u.state()).edit, [...d]);
    for (const p of PARAMS.filter((x) => !x.readOnly)) {
      const { min, max } = paramRange(p);
      for (const v of p.options ? Array.from({ length: max - min + 1 }, (_, i) => min + i) : [min, max, (min + max) >> 1]) {
        writeParam(d, p, v);
        const m = sound.sendParam(p, readParam(d, p), d, ctx);
        assert.equal(m.length, 3);
        await u.send(m, port);
        assert.deepEqual((await u.state()).edit, [...d], `${p.key} ${v}`);
      }
    }
    for (let i = 0; i < 8; i++) {
      const x = random();
      await u.send(editMsgs(x, ctxOf(port)), port);
      assert.deepEqual((await u.state()).edit, [...x]);
      assert.equal(await solo(), x[6], 'the tone sounds as sent');
    }
    assert.equal((await u.state()).lost, 0);
  }
  // why two controllers follow the dump: without them this OS keeps the old tone
  const x = random(); x[6] = 90; await u.send(editMsgs(x, ctxOf('usb'))); x[6] = 10;
  await u.send(editMsgs(x, ctxOf('usb'))[0]); assert.equal(await solo(), 90);
  await u.send(editMsgs(x, ctxOf('usb'))); assert.equal(await solo(), 10);
});

test('all 126 places stored at the editor\'s pace, kept after a restart, recalled and dumped by the unit', opt, async () => {
  const all = Array.from({ length: COUNT }, random);
  for (const [n, d] of all.entries()) { const port = n % 2 ? 'din' : 'usb'; await u.send(sound.slots.store(Math.floor(n / 42), n % 42, ctxOf(port), d), port); }
  assert.equal((await u.state()).lost, 0);
  await u.call({ op: 'restart' });
  const msgs = await action(2, 60000);
  assert.equal(msgs.length, COUNT);
  msgs.forEach((m, n) => { assert.ok(def.recognise(m)); assert.equal(m[5], n); assert.deepEqual([...sound.decode(m)], [...all[n]], `place ${n}`); });
  for (const n of [0, 41, 42, 83, 84, 125]) {
    await u.send(sound.slots.recall(Math.floor(n / 42), n % 42, ctxOf('usb')));
    const s = await u.state(); assert.equal(s.current, n); assert.deepEqual(s.edit, [...all[n]]);
  }
  assert.deepEqual((await u.state()).lost, 0);
  // sent back to the changed unit from the library's items
  for (let n = 0; n < COUNT; n += 9) await u.send(sound.slots.store(Math.floor(n / 42), n % 42, ctxOf('usb'), random()));
  for (const i of def.libraryItems(msgs.map((m) => Uint8Array.from(m)))) await u.send(i.msgs);
  assert.deepEqual(await action(2, 60000), msgs);
});

test('the flash sector filling up: the pause covers the erase, nothing is lost on DIN', opt, async () => {
  const was = (await u.state()).erased; let worst = 0;
  for (let k = 0; k < 600 && (await u.state()).erased === was; k++) {
    const r = await u.call({ op: 'send', data: [sound.slots.store(0, k % 42, ctxOf('din'), random())], port: 'din', ticks: 5, settle: true });
    worst = Math.max(worst, r.ms);
  }
  assert.ok((await u.state()).erased > was, 'a sector was erased');
  const pause = def.gapAfter(sound.slots.store(0, 0, ctxOf('din'), initSound()), ctxOf('din'));
  assert.ok(worst > 500 && worst < pause, `${worst} ms against ${pause}`);
  assert.equal((await u.state()).lost, 0);
});

test('settings: every value arrives, the unit\'s dump reads back, live edits follow the channel', opt, async () => {
  for (const p of global.params.filter((x) => !x.readOnly)) {
    const { min, max } = paramRange(p);
    for (const v of p.options ? Array.from({ length: max - min + 1 }, (_, i) => min + i) : [min, max]) {
      const g = global.init(); writeParam(g, p, v);
      await u.send(global.sendParam(p, v, g, ctxOf('usb')));
      assert.deepEqual((await u.state()).global, [...g], `${p.key} ${v}`);
      if (p.key !== 'channel') continue;
      const ctx = { ...ctxOf('usb'), data: { global: g }, loaded: new Set(['global']) };
      const d = initSound(); await u.send(editMsgs(d, ctx)); writeParam(d, PARAMS.find((x) => x.key === 'reverbMix'), 20 + v);
      await u.send(sound.sendParam(PARAMS.find((x) => x.key === 'reverbMix'), 20 + v, d, ctx));
      assert.equal((await u.state()).edit[18], 20 + v, `channel ${v}`);
    }
  }
  const g = Uint8Array.of(2, 70, 66, 7, 9, 1, 0, 1, 0, 1, 3, 2, 9, 1, 1, 4, 0);
  await u.send(global.toSyx(g, ctxOf('usb')));
  const [m] = await action(3);
  assert.ok(global.match(m)); assert.deepEqual([...global.decode(m)], [...g]);
  assert.equal(await u.call({ op: 'restart' }).then(u.state).then((s) => s.global[0]), 16, 'not stored: gone after a restart, as the page says');
});

test('the unit\'s knobs, switches and sound buffer dump move the editor', opt, async () => {
  const ctx = ctxOf('usb'); const start = initSound(); await u.send(editMsgs(start, ctx));
  let d = start; const seen = new Set();
  const moved = async (step) => { const r = await u.call({ op: 'panel', do: [step] }); assert.deepEqual(r.din, r.usb); for (const m of split(r.usb)) { const x = sound.receive(m, d, ctx); if (x) { d = x; seen.add(m[1]); } } assert.deepEqual([...d], (await u.state()).edit, `${step}`); };
  for (let n = 0; n < 10; n++) for (const v of [100, 11]) await moved(['knob', n, v]);
  for (let n = 1; n < 5; n++) for (const v of n === 2 ? [0, 1] : [2, 0, 1]) await moved(['switch', n, v]);
  assert.ok(seen.size >= 14, `${[...seen]}`);
  const [m] = await action(1);
  assert.deepEqual([...sound.receive(Uint8Array.from(m), initSound(), ctx)], [...d]);
});

// OS 1.30 holds the Streichfett's 12 sounds as LEGACY A1-C4: strings, Solo and the octaves the same, tone on the longer knob
const SF = 're/waldorf/step6/streichfett/Streichfett-V114.mid';
test('a Streichfett sound comes over as the OS itself holds it', { skip: !ok || !fs.existsSync(SF) }, async () => {
  const table = (file, at, n) => Buffer.from(String(spawnSync('python', ['-I', '-c', "import sys; sys.path.insert(0, 'tools/waldorf'); import sf_emu; at, n = int(sys.argv[2]), int(sys.argv[3]); print(sf_emu.image(open(sys.argv[1], 'rb').read())[at:at + n].hex())", file, String(at), String(n)]).stdout).trim(), 'hex');
  const legacy = table(FW, 0x1D630 + 31 * 64, 12 * 64), rom = table(SF, 0xAB28, 288), sfSound = streichfett.objects.find((o) => o.key === 'sound'); // 0802D630, 0800DB28
  assert.deepEqual([legacy.length, rom.length], [768, 288]);
  for (let i = 0; i < 12; i++) {
    const s = sfSound.init(); s.set(rom.subarray(24 * i, 24 * i + 18)); const o = sound.fromCommon(sfSound.toCommon(s), sound.init()).data, theirs = Uint8Array.from(legacy.subarray(64 * i, 64 * i + 64)); assert.match(sound.name(theirs), /^LEGACY/);
    for (const b of [0, 1, 2, 3, 4, 5, 7, 8, 9, 10, 11, 12]) assert.equal(o[b], theirs[b], `LEGACY ${i} byte ${b}`);
    assert.ok(Math.abs(o[6] - theirs[6]) <= 1, `LEGACY ${i} tone ${o[6]} ${theirs[6]}`);
  }
});

test('OS update messages are never let through', () => {
  for (const f of [0x70, 0x75, 0x76, 0x77]) assert.ok(def.neverSend([0xf0, 0x3e, 0x1e, 0x7f, f, 0, 0, 0xf7]));
  assert.equal(kindOf([0xf0, 0x3e, 0x1e, 0x7f, 0x77, 0, 0x2e, 0xf7]), null);
  assert.deepEqual([...decodeSettings([0xf0, 0x3e, 0x1e, 0x7f, 0x11, ...Array(17).fill(127), 0, 0xf7])], [..._test.SETTINGS && global.init()].map((v, i) => (i === 1 ? 127 : v)));
});
