// The Mother-32's own firmware 2.0.1, run whole (tools/moog/m32/board.mjs), takes what the editor sends. Skipped without the firmware.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import m32, { initPattern, takes, STEPS, REST, internals } from '../js/devices/defs/moog-mother-32.js';

const board = new URL('../tools/moog/m32/board.mjs', import.meta.url), img = new URL('../re/other/pop/m32/fw2_0_1.img', import.meta.url);
const skip = !existsSync(board) || !existsSync(img) ? 'no firmware here' : false;
const B = skip ? null : await import(board.href), ctx = { channel: 0 };
const [pattern, controls, global] = m32.objects, { CONTROLS, SETTINGS } = internals;
let unit = null;
const start = (ee) => { const u = new B.Mother32(ee); u.run(4e7); return u; };
const go = () => (unit ??= start()), u32 = (u, a) => u.m[a] | (u.m[a + 1] << 16);
const send = (u, list, n = 2e5) => { for (const m of list) assert.deepEqual(u.send(m, n), [], 'it never answers'); };
const place = { cc1: 0x8334, cc2: 0x8336, cc4: 0x8338, cc7: 0x833a };
const control = (u, p, v) => send(u, [controls.sendParam(p, v, null, ctx)]);

test('controls: the four voltages, glide, sustain', { skip }, () => {
  const u = go();
  for (const p of CONTROLS) for (const v of [127, 0, 1, 64, 100, 127, 0]) {
    if (p.options && v !== 0 && v !== 127) continue; control(u, p, v);
    if (place[p.key]) assert.ok(Math.abs(u32(u, place[p.key]) / 1e6 - 5 - Number(p.format(v).replace(' V', ''))) < 0.006, `${p.key} ${v}`);
    if (p.key === 'glide') assert.equal(u.m[0x858a], v << 7); if (p.key === 'glideOn') assert.equal(u.m[0x83ab], v ? 1 : 0); if (p.key === 'sustain') assert.equal(u.m[0x8091], v ? 1 : 0);
  }
});

test('settings: 16 sources, bend ranges 0-12; kept at power off', { skip }, () => {
  const u = go();
  for (let v = 0; v < 16; v++) { send(u, global.sendParam(SETTINGS[0], v, null, ctx)); assert.equal(u.m[0x8048], v); }
  for (let v = 0; v <= 12; v++) { send(u, global.sendParam(SETTINGS[1], v, null, ctx)); assert.equal(u.m[0x804c], v); }
  send(u, global.sendAll.build(Uint8Array.from([5, 7]), ctx)); u.run(6e7);
  const again = start(u.ee); assert.deepEqual([again.m[0x8048], again.m[0x804c]], [5, 7]);
});

test('all 64 patterns; the other program changes do nothing', { skip }, () => {
  const u = go(), at = () => [u.m[0x8098], u.m[0x8099], u.m[0x8047]];
  for (let b = 0; b < 8; b++) for (let i = 0; i < 8; i++) { send(u, pattern.slots.recall(b, i, ctx), 1e5); assert.deepEqual(at(), [b, i, b * 8 + i]); }
  const old = [...at(), u.m[0x8048]]; for (const v of [0, 65, 70, 87, 127]) send(u, [[0xc0, v]], 1e5); assert.deepEqual([...at(), u.m[0x8048]], old);
});

/** The pattern sent as the editor does it, with REST pressed where it asks for it; then the unit against the editor. */
function check(u, d, burst) {
  u.empty(); u.record(true);
  for (const x of takes(d, ctx)) if (x.rests) for (let i = 0; i < x.rests; i++) { u.rest(); u.run(1e5); } else if (burst) send(u, [x.notes.flat()], 1e6); else send(u, x.notes, 1e5);
  const got = u.steps(); u.record(false); assert.equal(got.length, d[0] + 1);
  got.forEach((g, s) => {
    const n = d[1 + 2 * s], k = d[2 + 2 * s], prev = s ? d[2 * s - 1] : REST, tie = !!(k & 2) && s > 0 && n !== REST && prev !== REST;
    assert.equal(g.rest, n === REST, `step ${s + 1}`); if (n === REST) return;
    assert.deepEqual([g.note, g.accent, g.glide, g.ratchet], [n, !!(k & 1), tie, 1], `step ${s + 1}`); if (s && prev !== REST) assert.equal(got[s - 1].gate === 8, tie, `tie to step ${s + 1}`);
  });
}

test('patterns recorded as played notes: every step as in the editor', { skip }, () => {
  const u = go(); let x = 5; const next = (n) => { x = (x * 1103515245 + 12345) & 0x7fffffff; return (x >> 8) % n; };
  check(u, initPattern());
  for (let t = 0; t < 14; t++) { const d = initPattern(); d[0] = t < 3 ? 31 : next(STEPS); for (let s = 0; s < STEPS; s++) { d[1 + 2 * s] = next(6) ? (s && !next(4) ? Math.min(120, d[2 * s - 1]) : next(121)) : REST; d[2 + 2 * s] = next(4); } check(u, d, t % 2 === 1); }
});

test('start, continue, stop; a note transposes the pattern that runs, as written at C3', { skip }, () => {
  const u = go(); send(u, [[0xfa]]); assert.equal(u.m[0x808c], 1); const steps = JSON.stringify(u.steps());
  for (const by of [7, -12, 0]) { send(u, [[0x90, 48 + by, 64], [0x80, 48 + by, 0]]); assert.equal((u.m[0x87f9] << 16) >> 16, by); }
  assert.equal(JSON.stringify(u.steps()), steps); send(u, [[0xfc]]); assert.equal(u.m[0x808c], 0); send(u, [[0xfb]]); assert.equal(u.m[0x808c], 1); send(u, [[0xfc]]);
});

test('another channel and SysEx with a wrong head do nothing', { skip }, () => {
  const u = go(), state = () => JSON.stringify([u.m[0x8048], u.m[0x804c], u.m[0x8047], u.m[0x83ab], u.m[0x858a], u32(u, 0x8334), u.steps()]), old = state(); u.run(8e7); u.writes.length = 0;
  send(u, [...controls.sendAll.build(Uint8Array.from([9, 9, 9, 9, 99, 127, 0]), { channel: 1 }), ...global.sendAll.build(Uint8Array.from([2, 2]), { channel: 5 }), ...pattern.slots.recall(3, 3, { channel: 15 })]);
  for (const m of [[0xf0, 4, 0x15, 0x17, 0xf7], [0xf0, 5, 0x14, 0x17, 0xf7], [0xf0, 0x7e, 0x14, 0x17, 0xf7], [0xf0, 0x7e, 0x7f, 6, 1, 0xf7], [0xf0, 4, 0x14, 0x40, 0xf7]]) send(u, [m]);
  u.run(4e7); assert.equal(state(), old); assert.equal(u.writes.length, 0);
});
