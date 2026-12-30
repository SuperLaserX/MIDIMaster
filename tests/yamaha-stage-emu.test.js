// Yamaha CP88 / CP73, CK and YC: the editors against the units' own programs (2.00) in tools/yamaha/stage_emu.py. Skipped without their files in
// re/ and without Python with Unicorn. About 20 seconds each.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';

const TOOL = new URL('../tools/yamaha/stage_unit.mjs', import.meta.url), tool = existsSync(TOOL) ? await import(TOOL) : null;
const UNITS = [['cp88', 'yamaha-cp88', [0x5a, 0x59]], ['ck61', 'yamaha-ck61', [0x62, 0x63, 0x78]], ['yc61', 'yamaha-yc61', [0x5c, 0x5f, 0x60]]].filter(([u]) => !process.env.STAGE || process.env.STAGE === u);
const ctx = { deviceId: 0, channel: 0, data: {} }, list = (out) => (out ? (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]) : []);
let seed = Number(process.env.STAGE_SEED) || 7; // other random values: STAGE_SEED=8, 9...
const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 8) % n; };
const FORCE = { ck61: { Category: [2], Voice: [27, 28, 29, 30, 31] }, yc61: { common_2b: [21, 24], organ_00v: [0, 3], Category: [2], keys0_01v: [62, 160], keys1_01v: [62, 160] } };
const shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });

for (const [unit, id, codes] of UNITS) {
  if (!existsSync(new URL(`../js/devices/defs/${id}.js`, import.meta.url))) continue;
  const def = (await import(`../js/devices/defs/${id}.js`)).default, skip = tool?.canRun(unit) ? false : `needs re/yamaha-stage/${unit} and Python with Unicorn`;
  const [S, Y] = def.objects, F = def.format, pages = S.slots.banks.length;
  test(`${def.name}: the editor and the program of the unit agree`, { skip }, async (t) => {
    const u = await tool.createUnit(unit); t.after(() => u.close());
    const read = async (place = [0x7f, 0]) => S.fromSyx(await u.send([F.ask([0x0e, ...place], ctx)], { ticks: 600, until: Buffer.from([0x0f, ...place]).toString('hex') }));
    const readSystem = async () => { const got = []; for (const at of [[0x20, 0, 0], [0x20, 0x40, 0]]) got.push(...await u.send([F.ask(at, ctx)], { ticks: 40, any: true })); return Y.fromSyx(got); };
    const same = (a, b, what) => { for (let i = 0; i < a.length; i++) assert.equal(a[i], b[i], `${what}, byte ${i}`); assert.equal(a.length, b.length); };

    await t.test('identity: device numbers 0 to 15, not 127', async () => {
      const [r] = await u.send([[0xf0, 0x7e, 0, 6, 1, 0xf7]]); assert.ok(def.identity(r)); assert.equal(r[8], codes[0]); assert.equal(r[10], 0x0a);
      assert.deepEqual(await u.send([[0xf0, 0x7e, 0x7f, 6, 1, 0xf7]]), []); for (const c of codes) { r[8] = c; assert.ok(def.identity(r)); }
    });

    await t.test('a dump of the unit goes back byte for byte', async () => {
      const got = await u.send([F.ask([0x0e, 0, 1], ctx)], { ticks: 600, until: '0f0001' }), d = S.fromSyx(got), mine = def.messages(d, ctx, [0, 1]);
      for (const m of mine) assert.ok(m[8] === 0 || got.some((x) => x.join() === Array.from(m).join()), `block ${m.slice(8, 11)}`);
      assert.ok(got.every((x) => x[8] === 0 || mine.some((m) => m.slice(8, 11).join() === x.slice(8, 11).join())), 'every block of the unit is known');
    });

    for (const o of [Y, S]) await t.test(`${o.key}: random values of every setting`, async () => {
      const get = o === S ? () => read() : readSystem, seen = new Set(), all = o.params.filter((p) => !p.readOnly); ctx.data = {};
      for (let round = 0; round < (o === S ? 14 : 40); round++) {
        const d = await get(), msgs = []; ctx.data = { system: await readSystem(), [o.key]: d };
        for (const p of all) {
          const v = shown(p, d); if (v.hidden) continue;
          const { min, max } = paramRange(v), force = round % 3 === 2 && (FORCE[unit]?.[p.key] ?? FORCE[unit]?.[p.label]), x = force ? force[rnd(force.length)] : (v.options ? v.options[rnd(v.options.length)][0] : [min, max, min + rnd(max - min + 1)][rnd(3)]); // (some settings show only with their voice or effect type)
          seen.add(p.key); if (!writeShown(d, p, x, ctx)) continue;
          p.after?.(d, x, ctx); msgs.push(...list(o.sendParam(p, x, d, ctx, null)));
        }
        await u.send(msgs, { ticks: 60 });
        const got = await get();
        for (const p of all) { const v = shown(p, d); if (!v.hidden) assert.equal(readParam(got, p), readParam(d, p), `${p.key} ${v.label}`); }
      }
      assert.deepEqual(all.filter((p) => !seen.has(p.key)).map((p) => `${p.key} ${p.label}`), [], 'settings never tried');
    });

    await t.test('the names, a whole sound, the memories and "store to flash"', async () => {
      const d = await read(), b = Uint8Array.from(d); S.nameField[0].set(d, 'My sound: 1'); await u.send(S.nameField[0].send(d, ctx, b)); assert.equal(S.name(await read()), 'My sound  1');
      await u.send(S.sendAll.build(d, ctx), { ticks: 60 }); same(await read(), d, 'edit place');
      const last = pages - 1; const keep = S.slots.store(last, 7, ctx, d), r = await u.send(keep, { ticks: 60 });
      assert.ok(r.some((m) => m[8] === 0x0b && m[9] === 0x10 && m.slice(11, 15).join() === `0,15,${last},7`), 'the unit says that it took the sound'); assert.equal(u.stores, 1, 'the flash store is called once');
      await u.send(S.slots.recall(1, 2, ctx)); assert.equal(S.name(await read()), S.name(await read([1, 2])));
      same(await read([last, 7]), d, 'memory'); await u.send(S.slots.recall(last, 7, ctx)); same(await read(), d, 'after recall');
      assert.deepEqual(await u.send([F.ask([0x0e, pages, 0], ctx)], { ticks: 40 }), [], 'no page after the last');
      const init = S.init(); await u.send(S.sendAll.build(init, ctx), { ticks: 60 }); const got = await read(); if (!init[S.eqSwitch]) got.set(init.subarray(S.eqAt, S.eqAt + 20), S.eqAt); same(got, init, 'the init sound'); // (the own EQ is off: the unit shows the master EQ in its place)
    });

    await t.test('the voices, every one, and the system as a whole', async () => {
      const d = await read(), voices = S.params.filter((p) => p.label === 'Voice' && /^(sec|part|key)/.test(p.section)), cats = S.params.filter((p) => p.label === 'Category');
      for (const p of voices) {
        const cat = cats.find((c) => c.section === p.section);
        for (const [c] of cat ? shown(cat, d).options : [[0]]) { if (cat) { writeShown(d, cat, c, ctx); await u.send(list(S.sendParam(cat, c, d, ctx))); } for (const [v] of [shown(p, d).options.at(-1), shown(p, d).options[1] ?? shown(p, d).options[0]]) { writeShown(d, p, v, ctx); await u.send(list(S.sendParam(p, v, d, ctx))); assert.equal(readParam(await read(), p), v, `${p.key} ${v}`); } }
      }
      const y = await readSystem(); await u.send(Y.sendAll.build(y, ctx), { ticks: 40 }); same(await readSystem(), y, 'system');
      const [zero] = await u.send([F.ask([0x20, 0x70, 0], ctx)]); assert.ok(zero && def.neverSend(Uint8Array.from(zero)));
    });

    if (def.panel && !process.env.STAGE_FAST) await t.test('the panel controllers', async () => {
      const off = Uint8Array.from(await readSystem()); off[0x0c] = 1; await u.send(F.change([0x20, 0, 0x0c], [1], ctx)); let n = 0;
      const VALUES = [64, 0, 45, 127, 63];
      for (const [i, cc] of def.panel.controllers.entries()) for (const v of process.env.STAGE_PANEL ? VALUES : [VALUES[i % 5]]) { // STAGE_PANEL=1: every value for every controller
        const d = await read(), y = await readSystem(); const own = { ...ctx, data: { sound: d, system: y } };
        def.panel.take([0xb0, cc, v], own.data); await u.send([[0xb0, cc, v]], { ticks: 20 });
        const g = await read(), h = await readSystem();
        for (const [o, a, b] of [[S, d, g], [Y, y, h]]) for (const p of o.params) { const s = shown(p, b); if (!s.hidden) assert.equal(readParam(a, p), readParam(b, p), `controller ${cc} = ${v}: ${p.key} ${s.label}`); }
        n++;
      }
      assert.ok(n >= 25, String(n)); await u.send(F.change([0x20, 0, 0x0c], [0], ctx));
    });
  });
}
