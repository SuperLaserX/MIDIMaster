// Siel DK-70 against its own program: its ROM on an emulated CPU board (tools/siel, tools/tms7000; not in the repository, the tests
// are skipped without them). The page's messages go in at MIDI speed with the pauses the editor makes.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/siel-dk70.js';
import * as D from '../js/devices/defs/siel-dk70-data.js';
import { demoProgram, simulate } from '../js/devices/defs/siel-dk70-sim.js';

const lab = await import('../tools/siel/dk70.mjs').catch(() => null), skip = !lab?.ready() && 'no DK-70 emulator here', ctx = { channel: 0 };
const noise = (seed) => { let x = seed; return Uint8Array.from({ length: D.SIZE }, () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x >> 16; }); };
const same = (a, b, t) => assert.equal(Buffer.from(a).toString('hex'), Buffer.from(b).toString('hex'), t);
const plain = (l) => Uint8Array.from(l.filter((x) => x < 0xf8)); // without the clock that its sequencer sends
function boot({ ext = 2, ...o } = {}) {
  const b = new lab.DK70(o); b.ms(2500); for (let i = 0; i < ext; i++) b.press('intExt'); b.take(); let writes = false;
  return { b,
    send(list, after = 0) { const out = []; for (const m of list) out.push(...b.midi([...m], def.gapAfter(m))); b.ms(after); return [...out, ...b.take()]; },
    read(n) { return D.programOf(plain(b.midi(D.request(n), 60))); },
    param(n, ...keys) { b.type('parameter', Math.floor(n / 10), n % 10, 'enter', ...keys); b.take(); return b.m[0x2153]; },
    /** The sound that plays, as the panel stores it. */
    sound(n = 49) { if (!writes) this.param(91, 'up'); writes = true; b.press('program', 60, 60); b.type('write', Math.floor(n / 10), n % 10, 'enter'); b.ms(40); b.take(); return this.read(n); } };
}

for (const rom of ['a.bin', 'b.bin']) test(`Get, Store with read back, factory programs and a missing cartridge (${rom})`, { skip }, () => {
  const u = boot({ rom }); assert.match(u.b.screen(), /ext int/);
  for (const i of [0, 9]) { const d = noise(i + 3); u.send(T.program.slots.store(1, i, ctx, d), 150); same(u.read(40 + i), d); assert.equal(u.b.digits(), String(40 + i)); }
  const was = u.read(7); u.send([D.programMessage(7, noise(9))], 50); same(u.read(7), was); assert.ok(!was.every((x) => x === 255)); assert.ok(u.read(60).every((x) => x === 255));
});
test('programs and the sequencer travel with INT and EXT, and the write switch does not matter', { skip }, () => {
  for (const ext of [0, 1, 2]) { const u = boot({ ext }); assert.equal(u.param(91), 0); u.send([D.programMessage(45, noise(ext + 1))], 20); same(u.read(45), noise(ext + 1)); }
});
test('a RAM cartridge keeps programs 50 to 99', { skip }, () => {
  const u = boot({ cart: new Uint8Array(0x800) }); for (const n of [50, 74, 99]) { u.send([D.programMessage(n, noise(n))], 20); same(u.read(n), noise(n)); }
});
test('the display shows each setting of a program with the value on the page, and "none" where the page hides it', { skip }, () => {
  const u = boot(); let shown = 0;
  for (let i = 1; i <= 8; i++) {
    const d = D.tidy(noise(i)); u.send([D.programMessage(41, d), T.select(ctx, 41)], 60);
    for (const p of D.PARAMS) { const v = u.param(p.num).toString(16), hidden = p.dynamic?.(d).hidden; if (hidden) assert.equal(v, 'aa', `${p.key} hidden`); else { assert.equal(Number(v), p.get(d), `${p.key} sound ${i}`); shown++; } }
  }
  assert.ok(shown > 250, String(shown));
});
test('every setting: one change on the page is the same change in the unit', { skip }, () => {
  const u = boot(); let checked = 0;
  for (const p of D.PARAMS) for (const from of [D.lowest(p), D.highest(p)]) for (const v of p.options ? p.options.map(([x]) => x) : p.num === 71 ? [0, 1, 50, 75, 76, 77, 98, 99] : p.num === 21 ? [0, 7, 30, 61] : [0, 1, 2, 7, 14, 15]) {
    const d = D.initProgram(); if (/^p6[4-7]$/.test(p.key)) D.BY_KEY.get('p62').set(d, 1); p.set(d, from);
    u.send(T.program.slots.store(1, 1, ctx, d), 60); p.set(d, v); u.send(T.program.sendParam(p, v, d, ctx), 60); const want = Uint8Array.from(d); if (p.twice && !v) p.set(want, 1); same(u.sound(42), want, `${p.key} ${from} to ${v}`); checked++;
  }
  assert.ok(checked > 400, String(checked));
});
test('Send: a whole program with no other wait than the editor\'s, while eight notes sound', { skip }, () => {
  const u = boot(); u.send(T.program.slots.store(1, 0, ctx, demoProgram(3)), 100); let time = 0;
  for (const d of [demoProgram(4), demoProgram(9), demoProgram(23), ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => D.tidy(noise(i)))]) {
    u.send([0, 1, 2, 3, 4, 5, 6, 7].map((i) => [0x90, 40 + 5 * i, 100]), 20);
    const list = T.program.sendAll.build(d, ctx); time = Math.max(time, list.reduce((n, m) => n + 0.96 + def.gapAfter(m), 0)); u.send(list, 60); u.send([[0xb0, 123, 0]], 40); const got = u.sound(43); assert.ok(D.sameSound(got, d), D.PARAMS.filter((p) => p.get(got) !== p.get(d)).map((p) => `${p.key} ${p.get(d)} ${p.get(got)}`).join(', '));
  }
  same(u.read(40), demoProgram(3)); assert.ok(time < 1000, String(time)); assert.equal(u.b.overruns ?? 0, 0);
});
test('messages of others, and a request, change nothing', { skip }, () => {
  const u = boot(), all = () => Buffer.concat(Array.from({ length: 10 }, (_, i) => Buffer.from(u.read(40 + i)))).toString('hex'); u.send([D.programMessage(41, noise(1))], 20); const was = all();
  const m = [...D.programMessage(41, noise(2))]; for (const [i, v] of [[1, 0x22], [2, 1], [2, 2], [2, 3], [2, 0x14], [1, 0x7e]]) { const x = [...m]; x[i] = v; assert.deepEqual(u.send([x], 60), []); }
  assert.deepEqual(u.send([[0xf0, 0x7e, 0x7f, 6, 1, 0xf7]], 60), []); assert.equal(all(), was);
});
test('channel: only the one of parameter 94, all with Omni on', { skip }, () => {
  const u = boot(), at = (ch, n) => { u.send([[0xc0 | ch, n]], 250); return u.b.digits(); }; assert.equal(at(0, 11), '11'); assert.equal(at(4, 12), '11');
  u.send([[0xb0, 125, 0]], 50); assert.equal(at(4, 13), '13'); u.send([[0xb4, 124, 0]], 50); assert.equal(at(4, 14), '13'); assert.equal(at(0, 15), '15'); // Omni off does not lock it
  u.send([[0xb0, 122, 0], [0xb0, 122, 127]], 50); assert.equal(at(0, 16), '16'); const one = boot({ ext: 0 }); one.send([[0xc0, 22]], 250); assert.equal(one.b.digits(), '00'); // INT: no program change
});
test('the demo unit takes controllers as the real one does', { skip }, () => {
  const u = boot(), s = simulate(), start = D.initProgram(); s.state.programs[41] = start; const list = [T.select(ctx, 41)]; u.send([D.programMessage(41, start)], 20); let x = 77;
  for (let i = 0; i < 300; i++) { x = (x * 1103515245 + 12345) & 0x7fffffff; const p = D.PARAMS[(x >> 16) % D.PARAMS.length]; list.push(Uint8Array.from([0xb0, D.ccOf(p.num), Math.min(D.highest(p), Math.max(D.lowest(p), (x >> 8) & 127))])); }
  for (const m of list) s.handle(m); u.send(list, 80); const got = u.sound(44), off = D.PARAMS.filter((p) => !p.twice && p.get(got) !== p.get(s.state.edit)); assert.deepEqual(off.filter((p) => p.visible?.(got) ?? true).map((p) => p.key), []);
});
test('sequencer: read back as sent, both tracks played on MIDI OUT, Start and Stop with the clock', { skip }, () => {
  const u = boot(), d = simulate().state.sequence; u.param(96, 'up'); u.param(92, 'up', 'up', 'up'); u.b.press('program'); u.send([D.sequenceMessage(d)], 100);
  const back = () => D.sequenceOf(plain(u.b.midi(D.request(D.SEQ), 1300))); same(back(), d);
  for (let i = 0; i < 3; i++) u.b.press('seqB', 80, 200); u.b.take(); // PLAY: track 1, track 2, both
  u.b.midi([0xfa], 40); const out = []; for (let i = 0; i < 100; i++) out.push(...u.b.midi([0xf8], 20)); u.b.midi([0xfc], 100); u.b.take();
  const keys = []; for (let i = 0; i + 2 < out.length; i++) if ((out[i] & 0xfe) === 0x90 && out[i + 2] > 0) keys.push([out[i] & 15, out[i + 1]]); assert.deepEqual(keys.slice(0, 7), [[0, 60], [1, 36], [0, 64], [0, 67], [0, 72], [0, 67], [1, 43]]); assert.match(u.b.screen(), /play1 play2/);
  same(back(), d); const e = D.emptySequence(); u.send([D.sequenceMessage(e)], 100); same(back(), e); u.b.midi([0xfa], 40); for (let i = 0; i < 30; i++) u.b.midi([0xf8], 20); u.b.midi([0xfc], 100); assert.match(u.b.screen(), /^\d\d/);
});
test('Play page: Hold and Chord light the lamps, Depth and Damper press the pedals of the unit', { skip }, () => {
  const u = boot(), set = (i, v) => { const d = new Uint8Array(3); d[i] = v; u.send(T.play.sendParam(T.play.params[i], v, d, ctx), 400); return u.b.leds(); };
  assert.match(set(1, 1), /hold/); assert.match(set(1, 2), /chord/); assert.doesNotMatch(set(1, 1), /chord/); assert.doesNotMatch(set(1, 0), /chord|hold/);
  const pressed = (bit) => { let n = 0; for (let i = 0; i < 40; i++) { u.b.ms(2); if (u.b.m[0x63] & bit) n++; } return n; }; // R99: bits 7 and 6 are the damper and depth lines, low when pressed
  set(0, 0); const up = pressed(0x40); set(0, 1); const down = pressed(0x40); assert.ok(up === 40 && !down || down === 40 && !up); set(0, 0); set(2, 0); const a = pressed(0x80); set(2, 1); assert.notEqual(pressed(0x80), a); set(2, 0);
});
