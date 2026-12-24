// Yamaha VL1: the editor against the unit's own operating system (V2.00) in the project's emulator (tools/yamaha/vl1_emu.mjs with
// the ROM in re/; skipped without them), with the editor's own pauses. Not a check on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import def from '../js/devices/defs/yamaha-vl1.js';
import * as F from '../js/devices/defs/yamaha-vl1-format.js';
import { paramRange, readParam } from '../js/core/model/memmap.js';

const ROM = new URL('../re/yamaha/vl1/rom/vl1.bin', import.meta.url), TOOL = new URL('../tools/yamaha/vl1_emu.mjs', import.meta.url);
const skip = existsSync(ROM) && existsSync(TOOL) ? false : 'no VL1 ROM or emulator here';
const obj = (key) => def.objects.find((o) => o.key === key), V = obj('voice'), ctx = { deviceId: 0, channel: 0, data: {} };
const RAM = [0x441450, 0x4414bc, 0x441a84];

let unit = null;
async function boot() {
  if (unit) return unit;
  const { Vl1 } = await import(TOOL.href);
  const m = new Vl1(readFileSync(ROM));
  m.run(24000);
  const send = (b) => { m.midi(Array.from(b)); m.run(Math.max(def.minGap, def.gapAfter(b), b.length * 0.32)); };
  const ask = (b, end = 6000) => { m.take(); m.midi(Array.from(b)); for (let t = 0; t < end; t += 10) { m.run(10); if (m.out.includes(0xf7)) break; } const o = m.take().filter((x) => x !== 0xfe), a = o.indexOf(0xf0); m.run(350); return a < 0 ? null : Uint8Array.from(o.slice(a, o.indexOf(0xf7) + 1)); };
  const api = { ctx, g: { objectData: {}, client: { request: async (b, { match }) => { const r = ask(b); if (!r || !match(null, r)) throw new Error('no reply'); return { raw: r }; } } } };
  const voice = () => Uint8Array.from({ length: F.VOICE_SIZE }, (_, i) => m.r8(i < 108 ? RAM[0] + i : i < 1588 ? RAM[1] + i - 108 : RAM[2] + i - 1588));
  return (unit = { m, send, api, voice });
}

test('VL1 OS: voices, system and micro tunings are read, stored and sent back as they are', { skip }, async () => {
  const { send, api, voice, m } = await boot();
  const sys = await obj('system').fetch(api);
  assert.equal(sys.length, F.SYSTEM_SIZE);
  const d = await V.fetch(api);
  assert.deepEqual(d, voice());
  for (const p of F.VOICE_PARAMS) { const v = { ...p, ...(p.dynamic?.(d, ctx) ?? {}) }; if (!v.hidden) assert.ok(readParam(d, p) >= v.min && readParam(d, p) <= v.max, p.key); }
  const mine = F.setName(F.voiceInit(), 'Test'); mine[F.VOICE_MODE] = 1; mine[47] = 77;
  send(V.sendAll.build(mine, ctx)); m.run(300);
  assert.deepEqual(voice(), mine);
  send(V.slots.store(7, 15, ctx, mine));
  assert.equal(await V.slots.stored(api, 7, 15, mine), true);
  send(V.slots.recall(0, 1, ctx)); m.run(1200);
  assert.deepEqual(await V.fetch(api), await V.slots.fetch(api, 0, 1));
  send(V.slots.recall(7, 15, ctx)); m.run(1200);
  assert.deepEqual(await V.fetch(api), mine);
  const T = obj('tuning'), t = F.setText(F.tuningInit(), 256, 10, 'Mine'); t[40] = 3;
  send(T.slots.store(0, 1, ctx, t));
  assert.equal(await T.slots.stored(api, 0, 1, t), true);
  // I-1 as delivered is the equal temperament of the Init tuning, and the presets have the list's names
  assert.deepEqual((await T.slots.fetch(api, 0, 0)).subarray(0, 256), F.tuningInit().subarray(0, 256));
  for (const i of [0, 1, 47, 83]) assert.equal(T.name(await T.slots.fetch(api, 1, i)), F.TUNING_NAMES[i]);
  // Memory Protect: a store is refused, and noticed
  send(F.change(ctx, F.SYSTEM, 0, 24, [1]));
  send(V.slots.store(0, 5, ctx, mine));
  assert.equal(await V.slots.stored(api, 0, 5, mine), false);
  send(F.change(ctx, F.SYSTEM, 0, 24, [0]));
  send(obj('system').sendAll.build(sys, ctx));
  assert.deepEqual(await obj('system').fetch(api), F.systemToSend(sys, ctx));
});

test('VL1 OS: every voice parameter by its own message, highest and lowest', { skip }, async () => {
  const { send, voice, m } = await boot();
  const d = F.voiceInit(); d[F.VOICE_MODE] = 1; d[F.FBD] = 3; d[F.REV] = 1;
  let n = 0;
  for (const mod of [1, 2, 3, 4, 5, 6, 7, 8, 9]) {
    send(V.sendAll.build(d, ctx));
    d[F.MOD] = mod; send(F.change(ctx, F.COMMON, 0, F.MOD, [mod])); m.run(500);
    d.set(voice());
    for (const end of ['max', 'min']) {
      const sent = [];
      for (const p of F.VOICE_PARAMS) {
        if (/^c(16|17|53|56|61|75|95)$/.test(p.key) || (mod > 1 && !p.key.startsWith('mod')) || F.needsWhole(p, d)) continue; // (a whole voice: the test above)
        if (mod === 5 && p.offset === 64) continue;
        const v = { ...p, ...(p.dynamic?.(d, ctx) ?? {}) };
        if (v.hidden) continue;
        p.set(d, v.options ? v.options.at(end === 'max' ? -1 : 0)[0] : paramRange(v)[end]);
        send(F.sendVoiceParam(p, 0, d, ctx)); sent.push(p); n++;
      }
      m.run(300);
      const now = voice();
      for (const p of sent) assert.equal(readParam(now, p), readParam(d, p), `${p.key} ${p.label} ${end}`);
    }
  }
  assert.ok(n > 4500, String(n));
});

test('VL1 OS: every system setting by its own message', { skip }, async () => {
  const { send, api } = await boot();
  const S = obj('system'), was = await S.fetch(api), d = Uint8Array.from(was);
  for (const end of ['max', 'min']) {
    for (const p of F.SYSTEM_PARAMS) { if ([24, 38].includes(p.offset)) continue; p.set(d, paramRange(p)[end]); send(S.sendParam(p, readParam(d, p), d, ctx)); }
    assert.deepEqual(await S.fetch(api), d, end);
  }
  for (const b of S.nameField.send(S.nameField.set(d, 'Hello VL1'), ctx, new Uint8Array(64))) send(b);
  assert.equal(S.nameField.get(await S.fetch(api)), 'Hello VL1');
  send(S.sendAll.build(was, ctx));
});
