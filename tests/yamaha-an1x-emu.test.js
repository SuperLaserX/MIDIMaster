// Yamaha AN1x: the editor against the unit's own operating system (1.04) in the project's emulator (tools/yamaha/an1x_unit.mjs with
// the ROM in re/; skipped without them), with the editor's own pauses. Not a check on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def from '../js/devices/defs/yamaha-an1x.js';
import * as F from '../js/devices/defs/yamaha-an1x-format.js';
import * as D from '../js/devices/defs/yamaha-an1x-data.js';
import { sampleShape } from '../js/devices/defs/yamaha-an1x-shapes.js';
import { paramRange, readParam, writeShown, formatParam } from '../js/core/model/memmap.js';

const ROM = new URL('../re/yamaha/an1x/rom/an1x.bin', import.meta.url), TOOL = new URL('../tools/yamaha/an1x_unit.mjs', import.meta.url);
const skip = existsSync(ROM) && existsSync(TOOL) ? false : 'no AN1x ROM or emulator here';
const [V, P, S] = def.objects, ctx = { deviceId: 0, channel: 0, data: {} };
const list = (out) => (Array.isArray(out[0]) ? out : [out]), by = (o, key) => o.params.find((p) => p.key === key);

let unit = null;
async function boot() {
  if (unit) { unit.u.back(); return unit; }
  const { unit: start, EDIT } = await import(TOOL.href);
  const u = start(), m = u.m;
  const send = (out) => list(out).forEach((b) => { m.in1.push(...b); m.ms(Math.max(def.minGap, def.gapAfter(b), Math.ceil(b.length * 0.32))); });
  const ask = (b) => { m.sci1Out = []; m.in1.push(...b); let t = 0; while (t < 4000 && !m.sci1Out.includes(0xf7)) { m.ms(5); t += 5; } const o = m.sci1Out.filter((x) => x !== 0xfe); if (t < def.gapAfter(b)) m.ms(def.gapAfter(b) - t); m.sci1Out = []; const at = o.indexOf(0xf0); return { r: at < 0 ? null : Uint8Array.from(o.slice(at, o.indexOf(0xf7, at) + 1)), t }; };
  const slow = [];
  const api = { ctx, send, g: { objectData: {}, client: { request: async (b, { match }) => { const { r, t } = ask(b); if (t > def.gapAfter(b)) slow.push(`${b.slice(4, 7)}: ${t}`); if (!r || !match(null, r)) throw new Error('no reply'); return { raw: r }; } } } };
  const edit = () => { const d = new Uint8Array(F.VOICE_SIZE); d.set(m.mem.subarray(0x229100, 0x229168)); return d; };
  return (unit = { u, m, send, api, slow, edit, EDIT });
}

test('AN1x OS: voice, patterns and system are read, stored and sent back as they are', { skip }, async () => {
  const { send, api, slow } = await boot();
  const d = await V.fetch(api);
  for (const p of V.params) { const v = { ...p, ...(p.dynamic?.(d, ctx) ?? {}) }, { min, max } = paramRange(v); if (!v.hidden) assert.ok(readParam(d, p) >= min && readParam(d, p) <= max, p.key); }
  const mine = F.setName(V.init(), 'Test'); sampleShape('sine', new Array(192).fill(128)).forEach((v, i) => F.setPoint(mine, 2, i, v));
  send(V.sendAll.build(mine, ctx));
  assert.deepEqual(await V.fetch(api), mine); // every value of the start voice is one the unit keeps
  for (const i of [0, 1, 127]) { send(V.slots.store(0, i, ctx, F.setName(Uint8Array.from(mine), `Slot ${i}`))); }
  for (const i of [0, 1, 127]) assert.equal(F.nameOf(await V.slots.fetch(api, 0, i)), `Slot ${i}`);
  assert.equal(await V.slots.stored(api, 0, 127, F.setName(Uint8Array.from(mine), 'Slot 127')), true);
  send(V.slots.recall(0, 127, ctx));
  assert.deepEqual(await V.fetch(api), F.setName(Uint8Array.from(mine), 'Slot 127'));
  const pat = P.init(); pat[6] = 33; pat[0x25] = 0;
  send(P.slots.store(0, 100, ctx, pat));
  assert.equal(await P.slots.stored(api, 0, 100, pat), true);
  const sys = await S.fetch(api); sys[5] = 2; sys[19] = 98;
  send(S.sendAll.build(sys, { ...ctx, data: { system: sys } }));
  assert.deepEqual(await S.fetch(api), sys);
  assert.deepEqual(slow, []); // the pauses cover the answers
});

test('AN1x OS: both ends of every setting are kept, nothing beyond them, nothing else moves', { skip }, async () => {
  const { send, api } = await boot();
  let n = 0;
  for (const round of [0, 1, 2]) {
    const d = V.init();
    d[F.VARI] = [4, 9, 12][round]; d[F.DELAY] = [0, 3, 4][round]; d[F.REVERB] = [0, 5, 7][round]; [F.VARI, F.DELAY, F.REVERB].forEach((t) => F.effectStart(d, t));
    d[F.ARP_SEQ] = round ? 1 : 0; d[F.KBD_MODE] = round === 2 ? 2 : 0; d[F.SCENE[0]] = round; d[F.SCENE[0] + F.ALGORITHM] = round;
    send(V.sendAll.build(d, ctx));
    for (const end of ['max', 'min']) {
      for (const p of V.params) {
        if (p.curve !== undefined || ['vtype', 'dtype', 'rtype', 'asel', 'amode', 's1_0f', 's2_0f', 'scene'].includes(p.key) || (round && /^(q|s[12]_[4-7])/.test(p.key))) continue;
        const v = { ...p, ...(p.dynamic?.(d, ctx) ?? {}) };
        if (v.hidden) continue;
        const value = v.options ? v.options.at(end === 'max' ? -1 : 0)[0] : paramRange(v)[end];
        if (!writeShown(d, p, value, ctx)) continue;
        send(V.sendParam(p, value, d, ctx)); n++;
      }
      const now = await V.fetch(api);
      F.settleTracks(d); // reading ends the waiting of tracks with the same parameter
      now[F.SEQ + 4] = d[F.SEQ + 4]; // the unit's own mark of an edited pattern
      assert.deepEqual([...now].map((x, i) => [i, x]).filter(([i, x]) => x !== d[i]), [], `round ${round} ${end}`);
    }
  }
  assert.ok(n > 1200, String(n));
  for (let k = 0; k < 15; k++) { // the start of every effect type is kept as it is
    const d = V.init();
    [[F.VARI, D.VARIATIONS], [F.DELAY, D.DELAYS], [F.REVERB, D.REVERBS]].forEach(([at, types]) => { d[at] = k % types.length; F.effectStart(d, at); });
    send(V.sendAll.build(d, ctx));
    assert.deepEqual(await V.fetch(api), d, `effect types ${k}`);
  }
  // one more than the highest is brought back to it
  for (const [key, over] of [['s1_32', 6], ['cat', 23], ['atype', 30], ['s1_45', 46], ['f0p', 57], ['v5', 3]]) {
    const d = V.init(); d[F.VARI] = 4; F.effectStart(d, F.VARI); send(V.sendAll.build(d, ctx));
    const p = by(V, key);
    send(F.change(ctx, F.addressAt(p.offset), p.size === 2 ? [0, over] : [over]));
    const v = { ...p, ...(p.dynamic?.(d, ctx) ?? {}) };
    assert.equal(readParam(await V.fetch(api), p), paramRange(v).max, key);
  }
});

test('AN1x OS: the settings that follow others change there as here; the scene mix', { skip }, async () => {
  const { send, api, m } = await boot(), d = V.init();
  send(V.sendAll.build(d, ctx));
  const steps = [['s1_0f', 1], ['s1_17', 4], ['s1_0f', 0], ['asel', 1], ['amode', 3], ['atype', 100], ['ahold', 2], ['asel', 0], ['asel', 1], ['amode', 2], ['ahold', 2], ['amode', 0], ['s1_48', 34], ['s1_49', -64], ['s1_48', 3], ['f3s', 2], ['f3s', 1]];
  for (const [key, v] of steps) {
    writeShown(d, by(V, key), v, ctx); send(V.sendParam(by(V, key), v, d, ctx));
    assert.deepEqual([...await V.fetch(api)].map((x, i) => [i, x]).filter(([i, x]) => x !== d[i] && i !== F.SEQ + 4), [], `${key} ${v}`);
  }
  let seed = 5; // the Free EG tracks: one track moves a parameter in a scene
  const rnd = (n) => { seed = (seed * 1103515245 + 12345) >>> 0; return (seed >>> 8) % n; };
  for (let i = 0; i < 150; i++) {
    const kind = rnd(2), p = by(V, `f${rnd(4)}${kind ? 'p' : 's'}`), v = kind ? [0, 5, 9][rnd(3)] : rnd(4);
    if (writeShown(d, p, v, ctx)) send(V.sendParam(p, v, d, ctx));
    assert.deepEqual(m.mem.slice(0x229160, 0x229168), d.slice(0x60, 0x68), `${i}: ${p.key} ${v}`);
    if (i % 10 === 9) { const x = await V.fetch(api); F.settleTracks(d); assert.deepEqual(x.slice(0x60, 0x68), d.slice(0x60, 0x68)); } // read: only what waits is dropped
  }
  assert.deepEqual(m.mem.slice(0x229160, 0x229168), d.slice(0x60, 0x68));
  let data = Uint8Array.from(d); data[F.SCENE_SELECT] = 3; data[F.SCENE[1] + 0x33] = 3;
  send(V.sendAll.build(data, ctx));
  const x = { ...api, get data() { return data; }, setData: (y) => { data = y; }, send };
  await V.actions.find((a) => a.label === 'Mix → scene 1').run(x);
  assert.ok([data[F.SCENE[0] + 0x33], d[F.SCENE[0] + 0x33], 3].includes(data[F.SCENE[0] + 0x33]));
  assert.deepEqual(await V.fetch(api), data);
});

test('AN1x OS: the display shows what the editor shows', { skip }, async () => {
  const { u, send, EDIT } = await boot(), M = u.m.mem;
  const plain = (s) => s.toLowerCase().replace(/ s$/, '').replace(/[^a-z0-9.]/g, '');
  const look = (rota, keys, key, value) => { const p = by(V, key), d = V.init(); u.back(); send(V.sendAll.build(d, ctx)); u.m.ms(1500); writeShown(d, p, value, ctx); send(V.sendParam(p, value, d, ctx)); u.turn(rota); u.press(keys[0], 130, 2000); let t; for (const k of keys) t = u.press(k, 130, 40); return [t[1], formatParam({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) }, readParam(d, p))]; };
  for (const [rota, keys, key, value] of [[EDIT.SYSTEM, [49, 2], 's1_2d', 77], [EDIT.SYSTEM, [32, 34], 's1_18', -12], [EDIT.SYSTEM, [49, 35], 's1_35', 100], [EDIT.SYSTEM, [16, 19], 's1_0a', 200], [EDIT.EFFECT, [12], 'tempo', 133], [EDIT.FREEEG, [20], 'flen', 85], [EDIT.ARP, [5], 'agate', 150]]) {
    const [there, here] = look(rota, keys, key, value);
    assert.equal(plain(there), plain(here), `${key}: "${there}" and "${here}"`);
  }
  assert.equal(M[0x229100 + 0x1a], 0);
});
