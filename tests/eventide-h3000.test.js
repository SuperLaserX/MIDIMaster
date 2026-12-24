// Eventide H3000 / H3000SE / H3500: messages, the never-send rules, stored forms, parameters, preset memory, demo mode, translator, pacing.
// The OS run in an emulator checks the same against the unit itself: tests/eventide-h3000-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, formatParam } from '../js/core/model/memmap.js';
import h3000 from '../js/devices/defs/eventide-h3000.js';
import se from '../js/devices/defs/eventide-h3000se.js';
import h3500 from '../js/devices/defs/eventide-h3500.js';
import * as F from '../js/devices/defs/eventide-h3000-format.js';
import { ALGORITHMS } from '../js/devices/defs/eventide-h3000-data.js';
import { TRAPS, areaOf, recordsOf, withPreset, applyNrpn, bodyOf, baseOf, gapAfter, B } from '../js/devices/defs/eventide-h3000-def.js';

const DEFS = [['h3000', h3000], ['se', se], ['h3500', h3500]];
const ctx = (o = {}) => ({ deviceId: 0, channel: 0, data: {}, names: {}, ...o });
const view = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx()) ?? {}) });
const num = (m) => (m[0][2] << 7) | m[1][2];
const ascii = (s) => [0xf0, 0x1c, 0x60, 0, 0, ...Buffer.from(s, 'latin1'), 0xf7];

test('H3000: program numbers and their identifiers', () => {
  assert.deepEqual([0, 107, 199, 200, 331, 399, 400, 424, 600, 960, 999].map(F.idOf), [0, 0x6b00, 0xc700, 0xc800, 0xc883, 0xc8c7, 0xc900, 0xc918, 0xca00, 0xcba0, 0xcbc7]);
  for (let n = 0; n < 1000; n++) assert.equal(F.numberOf(F.idOf(n)), n);
  assert.equal(F.numberOf(0xc8c8), null);
});

test('H3000: only the unit\'s own three dumps pass; anything else that writes or calls is held back', () => {
  const d = h3000._test.startOf(107), ok = F.currentDump(0, d);
  assert.equal(h3000.skipOnSend(ok), null);
  const map = h3000._test.map.init();
  for (const m of [F.mapDump(3, map), ...F.presetsDump(0, [F.FIRST, F.LAST])]) assert.equal(h3000.skipOnSend(m), null);
  const other = ok.slice(); other[other.length - 4] ^= 1; // another checksum
  const moved = Buffer.from(ok).toString('latin1').replace(':20002000', ':20012000');
  const bad = [ascii(':0100000000FF\r\n'), ascii('|FC6699\r\n'), ascii('\\FDCE35\r\n'), ascii('|FDCE35\r\n'), other, [...Buffer.from(moved, 'latin1')], [...ok.slice(0, 4), 1, ...ok.slice(5)]];
  for (const m of bad) { assert.ok(h3000.skipOnSend(m), Buffer.from(m).toString('latin1').slice(5, 40)); assert.ok(!h3000.recognise(m)); }
  assert.ok(se.skipOnSend(F.currentDump(0, h3000._test.startOf(122)))); // an algorithm the SE does not have
  assert.equal(h3000.skipOnSend([0xf0, 0x41, 0, 0xf7]), null);
});

for (const [key, def] of DEFS) {
  const T = def._test, P = T.program;
  test(`${key}: every value of every setting is kept, has a text, and sends nothing but its NRPN`, () => {
    for (const a of T.M.algs) {
      const start = T.wide(T.startOf(a));
      for (const p of P.params) {
        const w = view(p, start); if (w.hidden || p.key === 'alg') continue;
        const all = w.options ? w.options.map(([v]) => v) : [w.min, w.max, Math.round((w.min + w.max) / 2)];
        for (const v of all) {
          const d = start.slice(); writeParam(d, p, v); const got = readParam(d, p), row = ALGORITHMS[a].params.find((r) => p.key === `a${a}_${r[2]}`), s = Math.abs(row?.[9] ?? 1);
          assert.ok(Math.abs(got - v) < Math.max(s, p.key.endsWith('v') ? 2 : 1), `${a} ${p.key} ${v} ${got}`);
          const t = String(formatParam(view(p, d), got)); assert.ok(t.trim() && !/undefined|NaN/.test(t), `${a} ${p.key} ${t}`);
          const m = p.send(got, ctx(), d); if (!m) continue;
          assert.deepEqual(m.map((x) => x[1]), [99, 98, 6, 38]); const n = num(m);
          if (n >= 0x2000) assert.ok(n >= 0x2010 && n <= 0x2013); else { assert.equal(n, row[8]); assert.ok(!TRAPS[a]?.includes(n), `${a} ${n}`); }
          const back = { program: start.slice() }; applyNrpn(back, n, ((((m[2][2] << 7) | m[3][2]) << 18) >> 18)); if (row?.[9] !== -1 && !(a === 122 && n === 32)) assert.equal(readParam(back.program, p), got, `${a} ${p.key} back`);
        }
      }
    }
  });
  test(`${key}: a program there and back; stored records unpack to the same bytes`, () => {
    for (const a of T.M.algs) {
      const d = T.wide(T.startOf(a)); for (const p of P.params) { const w = view(p, d); if (w.hidden || p.key === 'alg') continue; writeParam(d, p, w.options ? w.options.at(-1)[0] : w.max); }
      P.setName(d, 'A test: 1/2');
      assert.deepEqual(P.fromSyx(P.sendAll.build(d, ctx())), d, `${a}`);
      const r = F.pack(bodyOf(d), F.idOf(3), baseOf(T.M)), u = F.unpack(r, baseOf(T.M)); u.set(d.subarray(0, 8)); assert.deepEqual(u, bodyOf(d));
      const c = T.toCommon(d); assert.ok(c.effects.reverb || c.effects.delay || c.effects.modulation); assert.deepEqual(T.fromCommon(c).data.slice(8), d.slice(8));
    }
  });
}

test('H3000: a source shows only what it uses; a new algorithm loads its start program', () => {
  const { program: P } = h3000._test, d = P.init(), by = (k) => P.params.find((p) => p.key === k);
  assert.ok(view(by('p107_0c'), d).hidden && view(by('p107_0r'), d).hidden);
  writeParam(d, by('p107_0s'), 14); writeParam(d, by('p107_0x'), 64);
  assert.equal(formatParam(view(by('p107_0x'), d), 64), 'E4');
  writeParam(d, by('p107_0s'), 48); assert.equal(readParam(d, by('p107_0x')), 0); assert.ok(view(by('p107_0c'), d).hidden);
  writeParam(d, by('alg'), 122); assert.equal(P.name(d), 'mod factory|one'); assert.deepEqual(by('alg').send(122, ctx({ channel: 2 })), [0xc2, 122]);
  assert.ok(d[B(d) + 4] <= 19);
});

test('H3000: presets - own numbers, no store before a read, one replaced and one added, no room', () => {
  const T = h3000._test, S = T.program.slots, d = T.program.init(), c = ctx({ loaded: new Set() });
  assert.ok(!T.own.includes(107) && !T.own.includes(400) && T.own.includes(424) && T.own.includes(960));
  assert.ok(!S.writable(0, c) && !S.writable(4, c)); assert.deepEqual(S.store(0, 5, c, d), []);
  c.data.presets = areaOf([F.FIRST, F.LAST]); c.loaded.add('presets'); assert.ok(S.writable(0, c));
  const m = S.store(0, 5, c, d); assert.equal(m.length, 2); assert.equal(m[0][4], 1);
  S.store(0, 7, c, d); S.store(0, 5, c, d); assert.deepEqual(recordsOf(c.data.presets).map((r) => F.numberOf((r[0] << 8) | r[1])), [5, 7]);
  assert.deepEqual(S.recall(0, 5, c).flat(), [...F.nrpn(0, 0x2005, 0).flat(), 0xc0, 5]);
  let l = [], n = 0; const heavy = d.slice(); for (const p of T.program.params) { const w = view(p, heavy); if (!w.hidden && p.key !== 'alg') writeParam(heavy, p, w.options ? w.options.at(-1)[0] : w.max); }
  for (;;) { const y = withPreset(T.M, l, T.own[n], heavy); if (!y) break; l = y; n++; } assert.ok(n > 20 && n < 100);
  c.data.presets = areaOf([F.FIRST, ...l, F.LAST]); assert.deepEqual(S.store(0, n, c, heavy), []); assert.match(S.storeQuestion(0, n, c, heavy), /no room/);
});

test('H3000: demo unit - dumps from its menu, settings, recall, the preset memory', () => {
  const T = h3000._test, u = h3000.simulate(), P = T.program;
  const area = T.presets.receive(u.panel('Dump Pre')[0]); assert.equal(recordsOf(area).length, 3);
  for (const m of P.slots.recall(0, 1, ctx())) u.handle(m); assert.equal(P.name(P.receive(u.panel('DumpEdit')[0])), 'SLOW ECHO');
  const p = P.params.find((x) => x.key.startsWith('a107_') && x.label === 'mix'); u.handle([0xc0, 107]); for (const m of p.send(33, ctx())) u.handle(m);
  assert.equal(readParam(P.receive(u.panel('DumpEdit')[0]), p), 33);
  assert.deepEqual(u.handle(ascii(':0100000000FF\r\n')), []);
  const l = T.map.init(); T.map.params[4].set(l, 960); u.handle(F.mapDump(0, l)); assert.deepEqual(T.map.receive(u.panel('Dump Map')[0]), l);
});

test('H3000: library entries, reports, pauses', () => {
  const T = h3000._test, u = h3000.simulate(), msgs = [...u.panel('Dump Pre'), ...u.panel('Dump Map'), ...u.panel('DumpEdit')];
  const items = h3000.libraryItems(msgs); assert.deepEqual(items.map((i) => i.object), ['program', 'program', 'program', 'presets', 'map', 'program']);
  assert.equal(items[3].msgs.length, 2); for (const i of items) for (const m of i.msgs) assert.equal(h3000.skipOnSend(m), null);
  assert.match(h3000.describe(msgs[0]), /user presets: 3/);
  assert.ok(gapAfter([0xc0, 5]) >= 3500 && gapAfter(msgs.at(-1)) >= 3500 && gapAfter([0xb0, 38, 0]) >= 50 && gapAfter([0xb0, 99, 0]) === 0 && gapAfter([0x90, 60, 1]) === 0);
  const r = T.fromCommon({ name: 'Hall', effects: { reverb: { type: 'Hall', seconds: 4, level: 0.4 }, delay: { ms: 300, level: 0.3 } }, extra: {} }); assert.equal(r.data[8], 107); assert.ok(r.report.dropped.length);
  for (const [e, a] of [[{ delay: { ms: 300, feedback: 0.3, level: 0.5 } }, 109], [{ modulation: { type: 'PHASER', level: 1 } }, 119], [{ chorus: { level: 1 } }, 105]]) assert.equal(T.fromCommon({ name: 'x', effects: e }).data[8], a);
});
