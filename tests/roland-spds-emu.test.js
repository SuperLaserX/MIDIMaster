// The SPD-S editor against the unit's own program (OS 1.20 in tools/roland/td/spds.mjs): its messages, its limits and texts, its first values, its
// receiver. Skipped without the firmware image.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import def, { _test } from '../js/devices/defs/roland-spds.js';
import * as M from '../js/devices/defs/roland-spds-model.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';
import { wrongHeaders } from './helpers/roland-header.js';

const tool = new URL('../tools/roland/td/spds.mjs', import.meta.url);
const S = existsSync(fileURLToPath(tool)) ? await import(tool) : null, skip = !S || !existsSync(fileURLToPath(S.IMAGE)) ? 'no SPD-S firmware here' : false;
const { upTo } = M;
/** A unit with its own first values everywhere. */
function unit() {
  const u = new S.SPDS();
  u.call(0x2592d0); for (let n = 0; n < 128; n++) u.call(0x258d1c, n);
  return u;
}
const patchIn = (u, n) => u.read(S.MEM.patches + n * M.PATCH, M.PATCH), setupIn = (u) => u.read(S.MEM.setup, 206);
const ctx = () => ({ deviceId: 0x10, loaded: new Set() });

test('its first setup and first patch are the editor\'s', { skip }, () => {
  const u = unit(); assert.deepEqual(setupIn(u), M.firstSetup());
  const d = M.firstPatch(); assert.deepEqual(patchIn(u, 0), d); assert.deepEqual(patchIn(u, 127), d);
});

test('its dumps are read, and are what the editor would send', { skip }, () => {
  const u = unit(); u.set(0x44, 5, 33); u.set(0x4e, (5 << 8) | 2, 517);
  const s = u.dump('setup'), p = u.dump('patches');
  assert.deepEqual(M.gather(s).setup.data, setupIn(u)); const all = M.gather(p).patches; assert.ok(all.whole);
  const d = M.patchOf(all.data, 5); assert.equal(d[21], 33); assert.equal(readParam(d, M.padParam(2, 0)), 517);
  assert.deepEqual(M.messages('setup', setupIn(u), 0x10), s); assert.deepEqual(M.messages('patches', all.data, 0x10), p);
});

test('it answers the editor\'s requests', { skip }, () => {
  const u = unit();
  for (const [key, id] of [['setup', 0x60], ['patches', 0x61]]) { u.events = []; u.receive(M.request(key, 0x10)); assert.ok(u.events.some((e) => e.includes(id)), `${key}: ${u.events.map((e) => [...e].join(' '))}`); }
  u.events = []; u.receive(M.request('setup', 0x11)); assert.equal(u.events.length, 0, 'another Device ID');
});

test('whole messages with a wrong header: no answer, nothing stored', { skip }, () => {
  const u = unit(), model = def.sysex.model, ask = M.request('setup', 0x10), d = M.firstSetup(); d[8] = 3; const was = setupIn(u), msgs = M.messages('setup', d, 0x10);
  for (const [what, m] of wrongHeaders(ask, model)) { u.events = []; u.receive(m); assert.ok(!u.events.some((e) => e.includes(0x60)), `a request with ${what}`); }
  for (let k = 0; k < 6; k++) { let what; for (const m of msgs) { const [name, bad] = wrongHeaders(m, model)[k]; what = name; u.receive(bad); } assert.deepEqual(setupIn(u), was, `a dump with ${what}`); }
  for (const m of msgs) u.receive(m); assert.notDeepEqual(setupIn(u), was);
});

test('it stores one patch from the editor and moves nothing else', { skip }, () => {
  const u = unit(), c = ctx();
  for (let n = 0; n < 128; n++) { u.set(0x44, n, n); u.set(0x46, n, 33 + (n % 90)); }
  _test.stateOf(c).patches = u.read(S.MEM.patches, 128 * M.PATCH);
  for (const n of [0, 77, 127]) {
    const want = u.read(S.MEM.patches, 128 * M.PATCH), d = M.putName(M.firstPatch(), `Mine ${n}`); M.setEffect(d, n % 30); d[M.padAt(3)] = 2; want.set(d, n * M.PATCH);
    u.events = []; for (const m of def.objects[0].slots.store(0, n, c, d)) u.receive(m);
    assert.deepEqual(u.read(S.MEM.patches, 128 * M.PATCH), want, `patch ${n + 1}`); assert.ok(u.events.some((e) => e.includes(0x64)));
  }
  const was = u.read(S.MEM.patches, 128 * M.PATCH); for (const m of def.objects[0].toSyx(M.putName(M.firstPatch(), 'Alone'), c)) u.receive(m);
  assert.deepEqual(u.read(S.MEM.patches, 128 * M.PATCH), was, 'one patch as a file changes nothing');
});

test('it stores the setup from the editor and keeps its Device ID', { skip }, () => {
  const u = unit(), d = M.firstSetup(); d[8] = 3; d[M.inputAt(9)] = 5; d[12] = 7;
  for (const m of def.objects[1].sendAll.build(d, ctx())) u.receive(m);
  d[12] = 16; assert.deepEqual(setupIn(u), d);
});

test('its limits are the editor\'s, setting by setting', { skip }, () => {
  const u = unit(), { D } = M, edges = (r) => [r[3], r[4]];
  const same = (r, read, p, i) => { for (const v of edges(r)) { u.set(p, i, v); const d = read(); const o = Math.abs(r[2]) === 2 ? (d[r[1]] << 8) | d[r[1] + 1] : r[2] < 0 ? (d[r[1]] << 24) >> 24 : d[r[1]]; assert.equal(o, v, `${r[0]} ${v}`); } };
  const row = (p) => u.m.r16(S.MEM.PARAMS + 20 * p + 12), byOff = (from, to, off) => upTo(to - from).map((k) => from + k).find((p) => row(p) === off);
  for (const r of D.SYSTEM) same(r, () => setupIn(u), byOff(0x0a, 0x23, r[1]), -1);
  for (const r of D.INPUT) same(r, () => setupIn(u).subarray(M.inputAt(12)), byOff(0x23, 0x2f, r[1]), 12);
  for (const r of D.PATCH) same(r, () => patchIn(u, 9), byOff(0x2f, 0x4e, r[1]), 9);
  for (const r of [...D.PAD, ['Wave A', 0, 2, 0, 899], ['Wave B', 4, 2, 0, 899]]) same(r, () => patchIn(u, 9).subarray(M.padAt(12)), byOff(0x4e, 0x60, r[1]), (9 << 8) | 12);
  D.EFFECTS.forEach((rows, t) => { u.set(0x43, 9, t); rows.forEach((r, i) => same(r, () => patchIn(u, 9), 0x2f + (i < rows.length - 3 ? i : r[1]), 9)); });
});

test('settings that no page of it shows: the order of the wave list', { skip }, () => {
  const u = unit(), name = u.m.r16(S.MEM.PARAMS + 20 * 112 + 12), up = (c) => (c >= 97 && c < 123 ? c - 32 : c);
  u.lib.set(0x10678, (r) => up(r[6] & 255)); u.lib.set(0x10610, (r) => { const a = u.str(r[6] >>> 0), b = u.str(r[7] >>> 0); return a < b ? -1 : a > b ? 1 : 0; });
  ['ZEBRA', 'apple', 'MANGO', 'BERRY'].forEach((s, i) => { u.set(0x65, i + 1, 1); u.write(S.MEM.waves + S.MEM.WAVE * (i + 1) + name, [...s.padEnd(8)].map((c) => c.charCodeAt(0))); });
  const p = M.SETUP_PARAMS.find((q) => q.label === 'Wave List Order'), first = upTo(6);
  for (const [v, want] of [[0, first], [1, [1, 3, 2, 0, 4, 5]], [0, first]]) {
    const d = M.firstSetup(); d[p.offset] = v; for (const m of def.objects[1].sendAll.build(d, ctx())) u.receive(m);
    assert.equal(setupIn(u)[4], v); u.call(0x8c40c6, -1); assert.deepEqual(first.map((i) => u.m.r16(0x8e5638 + 2 * i)), want, p.options[v][1]);
  }
});
