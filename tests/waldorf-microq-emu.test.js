// Waldorf Micro Q: the editor's messages and texts against the unit's own OS 2.23, run in tools/waldorf/mq_emu.py.
// Skips without the OS image or the emulator (both stay on this computer).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import def from '../js/devices/defs/waldorf-microq.js';
import second from '../js/devices/defs/waldorf-microq.js?2'; // a definition of its own for the second unit: it knows the unit's mode
import * as X from '../js/devices/defs/waldorf-microq-codec.js';
import * as P from '../js/devices/defs/waldorf-microq-params.js';
import { formatParam, writeParam } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const ROM = 're/waldorf/mq/mq223.bin';
const TEXTS = 're/waldorf/mq/texts.json'; // names, ranges and texts, made by the OS's own routines (re/waldorf/mq/scripts/export.py)
const EMU = 'tools/waldorf/mq_emu.py';
const ok = fs.existsSync(ROM) && fs.existsSync(EMU) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
const opt = { skip: !ok };
const same = (a, b, what = 'the same bytes') => { // names the first differing bytes: offset, got, wanted
  const [x, y] = [Array.from(a), Array.from(b)];
  const diff = y.flatMap((v, i) => (x[i] === v ? [] : [`${i}: ${x[i]} not ${v}`]));
  assert.ok(x.length === y.length && !diff.length, `${what}; ${x.length} bytes, ${diff.length} differ: ${diff.slice(0, 40).join(', ')}`);
};
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const random = rng(1999);
const pick = ([min, max]) => min + Math.floor(random() * (max - min + 1));
const OCTAVES = new Set([1, 17, 33]);
const value = (check, i) => (check === X.soundCheck && OCTAVES.has(i) ? 16 + 12 * pick([0, 8]) : pick(check(i)));
const randomOf = (size, check, keep = () => false, init = () => []) => { const s = init(); return Uint8Array.from({ length: size }, (_, i) => (keep(i) ? s[i] : value(check, i))); };
const randomSound = () => randomOf(X.SOUND, X.soundCheck);
const randomMulti = () => randomOf(X.MULTI, X.multiCheck, (i) => i >= 32 && [0, 1, 7].includes((i - 32) % 22), X.initMulti);
const randomDrum = () => randomOf(X.DRUM, X.drumCheck, (i) => i < 288 && i % 9 === 4, X.initDrum); // the keys stay in order

/** A unit running its own program, and the api an editor page gets. */
function unit(def) {
  const waiting = [];
  const proc = spawn('python', ['-I', EMU, ROM], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: proc.stdout });
  lines.on('line', (l) => waiting.shift()?.(l));
  const call = (q) => new Promise((resolve, reject) => { waiting.push((l) => { const r = JSON.parse(l); if (r.error) reject(new Error(`${r.error} ${r.fault}`)); else resolve(r); }); proc.stdin.write(`${JSON.stringify(q)}\n`); });
  let left = [];
  async function send(out, { ms = 0 } = {}) {
    for (const m of list(out)) { const r = await call({ op: 'send', data: Array.from(m), ms: ms || def.gapAfter(Uint8Array.from(m)) }); left.push(...r.out); assert.equal(r.overruns, 0, 'no MIDI byte lost'); }
    const msgs = []; let from = -1; let end = 0;
    left.forEach((x, i) => { if (x === 0xf0) from = i; else if (x === 0xf7 && from >= 0) { msgs.push(Uint8Array.from(left.slice(from, i + 1))); from = -1; end = i + 1; } });
    left = left.slice(end);
    return msgs;
  }
  let tail = Promise.resolve();
  const queue = (b) => { tail = tail.then(() => send(b)); return tail; };
  async function request(b, { match, timeout = 3000 }) {
    await tail;
    const got = await send(b, { ms: 10 });
    const gap = def.gapAfter(Uint8Array.from(b)); // the next message waits as long after this one
    if (gap) got.push(...await send([[0xfe]], { ms: gap }));
    for (let t = 0; t < timeout && !got.some((x) => match(null, x)); t += 20) got.push(...await send([[0xfe]], { ms: 20 }));
    const raw = got.find((x) => match(null, x));
    if (!raw) throw new Error(`no answer to ${Array.from(b.slice(4, -1))}`);
    return { raw };
  }
  const ctx = { deviceId: 0x7f, channel: 0, data: {}, loaded: new Set(), names: {} };
  const g = { ctx, loadedKeys: ctx.loaded, can: () => true, error: (e) => { throw e; }, client: { pending: 0, send: queue, sendNow: queue, request } };
  const api = { g, ctx, send: (o) => { list(o).forEach(queue); }, setData: () => {} };
  return { call, send, request, ctx, api, settle: () => tail, obj: (k) => def.objects.find((o) => o.key === k), close: () => { proc.stdin.end(); lines.close(); } };
}
// Two units at once, each with its own tests.
const units = [];
const group = (name, def, define) => units.push([name, def, define]);

test('names, ranges and every value\'s text are the unit\'s', { skip: !fs.existsSync(TEXTS) }, () => {
  const T = JSON.parse(fs.readFileSync(TEXTS));
  // the display pads numbers with zeros, writes +0 and has its own degree sign
  const plain = (s) => String(s).replace('ß', '°').replace(/ \(\d\S*\)$/, '').replace(/(^|[^0-9.])0+(?=[0-9])/g, '$1').replace(/^\+(0%?)$/, '$1').replace(/\s+/g, ' ').trim().toLowerCase();
  let n = 0;
  const compare = (p, q, texts, min, what) => texts.forEach((t, j) => {
    const v = min + j;
    if (q.options && !q.options.some((o) => (o[0] ?? o.value) === v)) return; // octaves: steps of 12
    n++; assert.equal(plain(formatParam(q, v)), plain(t), `${what} ${p.label} ${v}`);
  });
  for (const [key, from] of [['sound', 'sound'], ['global', 'glob'], ['multi', 'multi']]) {
    const o = def.objects.find((x) => x.key === key); const d = o.init();
    for (const t of T[from]) {
      const p = o.params.find((x) => x.offset === t.i && !x.set);
      if (!t.texts || !p || p.readOnly || (key === 'sound' && t.i >= 128 && t.i < 160)) continue;
      compare(p, { ...p, ...(p.dynamic?.(d, {}) ?? {}) }, t.texts, t.min, `${key} ${t.i}`);
    }
  }
  assert.equal(T.fx.length, P.EFFECTS.length);
  const s = def.objects[0]; const shape = (l) => l.replace('*', '').replace(/[^a-z0-9]/gi, '').toLowerCase();
  T.fx.forEach((fx, type) => {
    assert.equal(shape(P.EFFECTS[type][0]), shape(fx.name));
    assert.equal(P.EFFECTS[type][1].length, fx.params.length, fx.name);
    for (const t of fx.params) {
      const d = X.initSound(); d[144] = type; if (type === 7) d[153] = t.name === 'Length*' ? 0 : 1;
      const p = s.params.find((x) => x.key === `s${144 + t.i}`); const q = { ...p, ...p.dynamic(d, {}) };
      assert.ok(!q.hidden, `${fx.name} ${t.name}`); assert.equal(shape(q.label), shape(t.name), fx.name);
      compare(p, q, t.texts, 0, fx.name);
      assert.equal(q.options ? q.options.length - 1 : q.max, t.max, `${fx.name} ${t.name}`);
    }
  });
  const d = X.initSound(); d[164] = 1; const q = s.params.find((x) => x.key === 's161').dynamic(d);
  T.clock.forEach((t, v) => assert.equal(plain(q.format(v)), plain(t), `clocked speed ${v}`));
  assert.ok(n > 28000, `${n} texts`);
});

group('sounds and settings', def, (a) => {
  test('identity; the starting settings are the unit\'s own', opt, async () => {
    const { raw } = await a.request([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], { match: (_m, x) => x[1] === 0x7e });
    assert.equal(X.identity(raw).version, '2.23'); assert.ok(def.identity(raw));
  });

  test('sounds: whole, every parameter live, stored, opened, in Sound mode', opt, async () => {
    const s = a.obj('sound'); const g = a.obj('global'); const { api, ctx } = a;
    await s.fetch(api); s.target.set('-1');
    const stored = new Map();
    for (const n of [0, 57, 100, 299]) { const d = randomSound(); stored.set(n, d); await a.send(s.slots.store(Math.floor(n / 100), n % 100, ctx, d)); assert.ok(await s.slots.stored(api, Math.floor(n / 100), n % 100, d)); }
    for (const rx of [0, 2]) {
      api.send(g.sendParam({ offset: 57 }, rx, Object.assign(X.initGlobal(), { 57: rx }), ctx));
      for (const [n, d] of stored) { const at = [Math.floor(n / 100), n % 100]; same(await s.slots.fetch(api, ...at), d, `sound ${X.soundSlot(...at)}`); same(await s.fetch(api), d); assert.equal(await s.slots.fetchName(api, ...at), s.name(d)); }
    }
    const d = randomSound();
    api.send(s.sendAll.build(d, ctx));
    same(await s.fetch(api), d);
    for (const p of s.params.filter((x) => !x.readOnly && !x.set)) { d[p.offset] = value(X.soundCheck, p.offset); api.send(s.sendParam(p, d[p.offset], d, ctx)); }
    for (const p of s.params.filter((x) => x.set && !x.whole)) { writeParam(d, p, p.options[pick([0, p.options.length - 1])][0]); api.send(s.sendParam(p, 0, d, ctx)); }
    same(await s.fetch(api), d, 'after one change of every parameter');
    for (const p of s.params.filter((x) => x.whole)) { writeParam(d, p, 1); api.send(s.sendParam(p, 1, d, ctx)); }
    same(await s.fetch(api), d, 'the envelopes\' triggers');
    const was = Uint8Array.from(d); const [name] = s.nameField; name.set(d, 'Hello World 1'); api.send(name.send(d, ctx, was));
    assert.equal(s.name(await s.fetch(api)), 'Hello World 1');
    await assert.rejects(s.slots.fetch(api, 3, 0), /memory card/);
  });

  test('an envelope\'s mode changed while its trigger is Single', opt, async () => {
    const s = a.obj('sound'); const { api, ctx } = a; const d = X.initSound(); d[208] = 0x20;
    api.send(s.sendAll.build(d, ctx)); same(await s.fetch(api), d);
    const p = s.params.find((x) => x.key === 's208'); writeParam(d, p, 3); api.send(s.sendParam(p, 3, d, ctx));
    same(await s.fetch(api), d);
  });

  test('settings: every parameter live and whole', opt, async () => {
    const o = a.obj('global'); const { api, ctx } = a;
    const d = await o.fetch(api); const was = Uint8Array.from(d);
    for (const p of o.params.filter((x) => !x.readOnly && x.offset !== 25)) { d[p.offset] = pick(X.globalCheck(p.offset)); api.send(o.sendParam(p, d[p.offset], d, ctx)); }
    same(await o.fetch(api), d);
    api.send(o.sendAll.build(was, ctx)); same(await o.fetch(api), was);
  });
});

group('multis, drum maps, dumps', second, (a, mode) => {
  test('multis and the sounds of their instruments: whole, live, stored; the mode is put back', opt, async () => {
    const s = a.obj('sound'); const m = a.obj('multi'); const { api, ctx } = a;
    assert.equal(await mode() & 1, 0); const first = await m.fetch(api); api.send(X.M.multiReq(0x7f, [0, 0])); same(await m.fetch(api), first, 'read from Sound mode'); await a.send(X.M.mode(0x7f, 0)); await m.slots.fetchName(api, 0, 1); assert.equal(await mode() & 1, 0, 'reading left the unit in Sound mode');
    try {
      const d = randomMulti();
      await a.send(m.slots.store(0, 9, ctx, d)); assert.ok(await m.slots.stored(api, 0, 9, d)); const odd = Uint8Array.from(d); odd[16] ^= 1; assert.equal(await m.slots.stored(api, 0, 9, odd), false);
      same(await m.slots.fetch(api, 0, 9), d); same(await m.fetch(api), d);
      for (const p of m.params.filter((x) => !x.readOnly && !x.picks)) { d[p.offset] = p.offset >= 32 && (p.offset - 32) % 22 === 7 ? pick([0, 1]) : pick(X.multiCheck(p.offset)); api.send(m.sendParam(p, d[p.offset], d, ctx)); }
      for (const v of [250, 403, 50, 419, 299]) { const p = m.params.find((x) => x.key === 'i3_0'); writeParam(d, p, v); api.send(m.sendParam(p, v, d, ctx)); same(await m.fetch(api), d, `instrument 4, sound ${v}`); }
      for (const i of [0, 3, 15]) {
        s.target.set(String(i));
        const x = await s.slots.fetch(api, 1, 10 + i);
        same(await s.fetch(api), x);
        x[78] = 10 + i; api.send(s.sendParam(s.params.find((q) => q.key === 's78'), x[78], x, ctx));
        same(await s.fetch(api), x, `instrument ${i + 1}`);
        const y = randomSound(); api.send(s.sendAll.build(y, ctx)); same(await s.fetch(api), y);
        for (const q of s.params.filter((z) => !z.set && z.offset >= 126 && z.offset < 163 && !z.readOnly).filter((_z, n) => n % 3 === i % 3)) { y[q.offset] = pick(X.soundCheck(q.offset)); api.send(s.sendParam(q, 0, y, ctx)); }
        same(await s.fetch(api), y, 'the effects of every instrument');
      }
      const now = await m.fetch(api);
      same([now[X.instAt(3)], now[X.instAt(3) + 1]], [1, 13], 'the instrument took the sound');
    } finally { s.target.set('-1'); }
    await s.fetch(api); assert.equal(await mode() & 1, 0);
  });

  test('drum maps: stored, and live while an instrument plays one', opt, async () => {
    const o = a.obj('drum'); const m = a.obj('multi'); const { api, ctx } = a;
    api.send(m.sendAll.build(X.initMulti(), ctx)); await a.settle();
    await assert.rejects(o.fetch(api), /No instrument plays a drum map/);
    const d = randomDrum();
    await a.send(o.slots.store(0, 7, ctx, d)); assert.ok(await o.slots.stored(api, 0, 7, d));
    same(await o.slots.fetch(api, 0, 7), d); assert.equal(await o.slots.fetchName(api, 0, 7), o.name(d));
    const x = X.initMulti(); const p = m.params.find((q) => q.key === 'i2_0'); writeParam(x, p, 407); api.send(m.sendParam(p, 407, x, ctx));
    same(await o.fetch(api), d, 'playing');
    for (const q of o.params.filter((y) => !y.readOnly && !y.set && !(y.offset < 288 && y.offset % 9 === 4))) { d[q.offset] = pick(X.drumCheck(q.offset)); api.send(o.sendParam(q, d[q.offset], d, ctx)); }
    same(await o.fetch(api), d, 'after one change of every parameter');
    const e = randomDrum(); api.send(o.sendAll.build(e, ctx)); same(await o.fetch(api), e);
  });

  test('complete dump: every kind answered; sent back, each part is read again and compared', opt, async () => {
    const { ctx } = a;
    const steps = second.fullDump.filter((x, i) => !x.optional && (i % 60 === 0 || i === 305 || i > 418));
    assert.equal(new Set(steps.map((x) => x.entry)).size, 6);
    for (const x of steps) {
      const { raw } = await a.request(x.bytes(ctx), { match: (_m, y) => x.accept(y) });
      const out = second.rewriteOnSend(raw, ctx);
      if (!out) continue;
      await a.send(out[0]); const w = second.awaitOnSend(Uint8Array.from(out[1]));
      const { raw: again } = await a.request(out[1], { match: (_m, y) => w.answer(y) });
      assert.ok(w.ok(again), x.label);
    }
  });
});

describe('the unit\'s own program', { concurrency: 2 }, () => {
  for (const [name, of, define] of units) {
    describe(name, { concurrency: 1 }, () => {
      const a = ok ? unit(of) : null;
      const mode = async () => X.parse((await a.request(X.M.modeReq(0x7f), { match: (_m, x) => X.parse(x)?.id === X.ID.mode })).raw).data[0];
      before(async () => { await a?.call({ op: 'boot' }); });
      after(() => a?.close());
      define(a, mode);
    });
  }
});
