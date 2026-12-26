// Waldorf Wave: the editor's messages against the unit's own system software 1.700, run in tools/waldorf/wave_emu.py
// (68000). Skips without the software or the emulator (both stay on this computer).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import def, { _test } from '../js/devices/defs/waldorf-wave.js';
import * as X from '../js/devices/defs/waldorf-wave-codec.js';
import * as P from '../js/devices/defs/waldorf-wave-params.js';
import { writeParam } from '../js/core/model/memmap.js';
import { wavetableHook, fitTable } from '../js/core/wavetable/hook.js';
import { generate } from '../js/core/wavetable/generate.js';
import { rng } from '../js/devices/generic/generator.js';

const ROM = ['re/tmp/waldorf-wave/w17.bin', 'z:/firmwares/Waldorf/Wave/w2sys_1700.bin'].find((f) => fs.existsSync(f));
const EMU = 'tools/waldorf/wave_emu.py';
const ok = !!ROM && fs.existsSync(EMU) && spawnSync('python', ['-I', '-c', 'import unicorn, capstone']).status === 0;
const opt = { skip: !ok };
// where the software keeps its data
const [SOUNDS, PERFS, GLOBAL, TUNING, VELOCITY, SOUND_MAP, PERF_MAP, TABLES, WAVES] = [0x118000, 0x128000, 0x148800, 0x148000, 0x148400, 0x148700, 0x148600, 0x148a00, 0x14ac80];
const PLAYING = 0x54740; // the performance the voices play
const obj = (k) => def.objects.find((o) => o.key === k);
const same = (a, b, what = 'the same bytes') => assert.ok(Buffer.from(a).equals(Buffer.from(b)), `${what}: ${Array.from(b).map((v, i) => (v !== a[i] ? `${i.toString(16)}: ${a[i]} not ${v}` : '')).filter(Boolean).slice(0, 8).join(', ')}`);
const random = rng(1993);
const pick = ([min, max, step]) => min + step * Math.floor(random() * (Math.floor((max - min) / step) + 1));

let proc; let lines;
const lost = 0;
const waiting = [];
const call = (q) => new Promise((resolve, reject) => { waiting.push((l) => { const r = JSON.parse(l); if (r.error) reject(new Error(r.error)); else resolve(r); }); proc.stdin.write(`${JSON.stringify(q)}\n`); });
const settle = (ms = 400) => call({ op: 'run', ms });
const mem = async (at, n) => { await tail; await settle(); return (await call({ op: 'mem', at, n })).data; };
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
/** Send as the app does: each message, then the definition's own pause. Answers the SysEx that came out. */
async function send(out, { quiet = 0 } = {}) {
  const got = [];
  for (const m of list(out)) { const r = await call({ op: 'send', data: Array.from(m), ms: Math.max(quiet ? 40 : 0, def.gapAfter(Uint8Array.from(m))), quiet }); got.push(...r.out); assert.equal(r.overruns, lost, `no MIDI byte lost (message ${m[4]?.toString(16)} ${Array.from(m.slice(5, 9))})`); }
  const msgs = []; let at = -1;
  got.forEach((x, i) => { if (x === 0xf0) at = i; else if (x === 0xf7 && at >= 0) { msgs.push(Uint8Array.from(got.slice(at, i + 1))); at = -1; } });
  return msgs;
}
async function answer(b, good) {
  let got = await send(b, { quiet: 20 });
  for (let i = 0; i < 20 && !got.some(good); i++) got = await send([[0xfe]], { quiet: 20 });
  const r = got.find(good);
  if (!r) throw new Error(`no answer to ${Array.from(b.slice(4, -2))}`);
  return r;
}
const ctx = { deviceId: 0x7f, channel: 0, data: {}, loaded: new Set(), names: {} };
const g = {
  ctx, loadedKeys: ctx.loaded, can: () => true, error: (e) => { throw e; },
  client: { pending: 0, send: (b) => queue(b), sendNow: (b) => queue(b), request: async (b, { match }) => { await tail; return { raw: await answer(b, (x) => match(null, x)) }; } },
};
let tail = Promise.resolve();
function queue(b) { tail = tail.then(() => send(b)); return tail; }
const api = { g, ctx, send: (o) => list(o).forEach((m) => queue(m)), setData: () => {} };
const load = async (key) => { const d = await obj(key).fetch(api); await tail; ctx.data[key] = d; ctx.loaded.add(key); return d; };
/** The current performance as the software holds it. */
const current = async () => { const n = (await mem(0x54b40, 2)); const e = await mem(0x105184, 2); const num = (n[0] << 8) | n[1]; return { n: num, d: await mem(e[0] === n[0] && e[1] === n[1] ? 0x105600 : PERFS + 512 * num, 512) }; };

before(async () => {
  if (!ok) return;
  proc = spawn('python', ['-I', EMU, ROM], { stdio: ['pipe', 'pipe', 'inherit'] });
  lines = createInterface({ input: proc.stdout });
  lines.on('line', (l) => waiting.shift()?.(l));
  await call({ op: 'boot' });
});
after(() => { proc?.stdin.end(); lines?.close(); });

const randomSound = () => X.cleanSound(Uint8Array.from({ length: X.SOUND }, (_, i) => pick(X.soundCheck(i))));
/** The panel program notes the instrument it shows in the performance played: bytes 18 and 0E of the instruments. */
const shown = (d) => { const x = Uint8Array.from(d); x[0x18] = 0; for (let i = 0; i < 8; i++) x[X.instAt(i) + 0x0e] = 0; return x; };
const randomPerf = () => X.cleanPerf(Uint8Array.from({ length: X.PERF }, (_, i) => pick(X.perfCheck(i))));

test('it answers once its SysEx port is on; the starting data is ours', opt, async () => {
  await assert.rejects(answer(Uint8Array.from(X.M.request(0x7f, 0x46)), () => true), /no answer/);
  await call({ op: 'poke', at: GLOBAL + 0x23, data: [1] }); // Miscellaneous Global Parameters, Sys Ex MIDI Port: out A
  const [id] = await send([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], { quiet: 20 });
  assert.equal(def.describeIdentity(id), 'Waldorf Wave');
  const d = await load('global');
  const want = X.initGlobal(); want[0x23] = 1;
  same(d.slice(0, 64), want.slice(0, 64));
  const s = X.parse(await answer(Uint8Array.from(X.M.request(0x7f, 0x40, 3)), () => true)).data;
  same(X.cleanSound(s.slice(3)), X.initSound());
});

test('sounds: stored in bank a, opened, every parameter live, whole to the edit buffer', opt, async () => {
  const s = obj('sound');
  const stored = Array.from({ length: 8 }, randomSound);
  for (const [n, d] of stored.entries()) await send(s.slots.store(0, n, ctx, d));
  const far = randomSound(); await send(s.slots.store(0, 101, ctx, far));
  for (const n of [0, 5, 7]) same(await s.slots.fetch(api, 0, n), stored[n], `sound ${n}`);
  await assert.rejects(s.slots.fetch(api, 0, 101), /a102 is now on instrument 1/);
  await tail;
  assert.equal(_test.unit.sounds[0], 101);
  const d = await s.slots.fetch(api, 0, 2);
  for (const p of s.params.filter((x) => !x.readOnly)) { d[p.offset] = pick(X.soundCheck(p.offset)); await send(s.sendParam(p, d[p.offset], d, ctx)); }
  await settle();
  same(await s.fetch(api), d, 'after one change of every parameter');
  const e = randomSound();
  await send(s.sendAll.build(e, ctx));
  same(await s.fetch(api), e, 'whole');
  same(await s.slots.fetch(api, 0, 5), stored[5], 'another sound');
  // another instrument has a sound of its own
  try {
    s.target.set('4');
    same(await s.slots.fetch(api, 0, 6), stored[6]);
    const p = s.params.find((x) => x.key === 's4f');
    const x = Uint8Array.from(stored[6]); x[0x4f] ^= 5; await send(s.sendParam(p, x[0x4f], x, ctx));
    same(await s.fetch(api), x);
  } finally { s.target.set('0'); }
  same(await s.fetch(api), stored[5]);
  const names = [];
  await s.slots.scanBank(api, 0, (i, n) => { names[i] = n; });
  assert.deepEqual([names[0], names[5]], [s.name(stored[0]), s.name(stored[5])]);
});

test('performances: read, every parameter live, stored in any slot, opened by number', opt, async () => {
  const m = obj('multi');
  const d = await load('multi');
  assert.equal((await current()).n, 247);
  for (const p of m.params.filter((x) => !x.readOnly && !x.bits)) {
    if (p.hidden && p.label === 'Selected') continue;
    writeParam(d, p, p.options ? p.options[Math.floor(random() * p.options.length)][0] : p.min + Math.floor(random() * (p.max - p.min + 1)));
    await send(m.sendParam(p, 0, d, ctx));
  }
  for (const p of m.params.filter((x) => x.bits)) { writeParam(d, p, random() < 0.5 ? 0 : 1); await send(m.sendParam(p, 0, d, ctx)); }
  same((await current()).d, d, 'in the unit\'s memory');
  same(await m.fetch(api), d, 'read again');
  const [a, b] = [randomPerf(), randomPerf()];
  await send(m.slots.store(0, 11, ctx, b)); await send(m.slots.store(0, 11, ctx, a)); await send(m.slots.store(1, 40, ctx, b)); // over one that plays external parts too
  assert.ok([a, b].every((x) => [0, 1, 2, 3, 4, 5, 6, 7].some((i) => x[X.extAt(i) + 9])));
  same(shown((await current()).d), shown(b), 'opens what was stored'); same(shown(await mem(PLAYING, 512)), shown(b), 'and plays it');
  same(shown(await mem(PERFS + 512 * 11, 512)), shown(a), 'A012'); same(shown(await mem(PERFS + 512 * 168, 512)), shown(b), 'B041');
  await assert.rejects(m.slots.fetch(api, 0, 11), /A012 is open on the unit/); await tail;
  assert.equal((await current()).n, 11);
  await assert.rejects(m.slots.fetch(api, 1, 40), /B041 is open on the unit/); await tail;
  assert.equal((await current()).n, 168);
  const c = randomPerf();
  await send(m.sendAll.build(c, ctx));
  same(shown((await current()).d), shown(c), 'the edit buffer'); same(shown(await mem(PERFS + 512 * 168, 512)), shown(b), 'the stored one');
  // with program changes for sounds only and the map on: switched for the store, then back
  ctx.data.global[0x24] = 1; ctx.data.global[0x06] = 1; await send(X.M.global(0x7f, ctx.data.global));
  await send(m.slots.store(1, 40, ctx, a)); await send(m.slots.store(1, 40, ctx, c));
  same(shown(await mem(PERFS + 512 * 168, 512)), shown(c), 'B041 once more');
  same(await mem(GLOBAL, 64), ctx.data.global.slice(0, 64), 'the settings');
  ctx.data.global[0x24] = 0; ctx.data.global[0x06] = 0; await send(X.M.global(0x7f, ctx.data.global));
});

test('settings, tables, maps, wavetables: written as the pages show them', opt, async () => {
  const o = obj('global');
  const d = await load('global');
  for (const p of o.params.filter((x) => !x.readOnly && ![0x0f, 0x23].includes(x.offset))) { d[p.offset] = pick(X.globalCheck(p.offset)); await send(o.sendParam(p, 0, d, ctx)); }
  for (const [i, f] of o.nameField.entries()) { f.set(d, `Name ${i}`); }
  await send(o.nameField[0].send(d, ctx));
  same(await o.fetch(api), d, 'global');
  for (const [key, at] of [['system', TUNING], ['utility', VELOCITY]]) {
    const t = obj(key);
    for (const n of [0, 3]) {
      t.target.set(String(n)); ctx.loaded.delete(key);
      const x = await load(key);
      for (const p of t.params.filter((q, i) => !q.readOnly && i % 9 === 0)) { x[p.offset] = 1 + Math.floor(random() * 127); await send(t.sendParam(p, 0, x, ctx)); }
      same(await t.fetch(api), x, key); same(await mem(at + n * x.length, x.length), x);
    }
    t.target.set('0');
  }
  const maps = obj('master');
  const x = Uint8Array.from({ length: 256 }, () => Math.floor(random() * 256));
  await send(maps.sendAll.build(x, ctx));
  const words = (l) => X.mapWords(l).flatMap((v) => [v >> 8, v & 255]);
  same(await mem(PERF_MAP, 256), words(x.slice(0, 128)), 'performance map'); same(await mem(SOUND_MAP, 256), words(x.slice(128)), 'sound map');
  assert.ok(def.skipOnSend(await answer(Uint8Array.from(X.M.request(0x7f, 0x47)), (r) => X.parse(r)?.id === 7)), 'the map it answers is known to be broken');
  const hook = wavetableHook(def);
  const table = fitTable({ name: 'Emu table', frameLength: 128, frames: generate('harmonics', { from: 1, to: 30 }, { frames: 61, frameLength: 128 }) }, hook).table;
  await hook.send(g, table, 127); await tail;
  const u = hook.toDevice(table);
  const at = TABLES + 0x8a * 63;
  assert.equal(String.fromCharCode(...await mem(at, 9)), 'Emu table');
  const list = await mem(at + 10, 122);
  same(list, P.positionData(u.list.map((k) => 300 + 61 * 15 + k)).slice(0, 122));
  same(await mem(WAVES + 64 * 61 * 15, 64 * u.waves.length), u.waves.flatMap((w) => Array.from(w)), 'waves');
  const pos = obj('setup'); pos.target.set('70');
  const w = pos.setName(P.positionData([0, 1, ...Array(58).fill(-1), 1299]), 'By hand');
  await send(pos.sendAll.build(w, ctx));
  same(await mem(TABLES + 0x8a * 6 + 10, 122), w.slice(0, 122));
});

test('a complete dump and a bulk dump sent back put every part where it was', opt, async () => {
  await call({ op: 'poke', at: GLOBAL + 0x24, data: [0] }); await call({ op: 'poke', at: GLOBAL + 0x06, data: [0] }); await load('global');
  const read = async () => { const out = []; for (const st of def.fullDump) { const r = def.requests.find((x) => x.label === st.request); out.push(await answer(Uint8Array.from(r.bytes(ctx)), st.accept)); } return out; };
  const back = (l) => def.tidySend(l.filter((r) => !def.skipOnSend(r, ctx)), ctx);
  const dump = await read();
  const s = obj('sound');
  for (const n of [1, 6]) await send(s.slots.store(0, n, ctx, X.initSound()));
  await send(X.M.velocity(0x7f, 2, Array(128).fill(5)));
  await send(back(dump));
  const again = await read();
  const data = (r) => { const m = X.parse(r); return m.id ? m.data : X.cleanSound(m.data.slice(3)); }; // a sound's first header byte is a leftover
  dump.forEach((r, i) => same(data(again[i]), data(r), def.fullDump[i].request));
  const [a, b] = [Array.from({ length: 128 }, randomSound), Array.from({ length: 12 }, randomPerf)];
  await send(back([X.M.bulk(0, 1), ...a.map((d, n) => X.M.sound(0, n, d)), X.M.bulk(0, 0), X.M.bulk(0, 1), ...b.map((d, n) => X.M.perf(0, 116 + n, d)), X.M.bulk(0, 0)].map((x) => Uint8Array.from(x))));
  const c = await mem(SOUNDS, 256 * 128);
  a.forEach((d, n) => same(c.slice(256 * n, 256 * n + 256), d, X.soundSlot(n)));
  for (const [n, d] of b.entries()) same(shown(await mem(PERFS + 512 * (116 + n), 512)), shown(d), X.perfSlot(116 + n));
});

test('Send as MIDI Tune: the extra tuning table gets the page, everything stored stays', opt, async () => {
  const AT = 0x15a800, o = obj('system'), kept = await mem(SOUNDS, 0x15a800 - SOUNDS);
  const d = Uint8Array.from({ length: 256 }, (_, i) => (i & 1 ? 15 + Math.floor(random() * 100) : Math.max(1, i >> 1)));
  await o.actions.find((a) => a.label === 'Send as MIDI Tune').run({ ...api, data: d });
  same(await mem(AT, 256), d);
  same(await mem(SOUNDS, 0x15a800 - SOUNDS), kept, 'the memory');
  await send([X.M.midiTune(5, o.init())]); same(await mem(AT, 256), d, 'another device number');
});
