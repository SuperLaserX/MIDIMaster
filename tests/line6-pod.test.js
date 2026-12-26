// The Line 6 PODs (js/devices/defs/line6-pod-common.js, line6-pod.js, line6-podpro.js, line6-basspod.js): messages, controls, live edits, storing, files,
// translator, against the simulator. The units' own OS runs in line6-pod-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { M as POD, F, AMPS, EFFECTS, timeOf } from '../js/devices/defs/line6-pod.js';
import { M as PRO } from '../js/devices/defs/line6-podpro.js';
import { M as BASS, F as B, THRESHOLD } from '../js/devices/defs/line6-basspod.js';
import { N, slotName, parseIdentity } from '../js/devices/defs/line6-pod-common.js';
import { formatParam, readParam, writeParam } from '../js/core/model/memmap.js';

const ALL = [POD, PRO, BASS], range = (n) => Array.from({ length: n }, (_, i) => i), view = (p, d) => (p.dynamic ? { ...p, ...p.dynamic(d, {}) } : p), same = (a, b, t) => assert.deepEqual(Array.from(a), Array.from(b), t), by = (M, key) => M.programObject.params.find((p) => p.key === key);
function open(M) {
  const sim = M.def.simulate(), toasts = [], entries = [], sent = [], traffic = [], on = {}, ctx = { channel: 3, names: {}, loaded: new Set() }, tell = (dir, m) => traffic.forEach((f) => f({ dir, data: Uint8Array.from(m) }));
  const u = { sim, toasts, entries, sent, ctx, on, tell }; u.send = (m) => { sent.push(Array.from(m)); tell('out', m); const r = sim.handle(Uint8Array.from(m)); r.forEach((x) => tell('in', x)); return r; };
  const g = { ctx, connected: true, entry: { id: M.def.id }, objectData: {}, unitHolds: new Set(), set: [], setObjectData(k, d, how) { g.objectData[k] = Uint8Array.from(d); g.set.push(how); }, host: { library: { put: async (e) => entries.push(e) } }, emit() {}, on: (k, f) => { on[k] = f; return () => {}; }, transport: { on: (what, f) => { if (what === 'traffic') traffic.push(f); return () => {}; } },
    client: { send: async (m) => { u.send(m); }, request: async (m, { match }) => { const r = u.send(m).find((x) => match(null, x)); if (!r) throw new Error('no answer'); return { raw: r }; } } };
  u.g = g; u.api = { g, ctx, toast: (t) => toasts.push(t), confirm: async () => true }; M.unit.dumpAt = -1e9; M.unit.sentAt = 0; return u;
}
const edited = (M, name) => { const d = M.initProgram(name); writeParam(d, by(M, 'amp'), 4); writeParam(d, by(M, 'fx'), 1); writeParam(d, by(M, 'treble'), 51); return d; };

test('the messages: high nibble first, one, edit, all, the requests', () => {
  for (const M of ALL) {
    const d = edited(M, 'Lead'), v = M === BASS ? 1 : 0; assert.equal(M.oneMessage(3, d).length, 10 + 2 * M.SIZE); same(M.parse(M.oneMessage(35, d)).data, d); assert.equal(M.parse(M.editMessage(d)).what, 'edit'); assert.equal(M.editMessage(d)[7], v);
    same(M.askOne(3), [0xf0, 0, 1, 0x0c, M === BASS ? 2 : 1, 0, 0, 3, 0xf7]); const all = M.def.simulate().handle(M.askAll)[0]; assert.equal(M.parse(all).list.length, N); assert.equal(M.nameOf(M.parse(all).list[35]), 'Demo 9D');
  }
  assert.equal(slotName(0), '1A'); assert.equal(slotName(35), '9D'); assert.equal(POD.parse(BASS.askAll), null); same(PRO.oneMessage(1, PRO.initProgram()), POD.oneMessage(1, POD.initProgram()));
  const who = parseIdentity(Uint8Array.from([0xf0, 0x7e, 4, 6, 2, 0, 1, 0x0c, 0, 0, 0, 3, 0x30, 0x32, 0x33, 0x30, 0xf7])); assert.deepEqual([who.channel, who.version], [4, '0230']); assert.equal(parseIdentity(POD.askAll), null);
});

test('messages that write into the sound processor, damaged ones and wrong places stay out', () => {
  for (const M of ALL) {
    const type = M === BASS ? 2 : 1, bad = (l) => Uint8Array.from([0xf0, 0, 1, 0x0c, type, ...l, 0xf7]), d = M.initProgram(); for (const op of [2, 3, 4, 5, 6, 7, 8, 0x40]) assert.match(M.def.skipOnSend(bad([op, 1, 2, 3])), /sound processor/);
    const high = M.oneMessage(0, d); high[7] = 36; assert.match(M.def.skipOnSend(high), /damaged/); assert.match(M.def.skipOnSend(M.editMessage(d).slice(0, -3).length ? Uint8Array.from([...M.editMessage(d).slice(0, -3), 0xf7]) : d), /damaged/); assert.match(M.def.skipOnSend(M.askOne(36)), /damaged/);
    const wide = M.editMessage(d); wide[12] = 0x20; assert.match(M.def.skipOnSend(wide), /damaged/); for (const m of [M.oneMessage(0, d), M.editMessage(d), M.askEdit, M.askAll]) assert.equal(M.def.skipOnSend(m), null);
  }
});

test('live: each control goes by its controller, and the unit has the value of the editor', () => {
  for (const M of ALL) {
    const u = open(M), d = M.initProgram('Live'), P = M.programObject.params, fx = by(M, 'fx'), amp = by(M, 'amp'); const go = (p) => { M.unit.dumpAt = -1e9; const out = M.programObject.sendParam(p, 0, d, u.ctx); out.forEach(u.send); return out; };
    M.programObject.sendAll.build(d, u.ctx).forEach(u.send); const seen = new Set();
    const round = () => { for (const p of P) { const q = view(p, d); if (q.hidden || p.macro) continue; seen.add(p.key); for (const v of q.options ? q.options.map((o) => o[0]).slice(-3) : [q.min ?? 0, 40, q.max]) { if (p === fx || p === amp) continue; writeParam(d, q, v); const out = go(p); if (p.cc) assert.ok(out.every((m) => m[0] === 0xb3), p.key); same(u.sim.state.edit, d, `${M.def.sysex.model} ${p.key} ${v}`); } } };
    for (const v of range(16)) { writeParam(d, fx, v); const out = go(fx); assert.equal(out.sendKey, 'program:edit'); same(u.sim.state.edit, d); round(); } for (const v of range(amp.options.length)) { writeParam(d, amp, v); go(amp); same(u.sim.state.edit, d); round(); }
    assert.equal(seen.size + 1, P.length, 'every control was visible once');
  }
});

test('after a whole send, everything goes whole for a moment: no old controller can come after it', () => {
  const u = open(POD), d = POD.initProgram(); const a = POD.programObject.sendParam(by(POD, 'amp'), 0, d, u.ctx); assert.equal(a[0][0], 0xf0); assert.equal(POD.programObject.sendParam(by(POD, 'bass'), 0, d, u.ctx).sendKey, 'program:edit'); POD.unit.dumpAt = -1e9; assert.equal(POD.programObject.sendParam(by(POD, 'bass'), 0, d, u.ctx)[0].length, 3);
});

test('the channel of the unit is used; when it hears all, the one of the page', async () => {
  const u = open(POD); await POD.programObject.fetch(u.api); assert.equal(POD.change(u.ctx, 4)[0], 0xc3); const v = open(POD); v.sim.state.channel = 9; await POD.programObject.fetch(v.api); same(POD.change(v.ctx, 4), [0xc9, 5]);
});

test('values as text: delay time, speeds, gate, ratio, and typed ones', () => {
  const d = POD.initProgram(), t = (key) => { const p = view(by(POD, key), d); return formatParam(p, readParam(d, p)); }, type = (key, s) => { const p = by(POD, key); writeParam(d, p, p.parse(s)); return t(key); };
  assert.equal(type('time', '500'), '500.0 ms'); assert.equal(type('time', '1.5 s'), '1.500 s'); assert.equal(timeOf(d), 7800); assert.equal(type('gateThr', '-40'), '-40 dB'); writeParam(d, by(POD, 'fx'), 8); assert.equal(type('speed', '2'), '2.0 Hz'); assert.equal(type('depth', '5'), '4.97 ms'); assert.equal(type('modFb', '-20'), '-20');
  writeParam(d, by(POD, 'fx'), 11); writeParam(d, by(POD, 'ratio'), 5); assert.equal(t('ratio'), 'Infinite'); assert.equal(by(POD, 'extra'), undefined); assert.ok(by(PRO, 'extra'));
});

test('only the controls of the chosen effect; a new effect starts with values of its own', () => {
  const shown = (M, v) => { const d = M.initProgram(); writeParam(d, by(M, 'fx'), v); return M.programObject.params.filter((p) => p.group === 'Effect' && !view(p, d).hidden).map((p) => p.label).join(', '); };
  assert.equal(shown(POD, 2), 'Effect, Effect tweak, On, Rotor, Fast speed, Slow speed'); assert.equal(shown(POD, 10), 'Effect, Effect tweak'); assert.equal(shown(POD, 7), 'Effect, Effect tweak, Ratio'); assert.equal(shown(BASS, 14), 'Effect, On, Effect tweak, Crossover, Drive, Tone'); assert.equal(shown(BASS, 10), 'Effect, Effect tweak, Crossover');
  const d = POD.initProgram(); writeParam(d, by(POD, 'fx'), 5); assert.deepEqual([d[F.delay], d[F.mod]], [1, 1]); const t = timeOf(d); writeParam(d, by(POD, 'fx'), 10); assert.deepEqual([d[F.delay], d[F.mod], timeOf(d)], [0, 0, t]);
  const b = BASS.initProgram(); writeParam(b, by(BASS, 'comp'), 40); assert.equal(b[B.thr], THRESHOLD[40]); assert.equal(THRESHOLD.length, 64);
});

test('what the unit cannot check itself is made right before it goes out', () => {
  for (const M of ALL) {
    const c = M.clean(new Uint8Array(M.SIZE).fill(255)); same(M.clean(c), c); const at = M === BASS ? B : F; assert.ok(c[at.cab] < 16 && c[at.fx] < 16 && c[at.amp] < 32);
    const raw = Uint8Array.from(M.oneMessage(2, M.initProgram())), o = 9 + 2 * at.cab; raw[o] = 15; raw[o + 1] = 15; const out = M.def.rewriteOnSend(raw); assert.ok(M.parse(out[0]).data[at.cab] < 16); assert.equal(M.def.rewriteOnSend(M.oneMessage(2, M.initProgram())), null);
    const all = M.def.simulate().handle(M.askAll)[0]; assert.equal(M.def.rewriteOnSend(all).length, N); assert.match(M.def.sendQuestion([all]).text, /all 36/); assert.equal(M.def.sendQuestion([M.editMessage(c)]), null);
  }
  const u = open(POD); POD.change(u.ctx, 0); POD.unit.who = { member: 1, channel: 16 }; const d = POD.initProgram(); d[F.amp] = 31; assert.ok(POD.parse(POD.programObject.sendAll.build(d, u.ctx)[0]).data[F.amp] < 28, 'OS 1.x has 28 amps');
});

test('programs: names, reading without a load, store with a backup, Put back', async () => {
  for (const M of ALL) {
    const u = open(M), names = [], S = M.programObject.slots, d = edited(M, 'Solo'); await M.programObject.fetch(u.api); await S.scanBank(u.api, 0, (i, t) => { names[i] = t; }); assert.equal(names.length, N); same(await S.fetch(u.api, 0, 20), u.sim.state.programs[20]); assert.equal(u.sim.state.now, 0);
    const was = Uint8Array.from(u.sim.state.programs[20]), ms = S.store(0, 20, u.ctx, d); assert.equal(await M.def.beforeWrite(u.api, ms), true); assert.equal(u.entries.length, 1); ms.forEach(u.send); same(u.sim.state.programs[20], d); assert.equal(await S.stored(u.api, 0, 20, d), true);
    assert.ok(M.putBack.available()); await M.putBack.run(u.api); same(u.sim.state.programs[20], was); assert.ok(!M.putBack.available());
    await S.play(u.api, 0, 7); same(u.sim.state.edit, u.sim.state.programs[7]); M.programObject.sendAll.build(d, u.ctx).forEach(u.send); await S.play(u.api, 0, 7); same(u.sim.state.edit, u.sim.state.programs[7], 'the same program again, after a change');
    const handle = u.sim.handle; u.sim.handle = (b) => (M.parse(b)?.what === 'one' ? [] : handle(b)); assert.deepEqual(await M.def.afterSend(u.api, [M.oneMessage(3, d)]), { lost: ['program 1D'], unread: [] });
  }
});

test('a knob on the unit: the editor reads the edit buffer again', async () => {
  const u = open(POD), d = await POD.programObject.fetch(u.api); u.tell('in', [0xb0, 14, 100]); await new Promise((r) => { setTimeout(r, 600); }); assert.equal(u.g.set.length, 0, 'not before the page has a program of the unit');
  u.g.unitHolds.add('program'); u.sim.state.edit[F.bass] = 50; u.tell('in', [0xb0, 14, 100]); await new Promise((r) => { setTimeout(r, 600); }); assert.deepEqual(u.g.set, [{ fromUnit: true }]); assert.equal(u.g.objectData.program[F.bass], 50); assert.notEqual(d[F.bass], 50);
  await POD.programObject.slots.play(u.api, 0, 5); await new Promise((r) => { setTimeout(r, 600); }); assert.equal(u.g.set.length, 1, 'Play leaves the page as it is'); POD.unit.loadAt = 0; u.tell('in', [0xc0, 6]); await new Promise((r) => { setTimeout(r, 600); }); assert.equal(u.g.set.length, 2, 'a program chosen on the unit'); u.g.set.length = 1;
  // the tweak knob of the editor: the unit moves other settings, so they are read after it
  const p = by(POD, 'tweak'), e = Uint8Array.from(u.g.objectData.program); writeParam(e, p, 40); same(POD.programObject.sendParam(p, 40, e, u.ctx)[0], [0xb3, 1, 80]); await new Promise((r) => { setTimeout(r, 1200); }); assert.equal(u.g.set.length, 2); u.on.destroyed();
});

test('files: the list of what is in one, one program of a complete dump', () => {
  for (const M of ALL) { const all = M.def.simulate().handle(M.askAll)[0], items = M.def.libraryItems([all, M.editMessage(M.initProgram('E')), M.askEdit]); assert.equal(items.length, N + 2); assert.equal(items[5].label, 'Program 2B'); assert.equal(items[N].name, 'E'); assert.equal(items[N + 1].object, null); assert.match(M.def.describe(all), /all 36/); assert.equal(M.programObject.fromSyx([all]).length, M.SIZE); assert.equal(M.def.describe(Uint8Array.of(0xf0, 1, 0xf7)), null); }
});

test('translator: exact within the family, near for others', () => {
  for (const M of ALL) {
    for (const d of M.def.simulate().state.programs) { const c = M.toCommon(d), r = M.fromCommon(c); same(r.data, d); assert.equal(c.kind, 'effect'); delete c.extra; const n = M.fromCommon(c).data; assert.equal(M.nameOf(n), M.nameOf(d)); const at = M === BASS ? B : F; assert.equal(n[at.amp], d[at.amp]); assert.equal(n[at.drive], d[at.drive]); }
    const r = M.fromCommon({ effects: { distortion: { type: 'High gain', drive: 0.9, level: 1 }, chorus: { type: 'CHORUS', depth: 0.5, rate: 0.4, level: 1 }, phaserx: { level: 1 } } }); assert.ok(r.report.approximated.length >= 2); assert.match(r.report.dropped.join(), /phaserx/);
  }
  same(PRO.fromCommon(POD.toCommon(edited(POD, 'Swap'))).data, edited(POD, 'Swap'));
  const e = POD.fromCommon({ effects: { delay: { time: 500, feedback: 0.5, level: 0.5 }, modulation: { type: 'TREMOLO', hz: 4, depth: 1, level: 1 }, reverb: { type: 'SPRING', time: 2, level: 0.5 } } }).data; assert.equal(EFFECTS[e[F.fx]], 'Delay + Tremolo'); assert.equal(timeOf(e), 2600); assert.equal(e[F.at] << 8 | e[F.at + 1], 250); assert.equal(e[F.revType], 0); assert.equal(AMPS.length, 32);
});

test('pauses: a load, a store, a whole send, and the switches of OS 1.x', () => {
  const u = open(POD), d = POD.initProgram(); POD.change(u.ctx, 0); POD.unit.who = { member: 3 }; assert.deepEqual([POD.gapAfter(Uint8Array.of(0xc0, 1)), POD.gapAfter(Uint8Array.of(0xb0, 50, 127)), POD.gapAfter(POD.editMessage(d)), POD.gapAfter(POD.oneMessage(1, d)), POD.gapAfter(POD.askAll)], [500, 8, 300, 500, 0]); POD.unit.who = { member: 1 }; assert.equal(POD.gapAfter(Uint8Array.of(0xb0, 50, 127)), 200);
});
