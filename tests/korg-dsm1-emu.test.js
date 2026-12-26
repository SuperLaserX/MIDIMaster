// The DSM-1 editor against the unit's own programs 1.3 (tools/korg/dsm1/board.mjs and check.mjs).
// Skips without the images (they stay on this computer). The long check of every page is `node tools/korg/dsm1/check.mjs`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ignoresOthers } from './helpers/korg-wrong-header.js';
import fs from 'node:fs';
import def from '../js/devices/defs/korg-dsm1.js';
import * as P from '../js/devices/defs/korg-dsm1-params.js';
import { writeParam } from '../js/core/model/memmap.js';

const TOOL = '../tools/korg/dsm1/check.mjs', K = fs.existsSync(new URL(TOOL, import.meta.url)) ? await import(TOOL) : null;
const opt = { skip: !K?.have() }, { M, fnOf, BY_KEY, COMBI_KEY } = P, [program, combination, multisound] = def.objects, { stateOf } = def._test, u8 = (m) => Uint8Array.from(m);
const split = (b) => { const out = []; let at = 0; for (let i = 0; i < b.length; i++) if (b[i] === 0xf7) { out.push(u8(b.slice(at, i + 1))); at = i + 1; } return out; };
const list = (out) => (Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]);

/** The emulated unit with the app's side of a device: a message goes at the cable's speed; the next one waits for the answer where the
 *  definition says so, and for the pause the definition gives (counted from the message's end). */
function start(g = {}) {
  const unit = new K.Unit(), data = {}, fresh = () => ({ channel: 0, names: {}, data }), sent = [], errors = [], obj = { data: null }; // the app makes ctx anew each time
  const now = () => unit.u.voice.cycles / 3000;
  const one = (m, wait) => {
    sent.push(u8(m)); const gap = Math.max(1, def.gapAfter(u8(m)));
    unit.u.sent(); unit.u.voice.midiIn(Array.from(m)); while (unit.u.voice.rx.length) unit.u.run(1);
    const t0 = now(), from = unit.u.at; let got = [];
    const answers = () => split(unit.u.voice.sent(from).filter((x) => x < 0xf8));
    if (wait) for (let t = 0; t < 3000 && !(got = answers()).some(wait); t++) unit.u.run(1);
    if (now() - t0 < gap) unit.u.run(gap - (now() - t0));
    got = answers(); unit.u.sent(); return got;
  };
  const paced = (out) => list(out).flatMap((m) => one(m, def.awaitOnSend(u8(m))?.answer));
  const api = { get ctx() { return fresh(); }, g: { get ctx() { return fresh(); }, error: (e) => errors.push(e.message), setSlotName() {}, ...g }, get data() { return obj.data; }, toast() {}, send: paced, setData: (d) => { obj.data = d; },
    request: async (b, match, decode) => { const r = one(b, match).find((m) => match(m)); assert.ok(r, `answer to ${Array.from(b.slice(4, 8))}`); return decode(r); } };
  return { unit, sent, errors, obj, api, paced, one, get ctx() { return fresh(); } };
}
const CTX = { channel: 0 };

test('which model, its modes, and Play mode from each', opt, () => {
  const x = start(), { unit } = x;
  assert.deepEqual([...unit.ask(M.ask(CTX))], [0xf0, 0x42, 0x30, 0x15, 0xf7]); assert.equal(unit.send([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], { quiet: 200 }).length, 0, 'no answer to the universal request');
  assert.equal(unit.mode(), 1, 'without a disk it starts in System mode'); assert.match(unit.lcd().join(' '), /Get SYSTEM/);
  const titles = { F1: /SYSTEM MODE/, F2: /COMBINATION MODE/, F3: /EDIT SYSTEM MODE/, F4: /EDIT M\.SND MODE/, F5: /PROGRAM MODE/, F6: /SAMPLE MODE/, F7: /HARMONIC SYNTH/, F8: /EDIT SOUND MODE/, F9: /M\.SND MODE/, FA: /DISK UTILITY/ };
  for (const [key, title] of Object.entries(titles)) {
    const mode = Number.parseInt(key[1], 16);
    unit.u.press(key, 45); unit.u.run(250); assert.equal(unit.mode(), mode, key); assert.match(unit.lcd()[0], title, key); assert.ok(P.MODES[mode]);
    // outside Play mode it refuses requests and single changes ...
    assert.equal(fnOf(unit.ask(M.request(CTX))), 0x24, key); const was = unit.edit(), d = u8(was); d[10] = (was[10] + 5) % 128;
    assert.equal(fnOf(unit.ask(M.value(CTX, 10, d))), 0x24, key); assert.equal(unit.edit()[10], was[10], `${key}: not taken`);
    // ... and the editor's own change brings it to Play mode first
    x.paced(program.sendParam(BY_KEY.get('cutoff'), d[10], d, x.ctx)); assert.equal(unit.mode(), 0, key); assert.equal(unit.edit()[10], d[10], key);
  }
  const was = unit.edit(); assert.equal(fnOf(unit.ask(M.play(CTX))), 0x23); assert.equal(unit.mode(), 0); assert.deepEqual(unit.edit(), was, 'in Play mode "go to Play mode" changes nothing');
  assert.equal(fnOf(unit.ask(M.play({ channel: 3 }))), null, 'another channel: no answer');
});

test('programs through the editor: stored, shown on the unit\'s pages, selected, read back with their names', opt, async () => {
  const x = start(), { unit } = x; unit.play(); K.setLists(unit);
  for (const i of [0, 1, 37, 64, 77, 110, 127]) {
    const d = K.pattern(i), n = i % 32; unit.play();
    const got = x.paced(program.slots.store(0, n, x.ctx, d)); assert.deepEqual(got.map(fnOf), [0x23, 0x23, 0x21]);
    assert.deepEqual(K.wrongPages(unit, d), [], `pattern ${i}`); assert.ok(P.sameSound(unit.edit(), d), 'the pages leave the program as it is');
    unit.ask(M.dump(CTX, P.initProgram())); assert.ok(await program.slots.stored(x.api, 0, n, d), `pattern ${i} in program ${n + 1}`);
    assert.equal(stateOf(x.ctx).prog, n); assert.equal(unit.status().prog, n);
  }
  const names = []; await program.slots.scanBank(x.api, 0, (i, n) => { names[i] = n; }); assert.equal(names[5], 'PAT 037'); assert.equal(names[13], 'PAT 077'); assert.equal(names.length, 32);
  // Edit: the stored program is selected for editing on the unit and read
  const d = await program.slots.fetch(x.api, 0, 5); assert.ok(P.sameSound(d, K.pattern(37))); assert.ok(P.sameSound(unit.edit(), d)); assert.equal(unit.status().prog, 5);
  // Get from device: the edit buffer with a change made since
  const e = u8(d); writeParam(e, BY_KEY.get('cutoff'), 99); x.paced(program.sendParam(BY_KEY.get('cutoff'), 99, e, x.ctx));
  assert.ok(P.sameSound(await program.fetch(x.api), e));
  // "Play on timbre A": no timbre plays program 6 yet, so a change reaches no voice; after the action timbre A gets it
  const voice = (run) => { const n0 = unit.u.log.length; run(); return unit.u.log.slice(n0); };
  e[11] = 7; assert.ok(!voice(() => x.paced(M.value(CTX, 11, e))).includes(0x88), 'heard by no timbre');
  await program.actions.find((a) => a.label === 'Play on timbre A').run(x.api);
  assert.equal(unit.combi()[P.timbreAt(0) + 16], 5); e[11] = 9; assert.deepEqual(voice(() => x.paced(M.value(CTX, 11, e))).filter((_, i, l) => l[i - 1] === 0x88 || l[i] === 0x88), [0x88, 0], 'the change goes to timbre A');
  assert.ok(!x.sent.some((m) => (m[0] & 0xf0) === 0xc0), 'the editor sends no program change');
  assert.deepEqual(x.errors, []);
});

test('every value of every program setting as the editor sends it: the unit holds it and shows it', opt, () => {
  const x = start(), { unit } = x, base = P.initProgram(); unit.play(); K.setLists(unit); unit.ask(M.dump(CTX, base));
  let n = 0;
  for (const p of P.PARAMS) {
    const values = p.key === 'ms' ? K.CODES : p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max - p.min + 1 }, (_, k) => p.min + k);
    for (const v of values) {
      const d = unit.edit(); writeParam(d, p, v);
      const out = program.sendParam(p, v, d, x.ctx); assert.equal(out.some((m) => m[4] === 0x40), P.DEAF.has(p.offset), p.key);
      x.paced(out); assert.deepEqual(unit.edit(), d, `${p.key} = ${v}`); n++;
    }
    assert.deepEqual(K.wrongPages(unit, unit.edit(), [p.page]), [], p.key);
  }
  assert.ok(n > 1900, `${n} values`);
});

test('a single change does in both processors what the whole program does, except the one the editor sends whole', opt, () => {
  const unit = new K.Unit(), base = K.pattern(3); unit.play(); K.setLists(unit);
  const deaf = [];
  for (let o = 0; o < P.VALUES; o++) {
    const d = u8(base); d[o] = o === 0 ? 16 : (base[o] + 1) % (P.TOP[o] + 1);
    const diff = K.singleVsWhole(unit, base, o, d, [0, 1, 2]);
    if (diff.length) deaf.push(o);
    if (!P.DEAF.has(o)) assert.deepEqual(diff, [], `value ${o}`);
  }
  assert.deepEqual(deaf, [...P.DEAF], 'the settings whose single change is not applied');
});

test('combinations through the editor: every setting on the unit\'s pages, stored, selected, read back', opt, async () => {
  const x = start(), { unit } = x; unit.play();
  for (const i of [0, 1, 2, 3, 30, 63]) {
    const d = K.combiPattern(i), n = i % 32;
    const got = x.paced(combination.slots.store(0, n, x.ctx, d)); assert.deepEqual(got.map(fnOf), [0x23, 0x23, 0x21]); assert.deepEqual(unit.combi(), d);
    assert.deepEqual(K.wrongCombiPages(unit, d, [i % 4, (i + 1) % 4]), [], `pattern ${i}`); assert.deepEqual(unit.combi(), d, 'the pages leave the combination as it is');
    unit.ask(M.combi(CTX, P.initCombi())); assert.ok(await combination.slots.stored(x.api, 0, n, d), `pattern ${i} in combination ${n + 1}`); assert.equal(unit.status().combi, n);
  }
  const names = []; await combination.slots.scanBank(x.api, 0, (i, n) => { names[i] = n; }); assert.equal(names[30], 'CMB 030'); assert.equal(names[31], 'CMB 063'); assert.equal(names.length, 32);
  x.paced(combination.slots.recall(0, 2, x.ctx)); assert.equal(unit.status().combi, 2);
  assert.deepEqual(await combination.fetch(x.api), K.combiPattern(2));
  // each setting through the editor (the whole combination goes): lowest, highest and some between
  const d = K.combiPattern(5); x.paced(combination.sendAll.build(d, x.ctx)); let n = 0;
  for (const p of P.COMBI_PARAMS) {
    const all = p.options ? p.options.map(([v]) => v) : Array.from({ length: p.max - p.min + 1 }, (_, k) => p.min + k), values = all.length <= 5 ? all : [all[0], all[1], all[Math.floor(all.length / 2)], all[all.length - 2], all[all.length - 1]];
    for (const v of values) { writeParam(d, p, v); x.paced(combination.sendParam(p, v, d, x.ctx)); assert.deepEqual(unit.combi(), P.unitCombi(d), `${p.key} = ${v}`); n++; }
  }
  assert.ok(n > 250, `${n} values`);
  // the type: below MULTI every timbre goes to the voices with the system channel, from MULTI up with its own
  const channels = (type) => { const c = K.combiPattern(9, type); [3, 5, 7, 9].forEach((ch, t) => { c[P.timbreAt(t)] = ch; }); const n0 = unit.u.log.length; unit.ask(raw(c)); unit.u.run(220); assert.deepEqual(unit.combi(), P.unitCombi(c), P.TYPES[type]); const l = unit.u.log.slice(n0); return [0, 1, 2, 3].map((t) => l[l.findIndex((b, i) => b === 0x8e && l[i + 1] === t) + 2]); };
  const raw = (c) => [0xf0, 0x42, 0x30, 0x15, 0x49, ...c, 0xf7]; // not through M.combi, which already does what the unit does
  for (let type = 0; type < 8; type++) assert.deepEqual(channels(type), type >= P.OWN_CHANNELS ? [3, 5, 7, 9] : [0, 0, 0, 0], P.TYPES[type]);
  assert.deepEqual(x.errors, []);
});

test('multisounds through the editor: lists, settings in the unit\'s memory and on its pages, the name in the bank\'s list', opt, async () => {
  const x = start(), { unit } = x, w = (d, at, v) => { d[at] = v & 255; d[at + 1] = (v >> 8) & 255; d[at + 2] = (v >> 16) & 255; }; unit.play(); K.setLists(unit);
  const names = []; await multisound.slots.scanBank(x.api, 1, (i, n) => { names[i] = n; }); assert.deepEqual(names, ['MS21', 'MS22']); assert.equal(multisound.slots.count(1, x.ctx), 2);
  assert.equal(multisound.warning(x.ctx)?.slice(0, 10), 'Click Edit'); assert.equal(multisound.sendParam(P.MS_PARAMS[5], 1, P.initMultisound(), x.ctx), null); assert.ok(!x.sent.some((m) => m[4] === 0x44), 'nothing is written before a multisound was read');
  await assert.rejects(multisound.slots.fetch(x.api, 1, 2), /Bank 2 of the DSM-1 has 2 multisounds/);
  // three sounds into B2-MS2 through the editor's own message, then read as the editor reads it
  const d = P.withMsName(P.initMultisound(), 'TESTMS'), code = P.codeOf(1, 1); d[11] = 3; w(d, 8, 4500);
  [[48, 36, 64, 16, 32, 1000, 100, 200, 700, 0x40], [72, 60, 1, 64, 1, 2000, 1100, 1200, 1500, 1], [127, 84, 127, 1, 64, 1500, 3100, 3200, 1000, 2]].forEach(([top, orig, tune, level, fc, len, st, ls, ll, flag], i) => {
    const at = P.SOUND_AT + i * P.SOUND_SIZE; d.set([top, orig, tune, level, fc], at); w(d, at + 5, len); w(d, at + 8, st); w(d, at + 11, ls); w(d, at + 14, ll); d[at + 17] = flag; });
  d[12] = P.highestShift(d); assert.equal(fnOf(unit.ask(M.msDump(CTX, code, d))), 0x23); assert.ok(P.sameMultisound(u8(unit.ms(code)), d), 'in the unit\'s memory, byte for byte'); assert.equal(unit.ms(code)[12], d[12], 'the unit works out the same highest key shift');
  x.obj.data = await multisound.slots.fetch(x.api, 1, 1); assert.ok(P.sameMultisound(x.obj.data, d)); assert.equal(stateOf(x.ctx).ms, code); assert.equal(multisound.warning(x.ctx), null);
  // changes through the page: each is written into the unit at once
  const set = async (key, v) => { const p = P.MS_PARAMS.find((q) => q.key === key); writeParam(x.obj.data, p, v); multisound.sendParam(p, v, x.obj.data, x.ctx); await stateOf(x.ctx).writing; assert.ok(P.sameMultisound(u8(unit.ms(code)), x.obj.data), `${key} = ${v}`); };
  for (const [key, v] of [['top0', 50], ['orig0', 40], ['transpose0', 0], ['tune0', -63], ['tune0', 63], ['tune0', 5], ['level0', 64], ['level0', 33], ['cutoff0', 64], ['cutoff0', 12], ['start0', 150], ['loopStart0', 300], ['loopLength0', 500], ['top1', 80], ['tune2', -7], ['loopLength2', 900]]) await set(key, v);
  assert.equal(unit.ms(code)[12], P.highestShift(x.obj.data));
  // the unit's own pages for the first sound of that multisound
  const page = (n) => { unit.page('F4', 1, 1); for (let i = 0; i < 8; i++) { if (unit.lcd()[1].startsWith('B2-MS2')) break; unit.press('D1'); } return unit.page('F4', n, 1); };
  assert.equal(K.U(page(3)[1]), 'TUNE=+05LEVEL=33FC=12'); assert.equal(K.U(page(4)[1]), 'ORG=E2TOP=D3TRNS'); assert.equal(K.U(page(5)[1]), 'S01:000150000800000500'); unit.play();
  // the name goes into the settings and into the bank's list, which the Program page of the unit shows
  x.obj.data = multisound.nameField.set(x.obj.data, 'NEWNAME'); multisound.nameField.send(x.obj.data, x.ctx); await stateOf(x.ctx).writing;
  assert.equal(P.msName(u8(unit.ms(code))), 'NEWNAME'); assert.deepEqual(P.listOf(unit.ask(M.list(CTX, 1))).entries, [K.LISTS[1][0], { ...K.LISTS[1][1], name: 'NEWNAME' }]);
  const pr = K.pattern(1); pr[0] = code; unit.ask(M.dump(CTX, pr)); assert.match(unit.page('F5', 11)[1], /^B2-MS2:NEWNAME  L=002010/); unit.play();
  assert.deepEqual(x.errors, []);
});

test('the largest settings message (16 sounds) arrives whole, also with a main processor ten times slower', opt, () => {
  const unit = new K.Unit(), big = (k) => {
    const d = P.withMsName(P.initMultisound(), `BIG${k}`), one = d.slice(P.SOUND_AT, P.SOUND_AT + P.SOUND_SIZE), w = (at, v) => { d[at] = v & 255; d[at + 1] = (v >> 8) & 255; d[at + 2] = v >> 16; }; d[11] = 0x40 | 16; w(8, 9600);
    for (let i = 0; i < 16; i++) { const at = P.SOUND_AT + i * P.SOUND_SIZE; d.set(one, at); d.set([30 + 5 * i, 28 + 5 * i, 40 + i + k], at); w(at + 5, 600); w(at + 8, 600 * i); w(at + 11, 600 * i + 100 + k); w(at + 14, 500 - k); } d[12] = P.highestShift(d); return d;
  };
  unit.play(); assert.equal(M.msDump(CTX, 0, big(0)).length, 309); // the MIDI processor's queue holds 1024 bytes
  for (const [k, mhz] of [6.144, 0.6].entries()) { unit.u.mainClock(mhz); const a = unit.ask(M.msDump(CTX, 0, big(k))); unit.u.run(200); unit.u.mainClock(6.144); unit.u.run(100); assert.equal(fnOf(a), 0x23, `${mhz} MHz`); assert.ok(P.sameMultisound(u8(unit.ms(0)), big(k)), `${mhz} MHz`); }
});

test('pauses: with the definition\'s pauses nothing is lost; without them the unit loses a change', opt, () => {
  const x = start(), { unit } = x; unit.play(); K.setLists(unit);
  const d = K.pattern(11); let n = 0;
  // the editor's own sequences, one behind the other, each followed by single changes that must all arrive
  for (let i = 0; i < 12; i++) {
    const c = K.combiPattern(i), p = K.pattern(20 + i);
    for (const out of [program.slots.store(0, i, x.ctx, p), [M.selectProgram(CTX, i)], combination.slots.store(0, i, x.ctx, c), [M.selectCombi(CTX, i)], program.sendAll.build(p, x.ctx), combination.sendAll.build(c, x.ctx)]) {
      x.paced(out);
      for (let k = 0; k < 6; k++) { const e = unit.edit(), o = 10 + ((i * 7 + k * 5 + n) % 36); e[o] = (e[o] + 1 + k) % (P.TOP[o] + 1); x.paced(M.value(CTX, o, e)); assert.equal(unit.edit()[o], e[o], `change ${n} of value ${o}`); n++; }
    }
  }
  assert.equal(n, 432);
  // without the pause: a change that follows a selection too closely is lost at some distance
  let lost = 0;
  for (let gap = 2; gap <= 100; gap += 2) { unit.ask(M.dump(CTX, d)); unit.u.run(200); unit.tell(M.selectProgram(CTX, 3), gap); const e = unit.edit(); e[10] = (e[10] + 1) % 128; unit.tell(M.value(CTX, 10, e), 60); if (unit.edit()[10] !== e[10]) lost++; unit.u.run(200); }
  assert.ok(lost > 0, 'the pause after a selection is needed');
  assert.ok(def.gapAfter(u8(M.selectProgram(CTX, 3))) >= 100 && def.gapAfter(u8(M.combi(CTX, P.initCombi()))) >= 150 && def.gapAfter(u8(M.dump(CTX, d))) >= 80);
});

test('what the unit does not check, and what the editor keeps from it', opt, () => {
  const x = start(), { unit } = x; unit.play();
  // the unit stores a single change outside the 48 values, and a combination with any values
  const before = unit.ram(0xb204 + 48, 1)[0]; unit.tell([0xf0, 0x42, 0x30, 0x15, 0x41, 48, (before + 1) & 127, 0xf7], 30); assert.equal(unit.ram(0xb204 + 48, 1)[0], (before + 1) & 127, 'the unit writes behind the program');
  const wild = P.initCombi(); wild[8] = 9; wild[9] = 12; wild[P.timbreAt(0)] = 0x1f; wild[P.timbreAt(1) + 10] = 16; wild[P.timbreAt(2) + 16] = 0x7f;
  assert.equal(fnOf(unit.ask([0xf0, 0x42, 0x30, 0x15, 0x49, ...wild, 0xf7])), 0x23); assert.equal(unit.combi()[8], 9, 'the unit keeps a voice allocation it does not have');
  // none of these leaves the editor
  for (const m of [[0x41, 48, 1], [0x41, 10, 0x7f, 0], [0x41, 30, 64], [0x41, 0, 8], [0x14, 0, 0, 0, 0, 0, 0, 0], [0x43, 0, 0], [0x1e, 1], [0x11, 32], [0x1a, 40], [0x15, 0x40], [0x15, 8], [0x16, 4], [0x45, 4, 0, 4], [0x40, 1, 2, 3]]) {
    const raw = u8([0xf0, 0x42, 0x30, 0x15, ...m, 0xf7]); assert.equal(fnOf(raw), null, `${m}`); assert.ok(def.skipOnSend(raw), `${m}`);
  }
  assert.throws(() => M.value(CTX, 48, P.initProgram())); assert.throws(() => M.write(CTX, 32)); assert.throws(() => M.multisound(CTX, 8)); assert.throws(() => M.list(CTX, 4)); assert.throws(() => M.setList(CTX, 0, new Array(9).fill({ name: 'X', words: 1, start: 0 })));
  // a file's combination with such values reaches the unit tidy, on the channel in use
  const file = u8([0xf0, 0x42, 0x35, 0x15, 0x49, ...wild, 0xf7]), out = def.rewriteOnSend(file, x.ctx); assert.equal(fnOf(u8(out[1])), 0x49); x.paced(out);
  assert.deepEqual(unit.combi(), P.unitCombi(wild)); assert.equal(unit.combi()[8], 4); assert.equal(unit.combi()[P.timbreAt(1) + 10], 0, 'the 16 voices are timbre A\'s');
});

test('a complete dump: the unit is left as it was, and the dump sent back gives the same memory', opt, async () => {
  const a = start(), { unit } = a; unit.play(); K.setLists(unit);
  for (let i = 0; i < 32; i++) { a.paced(program.slots.store(0, i, a.ctx, K.pattern(i * 3))); a.paced(combination.slots.store(0, i, a.ctx, K.combiPattern(i * 2 + 1, i % 8))); }
  const ms = P.withMsName(P.initMultisound(), 'DUMPMS'); assert.equal(fnOf(unit.ask(M.msDump(CTX, P.codeOf(2, 0), ms))), 0x23);
  // the unit is on combination 7 and edits program 12, each with a change that is not written
  a.paced([M.selectCombi(CTX, 6)]); a.paced([M.selectProgram(CTX, 11)]); const edit = unit.edit(); edit[10] = (edit[10] + 9) % 128; a.paced(M.value(CTX, 10, edit));
  const combi = u8(unit.combi()); combi[P.timbreAt(0) + 12] ^= 5; a.paced(M.combi(CTX, combi));
  const results = [];
  for (const step of def.fullDump) { // the app waits for the answers a step expects
    const out = list(step.bytes(a.ctx)), got = [...a.paced(out.slice(0, -1)), ...a.one(out[out.length - 1], step.accept)].filter((m) => step.accept(m));
    assert.equal(got.length, step.expect, step.label); results.push({ step, messages: got, count: got.length });
  }
  await def.afterFullDump({ results, ctx: a.ctx, send: async (m) => { a.paced(m); } });
  assert.deepEqual(unit.status(), { mode: 0, combi: 6, prog: 11 }); assert.deepEqual(unit.edit(), edit, 'the program it edited, with its change'); assert.deepEqual(unit.combi(), P.tidyCombi(combi));
  assert.ok(def.fullDump.every((s) => s.entry || s.state), 'each step belongs to an entry');
  const kept = results.flatMap((r) => r.messages); assert.equal(kept.filter((m) => fnOf(m) === 0x11).length, 32); assert.equal(kept.filter((m) => fnOf(m) === 0x1a).length, 32);
  assert.deepEqual(kept.filter(P.isMs).map((m) => m[5]), K.CODES, 'the multisounds the banks count');
  const items = def.libraryItems(kept); assert.equal(items.length, 64 + K.CODES.length); assert.equal(items[3].label, 'Program P04'); assert.equal(items[3].name, 'PAT 009'); assert.equal(items[32].label, 'Combination CMB01');
  // into another unit: every message as the app sends a file
  const b = start(); b.unit.play(); K.setLists(b.unit); assert.match(def.sendQuestion(kept), /programs P01 to P32 \(32\) and combinations CMB01 to CMB32 \(32\) and the settings of multisounds/);
  for (const m of kept) { assert.equal(def.skipOnSend(m), null); const got = b.paced(def.rewriteOnSend(m, b.ctx) || [m]); assert.ok(got.every((r) => [0x21, 0x23].includes(fnOf(r))), `${fnOf(m).toString(16)}`); }
  for (let i = 0; i < 32; i++) { assert.ok(P.sameSound(await program.slots.fetch(b.api, 0, i), K.pattern(i * 3)), `program ${i + 1}`); assert.ok(P.sameCombi(await combination.slots.fetch(b.api, 0, i), K.combiPattern(i * 2 + 1, i % 8)), `combination ${i + 1}`); }
  assert.ok(P.sameMultisound(u8(b.unit.ms(P.codeOf(2, 0))), ms));
});

test('another maker, model or channel in the header is ignored', opt, async () => {
  const x = start(); x.api.send(M.play(CTX)); const d = Uint8Array.from(x.unit.edit()); d[10] = (d[10] + 5) % 32;
  await ignoresOthers({ write: M.value(CTX, 10, d), request: M.request(CTX), send: (m) => x.unit.ask(m), memory: () => x.unit.edit() });
});
