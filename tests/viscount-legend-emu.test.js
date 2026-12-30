// The Viscount Legend editors against the units' own programs 1.09 (one for each board) in an emulator: reading, every setting live, functions, panel, Store.
// Skipped where the programs are not on this computer.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import legend from '../js/devices/defs/viscount-legend.js';
import live from '../js/devices/defs/viscount-legend-live.js';
import solo from '../js/devices/defs/viscount-legend-solo.js';
import exp from '../js/devices/defs/viscount-legend-exp.js';
import { parse, refused } from '../js/devices/defs/viscount-legend-common.js';
import { COUNT, DEF, SOUND_PARAMS, UNITS, initPanel, real, controllerAt, offsetOf } from '../js/devices/defs/viscount-legend-params.js';
import { writeParam } from '../js/core/model/memmap.js';
import { available, openUnit } from './helpers/viscount-legend-unit.js';
import { open } from './helpers/viscount-legend-app.js';

const UPDATE = fileURLToPath(new URL('../re/triage/visc/legend/Legend(NO_DSP_BOOT)1.9-2023-05-09.lpu', import.meta.url)), DSP = new URL('../tools/viscount/legend_dsp.mjs', import.meta.url), skip = !available, hex = (b) => Buffer.from(b).toString('hex'), CASES = [[1, 'legend', legend], [2, 'legend', legend], [1, 'live', live], [2, 'solo', solo], [3, 'exp', exp]];
for (const [board, id, def] of CASES) test(`${UNITS[id].name}, board ${board}`, { skip }, async () => {
  const u = await openUnit(board, UNITS[id].type), a = open(def, async (m) => { assert.equal(refused(m), null, hex(m)); return u.send(m); }), sound = a.page('sound'), fn = a.page('functions'), panel = a.page('panel');
  try {
    // closed: nothing is taken
    const closed = await u.table(); await u.send(sound.sendAll.build(sound.init())[1]); await u.send(sound.sendParam(SOUND_PARAMS.at(-1), 0, sound.init(), a.ctx)[0]); assert.equal(hex(await u.table()), hex(closed));
    // the table is the start table, but for the part of the other variant
    const d = await sound.fetch(a.api); DEF.forEach((v, i) => { if (i < 9 || i > 22) assert.equal(real(d, i), Math.fround(v), `start value ${i}`); }); const table = await u.table(), at = (i) => new DataView(table.buffer).getFloat32(8 * i, true), direct = Array.from({ length: COUNT }, (_, i) => at(i)).filter((v, i) => v === real(d, i)).length;
    // every sound setting: the unit then holds what the editor holds, and its sound processor gets it
    const numbers = new Set(); for (const [k, p] of SOUND_PARAMS.entries()) { writeParam(d, p, p.options ? k % 8 : Math.round(p.min + (p.max - p.min) * 0.3)); for (const m of sound.sendParam(p, 0, d, a.ctx)) { assert.equal(refused(m), null); const r = await u.full(m); assert.match(r.wire[2], new RegExp(`^f07d....${hex(m.slice(6))}`), p.key); numbers.add(r.wire[2].slice(4, 8)); } }
    assert.equal(numbers.size, COUNT); const now = await sound.fetch(a.api); for (let i = 0; i < COUNT; i++) assert.equal(real(now, i), real(d, i), `setting ${i} ${direct}`);
    // functions
    if (fn) {
      const f = await fn.fetch(a.api); for (const p of fn.params) for (const [v] of p.options) { f[p.index] = v; await a.g.client.send(fn.sendParam(p, v, f, a.ctx)); assert.equal((await u.functions())[p.index], v, p.key); assert.equal((await fn.fetch(a.api))[p.index], v); }
    }
    // the panel: each controller reaches the sound processor or changes a function
    const page = initPanel(); for (const p of panel.params) {
      const list = p.options ? p.options.map((o) => Number(o[0])) : [99, p.min]; let was; for (const [k, v] of [...list, ...list].entries()) { page[p.at] = 1; writeParam(page, p, v); const m = panel.sendParam(p, v, page, a.ctx), r = await u.full(m); if (k >= list.length && page[p.at] !== was && !(p.key === 'pedal.lower' && v)) assert.ok(r.wire[2] || r.sent.length, `${p.key} ${v}`); was = page[p.at]; }
    }
    await u.send([0xb0, 22, 4]); assert.equal((await u.functions())[12], 4);
    if (id !== 'exp') {
      for (const mode of [0, 1]) { await u.send([0xf0, 0x31, 0x1e, 2, 1, mode, 0xf7]); const got = await panel.fetch(a.api); assert.equal((await u.functions())[1], mode); assert.equal(got[offsetOf(0, 22)], 4); }
      const heard = (await (async () => { await u.send([0xf0, 0x31, 0x1e, 2, 1, 1, 0xf7]); return u.send([0xb0, 119, 0]); })()).filter((m) => m[0] < 0xf0).map((m) => `${m[0] & 15}:${m[1]}`), mine = panel.params.map((p) => controllerAt(p.at)).map((c) => `${c.ch}:${c.cc}`); assert.deepEqual([...new Set(mine)].filter((x) => !heard.includes(x) && x !== '0:7'), []);
      // a preset that was chosen comes with its own drawbars
      await u.send([0xb0, 25, 2]); const p2 = await panel.fetch(a.api); assert.equal(p2[offsetOf(0, 25)], 2); assert.ok([...Array(9).keys()].some((i) => p2[offsetOf(0, 12 + i)] > 0));
    }
    // the names of the organ models; Store, and the settings after a restart (the Tone control is not kept)
    assert.equal(await def.inner.store.run(a.api), true); await u.restart(); a.ctx.loaded = new Set(); const kept = await sound.fetch(a.api); for (let i = 0; i < COUNT; i++) if (i !== 5) assert.equal(real(kept, i), real(d, i), `kept ${i}`);
    if (id !== 'exp') { await panel.fetch(a.api); assert.ok(panel.params.find((p) => p.key === 'wheels').dynamic().options.slice(3).every((o) => o[1])); } assert.ok(a.sent.map((m) => parse(Uint8Array.from(m))).every((m) => m?.what !== 'other'));
  } finally { u.close(); }
});

test('horn level and drum level: the sound processor’s own code makes the same gain of both, for its horn and its drum', { skip: !fs.existsSync(UPDATE) || !fs.existsSync(DSP) }, async () => {
  const { load, setting } = await import(DSP), dsp = load(UPDATE), gain = (number, db) => Object.fromEntries(setting(dsp, number, db).map(([at, v]) => [at.toString(16), v]));
  for (const db of [-12, -3, 0, 6, 12]) { const want = Math.fround(10 ** (db / 20)), near = (v) => assert.ok(Math.abs(v - want) < 1e-5 * want, `${db} ${v}`); for (const [number, at] of [[0x308, 'e2714'], [0x308, 'e271e'], [0x309, 'e271f'], [0x316, 'e2717'], [0x316, 'e2720'], [0x317, 'e2721']]) near(gain(number, db)[at]); }
});
