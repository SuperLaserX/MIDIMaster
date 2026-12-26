// Korg 03R/W: the editor's messages against the unit's own program, run in an interpreter for its processor.
// Skips without the program or the prepared states (both stay on this computer).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import fs from 'node:fs';
import v8 from 'node:v8';
import def from '../js/devices/defs/korg-03rw.js';
import { X, SIZE, ORCH_HIT } from '../js/devices/defs/korg-03rw-codec.js';
import * as P from '../js/devices/defs/korg-03rw-params.js';
import * as F from '../js/devices/defs/korg-ai2-fx.js';
import * as I from '../js/devices/defs/korg-03rw-init.js';
import { G_PROGRAMS, MULTISOUNDS } from '../js/devices/defs/korg-03rw-data.js';
import { writeShown, paramRange, readParam } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const TOOL = 'tools/korg/ai2/o3.mjs';
const WORK = 're/korg/ai2/work/03rw';
// presets with MIDI FILTER EX on ENA; the same with a program card of two banks; with a PCM card
const STATES = ['ena', 'cd', 'pcm'];
const opt = { skip: ![TOOL, `${WORK}.bin`, ...STATES.map((s) => `${WORK}-${s}.bin`)].every((f) => fs.existsSync(f)) };
const { M, FN } = X;
const RAM = { program: [0x35c1, SIZE.program], combi: [0x34e9, SIZE.combi], multi: [0x33fc, SIZE.multi] };
const LEVELS = 0x34d9;
const ctx = { deviceId: 0, channel: 0, names: {} };
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const random = rng(36);
const pick = (a, b) => a + Math.floor(random() * (b - a + 1));
const differ = (got, want) => Array.from(want).flatMap((v, i) => (got[i] === v ? [] : [`${i}: ${got[i]} not ${v}`]));
const same = (got, want, what) => { const d = differ(got, want); assert.ok(got.length === want.length && !d.length, `${what}: ${d.length} of ${want.length} (${got.length}) bytes differ: ${d.slice(0, 20).join(', ')}`); };
const cut = (all) => { const b = all.filter((v) => v !== 0xfe); const out = []; let at = -1; b.forEach((v, i) => { if (v === 0xf0) at = i; else if (v === 0xf7 && at >= 0) { out.push(Uint8Array.from(b.slice(at, i + 1))); at = -1; } }); return out; };
const obj = (k) => def.objects.find((o) => o.key === k);
const byKey = (kind, key) => obj(kind).params.find((p) => p.key === key);

async function unit(state = 'ena') {
  const { O3 } = await import(`../${TOOL}`);
  const c = new O3(); c.load(v8.deserialize(fs.readFileSync(`${WORK}-${state}.bin`)));
  Object.assign(def._unit, { mode: null, last: null, api: null, kit: 0, kits: null, banks: { program: null, combi: null }, tracks: null, heard: null, follows: false, card: [] });
  const u = c.uart[0];
  const slow = {}; // the longest time to an answer, for each kind of message
  /** A message at MIDI speed, its answer, and the rest of the editor's own pause. */
  const say = (m) => {
    u.out.length = 0; c.receive([...m], 0); while (u.q.length) c.run(1);
    let t = 0;
    while (t < 2000 && !u.out.includes(0xf7) && m[0] === 0xf0) { c.run(1); t++; }
    const fn = m[0] === 0xf0 ? m[4].toString(16) : 'pc'; slow[fn] = Math.max(slow[fn] ?? 0, t);
    c.run(Math.max(2, def.gapAfter(Uint8Array.from(m)) - t));
    return cut(u.out.splice(0)).map((r) => X.parse(r));
  };
  const modeOf = () => request(M.modeReq(0), 60).map((r) => X.parse(r))[0].mode;
  const send = (out) => list(out).flatMap((m) => {
    const got = say(m);
    if (m[0] !== 0xf0) return got;
    if (m[4] === FN.setMode && got[0]?.fn === FN.format) { assert.equal(modeOf(), m[5], 'a mode it is in already'); return got; }
    const want = [FN.programWrite, FN.combiWrite].includes(m[4]) ? [FN.written] : [FN.ok];
    assert.deepEqual(got.map((r) => r?.fn), want, def.describe(m));
    return got;
  });
  const request = (q, quiet = 400) => cut(c.send([...q], quiet));
  const ask = (q) => { const r = request(q).map((x) => X.parse(x)).find((m) => m?.data); assert.ok(r, `no answer to ${def.describe(q)}`); return r.data; };
  const ram = (kind) => { const [a, n] = RAM[kind]; const d = c.mem.slice(a, a + n);
    // the levels of the tracks that play stand after the record; a track that is OFF keeps the number of its last program
    if (kind === 'multi') for (let t = 0; t < 16; t++) { d[30 + 11 * t] = c.mem[LEVELS + t]; if (d[39 + 11 * t] & 0x10) d[29 + 11 * t] = 0; }
    return d; };
  const g = { ctx, client: { request: async (q, { match }) => { const r = request(q, 200).find((x) => match(null, x)); if (!r) throw new Error('timeout'); return { raw: r }; } } };
  return { c, say, send, request, ask, ram, slow, api: { g, ctx, send, setData: () => {} } };
}
/** Changes p to a value it can show and sends it as the page does; the unit must hold the page's bytes afterwards. */
function changeAndCheck(kind, d, p, { send, ram }, value) {
  const view = { ...p, ...p.dynamic?.(d, ctx) };
  if (view.hidden || view.readOnly) return 0;
  const { min, max } = paramRange(view);
  const vals = view.options?.map(([v]) => v).filter((v) => !(kind === 'program' && /^o[12]p0$/.test(p.key) && v >= P.CARD));
  const v = value ?? (vals ? vals[pick(0, vals.length - 1)] : pick(min, max));
  if (!writeShown(d, p, v, ctx)) return 0;
  assert.equal(readParam(d, p), v, `${p.key} takes ${v}`);
  send(obj(kind).sendParam(p, v, d, ctx));
  const off = differ(ram(kind), d);
  assert.ok(!off.length, `${kind} ${p.key} (${p.group}, ${view.label}) = ${v}: ${off.slice(0, 20).join(', ')}`);
  return 1;
}

describe('03R/W: the unit\'s own program', opt, () => {
  test('identity', async () => {
    const { c } = await unit();
    const [id] = cut(c.send([0xf0, 0x7e, 0, 6, 1, 0xf7], 200));
    assert.ok(def.identity(id)); assert.deepEqual([...id], def.simulate().handle([0xf0, 0x7e, 0, 6, 1, 0xf7])[0], 'the demo unit says the same');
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
    x.send(obj('multi').sendAll.build(I.initMulti(), ctx)); same(x.ram('multi'), I.initMulti(), 'multi'); same(await obj('multi').fetch(x.api), I.initMulti(), 'multi read');
    x.send(M.global(0, I.initGlobal())); same(x.ask(M.globalReq(0)), I.initGlobal(), 'global');
  });

  test('the tracks after power on', async () => { const x = await unit(); same(x.ram('multi').slice(SIZE.multiFx), I.powerOnMulti().slice(SIZE.multiFx), 'tracks'); });

  test('program: every parameter, one by one, in each oscillator mode', async () => {
    const x = await unit();
    const d = I.initProgram();
    const voice = obj('program').params.filter((p) => !p.fx && !p.name && p.key !== 'mode');
    x.send(obj('program').sendAll.build(d, ctx));
    let n = 0;
    for (const mode of [1, 2, 0]) { changeAndCheck('program', d, byKey('program', 'mode'), x, mode); for (const p of voice) n += changeAndCheck('program', d, p, x); }
    assert.ok(n > 270, `${n} parameters`);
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
    for (const place of [1, 2, 0]) { changeAndCheck('program', d, byKey('program', 'fxplacement'), x, place); for (const p of fx) if (/^fx(out|level)/.test(p.key)) n += changeAndCheck('program', d, p, x); }
    assert.ok(n > 700, `${n} changes`);
  });

  test('a type or placement chosen on the unit loads the values the page loads', async () => {
    const x = await unit();
    const d = I.initProgram();
    x.send(obj('program').sendAll.build(d, ctx));
    const [type, place] = [byKey('program', 'fx1type').no, byKey('program', 'fxplacement').no];
    for (const e of [0, 1]) for (let t = 1; t < 48; t++) { if (e && t === 24) F.setType(d, P.PROGRAM_FX, 1, 24), x.send(M.program(0, (F.setType(d, P.PROGRAM_FX, 0, 0), d))); F.setType(d, P.PROGRAM_FX, e, t); x.send(M.param(0, type + e, t)); same(x.ram('program'), d, `type ${t} in effect ${e + 1}`); }
    for (const v of [0, 1, 2, 1, 0]) { F.setPlacement(d, P.PROGRAM_FX, v); x.send(M.param(0, place, v)); same(x.ram('program'), d, `placement ${v}`); }
  });

  test('Symphonic Ens. goes with the types the list offers, and no others', async () => {
    const x = await unit();
    const p = byKey('program', 'fx1type');
    for (let other = 0; other < 48; other++) {
      const d = I.initProgram();
      F.setType(d, P.PROGRAM_FX, 0, 1); F.setType(d, P.PROGRAM_FX, 1, other);
      x.send(obj('program').sendAll.build(d, ctx));
      const offered = p.dynamic(d).options.map(([t]) => t);
      for (const t of other === 24 ? Array.from({ length: 48 }, (_, i) => i) : [23, 24]) { x.send(M.param(0, p.no, t)); assert.equal(x.ram('program')[P.PROGRAM_FX] === t, offered.includes(t), `${t} beside ${other}`); }
    }
  });

  test('changes sent without a pause are all taken', async () => {
    const x = await unit();
    const d = I.initProgram();
    x.send(obj('program').sendAll.build(d, ctx));
    for (let i = 0; i < 120; i++) { const p = byKey('program', ['o1p1', 'o1p18', 'o1p19', 'peg1'][i % 4]); const v = (i * 7) % 99; writeShown(d, p, v, ctx); x.c.receive([...obj('program').sendParam(p, v, d, ctx)[0]], 0); }
    x.c.run(9000); same(x.ram('program'), d, 'after 120 changes');
  });

  test('combination and multi: every part and effect value', async () => {
    const x = await unit();
    for (const kind of ['combi', 'multi']) {
      const d = obj(kind).init();
      x.send(obj(kind).sendAll.build(d, ctx));
      let n = 0;
      for (const p of obj(kind).params) if (!p.name) n += changeAndCheck(kind, d, p, x);
      for (const [e, t] of [[1, 40], [2, 15]]) { changeAndCheck(kind, d, byKey(kind, `fx${e}type`), x, t); for (const p of obj(kind).params) if (p.group === `Effect ${e}` && !/type/.test(p.key)) n += changeAndCheck(kind, d, p, x); }
      for (const place of [2, 1]) { changeAndCheck(kind, d, byKey(kind, 'fxplacement'), x, place); for (const p of obj(kind).params) if (/^fx(out|level)/.test(p.key)) n += changeAndCheck(kind, d, p, x); }
      assert.ok(n > (kind === 'combi' ? 130 : 130), `${kind} ${n}`);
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
        const vals = { ...p, ...p.dynamic?.(d, ctx) }.options?.map(([v]) => v).filter((v) => p.item !== 1 || v <= ORCH_HIT); // sounds of a card need the card
        const { min, max } = paramRange(p);
        for (const v of vals ? [vals[0], vals.at(-1), vals[pick(0, vals.length - 1)]] : [min, max]) { if (!writeShown(d, p, v, ctx)) continue; x.send(k.sendParam(p, v, d, ctx)); same(all().slice(420 * kit, 420 * kit + 420), d, `kit ${kit + 1} ${p.key} = ${v}`); }
      }
      same(def._unit.kits, all(), 'both kits as the page keeps them');
    }
    const other = def._unit.kits.slice(0, 420);
    const mine = I.initKit(); mine[7] = ORCH_HIT; mine[7 * 59] = ORCH_HIT;
    x.send(k.sendAll.build(mine, ctx)); same(all(), Uint8Array.from([...other, ...mine]), 'whole');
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
      const before = memory(); assert.equal(before.length, 100); assert.deepEqual(names, before.map((d) => X.text(d)));
      for (const i of [3, 99, 0]) { const d = await o.slots.fetch(x.api, 0, i); same(d, before[i], `${kind} ${i}`); same(x.ram(kind), d, 'and it plays'); }
      const d = o.init(); x.send(o.slots.store(0, 42, ctx, d));
      const after = memory(); same(after[42], d, 'stored'); after.forEach((r, i) => { if (i !== 42) same(r, before[i], `${kind} ${i} stays`); });
      same(await o.slots.fetch(x.api, 0, 42), d, 'read again');
    }
    const o = obj('program');
    for (const i of [0, 64, 127, 128]) { const d = await o.slots.fetch(x.api, 1, i); assert.equal(X.text(d), G_PROGRAMS[i]); }
    same(await o.slots.fetch(x.api, 0, 5), X.slices(x.ask(M.programsReq(0)), SIZE.program)[5], 'back in bank A');
    await assert.rejects(() => o.slots.fetch(x.api, 2, 0), /No program card/);
  });

  test('a program card: both banks are opened and stored; bank A stays', async () => {
    const x = await unit('cd');
    const before = [x.ask(M.programsReq(0)), x.ask(M.combisReq(0))];
    for (const kind of ['program', 'combi']) for (const bank of [2, 3]) {
      const o = obj(kind);
      const [three, four] = [await o.slots.fetch(x.api, bank, 3), await o.slots.fetch(x.api, bank, 4)];
      const far = await o.slots.fetch(x.api, 5 - bank, 3);
      const d = o.init(); o.setName(d, `Card ${bank}`); x.send(o.slots.store(bank, 3, ctx, d));
      same(await o.slots.fetch(x.api, bank, 3), d, `${kind} ${bank}: stored`); same(await o.slots.fetch(x.api, bank, 4), four, 'its neighbour'); same(await o.slots.fetch(x.api, 5 - bank, 3), far, 'the other bank');
      assert.notDeepEqual(three, d);
    }
    same(x.ask(M.programsReq(0)), before[0], 'programs A'); same(x.ask(M.combisReq(0)), before[1], 'combinations A');
  });

  test('a store into a card bank that is not there is noticed: a card without bank D, no card', async () => {
    const { checkStored } = await import('../js/devices/generic/storecheck.js');
    for (const [state, banks] of [['cd', [true, true]], ['cd', [true, false]], ['ena', [false, false]]]) {
      const x = await unit(state);
      if (banks[0] && !banks[1]) { x.c.cards = 8; x.c.run(1500); x.c.half = true; x.c.card[5] = 1; x.c.cards = 12; x.c.run(1500); }
      for (const kind of ['program', 'combi']) {
        const o = obj(kind); await o.fetch(x.api);
        assert.deepEqual([0, 2, 3].map((b) => o.slots.writable(b)), [true, ...banks], 'the banks the page offers');
        for (const bank of [2, 3]) {
          const have = banks[bank - 2]; const before = Buffer.from(x.c.card);
          const d = o.init(); o.setName(d, `Kept ${bank}`);
          const put = () => { for (const m of o.slots.store(bank, 11, ctx, d)) { const r = x.say(m).at(-1); if ([FN.programWrite, FN.combiWrite].includes(m[4])) assert.equal(r.fn, banks[0] ? FN.written : FN.writeError, 'what the unit says'); } };
          put();
          assert.equal(await checkStored(x.api.g, { ...o, slots: { ...o.slots, stored: (_a, ...r) => o.slots.stored(x.api, ...r) } }, bank, 11, d, put), have, `${kind} ${bank}`);
          assert.equal(before.equals(Buffer.from(x.c.card)), !have, 'the card changes only when it has the bank');
        }
      }
    }
  });

  test('names of a card, read on request; what played is put back', async () => {
    const x = await unit('cd');
    for (const kind of ['program', 'combi']) {
      const o = obj(kind); const was = Uint8Array.from(await o.fetch(x.api));
      const read = async (bank) => { const names = []; await o.slots.scanBank(x.api, bank, (i, t) => { names[i] = t; }, () => names.length >= 7); return names; };
      const want = { 2: [], 3: [] };
      for (const bank of [2, 3]) for (let i = 0; i < 7; i++) { const d = o.init(); want[bank][i] = `${bank} Name ${i}`; o.setName(d, want[bank][i]); x.send(o.slots.store(bank, i, ctx, d)); }
      x.send(o.sendAll.build(was, ctx));
      for (const bank of [2, 3]) assert.deepEqual(await read(bank), want[bank]);
      same(await o.fetch(x.api), was, kind); assert.equal(o.slots.namesOnOpen(3), false); assert.equal(o.slots.namesOnOpen(0), true); assert.ok(o.slots.scanNote(3) && !o.slots.scanNote(0));
    }
  });

  test('the panel in another mode: the change goes again with the whole object', async () => {
    const x = await unit();
    for (const kind of ['program', 'combi', 'multi']) {
      const o = obj(kind); const d = o.init();
      x.send(o.sendAll.build(d, ctx)); await o.fetch(x.api);
      const known = def._unit.mode; x.say(M.setMode(0, 5)); def._unit.mode = known; // by the panel: the editor does not know
      const p = o.params.find((q) => q.no === (kind === 'program' ? 1 : P.LAYOUT[kind].step)); writeShown(d, p, kind === 'program' ? 1 : 40, ctx);
      const [r] = x.say(o.sendParam(p, 0, d, ctx)[0]); assert.equal(r.fn, FN.error);
      o.receive(X.frame(0, FN.error), d, ctx); same(x.ram(kind), d, kind);
    }
  });

  test('values changed on the panel reach the page', async () => {
    const { K } = await import(`../${TOOL}`);
    const x = await unit();
    const o = obj('program');
    x.send(o.sendAll.build(I.initProgram(), ctx));
    let d = Uint8Array.from(await o.fetch(x.api));
    let seen = 0;
    const heard = () => { const all = x.c.uart[0].out.splice(0).filter((v) => v !== 0xfe); // system exclusive and controllers
      for (let i = 0; i < all.length;) { const n = all[i] === 0xf0 ? all.indexOf(0xf7, i) - i + 1 : all[i] >= 0xc0 ? 2 : 3; const r = o.receive(Uint8Array.from(all.slice(i, i + n)), d, ctx); if (r) { d = Uint8Array.from(r); seen++; } i += n; } };
    x.c.uart[0].out.length = 0;
    for (let page = 0; page < 6; page++) {
      for (const k of [K.right, K.plus, K.plus, K.minus, K.right, K.minus, K.plus, K.plus]) { x.c.key(k); heard(); same(d, x.ram('program'), `page ${page}, key ${k}`); }
      x.c.key(K.next); heard();
    }
    assert.ok(seen > 20, `${seen} changes`);
  });

  test('complete dump, sent back from the library', async () => {
    const x = await unit();
    const answers = def.fullDump.map((s) => { const [r] = x.request(s.bytes(ctx)); assert.ok(s.accept(r), s.label); return r; });
    const y = await unit();
    y.send(obj('program').slots.store(0, 1, ctx, I.initProgram())); y.send(obj('multi').sendAll.build(I.initMulti(), ctx));
    answers.forEach((r) => y.send(r));
    def.fullDump.forEach((s, i) => same(y.request(s.bytes(ctx))[0], answers[i], s.label));
    const items = def.libraryItems(answers);
    y.send(items.find((i) => i.label === 'Program A17').msgs); same(y.request(M.programsReq(0))[0], answers[2], 'one program sent back into its place');
    y.send(items.find((i) => /Combination A?17/.test(i.label)).msgs); same(y.request(M.combisReq(0))[0], answers[3], 'one combination');
    // a program and a combination taken from the edit buffer, sent while the unit is elsewhere
    for (const [kind, frame, mode] of [['program', M.program, 5], ['combi', M.combi, 4]]) { const d = obj(kind).init(); obj(kind).setName(d, 'Alone'); y.say(M.setMode(0, mode)); y.send(def.libraryItems([frame(0, d)])[0].msgs); same(y.ram(kind), d, `${kind} alone`); }
    // all data in one message
    const [all] = x.request(M.allReq(0)); y.send(obj('program').slots.store(0, 1, ctx, I.initProgram())); y.send(all); same(y.request(M.allReq(0))[0], all, 'all data');
  });

  test('a whole object, whichever page the display is on', async () => {
    const x = await unit();
    const fx = { program: 151, combi: 112, multi: 112 };
    for (const kind of ['program', 'combi', 'multi']) for (const no of kind === 'program' ? [65, 100, fx[kind], fx[kind] + 21, fx[kind] + 32] : [15, fx[kind], fx[kind] + 21, fx[kind] + 32]) for (const t of [1, 13, 47]) {
      const o = obj(kind); const at = { program: P.PROGRAM_FX, combi: P.COMBI_FX, multi: 0 }[kind];
      const a = o.init(); if (kind === 'program') a[10] = 1; F.setType(a, at, 0, t); F.setType(a, at, 1, t);
      x.send(o.sendAll.build(a, ctx)); x.say(M.param(0, no, 1)); x.c.run(300);
      const b = o.init(); if (kind === 'program') b[10] = 2; F.setType(b, at, 0, 0); F.setType(b, at, 1, 0);
      x.send(o.sendAll.build(b, ctx)); same(x.ram(kind), b, `${kind}: after change ${no}, effect ${t}`);
      if (kind === 'program') { x.send(o.sendAll.build(a, ctx)); x.say(M.param(0, no, 1)); x.c.run(300); assert.equal(X.text(await o.slots.fetch(x.api, 1, 128)), G_PROGRAMS[128], 'a drum program opened'); }
    }
  });

  test('every sound of the lists is taken; a number after them is not', async () => {
    const x = await unit();
    const d = I.initProgram(); d[10] = 0;
    x.send(obj('program').sendAll.build(d, ctx));
    const p = byKey('program', 'o1p0'); const n = MULTISOUNDS.length;
    for (const v of [0, 127, 128, n - 1]) changeAndCheck('program', d, p, x, v);
    x.say(M.param(0, p.no, n)); assert.equal(x.ram('program')[12] | (x.ram('program')[13] << 8), n - 1);
  });

  test('sounds of a PCM card, in programs and kits', async () => {
    const x = await unit('pcm'); const { pcmCard } = await import('../tools/korg/ai2/o19.mjs'); pcmCard(x.c); x.c.run(500);
    const d = I.initProgram(); d[10] = 0;
    x.send(obj('program').sendAll.build(d, ctx));
    for (const v of [P.CARD, 5, P.CARD + 1]) changeAndCheck('program', d, byKey('program', 'o1p0'), x, v);
    const k = obj('kit'); const kit = Uint8Array.from(await k.fetch(x.api)); const p = k.params.find((q) => q.index === 4 && q.item === 1);
    for (const v of [ORCH_HIT + 1, ORCH_HIT, 3, ORCH_HIT + 2]) { writeShown(kit, p, v, ctx); x.send(k.sendParam(p, v, kit, ctx)); same(x.ask(M.kitsReq(0)).slice(0, 420), kit, `drum ${P.drumName(v)}`); }
  });

  test('times: the pauses cover what the unit takes', async () => {
    const x = await unit();
    for (const kind of ['program', 'combi', 'multi']) x.send(obj(kind).sendAll.build(obj(kind).init(), ctx));
    await obj('kit').fetch(x.api); x.send(obj('kit').sendAll.build(I.initKit(), ctx));
    x.send(x.request(M.programsReq(0))[0]); x.send(x.request(M.combisReq(0))[0]);
    x.send(obj('program').slots.store(0, 1, ctx, I.initProgram()));
    if (process.env.KORG_TIMES) console.log(x.slow);
    for (const [fn, t] of Object.entries(x.slow)) if (fn !== 'pc') assert.ok(t <= def.gapAfter(X.frame(0, parseInt(fn, 16), ...new Array(4).fill(0))), `${fn}: ${t} ms`);
  });
});

test('another maker, model or channel in the header is ignored', opt, async () => {
  const u = await unit(), d = Uint8Array.from(u.ask(M.programReq(0))); d[0] = d[0] === 65 ? 66 : 65;
  await ignoresOthers({ write: M.program(0, d), request: M.programReq(0), send: (m) => u.request(m, 300) });
});
