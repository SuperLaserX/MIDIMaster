// Yamaha CP5 and CP50: the editors against the units' own programs (1.20) in tools/yamaha/cp5_emu.mjs. Skipped without their files in re/.
// About a minute each; the first run starts the program from reset (20 seconds more). CP5_ALL=1: every effect type and the end of every voice list.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';
import { slotOf } from '../js/devices/defs/yamaha-cp5-params.js';

const TOOL = new URL('../tools/yamaha/cp5_emu.mjs', import.meta.url), tool = existsSync(TOOL) ? await import(TOOL) : null;
const ctx = { deviceId: 0, channel: 0, data: {} }, list = (out) => (Array.isArray(out?.[0]) || out?.[0] instanceof Uint8Array ? out : out?.length ? [out] : []).map((x) => Array.from(x));
let seed = Number(process.env.CP5_SEED) || 5; // other random values: CP5_SEED=6, 7...
const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return (seed >>> 8) % n; };
const shown = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });

for (const name of ['cp5', 'cp50']) {
  if (process.env.CP5 && process.env.CP5 !== name) continue;
  const def = (await import(`../js/devices/defs/yamaha-${name}.js`)).default, [P, S] = def.objects, F = def.format, KEY = 'performance', at = (base, i = 0) => F.blockAt(KEY, base, i).at;
  test(`${def.name}: the editor and the program of the unit agree`, { skip: tool?.available(name) ? false : 'needs the program of the unit in re/' }, async (t) => {
    const u = await tool.cp5(name), bulks = (msgs) => msgs.filter((x) => x[2] === 0).map((x) => Uint8Array.from(x));
    const read = (place = F.KIND[KEY].header) => { for (let i = 0; i < 2; i++) { const d = P.fromSyx(bulks(u.ask(F.ask(ctx, [0x0e, ...place])))); if (d) return d; } assert.fail(`no answer from ${place}`); };
    const system = () => S.fromSyx(F.KIND.system.blocks.flatMap((b) => bulks(u.ask(F.ask(ctx, b.addr)))));
    const same = (a, b, what) => { assert.equal(a.length, b.length); for (let i = 0; i < a.length; i++) assert.equal(a[i], b[i], `${what}, byte ${i}`); };
    /** The unit keeps old values in the places that an effect type does not use: they do not count. */
    const used = (o, d) => { const x = Uint8Array.from(d), p = o.params.filter((q) => q.block && slotOf(null, q.block.base) && /^Setting /.test(q.label)); for (const q of p) if (shown(q, d).hidden) x.fill(0, q.offset, q.offset + 2); return x; };
    const start = read();

    await t.test('identity', () => { const [r] = u.ask([0xf0, 0x7e, 0x7f, 6, 1, 0xf7]); assert.deepEqual(r, Array.from(def.simulate().handle(Uint8Array.of(0xf0, 0x7e, 0x7f, 6, 1, 0xf7))[0])); });

    await t.test('presets: names and voices as in the lists', () => {
      for (const [b, i] of [[0, 0], [0, 7], [1, 3], [1, 22], [2, 1], [2, 20], [2, 39]]) {
        const d = read([0x40 + b, i]), names = P.toCommon(d).parts.map((x) => x.name), row = def.presetRows[b][i];
        assert.equal(P.name(d), row[0].trim()); row[1].split('|').forEach((v, p) => { if (d[at('310000', p) + 34] && v !== 'CF Grand') assert.equal(names[p], v, `${row[0]}, part ${p + 1}`); }); assert.ok(names.every(Boolean));
      }
    });

    await t.test('the voices: number and pre-amplifier', () => {
      const o = def.voices.options(), pre = at('320000', 1), last = (c) => c === o.length - 1 || o[c + 1][0] >> 7 !== o[c][0] >> 7;
      const voice = P.params.find((p) => p.voice && p.section === 'part2'), pick = o.map((_, i) => i).filter((i) => (o[i][0] >> 7 < 2 && !(i % 2)) || (last(i) && (process.env.CP5_ALL || o[i][0] >> 7 > 7 || o[i][0] >> 7 === 4))); u.send([F.change(ctx, [0x31, 1, 1], [9])], 20); let d = read();
      const program = () => u.ask([0xf0, 0x43, 0x30, 0x7f, def.format.model[1], 0x31, 1, 2, 0xf7]).at(-1)?.[8];
      for (const i of pick) {
        const want = Uint8Array.from(d); writeShown(want, voice, o[i][0], ctx); u.send(list(P.sendParam(voice, o[i][0], want, ctx)), 20); d = read();
        assert.equal(readParam(d, voice), o[i][0], o[i][1]); same(d.subarray(pre, pre + 40), want.subarray(pre, pre + 40), o[i][1]);
        if (last(i)) { u.send([F.change(ctx, [0x31, 1, 2], [(o[i][0] & 127) + 1])], 20); assert.equal(program(), o[i][0] & 127, 'no voice after the last'); d = read(); }
      }
    });

    await t.test('every effect type starts as the program starts it', () => {
      for (const p of P.params.filter((q) => q.effectType && !/^(p[34])_/.test(q.key))) {
        const l = p.options.filter((_, i) => i % (process.env.CP5_ALL ? 1 : 9) === 0 || (i < 11 && p.effectType !== 'mic'));
        for (const [v, text] of l) { const d = read(), want = Uint8Array.from(d); writeShown(want, p, v, ctx); u.send(list(P.sendParam(p, v, want, ctx)), 10); same(used(P, read()), used(P, want), `${p.effectType} ${text}`); }
      }
    });

    for (const o of [S, P]) await t.test(`${o.key}: random values of every setting`, () => {
      const get = o === P ? read : system, seen = new Set(), all = o.params.filter((p) => p.label !== 'MIDI connection'); // (it would cut the cable off)
      for (let round = 0; round < (o === P ? 9 : 8); round++) {
        const d = get(), msgs = [];
        for (const p of [...all.filter((q) => q.effectType || q.voice || q.label === 'Velocity curve' || /shape$/.test(q.label)), ...all.filter((q) => !q.effectType && !q.voice && q.label !== 'Velocity curve' && !/shape$/.test(q.label))]) {
          const v = shown(p, d); if (v.hidden) continue;
          const { min, max } = paramRange(v), pick = p.voice && round % 2 ? v.options.slice(0, 16) : v.options, x = p.label === 'Velocity curve' && round % 3 === 0 ? 4 : pick ? pick[rnd(pick.length)][0] : [min, max, min + rnd(max - min + 1)][rnd(3)];
          seen.add(p.key); writeShown(d, p, x, ctx); msgs.push(...list(o.sendParam(p, x, d, ctx)));
        }
        u.send(msgs, 30); const got = get();
        for (const p of all) { const v = shown(p, d); if (!v.hidden) assert.equal(readParam(got, p), readParam(d, p), `${p.key} ${v.label}`); }
        same(used(o, got), used(o, d), `${o.key}, round ${round}`);
      }
      assert.deepEqual(all.filter((p) => !seen.has(p.key) && !/^Setting /.test(p.label)).map((p) => `${p.key} ${p.label}`), [], 'settings never tried');
    });

    await t.test('names, a whole send, the memories', () => {
      const d = read(), b = Uint8Array.from(d); P.nameField.forEach((f, i) => { f.set(d, i ? 'TRACK 1' : 'My sound 1'); u.send(list(f.send(d, ctx, b)), 20); }); same(read(), d, 'names');
      u.send(list(P.sendAll.build(P.init(), ctx)), 60); same(used(P, read()), used(P, P.init()), 'the init sound');
      const [bank] = P.slots.banks.map(([k]) => k).filter((k) => P.slots.writable(k)).slice(-1); u.send(list(P.slots.store(bank, 39, ctx, d)), 60); same(used(P, read([bank, 39])), used(P, d), 'memory'); same(used(P, read()), used(P, P.init()), 'what plays stays');
      const preset = read([0x40, 1]); u.send(F.toMessages(KEY, ctx, d, [0x40, 1]), 60); same(read([0x40, 1]), preset, 'a preset stays');
      const y = system(), z = Uint8Array.from(y); z[10] = 5; z[40] = 60; z[31] = 4; z[65] = 7; for (const m of list(S.sendAll.build(z, ctx))) u.send([m], Math.max(5, def.gapAfter(m))); same(system(), z, 'system');
      assert.equal(Buffer.from(u.user.mem).indexOf('My sound 1'), -1, 'the flash memory waits for a store at the unit'); assert.ok(def.sendQuestion(list(P.slots.store(bank, 39, ctx, d))));
    });
    // After power on two amounts of the CP50 lie outside their range (the pre-amplifier's input gain, the reverb's "Feedback high damp"): it limits them when the sound comes back.
    const first = Uint8Array.from(start); for (const p of P.params) { const v = shown(p, first); if (v.hidden || v.options || p.kind || !p.block || p.offset < 0) continue; const x = readParam(first, p), { min, max } = paramRange(v); if (x < min || x > max) writeShown(first, p, x < min ? min : max, ctx); }
    u.send(list(P.sendAll.build(start, ctx)), 60); same(used(P, read()), used(P, first), 'the first sound again');
  });
}
