// The PSR-280 and PSR-350 editors against the units' own programs in an emulator (tools/yamaha/psr280_emu.mjs). Skipped without the images.
import test from 'node:test';
import assert from 'node:assert/strict';
import { _test as U280 } from '../js/devices/defs/yamaha-psr280.js';
import { _test as U350 } from '../js/devices/defs/yamaha-psr350.js';
import { _test as T } from '../js/devices/defs/yamaha-portable.js';
import { Psr280, haveRom } from '../tools/yamaha/psr280_emu.mjs';

const ctx = { channel: 0 }, param = (o, key) => o.params.find((p) => p.key === key), VOICE = { psr280: 0x42d59c, psr350: 0x41f368 };
let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };

for (const [id, U] of [['psr280', U280], ['psr350', U350]]) {
  const opt = haveRom(id) ? {} : { skip: 'no firmware image' }; let u;
  const put = (o, key, v, ms = 12) => { for (const m of param(o, key).send(v, ctx)) u.midiIn.push(...m); u.ms(ms); }, voice = (c) => { const a = VOICE[id] + 2 * c; return (u.mem[a] << 8) | u.mem[a + 1]; };
  test(`${id}: it says who it is, and every voice of the list is a sound of its own`, opt, () => {
    u = new Psr280(id); const def = U.def, r = u.talk([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]); assert.deepEqual(r.slice(5, 10), [0x43, ...def.identity.family, ...def.identity.model]);
    const seen = new Set(); for (const [v] of U.list) { put(U.channels, 'voice3', v); seen.add(voice(3)); } assert.equal(seen.size, U.list.length);
  });
  test(`${id}: every effect type is one of its own`, opt, () => {
    for (const r of T.EFFECT_ROWS.filter((x) => x.options)) { const seen = new Set(); for (const [v] of r.options) { put(U.effects, r.key, v, 40); seen.add(u.effects()[r.key]); } assert.equal(seen.size, r.options.length, r.key); }
  });
  test(`${id}: volume and tuning, to the ends of their ranges`, opt, () => {
    const tune = (v) => { put(U.effects, 'tuning', v, 30); return u.effects().tuning & 255; }; assert.equal(tune(128), 0); assert.equal(new Set(T.EFFECT_ROWS[4].max - T.EFFECT_ROWS[4].min ? Array.from({ length: 201 }, (_, i) => tune(28 + i) + (i > 100 ? 256 : 0)) : []).size, 201);
    put(U.effects, 'volume', 0, 30); assert.equal(u.effects().volume, 255); put(U.effects, 'volume', 127, 30); assert.equal(u.effects().volume, 0);
  });
  test(`${id}: whole pages of random values, then "GM on"`, opt, () => {
    const curve = (key, what) => Array.from({ length: 128 }, (_, v) => { put(U.channels, `${key}0`, v, 5); return u.part(0)[what ?? key]; });
    const curves = Object.fromEntries(['volume', 'expression', 'reverb', 'chorus', 'dsp', 'dry', ...(id === 'psr350' ? ['brightness', 'resonance', 'attack', 'release'] : [])].map((k) => [k, curve(k)])); for (const k of ['volume', 'reverb', 'dry']) assert.ok(new Set(curves[k]).size > 30, k);
    if (id === 'psr350') for (const k of ['brightness', 'resonance', 'attack', 'release']) assert.ok(new Set(curves[k]).size > 30, k);
    const check = (get) => { for (let c = 0; c < 16; c++) { const p = u.part(c); for (const r of U.rows.filter((x) => x.c === c)) { const k = r.key.replace(/\d+$/, ''), v = get(r); if (k === 'voice') assert.equal((p.msb << 14) | (p.lsb << 7), v & ~127, r.key); else if (curves[k]) assert.equal(p[k], curves[k][v], r.key); else if (k === 'fine') assert.equal((p.fine << 16) >> 16, 2 * (v - 64), r.key); else if (k === 'coarse') assert.equal((p.coarse << 24) >> 24, v - 64, r.key); else assert.equal(p[k], v, r.key); } } };
    for (let n = 0; n < 3; n++) {
      const d = U.channels.init(), want = new Map(); for (const r of U.rows) { const v = r.options ? r.options[rnd(r.options.length)][0] : (r.min ?? 0) + rnd((r.max ?? 127) - (r.min ?? 0) + 1); want.set(r, v); d[param(U.channels, r.key).offset] = 1; param(U.channels, r.key).set(d, v); }
      for (const m of U.channels.sendAll.build(d, ctx)) u.midiIn.push(...m); for (let i = 0; i < 100 && u.midiIn.length; i++) u.ms(40); u.ms(200); check((r) => want.get(r));
    }
    let data; U.channels.actions[0].run({ send: (m) => u.talk(m, 300), setData: (d) => { data = d; } }); check((r) => param(U.channels, r.key).get(data)); const e = u.effects(); for (const k of ['reverb', 'chorus', 'dsp']) { put(U.effects, k, param(U.effects, k).get(U.starts.effects()), 40); assert.equal(u.effects()[k], e[k], k); }
  });
}
