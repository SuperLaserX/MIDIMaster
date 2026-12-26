// Siel DK-80 against its own program: ROM A and B on an emulated CPU board (tools/siel, tools/tms7000; not in the repository, the tests
// are skipped without them). The page's messages go in at MIDI speed with the pauses the editor makes.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/siel-dk80.js';
import * as D from '../js/devices/defs/siel-dk80-data.js';
import { demoProgram, simulate } from '../js/devices/defs/siel-dk80-sim.js';

const lab = await import('../tools/siel/dk80.mjs').catch(() => null), skip = !lab?.ready() && 'no DK-80 emulator here', ctx = { channel: 0 };
const noise = (seed) => { let x = seed; return Uint8Array.from({ length: 36 }, () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x >> 16; }); };
const same = (a, b, t) => assert.equal(Buffer.from(a).toString('hex'), Buffer.from(b).toString('hex'), t);
function boot(o) {
  const b = new lab.DK80(o); b.ms(2500); b.press('intExt'); b.take();
  return { b,
    send(list, after = 0) { const out = []; for (const m of list) out.push(...b.midi([...m], def.gapAfter(m))); b.ms(after); return [...out, ...b.take()]; },
    read(n) { return D.programOf(Uint8Array.from(b.midi(D.request(n), 80))); },
    /** The sound that plays, as the panel stores it. */
    sound(n = 49) { b.type('parameter', 9, 1, 'enter', 'up'); b.press('program', 40, 50); b.type('write', Math.floor(n / 10), n % 10, 'enter'); b.ms(40); b.take(); return this.read(n); } };
}

test('Get, Store with read back, the factory programs and a missing cartridge', { skip }, () => {
  const u = boot(); assert.match(u.b.screen(), /ext/);
  for (const i of [0, 9]) { const d = noise(i + 3); u.send(T.program.slots.store(1, i, ctx, d), 100); same(u.read(40 + i), d); u.b.ms(300); assert.equal(u.b.digits(), String(40 + i)); }
  const was = u.read(7); u.send([D.programMessage(7, noise(9))], 50); same(u.read(7), was); assert.ok(!was.every((x) => x === 255)); assert.ok(u.read(60).every((x) => x === 255));
});
test('a RAM cartridge keeps programs 50 to 99', { skip }, () => {
  const u = boot({ cart: new Uint8Array(0x800) }); for (const n of [50, 74, 99]) { u.send([D.programMessage(n, noise(n))], 20); same(u.read(n), noise(n)); }
});
test('every setting of both voices: one change on the page is the same change in the unit', { skip }, () => {
  const u = boot(), base = D.initProgram(); let checked = 0;
  for (const p of D.PARAMS) {
    const list = p.options ? p.options.map(([v]) => v) : p.num === 71 ? [0, 1, 50, 75, 76, 77, 98, 99] : p.num === 61 ? [0, 1, 30, 61] : p.num === 21 ? [0, 7, 11] : [0, 1, 2, 14, 15].filter((v) => v >= p.min);
    const start = Uint8Array.from(base); if (p.visible) D.BY_KEY.get(`${p.key[0]}62`).set(start, p.num === 63 ? 2 : 1);
    u.send([D.programMessage(41, start)], 20);
    for (const v of list) { const d = Uint8Array.from(start); p.set(d, v); u.send([T.select(ctx, 41)], 60); u.send(T.program.sendParam(p, v, d, ctx), 60); const want = Uint8Array.from(d); if (p.twice && !v) p.set(want, 1); same(u.sound(42), want, `${p.key} ${v}`); checked++; }
  }
  const zero = Uint8Array.from(base); zero.fill(0, 14, 18); u.send([D.programMessage(41, zero)], 20); for (const k of ['a13', 'b15', 'a33', 'b35']) for (const v of [1, 9, 14, 15]) { const p = D.BY_KEY.get(k), d = Uint8Array.from(zero); u.send([T.select(ctx, 41)], 60); p.set(d, v); u.send(D.valueMessages(ctx, p, d, true), 60); if (v === 9) { p.set(d, 4); u.send(D.valueMessages(ctx, p, d), 60); }; same(u.sound(42), d, `${k} ${v} after a 0`); }
  assert.ok(checked > 350, String(checked));
});
test('Send: a whole program with no other wait than the editor\'s', { skip }, () => {
  const u = boot(), before = T.program.slots.store(1, 0, ctx, demoProgram(3)); u.send(before, 100); let time = 0;
  for (const d of [demoProgram(4), demoProgram(9), demoProgram(23), ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => { const x = D.tidy(noise(i)); for (const s of 'ab') { const w = D.BY_KEY.get(`${s}62`); w.set(x, w.get(x)); } return x; })]) {
    const list = T.program.sendAll.build(d, ctx); time = Math.max(time, list.reduce((n, m) => n + 0.96 + def.gapAfter(m), 0)); u.send(list, 60); const got = u.sound(43); assert.ok(D.sameSound(got, d), D.PARAMS.filter((p) => p.get(got) !== p.get(d)).map((p) => `${p.key} ${p.get(d)} ${p.get(got)}`).join(', '));
  }
  same(u.read(40), demoProgram(3)); assert.ok(time < 2000, String(time)); assert.equal(u.b.overruns ?? 0, 0);
});
test('messages of others, and a request, change nothing', { skip }, () => {
  const u = boot(), all = () => Buffer.concat(Array.from({ length: 10 }, (_, i) => Buffer.from(u.read(40 + i)))).toString('hex'); u.send([D.programMessage(41, noise(1))], 20); const was = all();
  const m = [...D.programMessage(41, noise(2))]; for (const [i, v] of [[1, 0x22], [2, 1], [2, 3], [2, 0x12], [1, 0x7e]]) { const x = [...m]; x[i] = v; assert.deepEqual(u.send([x], 60), []); }
  assert.deepEqual(u.send([[0xf0, 0x7e, 0x7f, 6, 1, 0xf7]], 60), []); assert.equal(all(), was);
});
test('the demo unit takes controllers as the real one does', { skip }, () => {
  const u = boot(), s = simulate(); s.state.programs[41] = demoProgram(8); u.send([D.programMessage(41, demoProgram(8))], 20);
  const list = [T.select(ctx, 41)]; let x = 77; for (let i = 0; i < 300; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; const p = D.PARAMS[(x >> 16) % 83]; list.push(D.selectVoice(ctx, p.voice ?? 0), Uint8Array.from([0xb0, D.ccOf(p.num), Math.min(p.options ? p.options.at(-1)[0] : p.max, Math.max(p.options ? p.options[0][0] : 0, (x >> 8) & 127))])); }
  for (const m of list) s.handle(m); u.send(list, 80); const got = u.sound(44); assert.ok(D.sameSound(got, s.state.edit), D.PARAMS.filter((p) => p.get(got) !== p.get(s.state.edit)).map((p) => p.key).join(' '));
});
test('sequencer: read back as sent, played on MIDI OUT, Start and Stop with the clock', { skip }, () => {
  const u = boot(), d = simulate().state.sequence; u.b.type('parameter', 9, 5, 'enter', 'up', 'parameter', 9, 2, 'enter', 'up', 'up', 'up'); u.b.type('program', 0, 1, 'enter'); u.send([D.sequenceMessage(d)], 100);
  const back = () => D.sequenceOf(Uint8Array.from(u.b.midi(D.request(D.SEQ), 1200))); same(back(), d);
  u.b.press('play'); u.b.take(); u.b.midi([0xfa], 40); const out = []; for (let i = 0; i < 100; i++) out.push(...u.b.midi([0xf8], 20)); u.b.midi([0xfc], 100); u.b.take();
  const keys = []; for (let i = 0; i + 2 < out.length; i++) if (out[i] === 0x90 && out[i + 2] > 0) keys.push(out[i + 1]); assert.deepEqual(keys.slice(0, 5), [60, 64, 67, 72, 67]); assert.match(u.b.screen(), /play1/);
  same(back(), d); const e = D.emptySequence(); u.send([D.sequenceMessage(e)], 100); same(back(), e); u.b.midi([0xfa], 40); for (let i = 0; i < 30; i++) u.b.midi([0xf8], 20); u.b.midi([0xfc], 100); assert.match(u.b.screen(), /^\d\d/);
});
test('Play page: Depth, Hold and Chord light the lamps of the unit', { skip }, () => {
  const u = boot(), set = (i, v) => { const d = new Uint8Array(3); d[i] = v; u.send(T.play.sendParam(T.play.params[i], v, d, ctx), 500); return u.b.leds(); };
  assert.match(set(1, 1), /hold/); assert.match(set(1, 2), /chord/); assert.doesNotMatch(set(1, 0), /chord|hold/); set(0, 1);
  set(0, 0); u.b.take(); u.b.press('depth'); const got = u.b.take(); let d = new Uint8Array(3); const seen = []; for (let i = 0; i + 2 < got.length; i += 3) { d = T.play.receive(Uint8Array.from(got.slice(i, i + 3)), d); seen.push(d[0]); } assert.ok(seen.includes(1)); assert.equal(d[0], 0);
});
