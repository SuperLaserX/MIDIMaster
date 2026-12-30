// The Viscount Legend Soul editors against the units' own program 1.07 in an emulator: every setting live, programs, drawbar presets, custom presets, models, settings, stores.
// Skipped where the program is not on this computer.
import test from 'node:test';
import assert from 'node:assert/strict';
import soul273 from '../js/devices/defs/viscount-legend-soul-273.js';
import soul261 from '../js/devices/defs/viscount-legend-soul-261.js';
import legend273 from '../js/devices/defs/viscount-legend-273.js';
import legend261 from '../js/devices/defs/viscount-legend-261.js';
import { parse, refused, things, KEEP_CONTACTS } from '../js/devices/defs/viscount-legend-soul-messages.js';
import { P, clean, nameOf, setName, initProgram, range, settingAllows, ORGANS } from '../js/devices/defs/viscount-legend-soul-params.js';
import { readParam, writeParam } from '../js/core/model/memmap.js';
import { available, openUnit } from './helpers/viscount-legend-soul-unit.js';
import { open } from './helpers/viscount-legend-app.js';

const hex = (b) => Buffer.from(b).toString('hex'), DEFS = [legend273, soul273, legend261, soul261], valuesOf = (p, d) => { const q = p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p; return q.hidden ? [] : q.options ? q.options.map((o) => Number(o[0])) : [q.min, q.max, Math.round(q.min + (q.max - q.min) * 0.3)]; };
for (const [type, def] of DEFS.entries()) test(`${def.inner.U.name}: its own program and the editor`, { skip: !available, timeout: 900000 }, async () => {
  const u = await openUnit(type), a = open(def, async (m) => { assert.equal(refused(m), null, hex(m)); return u.send(m); }), program = a.page('program'), send = async (ms) => { let out = []; for (const m of [ms].flat()) out = out.concat(await a.g.client.send(m) ?? []); return out; };
  a.g.client.send = async (m) => { const out = await u.send(m); assert.equal(refused(m), null, hex(m)); a.sent.push(Array.from(m)); a.heard = out; return out; };
  try {
    // every setting of a program: the unit then holds what the editor holds
    let d = await program.fetch(a.api); assert.equal(a.sent.filter((m) => parse(Uint8Array.from(m)).what === 'open').length, 1); let n = 0;
    for (const p of program.params) for (const v of [...valuesOf(p, d), ...(p.key === 'perc.double' ? [1] : [])]) {
      writeParam(d, p, v); for (const m of await send(program.sendParam(p, v, d, a.ctx))) d = program.receive(m, d, a.ctx) ?? d; const back = await program.fetch(a.api); assert.deepEqual([...back].flatMap((x, i) => (i === 0x25 || x === d[i] ? [] : [`${i.toString(16)}: ${x} not ${d[i]}`])), [], `${p.key} ${v}`); d = back; assert.equal(readParam(d, p), v, `${p.key} ${v}`); n++;
    }
    assert.ok(n > 150); setName(d, 'A new name'); await send(program.nameField.send(d)); assert.equal(nameOf(await program.fetch(a.api)), 'A new name');
    // programs: reading leaves what plays, storing keeps it over a restart, with a backup and Put back
    const playing = await program.fetch(a.api), old = await program.slots.fetch(a.api, 0, 9); assert.equal(hex(await program.fetch(a.api)), hex(playing)); const names = []; await program.slots.scanBank(a.api, 0, (i, t) => { names[i] = t; }); assert.equal(names.length, 128); assert.equal(names[9], nameOf(old)); assert.equal(hex(await program.fetch(a.api)), hex(playing));
    const mine = clean(setName(playing.slice(), 'Kept')), msgs = program.slots.store(0, 9, a.ctx, mine); assert.equal(await def.beforeWrite(a.api, msgs), true); await send(msgs); assert.equal(await program.slots.stored(a.api, 0, 9, mine), true); assert.equal(hex(await program.slots.fetch(a.api, 0, 9)), hex(mine)); assert.equal(a.entries.length, 1); assert.equal(hex(things([...split(a.entries[0].bytes)]).things[0].data), hex(clean(old)));
    // drawbar presets of all sets, through whatever organ plays, which stays
    const preset = a.page('preset'); await send(program.sendAll.build(initProgram('Playing'))); for (const b of range(8)) { const i = b % preset.slots.count, was = await preset.slots.fetch(a.api, b, i), x = was.slice(); preset.params.forEach((p, k) => p.set(x, (k * 37 + b * 9) % 128)); setName(x, `Bars ${b}`, 2); const out = preset.slots.store(b, i, a.ctx, x); await def.beforeWrite(a.api, out); await send(out); assert.equal(await preset.slots.stored(a.api, b, i, x), true, `set ${b}`); assert.equal(hex(await program.fetch(a.api)), hex(initProgram('Playing'))); }
    // custom presets and models: every value live, then stored
    for (const kind of ['fx', 'rotary', 'reverb', 'vc', 'organ']) {
      const page = a.page(kind), places = kind === 'fx' ? range(6).map((k) => [k, k & 1]) : kind === 'organ' ? [[0, 0], [0, 5]] : [[0, 0], [0, 1]]; const now = await program.fetch(a.api);
      for (const [b, i] of places) {
        let x = await page.slots.fetch(a.api, b, i); if (kind === 'organ' || kind === 'vc') { x = page.init(); x[0] = i; await send(page.sendAll.build(x)); } for (const p of page.params) for (const v of valuesOf(p, x)) { writeParam(x, p, v); await send(page.sendParam(p, v, x, a.ctx)); a.api.data = x; const back = await page.fetch(a.api), sent = things(page.toSyx(x)).things[0].data, got = things(page.toSyx(back)).things[0].data; if (kind === 'organ' || kind === 'vc') { assert.equal(readParam(back, p), v, `${p.key} ${v}`); assert.equal(hex(sent), hex(got), `${p.key} ${v}`); } else assert.equal(hex(back.slice(kind === 'fx' ? 22 : 21)), hex(x.slice(kind === 'fx' ? 22 : 21)), `${kind} ${p.key} ${v}`); }
        const y = kind === 'organ' ? x : page.setName(x.slice(), `Mine ${b}${i}`), out = page.slots.store(b, i, a.ctx, y); await def.beforeWrite(a.api, out); await send(out); assert.equal(await page.slots.stored(a.api, b, i, y), true, `${kind} ${b} ${i}`);
      }
      assert.equal(hex(await program.fetch(a.api)), hex(now), `${kind}: the program stays`); if (kind !== 'organ') { a.api.data = page.init(); await page.actions[0].run(a.api); assert.notEqual(hex(await program.fetch(a.api)), hex(now)); await send(program.sendAll.build(now)); }
    }
    // settings
    const settings = a.page('settings'); let s = await settings.fetch(a.api); for (const p of settings.params) for (const v of valuesOf(p, s)) { writeParam(s, p, v); for (const m of [settings.sendParam(p, v, s, a.ctx)].flat()) if (settingAllows(m[5], m[7])) await send(m); const back = await settings.fetch(a.api); assert.equal(back[p.offset], v, `${p.key} ${v}`); s = back; }
    a.api.data = s; assert.equal(await def.inner.storeSettings.run(a.api), true);
    if (a.page('contacts')) { const c = a.page('contacts'), t = c.init(); c.params[3].set(t, 987654321); await send(c.sendParam(c.params[3], 0, t)); await send(c.sendAll.build(t)); const r = await u.full(...c.toSyx(t)); assert.ok(r.stored > 0); assert.equal(hex(c.toSyx(t).at(-1)), hex(KEEP_CONTACTS)); }
    // after a restart all of it is there
    const keep = [await program.slots.fetch(a.api, 0, 9), await a.page('preset').slots.fetch(a.api, 5, 5 % a.page('preset').slots.count), await a.page('reverb').slots.fetch(a.api, 0, 1), await a.page('fx').slots.fetch(a.api, 3, 1)]; await u.restart(); a.ctx.loaded = new Set();
    assert.deepEqual([await program.slots.fetch(a.api, 0, 9), await a.page('preset').slots.fetch(a.api, 5, 5 % a.page('preset').slots.count), await a.page('reverb').slots.fetch(a.api, 0, 1), await a.page('fx').slots.fetch(a.api, 3, 1)].map(hex), keep.map(hex)); s[0] = s[0x12] = 0; assert.equal(hex(await settings.fetch(a.api)), hex(s)); // (Transpose and Lock model are off after power on)
    const wrong = open(DEFS[(type + 1) % 4], async (m) => u.send(m)); await assert.rejects(wrong.page('program').fetch(wrong.api), new RegExp(`This is a ${def.inner.U.name}`)); assert.equal(ORGANS.length, 11); assert.ok(d[P.model] < 6);
  } finally { u.close(); }
});
function* split(b) { let a = 0; for (let i = 0; i < b.length; i++) if (b[i] === 0xf7) { yield b.slice(a, i + 1); a = i + 1; } }
