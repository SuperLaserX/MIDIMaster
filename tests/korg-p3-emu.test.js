// The P3 editor against the unit's own program (tools/korg/p3/board.mjs and check.mjs).
// Skips without the image (it stays on this computer). The long check of every value on every timbre is `node tools/korg/p3/check.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import fs from 'node:fs';
import def from '../js/devices/defs/korg-p3.js';
import * as P from '../js/devices/defs/korg-p3-params.js';
import { writeParam } from '../js/core/model/memmap.js';

const TOOL = '../tools/korg/p3/check.mjs', K = fs.existsSync(new URL(TOOL, import.meta.url)) ? await import(TOOL) : null;
const opt = { skip: !K?.have() }, { M, fnOf, isDump, setupOf, BY_KEY, at, initSetup } = P, [multi] = def.objects, { stateOf, isAnswer } = def._test, u8 = (m) => Uint8Array.from(m);
const list = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]), hex = (m) => [...m].map((b) => b.toString(16).padStart(2, '0')).join(' ');
const set = (d, o) => { for (const [k, v] of Object.entries(o)) writeParam(d, BY_KEY.get(k), v); return d; };
const CTX = { channel: 0 };

/** The emulated unit with the app's side of a device: a message goes at the cable's speed, then the pause the definition gives. */
function start(o = {}) {
  const unit = new K.Unit(o), data = {}, fresh = () => ({ channel: 0, names: {}, data }), sent = [], obj = { data: null }, seen = { damaged: 0, none: 0 }; // the app makes ctx anew each time
  const paced = (out) => { for (const m of list(out)) { sent.push(u8(m)); unit.tell(m, Math.max(1, def.gapAfter(u8(m)))); } };
  const api = { get ctx() { return fresh(); }, g: { get ctx() { return fresh(); } }, get data() { return obj.data; }, toast() {}, send: paced, setData: (d) => { obj.data = d; },
    request: async (b, match, decode) => { sent.push(u8(b)); unit.u.sent(); const r = K.sysexOf(unit.tell(b, 45)); if (!r.length) { seen.none++; throw new Error('no answer'); } assert.ok(match(r), `answer to ${hex(b)}: ${r.length} bytes ${hex(r)}`); if (!isDump(r)) seen.damaged++; return decode(r); } };
  return { unit, sent, obj, api, paced, seen, get ctx() { return fresh(); } };
}
/** Setup i of a row in which every value of every setting occurs within 13 setups. */
function setup(i) {
  const d = new Uint8Array(P.SIZE); d[0] = 5;
  for (let t = 0; t < 8; t++) { const n = i * 8 + t; d.set([(n + i) % 2, P.SOUNDS[n % 10][0], n % 16, 21 + ((n * 23) % 88), 21 + ((n * 59 + 3) % 88), n % 7, (n * 37) % 100, n % 9, (n >> 1) % 2], at(t)); }
  return P.tidy(d);
}
const kept = (unit) => { const r = unit.u.ram(0x3800, 0x43), d = new Uint8Array(P.SIZE); d[0] = r[0x42] === 0xff ? 0x7f : r[0x42]; // the unit's memory in the message's form
  for (let t = 0; t < 8; t++) { const b = r.subarray(8 * t, 8 * t + 8); d.set([b[0] & 0x80 ? 0 : 1, b[1] & 0x80 ? 0x40 | (b[1] & 7) : b[1], b[0] & 15, b[2], b[3], ((b[4] << 24 >> 24) + 36) / 12, b[5], (b[6] << 24 >> 24) + 4, b[7]], at(t)); } return d; };

test('which unit: identity, the request and its answer, the channel, every mode', opt, () => {
  const unit = new K.Unit();
  const id = unit.tell(M.identity()); assert.equal(hex(id), 'f0 7e 00 06 02 42 1c 00 00 00 05 00 00 00 f7'); assert.equal(def.identity(id), true);
  assert.equal(def.identity(new K.Unit({ other: true }).tell(M.identity())), false, 'the program\'s second model is another instrument');
  const a = unit.tell(M.request(CTX), 45); assert.equal(a.length, 79); assert.ok(isDump(a)); assert.deepEqual(setupOf(a), initSetup(), 'a unit that has lost its memory holds the editor\'s Init');
  assert.equal(unit.tell(M.request({ channel: 5 }), 45).length, 0, 'another channel: nothing');
  // the request and a setup work in play mode, in the function list and in MULTI mode
  const d = setup(3); d[0] = 0x7f;
  for (const [mode, go] of [[0x10, () => {}], [0x20, () => unit.press('fn')], [0x40, () => { unit.press('sound1'); unit.multi(); }]]) {
    go(); assert.equal(unit.mode(), mode); unit.tell(M.dump(CTX, initSetup())); unit.tell(M.dump(CTX, d)); assert.deepEqual(unit.read(), P.tidy(d), `mode ${mode.toString(16)}`); assert.equal(unit.mode(), mode, 'the mode stays');
  }
  assert.equal(unit.tell(M.dump(CTX, d), 45).length, 0, 'a setup has no answer');
});

test('every value of every setting, sent by the editor, on the unit\'s display and in its memory', opt, async () => {
  const x = start({ card: K.testCard(5, 8) }), { unit } = x, values = P.PARAMS.map(() => new Set()); let shown = 0;
  x.obj.data = await multi.fetch(x.api);
  for (let i = 0; i < 13; i++) {
    const d = setup(i), p = P.PARAMS[1 + (i * 7) % 72]; x.paced(multi.sendParam(p, d[p.offset], d, x.ctx)); // a change of one value carries the whole setup
    assert.deepEqual(kept(unit), d, `setup ${i} in the unit's memory`);
    assert.deepEqual(K.wrongPages(unit, d), [], `setup ${i} on the display`); shown += 72;
    assert.deepEqual(await multi.fetch(x.api), d, `setup ${i} read back`); P.PARAMS.forEach((q, k) => values[k].add(d[q.offset]));
    assert.notEqual(unit.text().trim(), 'E.2');
  }
  assert.equal(shown, 936);
  P.PARAMS.slice(1, 10).forEach((q, k) => { const all = new Set(); for (let t = 0; t < 8; t++) for (const v of values[1 + 9 * t + k]) all.add(v); assert.equal(all.size, q.options ? q.options.length : q.max - q.min + 1, `${q.label}: every value was on the display`); });
  assert.ok(x.sent.every((m) => fnOf(m) !== null), 'every message of the editor is one the unit takes whole'); assert.equal(x.sent.filter((m) => fnOf(m) === 0x49).length, 13);
});

test('what the settings do to a played note (the writes to the tone generator)', opt, () => {
  const unit = new K.Unit().multi(), base = () => { const d = initSetup(); d[at(1)] = 0; return d; }; // one timbre: sound 1, channel 1, all keys
  /** The note's writes as register -> last value; the register's high digit is the voice. */
  const play = (o, ch = 0, key = 60, vel = 90) => { unit.tell(M.dump(CTX, set(base(), o))); const w = unit.note(ch, key, vel), r = new Map(); for (let i = 0; i + 1 < w.length; i += 2) r.set(w[i][1], w[i + 1][1]); return r; };
  const voice = (r) => [...r.keys()][0] >> 4, reg = (r, n) => r.get((voice(r) << 4) | n), init = play({});
  assert.equal(init.size, 9); assert.deepEqual([reg(init, 6), reg(init, 9), reg(init, 3), reg(init, 2)], [0, 0x80, 0xbf, 0xc0]);
  assert.equal(reg(play({ sound0: 1 }), 6), 1, 'Sound'); assert.equal(reg(play({ octave0: 1 }), 2), 0xd0, 'Octave: the octave above'); assert.equal(reg(play({ octave0: -1 }), 2), 0xb0);
  assert.equal(reg(play({}, 0, 72), 2), 0xd0, 'the same as the key an octave up');
  assert.deepEqual([99, 50, 0].map((v) => reg(play({ level0: v }), 9)), [0x80, 0xb1, 0xe3], 'Level: 99 is the loudest');
  assert.deepEqual([4, 0, -4].map((v) => reg(play({ detune0: v }), 3)), [0xb9, 0xbf, 0xc4], 'Detune: + is higher (C#4 is 93)'); assert.equal(reg(play({}, 0, 61), 3), 0x93);
  assert.ok(reg(play({}, 0, 60, 30), 5) < reg(init, 5), 'velocity');
  // on, the MIDI channel, the key window with both ends, two timbres on one key
  assert.equal(play({ on0: 0 }).size, 0, 'Timbre off'); assert.equal(play({ channel0: 4 }).size, 0); assert.equal(play({ channel0: 4 }, 4).size, 9, 'MIDI Channel');
  assert.deepEqual([60, 61, 72, 73].map((k) => play({ keyLow0: 61, keyHigh0: 72 }, 0, k).size), [0, 9, 9, 0], 'Key Window Bottom and Top'); assert.equal(play({ keyLow0: 72, keyHigh0: 60 }, 0, 66).size, 0, 'bottom above top: no key');
  assert.equal(play({ on1: 1 }).size, 18, 'two timbres on one channel: two voices');
  // Output: in use when function 9 of the unit is on; then output 2 is the second group of eight voices
  assert.ok(voice(play({ output0: 1 })) < 8);
  unit.press('multi'); for (let n = 0; n < 12 && unit.mode() !== 0x28; n++) unit.press('fn'); assert.equal(unit.text(), '9 0'); unit.press('up'); assert.equal(unit.text(), '9 1'); unit.press('sound1'); unit.multi();
  assert.ok(voice(play({ output0: 0 })) < 8); assert.ok(voice(play({ output0: 1 })) >= 8, 'Output 2');
  // received while a note sounds: volume and damper do something, pitch bend and poly after touch nothing
  unit.tell(M.dump(CTX, base())); unit.tell([0x90, 60, 90], 60); const count = (m) => { unit.u.tone.length = 0; unit.tell(m, 60); return unit.u.tone.length; };
  assert.equal(count([]), 0); assert.ok(count([0xb0, 7, 40]) > 0, 'volume'); assert.ok(count([0xb0, 64, 127]) > 0, 'damper'); assert.equal(count([0xe0, 0, 0x7f]), 0, 'no pitch bend'); assert.equal(count([0xa0, 60, 100]), 0);
});

test('a value outside its range: the unit stops with E.3 and keeps what came before; the editor never sends one', opt, () => {
  const TOP = [1, 6, 15, 108, 108, 6, 99, 8, 1], a = setup(2), b = setup(9); a[0] = b[0] = 0x7f; const A = P.tidy(a), B = P.tidy(b);
  for (let k = 0; k < 9; k++) {
    const unit = new K.Unit(); unit.tell(M.dump(CTX, A)); const m = M.dump(CTX, B); m[5 + at(3) + k] = TOP[k] + 1;
    assert.equal(fnOf(u8(m)), null, `value ${k + 1}`); assert.equal(def.skipOnSend(u8(m)), 'damaged message');
    assert.equal(unit.tell(m, 45).length, 0); assert.equal(unit.text(), ' E.3', `value ${k + 1}: the display`);
    const now = kept(unit); assert.deepEqual([...now.subarray(1, at(3))], [...B.subarray(1, at(3))], 'the timbres before it are new'); assert.deepEqual([...now.subarray(at(4))], [...A.subarray(at(4))], 'the timbres behind it are old');
    unit.press('up'); assert.notEqual(unit.text(), ' E.3', 'a button clears the display');
  }
  // too short: E.3 as well. A key below A0: E.3. Sound numbers 2 to 6 belong to the program's other model: taken as sound 1 or 2.
  const unit = new K.Unit(), short = M.dump(CTX, B); short.splice(40, 1); assert.equal(fnOf(u8(short)), null); unit.tell(short, 45); assert.equal(unit.text(), ' E.3');
  const low = M.dump(CTX, B); low[5 + at(0) + 3] = 20; const u2 = new K.Unit(); u2.tell(low, 45); assert.equal(u2.text(), ' E.3');
  for (const [s, keep] of [[2, 0], [5, 1], [6, 0]]) { const m = M.dump(CTX, initSetup()); m[5 + at(0) + 1] = s; const u = new K.Unit(); u.tell(m, 45); assert.notEqual(u.text(), ' E.3'); assert.equal(kept(u)[at(0) + 1], keep); assert.equal(setupOf(u8(m))[at(0) + 1], keep, 'the editor reads it the same way'); }
  for (const s of [7, 0x3f, 0x48, 0x7f]) { const m = M.dump(CTX, initSetup()); m[5 + at(0) + 1] = s; const u = new K.Unit(); u.tell(m, 45); assert.equal(u.text(), ' E.3', `sound ${s.toString(16)}`); assert.equal(fnOf(u8(m)), null); }
  // the factory messages of the program are never passed on
  assert.equal(def.skipOnSend(u8([0xf0, 0x42, 0x22, 0x1c, 0x10, 0, 0xf7])), 'factory message'); assert.equal(def.skipOnSend(u8([0xf0, 0x42, 0x4a, 0x49, 0x47, 0xf7])), 'factory message');
});

test('the card number: E.2 with another card or none; "Any" plays the card that is in', opt, () => {
  const show = (o, card, sound) => { const unit = new K.Unit(o), m = M.dump(CTX, initSetup()); m[5] = card; m[5 + at(0) + 1] = sound; unit.tell(m, 45); unit.multi(); unit.u.run(300); return [unit.text(), unit.u.ram(0x3842)[0]]; };
  assert.deepEqual(show({ card: K.testCard(5, 8) }, 5, 0x41), ['1 1', 5]); assert.deepEqual(show({ card: K.testCard(6, 8) }, 5, 0x41), [' E.2', 5], 'another card');
  assert.deepEqual(show({}, 5, 0x41), [' E.2', 5], 'no card'); assert.deepEqual(show({ card: K.testCard(6, 8) }, 0x7f, 0x41), ['1 1', 0xff], 'Any'); assert.deepEqual(show({}, 0x7f, 0x41), ['1 1', 0xff]);
  // a card number without a card sound gives E.2 too: tidy sends "Any" then, and the page hides the number
  assert.deepEqual(show({ card: K.testCard(6, 8) }, 5, 0), [' E.2', 5]); const d = set(initSetup(), { card: 5 }); assert.equal(M.dump(CTX, d)[5], 0x7f); assert.equal(BY_KEY.get('card').dynamic(d).hidden, true);
  // the unit itself writes the number of the card in the slot when a timbre gets a card sound on the panel
  const unit = new K.Unit({ card: K.testCard(9, 8) }); assert.equal(unit.page(0, 2), '2 1'); unit.press('up'); unit.press('up'); assert.equal(unit.text(), '2C1'); assert.equal(unit.read()[0], 9); assert.equal(unit.read()[at(0) + 1], 0x40);
});

test('pauses: three setups in a row overflow the unit\'s queue; the editor\'s pause keeps every one', opt, async () => {
  // no pause: the queue of 64 bytes fills (the unit works through a setup more slowly than it arrives)
  let top = 0, wrong = 0;
  for (let i = 0; i < 6; i++) {
    const unit = new K.Unit(), c = unit.u.cpu; unit.u.run(i * 7.3); let last;
    for (let n = 0; n < 3; n++) { last = setup(i + n * 4); last[0] = 0x7f; last = P.tidy(last); c.midiIn(M.dump(CTX, last)); while (c.rx.length) { unit.u.run(0.1); top = Math.max(top, unit.u.ram(0x2092)[0]); } }
    unit.u.run(80); if (!P.same(kept(unit), last)) wrong++;
  }
  assert.equal(top, 62, 'the queue was full'); assert.ok(wrong >= 5, `${wrong} of 6 rows of three were damaged`);
  // one setup alone: the queue stays low and is empty well inside the editor's pause
  const one = new K.Unit(), c = one.u.cpu; let high = 0; c.midiIn(M.dump(CTX, setup(3))); while (c.rx.length) { one.u.run(0.1); high = Math.max(high, one.u.ram(0x2092)[0]); }
  let ms = 0; while (one.u.ram(0x2092)[0] && ms < 100) { one.u.run(0.1); ms += 0.1; } assert.ok(high <= 30 && ms < 15, `queue ${high}, empty after ${ms.toFixed(1)} ms`); assert.ok(def.gapAfter(u8(M.dump(CTX, setup(3)))) >= 2 * ms);
  // the editor's way: 40 changes in a row, each a whole setup, then a read
  const x = start(), { unit } = x; x.obj.data = await multi.fetch(x.api); let d;
  for (let i = 0; i < 40; i++) { d = setup(i); d[0] = 0x7f; d = P.tidy(d); x.paced(multi.sendParam(BY_KEY.get('level0'), 0, d, x.ctx)); assert.deepEqual(kept(unit), d, `change ${i}`); }
  assert.deepEqual(await multi.fetch(x.api), d); assert.notEqual(unit.text(), ' E.3');
  // notes directly before a setup: three are no matter, ten overflow the queue (the Notes page says so)
  const noted = (n, gap) => { const u = new K.Unit().multi(), b = P.tidy(Object.assign(setup(5), { 0: 0x7f })); const notes = []; for (let q = 0; q < n; q++) notes.push(0x90, 40 + q * 3, 90); u.tell(notes, gap); u.tell(M.dump(CTX, b), 80); return P.same(kept(u), b); };
  assert.equal(noted(3, 0), true); assert.equal(noted(10, 0), false); assert.equal(noted(10, 50), true);
});

test('the unit\'s own faults: an answer with one byte twice is asked for again; a lost start stays until power-off; the panel\'s setup is taken', opt, async () => {
  // the unit puts its active sensing byte into the send queue in a way that now and then sends one byte twice: the editor asks again
  const x = start(), { unit } = x; let d = P.tidy(Object.assign(setup(6), { 0: 0x7f })); unit.tell(M.dump(CTX, d)); let seed = 12345; const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  let reads = 0, lost = -1;
  for (let n = 0; n < 700 && lost < 0; n++) { unit.u.run(rnd() * 3); try { assert.deepEqual(await multi.fetch(x.api), d, `read ${n}`); reads++; } catch (e) { if (e.message !== 'no answer') throw e; lost = n; } }
  assert.ok(x.seen.damaged >= 1 && x.seen.damaged < 15, `${x.seen.damaged} of ${reads} answers were damaged`); assert.equal(x.sent.length, reads + x.seen.damaged + (lost < 0 ? 0 : 1), 'each damaged answer was asked for once more');
  // the second fault: with the queue full, the active sensing byte and a byte of the answer take the same place. From then on the queue
  // sends one place ahead of what it holds: every message lacks its start, until the unit is switched off and on
  assert.ok(lost > 100, `the fault came at read ${lost}`); const q = unit.u.ram(0x20d3, 3); assert.equal(q[2], 0); assert.equal((q[0] - q[1]) & 63, 1);
  for (let k = 0; k < 3; k++) { const r = unit.tell(M.request(CTX), 45); assert.equal(r.length, 79); assert.equal(r.indexOf(0xf0), -1, 'no start'); assert.equal(K.sysexOf(r).length, 0); }
  assert.equal(unit.tell(M.identity(), 45).indexOf(0xf0), -1); unit.tell(M.dump(CTX, initSetup())); assert.deepEqual(kept(unit), initSetup(), 'it still takes a setup');
  const again = new K.Unit({ nv: unit.u.nv() }); assert.deepEqual(again.read(), initSetup(), 'after power-off and on it answers again'); assert.equal(def.identity(again.tell(M.identity())), true);
  // such an answer: one byte more, and never taken as a setup
  const raw = new K.Unit(); raw.tell(M.dump(CTX, d)); let bad = null; seed = 12345; for (let n = 0; n < 700 && !bad; n++) { raw.u.run(rnd() * 3); raw.u.sent(); const r = K.sysexOf(raw.tell(M.request(CTX), 45)); if (r.length && !isDump(r)) bad = r; }
  assert.ok(bad); assert.equal(bad.length, 80); assert.equal(isAnswer(bad), true); assert.equal(multi.receive(bad, d, { data: {} }), null); assert.equal(def.fullDump[0].accept(bad), false);
  let twin = -1; for (let i = 5; i < 79 && twin < 0; i++) if ([...bad.slice(0, i), ...bad.slice(i + 1)].every((v, k) => v === M.dump(CTX, d)[k])) twin = i; assert.ok(twin > 0, 'the answer with one byte twice');
  // from the panel: hold the velocity curve and function buttons (dF), press the parameter button
  const y = start(), ctx = y.ctx; d = P.tidy(Object.assign(setup(11), { 0: 0x7f })); y.unit.tell(M.dump(CTX, d)); y.unit.u.sent();
  y.unit.hold('touch'); y.unit.hold('fn'); assert.equal(y.unit.text(), ' dF'); y.unit.press('param'); y.unit.u.run(60); const out = y.unit.u.sent(); y.unit.hold('fn', false); y.unit.hold('touch', false);
  assert.equal(out.length, 79); assert.equal(stateOf(ctx).read, false); assert.deepEqual(multi.receive(out, initSetup(), y.ctx), d); assert.equal(stateOf(y.ctx).read, true); assert.equal(y.unit.mode(), 0x10, 'the unit is back in play mode');
});

test('the complete dump goes into a second unit; the setup stays at power-off, the function list in part', opt, () => {
  const a = new K.Unit({ card: K.testCard(5, 8) }), d = setup(8); a.tell(M.dump(CTX, d));
  const step = def.fullDump[0], answer = a.tell(step.bytes(CTX), 45); assert.ok(step.accept(answer));
  const items = def.libraryItems([answer]); assert.equal(items.length, 1); assert.deepEqual(items[0].data, d);
  const b = new K.Unit({ card: K.testCard(5, 8) }); for (const m of items[0].msgs.flatMap((raw) => def.rewriteOnSend(u8(raw), CTX))) { assert.equal(def.skipOnSend(u8(m)), null); b.tell(m, def.gapAfter(u8(m))); }
  assert.deepEqual(kept(b), d); assert.deepEqual(b.read(), d);
  // power off and on: the battery keeps the setup, the MIDI channel, program change and the output mode; omni (on), octave, transpose and tune start anew
  const fn = (u, n, presses) => { for (let i = 0; i < 12 && u.mode() !== 0x1f + n; i++) u.press('fn'); for (let i = 0; i < presses; i++) u.press('up'); return u.text(); };
  assert.equal(fn(b, 1, 2), '1 3'); assert.equal(fn(b, 2, 0), '2 1'); b.press('down'); assert.equal(b.text(), '2 0'); assert.equal(fn(b, 3, 1), '3 1'); assert.equal(fn(b, 6, 1), '6 1'); assert.equal(fn(b, 9, 1), '9 1');
  const again = new K.Unit({ nv: b.u.nv(), card: K.testCard(5, 8) }); assert.equal(again.tell(M.request(CTX), 45).length, 0, 'the unit is on channel 3 now');
  assert.deepEqual(setupOf(again.tell(M.request({ channel: 2 }), 45)), d); assert.equal(fn(again, 1, 0), '1 3'); assert.equal(fn(again, 2, 0), '2 1', 'omni is on again'); assert.equal(fn(again, 3, 0), '3 1'); assert.equal(fn(again, 6, 0), '6 0'); assert.equal(fn(again, 9, 0), '9 1');
});

test('another maker, model or channel in the header is ignored', opt, async () => {
  const unit = new K.Unit(); await ignoresOthers({ write: M.dump(CTX, setup(3)), request: M.request(CTX), send: (m) => unit.tell(m, 60) });
});
