// Akai MPC3000 editor (js/devices/defs/akai-mpc3000*.js): the files, every setting of a program, floppies, the live mixer, sounds
// both ways with the demo unit, the library. The checks against the unit's own OS: akai-mpc3000-emu.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, * as E from '../js/devices/defs/akai-mpc3000.js';
import mpc60 from '../js/devices/defs/akai-mpc60.js';
import m2 from '../js/devices/defs/akai-mpc2000.js';
import * as F from '../js/devices/defs/akai-mpc3000-files.js';
import * as F2 from '../js/devices/defs/akai-mpc2k-files.js';
import { UNSHOWN, msOf, placeText, noteText, padsOf, gmName } from '../js/devices/defs/akai-mpc3000-params.js';
import * as C from '../js/devices/defs/akai-mpc2k-common.js';
import { readParam, writeShown, paramRange, formatParam } from '../js/core/model/memmap.js';
import { openImage, findFiles } from '../js/core/disk/image.js';

const u8 = (x) => Uint8Array.from(x), eq = (a, b, m) => assert.deepEqual(Array.from(a), Array.from(b), m), obj = (k) => def.objects.find((o) => o.key === k), T = def._test, P = (k) => T.byKey.get(k);
const tone = (n, k = 9, a = 20000) => Int16Array.from({ length: n }, (_, i) => Math.round(a * Math.sin(i / k))), cut = (w) => Array.from(w, (x) => (x >> 2) << 2);
function device({ spoil = (b) => b } = {}) {
  const sim = def.simulate(), subs = new Set(), said = [], sent = []; let answers = [];
  const go = (b) => { sent.push(b); const x = spoil(b); if (x) for (const m of sim.handle(u8(x))) queueMicrotask(() => { const a = def.answer(m); [...subs].forEach((f) => f(m)); if (a) go(a); }); };
  const g = { connected: true, objectData: {}, setBusy() {}, setObjectData(k, d) { this.objectData[k] = u8(d); }, client: { send: async (b) => go(b), sendNow: go }, transport: { on: (_e, f) => { subs.add(f); return () => subs.delete(f); } } };
  const api = (k) => ({ g, get data() { return g.objectData[k] || obj(k).init(); }, setData: (d) => g.setObjectData(k, d), refresh() {}, confirm: async () => true, form: async () => answers.shift() ?? null, toast: (t) => said.push(t) });
  return { sim, g, api, said, sent, act: (k, label, ...a) => { answers = a; return obj(k).actions.find((x) => x.label === label).run(api(k)); } };
}
/** Pauses pass at once; waits for an answer do not run out while messages are on their way. */
async function fast(f) { const real = globalThis.setTimeout; globalThis.setTimeout = (cb, ms, ...a) => real(cb, ms > 1200 ? 60 : 0, ...a); try { return await f(); } finally { globalThis.setTimeout = real; } }

test('program: every byte is a setting of its own or a known blank, and shows inside its range', () => {
  const o = obj('program'), known = new Set(UNSHOWN), d0 = o.init(); assert.equal(d0.length, F.PROGRAM); for (let i = 0; i < 16; i++) known.add(i);
  for (const p of o.params) {
    const { min, max } = paramRange(p), list = p.options?.map((x) => x[0]), vals = p.key.startsWith('sound_') ? [] : list ? [list[0], list.at(-1), list[list.length >> 1]] : [min, max, Math.round((min + max) / 2)];
    for (let i = 0; i < p.size; i++) known.add(p.offset + i);
    for (const v of vals) { const d = u8(d0); p.set ? p.set(d, v) : (d[p.offset] = v); assert.equal(readParam(d, p), v, `${p.key} ${v}`); for (let i = 0; i < d.length; i++) if (d[i] !== d0[i]) assert.ok((i >= p.offset && i < p.offset + p.size) || (p.relayout && Math.abs(i - p.offset) === 1), `${p.key} writes ${i}`); assert.ok(!/undefined|NaN/.test(formatParam(p, v)), p.key); }
    assert.ok(p.help, p.key);
  }
  assert.equal(known.size, F.PROGRAM); assert.equal(new Set(o.params.map((p) => p.key)).size, o.params.length);
  assert.deepEqual([0, 1, 3, 18, 99, 100].map(msOf), [0, 1, 5, 162, 4901, 5000]); assert.equal(formatParam(P('attack_40'), 100), '5000 ms'); assert.equal(P('attack_40').parse('5000'), 100); assert.deepEqual([0, 49, 50, 100].map(P('pan_40').format), ['50L', '1L', 'C', '50R']); assert.deepEqual(['50L', 'c', '7R', 'L3'].map(P('pan_40').parse), [0, 50, 57, 47]);
  assert.deepEqual([999, 1000, 1200, 441, 99].map(placeText), ['000.022.29', '000.022.30', '000.027.10', '000.010.00', '000.002.11']); assert.equal(gmName(37), 'SIDE STICK'); assert.equal(gmName(82), '');
});

test('program: what a pad shows follows its mode; low never above high; pads and notes named as on the unit', () => {
  const o = obj('program'), d = o.init(), on = (k) => !P(k).dynamic(d).hidden; T.cur.note = 5; assert.ok(on('mode_40') && !on('mode_41') && !on('also1_40')); writeShown(d, P('mode_40'), 1, {}); assert.ok(on('also1_40') && !on('over1_40')); writeShown(d, P('mode_40'), 2, {}); assert.ok(on('over1_40')); assert.equal(P('also1_40').dynamic(d).label, 'use'); assert.equal(P('over2_40').dynamic(d).min, 45); writeShown(d, P('mode_40'), 3, {}); assert.equal(P('over1_40').dynamic(d).format(44), '968 ms'); assert.equal(P('over1_40').dynamic(d).max, 99);
  P('svTUNING0').set(d, 50); P('svTUNING1').set(d, -20); assert.deepEqual([P('svTUNING0').get(d), P('svTUNING1').get(d)], [-20, -20]); P('svDECAY0').set(d, 90); assert.equal(P('svDECAY1').get(d), 90);
  F.putText(d, F.soundAt(5), 'KICK'); assert.equal(noteText(d, 40), '40/A05-KICK'); assert.equal(noteText(d, 35), '35/C14'); const s = P('sound_40'), v = readParam(d, s); assert.equal(s.dynamic(d).options.find((x) => x[0] === v)[1], 'KICK'); writeShown(d, s, 0, {}); assert.equal(F.soundName(d, 5), ''); s.set(d, v);
  o.nameField.get(d); const pads = o.target.options(); assert.equal(pads.length, 64); assert.equal(pads[0][1], 'A01 (37)'); assert.ok(pads.some(([n, l]) => n === 5 && l === 'A05/KICK (40)')); d[F.PADS_AT] = F.NONE; assert.deepEqual(padsOf(d, 37), []); assert.equal(o.target.options().length, 64); assert.ok(o.kit.param('m', 'sound', 40) && o.kit.param('m', 'vol', 98));
});

test('files: .PGM and .SND there and back, others refused; sounds of an MPC2000 converted', () => {
  const d = obj('program').init(); F.putText(d, F.soundAt(0), 'KickOne'); F.putText(d, F.soundAt(9), 'HH'); F.putText(d, F.soundAt(63), 'KickOne'); const b = F.writePgm(d, (n) => (n === 'HH' ? 700 : 0)); assert.equal(b.length, 4608); eq(F.readPgm(b), d); assert.equal(b[2178 + 4] | (b[2178 + 5] << 8), 700); assert.equal(b[2690 + 0x3e + 24], 255);
  F.putText(d, F.soundAt(9), 'long hat 1'); assert.equal(F.soundName(F.readPgm(F.writePgm(d)), 9), 'long_hat_1', 'its disk pages stop at a space'); assert.equal(F.diskName('a b c'), 'A_B_C');
  assert.equal(F.readPgm(b.subarray(1)), null); assert.equal(F.readAps(b), null); assert.equal(F.isSnd(b), false); assert.equal(E.readSnd(b), null);
  const aps = new Uint8Array(323 + 24 * F.BODY + 2176); aps.set([10, 0]); for (let i = 0; i < 24; i++) aps.set(b.subarray(2690), 323 + i * F.BODY); F.putText(aps, 323 + 24 * F.BODY, 'KickOne'); assert.equal(F.readAps(aps).length, 24); assert.equal(F.soundName(F.readAps(aps)[23], 63), 'KickOne');
  const s = F.makeSnd('Stereo', [tone(600), tone(600, 5)], { tune: -7, level: 130, start: 4 }); assert.equal(s.length, 38 + 2400); assert.deepEqual(F.sndInfo(s), { name: 'Stereo', level: 130, tune: -7, stereo: true, start: 4, end: 599, length: 600 }); eq(F.sndWords(s)[1], tone(600, 5)); assert.equal(F.isSnd(s.subarray(0, 900)), false); assert.equal(F.sndInfo(F.makeSnd('x', [tone(10)])).length, 441);
  const old = E.readSnd(F2.makeSnd('Old', [tone(500)], 22050, { loop: { start: 5, end: 400 }, level: 90 })); assert.deepEqual([F.sndInfo(old).length, F.sndInfo(old).end, F.sndInfo(old).level], [1000, 799, 90]); eq(E.readSnd(s), s);
});

test('floppy: the program with its sounds, names as the unit finds them', async () => {
  const d = obj('program').init(); F.putText(d, 0, 'My Prog'); F.putText(d, F.soundAt(0), 'snare-b long nm1'); F.putText(d, F.soundAt(1), 'AWAY'); T.keep(F.makeSnd('SNARE-B LONG NM1', [tone(700)]));
  const { files, missing } = T.diskOf(d); assert.deepEqual(missing, ['AWAY']); assert.equal(files.length, 2); const img = F.floppy(files), dir = (i) => img.subarray(9728 + 32 * i, 9760 + 32 * i); assert.equal(String.fromCharCode(...dir(1).subarray(0, 11), ...dir(1).subarray(12, 20)), 'SNARE-B_SNDLONG_NM1'); eq(dir(0).subarray(12, 20), Array(8).fill(0));
  const { volume } = await openImage(new Blob([img]), { name: 'x.img' }); assert.equal((await findFiles(volume, /\.(pgm|snd)$/i)).length, 2);
  const r = await T.readFiles([new File([img], 'x.img'), new File([u8([1, 2, 3])], 'bad.pgm')]); assert.equal(r.programs.length, 1); assert.equal(F.soundName(r.programs[0], 0), 'snare-b_long_nm1'); assert.equal(r.sounds, 1); assert.deepEqual(r.wrong, ['bad.pgm']);
});

test('live mixer: pads, not notes; one message a change; mix changes of the unit followed; a program\'s mix sent', async () => {
  const o = obj('mixer'), x = device(), d = o.init(), par = (k) => o.params.find((p) => p.key === k), out = (k, v) => { d[par(k).offset] = v; return o.sendParam(par(k), v, d); };
  eq(out('vol0', 33)[0], [0xf0, 0x47, 0, 0x44, 0x45, 1, 0, 33, 0xf7]); eq(out('pan63', 100)[0], [0xf0, 0x47, 0, 0x44, 0x45, 2, 63, 100, 0xf7]); eq(out('ivol16', 5)[0].slice(5, 8), [3, 16, 5]); eq(out('volume', 90)[0], [0xb0, 7, 90]); eq(out('pc', 23)[0], [0xc0, 23]);
  const all = o.sendAll.build(d); assert.equal(all.length, 192); all.forEach((b) => x.sim.handle(b)); eq(x.sim.state.mix.subarray(0, 192), d.subarray(0, 192)); eq(o.fromSyx(all).subarray(0, 192), d.subarray(0, 192));
  const got = o.receive(u8([0xf0, 0x47, 9, 0x44, 0x46, 1, 2, 127, 0xf7]), d); assert.equal(got[2], 100); assert.equal(o.receive(u8([0xf0, 0x47, 0, 0x44, 0x45, 4, 2, 1, 0xf7]), d), null); assert.equal(o.receive(u8([0xf0, 0x47, 0, 0x44, 0x45, 1, 64, 1, 0xf7]), d), null);
  assert.equal(o.kit.maps().length, 4); assert.equal(o.kit.param('A', 'vol', 37).key, 'vol0'); assert.equal(o.kit.param('C', 'pan', 35).key, 'pan45'); assert.match(def.describe(all[1]), /A02 volume/);
  const p = obj('program').init(); p[F.PADS_AT] = 50; p[F.PADS_AT + 1] = F.NONE; p[F.MIX_AT + 4 * 15] = 12; x.g.setObjectData('program', p); x.sent.length = 0; await x.act('program', 'Send mix'); assert.equal(x.sent.length, 189); eq(x.sent[0].slice(5, 8), [1, 0, 12]);
});

test('sounds over MIDI: there and back, 14 bits, stereo, no room, spoilt parts, silence', () => fast(async () => {
  const x = device(), a = x.api('sound'), o = obj('sound'), two = F.makeSnd('TWO', [tone(700), tone(700, 5)]); x.g.setObjectData('sound', two); await x.act('sound', 'Send sound', { s: '1' }); assert.equal(x.sim.state.sounds.length, 4); assert.match(x.said.at(-1), /<Done>/);
  await assert.rejects(o.fetch(a), /waits for <Done>/); x.sim.press(); const n = x.sim.state.sounds.findIndex((s) => F.sndInfo(s).name === 'sound003'); T.cur.n = n; eq(F.sndWords(await o.fetch(a))[0], cut(tone(700, 5))); T.cur.n = 60; await assert.rejects(o.fetch(a), /no sound 60/);
  x.sim.state.room = 100; await assert.rejects(T.sendSide(a, two, 0, 't'), /no room/); let once = 0; const w = device({ spoil: (b) => { if (C.kindOf(b) === C.DATA && b[4] === 3 && !once++) { const c = u8(b); c[9] ^= 1; return c; } return b; } }); await T.sendSide(w.api('sound'), two, 0, 't'); eq(F.sndWords(w.sim.state.sounds.find((s) => F.sndInfo(s).name === 'sound003'))[0], cut(tone(700)), 'a spoilt part goes again');
  const y = device({ spoil: (b) => (C.kindOf(b) === C.DATA && b[4] === 3 ? null : b) }); await assert.rejects(T.sendSide(y.api('sound'), two, 0, 't'), /stopped answering/); assert.equal(C.kindOf(y.sent.at(-1)), C.CANCEL); const z = device({ spoil: () => null }); await assert.rejects(T.sendSide(z.api('sound'), two, 0, 't'), /leave that page open/);
}));

test('dumps from the unit: 12 bits and 40 kHz said, 14 bits at 44.1 kHz meant; told from the MPC60; one sound a send', () => {
  const sim = def.simulate(), msgs = [...sim.handle(C.askMsg(1))]; for (let r; (r = sim.handle(C.answerMsg(C.ACK))).length;) msgs.push(...r); eq(msgs[0].slice(6, 10), [12, 0x28, 0x43, 1]); assert.equal(msgs.length, 151); const [s] = E.soundsIn(msgs); eq(s.data.subarray(38), sim.state.sounds[1].subarray(38));
  assert.ok(msgs.slice(0, 1).every(def.recognise)); assert.equal(def.prefer(msgs), 2); assert.equal(def.prefer([u8([0xf0, 0x47, 15, 0x44, 0x45, 1, 3, 9, 0xf7])]), 1); assert.equal(mpc60.prefer, undefined); const own = obj('sound').toSyx(s.data); assert.equal(def.recognise(own[0]), true); assert.equal(mpc60.recognise(own[0]), false); assert.equal(m2.recognise(own[0]), false); eq(obj('sound').fromSyx(own).subarray(38), s.data.subarray(38));
  const both = def.tidySend([...own, ...own]); assert.equal(both.length, own.length); assert.match(def.sendQuestion(both).text, /first of 2/); assert.equal(def.tidySend(own).length, own.length); assert.doesNotMatch(def.sendQuestion(own).text, /first of/); assert.equal(def.libraryItems([...own, ...own]).length, 2);
});

test('sound page: points stay in order inside the sound; library within and across the family; complete dump ends at the last sound', () => {
  const o = obj('sound'), Q = (k) => o.params.find((p) => p.key === k), s = F.makeSnd('A', [tone(1000)]); Q('end').set(s, 500); Q('start').set(s, 700); assert.deepEqual([F.sndInfo(s).start, F.sndInfo(s).end], [700, 700]); Q('end').set(s, 5000); assert.equal(F.sndInfo(s).end, 1000); assert.equal(o.nameField.get(o.nameField.set(s, 'New')), 'New');
  eq(o.fromCommon(JSON.parse(JSON.stringify(o.toCommon(s)))).data, s); const other = o.fromCommon(m2.objects[1].toCommon(F2.makeSnd('B', [tone(600)], 44100))); assert.equal(F.sndInfo(other.data).name, 'B'); assert.equal(o.fromCommon({ name: 'x' }).report.dropped.length, 1);
  const p = obj('program'), d = p.init(); F.putText(d, F.soundAt(3), 'SNARE'); d[F.MIX_AT + 12] = 60; d[F.MIX_AT + 13] = 25; P('tune_38').set(d, -100); const c = JSON.parse(JSON.stringify(p.toCommon(d))); eq(p.fromCommon(c).data, d); const e = m2.objects[0].fromCommon(c).data; assert.equal(F2.soundName(e, 3), 'SNARE'); const back = p.fromCommon(m2.objects[0].toCommon(e)).data; eq(back.subarray(F.MIX_AT + 12, F.MIX_AT + 14), [60, 25]); assert.equal(P('tune_38').get(back), -100);
  const sim = def.simulate(); let n = 0; for (const x of def.fullDump) { const q = x.bytes(); if (!q.length) { assert.equal(x.timeout, 1); continue; } n++; for (const m of sim.handle(q)) x.accept(m); } assert.equal(n, 4, 'three sounds and one empty header');
});
