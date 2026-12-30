// The Line 6 POD xt editor (js/devices/defs/line6-podxt.js): messages, controls, live edits, models of packs, storing, files, translator, against the simulator.
// The unit's own program runs in line6-podxt-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { M, BANKS, parse, parseIdentity } from '../js/devices/defs/line6-podxt.js';
import { PARAMS, S, SET, SIZE, STOMP, MOD, DELAY, initProgram, clean, nameOf, semis } from '../js/devices/defs/line6-podxt-params.js';
import { AMPS, CABS, STOMPS, MODS, DELAYS, REVERBS, PACK } from '../js/devices/defs/line6-podxt-data.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const same = (a, b, t) => assert.deepEqual(Array.from(a), Array.from(b), t), by = (key) => PARAMS.find((p) => p.key === key), view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p), msg = (...b) => Uint8Array.from([0xf0, 0, 1, 0x0c, 3, ...b, 0xf7]), wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
function open() {
  const sim = M.def.simulate(), toasts = [], entries = [], sent = [], traffic = [], on = {}, ctx = { channel: 3, names: {}, loaded: new Set() }, tell = (dir, m) => traffic.forEach((f) => f({ dir, data: Uint8Array.from(m) }));
  const u = { sim, toasts, entries, sent, ctx, tell }; u.send = (m) => { sent.push(Array.from(m)); tell('out', m); const r = sim.handle(Uint8Array.from(m)); r.forEach((x) => tell('in', x)); return r; };
  const g = { ctx, connected: true, entry: { id: 'line6-podxt' }, objectData: {}, unitHolds: new Set(), set: [], setObjectData(k, d, how) { g.objectData[k] = Uint8Array.from(d); g.set.push(how); }, host: { library: { put: async (e) => { entries.push(e); } } }, emit() {}, on: (n, f) => { on[n] = f; }, transport: { on: (n, f) => { if (n === 'traffic') traffic.push(f); return () => {}; } },
    client: { send: async (m) => { u.send(m); }, request: async (m, { match, collect }) => { const got = []; for (const raw of u.send(m)) { if (collect?.(null, raw)) got.push({ raw }); else if (match(null, raw)) return collect ? { messages: got } : { raw }; } throw new Error('no answer'); } } };
  u.g = g; u.api = { g, ctx, toast: (t) => toasts.push(t), confirm: async () => true }; Object.assign(M.unit, { dumpAt: -1e9, sentAt: 0 }); return u;
}

test('messages: programs, the edit buffer, places, identity', () => {
  const d = initProgram('Lead'); assert.equal(M.storeMessage(200, d).length, 170); same(M.storeMessage(200, d).slice(5, 9), [0x71, 2, 1, 72]); same(parse(M.storeMessage(383, d)).data, d); assert.equal(parse(M.editMessage(d)).what, 'edit'); same(M.askPlaces(192, 32), msg(0x73, 1, 64, 0, 32));
  assert.deepEqual([0, 63, 64, 127].map((i) => BANKS[0].place(i)), [0, 63, 192, 255]); assert.deepEqual([0, 63, 64, 106].map((i) => BANKS[2].place(i)), [64, 127, 256, 298]); assert.equal(BANKS[1].place(63), 191); assert.deepEqual([BANKS[0].name(0), BANKS[0].name(127), BANKS[1].name(0), BANKS[2].name(20)], ['1A', '32D', 'FX1', 'AMP20']);
  const all = BANKS.flatMap((b) => Array.from({ length: b.count }, (_, i) => b.place(i))); assert.equal(new Set(all).size, all.length);
  assert.equal(parseIdentity(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 2, 0, 1, 0x0c, 3, 0, 2, 0, 0, 3, 0, 1, 0xf7])).member, 2); assert.equal(parseIdentity(Uint8Array.from([0xf0, 0x7e, 0x7f, 6, 2, 0, 1, 0x0c, 0, 0, 2, 0, 0, 3, 0, 1, 0xf7])), null);
});

test('messages of an update and unknown or damaged ones never go out', () => {
  for (const op of [0x52, 0x53, 0x54, 0x5c, 0x5e, 0x60, 0x63, 0x67, 0x68, 0x69, 0x6c, 0x6d, 0x6e, 0x6f, 0x00, 0x7f]) assert.match(M.refused(msg(op, 1, 2)), /never sends/, op.toString(16)); assert.match(M.refused(M.systemMessage(0x1b, 1)), /never sends/); assert.match(M.refused(M.systemMessage(0x10, 1)), /never sends/);
  for (const m of [M.askEdit, M.FINISH, M.storeMessage(1, initProgram()), M.systemMessage(0x1f, 2), M.askSystem(0x10)]) assert.equal(M.refused(m), null); assert.match(M.refused(M.editMessage(initProgram()).slice(0, -2).length ? Uint8Array.from([...M.editMessage(initProgram()).slice(0, -2), 0xf7]) : 0), /damaged/);
});

test('live: every setting by its controller, and the simulator then has the value of the editor', async () => {
  const u = open(), d = initProgram('Live'); await M.ready(u.api); u.send(M.editMessage(d)); assert.equal(new Set(PARAMS.map((p) => p.key)).size, PARAMS.length);
  for (const q of PARAMS) for (const p of [view(q, d)]) for (const v of p.options ? p.options.map((o) => o[0]) : [p.min, p.max, (p.max + p.min) >> 1]) {
    M.unit.dumpAt = -1e9; if (view(p, d).readOnly) continue; const was = d.slice(); writeParam(d, p, v); const out = M.programObject.sendParam(M.programObject.params.find((q) => q.key === p.key), v, d, u.ctx); assert.ok(out.length); out.forEach(u.send); const pack = p.options?.find((o) => o[0] === v)[1]; if (/\(pack\)$/.test(pack)) { same(u.sim.state.edit, was, 'a model that the unit does not have'); M.unit.want = null; d.set(was); u.send(M.editMessage(d)); } else same(u.sim.state.edit, d, `${p.key} ${v}`);
  }
});

test('the settings of a model have the names of the unit; no two show at one place', () => {
  assert.deepEqual([AMPS, CABS, STOMPS, MODS, DELAYS, REVERBS].map((l) => l.length), [107, 47, 31, 24, 14, 15]); assert.deepEqual([STOMP, MOD, DELAY].map((l) => l.length), [31, 24, 14]); assert.deepEqual(PACK.AMPS, [[37, 100]]);
  const shown = (key, v, group) => { const d = initProgram(); writeParam(d, by(key), v); return PARAMS.filter((p) => p.group === group).map((p) => view(p, d)).filter((p) => !p.hidden).map((p) => p.label).join(', '); };
  assert.equal(shown('stomp', 0, 'Stomp box'), 'On, Model, Drive, Gain, Tone'); assert.equal(shown('stomp', 30, 'Stomp box'), 'On, Model, Position, Heel, Toe, Mix'); assert.equal(shown('mod', 8, 'Modulation'), 'On, Model, Rotor, Tone, Mix, Position'); assert.equal(shown('delay', 3, 'Delay'), 'On, Model, Time, Tempo note, Feedback, Heads, Flutter, Mix, Position'); assert.match(shown('reverb', 0, 'Reverb'), /Dwell/); assert.match(shown('reverb', 3, 'Reverb'), /Decay, Pre-delay/);
  const tw = (key, v) => { const d = initProgram(); writeParam(d, by(key), v); return view(by('tweak'), d).options.map((o) => o[1]); }; assert.deepEqual(tw('stomp', 27).slice(1, 4), ['Stomp box: drive', 'Stomp box: gain', 'Stomp box: bass']); assert.deepEqual(tw('delay', 6).filter((t) => /Delay/.test(t)), ['Delay: time', 'Delay: offset', 'Delay: feedback left', 'Delay: feedback right', 'Delay: mix']); assert.equal(tw('reverb', 3).length, tw('reverb', 0).length + 1);
  for (const [key, group] of [['stomp', 'Stomp box'], ['mod', 'Modulation'], ['delay', 'Delay'], ['reverb', 'Reverb']]) for (const [v] of by(key).options) { const d = initProgram(); writeParam(d, by(key), v); const ps = PARAMS.filter((p) => p.group === group && !view(p, d).hidden), ccs = ps.map((p) => p.cc(p.max ?? 1)[0][0]); assert.equal(new Set(ccs).size, ccs.length, `${key} ${v}`); }
});

test('values as text and typed', () => {
  const d = initProgram(), t = (key) => { const p = view(by(key), d); return formatParam(p, readParam(d, p)); }, type = (key, s) => { const p = by(key); writeParam(d, p, p.parse(s)); return t(key); };
  assert.equal(type('time', '500'), '500 ms'); assert.equal(type('time', '1.5 s'), '1500 ms'); assert.equal(type('modSpeed', '3'), '3.00 Hz'); assert.equal(type('gateThr', '-40'), '-40 dB'); assert.equal(type('eqFreq3', '2.5k'), '2.5 kHz'); assert.equal(type('eqGain1', '-3.2'), '-3.2 dB'); assert.equal(type('drive', '50'), '50%'); assert.equal(type('compThr', '-20'), '-20 dB'); assert.equal(type('tempo', '87.5'), '87.5 BPM');
  writeParam(d, by('stomp'), 30); for (const s of [-24, -13, 0, 7, 24]) assert.equal(type('st80pitch', String(s)), `${s > 0 ? '+' : ''}${s} semitones`); assert.equal(semis(38), -13); writeParam(d, by('timeNote'), 4); writeParam(d, by('time'), 5000); assert.equal(d[SET + S.timeNote], 0);
  const p = by('ampOn'); d[SET + S.ampBypass] = 20; writeParam(d, p, 0); assert.equal(d[SET + S.ampBypass], 20, 'an odd value stays');
});

test('a model that the unit does not have: the editor reads what the unit plays and tells why', async () => {
  const u = open(); await M.programObject.fetch(u.api); u.g.unitHolds.add('program'); const d = u.sim.state.edit.slice(), was = d[SET + S.amp]; writeParam(d, by('amp'), 40); M.live(by('amp'), d, u.ctx).forEach(u.send); await wait(1100); assert.equal(u.g.objectData.program[SET + S.amp], was); assert.match(u.toasts.join(), /model pack/);
  writeParam(d, by('amp'), 41); M.live(by('amp'), d, u.ctx); assert.equal(parse(M.programObject.nameField.send(d)[0]).data[SET + S.amp], was, 'not in a whole send before the unit confirmed it'); await wait(1100); u.toasts.length = 1;
  writeParam(d, by('amp'), 5); M.live(by('amp'), d, u.ctx).forEach(u.send); await wait(1100); assert.equal(u.g.objectData.program[SET + S.amp], 5); assert.equal(u.toasts.length, 1);
  u.sim.state.edit[SET + S.bass] = 9; u.tell('in', [0xb0, 14, 9]); await wait(1100); assert.equal(u.g.objectData.program[SET + S.bass], 9, 'a knob on the unit');
});

test('programs and setups: names, load, store with a backup, Put back', async () => {
  const u = open(), SL = M.programObject.slots, d = initProgram('Solo'); for (const b of [0, 1, 2]) { const names = []; await SL.scanBank(u.api, b, (i, t) => { names[i] = t; }); assert.equal(names.length, BANKS[b].count); same(await SL.fetch(u.api, b, 5), u.sim.state.places[BANKS[b].place(5)]); }
  const n = BANKS[0].place(100), was = u.sim.state.places[n].slice(), ms = SL.store(0, 100, u.ctx, d); assert.equal(await M.def.beforeWrite(u.api, ms), true); assert.equal(u.entries.length, 1); ms.forEach(u.send); same(u.sim.state.places[n], d); assert.equal(await SL.stored(u.api, 0, 100, d), true); await M.putBack.run(u.api); same(u.sim.state.places[n], was); assert.ok(!M.putBack.available());
  same(await SL.play(u.api, 0, 100), was); assert.deepEqual(SL.recall(0, 9, u.ctx).map((m) => Array.from(m)), [[0xc3, 9]]); u.send(M.editMessage(d)); await SL.play(u.api, 2, 33); assert.equal(u.sim.state.edit[SET + S.amp], 33); assert.equal(u.sim.state.edit[SET + S.time], d[SET + S.time]);
  SL.store(2, 80, u.ctx, d).forEach(u.send); assert.equal(u.sim.state.places[BANKS[2].place(80)][SET + S.amp], 80); assert.match(SL.storeQuestion(2, 80, u.ctx, d), /setup of the amp/); u.sim.state.sys.set(0x1a, 0); M.unit.who = null; await M.ready(u.api); assert.equal(SL.recall(0, 9, u.ctx)[0][5], 0x61, 'program changes are off');
});

test('many stores: each place once, one end message, and lost ones are sent again', async () => {
  const u = open(), a = initProgram('A'), b = initProgram('B'), F = M.FINISH, out = M.tidySend([M.storeMessage(3, a), F, M.storeMessage(3, b), F, M.storeMessage(4, a), F]); assert.deepEqual(out.map((m) => parse(m).what), ['store', 'store', 'finish']); assert.equal(nameOf(parse(out[0]).data), 'B'); assert.deepEqual(M.tidySend([F, M.askEdit]).length, 1);
  out.forEach(u.send); u.sim.state.places[4] = initProgram('Lost'); assert.deepEqual(await M.def.afterSend(u.api, out), { lost: [], unread: [] }); same(u.sim.state.places[4], a); assert.match(M.def.sendQuestion(out).text, /2 sounds/); assert.ok(M.def.awaitOnSend(F).ok(msg(0x50))); assert.ok(!M.def.awaitOnSend(F).ok(msg(0x51, 3))); assert.equal(M.def.awaitOnSend(out[0]), null);
});

test('files: a bank back into its items, wrong choices made right', () => {
  const list = M.def.libraryItems([M.storeMessage(192, initProgram('One')), M.storeMessage(128, initProgram('Two')), M.FINISH, M.editMessage(initProgram('Three'))]); assert.deepEqual(list.map((x) => `${x.label}: ${x.name}`), ['Program 17A: One', 'Effect setup FX1: Two', 'Edit buffer: Three']); assert.equal(list[0].msgs.length, 2);
  const c = clean(new Uint8Array(SIZE).fill(255)); same(clean(c), c); assert.ok(c[SET + S.amp] < AMPS.length && c[SET + S.cab] < CABS.length); const bad = M.storeMessage(0, initProgram()); bad[9 + SET + S.cab] = 99; assert.equal(parse(M.def.rewriteOnSend(bad)[0]).data[SET + S.cab], 0); assert.equal(M.def.rewriteOnSend(M.storeMessage(0, initProgram())), null);
  same(M.programObject.fromSyx(M.programObject.toSyx(initProgram('File'))), initProgram('File')); const gl = M.globalObject.init(); gl[0] = 3; same(M.globalObject.fromSyx(M.globalObject.toSyx(gl)), gl);
});

test('translator: exact with itself, near with others', () => {
  const u = open(); for (let i = 0; i < 128; i++) { const d = u.sim.state.places[BANKS[0].place(i)]; same(M.fromCommon(M.toCommon(d)).data, d); const c = M.toCommon(d); delete c.extra; const e = M.fromCommon(c).data; if (d[SET + S.ampBypass] < 64) assert.equal(e[SET + S.amp], d[SET + S.amp]); if (d[SET + S.delayOn] > 63) assert.ok(Math.abs(by('time').get(e) - by('time').get(d)) < 9); }
  const r = M.fromCommon({ name: 'Lead', effects: { distortion: { type: 'High gain', drive: 0.9, level: 0.7 }, eq: { bands: [{ hz: 80, gain: 4 }, { hz: 5000, gain: -3 }] }, chorus: { rate: 0.4, depth: 0.5, level: 0.5 }, delay: { type: 'TAPE', time: 380, feedback: 0.3, level: 0.4 }, reverb: { type: 'HALL', time: 2.5, level: 0.3 }, exciter: { level: 1 } } });
  const d = r.data, t = (key) => { const p = by(key); return formatParam(p, readParam(d, p)); }; assert.equal(AMPS[d[SET + S.amp]], 'TreadPlate Dual'); assert.equal(DELAYS[d[SET + S.delay]], 'Tube Echo'); assert.equal(t('time'), '380 ms'); assert.deepEqual([t('eqFreq1'), t('eqGain1'), t('eqFreq4'), t('eqGain4')], ['80 Hz', '+4.0 dB', '5.0 kHz', '-3.0 dB']); assert.match(r.report.dropped.join(), /exciter/); assert.equal(nameOf(d), 'Lead');
});
