// Waldorf Microwave (1): the editor's messages against the unit's own OS 2.00, run in tools/waldorf/mw1_emu.py (68000).
// Skips without the OS image or the emulator (both stay on this computer).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import def from '../js/devices/defs/waldorf-microwave.js';
import * as X from '../js/devices/defs/waldorf-microwave-codec.js';
import * as P from '../js/devices/defs/waldorf-microwave-params.js';
import { wavetableHook, fitTable } from '../js/core/wavetable/hook.js';
import { generate } from '../js/core/wavetable/generate.js';
import { rng } from '../js/devices/generic/generator.js';

const ROM = 're/waldorf/mw1/fw/mw200.bin';
const EMU = 'tools/waldorf/mw1_emu.py';
const ok = fs.existsSync(ROM) && fs.existsSync(EMU) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
const opt = { skip: !ok };
const obj = (k) => def.objects.find((o) => o.key === k);
const same = (a, b, what = 'the same bytes') => assert.deepEqual(Array.from(a), Array.from(b), what);
const random = rng(1994);
const pick = ([min, max, step]) => min + step * Math.floor(random() * (Math.floor((max - min) / step) + 1));

let proc; let lines;
const waiting = [];
const call = (q) => new Promise((resolve, reject) => { waiting.push((l) => { const r = JSON.parse(l); if (r.error) reject(new Error(r.error)); else resolve(r); }); proc.stdin.write(`${JSON.stringify(q)}\n`); });
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
/** Send as the app does: each message, then the definition's own pause. Answers the SysEx that came out. */
async function send(out, { quiet = 0 } = {}) {
  const got = [];
  for (const m of list(out)) { const r = await call({ op: 'send', data: Array.from(m), ms: Math.max(quiet ? 40 : 0, def.gapAfter(Uint8Array.from(m))), quiet }); got.push(...r.out); assert.equal(r.overruns, 0, `no MIDI byte lost (message ${m[4]?.toString(16)})`); }
  const msgs = []; let at = -1;
  got.forEach((x, i) => { if (x === 0xf0) at = i; else if (x === 0xf7 && at >= 0) { msgs.push(Uint8Array.from(got.slice(at, i + 1))); at = -1; } });
  return msgs;
}
/** A request and its answer, which may take up to 3 s to start. */
async function answer(b, ok1 = () => true) {
  let got = await send(b, { quiet: 20 });
  for (let i = 0; i < 60 && !got.some(ok1); i++) got = await send([[0xfe]], { quiet: 20 });
  const r = got.find(ok1);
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
const ask = async (id, ...d) => { await tail; return X.parse(await answer(X.M.request(0x7f, id, ...d))).data; };

before(async () => {
  if (!ok) return;
  proc = spawn('python', ['-I', EMU, ROM], { stdio: ['pipe', 'pipe', 'inherit'] });
  lines = createInterface({ input: proc.stdout });
  lines.on('line', (l) => waiting.shift()?.(l));
  await call({ op: 'boot', init: true });
});
after(() => { proc?.stdin.end(); lines?.close(); });

const randomSound = () => X.cleanSound(Uint8Array.from({ length: X.SOUND }, (_, i) => pick(X.soundCheck(i))));
const randomMulti = () => X.cleanMulti(Uint8Array.from({ length: X.MULTI }, (_, i) => pick(X.multiCheck(i))));

test('version, starting data and settings', opt, async () => {
  assert.equal(String.fromCharCode(...await ask(0)), '020094037\0');
  same(await ask(2), X.initSound());
  same(await ask(3), X.initMulti());
  same(await ask(0x0a), X.initGlobal().slice(0, 18));
  assert.equal((await ask(1)).length, 4);
});

test('sounds: whole, every parameter live, stored, opened by number', opt, async () => {
  const s = obj('sound');
  const stored = [];
  for (let n = 0; n < 12; n++) {
    const d = randomSound(); stored[n * 5] = d;
    await send(s.slots.store(0, n * 5, ctx, d));
  }
  for (let n = 0; n < 12; n++) same(await s.slots.fetch(api, 0, n * 5), stored[n * 5], `sound ${n * 5}`);
  const d = randomSound();
  await send(s.sendAll.build(d, ctx));
  same(await s.fetch(api), d);
  for (const p of s.params.filter((x) => !x.readOnly)) { d[p.offset] = pick(X.soundCheck(p.offset)); await send(s.sendParam(p, d[p.offset], d, ctx)); }
  same(await s.fetch(api), d, 'after one change of every parameter');
  const names = [];
  await s.slots.scanBank(api, 0, (i, n) => { names[i] = n; });
  same(names.filter((_, i) => stored[i]), stored.filter(Boolean).map((x) => s.name(x)));
  await assert.rejects(s.slots.fetch(api, 1, 3), /card/);
});

test('multis and the sounds of their instruments: whole, live, stored', opt, async () => {
  const [s, m] = [obj('sound'), obj('multi')];
  const d = randomMulti(); d[6] = 7;
  for (let i = 0; i < 8; i++) d[X.instAt(i) + 2] &= 63;
  await send(m.slots.store(0, 9, ctx, d));
  same(await m.slots.fetch(api, 0, 9), d);
  same(await m.fetch(api), d);
  for (const p of m.params.filter((x) => !x.readOnly && !x.picks)) { d[p.offset] = pick(X.multiCheck(p.offset)); await send(m.sendParam(p, d[p.offset], d, ctx)); }
  same(await m.fetch(api), d, 'after one change of every parameter');
  try {
    const count = m.params.find((p) => p.key === 'm6');
    d[6] = 2; await send(m.sendParam(count, 2, d, ctx));
    s.target.set('3');
    await assert.rejects(s.fetch(api), /uses 3 instruments/);
    d[6] = 7; await send(m.sendParam(count, 7, d, ctx));
    for (let i = 0; i < 8; i++) {
      s.target.set(String(i));
      const x = await s.slots.fetch(api, 0, 5 * i);
      same(x, X.soundsOf(await answer(X.M.request(0x7f, 0x10)))[5 * i], `sound of instrument ${i + 1}`);
      const p = s.params.find((q) => q.key === 's60');
      x[60] = 10 + i; await send(s.sendParam(p, x[60], x, ctx));
      same(await s.fetch(api), x);
      const y = randomSound();
      await send(s.slots.store(0, 40 + i, ctx, y));
      same(await s.slots.fetch(api, 0, 40 + i), y);
    }
  } finally { s.target.set('-1'); }
});

test('settings, tables, maps: every parameter live and whole', opt, async () => {
  const o = obj('global');
  const d = await o.fetch(api);
  for (const p of o.params.filter((x) => x.offset < 18)) { d[p.offset] = pick(X.globalCheck(p.offset)); await send(o.sendParam(p, d[p.offset], d, ctx)); }
  d[19] = 1; d[20] = 5; await send(o.sendParam(o.params.find((p) => p.offset === 19), 1, d, ctx));
  same(await o.fetch(api), d);
  d.set(X.initGlobal()); await send(o.sendAll.build(d, ctx));
  same(await o.fetch(api), d);
  for (const [key, max] of [['system', 127], ['utility', 127], ['master', 63]]) {
    const t = obj(key);
    const x = await t.fetch(api);
    for (const p of t.params.filter((q, i) => !q.readOnly && (key !== 'master' || i % 40 === 0))) { x[p.offset] = 1 + Math.floor(random() * max); await send(t.sendParam(p, x[p.offset], x, ctx)); }
    same(await t.fetch(api), x, `${key} live`);
    const y = Uint8Array.from(x, () => Math.floor(random() * (max + 1)));
    await send(t.sendAll.build(y, ctx));
    same(await t.fetch(api), y, `${key} whole`);
  }
});

test('wavetables: sent into free waves, read back, seen by the Wave positions page', opt, async () => {
  const hook = wavetableHook(def);
  const make = (n, kind) => fitTable({ name: 't', frameLength: 128, frames: generate(kind, { from: 1, to: 30 }, { frames: n, frameLength: 128 }) }, hook).table;
  await hook.send(g, make(20, 'harmonics'), 32); await tail;
  const first = await hook.read(g, 32);
  assert.equal(first.frames.length, 20);
  same(hook.toDevice(first).waves.flatMap((w) => Array.from(w)), hook.toDevice(make(20, 'harmonics')).waves.flatMap((w) => Array.from(w)));
  await hook.send(g, make(30, 'harmonics'), 33); await tail;
  const again = await hook.read(g, 32);
  again.frames.forEach((f, i) => same(f, first.frames[i], 'the first table kept its waves'));
  await assert.rejects(hook.send(g, make(20, 'harmonics'), 34), /different waves/);
  const o = obj('setup');
  const d = await o.fetch(api);
  assert.equal(P.positionList(d).filter((n) => n >= 0).length, 20);
  P.setPosition(d, 1, 300); await send(o.sendParam(null, 300, d, ctx));
  same(await o.fetch(api), d);
});

test('a complete dump sent back leaves the unit as it was', opt, async () => {
  const read = async () => { const out = []; for (const st of def.fullDump) { const r = def.requests.find((x) => x.label === st.request); out.push(await answer(r.bytes(ctx), st.accept)); } return out; };
  const dump = await read();
  await send(X.M.storeSound(0x7f, 0, 3)); await send(X.M.globalParam(0x7f, 0, 5)); await send(X.M.velocityParam(0x7f, 0, 9, 99));
  await send(dump);
  const again = await read();
  dump.forEach((m, i) => assert.ok(Buffer.from(m).equals(Buffer.from(again[i])), def.fullDump[i].request));
});
