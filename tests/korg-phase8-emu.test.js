// The phase8 editor against the unit's own program (1.3) in an emulator: tools/korg/phase8/machine.py.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import fs from 'node:fs';

import * as D from '../js/devices/defs/korg-phase8-data.js';
import def, { _test as T } from '../js/devices/defs/korg-phase8.js';
import { randomHits, evenHits, copyVariation, drawMotion } from '../js/devices/defs/korg-phase8-tools.js';
import { taken, simulate } from '../js/devices/defs/korg-phase8-sim.js';
import { volcaUnit, hex, unhex, dice, differs } from './helpers/korg-volca-unit.js';

const skip = fs.existsSync(new URL('../re/korg/nts1/gh/phase8.bin', import.meta.url)) ? false : 'no image of the phase8 here';
const unit = skip ? null : volcaUnit('phase8', 'phase8'); after(() => unit?.end());
const { M, upTo, SIZE, AT } = D, ctx = { channel: 0 }, r = dice(8);
const said = async (m) => { const t = (await unit.ask({ send: hex(m) })).said; return t ? unhex(t) : null; }, ok = async (m) => assert.equal(D.fnOf(await said(m)), 0x23);
const program = async () => unhex((await unit.ask({ get: ['program'] })).program), global = async () => unhex((await unit.ask({ get: ['global'] })).global), same = (a, b, what = 'bytes') => assert.equal(differs(a, b), '', what);
/** A program with something everywhere. */
function wild() {
  const d = D.initProgram(); for (const l of D.LANES) { d[l.at] = r(128); d[l.at + 1] = r(2); for (let i = 2; i < AT.LANE; i++) d[l.at + i] = r(128); }
  for (const i of upTo(8)) d[AT.SHIFTS + i] = r(128); for (let i = AT.ACTIVE; i < SIZE; i++) d[i] = r(2);
  for (const b of [0, 1]) for (const v of upTo(8)) D.putHits(d, b, v, upTo(1 + r(12)).map(() => ({ tick: r(D.LENGTH), gate: 1 + r(300) })));
  return d;
}

const set = async (o) => { const g = D.initGlobal(); for (const [k, v] of Object.entries(o)) g[D.GLOBAL_PARAMS.find((p) => p.key === k).offset] = v; const a = await said(M.global(ctx, g)); assert.equal(a && D.fnOf(a), o.din ? null : 0x23); return g; };
test('whole programs: loaded, stored and read back as the editor says', { skip }, async () => {
  same(await program(), new Uint8Array(await program()));
  // a program change loads, until the first program is read over MIDI: then it answers with a dump (an error of 1.3)
  const first = wild(); await ok(M.store(ctx, 4, first)); await said(M.select(ctx, 4)); same(await program(), taken(first)); await set({ pcin: 1 }); await ok(M.edit(ctx, D.initProgram())); const now = await program(); await said(M.select(ctx, 4)); same(await program(), now); await set({});
  await said(M.askProgram(ctx, 4)); assert.equal(D.fnOf(await said(M.select(ctx, 4))), 0x4c); same(await program(), now);
  for (const n of upTo(8)) {
    const d = wild(); assert.ok(D.isProgram(d)); await ok(M.edit(ctx, d)); same(await program(), taken(d), `program ${n}`); same(D.dump(await said(M.askEdit(ctx))), taken(d));
    await ok(M.store(ctx, n, d)); same(D.dump(await said(M.askProgram(ctx, n))), d); same(unhex((await unit.ask({ get: [n] }))[n]), d);
  }
  const { said: text } = await unit.ask({ send: 'f07e7f0601f7' }), id = unhex(text); assert.deepEqual([...id], [...simulate().handle(unhex('f07e7f0601f7'))[0]]); assert.ok(def.identity(id));
});
test('every value of every knob lands where the editor says', { skip }, async () => {
  const d = D.initProgram(); d[AT.SHIFT_LANE + 1] = 1; await ok(M.edit(ctx, d)); let was = await program(), n = 0;
  for (const l of D.LANES) for (let v = 0; v < 128; v += l.voice ? 21 : 1) {
    await said(M.cc(ctx, l.cc, v)); const now = await program(), want = D.takeCC(was, l.cc, v); want[AT.SHIFT_LANE] = now[AT.SHIFT_LANE]; same(now, want, `${l.key} ${v}`); was = now; n++;
  }
  assert.ok(n > 900, String(n));
  // with the shift of each voice on its own, no control change reaches it: the editor then sends the whole program
  d[AT.SHIFT_LANE + 1] = 0; await ok(M.edit(ctx, d)); was = await program(); await said(M.cc(ctx, 90, 77)); same(await program(), was); assert.equal(D.takeCC(d, 90, 77), null);
  const shift = T.program.params.find((p) => p.key === 'shift'); assert.equal(T.program.sendParam(shift, 5, d, ctx)[0].length, SIZE + 8); d[AT.SHIFT_LANE + 1] = 1; assert.deepEqual(T.program.sendParam(shift, 5, d, ctx).slice(0, 2), [0xb0, 90]);
});
test('it plays the hits where the page shows them, with active steps and Mute', { skip }, async () => {
  let n = 0;
  for (const round of upTo(6)) {
    const p = D.toModel(D.initProgram(), 0); p.events = upTo(8).flatMap((v) => upTo(1 + r(6)).map((k) => ({ part: 'voices', tick: 96 * k + r(70), note: 36 + v, vel: 127, gate: 1 + r(20) })));
    const { data, more } = D.fromModel(p, D.initProgram(), 0); assert.equal(more, 0); if (round === 4) data[AT.MUTE + 2] = 1; if (round === 5) for (const s of [1, 2, 5]) data[AT.ACTIVE + 8 * 3 + s] = 0;
    await ok(M.edit(ctx, data)); const { notes } = await unit.ask({ play: D.LENGTH }), on = notes.filter((x) => x[2]).map(([t, v]) => `${v}/${t}`).sort();
    let want = p.events.map((e) => [e.note - 36, e.tick]); if (round === 4) want = want.filter(([v]) => v !== 2);
    if (round === 5) want = want.flatMap(([v, t]) => { if (v !== 3) return [[v, t]]; const at = [0, 3, 4, 6, 7], s = Math.floor(t / 96); return at.includes(s) ? [at.indexOf(s), at.indexOf(s) + 5].filter((k) => k < 8).map((k) => [v, 96 * k + t % 96]) : []; });
    assert.deepEqual(on, want.map((x) => x.join('/')).sort(), `round ${round}`); n += on.length;
    if (round < 4) assert.deepEqual(notes.filter((x) => !x[2]).map(([t, v]) => `${v}/${t}`).sort(), p.events.map((e) => `${e.note - 36}/${e.tick + e.gate}`).filter((x) => Number(x.split('/')[1]) < D.LENGTH).sort());
  }
  assert.ok(n > 100, String(n));
  // Quantize: hits go to the steps and half steps
  const d = D.initProgram(); D.putHits(d, 0, 0, [{ tick: 20, gate: 20 }, { tick: 96 + 40, gate: 20 }]); d[AT.QUANTIZE] = 1; await ok(M.edit(ctx, d)); assert.deepEqual((await unit.ask({ play: D.LENGTH })).notes.filter((x) => x[2]).map((x) => x[0]), [0, 96 + 48]);
});
test('global settings: taken as they are, and the switches do what they say', { skip }, async () => {
  for (const p of D.GLOBAL_PARAMS.filter((x) => x.key !== 'channel')) for (const [v] of p.options) { const g = await set({ [p.key]: v }); same(v && p.key === 'din' ? await global() : D.dump(await said(M.askGlobal(ctx))), g, p.key); }
  await ok(M.edit(ctx, D.initProgram())); const was = await program(); await set({ ccin: 1 }); await said(M.cc(ctx, 28, 90)); same(await program(), was); await set({}); await said(M.cc(ctx, 28, 90)); assert.equal((await program())[0x3024], 90);
  await said(M.cc(ctx, 122, 0)); assert.equal((await global())[0x16], 1); await said(M.cc(ctx, 122, 127)); assert.equal((await global())[0x16], 0);
  await set({ channel: 6 }); assert.equal((await global())[0x1c], 6); assert.equal(await said(M.askGlobal(ctx)), null); assert.equal((await said(M.askGlobal({ channel: 6 })))[2], 0x36); assert.equal(D.fnOf(await said(M.global({ channel: 6 }, D.initGlobal()))), 0x23);
});
test('CV Route, Tempo and the echo of Shift do what the page says', { skip }, async () => {
  await set({}); const cv = D.GLOBAL_PARAMS.find((p) => p.key === 'cv').options, cc = { Envelope: 20, Velocity: 12, Air: 30, Shift: 90, Tempo: 31, Depth: 28, Rate: 29 };
  for (const [route, name] of cv) {
    const [, what, , voice] = /^(\w+)(, all voices| (\d))?/.exec(name), n = cc[what], want = n === undefined ? [] : / all /.test(name) ? upTo(8).map((v) => n + v) : [n + (voice ? voice - 1 : 0)];
    assert.deepEqual((await unit.ask({ cv: route })).cv, want, name);
  }
  await set({}); for (const slow of [0, 1]) for (const v of [0, 1, 40, 64, 100, 127]) { const us = (await unit.ask({ tempo: [v, slow] })).tempo; assert.ok(Math.abs(6e7 / (192 * us) / D.bpm(v, slow) - 1) < 0.005, `${v} ${slow}: ${us}`); }
  await set({}); for (let v = 0; v < 128; v += 8) { const d = D.initProgram(); for (const i of upTo(8)) d[AT.SHIFTS + i] = v + i; await ok(M.edit(ctx, d)); assert.deepEqual((await unit.ask({ echo: 1 })).echo, upTo(8).map((i) => D.echoTicks(v + i))); }
});
test('what the buttons make is what it plays', { skip }, async () => {
  await set({}); const count = async (d) => { await ok(M.edit(ctx, d)); same(await program(), taken(d)); return (await unit.ask({ play: D.LENGTH })).notes.filter((x) => x[2]).map(([t, v]) => `${v}/${t}`).sort(); }, list = (d) => upTo(8).flatMap((v) => D.hitsOf(d, 0, v).map((h) => `${v}/${h.tick}`)).sort();
  for (const cell of [96, 48, 24]) { const d = randomHits(D.initProgram(), 0, cell, 60, () => r(1000) / 1000); assert.ok(list(d).length > 20); assert.deepEqual(await count(d), list(d)); }
  let e = D.initProgram(); for (const v of upTo(8)) e = evenHits(e, 0, v, 24, 4 * v + 3, v); assert.equal(list(e).length, 136); assert.deepEqual(await count(e), list(e)); assert.deepEqual(await count(copyVariation(copyVariation(e, 0), 1)), list(e));
  const m = drawMotion(e, D.LANES, 'sine', 0, 127, 3); same(m, taken(m)); await count(m);
});
test('damaged messages are refused, by the editor first', { skip }, async () => {
  const d = wild(), bad = [M.edit(ctx, d.slice(1)), M.edit(ctx, [...d, 0]), M.store(ctx, 2, [...d, 0]), M.global(ctx, new Uint8Array(31))]; for (const m of bad) { assert.ok(def.skipOnSend(m)); assert.equal(D.fnOf(await said(m)), 0x26); }
  // a number above 8 is taken by the unit and goes into other parts of its memory
  assert.ok(def.skipOnSend(M.store(ctx, 8, d))); await ok(M.store(ctx, 8, d)); same(unhex((await unit.ask({ get: [8] }))[8]), d);
});

test('another maker, model or channel in the header is ignored', { skip }, async () => {
  await ignoresOthers({ write: M.edit(ctx, wild()), request: M.askEdit(ctx), send: said });
});
