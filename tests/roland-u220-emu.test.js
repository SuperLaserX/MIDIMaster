// The U-220 editor against the unit's own operating system (1.00, 1.01, 1.02) run in tools/roland/la/u220.mjs: every setting with the
// display's texts, the tones, the program maps, the bits no setting uses, and reading, storing, playing and a whole dump through the
// app's own queue in real time. The U-20 is in roland-u20-emu.test.js. Skipped without the images in re/roland/u220 and re/roland/u110.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readBankNames } from '../js/devices/generic/objects.js';
import { fullDumpSteps, runFullDump } from '../js/devices/generic/fulldump.js';
import {
  U, u220, skip, unit, app, obj, byKey, context, values, few, list, random, same, live, place, memory, inMemory, clean, settled, fill, scramble, moveTo, held, areaOf, nameAt, play,
  readParam, writeParam, everySetting, tonesAndNumbers, freeBitsAreSilent,
} from './helpers/roland-u220-unit.js';

for (const v of ['1.00', '1.01', '1.02']) test(`OS ${v}: every setting in its place, as the display writes it`, skip, () => everySetting(v));
test('OS 1.02: the tones, internal and of two cards, and the numbers of a patch', skip, (t) => tonesAndNumbers('1.02', t));
test('OS 1.02: the bits no setting uses change nothing that is heard', skip, async () => { assert.deepEqual(await freeBitsAreSilent('1.02'), [49, 38, 38, 10]); });

test('U-220: the program maps do what the page says', skip, async () => {
  const m = await unit('1.02'), M = obj(u220, 'map'), S = obj(u220, 'system'), ctx = context(); fill(m, u220); let s = S.fromSyx([Uint8Array.from(U.write(16, [0, 0, 0], U.nib(live(m, 'system', 8))))]), d = M.init();
  const set = (k, v) => { const p = byKey(M, k); d = d.slice(); writeParam(d, p, v); m.midi(list(M.sendParam(p, v, d, ctx)), { quiet: 60 }); settled(m, M, 0, d); same(live(m, 'map', U.MAPS), d); };
  const rx = (k, v) => { const p = byKey(S, k); s = s.slice(); writeParam(s, p, v); m.midi([S.sendParam(p, v, s, ctx)], { quiet: 300 }); same(live(m, 'system', 8), s); };
  m.midi(M.toSyx(d, ctx), { gap: 15, quiet: 800 }); same(live(m, 'map', U.MAPS), d);
  const P = obj(u220, 'performance'); m.midi(P.toSyx(P.init(), ctx), { gap: 15, quiet: 300 }); const pc = (ch, n) => m.midi([[0xc0 | ch, n]], { quiet: 1200 }), ctrl = readParam(s, byKey(S, 'ctrl'));
  // part 3 on channel 3, the rhythm part on 10
  const part3 = () => m.bytes(0x1430 + U.partAt(2), 1)[0] & 127, rhythm = () => m.bytes(0x1430 + 26, 1)[0] >> 5;
  for (const map of [0, 3]) {
    rx('rxTimbre', map); set(`t${map * 128 + 9}`, 77); pc(2, 9); assert.equal(part3(), 77); set(`t${map * 128 + 9}`, 128); pc(2, 9); assert.equal(part3(), 9, 'Dir'); set(`t${map * 128 + 20}`, 129); pc(2, 20); assert.equal(part3(), 9, 'Off');
    rx('rxRhythm', map); set(`r${map * 128 + 9}`, 2); pc(9, 9); assert.equal(rhythm(), 2); set(`r${map * 128 + 30}`, 5); pc(9, 30); assert.equal(rhythm(), 2, 'Off');
    // key E2 plays what G#2 has: the same waves as that key without a map
    for (const k of [40, 44]) m.midi([U.write(16, [0x11, k, 2], [k])], { quiet: 60 }); rx('rxInst', 4); const own = play(m, 40, 9), other = play(m, 44, 9); assert.notEqual(own, other); rx('rxInst', map); set(`i${map * 128 + 40}`, 9); assert.equal(play(m, 40, 9), other); set(`i${map * 128 + 40}`, 64); assert.equal(play(m, 40, 9), own); set(`i${map * 128 + 40}`, 65); assert.equal(play(m, 40, 9), '');
  }
  rx('rxPatch', 1); set('p133', 30); pc(ctrl, 5); assert.equal(nameAt(m, 0x1430), 'Demo 31'); pc(ctrl, 6); assert.equal(nameAt(m, 0x1430), 'Demo 7'); rx('rxPatch', 5); pc(ctrl, 9); assert.equal(nameAt(m, 0x1430), 'Demo 7');
});

test('U-220 through the app: finds the device ID, reads, names, stores, plays', skip, async () => {
  const u = await unit('1.02'), [P, T, R, M, S] = ['performance', 'patch', 'rhythm', 'map', 'system'].map((k) => obj(u220, k)), C = (k, d) => clean(u220, k, d); fill(u, u220);
  moveTo(u, 3); const ctrl = readParam(live(u, 'system', 8), byKey(S, 'ctrl')); u.midi([[0xc0 | ctrl, 9]], { quiet: 1200 }); assert.equal(nameAt(u, 0x1430), 'Demo 10');
  const x = app(u, u220), ctx = () => x.g.ctx;
  try {
    // what a connection reads: the setup (and with it the device ID), what is played
    same(await x.load('system'), live(u, 'system', 8)); assert.equal(x.g.deviceId, 3); assert.match(String(x.said[0]), /SysEx Device ID 4/);
    same(await x.load('performance'), C('performance', live(u, 'performance', U.PATCH))); T.target.set('2'); same(await x.load('patch'), live(u, 'patch', U.TIMBRE, 2)); assert.equal(U.getName(x.g.objectData.patch), U.TONES[(9 * 6 + 2) % 128]); T.target.set('0');
    same(await x.load('rhythm'), live(u, 'rhythm', U.RHYTHM)); same(await x.load('map'), live(u, 'map', U.MAPS));
    // names, one place at a time
    let t0 = performance.now(); await readBankNames(x.g, P, 0); await readBankNames(x.g, R, 0); const took = performance.now() - t0; assert.ok(took < 12000, `68 names in ${Math.round(took)} ms`);
    assert.deepEqual([...x.g.slotNames.performance.values()], Array.from({ length: 64 }, (_, i) => `Demo ${i + 1}`)); assert.deepEqual([...x.g.slotNames.rhythm.values()], [1, 2, 3, 4].map((i) => `Demo kit ${i}`)); assert.equal(await T.slots.fetchName(x.api, 0, 127), U.TONES[127]);
    // a store changes that place alone, and is read back
    for (const [o, i] of [[P, 63], [T, 127], [R, 3], [T, 0]]) {
      const before = memory(u), d = U.withName(random(o), `New ${o.key}`); x.send(o.slots.store(0, i, ctx(), d)); assert.equal(await o.slots.stored(x.api, 0, i, d), true, `${o.key} ${i + 1}`);
      before.set(C(o.key, d), inMemory(u, o.key, i, o.size)); same(memory(u), before, `only ${o.key} ${i + 1} changed`); same(await o.slots.fetch(x.api, 0, i), C(o.key, d));
    }
    // played, and changed at once: nothing is lost while the timbres load
    await P.slots.play(x.api, 0, 20); let e = x.g.objectData.performance.slice(); assert.equal(U.getName(e), 'Demo 21');
    for (const p of P.params.filter((q) => q.part === 1 && !/timbre|reserve/.test(q.key))) { const y = values(p).at(-1); writeParam(e, p, y); x.send(P.sendParam(p, y, e, ctx())); }
    await x.settle(); same(C('performance', live(u, 'performance', U.PATCH)), e); const tone = (n) => U.getName(place(u, T, 0, n));
    for (const p of U.PARTS) assert.equal(nameAt(u, 0x1480 + 32 * p), tone((20 * 6 + p) % 128), `timbre of part ${p + 1}`); assert.equal(nameAt(u, 0x1540), 'Demo kit 1');
    // a program change, and a patch right behind it in the queue: the pause keeps the unit's buffer from running over
    const d2 = C('performance', U.withName(random(P), 'After PC')), over = u.cpu.overruns; x.send([[0xc0 | ctrl, 5], ...P.sendAll.build(d2, ctx())]); await x.settle(600);
    same(C('performance', live(u, 'performance', U.PATCH)), d2); assert.equal(u.cpu.overruns, over); assert.ok(!u.lines().join('').includes('Buffer'), u.lines().join('|'));
    for (const p of U.PARTS) assert.equal(nameAt(u, 0x1480 + 32 * p), tone(readParam(d2, byKey(P, `p${p}_timbre`))));
    // the program maps, whole
    const all = C('map', random(M)); x.send(M.sendAll.build(all, ctx())); await x.settle(); same(live(u, 'map', U.MAPS), all);
    // the setup, value by value; the unit keeps its device ID and Rx SysEx whatever a setup says
    let s = x.g.objectData.system.slice(); for (const p of S.params.filter((q) => q.key !== 'dev')) for (const y of few(values(p), 4)) { s = s.slice(); writeParam(s, p, y); x.send(S.sendParam(p, y, s, ctx())); await x.settle(40); same(live(u, 'system', 8), s, `${p.key} ${y}`); }
    const other = s.slice(); other[5] = 9; other[0] ^= 1; x.send(U.write(3, [0, 0, 0], U.nib(other))); await x.settle(60); s[0] ^= 1; same(live(u, 'system', 8), s); assert.equal(byKey(S, 'dev').readOnly, true); same(await S.fetch(x.api), s);
  } finally { x.stop(); }
});

test('U-220 through the app: a whole dump, and back into a U-220 with OS 1.00', skip, async () => {
  const u = await unit('1.02'), L = u220._test.L; scramble(u, u220); u.midi([[0xcf, 7]], { quiet: 1200 }); let dump;
  const x = app(u, u220);
  try {
    await x.load('system'); const steps = fullDumpSteps(u220), t0 = performance.now(), r = await runFullDump({ transport: x.t, client: x.client, ctx: x.g.ctx }, steps), took = (performance.now() - t0) / 1000;
    assert.deepEqual(r.results.map((y) => y.count), steps.map((y) => y.expect)); assert.ok(took < 60, `${Math.round(took)} s`); dump = r.messages;
    const got = held(u220, dump); assert.equal(got.size, L.areas.length); for (const [k, d] of got) same(d, areaOf(u, L.areas[k]), `${L.areas[k].key} ${L.areas[k].live ? 'played' : 'memory'}`);
  } finally { x.stop(); }
  const o = await unit('1.00'); moveTo(o, 5); const y = app(o, u220);
  try {
    await y.load('system'); assert.equal(y.g.deviceId, 5); const out = dump.flatMap((raw) => (u220.skipOnSend(raw) ? [] : u220.rewriteOnSend(raw, y.g.ctx) ?? [raw])); assert.equal(out.length, dump.length);
    y.send(out); await y.settle(800); assert.equal(o.cpu.overruns, 0); assert.ok(!o.lines().join('').includes('Buffer'), o.lines().join('|'));
    same(memory(o), memory(u), 'the memory'); for (const a of L.areas.filter((b) => b.live && b.key !== 'system')) same(areaOf(o, a), areaOf(u, a), `${a.key} played`);
    const s = live(u, 'system', 8); s[5] = (s[5] & ~31) | 5; same(live(o, 'system', 8), s, 'the setup, but for the device ID in use');
  } finally { y.stop(); }
});
