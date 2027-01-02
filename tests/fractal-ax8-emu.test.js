// The editor of the Fractal Audio AX8 against the unit's own program 10.01 in an emulator: whole messages go through its dispatcher and its
// own dump must then hold what the editor's page holds. Skipped without the program (re/fractal) or the emulator (tools/fractal).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import def, { CMD, _test, dumpOf, imageOf, keyTakes, msg, read } from '../js/devices/defs/fractal-ax8.js';
import { change } from './helpers/app-order.js';

const ROOT = new URL('../', import.meta.url), ready = ['re/fractal/ax8.bin', 're/fractal/ax8-blocks.json', 'tools/fractal/ax8_unit.mjs', 'tools/sequential/sharc_emu.mjs'].every((f) => fs.existsSync(new URL(f, ROOT))), skip = !ready && 'no program of the unit here';
const { F, params, preset, globals, GLOBALS, targetNo } = _test, { range, word, AT } = F, ctx = { channel: 0, settings: {} }, by = new Map(params.map((p) => [p.key, p])), STEPS = 3e7;
let U = null, undone = null;
const load = async () => { if (U) return; ({ undone } = await import('../tools/fractal/ax8_emu.mjs')); U = (await import('../tools/fractal/ax8_unit.mjs')).unit(); };
const say = (b) => U.raw(Array.from(b), STEPS).map((x) => Uint8Array.from(x));
/** The preset being played as the editor reads it. */
const held = () => { const d = imageOf(say(msg(CMD.dump, 0x7f, 0x7f)).map(read).filter(Boolean)); F.put(d, AT.now, read(say(msg(CMD.scene, 0x7f)).at(-1)).data[0]); return d; };
const differs = (a, b) => range(F.WORDS + 1).filter((i) => word(a, i) !== word(b, i)).map((i) => `${i}: ${word(a, i)} ${word(b, i)}`);
const same = (d, what) => assert.deepEqual(differs(d, held()), [], what);
/** A change on the page: its messages go to the unit, the unit's answers about a block to the page. */
function edit(page, key, v) {
  let d = page; const out = []; change(preset, by.get(key), v, d, ctx, (m) => out.push(...(m[0] instanceof Uint8Array ? m : [m])));
  for (const b of out) for (const a of say(b)) { const r = read(a); assert.ok(!(r?.cmd === CMD.answer && r.data[1]), `${key} = ${v}: refused, code ${r?.data[1]}`); d = preset.receive(a, d, ctx) ?? d; }
  return d;
}
/** Settings that push each other: read again on the page, and checked by themselves. */
const pushes = (b, p) => /\.(79|8[45]|9[4-9]|10[0-3])$/.test(p.key) && b.code === 'MTD';
/** The unit's own text of a setting after it took a value. */
function ownText(b, k, v, record) {
  const mem = U.c.mem, out = 0x1f6000; say(msg(CMD.value, b.id & 127, b.id >> 7, k & 127, k >> 7, v & 127, (v >> 7) & 127, v >> 14, 1));
  for (const q of range(64)) mem.set(out + q, 0); U.c.R[4] = record; U.c.R[8] = k; U.c.R[12] = out; U.c.run(0x602e5a, { stubs: U.stubs, maxSteps: 2e5 }); return U.c.text(out).trim();
}

test('name, grid, cables, scenes, bypass, X and Y', { skip }, async () => {
  await load(); undone(U.c, () => {
    let d = F.setName(held(), 'A name, 22 letters it '); say(preset.nameField.send(d)); same(d, 'name');
    for (const [k, v] of [['c5', 1], ['c9', 118], ['c13', 112], ['c17', 110], ['w9', 2], ['w13', 2], ['w17', 2], ['c20', 116], ['w20', 2], ['w20', 0], ['b118.on', 0], ['scene', 3], ['b110.on', 0], ['b112.xy', 1], ['scene', 0], ['c13', 0], ['c9', 1], ['c21', 110], ['c1', 1], ['c2', 118], ['c2', 0]]) { d = edit(d, k, v); same(d, `${k} = ${v}`); }
  });
});
test('settings of every kind of block', { skip }, async () => {
  await load(); const seen = new Set();
  for (const b of F.PLACEABLE) {
    if (seen.has(b.code) || b.code === 'AMP' || b.code === 'CAB') continue; seen.add(b.code); // (the amp: below; loading a cabinet takes a minute here)
    undone(U.c, () => {
      let d = edit(held(), 'c9', b.id); const own = params.filter((p) => p.key.startsWith(`b${b.id}.`) && /\d$/.test(p.key));
      for (const p of own.filter((x, i) => i % 6 === seen.size % 6 && !pushes(b, x))) { if (!p.dynamic(d, ctx).hidden) d = edit(d, p.key, Math.round(p.min + (p.max - p.min) * 0.7)); }
      same(d, b.name);
    });
  }
});
test('the amp: its settings go on to the second processor as they are', { skip }, async () => {
  await load(); undone(U.c, () => {
    const d = edit(held(), 'c9', 106), AT_MSG = 0xe7c5c; // the message for that processor: its length, block, setting, kind, value (some send a second one: work out the speaker again)
    for (const p of params.filter((x) => /^b106\.\d+$/.test(x.key))) {
      const k = Number(p.key.slice(5)), v = Math.round(p.min + (p.max - p.min) * 0.7), got = range(5).map(() => []);
      undone(U.c, () => { U.c.watch = (a, x) => got[a - AT_MSG]?.push(x); try { change(preset, p, v, U8(d), ctx, (m) => say(m[0] instanceof Uint8Array ? m[0] : m)); } finally { U.c.watch = null; } });
      assert.deepEqual([got[1][0], got[2][0], got[4][0]], [106, k, v], p.label);
    }
  });
});
const U8 = (l) => Uint8Array.from(l);
test('a choice that changes other settings', { skip }, async () => {
  await load(); for (const [id, key, v] of [[130, 'b130.0', 2], [118, 'b118.0', 5], [133, 'b133.0', 7], [110, 'b110.0', 20]]) undone(U.c, () => { let d = edit(held(), 'c9', id); d = edit(d, key, v); same(d, key); });
});
test('modifiers', { skip }, async () => {
  await load(); undone(U.c, () => {
    let d = edit(held(), 'c9', 112); d = edit(d, 'm1.t', targetNo(112, 2)); same(d, 'made');
    for (const [f, v] of [[0, 7], [1, 1000], [2, 60000], [3, 2], [4, 3], [5, 4], [6, 5], [7, 6000], [10, 5], [11, 1], [12, 700], [13, 800], [14, 900]]) { d = edit(d, `m1.${f}`, v); same(d, `field ${f}`); }
    d = edit(d, 'm2.t', targetNo(112, 17)); same(d, 'second'); d = edit(d, 'm1.t', 0); same(d, 'first taken away'); d = edit(d, 'c9', 0); assert.equal(F.modOf(held(), 2), null, 'a block takes its modifiers along');
  });
});
test('scene MIDI and footswitches', { skip }, async () => { await load(); undone(U.c, () => { let d = held(); for (const [k, v] of [['pc2', 40], ['pc2', 128], ['ch3', 16], ['fm4', 1], ['fm4', 0]]) { d = edit(d, k, v); same(d, `${k} = ${v}`); } }); });
test('a whole preset goes in and comes back', { skip }, async () => {
  await load(); undone(U.c, () => {
    const d = F.tidyEnd(def.simulate().state.now), run = U.c.run;
    // after the last message it waits for its screen for ever
    U.c.run = function runOn(...a) { try { return run.apply(this, a); } catch (e) { if (!/no return after/.test(e.message)) throw e; return null; } };
    try { for (const b of dumpOf(d)) for (const a of say(b)) { const r = read(a); assert.ok(r, `${read(b).cmd}: ${a.slice(0, 40)}`); assert.ok(r.cmd !== CMD.answer || !r.data[1], `code ${r.data[1]}`); } } finally { delete U.c.run; }
    const back = held(), away = [106, 108].map((id) => F.find(d, id)); // amp and cabinet: the second processor
    assert.deepEqual(range(F.WORDS).filter((i) => word(d, i) !== word(back, i) && !away.some((p) => i >= p.at && i < p.at + p.size)).map((i) => `${i}: ${word(d, i)} ${word(back, i)}`), []);
  });
});
test('a damaged, unknown or foreign message changes nothing', { skip }, async () => {
  await load(); undone(U.c, () => {
    const d = held(), good = Array.from(msg(CMD.place, 112, 0, 9)), wrong = good.slice(), fm3 = good.slice(); wrong[wrong.length - 2] ^= 1; assert.deepEqual(read(say(wrong).at(-1)).data, [CMD.place, 1]);
    fm3[4] = 0x11; fm3[fm3.length - 2] ^= 0x19; assert.deepEqual(say(fm3), []); same(d, 'as it was'); assert.deepEqual(read(say(msg(0x10)).at(-1)).data, [0x10, 5]);
  });
});
test('global EQs and function keys', { skip }, async () => {
  await load(); undone(U.c, () => {
    const g = globals.init(), value = (p) => { const x = read(say(msg(CMD.value, 1, 0, p, 0, 0, 0, 0, 0)).find((b) => read(b)?.cmd === CMD.value)).data; return [x[4] | (x[5] << 7) | (x[6] << 14), String.fromCharCode(...x.slice(12).filter(Boolean)).trim()]; };
    for (const p of globals.params) { const n = GLOBALS.find((x) => `g${x}` === p.key), v = n >= 46 ? 9 : Math.round(p.max * 0.7); change(globals, p, v, g, ctx, (m) => say(m)); assert.equal(value(n)[0], v, p.key); if (n < 46) assert.equal(value(n)[1], p.format(v), p.key); }
    for (const i of range(6)) for (const v of range(17)) { say(msg(CMD.value, 1, 0, 46 + i, 0, v, 0, 0, 1)); assert.equal(value(46 + i)[0] === v, keyTakes(i, v), `key ${i} ${v}`); }
  });
});
test('texts of values', { skip }, async () => {
  await load(); const rec = new Map(range(35).map((i) => U.c.mem.get(0xbac3a + i)).map((p) => [U.c.mem.get(p + 3), p])), seen = new Set(); let n = 0;
  for (const b of F.byId.values()) {
    if (seen.has(b.code) || b.code === 'AMP' || b.code === 'CAB') continue; seen.add(b.code);
    b.table.forEach((r, k) => {
      const s = F.span(b.code, k); if (!r?.[0] || !s || s.list || k % 4 !== seen.size % 4 || (b.code === 'MTD' && k < 4)) return; // (the times of the taps follow the tempo)
      const v = Math.round(s.min + (s.max - s.min) * 0.749); undone(U.c, () => { const t = ownText(b, k, v, rec.get(b.id)); if (!t) return; n++; assert.equal(F.textOf(b.code, k, v), t, `${b.name} ${r[0]} ${v}`); });
    });
  }
  assert.ok(n > 80, `${n} texts`);
});
