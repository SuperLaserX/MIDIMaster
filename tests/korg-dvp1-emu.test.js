// The DVP-1 editor against the unit's own program (tools/korg/dvp1/board.mjs and check.mjs, 850803).
// Skips without the image (it stays on this computer). The same at three speeds of the signal processors: node tools/korg/dvp1/check.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import fs from 'node:fs';
import def from '../js/devices/defs/korg-dvp1.js';
import * as P from '../js/devices/defs/korg-dvp1-params.js';
import { readParam, writeParam, paramRange } from '../js/core/model/memmap.js';

const TOOL = '../tools/korg/dvp1/check.mjs', K = fs.existsSync(new URL(TOOL, import.meta.url)) ? await import(TOOL) : null;
const opt = { skip: !K?.have() }, { PARAMS, M, BY_KEY, G, USED_IN, SIZE, OFF, initProgram, tidy, isDump, soundOf, fnOf, sameSound, progName } = P;
const c = { channel: 0 }, [program] = def.objects, { slots, sendParam } = program, u8 = (m) => Uint8Array.from(m), hex = (m) => [...m].map((b) => b.toString(16).padStart(2, '0')).join(' ');
const set = (d, o) => { for (const [k, v] of Object.entries(o)) writeParam(d, BY_KEY.get(k), v); return d; };
const valuesOf = (p) => { const { min, max } = paramRange(p); return p.options ? p.options.map(([v]) => v) : Array.from({ length: max - min + 1 }, (_, i) => min + i); };
let seed = 11; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x80000000;
const any = () => { const d = new Uint8Array(SIZE); for (const p of PARAMS) { const v = valuesOf(p); writeParam(d, p, v[Math.floor(rnd() * v.length)]); } return tidy(d); };
const numbered = PARAMS.filter((p) => p.panel), modeFor = (p) => USED_IN[p.group]?.[0] ?? 0;
/** A message at the cable's speed, then the pause the definition gives; a write waits for its answer, as the app does. */
const pace = (unit, out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]).map((m) => {
  const b = u8(m), wait = def.awaitOnSend(b); if (wait) { const r = unit.answer(b, wait.timeout); unit.b.run(def.gapAfter(b)); return r; }
  return unit.tell(b, Math.max(1, def.gapAfter(b)));
});
const ask = (unit, ctx = c) => { const r = unit.answer(M.request(ctx)); assert.ok(isDump(r), `answer ${hex(r)}`); return r.slice(5, 5 + SIZE); };
/** The app's side of a device for the definition's own reads. */
const apiOf = (unit, said = []) => { const data = {}, fresh = () => ({ channel: 0, names: {}, data }); return { get ctx() { return fresh(); }, g: { get ctx() { return fresh(); } }, send: (out) => pace(unit, out), toast: (t) => said.push(t),
  request: async (b, match, decode) => { const r = unit.answer(b); assert.ok(match(r), `answer to ${hex(b)}: ${hex(r)}`); return decode(r); } }; };

test('which unit: the model answer, its channel, ENABLE on 2, kept at power off', opt, () => {
  const u = new K.Unit();
  assert.equal(hex(u.answer(M.which(c))), 'f0 42 30 09 f7'); assert.equal(fnOf(u.answer(M.which(c))), 0);
  assert.equal(u.answer([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], 100).length, 0, 'no answer to the universal request');
  assert.equal(u.answer(M.request({ channel: 5 }), 100).length, 0); assert.equal(u.answer(M.which({ channel: 5 }), 100).length, 0, 'another channel: nothing');
  const first = ask(u); assert.deepEqual(first, u.program(0), 'the request gives the sound being played'); assert.deepEqual(u.edit(), u.program(0));
  // CHANNEL, parameter 83: the messages then carry that channel. OMNI (85, on) does not help.
  assert.equal(u.parameter(85).value, '1'); assert.equal(u.parameter(83).value, '1'); u.press(K.KEY.up); assert.equal(u.display().value, '2');
  assert.equal(u.answer(M.request(c), 100).length, 0); assert.equal(u.answer(M.request({ channel: 1 }))[2], 0x31); assert.equal(hex(u.answer(M.which({ channel: 1 }))), 'f0 42 31 09 f7');
  // ENABLE, parameter 84: on 1 the unit takes notes only
  assert.equal(u.parameter(84).value, '2'); u.press(K.KEY.down); assert.equal(u.display().value, '1');
  assert.equal(u.answer(M.request({ channel: 1 }), 100).length, 0); u.tell(M.select({ channel: 1 }, 9), 300); assert.deepEqual(u.edit(), first, 'no program change either');
  const off = new K.Unit({ nv: u.nv() }); assert.equal(off.parameter(83).value, '2'); assert.equal(off.parameter(84).value, '1', 'both kept at power off');
  off.press(K.KEY.up); assert.equal(off.answer(M.request({ channel: 1 })).length, 30);
  off.tell(M.select({ channel: 1 }, 64 + 9), 300); assert.deepEqual(off.edit(), off.program(9), 'program change 74 is 10'); assert.equal(off.display().program, '22');
});

test('every value of every setting, one at a time: the memory and the display', opt, () => {
  const u = new K.Unit(), d = initProgram(), bad = []; let n = 0; pace(u, M.dump(c, d)); u.idle(); assert.deepEqual(ask(u), d);
  for (const p of numbered) {
    set(d, { mode: modeFor(p) }); pace(u, sendParam(BY_KEY.get('mode'), 0, d, c)); u.idle();
    for (const v of valuesOf(p)) {
      writeParam(d, p, v); pace(u, sendParam(p, v, d, c)); u.idle(); n++;
      const now = u.parameter(p.panel), want = K.shownFor(p, v);
      if (now.parameter !== String(p.panel) || now.value !== want || !sameSound(u.edit(), d)) bad.push(`${p.panel} ${p.key} ${v}: ${now.parameter} "${now.value}" / "${want}"`);
    }
  }
  assert.deepEqual(bad, []); assert.equal(n, 576); assert.deepEqual(ask(u), d);
  // the three keys: lamps
  for (const mode of [0, 1, 2, 3]) for (const chorusOn of [0, 1]) for (const unisonOn of [0, 1]) {
    set(d, { mode, chorusOn, unisonOn }); pace(u, sendParam(BY_KEY.get('mode'), mode, d, c)); u.idle(); u.b.run(250); // the lamps follow a moment later
    const lamps = u.display().lamps & 0x3f; assert.equal(lamps, K.LAMP.mode[mode] | (chorusOn ? K.LAMP.chorus : 0) | (unisonOn ? K.LAMP.unison : 0), `mode ${mode} chorus ${chorusOn} unison ${unisonOn}`);
  }
  // and the keys themselves set what the page reads
  for (const [key, mode] of [['harmonize', 1], ['intWave', 2], ['pitchShift', 3], ['vocoder', 0]]) { u.press(K.KEY[key]); assert.equal(readParam(u.edit(), BY_KEY.get('mode')), mode, key); }
  const was = u.edit()[P.MODE_AT]; u.press(K.KEY.chorus); u.press(K.KEY.unison); assert.equal(u.edit()[P.MODE_AT], was ^ 0x0c, 'CHORUS is bit 3, UNISON bit 2');
});

test('each mode lets the panel select what the page shows; the panel stops where the page stops', opt, () => {
  const u = new K.Unit();
  for (const mode of [0, 1, 2, 3]) {
    const d = set(initProgram(), { mode }); pace(u, M.dump(c, d)); u.idle();
    for (const p of numbered) { assert.equal(u.parameter(p.panel).parameter === String(p.panel), !p.dynamic?.(d).hidden, `mode ${mode}: ${p.panel}`); }
  }
  // DOWN to the end, UP to the end: the lowest and highest value the unit itself sets
  for (const k of ['shift', 'track', 'window', 'bendPitch', 'keyNote', 'note1', 'coarse', 'fine', 'cEffect', 'detune']) {
    const p = BY_KEY.get(k), d = set(initProgram(), { mode: modeFor(p), keyNote: 60 }), list = valuesOf(p); pace(u, M.dump(c, d)); u.idle(); u.parameter(p.panel);
    for (let i = 0; i < list.length + 3; i++) u.press(K.KEY.down, 20); const low = u.edit();
    for (let i = 0; i < list.length + 3; i++) u.press(K.KEY.up, 20); const high = u.edit();
    if (k === 'note1') { assert.deepEqual([low[18], high[18]], [0x13, 0x0d], 'off at both ends, bit 5 clear'); assert.equal(readParam(low, p), OFF); assert.equal(readParam(high, p), OFF); continue; }
    assert.deepEqual([readParam(low, p), readParam(high, p)], [list[0], list.at(-1)], k); assert.deepEqual(tidy(high), high, k);
  }
});

test('what the settings do: every one changes what the signal processors are given', opt, () => {
  // a program, two notes, a glide, a bend: everything the two processors get, from the program on
  const heard = (d) => {
    const u = new K.Unit(), list = u.listen(); u.tell(M.dump(c, d)); u.idle(); u.b.run(Math.max(0, 4500 - u.ms));
    u.tell([0xb0, 65, 127], 20); u.tell([0x90, 60, 100], 200); u.tell([0x90, 64, 100], 150); u.tell([0xe0, 0, 0x7f], 150); u.tell([0x80, 60, 0, 0x80, 64, 0], 300);
    return list.join();
  };
  const base = (p) => set(initProgram(), { mode: modeFor(p), pInt: 8, mgPitch: 6, mgDca: 6, porta: 5, keyNote: 55, chorusOn: p.group === G.chord ? 0 : 1, unisonOn: [G.chord, G.harm].includes(p.group) ? 0 : 1, note2: 3, note3: 5, note4: 7, note5: 9 });
  const refs = new Map(), ref = (d) => { const k = d.join(); if (!refs.has(k)) refs.set(k, heard(d)); return refs.get(k); }, none = [];
  assert.equal(heard(base(PARAMS[1])), ref(base(PARAMS[1])), 'the same program twice: the same');
  for (const p of PARAMS) {
    const d = base(p), other = valuesOf(p).find((v) => v !== readParam(d, p) && !(p.key === 'mode' && v === 0)), e = d.slice(); writeParam(e, p, other);
    if (heard(e) === ref(d)) none.push(p.key);
  }
  assert.deepEqual(none, []);
});

test('the unit checks nothing it is sent; the editor sends only what the panel can set', opt, () => {
  const u = new K.Unit(), global = u.global();
  u.tell([0xf0, 0x42, 0x30, 9, 0x41, 14, 0x7f, 0xf7]); u.idle(); assert.equal(u.edit()[14], 0x7f, 'Fine 127 is stored');
  u.tell([0xf0, 0x42, 0x30, 9, 0x40, ...new Array(SIZE).fill(0x7f), 0xf7]); u.idle(); assert.deepEqual([...u.edit()], new Array(SIZE).fill(0x7f));
  // place 24 is a spare byte behind the program; places above it are refused, so no message reaches parameters 81 to 88
  for (let at = 24; at < 40; at++) { u.tell([0xf0, 0x42, 0x30, 9, 0x41, at, 0x2a, 0xf7]); u.idle(); }
  assert.deepEqual(u.global(), global); assert.equal(u.b.ram(0x8718)[0], 0x2a); assert.deepEqual([...u.edit()], new Array(SIZE).fill(0x7f));
  // the same wild sound through the editor
  const wild = new Uint8Array(SIZE).fill(0x7f); pace(u, program.sendAll.build(wild, c)); u.idle(); assert.deepEqual(u.edit(), tidy(wild));
  for (const p of numbered) { const d = set(tidy(wild), { mode: modeFor(p) }); pace(u, M.value(c, P.MODE_AT, d[P.MODE_AT])); u.idle(); assert.equal(u.parameter(p.panel).value, K.shownFor(p, readParam(d, p)), p.key); }
  // a program change loses the edit; the request then gives the stored program
  u.tell(M.select(c, 30)); assert.deepEqual(ask(u), u.program(30));
});

test('a whole send reaches the edit buffer only: the 64 programs stay, power off drops it', opt, () => {
  assert.equal(program.sendAll.memory, false);
  for (const write of [false, true]) {
    const u = new K.Unit({ write }); u.tell(M.select(c, 20)); u.idle(); const before = u.nv().slice(0, 64 * SIZE), d = set(initProgram(), { mode: 3, fine: 77 });
    pace(u, program.sendAll.build(d, c)); u.idle(); u.b.run(500);
    assert.deepEqual(u.edit(), d); assert.deepEqual(u.nv().slice(0, 64 * SIZE), before, 'no program is written, also with the WRITE switch on ENABLE');
    const next = new K.Unit({ nv: u.nv(), write }); assert.deepEqual(next.edit(), next.program(20), 'the stored program is back'); assert.deepEqual(next.nv().slice(0, 64 * SIZE), before); assert.equal(next.display().program, '35');
  }
});

test('programs stored and read back; the WRITE switch; the answer comes when the unit is done', opt, async () => {
  for (const period of [2, 8, 32]) {
    const u = new K.Unit({ write: true, period }), all = Array.from({ length: 64 }, any), global = u.global(), said = [], api = apiOf(u, said); let slow = 0;
    all.forEach((d, i) => { const [none, done] = pace(u, slots.store(0, i, c, d)); assert.equal(none.length, 0); assert.equal(fnOf(done), 0x21, `${period}: ${i}`); slow = Math.max(slow, u.took); });
    for (let i = 0; i < 64; i++) assert.deepEqual(u.program(i), all[i], `${period}: ${i}`);
    assert.equal(u.display().program, '88', 'a write selects the program');
    // read back the way the page does: select, then ask; the answer waits until the program is loaded
    for (const i of [63, 0, 17, 40, 5]) { assert.deepEqual(await slots.fetch(api, 0, i), all[i], `${period}: ${i}`); assert.equal(u.display().program, progName(i)); slow = Math.max(slow, u.took); }
    assert.ok(slow < 800, `an answer after ${slow} ms`);
    assert.equal(await slots.stored(api, 0, 9, all[9]), true);
    // DISABLE: refused, nothing written, and the page says so
    u.writeSwitch(false); const [, no] = pace(u, slots.store(0, 3, c, all[9])); assert.equal(fnOf(no), 0x22); assert.equal(def.awaitOnSend(u8(M.write(c, 3))).ok(no), false);
    assert.deepEqual(u.program(3), all[3]); assert.equal(await slots.stored(api, 0, 3, all[9]), false); assert.deepEqual(said, ['Is the WRITE switch of the DVP-1 on ENABLE?']); assert.deepEqual(u.edit(), all[9], 'the sound is back in the edit buffer');
    assert.deepEqual(u.global(), global, 'parameters 81 to 88 are untouched');
    const next = new K.Unit({ nv: u.nv(), period }); for (let i = 0; i < 64; i++) assert.deepEqual(next.program(i), all[i], 'kept at power off');
  }
});

test('the pace of edits: none lost at the editor\'s pauses; 32 wait in the unit', opt, () => {
  const keys = ['shift', 'window', 'pAttack', 'pDecay', 'aAttack', 'aRelease', 'mgRate', 'mgDelay', 'mgPitch', 'mgDca', 'bendPitch', 'porta', 'cSpeed', 'detune'];
  for (const period of [2, 8]) {
    const u = new K.Unit({ period }), d = initProgram(); pace(u, M.dump(c, d)); let most = 0;
    for (let i = 0; i < 200; i++) { const p = BY_KEY.get(keys[i % keys.length]), v = valuesOf(p); writeParam(d, p, v[(i * 7) % v.length]); pace(u, sendParam(p, 0, d, c)); most = Math.max(most, u.b.ram(0x877b)[0]); }
    u.idle(); assert.deepEqual(u.edit(), d, `period ${period}`); assert.ok(most <= 2, `${most} changes waiting`);
  }
  // sent without any pause: 32 are kept in turn; one setting moved fast ends on its last value even beyond that
  const u = new K.Unit(), d = initProgram(); pace(u, M.dump(c, d)); u.idle();
  for (let i = 0; i < 32; i++) { const p = BY_KEY.get(keys[i % keys.length]), v = valuesOf(p); writeParam(d, p, v[(i * 5 + 1) % v.length]); u.tell(sendParam(p, 0, d, c)); }
  u.idle(); assert.deepEqual(u.edit(), d);
  for (let v = 0; v < 100; v++) { writeParam(d, BY_KEY.get('fine'), v); u.tell(sendParam(BY_KEY.get('fine'), v, d, c)); } u.idle(); assert.deepEqual(u.edit(), d, 'a fast move of one setting');
  // slow signal processors (32 ms): the unit falls behind the editor's pauses, and one setting still ends right
  const s = new K.Unit({ period: 32 }), e = initProgram(); pace(s, M.dump(c, e));
  for (let v = 0; v < 100; v++) { writeParam(e, BY_KEY.get('fine'), v); pace(s, sendParam(BY_KEY.get('fine'), v, e, c)); } s.idle(20000); assert.deepEqual(s.edit(), e);
});

test('the complete dump: read from one unit, sent into another, the first left as it was', opt, async () => {
  const a = new K.Unit(), api = apiOf(a), edited = set(a.edit().slice(), { mode: 3, coarse: -5 }); pace(a, M.dump(c, edited)); a.idle();
  const results = []; let slow = 0;
  for (const step of def.fullDump) {
    const out = (step.bytes ?? def.requests[0].bytes)(api.ctx), list = Array.isArray(out[0]) ? out : [out], r = a.answer(list.flat(), step.timeout); slow = Math.max(slow, a.took);
    assert.ok(step.accept(r), `${step.label ?? step.request}: ${hex(r)}`); results.push({ step, messages: [r] });
  }
  assert.ok(slow < 800); assert.deepEqual(soundOf(results[0].messages[0]), edited);
  results.slice(1).forEach((r, i) => assert.deepEqual(r.messages[0].slice(5, 29), a.program(i), `program ${i}`));
  await def.afterFullDump({ results, ctx: api.ctx, send: async (m) => pace(a, m) }); a.idle(); assert.deepEqual(a.edit(), edited, 'the sound that was being edited is back');
  // into a unit with other programs
  const nv = a.nv(); for (let n = 0; n < 64; n++) nv.set(initProgram(), n * SIZE);
  const b = new K.Unit({ nv, write: true }), msgs = results.flatMap((r) => r.messages); assert.equal(msgs.length, 129); assert.match(def.sendQuestion(msgs), /11 to 88 \(64\) of the DVP-1/);
  for (const m of msgs) for (const y of def.rewriteOnSend(m, { channel: 0 }) ?? [m]) { const r = pace(b, y)[0]; if (fnOf(y) === 0x11) assert.equal(fnOf(r), 0x21); }
  for (let n = 0; n < 64; n++) assert.deepEqual(b.program(n), a.program(n), `program ${n}`);
  assert.equal(def.libraryItems(msgs).length, 65);
});

test('the simulator answers as the unit', opt, () => {
  const u = new K.Unit({ write: true }), sim = def.simulate(), s = sim.state; s.programs = Array.from({ length: 64 }, (_, n) => u.program(n)); s.edit = u.edit(); s.at = 0;
  const both = (m, what) => { const r = u.answer(u8(m), 400), t = (sim.handle(u8(m)) ?? []).flatMap((x) => [...x]); u.idle(); assert.equal(hex(r), hex(t), what); assert.deepEqual(u.edit(), Uint8Array.from(s.edit), what); };
  const d = any();
  for (const [m, what] of [[M.which(c), 'which'], [M.request(c), 'request'], [M.value(c, 7, 0x0f), 'value'], [M.value(c, 14, 0x7f), 'wild value'], [M.value(c, 24, 5), 'spare place'], [M.value(c, 30, 5), 'no place'], [M.request(c), 'request'],
    [M.dump(c, d), 'dump'], [M.request(c), 'request'], [M.write(c, 12), 'write'], [M.select(c, 40), 'select'], [M.request(c), 'request'], [M.select(c, 64 + 12), 'select 77'], [M.request(c), 'request'],
    [M.request({ channel: 3 }), 'other channel'], [[0xf0, 0x42, 0x30, 9, 0x40, 1, 2, 3, 0xf7], 'short dump'], [M.request(c), 'request']]) both(m, what);
  assert.deepEqual(u.program(12), d); assert.deepEqual(s.programs[12], d);
  u.writeSwitch(false); s.protect = true; both(M.write(c, 13), 'refused'); assert.deepEqual(u.program(13), Uint8Array.from(s.programs[13]));
});

test('another maker, model or channel in the header is ignored', opt, async () => {
  const u = new K.Unit(), d = Uint8Array.from(ask(u)); writeParam(d, PARAMS[0], valuesOf(PARAMS[0]).find((v) => v !== readParam(d, PARAMS[0])));
  await ignoresOthers({ write: M.dump(c, d), request: M.request(c), send: (m) => u.answer(m, 200) });
});
