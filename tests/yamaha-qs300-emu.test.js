// Yamaha QS300: the editor's messages against the unit's own operating system 01.05 in the project's H8/300H emulator
// (tools/yamaha/qs300_emu.mjs). Skipped without the firmware image (re/yamaha/qy/img). Emulator only, no hardware.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import def from '../js/devices/defs/yamaha-qs300.js';
import * as F from '../js/devices/defs/yamaha-qs300-format.js';
import * as X from '../js/devices/defs/yamaha-qs300-xg.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const TOOL = new URL('../tools/yamaha/qs300_unit.mjs', import.meta.url);
const { qs300, sysex, HERE } = existsSync(TOOL) ? await import(TOOL.href) : { HERE: false };
const opt = { skip: HERE ? false : 'no firmware image', timeout: 600000 };
const ctx = () => ({ deviceId: 0, data: {}, loaded: new Set() });
const obj = (key) => def.objects.find((o) => o.key === key);
const bytes = (x) => Array.from(x);
const list = (m) => (!m ? [] : Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);
const view = (p, d) => ({ ...p, ...(p.dynamic ? p.dynamic(d, ctx()) : {}) });
let seed = 5;
const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return Math.floor(seed / 65536) % n; };
const anyValue = (v) => { if (v.options) return v.options[rnd(v.options.length)][0]; const r = paramRange(v); return r.min + rnd(r.max - r.min + 1); };
const same = (a, b, why) => assert.deepEqual(bytes(a).flatMap((v, i) => (v === b[i] ? [] : [[i, v, b[i]]])).slice(0, 10), [], why);

/** The editor's connection on an emulated unit: the pauses are the definition's, the bytes take their time on the cable. */
function api(u) {
  const g = { ctx: ctx(), setBusy() {} };
  g.client = {
    sendNow: (m) => { assert.equal(def.neverSend(m), null); u.m.main.send(bytes(m)); },
    async request(m, o) {
      u.m.main.midiOut = [];
      g.client.sendNow(m);
      for (let t = 0, seen = 0; t < o.timeout; t += 10) { u.m.ms(10); const l = sysex(u.m.main.midiOut); while (seen < l.length) { const raw = Uint8Array.from(l[seen++]); if (o.match(null, raw)) return { raw }; } }
      throw new Error('no answer');
    },
  };
  const send = (ms) => { for (const m of list(ms)) { assert.equal(def.neverSend(m), null); u.say(bytes(m), Math.max(def.minGap, def.gapAfter(bytes(m)))); } };
  return { g, ctx: g.ctx, send };
}
const users = async (a, nos) => { const out = []; for (const n of nos) out.push(bytes(await obj('voice').slots.fetch(a, 0, n))); return out; };
const songPage = (u) => { u.key('song'); u.m.ms(1000); return u; };

test('identity; a voice sent whole, every setting and every effect type live, read back equal', opt, async () => {
  const u = qs300(), a = api(u), V = obj('voice');
  assert.deepEqual(u.say([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], 60)[0], [0xf0, 0x7e, 0x7f, 6, 2, 0x43, 0, 0x41, 0x48, 1, 0, 0, 0, 1, 0xf7]);
  let d = F.setName(F.voiceInit(), 'Emu test');
  d[F.ON_AT] = 15;
  a.send(V.sendAll.build(d, ctx()));
  same(await V.fetch(a), d, 'whole send');
  const type = V.params.find((p) => p.key === 'fxtype');
  for (const [v, name] of type.options) {
    writeParam(d, type, v); a.send(V.sendParam(type, v, d, ctx())); type.after(d);
    same(await V.fetch(a), d, `type ${name}`);
    for (const p of V.params.filter((q) => /^(fx\d|wet|dry)$/.test(q.key))) { const w = view(p, d); if (w.hidden) continue; const r = w.options ? { min: w.options[0][0], max: w.options.at(-1)[0] } : paramRange(w); for (const x of [r.min, r.max, Math.min(r.max, r.min + 129)]) { writeParam(d, w, x); a.send(V.sendParam(p, x, d, ctx())); } }
    same(await V.fetch(a), d, `settings of ${name}`);
  }
  for (let round = 0; round < 2; round++) {
    for (const p of V.params) { const w = view(p, d); if (w.hidden || p.key === 'fxtype' || /^on\d$/.test(p.key)) continue; const x = anyValue(w); writeParam(d, w, x); p.after?.(d, x); a.send(V.sendParam(p, x, d, ctx())); }
    same(await V.fetch(a), d, 'every setting');
  }
  const off = V.params.find((p) => p.key === 'on2');
  for (const v of [0, 1]) { writeParam(d, off, v); a.send(V.sendParam(off, v, d, ctx())); }
  same(await V.fetch(a), d, 'an element off and on');
});

test('user voices: a send to the Voice page changes none (memory: false); store, read back, and a full element pool is noticed', opt, async () => {
  const u = qs300(), a = api(u), V = obj('voice'), S = V.slots, before = await users(a, [0, 1, 64, 127]);
  const d = F.setName(F.voiceInit(), 'Stored'); d[F.ON_AT] = 3;
  a.send(V.sendAll.build(d, ctx()));
  u.key('song', 'voice');
  assert.deepEqual(await users(a, [0, 1, 64, 127]), before);
  a.send(S.store(0, 64, ctx(), d));
  assert.equal(await S.stored(a, 0, 64, d), true);
  assert.deepEqual(await users(a, [0, 1, 127]), [before[0], before[1], before[3]]);
  const full = F.voiceInit(); full[F.ON_AT] = 15;
  let ok = 0;
  for (let i = 0; i < 128; i++) { const x = F.setName(full, `Full ${i}`); a.send(S.store(0, i, ctx(), x)); if (await S.stored(a, 0, i, x)) ok++; else break; }
  assert.ok(ok > 20 && ok < 128, `${ok} voices of four elements`);
  // the other banks: played, then read
  for (const [bank, n] of [[1, 5], [2, 24]]) assert.equal(F.nameOf(await S.fetch(a, bank, n)).replace(/ /g, ''), S.names(bank)[n].replace(/ /g, ''), `bank ${bank}`);
});

test('the user kit: every base kit, single settings, a whole send, and it sounds', opt, async () => {
  const u = qs300(), a = api(u), K = obj('kit'), base = K.params[0];
  let d = await K.fetch(a);
  for (const v of [3, 10, 7, 1]) { writeParam(d, base, v); a.send(K.sendParam(base, v, d, ctx())); base.after(d); same(await K.fetch(a), d, `base kit ${v}`); }
  for (let i = 0; i < 80; i++) { const p = K.params[1 + rnd(K.params.length - 1)], x = anyValue(p); writeParam(d, p, x); a.send(K.sendParam(p, x, d, ctx())); }
  same(await K.fetch(a), d, 'single settings');
  d = F.kitInit(); for (const n of [24, 48, 84]) d[F.keyAt(n) + 2] = 33;
  a.send(K.sendAll.build(d, ctx()));
  same(await K.fetch(a), d, 'whole send');
  // a changed key still sounds with D12 selected (a change of one value would silence it: docs/devices/yamaha-qs300.md)
  const w = qs300(), b = api(w), e = F.kitInit(), level = K.params.find((p) => p.key === 'n48_2');
  w.key('voice', 'f3'); for (let i = 0; i < 140; i++) w.m.press('inc', 20, 60);
  assert.match(w.text(), /User Kit/);
  let writes = 0;
  const ext = w.m.sub.opt.extWrite;
  w.m.sub.opt.extWrite = (at, v, m) => { if (at >= 0x200000 && at < 0x200800) writes++; ext(at, v, m); };
  writeParam(e, level, 100); b.send(K.sendParam(level, 100, e, ctx()));
  w.m.ms(500); writes = 0; w.say([0x90, 48, 100], 300);
  assert.ok(writes > 500, `${writes} writes to the tone generator`);
});

test('Utility settings: whole and single, kept over a page change (memory: true); the device number stays', opt, async () => {
  const u = qs300(), a = api(u), S = obj('utility'), d = await S.fetch(a);
  for (const p of S.params) if (!p.readOnly) { const x = anyValue(p); writeParam(d, p, x); p.after?.(d, x); a.send(S.sendParam(p, x, d, ctx())); }
  same(await S.fetch(a), d, 'single');
  const e = F.systemInit(); e.set(bytes('GREETINGS').map((c) => c.charCodeAt(0)), F.GREETING_AT); e[F.DEVICE_AT] = 3;
  a.send(S.sendAll.build(e, ctx()));
  u.key('song', 'utility');
  e[F.DEVICE_AT] = d[F.DEVICE_AT];
  same(await S.fetch(a), e, 'whole');
});

test('XG: every effect type and its start values read right, although the unit answers them mixed up', opt, async () => {
  const u = songPage(qs300()), a = api(u), E = obj('effects');
  let d = await E.fetch(a);
  for (const kind of ['reverb', 'chorus', 'variation']) {
    const p = E.params.find((q) => q.kind === 'fxType' && q.offset === { reverb: 0, chorus: 0x20, variation: 0x40 }[kind]);
    for (const t of X.EFFECT_TYPES[kind]) { writeParam(d, p, t[0] * 128 + t[1]); a.send(E.sendParam(p, 0, d, ctx())); X.loadType(kind, t, d); u.m.ms(60); same(await E.fetch(a), d, `${kind} ${t[2]}`); }
  }
  d = X.effectsInit(); d.set([5, 0], 0x40); X.loadType('variation', X.typeOf('variation', d), d);
  d.set([13, 5, 0, 129 & 127, 1, 1, 55, 110], 0x42);
  a.send(E.sendAll.build(d, ctx()));
  same(await E.fetch(a), d, 'delay times');
});

test('XG: live edits in any order, the simulator answers as the unit', opt, () => {
  const u = songPage(qs300()), sim = def.simulate(), keys = ['system', 'effects', 'parts', 'drums'];
  const put = (m, wait) => { u.say(bytes(m), wait); sim.handle(Uint8Array.from(m)); };
  for (const k of keys) for (const m of obj(k).sendAll.build(X.INIT[k](), ctx())) put(m, def.gapAfter(m));
  u.m.ms(500);
  const P = keys.flatMap((k) => X.PARAMS[k].filter((p) => p.kind !== 'fxType').map((p) => [k, p]));
  for (let n = 0; n < 150; n++) {
    const t = rnd(6);
    if (t < 5) { const [k, p] = t === 4 ? ['parts', X.PARAMS.parts[rnd(X.PARAMS.parts.length)]] : P[rnd(P.length)], d = Uint8Array.from(sim.mem[k]), w = view(p, d); if (w.hidden) continue; const x = anyValue(w); writeParam(d, w, x); for (const m of list(X.sendParam(p, x, d, ctx()))) if ((m[2] & 0xf0) !== 0x20) put(m, 60); }
    else { const kind = ['reverb', 'chorus', 'variation'][rnd(3)], e = X.EFFECT_TYPES[kind][rnd(X.EFFECT_TYPES[kind].length)]; put(X.xgSet(ctx(), [2, 1, { reverb: 0, chorus: 0x20, variation: 0x40 }[kind]], [e[0], e[1]]), 100); }
  }
  for (const [k, steps] of Object.entries(X.STEPS)) for (const s of steps) for (const q of s.bytes(ctx())) same(u.say(q, 80)[0], bytes(sim.handle(Uint8Array.from(q))[0]), `${k} ${q}`);
});

test('XG: after a whole send of the parts, the next change of a mode or a kit is taken', opt, async () => {
  const u = songPage(qs300()), a = api(u), P = obj('parts'), d = await P.fetch(a), S = X.PART_SIZE;
  d.set([127, 0, 24, 8, 1, 1, 3], 8 * S + 1); d.set([63, 1, 3, 4, 1, 1, 0], 4 * S + 1); d.set([127, 0, 0, 2, 1, 1, 4], 2 * S + 1);
  a.send(P.sendAll.build(d, ctx()));
  same(await P.fetch(a), d, 'sent whole');
  a.send(X.xgSet(ctx(), [8, 4, 7], [4])); d.set([127, 0, 0], 4 * S + 1); d[4 * S + 7] = 4;
  for (const [at, v] of [[1, 127], [2, 0], [3, 25]]) a.send(X.xgSet(ctx(), [8, 8, at], [v])); d[8 * S + 3] = 25;
  same(await P.fetch(a), d, 'then changed');
});

test('XG: whole sends of all four pages at the editor\'s pace; user memory stays; the song keeps the parts over a page change', opt, async () => {
  const u = songPage(qs300()), a = api(u), before = await users(a, [0, 127]);
  const sent = {};
  for (const k of ['system', 'effects', 'drums', 'parts']) {
    const d = await obj(k).fetch(a);
    if (k === 'parts') for (let p = 0; p < 16; p++) for (const at of [0x0b, 0x0e, 0x12, 0x13, 0x18, 0x68, 0x4e]) d[p * X.PART_SIZE + at] = 1 + rnd(126);
    if (k === 'effects') { d[0x0c] = 33; d[0x2c] = 44; d[0x56] = 55; }
    if (k === 'drums') for (let s = 0; s < 2; s++) for (const n of [13, 36, 84, 91]) d[X.drumAt(s, n, 2)] = 1 + rnd(126);
    if (k === 'system') d[4] = 99;
    a.send(obj(k).sendAll.build(d, ctx())); sent[k] = d;
    same(await obj(k).fetch(a), d, k);
  }
  assert.deepEqual(await users(a, [0, 127]), before);
  u.key('voice'); songPage(u);
  const back = await obj('parts').fetch(a), kept = [0x0b, 0x0e, 0x12, 0x13].filter((at) => Array.from({ length: 16 }, (_, p) => back[p * X.PART_SIZE + at] === sent.parts[p * X.PART_SIZE + at]).every(Boolean));
  assert.ok(kept.includes(0x0b), `kept by the song: ${kept}`);
});
