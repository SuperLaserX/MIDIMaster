// Korg X5 family and 05R/W: the editor's messages against the units' own OS, run in an interpreter for its processor.
// Skips without the OS or the prepared states (both stay on this computer).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import fs from 'node:fs';
import v8 from 'node:v8';
import x5d from '../js/devices/defs/korg-x5d.js';
import x5dr from '../js/devices/defs/korg-x5dr.js';
import x5 from '../js/devices/defs/korg-x5.js';
import r5 from '../js/devices/defs/korg-05rw.js';
import * as X from '../js/devices/defs/korg-ai2-codec.js';
import * as P from '../js/devices/defs/korg-ai2-params.js';
import * as F from '../js/devices/defs/korg-ai2-fx.js';
import * as I from '../js/devices/defs/korg-ai2-init.js';
import { G_PROGRAMS } from '../js/devices/defs/korg-ai2-data.js';
import { writeShown, paramRange, readParam } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

// the unit of the complete check: KORG_X5=x5dr, x5, 05rw (1.1) or 05rw-june (1993.06.08) for the others
const MODEL = process.env.KORG_X5 || 'x5d';
const DEFS = { x5dr, x5d, x5, '05rw': r5 };
const R5 = MODEL.startsWith('05rw');
const def = R5 ? r5 : DEFS[MODEL];
const TOOL = 'tools/korg/ai2/x5.mjs';
const WORK = 're/korg/ai2/work/';
const STATE = { x5d: 'x5d-ena.bin', x5: 'x5-ena.bin', x5dr: 'x5dr-ena.bin', '05rw': '05rwb-ena.bin', '05rw-june': '05rw-ena.bin' };
const opt = { skip: ![TOOL, `${WORK}x5dr.bin`, ...Object.values(STATE).map((f) => WORK + f)].every((f) => fs.existsSync(f)) };
const { M, FN, SIZE } = X;
// where the OS keeps what it edits
const RAM = R5 ? { program: [0x314c, SIZE.program], combi: [0x3064, SIZE.combi], multi: [0x2f67, SIZE.multi] } : { program: [0x452d, SIZE.program], combi: [0x4445, SIZE.combi], multi: [0x4348, SIZE.multi] };
const SHIFT = MODEL === '05rw-june' ? 2 : 0;
const ctx = { deviceId: 0, channel: 0, names: {} };
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const random = rng(36);
const pick = (a, b) => a + Math.floor(random() * (b - a + 1));
const differ = (got, want) => Array.from(want).flatMap((v, i) => (got[i] === v ? [] : [`${i}: ${got[i]} not ${v}`]));
const same = (got, want, what) => { const d = differ(got, want); assert.ok(got.length === want.length && !d.length, `${what}: ${d.length} of ${want.length} bytes differ: ${d.slice(0, 20).join(', ')}`); };
const cut = (all) => { const b = all.filter((v) => v !== 0xfe); const out = []; let at = -1; b.forEach((v, i) => { if (v === 0xf0) at = i; else if (v === 0xf7 && at >= 0) { out.push(Uint8Array.from(b.slice(at, i + 1))); at = -1; } }); return out; };

async function unit(model = MODEL, d = def) {
  const { X5 } = await import(`../${TOOL}`);
  const { R5: Board } = await import('../tools/korg/ai2/r5.mjs');
  const c = model.startsWith('05rw') ? new Board({ img: STATE[model].split('-')[0] }) : new X5({ straps: { x5dr: 0xff, x5d: 0xfd, x5: 0xfc }[model] });
  c.load(v8.deserialize(fs.readFileSync(WORK + STATE[model])));
  Object.assign(d._unit, { mode: null, last: null, api: null, kit: 0, kits: null, banks: { program: null, combi: null }, tracks: null });
  const u = c.uart[0];
  /** A message at MIDI speed, its answer, and the rest of the editor's own pause. */
  const say = (m) => {
    u.out.length = 0; c.receive([...m], 0); while (u.q.length) c.run(1);
    let t = 0;
    while (t < 1000 && !u.out.includes(0xf7) && (m[0] & 0xf0) !== 0xb0) { c.run(1); t++; }
    c.run(Math.max(2, d.gapAfter(Uint8Array.from(m)) - t));
    return cut(u.out.splice(0)).map((r) => X.parse(r));
  };
  const send = (out) => list(out).flatMap((m) => {
    const got = say(m);
    const want = (m[0] & 0xf0) === 0xb0 ? [] : [FN.programWrite, FN.combiWrite].includes(m[4]) ? [FN.written] : [FN.ok];
    assert.deepEqual(got.map((r) => r?.fn), want, d.describe(m) ?? 'selection');
    return got;
  });
  const request = (q, quiet = 400) => cut(c.send([...q], quiet));
  const ask = (q) => { const r = request(q).map((x) => X.parse(x)).find((m) => m?.data); assert.ok(r, `no answer to ${d.describe(q)}`); return r.data; };
  const ram = (kind) => { const [a, n] = RAM[kind]; const d = c.mem.slice(a + SHIFT, a + SHIFT + n);
    // the 05R/W keeps the levels of its tracks after the record, and bits of its own in the filter byte
    if (R5 && kind === 'multi') for (let t = 0; t < 16; t++) { d[30 + 12 * t] = c.mem[a + SHIFT + n + t]; d[39 + 12 * t] = (d[39 + 12 * t] & 0xc1) | 0x0e; }
    return d; };
  const g = { ctx, client: { request: async (q, { match }) => { const r = request(q, 200).find((x) => match(null, x)); if (!r) throw new Error('timeout'); return { raw: r }; } } };
  return { c, say, send, request, ask, ram, api: { g, ctx, send, setData: () => {} } };
}
const obj = (k, d = def) => d.objects.find((o) => o.key === k);
/** Changes p to a value it can show and sends it as the page does; the unit must hold the page's bytes afterwards. */
function changeAndCheck(kind, d, p, { send, ram }, value) {
  const view = { ...p, ...p.dynamic?.(d, ctx) };
  if (view.hidden || view.readOnly) return 0;
  const { min, max } = paramRange(view);
  const vals = view.options?.map(([v]) => v);
  const v = value ?? (vals ? vals[pick(0, vals.length - 1)] : pick(min, max));
  if (!writeShown(d, p, v, ctx)) return 0;
  assert.equal(readParam(d, p), v, `${p.key} takes ${v}`);
  send(obj(kind).sendParam(p, v, d, ctx));
  const off = differ(ram(kind), d);
  assert.ok(!off.length, `${kind} ${p.key} (${p.group}, ${view.label}) = ${v}: ${off.slice(0, 20).join(', ')}`);
  return 1;
}
const byKey = (kind, key) => obj(kind).params.find((p) => p.key === key);

describe(`${MODEL}: the unit's own OS`, opt, () => {
  test('which unit answers', async () => {
    for (const [model, d] of Object.entries(DEFS)) {
      const { c } = await unit(model, d);
      const [id] = cut(c.send([0xf0, 0x7e, 0, 6, 1, 0xf7], 200));
      assert.deepEqual(Object.values(DEFS).map((y) => y.identity(id)), Object.values(DEFS).map((y) => y === d), model);
      assert.deepEqual([...id].slice(0, 13), d.simulate().handle([0xf0, 0x7e, 0, 6, 1, 0xf7])[0].slice(0, 13), `${model}: the demo unit says the same`);
    }
  });

  test('messages built and not sent: the next read and change still go to the program', async () => {
    const x = await unit();
    const p = obj('program'); const c = obj('combi');
    const d = await p.fetch(x.api); await c.fetch(x.api);
    p.sendAll.build(d, ctx); p.slots.recall(0, 3, ctx);
    const was = x.ram('combi'); const q = p.params.find((y) => y.no === 30); const v = readParam(d, q) === 7 ? 8 : 7;
    writeShown(d, q, v, ctx); x.send(p.sendParam(q, v, d, ctx)); same(x.ram('program'), d, 'program'); same(x.ram('combi'), was, 'combination');
    await c.fetch(x.api); p.sendAll.build(d, ctx); same(await p.fetch(x.api), d, 'read');
  });

  test('starting data comes back as sent', async () => {
    const x = await unit();
    x.send(obj('program').sendAll.build(I.initProgram(), ctx)); same(x.ask(M.programReq(0)), I.initProgram(), 'program');
    x.send(obj('combi').sendAll.build(I.initCombi(), ctx)); same(x.ask(M.combiReq(0)), I.initCombi(), 'combination');
    x.send(obj('multi').sendAll.build(I.initMulti(), ctx)); same(await obj('multi').fetch(x.api), I.initMulti(), 'multi');
    x.send(M.global(0, I.initGlobal())); const g = x.ask(M.globalReq(0)); if (R5) { assert.equal(g[26], MODEL === '05rw' ? 11 : 7); g[26] = 0; } same(g, I.initGlobal(), 'global'); // the 05R/W: its OS number
  });

  test('program: every parameter, one by one, in each oscillator mode', async () => {
    const x = await unit();
    const d = I.initProgram();
    const voice = obj('program').params.filter((p) => !p.fx && !p.name && p.key !== 'mode');
    x.send(obj('program').sendAll.build(d, ctx));
    let n = 0;
    for (const mode of [1, 2, 0]) { changeAndCheck('program', d, byKey('program', 'mode'), x, mode); for (const p of voice) n += changeAndCheck('program', d, p, x); }
    assert.ok(n > 290, `${n} parameters`);
  });

  test('effects: every type with every value, both places, placements and outputs', async () => {
    const x = await unit();
    const d = I.initProgram();
    x.send(obj('program').sendAll.build(d, ctx));
    const fx = obj('program').params.filter((p) => p.fx);
    let n = 0;
    for (let type = 0; type < 48; type++) for (const e of [1, 2]) {
      const t = e === 1 ? type : 47 - type;
      changeAndCheck('program', d, byKey('program', `fx${e}type`), x, t);
      for (const p of fx) if (p.group === `Effect ${e}` && !/type/.test(p.key)) n += changeAndCheck('program', d, p, x);
    }
    for (const place of [1, 3, 2, 0]) { changeAndCheck('program', d, byKey('program', 'fxplacement'), x, place); for (const p of fx) if (/^fx(out|level)/.test(p.key)) n += changeAndCheck('program', d, p, x); }
    assert.ok(n > 700, `${n} changes`);
  });

  test('a type or placement chosen on the unit loads the values the page loads', async () => {
    const x = await unit();
    const d = I.initProgram();
    x.send(obj('program').sendAll.build(d, ctx));
    for (const e of [0, 1]) for (let t = 1; t < 48; t++) { if (e && t === 24) F.setType(d, P.PROGRAM_FX, 1, 24), x.send(M.program(0, (F.setType(d, P.PROGRAM_FX, 0, 0), d))); F.setType(d, P.PROGRAM_FX, e, t); x.send(M.param(0, 155 + e, t)); same(x.ram('program'), d, `type ${t} in effect ${e + 1}`); }
    for (const v of [3, 0, 1, 2, 3, 1]) { F.setPlacement(d, P.PROGRAM_FX, v); x.send(M.param(0, 165, v)); same(x.ram('program'), d, `placement ${v}`); }
  });

  test('Symphonic Ens. goes with the types the list offers, and no others', async () => {
    const x = await unit();
    const p = byKey('program', 'fx1type');
    for (let other = 0; other < 48; other++) {
      const d = I.initProgram();
      F.setType(d, P.PROGRAM_FX, 0, 1); F.setType(d, P.PROGRAM_FX, 1, other);
      x.send(obj('program').sendAll.build(d, ctx));
      const offered = p.dynamic(d).options.map(([t]) => t);
      for (const t of other === 24 ? Array.from({ length: 48 }, (_, i) => i) : [23, 24]) { x.send(M.param(0, 155, t)); assert.equal(x.ram('program')[P.PROGRAM_FX] === t, offered.includes(t), `${t} beside ${other}`); }
    }
  });

  test('changes sent without a pause are all taken', async () => {
    const x = await unit();
    const d = I.initProgram();
    x.send(obj('program').sendAll.build(d, ctx));
    x.c.receive([...M.program(0, d)], 0);
    for (let i = 0; i < 120; i++) { const p = byKey('program', ['o1p1', 'o1p18', 'o1p19', 'peg1'][i % 4]); const v = (i * 7) % 99; writeShown(d, p, v, ctx); x.c.receive([...obj('program').sendParam(p, v, d, ctx)[0]], 0); }
    x.c.run(6000); same(x.ram('program'), d, 'after 120 changes');
  });

  test('combination and multi: every part and effect value', async () => {
    const x = await unit();
    for (const kind of ['combi', 'multi']) {
      const d = obj(kind).init();
      x.send(obj(kind).sendAll.build(d, ctx));
      let n = 0;
      for (const p of obj(kind).params) if (!p.name) n += changeAndCheck(kind, d, p, x);
      for (const [e, t] of [[1, 40], [2, 15]]) { changeAndCheck(kind, d, byKey(kind, `fx${e}type`), x, t); for (const p of obj(kind).params) if (p.group === `Effect ${e}` && !/type/.test(p.key)) n += changeAndCheck(kind, d, p, x); }
      for (const place of [3, 1]) { changeAndCheck(kind, d, byKey(kind, 'fxplacement'), x, place); for (const p of obj(kind).params) if (/^fx(out|level)/.test(p.key)) n += changeAndCheck(kind, d, p, x); }
      assert.ok(n > (kind === 'combi' ? 140 : R5 ? 170 : 250), `${kind} ${n}`);
    }
  });

  test('drum kits: every value of drums in both kits, whole kits', async () => {
    const x = await unit();
    const k = obj('kit');
    const all = () => x.ask(M.kitsReq(0));
    for (const kit of [0, 1]) {
      k.target.set(kit);
      const d = await k.fetch(x.api);
      for (const i of [0, 7, 31, 59]) for (const p of k.params) if (p.index === i) {
        const vals = { ...p, ...p.dynamic?.(d, ctx) }.options?.map(([v]) => v);
        const { min, max } = paramRange(p);
        for (const v of vals ? [vals[0], vals.at(-1), vals[pick(0, vals.length - 1)]] : [min, max]) { if (!writeShown(d, p, v, ctx)) continue; x.send(k.sendParam(p, v, d, ctx)); same(all().slice(420 * kit, 420 * kit + 420), d, `kit ${kit + 1} ${p.key} = ${v}`); }
      }
      same(def._unit.kits, all(), 'both kits as the page keeps them');
    }
    const other = def._unit.kits.slice(0, 420);
    x.send(k.sendAll.build(I.initKit(), ctx)); same(all(), Uint8Array.from([...other, ...I.initKit()]), 'whole');
  });

  test('global settings: every value', async () => {
    const x = await unit();
    const d = await obj('global').fetch(x.api);
    for (const p of obj('global').params) { if (p.hidden) continue; const { min, max } = paramRange(p); for (const v of p.options ? p.options.map(([o]) => o) : [min, max]) { if (!writeShown(d, p, v, ctx)) continue; x.send(obj('global').sendParam(p, v, d, ctx)); same(x.ask(M.globalReq(0)), d, `${p.label} = ${v}`); } }
  });

  test('places: read, opened, stored; the fixed bank', async () => {
    const x = await unit();
    for (const [kind, bank] of [['program', M.programsReq], ['combi', M.combisReq]]) {
      const o = obj(kind);
      const memory = () => X.slices(x.ask(bank(0)), SIZE[kind]);
      const names = []; await o.slots.scanBank(x.api, 0, (i, t) => { names[i] = t; });
      const before = memory(); assert.deepEqual(names, before.map((d) => X.text(d)));
      for (const i of [3, 99, 0]) { const d = await o.slots.fetch(x.api, 0, i); same(d, before[i], `${kind} ${i}`); same(x.ram(kind), d, 'and it plays'); }
      const d = o.init(); x.send(o.slots.store(0, 42, ctx, d));
      const after = memory(); same(after[42], d, 'stored'); after.forEach((r, i) => { if (i !== 42) same(r, before[i], `${kind} ${i} stays`); });
      same(await o.slots.fetch(x.api, 0, 42), d, 'read again');
    }
    const o = obj('program');
    for (const i of [0, 64, 127, 128, 130, 135]) { const d = await o.slots.fetch(x.api, 1, i); assert.equal(X.text(d), G_PROGRAMS[i]); }
    same(await o.slots.fetch(x.api, 0, 5), X.slices(x.ask(M.programsReq(0)), SIZE.program)[5], 'back in bank A');
  });

  test('the panel in another mode: the change goes again with the whole object', async () => {
    const x = await unit();
    for (const kind of ['program', 'combi', 'multi']) {
      const o = obj(kind); const d = o.init();
      x.send(o.sendAll.build(d, ctx)); await o.fetch(x.api);
      const known = def._unit.mode; x.say(M.setMode(0, 5)); def._unit.mode = known; // by the panel: the editor does not know
      const p = o.params.find((q) => q.no === (kind === 'program' ? 1 : 24)); writeShown(d, p, kind === 'program' ? 1 : 40, ctx);
      const [r] = x.say(o.sendParam(p, 0, d, ctx)[0]); assert.equal(r.fn, FN.error);
      o.receive(X.frame(0, FN.error), d, ctx); same(x.ram(kind), d, kind);
    }
  });

  test('complete dump, sent back from the library', async () => {
    const x = await unit();
    const answers = def.fullDump.map((s) => { const [r] = x.request(s.bytes(ctx)); assert.ok(s.accept(r), s.label); return r; });
    const y = await unit();
    y.send(obj('program').slots.store(0, 1, ctx, I.initProgram())); y.send(obj('multi').sendAll.build(I.initMulti(), ctx));
    answers.forEach((r) => y.send(r));
    def.fullDump.forEach((s, i) => same(y.request(s.bytes(ctx))[0], answers[i], s.label));
    const item = def.libraryItems(answers).find((i) => i.label === 'Program A17');
    y.send(item.msgs); same(y.request(M.programsReq(0))[0], answers[2], 'one program sent back into its place');
  });

  test('a whole object, whichever page the display is on', async () => {
    const x = await unit();
    const pages = { program: [133, 154, 176, 187], combi: [15, 135, 157, 168], multi: [15, 143, 165, 176] };
    for (const kind of ['program', 'combi', 'multi']) for (const no of pages[kind]) for (const t of [1, 13, 47]) {
      const o = obj(kind); const at = { program: P.PROGRAM_FX, combi: P.COMBI_FX, multi: 0 }[kind];
      const a = o.init(); if (kind === 'program') a[10] = 1; F.setType(a, at, 0, t); F.setType(a, at, 1, t);
      x.send(o.sendAll.build(a, ctx)); x.say(M.param(0, no, 1)); x.c.run(300);
      const b = o.init(); if (kind === 'program') b[10] = 2; F.setType(b, at, 0, 0); F.setType(b, at, 1, 0);
      x.send(o.sendAll.build(b, ctx)); same(x.ram(kind), b, `${kind}: after change ${no}, effect ${t}`);
      if (kind === 'program') { x.send(o.sendAll.build(a, ctx)); x.say(M.param(0, no, 1)); x.c.run(300); assert.equal(X.text(await o.slots.fetch(x.api, 1, 128)), G_PROGRAMS[128], 'a drum program opened'); }
    }
  });

  test('drum sounds beyond the list: the unit counts on from the first; files get the nearest sound before they are sent', async () => {
    const x = await unit();
    const n = byKey('kit', 'k0i1').options.length - 1;
    const both = Uint8Array.from([...I.initKit(), ...I.initKit()]); both[0] = n; both[7] = n + 1; both[14] = n + 3;
    x.send(M.kits(0, both)); const d = x.ask(M.kitsReq(0)); assert.deepEqual([d[0], d[7], d[14]], [n, 1, 3]);
    const sim = def.simulate(); sim.handle(M.kits(0, both)); same(sim.state.kits, d, 'the demo unit does the same');
    const [item] = def.libraryItems([M.kits(0, both)]); x.send(item.msgs); same(x.ask(M.kitsReq(0)), X.parse(item.msgs[0]).data.slice(0, 840), 'the library');
  });

  test('every sound of the lists is taken; a number after them is not', async () => {
    const x = await unit();
    const d = I.initProgram(); d[10] = 0;
    x.send(obj('program').sendAll.build(d, ctx));
    const p = byKey('program', 'o1p0'); const n = p.dynamic(d, ctx).options.length;
    for (const v of [0, 163, 339, n - 1]) changeAndCheck('program', d, p, x, v);
    x.say(M.param(0, 24, n)); assert.equal(x.ram('program')[12] | (x.ram('program')[13] << 8), n - 1);
  });
});

test('another maker, model or channel in the header is ignored', opt, async () => {
  const u = await unit(), d = Uint8Array.from(u.ask(M.programReq(0))); d[0] = d[0] === 65 ? 66 : 65;
  await ignoresOthers({ write: M.program(0, d), request: M.programReq(0), send: (m) => u.request(m, 300) });
});
