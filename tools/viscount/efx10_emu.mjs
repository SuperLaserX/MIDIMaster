// The Viscount EFX-10 v1.02 board as its own code addresses it, for the 8031 emulator of the Alesis work
// (tools/alesis/emu: cpu.mjs, board.mjs, emu.mjs). Addresses from the image (re/fx/viscount-efx10/fw/, listing
// re/fx/viscount-efx10/efx10.lst; the Python model tools/viscount/efx10_board.py is the same memory map):
//
//   crystal              20 MHz: timer 2 makes 31250 baud from RCAP2 FFECh (12 machine cycles a bit), so one machine
//                        cycle is 0.6 us and one MIDI byte 533 of them; timer 0 (mode 1, 3CB0h) is the 30 ms tick
//                        the main loop polls (05EA)
//   code                 the low 64 KB of the 128 KB EPROM; MOVX reads at 8000-FFFF read the high 64 KB (texts, page
//                        templates, ROM presets at D6A2), and so do MOVX reads at 0000-7FFF while P1.7 is low
//   RAM 0000-7FFF        battery backed (user presets 2000 + 40h n, buffers 3C00-3E7F, map 3F00, signature 3F80,
//                        settings 3FC0); MOVX writes at 8000 and up go to the DSP and the output latch E000
//   keys                 eight keys in a parallel-in shift register: P1.2 low loads it, P1.3 is the data (bit 7 first),
//                        each P1.1 pulse shifts (0B00); key n of the jump table 0C9A is bit 8 - n
//   encoder              the data wheel on INT0 (P3.2, falling edge) with its direction on P3.3 (0B88); INT1 is P3.3
//   LCD                  2 x 16, written serially through P3.4 / P3.5 (0A49, 0AD2); its text is kept in IRAM 80h-9Fh
//
// The DSP is not modelled (no sound): its registers take writes.
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

export const FILE = 're/fx/viscount-efx10/fw/viscount_efx10_v1_02.bin';
const P1 = 0x90 - 0x80, P3 = 0xb0 - 0x80, TCON = 0x88 - 0x80;

/** The LCD buffer as the generator reads it: two 16-character lines (IRAM 80h-9Fh). */
export function lcd(b, line = null) {
  const s = String.fromCharCode(...b.cpu.iram.subarray(0x80, 0xa0)).replace(/[^\x20-\x7e]/g, '▯');
  return line == null ? s : s.slice(16 * line, 16 * line + 16);
}

export const efx10 = {
  name: 'EFX-10 v1.02',
  file: FILE,
  check: (d) => d.length === 0x20000 && /INTERCONTINENTAL/.test(String.fromCharCode(...d.subarray(0x40, 0x80))) && /Version: 01\.02/.test(String.fromCharCode(...d.subarray(0x90, 0xb0))),
  code: (b, a) => b.image[a & 0xffff],
  ram: [],
  mainLoop: 0x09b4,
  bootCycles: 40e6,
  init(b) {
    b.cpu.strict = true;
    b.cpu.byteCycles = 533; // 20 MHz
    b.keys = 0; // pressed keys (bit 8 - n = key n)
    b.shift = 0; b.p1 = 0xff;
    b.enc = 0x0c; // P3.2 / P3.3 pin levels
    b.latch = {};
  },
  save: (b) => ({ keys: b.keys, enc: b.enc }),
  load(b, s) { b.keys = s.keys; b.enc = s.enc; b.shift = 0; b.p1 = 0xff; },
  xread(b, a) {
    if (a >= 0x8000 || !(b.cpu.sfr[P1] & 0x80)) return b.image[0x10000 + a];
    return b.xram[a];
  },
  xwrite(b, a, v) {
    // P1.7 selects the EPROM for reads only: the first power-up (034C) copies the factory user presets from the EPROM
    // into the RAM with P1.7 low
    if (a < 0x8000) b.xram[a] = v;
    else b.latch[a] = v;
    return true;
  },
  sfrRead(b, a, rmw) {
    if (rmw) return undefined;
    if (a === 0x90) return (b.cpu.sfr[P1] & ~0x08) | (((b.shift >> 7) & 1) << 3);
    if (a === 0xb0) return (b.cpu.sfr[P3] & ~0x0c) | b.enc;
    return undefined;
  },
  sfrWrite(b, a, v) {
    if (a !== 0x90) return;
    if (!(v & 0x04)) b.shift = b.keys; // P1.2 low: load
    else if (!(b.p1 & 0x02) && (v & 0x02)) b.shift = (b.shift << 1) & 0xff; // P1.1 rising: shift
    b.p1 = v;
  },
  text: (b) => lcd(b),
};

// ------------------------------------------------------------------ the front panel
const TICK = 50000; // the 30 ms main-loop tick in machine cycles

/** Run until the main loop (09B4) comes round with no key held. */
export function idle(b, max = 40e6) { return b.run(max, (c) => c.pc === 0x09b4); }
/** Press key n (1-8: the jump table 0C9A order) for `ticks` main-loop ticks, then release it. */
export function key(b, n, ticks = 3) {
  b.keys = 1 << (8 - n);
  b.run(ticks * TICK);
  b.keys = 0;
  b.run(3 * TICK);
  idle(b);
}
/** Turn the data wheel `steps` (positive = P3.3 high, as 0BCA counts up), one slow detent at a time. */
export function wheel(b, steps) {
  const c = b.cpu;
  for (let n = 0; n < Math.abs(steps); n++) {
    b.enc = steps > 0 ? 0x0c : 0x04; // P3.3 = direction, P3.2 high
    b.run(2000);
    b.enc &= ~0x04; // P3.2 falls: INT0 (edge triggered, IT0 set by 0154)
    if (c.sfr[TCON] & 0x01) c.sfr[TCON] |= 0x02;
    b.run(2000);
    b.enc |= 0x04;
    b.run(2 * TICK);
    idle(b);
  }
  b.enc = 0x0c;
}

export const EFX10_UNITS = { efx10 };
export const presentImage = (root) => existsSync(join(root, FILE));
export const readImage = (root) => new Uint8Array(readFileSync(join(root, FILE)));
