// Korg Poly-800 II, Poly-800 (MDK) and EX-800 (js/devices/defs/korg-poly800*.js): settings, memory, messages, stores, Hear it, the sequence, the translator.
// tests/korg-poly800-emu.test.js checks the same against the units' own programs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import ii from '../js/devices/defs/korg-poly800ii.js';
import old from '../js/devices/defs/korg-poly800.js';
import ex from '../js/devices/defs/korg-ex800.js';
import dw from '../js/devices/defs/korg-dw8000.js';
import * as P from '../js/devices/defs/korg-poly800-params.js';
import { formatParam, paramRange, readParam, writeParam } from '../js/core/model/memmap.js';
import { generatorOf } from '../js/devices/generic/generator.js';
import { step } from './helpers/random.js';

const DEFS = { ii, mdk: old, ex }, u8 = (m) => Uint8Array.from(m);
let seed = 3; const rnd = (n) => { seed = step(seed); return Math.floor((seed / 0x80000000) * n); };
const any = (L) => { const d = new Uint8Array(L.one); for (const p of P.programParams(L)) p.set(d, rnd(P.topOf(p) + 1)); return d; };
const anyMemory = (L) => { const m = P.initMemory(L); for (let i = 0; i < 64; i++) m.set(any(L), L.prog + i * L.one); return m; };
/** A page's api on the simulator. spoil: changes what the unit takes, to see a send that does not arrive. */
function open(def, { answers = true } = {}) {
  const sim = def.simulate(), data = {}, said = [], sent = [], x = { sim, said, sent, spoil: null, answers };
  const g = { loadedKeys: new Set(), objectData: data, setObjectData: (k, d) => { data[k] = d; }, setBusy() {}, emit() {}, error: (e) => said.push(e.message), client: {
    send: async (b) => { sent.push(u8(b)); sim.handle(x.spoil ? x.spoil(u8(b)) : u8(b)); },
    request: async (b, { collect }) => { const list = (x.answers ? sim.handle(u8(b)) ?? [] : []).filter((r) => collect(null, r)); if (!list.length) throw new Error('No reply in time'); return { messages: list.map((raw) => ({ raw })) }; },
  } };
  const ctx = () => ({ channel: 0, data, loaded: g.loadedKeys });
  return Object.assign(x, { g, ctx, api: (key) => ({ g, get ctx() { return ctx(); }, get data() { return data[key]; }, setData: (d) => { data[key] = d; }, toast: (t) => said.push(t), confirm: async (...a) => { x.asked = a; return x.yes !== false; } }) });
}

test('settings: 53 on the Poly-800 II, 47 on the old ones, each alone in its bits, with its number on the panel', () => {
  for (const [k, L] of Object.entries(P.MODELS)) {
    const ps = P.programParams(L); assert.equal(ps.length, L.two ? 53 : 47); assert.equal(new Set(ps.map((p) => p.no)).size, ps.length); assert.equal(new Set(ps.map((p) => p.key)).size, ps.length);
    for (const p of ps) {
      const { min, max } = paramRange(p); assert.deepEqual([min, max], [0, P.topOf(p)], p.key);
      for (let v = min; v <= max; v++) { const d = any(L), was = ps.map((q) => q.get(d)); writeParam(d, p, v); assert.equal(readParam(d, p), v); assert.ok(formatParam(p, v)); ps.forEach((q, i) => { if (q !== p) assert.equal(q.get(d), was[i], `${p.key} changes ${q.key}`); }); }
      assert.match(p.help, new RegExp(`^Setting ${p.no}\\.`));
    }
    const full = new Uint8Array(L.one); for (const p of ps) p.set(full, P.topOf(p)); assert.deepEqual(P.tidyProgram(L, new Uint8Array(L.one).fill(255)), P.tidyProgram(L, P.tidyProgram(L, new Uint8Array(L.one).fill(255)))); assert.deepEqual(P.tidyProgram(L, full), full);
    const { program } = DEFS[k]._test; for (const p of ps) assert.ok(program.layout.some((l) => l.group === p.group)); assert.ok(generatorOf(program));
  }
});

test('the memory: messages, sums, damaged ones', () => {
  for (const [k, L] of Object.entries(P.MODELS)) {
    const m = anyMemory(L), raw = P.dump(L, m); assert.equal(raw.length, L.two ? 5383 : 3273); assert.ok(raw.slice(1, -1).every((v) => v < 128)); assert.deepEqual(P.memoryOf(raw, L), m); assert.ok(P.sound(L, m));
    const bad = raw.slice(); bad[500] ^= 1; assert.equal(P.memoryOf(bad, L), null); assert.equal(P.kindOf(raw.slice(0, 900), L), 'part'); assert.equal(P.kindOf(P.request(L), L), 'request'); assert.equal(P.kindOf(P.refusal(L), L), 'refusal');
    for (const [o, M] of Object.entries(P.MODELS)) assert.equal(DEFS[o].recognise(raw), M === L, `${k} seen by ${o}`);
    const def = DEFS[k]; assert.equal(def.skipOnSend(bad), 'damaged memory'); assert.equal(def.skipOnSend(raw), null); assert.match(def.sendQuestion([raw]).text, /replaces all 64 programs/); assert.equal(def.sendQuestion([P.request(L)]), null);
    const wild = P.memoryOf(def.rewriteOnSend(P.dump(L, new Uint8Array(L.size).fill(255)))[0], L); assert.ok(P.sound(L, wild), 'values out of range never go out');
    const items = def.libraryItems([raw, bad]); assert.equal(items.length, 66); assert.deepEqual(items[1 + 9].data, P.programAt(L, m, 9)); assert.equal(items[1 + 9].label, 'Program 22'); assert.equal(items.at(-1).object, null);
    assert.ok(def.gapAfter(raw) >= 100 && def.gapAfter([0xc0, 1]) >= 100); assert.match(def.describe(raw), /whole memory/); assert.match(def.describe(bad), /damaged/);
  }
});

test('a store reads the unit first, changes one program, reads it back and selects it', async () => {
  for (const def of Object.values(DEFS)) {
    const x = open(def), { program, stateOf } = def._test, L = def._test.L, api = x.api('program'), was = x.sim.state.memory.slice(), d = any(L);
    stateOf(x.g).g = x.g;
    x.sim.state.memory[L.prog + 3] ^= 1; was[L.prog + 3] ^= 1; // changed on the panel meanwhile
    assert.deepEqual(program.slots.store(0, 9, x.ctx(), d), []); assert.equal(await program.slots.stored(api, 0, 9, d), true);
    assert.deepEqual(x.sim.state.memory, P.withProgram(L, was, 9, d)); assert.deepEqual(x.sim.state.sound, d, 'heard'); assert.equal(x.sent.length, 2);
    program.slots.store(0, 1, x.ctx(), any(L)); program.slots.store(0, 2, x.ctx(), any(L)); await program.slots.stored(api); assert.equal(x.sim.state.loads, 2, 'two stores, one send');
    // no answer: nothing goes out
    x.answers = false; const n = x.sent.length; program.slots.store(0, 5, x.ctx(), d); await assert.rejects(program.slots.stored(api), /did not answer/); assert.equal(x.sent.length, n);
  }
});

test('a send that arrives wrong: sent again, then refused until Put back', async () => {
  const def = ii, x = open(def), { memory, settings, rewrite, stateOf } = def._test, L = def._test.L, before = x.sim.state.memory.slice(), api = x.api('memory');
  let left = 1; x.spoil = (b) => { if (b[0] === 0xf0 && left-- > 0) b[90] ^= 1; return b; };
  assert.equal(await rewrite(api, { change: (m) => P.withProgram(L, m, 0, any(L)) }), true, 'the second try arrived'); assert.equal(x.sim.state.refused, 1);
  left = 9; const now = x.sim.state.memory.slice(); assert.equal(await rewrite(api, { change: (m) => P.withProgram(L, m, 0, any(L)) }), false); assert.ok(stateOf(x.g).broken); assert.deepEqual(stateOf(x.g).before, now);
  x.spoil = null; await settings.actions[0].run(x.api('settings')); assert.match(x.said.at(-1), /default values/); x.g.objectData.settings = settings.init(); x.g.loadedKeys.add('settings'); await assert.rejects(settings.actions[0].run(x.api('settings')), /Put back/); await assert.rejects(rewrite(api, { change: (m) => m }), /Put back/); x.yes = false; await memory.actions[1].run(api); assert.notDeepEqual(x.sim.state.memory, now); x.yes = true;
  await memory.actions[1].run(api); assert.deepEqual(x.sim.state.memory, now); assert.equal(stateOf(x.g).broken, false); assert.notDeepEqual(now, before);
  const m = anyMemory(L); x.g.objectData.memory = m; await memory.actions[0].run(api); assert.deepEqual(x.sim.state.memory, m); assert.match(x.asked[1], /all 64 programs/);
});

test('Hear it: the sound plays, the memory stays as it was; a broken dump before it does no harm', async () => {
  for (const def of Object.values(DEFS)) {
    const x = open(def), { hear, L } = def._test, api = x.api('program'), d = any(L); if (L.two) x.sim.state.memory[0x3fb] = 0;
    const was = x.sim.state.memory.slice(); x.g.objectData.program = d; x.sim.state.silent = 2; await hear(api);
    assert.deepEqual(x.sim.state.sound, d); assert.deepEqual(x.sim.state.memory, was); assert.equal(x.sent.length, 3);
    // while a setting is on the display the unit takes no program change
    x.sim.state.setting = true; x.g.objectData.program = any(L); await hear(api); assert.deepEqual(x.sim.state.sound, d); assert.deepEqual(x.sim.state.memory, was);
    assert.match(def.unitSetup.map((s) => s.more).join(' '), /ignores program changes/);
  }
});

test('settings and chord memory', async () => {
  for (const def of Object.values(DEFS)) {
    const x = open(def), { settings, settingsOf, withSettings, L } = def._test, api = x.api('settings'), d = await settings.fetch(api), was = x.sim.state.memory.slice();
    assert.deepEqual([...d.subarray(5)], [3, 7, 12, 0, 0, 0, 0]); assert.equal(settings.params.length, 7 + (L.two ? 4 : L.bend ? 2 : 1));
    d[0] = 9; if (L.two) d[2] = 1; if (L.bend) d[4] = 64; d.set([12, 0, 5, 12], 5); x.g.objectData.settings = d; x.g.loadedKeys.add('settings'); await settings.actions[0].run(api);
    const m = x.sim.state.memory; assert.equal(m[0], 9); assert.deepEqual(P.chordOf(L, m), [12, 5]); assert.deepEqual([...x.g.objectData.settings.subarray(5)], [5, 12, 0, 0, 0, 0, 0]);
    assert.deepEqual(m.slice(L.prog), was.slice(L.prog)); assert.deepEqual(withSettings(m, settingsOf(m)), m);
  }
});

test('the sequence: steps, rests, ties; what does not fit is told', async () => {
  for (const def of Object.values(DEFS)) {
    const { L, toPattern, toSteps, groove, memory } = def._test, x = open(def), api = x.api('memory'), steps = [[36, 48], 'tie', [], [84], [60, 61, 62, 63, 64, 65, 66, 67], 'tie', []];
    const m = P.initMemory(L); m.set(P.sequenceBytes(L, steps), L.seq); assert.deepEqual(P.sequenceOf(L, m), steps); assert.equal(P.costOf(steps), 15); assert.deepEqual(toSteps(toPattern(steps)).steps, steps);
    assert.throws(() => P.sequenceBytes(L, Array.from({ length: L.seqLen }, () => [])), /too long/); assert.equal(P.sequenceBytes(L, Array.from({ length: L.seqLen - 1 }, () => [])).at(-1), 0);
    const p = await groove.patterns.read(api); assert.equal(p.length, 16 * 6); assert.equal(p.events.find((e) => e.gate === 12).note, 60);
    const was = x.sim.state.memory.slice(), next = toPattern(steps); assert.deepEqual(await groove.patterns.write(api, 's', 0, next), []); assert.deepEqual(P.sequenceOf(L, x.sim.state.memory), steps); assert.deepEqual(x.sim.state.memory.slice(L.seq + L.seqLen), was.slice(L.seq + L.seqLen));
    const n = x.sent.length; x.yes = false; await assert.rejects(groove.patterns.write(api, 's', 0, toPattern([])), /Not sent/); assert.equal(x.sent.length, n, 'an empty page never clears the sequence by itself'); x.yes = true; assert.equal(groove.patterns.open(api).events.length, 11);
    const odd = toPattern([[60], [], [60]]); odd.events.push({ part: 'seq', tick: 1, note: 20, vel: 9, gate: 30 }, ...P.upTo(9).map((i) => ({ part: 'seq', tick: 12, note: 70 + i, vel: 1, gate: 3 })));
    const r = toSteps(odd); assert.deepEqual(r.steps[0], [60, 44]); assert.equal(r.steps[2].length, 8); assert.equal(r.lines.length, 3);
    assert.deepEqual(toSteps(toPattern([])).steps, []); assert.ok(groove.patterns.lengths(p).some(([v]) => v === p.length)); assert.match(memory.params[1].dynamic(m).options[0][1], /7 steps, 15 of/);
  }
});

test('translator: the same sound comes back; between the generations all but delay, equalizer and chorus; to and from others', () => {
  const back = (def, c) => def._test.program.fromCommon(c, def._test.program.init());
  for (const [k, def] of Object.entries(DEFS)) {
    const L = P.MODELS[k];
    for (let i = 0; i < 40; i++) { const d = any(L), c = def._test.program.toCommon(d); assert.deepEqual(back(def, c).data, d); }
    for (const o of Object.keys(DEFS)) { const M = P.MODELS[o], d = any(L), r = back(DEFS[o], def._test.program.toCommon(d)); for (const p of P.programParams(M)) { const q = P.programParams(L).find((y) => y.key === p.key); if (q) assert.equal(p.get(r.data), q.get(d), p.key); } if (M.two !== L.two) assert.ok(r.report.dropped.length <= 2); }
    const other = dw.objects[0], v = other.init(), r = back(def, other.toCommon(v)); assert.ok(r.report.mapped.length > 5); assert.deepEqual(P.tidyProgram(L, r.data), r.data);
    const made = back(def, { ...def._test.program.toCommon(any(L)), extra: {} }); assert.deepEqual(P.tidyProgram(L, made.data), made.data); assert.ok(other.fromCommon(def._test.program.toCommon(any(L)), other.init()).data.length);
  }
  // both oscillators: the lower is DCO 1; the interval and footages keep the pitches
  const c = { kind: 'patch', osc: [{ wave: 'square', coarse: 7, fine: 0 }, { wave: 'saw', coarse: -12, fine: 0 }], filter: { cutoff: 1, envDepth: -0.5 }, name: 'X' }, r = back(ii, c), get = (key) => readParam(r.data, P.programParams(P.MODELS.ii).find((p) => p.key === key));
  assert.deepEqual([get('wave1'), get('f10'), get('oct1'), get('wave2'), get('interval'), get('f21'), get('oct2'), get('mode'), get('polarity'), get('cutoff')], [1, 1, 1, 0, 7, 1, 1, 1, 0, 99]);
  // Detune lowers DCO 2, by 20 cents at 3
  const pair = (coarse, fine) => { const x = back(ii, { osc: [{ wave: 'saw' }, { wave: 'saw', coarse, fine }] }).data; return ['interval', 'detune', 'f11', 'f20', 'f21'].map((k) => P.programParams(P.MODELS.ii).find((p) => p.key === k).get(x)); };
  assert.deepEqual([pair(0, 0), pair(0, 7), pair(0, -20), pair(7, -13), pair(7, 7)], [[0, 0, 1, 0, 1], [0, 1, 1, 0, 1], [0, 3, 1, 0, 1], [7, 2, 1, 0, 1], [5, 1, 0, 0, 1]]);
  // whole memories
  const m = anyMemory(P.MODELS.mdk), to = (def, x) => def._test.memory.fromCommon(x, def._test.memory.init()), cm = old._test.memory.toCommon(m);
  assert.deepEqual(to(old, cm).data, m); assert.deepEqual(to(ex, cm).data.slice(0x120, 0x660), m.slice(0x120, 0x660)); assert.equal(to(ii, cm).report.approximated.length, 1); assert.equal(to(ex, cm).data[0x10a], 32, 'the bend range of the EX-800 stays'); assert.deepEqual([ii, old, ex].map((d) => d.deviceIds.length), [1, 1, 1]); assert.equal(to(ii, { kind: 'sequence' }).report.dropped.length, 1);
});
