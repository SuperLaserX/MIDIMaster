// The Orla DSE12 editor against the unit's own program in an emulator (tools/m6809/dse12.mjs). Skipped without the EPROM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { board, present } from '../tools/m6809/dse12.mjs';
import def, { parse, programMsg, requestMsg, restoreMsg, _test } from '../js/devices/defs/orla-dse12.js';
import * as D from '../js/devices/defs/orla-dse12-voice.js';

const opts = { skip: present() ? false : 'no DSE12 EPROM here' }, { AT, at } = D, [program, channels] = def.objects, ctx = { channel: 0 };
const SLOT = [0x30, 0x34, 0x38, 0x3c].map((r) => r - 0x30), rnd = (seed) => { let x = seed; return (n) => { x = (x * 1103515245 + 12345) & 0x7fffffff; return (x >> 8) % n; }; };
const some = (n, seed = 7) => { const r = rnd(seed); return Array.from({ length: n }, () => Uint8Array.from(D.MAX, (m) => r(m + 1))); };
const reg = (u, v, base, op) => u.chips[v.chip].r[base + v.ch + (op ? SLOT[D.ROW[op]] : 0)];
const pitch = (u, v) => { const hi = u.chips[v.chip].r[0xa4 + v.ch], f = ((hi & 7) << 8) | u.chips[v.chip].r[0xa0 + v.ch]; return f * 2 ** (hi >> 3); };
const cents = (a, b) => 1200 * Math.log2(a / b), on = (u, note, vel = 100, c = 0) => { u.ask([0x90 | c, note, vel]); return u.voices().find((v) => v.on && v.note === note && v.channel === c); }, off = (u, note, c = 0) => u.ask([0x80 | c, note, 0]);

test('DSE12: 99 programs at full speed are stored and read back; the factory banks; put back', opts, () => {
  const u = board(), all = some(99); u.ask(...all.map((d, i) => programMsg(i + 1, d))); assert.equal(u.lost, 0);
  for (const [i, s] of def.fullDump.entries()) { const m = Uint8Array.from(u.ask(...s.bytes(ctx))); assert.ok(s.accept(m)); assert.deepEqual(parse(m).data, all[i]); }
  for (let b = 1; b < 5; b++) { u.ask([0xb0, 66 + b, 127]); for (const n of [1, 50, 99]) { const { data } = parse(Uint8Array.from(u.ask(requestMsg(n)))); assert.ok(D.fits(data)); u.ask(programMsg(60, data)); const at0 = 5600 * (b - 1) + 56 * n, rom = u.rom.slice(at0, at0 + 56), ram = u.program(60);
    ram.forEach((v, i) => { const lost = i >= 4 && i < 8 || i >= 28 && i < 32 || i >= 36 && i < 44 ? 1 : i >= 8 && i < 12 ? 0x20 : 0; assert.equal(v, rom[i] & ~lost, `bank ${b} program ${n} byte ${i}`); }); } }
  u.ask(restoreMsg(60)); assert.deepEqual(u.program(60), u.rom.slice(56 * 60, 56 * 61)); assert.equal(u.resets, 1);
});
test('DSE12: every value reaches the chip as the page says', opts, () => {
  const u = board(), r = rnd(99); u.ask(...program.sendAll.build(D.initVoice(), ctx).map((m) => [...m])); assert.deepEqual([u.ram[0x56], u.ram[0x66]], [99, 0]);
  for (const d of some(60, 3)) {
    d[AT.flags] = 0; d[AT.double] = 0; u.ask(program.sendParam(null, 0, d, ctx)); const note = r(128), vel = 1 + r(127), vol = r(128); u.ask([0xb0, 0, vol]); const v = on(u, note, vel);
    for (const op of [1, 2, 3, 4]) {
      const g = (k) => d[at(op, k)]; assert.equal(reg(u, v, 0x30, op), g('detune') << 4 | g('multiple')); assert.equal(reg(u, v, 0x40, op), D.attenuation(d, op, vel, note, vol), `level ${[...d]} ${vel} ${note}`);
      assert.equal(reg(u, v, 0x50, op), g('rateKey') << 6 | g('attack')); assert.equal(reg(u, v, 0x60, op), g('decay')); assert.equal(reg(u, v, 0x70, op), g('decay2')); assert.equal(reg(u, v, 0x80, op), (15 - g('sustain')) << 4 | g('release'));
    }
    assert.equal(reg(u, v, 0xb0), d[AT.feedback] << 3 | d[AT.algorithm]);
    u.ask([0xb0, 64, 127]); off(u, note); for (const op of [1, 2, 3, 4]) assert.equal(reg(u, v, 0x80, op), 0xf0 | d[at(op, 'pedal')]); u.ask([0xb0, 64, 0]); for (const op of [1, 2, 3, 4]) assert.equal(reg(u, v, 0x80, op), 0xf0 | d[at(op, 'release')]);
  }
});
test('DSE12: octave, double, mono, glide, chip switch, bend, tuning', opts, () => {
  const u = board(), set = (x) => { const d = D.initVoice(); for (const k in x) d[AT[k]] = x[k]; u.ask(programMsg(99, d), [0xb0, 66, 127], [0xc0, 99]); }, HZ = 4e6 / 72 / 2 ** 21;
  set({}); let v = on(u, 69); assert.ok(Math.abs(cents(pitch(u, v) * HZ, 440)) < 3); const base = pitch(u, v);
  for (const [m, want] of [[[0xe0, 0, 127], 393.75], [[0xe0, 0, 0], -400], [[0xe0, 0, 64], 0]]) { u.ask(m); assert.ok(Math.abs(cents(pitch(u, v), base) - want) < 3); }
  u.ask([0xf6, 16], [0xe0, 0, 64]); assert.ok(Math.abs(cents(pitch(u, v), base) - 100) < 3); u.ask([0xf6], [0xb0, 3, 0], [0xe0, 0, 64]); assert.equal(pitch(u, v), base); off(u, 69);
  set({ octave: 3 }); v = on(u, 69); assert.ok(Math.abs(cents(pitch(u, v), base) - 1200) < 3); off(u, 69);
  set({ double: 8 }); u.ask([0x90, 69, 100]); u.run(100); const two = u.voices().filter((x) => x.on); assert.equal(two.length, 2); assert.ok(Math.abs(Math.abs(cents(pitch(u, two[1]), pitch(u, two[0]))) - 50) < 3); off(u, 69); assert.equal(u.voices().filter((x) => x.on).length, 0);
  set({ flags: 1 }); on(u, 60); on(u, 64); assert.deepEqual(u.voices().filter((x) => x.on).map((x) => x.note), [64]); off(u, 64);
  set({ flags: 2 }); u.ask([0xb0, 2, 20]); v = on(u, 69); u.ask([0xb0, 65, 127]); assert.ok(Math.abs(cents(pitch(u, v), base) + 100) < 4); u.ask([0xb0, 65, 0]); const t = u.cpu.t; assert.ok(u.until(() => pitch(u, v) === base, 5000)); const took = (u.cpu.t - t) / 1e6; assert.ok(Math.abs(took - 10 * 16 * 0.01008) < 0.15, `glide ${took}`); off(u, 69);
  const port = (n) => u.chips[n].r[14] & 1; set({ flags: 4 }); v = on(u, 69); assert.equal(port(v.chip), 1); off(u, 69); set({}); v = on(u, 69); assert.equal(port(v.chip), 0); off(u, 69);
  for (let i = 0; i < 20; i++) on(u, 40 + i); assert.equal(u.voices().filter((x) => x.on).length, 12); u.ask([0xb0, 123, 0]); assert.equal(u.voices().filter((x) => x.on).length, 0);
});
test('DSE12: vibrato: speed, delay, pressure and wheel', opts, () => {
  const u = board({ hz: 2e6 }), trace = (x, before = []) => { const d = D.initVoice(); for (const k in x) d[AT[k]] = x[k]; u.ask(programMsg(99, d), [0xb0, 66, 127], [0xc0, 99], ...before); const v = on(u, 69), s = []; for (let i = 0; i < 300; i++) { u.run(10); s.push(pitch(u, v)); } off(u, 69); return s; };
  const span = (s) => cents(Math.max(...s), Math.min(...s)), s = trace({ lfoDepth: 60, lfoSpeed: 5 }), mid = (Math.max(...s) + Math.min(...s)) / 2; let up = 0; for (let i = 1; i < s.length; i++) if (s[i - 1] < mid && s[i] >= mid) up++;
  assert.ok(Math.abs(up / 3 - 5 / (256 * 0.01008)) < 0.4, `${up}`); assert.ok(span(s) > 60); assert.equal(span(trace({ lfoDepth: 0, touch: 60 })), 0);
  const late = trace({ lfoDepth: 60, lfoSpeed: 20, lfoDelay: 99 }); assert.ok(span(late.slice(0, 80)) === 0 && span(late.slice(120)) > 60);
  for (const m of [[0xb0, 1, 127], [0xd0, 127]]) assert.ok(span(trace({ touch: 60 }, [m])) > 40); // (a program change clears both, so they come after it)
});
test('DSE12: channels, banks and locks as on the page', opts, () => {
  const u = board({ voices: 24 }), sim = def.simulate(), d = channels.init(), r = rnd(5), P = channels.params; for (let i = 0; i < d.length; i++) { const p = P.find((x) => x.offset === i); if (p) d[i] = p.options ? p.options[r(p.options.length)][0] : r(p.max + 1); }
  const both = (list) => { for (const m of list) { u.send(m); u.run(m.length * 0.32 + def.gapAfter(m)); sim.handle(m); } u.run(60); }; both(channels.sendAll.build(d, ctx)); both(Array.from({ length: 16 }, (_, c) => [0xc0 | c, 77])); const st = sim.state;
  assert.deepEqual([...u.ram.slice(0x56, 0x66)], [...st.program]); assert.deepEqual([...u.ram.slice(0x66, 0x76)], [...st.mode]); assert.equal(u.lost, 0); assert.equal(u.ram[0x34], st.glide >> 1);
  u.ask([0xb3, 66, 127], [0xc3, 0]); u.ask([0x93, 60, 100]); assert.equal(u.voices().filter((v) => v.on).length, 0, 'program 0 is silent');
});
test('DSE12: other SysEx, a cut message, reset', opts, () => {
  const u = board(), d = D.initVoice(), m = [...programMsg(41, d)]; u.ask([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], requestMsg(41)); assert.equal(u.ask(requestMsg(41)).length, 73);
  const foreign = [...m]; foreign.splice(1, 5, 0x43, 1, 2, 3, 4); u.ask(foreign); assert.deepEqual(parse(Uint8Array.from(u.ask(requestMsg(41)))).data, d, 'the header is not checked');
  u.ask(m.slice(0, 30)); u.ask(programMsg(42, d)); u.ask(programMsg(43, d)); assert.deepEqual(u.program(43), u.program(41));
  const kept = u.program(41); u.ask([0xff]); u.run(500); assert.equal(u.resets, 2); assert.deepEqual(u.program(41), kept); assert.equal(u.ask(requestMsg(41)).length, 73);
});
