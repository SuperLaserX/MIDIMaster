// Korg TR-Rack: the editor's messages against the unit's own OS 1.04, run in an interpreter for its processor.
// Skips without the OS files or the interpreter (both stay on this computer).
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import fs from 'node:fs';
import def from '../js/devices/defs/korg-trrack.js';
import * as X from '../js/devices/defs/korg-trinity-codec.js';
import { changes } from '../js/devices/defs/korg-trinity-edit.js';
import * as I from '../js/devices/defs/korg-trinity-init.js';
import { readParam, writeShown, paramRange } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const TOOL = 're/korg/trinity/tools/trr.mjs';
const opt = { skip: !(fs.existsSync(TOOL) && fs.existsSync('re/korg/trinity/dl/Korg_TR-Rack_OS_1.04_update_kit/X622SYS.BIN')) };
const { M, FN } = X;
// where the OS keeps what it edits
const RAM = { program: [0xfc0153a8, X.SIZE.program], combi: [0xfc01276c, X.SIZE.combi] };
const ctx = { deviceId: 0, channel: 0 };
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const obj = (k) => def.objects.find((o) => o.key === k);
const random = rng(104);
const pick = (a, b) => a + Math.floor(random() * (b - a + 1));
const differ = (got, want) => Array.from(want).flatMap((v, i) => (got[i] === v ? [] : [`${i}: ${got[i]} not ${v}`]));
const same = (got, want, what) => { const d = differ(got, want); assert.ok(got.length === want.length && !d.length, `${what}: ${d.length} of ${want.length} bytes differ: ${d.slice(0, 20).join(', ')}`); };
const EFFECT = (p) => p.fx || p.fxHead || p.masterItem !== undefined;

let booted;
async function unit() {
  booted ??= import(`../${TOOL}`).then((t) => { const u = t.unit(); u.settle(300); return u; });
  const u = (await booted).fork();
  def._unit.mode = null;
  const ram = (kind) => { const [a, n] = RAM[kind]; return Uint8Array.from({ length: n }, (_, i) => u.c.pg[(a + i) >>> 16]?.[(a + i) & 65535] ?? 0); };
  /** Sends as the editor does, each message after its own pause; every one must be taken. */
  const send = (out, { ok = true, gap = 60 } = {}) => list(out).flatMap((m) => {
    const got = u.send([...m], Math.max(gap, def.gapAfter(Uint8Array.from(m)))).map((r) => X.parse(r));
    if (ok) assert.deepEqual(got.map((r) => r?.fn), [FN.ok], `${def.describe(m)}: ${got.map((r) => `${r?.fn.toString(16)} ${r?.body[0]}`)}`);
    return got;
  });
  const ask = (q) => { for (const r of u.send([...q], 600)) { const m = X.parse(r); if (m?.data) return m.data; } throw new Error('no answer'); };
  return { u, ram, send, ask };
}
/** Changes p to a value it can show and sends it as the page does; the unit must hold the page's bytes afterwards. */
function changeAndCheck(kind, d, p, { send, ram }, value) {
  const view = { ...p, ...p.dynamic?.(d, ctx) };
  if (view.hidden || view.readOnly) return false;
  const { min, max } = paramRange(view);
  const vals = view.options ? view.options.map(([v]) => v) : null;
  const v = value ?? (vals ? vals[pick(0, vals.length - 1)] : pick(min, max));
  if (!writeShown(d, p, v, ctx)) return false;
  assert.equal(readParam(d, p), v, `${p.key} takes ${v}`);
  // an insert size travels with the whole combination; here its own change shows what the unit makes of the slots
  if (/inserts$/.test(p.key)) send(changes(kind, p, d, 0), { gap: 400 }); else send(obj(kind).sendParam(p, v, d, ctx));
  const off = differ(ram(kind), d);
  assert.ok(!off.length, `${kind} ${p.key} (${p.group}, ${view.label}) = ${v}: ${off.slice(0, 20).join(', ')}`);
  return true;
}
const byKey = (kind, key) => obj(kind).params.find((p) => p.key === key);

describe('TR-Rack OS 1.04', opt, () => {
  test('another maker, model or channel in the header is ignored', async () => {
    const { u, ask } = await unit(), d = Uint8Array.from(ask(M.programReq(0))); d[0] = d[0] === 65 ? 66 : 65;
    await ignoresOthers({ write: M.program(0, d), request: M.programReq(0), send: (m) => u.send([...m], 600) });
  });
  test('starting data comes back as sent, in every mode', async () => {
    const { send, ask } = await unit();
    for (const mode of [0, 2, 4, 5]) {
      send(M.setMode(0, mode));
      for (const [msg, req, d] of [[M.program, M.programReq, I.initProgram()], [M.combi, M.combiReq, I.initCombi()], [M.multi, M.multiReq, I.initMulti()], [M.global, M.globalReq, I.initGlobal()]]) { send(msg(0, d)); same(ask(req(0)), d, `mode ${mode}`); }
    }
  });

  test('program: every parameter of the voice, one by one', async () => {
    const x = await unit();
    const d = I.initProgram();
    const o = obj('program');
    x.send(o.sendAll.build(d, ctx));
    same(x.ram('program'), d, 'sent');
    changeAndCheck('program', d, byKey('program', 'c0'), x, 1);
    let n = 0;
    for (const p of o.params) if (!EFFECT(p) && !p.name && p.key !== 'c0') n += changeAndCheck('program', d, p, x);
    assert.ok(n > 260, `${n} parameters`);
    // a drum program: its kit; back to one oscillator
    changeAndCheck('program', d, byKey('program', 'c0'), x, 2);
    changeAndCheck('program', d, byKey('program', 'o1ms0'), x, 17);
    changeAndCheck('program', d, byKey('program', 'c0'), x, 0);
    for (const v of [374, 375, 414, 380, 16]) { changeAndCheck('program', d, byKey('program', 'o1ms0'), x, v); changeAndCheck('program', d, byKey('program', 'c0'), x, 2); changeAndCheck('program', d, byKey('program', 'c0'), x, v & 1); }
  });

  test('program: inserts and master effects, sizes, types and their parameters', async () => {
    const x = await unit();
    const d = I.initProgram();
    const o = obj('program');
    d[17] = (d[17] & ~3) | 2;
    x.send(o.sendAll.build(d, ctx));
    const fx = o.params.filter(EFFECT);
    let n = 0;
    for (const [slot, size, type] of [[0, 3, 4], [0, 1, 27], [1, 1, 5], [2, 1, 23], [3, 1, 9], [1, 0, 0], [0, 2, 8], [0, 2, 14]]) {
      const key = (k) => byKey('program', `i${slot + 1}${k}`);
      changeAndCheck('program', d, key('size'), x, size);
      if (size && type) changeAndCheck('program', d, key('type'), x, type);
      if (size) for (const p of fx) if (p.slot === slot && !/size|type/.test(p.key)) n += changeAndCheck('program', d, p, x);
    }
    for (const [m, type] of [[1, 2], [1, 5], [2, 1], [2, 6]]) {
      changeAndCheck('program', d, byKey('program', `m${m}type`), x, type);
      for (const p of fx) if (p.group === `Master effect ${m}` && !/type/.test(p.key)) n += changeAndCheck('program', d, p, x);
    }
    for (const p of fx) if (p.group === 'Master') n += changeAndCheck('program', d, p, x);
    assert.ok(n > 130, `${n} parameters`);
  });

  test('combination: every timbre setting; insert slots given out, moved and shared as the unit does', async () => {
    const x = await unit();
    const o = obj('combi');
    const d = I.initCombi();
    x.send(o.sendAll.build(d, ctx));
    let n = 0;
    for (const p of o.params) if (!EFFECT(p) && !p.name && !/inserts$/.test(p.key)) n += changeAndCheck('combi', d, p, x);
    assert.ok(n > 160, `${n} parameters`);
    const size = (t, v) => changeAndCheck('combi', d, byKey('combi', `t${t}inserts`), x, v);
    const slot = (i, s, type) => { changeAndCheck('combi', d, byKey('combi', `i${i}size`), x, s); if (type) changeAndCheck('combi', d, byKey('combi', `i${i}type`), x, type); };
    size(0, 2); size(2, 3); slot(1, 1, 4); slot(2, 1, 12); slot(3, 2, 13); slot(4, 1, 26); slot(5, 1, 7);
    for (const p of o.params) if (EFFECT(p) && p.pool < 4 && !/size|type/.test(p.key)) changeAndCheck('combi', d, p, x);
    size(1, 1); size(3, 5); size(0, 1); size(2, 2); size(4, 3); size(2, 1); size(1, 0); size(0, 3); size(0, 0);
    for (const p of o.params) if (p.group?.startsWith('Master') && !/type/.test(p.key)) changeAndCheck('combi', d, p, x);
    for (let i = 0; i < 25; i++) { const p = byKey('combi', `t${pick(0, 7)}inserts`); changeAndCheck('combi', d, p, x); }
  });

  test('a change is sent again when the panel had left the mode', async () => {
    const { send, ram, ask } = await unit();
    const o = obj('program');
    const d = ask(M.programReq(0));
    const again = [];
    await o.fetch({ ctx, send: (m) => again.push(...list(m)), g: { client: { request: async (q) => ({ raw: M.program(0, ask(q)) }) } } });
    const p = byKey('program', 'amp1_0');
    writeShown(d, p, 77, ctx); send(o.sendParam(p, 77, d, ctx)); same(ram('program'), d, 'first change');
    send(M.setMode(0, 0));
    writeShown(d, p, 78, ctx);
    const [no] = send(o.sendParam(p, 78, d, ctx), { ok: false });
    assert.equal(no.fn, FN.error); assert.equal(no.body[0], 2);
    o.receive(X.frame(0, FN.error, 2), d, ctx);
    assert.equal(again.length, 3);
    send(again); same(ram('program'), d, 'after the refusal');
  });

  test('drum kits: every item of a key', async () => {
    const { send, ask } = await unit();
    const o = obj('kit');
    def._unit.kit = 3;
    let d = I.initKit();
    send(o.sendAll.build(d, ctx));
    for (const note of [21, 60, 108]) for (const p of o.params) if (p.note === note) {
      const { min, max } = paramRange(p);
      for (const v of [max, min, pick(min, max)]) if (writeShown(d, p, v, ctx)) { send(o.sendParam(p, v, d, ctx)); const got = ask(M.kitReq(0, 3)); assert.deepEqual(differ(got, d), [], `${p.key} ${p.label} = ${v}`); }
    }
    d = I.initKit(); send(o.slots.store(0, 23, ctx, d)); same(ask(M.kitReq(0, 23)), d, 'stored');
    def._unit.kit = 0;
  });

  test('stores, reads and complete dumps', async () => {
    const { send, ask, u } = await unit();
    const d = I.initProgram(); const c = I.initCombi();
    for (const b of [0, 1, 2, 3]) {
      send(obj('program').slots.store(b, 127, ctx, d)); same(ask(M.programsReq(0, b, 127)), d, `program ${b}`);
      send(obj('combi').slots.store(b, 126, ctx, c)); same(ask(M.combisReq(0, b, 126)), c, `combination ${b}`);
    }
    const bytes = { 'Global settings': 1172, 'Drum kits': 24 * 1426, Multi: 4002 };
    for (const s of def.fullDump) {
      if (/bank [BCD]/.test(s.label)) continue; // one bank of each shows the form
      const raw = Uint8Array.from(u.send([...s.bytes(ctx)], 600).find((m) => m.length > 30));
      assert.ok(s.accept(raw), s.label);
      assert.equal(X.parse(raw).data.length, bytes[s.label] ?? 128 * (/Prog/.test(s.label) ? 433 : 388), s.label);
      const items = def.libraryItems([raw]);
      assert.equal(items.length, /bank/.test(s.label) ? 128 : /kits/.test(s.label) ? 24 : 1);
      if (/bank A/.test(s.label)) same(items[127].data, /Prog/.test(s.label) ? d : ask(M.combisReq(0, 0, 127)), 'the last of bank A');
      send(items.at(-1).msgs);
    }
    assert.ok(def.identity(Uint8Array.from(u.send([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])[0])));
  });
});
