// TherapSID ASID playback (row 73d): our own SID tune player (sid-player.js: the PSID / RSID file, the 6510 with its
// undocumented opcodes, the C64's interrupts) and the ASID messages firmware 4.0 takes (src/asid.cpp): the frames from
// recorded register streams, the two control slots, the page's remix as the firmware's runControl /
// calculateFilterRoute / updateFilterMode do it, which chip plays, the pacing on the MIDI line, and the knob CCs as
// midi.cpp and ui_pots.cpp read them. The test tunes are assembled here (no tune ships).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseSid, createPlayer, Cpu, OPS, usesCia, isNtsc } from '../js/devices/defs/sid-player.js';
import * as A from '../js/devices/defs/twisted-electrons-therapsid-asid.js';
import def from '../js/devices/defs/twisted-electrons-therapsid.js';

// ------------------------------------------------------------------ helpers
/** A .sid file: a PSID / RSID header (big-endian) and the code. */
function sidFile({ type = 'PSID', version = 2, load = 0x1000, init = 0x1000, play = 0, songs = 1, start = 1, speed = 0, flags = 0, name = 'Test tune', author = 'Tests', released = '2026', sid2 = 0, code }) {
  const off = version >= 2 ? 0x7c : 0x76;
  const b = new Uint8Array(off + code.length);
  const be16 = (o, v) => { b[o] = v >> 8; b[o + 1] = v & 0xff; };
  [...type].forEach((c, i) => { b[i] = c.charCodeAt(0); });
  be16(4, version); be16(6, off); be16(8, load); be16(0x0a, init); be16(0x0c, play); be16(0x0e, songs); be16(0x10, start);
  b[0x12] = speed >>> 24; b[0x13] = (speed >> 16) & 0xff; b[0x14] = (speed >> 8) & 0xff; b[0x15] = speed & 0xff;
  [[0x16, name], [0x36, author], [0x56, released]].forEach(([o, s]) => [...s].forEach((c, i) => { b[o + i] = c.charCodeAt(0); }));
  if (version >= 2) be16(0x76, flags);
  if (version >= 3) b[0x7a] = sid2;
  b.set(code, off);
  return b;
}

// init ($1000): volume 15, voice 1's AD 11 and SR F0, a counter at $FB; play ($1014): the counter into pitch low,
// 1C into pitch high, and every fourth call the gate off and on (40, 41) in the same call
const PLAY_CODE = [
  0xa9, 0x0f, 0x8d, 0x18, 0xd4, 0xa9, 0x11, 0x8d, 0x05, 0xd4, 0xa9, 0xf0, 0x8d, 0x06, 0xd4, 0xa9, 0x00, 0x85, 0xfb, 0x60,
  0xe6, 0xfb, 0xa5, 0xfb, 0x8d, 0x00, 0xd4, 0xa9, 0x1c, 0x8d, 0x01, 0xd4, 0xa5, 0xfb, 0x29, 0x03, 0xd0, 0x0a,
  0xa9, 0x40, 0x8d, 0x04, 0xd4, 0xa9, 0x41, 0x8d, 0x04, 0xd4, 0x60,
];
const playTune = (extra = {}) => parseSid(sidFile({ play: 0x1014, code: PLAY_CODE, ...extra }));

// an RSID tune driven by CIA 1's interrupt (the KERNAL's 60 Hz): init sets the IRQ vector to $1010 and returns;
// the handler counts at $1020, puts the count into pitch low and leaves by the KERNAL's JMP $EA31
const IRQ_CODE = [
  0x78, 0xa9, 0x10, 0x8d, 0x14, 0x03, 0xa9, 0x10, 0x8d, 0x15, 0x03, 0x58, 0x60, 0xea, 0xea, 0xea,
  0xee, 0x20, 0x10, 0xad, 0x20, 0x10, 0x8d, 0x00, 0xd4, 0x4c, 0x31, 0xea, 0xea, 0xea, 0xea, 0xea, 0x00,
];

/** A bare 6510 on 64 KB of RAM, running `code` at $0200 until BRK; returns the CPU. */
function run(code, setup = () => {}) {
  const ram = new Uint8Array(0x10000);
  ram.set(code, 0x200);
  const cpu = new Cpu({ read: (a) => ram[a], write: (a, v) => { ram[a] = v; } });
  cpu.ram = ram;
  cpu.pc = 0x200;
  setup(cpu, ram);
  for (let i = 0; i < 1000 && ram[cpu.pc] !== 0x00 && !cpu.jammed; i++) cpu.step();
  return cpu;
}
const C = 1, Z = 2, V = 0x40, N = 0x80;

// ------------------------------------------------------------------ the 6510
test('sid player: decimal-mode ADC and SBC as the NMOS 6502', () => {
  let c = run([0xf8, 0x18, 0xa9, 0x58, 0x69, 0x46]); // SED CLC LDA #58 ADC #46
  assert.equal(c.a, 0x04); assert.ok(c.p & C, '58 + 46 = 104: carry');
  c = run([0xf8, 0x38, 0xa9, 0x46, 0xe9, 0x12]); // SED SEC LDA #46 SBC #12
  assert.equal(c.a, 0x34); assert.ok(c.p & C);
  c = run([0xf8, 0x38, 0xa9, 0x12, 0xe9, 0x21]); // 12 - 21 = 91, borrow
  assert.equal(c.a, 0x91); assert.ok(!(c.p & C));
  c = run([0xf8, 0x18, 0xa9, 0x99, 0x69, 0x01]); // 99 + 1 = 00, carry
  assert.equal(c.a, 0x00); assert.ok(c.p & C);
  c = run([0xd8, 0x18, 0xa9, 0x7f, 0x69, 0x01]); // binary: 7F + 1 overflows
  assert.equal(c.a, 0x80); assert.ok(c.p & V); assert.ok(c.p & N);
});

test('sid player: the undocumented opcodes tunes use', () => {
  const at = (ram) => ram[0x10];
  let c = run([0xa7, 0x10], (_, r) => { r[0x10] = 0x5a; }); // LAX zp
  assert.deepEqual([c.a, c.x], [0x5a, 0x5a]);
  c = run([0xa9, 0xf0, 0xa2, 0x3c, 0x87, 0x10]); // SAX zp: A & X
  assert.equal(at(c.ram), 0x30);
  c = run([0xa9, 0x05, 0xc7, 0x10], (_, r) => { r[0x10] = 0x06; }); // DCP: DEC then CMP
  assert.equal(at(c.ram), 0x05); assert.ok(c.p & Z); assert.ok(c.p & C);
  c = run([0x38, 0xa9, 0x10, 0xe7, 0x10], (_, r) => { r[0x10] = 0x04; }); // ISC: INC then SBC
  assert.equal(at(c.ram), 0x05); assert.equal(c.a, 0x0b);
  c = run([0xa9, 0x01, 0x07, 0x10], (_, r) => { r[0x10] = 0x81; }); // SLO: ASL then ORA
  assert.equal(at(c.ram), 0x02); assert.equal(c.a, 0x03); assert.ok(c.p & C);
  c = run([0x38, 0xa9, 0xff, 0x27, 0x10], (_, r) => { r[0x10] = 0x40; }); // RLA: ROL then AND
  assert.equal(at(c.ram), 0x81); assert.equal(c.a, 0x81);
  c = run([0xa9, 0xff, 0x47, 0x10], (_, r) => { r[0x10] = 0x03; }); // SRE: LSR then EOR
  assert.equal(at(c.ram), 0x01); assert.equal(c.a, 0xfe); assert.ok(c.p & C);
  c = run([0x18, 0xa9, 0x01, 0x67, 0x10], (_, r) => { r[0x10] = 0x04; }); // RRA: ROR then ADC
  assert.equal(at(c.ram), 0x02); assert.equal(c.a, 0x03);
  c = run([0xa9, 0xff, 0x0b, 0x80]); // ANC: AND, carry from bit 7
  assert.equal(c.a, 0x80); assert.ok(c.p & C);
  c = run([0xa9, 0xff, 0x4b, 0x03]); // ALR: AND then LSR
  assert.equal(c.a, 0x01); assert.ok(c.p & C);
  c = run([0x38, 0xa9, 0xff, 0x6b, 0xc0]); // ARR: AND then ROR; C from bit 6, V from 6 xor 5
  assert.equal(c.a, 0xe0); assert.ok(c.p & C); assert.ok(!(c.p & V));
  c = run([0xa9, 0x0f, 0xa2, 0x3c, 0xcb, 0x02]); // SBX: X = (A & X) - imm
  assert.equal(c.x, 0x0a); assert.ok(c.p & C);
  c = run([0x02]); // JAM
  assert.ok(c.jammed);
  assert.equal(OPS.length, 256);
  assert.equal(OPS.filter((o) => o.m === 'JAM').length, 12);
});

test('sid player: JMP ($xxFF) wraps in its page, JSR / RTS and BRK / RTI', () => {
  let c = run([0x6c, 0xff, 0x02], (_, r) => { r[0x2ff] = 0x00; r[0x200] = 0x6c; r[0x300] = 0x09; r[0x2900] = 0x00; });
  // the high byte comes from $0200 (6C), not $0300: JMP to $6C00
  assert.equal(c.pc, 0x6c00);
  c = run([0x20, 0x10, 0x02, 0xa2, 0x07, 0x00, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xa0, 0x09, 0x60]);
  assert.deepEqual([c.x, c.y, c.s], [0x07, 0x09, 0xff]);
});

// ------------------------------------------------------------------ the file
test('sid player: the PSID / RSID header', () => {
  const t = parseSid(sidFile({ version: 3, songs: 3, start: 2, flags: (2 << 2) | (1 << 4) | (2 << 6), sid2: 0x42, play: 0x1014, code: PLAY_CODE }));
  assert.equal(t.type, 'PSID'); assert.equal(t.version, 3);
  assert.deepEqual([t.load, t.init, t.play, t.songs, t.start], [0x1000, 0x1000, 0x1014, 3, 2]);
  assert.deepEqual([t.name, t.author, t.released], ['Test tune', 'Tests', '2026']);
  assert.equal(t.clock, 'NTSC'); assert.ok(isNtsc(t));
  assert.deepEqual(t.models, ['6581', '8580', 'unknown']);
  assert.equal(t.sid2, 0xd420);
  assert.equal(t.data.length, PLAY_CODE.length);
  // load address 0: the data's first two bytes
  const t0 = parseSid(sidFile({ load: 0, init: 0, code: [0x00, 0x20, 0x60] }));
  assert.equal(t0.load, 0x2000); assert.deepEqual([...t0.data], [0x60]); assert.equal(t0.init, 0x2000);
  // the speed bits: song n plays by CIA timer when bit n-1 is set
  const s = parseSid(sidFile({ songs: 2, speed: 2, code: [0x60] }));
  assert.equal(usesCia(s, 1), false); assert.equal(usesCia(s, 2), true);
  assert.throws(() => parseSid(new Uint8Array(200)), /Not a SID tune/);
  assert.throws(() => createPlayer(parseSid(sidFile({ flags: 1, code: [0x60] }))), /MUS/);
  assert.throws(() => createPlayer(parseSid(sidFile({ type: 'RSID', flags: 2, code: [0x60] }))), /BASIC/);
});

// ------------------------------------------------------------------ playing
test('sid player: a PSID tune with a play address: init once, play once a frame (PAL / NTSC vertical blank, CIA)', () => {
  const p = createPlayer(playTune());
  assert.equal(p.mode, 'vertical blank'); assert.equal(p.clock, 985248);
  const f1 = p.next();
  assert.equal(f1.at, 0); assert.equal(f1.period, 312 * 63);
  assert.deepEqual(f1.writes, [[0, 0x18, 0x0f], [0, 0x05, 0x11], [0, 0x06, 0xf0], [0, 0x00, 1], [0, 0x01, 0x1c]], 'init, then the first play');
  const f2 = p.next(), f3 = p.next(), f4 = p.next();
  assert.equal(f2.at, 19656); assert.equal(f4.at, 3 * 19656);
  assert.deepEqual(f3.writes, [[0, 0, 3], [0, 1, 0x1c]]);
  assert.deepEqual(f4.writes, [[0, 0, 4], [0, 1, 0x1c], [0, 4, 0x40], [0, 4, 0x41]]);
  const n = createPlayer(playTune({ flags: 2 << 2 }));
  assert.equal(n.clock, 1022727); assert.equal(n.next().period, 263 * 65);
  // the speed bit: the play rate is CIA 1's timer A, as init sets it ($DC04 / $DC05 = 2663: 100 Hz)
  const cia = [0xa9, 0x63, 0x8d, 0x04, 0xdc, 0xa9, 0x26, 0x8d, 0x05, 0xdc, 0x60];
  const c = createPlayer(parseSid(sidFile({ init: 0x1000, play: 0x1020, speed: 1, code: [...cia, ...new Array(0x15).fill(0xea), 0x60] })));
  assert.equal(c.mode, 'CIA timer');
  assert.equal(c.next().period, 0x2664);
  assert.ok(Math.abs(c.rate - 100.25) < 0.01);
});

test('sid player: an RSID tune runs on its interrupts (init returns; each interrupt is a frame)', () => {
  const p = createPlayer(parseSid(sidFile({ type: 'RSID', code: IRQ_CODE })));
  assert.equal(p.mode, 'interrupts');
  const frames = Array.from({ length: 30 }, () => p.next());
  const pitches = frames.flatMap((f) => f.writes.filter(([, r]) => r === 0).map(([, , v]) => v));
  assert.deepEqual(pitches, Array.from({ length: 30 }, (_, i) => i + 1), 'one interrupt a frame, each one counted');
  // the KERNAL's timer: 4025 + 1 cycles, about 60 Hz on a PAL C64
  for (const f of frames.slice(2)) assert.ok(Math.abs(f.period - 0x4026) < 64, `period ${f.period}`);
  assert.equal(frames[29].at + frames[29].period, frames.reduce((s, f) => s + f.period, 0));
});

test('sid player: a handler that leaves by a jump into the KERNAL handler\'s middle (JMP $EA7B) ends the interrupt', () => {
  const code = IRQ_CODE.slice();
  code[26] = 0x7b; // JMP $EA7B, as tunes that skip the keyboard scan do
  const p = createPlayer(parseSid(sidFile({ type: 'RSID', code })));
  const pitches = Array.from({ length: 10 }, () => p.next()).flatMap((f) => f.writes.filter(([, r]) => r === 0).map(([, , v]) => v));
  assert.deepEqual(pitches, Array.from({ length: 10 }, (_, i) => i + 1));
});

// ------------------------------------------------------------------ the messages
test('asid: a frame is F0 2D cmd, 4 masks, 4 bit-7 bytes, the data in slot order (asid.cpp)', () => {
  assert.deepEqual(A.startMsg(), [0xf0, 0x2d, 0x4c, 0xf7]);
  assert.deepEqual(A.stopMsg(), [0xf0, 0x2d, 0x4d, 0xf7]);
  const msg = A.frameMsg(A.SID1, new Map([[0, 0x12], [5, 0xf0], [21, 0x1f], [22, 0x41], [25, 0x40]]));
  assert.deepEqual(msg, [0xf0, 0x2d, 0x4e, 0x21, 0x00, 0x00, 0x13, 0x20, 0x00, 0x00, 0x00, 0x12, 0x70, 0x1f, 0x41, 0x40, 0xf7]);
  assert.deepEqual(A.readFrame(msg), { cmd: 0x4e, writes: [[0, 0x00, 0x12], [5, 0x06, 0xf0], [21, 0x18, 0x1f], [22, 0x04, 0x41], [25, 0x04, 0x40]] });
  assert.equal(A.frameMsg(A.SID2, new Map()).length, 12, 'an empty frame still has its masks (size 9 or more)');
  assert.equal(A.readFrame([0xf0, 0x2d, 0x4e, 0, 0, 0, 0, 0, 0, 0xf7]), null, 'too short: the firmware drops it');
  assert.equal(A.SLOT_REGS.length, 28);
  assert.deepEqual(A.SLOT_REGS.slice(22), [0x04, 0x0b, 0x12, 0x04, 0x0b, 0x12]);
  assert.equal(A.describeAsid(msg), 'ASID SID 1 registers (5)');
  assert.equal(A.describeAsid(A.stopMsg()), 'ASID Stop');
  assert.equal(def.describe(A.startMsg()), 'ASID Start');
  assert.deepEqual(A.MESSAGES.map(([c]) => c), [0x4c, 0x4d, 0x4e, 0x4f, 0x50, 0x51, 0x60]);
});

test('asid: frames from a recorded register stream: everything first, then the changes, a retrigger in two slots', () => {
  const p = createPlayer(playTune());
  const enc = new A.AsidEncoder();
  const msgs = [];
  for (let i = 0; i < 8; i++) {
    for (const [c, r, v] of p.next().writes) enc.write(c, r, v);
    const s = enc.flush(0);
    msgs.push(s ? A.frameMsg(A.SID1, s) : null);
  }
  // the first: every register but the cutoff's low bits (15), the control registers once
  assert.deepEqual(msgs[0], [0xf0, 0x2d, 0x4e, 0x7f, 0x7f, 0x6f, 0x0f, 0x20, 0x00, 0x00, 0x00,
    0x01, 0x1c, 0, 0, 0x11, 0x70, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x0f, 0, 0, 0, 0xf7]);
  assert.deepEqual(msgs[1], [0xf0, 0x2d, 0x4e, 0x01, 0, 0, 0, 0, 0, 0, 0, 0x02, 0xf7], 'only pitch low changed');
  assert.deepEqual(msgs[3], [0xf0, 0x2d, 0x4e, 0x01, 0, 0, 0x12, 0, 0, 0, 0, 0x04, 0x40, 0x41, 0xf7], 'gate off in slot 22, on again in slot 25');
  assert.deepEqual(msgs[7], [0xf0, 0x2d, 0x4e, 0x01, 0, 0, 0x12, 0, 0, 0, 0, 0x08, 0x40, 0x41, 0xf7]);
  // the unit's side: the registers as the frames leave them equal the tune's
  const unit = new Array(25).fill(0);
  for (const m of msgs.filter(Boolean)) for (const [, r, v] of A.readFrame(m).writes) unit[r] = v;
  const tune = Array.from(enc.regs[0]); tune[0x15] = 0;
  assert.deepEqual(unit, tune);
  // the same value again, a third chip, a register past 18: nothing to send
  enc.write(0, 0x00, 8); enc.write(2, 0x00, 1); enc.write(0, 0x1b, 5);
  assert.equal(enc.flush(0), null);
});

test('asid: control writes in one frame: the first and the last change go, an unchanged gate goes nowhere', () => {
  const enc = new A.AsidEncoder();
  enc.flush(0);
  const ctl = (...vals) => { vals.forEach((v) => enc.write(0, 0x0b, v)); const s = enc.flush(0); return s ? [s.get(23), s.get(26)] : null; };
  assert.deepEqual(ctl(0x41), [0x41, undefined]);
  assert.deepEqual(ctl(0x40, 0x41), [0x40, 0x41]);
  assert.equal(ctl(0x41, 0x41), null);
  assert.deepEqual(ctl(0x40, 0x20, 0x21), [0x40, 0x21], 'three changes: the first and the last');
  assert.deepEqual(ctl(0x20, 0x21), [0x20, 0x21]);
  assert.deepEqual(ctl(0x20, 0x21, 0x20), [0x21, 0x20], 'first equal to last: the last two');
});

// ------------------------------------------------------------------ the remix
test('asid remix: the control register as runControl leaves it', () => {
  const v = A.voiceRemix();
  assert.equal(A.remixControl(v, 0x41), 0x41);
  assert.equal(A.remixControl({ ...v, mute: true }, 0x41), 0);
  assert.equal(A.remixControl({ ...v, wave: 'SAW' }, 0x41), 0x21, 'pulse replaced by saw, the gate kept');
  assert.equal(A.remixControl({ ...v, wave: 'RTS' }, 0x11), 0x71);
  assert.equal(A.remixControl({ ...v, wave: 'NOISE_ONLY' }, 0x41), 0x01, 'noise only: pulse, triangle and saw off');
  assert.equal(A.remixControl({ ...v, wave: 'SAW' }, 0x81), 0x81, 'noise alone passes');
  assert.equal(A.remixControl({ ...v, wave: 'TRI' }, 0xc1), 0x91, 'noise kept beside the override');
  assert.equal(A.remixControl({ ...v, wave: 'SAW' }, 0x08), 0x08, 'no waveform: left alone');
  assert.equal(A.remixControl({ ...v, sync: 'on', ring: 'off' }, 0x15), 0x13);
  assert.equal(A.remixControl({ ...v, sync: 'off', ring: 'on' }, 0x13), 0x15);
  assert.deepEqual(A.WAVES.map(([k]) => k), ['tune', 'RECT', 'TRI', 'SAW', 'RT', 'TS', 'RS', 'RTS', 'NOISE_ONLY']);
});

test('asid remix: the filter route (17) and the filter type (18) as the firmware sets them', () => {
  const c = A.chipRemix();
  c.voices[0].filter = 'on'; c.voices[2].filter = 'off';
  assert.equal(A.remixRoute(c, 0xf4), 0xf1, 'resonance kept, voice 1 in, voice 3 out');
  assert.equal(A.remixFilterMode(c, 0x9f), 0x9f, 'as the tune');
  const typed = (m, val) => A.remixFilterMode({ ...c, filterMode: m }, val);
  assert.equal(typed(0, 0x2f), 0x1f, 'LP');
  assert.equal(typed(2, 0x8a), 0xca, 'HP, 3 OFF and the volume kept');
  assert.equal(typed(3, 0x0f), 0x5f, 'LP + HP (notch)');
  assert.equal(typed(4, 0x7f), 0x0f, 'off');
  assert.equal(typed(7, 0x00), 0x70, 'LP + BP + HP');
  assert.deepEqual(A.FILTER_CHOICES.map(([, l]) => l), ['As the tune', 'LP', 'LP+BP', 'BP', 'BP+HP', 'HP', 'LP+HP (notch)', 'LP+BP+HP', 'Off'], 'the FILTER MODE button\'s order');
  assert.equal(A.isRemixed(A.chipRemix()), false);
  assert.equal(A.isRemixed(c), true);
});

test('asid remix: changes reach the next frame without a tune write; clean plays the tune with the remix kept', () => {
  const remix = A.newRemix();
  const enc = new A.AsidEncoder({ remix });
  enc.write(0, 0x04, 0x41); enc.write(0, 0x17, 0xf0); enc.write(0, 0x18, 0x1f);
  enc.flush(0);
  remix.chips[0].voices[0].mute = true;
  remix.chips[0].voices[1].filter = 'on';
  remix.chips[0].filterMode = 2;
  const s = enc.flush(0);
  assert.deepEqual([...s], [[20, 0xf2], [21, 0x4f], [22, 0x00]]);
  enc.write(0, 0x04, 0x40); enc.write(0, 0x04, 0x41);
  assert.equal(enc.flush(0), null, 'a muted voice\'s retrigger sends nothing');
  remix.clean = true;
  assert.deepEqual([...enc.flush(0)], [[20, 0xf0], [21, 0x1f], [22, 0x41]]);
  assert.equal(remix.chips[0].voices[0].mute, true, 'kept for when clean is off');
});

test('asid: an NTSC tune\'s pitches scaled for the unit (a PAL tuning), an octave down above the top', () => {
  assert.equal(A.scalePitch(0x1000, A.NTSC_SCALE), Math.round(0x1000 * 1022727 / 985248));
  assert.equal(A.scalePitch(0xffff, A.NTSC_SCALE), Math.round(0xffff * 1022727 / 985248) >> 1);
  const enc = new A.AsidEncoder({ pitchScale: A.NTSC_SCALE });
  enc.write(0, 0x07, 0x00); enc.write(0, 0x08, 0x10);
  const s = enc.flush(0);
  const p = (s.get(7) << 8) | s.get(6);
  assert.equal(p, A.scalePitch(0x1000, A.NTSC_SCALE));
});

// ------------------------------------------------------------------ which chip, the stream
test('asid routes: SID 1 only keeps SID 2 silent and its copy off; SID 2 only; both, with every register again at 2 s', () => {
  const r1 = A.routeOf('sid1', false);
  assert.deepEqual(r1.targets, [[0, 0x4e]]);
  assert.deepEqual(r1.prime, [A.frameMsg(0x50, new Map()), A.frameMsg(0x50, A.silence())]);
  assert.ok(r1.keepalive);
  const r2 = A.routeOf('sid2', false);
  assert.deepEqual(r2.targets, [[0, 0x50]]);
  assert.deepEqual(r2.prime.map((m) => m[2]), [0x50, 0x50, 0x4e]);
  assert.deepEqual(A.readFrame(r2.prime[2]).writes, [[22, 4, 0], [23, 0x0b, 0], [24, 0x12, 0]]);
  assert.deepEqual(A.routeOf('both', false), { targets: [[0, 0x4e]], prime: [], keepalive: false, resend: true });
  assert.deepEqual(A.routeOf('both', true).targets, [[0, 0x4e], [1, 0x50]]);
});

/** A tune played through the stream with a fake clock: [[at, bytes]...] and the stream. */
function stream(opts = {}, ms = 5000, tune = playTune()) {
  let now = 0;
  const out = [];
  const st = new A.AsidStream({ player: createPlayer(tune), now: () => now, send: (b, at) => out.push([at, b]), ...opts });
  st.start();
  const ahead = [];
  while (now < ms) {
    now += 25; st.pump();
    ahead.push(st.next - now);
  }
  st.stop();
  return { out, st, ahead };
}

test('asid stream: Start first, frames on their times (50 Hz), within the look-ahead, Stop after the last', () => {
  const { out, st, ahead } = stream({ lookahead: () => 200 });
  assert.deepEqual(out[0][1], A.startMsg());
  assert.deepEqual(out[out.length - 1][1], A.stopMsg());
  for (let i = 1; i < out.length; i++) assert.ok(out[i][0] >= out[i - 1][0], 'in time order');
  assert.ok(Math.max(...ahead) <= 200 + 20 + 25, 'scheduled no further than the look-ahead and a frame');
  const frames = out.filter(([, m]) => m[2] === 0x4e);
  assert.equal(frames.length, st.frames, 'a frame each call: the pitch changes every time');
  const gap = frames[11][0] - frames[10][0];
  assert.ok(Math.abs(gap - (19656 * 1000) / 985248) < 0.01, `${gap} ms`);
  assert.ok(st.rate(out[out.length - 2][0]) > 0);
});

test('asid stream: a full line merges frames (the changes go with the next one), and the unit still ends equal', () => {
  const { out, st } = stream({ bytesPerMs: 0.4 }, 3000);
  assert.ok(st.merged > 10, `${st.merged} merged`);
  const unit = new Array(25).fill(0);
  for (const [, m] of out) { const f = A.readFrame(m); if (f) for (const [, r, v] of f.writes) unit[r] = v; }
  // what a merge held back goes with the next frame: nothing is lost
  for (const [, r, v] of A.readFrame(A.frameMsg(0x4e, st.enc.flush(0) || new Map())).writes) unit[r] = v;
  const want = st.enc.wanted(0); want[0x15] = 0;
  assert.deepEqual(unit, want);
  // never more than the line carries
  for (let i = 1; i < out.length; i++) assert.ok(out[i][0] >= out[i - 1][0] + out[i - 1][1].length / 0.4 - 1e-9);
});

test('asid stream: SID 1 only sends an empty SID 2 frame at least once a second; both re-sends everything at 2.1 s', () => {
  const one = stream({ route: 'sid1' }, 5000);
  const t50 = one.out.filter(([, m]) => m[2] === 0x50).map(([at]) => at);
  assert.ok(t50.length >= 6);
  for (let i = 2; i < t50.length; i++) assert.ok(t50[i] - t50[i - 1] <= 1000 + 21, `${t50[i] - t50[i - 1]} ms`);
  const both = stream({ route: 'both' }, 3000);
  const sizes = both.out.filter(([, m]) => m[2] === 0x4e).map(([at, m]) => [at - both.st.t0, A.readFrame(m).writes.length]);
  const big = sizes.filter(([, n]) => n >= 20).map(([at]) => Math.round(at));
  assert.equal(big.length, 2, 'the first frame and the one after 2.1 s');
  assert.ok(big[1] >= 2100 && big[1] < 2100 + 21);
  // switching while it plays: the new route's first messages, then every register
  let now = 0;
  const out = [];
  const st = new A.AsidStream({ player: createPlayer(playTune()), now: () => now, send: (b, at) => out.push([at, b]) });
  st.start(); now += 500; st.pump();
  const n = out.length;
  st.setRoute('sid2'); now += 100; st.pump();
  assert.deepEqual(out.slice(n, n + 3).map(([, m]) => m[2]), [0x50, 0x50, 0x4e]);
  assert.ok(A.readFrame(out[n + 3][1]).writes.length >= 20 && out[n + 3][1][2] === 0x50);
});

test('asid stream: a two-SID tune: its second chip on SID 2 (50) with the keep-alive; an error stops it', () => {
  // play also puts the count into the second SID's ($D420) pitch low, instead of 1C into the first's pitch high
  const code = [...PLAY_CODE]; code.splice(27, 5, 0xa5, 0xfb, 0x8d, 0x20, 0xd4);
  const two = parseSid(sidFile({ version: 3, sid2: 0x42, play: 0x1014, code }));
  const { out } = stream({ twoSids: true }, 1000, two);
  const pitch = (cmd) => out.filter(([, m]) => m[2] === cmd).map(([, m]) => A.readFrame(m).writes.find(([s]) => s === 0)?.[2]).filter((v) => v !== undefined);
  assert.deepEqual(pitch(0x4e).slice(0, 5), [1, 2, 3, 4, 5]);
  assert.deepEqual(pitch(0x50).slice(0, 5), [1, 2, 3, 4, 5]);
  let now = 0;
  const sent = [];
  const errs = [];
  const st = new A.AsidStream({ player: { clock: 985248, next() { throw new Error('The tune stopped the 6510 (a JAM opcode).'); } }, now: () => now, send: (b, at) => sent.push(b), onError: (e) => errs.push(e.message) });
  st.start();
  assert.equal(st.running, false);
  assert.deepEqual(sent[sent.length - 1], A.stopMsg());
  assert.match(errs[0], /JAM/);
});

// ------------------------------------------------------------------ tunes made for two or three SIDs
/**
 * A recorded register stream of a tune made for `chips` SIDs, 50 Hz: [[chip, reg, value]...] a frame. Chip 0 plays a
 * pulse melody (its pitch every frame, a retrigger every 8th), chip 1 a saw bass (its pitch every 4th frame, then
 * nothing at all from 2 s to 5 s), chip 2 a triangle line (every 2nd frame).
 */
function recorded(chips, frames) {
  const out = [];
  for (let i = 0; i < frames; i++) {
    const w = [];
    if (i === 0) {
      w.push([0, 0x18, 0x0f], [0, 0x05, 0x09], [0, 0x06, 0x00], [0, 0x02, 0x00], [0, 0x03, 0x08], [0, 0x04, 0x41]);
      w.push([1, 0x18, 0x0f], [1, 0x05, 0x00], [1, 0x06, 0xf0], [1, 0x04, 0x21]);
      if (chips > 2) w.push([2, 0x18, 0x0f], [2, 0x05, 0x22], [2, 0x06, 0x80], [2, 0x04, 0x11]);
    }
    w.push([0, 0x00, (i * 7) & 0xff], [0, 0x01, 0x20 + (i % 16)]);
    if (i % 8 === 7) w.push([0, 0x04, 0x40], [0, 0x04, 0x41]);
    if (i % 4 === 0 && (i < 100 || i >= 250)) w.push([1, 0x00, 0x80], [1, 0x01, 0x04 + ((i / 4) % 4)]);
    if (chips > 2 && i % 2 === 0) w.push([2, 0x00, 0x40], [2, 0x01, 0x30 + ((i / 2) % 8)]);
    out.push(w);
  }
  return out;
}
/** A player that plays back a recorded stream (then silence: no writes). */
const replay = (frames) => {
  let i = 0;
  return { clock: 985248, mode: 'vertical blank', rate: 50.1, next() { const at = i * 19656; return { at, period: 19656, writes: frames[i++] || [] }; } };
};
/**
 * The unit's side as asid.cpp handles the messages in order: 4E on SID 1, and on SID 2 too while it copies (from the
 * first frame on, and again once no 50 / 51 / 60 came for 2 s); 50 on SID 2.
 */
function unitSide(out) {
  const regs = [new Array(25).fill(0), new Array(25).fill(0)];
  let copy = true, timer = 2000, copiedLate = 0, seen50 = false;
  for (const [at, m] of out) {
    if (m[1] !== 0x2d) continue;
    if (m[2] > 0x4f) { copy = false; timer = at + 2000; seen50 = true; } else if (at >= timer) { copy = true; timer = at + 2000; }
    const f = A.readFrame(m);
    if (!f) continue;
    const to = f.cmd === 0x4e ? (copy ? [0, 1] : [0]) : [1];
    if (f.cmd === 0x4e && copy && seen50) copiedLate++;
    for (const c of to) for (const [, r, v] of f.writes) regs[c][r] = v;
  }
  return { regs, copiedLate };
}
/** What the unit should hold for a chip of the tune: the encoder's registers (15 never goes). */
const held = (st, chip) => { const w = st.enc.wanted(chip); w[0x15] = 0; return w; };

test('asid routes: tunes made for two or three SIDs: two of their chips, each on one of the unit\'s', () => {
  assert.equal(A.chipsOf(playTune()), 1);
  assert.equal(A.chipsOf(parseSid(sidFile({ version: 3, sid2: 0x42, play: 0x1014, code: PLAY_CODE }))), 2);
  assert.equal(A.chipsOf({ sid2: 0xd420, sid3: 0xd440 }), 3);
  assert.deepEqual(A.routesFor(1).map(([k]) => k), ['both', 'sid1', 'sid2']);
  assert.deepEqual(A.routesFor(2).map(([k, l]) => [k, l]), [['0+1', 'SID 1 + SID 2'], ['0+-', 'Its SID 1 only'], ['-+1', 'Its SID 2 only']]);
  assert.deepEqual(A.routesFor(3).map(([k, l]) => [k, l]), [['0+1', 'SID 1 + SID 2'], ['0+2', 'SID 1 + SID 3'], ['1+2', 'SID 2 + SID 3']]);
  assert.deepEqual([1, 2, 3].map(A.defaultRoute), ['both', '0+1', '0+1']);
  assert.deepEqual(A.routeOf('0+1', 2), { targets: [[0, 0x4e], [1, 0x50]], prime: [], keepalive: true, resend: false });
  assert.deepEqual(A.routeOf('0+2', 3).targets, [[0, 0x4e], [2, 0x50]]);
  assert.deepEqual(A.routeOf('1+2', 3).targets, [[1, 0x4e], [2, 0x50]]);
  const only1 = A.routeOf('0+-', 2);
  assert.deepEqual([only1.targets, only1.prime, only1.keepalive], [[[0, 0x4e]], [A.frameMsg(0x50, new Map()), A.frameMsg(0x50, A.silence())], true]);
  const only2 = A.routeOf('-+1', 2);
  assert.deepEqual([only2.targets, only2.prime.map((m) => m[2]), only2.keepalive], [[[1, 0x50]], [0x50, 0x50, 0x4e], false]);
  assert.deepEqual(A.routeOf('both', 3).targets, [[0, 0x4e], [1, 0x50]], 'a one-SID choice on a multi-SID tune: its first two');
});

test('asid stream: a recorded 2SID register stream: its SID 1 as 4E, its SID 2 as 50, the unit\'s copy kept off (an idle SID 2 too)', () => {
  let now = 0;
  const out = [];
  const st = new A.AsidStream({ player: replay(recorded(2, 400)), chips: 2, route: '0+1', now: () => now, send: (b, at) => out.push([at, b]) });
  st.start();
  while (now < 8000) { now += 25; st.pump(); }
  st.stop();
  const msgs = out.map(([, m]) => m);
  // the first frames, byte for byte: everything each chip holds (15 never), the parts apart
  const first4e = msgs.find((m) => m[2] === 0x4e), first50 = msgs.find((m) => m[2] === 0x50);
  assert.deepEqual(first4e, [0xf0, 0x2d, 0x4e, 0x7f, 0x7f, 0x6f, 0x0f, 0, 0, 0, 0, 0x00, 0x20, 0x00, 0x08, 0x09, 0x00,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x0f, 0x41, 0, 0, 0xf7]);
  // (80 and F0: their bit 7 in the first bit-7 byte, slots 0 and 5)
  assert.deepEqual(first50, [0xf0, 0x2d, 0x50, 0x7f, 0x7f, 0x6f, 0x0f, 0x21, 0, 0, 0, 0x00, 0x04, 0, 0, 0x00, 0x70,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x0f, 0x21, 0, 0, 0xf7]);
  assert.equal(msgs.indexOf(first50), msgs.indexOf(first4e) + 1, 'SID 2\'s frame right after SID 1\'s: the copy ends at once');
  // later frames: only what changed, each chip its own
  const pitches = (cmd) => msgs.filter((m) => m[2] === cmd).map((m) => A.readFrame(m).writes.find(([s]) => s === 1)?.[2]).filter((v) => v !== undefined);
  assert.deepEqual(pitches(0x4e).slice(0, 6), [0x20, 0x21, 0x22, 0x23, 0x24, 0x25]);
  assert.deepEqual(pitches(0x50).slice(0, 4), [0x04, 0x05, 0x06, 0x07]);
  // SID 2 idle from 2 s to 5 s: empty 50s keep the unit from copying SID 1 over it
  const t50 = out.filter(([, m]) => m[2] === 0x50).map(([at]) => at - st.t0);
  for (let i = 1; i < t50.length; i++) assert.ok(t50[i] - t50[i - 1] <= 1000 + 21, `${t50[i] - t50[i - 1]} ms between 50s`);
  const { regs, copiedLate } = unitSide(out);
  assert.equal(copiedLate, 0, 'SID 1 never copied over SID 2 once it played');
  assert.deepEqual(regs[0], held(st, 0));
  assert.deepEqual(regs[1], held(st, 1));
  assert.notDeepEqual(regs[0], regs[1]);
  // the same stream with its SID 2 alone: SID 1 silenced first, then 50s only
  now = 0; out.length = 0;
  const two = new A.AsidStream({ player: replay(recorded(2, 200)), chips: 2, route: '-+1', now: () => now, send: (b, at) => out.push([at, b]) });
  two.start();
  while (now < 3000) { now += 25; two.pump(); }
  const cmds = out.map(([, m]) => m[2]);
  assert.deepEqual(cmds.slice(0, 4), [0x4c, 0x50, 0x50, 0x4e]);
  assert.ok(cmds.slice(4).every((c) => c === 0x50));
  const side = unitSide(out);
  assert.deepEqual(side.regs[1], held(two, 1));
  assert.deepEqual([side.regs[0][4], side.regs[0][0x0b], side.regs[0][0x12]], [0, 0, 0], 'SID 1 silent');
});

test('asid stream: a 3SID tune: the two chips picked play, the third is left out (and its writes not kept)', () => {
  let now = 0;
  const out = [];
  const st = new A.AsidStream({ player: replay(recorded(3, 300)), chips: 3, route: '0+2', now: () => now, send: (b, at) => out.push([at, b]) });
  st.start();
  while (now < 3000) { now += 25; st.pump(); }
  const { regs } = unitSide(out);
  assert.deepEqual(regs[0], held(st, 0));
  assert.deepEqual(regs[1], held(st, 2), 'the tune\'s SID 3 on the unit\'s SID 2');
  assert.equal(regs[1][0x04], 0x11, 'its triangle, not SID 2\'s saw');
  assert.deepEqual(st.enc.writes[1], [[], [], []], 'the chip left out keeps no writes');
  // switched while playing: its SID 2 and SID 3, every register again
  const n = out.length;
  st.setRoute('1+2'); now += 100; st.pump();
  const next = out.slice(n).map(([, m]) => A.readFrame(m)).filter(Boolean);
  assert.ok(next[0].cmd === 0x4e && next[0].writes.length >= 20);
  st.stop();
  const after = unitSide(out);
  assert.deepEqual(after.regs[0], held(st, 1));
  assert.deepEqual(after.regs[1], held(st, 2));
});

// ------------------------------------------------------------------ the unit's knobs
// midi.cpp HandleControlChange: CC n moves pot mapping[n] (59 becomes 32); the Pot numbers from ui_pots.h
const MAPPING = [-1, -1, 4, 6, 14, 1, 5, 15, 13, 16, 24, 26, 17, 27, 22, 25, 23, 20, 30, 21, 31, 19, 29, 18, 28, 3, 11, 12, 10, 9, 36, 2, 8, 0, 7, 41, 32];
const POT = { PW: [4, 24, 30], TUNE: [6, 26, 21], FINE: [14, 17, 31], ATTACK: [5, 22, 29], DECAY: [15, 25, 18], SUSTAIN: [13, 23, 28], RELEASE: [16, 20, 3], CUTOFF: 8, RESONANCE: 0 };
test('asid knobs: their CCs reach the firmware\'s pots (midi.cpp, ui_pots.h)', () => {
  const pot = (cc) => MAPPING[cc === 59 ? 32 : cc];
  const want = { width: POT.PW, tune: POT.TUNE, fine: POT.FINE, attack: POT.ATTACK, decay: POT.DECAY, sustain: POT.SUSTAIN, release: POT.RELEASE };
  for (const k of A.VOICE_KNOBS) assert.deepEqual(k.cc.map(pot), want[k.key], k.key);
  assert.equal(pot(A.CHIP_KNOBS[0].cc), POT.CUTOFF);
  assert.equal(pot(A.CHIP_KNOBS[1].cc), POT.RESONANCE);
  assert.deepEqual(A.knobCC(2, 59, 200), [0xb2, 59, 0x48]);
});

test('asid knobs: the firmware\'s readings (asid.h macros, movedPotAsid)', () => {
  assert.equal(A.potOf(127), 1016);
  assert.equal(A.widthOf(0), 30); assert.equal(A.widthOf(64), 1024); assert.equal(A.widthOf(127), 2032);
  assert.deepEqual([0, 2, 3, 42, 43, 85, 86, 125, 126, 127].map(A.octaveOf), [-2, -2, -1, -1, 0, 0, 1, 1, 2, 2]);
  assert.equal(A.fineOf(62), 1009); assert.equal(A.fineOf(0), 978); assert.equal(A.fineOf(127), 1041);
  assert.deepEqual([A.cents(978), A.cents(1009), A.cents(1041)], [-54, 0, 54]);
  assert.deepEqual([0, 64, 127].map(A.loresOf), [-16, 0, 15]);
  assert.equal(A.cutoffOf(64), 256);
  const k = Object.fromEntries([...A.VOICE_KNOBS, ...A.CHIP_KNOBS].map((x) => [x.key, x]));
  assert.equal(k.width.format(64), '25.0%');
  assert.equal(k.tune.format(64), '0'); assert.equal(k.tune.format(0), '-2 oct'); assert.equal(k.tune.format(106), '+1 oct');
  assert.equal(k.fine.format(62), '0 ct'); assert.equal(k.fine.format(127), '+54 ct');
  assert.equal(k.attack.format(0), '-16');
  assert.equal(k.cutoff.format(64, 'FO'), '0'); assert.equal(k.cutoff.format(127, 'FO'), '+252'); assert.equal(k.cutoff.format(0, 'FO'), '-256');
  assert.equal(k.cutoff.format(64, 'FS'), '100%'); assert.equal(k.cutoff.format(127, 'FS'), '198%');
  const c = A.centreKnobs();
  assert.equal(c.fine0, 62); assert.equal(c.attack2, 64); assert.equal(c.cutoff, 64); assert.equal(c.width0, 64);
});

test('asid: the device has the ASID player page', () => {
  const page = def.pages.find((p) => p.key === 'asid');
  assert.ok(page); assert.equal(page.label, 'ASID player');
  assert.equal(typeof page.view, 'function');
});

// ------------------------------------------------------------------ the page
/** The "Plays on" choices shown in the transport row. */
const playsOn = (root) => root.findAll((e) => e.className.includes('transport'))[0].findAll((e) => e.tagName === 'OPTION').map((o) => o.textContent);

test('asid page: a loaded tune plays (Start, frames, the knobs as the page has them), mute reaches the next frames, Stop goes last', async () => {
  const { installFakeDom, settle, byText } = await import('./helpers/fakedom.js');
  const { Emitter } = await import('../js/core/emitter.js');
  const restore = installFakeDom();
  const g = new Emitter();
  let view = null;
  try {
    const { asidView } = await import('../js/devices/defs/twisted-electrons-therapsid-asid-page.js');
    const sent = [];
    Object.assign(g, { connected: true, channel: 0, client: { sendAt: (b, at) => sent.push([Array.from(b), at]) }, transport: { on: () => () => {} } });
    const root = document.createElement('div');
    view = asidView(root, g);
    const s = g.asidSession;
    assert.ok(byText(root, 'button', 'Play').disabled, 'nothing to play yet');
    s.tunes.push({ file: 'test.sid', tune: playTune() });
    s.index = 0; s.song = 1;
    s.knobs.attack0 = 80;
    s.changed();
    assert.match(root.textContent, /PSID v2 · PAL · 1 SID/);
    assert.deepEqual(playsOn(root), ['Both SIDs', 'SID 1 only', 'SID 2 only'], 'Plays on, in the transport');
    byText(root, 'button', 'Play').click();
    assert.ok(s.stream?.running);
    assert.deepEqual(sent[0][0], A.startMsg());
    const first = sent.find(([m]) => m[2] === 0x4e);
    const cc = sent.find(([m]) => m[0] === 0xb0);
    assert.deepEqual(cc[0], [0xb0, 6, 80], 'voice 1 attack as the page has it');
    assert.ok(cc[1] > first[1], 'after the first frame (before it the unit is not in ASID mode)');
    assert.equal(sent.filter(([m]) => m[0] === 0xb0).length, 1, 'knobs at their centre are not sent');
    const ctl = (from) => sent.slice(from).filter(([m]) => m[2] === 0x4e).flatMap(([m]) => A.readFrame(m).writes.filter(([sl]) => sl === 22 || sl === 25).map(([, , v]) => v));
    assert.ok(ctl(0).includes(0x41));
    const n = sent.length;
    root.findAll((e) => e.tagName === 'BUTTON' && e.textContent === 'Off')[0].click(); // voice 1 Mute
    assert.equal(s.remix.chips[0].voices[0].mute, true);
    await settle(12);
    assert.ok(sent.length > n, 'more frames went');
    assert.deepEqual([...new Set(ctl(n))], [0], 'muted: its control register 0 from the next frame on');
    // the knobs to their centre: every knob but Width, on the editor's channel
    const before = sent.length;
    byText(root, 'button', 'Knobs to centre').click();
    const ccs = sent.slice(before).filter(([m]) => m[0] === 0xb0).map(([m]) => m[1]);
    assert.deepEqual(ccs.sort((a, b) => a - b), [3, 4, 6, 7, 8, 9, 11, 12, 14, 15, 16, 17, 19, 20, 22, 23, 24, 25, 33, 59]);
    byText(root, 'button', 'Stop').click();
    assert.equal(s.stream, null);
    const last = sent[sent.length - 1];
    assert.deepEqual(last[0], A.stopMsg());
    assert.ok(sent.every(([, at]) => at <= last[1]), 'Stop after every frame already scheduled');
    // closing the device stops a playing tune
    byText(root, 'button', 'Play').click();
    assert.ok(s.stream?.running);
    g.emit('destroyed');
    assert.equal(s.stream, null);
    assert.deepEqual(sent[sent.length - 1][0], A.stopMsg());
  } finally { g.emit('destroyed'); view?.destroy(); restore(); }
});

test('asid page: a tune made for 2 or 3 SIDs: the count, Plays on for it, the 3-SID note, both chips sent; one-SID tunes keep their choice', async () => {
  const { installFakeDom, byText, change } = await import('./helpers/fakedom.js');
  const { Emitter } = await import('../js/core/emitter.js');
  const restore = installFakeDom();
  const g = new Emitter();
  let view = null;
  try {
    const { asidView } = await import('../js/devices/defs/twisted-electrons-therapsid-asid-page.js');
    const sent = [];
    Object.assign(g, { connected: true, channel: 0, client: { sendAt: (b, at) => sent.push([Array.from(b), at]) }, transport: { on: () => () => {} } });
    const root = document.createElement('div');
    view = asidView(root, g);
    const s = g.asidSession;
    const code = [...PLAY_CODE]; code.splice(27, 5, 0xa5, 0xfb, 0x8d, 0x20, 0xd4);
    s.tunes.push({ file: 'one.sid', tune: playTune() });
    s.tunes.push({ file: 'two.sid', tune: parseSid(sidFile({ version: 3, sid2: 0x42, play: 0x1014, code })) });
    s.tunes.push({ file: 'three.sid', tune: { ...parseSid(sidFile({ version: 4, sid2: 0x42, play: 0x1014, code })), sid3: 0xd440 } });
    // a one-SID tune: SID 1 only, kept when it comes back
    s.index = 0; s.changed();
    change(root.findAll((e) => e.className.includes('transport'))[0].findAll((e) => e.tagName === 'SELECT')[0], 'sid1');
    assert.equal(s.routes[1], 'sid1');
    s.index = 1; s.changed();
    assert.match(root.textContent, /2 SIDs \(D400, D420\)/);
    assert.deepEqual(playsOn(root), ['SID 1 + SID 2', 'Its SID 1 only', 'Its SID 2 only']);
    assert.ok(!/Made for 3 SIDs/.test(root.textContent));
    assert.deepEqual(root.findAll((e) => e.tagName === 'OPTION' && /^The tune's SID/.test(e.textContent)).map((o) => o.textContent), ['The tune\'s SID 1', 'The tune\'s SID 2'], 'the remix per chip of the tune');
    byText(root, 'button', 'Play').click();
    const pitch = (cmd) => sent.filter(([m]) => m[2] === cmd).map(([m]) => A.readFrame(m).writes.find(([sl]) => sl === 0)?.[2]).filter((v) => v !== undefined);
    assert.deepEqual(pitch(0x4e).slice(0, 3), [1, 2, 3]);
    assert.deepEqual(pitch(0x50).slice(0, 3), [1, 2, 3], 'its SID 2 on the unit\'s SID 2');
    byText(root, 'button', 'Stop').click();
    s.index = 2; s.changed();
    assert.match(root.textContent, /3 SIDs \(D400, D420, D440\)/);
    assert.match(root.textContent, /Made for 3 SIDs: the unit has 2, so one is left out/);
    assert.deepEqual(playsOn(root), ['SID 1 + SID 2', 'SID 1 + SID 3', 'SID 2 + SID 3']);
    s.index = 0; s.changed();
    assert.equal(root.findAll((e) => e.className.includes('transport'))[0].findAll((e) => e.tagName === 'SELECT')[0].value, 'sid1', 'the one-SID choice kept');
  } finally { g.emit('destroyed'); view?.destroy(); restore(); }
});
