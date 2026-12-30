// Yamaha TG500: the editor against the unit's own operating system (EPROM 1.20 with the CPU ROM of 1.10) in the project's emulator
// (tools/yamaha/tg500_emu.mjs with the ROMs in re/; skipped without them), with the editor's own pauses. Not a check on hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def from '../js/devices/defs/yamaha-tg500.js';
import * as F from '../js/devices/defs/yamaha-tg500-format.js';
import * as D from '../js/devices/defs/yamaha-tg500-data.js';
import { paramRange, readParam, writeShown, formatParam } from '../js/core/model/memmap.js';
import { step } from './helpers/random.js';

const TOOL = new URL('../tools/yamaha/tg500_emu.mjs', import.meta.url);
const T = existsSync(TOOL) ? await import(TOOL.href) : null, skip = T?.haveRoms() ? false : 'no TG500 ROMs or emulator here';
const list = (out) => (!out ? [] : Array.isArray(out[0]) ? out : [out]);
const [V, R, P, M, S] = def.objects;
const WHERE = { voice: 0x48336, drum: 0x483d8, performance: 0x480c6, system: 0x4000a };

let booted = null;
/** The unit after its start with its factory contents, device number 1. */
function boot() {
  if (!booted) {
    const m = new T.Tg500(); m.adc.fill(600); m.run(12e6);
    m.ram.set(m.os.subarray(0x1800a, 0x20000), 0x3000a); m.ram[0x3000f] = 1; m.ram[0x30010] = 0; m.ms(200);
    booted = m.save();
  }
  const m = new T.Tg500(); m.adc.fill(600); m.load(booted);
  const ctx = { deviceId: 0, channel: 0, data: {} }, slow = [];
  const wire = (b) => Math.ceil(b.length * 0.32), rest = (b) => Math.max(0, Math.max(def.minGap, def.gapAfter(b)) - wire(b));
  const send = (out) => list(out).forEach((b) => m.talk(Array.from(b), rest(b)));
  const syx = () => { const out = m.out.filter((x) => x < 0xf8), r = []; for (let i = out.indexOf(0xf0); i >= 0; i = out.indexOf(0xf0, i + 1)) { const e = out.indexOf(0xf7, i); if (e > 0) r.push(Uint8Array.from(out.slice(i, e + 1))); } return r; };
  const ask = (b, match) => {
    m.talk(Array.from(b), 0); let t = wire(b), r;
    while (!(r = syx().find((x) => match(null, x))) && t < 2500) { m.ms(5); t += 5; }
    if (!r) throw new Error('no reply');
    if (t > def.gapAfter(b)) slow.push([b.slice(10, 14).join(), t]);
    m.ms(Math.max(0, def.gapAfter(b) - t)); m.out = [];
    return { raw: r };
  };
  const g = { objectData: ctx.data, client: { request: async (b, { match }) => ask(b, match) } };
  const u = { m, ctx, send, ask, syx, slow, api: { ctx, g, send, data: null }, no: 0 };
  const at = (kind) => (kind === 'multi' ? 0x48b44 + F.SIZE.multi * u.no : WHERE[kind]) - 0x10000, look = (kind) => Uint8Array.from(m.ram.subarray(at(kind), at(kind) + F.SIZE[kind]));
  /** A memory as it will be: up to 1.5 s later, or as soon as it is as wanted; the unit then goes on from now, without that rest. */
  u.mem = (kind, want) => {
    const now = m.save(); let d = look(kind);
    for (let t = 0; t < 1500 && !(want && d.every((x, i) => x === want[i])); t += 50) { m.ms(50); d = look(kind); }
    m.load(now); return d;
  };
  u.whole = (o, d) => { send(o.sendAll.build(d, ctx)); };
  return u;
}
const alive = async (u) => (await S.fetch(u.api)).length === F.SIZE.system;
const view = (p, d, ctx) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
const by = (o, k) => o.params.find((p) => p.key === k);
/** Everything a page can show: all layers and parts on. */
function full(o) {
  const d = o.init();
  if (o === V) d[0x84] = 1;
  if (o === P) for (let n = 0; n < 4; n++) d[F.layerAt(n) + 1] = 0x80;
  if (o === M) for (let n = 0; n < 16; n++) d[F.partAt(n) + 1] = n & 1 ? 0x80 : 0xc0;
  return d;
}

test('TG500 OS: every object is read, sent, stored and chosen; presets have a text for every value', { skip, timeout: 600000 }, async () => {
  const u = boot(), { ctx, send, api, mem, slow } = u;
  const sys = await S.fetch(api);
  assert.equal(sys[F.DEVICE_AT], 1);
  assert.deepEqual(mem('system', sys), sys);
  const other = S.init(); other[1] = 70; other[21] = 33;
  ctx.data.system = sys; u.whole(S, other); assert.deepEqual(await S.fetch(api), other); ctx.data.system = other;
  for (const [o, bank, slot] of [[V, 0, 61], [V, 1, 0], [V, 1, 62], [R, 0, 0], [R, 1, 0], [P, 0, 63], [M, 0, 0], [M, 0, 15]]) {
    const kind = o.key, d = o.setName(o.init(), `T${kind.slice(0, 2)} ${bank}${slot}`), last = kind === 'multi' ? 14 : null;
    if (last !== null) { send(o.slots.recall(0, last, ctx)); u.no = last; }
    u.whole(o, d); u.m.ms(100);
    assert.deepEqual(mem(kind, d), d, `${kind}: the start contents are values the unit keeps`);
    assert.deepEqual(await o.fetch(api), d, `${kind} read back`);
    send(o.slots.store(bank, slot, ctx, d));
    assert.equal(await o.slots.stored(api, bank, slot, d), true, `${kind} stored`);
    if (last === null) u.whole(o, o.init());
    send(o.slots.recall(bank, slot, ctx)); u.no = slot; u.m.ms(100);
    assert.deepEqual(await o.fetch(api), d, `${kind} chosen`);
  }
  for (const [o, names, own] of [[V, D.PRESET_VOICES, 2], [R, D.PRESET_DRUMS.map((n) => [n]), 2], [P, D.PRESET_PERFORMANCES, 1]]) {
    for (let bank = 0; bank < o.slots.banks.length; bank++) for (let i = 0; i < o.slots.count; i += o === R ? 1 : bank < own ? 7 : 3) {
      const d = await o.slots.fetch(api, bank, i);
      if (bank >= own) assert.equal(o.name(d), names[bank - own][i].trimEnd(), `${o.key} ${bank} ${i}`);
      for (const p of o.params) { const v = view(p, d, ctx); if (v.hidden) continue; const x = readParam(d, p), { min, max } = paramRange(v); assert.ok(v.options ? v.options.some(([y]) => y === x) : x >= min && x <= max, `${o.key} ${bank}:${i} ${p.key} ${x}`); const e = Uint8Array.from(d); writeShown(e, p, x, ctx); assert.deepEqual(e, d, `${o.key} ${bank}:${i} ${p.key} written as it was`); }
    }
  }
  for (let i = 0; i < 16; i++) { const d = await M.slots.fetch(api, 0, i); for (const p of M.params) { const v = view(p, d, ctx); if (v.hidden) continue; const x = readParam(d, p), { min, max } = paramRange(v); assert.ok(v.options ? v.options.some(([y]) => y === x) : x >= min && x <= max, `multi ${i} ${p.key} ${x}`); } }
  assert.ok(slow.every(([, t]) => t <= 400), `an answer right after a choice or a dump comes later: ${JSON.stringify(slow.filter(([, t]) => t > 400))}`); // the editor waits for each answer
  assert.ok(await alive(u));
});

test('TG500 OS: both ends of every setting are kept, and nothing else moves', { skip, timeout: 1200000 }, async () => {
  const u = boot(), { ctx, send, mem } = u;
  let n = 0;
  const sweep = (o, d, only = () => true) => {
    const kind = o.key;
    if (o === S) { d[F.DEVICE_AT] = 1; ctx.data.system = d; }
    u.whole(o, d);
    for (const end of ['max', 'min']) for (const p of o.params) {
      const v = view(p, d, ctx);
      if (v.hidden || p.readOnly || !only(p) || /^fx([12]type|mode)$/.test(p.key) || (kind === 'system' && /^(protect|prog)$/.test(p.key)) || /^[A-D]on$|_plays$|^mode$/.test(p.key)) continue;
      const value = v.options ? v.options.at(end === 'max' ? -1 : 0)[0] : paramRange(v)[end], before = Uint8Array.from(d);
      writeShown(d, p, value, ctx);
      const out = list(o.sendParam(p, value, d, ctx));
      assert.ok(out.length <= 8 && out.every((b) => b.length <= 11), p.key);
      send(out);
      const now = mem(kind, d);
      assert.equal(readParam(now, p), readParam(d, p), `${kind} ${p.key} ${v.label} ${value}`);
      assert.ok(String(formatParam(v, value)).length, p.key);
      if (n++ % 9 === 0) assert.deepEqual(now, d, `${p.key} moved something else`);
      if (/bp\d$|^ftype$|bank/.test(p.key)) { d.set(before); send(list(o.sendParam(p, readParam(d, p), d, ctx))); if (/^bank|^wave/.test(p.key)) send(list(o.sendParam(p, 0, d, ctx))); }
    }
    assert.deepEqual(mem(kind, d), d, `${kind} at the end`);
  };
  sweep(V, full(V));
  sweep(P, full(P));
  sweep(R, full(R), (p) => p.section !== 'keys' || [36, 60, 84].some((k) => p.key.endsWith(String(k))));
  sweep(M, full(M));
  sweep(S, S.init(), (p) => p.section !== 'table' || /^t(0|1|64|127)n?$/.test(p.key));
  assert.ok(n > 1000, String(n));
  assert.ok(await alive(u));
});

test('TG500 OS: all 90 effect types with their settings, names, wave banks, filter types', { skip, timeout: 1200000 }, async () => {
  const u = boot(), { ctx, send, mem, m } = u;
  const d = V.init(); d[1] = 2;
  u.whole(V, d);
  let n = 0;
  for (const fx of [1, 2]) for (let t = 90; t >= 0; t--) {
    const type = by(V, `fx${fx}type`);
    writeShown(d, type, t, ctx); send(V.sendParam(type, t, d, ctx));
    assert.deepEqual(mem('voice', d), d, `effect ${fx} type ${t}`);
    for (const end of ['max', 'min']) for (let i = 1; i <= 8; i++) {
      const p = by(V, `fx${fx}_${i}`), v = view(p, d, ctx);
      if (v.hidden) continue;
      const r = paramRange(v);
      writeShown(d, p, r[end], ctx); send(V.sendParam(p, r[end], d, ctx)); n++;
      if (end === 'max') { send(F.change(ctx, 2, 0, (fx === 1 ? 0x0a : 0x14) + i - 1, r.max + 1)); d[0x55] = 1 + (n & 63); send(F.change(ctx, 2, 0, 0x55, d[0x55])); assert.equal(readParam(mem('voice', d), p), r.max, `type ${t} ${v.label} ends at ${r.max}`); }
    }
    assert.deepEqual(mem('voice', d), d, `effect ${fx} type ${t} settings`);
  }
  assert.ok(n > 1500, String(n));
  for (const o of [R, P, M]) { // the other three kinds with a few types
    const x = o.init(); u.whole(o, x);
    for (const t of [5, 33, 60, 90]) for (const fx of [1, 2]) { const p = by(o, `fx${fx}type`); writeShown(x, p, t, ctx); send(o.sendParam(p, t, x, ctx)); assert.deepEqual(mem(o.key, x), x, `${o.key} type ${t}`); }
  }
  for (const o of [V, R, P, M]) {
    const x = o.init(), before = Uint8Array.from(x);
    u.whole(o, x);
    o.nameField.set(x, 'Az09 {}|'); send(o.nameField.send(x, ctx, before));
    assert.equal(o.name(mem(o.key, x)), 'Az09 {}|'); assert.deepEqual(mem(o.key, x), x);
  }
  const v = V.init(); u.whole(V, v);
  for (const [k, value] of [['bank', 1], ['wave', 50], ['bank', 0], ['wave', 244], ['reverse', 1], ['mode', 1], ['note', 60], ['mode', 0], ['ftype', 1], ['res', 99], ['ftype', 2], ['cut', 5], ['ftype', 3], ['band', 9], ['ftype', 4], ['ftype', 5], ['fctl', 1], ['ftype', 0]]) {
    writeShown(v, by(V, k), value, ctx); send(V.sendParam(by(V, k), value, v, ctx)); assert.deepEqual(mem('voice', v), v, `${k} ${value}`);
  }
});

test('TG500 OS: an edit from another page brings the whole sound; dumps of any contents leave the unit running', { skip, timeout: 900000 }, async () => {
  const u = boot(), { ctx, send, mem, m, syx } = u;
  const data = new Map([V, R, P, M].map((o) => [o, o.init()]));
  for (const [o, k, value] of [[M, 'p1_vol', 33], [R, 'vol36', 44], [V, 'volume', 55], [P, 'Avol', 21], [M, 'p1_vol', 66], [V, 'volume', 77]]) {
    const d = data.get(o); if (o === M) d.set(mem('multi')), writeShown(d, by(M, 'p1_plays'), 2, ctx), send(M.sendParam(by(M, 'p1_plays'), 2, d, ctx));
    writeShown(d, by(o, k), value, ctx); send(o.sendParam(by(o, k), value, d, ctx));
    assert.deepEqual(mem(o.key, d), d, `${o.key} ${k}`);
    writeShown(d, by(o, k), value + 1, ctx); const out = list(o.sendParam(by(o, k), value + 1, d, ctx)); assert.equal(out.length, 1); send(out);
    assert.deepEqual(mem(o.key, d), d);
  }
  let seed = 5; const rnd = (k) => { seed = step(seed); return (seed >> 8) % k; };
  for (let i = 0; i < 60; i++) {
    const o = [V, P, R, M][i % 4], d = o.init();
    for (const p of o.params) { const q = view(p, d, ctx); if (q.hidden || rnd(3)) continue; const { min, max } = paramRange(q); writeShown(d, p, q.options ? q.options[rnd(q.options.length)][0] : min + rnd(max - min + 1), ctx); }
    u.whole(o, d);
    assert.deepEqual(mem(o.key, d), d, `round ${i} ${o.key}`);
    for (const [n, vel] of [[60, 100], [36, 127], [96, 1]]) m.talk([0x90, n, vel], 15);
    m.ms(320);
    for (const n of [60, 36, 96]) m.talk([0x80, n, 0], 5);
    assert.deepEqual(mem(o.key, d), d, `round ${i} ${o.key} after notes`);
  }
  assert.ok(await alive(u));
  // numbers that do not exist change only the last memory of the kind, and a preset none
  const before = Uint8Array.from(m.ram.subarray(0x3000a, 0x3000a + 0x8000)), d = V.setName(V.init(), 'Wrong');
  send(F.dumpMsg(ctx, 'voice', 1, 5, d)); send(F.dumpMsg(ctx, 'performance', 3, 5, P.init()));
  assert.equal(before.every((x, i) => m.ram[0x3000a + i] === x), true, 'banks that are not there');
  send(F.dumpMsg(ctx, 'voice', 0, 100, d));
  const at = 0x42bea + 162 * 62 - 0x4000a;
  assert.equal(before.every((x, i) => (i >= at && i < at + 162) || m.ram[0x3000a + i] === x), true, 'voice 100 is taken as voice 62');
  assert.equal(F.nameOf((await V.slots.fetch(u.api, 0, 62))), 'Wrong');
  // its panel: what is moved there comes to the page
  const x = V.init(); u.whole(V, x); m.out = [];
  for (const k of ['exit', 'edit', 'enter', 'dec', 'dec']) m.press(k, 200);
  let next = x; const got = syx();
  for (const b of got) next = V.receive(b, next, ctx) ?? next;
  assert.ok(got.some((b) => F.parseChange(b)), 'the unit sends its changes'); assert.notDeepEqual(mem('voice', next), x);
  assert.deepEqual(next, mem('voice', next));
});
