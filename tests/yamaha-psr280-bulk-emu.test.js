// The PSR-280's Bulk Dump against its own program in an emulator (tools/yamaha/psr280_emu.mjs), in both directions. Skipped without the image.
import test from 'node:test';
import assert from 'node:assert/strict';
import psr280 from '../js/devices/defs/yamaha-psr280.js';
import { build, complete, sets } from '../js/devices/defs/yamaha-psr280-bulk.js';
import { Psr280, haveRom } from '../tools/yamaha/psr280_emu.mjs';

const SONGS = [0x41c017, 0x42c596], REGS = [0x42c596, 0x42c69e], START = 0x627350, RETURN = 0x7ffffe;
/** Starts the send as the panel does: the program calls its own routine (BULKDUMP, then START/STOP). */
function start(u) {
  const c = u.cpu, k = { r: [...c.r], pc: c.pc, ccr: c.ccr, s: c.sleeping }; c.sleeping = false; c.ccr &= ~0x80; c.push32(RETURN); c.setL(0, ((c.getL(0) & 0xffffff00) | 0x7f) >>> 0); c.pc = START;
  for (let n = 0; c.pc !== RETURN; n++) { u.run(1); assert.ok(n < 3e6); } k.r.forEach((v, i) => { c.r[i] = v; }); c.pc = k.pc; c.ccr = k.ccr; c.sleeping = k.s;
}
const messages = (bytes) => { const out = []; let m = null; for (const b of bytes) { if (b >= 0xf8) continue; if (b === 0xf0) m = []; m?.push(b); if (b === 0xf7 && m) { out.push(Uint8Array.from(m)); m = null; } } return out; };

test('PSR-280: the unit sends its songs and registrations, and takes them back', haveRom('psr280') ? {} : { skip: 'no firmware image' }, () => {
  const u = new Psr280('psr280'), m = u.mem, at = ([a, b]) => m.slice(a, b), send = (list) => { for (const x of psr280.tidySend(list.filter((y) => psr280.skipOnSend(y) === null))) { u.midiIn.push(...x); u.ms(Math.ceil(x.length * 0.32) + 40); } u.ms(1500); };
  u.ms(9000); const factory = [at(SONGS), at(REGS)]; for (let i = SONGS[0] + 0x300; i < SONGS[1] - 16; i++) m[i] = (i * 37) & 255; // not its head and its end mark: with wrong ones the unit empties its songs
  for (let i = REGS[0] + 20; i < REGS[1] - 8; i++) if ((i - REGS[0]) % 16 !== 4) m[i] ^= 1; // byte 4 of each registration: the unit sets it to 0 when it receives
  const songs = at(SONGS), regs = at(REGS);
  u.midiOut = []; start(u); u.ms(38000); for (let i = 0; i < 20 && !complete(messages(u.midiOut)); i++) u.ms(1000); u.ms(8000); const dump = messages(u.midiOut); assert.ok(complete(dump)); assert.deepEqual(dump, build((kind, i) => (kind === 10 ? songs : regs)[i]), 'every byte as the editor reads it');
  assert.deepEqual([at(SONGS), at(REGS)], [songs, regs], 'a dump changes nothing'); m.set(factory[0], SONGS[0]); m.set(factory[1], REGS[0]);
  send(sets(dump).registrations); assert.deepEqual(at(REGS), regs, 'the registrations alone'); assert.deepEqual(at(SONGS), factory[0], 'the songs stay'); m.set(factory[1], REGS[0]);
  send(dump.slice(0, 30)); assert.deepEqual(at(SONGS), factory[0], 'a cut dump does not go out');
  send(dump); assert.deepEqual(at(SONGS), songs, 'the songs'); assert.deepEqual(at(REGS), regs, 'both'); const id = u.talk([0xf0, 0x7e, 0x7f, 6, 1, 0xf7], 700); assert.equal(id[1], 0x7e, 'and works on');
});
