// The electribe 2 and electribe sampler editors against the units' own programs, 2.02 both (tools/korg/e2). Skips without them
// (they stay on this computer). KORG_E2_ALL=1: every setting instead of every sixth, and all patterns both ways.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import { DEFS, bench, scene, realUnit, haveUnit, wildPattern, alike } from './helpers/korg-e2-bench.js';
import * as B from '../js/devices/defs/korg-e2-data.js';
import * as C from '../js/devices/defs/korg-e2-card.js';
import { writeParam } from '../js/core/model/memmap.js';

const ALL = !!process.env.KORG_E2_ALL;
const on = async (which, run) => { const def = DEFS[which], sim = def.simulate(), unit = await realUnit(which, sim); try { await run({ def, sim, unit, x: bench(def, unit), D: def.e2.D, T: def._test }); } finally { unit.end(); } };
for (const which of ['synth', 'sampler']) {
  const opt = { skip: !haveUnit(which) && 'the program of the unit is not here' };
  test(`${which}: read, edit, store, select`, opt, () => on(which, ({ x }) => scene(x)));

  test(`${which}: another maker, model or channel in the header is ignored`, opt, () => on(which, async ({ unit, D }) => {
    const c = { channel: 0 }; await ignoresOthers({ write: D.M.pattern(c, wildPattern(D)), request: D.M.askPattern(c), send: async (m) => (await unit.ask({ send: Buffer.from(m).toString('hex'), wait: 20000 })).out.map((x) => Buffer.from(x, 'hex')) }); // (the unit answers well before)
  }));

  test(`${which}: every setting alone arrives as the editor holds it`, opt, () => on(which, async ({ unit, sim, x, D, T }) => {
    const d = await unit.edit(); sim.state.edit = Uint8Array.from(d); let alone = 0;
    const list = D.PATTERN_PARAMS.filter((p) => p.live).filter((p, i) => (p.live[0] === 'm' ? /^mo(0|2|3|23)v(0|63)$/.test(p.key) : ALL || i % 6 === 1 || p.live[0] === 'p' || p.live[0] === 0));
    for (const p of list) {
      const all = p.options ? p.options.map((o) => o[0]) : [p.min, p.max, Math.round((p.min + 2 * p.max) / 3)];
      for (const v of all.length > 6 ? [all[0], all[1], all.at(-1)] : all) {
        writeParam(d, p, v); const m = T.pattern.sendParam(p, v, d, x.g.ctx), msgs = Array.isArray(m) ? m : [m], wide = p.live[0] === 'm' && ![2, 3].includes(p.live[1][0]); assert.equal(msgs.some(D.is(0x40)), wide, p.key); if (wide) d.set(D.taken(d)); // only sequences 3 and 4 take a value alone
        for (const y of msgs) { assert.equal(x.def.skipOnSend(y), null, `${p.key} ${v}`); await unit.handle(y); sim.handle(y); alone++; }
        alike(await unit.edit(), d, `${p.key} ${v}`); alike(sim.state.edit, d, `simulated: ${p.key} ${v}`);
      }
    }
    assert.ok(alone > (ALL ? 1000 : 150), String(alone));
  }));

  test(`${which}: control changes of the parts`, opt, () => on(which, async ({ unit, sim, D }) => {
    const d = await unit.edit(); sim.state.edit = Uint8Array.from(d);
    for (const ch of ALL ? B.upTo(16) : [0, 9, 15]) for (const cc of [7, 10, 71, 72, 73, 74, 80, 81, 82, 83, 85, 86, 87, 104, 105]) for (const v of [0, 1, 63, 64, 90, 127]) {
      const m = Uint8Array.of(0xb0 | ch, cc, v); await unit.handle(m); D.takeCC(d, ch, cc, v); alike(await unit.edit(), d, `${ch} ${cc} ${v}`); sim.handle(m); alike(sim.state.edit, d);
    }
  }));

  test(`${which}: what it refuses, and the filter`, opt, () => on(which, async ({ unit, sim, D }) => {
    const { M } = D, c = { channel: 0 }, fn = async (m) => [D.fnOf((await unit.handle(m))[0] ?? []), D.fnOf(sim.handle(m)[0] ?? [])];
    const bad = wildPattern(D); bad[0] = 1; for (const m of [M.askStored(c, 250), M.store(c, 250, wildPattern(D)), M.pattern(c, bad), M.pattern(c, wildPattern(D)).slice(0, 100)]) { const y = m.at(-1) === 0xf7 ? m : Uint8Array.of(...m, 0xf7), [a, b] = await fn(y); assert.equal(a, b); assert.ok([0x24, 0x26].includes(a), String(a)); }
    const g = D.initGlobal(); g[0x2b] = 1; assert.deepEqual(await fn(M.global(c, g)), [0x23, 0x23]); const was = await unit.edit(); await unit.handle(Uint8Array.of(0xb0, 74, 33)); alike(await unit.edit(), was, 'Short: no knobs');
    await unit.handle(M.select(c, 2)); assert.equal(B.nameOf(await unit.edit()), 'Long 1', 'Short: pattern changes work');
  }));

  test(`${which}: ties, gates and triggers, as it plays them`, opt, () => on(which, async ({ unit, D, x }) => {
    const { M } = D, g = D.initGlobal(); g[0x28] = 1; await unit.handle(M.global({}, g));
    const d = B.initPattern(), put = (n, s, ...v) => d.set(v, B.stepAt(n, s)); put(0, 0, 1, B.TIE, 100, 1, 61); put(0, 1, 1, B.TIE, 90, 0, 61); put(0, 2, 1, 48, 80, 0, 61); put(0, 4, 1, 48, 70, 1, 61, 65, 68); put(1, 1, 1, B.TIE, 90, 1, 63); put(1, 2, 1, 48, 90, 1, 63); put(2, 0, 0, 48, 90, 1, 70);
    const notes = D.toModel(d).events.map((e) => [e.part, e.tick / B.TICKS, e.note, e.vel, e.gate / B.TICKS]);
    assert.deepEqual(notes, [['p0', 0, 60, 100, 2.5], ['p0', 4, 60, 70, 0.5], ['p0', 4, 64, 70, 0.5], ['p0', 4, 67, 70, 0.5], ['p1', 1, 62, 90, 1], ['p1', 2, 62, 90, 0.5]]);
    await unit.handle(M.pattern({}, d)); const bytes = []; const take = (r) => bytes.push(...r.out.join('').match(/../g) ?? []);
    take(await unit.ask({ send: 'fa', settle: 50 })); for (let i = 0; i < 40; i++) take(await unit.ask({ send: 'f8', settle: 120 }));
    const heard = bytes.join('').match(/9[01][0-7].[0-7]./g) ?? []; assert.deepEqual(heard, ['903c64', '913e5a', '913e5a', '903c46', '904046', '904346'], x ? bytes.join(' ') : '');
  }));

  test(`${which}: all patterns there and back`, { skip: opt.skip || (!ALL && 'KORG_E2_ALL=1 runs it') }, () => on(which, async ({ unit, sim, x, T }) => {
    await T.readAll(x.api); assert.equal(x.st.patterns.size, 250); sim.state.patterns.forEach((d, i) => assert.deepEqual(x.st.patterns.get(i), d));
    B.upTo(250).forEach((i) => x.st.edits.set(i, wildPattern(x.D, 1 + i % 4))); const all = [...x.st.edits]; assert.deepEqual(await T.sendChanges(x.api), []); for (const [i, d] of all) assert.deepEqual(await unit.stored(i), d);
  }));
}

test('sampler: WAV files of the editor through its own import: the same settings and sound', { skip: !haveUnit('sampler') && 'the program of the unit is not here' }, () => on('sampler', async ({ unit }) => {
  for (const [channels, rate, n] of [[1, 44100, 500], [2, 48000, 600], [1, 22050, 998], [2, 32000, 501], [1, 11025, 777], [1, 8000, 500]]) {
    const s = C.sampleFrom(B.upTo(channels).map((c) => Int16Array.from({ length: 301 }, (_, i) => Math.round(9000 * Math.sin(i / (5 + c))))), rate, { name: 'Kick', n }), plain = s.wav.slice(0, -1188); new DataView(plain.buffer).setUint32(4, plain.length - 8, true);
    const got = async (wav, k) => new Uint8Array(Buffer.from((await unit.wav({ wav, n: k, name: '' })).settings, 'hex')), noName = (b) => { b = Uint8Array.from(b); b.fill(0, 2, 18); return b; };
    assert.deepEqual(noName(await got(plain, n)), noName(s.wav.slice(-1172)), `${channels} ${rate} ${n}: a plain WAV file`);
    const own = C.change(s, { tune: -5, loud: true, start: 10, end: 200, loop: 50 }); assert.deepEqual(noName(await got(own.wav, -1)), noName(own.wav.slice(-1172)), `${channels} ${rate} ${n}: with its settings`);
  }
}));
