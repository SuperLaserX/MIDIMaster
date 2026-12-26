// The DS-8 editor against the unit's own system program (tools/korg/ds8/board.mjs, 870214).
// Skips without the image (it stays on this computer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import fs from 'node:fs';
import def from '../js/devices/defs/korg-ds8.js';
import * as P from '../js/devices/defs/korg-ds8-params.js';
import { formatParam, paramRange, writeParam } from '../js/core/model/memmap.js';

const TOOL = '../tools/korg/ds8/board.mjs', K = fs.existsSync(new URL(TOOL, import.meta.url)) ? await import(TOOL) : null;
const opt = { skip: !K?.haveDs8() }, { X, stateOf } = def._test, { M, fnOf } = X, [program, combination] = def.objects, u8 = (m) => Uint8Array.from(m);
let seed = 11; const rnd = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return Math.floor((seed / 0x80000000) * n); };
const anyProgram = () => { const d = P.initProgram(); d[P.FX] = rnd(6); for (const p of P.PARAMS) if (p.key !== 'fxMode') d[p.offset] = rnd(P.topOf(p, d) + 1); return P.tidy(P.withName(d, `P ${rnd(1e6)}`)); };
const anyCombi = (k) => { const d = P.setKeyboard(new Uint8Array(47), k, rnd(16)); for (const p of P.COMBI_PARAMS) { const y = p.dynamic?.(d, {}); if (p.key === 'keyboard' || y?.hidden || /^voices/.test(p.key)) continue; const l = (y?.options ?? p.options)?.map(([v]) => v).filter((v) => !/^program/.test(p.key) || v < 100), { min, max } = paramRange(p); writeParam(d, p, l ? l[rnd(l.length)] : min + rnd(max - min + 1)); } return P.tidyCombi(d); };

function start({ protect = false, exclusive = true } = {}) {
  const u = new K.BoardDs8(); u.boot(); if (exclusive) u.exclusive(); if (!protect) u.protect(false); u.sent();
  const data = {}, fresh = () => ({ channel: 0, names: {}, data }); // the app makes ctx anew each time
  /** Until the unit's next whole message. */
  const ask = (m, ms = 6000) => { u.sent(); u.wire(m); const end = u.cpu.cycles + ms * 5000; while (u.cpu.cycles < end) { u.run(2); const b = u.tx.slice(u.at).filter((x) => x < 0xf8); if (b.includes(0xf7)) { u.run(4); return u.sent(); } } return new Uint8Array(0); };
  const api = { get ctx() { return fresh(); }, g: { get ctx() { return fresh(); } }, toast() {}, send: (out) => paced(out), request: async (b, match, decode) => { const r = ask(b, 5000); assert.ok(match(r), `answer to ${b.slice(4)}: ${r.slice(4)}`); return decode(r); } };
  /** Sent as the app sends: each message, then the pause the definition gives it. */
  const paced = (out) => { for (const m of Array.isArray(out[0]) ? out : [out]) { u.wire(m); u.run(def.gapAfter(u8(m))); } };
  return { u, get ctx() { return fresh(); }, api, ask, paced, edit: () => u8([...u.ram(0xb9d0, 66), ...u.ram(0xc07f, 18)]), combi: () => u.ram(0xc091, 47) };
}
const answers = (b) => { const t = Buffer.from(b).toString('hex'), n = (f) => t.split(`f0423013${f}f7`).length - 1; return [n('23'), n('24')]; };

test('every value of every setting: the unit has it, and shows what the page shows', opt, () => {
  const x = start(), d = P.initProgram(), bad = [];
  x.paced(program.sendAll.build(d, x.ctx)); assert.deepEqual(x.edit(), d);
  for (const fxMode of [null, 1, 0, 2, 3, 4, 5]) for (const p of P.PARAMS) {
    if ((p.group === P.G.fx) !== (fxMode !== null)) continue;
    if (p.key === 'fxMode') { writeParam(d, p, fxMode); x.paced(program.sendParam(p, fxMode, d, x.ctx)); x.u.run(30); assert.deepEqual(x.edit(), d, `effect mode ${fxMode}`); continue; }
    if (P.numberOf(p, d) === null) continue;
    const top = P.topOf(p, d), vs = top > 31 ? [...new Set([0, 1, 2, 7, top >> 2, top >> 1, top - 1, top])] : Array.from({ length: top + 1 }, (_, i) => i);
    for (const v of p.key === 'fxTime' && fxMode === 0 ? Array.from({ length: 128 }, (_, i) => i) : vs) {
      d[p.offset] = v; x.paced(program.sendParam(p, v, d, x.ctx)); x.u.run(20); assert.deepEqual(x.edit(), d, `${p.key} ${v}`);
      const text = formatParam(p, v - (p.bias || 0)).replace(/ ms$|OSC /g, ''), t = x.u.lcd()[1].replace(/([-+]) (\d)/g, '$1$2').replace(/O N/g, 'ON').trim().split(/ +/), no = P.numberOf(p, d);
      // the page shows its number, then the values; before the effect's values there is its mode
      const used = P.FX_MAX[d[P.FX]].filter((m) => m !== undefined).length, shown = no > 120 ? t[t.length - used + no - 121] : t[1 + (no & 7)];
      const want = { Triangle: 'TRI', Sawtooth: 'SAW', Square: 'SQUR', 'Sample & Hold': 'S/H' }[text] ?? text.toUpperCase();
      if (shown.replace(/^\+/, '') !== want && Number(shown) !== Number(want)) bad.push(`${p.key} ${v}: ${t.join(' ')} / ${text}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('programs stored and read back, all of them; memory protect; the bank sent back', opt, async () => {
  const x = start(), { slots } = program;
  assert.equal(P.nameOf(await program.fetch(x.api)), 'initial@@@');
  const some = [0, 7, 55, 99].map((i) => [i, anyProgram()]);
  for (const [i, d] of some) { x.paced(slots.store(0, i, x.ctx, d)); assert.deepEqual(x.u.ram(0xa008 + 66 * i, 66), P.packProgram(d), String(i)); assert.ok(await slots.stored(x.api, 0, i, d)); }
  for (const [i, d] of some) assert.deepEqual(await slots.fetch(x.api, 0, i), d, String(i));
  const names = []; await slots.scanBank(x.api, 0, (i, n) => { names[i] = n; }); assert.equal(names[99], P.nameOf(some[3][1]));
  const all = Array.from({ length: 100 }, anyProgram), work = x.u.ram(0xa000, 8); assert.equal(fnOf(x.ask(M.all(x.ctx, all))), 0x23);
  all.forEach((d, i) => assert.deepEqual(x.u.ram(0xa008 + 66 * i, 66), P.packProgram(d), String(i))); assert.deepEqual(X.programsOf(x.ask(M.requestAll(x.ctx))), all); assert.deepEqual(x.u.ram(0xa000, 8), work);
  const y = start({ protect: true }), d = anyProgram(); y.paced(slots.store(0, 9, y.ctx, d)); assert.equal(await slots.stored(y.api, 0, 9, d), false); assert.equal(fnOf(y.ask(M.all(y.ctx, all))), 0x24);
});

test('combinations: every keyboard mode live, stored, as a bank', opt, async () => {
  const x = start(), { slots } = combination, kept = [];
  await combination.fetch(x.api);
  for (let i = 0; i < 10; i++) {
    const d = anyCombi([1, 2, 3, 3, 0][i % 5]); x.paced(combination.sendParam(combination.params[1], 0, d, x.ctx)); assert.ok(P.sameCombi(x.combi(), d), `${x.combi()} / ${d}`);
    x.paced(slots.store(0, i, x.ctx, d)); assert.ok(P.sameCombi(P.unpackCombi(x.u.ram(0xbe50 + 38 * i, 38)), d), String(i)); kept.push(d);
  }
  for (const i of [1, 2, 9]) { assert.ok(await slots.stored(x.api, 0, i, kept[i])); assert.ok(P.sameCombi(await slots.fetch(x.api, 0, i), kept[i])); }
  const back = [...kept].reverse(); assert.equal(fnOf(x.ask(M.combis(x.ctx, back))), 0x23); assert.deepEqual(X.combisOf(x.ask(M.requestCombis(x.ctx))), back);
  // what each keyboard mode shows
  x.paced(combination.sendAll.build(P.setKeyboard(new Uint8Array(47), 3), x.ctx)); x.u.press('COMBI PARAMETER'); x.u.press('7'); x.u.run(60); assert.match(x.u.lcd()[0], /RECEIVE CH\. +1: 1 +2: 2/);
});

test('from any mode, and out of the state a wrong message leaves', opt, async () => {
  const x = start(), d = anyProgram();
  for (const key of ['COMBINATION', 'COMBI PARAMETER', 'FUNCTION', 'VOICE PARAMETER', 'PROGRAM', 'LAYER', 'DOUBLE', 'MULTI']) {
    x.u.press(key); x.u.run(100); x.paced(program.sendAll.build(d, x.ctx)); assert.deepEqual(x.edit(), d, key);
    x.u.press(key); x.u.run(100); await program.fetch(x.api); x.u.press(key); x.u.run(100); await combination.fetch(x.api);
  }
  x.ask(M.value(x.ctx, 3, 1)); x.ask(M.request(x.ctx)); assert.equal(fnOf(x.ask(M.askMode(x.ctx))), 0x24, 'the unit is stuck'); await program.fetch(x.api);
  // the page's changes in Program mode keep the sound that is being edited
  x.paced(program.sendAll.build(d, x.ctx)); d[0] ^= 1; x.paced(program.sendParam(P.BY_KEY.get('pitch1'), 0, d, x.ctx)); x.u.run(20); assert.deepEqual(x.edit(), d); await program.fetch(x.api); assert.deepEqual(x.edit(), d);
  assert.equal(stateOf(x.ctx).mode, 0);
});

test('panel edits heard here; who it answers', opt, async () => {
  const x = start(), hear = (d) => { let e = d; const b = [...x.u.sent()]; while (b.length) { const n = b[0] === 0xf0 ? b.indexOf(0xf7) + 1 : (b[0] & 0xe0) === 0xc0 ? 2 : 3; e = program.receive(u8(b.splice(0, n)), e, x.ctx) ?? e; } return e; };
  let d = await program.fetch(x.api); x.u.press('VOICE PARAMETER'); x.u.press('3'); for (const k of ['UP', 'UP', 'RIGHT', 'UP', 'DOWN', 'UP']) x.u.press(k); x.u.adc[7] = 0x55; x.u.run(150); d = hear(d); assert.deepEqual(d, x.edit());
  x.u.press('PROGRAM'); x.u.press('4'); x.u.press('2'); x.u.run(200); x.u.sent();
  assert.equal(fnOf(x.ask([0xf0, 0x42, 0x40, 0xf7])), 0); for (const other of [[0xf0, 0x7e, 0x7f, 6, 1, 0xf7], M.askMode({ channel: 3 })]) assert.equal(fnOf(x.ask(other, 300)), 0x24, 'it refuses what is not for it'); assert.equal(fnOf(x.ask(M.askMode(x.ctx))), 0x42);
  // EXCLUSIVE is off after power-on: everything is refused, and the editor says so
  const off = start({ exclusive: false }); assert.equal(fnOf(off.ask(M.askMode(off.ctx), 300)), 0x24); await assert.rejects(() => program.fetch(off.api), /EXCLUSIVE/);
});

test('the editor\'s pace, with eight notes held', opt, () => {
  const x = start(), d = anyProgram(); for (let n = 0; n < 8; n++) x.u.wire([0x90, 40 + n * 5, 100]); x.u.run(60); x.u.sent();
  x.paced(program.sendAll.build(d, x.ctx)); assert.deepEqual(x.edit(), d);
  for (let n = 0; n < 8; n++) x.u.wire([0x90, 40 + n * 5, 100]); x.u.sent();
  const fast = P.PARAMS.filter((p) => p.group !== P.G.fx); for (let i = 0; i < 120; i++) { const p = fast[(i * 7) % fast.length]; d[p.offset] = rnd(P.topOf(p, d) + 1); x.paced(program.sendParam(p, 0, d, x.ctx)); }
  x.u.run(100); assert.deepEqual(x.edit(), d); assert.equal(answers(x.u.sent())[1], 0);
  for (let i = 0; i < 5; i++) { const e = anyProgram(); x.paced(program.slots.store(0, 30 + i, x.ctx, e)); assert.deepEqual(x.u.ram(0xa008 + 66 * (30 + i), 66), P.packProgram(e)); }
});

test('another maker, model or channel in the header: refused with 24, nothing taken', opt, async () => {
  const x = start(), d = Uint8Array.from(x.edit()); d[P.PARAMS[0].offset] ^= 1;
  await ignoresOthers({ write: M.dump(x.ctx, d), request: M.request(x.ctx), send: (m) => x.ask(m, 400), says: (a) => a.slice(8) === '24f7' });
});
