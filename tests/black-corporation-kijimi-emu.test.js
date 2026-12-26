// Kijimi: the editor's messages, values and texts against the unit's own OS 2.0.0, run in tools/blackcorp/kx_unit.mjs.
// Skips without the emulator and its memories (both stay on this computer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test } from '../js/devices/defs/black-corporation-kijimi.js';
import * as P from '../js/devices/defs/black-corporation-kijimi-params.js';
import { tuningInit, decodeTuning, tuningName, setKeyPitch, setTuningName, isTuning } from '../js/devices/defs/oberheim-ob6-tuning.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const tool = await import('../tools/blackcorp/kx_unit.mjs').catch(() => null);
const opt = { skip: !tool?.ready('k200') };
const unit = opt.skip ? null : tool.open('k200', def.gapAfter);
const { M } = _test; const ctx = { channel: 0 };
const program = def.objects.find((o) => o.key === 'program'); const tuning = def.objects.find((o) => o.key === 'tuning');
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const seen = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
const values = (p) => (p.options ? p.options.map((o) => o[0]) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i));
const random = rng(148); const pick = (a) => a[Math.floor(random() * a.length)];
const any = (individual) => { const d = P.initProgram(); for (const p of P.PARAMS) writeParam(d, p, pick(values(p))); d[124] = individual ? 1 : 0; d[229] = individual ? 1 : 0; return P.stamped(d); };
/** The sound playing, as the unit reports it. */
const playing = () => { const m = unit.ask(M.playing()).map((r) => M.parse(r)).find((x) => x?.command === 0x14); return Uint8Array.from(m.data); };
const alike = (got, want, what, params = P.PARAMS) => { for (const p of params) assert.equal(got[p.place], want[p.place], `${what}: ${p.key}`); };
const liveParams = P.PARAMS.filter((p) => program.sendParam(p, values(p)[0], P.initProgram(), ctx));

test('stored where the editor says, played and read back whole, both modes', opt, () => {
  unit.reset();
  const cases = _test.BANKS.filter((b) => b[2]).map(([bank], k) => [bank, (k * 37) % 128, any(k & 1)]);
  for (const [bank, n, d] of cases) { unit.send(program.slots.store(bank, n, ctx, d), 60); assert.deepEqual(Array.from(unit.place(bank, n)).map((x) => x & 127), Array.from(d), `${bank}`); }
  for (const [bank, n, d] of cases) {
    unit.send(program.slots.recall(bank, n, ctx), 150); alike(playing(), d, `bank ${bank}`, P.PARAMS.filter((p) => d[124] || p.section !== 'own')); // (the unit clears the LFOs of the Individual mode in a program that does not use it)
    const got = M.programIn(unit.ask(M.request(bank, n))[0]); assert.deepEqual([got.bank, got.number], [bank, n]); assert.deepEqual(Array.from(got.data), Array.from(d));
  }
});

test('programs of older versions: read as the unit plays them', opt, () => {
  unit.reset(); const old = any(false); old.set([2, 1, 2, 1], 252); for (let i = 0; i < 47; i++) old[i] = (i * 31 + 5) % 70;
  for (const [bank, where] of [[3, 'user'], [10, 'factory']]) {
    unit.flash.set(old, 0x2000 + bank * 0x8000 + 9 * 256); unit.send(program.slots.recall(bank, 9, ctx), 150);
    const got = playing(), want = P.modern(old, where); for (let i = 0; i < 47; i++) assert.equal(got[i], want[i], `${where} ${i} (${old[i]})`);
  }
});

test('every knob and button, changed: the unit holds the value and nothing else moves', opt, () => {
  unit.reset(); unit.send(program.sendAll.build(P.initProgram(), ctx), 20); const d = Uint8Array.from(playing()); assert.equal(liveParams.length, 81);
  for (let k = 0; k < 7; k++) { // each round gives every control another value; then all of the sound must be as the editor has it
    const msgs = liveParams.flatMap((p, i) => { const all = values(p), v = p.options ? all[(k + i) % all.length] : [0, 127, 64, 1, 63, 126, 37][(k + i) % 7]; writeParam(d, p, v); return list(program.sendParam(p, v, d, ctx)); });
    unit.send(msgs, 40); assert.deepEqual(Array.from(playing().subarray(0, 129)), Array.from(d.subarray(0, 129)), `round ${k}`);
  }
});

test('all of them at once, and the controllers of the panel in the editor', opt, () => {
  for (let k = 0; k < 4; k++) { unit.reset(); const d = any(false); unit.send(program.sendAll.build(d, ctx), 20); alike(playing(), d, `all ${k}`, liveParams); }
  unit.reset(); const mine = Uint8Array.from(playing());
  for (let k = 0; k < 6; k++) { // any value of any controller: the unit and the editor choose the same
    const msgs = Array.from({ length: 60 }, () => [0xb0, pick([9, 14, 15, ...Array.from({ length: 87 }, (_, i) => i + 32)]), Math.floor(random() * 128)]).filter((m) => m[1] < 119);
    unit.send(msgs, 60); for (const m of msgs) P.controller(mine, 0, m[1], m[2]); alike(playing(), mine, `round ${k}`, liveParams);
  }
  // the knobs themselves
  unit.reset(); unit.u.pots = Array(48).fill(500); unit.settle(3e7); unit.out(); unit.u.sent.length = 0; const d = Uint8Array.from(playing());
  for (const i of [0, 13, 21, 30, 40]) unit.u.pots[i] = 100 + 20 * i; unit.settle(4e7);
  const din = unit.u.sent.splice(0); let status = 0; const cc = []; for (let i = 0; i < din.length;) { if (din[i] & 0x80) status = din[i++]; if ((status & 0xf0) === 0xb0) cc.push([status & 15, din[i], din[i + 1]]); i += 2; }
  assert.ok(cc.length >= 5); for (const [ch, n, v] of cc) P.controller(d, ch, n, v); const now = playing(); for (let i = 0; i < 47; i++) assert.ok(Math.abs(d[i] - now[i]) <= 1, `knob ${i}: ${d[i]} ${now[i]}`);
});

test('the texts of the knobs are the unit\'s', opt, () => {
  unit.reset(); const all = Array.from({ length: 128 }, (_, i) => i); let n = 0;
  for (const p of P.PARAMS.filter((x) => x.place < 47 && !x.options)) {
    for (const s of [{ 57: 1, 87: 100, 88: 10, 233: 100, 234: 10, 125: 20, 126: 20 }, { 57: 3, 87: 40, 88: 2, 233: 7, 234: 5, 125: 6, 126: 13 }]) {
      const d = P.initProgram(); for (const [k, v] of Object.entries(s)) d[k] = v; const q = seen(p, d);
      const got = unit.texts(p.place, all, { 9: s[57], 39: s[87], 40: s[88], 67: s[233], 68: s[234], 63: s[125], 64: s[126] });
      got.forEach((t, v) => { const a = parseFloat(t.split('|').at(-1).replace('*', '')), b = parseFloat(formatParam(q, v)); n++; assert.ok(Math.abs(a - b) < (/rate/.test(p.key) ? 0.0101 : /^adsr/.test(p.key) ? 0.00101 : 1e-6), `${p.key} ${v}: ${t}, ${formatParam(q, v)}`); });
    }
  }
  assert.ok(n > 12000);
});

test('microtuning: the unit plays, saves and returns what was sent', opt, () => {
  unit.reset(); const t = setTuningName(tuningInit(), 'Mine'); for (let k = 0; k < 120; k++) setKeyPitch(t, k, 700 * k + 5000);
  unit.send(list(tuning.sendAll.build(t, ctx)), 300); assert.deepEqual(Array.from(M.parse(unit.ask(M.tuningState())[0]).data), [1]);
  const names = [0, 5].map((i) => String.fromCharCode(...M.parse(unit.ask(M.tuningName(i))[0]).data.slice(1))); assert.ok(names.every((x) => /empty/.test(x)));
  unit.send([M.tuningSave('Mine')], 300); unit.u.pin['40400@0'] = 14; unit.settle(3e6); unit.u.pin['40400@0'] = 15; unit.settle(4e7); // ENTER on its save page
  assert.match(String.fromCharCode(...M.parse(unit.ask(M.tuningName(0))[0]).data.slice(1)), /^Mine/);
  const back = decodeTuning(unit.ask(M.tuningRequest(0), 600).find((m) => isTuning(m))).data; assert.equal(tuningName(back).trim(), 'Mine'); assert.deepEqual(Array.from(back.subarray(17, 377)), Array.from(t.subarray(17, 377)));
  unit.send([M.tuningOn(0)], 50); assert.deepEqual(Array.from(M.parse(unit.ask(M.tuningState())[0]).data), [0]);
});

test('messages of another unit are ignored; the version', opt, () => {
  unit.reset(); const d = any(false), other = (m) => { const x = Array.from(m); x[4] = 3; return x; }, stranger = (m) => { const x = Array.from(m); x[3] = 7; return x; };
  assert.deepEqual(Array.from(M.parse(unit.ask(M.hello())[0]).data), [2, 0, 0]);
  for (const f of [other, stranger]) { const was = unit.flash.slice(0x2000, 0x60000); unit.send(program.slots.store(0, 0, ctx, d).map(f), 60); assert.deepEqual(unit.flash.slice(0x2000, 0x60000), was); assert.equal(unit.ask(f(M.playing())).length, 0); assert.equal(unit.ask(f(M.request(0, 0))).length, 0); }
});
