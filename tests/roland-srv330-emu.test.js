// The SRV-330, SDE-330 and SDX-330 editors against the units' own programs in an emulator (tools/roland/srv330): the check
// that stands in for a hardware check. Skipped without the ROM images (re/roland/330, not in git) or the tools.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { wrongHeaders } from './helpers/roland-header.js';
import srv, { _test as S } from '../js/devices/defs/roland-srv330.js';
import sde, { _test as E } from '../js/devices/defs/roland-sde330.js';
import sdx, { _test as X } from '../js/devices/defs/roland-sdx330.js';

const near = (p) => [new URL(`../${p}`, import.meta.url), new URL(`file:///Z:/MIDIMaster/${p}`)].find((u) => existsSync(u));
const TOOL = near('tools/roland/srv330/check.mjs'), LIB = near('tools/roland/srv330/lib.mjs'), ROMS = near('re/roland/330/srv.bin');
const UNITS = [['srv', srv, S], ['sde', sde, E], ['sdx', sdx, X]];
const tools = async (t) => { if (!TOOL || !LIB || !ROMS) { t.skip('ROM images or tools not present'); return null; } return { ...(await import(TOOL.href)), ...(await import(LIB.href)) }; };
const range = (n) => Array.from({ length: n }, (_, i) => i);
const play = (u, def, msgs) => { for (const m of msgs) u.midi(m, Math.max(def.minGap, def.gapAfter(m))); };
const ends = (T, d, i) => { const x = Uint8Array.from(d), alg = d[17]; for (const id of T.LISTS[alg]) { if (T.params.some((p) => p.id === id && /Target|display/.test(p.label))) continue; const [lo, hi] = T.limits(id, alg); if (hi > lo) T.put(x, id, i ? hi : lo); } return T.legal(x); };

for (const [n, def, T] of UNITS) {
  test(`${n.toUpperCase()}-330: every program and preset of the unit goes through the editor unchanged`, { timeout: 600000 }, async (t) => {
    const M = await tools(t); if (!M) return; const { u, c } = M.open(n);
    for (const i of range(c.count + (n === 'srv' ? 300 : 100))) {
      const low = u.call(...c.prog, i), at = (u.dx << 4) + low, raw = Uint8Array.from({ length: c.size }, (_, k) => u.read(at + k)), d = T.unpack(raw);
      assert.ok(d, `program ${i + 1}`); const p = T.pack(d), end = 20 + 3 * T.orderOf(d).length; assert.deepEqual([...p.slice(0, end)], [...raw.slice(0, end)], `program ${i + 1}`);
    }
  });

  test(`${n.toUpperCase()}-330: its own check takes every algorithm at both ends of every range`, { timeout: 600000 }, async (t) => {
    const M = await tools(t); if (!M) return; const { u, c } = M.open(n);
    for (const alg of range(T.ALGORITHMS.length)) for (const k of [0, 1, 2]) {
      const d = k < 2 ? ends(T, T.blank(alg), k) : T.legal(T.blank(alg)), p = T.pack(d), end = 21 + 3 * T.orderOf(d).length; u.mem.set(p, c.base); u.call(...c.valid, 0);
      assert.deepEqual([...u.mem.slice(c.base, c.base + end)], [...p.slice(0, end)], `algorithm ${alg}, ${['lowest', 'highest', 'basic'][k]} values`);
    }
  });

  test(`${n.toUpperCase()}-330: stores programs, plays them and takes live changes at the editor's pace`, { timeout: 900000 }, async (t) => {
    const M = await tools(t); if (!M) return; const { u, c } = M.open(n), ctx = {}, last = T.u.programs - 1, tried = new Set();
    for (const alg of range(T.ALGORITHMS.length)) {
      const at = alg % 2 ? 0 : 5, d = T.legal(T.blank(alg, `Own ${alg}`)); T.u.loaded?.(d, T.tools); play(u, def, T.storeMsgs(at, d, ctx)); play(u, def, [[0xc0, at]]); u.run(60);
      const now = () => { const was = u.save(), low = u.call(...c.prog, 0xffff), from = (u.dx << 4) + low; const raw = Uint8Array.from({ length: c.size }, (_, k) => u.read(from + k)); u.load(was); return T.unpack(raw); }; // the program that plays
      const same = (x) => { const y = Uint8Array.from(x); if (n === 'sde') for (const id of T.LISTS[alg]) if (/^Note/.test(T.PARAMS[id][0])) T.put(y, id, 0); return [...T.pack(y)]; }; // the SDE-330 names the notes by a tempo it can keep from a program before: the times are the same
      assert.deepEqual(same(now()), same(d), `algorithm ${alg} plays`);
      T.stateOf(ctx).live = alg; const e = Uint8Array.from(d);
      for (const p of T.params.filter((x) => x.id !== undefined && T.has(d, x.id) && !tried.has(x.id) && !/Target|display/.test(x.label))) { // each setting once, to its top, as the page does it
        tried.add(p.id);
        const [, hi] = T.limits(p.id, alg), v = p.options ? (p.dynamic(e).options || p.options).at(-1)[0] : Math.min(hi, T.PARAMS[p.id][6]); if (/imum$/.test(p.label)) continue; p.set(e, v); play(u, def, T.program.sendParam(p, v, e, ctx));
      }
      const g = T.params.find((p) => p.group === 'Control 1' && p.label === 'Target'), to = T.TARGETS[alg][3]; g.set(e, to); play(u, def, T.program.sendParam(g, to, e, ctx));
      const [lo, hi] = T.limits(to, alg), top = T.params.find((p) => p.group === 'Control 1' && p.label === 'Maximum'); if (n !== 'sde') { top.set(e, lo + Math.floor((hi - lo) / 2)); play(u, def, T.program.sendParam(top, 0, e, ctx)); }
      u.run(100); const got = now(); for (const id of T.LISTS[alg]) if (id !== to && !(n === 'sde' && (id === 156 || id === 157 || /^Note/.test(T.PARAMS[id][0])))) assert.equal(T.val(got, id), T.val(e, id), `algorithm ${alg}: live change of ${T.PARAMS[id][0]} (${id})`);
    }
    const d = T.legal(T.blank(2, 'Last')); play(u, def, T.storeMsgs(last, d, ctx)); u.uart[0].out.length = 0;
    const back = T.collect(M.ask(u, n, T.place(last), T.BYTES * 2)).program(last); assert.deepEqual([...back], [...T.unpack(T.pack(d))]);
  });

  test(`${n.toUpperCase()}-330: whole messages with a wrong header: no answer, nothing changed`, { timeout: 300000 }, async (t) => {
    const M = await tools(t); if (!M) return; const { u } = M.open(n), model = def.sysex.model, at = [def.requests[0].bytes({}), def.requests[1].bytes({})];
    const say = (m, ms = 900) => { u.uart[0].out.length = 0; u.midi(Array.from(m), ms); return M.split(u.uart[0].out); }, now = () => M.ask(u, n, 0, 8), was = now(); assert.ok(was.length > 1);
    for (const ask of at) for (const [what, m] of wrongHeaders(ask, model)) assert.deepEqual(say(m), [], `a request with ${what}`);
    const sys = def.objects.find((o) => o.key === 'system'), write = sys.sendParam(sys.params.find((p) => p.key === 'omni'), 0, new Uint8Array(sys.size), {});
    for (const [what, m] of wrongHeaders(write, model)) { say(m); assert.deepEqual(now(), was, `a write with ${what}`); }
    say(write); assert.notDeepEqual(now(), was);
    const all = T.storeMsgs(7, T.legal(T.blank(1, 'Wrong')), {}), had = M.ask(u, n, T.place(7), 1);
    for (let k = 0; k < 6; k++) { let what; for (const m of all) { const [name, bad] = wrongHeaders(m, model)[k]; what = name; u.midi(Array.from(bad), def.gapAfter(m) || 25); } u.run(1500); assert.deepEqual(M.ask(u, n, T.place(7), 1), had, `a program with ${what}`); }
  });

  test(`${n.toUpperCase()}-330: system settings and the program change map`, { timeout: 300000 }, async (t) => {
    const M = await tools(t); if (!M) return; const { u } = M.open(n), [sys] = def.objects.filter((o) => o.key === 'system');
    const d = sys.init(), P = (k) => sys.params.find((p) => p.key === k), LAST = P('pc1').options.at(-1)[0];
    [['omni', 0], ['pedal', 7], ['bypass', 1], ['contrast', 60]].forEach(([k, v]) => { d[P(k).offset] = v; }); P('pc1').set(d, LAST); P('pc2').set(d, T.u.programs); P('pc128').set(d, 5);
    play(u, def, sys.sendAll.build(d, {})); u.uart[0].out.length = 0;
    assert.deepEqual([...T.collect(M.ask(u, n, 0, 8)).system], [...d]);
    play(u, def, [sys.sendParam(P('pc3'), 9, d, {})]); u.uart[0].out.length = 0; const back = T.collect(M.ask(u, n, 0, 8)).system; assert.equal(P('pc3').get(back), 9);
  });

  test(`${n.toUpperCase()}-330: the texts of the values are those of the display`, { timeout: 600000 }, async (t) => {
    const M = await tools(t); if (!M) return; const { u, text } = M.open(n), bad = [];
    const num = (s) => (String(s).match(/\d+(\.\d+)?/g) || []).map(Number).map((x) => (/k/i.test(s) && x < 100 ? x * 1000 : x));
    for (const alg of range(T.ALGORITHMS.length)) { // some texts depend on the algorithm: each parameter once, in an algorithm that has it
      const d = T.legal(T.blank(alg)); for (const id of T.LISTS[alg]) {
        if (T.seen?.has(id)) continue; (T.seen ??= new Set()).add(id); const p = T.params.find((x) => x.id === id); if (!p || p.options || p.dynamic(d).options || !p.format || /Minimum|Maximum/.test(p.label)) continue;
        const [lo, hi] = T.limits(id, alg); for (const v of [lo, hi, Math.round((lo + hi) / 2), Math.round(lo + (hi - lo) / 3)]) { const own = text(id, v), a = num(own), b = num(p.format(v)); if (own === '!!' || !a.length) continue; if (a.length !== b.length || a.some((x, i) => Math.abs(x - b[i]) > (/k/i.test(own) ? x * 0.006 : 10 ** -(own.match(/\.(\d+)/)?.[1].length ?? 0) * (/\./.test(own) || /\./.test(p.format(v)) ? 1.01 : 0.01)))) bad.push(`${id} ${T.PARAMS[id][0]} ${v}: "${own}" / "${p.format(v)}"`); }
      }
    }
    assert.deepEqual(bad, []);
  });
}

test('SRV-330: the reflection tables', { timeout: 300000 }, async (t) => {
  const M = await tools(t); if (!M) return; const { u } = M.open('srv'), read = () => { u.uart[0].out.length = 0; return T.collect(M.ask(u, 'srv', 0x38000, 0x2000)); }, T = S;
  const was = read(); for (const k of S.more.tables) for (const i of range(k.count)) { const d = k.from(was, i); assert.ok(d, `${k.key} ${i}`); assert.deepEqual([...k.legal(d)], [...d], `${k.key} ${i}: every value in its range`); }
  for (const k of S.more.tables) { const d = k.make(3), ends = k.legal(Uint8Array.from(d)); for (const p of k.obj.params) { const v = p.max ?? p.options.at(-1)[0]; if (p.set) p.set(ends, v); else ends[p.offset] = v; } play(u, srv, k.store(1, d, {})); play(u, srv, k.store(k.count - 1, ends, {})); const c = read(); assert.deepEqual([...k.from(c, 1)], [...d]); assert.deepEqual([...k.from(c, k.count - 1)], [...ends]); assert.deepEqual([...k.from(c, 0)], [...k.from(was, 0)]); }
});
