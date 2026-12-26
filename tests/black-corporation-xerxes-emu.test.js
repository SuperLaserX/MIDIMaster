// Xerxes: the editor's messages, values and texts against the unit's own OS 1.1.1, run in tools/blackcorp/kx_unit.mjs.
// Skips without the emulator and its memories (both stay on this computer).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def, { _test } from '../js/devices/defs/black-corporation-xerxes.js';
import * as P from '../js/devices/defs/black-corporation-xerxes-params.js';
import { tuningInit, decodeTuning, setKeyPitch, setTuningName, isTuning, tuningName } from '../js/devices/defs/oberheim-ob6-tuning.js';
import { formatParam, writeParam } from '../js/core/model/memmap.js';
import { rng } from '../js/devices/generic/generator.js';

const tool = await import('../tools/blackcorp/kx_unit.mjs').catch(() => null);
const opt = { skip: !tool?.ready('x111') };
const unit = opt.skip ? null : tool.open('x111', def.gapAfter);
const { M } = _test; const ctx = { channel: 0 };
const program = def.objects.find((o) => o.key === 'program'); const tuning = def.objects.find((o) => o.key === 'tuning');
const list = (o) => (!o ? [] : typeof o[0] === 'number' ? [o] : o);
const seen = (p, d) => ({ ...p, ...(p.dynamic?.(d, ctx) ?? {}) });
const values = (p) => (p.options ? p.options.map((o) => o[0]) : Array.from({ length: p.max - p.min + 1 }, (_, i) => p.min + i));
const random = rng(149); const pick = (a) => a[Math.floor(random() * a.length)];
const any = () => { const d = P.initProgram(); for (const p of P.PARAMS) writeParam(d, p, pick(values(p))); return P.stored(d); };
/** The sound playing, from the unit's memory: it has no message for it. */
const playing = () => { const d = new Uint8Array(130); d.set(unit.knobs()); d.set(unit.settings(90), 40); return d; };
const alike = (got, want, what, params) => { for (const p of params) assert.equal(got[p.place], want[p.place], `${what}: ${p.key}`); };
const held = P.PARAMS.filter((p) => p.section !== 'own');
const liveParams = held.filter((p) => values(p).some((v) => program.sendParam(p, v, P.initProgram(), ctx)));
const lastOf = (b) => b.slice(0, 154);

test('stored where the editor says, played and read back whole', opt, () => {
  unit.reset(); const cases = _test.BANKS.filter((b) => b[2]).map(([bank], k) => [bank, (k * 37) % 128, any()]);
  for (const [bank, n, d] of cases) unit.send(program.slots.store(bank, n, ctx, d), 260);
  for (const [bank, n, d] of cases) {
    const got = M.programIn(unit.ask(M.request(bank, n))[0]); assert.deepEqual([got.bank, got.number], [bank, n]); assert.deepEqual(Array.from(got.data), Array.from(d));
    unit.send(program.slots.recall(bank, n, ctx), 200); alike(playing(), d, `bank ${bank}`, held);
  }
  const factory = M.programIn(unit.ask(M.request(2, 5))[0]).data; for (const p of held) assert.ok(values(p).includes(p.get ? p.get(factory) : factory[p.place]), `factory: ${p.key} ${factory[p.place]}`);
  assert.deepEqual(Array.from(lastOf(P.stored(factory))), Array.from(lastOf(factory)));
});

test('every knob and button, changed: the unit holds the value and nothing else moves', opt, () => {
  unit.reset(); unit.send(program.sendAll.build(P.initProgram(), ctx), 400); const d = Uint8Array.from(playing()); assert.equal(liveParams.length, 69);
  const reach = (x) => liveParams.filter((p) => !p.sends || p.sends.has(x[p.place])); // ("both" has no controller)
  alike(d, P.initProgram(), 'init', reach(P.initProgram()));
  for (const p of liveParams.filter((x) => x.options)) for (const v of values(p)) { // one by one
    const m = list(program.sendParam(p, v, d, ctx)); if (!m.length) { assert.ok(v === 3 || p.key === 'playback'); continue; }
    writeParam(d, p, v); unit.send(m, 20); const now = playing(); assert.deepEqual(Array.from(now.subarray(40)), Array.from(d.subarray(40)), `${p.key} ${v}`);
  }
  const knobs = liveParams.filter((x) => !x.options);
  for (let k = 0; k < 7; k++) {
    unit.send(knobs.flatMap((p, i) => { const v = [0, 127, 64, 1, 63, 126, 37][(k + i) % 7]; writeParam(d, p, v); return list(program.sendParam(p, v, d, ctx)); }), 700);
    alike(playing(), d, `round ${k}`, knobs);
  }
});

test('all of them at once, on the unit\'s channels', opt, () => {
  for (const channel of [0, 1, 6]) {
    unit.reset(); const d = any(); if (random() < 0.5) d[94] = 0; else d[96] = 0; for (const p of liveParams) if (p.sends && !p.sends.has(d[p.place])) d[p.place] = p.options[0][0];
    unit.send(program.sendAll.build(d, { channel }), 800); alike(playing(), d, `channel ${channel + 1}`, liveParams);
  }
  // any controller: the unit and the editor's demo unit do the same
  unit.reset(); const mine = P.initProgram(); mine.set(playing());
  for (let k = 0; k < 6; k++) {
    const msgs = Array.from({ length: 50 }, () => { const b = random() < 0.6; return [b ? 0xb1 : 0xb0, b ? pick([...Array.from({ length: 23 }, (_, i) => 40 + i), 65, 66, 67, 68, 69, 70]) : pick(P.KNOB_CC), Math.floor(random() * 128)]; });
    unit.send(msgs, 800); for (const m of msgs) P.controller(mine, m[0] & 15, m[1], m[2]); alike(playing(), mine, `round ${k}`, liveParams);
  }
});

test('the texts of the knobs are the unit\'s', opt, () => {
  unit.reset(); const all = Array.from({ length: 128 }, (_, i) => i); let n = 0;
  for (const p of P.PARAMS.filter((x) => x.place < 39)) for (const s of [{ 67: 2, 68: 40, 69: 1, 70: 2, 72: 0 }, { 67: 7, 68: 13, 69: 3, 70: 9, 72: 0 }]) {
    const d = P.initProgram(); for (const [k, v] of Object.entries(s)) d[40 + Number(k)] = v; const q = seen(p, d); const first = p.key.startsWith('lfo2.'); const got = unit.texts(p.place, all, { ...s, 40: first ? 1 : 0 });
    got.forEach((t, v) => { const a = parseFloat(t), b = parseFloat(formatParam(q, v)); n++; assert.ok(Math.abs(a - b) < 1e-6, `${p.key} ${v}: ${t}, ${formatParam(q, v)}`); });
  }
  assert.ok(n > 8000);
});

test('microtuning: the unit plays, saves and returns what was sent; other messages', opt, () => {
  unit.reset(); const t = setTuningName(tuningInit(), 'Mine'); for (let k = 0; k < 120; k++) setKeyPitch(t, k, 700 * k + 5000);
  unit.send(list(tuning.sendAll.build(t, ctx)), 300); assert.deepEqual(Array.from(M.parse(unit.ask(M.tuningState())[0]).data), [1]);
  unit.send([M.tuningSave('Mine')], 300); unit.u.keys = new Set([14]); unit.settle(3e6); unit.u.keys = new Set(); unit.settle(4e7); // ENTER on its save page
  assert.match(String.fromCharCode(...M.parse(unit.ask(M.tuningName(0))[0]).data.slice(1)), /^Mine/);
  const back = decodeTuning(unit.ask(M.tuningRequest(0), 600).find((m) => isTuning(m))).data; assert.equal(tuningName(back).trim(), 'Mine'); assert.deepEqual(Array.from(back.subarray(17, 377)), Array.from(t.subarray(17, 377)));
  unit.send([M.tuningOn(0)], 50); assert.deepEqual(Array.from(M.parse(unit.ask(M.tuningState())[0]).data), [0]);
  assert.deepEqual(Array.from(M.parse(unit.ask(M.hello())[0]).data), [1, 1, 1]); assert.equal(unit.ask(M.playing()).length, 0, 'it does not send the sound playing');
  unit.reset(); const d = any(); for (const at of [4, 3]) { const f = (m) => { const x = Array.from(m); x[at] = at === 4 ? 2 : 7; return x; }; const was = unit.flash.slice(0, 0x80000); unit.send(program.slots.store(0, 0, ctx, d).map(f), 260); assert.deepEqual(unit.flash.slice(0, 0x80000), was); assert.equal(unit.ask(f(M.request(0, 0))).length, 0); }
});
