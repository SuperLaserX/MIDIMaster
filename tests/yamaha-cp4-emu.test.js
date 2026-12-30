// Yamaha CP4 STAGE and CP40 STAGE: the editors against the units' own program (1.01) in tools/yamaha/cp5_emu.mjs. Skipped without its files in re/.
// About a minute each; the first run starts the program from reset (20 seconds more). CP4=cp40: one unit only; CP4_ALL=1: every effect type and many voices; CP4_SEED=6, 7...: other values.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';
import { slotOf } from '../js/devices/defs/yamaha-cp4-params.js';

const TOOL = new URL('../tools/yamaha/cp5_emu.mjs', import.meta.url), tool = existsSync(TOOL) ? await import(TOOL) : null, ALL = !!process.env.CP4_ALL;
const ctx = { deviceId: 0, channel: 0, data: {} }, list = (out) => (Array.isArray(out?.[0]) || out?.[0] instanceof Uint8Array ? out : out?.length ? [out] : []).map((x) => Array.from(x));
let seed = Number(process.env.CP4_SEED) || 5;
const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 8) % n; };
const shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });

for (const name of ['cp4', 'cp40']) {
  if (process.env.CP4 && process.env.CP4 !== name) continue;
  const def = (await import(`../js/devices/defs/yamaha-${name}-stage.js`)).default, [P, S] = def.objects, F = def.format, KEY = 'performance';
  test(`${def.name}: the editor and the program of the unit agree`, { skip: tool?.available(name) ? false : 'needs the program of the unit in re/' }, async (t) => {
    let u = await tool.cp5(name); const fresh = async () => { u = await tool.cp5(name); u.m.note = () => {}; }, bulks = (msgs) => msgs.filter((x) => x[2] === 0).map((x) => Uint8Array.from(x)); await fresh();
    const read = (place = F.KIND[KEY].header) => { for (let i = 0; i < 2; i++) { const d = P.fromSyx(bulks(u.ask(F.ask(ctx, [0x0e, ...place])))); if (d) return d; } assert.fail(`no answer from ${place}`); };
    const system = () => S.fromSyx(bulks(F.KIND.system.blocks.flatMap((b) => u.ask(F.ask(ctx, b.addr)))));
    const same = (a, b, what) => { assert.equal(a.length, b.length); for (let i = 0; i < a.length; i++) { const q = a[i] !== b[i] && a.length === P.size ? F.KIND[KEY].blocks.findLast((k) => k.at <= i) : null; assert.equal(a[i], b[i], `${what}, byte ${i}${q ? ` = ${q.base}.${q.i} ${(i - q.at).toString(16)}` : ''}`); } };
    /** The unit keeps old values, or puts others, in the places that an effect type does not use: they do not count. */
    const used = (o, d) => { const x = Uint8Array.from(d); for (const q of o.params) if (q.block && slotOf(null, q.block.base) && /^Setting /.test(q.label) && shown(q, d).hidden) x.fill(0, q.offset, q.offset + 2); return x; }, alike = (a, b, what, o = P) => same(used(o, a), used(o, b), what);
    const start = read();

    await t.test('identity', () => { const [r] = u.ask([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]); assert.deepEqual(r, Array.from(def.simulate().handle(Uint8Array.of(0xf0, 0x7e, 0x7f, 6, 1, 0xf7))[0])); });

    await t.test('the voices: the ends of every bank', () => {
      const o = def.voices.options, end = (i) => !i || i === o.length - 1 || o[i + 1][0] >> 7 !== o[i][0] >> 7 || o[i - 1][0] >> 7 !== o[i][0] >> 7, p = P.params.find((q) => q.voice && q.section === 'part2');
      for (let i = 0; i < o.length; i++) if (end(i) || (ALL && i % 4 === 0)) {
        const d = read(); writeShown(d, p, o[i][0], ctx); u.send(list(P.sendParam(p, o[i][0], d, ctx)), 90); const got = read(); assert.equal(readParam(got, p), o[i][0], o[i][1]); assert.equal(got[p.block.at], 63);
        if (i === o.length - 1 || o[i + 1][0] >> 7 !== o[i][0] >> 7) { u.send([F.change(ctx, [0x37, 1, 2], [(o[i][0] & 127) + 1])], 90); assert.equal(readParam(read(), p), o[i][0], 'no voice after the last'); }
      }
    });

    await t.test('every effect type starts as the program starts it', async () => {
      await fresh(); let k = 0;
      for (const p of P.params.filter((q) => q.effectType && !/^p[23]_/.test(q.key))) for (const [i, [v, text]] of p.options.entries()) {
        if (!ALL && p.effectType === 'ins' && i % 6 !== (/390000/.test(p.key) ? 3 : 0)) continue;
        if (++k % 40 === 0) await fresh();
        const d = read(), want = Uint8Array.from(d); if (readParam(d, p) === v) continue; writeShown(want, p, v, ctx); u.send(list(P.sendParam(p, v, want, ctx)), 90); alike(read(), want, `${p.effectType} ${text}`);
        const preset = P.params.find((q) => q.extra?.preset && q.block === p.block); if (!preset) continue; const s = shown(preset, want); if (s.hidden) continue;
        const last = s.options.at(-1)[0]; writeShown(want, preset, last, ctx); u.send(list(P.sendParam(preset, last, want, ctx)), 90); u.send([F.change(ctx, [...p.block.addr.slice(0, 2), 2], [last + 1])], 90); assert.equal(readParam(read(), preset), last, `${text}: the last preset`);
      }
    });

    for (const o of [S, P]) await t.test(`${o.key}: random values of every setting`, async () => {
      const get = o === P ? read : system, seen = new Set(), all = o.params.filter((p) => p.label !== 'MIDI connection'); // (it would cut the cable off)
      const first = (q) => q.voice || q.effectType || q.loads || q.label === 'Velocity curve' || /shape$/.test(q.label), rank = (q) => (q.voice ? 0 : q.effectType || !q.loads ? 1 : 2);
      for (let round = 0; round < (o === P ? 9 : 8); round++) {
        await fresh(); let d = get();
        const change = (p, wait) => {
          const v = shown(p, d); if (v.hidden) return;
          const { min, max } = paramRange(v), x = p.label === 'Velocity curve' && round % 3 === 0 ? 4 : p.voice && round % 2 ? (3 << 7) + round % 9 : v.options ? v.options[rnd(v.options.length)][0] : [min, max, min + rnd(max - min + 1)][rnd(3)];
          seen.add(p.key); writeShown(d, p, x, ctx); for (const m of list(o.sendParam(p, x, d, ctx))) u.send([m], 1); if (p.extra?.fx === 15) u.send([], 300); if (wait) u.send([], wait);
        };
        for (const p of all.filter(first).sort((a, b) => rank(a) - rank(b))) { change(p, 70); if (p.loads) d = get(); }
        for (const p of all.filter((q) => !first(q))) change(p, 0);
        u.send([], 700); const got = get();
        for (const p of all) { const v = shown(p, d); if (!v.hidden) assert.equal(readParam(got, p), readParam(d, p), `${p.key} ${v.label}`); }
        alike(got, d, `${o.key}, round ${round}`, o);
      }
      assert.deepEqual(all.filter((p) => !seen.has(p.key) && !/^Setting /.test(p.label)).map((p) => `${p.key} ${p.label}`), [], 'settings never tried');
    });

    await t.test('names, a whole send, the memories', async () => {
      await fresh(); const d = read(), b = Uint8Array.from(d); P.nameField.set(d, 'My sound 1'); u.send(list(P.nameField.send(d, ctx, b)), 60); same(read(), d, 'name');
      u.send(list(P.sendAll.build(P.init(), ctx)), 300); alike(read(), P.init(), 'the init sound');
      u.send(list(P.slots.store(0x50, 127, ctx, d)), 300); alike(read([0x50, 127]), d, 'memory'); alike(read(), P.init(), 'what plays stays');
      assert.equal(Buffer.from(u.user.mem).indexOf('My sound 1'), -1, 'the flash memory waits for a store at the unit'); assert.ok(def.sendQuestion(list(P.slots.store(0x50, 127, ctx, d))));
      u.send(P.slots.recall(0x50, 127, ctx), 600); alike(read(), d, 'bank select');
      const y = system(), z = Uint8Array.from(y); z[16] = 4; z[29] = 60; z[33] = 9; z[48 + 7] = 3; z[64 + 5] = 30; z[84 + 4 + 15] = 50; for (const m of list(S.sendAll.build(z, ctx))) u.send([m], Math.max(5, def.gapAfter(m))); same(system(), z, 'system');
    });
    u.send(list(P.sendAll.build(start, ctx)), 300); alike(read(), start, 'the first sound again');
  });
}
