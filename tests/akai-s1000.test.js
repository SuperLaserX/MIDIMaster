// Akai S1000 / S1100 editors (js/devices/defs/akai-s1000-common.js): the bytes, the demo unit, programs and keygroups, samples,
// WAV, the library, the S1100's screen. The checks against the units' own code: akai-s1000-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import s1000 from '../js/devices/defs/akai-s1000.js';
import s1100 from '../js/devices/defs/akai-s1100.js';
import * as D from '../js/devices/defs/akai-s1000-common.js';
import * as X from '../js/devices/defs/akai-s1100-screen.js';
import { parseWav, writeWav } from '../js/core/wav.js';
import { readParam, writeShown } from '../js/core/model/memmap.js';
import { fullDumpSteps, stepComplete } from '../js/devices/generic/fulldump.js';

const u8 = (x) => Uint8Array.from(x), eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m), DEFS = [s1000, s1100];
const par = (o, key) => o.params.find((p) => p.key === key), msgs = (x) => (!x?.length ? [] : typeof x[0] === 'number' ? [x] : x);
function device(def, { spoil = (b) => b } = {}) {
  const T = def._test, sim = def.simulate(), sent = [], said = [], subs = new Set(), o = Object.fromEntries(def.objects.map((x) => [x.key, x])); Object.assign(T.cur, { program: 0, sample: 0, cat: null, kgs: null, g: null });
  const ctx = {}, g = { ctx, objectData: {}, loadedKeys: new Set(), setBusy() {}, setObjectData(k, d) { this.objectData[k] = d; this.loadedKeys.add(k); } }; ctx.loaded = g.loadedKeys; let answers = [];
  const go = (b) => { sent.push(b); const x = spoil(b); if (x) for (const m of sim.handle(u8(x))) [...subs].forEach((f) => f(m)); };
  g.client = { send: async (b) => go(b), sendAt: go }; g.transport = { on: (_e, cb) => { subs.add(cb); return () => subs.delete(cb); } };
  const api = (k) => ({ g, ctx, get data() { return g.objectData[k] || o[k].init(); }, setData: (d) => g.setObjectData(k, d), confirm: async () => true, form: async () => answers.shift() ?? null, toast: (t) => said.push(t) });
  const read = async (k) => { g.setObjectData(k, await o[k].fetch(api(k))); return g.objectData[k]; };
  const set = (k, key, v) => { const p = par(o[k], key), d = g.objectData[k]; writeShown(d, p, v, ctx); for (const m of msgs(o[k].sendParam(p, v, d, ctx))) go(m); return d; };
  return { def, T, sim, g, o, ctx, api, go, sent, said, read, set, act: async (k, label, ...a) => { answers = a; await o[k].actions.find((x) => x.label === label).run(api(k)); }, names: () => sim.state.programs.map((p) => D.nameAt(p)).join(), samples: () => sim.state.samples.map((p) => D.nameAt(p)).join() };
}
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, _ms, ...a) => real(cb, 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }
const wavy = (words, name) => { const d = D.initWave(words, name); for (let i = D.REC; i < d.length; i++) d[i] = (i * 31 + (i >> 5)) & 255; return d; };

test('S1000 / S1100: every value of a program, of a sample and of the settings is kept, alone', () => {
  for (const def of DEFS) for (const obj of def.objects) {
    if (obj.key === 'wave') continue; const d0 = obj.init(); if (obj.key === 'sample') D.setLoop(d0, 0, { at: 900, len: 500, dwell: 9999 }); if (obj.key === 'programs') d0.set(D.newHead('X'));
    const mine = obj.params.filter((p) => !p.readOnly && !p.dynamic?.(d0, {}).hidden); assert.ok(mine.length > 4, obj.key);
    for (const p of mine) {
      if (/Sample1$|^(start|end|at\d|len\d|dwell\d)$/.test(p.key)) continue;
      for (const v of p.options ? p.options.map((o) => o[0]) : [p.min, p.max, Math.round((p.min + p.max) / 2) + 0 || 0]) {
        const d = u8(d0); writeShown(d, p, v, {}); assert.equal(readParam(d, p), v, `${obj.key} ${p.key} ${v}`);
        if (v === p.max || p.options) for (const q of mine) if (q !== p) assert.equal(readParam(d, q), readParam(d0, q), `${p.key} moved ${q.key}`);
        if (obj.fromSyx) { const l = msgs(obj.toSyx(d, {})); if (obj.key === 'program') assert.ok(D.sameProgram(obj.fromSyx(l), d), p.key); else eq(obj.fromSyx(l), d, p.key); }
      }
    }
  }
});

test('the S1100 has outputs to scale and a level to the effects; the rest is the same bytes', () => {
  const [a, b] = DEFS.map((d) => new Set(d.objects[0].params.filter((p) => /^(common|kg1)$/.test(p.section)).map((p) => p.key)));
  assert.deepEqual([...b].filter((k) => !a.has(k)), ['monoScale']); assert.deepEqual([...a].filter((k) => !b.has(k)), []); assert.equal(par(s1000.objects[0], 'effect').options.length, 2); assert.equal(par(s1100.objects[0], 'effect').options.length, 8);
  assert.equal(s1000.pages, undefined); assert.equal(s1100.pages[0].key, 'screen');
});

test('tuning words: semitones and cents, each way', () => {
  for (let st = -49; st <= 50; st++) for (let ct = -50; ct < 50; ct++) if (st < 50 || ct <= 0) assert.deepEqual(D.tuneOf(D.tuneWord(st, ct)), [st, ct]); assert.equal(D.tuneWord(50, 49), 12800);
});

test('a sample\'s points and loops stay inside it', () => {
  const h = D.newHeader(1000); D.setPoints(h, { start: 5000 }, 'start'); assert.deepEqual(D.points(h), { length: 1000, start: 871, end: 999 }); D.setPoints(h, { end: 3 }); assert.deepEqual(D.points(h), { length: 1000, start: 0, end: 128 });
  D.setLoop(h, 3, { at: 5000, len: 9000, dwell: 20000 }); assert.deepEqual(D.loopOf(h, 3), { at: 999, fine: 0, len: 960, dwell: 9999 }); assert.deepEqual([h[16], h[17]], [1, 3]); D.setLoop(h, 1, { at: 500, len: 100, dwell: 5, fine: 512 }); assert.deepEqual([h[16], h[17]], [2, 1]); assert.equal(D.loopOf(h, 1).fine, 512);
  const bad = u8(h); bad.fill(255, 19, 22); bad.fill(255, 30, 62); bad[138] = 1; bad[139] = 0; const f = D.fixHeader(bad); assert.ok(D.points(f).end === 999 && D.points(f).start <= 871); for (let i = 0; i < 8; i++) assert.ok(D.loopOf(f, i).at < 1000); assert.equal(f[138] | (f[139] << 8), 6000);
  const p = par(s1000.objects.find((o) => o.key === 'sample'), 'dwell1'), e = D.newHeader(4000); writeShown(e, p, 9999, {}); assert.deepEqual(D.loopOf(e), { at: 3999, fine: 0, len: 1000, dwell: 9999 });
});

test('live edits go to the unit\'s program only, a keygroup\'s as that keygroup; names stay unique', () => fast(async () => {
  for (const def of DEFS) {
    const x = device(def); await x.read('program'); assert.equal(x.names(), 'BASS,KIT'); assert.equal(x.o.program.warning(x.ctx), null); assert.equal(x.said.length, 0);
    x.sent.length = 0; x.set('program', 'ampAttack1', 41); assert.deepEqual(x.sent.map((m) => m[3]), [9]); x.set('program', 'loudness', 33); assert.deepEqual(x.sent.map((m) => m[3]), [9, 7]); assert.equal(x.sim.state.programs[0][D.base(0) + 12], 41); assert.equal(x.sim.state.programs[0][25], 33);
    const nf = x.o.program.nameField, d = nf.set(x.g.objectData.program, 'KIT'); assert.equal(nf.get(d), 'KIT.2'); x.go(nf.send(d, x.ctx, x.g.objectData.program)); x.g.objectData.program = d; assert.equal(x.names(), 'KIT.2,KIT'); assert.equal(D.uniqueName('LEAD.2', ['LEAD', 'LEAD.2']), 'LEAD.3');
    x.g.objectData.program = D.newProgram('FOREIGN', 'KICK'); x.sent.length = 0; x.set('program', 'ampDecay1', 5); assert.equal(x.sent.length, 0); assert.match(x.o.program.warning(x.ctx), /not in the S1/); assert.match(x.o.program.sendAll.question(), /"KIT.2"/);
    // over the one there: more keygroups, fewer keygroups, a name that another has
    const send = async (p) => { x.g.objectData.program = p; for (const m of x.o.program.sendAll.build(p, x.ctx)) x.go(m); return x.read('program'); };
    const three = D.joinProgram(D.newHead('THREE'), ['KICK', 'SNARE', 'HAT'].map((n) => D.newKeygroup(n))); assert.ok(D.sameProgram(await send(three), three)); assert.equal(x.names(), 'THREE,KIT'); const one = D.newProgram('KIT', 'HAT'); one[15] = 9; await send(one); assert.equal(x.names(), 'KIT,KIT.2'); assert.equal(D.count(x.sim.state.programs[1]), 1); assert.equal(x.sim.state.programs[1][15], 9);
    x.set('program', 'cutoff1', 12); assert.equal(x.sim.state.programs[1][D.base(0) + 7], 12, 'edits follow it to its new place');
  }
}));

test('keygroups and programs added, copied, deleted; a program that does not fit is noticed', () => fast(async () => {
  const x = device(s1000); x.T.cur.program = 1; await x.read('program'); await x.act('program', 'Add keygroup', { from: '0' }); let p = x.sim.state.programs[1]; assert.equal(D.count(p), 4); eq(D.keygroupAt(p, 3), D.keygroupAt(p, 0));
  await x.act('program', 'Delete keygroup', { n: '0' }); p = x.sim.state.programs[1]; assert.equal(D.nameAt(p, D.base(0) + 34), 'SNARE'); assert.equal(D.count(x.g.objectData.program), 3); assert.equal(par(x.o.program, 'kLow4').dynamic(x.g.objectData.program, x.ctx).hidden, true);
  await x.act('program', 'Play this one'); assert.equal(x.sim.state.misc[3], 1); await x.act('program', 'Delete program'); assert.equal(x.names(), 'BASS');
  x.g.setObjectData('program', D.joinProgram(D.newHead('BIG'), Array.from({ length: 99 }, () => D.newKeygroup('KICK')))); await assert.rejects(async () => { for (let i = 0; i < 9; i++) await x.act('program', 'Add as new'); }, /no room/); assert.equal(x.sim.state.programs.length, 5); assert.ok(!x.sent.some((m) => [13, 19, 28].includes(m[3])), 'never the messages that do harm');
  const all = await x.read('programs'); assert.equal(x.o.programs.multi.count(all), 5); x.set('programs', 'channel_1', 5); assert.equal(x.sim.state.programs[0][16], 5); assert.ok(!x.g.loadedKeys.has('program') || x.T.cur.program !== 0);
}));

test('a sample: new, over another after a copy, put back, deleted; refusals', () => fast(async () => {
  for (const def of DEFS) {
    const x = device(def), d = wavy(3001, 'TEST'), last = () => x.sim.state.samples.at(-1); D.setPoints(d, { end: 2900 }); D.setLoop(d, 0, { at: 2800, len: 500, dwell: 9999 }); const back = D.samplesOf(D.waveMsgs(d))[0].data; eq(back, d);
    await x.read('sample'); x.g.setObjectData('wave', u8(d)); await x.act('wave', 'Send sample', { to: 'new', name: 'kick', copy: 'yes' }); assert.equal(x.samples(), 'BASS C2,KICK,SNARE,HAT,KICK.2'); eq(D.wavePart(last()), D.wavePart(d)); assert.deepEqual(D.loopOf(last()), { at: 2800, len: 500, fine: 0, dwell: 9999 });
    const old = u8(x.sim.state.samples[1]); await x.act('wave', 'Send sample', { to: '1', name: 'KICK', copy: 'yes' }); assert.equal(x.samples(), 'BASS C2,SNARE,HAT,KICK.2,KICK'); eq(D.wavePart(last()), D.wavePart(d)); await x.act('wave', 'Put back'); eq(D.wavePart(last()), D.wavePart(old)); x.T.cur.sample = 4; eq(D.wavePart(await x.read('wave')), D.wavePart(old));
    x.T.cur.sample = 3; await x.read('sample'); await x.act('sample', 'Delete sample'); assert.equal(x.samples(), 'BASS C2,SNARE,HAT,KICK'); x.set('sample', 'holdTune', -7); assert.equal(x.sim.state.samples[3][140], 249);
    x.sim.state.words = 23100; x.g.setObjectData('wave', u8(d)); await assert.rejects(x.act('wave', 'Send sample', { to: 'new', name: 'S', copy: 'no' }), /no room for/); assert.equal(x.sim.state.samples.length, 4);
    // garbled on the way out, and lost on the way in
    let n = 0; const y = device(def, { spoil: (b) => { if (!D.isPacket(b) || n++ !== 2) return b; b = u8(b); b[30] ^= 1; return b; } }); y.g.setObjectData('wave', u8(d)); await y.act('wave', 'Send sample', { to: 'new', name: 'NEW', copy: 'no' }); eq(D.wavePart(y.sim.state.samples[4]), D.wavePart(d)); assert.equal(n, 77);
    let k = 0; const { on } = y.g.transport; y.g.transport.on = (e, f) => on(e, (m) => { if (!D.isPacket(m) || ++k !== 5) f(m); }); y.T.cur.sample = 4; eq(D.wavePart(await y.read('wave')), D.wavePart(d)); assert.equal(k, 77);
  }
}));

test('WAV: 16 bits and the loop survive the way out and in', () => {
  const f = Float32Array.from({ length: 2000 }, (_, i) => Math.sin(i / 20) * 0.9), d = D.fromFloats(f, 32000, 'SINE', { start: 1000, end: 1799 }), l = D.loopOf(d); assert.deepEqual(l, { at: 1799, fine: 0, len: 800, dwell: 9999 });
  const w = parseWav(writeWav([D.toInt16(d)], 32000, { start: l.at - l.len + 1, end: l.at })); assert.equal(w.sampleRate, 32000); assert.deepEqual(w.loop, { start: 1000, end: 1799 }); const e = D.fromFloats(w.channels[0], 32000, 'SINE', w.loop); eq(e.subarray(0, D.REC), d.subarray(0, D.REC)); for (let i = 0; i < 2000; i++) assert.ok(Math.abs(D.toInt16(e)[i] - D.toInt16(d)[i]) <= 1);
});

test('the complete dump asks for what the unit holds; sent back it makes the programs anew, samples stay off the wire', () => fast(async () => {
  const x = device(s1100); assert.ok(fullDumpSteps(s1100).length > 300); await x.read('program'); const steps = fullDumpSteps(s1100), all = [];
  for (const step of steps) { const got = msgs(step.bytes(x.ctx)).flatMap((b) => x.sim.handle(u8(b))); if (step.end) assert.ok(got.some((m) => step.end(m))); const l = got.filter((m) => step.accept(m)); if (l.length) assert.ok(stepComplete(step, l), step.label); all.push(...l); assert.ok(step.end || !step.group || step.entry); }
  assert.equal(all.length, 2 + 2 + 4 + 4); const items = s1100.libraryItems(all); assert.deepEqual(items.map((i) => i.object).sort(), ['drums', 'midi', 'program', 'program', 'sample', 'sample', 'sample', 'sample']); for (const m of all) { assert.ok(s1100.recognise(m)); assert.ok(s1100.describe(m)); }
  const y = device(s1100); y.sim.state.programs = [D.newProgram('OLD', 'KICK')]; assert.match(s1100.skipOnSend(all.find(D.headOf)), /Program page/); await y.read('program'); assert.match(s1100.sendQuestion(all), /Adds 2 program/);
  for (const m of all) if (!s1100.skipOnSend(m)) { assert.ok(!D.sampleOf(m)); for (const b of s1100.rewriteOnSend(m, y.ctx) || [m]) { const w = s1100.awaitOnSend(b), r = y.sim.handle(b); assert.ok(r.some((q) => w.answer(q) && w.ok(q))); } } assert.equal(y.names().split(',').sort().join(), 'BASS,KIT,OLD'); for (const p of x.sim.state.programs) assert.ok(D.sameProgram(y.sim.state.programs.find((q) => D.nameAt(q) === D.nameAt(p)), p));
}));

test('translators: whole within the family, each model its own bytes, the envelopes from elsewhere', () => {
  const [a, b] = DEFS.map((d) => Object.fromEntries(d.objects.map((o) => [o.key, o]))), p = b.program.init(); for (const [k, v] of [['effect', 3], ['monoScale', 2], ['ampAttack1', 20], ['modDecay1', 61], ['cutoff1', 60], ['velLoud', 30], ['lfoRate', 33], ['envFilter1', -25]]) writeShown(p, par(b.program, k), v, {});
  const c = b.program.toCommon(p); assert.ok(D.sameProgram(b.program.fromCommon(c, b.program.init()).data, p)); const q = a.program.fromCommon(c, a.program.init()); assert.deepEqual([q.data[56], q.data[70]], [1, 0]); assert.ok(q.report.dropped.length); assert.equal(readParam(q.data, par(a.program, 'modDecay1')), 61); assert.equal(b.program.fromCommon(a.program.toCommon(q.data), b.program.init()).data[56], 7);
  delete c.extra; const r = b.program.fromCommon(c, b.program.init()); for (const k of ['ampAttack1', 'modDecay1', 'cutoff1', 'velLoud', 'lfoRate', 'envFilter1']) assert.equal(readParam(r.data, par(b.program, k)), readParam(p, par(b.program, k)), k); assert.ok(r.report.dropped.some((t) => /waves/.test(t))); const w = D.initWave(500); eq(a.wave.fromCommon(b.wave.toCommon(w), a.wave.init()).data, w);
});

test('the S1100\'s screen: whole and by changes; the demo unit\'s answers to keys and dials', () => {
  const p = Uint8Array.from({ length: X.CELLS }, (_, i) => (i % 700 < 300 ? 0 : i % 97 < 40 ? 255 : i & 255)), q = p.map((v, i) => (i % 911 < 30 ? v ^ 129 : v)), z = new Uint8Array(X.CELLS); assert.ok(X.drawInto(z, X.screenMsg(0, p))); eq(z, p); assert.ok(X.drawInto(z, X.screenMsg(0, q, p))); eq(z, q); assert.ok(X.drawInto(z, X.screenMsg(0, q, q))); eq(z, q);
  assert.deepEqual([...X.dialMsg(3, true, -1)].slice(2, -1), [3, 0x21, 0x48, 127, 3]); assert.deepEqual([...X.dialMsg(0, false, 5)].slice(5, -1), [5, 0]); assert.deepEqual([...X.pointMsg(0, 200, 40)].slice(5, -1), [200 & 127, 1 | (40 << 1)]);
  const s = X.demoScreen(), look = (n) => s.handle(u8([0xf0, 0x47, 0, n, 0x48, 0xf7]), 0)[0]; const a = new Uint8Array(X.CELLS), b = new Uint8Array(X.CELLS); X.drawInto(a, look(0x22)); s.handle(X.dialMsg(0, true, 9), 0); s.handle(X.keyMsg(0, X.SOFT[3], false), 0); X.drawInto(a, look(0x23)); X.drawInto(b, look(0x22)); eq(a, b); assert.ok(X.dot(a, 95, 58));
});
