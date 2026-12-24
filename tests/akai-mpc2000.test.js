// Akai MPC2000XL and MPC2000 editors (js/devices/defs/akai-mpc2k-*.js): the files, every setting of a program, floppies, sounds
// both ways with the demo unit, the library. The checks against the units' own OSes: akai-mpc2000-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import xl from '../js/devices/defs/akai-mpc2000xl.js';
import m2 from '../js/devices/defs/akai-mpc2000.js';
import * as F from '../js/devices/defs/akai-mpc2k-files.js';
import { UNSHOWN, newProgram, hzOf, noteText, padsOf, PAD_NAMES } from '../js/devices/defs/akai-mpc2k-params.js';
import * as C from '../js/devices/defs/akai-mpc2k-common.js';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { openImage, findFiles } from '../js/core/disk/image.js';
import { parseWav, writeWav } from '../js/core/wav.js';

const u8 = (x) => Uint8Array.from(x), eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m), obj = (d, k) => d.objects.find((o) => o.key === k), DEFS = [xl, m2];
const tone = (n, k = 9, a = 20000) => Int16Array.from({ length: n }, (_, i) => Math.round(a * Math.sin(i / k)));
function device(def, { spoil = (b) => b } = {}) {
  const sim = def.simulate(), subs = new Set(), said = [], sent = []; let answers = [];
  const go = (b) => { sent.push(b); const x = spoil(b); if (x) for (const m of sim.handle(u8(x))) queueMicrotask(() => { const a = def.answer(m); [...subs].forEach((f) => f(m)); if (a) go(a); }); };
  const g = { connected: true, objectData: {}, setBusy() {}, setObjectData(k, d) { this.objectData[k] = u8(d); }, client: { send: async (b) => go(b), sendNow: go }, transport: { on: (_e, f) => { subs.add(f); return () => subs.delete(f); } } };
  const api = (k) => ({ g, get data() { return g.objectData[k] || obj(def, k).init(); }, setData: (d) => g.setObjectData(k, d), refresh() {}, confirm: async () => true, form: async () => answers.shift() ?? null, toast: (t) => said.push(t) });
  return { sim, g, api, said, sent, act: (k, label, ...a) => { answers = a; return obj(def, k).actions.find((x) => x.label === label).run(api(k)); } };
}
/** Pauses pass at once; waits for an answer do not run out while messages are on their way. */
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, ms, ...a) => real(cb, ms > 1200 ? 60 : 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }

test('program: every byte is a setting of its own or a known mark, and shows inside its range', () => {
  for (const def of DEFS) {
    const o = obj(def, 'program'), known = new Set(UNSHOWN), d0 = o.init(); assert.equal(d0.length, F.PROGRAM); for (let i = 2; i < 18; i++) known.add(i);
    for (const p of o.params) {
      const { min, max } = paramRange(p), list = p.options?.map((x) => x[0]), vals = p.key.startsWith('sound_') ? [] : list ? [list[0], list.at(-1), list[list.length >> 1]] : [min, max, Math.round((min + max) / 2)];
      for (let i = 0; i < p.size; i++) known.add(p.offset + i);
      for (const v of vals) { const d = u8(d0); p.set ? p.set(d, v) : (d[p.offset] = v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); for (let i = 0; i < d.length; i++) if (d[i] !== d0[i]) assert.ok(i >= p.offset && i < p.offset + p.size, `${p.key} writes ${i}`); assert.ok(!/undefined|NaN/.test(formatParam(p, v)), p.key); }
      assert.ok(p.help, p.key);
    }
    assert.equal(known.size, F.PROGRAM); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
  }
  const P = (k) => obj(xl, 'program').params.find((p) => p.key === k); assert.equal(newProgram('X', 5)[F.NOTE_AT + 12], 5); assert.equal(noteText(60), '60/C5'); assert.equal(hzOf(41), 1100); assert.equal(hzOf(66), 20000);
  assert.deepEqual([0, 49, 50, 100].map(P('pan_40').format), ['L50', 'L1', 'MID', 'R50']); assert.deepEqual(['L50', 'mid', 'R7'].map(P('pan_40').parse), [0, 50, 57]); assert.equal(P('fx1_tuneL').format(-9764), '-38.14'); assert.equal(P('fx1_lowG').format(-37), '-∞ dB');
});

test('program: what one pad shows follows its mode, the effects their type', () => {
  const o = obj(xl, 'program'), t = xl._test, d = o.init(), on = (k) => !t.byKey.get(k).dynamic(d).hidden; t.cur.note = 5; assert.ok(on('mode_40') && !on('mode_41') && !on('also1_40')); writeShown(d, t.byKey.get('mode_40'), 1, {}); assert.ok(on('also1_40') && !on('over1_40')); writeShown(d, t.byKey.get('mode_40'), 2, {}); assert.ok(on('over1_40')); assert.equal(t.byKey.get('also1_40').dynamic(d).label, 'Use note');
  assert.ok(on('fx1_mSpeed') && !on('fx1_tuneL')); writeShown(d, t.byKey.get('fx1_type'), 4, {}); assert.ok(!on('fx1_mSpeed') && on('fx1_pDelL')); assert.ok(on('rev2_time') && !on('rev2_gtime')); writeShown(d, t.byKey.get('rev2_type'), 6, {}); assert.ok(!on('rev2_time') && on('rev2_gtime') && !on('rev2_lf'));
  const s = t.byKey.get('sound_40'); F.putText(d, F.soundAt(5), 'KICK'); const v = readParam(d, s); assert.equal(s.dynamic(d).options.find((x) => x[0] === v)[1], 'KICK'); writeShown(d, s, 0, {}); assert.equal(F.soundName(d, 5), ''); s.set(d, v); assert.equal(F.soundName(d, 5), 'KICK');
  o.nameField.get(d); const pads = o.target.options(); assert.equal(pads.length, 64); assert.equal(pads[0][1], 'A01 (37)'); assert.ok(pads.some(([n, l]) => n === 5 && l === 'A05/KICK (40)')); assert.deepEqual(padsOf(d, 35), ['C14']); assert.equal(PAD_NAMES[63], 'D16'); assert.equal(o.kit.maps(d)[0].kit.notes.length, 64); assert.ok(o.kit.param('m', 'sound', 40) && o.kit.param('m', 'vol', 98));
});

test('files: .PGM and .SND there and back, others refused', () => {
  const d = obj(xl, 'program').init(); F.putText(d, F.soundAt(0), 'Kick One'); F.putText(d, F.soundAt(9), 'HH'); F.putText(d, F.soundAt(63), 'Kick One'); const b = F.writePgm(d); assert.equal(b.length, 4 + 34 + F.BODY); assert.ok(F.isPgm(b)); eq(F.readPgm(b), d); assert.equal(b[38 + 34 + 25 * 63], 0); assert.equal(b[38 + 34 + 25], 255);
  assert.equal(F.readPgm(b.subarray(1)), null); assert.equal(F.isPgm(b.subarray(0, 100)), false); assert.equal(F.readAps(b), null); assert.equal(F.isSnd(b), false);
  const s = F.makeSnd('Stereo', [tone(300), tone(300, 5)], 44100, { loop: { start: 20, end: 200 }, tune: -7, level: 130, beats: 8 }); assert.equal(s.length, 42 + 1200); assert.deepEqual(F.sndInfo(s), { name: 'Stereo', level: 130, tune: -7, stereo: true, start: 0, end: 200, length: 300, loopLength: 180, loop: true, beats: 8, rate: 44100 }); eq(F.sndWords(s)[1], tone(300, 5)); assert.equal(F.isSnd(s.subarray(0, 900)), false);
});

test('floppy: the program with its sounds, long names as the units write them', async () => {
  const t = m2._test, d = obj(m2, 'program').init(); F.putText(d, 2, 'My Prog'); F.putText(d, F.soundAt(0), 'snare-b_long nm1'); F.putText(d, F.soundAt(1), 'AWAY'); t.keep(F.makeSnd('SNARE-B_LONG NM1', [tone(700)], 32000));
  const { files, missing } = t.diskOf(d); assert.deepEqual(missing, ['AWAY']); assert.equal(files.length, 2); const img = F.floppy(files); assert.equal(img.length, 1474560); const e = img.subarray(19 * 512 + 32, 19 * 512 + 64); assert.equal(String.fromCharCode(...e.subarray(0, 20)), 'SNARE-B_SND LONG NM1');
  const { volume } = await openImage(new Blob([img]), { name: 'x.img' }); assert.equal((await findFiles(volume, /\.(pgm|snd)$/i)).length, 2);
  const r = await t.readFiles([new File([img], 'x.img'), new File([u8([1, 2, 3])], 'bad.pgm')]); assert.equal(r.programs.length, 1); eq(r.programs[0], d); assert.equal(r.sounds, 1); assert.deepEqual(r.wrong, ['bad.pgm']);
});

test('sounds over MIDI: there and back, a loop, stereo, no room, silence', () => fast(async () => {
  for (const def of DEFS) {
    const t = def._test, x = device(def), a = x.api('sound'), o = obj(def, 'sound'), n0 = x.sim.state.sounds.length, two = F.makeSnd('TWO', [tone(500), tone(500, 5)], 22050, { loop: { start: 100, end: 400 } });
    x.g.setObjectData('sound', two); await x.act('sound', 'Send sound'); assert.equal(x.sim.state.sounds.length, n0 + 2); assert.match(x.said.at(-1), /Give it its name/);
    t.cur.n = x.sim.state.pick = n0 + 1; const back = await o.fetch(a), i = F.sndInfo(back); eq(F.sndWords(back)[0].slice(0, 400), tone(400, 5)); assert.deepEqual([i.end, i.loopLength, i.loop, i.rate, i.length], [400, 300, true, 22050, def === m2 ? 400 : 500]);
    t.cur.n = x.sim.state.pick = 60; await assert.rejects(o.fetch(a), /does not answer/); x.sim.state.room = 100; await assert.rejects(t.sendSide(a, two, 0, 't'), /no room/);
    const y = device(def, { spoil: (b) => (C.kindOf(b) === C.DATA && b[4] === 3 ? null : b) }); await assert.rejects(t.sendSide(y.api('sound'), two, 0, 't'), /stopped answering/); assert.equal(C.kindOf(y.sent.at(-1)), C.CANCEL);
    const z = device(def, { spoil: () => null }); await assert.rejects(t.sendSide(z.api('sound'), two, 0, 't'), /Open its DUMP page/);
  }
}));

test('dump messages: a sound without a loop keeps its end (0 there is silence on the unit); 8 to 16 bits', () => {
  const s = F.makeSnd('A', [tone(100)], 44100), m = C.dumpMsgs(s), h = C.headerOf(m[0]); assert.deepEqual([h.length, h.start, h.end, h.loop, h.bits, h.rate], [100, 0, 100, false, 16, 44100]); assert.equal(m.length, 4); assert.ok(m.slice(1).every(C.goodPacket)); eq(C.soundOf(h, m.slice(1), 'A'), s);
  const p = u8(m[1]); p[50] ^= 1; assert.equal(C.goodPacket(p), false); assert.equal(C.soundOf(h, m.slice(1, 3), 'A'), null); eq(C.soundsIn([m[0], ...m, ...m]).map((x) => x.data.length), [s.length, s.length]);
  const w = C.soundOf({ n: 0, bits: 8, rate: 8000, length: 2, start: 0, end: 0, loop: false }, [Object.assign(new Uint8Array(127), { 0: 0xf0, 1: 0x7e, 3: 2, 5: 0x40, 7: 0x7f, 8: 0x40, 126: 0xf7 })], 'B'); eq(F.sndWords(w)[0], [0, 32512]);
  assert.equal(C.kindOf(u8([0xf0, 0x7e, 0, 1, 0xf7])), null); assert.equal(xl.recognise(m[0]), true); assert.equal(xl.isRequest(C.askMsg(3)), true); assert.match(xl.describe(m[0]), /100 words/);
});

test('sound page: points stay in order; WAV keeps the loop', () => {
  const o = obj(xl, 'sound'), P = (k) => o.params.find((p) => p.key === k), s = F.makeSnd('A', [tone(1000)], 44100, { loop: { start: 200, end: 900 } }); P('end').set(s, 500); assert.deepEqual([F.sndInfo(s).end, P('to').get(s)], [500, 200]); P('end').set(s, 100); assert.deepEqual([F.sndInfo(s).end, F.sndInfo(s).loopLength], [100, 0]); P('start').set(s, 700); assert.equal(F.sndInfo(s).start, 99); P('to').set(s, 40); assert.equal(F.sndInfo(s).loopLength, 60);
  const w = parseWav(writeWav(F.sndWords(s), 44100, { start: 40, end: 99 })); assert.deepEqual(w.loop, { start: 40, end: 99 }); assert.equal(o.nameField.get(o.nameField.set(s, 'New')), 'New');
});

test('library: whole objects in the family, General MIDI kits by note; complete dump stops at the last sound', () => {
  const a = obj(xl, 'program'), b = obj(m2, 'program'), d = a.init(); F.putText(d, F.soundAt(3), 'SNARE'); d[F.MIX_AT + 18] = 60; d[F.MIX_AT + 19] = 25; d[F.NOTE_AT + 25 * 3 + 9] = 0x9c; d[F.NOTE_AT + 25 * 3 + 10] = 0xff; const c = JSON.parse(JSON.stringify(a.toCommon(d))); eq(b.fromCommon(c).data, d); delete c.extra; const e = b.fromCommon(c).data; assert.equal(F.soundName(e, 3), 'SNARE'); eq(e.subarray(F.MIX_AT + 18, F.MIX_AT + 20), [60, 25]); assert.equal(readParam(e, m2._test.byKey.get('tune_38')), -100);
  const s = F.makeSnd('A', [tone(90)], 44100), o = obj(m2, 'sound'); eq(o.fromCommon(JSON.parse(JSON.stringify(obj(xl, 'sound').toCommon(s)))).data, s); assert.equal(o.fromCommon({ name: 'x' }).report.dropped.length, 1);
  const st = xl.fullDump, sim = xl.simulate(); let n = 0; for (const x of st) { const q = x.bytes(); if (!q.length) { assert.equal(x.timeout, 1); continue; } n++; for (const m of sim.handle(q)) x.accept(m); } assert.equal(n, 4, 'three sounds and one silence'); assert.equal(m2.fullDump.length, 1);
});

test('MIDI page: volume, program and transport as the units take them', async () => {
  for (const def of DEFS) { const x = device(def), o = obj(def, 'live'); eq(o.params[0].send(33), [0xb0, 7, 33]); eq(o.params[1].send(9), [0xc0, 9]); x.sim.handle(o.params[0].send(33)); assert.equal(x.sim.state.volume, 33); await x.act('live', 'Play'); eq(x.sent.at(-1), [0xf0, 0x7f, 0x7f, 6, 2, 0xf7]); assert.equal(x.sim.state.playing, true); await x.act('live', 'Stop'); assert.equal(x.sim.state.playing, false); await x.act('live', 'To start'); assert.match(def.describe(x.sent.at(-1)), /locate/); }
});
