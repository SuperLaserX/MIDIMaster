// Lexicon MPX 1 (OS 1.10): the editor's messages, parameters, effects that run together, path, patches, pages, demo-mode
// model, translator and pacing. The OS run in an emulator checks the same against the unit itself: tests/lexicon-mpx1-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import mpx1, { gapAfter, selectMessages, _test as T } from '../js/devices/defs/lexicon-mpx1.js';
import * as M from '../js/devices/defs/lexicon-mpx1-format.js';

const { program, system, maps } = T, { P } = M;
const ctx = () => ({ deviceId: 0, channel: 0, data: {}, names: {} });
const hex = (a) => Array.from(a, (x) => x.toString(16).padStart(2, '0')).join('');
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx()) ?? {}) });
const E = (key) => program.params.find((p) => p.key === key);
const parse = (m) => M.parse(Uint8Array.from(m));
const list = (m) => (Array.isArray(m[0]) || m[0] instanceof Uint8Array ? m : [m]);

test('MPX 1: messages in nibbles, the low one first; a program there and back', () => {
  const d = T.demoProgram(3), x = parse(M.programDump(5, 201, d));
  assert.deepEqual([x.kind, x.n], ['program', 201]);
  assert.equal(hex(x.data), hex(d));
  assert.equal(hex(M.unpack(M.pack(d))).length, 2 * M.SIZE);
  assert.equal(hex(M.pack(M.unpack(M.pack(d)))), hex(M.pack(d)));
  assert.deepEqual(M.request(0, 0x1b, M.w16(M.CURRENT)), [0xf0, 6, 9, 0, 6, 11, 1, 15, 15, 15, 15, 0xf7]);
  assert.equal(parse([0xf0, 6, 8, 0, 1, 0, 0, 0xf7]), null);
  assert.ok(mpx1.identity([0xf0, 0x7e, 0, 6, 2, 6, 0, 0, 9, 0, 1, 10, 0, 0, 0xf7]));
});

test('MPX 1: every value a control offers is written, read back and has a text', () => {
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
          if (!/^c6_/.test(p.key)) assert.equal(readParam(d, p), v, `${p.key} ${v}`);
          assert.ok(String(formatParam(w, v)).trim(), `${p.key} ${v}`);
          if (obj !== maps) for (const m of list(p.send(v, ctx(), d))) assert.ok(M.parse(Uint8Array.from(m)), p.key);
        }
      }
    }
  }
});

test('MPX 1: only the chosen effect shows; a list keeps out what does not run beside the others', () => {
  const d = T.demoProgram(3);
  for (const p of program.params.filter((x) => /^p\d_/.test(x.key))) { const [e, a] = p.key.slice(1).split('_').map(Number); if (M.algOf(d, e) !== a) assert.ok(view(p, d).hidden, p.key); }
  const full = program.init();
  writeParam(full, E('alg0'), 8);
  writeParam(full, E('alg1'), 1);
  const eq = view(E('alg2'), full).options.map(([a]) => a);
  for (const a of eq) assert.ok(!a || M.fitsWith(full, 2, a));
  assert.ok(eq.length > 1 && !eq.includes(5), `${eq}`); // the OS refuses this one too
  const same = hex(full); writeParam(full, E('alg2'), 5); assert.equal(hex(full), same);
});

test('MPX 1: a new effect takes the unit\'s start values and frees patches and Soft Row places on the old one', () => {
  const d = program.init();
  writeParam(d, E('alg4'), 1);
  M.setPatchTarget(d, 0, 4, 2); d[P.soft] = 4; d[P.soft + 1] = 2;
  writeParam(d, E('alg4'), 2);
  assert.equal(d[M.patchAt(0) + 4], M.NONE);
  assert.equal(d[P.soft + 1], M.NONE);
  assert.ok((d[P.on] >> 4) & 1);
  assert.deepEqual(parse(E('alg4').send(0, ctx(), d)).path, [0, 4, 2]);
});

test('MPX 1: reverb times follow the size as on the unit; Link off reads as the largest', () => {
  const d = program.init();
  writeParam(d, E('alg4'), 3);
  const text = (v) => { writeParam(d, E('p4_3_7'), v); return formatParam(view(E('p4_3_7'), d), v); };
  d[130] = 0; d[131] = 1; assert.deepEqual([0, 31, 63].map(text), ['0.07s', '0.19s', '6.58s']);
  d[130] = 32; assert.deepEqual([0, 31, 63].map(text), ['0.12s', '0.47s', '19.6s']);
  d[131] = 0; assert.deepEqual([0, 31, 63].map(text), ['0.29s', '1.47s', '65.4s']);
  assert.equal(M.show(d, 128 + 11, M.KINDS[M.BLOCKS[4][3][1][11][1]], 200), '200');
});

test('MPX 1: the knob stays between Low and High; a tempo from MIDI reads 120', () => {
  const d = program.init();
  writeParam(d, E('c6_0'), 20); writeParam(d, E('c6_1'), 50);
  assert.equal(readParam(d, E('c6_0')), 50);
  assert.equal(list(E('c6_1').send(50, ctx(), d)).length, 2);
  writeParam(d, E('c19_0'), 200); writeParam(d, E('c19_1'), 1);
  assert.equal(d[274] | (d[275] << 8), 120);
  assert.ok(view(E('c19_0'), d).hidden);
});

test('MPX 1: the path keeps every effect once, whatever is chosen', () => {
  const d = T.demoProgram(7), own = program.params.filter((p) => p.section === 'routing');
  let s = 7; const rnd = (n) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return (s >> 8) % n; };
  for (let i = 0; i < 2000; i++) {
    const p = own[rnd(own.length)], w = view(p, d);
    if (w.hidden) continue;
    writeParam(d, w, w.options[rnd(w.options.length)][0]);
    assert.deepEqual(M.routes(d).slice(1, 7).map((x) => x.fx).sort(), [0, 1, 2, 3, 4, 5]);
    const f = Uint8Array.from(d); M.fixRoutes(f); assert.equal(hex(f), hex(d));
  }
});

test('MPX 1: loading a program, pacing, store', () => {
  assert.deepEqual(selectMessages(0, ctx()).flatMap((m) => [...m]), [0xb0, 32, 0, 0xc0, 0]);
  assert.deepEqual(selectMessages(249, ctx()).flatMap((m) => [...m]), [0xb0, 32, 2, 0xc0, 49]);
  const d = T.demoProgram(1), [m] = program.slots.store(0, 0, ctx(), d);
  assert.equal(parse(m).n, 200);
  assert.ok(gapAfter(m) > m.length * 0.32 + 45);
  assert.ok(gapAfter(M.setBytes(0, [0, 4, 1], [0])) > 715); // 0.74 s with the message itself
  assert.ok(gapAfter(M.setBytes(0, [0, 4, 1, 5], [0])) < 30);
  assert.ok(!program.slots.writable(1) && program.slots.writable(0));
});

test('MPX 1: the complete dump is read bank by bank and each entry recognised', () => {
  assert.deepEqual([...new Set(mpx1.fullDump.map((s) => s.entry))], ['User programs 201-250', 'Presets 1-200', 'System settings', 'Program maps and chains']);
  const d = T.demoProgram(2), sys = T.systemMessages(system.init(), ctx()), msgs = [M.programDump(0, 200, d), ...T.mapDumps(maps.init(), ctx())].map((m) => Uint8Array.from(m));
  assert.ok(msgs.every((m) => mpx1.recognise(m)));
  assert.deepEqual(T.libraryItems(msgs).map((x) => x.object), ['program', 'maps']);
  assert.ok(sys.every((m) => T.describe(Uint8Array.from(m)).startsWith('MPX 1')));
  assert.equal(hex(maps.fromSyx(msgs)), hex(maps.init()));
});

test('MPX 1: translator: exact at home, a reverb, delay and chorus from elsewhere', () => {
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

test('MPX 1: no preset values are shipped, only the names', async () => {
  const D = await import('../js/devices/defs/lexicon-mpx1-data.js');
  assert.equal(D.PRESET_NAMES.length, 200);
  assert.deepEqual(Object.keys(D).sort(), ['BLOCKS', 'CONTROLS', 'DECAY', 'KINDS', 'LISTS', 'PRESET_NAMES', 'SOURCES', 'SYSTEM', 'TABLES']);
});
