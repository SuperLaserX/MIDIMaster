// Lexicon MPX G2 (OS 1.10): the editor's messages, parameters, effects that run together, path, patches, pages, demo-mode
// model, translator and pacing. The OS run in an emulator checks the same against the unit itself: tests/lexicon-mpxg2-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import g2, { gapAfter, selectMessages, _test as T } from '../js/devices/defs/lexicon-mpxg2.js';
import * as M from '../js/devices/defs/lexicon-mpxg2-format.js';

const { program, system, maps } = T, { P } = M;
const ctx = () => ({ deviceId: 0, channel: 0, data: {}, names: {} });
const hex = (a) => Array.from(a, (x) => x.toString(16).padStart(2, '0')).join('');
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx()) ?? {}) });
const E = (key) => program.params.find((p) => p.key === key);
const parse = (m) => M.parse(Uint8Array.from(m));
const list = (m) => (Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);

test('MPX G2: messages in nibbles, the low one first; a program there and back', () => {
  const d = T.demoProgram(3), x = parse(M.programDump(5, 251, d));
  assert.deepEqual([x.kind, x.n], ['program', 251]);
  assert.equal(hex(x.data), hex(d));
  const sent = M.sentBytes(0, [1, 10, 2, 100], [...d]), sum = sent.slice(5, -2).reduce((a, v) => a + v, 0);
  assert.equal(sent.at(-2), (11 + sent.length - 7 + sum) & 127); // the unit's own messages carry a checksum
  assert.equal(hex(parse(sent).data), hex(d));
  assert.deepEqual(M.request(0, 0x1a, M.w16(250)), [0xf0, 6, 15, 0, 6, 10, 1, 10, 15, 0, 0, 0xf7]);
  assert.equal(parse([0xf0, 6, 9, 0, 1, 0, 0, 0xf7]), null);
  assert.ok(g2.identity([0xf0, 0x7e, 0, 6, 2, 6, 0, 0, 15, 0, 1, 10, 0, 0, 0xf7]));
});

test('MPX G2: every value a control offers is written, read back and has a text', () => {
  for (const obj of [program, system, maps]) {
    for (const n of obj === program ? [0, 1, 2, 3, 6, 7, 11, 15] : [0]) {
      const start = obj === program ? T.demoProgram(n) : obj.init();
      for (const p of obj.params) {
        let w = view(p, start);
        if (w.hidden || w.relayout) continue;
        const now = readParam(start, w), all = w.options ? w.options.map(([v]) => v) : [w.min, w.max, Math.round((w.min + w.max) / 2)];
        if (w.options) assert.ok(all.includes(now), `${n} ${p.key} ${now}`); else assert.ok(now >= w.min && now <= w.max, `${n} ${p.key} ${now}`);
        for (const v of all.length > 20 ? [all[0], all[1], all.at(-1)] : all) {
          const d = Uint8Array.from(start);
          writeParam(d, w, v); w = view(p, d);
          if (!/^c7_/.test(p.key)) assert.equal(readParam(d, p), v, `${p.key} ${v}`);
          assert.ok(String(formatParam(w, v)).trim(), `${p.key} ${v}`);
          if (obj !== maps) for (const m of list(p.send(v, ctx(), d))) assert.ok(M.parse(Uint8Array.from(m)), p.key);
        }
      }
    }
  }
});

test('MPX G2: only the chosen effect shows; a list keeps out what does not run beside the others', () => {
  const d = T.demoProgram(3);
  for (const p of program.params.filter((x) => /^p\d_/.test(x.key))) { const [e, a] = p.key.slice(1).split('_').map(Number); if (M.algOf(d, e) !== a) assert.ok(view(p, d).hidden, p.key); }
  const full = program.init();
  for (const [e, a] of [[0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [5, 3], [6, 1]]) writeParam(full, E(`alg${e}`), a);
  for (let e = 0; e < 7; e++) {
    const now = M.algOf(full, e), shown = view(E(`alg${e}`), full).options.map(([a]) => a);
    M.BLOCKS[e].forEach((_, a) => {
      if (shown.includes(a)) assert.ok(!a || a === now || M.fitsWith(full, e, a), `${e}:${a}`);
      else { const d2 = Uint8Array.from(full); writeParam(d2, E(`alg${e}`), a); assert.equal(hex(d2), hex(full), `${e}:${a}`); }
    });
  }
  assert.ok(M.dspOf(M.algsOf(full)) <= M.DSP && M.bytesUsed(M.algsOf(full)) <= M.BYTES);
});

test('MPX G2: a new effect takes the unit\'s start values and frees patches and Soft Row places on the old one', () => {
  const d = program.init();
  writeParam(d, E('alg4'), 1);
  M.setPatchTarget(d, 0, 4, 2); d[P.soft] = 4; d[P.soft + 1] = 2;
  writeParam(d, E('alg4'), 2);
  assert.equal(d[M.patchAt(0) + 4], M.NONE);
  assert.equal(d[P.soft + 1], M.NONE);
  assert.ok((d[P.on] >> 4) & 1);
  const m = parse(E('alg4').send(0, ctx(), d));
  assert.deepEqual([m.path, [...m.bytes]], [[0, 4], [2]]);
});

test('MPX G2: reverb times follow the size as on the unit; Link off reads as the largest', () => {
  const d = program.init();
  writeParam(d, E('alg4'), 4); // Ambience: its texts at these sizes come from the unit
  const text = (v) => { writeParam(d, E('p4_4_6'), v); return formatParam(view(E('p4_4_6'), d), v); };
  d[130] = 0; d[131] = 1; assert.deepEqual([0, 20, 63].map(text), ['0.07s', '0.13s', '6.58s']);
  d[130] = 100; assert.deepEqual([0, 20, 63].map(text), ['0.21s', '0.67s', '45.8s']);
  d[131] = 0; assert.deepEqual([0, 20, 63].map(text), ['0.29s', '0.94s', '65.4s']);
});

test('MPX G2: the knob stays between Low and High; Source MIDI sets the tempo to 120', () => {
  const d = program.init();
  writeParam(d, E('c7_0'), 20); writeParam(d, E('c7_1'), 50);
  assert.equal(readParam(d, E('c7_0')), 50);
  assert.equal(list(E('c7_1').send(50, ctx(), d)).length, 2);
  writeParam(d, E('c20_0'), 200); writeParam(d, E('c20_1'), 1);
  assert.equal(readParam(d, E('c20_0')), 120);
});

test('MPX G2: a mix is a percentage or a dry level in dB, which goes out with the whole program', () => {
  const d = program.init();
  writeParam(d, E('alg2'), 1);
  assert.ok(view(E('p2_1_0d'), d).hidden);
  writeParam(d, E('p2_1_0u'), 1);
  assert.deepEqual([...parse(E('p2_1_0u').send(1, ctx(), d)).bytes], [102]);
  assert.ok(view(E('p2_1_0'), d).hidden && !view(E('p2_1_0d'), d).hidden);
  assert.equal(formatParam(view(E('p2_1_0d'), d), readParam(d, E('p2_1_0d'))), '0dB');
  writeParam(d, E('p2_1_0d'), -97);
  assert.equal(d[64], 159);
  assert.equal(parse(E('p2_1_0d').send(-97, ctx(), d)).kind, 'program');
});

test('MPX G2: a change of units gives patches on the value the whole new range', () => {
  const d = program.init();
  writeParam(d, E('alg3'), 1);
  const i = M.BLOCKS[3][1][1].findIndex(([t]) => /^Time/.test(t));
  M.setPatchTarget(d, 0, 3, i);
  const before = M.patchValue(d, 0, 2);
  writeParam(d, E(`p3_1_${i}u`), 1);
  assert.notEqual(M.patchValue(d, 0, 2), before);
  assert.equal(M.patchValue(d, 0, 2) & 0xffff, M.fromBeat(24, 24));
});

test('MPX G2: the path keeps every effect once, whatever is chosen', () => {
  const d = T.demoProgram(7), own = program.params.filter((p) => p.section === 'routing');
  let s = 7; const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; };
  for (let i = 0; i < 2000; i++) {
    const p = own[rnd(own.length)], w = view(p, d);
    if (w.hidden) continue;
    writeParam(d, w, w.options[rnd(w.options.length)][0]);
    assert.deepEqual(M.routes(d).slice(1, 8).map((x) => x.fx).sort(), [0, 1, 2, 3, 4, 5, 6]);
    const f = Uint8Array.from(d); M.fixRoutes(f); assert.equal(hex(f), hex(d));
  }
});

test('MPX G2: loading a program, pacing, store', () => {
  assert.deepEqual(selectMessages(0, ctx()).flatMap((m) => [...m]), [0xb0, 32, 0, 0xc0, 0]);
  assert.deepEqual(selectMessages(299, ctx()).flatMap((m) => [...m]), [0xb0, 32, 2, 0xc0, 99]);
  const d = T.demoProgram(1), [m] = program.slots.store(0, 0, ctx(), d);
  assert.equal(parse(m).n, 250);
  assert.ok(gapAfter(m) > m.length * 0.32 + 45);
  assert.ok(gapAfter([0xb0, 32, 1]) > 1100 && gapAfter(M.programDump(0, M.CURRENT, d)) > 1600); // what comes earlier can be lost
  assert.ok(gapAfter(M.setBytes(0, [0, 4], [1])) > 1300);
  assert.ok(gapAfter(M.setBytes(0, [0, 4, 1, 5], [0])) < 30);
  assert.ok(!program.slots.writable(1) && program.slots.writable(0));
});

test('MPX G2: the complete dump is read bank by bank and each entry recognised', () => {
  assert.deepEqual([...new Set(g2.fullDump.map((s) => s.entry))], ['User programs 251-300', 'Presets 1-250', 'System settings', 'Program maps and chains']);
  const d = T.demoProgram(2), sys = T.systemMessages(system.init(), ctx()), msgs = [M.programDump(0, 250, d), ...T.mapDumps(maps.init(), ctx())].map((m) => Uint8Array.from(m));
  assert.ok(msgs.every((m) => g2.recognise(m)));
  assert.deepEqual(T.libraryItems(msgs).map((x) => x.object), ['program', 'maps']);
  assert.ok(sys.every((m) => T.describe(Uint8Array.from(m)).startsWith('MPX G2')));
  assert.equal(hex(maps.fromSyx(msgs)), hex(maps.init()));
  // an empty user program reads as whatever was read before: its name ends the step, the program is left out
  const step = g2.fullDump[7], sim = g2.simulate(), [name, prog] = step.bytes(ctx()).flatMap((m) => sim.handle(Uint8Array.from(m))).map((m) => Uint8Array.from(m));
  assert.ok(step.end(name) && !step.accept(prog));
  const full = g2.fullDump[0], [n0, p0] = full.bytes(ctx()).flatMap((m) => sim.handle(Uint8Array.from(m))).map((m) => Uint8Array.from(m));
  assert.ok(!full.end(n0) && full.accept(p0));
});

test('MPX G2: translator: exact at home, a reverb, delay and chorus from elsewhere', () => {
  const d = T.demoProgram(6), back = program.fromCommon(program.toCommon(d));
  assert.equal(hex(back.data), hex(M.fit(d)));
  const r = program.fromCommon({ model: 1, kind: 'effect', name: 'Elsewhere', effects: { reverb: { type: 'Hall', seconds: 2.5, level: 0.4 }, delay: { ms: 420, feedback: 0.3, level: 0.3 }, chorus: { hz: 0.8, depth: 0.5, level: 0.5 } } });
  assert.equal(M.programName(r.data).trim(), 'Elsewhere');
  assert.equal(M.algName(4, M.algOf(r.data, 4)), 'Hall');
  const c = program.toCommon(r.data);
  assert.ok(Math.abs(c.effects.reverb.seconds - 2.5) < 0.2, `${c.effects.reverb.seconds}`);
  assert.equal(c.effects.delay.ms, 420);
  assert.ok(Math.abs(c.effects.modulation.hz - 0.8) < 0.02);
});

test('MPX G2: no preset values are shipped, only the names', async () => {
  const D = await import('../js/devices/defs/lexicon-mpxg2-data.js');
  assert.equal(D.PRESET_NAMES.length, 250);
  assert.deepEqual(Object.keys(D).sort(), ['BLOCKS', 'CONTROLS', 'GLOBAL_TO', 'KINDS', 'PRESET_NAMES', 'SOURCES', 'SYSTEM', 'TABLES']);
});

test('MPX G2: stores are read back; a lost one is sent once more, one lost twice is named', async () => {
  const run = async (drop) => {
    const sim = g2.simulate(), c = ctx(); let writes = 0;
    const api = { ctx: c, send: async (m) => { for (const x of list(m)) if (!drop.includes(++writes)) sim.handle(Uint8Array.from(x)); }, request: async (m, match, decode) => { const r = sim.handle(Uint8Array.from(m)).map((x) => Uint8Array.from(x)).find(match); if (!r) throw new Error('no reply'); return decode(r); } };
    const d = T.demoProgram(9), e = T.demoProgram(12), msgs = [program.slots.store(0, 20, c, d)[0], program.slots.store(0, 2, c, e)[0]].map((m) => Uint8Array.from(m)); // an empty place and a filled one
    for (const m of msgs) await api.send(m);
    return { ...(await g2.afterSend(api, msgs)), writes, held: await program.slots.stored(api, 0, 20, d) };
  };
  assert.deepEqual(await run([]), { checked: 2, lost: [], unread: [], writes: 2, held: true });
  assert.deepEqual(await run([1, 2]), { checked: 2, lost: [], unread: [], writes: 4, held: true });
  assert.deepEqual(await run([1, 3]), { checked: 2, lost: ['271'], unread: [], writes: 3, held: false });
});
