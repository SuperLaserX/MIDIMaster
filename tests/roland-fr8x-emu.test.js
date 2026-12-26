// The FR-8x editor against the unit's own OS 2.53, run in an emulator (tools/roland/arr/fr8x.mjs). Skipped when the tools or the image are not there.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { simulate } from '../js/devices/defs/roland-fr8x.js';
import * as D from '../js/devices/defs/roland-fr8x-data.js';
import * as F from '../js/devices/defs/roland-fr8x-files.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { rq1, dt1, parseDt1, addrToInt, intToAddr } from '../js/core/midi/roland.js';
import { mixed } from './helpers/roland-fr8x.js';
import { headerCheck } from './helpers/roland-header-check.js';

const TOOL = new URL('../tools/roland/arr/fr8x.mjs', import.meta.url), tool = fs.existsSync(TOOL) ? await import(TOOL.href) : null, skip = tool?.haveImage() ? false : 'no image of the OS';
let one = null; const unitOf = () => (one ??= tool.unit().fact()), { MODEL, OBJECTS, range } = D, eq = (a, b, m) => { const i = Array.from(a).findIndex((v, k) => v !== b[k]); assert.ok(a.length === b.length && i < 0, `${m}: ${a.length} and ${b.length} bytes, first difference at ${i}: ${a[i]} and ${b[i]}`); };
const isOf = (a, n) => { let got = 0; return (out) => { got = 0; for (const m of out) { const p = parseDt1(Uint8Array.from(m), MODEL); if (p?.ok) got += p.data.length; } return got >= n; }; };
const read = (u, a, n) => { const d = new Uint8Array(n), have = new Uint8Array(n); for (const m of u.send(rq1(MODEL, 0x10, intToAddr(a), n), { until: isOf(a, n) })) { const p = parseDt1(Uint8Array.from(m), MODEL), at = addrToInt(p.addr) - a; p.data.forEach((v, i) => { if (at + i >= 0 && at + i < n) { d[at + i] = v; have[at + i] = 1; } }); } assert.ok(have.every(Boolean), `answer at ${a.toString(16)}`); return d; };
const readObject = (u, key, s, n) => { const d = D.initData(key, s, n); for (const b of OBJECTS[key].blocks) d.set(read(u, D.addressOf(key, b, s, n), b.n), b.at); return d; };
const write = (u, msgs) => { for (const m of msgs) u.send(Array.from(m), { idle: 2, step: 1.5e7 }); }, status = (u) => Array.from(parseDt1(Uint8Array.from(u.send(rq1(MODEL, 0x10, [0x71, 0, 0, 0], 16)).at(-1)), MODEL).data);
const SET = 26038, SETS = 8180;

test('a whole set comes with one request, and is the packed record of its files', { skip }, () => {
  const u = unitOf(), all = tool.factory(), s = 12, w = new Uint8Array(F.WHOLESIZE), at = new Map(F.WHOLE.map((b) => [b.a, b])); let n = 0;
  for (const m of u.send(rq1(MODEL, 0x10, intToAddr(D.setBase(s)), 0x200000), { idle: 6 })) { const p = parseDt1(Uint8Array.from(m), MODEL), b = at.get(addrToInt(p.addr) - D.setBase(s)); assert.ok(b && b.n === p.data.length, `block at ${p.addr}`); w.set(p.data, b.at); n++; }
  assert.equal(n, F.WHOLE.length); const set = all.slice(SETS + SET * s, SETS + SET * (s + 1)), like = F.makeFile([F.initWhole()]), file = F.parse(like); like.set(set, file.sets[0]); eq(F.readSet(like, file, 0), w, 'set 13'); const again = Uint8Array.from(like); F.writeSet(again, file, 0, w); eq(again, like, 'written into the file');
});

test('every object: sent, read back the same, in the record of the memory and in the demo unit', { skip }, () => {
  const u = unitOf(), sim = simulate(), s = 3, w = F.initWhole(), like = F.makeFile([w]), file = F.parse(like); like.set(u.ram(SETS + SET * s, SET), file.sets[0]); const whole = F.readSet(like, file, 0);
  for (const o of def.objects) { const key = o.key, n = OBJECTS[key].count - 1, d = mixed(o); if (OBJECTS[key].head) d[0] = s; if (OBJECTS[key].head > 1) d[1] = n; const msgs = D.writeMessages(key, d, 0x10); write(u, msgs); for (const m of msgs) sim.handle(Uint8Array.from(m)); eq(readObject(u, key, s, n), d, key); if (OBJECTS[key].head) F.putObject(whole, key, d, n); for (const b of OBJECTS[key].blocks) { const [r] = sim.handle(rq1(MODEL, 0x10, intToAddr(D.addressOf(key, b, s, n)), b.n)); eq(r.slice(12, -2), d.slice(b.at, b.at + b.n), `demo ${key}`); } }
  F.writeSet(like, file, 0, whole); eq(u.ram(SETS + SET * s, SET), like.slice(file.sets[0], file.sets[0] + SET), 'the memory of set 4');
});

test('status, selecting a set and its registers, the bass mode', { skip }, async () => {
  const u = unitOf(); u.send(D_(dt1(MODEL, 0x10, intToAddr(0xcc000), [0, 0, 0])), { idle: 4 }); u.send(D_(def._test.selectSet(20)), { idle: 8 }); u.send(D_(def._test.selectRegister(0, 9)), { idle: 8 }); u.send(D_(def._test.selectRegister(1, 4)), { idle: 8 }); let st = status(u); assert.deepEqual(st.slice(0, 4), [0, 20, 9, 4]); const a = D.setBase(20) + 0x35, was = read(u, a, 1)[0];
  const sim = simulate(); for (const m of [def._test.selectSet(20), def._test.selectRegister(0, 9), def._test.selectRegister(1, 4)]) sim.handle(Uint8Array.from(m)); assert.deepEqual(Array.from(sim.handle(rq1(MODEL, 0x10, [0x71, 0, 0, 0], 16))[0].slice(12, 16)), st.slice(0, 4)); assert.equal(sim.handle(rq1(MODEL, 0x10, [0x71, 0, 0, 0], 16))[0].length - 14, st.length);
  for (const v of [1, 0]) { u.send(D_(dt1(MODEL, 0x10, intToAddr(a), [v])), { idle: 8 }); st = status(u); assert.equal(st[11] & 4, v ? 0 : 4); } u.send(D_(dt1(MODEL, 0x10, intToAddr(a), [was])), { idle: 4 });
});
const D_ = (m) => Array.from(m);

for (const part of [0, 1, 2, 3]) test(`a new multi effect starts as the unit starts it, part ${part + 1}`, { skip }, () => {
  const u = unitOf(), keys = ['treble', 'orch1', 'orch2', 'ochord'], st = status(u), s = st[1]; for (let t = 1 + part; t < D.MFX.length; t += 4) { const key = keys[t % keys.length], reg = st[{ treble: 2, orch1: 4, orch2: 5, ochord: 7 }[key]], b = OBJECTS[key].blocks[0], at = D.MFXAT[key], d = readObject(u, key, s, reg); D.setMfx(d, at, t); u.send(D_(D.changeMessage(key, d, at, 1, 0x10)), { idle: 3, step: 2e7 }); const now = read(u, D.addressOf(key, b, s, reg), b.n), n = 0x13 + 128; eq(now.slice(at - b.at, at - b.at + n), Uint8Array.from(d.slice(at, at + n), (v, i) => (i === 1 || (i > 2 && i < 7) || i >= 0x13 + 4 * D.MFX[t][5].length ? now[at - b.at + i] : v)), `${key} ${D.MFX[t][1]}`); }
});

test('a new multi effect of a register that is not selected: the editor sends its settings', { skip }, () => {
  const u = unitOf(); for (const [key, t] of [['ofbass', 5], ['orch1', 40], ['treble', 83], ['ochord', 1]]) { const p = def.objects.find((o) => o.key === key).params.find((x) => x.key === 'mfxType'), d = readObject(u, key, 7, 5); writeParam(d, p, t); write(u, p.send(t, { deviceId: 0x10 }, d)); eq(readObject(u, key, 7, 5), d, key); }
});

test('the master tune shows what the display shows', { skip }, () => { const u = unitOf(), T = 0x0c94bcdc; for (let raw = 24; raw <= 2024; raw += 25) { let i = 0; const cent = (k) => Math.round(12000 * Math.log2((4153 + k) / 4400)); while (cent(i) < raw - 1024) i++; const x = (u.r16(T + 2 * i) << 16) >> 16; assert.ok(Math.abs(x - cent(i)) <= 1, `row ${i}: ${x} and ${cent(i)}`); assert.equal(D.tuneText(raw), `${((4153 + i) / 10).toFixed(1)} Hz`); } });

test('stores: a set, the system, a user program; the unit answers when it is done', { skip }, () => {
  const u = unitOf(), done = (out) => out.some((m) => m[8] === 0x76); for (const m of [def._test.storeSet(20), dt1(MODEL, 0x10, [0x77, 0, 0, 0], [15, 0, 0, 0]), def._test.saveProgram(99, 13, 'Test program')]) { const before = u.flash(); const p = Array.from(m); if (p[8] === 0x76) u.send(Array.from(dt1(MODEL, 0x10, intToAddr(D.setBase(20) + 0x1a), [33])), { idle: 2 }); if (p[8] === 0x77) u.send(Array.from(dt1(MODEL, 0x10, intToAddr(0xc8001), [3])), { idle: 2 }); const out = u.send(p, { idle: 40, until: done }); assert.ok(done(out), `answer to ${p[8].toString(16)}`); const after = u.flash(); assert.ok(after[0] > before[0] && after[1] > before[1], `written: ${before} ${after}`); }
});

// the OS does not look at the sum
test('a whole message with a wrong header changes nothing and gets no answer', { skip }, async () => { const u = unitOf(); for (const obj of def.objects.slice(0, 2)) await headerCheck({ model: MODEL, obj, ctx: { deviceId: 0x10, data: {}, loaded: new Set() }, lax: ['a request with a wrong checksum', 'a write with a wrong checksum'], send: (m) => u.send(Array.from(m), { idle: 3, step: 1.5e7 }) }); });
