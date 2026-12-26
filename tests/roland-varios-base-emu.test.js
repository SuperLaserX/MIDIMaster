// The VariOS editor against the VariOS's own OS 1.07, run in an emulator (tools/roland/varios/base.mjs). Skipped when the
// tools or the image are not there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import def, { simulate, effectParam, changes, sampleNo } from '../js/devices/defs/roland-varios-base.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { rq1, dt1 } from '../js/core/midi/roland.js';
import { headerCheck } from './helpers/roland-header-check.js';

const TOOL = new URL('../tools/roland/varios/base.mjs', import.meta.url), VOID = new URL('../tools/roland/varios/unit.mjs', import.meta.url);
const tool = fs.existsSync(TOOL) ? await import(TOOL.href) : null, skip = tool?.haveImage ? false : 'no image of the OS';
const T = def._test, ctx = { deviceId: 0x10, data: {} }, [perfO, sampleO, sysO] = def.objects, M = [0, 0x1d];
let one = null;
const unitOf = () => (one ??= new tool.BaseUnit());
const send = (u, msgs) => { for (const m of msgs) u.send(m); };
const ask = (u, addr, n) => { const [r] = u.send(rq1(M, 0x10, addr, n)); assert.ok(r, `no answer at ${addr}`); return Array.from(r.slice(10, -2)); };
const readPerf = (u) => { const d = new Uint8Array(perfO.size); d.set(ask(u, [0x10, 0, 0, 0], T.COMMON)); for (let i = 0; i < 6; i++) d.set(ask(u, [0x11, 0, i << 4, 0], T.PART), T.partAt(i)); return d; };
const readSound = (u, n) => { const d = new Uint8Array(sampleO.size); d[0] = n; d.set(ask(u, [0x20, n, 0, 0], T.SAMPLE), T.S); d.set(ask(u, [0x30, n, 0, 0], T.WAVE), T.W); return d; };
let seed = 7;
const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
const view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p);
const pick = (p, d) => { const v = view(p, d); if (v.options) return v.options[rnd(v.options.length)][0]; const { min, max } = paramRange(v); return min + rnd(max - min + 1); };
function mixed(o, d = o.init()) {
  for (const p of o.params) if (!p.readOnly && !view(p, d).hidden) writeParam(d, { ...p, options: undefined, ...(view(p, d).options ? { min: 0, max: 2 ** 30 } : { min: view(p, d).min, max: view(p, d).max }) }, pick(p, d));
  return d;
}
const same = (o, a, b, what) => { for (const p of o.params) if (!p.readOnly) assert.equal(readParam(a, p), readParam(b, p), `${what}: ${p.key}`); };

test('the OS says who it is, and answers each block the editor asks for with its whole length', { skip }, () => {
  const u = unitOf(), id = Array.from(u.send([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0]);
  assert.match(def.describeIdentity(id), /own program/);
  assert.equal(ask(u, [0, 0, 0, 0], T.SYSTEM).length, T.SYSTEM);
  assert.equal(readPerf(u).length, perfO.size); assert.equal(readSound(u, 127).length, sampleO.size);
});

test('every parameter: the lowest and highest value of the editor are kept, part 1 for the six parts', { skip }, () => {
  const u = unitOf();
  for (const [o, read] of [[sysO, () => Uint8Array.from(ask(u, [0, 0, 0, 0], T.SYSTEM))], [perfO, () => readPerf(u)]]) {
    const parts = o.params.filter((p) => !p.part); // part 1 stands for the six: the same table in the OS
    for (const p of parts) {
      if (/^(mfx|chorus|reverb)\d/.test(p.key)) continue;
      const d = o.init(); if (o === perfO) send(u, T.writePerf(d, 0x10));
      const v = view(p, d), vals = v.options ? v.options.map(([x]) => x) : [v.min, v.max];
      for (const x of [Math.min(...vals), Math.max(...vals)]) { writeParam(d, { ...p, options: undefined, min: 0, max: 2 ** 30 }, x); u.send(p.send(x, ctx, d)); assert.equal(readParam(read(), p), x, `${o.key} ${p.key} ${x}`); }
    }
  }
});

test('the settings of a sample: every value the editor can send is kept, and nothing else in the 128 samples changes', { skip }, () => {
  const u = unitOf();
  for (const n of [0, 5, 127]) {
    for (const end of [0, 1, 2]) {
      const before = readSound(u, n), want = before.slice(), others = [n ? n - 1 : 1, n < 127 ? n + 1 : 126].map((k) => [k, readSound(u, k).join()]);
      for (const p of T.WRITABLE) { const r = paramRange(p), vals = p.options?.map(([x]) => x); writeParam(want, p, end === 2 ? pick(p, want) : vals ? vals[end ? vals.length - 1 : 0] : end ? r.max : r.min); }
      send(u, changes(n, before, want, 0x10).messages);
      same(sampleO, readSound(u, n), want, `sample ${sampleNo(n)}`);
      for (const [k, was] of others) assert.equal(readSound(u, k).join(), was);
    }
  }
  // the names and the facts of the wave are read only in the OS too
  const was = readSound(u, 5).join();
  u.send(dt1(M, 0x10, [0x20, 5, 0, 0x2c], [65, 66, 67])); u.send(dt1(M, 0x10, [0x30, 5, 0, 0x08], [1])); u.send(dt1(M, 0x10, [0x30, 5, 0, 0x18], [3]));
  const now = readSound(u, 5);
  assert.equal(Array.from(now.slice(T.S + 0x2c)).join(), was.split(',').slice(T.S + 0x2c).join());
});

test('a whole performance, sent over any other: voice reserves and key ranges arrive too', { skip }, () => {
  const u = unitOf();
  for (let k = 0; k < 12; k++) { const d = mixed(perfO); send(u, perfO.sendAll.build(d, ctx)); same(perfO, readPerf(u), d, `performance ${k}`); }
  const s = mixed(sysO); send(u, sysO.sendAll.build(s, ctx)); same(sysO, Uint8Array.from(ask(u, [0, 0, 0, 0], T.SYSTEM)), s, 'system');
});

test('demo mode answers as the OS does', { skip }, () => {
  const u = unitOf(), sim = simulate(), hear = (m) => sim.handle(Uint8Array.from(m))[0];
  const start = mixed(perfO);
  for (const m of T.writePerf(start, 0x10)) { u.send(m); sim.handle(Uint8Array.from(m)); }
  const spots = [...perfO.params, ...sysO.params].filter((p) => !p.readOnly && !/^(mfx|chorus|reverb)\d/.test(p.key));
  for (let k = 0; k < 400; k++) {
    const p = spots[rnd(spots.length)], n = p.bytes || p.nibbles || 1, a = sysO.params.includes(p) ? [0, 0, 0, p.at] : /^p\d_(?!reserve)/.test(p.key) ? [0x11, 0, p.part << 4, p.at] : [0x10, 0, 0, p.at];
    const m = dt1(M, 0x10, a, Array.from({ length: n }, () => rnd(p.nibbles ? 16 : 128)));
    u.send(m); sim.handle(Uint8Array.from(m));
    const q = rq1(M, 0x10, a, n);
    assert.deepEqual(Array.from(hear(q).slice(10, -2)), Array.from(u.send(q)[0].slice(10, -2)), `${p.key} ${m.map((x) => x.toString(16)).join(' ')}`);
  }
});

test('texts: each list of the editor is a list in the OS', { skip }, () => {
  const u = unitOf(), norm = (s) => String(s).replace(/[\s,]/g, '').toLowerCase().replace(/^\d\d:(?=[a-z])/, '').replace(/(semitone|cent|sec|deg|hz|ms|db|st|s|m|%)$/, '').replace(/^\+/, '').replace(/\.0+$/, '').replace(/(\.\d)0$/, '$1');
  const at = (a) => u.list(a).map(norm), of = (p) => { const { min, max } = paramRange(p); return Array.from({ length: max - min + 1 }, (_, i) => norm(p.options ? p.options[i][1] : formatParam(p, min + i))); };
  const P = new Map([...sampleO.params, ...perfO.params, ...sysO.params].map((p) => [p.key, p]));
  for (const [key, a] of [['keyAssign', 0xfea54], ['trigger', 0xfe6fc], ['gain', 0xfe264], ['curve', 0xfe70c], ['fadeIn', 0xfea4c], ['fadeOut', 0xfea44], ['lfoWave', 0xfe9e4], ['lfoOffset', 0xfe9dc], ['lfoFadeMode', 0xfe9d4], ['pitchKey', 0xfea3c], ['panKey', 0xfea2c], ['pitchRandom', 0xfe714], ['panMode', 0xfea34],
    ['portaMode', 0xfea1c], ['portaType', 0xfea04], ['portaStart', 0xfe9f4], ['beatType', 0xfe7d4], ['stereo', 0xfe74c], ['p0_output', 0xfeb94], ['mfxOut', 0xfeb84], ['clock', 0xfe7cc], ['knobs', 0xfe79c], ['C1out', 0xfe794], ['p0_hold1', 0xfe7a4], ['p0_map', 0xfe7c4], ['mfxType', 0xfe7e4], ['control', 0xfe9a4], ['attenuation', 0xfeb4c]]) {
    const l = at(a), mine = of(P.get(key)); assert.deepEqual(mine, l.slice(0, mine.length), key);
  }
  assert.deepEqual(P.get('C1cc').options.map(([, x]) => x.slice(0, 4)), u.list(0xfeb8c));
  // the effects: every text with a list of its own in the image
  const lists = []; for (let a = 0xfe1d0; a < 0xfebc8; a += 4) { const n = u.m.r32(0x8c00ac88 + a), q = u.m.r32(0x8c00ac88 + a + 4) >>> 0; if (n > 1 && n < 200 && q >>> 24 === 0x8c) lists.push(at(a)); }
  let found = 0; const other = new Set(), NOTE = /^(\d(\/\d+)?[t.]?)$/;
  for (const [kind, types, count] of [['mfx', 41, 32], ['chorus', 8, 10], ['reverb', 9, 24]]) for (let t = 0; t < types; t++) for (let n = 1; n <= count; n++) {
    const s = effectParam(kind, n, t); if (s.hidden) continue;
    assert.ok(s.max <= 127 && s.min === 0, `${kind} ${t} ${n}`);
    const x = of(s); if (x.every((v, i) => v === String(i))) continue;
    // note values (the tempo-synced end of a rate or time) are pictures in the VariOS's own character set
    const cut = x.length > 100 && NOTE.test(x.at(-1)) ? x.length - 16 : x.length;
    if (lists.some((l) => l.length >= x.length && x.slice(0, cut).every((v, i) => v === l[i]))) found++; else other.add(`${s.label} ${x[0]}..${x.at(-1)}`);
  }
  assert.ok(found >= 590, String(found));
  // the rest is written by a routine of the OS, not from a list: compared by eye with the VP-9000's routine numbers (docs)
  assert.deepEqual([...other].filter((x) => !/Bal(a?)nce|Pan|D(e?)la?y( \d)? Time|Pitch|Fine|Tuning|Rev(erb)? Time|Room Size|Ratio|DE Freq/i.test(x)), [], 'texts made by a routine');
});

test('the VariOS-8 and the VariOS 303 do not take this program\'s messages, and this one not theirs', { skip: skip || !fs.existsSync(VOID) }, async () => {
  const v = await import(VOID.href), u = unitOf();
  assert.equal(u.send(rq1([0, 0x6d], 0x10, [0x10, 0, 0, 0], 12)).length, 0);
  const before = readSound(u, 3).join(); u.send(dt1([0, 0x6d], 0x10, [0x20, 3, 0, 0], [9, 7])); assert.equal(readSound(u, 3).join(), before);
  if (!v.haveImages) return;
  for (const kind of [8, 3]) {
    const other = new v.Unit(kind), ram = () => Buffer.from(other.m.bus.m.subarray(0, 0xc00000)); // the program and its patches; the stack and the message are above
    other.send(dt1([0, 0x1d], 0x10, [0x20, 3, 0x7f, 0], [1])); // the first message writes the parser's own work area
    const was = ram();
    for (const m of changes(3, sampleO.init(), mixed(sampleO), 0x10).messages) assert.equal(other.send(m).length, 0);
    assert.equal(other.send(rq1([0, 0x1d], 0x10, [0x20, 3, 0, 0], 56)).length, 0);
    assert.ok(ram().equals(was), `VariOS program ${kind}: memory changed`);
  }
});

// the OS does not look at the sum
test('a whole message with a wrong header changes nothing and gets no answer', { skip }, async () => { const u = unitOf(); await headerCheck({ model: M, obj: perfO, ctx, lax: ['a request with a wrong checksum', 'a write with a wrong checksum'], send: (m) => u.send(m) }); });
