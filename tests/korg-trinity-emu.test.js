// Korg Trinity: the editor's messages against the unit's own OS 2.41 (Solo option) and 3.11 (MOSS option), run in an interpreter for
// its processor. Skips without the OS files or the interpreter (both stay on this computer).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import fs from 'node:fs';
import def from '../js/devices/defs/korg-trinity.js';
import * as X from '../js/devices/defs/korg-trinity-codec.js';
import * as I from '../js/devices/defs/korg-trinity-init.js';
import * as S from '../js/devices/defs/korg-trinity-song.js';
import { VOICES } from '../js/devices/defs/korg-trinity-voice.js';
import { readPcg } from '../js/devices/defs/korg-trinity-files.js';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const WORK = 're/korg/trinity';
const TOOL = `${WORK}/tools/tri.mjs`;
const opt = { skip: !(fs.existsSync(TOOL) && ['241', '311'].every((v) => fs.existsSync(`${WORK}/work/tri${v}.bin`))) };
const { M, FN, SIZE } = X;
// where each OS keeps what it edits; a combination's joystick at rest, which 2.41 needs to change a timbre's channel
const OS = {
  241: { voice: 'solo', option: 3, ram: { program: 0xff010800, solo: 0xff0109b1, combi: 0xff00dba0 }, rest: 0xff0bd07a },
  311: { voice: 'moss', option: 5, ram: { program: 0xff01204c, moss: 0xff0121fd, combi: 0xff00f3ec } },
};
const ctx = { deviceId: 0, channel: 0, names: {} };
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const obj = (k) => def.objects.find((o) => o.key === k);
const random = rng(241);
const pick = (a, b) => a + Math.floor(random() * (b - a + 1));
const differ = (got, want) => Array.from(want).flatMap((v, i) => (got[i] === v ? [] : [`${i}: ${got[i]} not ${v}`]));
const same = (got, want, what) => { const d = differ(got, want); assert.ok(got.length === want.length && !d.length, `${what}: ${d.length} of ${want.length} bytes differ: ${d.slice(0, 20).join(', ')}`); };

for (const [v, os] of Object.entries(OS)) describe(`Trinity OS ${v[0]}.${v.slice(1)}`, opt, () => {
  let booted;
  async function unit(options = true) {
    const t = await import(`../${TOOL}`);
    let u;
    if (options) { booted ??= t.ready(v, 0xe7); u = booted.fork(); } else u = t.ready(v, 0xff);
    if (options && !booted.bank) { booted.bank = true; booted.button(t.B.global); booted.button(t.B.p[1]); booted.touch(46, 72); u = booted.fork(); } // Enable Bank Change
    Object.assign(def._unit, { mode: null, program: null, last: null, kit: 0, song: 0, check: null });
    X.option.letter = null;
    const ram = (kind) => Uint8Array.from({ length: SIZE[kind] }, (_, i) => u.c.rb(os.ram[kind] + i));
    const send = (out, { ok = true, gap = 60 } = {}) => list(out).flatMap((m) => {
      if (os.rest) u.c.wr(os.rest, 1, 0);
      const got = u.send([...m], Math.max(gap, def.gapAfter(Uint8Array.from(m)))).map((r) => X.parse(r));
      if (m[0] !== 0xf0) { assert.ok(got.every((r) => r.fn === FN.ok)); return []; } // a selected program: 23
      if (m[4] === FN.programReq) return got;
      if (ok) assert.deepEqual(got.map((r) => r?.fn), [FN.ok], `${def.describe(m)}: ${got.map((r) => `${r?.fn.toString(16)} ${r?.body[0]}`)}`);
      return got;
    });
    const request = (q) => { for (const r of u.send([...q], 600)) { const m = X.parse(r); if (m && (m.data || m.fn === FN.error || m.fn === FN.ok)) return Uint8Array.from(r); } throw new Error('no answer'); };
    const ask = (q) => X.parse(request(q)).data;
    const said = []; const pages = {};
    const api = { ctx, send, setData: () => {}, toast: (x) => said.push(x), g: { ctx, setObjectData: (k, d) => { pages[k] = d; }, client: { request: async (q, { match }) => { const raw = request(q); assert.ok(match(null, raw)); return { raw }; } } } };
    return { u, ram, send, ask, api, said, pages };
  }
  /** Changes p as the page does; the unit must hold the page's bytes afterwards. */
  function change(kind, d, p, { send, ram }, value) {
    const view = { ...p, ...p.dynamic?.(d, ctx) };
    if (view.hidden || view.readOnly || p.name) return 0;
    const { min, max } = paramRange(view);
    const vals = view.options?.map(([x]) => x);
    const x = value ?? (vals ? vals[pick(0, vals.length - 1)] : pick(min, max));
    if (!writeShown(d, p, x, ctx) && readParam(d, p) !== x) return 0;
    send(obj(kind).sendParam(p, x, d, ctx), { gap: 20 });
    const off = differ(ram(kind), d);
    assert.ok(!off.length, `${kind} ${p.key} (${p.section} ${p.group}, ${view.label}) = ${x}: ${off.slice(0, 20).join(', ')}`);
    return 1;
  }

  test('another maker, model or channel in the header is ignored', async () => {
    const { u, ask } = await unit(), d = Uint8Array.from(ask(M.programReq(0))); d[0] = d[0] === 65 ? 66 : 65;
    await ignoresOthers({ write: M.program(0, d), request: M.programReq(0), send: (m) => u.send([...m], 600) });
  });

  test('starting data comes back as sent, in every mode', async () => {
    const { send, ask, u } = await unit();
    assert.ok(def.identity(Uint8Array.from(u.send([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0])));
    for (const mode of [0, 2, 5]) {
      send(M.setMode(0, mode));
      for (const [kind, req] of [['program', M.programReq], ['combi', M.combiReq], ['global', M.globalReq]]) { const d = obj(kind).init(); send(obj(kind).toSyx(d, ctx)); same(ask(req(0)), d, `mode ${mode} ${kind}`); }
    }
  });

  test(`${os.voice}: every oscillator type, every parameter`, async () => {
    const x = await unit();
    const V = VOICES[os.voice];
    const d = V.init();
    x.send(obj(os.voice).sendAll.build(d, ctx));
    const type = V.params.find((p) => p.relayout && p.owns);
    const done = new Set();
    for (const [t] of type.options) {
      change(os.voice, d, type, x, t);
      for (const p of V.params) if (p !== type && !done.has(p.key) && change(os.voice, d, p, x)) done.add(p.key);
    }
    assert.ok(done.size > 400, String(done.size));
  });

  test('program: what the Trinity has and the TR-Rack has not', async () => {
    const x = await unit();
    const d = I.initProgram();
    x.send(obj('program').sendAll.build(d, ctx));
    const by = (kind, key) => obj(kind).params.find((p) => p.key === key);
    for (const key of ['sw1', 'sw2', 'c8']) for (const [val] of by('program', key).options) change('program', d, by('program', key), x, val);
    for (const val of [374, 3]) change('program', d, by('program', 'o1ms0'), x, val); // 375 and up: samples of the flash option, none in this memory
    for (const p of obj('program').params) if (random() < 0.25 && p.key !== 'c0') change('program', d, p, x);
  });

  test('combination: programs of every bank, every timbre setting, the panel switches', async () => {
    // the OS leaves a timbre's channel and status alone while a panel switch or the joystick is held or locked
    const x = await unit();
    const by = (kind, key) => obj(kind).params.find((p) => p.key === key);
    const d = I.initCombi();
    x.send(obj('combi').sendAll.build(d, ctx));
    for (let t = 0; t < 8; t++) change('combi', d, by('combi', `t${t}program`), x, [512, 639, 0, 128, 300, 511, 575, 5][t]);
    for (const p of obj('combi').params) if (!/inserts$|program$/.test(p.key) && (p.part !== undefined || random() < 0.3)) change('combi', d, p, x);
    for (const key of ['sw1', 'sw2', 'random']) for (const [val] of by('combi', key).options) change('combi', d, by('combi', key), x, val);
  });

  test('programs of the other kind are told apart; stores in every bank; kits', async () => {
    const { send, ask, api, pages } = await unit();
    const d = VOICES[os.voice].init();
    send(obj(os.voice).slots.store(4, 100, ctx, d));
    same(await obj(os.voice).slots.fetch(api, 4, 100), d, 'fetched');
    same(await obj(os.voice).fetch(api), d, 'current');
    await assert.rejects(obj('program').fetch(api), /program page/); same(pages[os.voice], d, 'on its page');
    for (const b of [0, 3]) { const p = I.initProgram(); p[20] = b; send(obj('program').slots.store(b, 9, ctx, p)); same(ask(M.programsReq(0, b, 9)), p, `bank ${b}`); const c = I.initCombi(); send(obj('combi').slots.store(b, 8, ctx, c)); same(ask(M.combisReq(0, b, 8)), c, `combination ${b}`); }
    const o = obj('kit'); const k = I.initKit(); def._unit.kit = 14;
    send(o.sendAll.build(k, ctx));
    for (const p of o.params) if (p.note === 60) { const { min, max } = paramRange(p); for (const val of [Math.min(max, 258), min]) if (writeShown(k, p, val, ctx)) { send(o.sendParam(p, val, k, ctx)); same(ask(M.kitReq(0, 14)), k, `${p.label} ${val}`); } }
  });

  test('songs: read, changed, a new one, stored; the others and all events stay', async () => {
    const { api, u, said } = await unit();
    const sng = `${WORK}/dl/preload_v2/PRELOAD1.SNG`;
    const factory = S.readSng(new Uint8Array(fs.readFileSync(sng))).slice(0, 2).map((s, i) => ({ n: 3 * i, data: s.data }));
    await def._memory.write(api, factory);
    const o = obj('song');
    const d = await o.slots.fetch(api, 0, 3);
    same(d, factory[1].data.slice(0, SIZE.song), 'the second song');
    for (const [key, x] of [['tempo', 87], ['t2Status', 1], ['t9program', 520], ['t4Mute', 1], ['metrolevel', 40]]) assert.ok(writeShown(d, o.params.find((p) => p.key === key), x, ctx), key);
    const store = (n) => o.actions[0].run({ ...api, data: d, form: async () => ({ n: String(n) }) });
    await store(3); await store(7);
    const now = await def._memory.read(api);
    assert.deepEqual(now.map((s) => s.n), [0, 3, 7]);
    same(now[0].data, factory[0].data, 'the first song'); same(now[1].data.slice(0, SIZE.song), d, 'the changed one'); same(now[1].data.slice(SIZE.song), factory[1].data.slice(SIZE.song), 'its events');
    same(now[2].data, S.withSettings(S.newSong(), d), 'the new one'); assert.match(said.at(-1), /S07/);
    u.settle(200);
  });

  test('complete dump; without the options their banks are left out', async () => {
    const counts = { 'Global settings': 1, 'Drum kits': 24, Songs: 1 };
    const all = await unit();
    for (const s of def.fullDump) {
      if (/ [ABC]$/.test(s.entry)) continue; // one bank of each shows the form
      const raw = Uint8Array.from(all.u.send([...s.bytes(ctx)], 600).find((m) => m.length > 20));
      assert.ok(s.accept(raw), s.label);
      const items = def.libraryItems([raw]);
      if (s.entry !== 'Songs') assert.equal(items.length, counts[s.entry] ?? 128, s.label);
      if (/S\/M/.test(s.entry)) { assert.equal(items[0].object, os.voice); assert.equal(X.parse(raw).banks, os.option); }
      if (s.entry !== 'Songs' || items.length > 1) all.send(items.find((i) => i.msgs.length).msgs);
    }
    if (v === '241') {
      const plain = await unit(false);
      for (const s of def.fullDump.filter((x) => x.silentOk)) assert.ok(s.end(Uint8Array.from(plain.u.send([...s.bytes(ctx)], 600)[0])), s.label);
      await assert.rejects(obj('solo').slots.fetch(plain.api, 4, 0), /no such bank/);
    }
  });

  test('a factory PCG file, stored and read back', async () => {
    const { send, ask } = await unit();
    const items = readPcg(new Uint8Array(fs.readFileSync(`${WORK}/dl/preload_v2/${v === '241' ? 'SOLO' : 'GENERAL'}.PCG`)));
    let n = 0;
    for (const it of items) if ((n++ % 40 === 0 || it.object === 'global') && (it.object !== 'solo' || v === '241')) {
      const one = { program: [M.programs, M.programsReq], solo: [M.programs, M.programsReq], combi: [M.combis, M.combisReq] }[it.object];
      if (one) { send(one[0](0, it.bank, it.n, it.data)); same(ask(one[1](0, it.bank, it.n)), it.data, `${it.object} ${it.bank} ${it.n}`); }
      else { send(it.object === 'kit' ? M.kit(0, it.n, it.data) : M.global(0, it.data)); same(ask(it.object === 'kit' ? M.kitReq(0, it.n) : M.globalReq(0)), it.data, it.object); }
    }
    assert.ok(n > 60);
  });
});
