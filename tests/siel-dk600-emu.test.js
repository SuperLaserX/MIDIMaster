// Siel DK-600 / Opera 6 (ROM versions 7 to 10) and Expander against their own programs: the ROMs on an emulated board (tools/siel,
// tools/tms7000; not in the repository, the tests are skipped without them). Messages go in at MIDI speed with the editor's pauses.
import test from 'node:test';
import assert from 'node:assert/strict';
import def, { _test as T } from '../js/devices/defs/siel-dk600.js';
import * as D from '../js/devices/defs/siel-dk600-data.js';
import { encodeTape, decodeTape } from '../js/devices/defs/siel-dk600-tape.js';
import { demoProgram } from '../js/devices/defs/siel-dk600-sim.js';

const lab = await import('../tools/siel/dk600.mjs').catch(() => null), skip = !lab?.ready() && 'no DK-600 emulator here', ctx = { channel: 0 }, ROMS = ['v7', 'v8', 'v9', 'v10', 'exp'];
const noise = (seed, n = D.SIZE) => { let x = seed; return Uint8Array.from({ length: n }, () => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x >> 16; }); }, sound = (i) => D.tidy(noise(i));
const same = (a, b, t = 'the same bytes') => assert.equal(Buffer.from(a).toString('hex'), Buffer.from(b).toString('hex'), t);
function boot(rom = 'v9', { write = rom !== 'v10', mode = 1 } = {}) {
  const u = new lab.DK600({ rom }); u.ms(300); if (write) u.type(9, 5, 'enter'); for (let i = 0; i < mode; i++) u.press('mode'); u.take();
  const send = (list, after = 0) => { const out = []; for (const m of list) out.push(...u.midi([...m], def.gapAfter(m))); u.ms(after); return [...out, ...u.take()]; };
  return { u, send };
}
const split = (l) => { const out = []; let m = null; for (const b of l) { if (b > 127 && b !== 0xf7) out.push(m = []); m?.push(b); } return out.map((x) => Uint8Array.from(x)); };

for (const rom of ROMS) test(`all 95 programs with no other wait than the editor's, while six notes sound (${rom})`, { skip }, () => {
  const { u, send } = boot(rom, { mode: 1 }); assert.equal(u.mode, 'ext'); send([0, 1, 2, 3, 4, 5].map((i) => [0x90, 40 + 7 * i, 100]), 40); assert.equal(u.lat[5], 63);
  for (let n = 0; n < 95; n++) send(T.program.slots.store(0, n, ctx, sound(n + 1)));
  for (let n = 0; n < 95; n++) same(u.program(n), sound(n + 1), `program ${n}`); assert.equal(u.lat[5], 63); assert.equal(u.digits, '94'); same(u.sound(), sound(95)); assert.equal(u.wild + (u.overruns ?? 0), 0);
});
for (const rom of ROMS) test(`the sound goes to the voices: knobs to the hold circuits, switches to the latches (${rom})`, { skip }, () => {
  const { u, send } = boot(rom);
  for (let i = 1; i <= 8; i++) { const d = sound(i * 7); send(T.program.slots.store(0, 3, ctx, d), 150); same(u.volts.subarray(0, 16), d.subarray(0, 16)); assert.deepEqual([u.lat[1], u.lat[2], u.lat[3] & 31, u.lat[4] & 15], [...d.subarray(16)]); }
  const other = sound(200); send(T.program.slots.store(0, 60, ctx, other)); send([T.select(ctx, 3)], 100); assert.equal(u.digits, '03'); same(u.volts.subarray(0, 16), sound(56).subarray(0, 16)); send([T.select(ctx, 60)], 100); same(u.sound(), other);
});
for (const rom of ['v7', 'v9', 'v10']) test(`knobs turned on the panel before a Store or a Send do not get into the program (${rom})`, { skip }, () => {
  const { u, send } = boot(rom); let once = 0;
  for (let i = 0; i < 60; i++) for (const twice of [false, true]) { u.knobs = u.knobs.map((_x, k) => noise(i + 9, 16)[k]); u.ms(150 + i); const d = sound(i * 2 + (twice ? 1 : 2)); send(D.writeMessages(ctx, 30, d, twice)); const ok = Buffer.compare(Buffer.from(u.program(30)), Buffer.from(d)) === 0; if (twice) assert.ok(ok, `${i}`); else if (!ok) once++; }
  assert.ok(once > 0, 'the fault is there with one message'); same(T.program.slots.store(0, 1, ctx, sound(1)).flatMap((m) => [...m]), D.writeMessages(ctx, 1, sound(1), true).flatMap((m) => [...m]));
});
test('each knob of the panel is the setting with its name', { skip }, () => {
  // the order of the multiplexers on the panel boards (schematic): C1 to C16
  const ORDER = ['depth1', 'speed1', 'depth3', 'speed3', 'pwA', 'noise', 'pwB', 'fine', 'coarse', 'attack', 'decay', 'sustain', 'release', 'amount', 'cutoff', 'resonance'], { u } = boot('v9', { mode: 0 }); u.press('free'); u.ms(300);
  ORDER.forEach((k, i) => { u.knobs[i] = 128; }); u.ms(300); ORDER.forEach((k, i) => { u.knobs[i] = 200; u.ms(250); assert.deepEqual(ORDER.filter((x) => D.get(u.sound(), x) > 190), ORDER.slice(0, i + 1), k); });
});
test('each switch of the panel runs through the values on the page', { skip }, () => {
  const KEYS = { modPitch: 'wheel1', modDepth: 'wheel2', lfo12Pitch: 'pitch', lfo3Waves: 'waves3', pwm: 'pwm', lfo3Vcf: 'lfoVcf', wavesA: 'wavesA', footageA: 'footA', wavesB: 'wavesB', footageB: 'footB', half: 'half', dynamics: 'dynamics', adsr: 'adsr', tracking: 'track' };
  assert.equal(Object.keys(KEYS).length, D.PARAMS.filter((p) => p.options).length); const { u } = boot('v9', { mode: 0 }); u.press('free'); u.ms(300);
  for (const [key, k] of Object.entries(KEYS)) { const first = D.get(u.sound(), k), seen = new Set([first]), rest = () => D.PARAMS.filter((p) => p.options && p.key !== k).map((p) => D.get(u.sound(), p.key)).join(), was = rest(); for (let i = 0; i < 5; i++) { u.press(key); seen.add(D.get(u.sound(), k)); } assert.deepEqual([...seen].sort(), D.BY_KEY.get(k).options.map(([v]) => v).filter((v) => v || !['wheel1', 'wheel2', 'waves3'].includes(k)).sort(), key); // (the panel has no Off for three of them)
    assert.equal(rest(), was, key); }
});
for (const rom of ROMS) test(`RECORD, a number and ENTER send the program to the editor (${rom})`, { skip }, () => {
  const { u, send } = boot(rom), d = sound(77); send(T.program.slots.store(0, 12, ctx, d), 100); u.take(); u.press('record').type(1, 2).press('enter').ms(200); const got = split(u.take());
  assert.ok(D.isOpen(got[0])); assert.ok(def.recognise(got[1])); assert.equal(got[1][3], 12); same(T.program.receive(got[1]), d);
});
test('OS 10 sends all programs with 99, ENTER', { skip }, () => {
  const { u, send } = boot('v10'); for (const n of [0, 41, 94]) send(T.program.slots.store(0, n, ctx, sound(n + 3))); u.take(); u.type(9, 9).press('enter').ms(6000); const got = split(u.take()).filter(D.isProgram); assert.deepEqual(got.map((m) => m[3]), Array.from({ length: 95 }, (_, i) => i)); for (const n of [0, 41, 94]) same(D.programOf(got[n]), sound(n + 3));
});
test('without 95 ENTER, without MIDI EXT, without controller 87 and with other headers nothing is written', { skip }, () => {
  const tries = [boot('v9', { write: false }), boot('v9', { mode: 0 })], all = (u) => Buffer.from(u.memory().subarray(0x93)).toString('hex'); for (const { u, send } of tries) { const was = all(u); send(D.writeMessages(ctx, 5, sound(1)), 150); assert.equal(all(u), was); }
  const { u, send } = boot(), was = all(u); send([D.programMessage(5, sound(1))], 150); for (const [i, v] of [[1, 0x22], [2, 2], [2, 0]]) { const m = D.programMessage(5, sound(1)); m[i] = v; send([D.openMessage(ctx), m], 150); } assert.equal(all(u), was);
  const both = boot('v9', { mode: 2 }); assert.equal(both.u.mode, 'both'); both.send(D.writeMessages(ctx, 5, sound(1), true), 150); same(both.u.program(5), sound(1));
});
for (const rom of ROMS) test(`channel: all after power on, one after 96 on the panel; the two controllers that the editor sends (${rom})`, { skip }, () => {
  const { u, send } = boot(rom), plays = (ch) => { send([[0x90 | ch, 60, 90]], 100); const on = u.lat[5]; send([[0x80 | ch, 60, 0]], 100); return !!on; }; assert.ok(plays(0)); assert.ok(plays(5));
  send([[0x95, 60, 90]], 100); send([[0xb0, 123, 0]], 60); assert.equal(u.lat[5], 0); send([[0x85, 60, 0]], 60);
  u.type(9, 6, 'enter'); u.type(0, rom === 'v10' ? 6 : 5, 'enter'); if (rom === 'v7') { assert.ok(plays(0)); return; } // it has no channel
  assert.ok(plays(5)); assert.ok(!plays(0)); send([[0xb5, 125, 0]], 60); assert.ok(plays(0)); assert.ok(plays(9));
});
test('why the editor does not send controllers 124 and 126, or 123 with a value', { skip }, () => {
  for (const n of [124, 126]) assert.throws(() => boot('v8').send([[0xb0, n, 0]], 50), /TMS7000/); const { u, send } = boot(); send([[0xb0, 123, 127]], 60); assert.equal(u.lat[5] & 63, 63);
});
for (const rom of ['v7', 'v9', 'v10', 'exp']) test(`tape: what the unit saves is read, what the editor makes it loads and verifies (${rom})`, { skip, timeout: 240000 }, () => {
  const { u } = boot(rom, { mode: 0 }), bank = Uint8Array.from({ length: D.BANK }, (_, i) => noise(5, D.BANK)[0] ^ (i * 29 + (i >> 5)) & 255); u.m.set(bank, 0xc093); u.tapeOn = true; u.ms(300); u.press('mode'); u.press('mode');
  while ((u.lat[3] >> 5 & 3) !== 2) u.press('mode'); u.edges = []; const t0 = u.time; u.press('enter'); while (u.lat[3] >> 5 & 3) u.ms(200);
  const rate = 44100, wave = new Float32Array(Math.ceil((u.time - t0) / 2e6 * rate)); let e = 0, v = 0; for (let i = 0; i < wave.length; i++) { while (e < u.edges.length && u.edges[e][0] - t0 <= i / rate * 2e6) v = u.edges[e++][1]; wave[i] = v ? 0.6 : -0.6; } const r = decodeTape(wave, rate); assert.equal(r.bad, 0); same(r.data, bank); assert.ok(wave.length / rate > 34 && wave.length / rate < 38);
  const mine = Uint8Array.from({ length: D.BANK }, (_, i) => (i * 13 + (i >> 4)) & 255), x = encodeTape(mine, { rate: 48000, lead: 1200 }), play = (want) => { while ((u.lat[3] >> 5 & 3) !== want) u.press('mode'); const s = u.time; u.press('enter', 30, 0); while (u.time - s < x.length / 48000 * 2e6 + 4e5) { u.tapeIn = (x[Math.floor((u.time - s) / 2e6 * 48000)] ?? -1) > 0 ? 1 : 0; u.step(); } u.ms(100); };
  play(1); same(u.memory().subarray(0x93, 0x7ff), mine); assert.equal(u.lat[3] >> 5 & 3, 0); play(3); assert.equal(u.lat[3] >> 5 & 3, 0, 'verified'); u.m[0xc200] ^= 1; play(3); assert.equal(u.lat[3] >> 5 & 3, 3, 'a difference is found'); assert.equal(demoProgram(1).length, 20);
});
