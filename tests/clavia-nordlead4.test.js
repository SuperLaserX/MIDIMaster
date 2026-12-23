// Nord Lead 4: controls, messages, impulses, chords, stores through the simulator, files, translators. The unit's own OS is run
// in tests/clavia-nordlead4-emu.test.js, -emu2 and -emu3.
import test from 'node:test';
import assert from 'node:assert/strict';
import def from '../js/devices/defs/clavia-nordlead4.js';
import { D, chordOf, setChord } from '../js/devices/defs/clavia-nordlead4-data.js';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';

const [O, P] = def.objects, range = (n) => Array.from({ length: n }, (_, i) => i), param = (o, k) => o.params.find((x) => x.key === k);
function open(sim = def.simulate()) {
  const ctx = { channel: 0, data: {}, loaded: new Set() }, errors = [], log = []; let inbox = [];
  const put = (m) => { log.push(m); inbox.push(...(sim.handle(m) || [])); };
  const api = {
    ctx, toast: (t) => errors.push(t), setData: (d) => { api.data = d; }, confirm: async () => true,
    send: (out) => { for (const m of Array.isArray(out[0]) || out[0] instanceof Uint8Array ? out : [out]) put(Array.from(m)); },
    request: async (b, match, decode) => { inbox = []; put(Array.from(b)); const r = inbox.find(match); if (!r) throw new Error('No reply from the unit within 10 ms'); return decode(r); },
  };
  return { api, ctx, sim, errors, log };
}
async function connect() {
  const u = open(); await def.connectTasks[0].run(u.api); def._test.unit.slot = 0;
  u.ctx.data.performance = await u.api.request(P.request(u.ctx), P.match, (r) => P.decode(r, u.ctx)); u.ctx.loaded.add('performance'); u.log.length = 0; return u;
}
const idle = () => new Promise((r) => setTimeout(r, 15));

test('every field the OS uses has a control, also as a morph of each of the nine sources; groups, sections, ranges and texts fit', () => {
  for (const o of [O, P]) {
    const groups = new Set(o.layout.map((l) => l.group)), sections = new Set(o.sections.map((s) => s.key)), d = o.init(), seen = new Set(o.params.map((p) => p.offset));
    assert.equal(d.length, o.size); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
    for (const p of o.params) {
      assert.ok(groups.has(p.group), p.group); assert.ok(sections.has(p.section), p.section);
      const { min, max } = paramRange(p), v = readParam(d, p); assert.ok(v >= min && v <= max, `${p.key} ${v}`);
      for (const x of [min, max]) { const e = o.init(); if (/^chord\d/.test(p.key)) setChord(e.subarray(p.offset - 55 - Number(p.key[5]), p.offset - 55 - p.key[5] + D.BODY), range(p.key[5] - 1).map((k) => k + 1)); writeParam(e, p, x); assert.equal(readParam(e, p), x, p.key); const t = formatParam(p, x, e); assert.ok(typeof t === 'string' && !/undefined|NaN/.test(t), `${p.key} ${t}`); }
    }
    ['', 'A', 'B', 'C', 'D'].slice(o === O ? 0 : 1, o === O ? 1 : 5).forEach((suffix, s) => {
      const base = o === O ? 0 : D.PERF_SOUND + s * D.BODY, pick = param(o, `impulse${suffix}`);
      range(D.nV).forEach((i) => { if (D.real[i] && i !== 59 && i !== 70) assert.ok(seen.has(base + i), `${o.key} field ${i}`); }); // 59: the last chord bits, set with the others; 70: the OS never uses it
      for (const n of range(7)) {
        writeParam(o.init(), pick, n); const e = o.init();
        for (const p of o.params) if (p.key.endsWith(`Impulse${suffix}`) && p.section.replace(/[A-D]$/, '') === 'impulse' && (o === O || p.section.endsWith(suffix))) writeParam(e, p, paramRange(p).max);
        D.morphed.forEach((i) => { const at = D.morphAt(i, 2 + n); if (at >= 0 && i !== 70) assert.ok(e[base + at] > 0, `impulse ${n + 1}, field ${i}`); });
      }
      writeParam(o.init(), pick, 0);
      D.morphed.forEach((i) => range(2).forEach((k) => { const at = D.morphAt(i, k); if (at >= 0) assert.ok(seen.has(base + at), `morph ${i}/${k}`); }));
    });
  }
});

test('messages: the unit\'s own lengths; live edits by controller after a slot focus, else the whole sound', async () => {
  const u = await connect(), d = O.init();
  assert.deepEqual([O.sendAll.build(d, u.ctx), D.encodeStored(0, 0, d), D.encodePerf(P.init()), D.encodeStoredPerf(0, 0, P.init())].map((m) => m.length), [405, 407, 1493, 1495]);
  const m = O.toSyx(d, u.ctx); assert.deepEqual(m.slice(0, 11), [0xf0, 0x33, 0x7f, 0x24, 8, 1, 2, 0, 0, 0x11, 8]); assert.deepEqual(O.fromSyx([m]), d); assert.equal(D.encodePerf(P.init())[10], 9);
  const set = (k, v) => { const p = param(O, k); writeParam(d, p, v); return O.sendParam(p, v, d, u.ctx); };
  assert.deepEqual(set('freq', 33), [[0xb0, 119, 0], [0xb0, 74, 33]]); def._test.unit.slot = 2;
  assert.deepEqual(set('filterType', 6), [[0xb0, 119, 64], [0xb0, 44, 110]]); assert.equal(set('freqWheel', -5).length, 405);
  assert.deepEqual(set('impulse', 3), [], 'the choice of an impulse is not sent'); const x = set('freqImpulse', 51); assert.equal(x[7], 2); assert.equal(D.decodeProgram(x)[D.morphAt(50, 5)], 51); set('impulse', 0);
  assert.equal(u.ctx.data.performance[D.PERF_SOUND + 2 * D.BODY + 50], 33, 'the Performance page follows');
  assert.equal(O.receive([0xb0, 74, 9], d, u.ctx)[50], 9); O.receive([0xb0, 119, 0], d, u.ctx); assert.equal(O.receive([0xb0, 74, 9], d, u.ctx), null, 'another slot is in focus'); assert.equal(O.receive([0xb3, 74, 9], d, u.ctx), null);
  const q = P.init(), pp = (k, v) => { const p = param(P, k); writeParam(q, p, v); return P.sendParam(p, v, q, u.ctx); };
  assert.equal(P.sendAll.build(q, u.ctx).length, 1); assert.deepEqual(pp('onB', 1), [0xb0, 115, 24]); assert.deepEqual(pp('focus', 3), [0xb0, 119, 96]); assert.equal(pp('tempo', 300).length, 1); assert.equal(D.wide(D.decodePerf(D.encodePerf(q)), 4), 270);
  def._test.unit.slot = 0;
});

test('chords, impulses, and more morphs than the unit keeps', async () => {
  const u = await connect(), d = O.init(), set = (k, v) => { const p = param(O, k); writeParam(d, p, v); return O.sendParam(p, v, d, u.ctx); }, get = (k) => readParam(d, param(O, k));
  set('chord1', 12); set('chord2', 48); set('chord3', 7); assert.deepEqual(chordOf(d), [7, 12, 48]); assert.deepEqual([1, 2, 3].map((n) => get(`chord${n}`)), [7, 12, 48]); set('chord2', 0); assert.deepEqual(chordOf(d), [7, 48]); assert.deepEqual(chordOf(D.decodeProgram(D.encodeProgram(0, d))), [7, 48]);
  set('impulse', 0); set('freqImpulse', 11); set('levelImpulse', 5); set('impulse', 1); set('resonanceImpulse', 21); set('levelImpulse', 9); set('impulse', 2); set('driveImpulse', 31);
  u.api.data = d; await O.actions[0].run(u.api); const m = u.api.data, at = (i, n) => m[D.morphAt(i, 1 + n)];
  assert.deepEqual([4, 5, 6, 7].map((n) => at(50, n)), [11, 0, 11, 11]); assert.deepEqual([4, 5, 6, 7].map((n) => at(51, n)), [21, 21, 0, 21]); assert.deepEqual([4, 5, 6, 7].map((n) => at(49, n)), [0, 31, 31, 31]); assert.deepEqual([4, 5, 6, 7].map((n) => at(53, n)), [0, 9, 5, 0], 'shared by 1 and 2: left out');
  await O.actions[1].run(u.api); assert.equal(u.api.data[D.morphAt(49, 4)], 0, 'impulse 3 cleared'); assert.equal(u.api.data[D.morphAt(50, 2)], 11); set('impulse', 0);
  assert.deepEqual(D.decodeProgram(u.sim.handle(D.ask(1, 0))[0]).subarray(0, D.BODY), u.api.data.subarray(0, D.BODY), 'sent');
  const e = O.init(); let n = 0; for (let k = 0; k < 9 && n < 90; k++) for (const i of D.morphed) { const p = D.morphAt(i, k); if (i < D.nS && i !== 70 && p >= 0 && n < 90) { e[p] = 1; n++; } }
  assert.deepEqual(D.morphUse(e), [{ used: 90, most: 87 }, { used: 0, most: 24 }]); assert.equal(D.morphUse(D.clean(e))[0].used, 87); const p = param(O, 'freqWheel');
  O.sendParam(p, 1, e, u.ctx); O.sendParam(p, 1, e, u.ctx); assert.equal(u.errors.length, 1); assert.match(u.errors[0], /keeps 87 morphs of the sound/); assert.equal(D.morphUse(D.decodeProgram(D.encodeProgram(0, e)))[0].used, 87);
});

test('stores are read back, and said not to be there with Memory Protect on; slots, play and recall', async () => {
  const u = await connect(), d = D.withName(O.init(), D.BODY, 'Mine & yours');
  u.sim.state.protect = true; u.api.send(O.slots.store(3, 98, u.ctx, d)); await idle(); assert.match(u.errors.pop(), /4\.99 was not stored: turn Memory Protect off/);
  await assert.rejects(O.slots.fetch(u.api, 3, 98), /4\.99 is empty/); assert.equal(await O.slots.fetchName(u.api, 3, 98), '(empty)');
  u.sim.state.protect = false; u.api.send(O.slots.store(3, 98, u.ctx, d)); await idle(); assert.deepEqual(u.errors, []); assert.deepEqual(await O.slots.fetch(u.api, 3, 98), D.clean(d));
  const p = D.withName(P.init(), D.PERF_NAME, 'Both'); u.api.send(P.slots.store(1, 49, u.ctx, p)); await idle(); assert.deepEqual(u.errors, []); assert.deepEqual(await P.slots.fetch(u.api, 1, 49), p); assert.equal(P.slots.slotLabel(1, 49), 'b.50'); assert.equal(P.slots.count, 50); assert.equal(O.slots.count, 99);
  def._test.unit.slot = 1; await O.slots.play(u.api, 3, 98); assert.deepEqual(O.decode((u.sim.handle(D.ask(1, 1)))[0], u.ctx), D.clean(d));
  u.api.send(O.slots.recall(1, 3, u.ctx)); assert.match(D.nameAt(D.decodeProgram(u.sim.handle(D.ask(1, 1))[0]), D.BODY), /103$/); def._test.unit.slot = 0;
  await P.slots.play(u.api, 0, 2); const now = D.decodePerf(u.sim.handle(D.ask(5, 0))[0]); assert.deepEqual(now, await P.slots.fetch(u.api, 0, 2));
  u.api.data = now; u.api.form = async () => ({ s: '3', n: String(3 * 99 + 98) }); await P.actions[0].run(u.api); assert.equal(D.nameAt(D.decodeProgram(u.sim.handle(D.ask(1, 3))[0]), D.BODY), 'Mine - yours'); assert.equal(u.api.data[D.PERF_SOUND - 1], now[D.PERF_SOUND - 1]);
});

test('files: damaged and newer sounds, the question before a store, a complete dump with its empty places', async () => {
  const u = await connect(), m = D.encodeStored(3, 4, O.init());
  assert.match(def.describe(m), /program 4\. 5/); assert.match(def.describe(D.encodePerf(P.init())), /performance in the slots$/); assert.match(def.sendQuestion([m]).text, /1 program into/); assert.equal(def.sendQuestion([O.toSyx(O.init())]), null); assert.equal(def.skipOnSend(D.ask(1, 0)), 'requests');
  const bad = m.slice(); bad[60] ^= 1; assert.throws(() => O.fromSyx([bad]), /damaged/); assert.deepEqual(def.libraryItems([bad]), []);
  const newer = O.toSyx(O.init()); newer[10] = 9; assert.match(def.describe(newer), /another OS/); assert.deepEqual(def.libraryItems([newer]), []); newer[10] = 5; assert.match(def.describe(newer), /another OS/); newer[10] = 7; assert.match(def.describe(newer), /older OS/);
  const got = []; let empty = 0;
  for (const s of def.fullDump) { const r = u.sim.handle(s.bytes(u.ctx)).filter(s.accept); if (r.length) got.push(...r); else { empty++; assert.ok(s.silentOk); } assert.ok(s.entry || / now$/.test(s.label)); }
  assert.equal(got.length, 5 + 198 + 50); assert.equal(empty, 248);
  const items = def.libraryItems(got); assert.equal(items.length, got.length); assert.ok(items.every((x) => x.name && x.data.length === def.objects.find((o) => o.key === x.object).size));
});

test('Nord Sound Manager files: places, older and newer formats', () => {
  const { files: F } = def._test, bytes = (bits) => range(Math.ceil(bits.length / 8)).map((i) => range(8).reduce((v, k) => v * 2 + (bits[8 * i + k] || 0), 0));
  const file = (kind, bank, at, v, bits) => Uint8Array.from([...Buffer.from('CBIN'), 0, 0, 0, 0, ...Buffer.from(kind), bank, 0, at, 0, 1, 0, 0, 0, v, 0, 0, 0, 0, v, ...bytes(bits), 0, 0]);
  const d = O.init(); d[50] = 77; const one = F.readOne('Program/Bank 4/My Sound 1.nl4s', file('nl4s', 3, 98, 8, D.soundBits(d)));
  assert.equal(one.label, 'Program 4.99'); assert.equal(one.name, 'My Sound 1'); assert.equal(one.data[50], 77); assert.deepEqual(O.fromSyx(one.msgs), one.data);
  const p = F.readOne('Both.nl4p', file('nl4p', 1, 49, 9, D.perfBits(P.init()))); assert.equal(p.label, 'Performance b.50'); assert.deepEqual(P.fromSyx(p.msgs), p.data);
  assert.throws(() => F.readOne('x.nl4s', file('nl4s', 0, 0, 9, D.soundBits(d))), /another OS version/); assert.throws(() => F.readOne('x.nl4s', file('nl4s', 0, 0, 5, D.soundBits(d))), /knows 6 to 8/); assert.equal(F.readOne('x.nlas', file('nlas', 0, 0, 7, D.soundBits(d))), null);
});

test('translators: exact for its own sounds, close through the shared model', () => {
  const make = (o) => { const d = O.init(); for (const [k, v] of Object.entries(o)) writeParam(d, param(O, k), v); return d; }, val = (d, k) => readParam(d, param(O, k));
  const strip = (d) => { const c = O.toCommon(d); delete c.extra; return c; };
  const sounds = [
    { wave1: 1, wave2: 1, semi: 72, fine: 66, mix: 50, freq: 60, resonance: 40, filterType: 2, filterEnv: 90, fAttack: 3, fDecay: 50, fSustain: 70, fRelease: 40, aAttack: 9, aDecay: 80, aSustain: 90, aRelease: 30, lfo1Rate: 44, lfo1Wave: 0, lfo1Amount: 80, lfo1Dest: 0, lfo2Rate: 70, lfo2Amount: 66, lfo2Dest: 3, lfo2Wave: 4, glide: 12, mode: 1, unison: 2, freqVelocity: 40, freqWheel: -30, spaceOn: 1, spaceType: 0, delayTime: 60, spaceMix: 50, feedback: 2, fxOn: 1, fxType: 1, fxAmount: 80, bend: 8, octave: 1 },
    { wave1: 2, wave2: 3, mix: 20, lfo1Dest: 5, lfo1Amount: 90, oscMod: 1, oscModAmount: 40, filterType: 4, aVelocity: 1, fVelocity: 1, filterEnv: 100, track: 2, level: 100, spaceOn: 1, spaceType: 1, reverbType: 2, spaceMix: 33 }, { wave1: 4, wave2: 5, mix: 90, oscMod: 5, oscModAmount: 77, filterType: 3, lfo1Dest: 4, lfo1Amount: 70, lfo2Dest: 5, lfo2Amount: 90, mDest: 4, mAmount: 30, mAttack: 5, mDecay: 50 },
    { wave1: 5, wavetable: 81, wave2: 6, semi: 48, mix: 60, arpMode: 1, arpOn: 1, arpDir: 4, bend: 12 }, { wave1: 0, mix: 0, filterType: 0, fxOn: 1, fxType: 5, unison: 1, mode: 2 },
  ];
  for (const s of sounds) {
    const d = make(s); assert.deepEqual(O.fromCommon(O.toCommon(d), O.init()).data, D.clean(d));
    const { data: t, report } = O.fromCommon(strip(d), O.init());
    for (const k of Object.keys(s)) assert.ok(Math.abs(val(t, k) - s[k]) <= (k === 'lfo2Amount' && s.lfo2Dest === 5 ? 90 : 1), `${JSON.stringify(s)} ${k}: ${s[k]} -> ${val(t, k)}; ${report.dropped}`);
  }
  const f = O.fromCommon({ model: 1, kind: 'patch', name: 'Test', osc: [{ wave: 'saw' }, { wave: 'saw', coarse: -12 }, { wave: 'noise' }, { wave: 'sine' }], pitch: { lfo1: 0.1 }, lfo: [{ wave: 'triangle', rate: 0.5 }], filter: { type: 'notch', slope: 12, cutoff: 0.5 }, amp: { env: { attack: 0, decay: 0.3, sustain: 0.7, release: 1 } }, effects: { delay: { level: 0.5, time: 0.2 }, reverb: { level: 0.3 } } }, O.init());
  assert.equal(O.name(f.data), 'Test'); assert.equal(val(f.data, 'semi'), 48); assert.equal(val(f.data, 'spaceType'), 0); assert.match(f.report.dropped.join(), /beyond two/); assert.match(f.report.dropped.join(), /not both/); assert.ok(f.choices.length);
  assert.equal(val(f.data, 'lfo2Dest'), 3); assert.equal(val(f.data, 'lfo2Amount'), 66); assert.equal(val(f.data, 'lfo2Rate'), 64, 'vibrato moves to LFO 2, the only one for both oscillators');
  const p = P.init(); p.set(make(sounds[0]).subarray(0, D.BODY), D.PERF_SOUND + D.BODY); p[3] = 2; const c = P.toCommon(p); assert.deepEqual(P.fromCommon(c, P.init()).data, p); assert.equal(c.filter.cutoff, 60 / 127); delete c.extra; assert.equal(P.fromCommon(c, P.init()).data[3], 1);
});
