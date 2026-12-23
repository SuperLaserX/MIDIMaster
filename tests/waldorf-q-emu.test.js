// Waldorf Q and Q+: the editors' messages and texts against the units' own OS 3.02 and 3.54, run in tools/waldorf/q_emu.py.
// Skips without the OS image or the emulator (both stay on this computer).
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import def from '../js/devices/defs/waldorf-q.js';
import { qEditor } from '../js/devices/defs/waldorf-q-common.js'; // a definition of its own for each unit: it knows the unit's mode
import { codec } from '../js/devices/defs/waldorf-q-codec.js';
import * as P from '../js/devices/defs/waldorf-q-params.js';
import * as MQ from '../js/devices/defs/waldorf-microq-codec.js';
import { soundToQ } from '../js/devices/defs/waldorf-q-convert.js';
import { formatParam, writeParam } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const DIR = 're/waldorf/q';
const EMU = 'tools/waldorf/q_emu.py';
const image = (plus) => `${DIR}/${plus ? 'qp354' : 'q302'}.bin`;
const TEXTS = (plus) => `${DIR}/texts_${plus ? 'qp354' : 'q302'}.json`; // names, ranges and texts, made by the OS's own routines (re/waldorf/q/scripts/export.py)
const ok = [image(false), image(true), EMU].every((f) => fs.existsSync(f)) && spawnSync('python', ['-I', '-c', 'import unicorn']).status === 0;
const [X, X2] = [codec(false), codec(true)];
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
const EFFECTS = new Set([128, 144]);
const value = (check, i) => (check === X.soundCheck && EFFECTS.has(i) ? pick([0, 9]) : check === X.drumCheck && (i === 288 || i === 304) ? pick([0, 9]) : check === X.soundCheck && OCTAVES.has(i) ? 16 + 12 * pick([0, 8]) : pick(check(i)));
const randomOf = (size, check, keep = () => false, init = () => []) => { const s = init(); return Uint8Array.from({ length: size }, (_, i) => (keep(i) ? s[i] : value(check, i))); };
const randomSound = () => randomOf(X.SOUND, X.soundCheck);
const randomMulti = () => randomOf(X.MULTI, X.multiCheck, (i) => i >= 32 && [0, 1, 7].includes((i - 32) % 22), X.initMulti);
const randomPattern = () => randomOf(X.PATTERN, X.patternCheck);
const randomDrum = () => randomOf(X.DRUM, X.drumCheck, (i) => i < 288 && i % 9 === 4, X.initDrum); // the keys stay in order

/** A unit running its own program, and the api an editor page gets. */
function unit(def, plus) {
  const waiting = [];
  const proc = spawn('python', ['-I', EMU, image(plus)], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = createInterface({ input: proc.stdout });
  lines.on('line', (l) => waiting.shift()?.(l));
  const call = (q) => new Promise((resolve, reject) => { waiting.push((l) => { const r = JSON.parse(l); if (r.error) reject(new Error(`${r.error} ${r.fault}`)); else resolve(r); }); proc.stdin.write(`${JSON.stringify(q)}\n`); });
  let left = []; let lost = 0; let repeats = 0;
  async function send(out, { ms = 0 } = {}) {
    for (const m of list(out)) {
      // some seconds after a change the unit writes its state into the flash memory and hears nothing for 3 ms: that message again
      for (let again = 0; ; again++) {
        const r = await call({ op: 'send', data: Array.from(m), ms: ms || def.gapAfter(Uint8Array.from(m)) }); left.push(...r.out);
        if (r.overruns === lost) break;
        lost = r.overruns; assert.ok(again < 2 && ++repeats < 20, 'no MIDI byte lost');
      }
    }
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
  return { def, call, send, request, ctx, api, settle: () => tail, obj: (k) => def.objects.find((o) => o.key === k), close: () => { proc.stdin.end(); lines.close(); } };
}
// Two units at once, each with its own tests.
const units = [];
const group = (name, plus, define) => units.push([name, plus, define]);

for (const plus of [false, true]) test(`names, ranges and every value's text are the ${plus ? 'Q+' : 'Q'}'s`, { skip: !fs.existsSync(TEXTS(plus)) }, () => {
  const T = JSON.parse(fs.readFileSync(TEXTS(plus))); const { objects } = plus ? qEditor(true) : def;
  // the display pads numbers with zeros, writes +0 and has its own degree sign; two texts are written out here
  const plain = (s) => String(s).replace('ß', '°').replace(/ \([0-9A-F]{2}\)$/, '').replace(/ \(\d\S*\)$/, '').replace(/(^|[^0-9.])0+(?=[0-9])/g, '$1').replace(/^\+(0%?)$/, '$1').replace('Shape ', '').replace(/^Triangl$/, 'Triangle').replace(/\s+/g, ' ').trim().toLowerCase();
  let n = 0;
  const compare = (p, q, texts, min, what) => texts.forEach((t, j) => {
    const v = min + j;
    if (q.options && !q.options.some((o) => (o[0] ?? o.value) === v)) return; // octaves: steps of 12
    n++; assert.equal(plain(formatParam(q, v)), plain(t), `${what} ${p.label} ${v}`);
  });
  for (const [key, from] of [['sound', 'sound'], ['global', 'glob'], ['multi', 'multi']]) {
    const o = objects.find((x) => x.key === key); const d = o.init();
    for (const t of T[from]) {
      const p = o.params.find((x) => x.offset === t.i && !x.set);
      if (!t.texts?.length || !p || p.readOnly || p.hidden || p.picks || (key === 'sound' && t.i >= 128 && t.i < 160) || (key === 'multi' && (t.i - 32) % 22 === 11) || (key === 'global' && t.i > 72)) continue;
      compare(p, { ...p, ...(p.dynamic?.(d, {}) ?? {}) }, t.texts, t.min, `${key} ${t.i}`);
    }
  }
  const s = objects[0]; const shape = (l) => l.replace('*', '').replace(/[^a-z0-9]/gi, '').toLowerCase();
  const types = Object.keys(P.EFFECTS).map(Number);
  T.fx.forEach((fx, k) => {
    const type = types[k];
    assert.equal(shape(P.EFFECTS[type][0]), shape(fx.name));
    for (const t of fx.params) {
      if (type === 9 && t.i > 4) continue; // the taps: below
      const d = X.initSound(); d[144] = type; if (type === 4) d[153] = 1;
      const p = s.params.find((x) => x.key === `s${144 + t.i}`); const q = { ...p, ...p.dynamic(d, {}) };
      assert.ok(!q.hidden, `${fx.name} ${t.name}`); assert.equal(shape(q.label), shape(t.name), fx.name);
      compare(p, q, t.texts, 0, fx.name);
      assert.equal(q.options ? q.options.length - 1 : q.max, t.max, `${fx.name} ${t.name}`);
    }
  });
  const d = X.initSound(); d[164] = 1; const q = s.params.find((x) => x.key === 's161').dynamic(d);
  T.clock.forEach((t, v) => assert.equal(plain(q.format(v)), plain(t), `clocked speed ${v}`));
  assert.ok(n > 20000, `${n} texts`);
});

const soundTests = (a, plus) => {
  const Y = plus ? X2 : X;
  if (plus) test('identity', opt, async () => {
    const { raw } = await a.request([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], { match: (_m, x) => x[1] === 0x7e });
    assert.equal(Y.identity(raw).version, '3.54'); assert.ok(a.def.identity(raw)); assert.ok(!def.identity(raw));
  });

  test('sounds: whole, every parameter live, stored, opened, in Sound mode', opt, async () => {
    const s = a.obj('sound'); const g = a.obj('global'); const { api, ctx } = a;
    await s.fetch(api); s.target.set('-1');
    const stored = new Map();
    for (const n of [0, 57, 100, 299]) { const d = randomSound(); stored.set(n, d); await a.send(s.slots.store(Math.floor(n / 100), n % 100, ctx, d)); assert.ok(await s.slots.stored(api, Math.floor(n / 100), n % 100, d)); }
    for (const rx of [0, 2]) {
      api.send(g.sendParam({ offset: 21 }, rx, Object.assign(Y.initGlobal(), { 21: rx }), ctx));
      for (const [n, d] of stored) {
        const at = [Math.floor(n / 100), n % 100];
        same(await s.slots.fetch(api, ...at), d, `sound ${X.soundSlot(...at)}`); same(await s.fetch(api), d); assert.equal(await s.slots.fetchName(api, ...at), s.name(d));
      }
    }
    api.send(s.sendAll.build(X.initSound(), ctx)); same(await s.slots.fetch(api, 0, 57), stored.get(57)); same(await s.slots.fetch(api, 2, 99), X.initSound(), 'a changed place is read with its changes'); assert.equal((await g.fetch(api))[21], 2);
    const d = randomSound();
    api.send(s.sendAll.build(d, ctx));
    same(await s.fetch(api), d);
    for (const p of s.params.filter((x) => !x.readOnly && !x.set)) { d[p.offset] = p.offset === 126 ? pick([0, 2]) /* no card: a change stops at bank C */ : value(X.soundCheck, p.offset); api.send(s.sendParam(p, d[p.offset], d, ctx)); }
    for (const p of s.params.filter((x) => x.set && !x.whole && !x.key.startsWith('tap'))) { writeParam(d, p, p.options[pick([0, (p.offset === 126 ? 300 : p.options.length) - 1])][0]); api.send(s.sendParam(p, 0, d, ctx)); }
    same(await s.fetch(api), d, 'after one change of every parameter');
    for (const p of s.params.filter((x) => x.whole && !x.key.startsWith('tap'))) { writeParam(d, p, 1); api.send(s.sendParam(p, 1, d, ctx)); }
    d[128] = 9; d[144] = 33;
    for (const p of s.params.filter((x) => x.key.startsWith('tap128'))) { writeParam(d, p, pick(p.options ? [0, p.options.length - 1] : [p.min, p.max])); api.send(s.sendParam(p, 0, d, ctx)); }
    same(await s.fetch(api), d, 'the envelopes\' triggers, the taps');
    const was = Uint8Array.from(d); const [name] = s.nameField; name.set(d, 'Hello World 1'); api.send(name.send(d, ctx, was));
    assert.equal(s.name(await s.fetch(api)), 'Hello World 1');
    same(await s.slots.fetch(api, 3, 0), X.initSound(), 'a card place without a card: the starting sound');
  });

  if (plus) test('Auto Analog on SysEx: the unit gives a sound its analog filters; the check after a store allows it', opt, async () => {
    const s = a.obj('sound'); const g = a.obj('global'); const { api, ctx } = a; const p = g.params.find((x) => x.offset === 73);
    const d = X.initSound(); d[77] = 1; d[97] = 2;
    const auto = async (v) => { const x = await g.fetch(api); x[73] = v; api.send(g.sendParam(p, v, x, ctx)); await a.settle(); await a.send(s.slots.store(1, 40, ctx, d)); const y = await s.slots.fetch(api, 1, 40); assert.ok(await s.slots.stored(api, 1, 40, d)); return [y[77], y[97]]; };
    same(await auto(1), [12, 13]); same(await auto(0), [1, 2]);
    const e = randomSound(); e[77] = 13; e[97] = 12; s.target.set('-1'); api.send(s.sendAll.build(e, ctx)); same(await s.fetch(api), e, 'the analog filters');
  });

  test('settings: every parameter live and whole', opt, async () => {
    const o = a.obj('global'); const { api, ctx } = a;
    const d = await o.fetch(api); const was = Uint8Array.from(d);
    for (const p of o.params.filter((x) => !x.readOnly && x.offset !== 37)) { d[p.offset] = pick(Y.globalCheck(p.offset)); api.send(o.sendParam(p, d[p.offset], d, ctx)); }
    same(await o.fetch(api), d);
    api.send(o.sendAll.build(was, ctx)); same(await o.fetch(api), was);
  });

  test('Micro Q sounds: taken as the unit takes them', opt, async () => {
    const s = a.obj('sound'); const { api } = a;
    for (let k = 0; k < 6; k++) {
      const m = Uint8Array.from({ length: MQ.SOUND }, (_, i) => (OCTAVES.has(i) ? 16 + 12 * pick([0, 8]) : pick(MQ.soundCheck(i))));
      for (const i of [8, 24, 40]) m[i] = Math.max(1, m[i]);
      for (const i of [128, 144]) m[i] %= 8;
      for (let i = 0; i < 8; i++) { m[262 + 3 * i] %= 30; m[285 + 3 * i] %= 37; }
      for (const i of [245, 249, 253, 257]) m[i] %= 37;
      for (const i of [246, 250, 254, 258]) m[i] %= 31; // 3.02 and 3.54 leave these as they are
      m[52] = m[55] = 0;
      const want = soundToQ(m); if (!plus) want[117] = 127 - want[117]; // 3.02 has Parallel and Serial the wrong way round
      api.send(MQ.M.sound(0x7f, MQ.EDIT, m)); same(await s.fetch(api), want);
    }
  });
};
group('Q: sounds and settings', false, (a) => soundTests(a, false));
group('Q+: sounds and settings', true, (a) => soundTests(a, true));

const storeTests = (a, mode) => {
  test('multis and the sounds of their instruments: whole, live, stored; the mode is put back', opt, async () => {
    const s = a.obj('sound'); const m = a.obj('multi'); const { api, ctx } = a;
    assert.equal(await mode() & 1, 0); const first = await m.fetch(api); api.send(X.M.multiReq(0x7f, [0, 0])); same(await m.fetch(api), first, 'read from Sound mode'); await a.send(X.M.mode(0x7f, 0)); await m.slots.fetchName(api, 0, 1); assert.equal(await mode() & 1, 0, 'reading left the unit in Sound mode');
    try {
      const d = randomMulti();
      await a.send(m.slots.store(0, 9, ctx, d)); assert.ok(await m.slots.stored(api, 0, 9, d)); const odd = Uint8Array.from(d); odd[16] ^= 1; assert.equal(await m.slots.stored(api, 0, 9, odd), false);
      same(await m.slots.fetch(api, 0, 9), d); same(await m.fetch(api), d);
      for (const p of m.params.filter((x) => !x.readOnly && !x.picks)) { if (p.set) writeParam(d, p, p.options[pick([0, p.options.length - 1])][0]); else d[p.offset] = pick(X.multiCheck(p.offset)); api.send(m.sendParam(p, d[p.offset], d, ctx)); }
      for (const v of [250, 403, 50, 419, 299]) { const p = m.params.find((x) => x.key === 'i3_0'); writeParam(d, p, v); api.send(m.sendParam(p, v, d, ctx)); same(await m.fetch(api), d, `instrument 4, sound ${v}`); }
      for (const i of [0, 3, 15]) {
        s.target.set(String(i));
        const x = await s.slots.fetch(api, 1, 10 + i);
        same(await s.fetch(api), x);
        x[78] = 10 + i; api.send(s.sendParam(s.params.find((q) => q.key === 's78'), x[78], x, ctx));
        same(await s.fetch(api), x, `instrument ${i + 1}`);
        const y = randomSound(); api.send(s.sendAll.build(y, ctx)); same(await s.fetch(api), y);
        for (const q of s.params.filter((z) => !z.set && z.offset >= 126 && z.offset < 163 && !z.readOnly && !z.picks).filter((_z, n) => n % 3 === i % 3)) { y[q.offset] = value(X.soundCheck, q.offset); api.send(s.sendParam(q, 0, y, ctx)); }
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
    for (const q of o.params.filter((y) => !y.readOnly && !y.set && !(y.offset < 288 && y.offset % 9 === 4))) { d[q.offset] = value(X.drumCheck, q.offset); api.send(o.sendParam(q, d[q.offset], d, ctx)); }
    same(await o.fetch(api), d, 'after one change of every parameter');
    const e = randomDrum(); api.send(o.sendAll.build(e, ctx)); same(await o.fetch(api), e);
  });

  test('patterns: stored, opened, live, in Sound and in Multi mode', opt, async () => {
    const o = a.obj('pattern'); const m = a.obj('multi'); const { api, ctx } = a;
    const [d, e] = [randomPattern(), randomPattern()];
    for (const [i, x] of [[0, d], [99, e]]) { await a.send(o.slots.store(0, i, ctx, x)); assert.ok(await o.slots.stored(api, 0, i, x)); assert.equal(await o.slots.fetchName(api, 0, i), o.name(x)); }
    await a.send(X.M.mode(0x7f, 0)); same(await o.slots.fetch(api, 0, 0), d); assert.deepEqual(o.sendParam(o.params[0], 0, d, ctx), [], 'Sound mode: shown only');
    await assert.rejects(o.fetch(api), /plays no pattern/);
    api.send(m.sendAll.build(X.initMulti(), ctx)); await a.settle();
    same(await o.slots.fetch(api, 0, 0), d); same(await o.fetch(api), d, 'in the edit buffer');
    const i = await mode() >> 1; assert.equal((await m.fetch(api))[X.instAt(i) + 11], 1);
    for (const key of ['p1', 'p24', 'p32', 'p5']) { const p = o.params.find((x) => x.key === key); writeParam(d, p, 3); api.send(o.sendParam(p, 3, d, ctx)); }
    same(await o.fetch(api), d); same(await o.slots.fetch(api, 0, 99), e, 'the other one is as it was');
  });

  test('the first, the last and another place of each: read, changed, stored, read again', opt, async () => {
    const { api, ctx } = a;
    for (const [key, count, make] of [['multi', 100, randomMulti], ['drum', 20, randomDrum], ['pattern', 100, randomPattern]]) {
      const o = a.obj(key); const kept = new Map();
      for (const i of [0, count - 1, pick([1, count - 2])]) {
        const was = await o.slots.fetch(api, 0, i); const d = make(); await a.settle();
        d.set(was.slice(0, d.length >> 1)); o.setName(d, `${key} ${i}`); // half of it is changed, and the name
        await a.send(o.slots.store(0, i, ctx, d)); assert.ok(await o.slots.stored(api, 0, i, d), `${key} ${i}`); assert.notDeepEqual(d, was); kept.set(i, d);
      }
      for (const [i, d] of kept) { same(await o.slots.fetch(api, 0, i), d, `${key} ${i}`); assert.equal(await o.slots.fetchName(api, 0, i), `${key} ${i}`); }
    }
  });

  test('opening a multi leaves the one before as it was, whatever the unit takes program changes on', opt, async () => {
    const o = a.obj('multi'); const g = a.obj('global'); const { api, ctx } = a; const x = await g.fetch(api); const [rx, ch] = [x[21], x[36]];
    const d = new Map(); for (const i of [3, 4, 98]) { const m = randomMulti(); d.set(i, m); await a.send(o.slots.store(0, i, ctx, m)); }
    const set = (p, v) => { x[p] = v; api.send(g.sendParam({ offset: p }, v, x, ctx)); };
    for (const [r, c] of [[0, 0], [1, 3], [2, 16]]) {
      set(21, r); set(36, c);
      for (const [i, m] of d) { same(await o.slots.fetch(api, 0, i), m, `multi ${i}, Rx ${r}, channel ${c}`); same(await o.fetch(api), m, 'opened'); }
      assert.equal((await g.fetch(api))[21], r);
    }
    set(21, rx); set(36, ch); await a.settle();
  });

  test('complete dump: every kind answered; sent back, each part is read again and compared', opt, async () => {
    const { ctx } = a;
    const steps = a.def.fullDump.filter((x, i) => !x.optional && (process.env.WALDORF_ALL || i % 60 === 0 || i === 305 || i > 518));
    assert.equal(new Set(steps.map((x) => x.entry)).size, 7);
    for (const x of steps) {
      const { raw } = await a.request(x.bytes(ctx), { match: (_m, y) => x.accept(y) });
      const out = a.def.rewriteOnSend(raw, ctx);
      if (!out) continue;
      await a.send(out[0]); const w = a.def.awaitOnSend(Uint8Array.from(out[1]));
      const { raw: again } = await a.request(out[1], { match: (_m, y) => w.answer(y) });
      assert.ok(w.ok(again), x.label);
    }
  });
};
group('Q: multis, drum maps, patterns, dumps', false, storeTests);
group('Q+: multis, drum maps, patterns, dumps', true, storeTests);

describe('the unit\'s own program', { concurrency: 2 }, () => {
  for (const [name, plus, define] of units) {
    describe(name, { concurrency: 1 }, () => {
      const of = qEditor(plus);
      const a = ok ? unit(of, plus) : { def: of };
      const mode = async () => X.modeOf(X.parse((await a.request(X.M.modeReq(0x7f), { match: (_m, x) => X.parse(x)?.id === X.ID.mode })).raw).data);
      before(async () => { await a.call?.({ op: 'boot' }); });
      after(() => a.close?.());
      define(a, mode);
    });
  }
});
