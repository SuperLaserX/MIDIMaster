// Alesis Andromeda A6 editor (js/devices/defs/alesis-a6.js): messages, every parameter's bytes, the demo unit, slots, the
// library and the translators. The check against the unit's own OS is in alesis-a6-*-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readParam, writeParam, paramRange, formatParam } from '../js/core/model/memmap.js';
import def, { _test as T } from '../js/devices/defs/alesis-a6.js';
import * as P from '../js/devices/defs/alesis-a6-params.js';
import { canScan } from '../js/devices/generic/objects.js';

const [PROGRAM, MIX, SETUP] = def.objects, H = [0xf0, 0, 0, 0x0e, 0x1d], CTX = { data: {}, loaded: new Set(), names: {} };
const eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m);
const param = (obj, key) => obj.params.find((p) => p.key === key), at = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, CTX) } : p);
const list = (o) => (!o.length ? [] : Array.isArray(o[0]) ? o : [o]);
const start = (target = T.PROGRAM) => { T.unit.target = target; T.panel.target = null; T.panel.at = T.panel.since = -Infinity; T.panel.half = 0; };
function apiOf(sim, sent = []) {
  const handle = (m) => { sent.push(Uint8Array.from(m)); return (sim.handle(Uint8Array.from(m)) || []).map((x) => Uint8Array.from(x)); };
  const g = { objectData: {}, loadedKeys: new Set(), setObjectData(k, d) { this.objectData[k] = Uint8Array.from(d); this.loadedKeys.add(k); } };
  return { g, ctx: CTX, request: async (b, match, dec) => { const r = handle(b).find(match); if (!r) throw new Error('no reply'); return dec(r); }, send: (o) => { for (const m of list(o)) handle(m); } };
}
const ends = (q) => { if (q.options) return [q.options[0][0], q.options.at(-1)[0]]; const { min, max } = paramRange(q); return [min, max]; };

test('Andromeda: messages', () => {
  eq(T.msg.edit(18, 10, -2, 3), [...H, 0x0e, 18, 10, (3 << 3) | 7, 127, 126, 0xf7]);
  eq(T.msg.edit(18, 10, 65535), [...H, 0x0e, 18, 10, 3, 127, 127, 0xf7]);
  assert.equal(PROGRAM.toSyx(PROGRAM.init()).length, 2350); assert.equal(MIX.toSyx(MIX.init()).length, 1180); assert.equal(SETUP.toSyx(SETUP.init()).length, 18183);
  for (const o of def.objects) assert.ok(def.recognise(Uint8Array.from(o.toSyx(o.init()))));
  assert.match(def.neverSend([...H, 0x30, 1, 0xf7]), /OS update/); assert.match(def.skipOnSend(Uint8Array.from(SETUP.toSyx(SETUP.init()))), /tuning/);
  assert.equal(def.skipOnSend(Uint8Array.from(PROGRAM.toSyx(PROGRAM.init()))), null);
  assert.equal(def.fullDump.length, 257); assert.ok(def.fullDump.every((s) => s.entry));
  assert.equal(def.gapAfter(T.msg.mode(1)), 150); assert.equal(def.gapAfter(T.msg.edit(1, 2, 3)), 0);
});

test('Andromeda: the first edit goes with the mode, and with the channel in a mix', () => {
  start(); const d = PROGRAM.init(), p = param(PROGRAM, 'f2.freq');
  eq(list(p.send(100, CTX, d))[0], T.msg.mode(0));
  start(4); const m = list(p.send(100, CTX, d));
  eq(m[0], T.msg.mode(1)); eq(m[1], T.msg.edit(40, 26, 0x404)); assert.equal(m[2][8] >> 3, 4);
  T.panel.since = -Infinity; eq(p.send(100, CTX, d), m[2]); // later edits alone
  start();
});

for (const [name, obj] of [['program', PROGRAM], ['mix', MIX], ['setup', SETUP]]) test(`Andromeda: every ${name} parameter reads back what is written, has a text and a message`, () => {
  start(); const keys = new Set(), base = obj.init();
  if (name === 'program') { base[P.TRACK.size] = 15; P.deriveProgram(base); }
  for (const p of obj.params) {
    assert.ok(!keys.has(p.key), p.key); keys.add(p.key);
    assert.ok(p.label && p.group, p.key);
    const d = Uint8Array.from(base), q = at(p, d);
    if (q.hidden || /^t\.(x|curve)/.test(p.key)) continue;
    for (const v of ends(q)) {
      writeParam(d, q, v); assert.equal(readParam(d, q), v, `${p.key} = ${v}`); assert.ok(formatParam(q, v) !== '');
      if (q.format && q.parse && !q.options && !/OFF/.test(q.format(v))) assert.equal(q.format(Math.max(q.min, Math.min(q.max, q.parse(q.format(v))))), q.format(v), `${p.key}: text of ${v}`);
      if (!q.readOnly) assert.ok(list(p.send(v, CTX, d)).length, `${p.key} sends`);
    }
  }
});

test('Andromeda: the demo unit holds what each message says', () => {
  for (const [obj, target, held] of [[PROGRAM, T.PROGRAM, (s) => s.buffers[T.PROGRAM]], [PROGRAM, 3, (s) => s.buffers[3]], [MIX, 0, (s) => s.mix], [SETUP, T.PROGRAM, (s) => s.global]]) {
    const sim = def.simulate(), st = sim.state, api = apiOf(sim); start(target); api.send(T.msg.mode(target === T.PROGRAM ? 0 : 1));
    const d = Uint8Array.from(held(st));
    for (const p of obj.params) {
      const q = at(p, d); if (q.hidden || q.readOnly || p.key === 't.curve' || /^ch(?!1\.|16\.)\d/.test(p.key)) continue;
      if (/\.bank$/.test(p.key)) { writeParam(d, q, 1); api.send(p.send(1, CTX, d)); eq(held(st), d, p.key); continue; }
      for (const v of ends(q)) { writeParam(d, q, v); api.send(p.send(readParam(d, q), CTX, d)); const h = held(st); if (p.key === 'tune') d.set([0, 0, 0, v & 255]); /* all that the unit stores */ const i = d.findIndex((x, k) => x !== h[k]); assert.equal(i, -1, `${p.key} = ${v}: byte ${i} is ${h[i]}, not ${d[i]}`); }
    }
  }
  start();
});

test('Andromeda: only the parameters of the chosen effect show', () => {
  start(); const d = PROGRAM.init(), type = param(PROGRAM, 'fx.type'), own = PROGRAM.params.filter((p) => /^fx\.\d/.test(p.key));
  for (const [t] of P.FX_TYPES) {
    type.set(d, t); const shown = own.map((p) => at(p, d)).filter((q) => !q.hidden);
    assert.equal(shown.length, P.effectOf(t)[2].length); assert.equal(new Set(shown.map((q) => q.label)).size, shown.length, `labels of effect ${t}`);
  }
  // in a mix the effects are the mix's
  start(2); assert.ok(at(type, d).hidden); assert.ok(own.every((p) => at(p, d).hidden)); assert.ok(at(param(PROGRAM, 'p.level'), d).hidden); assert.ok(!at(param(PROGRAM, 'f1.freq'), d).hidden); start();
});

test('Andromeda: steps go to the half of the sequencer the knobs are on', async () => {
  for (const turned of [0, 1]) {
    const sim = def.simulate(), api = apiOf(sim); start(); if (turned) sim.state.step = 8;
    const before = Uint8Array.from(sim.state.buffers[T.PROGRAM]), d = await PROGRAM.fetch(api);
    eq(d, before); eq(sim.state.buffers[T.PROGRAM], before); assert.equal(T.panel.half, turned);
    for (const s of [3, 12, 16, 1]) { const p = param(PROGRAM, `q.s${s}.note`); p.set(d, 100 * s); api.send(p.send(100 * s, CTX, d)); eq(sim.state.buffers[T.PROGRAM], d, `step ${s}`); }
  }
  start();
});

test('Andromeda: whole programs and mixes become edits', () => {
  const sim = def.simulate(), api = apiOf(sim), st = sim.state;
  for (const target of [T.PROGRAM, 5]) {
    start(target); st.step = 0; api.send(T.msg.mode(target === T.PROGRAM ? 0 : 1));
    for (const n of [1, 4, 7]) {
      const d = P.deriveProgram(Uint8Array.from(st.user[n])); PROGRAM.setName(d, `Whole ${n}`);
      T.panel.at = -Infinity; api.send(PROGRAM.sendAll.build(d)); const h = st.buffers[target];
      for (const p of PROGRAM.params) { const q = at(p, d); if (q.hidden || q.readOnly) continue; assert.equal(formatParam(q, readParam(h, q)), formatParam(q, readParam(d, q)), `${n} ${p.key}`); }
      if (target === T.PROGRAM) assert.equal(PROGRAM.name(h), `Whole ${n}`);
    }
  }
  start(0); const m = P.deriveMix(Uint8Array.from(st.mixes[2])); MIX.setName(m, 'My mix'); api.send(MIX.sendAll.build(m));
  for (const p of MIX.params) { const q = at(p, m); if (!q.hidden && !q.readOnly) assert.equal(formatParam(q, readParam(st.mix, q)), formatParam(q, readParam(m, q)), p.key); }
  assert.equal(MIX.name(st.mix), 'My mix'); start();
});

test('Andromeda: slots', { timeout: 20000 }, async () => {
  const sim = def.simulate(), api = apiOf(sim); start();
  const a = await PROGRAM.slots.fetch(api, 1, 7); assert.equal(PROGRAM.name(a), T.PRESETS[1][7]); PROGRAM.nameField.set(a, 'My program'); api.send(PROGRAM.slots.store(0, 9, CTX, a));
  assert.equal(await PROGRAM.slots.fetchName(api, 0, 9), 'My program');
  await PROGRAM.slots.play(api, 0, 9); assert.equal(PROGRAM.name(api.g.objectData.program), 'My program');
  await MIX.slots.play(api, 1, 100); assert.equal(MIX.name(sim.state.mix), T.MIXES[1][100]); assert.equal(sim.state.mode, 1);
  T.unit.target = 6; api.g.setObjectData('mix', sim.state.mix); await PROGRAM.slots.play(api, 0, 9);
  assert.equal(PROGRAM.name(sim.state.buffers[6]), 'My program'); const b = P.channelAt(6); assert.deepEqual([sim.state.mix[b + 23], sim.state.mix[b + 24]], [0, 9]); assert.deepEqual([api.g.objectData.mix[b + 23], api.g.objectData.mix[b + 24]], [0, 9]);
  assert.ok(!PROGRAM.slots.writable(1) && PROGRAM.slots.writable(0) && !MIX.slots.writable(1)); start();
});

test('Andromeda: the setup is sent one by one without what the connection needs', async () => {
  const sent = []; await SETUP.actions[0].run({ data: SETUP.init(), send: (m) => sent.push(...m) });
  assert.ok(sent.length > 50 && sent.every((m) => m[5] === 0x0e && m.length === 12));
  for (const key of ['syxrx', 'pthru', 'syxto']) { const own = param(SETUP, key).send(0, CTX, SETUP.init()); assert.ok(!sent.some((m) => m[6] === own[6] && m[7] === own[7]), key); }
});

test('Andromeda: files and the library', () => {
  const sim = def.simulate(), all = sim.handle(Uint8Array.from(T.msg.request(0x0c))).map((x) => Uint8Array.from(x));
  assert.equal(all.length, 257); assert.equal(all.reduce((a, x) => a + x.length, 0), 470023);
  const items = def.libraryItems(all); assert.deepEqual(['program', 'mix', 'setup'].map((k) => items.filter((x) => x.object === k).length), [128, 128, 1]);
  for (const m of all) assert.match(def.describe(m), /Andromeda/);
  for (const o of def.objects) { const d = o.init(); eq(o.fromSyx([Uint8Array.from(o.toSyx(d))]), d); }
});

test('Andromeda: translators', () => {
  const sim = def.simulate();
  for (const d of sim.state.user.slice(0, 10)) {
    const c = JSON.parse(JSON.stringify(PROGRAM.toCommon(d))); eq(PROGRAM.fromCommon(c, PROGRAM.init()).data, d);
    delete c.extra; const r = PROGRAM.fromCommon(c, PROGRAM.init()), b = PROGRAM.toCommon(r.data); assert.equal(b.name, c.name);
    assert.deepEqual(b.osc.map((o) => o.on && [o.wave, o.coarse, o.fine, o.sync]), c.osc.map((o) => o.on && [o.wave, o.coarse, o.fine, o.sync]), c.name);
    for (const k of ['cutoff', 'resonance', 'keyTrack', 'envDepth']) assert.ok(Math.abs(b.filter[k] - c.filter[k]) < 0.001, `${c.name} filter ${k}`);
    assert.deepEqual([b.filter.type, b.filter.slope, b.voice.mode], [c.filter.type, c.filter.slope, c.voice.mode]);
    for (const k of ['attack', 'decay', 'sustain', 'release']) assert.ok(Math.abs(b.amp.env[k] - c.amp.env[k]) < 0.02, `${c.name} amp ${k} ${b.amp.env[k]} ${c.amp.env[k]}`);
  }
  const x = PROGRAM.fromCommon({ kind: 'patch', name: 'Other', osc: [{ wave: 'supersaw' }, { wave: 'pulse', pulseWidth: 0.25 }, { wave: 'sine' }], filter: { type: 'notch', slope: 12, cutoff: 0.5 }, lfo: [{ wave: 'sample-hold', rate: 0.5 }] }, PROGRAM.init());
  assert.ok(x.report.approximated.length && /beyond/.test(x.report.dropped.join())); assert.ok(x.choices.length);
  const m = MIX.init(), c = JSON.parse(JSON.stringify(MIX.toCommon(m))); eq(MIX.fromCommon(c, MIX.init()).data, m); delete c.extra;
  const y = MIX.toCommon(MIX.fromCommon(c, MIX.init()).data); for (const k of ['on', 'channel', 'level', 'pan', 'transpose', 'low', 'high']) assert.deepEqual(y.parts.map((q) => q[k]), c.parts.map((q) => q[k]), k);
});

/** A page with the demo unit, whose panel's controllers come in by hand. */
function panelOf(sim) {
  const api = apiOf(sim), listeners = [];
  const g = Object.assign(api.g, { connected: true, drawn: [], asked: 0, emit(e, k) { if (e === 'object') this.drawn.push(k); }, transport: { on: (_e, f) => { listeners.push(f); return () => listeners.splice(listeners.indexOf(f), 1); } },
    client: { request: async (b, { match }) => { g.asked++; const raw = sim.handle(Uint8Array.from(b)).map((x) => Uint8Array.from(x)).find((x) => match(null, x)); if (!raw) throw new Error('no reply'); return { raw }; } } });
  const turn = (page, knob, x, channel = 0) => { for (const [c, v] of [[99, page], [98, knob], [6, x >> 7], [38, x & 127]]) for (const f of [...listeners]) f(Uint8Array.of(0xb0 | channel, c, v)); };
  return { g, turn, listeners };
}
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });

test('Andromeda: a knob turned on the panel shows at once, and the edit buffer is read when the panel rests', async () => {
  const sim = def.simulate(), st = sim.state, { g, turn, listeners } = panelOf(sim); start(); T.following.g = null; T.following.rest = 100;
  g.setObjectData('program', st.buffers[T.PROGRAM]); assert.deepEqual(def.status(g), []); def.status(g); assert.equal(listeners.length, 1);
  const val = (key, d = g.objectData.program) => param(PROGRAM, key).get(d);
  turn(18, 0, 4095); assert.equal(val('f1.freq'), 65535); turn(18, 0, 0); assert.equal(val('f1.freq'), 0);
  turn(17, 0, 2048); assert.equal(val('x.o1'), 16384, 'the knob of the panel is the one of the page'); turn(15, 0, 4095); assert.equal(val('o1.semi'), 60); turn(8, 16, 4095); assert.equal(val('l1.shape'), 5);
  turn(28, 19, 0); assert.equal(g.objectData.program[P.DFX.program], 0);
  for (const f of [...listeners]) { f(Uint8Array.of(0xb0, 1, 64)); f(Uint8Array.of(0x90, 60, 100)); }
  assert.equal(g.asked, 0); const held = Uint8Array.from(g.objectData.program); held[1939] ^= 0x20; held[18] = 9; st.buffers[T.PROGRAM] = held; // a button did something too
  turn(15, 18, 1); await pause(160); assert.equal(g.asked, 1); eq(g.objectData.program, held); assert.ok(g.drawn.includes('program'));
  // a step's knob tells which half of the steps the unit is on
  const x = Uint8Array.from(held); param(PROGRAM, 'q.s11.note').set(x, 2560); st.buffers[T.PROGRAM] = x; turn(6, 18, 2300); eq(g.objectData.program, held); await pause(160); eq(g.objectData.program, x); assert.equal(T.panel.half, 1);
  // an edit made on the page while the unit answers is not lost
  const ask = g.client.request; g.client.request = async (...a) => { const r = await ask(...a); g.client.request = ask; param(PROGRAM, 'f1.freq').set(g.objectData.program, 777); param(PROGRAM, 'f1.freq').set(st.buffers[T.PROGRAM], 777); return r; };
  st.buffers[T.PROGRAM][20] ^= 1; turn(15, 18, 1); await pause(330); assert.equal(val('f1.freq'), 777); eq(g.objectData.program, st.buffers[T.PROGRAM]);
  // in a mix: the channel is known by its MIDI channel
  start(3); T.panel.target = 3; g.setObjectData('mix', st.mix); for (let c = 0; c < 16; c++) g.objectData.mix[P.channelAt(c) + 30] = c;
  turn(1, 13, 4095, 3); assert.equal(param(MIX, 'ch4.pan').get(g.objectData.mix), 65535); turn(18, 1, 0, 3); assert.equal(val('f1.res'), 0); turn(18, 1, 4095, 5); assert.equal(val('f1.res'), 0, 'another channel\'s knob');
  T.following.off(); T.following.g = null; T.following.rest = 600; assert.equal(listeners.length, 0); start();
});

test('Andromeda: memory cards are read only when asked and stored to only when they answered', { timeout: 20000 }, async () => {
  const sim = def.simulate(), api = apiOf(sim), st = sim.state, s = PROGRAM.slots; start(); T.cards.program.clear();
  assert.equal(s.banks.length, 11); assert.equal(MIX.slots.banks.length, 16); assert.ok(s.banks.slice(3).every(([b, t]) => /needs the card/.test(t) && canScan(PROGRAM, b, CTX) && !s.namesOnOpen(b) && !s.writable(b) && !s.names(b))); assert.ok(s.namesOnOpen(0));
  await assert.rejects(s.fetch(api, 3, 0), /memory card/); await assert.rejects(MIX.slots.fetch(api, 2, 0), /memory card/); assert.ok(!s.writable(3));
  st.card = { programs: [st.user.map((d) => Uint8Array.from(d))], mixes: [st.mixes.map((d) => Uint8Array.from(d))] };
  await s.fetch(api, 3, 0); assert.ok(s.writable(3) && !s.writable(4) && s.namesOnOpen(3) && !s.namesOnOpen(4));
  const d = PROGRAM.init(), user = Uint8Array.from(st.user[8]), out = s.store(3, 8, CTX, d); assert.equal(out.length, 3); assert.ok(def.gapAfter(out[0]) > 0);
  api.send(out); eq(st.card.programs[0][8], d); eq(st.user[8], user); assert.equal(st.global[62], 0); assert.ok(await s.stored(api, 3, 8, d)); assert.ok(!(await s.stored(api, 3, 9, d)));
  await s.play(api, 3, 8); assert.equal(PROGRAM.name(st.buffers[T.PROGRAM]), PROGRAM.name(d));
  MIX.setName(st.card.mixes[0][4], 'On the card'); await MIX.slots.play(api, 2, 4); assert.equal(MIX.name(st.mix), 'On the card'); await MIX.slots.play(api, 0, 4); assert.equal(st.mix[846], 0);
  st.card = null; await assert.rejects(s.fetch(api, 3, 0), /memory card/); assert.ok(!s.writable(3)); start();
});

test('Andromeda: the Chord button\'s notes by name', () => {
  const d = SETUP.init(), shown = () => SETUP.params.filter((p) => p.group === 'Chord').map((p) => at(p, d)).filter((p) => !p.hidden);
  assert.deepEqual(shown().map((p) => formatParam(p, p.get(d))), ['E 4 (+4)', 'G 4 (+7)']); assert.ok(shown().every((p) => p.readOnly));
  d.set([0, 0, 0, 15], P.CHORD + 8); d.set([255, 255, 255, 255], P.CHORD + 12); assert.equal(formatParam(shown()[2], 15), 'D# 5 (+15)');
  d.set([255, 255, 255, 255], P.CHORD); assert.equal(shown().length, 0);
});

test('Andromeda: a trigger source set on the panel that the list leaves out shows by its name', () => {
  const p = PROGRAM.params.find((x) => x.key === 'q.trsrc'), d = PROGRAM.init(), own = P.SOURCES.find(([v]) => !P.PROGRAM_SOURCES.some(([x]) => x === v));
  d[1714] = own[0]; assert.deepEqual(p.dynamic(d, CTX).options.at(-1), own);
});
