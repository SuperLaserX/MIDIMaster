// Yamaha CP1: the editor against the unit's own program (1.21) in tools/yamaha/cp5_emu.mjs. Skipped without its files in re/.
// About two minutes; the first run starts the program from reset (20 seconds more). CP1_ALL=1: every voice and effect of both parts, one minute more; CP1_SEED=6, 7...: other random values.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';
import { slotOf } from '../js/devices/defs/yamaha-cp1-params.js';
import def from '../js/devices/defs/yamaha-cp1.js';

const TOOL = new URL('../tools/yamaha/cp5_emu.mjs', import.meta.url), tool = existsSync(TOOL) ? await import(TOOL) : null;
const ctx = { deviceId: 0, channel: 0, data: {} }, list = (out) => (Array.isArray(out?.[0]) || out?.[0] instanceof Uint8Array ? out : out?.length ? [out] : []).map((x) => Array.from(x));
let seed = Number(process.env.CP1_SEED) || 5;
const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 8) % n; };
const shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
const [P, S, H] = def.objects, F = def.format, KEY = 'performance', at = (base, i = 0) => F.blockAt(KEY, base, i).at;

test('CP1: the editor and the program of the unit agree', { skip: tool?.available('cp1') ? false : 'needs the program of the unit in re/' }, async (t) => {
  // A fresh unit for each part: after some hundred effect changes the program waits for the sound chips, which the emulator does not have.
  let u = await tool.cp5('cp1'); const fresh = async () => { u = await tool.cp5('cp1'); }, bytes = (msgs) => msgs.map((x) => Uint8Array.from(x)), bulks = (msgs) => bytes(msgs.filter((x) => x[2] === 0));
  const read = (place = F.KIND[KEY].header) => { for (let i = 0; i < 3; i++) { const o = F.objectsIn(bulks(u.ask(F.ask(ctx, [0x0e, ...place])))).find((x) => x.key === KEY); if (o?.whole) return o.data; } assert.fail(`no answer from ${place}`); };
  const [SYSTEM, STEPS] = def.fullDump, system = () => S.fromSyx(bulks(u.ask(SYSTEM.bytes(ctx)))), steps = () => H.fromSyx(bytes(STEPS.bytes(ctx).flatMap((m) => u.ask(m))));
  const same = (a, b, what) => { assert.equal(a.length, b.length); for (let i = 0; i < a.length; i++) { const q = a[i] !== b[i] && a.length === P.size ? F.KIND[KEY].blocks.findLast((k) => k.at <= i) : null; assert.equal(a[i], b[i], `${what}, byte ${i}${q ? ` = ${q.base}.${q.i} ${(i - q.at).toString(16)}` : ''}`); } };
  const start = read();

  await t.test('identity', () => { const [r] = u.ask([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]); assert.deepEqual(r, Array.from(def.simulate().handle(Uint8Array.of(0xf0, 0x7e, 0x7f, 6, 1, 0xf7))[0])); });

  await t.test('presets: names and voices as in the lists', () => {
    for (let b = 0; b < 3; b++) for (let i = b; i < 16; i += 3) { const d = read([0x3d + b, i]), [name, ...v] = def.presetRows[b][i]; assert.equal(P.name(d), name); v.forEach((x, p) => { const o = at('310000', p); assert.equal(d[o + 34] ? d[o + 2] : null, x, name); }); }
  });

  await t.test('the voices: number and pre-amplifier; effect types', async () => {
    await fresh();
    u.send(list(P.sendAll.build(P.init(), ctx)), 300);
    for (const p of P.params.filter((q) => q.extra?.voice || q.effectType)) for (const [v, text] of [...shown(p, read()).options].reverse().filter((_, i) => process.env.CP1_ALL || i % (p.key.startsWith('p2') ? 6 : 3) === 0)) {
      const d = read(), want = Uint8Array.from(d); writeShown(want, p, v, ctx); u.send(list(P.sendParam(p, v, want, ctx)), 60); same(read(), want, `${p.key} ${text}`);
      if (p.extra?.voice && v < 9 && v % 4 === 0) { const o = P.params.find((q) => q.key.startsWith(p.key.slice(0, 3)) && q.effectType === 'pow'), l = shown(o, want).options; assert.equal(l.length, v < 4 ? 2 : 8); }
    }
  });

  for (const o of [S, H, P]) await t.test(`${o.key}: random values of every setting`, async () => {
    await fresh();
    const get = o === P ? read : o === S ? system : steps, seen = new Set(), all = o.params.filter((p) => p.label !== 'MIDI connection'); // (it would cut the cable off)
    const first = (q) => q.extra?.voice || q.effectType || q.label === 'Velocity curve' || /shape$/.test(q.label), rank = (q) => (q.extra?.voice ? 0 : first(q) ? 1 : 2);
    for (let round = 0; round < (o === P ? 5 : 4); round++) {
      const d = get(), msgs = [];
      for (const p of [...all].sort((a, b) => rank(a) - rank(b))) {
        const v = shown(p, d); if (v.hidden) continue;
        const { min, max } = paramRange(v), x = p.label === 'Velocity curve' && round % 3 === 0 ? 4 : p.extra?.voice ? [0, 5, 8, 14, 11][(round + 2 * p.block.i) % 5] : p.key === '300000_0e' ? round % 3 : p.extra?.knobBlock ? 1 + rnd(9) : v.options ? v.options[rnd(v.options.length)][0] : [min, max, min + rnd(max - min + 1)][rnd(3)];
        seen.add(p.key); writeShown(d, p, x, ctx); msgs.push(...list(o.sendParam(p, x, d, ctx)));
      }
      for (const m of msgs) u.send([m], 4); const got = get();
      for (const p of all) { const v = shown(p, d); if (!v.hidden) assert.equal(readParam(got, p), readParam(d, p), `${p.key} ${v.label}`); }
      same(got, d, `${o.key}, round ${round}`);
    }
    assert.deepEqual(all.filter((p) => !seen.has(p.key) && !/^Setting /.test(p.label)).map((p) => `${p.key} ${p.label}`), [], 'settings never tried');
  });

  await t.test('names, a whole send, the memories', async () => {
    await fresh(); const d = read(), b = Uint8Array.from(d); P.nameField.set(d, 'My sound 1'); u.send(list(P.nameField.send(d, ctx, b)), 60); same(read(), d, 'name');
    u.send(list(P.sendAll.build(P.init(), ctx)), 300); same(read(), P.init(), 'the init sound');
    u.send(list(P.slots.store(0x42, 15, ctx, d)), 1500); same(read([0x42, 15]), d, 'memory'); same(read(), P.init(), 'what plays stays');
    assert.equal(Buffer.from(u.user.mem).indexOf('My sound 1'), -1, 'the flash memory waits for a store at the unit'); assert.ok(def.sendQuestion(list(P.slots.store(0x42, 15, ctx, d))));
    u.send([F.change(ctx, [0, 0, 10], [0])], 60); u.send(P.slots.recall(0x42, 15, ctx), 1500); same(read(), d, 'bank select'); u.send(P.slots.recall(0x3f, 15, ctx), 1500); assert.equal(P.name(read()), 'What a CP!');
    const y = system(), z = Uint8Array.from(y); z[10] = 0; z[18] = 4; z[38] = 7; z[60 + 5] = 30; u.send(list(S.sendAll.build(z, ctx)), 60); same(system(), z, 'system');
    const k = H.init().map((v) => v ^ 1); u.send(list(H.sendAll.build(k, ctx)), 60); same(steps(), k, 'steps');
  });
  u.send(list(P.sendAll.build(start, ctx)), 300); same(read(), start, 'the first sound again');
});
