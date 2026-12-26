// The RSS-10 editor against the unit's own v1.01 program run in an emulator (tools/roland/rss10): it stands in for a hardware
// check, as the RSS-10 sends no settings. Whole messages go into its own receiver. Skipped without the tool or the ROM image.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { firmware, NO_FIRMWARE } from './helpers/firmware.js';
import { wrongHeaders } from './helpers/roland-header.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import rss10, * as R from '../js/devices/defs/roland-rss10.js';

const TOOL = [new URL('../tools/roland/rss10/machine.mjs', import.meta.url), new URL('file:///Z:/MIDIMaster/tools/roland/rss10/machine.mjs')].find((u) => existsSync(u));
const rom = firmware('Roland/RSS-10/rss10a101.BIN'), skip = (!rom || !TOOL) && NO_FIRMWARE;
const [space, system] = rss10.objects, { O, S, G } = R._test, ctx = { deviceId: 0 };
const started = async () => { const { Rss10 } = await import(TOOL.href), m = new Rss10(rom[0].bytes); m.boot(); return m; };
const play = (m, msgs, ms = 40) => { for (const b of typeof msgs[0] === 'number' ? [msgs] : msgs) { m.receive(Array.from(b), 0); m.run(b.length * 0.32 + 2); } m.run(ms); for (let i = 0; m.w(0x8d3f) !== m.w(0x8d41); i++) { m.run(20); assert.ok(i < 500, 'the unit has taken its events'); } m.run(20); assert.equal(m.uart[0].lost ?? 0, 0); };
const SRC = { A: [0x5fae, 0x5fb2, 0x5fb6, 0x64ba, 0x64c6, 0x602c, 0x6034, 0x6022, 0x6028], B: [0x5fb0, 0x5fb4, 0x5fb8, 0x64bc, 0x64c8, 0x602e, 0x6036, 0x6024, 0x602a] };
/** The unit's own variables, in the order of what(). */
const inUnit = (m) => [m.w(0x6032), m.w(0x6030), ...Object.values(SRC).flatMap((a) => a.map((x) => m.sw(x))), m.w(0x79c), m.w(0x7a0), m.w(0x79e), m.w(0x64be) << m.w(0x64b0), m.w(0x7a6)];
const coarse = (v) => { let u = 0; while (v >> u > 16383) u++; return v >> u << u; }; // steps of 2 or 4 cm above 163 m
const what = (d) => [d[O.func], d[O.delay], ...['A', 'B'].flatMap((k) => { const { xyz, u } = R.toXyz(R.source(d, k)), o = O[k]; return [...xyz, u, d[o + S.level], d[o + S.direct], d[o + S.mute], d[o + S.clip] | d[o + S.clip + 1] << 8, d[o + S.noLimit]]; }),
  d[O.size], d[O.time], d[O.flavor], coarse(d[O.floor] | d[O.floor + 1] << 8), d[O.floorColor] * 4];
/** The two lists without source B, which the unit does not take while it flies. */
const same = (m, d, t) => { const cut = (a, g) => (d[O.func] === R.STATIONARY ? [a, g] : [a.filter((_, i) => i < 11 || i > 19), g.filter((_, i) => i !== 1)]); assert.deepEqual(cut(inUnit(m), gains(m)), cut(what(d), gainsOf(d)), t); };
/** The gains that the unit takes from the tables in its ROM: their place. */
const table = (m, at, v) => { for (let i = 0; i < 128; i++) if (m.w(at + 2 * i) === v) return i; return -1; };
const gains = (m) => [table(m, 0x952, m.w(0x624a)), table(m, 0x952, m.w(0x624c)), table(m, 0x952, m.w(0x63c6)), table(m, 0x952, m.w(0x61c0)), table(m, 0x852, m.w(0x61fc))];
const gainsOf = (d) => [d[O.A + S.level], d[O.B + S.level], d[O.level], d[O.reflection], d[O.out]];
const wall = (m, d) => assert.deepEqual([m.w(0x62e2), m.w(0x62e4)], [m.w(0xb86 + 4 * d[O.wall]), m.w(0xb88 + 4 * d[O.wall])]);
/** The unit looks at the room size and the reverb time between its other work: up to some tenths of a second after a room size. */
const slow = (m, d) => { for (let i = 0; i < 100 && (m.w(0x79c) !== d[O.size] || m.w(0x7a0) !== d[O.time]); i++) m.run(20); };
let seed = 7; const rnd = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
const random = (func) => { const d = R.initial(); for (const p of space.params) { const v = p.options ? p.options[rnd(p.options.length)][0] : p.min + rnd((p.key.startsWith('dist') && rnd(2) ? 500 : p.max) - p.min + 1); writeParam(d, p, v); } d[O.func] = func; return R.settle(d); };

test('RSS-10: the page starts as the unit after power on', { skip, timeout: 120000 }, async () => {
  const m = await started(), d = R.initial(), here = inUnit(m), own = what(d);
  // the unit has X 91, Y 41 for its first places; it has read no level from MIDI yet
  for (const i of [6, 15]) { here[i] = own[i]; } assert.deepEqual(here, own); assert.deepEqual(gains(m), gainsOf(d)); wall(m, d); assert.equal(m.w(0x7a8), d[O.move]); assert.deepEqual([m.w(0x95d2), m.w(0x5e43)], [2, 2]);
});

test('RSS-10: Send puts every value into the unit, in each mode', { skip, timeout: 300000 }, async () => {
  const m = await started();
  for (let i = 0; i < 60; i++) {
    const d = i < R._test.STARTS.length ? R._test.STARTS[i].make() : random([R.FLYING, R.STATIONARY, R.TRANSAURAL][i % 3]);
    play(m, space.sendAll.build(d, ctx), 250); same(m, d, `setting ${i}`); wall(m, d); if (d[O.func] === R.FLYING) assert.equal(m.w(0x7a8), d[O.move]); assert.equal(m.w(0x853a), 0, 'nothing held');
  }
});

test('RSS-10: every control sends its own value', { skip, timeout: 300000 }, async () => {
  const m = await started(), d = R.initial(); play(m, space.sendAll.build(d, ctx), 250);
  for (const func of [R.FLYING, R.STATIONARY, R.FLYING]) {
    writeParam(d, space.params[0], func); play(m, space.params[0].send(func, ctx, d), 250); same(m, d, `mode ${func}`);
    for (const p of space.params.slice(1)) {
      const v = p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p; if (v.hidden) continue;
      for (const x of v.options ? v.options.map(([y]) => y) : [p.min, p.max, Math.round((p.min + p.max) / 3)]) { writeParam(d, p, x); p.after?.(d); assert.equal(readParam(d, p), x); play(m, p.send(x, ctx, d)); if (p.key === 'size' || p.key === 'time') slow(m, d); same(m, d, `${p.key} ${x}`); }
      wall(m, d);
    }
  }
});

test('RSS-10: the settings page, demo and group IDs', { skip, timeout: 300000 }, async () => {
  const m = await started(), s = system.init(), at = { output: 0x95d2, angle: 0x5e43, phase: 0x60d8, bypass: 0x6026, cc: 0x8d5f, demoLock: 0x8d59, demo: 0x5e41 };
  for (const p of system.params) {
    for (const x of p.options ? p.options.map(([y]) => y).slice(0, 12) : [p.max, p.min]) {
      if (p.key === 'receive') continue; writeParam(s, p, x); play(m, p.send(x, ctx, s), 60);
      const got = p.key[0] === 'g' ? m.b(0x84fc + Number(p.key.slice(1))) : p.key === 'partA' ? m.b(0x8d5d) : p.key === 'partB' ? m.b(0x8d5e) : p.key === 'lock' ? Number(m.w(0x5e4a) > 0) : m.w(at[p.key]); assert.equal(got, x, `${p.key} ${x}`);
    }
    if (p.options) { const x = system.init()[p.offset ?? 0]; writeParam(s, p, x); play(m, p.send(x, ctx, s), 60); }
  }
  s[G.groups + 5] = 1; s[G.demo] = 12; s[G.angle] = 6; play(m, system.sendAll.build(s, ctx), 200); assert.deepEqual([m.w(0x5e41), m.w(0x5e43), m.b(0x84fc + 5), m.b(0x84fc + 6)], [12, 6, 1, 0]);
  const d = R.initial(), wallOf = (dev, v) => { d[O.wall] = v; return space.params.find((p) => p.key === 'wall').send(v, { deviceId: dev }, d); };
  for (const [dev, v] of [[0x45, 3], [0x7e, 20], [0x7f, 9]]) { play(m, wallOf(dev, v)); wall(m, d); }
  play(m, wallOf(0x46, 25)); d[O.wall] = 9; wall(m, d);
  const receive = system.params.find((p) => p.key === 'receive'); play(m, receive.send(1, ctx, s)); play(m, wallOf(0, 30)); d[O.wall] = 9; wall(m, d); play(m, receive.send(0, ctx, s)); play(m, wallOf(0, 30)); wall(m, d);
  play(m, space.sendAll.build(d, ctx), 250); play(m, R._test.demoMsgs(ctx, 12), 1500); assert.equal(m.b(0x5e4c), 0x13, 'the demo plays'); play(m, system.actions[1].run({ ctx, send: (x) => play(m, x, 1500) }) ?? [0xfe], 100); assert.equal(m.b(0x5e4c), 0); const back = inUnit(m), own = what(d); assert.equal(table(m, 0xa52, m.w(0x62e0)), d[O.time], 'the reverb time'); back[21] = own[21]; assert.deepEqual(back, own, 'back at the settings');
});

test('RSS-10: messages that are not its own', { skip, timeout: 120000 }, async () => {
  const m = await started(), d = R.initial(); play(m, space.sendAll.build(d, ctx), 250); const was = inUnit(m), right = [R.placeMsg(R._test.STARTS[2].make(), 'A', ctx), space.params.find((p) => p.key === 'size').send(0, ctx, (() => { const x = R.initial(); x[O.size] = 2; return x; })())];
  for (const msg of right) {
    for (const [what1, bad] of wrongHeaders(msg, [0x6c])) if (what1 !== 'a wrong checksum') { play(m, bad); assert.deepEqual(inUnit(m), was, what1); } // the unit does not check the sum
    const cmd = Array.from(msg); cmd[4] = 0x11; play(m, cmd); assert.deepEqual(inUnit(m), was, 'a request');
  }
  const sum = Array.from(right[0]); sum[sum.length - 2] ^= 1; play(m, sum); assert.notDeepEqual(inUnit(m), was, 'taken with a wrong sum too');
});
