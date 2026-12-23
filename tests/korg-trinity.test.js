// Korg Trinity: programs, Solo and MOSS programs, songs, disk files, the demo unit, the library and the translators. What it shares
// with the TR-Rack: korg-trrack.test.js. The unit's own programs: korg-trinity-emu.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/korg-trinity.js';
import rack from '../js/devices/defs/korg-trrack.js';
import * as X from '../js/devices/defs/korg-trinity-codec.js';
import * as P from '../js/devices/defs/korg-trinity-params.js';
import * as F from '../js/devices/defs/korg-trinity-fx.js';
import * as I from '../js/devices/defs/korg-trinity-init.js';
import * as S from '../js/devices/defs/korg-trinity-song.js';
import { VOICE, VOICES } from '../js/devices/defs/korg-trinity-voice.js';
import { readPcg } from '../js/devices/defs/korg-trinity-files.js';
import { formatParam, readParam, writeShown, paramRange, byteLength } from '../js/core/model/memmap.js';

const { M, FN, SIZE } = X;
const obj = (k, d = def) => d.objects.find((o) => o.key === k);
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const same = (a, b, what = '') => { const off = Array.from(b).flatMap((v, i) => (a[i] === v ? [] : [`${i}: ${a[i]} not ${v}`])); assert.ok(a.length === b.length && !off.length, `${what} ${a.length}/${b.length} ${off.slice(0, 12).join(', ')}`); };
const param = (k, key) => obj(k).params.find((p) => p.key === key);
const ctx = { deviceId: 0, channel: 0, names: {} };
const KINDS = ['program', 'solo', 'moss', 'combi', 'song', 'kit', 'global'];

function demo(option = 'moss') {
  Object.assign(def._unit, { mode: null, program: null, last: null, api: null, kit: 0, song: 0, check: null });
  X.option.letter = null;
  const sim = def.simulate();
  if (option !== 'moss') { sim.state.option = option; sim.state.voices = sim.state.voices.map(() => VOICES[option].init()); }
  const back = []; const said = []; const pages = {};
  const send = (raw) => { const r = sim.handle(Uint8Array.from(raw)) || []; back.push(...r.map((m) => X.parse(m))); return r; };
  const g = { ctx, setObjectData: (k, d) => { pages[k] = d; }, client: { request: async (bytes, { match }) => { const r = send(bytes).find((x) => match(null, Uint8Array.from(x))); if (!r) throw new Error('timeout'); return { raw: Uint8Array.from(r) }; } } };
  return { sim, back, said, pages, send: (o) => list(o).forEach(send), api: { g, ctx, send: (o) => list(o).forEach(send), setData: () => {}, toast: (t) => said.push(t) } };
}

test('every byte has a parameter, every value a text; starting data is inside the ranges', () => {
  assert.deepEqual(def.objects.map((o) => o.key), KINDS);
  for (const kind of KINDS) {
    const { params, size, init } = obj(kind);
    const d = init();
    assert.equal(d.length, size, kind);
    assert.equal(new Set(params.map((p) => p.key)).size, params.length, kind);
    const covered = new Uint8Array(size);
    for (const p of params) if (!p.fx && !p.fxHead) for (let i = 0; i < byteLength(p); i++) covered[p.offset + i] = 1;
    const slots = { program: [[P.PROGRAM_FX, 4 * F.SLOT], [P.PROGRAM_MASTER, 40]], solo: [[VOICE.fx, 106]], moss: [[VOICE.fx, 106]] }[kind] ?? (P.LAYOUT[kind] ? [[P.LAYOUT[kind].at + P.POOL, 8 * F.SLOT], [P.LAYOUT[kind].at + P.SHARED_MASTER, 40]] : []);
    for (const [at, n] of slots) covered.fill(1, at, at + n);
    // a song's event lists and 64 records the unit shows on no page travel with it
    const kept = kind === 'song' ? (i) => i >= 540 : () => false;
    assert.deepEqual(Array.from(covered).flatMap((v, i) => (v || kept(i) ? [] : [i])), [], `${kind}: bytes without a parameter`);
    for (const p of params) {
      const q = { ...p, ...(p.dynamic?.(d, ctx) ?? {}) };
      if (q.hidden || p.hidden || p.name) continue;
      const { min, max } = paramRange(q);
      const v = readParam(d, p);
      assert.ok(v >= min && v <= max, `${kind} ${p.key} ${v} in ${min}..${max}`);
      for (const x of q.options ? q.options.map(([o]) => o) : [min, max, Math.round((min + max) / 2)]) { const t = formatParam(q, x); assert.ok(t && !/undefined|NaN/.test(t), `${kind} ${p.key} ${x}: ${t}`); }
    }
  }
});

test('Solo and MOSS: only the chosen oscillator types show; another type brings its own values', () => {
  for (const kind of ['solo', 'moss']) {
    const V = VOICES[kind];
    const type = V.params.find((p) => p.relayout && p.owns);
    let least = 1e9; let most = 0;
    for (const [v] of type.options) {
      const d = V.init();
      writeShown(d, type, v, ctx); assert.equal(readParam(d, type), v);
      const shown = V.params.filter((p) => !p.hidden && !p.dynamic?.(d, ctx)?.hidden);
      least = Math.min(least, shown.length); most = Math.max(most, shown.length);
      const two = V.plan(d)[1] !== null;
      assert.equal(shown.some((p) => p.section === 'osc2'), two, `${kind} type ${v}`);
      for (const p of shown) { const q = { ...p, ...p.dynamic?.(d, ctx) }; const r = paramRange(q); const x = readParam(d, p); assert.ok(x >= r.min && x <= r.max, `${kind} type ${v} ${p.key} ${x}`); }
    }
    assert.ok(most > least && most < V.params.length, `${kind} ${least}-${most} of ${V.params.length}`);
  }
});

test('programs of every kind: read, change, open, store', async () => {
  for (const kind of ['program', 'solo', 'moss']) {
    const { sim, api, send, back } = demo(kind === 'solo' ? 'solo' : 'moss');
    const o = obj(kind);
    const bank = kind === 'program' ? 2 : X.OPTION_BANK;
    const d = await o.slots.fetch(api, bank, 7);
    const now = () => (kind === 'program' ? sim.state.program : sim.state.voice);
    assert.equal(sim.state.kind, kind); same(now(), d);
    same(await o.fetch(api), d);
    let n = 0;
    for (const p of o.params) {
      const v = { ...p, ...p.dynamic?.(d, ctx) };
      if (v.hidden || v.readOnly || p.name) continue;
      const { min, max } = paramRange(v);
      const x = v.options ? v.options.at(-1)[0] : readParam(d, p) === max ? min : max;
      if (!writeShown(d, p, x, ctx)) continue;
      send(o.sendParam(p, x, d, ctx)); n++;
      same(now(), d, `${kind} ${p.key} = ${x}`);
    }
    assert.ok(n > 150, `${kind} ${n}`); assert.ok(back.every((m) => m.fn !== FN.error), 'nothing refused');
    const was = Uint8Array.from(d); o.nameField.set(d, 'Hello'); send(o.nameField.send(d, ctx, was));
    send(o.slots.store(bank, 5, ctx, d)); assert.equal(await o.slots.fetchName(api, bank, 5), 'Hello');
    const names = []; await o.slots.scanBank(api, bank, (i, t) => { names[i] = t; }); assert.equal(names.length, 128); assert.equal(names[5], 'Hello');
    same(o.fromSyx([Uint8Array.from(o.toSyx(d, ctx))]), d);
    for (const other of ['program', 'solo', 'moss']) if (other !== kind) assert.equal(obj(other).fromSyx([Uint8Array.from(o.toSyx(d, ctx))]), null, `${kind} is no ${other}`);
  }
});

test('a current program of another kind goes to its own page; missing options are said', async () => {
  const { sim, api, pages } = demo();
  for (const m of X.select(0, 4, 3)) sim.handle(m);
  await assert.rejects(obj('program').fetch(api), /MOSS program page/);
  same(pages.moss, sim.state.voices[3]);
  await assert.rejects(obj('program').slots.fetch(api, 5, 0), /no such bank/);
  // a change of this page afterwards puts the whole program first
  const p = param('program', 'amp1_0'); const d = I.initProgram();
  const out = list(obj('program').sendParam(p, 1, d, ctx)); assert.deepEqual(out.map((m) => X.parse(m)?.fn ?? m[0]), [FN.setMode, 0xb0, 0xb0, 0xc0, FN.programReq, FN.program, FN.setMode]);
  out.forEach(sim.handle); assert.equal(sim.state.kind, 'program'); same(sim.state.program, d);
  // the answer to the question behind the selection never replaces the page
  assert.equal(obj('program').receive(M.program(0, sim.state.programs[0]), d, ctx), null); assert.equal(def._unit.program, 'program');
});

test('a MOSS bank is never read or written as Solo programs', async () => {
  const { sim, api, send } = demo();
  X.option.letter = null;
  await assert.rejects(obj('solo').slots.fetch(api, 4, 2), /holds MOSS programs/);
  await assert.rejects(obj('solo').slots.scanBank(api, 4, () => assert.fail('no names')), /MOSS/);
  const was = sim.state.voices[2]; send(obj('solo').slots.store(4, 2, ctx, VOICES.solo.init())); assert.equal(sim.state.voices[2], was);
  send(obj('moss').slots.store(4, 2, ctx, VOICES.moss.init())); assert.notEqual(sim.state.voices[2], was);
});

test('songs: the page, the store, what stays', async () => {
  const { sim, api, said, send } = demo();
  const o = obj('song');
  const before = S.readMemory(sim.state.songs);
  assert.deepEqual(before.map((s) => S.songText(s.data)), ['Demo Song', 'Ballad', 'Night Drive']);
  // events of a song stay when its settings are stored
  before[1].data = Uint8Array.from([...before[1].data, 1, 2, 3, 4]); send(M.multi(0, S.writeMemory(before)));
  const d = await o.slots.fetch(api, 0, 1); assert.equal(def._unit.song, 1);
  assert.equal(o.name(d), 'Ballad');
  for (const [key, v] of [['tempo', 99], ['t3Status', 0], ['t15program', 4 * 128 + 9], ['t2Mute', 1], ['chain', 1], ['next', 2]]) assert.ok(writeShown(d, param('song', key), v, ctx), key);
  assert.ok(o.multi.on(3, d));
  o.nameField[3].set(d, 'Strings');
  const store = o.actions.find((a) => /^Store/.test(a.label));
  await store.run({ ...api, data: d, form: async () => ({ n: '1' }) });
  let now = S.readMemory(sim.state.songs);
  assert.equal(now.length, 3); same(now[1].data.slice(0, SIZE.song), d); same(now[1].data.slice(-4), [1, 2, 3, 4]); same(now[0].data, before[0].data); same(now[2].data, before[2].data);
  await store.run({ ...api, data: d, form: async () => ({ n: '12' }) });
  now = S.readMemory(sim.state.songs); assert.deepEqual(now.map((s) => s.n), [0, 1, 2, 12]); same(now[3].data.slice(0, 540), d.slice(0, 540));
  const names = []; await o.slots.scanBank(api, 0, (i, t) => { names[i] = t; }); assert.deepEqual([names[12], names[13], names.length], ['Ballad', '', 20]);
  await o.slots.fetch(api, 0, 5); assert.match(said.at(-1), /S05 is empty/);
  // nothing is written when the read fails or the unit refuses
  const kept = sim.state.songs; const request = api.g.client.request;
  api.g.client.request = async () => { throw new Error('timeout'); };
  await assert.rejects(store.run({ ...api, data: d, form: async () => ({ n: '1' }) }), /timeout/); assert.equal(sim.state.songs, kept);
  api.g.client.request = request; sim.state.protect = 4;
  await assert.rejects(store.run({ ...api, data: d, form: async () => ({ n: '1' }) }), /Protect Song/);
});

test('disk files: .SNG both ways, .PCG read', async () => {
  const songs = S.readMemory(demo().sim.state.songs);
  const file = S.writeSng(songs); const back = S.readSng(file);
  assert.deepEqual(back.map((s) => s.n), songs.map((s) => s.n)); back.forEach((s, i) => same(s.data, songs[i].data));
  assert.equal(readPcg(file), null); assert.equal(S.readSng(new Uint8Array(500)), null);
  // a PCG with one bank of MOSS programs and the drum kits, as the unit lays it out
  const { moss } = VOICES; const one = moss.init(); const size = 2 + 128 * SIZE.moss; const kits = 2 + 12 * SIZE.kit;
  const pcg = new Uint8Array(80 + size + kits); const v = new DataView(pcg.buffer);
  pcg.set([...'KORG;'].map((c) => c.charCodeAt(0))); v.setUint32(24, 80); pcg.fill(255, 32, 80);
  [[3, 12, kits], [5, 1, size]].forEach(([id, n, bytes], i) => { v.setUint16(32 + 8 * i, id); v.setUint16(34 + 8 * i, n); v.setUint32(36 + 8 * i, bytes); });
  pcg.set(I.initKit(), 82 + SIZE.kit); pcg.set(one, 80 + kits + 2 + 9 * SIZE.moss);
  const items = readPcg(pcg); assert.equal(items.length, 12 + 128); same(items[1].data, I.initKit()); same(items[12 + 9].data, one);
  assert.equal(def.files.length, 2); assert.ok(def.files[0].identify(pcg, 'A.PCG')); assert.ok(!def.files[1].identify(pcg, 'A.PCG')); assert.equal(def.readFile('A.PCG', pcg).length, 140);
});

test('complete dump, all data, library items; an option that is missing is no error', () => {
  for (const option of ['moss', 'solo']) {
    const { sim } = demo(option);
    for (const s of def.fullDump) {
      const raw = Uint8Array.from(sim.handle(s.bytes(ctx))[0]);
      assert.ok(s.accept(raw), s.label);
      const items = def.libraryItems([raw]);
      for (const i of items) if (i.object) assert.equal(i.data.length, obj(i.object).size, `${s.label} ${i.label}`);
      if (/S\/M/.test(s.entry)) { assert.equal(items.length, 128); assert.equal(items[4].object, option); assert.match(items[4].label, option === 'moss' ? /M004/ : /S004/); assert.equal(def.libraryItems(items[4].msgs)[0].object, option); }
      for (const m of items.find((i) => i.msgs.length).msgs) assert.equal(X.parse(sim.handle(m)[0]).fn, FN.ok);
    }
    const all = Uint8Array.from(sim.handle(M.allReq(0))[0]);
    const items = def.libraryItems([all]);
    assert.equal(items.length, 1 + 24 + 512 + 512 + 128 + 1 + 3); assert.equal(items.at(-1).name, 'Night Drive'); same(items[1 + 24 + 1024 + 7].data, sim.state.voices[7]);
  }
  assert.equal(new Set(def.fullDump.map((s) => s.entry)).size, def.fullDump.length, 'an entry a bank');
  assert.deepEqual(def.fullDump.filter((s) => s.silentOk).map((s) => s.entry), ['Programs C', 'Programs D', 'Programs S/M', 'Combinations C', 'Combinations D']);
  assert.ok(def.fullDump.find((s) => s.silentOk).end(X.frame(0, FN.error, 1)));
});

test('translators: back exactly, another instrument\'s sound, and the TR-Rack', () => {
  const none = (r) => assert.deepEqual([r.approximated, r.dropped], [[], []]);
  const { sim } = demo();
  const songs = S.readMemory(sim.state.songs);
  const data = { program: sim.state.programs[3], solo: demo('solo').sim.state.voices[2], moss: sim.state.voices[5], combi: sim.state.combis[2], song: songs[1].data.slice(0, SIZE.song), kit: sim.state.kits[1] };
  for (const [kind, d] of Object.entries(data)) {
    const o = obj(kind);
    const c = structuredClone(o.toCommon(d)); const back = o.fromCommon(c); same(back.data, d, kind); none(back.report);
    delete c.extra; const again = o.fromCommon(c); assert.equal(again.data.length, d.length); assert.ok(again.report.mapped.length, kind);
    for (const p of o.params) { const q = { ...p, ...p.dynamic?.(again.data, ctx) }; if (q.hidden || p.name) continue; const r = paramRange(q); const x = readParam(again.data, p); assert.ok(x >= r.min && x <= r.max, `${kind} ${p.key} ${x}`); }
  }
  // any program into any kind
  const c = obj('program').toCommon(data.program); delete c.extra;
  for (const kind of ['solo', 'moss']) { const r = obj(kind).fromCommon(c); const e = obj(kind).toCommon(r.data); assert.equal(e.osc[0].wave, c.osc[0].wave); assert.ok(Math.abs(e.filter.cutoff - c.filter.cutoff) < 0.02); }
  // the TR-Rack's own data, there and back
  const r = obj('program', rack).fromCommon(obj('program').toCommon(data.program)); same(r.data, data.program); none(r.report);
  const m = obj('multi', rack).fromCommon(obj('song').toCommon(data.song)); assert.equal(m.data.length, SIZE.multi); same(m.data.slice(84 + 100, 84 + 236), data.song.slice(100, 236));
  const combi = Uint8Array.from(data.combi); combi[P.partAt(P.LAYOUT.combi, 0) + 1] = 4;
  assert.match(obj('combi', rack).fromCommon(obj('combi').toCommon(combi)).report.approximated.join(), /bank S or M/);
});

test('identity, descriptions, global', async () => {
  assert.ok(def.identity([0xf0, 0x7e, 0, 6, 2, 0x42, 0x3b, 0, 0, 0, 5, 0, 0x1f, 0, 0xf7]));
  assert.ok(!rack.identity([0xf0, 0x7e, 0, 6, 2, 0x42, 0x3b, 0, 0, 0, 5, 0, 0x1f, 0, 0xf7])); assert.ok(!def.identity([0xf0, 0x7e, 0, 6, 2, 0x42, 0x3b, 0, 0x20, 0, 4, 0, 1, 0, 0xf7]));
  assert.match(def.describe(M.multi(0, S.writeMemory([]))), /songs/); assert.match(def.describe(M.moss(0, VOICES.moss.init())), /Init MOSS/);
  const { sim, api, send } = demo(); const g = obj('global'); const d = await g.fetch(api);
  for (const [k, v] of [['position', 1], ['footswitch', 3], ['footpedal', 8], ['sustainpol', 1], ['switchpol', 1]]) { assert.ok(writeShown(d, param('global', k), v, ctx)); send(g.sendParam(param('global', k), v, d, ctx)); }
  assert.deepEqual([...sim.state.global.slice(4, 8)], [7, 0, 3, 8]);
});
