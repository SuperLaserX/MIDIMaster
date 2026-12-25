// Korg DSS-1 (js/devices/defs/korg-dss1*.js): settings, messages, programs, multisounds, files, the translator.
// tests/korg-dss1-emu.test.js checks the same against the unit's own system program.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/korg-dss1.js';
import * as P from '../js/devices/defs/korg-dss1-params.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';
import { cleanName } from '../js/devices/generic/namefield.js';

const { PARAMS, BY_KEY, M, fnOf, initProgram, tidy } = P, [program, multisound] = def.objects, { stateOf } = def._test, u8 = (m) => Uint8Array.from(m);
const set = (d, o) => { for (const [k, v] of Object.entries(o)) writeParam(d, BY_KEY.get(k), v); return d; }, get = (d, k) => readParam(d, BY_KEY.get(k));
/** An open device in demo mode, with what its pages sent. g: what the pages know of the app. */
function open(g = {}) {
  const sim = def.simulate(), sent = [], data = {}, fresh = () => ({ channel: 0, names: {}, data }), errors = [], obj = { multisound: null };
  const send = (out) => { let r = []; for (const m of Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]) { sent.push(u8(m)); r = [...r, ...(sim.handle(u8(m)) ?? [])]; } return r; };
  const api = { get ctx() { return fresh(); }, g: { get ctx() { return fresh(); }, error: (e) => errors.push(e.message), setSlotName() {}, ...g }, get data() { return obj.multisound; }, send, toast() {},
    request: async (b, match, decode) => { const r = send(b).find((m) => match(m)); if (!r) throw new Error('no answer'); return decode(r); } };
  return { sim, sent, errors, obj, get ctx() { return fresh(); }, api };
}
const fns = (list) => list.map((m) => (m[0] === 0xf0 ? m[4] : m[0]));

test('the 77 settings (76 to change, 1 the unit\'s own): every value kept, in its own place, with the unit\'s page', () => {
  assert.equal(PARAMS.length, 77); assert.equal(new Set(PARAMS.map((p) => p.key)).size, 77); assert.match(def.coverage, /all 76 settings/);
  const used = new Set(PARAMS.flatMap((p) => (p.size === 2 ? [p.offset, p.offset + 1] : [p.offset]))); used.add(1);
  assert.equal(used.size, 80, 'every byte of the 80 belongs to one setting (byte 1 is the level of OSC 2)');
  const base = initProgram(); assert.deepEqual(tidy(base), base);
  for (const p of PARAMS) {
    const { min, max } = paramRange(p), values = p.options ? p.options.map(([v]) => v) : Array.from({ length: max - min + 1 }, (_, i) => min + i);
    for (const v of values) { const d = base.slice(); writeParam(d, p, v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); assert.deepEqual(tidy(d), d, `${p.key} ${v}`); }
    assert.match(p.help, /Page F\d\d\.$/);
  }
  assert.equal(get(set(base.slice(), { mix: 30 }), 'mix'), 30); assert.equal(set(base.slice(), { mix: 30 })[1], 70, 'OSC 2 gets the rest');
  assert.equal(formatParam(BY_KEY.get('uniDetune'), 0), '01'); assert.equal(formatParam(BY_KEY.get('decayTrack'), -5), '-5');
  assert.deepEqual([...tidy(new Uint8Array(88).fill(127))].slice(63, 70), [1, 4, 2, 2, 63, 11, 3], 'nothing the pages cannot set');
  assert.equal(get(tidy(new Uint8Array(88).fill(127)), 'time1'), 500);
  assert.ok(generatorOf(program)); assert.ok(BY_KEY.get('bendLimit').readOnly);
});

test('messages: the numbers of single changes, and nothing the unit would not check', () => {
  const ctx = { channel: 4 }, d = initProgram(), m = program.toSyx(d, ctx);
  assert.deepEqual([m.length, ...m.slice(0, 5)], [94, 0xf0, 0x42, 0x34, 0x0b, 0x40]); assert.deepEqual(program.fromSyx([u8(m)]), d);
  // a change is sent after "go to Play mode"
  assert.deepEqual(program.sendParam(BY_KEY.get('cutoff'), 20, set(d, { cutoff: 20 }), ctx), [[0xf0, 0x42, 0x34, 0x0b, 0x13, 0xf7], [0xf0, 0x42, 0x34, 0x0b, 0x41, 6, 20, 0xf7]]);
  const no = (k) => program.sendParam(BY_KEY.get(k), 0, d, ctx).slice(1).map((x) => x.slice(5, -1));
  assert.deepEqual(no('mix'), [[0, 100], [1, 0]]); assert.deepEqual(no('time1'), [[0x2e, 200 & 127, 1]]); assert.deepEqual([...M.value(ctx, 53, d).slice(5, -1)], [0x34, 200 & 127, 1]);
  assert.deepEqual([no('feedback1')[0][0], no('input2')[0][0], no('feedback2')[0][0], no('uniVoices')[0][0], no('assign')[0][0]], [0x2f, 0x33, 0x35, 0x4d, 0x4c]);
  assert.deepEqual(PARAMS.filter((p) => P.DEAF.has(p.offset)).map((p) => p.key).sort(), ['invert2', 'time2', 'uniDetune']);
  // after-touch to the VCF: both settings, the one that follows the mode last (the unit clears the other mode's amount at each)
  const touch = (o) => program.sendParam(BY_KEY.get('atVcf'), 9, set(initProgram(), o), ctx).slice(1).map((x) => [...x.slice(5, -1)]);
  assert.deepEqual(touch({ atVcfMode: 0, atVcf: 9 }), [[0x26, 0], [0x25, 9]]); assert.deepEqual(touch({ atVcfMode: 1, atVcf: 9 }), [[0x25, 9], [0x26, 1]]);
  assert.deepEqual(program.sendParam(BY_KEY.get('atVcfMode'), 1, set(initProgram(), { atVcfMode: 1, atVcf: 4 }), ctx).slice(1).map((x) => [...x.slice(5, -1)]), [[0x25, 4], [0x26, 1]]);
  // the pauses: as long as the unit is busy with a change (it loses what comes while its voices are cleared)
  const gap = (k, v = 1) => { const e = set(initProgram(), { [k]: v }); return def.gapAfter(u8(M.value(ctx, BY_KEY.get(k).offset, e))); };
  assert.deepEqual(['cutoff', 'assign', 'uniVoices', 'ms1', 'ms2', 'time1', 'feedback1', 'fx1', 'feedback2', 'fx2', 'mgA1'].map((k) => gap(k)), [5, 20, 30, 100, 100, 40, 40, 40, 40, 40, 5]);
  for (const p of PARAMS) if (!p.readOnly) assert.ok(gap(p.key, p.options ? p.options[0][0] : p.min) >= 5, p.key);
  for (const k of ['invert2', 'uniDetune', 'time2']) { const out = program.sendParam(BY_KEY.get(k), 1, d, ctx); assert.deepEqual(fns(out), [0x13, 0x40], `${k}: the whole program, the unit does not hear the single change`); }
  for (const bad of [[32], [-1], [NaN]]) { assert.throws(() => M.write(ctx, ...bad)); assert.throws(() => M.request(ctx, ...bad)); }
  for (const bad of [16, -1, 127]) { assert.throws(() => M.multisound(ctx, bad)); assert.throws(() => M.msDump(ctx, bad, P.initMultisound())); }
  for (const bad of [47, 54, 80, -1]) assert.throws(() => M.value(ctx, bad, d));
  assert.throws(() => M.setList(ctx, Array.from({ length: 17 }, () => ({ name: 'A', words: 1 }))));
  assert.throws(() => M.pcm(ctx, 0, P.WORDS)); assert.throws(() => M.pcm(ctx, 5, 4));
  const none = P.initMultisound(); none[11] = 0; assert.throws(() => M.msDump(ctx, 0, none));
  // what must never go from a file
  const h = [0xf0, 0x42, 0x30, 0x0b];
  for (const bad of [[...h, 0x12, 0, 0xf7], [...h, 0x13, 5, 0xf7], [...h, 0x11, 0xf7], [...h, 0x10, 0xf7], [...h, 0x11, 32, 0xf7], [...h, 0x15, 16, 0xf7], [...h, 0x40, 1, 0xf7], [...h, 0x41, 0x4e, 0xf7], [...h, 0x44, 16, 0xf7], [...h, 0x7f, 0xf7]]) {
    assert.equal(fnOf(u8(bad)), null, String(bad)); assert.equal(def.skipOnSend(u8(bad)), 'damaged message'); assert.equal(def.rewriteOnSend(u8(bad), ctx), null);
  }
  assert.match(def.skipOnSend(u8([0xc0, 40])), /program change/);
  assert.equal(def.skipOnSend(u8(M.setList(ctx, [{ name: 'A', words: 1 }]))), 'list of multisounds'); assert.equal(def.skipOnSend(u8(M.value(ctx, 6, d))), 'single change');
  assert.ok(!def.recognise(u8([0xf0, 0x42, 0x30, 0x03, 0x40, 0xf7]))); assert.ok(def.recognise(u8(m)));
  assert.equal(def.describe(u8(M.value(ctx, 6, d))), 'VCF Cutoff = 20'); assert.equal(def.describe(u8(M.write(ctx, 8))), 'write into program 09'); assert.equal(def.describe(u8(m)), 'program INIT');
  assert.equal(def.describe(u8(M.value(ctx, 53, set(d, { time2: 300 })))), 'DDL-2 Time = 300');
  assert.equal(def.sds, false); assert.equal(def.identity, false);
});

test('names: the display\'s characters, without the three its panel has not', () => {
  const f = program.nameField; assert.equal(f.length, 8);
  assert.equal(cleanName('Str*ing?"s 12', f), 'Strings '); assert.equal(f.get(f.set(initProgram(), 'A¥→b')), 'A¥→b');
  assert.deepEqual([...f.set(initProgram(), 'A¥→b').subarray(80)], [0x41, 0x5c, 0x7e, 0x62, 32, 32, 32, 32]);
  assert.deepEqual(fns(f.send(initProgram(), { channel: 0 })), [0x13, 0x40], 'a name travels with the whole program');
  assert.equal(multisound.nameField.get(multisound.nameField.set(P.initMultisound(), 'KICK 1')), 'KICK 1');
});

test('opening and storing a program: read, sent to the unit, written and read back', async () => {
  const x = open(), s = x.sim.state, held = s.programs.map((d) => d.slice());
  await assert.rejects(program.fetch(x.api), /cannot send the sound it plays/);
  const d = await program.slots.fetch(x.api, 0, 12); assert.deepEqual(d, held[12]); assert.deepEqual(s.edit, held[12], 'the unit plays what the editor shows'); assert.equal(s.at, 0, 'no program change');
  assert.ok(!x.sent.some((m) => (m[0] & 0xf0) === 0xc0)); assert.deepEqual(await program.fetch(x.api), held[12], 'Get from device: the program opened last');
  await program.slots.play(x.api, 0, 3); assert.deepEqual(s.edit, held[3]);
  const e = P.withName(set(initProgram(), { cutoff: 7, ms1: 1 }), 'NEW ONE'); x.api.send(program.slots.store(0, 20, x.ctx, e));
  assert.deepEqual(s.programs[20], e); assert.ok(await program.slots.stored(x.api, 0, 20, e)); assert.equal(await program.slots.stored(x.api, 0, 21, e), false);
  // a program chosen on the unit's panel: its number comes as a program change (the system in the upper bits)
  program.receive(u8([0xc0, 32 + 9]), null, x.ctx); assert.deepEqual(await program.fetch(x.api), held[9]);
  // names, also for the lists of the Program page
  const names = []; await program.slots.scanBank(x.api, 0, (i, n) => { names[i] = n; }); assert.equal(names.length, 32); assert.equal(names[20], 'NEW ONE');
});

test('the unit in another mode: asked reads change it to Play, unasked ones leave it', async () => {
  const x = open(), s = x.sim.state; s.mode = 4;
  const quiet = open({ loadingStandard: true }); quiet.sim.state.mode = 6; let n = 0;
  await program.slots.scanBank(quiet.api, 0, () => n++); await multisound.slots.scanBank(quiet.api, 0, () => n++);
  assert.equal(n, 0); assert.equal(quiet.sim.state.mode, 6); assert.deepEqual(fns(quiet.sent), [0x12, 0x12], 'only "which mode" was sent');
  const job = open({ namesJob: { auto: true } }); job.sim.state.mode = 8; await program.slots.scanBank(job.api, 0, () => n++); assert.equal(job.sim.state.mode, 8);
  await program.slots.scanBank(x.api, 0, () => n++); assert.equal(n, 32); assert.equal(s.mode, 0);
  // a change made in another mode: "go to Play mode" first, so it does not wait in the unit's queue
  s.mode = 8; const d = set(s.edit.slice(), { reso: 44 }); x.api.send(program.sendParam(BY_KEY.get('reso'), 44, d, x.ctx)); assert.equal(s.mode, 0); assert.equal(get(s.edit, 'reso'), 44);
});

test('multisounds: nothing is written before one was read; changes go one write at a time; the name goes into the list too', async () => {
  const x = open(), s = x.sim.state, p = (k) => multisound.params.find((q) => q.key === k);
  assert.equal(multisound.mainlib, false); assert.equal(multisound.fetchOnOpen, false); assert.equal(multisound.slots.store, undefined);
  assert.equal(multisound.sendParam(p('tune0'), 3, P.initMultisound(), x.ctx), null); assert.equal(x.sent.length, 0, 'the page\'s own start values never reach the unit'); assert.match(multisound.warning(x.ctx), /changes are not sent/);
  assert.equal(multisound.slots.count(0, x.ctx), 16); const names = []; await multisound.slots.scanBank(x.api, 0, (i, n) => { names[i] = n; });
  assert.deepEqual(names, ['STRINGS', 'PIANO']); assert.equal(multisound.slots.count(0, x.ctx), 2);
  await assert.rejects(multisound.slots.fetch(x.api, 0, 5), /has 2 multisounds/);
  const d = await multisound.slots.fetch(x.api, 0, 1); assert.deepEqual(d, s.ms[1]); assert.equal(stateOf(x.ctx).ms, 1); assert.match(multisound.note(x.ctx), /multisound 02/); assert.equal(multisound.warning(x.ctx), null);
  assert.deepEqual([P.soundsOf(d), readParam(d, p('top0')), readParam(d, p('loop')), formatParam(p('top1'), readParam(d, p('top1')))], [4, 48, 0, 'C4']);
  assert.ok(!p('tune3').dynamic(d).hidden && p('tune4').dynamic(d).hidden, 'only the sounds it has are shown');
  // two changes while the first write is on its way: the last settings are written, as one multisound
  const e = d.slice(); writeParam(e, p('tune2'), -12); writeParam(e, p('loopStart1'), 4321); writeParam(e, p('loop'), 1); x.obj.multisound = e; x.sent.length = 0;
  assert.equal(multisound.sendParam(p('tune2'), -12, e, x.ctx), null); multisound.sendParam(p('loop'), 1, e, x.ctx); await stateOf(x.ctx).writing;
  assert.deepEqual(s.ms[1], e); const writes = x.sent.filter((m) => fnOf(m) === 0x44); assert.ok(writes.length >= 1 && writes.length <= 2, 'one write at a time'); assert.deepEqual(P.msOf(writes[writes.length - 1]).data, e); assert.ok(fns(x.sent).indexOf(0x12) < fns(x.sent).indexOf(0x44), 'the mode is asked before a multisound goes');
  assert.ok(!fns(x.sent).includes(0x45), 'the list stays when the name did not change');
  // a new name: the multisound, then the unit's own list with that name
  const f = multisound.nameField.set(e.slice(), 'GRAND'); x.obj.multisound = f; x.sent.length = 0; multisound.nameField.send(f, x.ctx); await stateOf(x.ctx).writing;
  assert.equal(P.msName(s.ms[1]), 'GRAND'); assert.deepEqual(fns(x.sent), [0x12, 0x44, 0x16, 0x45]); assert.equal(s.count, 2, 'the list keeps its length');
  // the top key of a sound moves the highest key shift, as on the unit
  const g = f.slice(); writeParam(g, p('orig3'), 24); writeParam(g, p('top3'), 127); assert.equal(g[12], P.highestShift(g)); assert.ok(g[12] > f[12], `${f[12]} -> ${g[12]}`);
  // refused: said, not thrown
  s.mode = 0; x.sim.handle = () => [u8([0xf0, 0x42, 0x30, 0x0b, 0x42, 0, 0xf7]), u8([0xf0, 0x42, 0x30, 0x0b, 0x24, 0xf7])]; multisound.sendParam(p('loop'), 0, g, x.ctx); await stateOf(x.ctx).writing; assert.match(x.errors[0], /refused/);
});

test('settings of more than 6 sounds: sent when the control rests; after 24 or no answer the unit is looked at and the kept copy offered', async () => {
  const p = (k) => multisound.params.find((q) => q.key === k), isMsDump = (m) => fnOf(m) === 0x44;
  /** spoil(d): what the unit keeps of the next message it refuses (null: it takes nothing); times: how many it refuses; yes: the answer to the question. */
  async function big({ spoil, times = 1, answer = 0x24, yes = true }) {
    const x = open(), s = x.sim.state, asked = [], d = s.ms[1].slice(), one = d.slice(P.SOUND_AT, P.SOUND_AT + P.SOUND_SIZE); d[11] = 7; for (let i = 4; i < 7; i++) d.set(one, P.SOUND_AT + i * P.SOUND_SIZE); s.ms[1] = d.slice();
    x.api.setData = (v) => { x.obj.multisound = v; }; x.api.confirm = async (title, text, label) => { asked.push([title, text, label]); return yes; };
    x.obj.multisound = await multisound.slots.fetch(x.api, 0, 1); const was = x.obj.multisound.slice(), handle = x.sim.handle; let left = times; x.sent.length = 0;
    x.sim.handle = (b) => { if (!isMsDump(b) || !left) return handle(b); left--; const k = spoil(P.msOf(b).data); if (k) s.ms[1] = k; return answer ? [u8([0xf0, 0x42, 0x30, 0x0b, answer, 0xf7])] : []; };
    const e = was.slice(); x.obj.multisound = e; for (const v of [3, 5, 9]) { writeParam(e, p('tune2'), v); multisound.sendParam(p('tune2'), v, e, x.ctx); await new Promise((r) => { setTimeout(r, 30); }); }
    assert.equal(x.sent.length, 0, 'nothing goes while the control moves'); await stateOf(x.ctx).writing; return { ...x, was, want: e, asked, state: s, writes: x.sent.filter(isMsDump).length, st: stateOf(x.ctx) };
  }
  const bad = (d) => { const b = d.slice(); b.fill(0, P.SOUND_AT + 3 * P.SOUND_SIZE); return b; };
  let r = await big({ times: 0 }); assert.deepEqual([r.state.ms[1], r.writes, r.errors, r.asked], [r.want, 1, [], []]);
  r = await big({ spoil: (d) => d, answer: 0 }); assert.deepEqual([r.state.ms[1], r.errors, r.asked], [r.want, [], []], 'it arrived, only the answer was lost');
  r = await big({ spoil: () => null }); assert.deepEqual([r.obj.multisound, r.asked], [r.was, []]); assert.match(r.errors[0], /did not take the change\. Its settings are as before/);
  for (const answer of [0x24, 0]) { r = await big({ spoil: bad, answer }); assert.equal(r.asked.length, 1); assert.match(r.asked[0][1], /did not take all settings of multisound 02\..*Send the settings from before the change again\?/); assert.deepEqual([r.state.ms[1], r.obj.multisound, r.writes, r.st.ms], [r.was, r.was, 2, 1]); assert.match(r.errors[0], /as before the change/); }
  r = await big({ spoil: bad, times: 9 }); assert.equal(r.writes, 3); assert.match(r.errors[0], /Load multisound 02 from disk again/); assert.equal(r.st.ms, undefined, 'nothing more goes there'); assert.match(multisound.warning(r.ctx), /Click Edit/);
  r = await big({ spoil: bad, yes: false }); assert.equal(r.writes, 1); assert.match(r.errors[0], /may be damaged/); assert.equal(r.st.ms, undefined);
  // another multisound opened while a change waits: the change still goes to its own
  const x = open(), s = x.sim.state, d = s.ms[1]; d[11] = 7; x.obj.multisound = await multisound.slots.fetch(x.api, 0, 1); const zero = s.ms[0].slice(); writeParam(x.obj.multisound, p('tune0'), 21); multisound.sendParam(p('tune0'), 21, x.obj.multisound, x.ctx);
  x.obj.multisound = await multisound.slots.fetch(x.api, 0, 0); await stateOf(x.ctx).writing; assert.equal(readParam(s.ms[1], p('tune0')), 21); assert.deepEqual(s.ms[0], zero); assert.deepEqual(x.errors, []);
});

test('a complete dump can be sent back: programs with their names, the multisounds the unit has, never its list', async () => {
  const x = open(), s = x.sim.state, results = [], held = s.programs.map((d) => d.slice()), ms = s.ms.map((d) => d.slice());
  assert.ok(def.fullDump.every((st) => st.label === 'Play mode' || st.entry || st.request)); assert.equal(def.fullDump.length, 1 + 1 + 32 + 1 + 16);
  for (const step of def.fullDump) { const req = def.requests.find((r) => r.label === step.request), r = x.api.send((step.bytes ?? req.bytes)(x.ctx)); const got = r.filter((m) => (step.accept ? step.accept(m) : false)); results.push({ step, messages: got, count: got.length }); }
  await def.afterFullDump({ results, ctx: x.ctx });
  const msgs = results.filter((r) => r.count).flatMap((r) => r.messages.map(u8)); assert.equal(msgs.length, 64 + 1 + 2);
  const items = def.libraryItems(msgs); assert.deepEqual(items.map((i) => i.object).filter((o, i, a) => a.indexOf(o) === i), ['program', 'multisound']); assert.equal(items.length, 34);
  assert.deepEqual([items[0].label, items[0].name, items[31].label, items[32].label, items[33].name], ['Program 01', 'STRING 1', 'Program 32', 'Multisound 01', 'PIANO']);
  assert.match(def.sendQuestion(msgs), /programs 01 to 32 \(32\) and the settings of multisounds 01, 02 .*samples they play must be in its memory/); assert.equal(def.sendQuestion(msgs.slice(0, 1)), null);
  s.programs.forEach((d) => d.fill(0)); s.ms[0].fill(0); s.ms[1].fill(0); s.mode = 5;
  const out = msgs.filter((m) => !def.skipOnSend(m)).flatMap((m) => def.rewriteOnSend(m, x.ctx) ?? [m]); assert.ok(!fns(out).includes(0x45));
  for (const y of out) x.sim.handle(u8(y));
  assert.deepEqual(s.programs, held); assert.deepEqual(s.ms.slice(0, 2), ms.slice(0, 2)); assert.equal(s.count, 2);
  const w = def.awaitOnSend(u8(M.write(x.ctx, 1))), a = (c) => u8([0xf0, 0x42, 0x30, 0x0b, c, 0xf7]);
  assert.ok(w.answer(a(0x22)) && !w.ok(a(0x22)) && w.ok(a(0x21))); assert.ok(def.awaitOnSend(u8(M.dump(x.ctx, held[0]))).ok(a(0x23)));
  assert.ok(def.gapAfter(u8(M.dump(x.ctx, held[0]))) >= 250, 'a program keeps the unit busy a quarter of a second');
});

test('translator: itself exactly; another synth\'s sound; the multisounds stay', () => {
  const d = P.withName(set(initProgram(), { ms1: 3, ms2: 7, mix: 40, oct2: 2, interval: 7, detune: 20, sync: 1, noise: 9, abSelect: 2, abPolarity: 0, abInt: 30, abTime: 9, vcfMode: 1, vcfPolarity: 0, egInt: 22, cutoff: 60,
    mgSelect: 3, mgInt: 6, fmgInt: 11, assign: 2, uniDetune: 4, bass: -2, treble: 5, fx1: 9, time1: 310, feedback1: 4, velLevel: 30, bendRange: 5 }), 'MY SOUND');
  const c = program.toCommon(d); assert.deepEqual(program.fromCommon(c, program.init()).data, d); assert.equal(c.name, 'MY SOUND'); assert.equal(c.osc[0].wave, 'sample:DSS-1 multisound 4');
  const e = program.fromCommon({ ...c, extra: undefined }, program.init()).data;
  for (const k of ['ms1', 'ms2', 'mix', 'oct1', 'oct2', 'interval', 'detune', 'sync', 'noise', 'abSelect', 'abPolarity', 'abInt', 'abTime', 'vcfMode', 'vcfPolarity', 'egInt', 'cutoff', 'mgSelect', 'mgInt', 'fmgInt', 'assign', 'uniDetune', 'bass', 'treble', 'fx1', 'time1', 'feedback1', 'velLevel', 'bendRange', 'fa', 'au', 'ar']) assert.equal(get(e, k), get(d, k), k);
  assert.equal(P.nameOf(e), 'MY SOUND');
  const base = set(program.init(), { ms1: 5, ms2: 6 });
  const r = program.fromCommon({ model: 1, kind: 'patch', name: 'A long name here', voice: { mode: 'mono', portamento: { on: true, time: 0.3 } }, osc: [{ wave: 'supersaw', coarse: 0 }, { wave: 'square', coarse: 7, fine: 10 }, { wave: 'noise', level: 0.5 }],
    filter: { type: 'hpf', cutoff: 1, slope: 12 }, lfo: [{ wave: 'sample-hold', rate: 0.5 }], pitch: { lfo1: 0.5 }, effects: { reverb: { type: 'Hall', level: 0.5 }, modulation: { type: 'Chorus', level: 1 }, delay: { type: 'Delay', time: 0.2, level: 0.5 } } }, base);
  assert.deepEqual([get(r.data, 'ms1'), get(r.data, 'ms2'), get(r.data, 'interval'), get(r.data, 'assign'), get(r.data, 'vcfMode'), get(r.data, 'time1'), get(r.data, 'mix')], [5, 6, 7, 2, 0, 100, 50]);
  assert.ok(get(r.data, 'noise') > 20 && get(r.data, 'fx2') === 15 && get(r.data, 'cutoff') === 127 && get(r.data, 'detune') > 5); assert.equal(P.nameOf(r.data), 'A long n');
  for (const w of [/supersaw/, /hpf/, /chorus/, /mono/, /name/]) assert.ok(r.report.approximated.some((t) => w.test(t)), String(w));
  for (const w of [/Hall/, /sample-hold/, /portamento/]) assert.ok(r.report.dropped.some((t) => w.test(t)), String(w));
  assert.deepEqual(tidy(r.data), r.data);
  const other = d.slice(); other[62] = 3; assert.equal(program.toCommon(other).extra.match, c.extra.match, 'the unit\'s own range limit does not make another sound'); assert.ok(P.sameSound(d, other));
});

test('what the unit warns of, and the unit setup', () => {
  const d = set(initProgram(), { bendRange: 7, abPolarity: 0, abInt: 12 }); d[62] = 5;
  assert.ok(P.rangeWarning(d) && P.bendWarning(d)); d[62] = 7; assert.ok(!P.rangeWarning(d) && !P.bendWarning(d)); set(d, { abInt: 16 }); assert.ok(P.bendWarning(d)); set(d, { abPolarity: 1 }); assert.ok(!P.bendWarning(d));
  assert.deepEqual(def.unitSetup.filter((x) => x.required).map((x) => x.name), ['RECEIVE channel']);
  assert.ok(def.midiNotes.some((t) => /sends none/.test(t)));
  // the simulator keeps what the unit keeps
  const x = open(); assert.deepEqual(x.sim.handle(u8(M.ask({ channel: 0 }))), [u8([0xf0, 0x42, 0x30, 0x0b, 0xf7])]); assert.deepEqual(x.sim.handle(u8([0xf0, 0x7e, 0x7f, 6, 1, 0xf7])), [], 'no answer to the universal request, as the unit');
});
