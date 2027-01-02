// The PSR-280 and PSR-350 editors against the units' own programs in an emulator (tools/yamaha/psr280_emu.mjs). Skipped without the images.
import test from 'node:test';
import assert from 'node:assert/strict';
import { _test as U280 } from '../js/devices/defs/yamaha-psr280.js';
import { _test as U350 } from '../js/devices/defs/yamaha-psr350.js';
import { _test as T } from '../js/devices/defs/yamaha-portable.js';
import psr350 from '../js/devices/defs/yamaha-psr350.js';
import { SPECS, ask } from '../js/devices/defs/yamaha-portable-read.js';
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

// ------------------------------------------------------------------ reading, and the page Panel of the PSR-350
const RAM = [0x400000, 0x440000];
const apiOf = (u, obj, data = obj.init()) => ({ obj, data, request: async (m, match, get) => { u.midiOut = []; u.midiIn.push(...m); for (let k = 0; k < 40 && !u.midiOut.includes(0xf7); k++) u.ms(30); const o = u.midiOut.filter((b) => b < 0xf8), i = o.indexOf(0xf0); u.midiOut = []; assert.ok(i >= 0, 'an answer'); const r = Uint8Array.from(o.slice(i, o.indexOf(0xf7, i) + 1)); assert.ok(match(r), 'the answer that was asked for'); return get(r); } });
const alive = (u) => assert.equal(u.talk([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], 80).slice(5, 6)[0], 0x43, 'it still answers');

for (const [id, name, U] of [['psr280', 'PSR-280', U280], ['psr350', 'PSR-350', U350]]) test(`${id}: both pages are read back as they were sent, and reading changes nothing`, haveRom(id) ? {} : { skip: 'no firmware image' }, async () => {
  const u = new Psr280(id); if (id === 'psr280') for (const end of [0x42d6f7, 0x42d607]) u.talk(ask(name, [0x42d500, end]), 700); // another read before: its end gives a nibble to the next start
  const kept = () => [SPECS[name].settings, ...SPECS[name].panel].map(([a, b]) => [...u.mem.subarray(a, b + 1)]);
  for (let n = 0; n < 2; n++) for (const obj of [U.channels, U.effects]) {
    const d = obj.init(); for (const p of obj.params) { const r = obj._rows.find((x) => x.key === p.key), v = r.options ? r.options[rnd(r.options.length)][0] : p.min + rnd(p.max - p.min + 1); d[p.offset] = 1; p.set(d, v); }
    for (const m of obj.sendAll.build(d, ctx)) u.midiIn.push(...m); for (let i = 0; i < 100 && u.midiIn.length; i++) u.ms(40); u.ms(300); const before = kept();
    const back = await obj.fetch(apiOf(u, obj, d)); assert.deepEqual(kept(), before); for (const p of obj.params) assert.equal(p.get(back), p.get(d), p.key);
    const blind = await obj.fetch(apiOf(u, obj)); for (const p of obj.params) { const a = p.get(blind), b = p.get(d); assert.ok(a === b || (!p.options && Math.abs(a - b) <= 4), `${p.key} ${a} ${b}`); }
  }
  // the whole memory: apart from what an identity request changes too, only the buffers for the long answer
  const q = ask(name, SPECS[name].settings), diff = (f) => { const b = u.mem.slice(...RAM); f(); const s = []; for (let i = 0; i < b.length; i++) if (u.mem[RAM[0] + i] !== b[i]) s.push(RAM[0] + i); return s; }; const idle = new Set(); for (let i = 0; i < 6; i++) for (const a of diff(() => { u.talk([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], 700); u.ms(300); })) idle.add(a);
  const more = diff(() => { u.talk(q, 900); }).filter((a) => !idle.has(a)); const [lo, hi] = [0, 1].map((i) => SPECS[name].settings[i]); assert.ok(!more.some((a) => a >= lo && a <= hi)); assert.ok(more.length < 1500, `only its MIDI buffers and stack: ${more.length} bytes`);
  for (const cut of [q.slice(0, 5), q.slice(0, 9), q.slice(0, -3), [...q.slice(0, -1), 1, 2, 3]]) { u.talk(cut.at(-1) === 0xf7 ? cut : [...cut, 0xf7], 700); alive(u); } u.talk(q.slice(0, 12), 100); alive(u);
});

test('psr350: the page Panel: the keys at switch-on, every style, sections, volume, parts', haveRom('psr350') ? {} : { skip: 'no firmware image' }, async () => {
  const u = new Psr280('psr350'), m = u.mem, panel = psr350.objects[2], P = (k) => ((p) => ({ get: (x) => x[p.offset], set: (x, v) => { x[p.offset] = v; }, ...p }))(param(panel, k)), read = () => panel.fetch(apiOf(u, panel)); alive(u);
  let d = await read(); assert.equal(P('gate').options.find(([v]) => v === P('gate').get(d))[1], 'Not available'); const state = () => [m[0x421055], m[0x421051], m[0x421bd2], m[0x421046]], before = state();
  const on = panel.init(); on[0] = 0x7f; for (const [k, v] of [['style', 5], ['section', 8], ['volume', 37], ['part0', 0]]) u.talk(P(k).send(v, ctx, on), 200); assert.deepEqual(state(), before, 'the unit ignores them without the keys');
  // switch-on with C#2, F2, G#2 and C#3 held: the keys put into the list that the keyboard scan fills
  u.reset(); for (let t = 0, done = false; t < 4500; t++) { u.ms(1); if (!done && (m[0x41cb36] & 0x80)) { for (const k of [0x31, 0x35, 0x38, 0x3d]) { const w = m[0x41cb35]; m[0x41ca34 + 2 * w] = 0x80 | k; m[0x41ca35 + 2 * w] = 0x40; m[0x41cb35] = (w + 1) & 0x7f; } done = true; } }
  u.midiOut = []; d = await read(); assert.equal(P('gate').options.find(([v]) => v === P('gate').get(d))[1], 'Available');
  const put = (k, v, ms = 60) => { P(k).set(d, v); u.talk(P(k).send(v, ctx, d), ms); };
  for (const [v, t] of P('style').options) { put('style', v); assert.equal(m[0x421055], v, t); const at = 0x4cfba + 4 * v, a = (m[at + 1] << 16) | (m[at + 2] << 8) | m[at + 3]; assert.equal(t.slice(t.indexOf(' ') + 1), String.fromCharCode(...m.subarray(a, a + 8)).split('\0')[0].trim()); }
  for (const [v] of P('section').options) { put('style', 7, 200); put('section', v, 300); const r = await read(); assert.equal(P('section').get(r), v); assert.equal(P('style').get(r), 7); }
  for (const v of [0, 37, 127]) { put('volume', v); assert.equal(P('volume').get(await read()), v); }
  for (let i = 0; i < 8; i++) { put(`part${i}`, 0); let r = await read(); for (let k = 0; k < 8; k++) assert.equal(P(`part${k}`).get(r), k === i ? 0 : 1); put(`part${i}`, 1); r = await read(); assert.equal(P(`part${i}`).get(r), 1); }
  // the chord: the notes that the parts of channels 11 to 16 play on the external clock
  m[0x4222f8] = 1; const clocks = (n) => { u.midiOut = []; for (let i = 0; i < n; i++) { u.midiIn.push(0xf8); u.ms(5); } const s = new Set(); let st = 0, e = []; for (const x of u.midiOut) { if (x >= 0xf8) continue; if (x & 0x80) { st = x; e = []; continue; } e.push(x); if (e.length === 2) { if ((st & 0xf0) === 0x90 && (st & 15) > 9 && e[1]) s.add(e[0] % 12); e = []; } } return [...s].sort((a, b) => a - b); };
  put('style', 0, 250); put('section', 8, 200); assert.equal(P('acmp').get(d = await read()), 0); u.midiIn.push(0xfa); assert.deepEqual(clocks(48), [], 'only the rhythm'); put('acmp', 0x7f); put('root', 0);
  for (const [t] of P('type').options) { put('type', t); let n = clocks(48); for (let i = 0; i < 8 && t !== 30 && !n.some((x) => x); i++) n = clocks(48); const table = 0x6359e + 6 * t, own = [...m.slice(table + 1, table + 1 + m[table])].map((x) => x % 12); assert.ok(n.some((x) => x) === (t !== 30) && n.every((x) => x === 0 || own.includes(x)), `${t}: ${n} of ${own}`); }
  put('type', 8); put('root', 7); assert.deepEqual(clocks(96), [2, 7, 10]); put('type', 0); put('bass', 11); assert.deepEqual(clocks(96), [2, 7, 11]); d = await read(); assert.deepEqual(['acmp', 'root', 'type', 'bass'].map((k) => P(k).get(d)), [0x7f, 7, 0, 11]);
  put('root', 12); assert.equal(P('root').get(d = await read()), 12); put('root', 4); put('acmp', 0); assert.deepEqual(clocks(48), []); d = await read(); assert.deepEqual([P('acmp').get(d), P('root').get(d)], [0, 12]);
  alive(u);
});
