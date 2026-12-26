// Korg 01/W family: the editor's messages against the units' own programs, run in an interpreter for their processor.
// Skips without the programs (they stay on this computer). All four OS versions; one alone with KORG_01W=v62, v58, r39 or r35.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import fs from 'node:fs';
import w from '../js/devices/defs/korg-01w.js';
import pro from '../js/devices/defs/korg-01wpro.js';
import rack from '../js/devices/defs/korg-01rw.js';
import { X, SIZE } from '../js/devices/defs/korg-01w-codec.js';
import * as P from '../js/devices/defs/korg-01w-params.js';
import * as F from '../js/devices/defs/korg-ai2-fx.js';
import * as I from '../js/devices/defs/korg-01w-init.js';
import * as Q from '../js/devices/defs/korg-01w-sequence.js';
import { MULTISOUNDS, SHAPES, EFFECTS } from '../js/devices/defs/korg-01w-data.js';
import { writeShown, paramRange, readParam } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const TOOL = 'tools/korg/w01/lib.mjs';
const WORK = 're/korg/w01/work/';
/** OS, model of the emulator, editor, its number in the identity; full: with the long dumps too. */
const UNITS = [['v62', 'fd', w, 0, true], ['v58', 'pro', pro, 3], ['r39', 'rack', rack, 2], ['r35', 'rack', rack, 2]].filter(([os]) => !process.env.KORG_01W || process.env.KORG_01W === os);
const { M, FN } = X;
const ctx = { deviceId: 0, channel: 0, names: {} };
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const random = rng(43);
const pick = (a, b) => a + Math.floor(random() * (b - a + 1));
const differ = (got, want) => Array.from(want).flatMap((v, i) => (got[i] === v ? [] : [`${i}: ${got[i]} not ${v}`]));
const same = (got, want, what) => { const d = differ(got, want); assert.ok(got.length === want.length && !d.length, `${what}: ${d.length} of ${want.length} (${got.length}) bytes differ: ${d.slice(0, 20).join(', ')}`); };

for (const [os, model, def, member, full] of UNITS) {
  const opt = { skip: ![TOOL, `${WORK}${os}.bin`].every((f) => fs.existsSync(f)) };
  describe(`OS ${os}`, opt, async () => {
    if (opt.skip) return;
    const { ready, messages, places } = await import(`../${TOOL}`);
    const obj = (k) => def.objects.find((o) => o.key === k);
    const base = ready({ os, model }); const first = base.save();
    const slow = {}; // the longest time to an answer, for each kind of message
    function unit() {
      base.load(first);
      Object.assign(def._unit, { mode: null, reading: 0, coming: null, last: null, api: null, kit: 0, kits: null, banks: {}, at: {}, heard: null, song: 0, member: null });
      const x = base;
      const wire = (m) => { x.tx.length = 0; x.midiIn([...m]); while (x.rx.length) x.run(0.2); };
      const LOG = process.env.LOG;
      const heard = () => messages(x.tx.splice(0).filter((b) => b < 0xf8));
      /** A message at MIDI speed, its answer, and the rest of the editor's own pause. */
      const say = (m, wait = 2500) => {
        const gap = def.gapAfter(Uint8Array.from(m));
        const quiet = (m[0] & 0xf0) === 0xb0 || (m[4] === FN.setMode && m[5] === mode); // a mode it is in already is not answered
        if (m[4] === FN.setMode) mode = m[5];
        wire(m); const t0 = x.cycles; const ms = () => (x.cycles - t0) / 1e4;
        const done = () => { const o = x.tx.filter((b) => b < 0xf8); return o.includes(0xf0) && o.at(-1) === 0xf7; };
        while (!quiet && ms() < wait && !done()) x.run(0.5);
        const fn = m[0] === 0xf0 ? m[4].toString(16) : 'pc'; if (!quiet && wait === 2500) slow[fn] = Math.max(slow[fn] ?? 0, Math.round(ms()));
        x.run(Math.max(2, gap - ms()));
        const r = heard(); if (LOG) console.log(def.describe(m), m[0] === 0xf0 ? '' : m, r.map((q) => def.describe(q) + q.length)); return r;
      };
      let mode = x.mem[x.v(places(x).mode)];
      const send = (out) => list(out).flatMap((m) => {
        const r = say(m).map((q) => X.parse(q)).filter(Boolean);
        const want = [FN.programWrite, FN.combiWrite].includes(m[4]) ? FN.written : FN.ok;
        if (m[0] === 0xf0) for (const q of r) if (REPLIES.includes(q.fn)) assert.equal(q.fn, want, def.describe(m));
        return r;
      });
      const ask = (q, fn, wait = 3000) => { for (let i = 0; i < 4; i++) { const r = say(q, wait).find((m) => X.parse(m)?.fn === fn && X.complete(X.parse(m))); if (r) return Uint8Array.from(r); } assert.fail(`no answer to ${def.describe(q)}`); };
      const g = { ctx, client: { request: async (q, { match }) => { for (const r of say(q, 100000)) if (match(null, Uint8Array.from(r))) return { raw: Uint8Array.from(r) }; throw new Error(`no reply to ${def.describe(q)}`); } } };
      const now = { program: () => X.parse(ask(M.programReq(0), FN.program)).data, combi: () => X.parse(ask(M.combiReq(0), FN.combi)).data };
      /** Where the edit buffer is: the place whose bytes follow the ones just sent. */
      const place = (d) => { const at = []; for (let a = 0; a < 0x80000; a++) { let k = 0; while (k < d.length && x.mem[a + k] === d[k]) k++; if (k === d.length) at.push(a); } return at; };
      return { x, say, send, ask, now, place, wire, api: { g, ctx, send, setData: () => {}, toast: () => {} } };
    }
    const REPLIES = [FN.ok, FN.error, FN.format, FN.written, FN.writeError];

    test('another maker, model or channel in the header is ignored', async () => {
      const u = unit(); u.send(M.setMode(0, 3)); const d = Uint8Array.from(u.now.program()); d[0] = d[0] === 65 ? 66 : 65;
      await ignoresOthers({ write: M.program(0, d), request: M.programReq(0), send: (m) => u.say(m, 400) });
    });

    test('identity', () => {
      const { say } = unit(); const [id] = say([0xf0, 0x7e, 0, 6, 1, 0xf7]);
      assert.equal(id[8], member); assert.ok(def.identity(id));
    });

    /** Every value of an object to random places, by the change the editor sends; the unit's record after each. */
    async function sweep(kind, start) {
      const u = unit(); const o = obj(kind); const d = Uint8Array.from(start);
      u.send(o.sendAll.build(d, ctx)); same(u.now[kind](), d, 'sent whole');
      // the record in the unit's memory: found by a second one
      const at = u.place(d); const e = Uint8Array.from(d); e[3] ^= 1; u.send(o.sendAll.build(e, ctx)); const [a] = at.filter((k) => u.x.mem[k + 3] === e[3]); u.send(o.sendAll.build(d, ctx));
      assert.ok(a !== undefined, 'the edit buffer in the unit'); let n = 0; const bad = [];
      for (const p of o.params) {
        const v = { ...p, ...p.dynamic?.(d, ctx) };
        if (v.hidden || v.readOnly || p.name || p.key === 'mode' || p.key === 't0mode') continue;
        const { min, max } = paramRange(v); const choice = v.options?.map(([q]) => q).filter((q) => q < P.CARD);
        for (const x of new Set([choice ? choice[0] : min, choice ? choice.at(-1) : max, choice ? choice[pick(0, choice.length - 1)] : pick(min, max)])) {
          if (!writeShown(d, p, x, ctx)) continue;
          u.send(o.sendParam(p, x, d, ctx)); n++;
          const off = differ(u.x.mem.slice(a, a + d.length), d); if (off.length) { bad.push(`${p.key} ${p.group} ${p.label} = ${x}: ${off.join(', ')}`); d.set(u.x.mem.slice(a, a + d.length)); }
          if (!full) break;
        }
      }
      assert.deepEqual(bad.slice(0, 12), [], `${bad.length} of ${n}`);
      same(u.now[kind](), d, 'read back');
      return n;
    }
    const fx = (d, at, a, b) => { P.setType(d, at, 0, a); P.setType(d, at, 1, b); return d; };

    test('every value of a program', async () => {
      const d = I.initProgram(); d[10] = 1; const n = await sweep('program', fx(d, P.PROGRAM_FX, 13, 40)); assert.ok(n > (full ? 300 : 120), String(n));
    });
    test('every value of a combination', async () => { const n = await sweep('combi', fx(I.initCombi(), P.COMBI_FX, 37, 21)); assert.ok(n > (full ? 250 : 100), String(n)); });
    test('effect types, their starting values, and what does not go together', () => {
      const u = unit(); const o = obj('program'); const d = I.initProgram(); u.send(o.sendAll.build(d, ctx));
      for (const e of [1, 2]) for (let k = 0; k < (full ? 14 : 4); k++) {
        const p = o.params.find((q) => q.key === `fx${e}type`); const t = p.dynamic(d).options[pick(0, p.dynamic(d).options.length - 1)][0];
        if (!writeShown(d, p, t, ctx)) continue;
        u.send(o.sendParam(p, t, d, ctx)); same(u.now.program(), d, `effect ${e} ${EFFECTS[t]}`);
      }
      assert.ok(F.fits(1, 24) && !F.fits(24, 19));
    });
    test('oscillator modes: the sound follows', () => {
      const u = unit(); const o = obj('program'); const d = I.initProgram(); d[12] = 77; u.send(o.sendAll.build(d, ctx)); const p = o.params.find((q) => q.key === 'mode');
      for (const v of [2, 1, 2, 0, 1]) { writeShown(d, p, v, ctx); u.send(o.sendParam(p, v, d, ctx)); same(u.now.program(), d, `mode ${v}`); }
    });
    test('the display: sounds and wave shapes by their numbers', () => {
      const u = unit(); const o = obj('program'); const d = I.initProgram(); u.send(o.sendAll.build(d, ctx)); const set = (key, v) => { const p = o.params.find((q) => q.key === key); writeShown(d, p, v, ctx); u.send(o.sendParam(p, v, d, ctx)); u.x.run(200); return u.x.text(); };
      for (let i = 0; i < 6; i++) { const v = pick(1, def === pro ? 255 : 254); assert.ok(set('o1p0', v).includes(`${String(v).padStart(3, '0')}:${MULTISOUNDS[v]}`), `${v} ${MULTISOUNDS[v]}: ${u.x.text()}`); }
      assert.equal(readParam(d, o.params.find((q) => q.key === 'o1shape')), -1); assert.equal(SHAPES.length, 60);
    });
    test('open and store: both banks, programs and combinations', async () => {
      const u = unit();
      for (const [k, init] of [['program', I.initProgram], ['combi', I.initCombi]]) {
        const o = obj(k); const d = init(); d[0] = 88; if (k === 'program') d[10] = 1; const was = await o.slots.fetch(u.api, 0, 5);
        u.send(o.slots.store(1, 42, ctx, d)); assert.equal(await o.slots.stored(u.api, 1, 42, d), true, k);
        same(await o.slots.fetch(u.api, 0, 5), was, 'another one'); same(await o.slots.fetch(u.api, 1, 42), d, 'opened again');
        const p = o.params.find((q) => q.key === 'fxout3'); writeShown(d, p, 0, ctx); u.send(o.sendParam(p, 0, d, ctx)); same(u.now[k](), d, 'and changed');
      }
    });
    test('drum kits and global settings', async () => {
      const u = unit(); const k = obj('kit'); k.target.set(3); const d = Uint8Array.from(await k.fetch(u.api));
      for (const p of k.params.filter((q) => [0, 59].includes(q.index) && q.column)) { const v = { ...p, ...p.dynamic?.(d, ctx) }; const { min, max } = paramRange(v); const x = p.item === 1 ? 119 : v.options ? v.options.at(-1)[0] : readParam(d, p) === max ? min : max; if (writeShown(d, p, x, ctx)) u.send(k.sendParam(p, x, d, ctx)); }
      same(X.parse(u.ask(M.kitsReq(0), FN.kits)).data.slice(3 * SIZE.kit, 4 * SIZE.kit), d, 'kit');
      const g = obj('global'); const e = Uint8Array.from(await g.fetch(u.api)); for (const p of g.params) { const { min, max } = paramRange(p); writeShown(e, p, p.key === 'pedal1' ? 3 : readParam(e, p) === max ? min : max, ctx); }
      u.send(g.sendAll.build(e, ctx)); same(await g.fetch(u.api), e, 'global');
    });
    test('songs: a small sequencer memory written and read back; settings stored into a song', async () => {
      const u = unit(); const m = Q.splitMemory(def.simulate().state.sequence); await def._memory.write(u.api, m);
      const o = obj('song'); def._unit.song = 0; const d = Uint8Array.from(await o.fetch(u.api)); writeShown(d, o.params.find((p) => p.key === 'tempo'), 100, ctx);
      await o.actions[0].run({ ...u.api, data: d, form: async () => ({ n: '7' }) }); const back = await def._memory.read(u.api); same(back.songs[7].settings, d); assert.deepEqual(back.songs[0], m.songs[0]); assert.deepEqual(back.patterns, m.patterns);
    });
    if (full) test('the whole bank as a dump, taken apart and stored one by one', () => {
      const u = unit(); const r = u.ask(M.combisReq(0), FN.combis, 20000); const items = def.libraryItems([r]); assert.equal(items.length, 200);
      for (const i of [3, 150]) { u.send(items[i].msgs); assert.equal(X.text(items[i].data), items[i].name); }
      same(X.parse(u.ask(M.combisReq(0), FN.combis, 20000)).data.slice(0, 25600), X.parse(r).data.slice(0, 25600), 'unchanged');
    });
    test('400 changes, with the pauses of the editor: none lost', () => {
      const u = unit();
      for (const [kind, start] of [['program', I.initProgram()], ['combi', I.initCombi()]]) {
        const o = obj(kind); const d = fx(start, kind === 'combi' ? P.COMBI_FX : P.PROGRAM_FX, 13, 40); u.send(o.sendAll.build(d, ctx)); let n = 0; const back = [];
        const able = o.params.filter((p) => !p.name && !p.readOnly && p.key !== 'mode' && !/type$/.test(p.key) && p.no !== undefined && !p.dynamic?.(d, ctx)?.hidden);
        for (let k = 0; k < 400; k++) {
          const p = able[pick(0, able.length - 1)]; const { min, max } = paramRange({ ...p, ...p.dynamic?.(d, ctx) });
          if (!writeShown(d, p, pick(min, max), ctx)) continue;
          for (const m of list(o.sendParam(p, readParam(d, p), d, ctx))) { back.push(...u.x.tx); u.wire(m); u.x.run(def.gapAfter(Uint8Array.from(m))); n++; }
        }
        u.x.run(1500); back.push(...u.x.tx.splice(0)); const said = messages(back.filter((b) => b < 0xf8)); const held = u.now[kind]();
        same(held, d, `${kind}, ${n} changes`); assert.equal(said.filter((m) => m[4] === FN.ok).length, n, said.map((m) => m[4]).join());
      }
    });
    test('the longest time to an answer', () => {
      const most = { [FN.setMode]: 170, [FN.programWrite]: 110, [FN.combiWrite]: 110, [FN.program]: 240, [FN.combi]: 240, [FN.kits]: 60, [FN.global]: 60 };
      for (const [fn, ms] of Object.entries(most)) assert.ok((slow[Number(fn).toString(16)] ?? 0) <= ms, `${Number(fn).toString(16)}: ${JSON.stringify(slow)}`);
    });
  });
}
