// Korg 01/W family: the editor against its demo unit. The units' own programs: korg-01w-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/korg-01w.js';
import pro from '../js/devices/defs/korg-01wpro.js';
import rack from '../js/devices/defs/korg-01rw.js';
import x5dr from '../js/devices/defs/korg-x5dr.js';
import r3 from '../js/devices/defs/korg-03rw.js';
import { X, SIZE, MODE } from '../js/devices/defs/korg-01w-codec.js';
import * as P from '../js/devices/defs/korg-01w-params.js';
import * as I from '../js/devices/defs/korg-01w-init.js';
import * as Q from '../js/devices/defs/korg-01w-sequence.js';
import { MULTISOUNDS, DRUM_SOUNDS, PRO_DRUMS, SHAPES, EFFECTS, FX_DEFAULTS, FX_PLACES } from '../js/devices/defs/korg-01w-data.js';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';
import { installFakeDom } from './helpers/fakedom.js';

const { M, FN } = X;
const obj = (k, d = def) => d.objects.find((o) => o.key === k);
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const same = (a, b, what = '') => { const off = Array.from(b).flatMap((v, i) => (a[i] === v ? [] : [`${i}: ${a[i]} not ${v}`])); assert.ok(a.length === b.length && !off.length, `${what} ${a.length}/${b.length} ${off.slice(0, 12).join(', ')}`); };
const ctx = { deviceId: 0, channel: 0, names: {} };

function demo(d = def) {
  Object.assign(d._unit, { mode: null, reading: 0, coming: null, last: null, api: null, kit: 0, kits: null, banks: {}, at: {}, heard: null, song: 0, member: null });
  const sim = d.simulate(); const back = []; const out = []; const store = {};
  const twist = { next: null }; // changes the next answer on its way
  const one = (raw) => { d.gapAfter(Uint8Array.from(raw)); out.push(raw); let r = sim.handle(Uint8Array.from(raw)) || []; if (twist.next && r.length) { r = twist.next(r); } back.push(...r.map((m) => X.parse(m))); return r; };
  const send = (o) => list(o).forEach(one);
  const g = { ctx, def: d, setObjectData: (k, v) => { store[k] = v; }, client: { request: async (q, { match }) => { const r = one(q).find((x) => match(null, Uint8Array.from(x))); if (!r) throw new Error('timeout'); return { raw: Uint8Array.from(r) }; } } };
  return { sim, back, out, send, twist, store, api: { g, ctx, send, setData: (v) => { store.set = v; }, toast: () => {} } };
}
async function sweep(kind, state, d = def) {
  const { sim, api, send, back } = demo(d);
  const o = obj(kind, d); const data = Uint8Array.from(await o.fetch(api));
  let n = 0;
  for (const p of o.params) {
    const v = { ...p, ...p.dynamic?.(data, ctx) };
    if (v.hidden || v.readOnly || p.name) continue;
    const { min, max } = paramRange(v); const x = v.options ? v.options.at(-1)[0] : readParam(data, p) === max ? min : max;
    if (!writeShown(data, p, x, ctx)) continue;
    send(o.sendParam(p, x, data, ctx)); n++; same(state(sim.state), data, `${kind} ${p.key}`);
  }
  assert.ok(!back.some((r) => [FN.error, FN.format].includes(r.fn)), 'nothing refused');
  return n;
}

test('identity, and the sounds of each model', () => {
  const ask = [0xf0, 0x7e, 0, 6, 1, 0xf7]; const ids = [def, pro, rack].map((d) => d.simulate().handle(ask)[0]);
  assert.deepEqual(ids.map((r) => r[8]), [1, 3, 2]);
  assert.deepEqual([def, pro, rack].map((d) => ids.map((r) => d.identity(r))), [[true, false, false], [false, true, false], [false, false, true]]);
  for (const [d, m] of [[def, 0], [pro, 4]]) { const r = [...ids[0]]; r[8] = m; assert.ok(d.identity(r)); assert.equal(d._memory.limit(), 48000); }
  assert.ok(def.identity(ids[0])); assert.equal(def._memory.limit(), 7320); assert.equal(rack._memory.limit(), 7320);
  assert.deepEqual([MULTISOUNDS, DRUM_SOUNDS, PRO_DRUMS, SHAPES, EFFECTS, FX_DEFAULTS, FX_PLACES].map((l) => l.length), [256, 119, 10, 60, 48, 48, 48]);
  const sounds = (d) => obj('program', d).params.find((p) => p.key === 'o1p0').dynamic(I.initProgram()).options.map(([v]) => v);
  assert.deepEqual([def, pro].map((d) => sounds(d).filter((v) => v < P.CARD).length), [255, 256]);
  assert.ok(def.recognise(M.programReq(0)) && !x5dr.recognise(M.programReq(0)) && !def.recognise(r3.requests[0].bytes(ctx)));
});

test('every value goes out as a change that the unit takes', async () => {
  const n = { program: await sweep('program', (s) => s.program), pro: await sweep('program', (s) => s.program, pro), combi: await sweep('combi', (s) => s.combi), kit: await sweep('kit', (s) => s.kits.slice(0, 420)), global: await sweep('global', (s) => s.global) };
  assert.deepEqual(n, { program: 109, pro: 109, combi: 105, kit: 380, global: 20 });
});

test('every byte of the records has a parameter', () => {
  for (const o of def.objects) {
    const seen = new Set(o.params.flatMap((p) => (p.offset === undefined ? [] : [p.offset])));
    if (o.key === 'program') { seen.add(13); seen.add(16); }
    const fx = { program: P.PROGRAM_FX, combi: P.COMBI_FX, song: P.SONG_FX }[o.key];
    if (fx !== undefined) { seen.add(fx + 16); seen.add(fx + 26); }
    assert.deepEqual(Array.from({ length: o.size }, (_, i) => i).filter((i) => !seen.has(i)), [], o.key);
  }
});

test('whole objects go in the play mode: in the edit mode the unit would lose their first value', async () => {
  const { sim, api, send } = demo();
  for (const [kind, play, edit] of [['program', 2, 3], ['combi', 0, 1]]) {
    const o = obj(kind); const d = Uint8Array.from(await o.fetch(api)); if (kind === 'program') d[10] = 1;
    send(o.sendAll.build(d, ctx)); same(sim.state[kind], d, kind); assert.equal(sim.state.mode, edit);
    const w = o.sendAll.build(d, ctx); assert.deepEqual([X.parse(w[0]).mode, X.parse(w[2]).mode], [play, edit]);
    sim.state.mode = edit; sim.handle(M[kind](0, d)); assert.notDeepEqual(sim.state[kind], d, 'as the unit does');
  }
  const o = obj('program'); const items = def.libraryItems([M.program(0, I.initProgram())]); send(items[0].msgs); same(sim.state.program, I.initProgram(), o.label);
});

test('a value\'s place on the display follows the effect type; OFF values; the mode brings its sound along', () => {
  const o = obj('program'); const d = I.initProgram(); P.setType(d, P.PROGRAM_FX, 1, 40); def._unit.mode = MODE.programEdit;
  const go = (key, v) => { const p = o.params.find((q) => q.key === key); writeShown(d, p, v, ctx); return list(o.sendParam(p, v, d, ctx)).map((m) => X.parse(m)).map((m) => [m.no >> 6, (m.no >> 3) & 7, m.no & 7, m.value]); };
  assert.deepEqual(go('fx2balance', 10), [[8, 4, 3, 10]]); assert.deepEqual(go('fx2balance2', 20), [[8, 4, 7, 20]]);
  assert.deepEqual(go('fxout3', 0), [[8, 5, 2, -1]]); assert.deepEqual(go('fxout3', 101), [[8, 5, 2, 0]]);
  assert.deepEqual(go('o1shape', 5), [[1, 4, 0, 5]]); assert.deepEqual(go('o1shape', -1), [[1, 4, 0, -1]]); assert.equal(d[82], 0xff);
  assert.deepEqual(go('mode', 2), [[0, 0, 0, 2]]); d[12] = 1; assert.deepEqual(go('mode', 0), [[0, 0, 0, 0], [0, 2, 0, 1]]);
  // a sound of a PCM card has no change: the program goes whole
  const p = o.params.find((q) => q.key === 'o1p0'); writeShown(d, p, P.CARD + 3, ctx); assert.deepEqual([d[12], d[13]], [3, 0x10]); assert.deepEqual(list(o.sendParam(p, 0, d, ctx)).map((m) => X.parse(m).fn), [FN.setMode, FN.program, FN.setMode]);
});

test('banks: open, store and read back; a unit that filters program changes; protect', async () => {
  const { sim, api, send, back } = demo();
  const o = obj('program');
  same(await o.slots.fetch(api, 1, 7), sim.state.programs[107], 'B07'); assert.equal(sim.state.mode, 3);
  const names = []; await o.slots.scanBank(api, 1, (i, t) => { names[i] = t; }); assert.equal(names.length, 100); assert.equal(names[7], X.text(sim.state.programs[107]));
  const d = I.initProgram(); send(o.slots.store(1, 9, ctx, d)); same(sim.state.programs[109], d, 'stored'); assert.equal(await o.slots.stored(api, 1, 9, d), true); sim.state.programs[109][5] ^= 1; assert.equal(await o.slots.stored(api, 1, 9, d), false);
  const c = I.initCombi(); send(obj('combi').slots.store(0, 3, ctx, c)); same(sim.state.combis[3], c, 'combination'); same(await obj('combi').slots.fetch(api, 1, 3), sim.state.combis[103]);
  assert.deepEqual([o.slots.slotLabel(0, 9), o.slots.slotLabel(1, 99)], ['A09', 'B99']);
  const deaf = demo(); deaf.api.send = (m) => list(m).filter((x) => (x[0] & 0xf0) !== 0xc0).forEach((x) => { def.gapAfter(Uint8Array.from(x)); deaf.sim.handle(Uint8Array.from(x)); });
  same(await o.slots.fetch(deaf.api, 1, 7), deaf.sim.state.programs[107], 'out of the whole bank'); same(deaf.sim.state.program, deaf.sim.state.programs[107], 'and in the edit buffer');
  sim.state.protect.program = true; send(o.slots.store(0, 1, ctx, d)); assert.ok(back.some((m) => m?.fn === FN.writeError));
});

test('a dump with a damaged start, and one cut short, are asked for again', async () => {
  const { sim, api, twist, out } = demo();
  let n = 0;
  twist.next = (r) => (X.parse(r[0])?.fn !== FN.combis ? r : ++n === 1 ? [Uint8Array.from([0xf0, 0x70, 0x68, 0x65, ...r[0].slice(4)])] : n === 2 ? [Uint8Array.from([...r[0].slice(0, 5000), 0xf7])] : r);
  const names = []; await obj('combi').slots.scanBank(api, 0, (i, t) => { names[i] = t; });
  assert.equal(n, 3); assert.equal(names[4], X.text(sim.state.combis[4])); assert.equal(out.filter((m) => m[4] === FN.combisReq).length, 3);
  const step = def.fullDump.find((s) => /Combinations/.test(s.label)); const good = sim.handle(M.combisReq(0))[0]; assert.ok(step.accept(good) && step.retry); assert.ok(!step.accept([0xf0, 0x70, ...good.slice(2)]) && !step.accept(Uint8Array.from([...good.slice(0, 900), 0xf7])));
});

test('a refused change goes again whole, once; panel changes and steps', async () => {
  const { sim, api, send, back } = demo();
  const o = obj('program'); const d = Uint8Array.from(await o.fetch(api)); const p = o.params.find((q) => q.key === 'o1p1');
  sim.state.mode = MODE.global; writeShown(d, p, 12, ctx); send(o.sendParam(p, 12, d, ctx)); assert.equal(back.at(-1).fn, FN.error);
  o.receive(X.frame(0, FN.error), d, ctx); same(sim.state.program, d, 'whole'); const n = back.length; o.receive(X.frame(0, FN.error), d, ctx); assert.equal(back.length, n, 'not again');
  o.receive(M.setMode(0, 3), d, ctx); const at = readParam(d, p); const no = p.no;
  const a = o.receive(M.param(0, no, at), d, ctx); const b = o.receive(Uint8Array.from([0xb0, 97, 0]), a, ctx); assert.equal(readParam(b, p), at - 1);
  assert.equal(readParam(o.receive(Uint8Array.from([0xb0, 96, 0]), b, ctx), p), at);
  assert.equal(o.receive(M.setMode(0, 2), b, ctx), null); assert.equal(o.receive(Uint8Array.from([0xb0, 96, 0]), b, ctx), null, 'in the play mode the steps choose programs');
  same(o.receive(M.program(0, sim.state.programs[8]), d, ctx), sim.state.programs[8]);
});

test('messages that a page builds and does not send change nothing', async () => {
  const { sim, api } = demo();
  const p = obj('program'); const c = obj('combi'); p.sendAll.build(p.init(), ctx); p.slots.recall(1, 3, ctx); c.slots.store(0, 3, ctx, c.init()); c.sendAll.build(c.init(), ctx);
  same(await p.fetch(api), sim.state.programs[0]); same(await c.fetch(api), sim.state.combis[0]);
  const both = await Promise.all([p.fetch(api), c.fetch(api)]); same(both[0], sim.state.program); same(both[1], sim.state.combi);
});

test('drum kits: four of them, always sent together', async () => {
  const { sim, api, send } = demo();
  const k = obj('kit'); k.target.set(2); const was = Uint8Array.from(sim.state.kits); const d = Uint8Array.from(await k.fetch(api)); same(d, was.slice(840, 1260));
  const p = k.params.find((q) => q.index === 12 && q.item === 4); writeShown(d, p, -5, ctx); send(k.sendParam(p, -5, d, ctx)); same(sim.state.kits.slice(840, 1260), d); same(sim.state.kits.slice(0, 840), was.slice(0, 840)); same(sim.state.kits.slice(1260), was.slice(1260));
  assert.deepEqual([0, 119, 120, 239, 240, 249].map(P.drumName), ['No Assign', 'Metronome2', 'PCM card C00', 'PCM card C119', 'NewTom 1', 'Quica']);
  const extra = (e) => obj('kit', e).params[0].options.some(([v]) => v === 240); assert.deepEqual([extra(def), extra(pro)], [false, true]);
});

test('songs: settings stored into a song, read first; protect and size; nothing written after a failed read', async () => {
  const { sim, api, out } = demo();
  const o = obj('song'); const d = Uint8Array.from(await o.fetch(api)); assert.equal(o.name(d), 'Demo Song');
  const p = (k) => o.params.find((q) => q.key === k); writeShown(d, p('tempo'), 100, ctx); writeShown(d, p('t0program'), 150, ctx); writeShown(d, p('t3channel'), 9, ctx); assert.deepEqual([d[33], d[77], d[3], d[77 + 33 + 10]], [100, 150, 9, 9]);
  const before = Q.splitMemory(sim.state.sequence);
  await o.actions[0].run({ ...api, data: d, form: async () => ({ n: '4' }) }); const m = Q.splitMemory(sim.state.sequence); same(m.songs[4].settings, d); assert.deepEqual(m.songs[0], before.songs[0]); assert.deepEqual(m.patterns, before.patterns);
  const n = out.length; await assert.rejects(() => o.actions[0].run({ ...api, g: { ...api.g, client: { request: async () => { throw new Error('timeout'); } } }, data: d, form: async () => ({ n: '4' }) })); assert.equal(out.length, n, 'nothing sent');
  sim.state.protect.song = true; await assert.rejects(() => def._memory.write(api, m), /Protect Seq/); sim.state.protect.song = false;
  def._unit.member = 1; m.songs[1].tracks[0] = new Uint8Array(4 * 7400); await assert.rejects(() => def._memory.write(api, m), /Too many events/);
});

test('songs and MIDI files', () => {
  const m = Q.splitMemory(def.simulate().state.sequence); same(Q.joinMemory(m), def.simulate().state.sequence);
  const r = Q.songFromSmf(Q.songToSmf(m, 0), m.songs[1]); assert.equal(r.bars, 8);
  const notes = (s, t) => [...Q.decodeList(s.tracks[t], 96)].filter((e) => e.kind === 'note'); for (const t of [0, 1, 2]) assert.deepEqual(notes(r.song, t), notes(m.songs[0], t));
  const p = Q.patternFromSmf(Q.patternToSmf(m, 0), m.patterns[1]); assert.deepEqual(p.pattern.events, m.patterns[0].events);
  // a note over a bar line is tied and comes back whole; behind the last bar it is cut
  const e = Q.encodeList([{ tick: 380, kind: 'note', note: 60, velocity: 100, length: 500 }], 0x13, 2, 96); const [x] = Q.decodeList(e, 96); assert.deepEqual([x.tick, x.length], [380, 388]);
  assert.throws(() => Q.splitMemory(Uint8Array.from(def.simulate().state.sequence).fill(255, 2920, 2922)), /damaged/);
});

test('the Songs page draws what it read, and sends it', async () => {
  const restore = installFakeDom();
  try {
    const { songsView } = await import('../js/devices/defs/korg-01w-songs-view.js');
    const { sim, api } = demo();
    api.g.error = (err) => { throw err; };
    const root = document.createElement('div'); const v = songsView(root, api.g, { name: '01/W test', memory: def._memory, unit: def._unit });
    const button = (t) => root.findAll((x) => x.tagName === 'BUTTON' && x.textContent === t)[0];
    assert.ok(button('Get from device') && !button('Send all'));
    button('Get from device').click(); await new Promise((r) => { setTimeout(r, 60); });
    assert.match(root.textContent, /Demo Song/); assert.match(root.textContent, /4\/4, 8 bars, 120 notes/);
    button('3').click(); assert.match(root.textContent, /Song 3.*Empty/s); assert.equal(def._unit.song, 3);
    assert.ok(sim.state.sequence.length); v.destroy();
  } finally { restore?.(); }
});

test('dump and library', () => {
  const { sim, send } = demo();
  const answers = def.fullDump.map((s) => { const r = sim.handle(s.bytes(ctx)); assert.ok(r && s.accept(r[0]) && s.entry, s.label); return Uint8Array.from(r[0]); });
  const items = def.libraryItems(answers); assert.equal(items.length, 1 + 5 + 200 + 200 + 11);
  const b7 = items.find((x) => x.label === 'Program B07'); sim.state.programs[107].fill(0); send(b7.msgs); same(sim.state.programs[107], b7.data);
  const c7 = items.find((x) => x.label === 'Combination B07'); sim.state.combis[107].fill(0); send(c7.msgs); same(sim.state.combis[107], c7.data);
  const [all] = sim.handle(M.allReq(0)); const other = pro.simulate(); other.handle(all); for (const k of ['kits', 'global', 'sequence']) same(other.state[k], sim.state[k], k);
  assert.equal(def.libraryItems([all]).length, items.length);
  assert.equal(def.awaitOnSend(M.setMode(0, 3)), null, 'no answer when it is in the mode already'); assert.ok(def.awaitOnSend(M.programWrite(0, 1, 1)).ok(X.frame(0, FN.written)));
});

test('translators: back exactly; to and from an X5DR and a 03R/W', () => {
  const { sim } = demo(); const st = sim.state;
  const kinds = { program: st.programs.slice(0, 12), combi: st.combis.slice(0, 6), song: Q.splitMemory(st.sequence).songs.map((s) => s.settings), kit: [st.kits.slice(0, SIZE.kit)] };
  for (const [k, all] of Object.entries(kinds)) for (const d of all) {
    const c = obj(k).toCommon(d); same(obj(k).fromCommon(c).data, d, k);
    for (const u of [x5dr, r3]) { const to = obj(k === 'song' ? 'multi' : k, u); const r = to.fromCommon(c); assert.equal(r.data.length, to.size); const b = obj(k).fromCommon(to.toCommon(r.data)); assert.equal(b.data.length, SIZE[k]); }
    const bare = structuredClone(c); delete bare.extra; assert.equal(obj(k).fromCommon(bare).data.length, SIZE[k], 'without the record');
  }
  const d = I.initProgram(); d[82] = 5; d[12] = MULTISOUNDS.indexOf('Saw'); P.setType(d, P.PROGRAM_FX, 1, 7); const r = obj('program', r3).fromCommon(obj('program').toCommon(d)); assert.match(r.report.approximated.join(' '), /Wave shaping/);
  const b = obj('program').fromCommon(obj('program', r3).toCommon(r.data)); assert.equal(b.data[12], d[12]); same(b.data.slice(P.PROGRAM_FX), d.slice(P.PROGRAM_FX), 'effects, by way of the 03R/W');
  const c = st.combis[40]; const parts = obj('combi').toCommon(c).parts; assert.deepEqual(parts.slice(0, 3).map((p) => `${p.bank}${p.program}`), [0, 1, 2].map((t) => { const n = c[P.partAt(P.LAYOUT.combi, t)]; return `${n > 99 ? 'B' : 'A'}${n % 100}`; }));
});

test('a switch counts from 0 in its change; an EXT timbre has 128 programs; a page turn takes longer', () => {
  const program = def.objects.find((o) => o.key === 'program'), combi = def.objects.find((o) => o.key === 'combi');
  const s = program.params.find((p) => p.label === 'AT Switch'); assert.deepEqual([-1, 0, 1].map((v) => s.message(v)), [0, 1, 2]); assert.deepEqual([0, 1, 2].map((v) => s.received(v)), [-1, 0, 1]);
  const d = combi.init(); const p = combi.params.find((q) => q.key === 't1program'), m = combi.params.find((q) => q.key === 't1mode');
  p.set ? p.set(d, 180) : (d[p.offset] = 180); assert.equal(p.dynamic(d, {}).options.length, 200);
  m.set(d, 2); assert.equal(d[p.offset], 127); assert.equal(p.dynamic(d, {}).options.length, 128);
  const c = (page, line) => Uint8Array.from([0xf0, 0x42, 0x30, 0x2b, 0x41, page, line, 0, 1, 0, 0xf7]); def.gapAfter(Uint8Array.from([0xf0, 0x42, 0x30, 0x2b, 0x4e, 1, 0, 0xf7]));
  assert.ok(def.gapAfter(c(0, 5)) >= 80); assert.ok(def.gapAfter(c(0, 5)) < 80); assert.ok(def.gapAfter(c(2, 4)) >= 193);
});
