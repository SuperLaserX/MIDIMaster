// Akai MPC60 editor (js/devices/defs/akai-mpc60.js, akai-mpc60-sound.js): the mixer and its messages, sounds both ways with
// the demo unit, peaks drawn again, the library. The checks against the unit's own OS: akai-mpc60-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { initMixer, isMix, mixAt, mixMsg, mixOut, mixerMsgs, mixerOf } from '../js/devices/defs/akai-mpc60.js';
import * as S from '../js/devices/defs/akai-mpc60-sound.js';
import * as M from '../js/devices/defs/akai-mpc60-me35t.js';
import { readParam, writeShown } from '../js/core/model/memmap.js';
import { parseWav, writeWav } from '../js/core/wav.js';

const u8 = (x) => Uint8Array.from(x), eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m), O = Object.fromEntries(def.objects.map((o) => [o.key, o])), T = def._test;
const tone = (n, k = 0.06, a = 0.7) => Float32Array.from({ length: n }, (_, i) => a * Math.sin(i * k));
function device({ spoil = (b) => b } = {}) {
  Object.assign(T.cur, { sound: 3, picking: false, sending: false, wait: 0, before: null, last: 0 });
  const sim = def.simulate(), subs = new Set(), said = [], sent = []; let answers = [];
  const go = (b) => { sent.push(b); const x = spoil(b); if (x) for (const m of sim.handle(u8(x))) queueMicrotask(() => { const a = def.answer(m); [...subs].forEach((f) => f(m)); if (a) go(a); }); };
  const g = { connected: true, objectData: {}, loadedKeys: new Set(), setBusy() {}, setObjectData(k, d) { this.objectData[k] = u8(d); this.loadedKeys.add(k); }, client: { send: async (b) => go(b), sendNow: go }, transport: { on: (_e, f) => { subs.add(f); return () => subs.delete(f); }, sim, _reply: (m) => queueMicrotask(() => { const a = def.answer(m); [...subs].forEach((f) => f(m)); if (a) go(a); }) } };
  const api = (k) => ({ g, ctx: { loaded: g.loadedKeys }, get data() { return g.objectData[k] || O[k].init(); }, setData: (d) => g.setObjectData(k, d), refresh() {}, confirm: async () => true, form: async () => answers.shift() ?? null, toast: (t) => said.push(t) });
  return { sim, g, api, said, sent, act: (k, label, ...a) => { answers = a; return O[k].actions.find((x) => x.label === label).run(api(k)); } };
}
/** Pauses pass at once; waits for an answer do not run out while messages are on their way. */
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, ms, ...a) => real(cb, ms > 1200 && ms !== 60000 ? 60 : 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }

test('mixer: every value has its own byte, shows and types as its page does, and travels', () => {
  const p = O.mixer.params; assert.equal(p.length, 128); assert.equal(new Set(p.map((x) => x.offset)).size, 128);
  for (const x of p) for (const v of [x.min, x.min + 1, 0, 37, x.max]) { const d = initMixer(); writeShown(d, x, v, {}); assert.equal(readParam(d, x), v); const l = O.mixer.sendParam(x, v, d); eq(mixerOf(l.slice(-1), initMixer()), d, `${x.key} ${v}`); eq(O.mixer.fromSyx(O.mixer.toSyx(d)), d); }
  const pan = p.find((x) => x.key === 'pan3'), tune = p.find((x) => x.key === 'tune3'); assert.deepEqual([-64, 0, 63].map(pan.format), ['L64', 'C', 'R63']); assert.deepEqual(['L64', 'c', 'R63'].map(pan.parse), [-64, 0, 63]);
  assert.deepEqual([-120, 0, 60].map(tune.format), ['-120', '0', '+60']); assert.deepEqual(['-120', '0', '60', '99'].map(tune.parse), [-120, 0, 60, 60]);
  eq(mixMsg(4, 12, 123), [0xf0, 0x47, 15, 0x44, 0x45, 4, 12, 0x3c, 0x40, 0xf7], 'PRC1 +3 as the unit sends it'); assert.equal(def.describe(mixMsg(4, 12, 123)), 'MPC60 mixer: PRC1 tuning +3'); assert.equal(def.describe(mixMsg(2, 16, 0)), 'MPC60 mixer: DR01 pan L64');
});

test('mixer: no value is dropped by the "Minimum change" of 5, whatever came last', () => {
  for (let at = 0; at < 128; at += 31) for (const last of [0, 3, 20, 60, 64, 100, 127]) for (let v = 0; v <= (at < 96 ? 127 : 180); v++) { let l = last, took = null; for (const m of mixOut(at, v)) if (Math.abs(m[7] - l) >= 5) { l = m[7]; took = mixAt(m)[1]; } assert.equal(took, v, `${at} after ${last}: ${v}`); }
});

test('mixer: read with the panel buttons, edited, followed, checked', () => fast(async () => {
  const x = device(), d = await O.mixer.fetch(x.api('mixer')); eq(d, initMixer()); assert.match(x.said[0], /SONG, then MAIN SCREEN/); x.g.setObjectData('mixer', d);
  const want = u8(Array.from({ length: 128 }, (_, i) => (i * 53) % (i < 96 ? 128 : 181))); for (const m of O.mixer.sendAll.build(want)) x.sim.handle(m); eq(x.sim.state.mixer, want);
  eq(O.mixer.receive(mixMsg(1, 3, 9), d), u8(d).fill(9, 3, 4)); assert.equal(O.mixer.receive(u8([0xf0, 0x7e, 0, 0x7f, 0, 0xf7]), d), null);
  x.g.setObjectData('mixer', want); x.sim.state.mixer[40] ^= 1; await x.act('mixer', 'Check'); eq(x.sim.state.mixer, want); await x.act('mixer', 'Check'); assert.match(x.said.at(-1), /same mixer/);
}));

test('sounds: read, sent to a drum, put back; an empty place, no room, damage on the way', () => fast(async () => {
  const x = device(), a = x.api('sound'); T.cur.sound = 5; const old = await O.sound.fetch(a); assert.equal(S.nameAt(old), 'BASS'); assert.equal(S.wordCount(old), 9000); assert.match(x.said.at(-1), /drawn again/);
  T.cur.sound = 9; await assert.rejects(O.sound.fetch(a), /TOM4 holds no sound/);
  x.g.setObjectData('sound', S.fromFloats(tone(500), 'NEW')); await x.act('sound', 'Send sound', { to: '5', copy: 'yes' }); assert.equal(x.sim.state.sounds[5].length, 500); assert.equal(T.cur.sound, 5);
  await x.act('sound', 'Put back'); assert.equal(x.sim.state.sounds[5].length, 9000);
  await x.act('sound', 'Send sound', { to: '9', copy: 'yes' }); await x.act('sound', 'Put back'); assert.match(x.said.at(-1), /TOM4 was empty/); await x.act('sound', 'Play'); await new Promise((k) => setTimeout(k, 0)); eq(x.sim.state.notes, [41]);
  x.sim.state.free = 30000; await assert.rejects(T.sendSound(a, 7, new Float32Array(40000).fill(0.1)), /no room for 1\.0 s/);
  let n = 0; const y = device({ spoil: (b) => { if (S.kindOf(b) !== 2 || n++ !== 2) return b; const z = u8(b); z[50] ^= 1; return z; } }); await T.sendSound(y.api('sound'), 7, tone(700)); assert.equal(y.sim.state.sounds[7].length, 700); assert.equal(y.sent.filter((b) => S.kindOf(b) === 1).length, 2, 'from the start again');
}));

test('dump messages: 8 to 16 bits, damage noticed', () => {
  for (const bits of [8, 12, 14]) { const w = Int16Array.from({ length: 150 }, (_, i) => Math.round((2 ** (bits - 1) - 1) * Math.sin(i))), m = S.dumpMsgs(w, 7, bits), h = S.headerOf(m[0]); assert.deepEqual(h, { n: 7, bits, period: 25000, length: 150 }); eq(S.wordsOfDump(h, m.slice(1)), w.map((x) => x * 2 ** (16 - bits))); assert.equal(S.wordsOfDump(h, m.slice(1, -1)), null); m[1][9] ^= 1; assert.equal(S.wordsOfDump(h, m.slice(1)), null); }
  for (const b of [[], [0xf0, 0x7e, 0, 1, 0xf7], [0xf0, 0x7e, 0, 6, 1, 0xf7]]) assert.equal(S.kindOf(u8(b)), null);
});

test('peaks torn by the unit are drawn again; whole sounds are left alone', () => {
  const tear = (q) => (Math.abs(q) > 32767 ? ((Math.round(q * 256) * 128) & 0xffff) << 16 >> 16 : Math.trunc(q)), true1 = Float32Array.from({ length: 3000 }, (_, i) => 52000 * Math.sin(i / 40)), w = Int16Array.from(true1, tear), m = S.mend(w);
  assert.ok(m.mended > 900); let e = 0, p = 0; for (let i = 100; i < 2900; i++) { e += (m.f[i] * 52000 - true1[i]) ** 2; p += true1[i] ** 2; } assert.ok(10 * Math.log10(p / e) > 25, `${10 * Math.log10(p / e)} dB`);
  let seed = 3; const noise = Int16Array.from({ length: 4000 }, () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return ((seed >> 9) % 40000) - 20000; }); assert.ok(S.mend(noise).mended < 8); assert.equal(S.mend(new Int16Array(500)).mended, 0);
  assert.ok(Math.max(...S.roomFor(tone(400, 3, 1)).map(Math.abs)) <= 8191);
});

test('WAV: 12 bits survive the way out and in; the name stays', () => {
  const d = S.fromFloats(tone(900), 'Sine'), w = parseWav(writeWav([S.toInt16(d)], S.RATE).buffer ?? writeWav([S.toInt16(d)], S.RATE)); assert.equal(w.sampleRate, 40000); const e = S.toFloats(S.fromFloats(w.channels[0], 'Sine')), f = S.toFloats(d); assert.ok(f.every((x, i) => Math.abs(x - e[i]) < 0.0011));
  const nf = O.sound.nameField; assert.equal(nf.get(nf.set(d, 'Snare tight 2')), 'Snare tight 2'); eq(S.wavePart(nf.set(d, 'x')), S.wavePart(d));
});

test('complete dump: its messages can go back; the library reads them', () => {
  assert.equal(def.fullDump.length, 37); const x = device(), step = def.fullDump[5]; const got = []; let q = [u8(step.bytes())]; for (let k = 0; q.length && k < 999; k++) { const out = q.flatMap((b) => x.sim.handle(b)); q = []; for (const m of out) { if (step.accept(m)) got.push(m); const a = def.answer(m); if (a) q.push(a); } }
  assert.ok(step.expect(got)); assert.ok(!step.expect(got.slice(0, -1))); assert.ok(step.end(S.dumpMsgs([], 0, 12)[0])); const r = [{ step, messages: got, count: got.length }]; def.afterFullDump({ results: r }); assert.equal(S.headerOf(r[0].messages[0]).n, 5);
  const all = [...r[0].messages, ...mixerMsgs(initMixer())], items = def.libraryItems(all); assert.deepEqual(items.map((i) => [i.object, i.name]), [['mixer', ''], ['sound', 'BASS']]); assert.ok(def.recognise(all[0]) && def.recognise(all.at(-1))); assert.ok(!def.recognise(all[1]));
  assert.deepEqual(def.rewriteOnSend(all[0]).map(S.kindOf), [3, 1]); assert.equal(def.rewriteOnSend(all[1]), null); assert.equal(def.rewriteOnSend(all.at(-1)).length, 2); assert.match(def.sendQuestion(all).text, /Replaces BASS/); assert.equal(def.sendQuestion(all.filter(isMix)), null);
});

test('translators: whole within the MPC60; volume, pan and tuning of another kit by its notes', () => {
  const d = u8(Array.from({ length: 128 }, (_, i) => (i * 29) % (i < 96 ? 128 : 181))), c = O.mixer.toCommon(d); eq(O.mixer.fromCommon(c, initMixer()).data, d); delete c.extra;
  const k = O.mixer.fromCommon({ notes: [{ note: 36, level: 0.5, pan: -1, coarse: -2, fine: 50 }, { note: 60, level: 1 }, { note: 90 }] }, initMixer()), at = (key) => readParam(k.data, O.mixer.params.find((p) => p.key === key)); assert.deepEqual(['vol3', 'pan3', 'tune3', 'vol16'].map(at), [64, -63, -15, 127]); assert.ok(k.report.dropped.length);
  const s = S.fromFloats(tone(300), 'A'); eq(O.sound.fromCommon(O.sound.toCommon(s), O.sound.init()).data, s); eq(O.sound.fromCommon({ notes: [] }, s).data, s);
});

test('ME-35T settings: the message as the unit sends it, every value, read, sent, kept in a file', () => fast(async () => {
  const d0 = M.init(); eq(M.setMsg(d0, 0), [0xf0, 0x47, 0, 3, 0x49, 0, 15, 42, 50, 0, 3, 64, 80, 40, 0, 0xf7], 'as it comes'); d0[7] = 99; eq(M.setMsg(d0, 0).slice(13, 15), [0x78, 0x1e]);
  const o = O.me35t1, p = o.params; assert.equal(p.length, 65); assert.equal(new Set(p.map((x) => x.offset)).size, 65);
  for (const x of p) for (const v of x.options ? [x.options[0][0], x.options.at(-1)[0]] : [x.min, x.max]) { const d = M.init(); writeShown(d, x, v, {}); assert.equal(readParam(d, x), v); eq(o.fromSyx(o.toSyx(d)), d, `${x.key} ${v}`); }
  assert.deepEqual([0, 42, 46, 59, 60, 75, 76].map(M.noteText), ['0 (NONE)', '42 (HIHT)', '46 (HIHT-OPEN)', '59 (NONE)', '60 (DR01)', '75 (DR16)', '76 (NONE)']);
  const x = device(), d = await o.fetch(x.api('me35t1')); eq(d, x.sim.state.me.units[0]); const w = u8(d); w.set([3, 60, 99, 5, 7, 20, 0, 99], 16); w[64] = 5; x.g.setObjectData('me35t2', w); await x.act('me35t2', 'Send'); await new Promise((k) => setTimeout(k, 0)); eq(x.sim.state.me.units[1], w); eq(x.sim.state.me.units[0], d); await x.act('me35t2', 'Check'); assert.match(x.said.at(-1), /same values/); x.sim.state.me.units[1][20] ^= 1; await x.act('me35t2', 'Check'); assert.match(x.said.at(-1), /Input 3\. Send again/);
  const ask = u8([0xf0, 0x47, 0, 6, 0x49, 2, 0xf7]), l = [...M.setMsgs(d), ...M.setMsgs(w)]; assert.equal(def.answer(ask), null, 'only while sending'); const wait = def.awaitOnSend(l[2]); assert.ok(wait.answer(ask)); assert.ok(!wait.answer(M.setMsg(d, 2))); eq(def.answer(ask), l[2]); assert.equal(def.answer(ask), null);
  assert.deepEqual(def.libraryItems(l).map((i) => [i.object, i.msgs.length]), [['me35t1', 8], ['me35t2', 8]]); assert.ok(def.recognise(l[0]) && !def.recognise(ask)); assert.match(def.sendQuestion(l).text, /Unit 1 and then Unit 2/); assert.ok(def.fullDump[36].expect(l.slice(8)) && !def.fullDump[36].expect(l.slice(9))); assert.match(def.describe(l[1]), /input 2/);
}));
