// The Subharmonicon's own firmware 1.1.1, run whole (tools/moog/subh/board.mjs), takes what the editor sends. Skipped without the firmware.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import sub, { PANEL, initPanel, setMsg } from '../js/devices/defs/moog-subharmonicon.js';

const board = new URL('../tools/moog/subh/board.mjs', import.meta.url), img = new URL('../re/other/pop/sub/fw1_1_1.img', import.meta.url);
const skip = !existsSync(board) || !existsSync(img) ? 'no firmware here' : false;
const B = skip ? null : await import(board.href);
let unit = null, pitch = [0, 0, 0, 0];
const start = (ee) => { const u = new B.Subharmonicon(ee); u.watch(0x84730, (c) => { pitch[c.acc & 1] = c.F[0]; pitch[2] = c.F[2]; pitch[3] = c.F[3]; }); return u; };
const go = () => (unit ??= start());
const list = (m) => (typeof m[0] === 'number' ? [m] : m);
const ctx = { channel: 0 }, panel = sub.objects[0], global = sub.objects[1];
const to = (key, v, u = go()) => { for (const m of list(panel.sendParam(PANEL.find((p) => p.key === key), v, null, ctx))) u.send(m, 1e5); u.run(8e5); };
const set = (key, v, c = ctx, u = go()) => { const w = u.writes; u.send(list(global.sendParam(global.params.find((p) => p.key === key), v, null, c)).flat(), 1e6); u.run(4e6); return u.writes - w; };
// where its settings are; it writes elsewhere by itself now and then
const kept = (u) => Buffer.from(u.ee.subarray(0, 0x9e)).toString('hex');
const u32 = (u, a) => u.m[a] | (u.m[a + 1] << 16);

test('it starts and answers who it is', { skip }, () => {
  assert.deepEqual(go().send([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]).slice(0, 8), [0xf0, 0x7e, 0x7f, 6, 2, 4, 0, 0x1b]);
});

test('oscillators: 30 semitones each way, in whole ones under a held note; pitch bend', { skip }, () => {
  const u = go(); u.send([0x90, 60, 100]);
  for (const [key, i] of [['v1freq', 0], ['v2freq', 1]]) {
    for (const v of [0, 1000, 0x2000, 0x2000 + 137, 0x2000 + 274, 16383]) { to(key, v); assert.ok(Math.abs(pitch[i] - Math.floor(30 + (v * 60) / 16384)) <= 0.01, `${key} ${v}: ${pitch[i]}`); }
    to(key, 0x2000); assert.equal(pitch[i], 60);
  }
  u.send([0xe0, 127, 127]); u.run(3e6); assert.ok(Math.abs(pitch[2] - 2) < 0.001); u.send([0xe0, 0, 64]); u.send([0x80, 60, 0]);
});

test('subharmonics: every choice, and only the middle of eight counts', { skip }, () => {
  const u = go();
  for (const [key, at, cc] of [['v1sub1', 0xf484, 103], ['v1sub2', 0xf485, 104], ['v2sub1', 0xf486, 105], ['v2sub2', 0xf487, 106]]) {
    for (const [v, name] of PANEL.find((p) => p.key === key).options) { to(key, v); assert.equal(u.m[at] + 1, parseInt(name, 10), `${key} ${v}`); }
    to(key, 68);
    for (const v of [0, 1, 2, 6, 7, 8, 127]) { u.send([0xb0, cc, v], 1e5); u.run(6e5); assert.equal(u.m[at], 7, `${cc} ${v}`); }
    for (const v of [3, 4, 5]) { to(key, 124); u.send([0xb0, cc, v], 1e5); u.run(6e5); assert.equal(u.m[at], 15); }
  }
});

test('envelopes: ten seconds times the square', { skip }, () => {
  const u = go();
  for (const [key, at] of [['vcfA', 0xef50], ['vcfD', 0xef54], ['vcaA', 0xefa0], ['vcaD', 0xefa4]]) for (const v of [130, 5181, 0x2000, 12345, 16383]) {
    to(key, v); const us = u32(u, at), shown = PANEL.find((p) => p.key === key).format(v), sec = parseFloat(shown) / (shown.includes('ms') ? 1000 : 1);
    assert.ok(Math.abs(us / 1e6 - 10 * (v / 16384) ** 2) < 0.001 * Math.max(1, us / 1e6), `${key} ${v}: ${us}`); assert.ok(Math.abs(sec - us / 1e6) < 0.01, shown);
  }
});

test('rhythm logic; a running sequence goes to a note', { skip }, () => {
  const u = go();
  for (const v of [127, 0]) { to('logic', v); assert.equal(u.m[0xee67], v ? 1 : 0); }
  u.send([0xb0, 113, 62]); u.run(2e6); assert.equal(u.m[0xee67], 0); u.send([0xb0, 113, 63]); u.run(2e6); assert.equal(u.m[0xee67], 1, 'from 63, not 64'); to('logic', 0);
  u.send([0xfa]); u.run(3e6); assert.equal(u.m[0xee62], 1);
  for (const [n, by] of [[72, 12], [1, -59], [127, 67], [0, 0]]) { to('transpose', n); assert.equal(pitch[3], by); }
  u.send([0x90, 48, 100]); u.run(3e6); assert.equal(pitch[3], -12); to('transpose', 0); u.send([0xfc]); u.run(1e6); assert.equal(u.m[0xee62], 0); u.send([0xfb]); u.run(1e6); assert.equal(u.m[0xee62], 1); u.send([0xfc]);
});

test('whole page at once; every inert controller leaves it alone', { skip }, () => {
  const u = go(), d = initPanel(); PANEL.forEach((p, i) => p.set(d, p.options ? p.options[(i * 3) % p.options.length][0] : 1000 * (i + 1)));
  u.send(panel.sendAll.build(d, ctx).flat()); u.run(3e6);
  const cells = () => Array.from(u.m.slice(0xc2ab, 0xc2b9)), want = [];
  const v = (k) => { const p = PANEL.find((x) => x.key === k); return p.lsb ? p.get(d) : p.get(d) << 7; };
  want.push(...['v1freq', 'v2freq', 'vcfA', 'vcfD', 'vcaA', 'vcaD', 'v1sub1', 'v1sub2', 'v2sub1', 'v2sub2'].map(v));
  assert.deepEqual(cells().slice(0, 10), want); assert.equal(cells()[12], v('logic') ? 1 : 0); assert.equal(cells()[13], v('transpose') >> 7);
  const known = new Set([...PANEL.flatMap((p) => [p.cc, p.lsb ?? p.cc]), 110, 111]), before = cells();
  for (let c = 0; c < 120; c++) if (!known.has(c)) u.send([0xb0, c, 99], 1e5); u.run(3e6); assert.deepEqual(cells(), before);
});

test('settings are taken, kept without power, and nothing else is', { skip }, () => {
  let u = go(); const chan = (c, n) => { u.send([0xb0 | c, 119, n], 4e5); return u.m[0xc2b8] === n; };
  assert.ok(chan(0, 10)); assert.ok(!chan(4, 11));
  assert.ok(set('channel', 4) > 0); assert.ok(chan(4, 12)); assert.ok(!chan(0, 13));
  set('channel', 16); for (let c = 0; c < 16; c++) assert.ok(chan(c, 20 + c), `channel ${c}`);
  for (const [v, k] of [[0, 0], [64, 1], [127, 2]]) { set('priority', v); assert.equal(u.m[0xc406] & 255, k); }
  set('priority', 64); set('play', 0); u.send([0xfa]); u.run(1e6); assert.equal(u.m[0xee62], 0);
  // power off
  u.run(4e7);
  u = unit = start(u.ee); assert.equal(u.m[0xc3c6], 16); assert.equal(u.m[0xc406] & 255, 1); assert.ok(chan(9, 33)); u.send([0xfa]); u.run(1e6); assert.equal(u.m[0xee62], 0);
  const w = kept(u); for (const p of PANEL) to(p.key, p.options ? p.options.at(-1)[0] : 999); u.run(3e7); assert.equal(kept(u), w, 'controllers are not stored');
  // the whole page puts it back
  u.send(global.sendAll.build(global.init(), ctx).flat()); u.run(3e7); assert.deepEqual([u.m[0xc3c6], u.m[0xc3df], u.m[0xc406] & 255], [0, 1, 2]);
});

test('note priority: low, high, last', { skip }, () => {
  const u = go(), plays = () => { u.run(3e6); return pitch[0]; }; to('v1freq', 0x2000);
  for (const [v, want] of [[0, 55], [64, 67], [127, 60]]) { set('priority', v); for (const n of [55, 67, 60]) { u.send([0x90, n, 99]); u.run(1e6); } assert.equal(plays(), want, String(v)); u.send([0xb0, 123, 0]); u.run(1e6); }
});

test('messages with another head or a changed byte do nothing', { skip }, () => {
  const u = go(), good = setMsg(1, 7), w = kept(u); const bad = [];
  for (const [i, v] of [[1, 5], [2, 0x1a], [2, 0x14], [3, 0x3e], [4, 0], [4, 3], [15, 5]]) { const m = good.slice(); m[i] = v; bad.push(m); }
  bad.push(setMsg(1, 17), good.slice(1));
  for (const m of bad) { assert.equal(u.send(m).length, 0); u.run(6e6); assert.equal(u.m[0xc3c6], 0, m.join(' ')); } assert.equal(kept(u), w);
  u.send(good); u.run(3e7); assert.equal(u.m[0xc3c6], 7); u.send(setMsg(1, 0)); u.run(3e7);
});
