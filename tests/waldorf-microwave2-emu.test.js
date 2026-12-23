// Waldorf Microwave II / XT: the editor's messages against the unit's own OS 2.33, run in tools/waldorf/mw2_emu.py.
// Skips without the OS image or the emulator (both stay on this computer).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import ii from '../js/devices/defs/waldorf-microwave2.js';
import xt from '../js/devices/defs/waldorf-microwavext.js';
import * as X from '../js/devices/defs/waldorf-microwave2-codec.js';
import * as P from '../js/devices/defs/waldorf-microwave2-params.js';
import { wavetableHook, fitTable } from '../js/core/wavetable/hook.js';
import { generate } from '../js/core/wavetable/generate.js';
import { rng } from '../js/devices/generic/generator.js';

const ROM = 're/waldorf/mw2/mw2_233.bin';
const EMU = 'tools/waldorf/mw2_emu.py';
const ok = fs.existsSync(ROM) && fs.existsSync(EMU) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
const opt = { skip: !ok };
const same = (a, b, what = 'the same bytes') => { // names the first differing bytes: offset, got, wanted
  const [x, y] = [Array.from(a), Array.from(b)];
  const diff = y.flatMap((v, i) => (x[i] === v ? [] : [`${i}: ${x[i]} not ${v}`]));
  assert.ok(x.length === y.length && !diff.length, `${what}; ${x.length} bytes, ${diff.length} differ: ${diff.slice(0, 40).join(', ')}`);
};
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const random = rng(1997);
const pick = ([min, max]) => min + Math.floor(random() * (max - min + 1));
// bytes the document calls reserved stay as in the starting data: the unit's memory keeps only some of their bits
const spare = (params) => new Set(params.filter((p) => p.readOnly).map((p) => p.offset));
const [SPARE, MSPARE] = [spare(P.SOUND_PARAMS), spare(P.MULTI_PARAMS)];
const randomSound = () => { const d = X.initSound().map((v, i) => (SPARE.has(i) ? v : pick(X.soundCheck(i)))); d[76] &= 7; return d; };
// the OS stores byte 23 of an instrument (reset) into its unused byte 25 too
const stored25 = (d) => Uint8Array.from(d, (v, i) => (i >= 32 && (i - 32) % 28 === 25 ? d[i - 2] : v));
const randomMulti = () => stored25(X.initMulti().map((v, i) => (MSPARE.has(i) ? v : pick(X.multiCheck(i)))));

/** A unit running its own program, and the api an editor page gets. */
function unit(def) {
  const waiting = [];
  const proc = spawn('python', ['-I', EMU, ROM], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: proc.stdout });
  lines.on('line', (l) => waiting.shift()?.(l));
  const call = (q) => new Promise((resolve, reject) => { waiting.push((l) => { const r = JSON.parse(l); if (r.error) reject(new Error(`${r.error} ${r.fault}`)); else resolve(r); }); proc.stdin.write(`${JSON.stringify(q)}\n`); });
  let left = [];
  async function send(out, { ms = 0, quiet = 0 } = {}) {
    let r;
    for (const m of list(out)) { r = await call({ op: 'send', data: Array.from(m), ms: ms || (def.gapAfter?.(Uint8Array.from(m)) ?? 0), quiet }); left.push(...r.out); assert.equal(r.overruns, 0, 'no MIDI byte lost'); u.screen = r.screen; }
    const msgs = []; let from = -1; let end = 0;
    left.forEach((x, i) => { if (x === 0xf0) from = i; else if (x === 0xf7 && from >= 0) { msgs.push(Uint8Array.from(left.slice(from, i + 1))); from = -1; end = i + 1; } });
    left = left.slice(end);
    return msgs;
  }
  let tail = Promise.resolve();
  const queue = (b) => { tail = tail.then(() => send(b)); return tail; };
  async function request(b, { match, timeout = 3000 }) {
    await tail;
    let got = await send(b, { ms: 10 });
    for (let t = 0; t < timeout && !got.some((x) => match(null, x)); t += 20) got = await send([[0xfe]], { ms: 20 });
    const raw = got.find((x) => match(null, x));
    if (!raw) throw new Error(`no answer to ${Array.from(b.slice(4, -1))}: ${u.screen}`);
    return { raw };
  }
  const ctx = { deviceId: 0x7f, channel: 0, data: {}, loaded: new Set(), names: {} };
  const g = { ctx, loadedKeys: ctx.loaded, can: () => true, error: (e) => { throw e; }, client: { pending: 0, send: queue, sendNow: queue, request } };
  const api = { g, ctx, send: (o) => { list(o).forEach(queue); }, setData: () => {} };
  const u = { def, call, send, request, g, ctx, api, settle: () => tail, obj: (k) => def.objects.find((o) => o.key === k), close: () => { proc.stdin.end(); lines.close(); } };
  return u;
}

let a; let b;
before(async () => { if (!ok) return; a = unit(ii); b = unit(xt); await Promise.all([a.call({ op: 'boot' }), b.call({ op: 'boot', xt: true })]); });
after(() => { a?.close(); b?.close(); });

test('identity: model and version; the starting data is the unit\'s own', opt, async () => {
  for (const [u, model] of [[a, 0], [b, 3]]) {
    const { raw } = await u.request([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], { match: (_m, x) => x[1] === 0x7e });
    assert.equal(X.identity(raw).version, '2.33');
    assert.ok(u.def.identity(raw));
    if (model !== undefined) assert.equal(X.identity(raw).model & 2, model & 2, `the ${model ? 'XT' : 'II'} has ${model ? 'an' : 'no'} XT front`);
  }
});

test('sounds: whole, every parameter live, stored, opened by number, in both modes', opt, async () => {
  const s = a.obj('sound'); const { api, ctx } = a;
  await s.fetch(api);
  s.target.set('-1');
  const stored = new Map();
  for (const n of [0, 5, 127, 128, 200, 255]) { const d = randomSound(); stored.set(n, d); await a.send(s.slots.store(n >> 7, n & 127, ctx, d)); }
  for (const [n, d] of stored) { same(await s.slots.fetch(api, n >> 7, n & 127), d, `sound ${X.slotName(n)}`); same(await s.fetch(api), d); assert.equal(await s.slots.fetchName(api, n >> 7, n & 127), s.name(d)); }
  const d = randomSound();
  a.api.send(s.sendAll.build(d, ctx));
  same(await s.fetch(api), d);
  for (const p of s.params.filter((x) => !x.readOnly && !x.set)) { d[p.offset] = pick(X.soundCheck(p.offset)); if (p.offset === 76) d[76] &= 7; a.api.send(s.sendParam(p, d[p.offset], d, ctx)); }
  same(await s.fetch(api), d, 'after one change of every parameter');
  const was = Uint8Array.from(d); s.setName(d, 'Hello World 1'); a.api.send(s.nameField.send(d, ctx, was));
  assert.equal(s.name(await s.fetch(api)), 'Hello World 1');
});

test('multis and the sounds of their instruments: whole, live, stored', opt, async () => {
  const s = a.obj('sound'); const m = a.obj('multi'); const { api, ctx } = a;
  try {
    const d = randomMulti();
    await a.send(m.slots.store(0, 9, ctx, d));
    same(await m.slots.fetch(api, 0, 9), d);
    same(await m.fetch(api), d);
    for (const p of m.params.filter((x) => !x.readOnly && !x.picks)) { d[p.offset] = pick(X.multiCheck(p.offset)); a.api.send(m.sendParam(p, d[p.offset], d, ctx)); }
    const p = m.params.find((x) => x.key === 'i3_0'); p.set(d, 200); a.api.send(m.sendParam(p, 200, d, ctx));
    same(await m.fetch(api), d, 'after one change of every parameter');
    for (const i of [0, 3, 7]) {
      s.target.set(String(i));
      const x = await s.slots.fetch(api, 1, 10 + i);
      same(await s.fetch(api), x);
      x[62] = 10 + i; a.api.send(s.sendParam(P.SOUND_PARAMS.find((q) => q.key === 's62'), x[62], x, ctx));
      same(await s.fetch(api), x, `instrument ${i + 1}`);
      const y = randomSound(); a.api.send(s.sendAll.build(y, ctx)); same(await s.fetch(api), y);
    }
    const now = await m.fetch(api);
    same([now[X.instAt(3)], now[X.instAt(3) + 1]], [1, 13], 'the instrument took the sound');
  } finally { s.target.set('-1'); }
  same((await s.fetch(api)).length, 256);
});

test('settings: every parameter live and whole', opt, async () => {
  const o = a.obj('global'); const { api, ctx } = a;
  const d = await o.fetch(api);
  const was = Uint8Array.from(d);
  for (const p of o.params.filter((x) => !x.readOnly && ![6, 27].includes(x.offset))) { d[p.offset] = pick(X.globalCheck(p.offset)); a.api.send(o.sendParam(p, d[p.offset], d, ctx)); }
  same(await o.fetch(api), d);
  a.api.send(o.sendAll.build(was, ctx));
  same(await o.fetch(api), was);
});

test('wavetables: sent into free waves, read back, seen by the Wave positions page', opt, async () => {
  const hook = wavetableHook(ii); const { api, g, ctx } = a;
  const make = (n, kind) => fitTable({ name: 't', frameLength: 128, frames: generate(kind, { from: 1, to: 30 }, { frames: n, frameLength: 128 }) }, hook).table;
  await hook.send(g, make(20, 'harmonics'), 96); await a.settle();
  const first = await hook.read(g, 96);
  assert.equal(first.frames.length, 20);
  await hook.send(g, make(30, 'harmonics'), 97); await a.settle();
  (await hook.read(g, 96)).frames.forEach((f, i) => same(f, first.frames[i], 'the first table kept its waves'));
  assert.equal((await hook.read(g, 97)).frames.length, 30);
  const o = a.obj('setup'); o.target.set('97');
  const d = await o.fetch(api);
  P.setPosition(d, 7, 123); a.api.send(o.sendParam(null, 123, d, ctx));
  same(await o.fetch(api), d);
});

test('complete dump: the unit answers every request, and the library sends every part back', opt, async () => {
  const { ctx } = b;
  const steps = xt.fullDump.filter((_, i) => i % 23 === 0 || i > 640);
  for (const s of steps) { const { raw } = await b.request(s.bytes(ctx), { match: (_m, x) => s.accept(x) }); assert.ok(X.parse(raw), s.label); }
  const { raw } = await b.request(X.M.soundReq(0x7f, X.soundAt(3)), { match: (_m, x) => X.parse(x)?.id === X.ID.sound });
  const [item] = xt.libraryItems([raw]);
  same(xt.objects[0].fromSyx(item.msgs.map((m) => Uint8Array.from(m))), item.data);
});

test('XT: the delays are types 32 to 34', opt, async () => {
  const s = b.obj('sound'); const { api, ctx } = b;
  s.target.set('-1');
  const d = X.initSound(); d[76] = 33; d[81] = 60;
  api.send(s.sendAll.build(d, ctx));
  same(await s.fetch(api), d);
});
