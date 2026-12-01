// The Virus TI Snow's host OS run in the uPSD3212 emulator (board.mjs): the Snow image of the Virus TI Software Suite
// 5.1.7 (vti_snow.bin, its sections in re/virusti/fw/snow/, not in git: `python -I re/virusti/scripts/sections.py`),
// booted from reset to its main loop, then saved as a snapshot so every check starts from the same unit. exchange()
// plays MIDI bytes into the host's MIDI In (UART0) at MIDI speed and returns what it sends on its MIDI Out; usbExchange()
// sends them as USB-MIDI events on a cable of the USB controller's link (UART1) and returns what the host sends back to
// the computer.
//
// The unit's state at the snapshot: the RAM banks and multis as the updater writes them (sections S002-S014 of the
// image: the Snow's factory sounds), the global settings as the OS initialises them on a first start (its RAM check
// a94c finds no valid RAM and the start-up writes the defaults), the single edit buffer loaded from RAM 1 01 by a program
// change (the OS's own load).
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Board } from './board.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
export const IMAGE_DIR = join(ROOT, 're', 'virusti', 'fw', 'snow');
export const present = () => existsSync(join(IMAGE_DIR, 'F000.bin')) && existsSync(join(IMAGE_DIR, 'S014.bin'));

export function sections() {
  return new Map(readdirSync(IMAGE_DIR).filter((f) => /^[FPS]\d{3}\.bin$/.test(f)).map((f) => [f.slice(0, 4), new Uint8Array(readFileSync(join(IMAGE_DIR, f)))]));
}

/**
 * The USB controller loads its firmware from the host over I2C (the host acts as its boot EEPROM: 1E60 sets up the
 * slave, the I2C interrupt 177B serves bytes from code pages 60 / 61 and counts them in IRAM 78h / 79h; 1AD5 waits until
 * the count reaches the length in 76h / 77h). The stand-in reads it all at once.
 */
function hooks(b) {
  b.hooks.set(0x1ad5, (c) => { c.iram[0x79] = c.iram[0x77]; c.iram[0x78] = c.iram[0x76]; return false; });
}

const snapshots = new Map();
function save(b) {
  const c = b.cpu;
  return {
    iram: c.iram.slice(), sfr: c.sfr.slice(), pc: c.pc, cycles: c.cycles, levels: c.levels.slice(), sbuf2: c.sbuf2,
    xram: b.xram.slice(), psd: b.psd.slice(), data: b.data.map((p) => p.slice()),
  };
}
function restore(b, s) {
  const c = b.cpu;
  c.iram.set(s.iram); c.sfr.set(s.sfr); c.pc = s.pc; c.cycles = s.cycles; c.levels = s.levels.slice(); c.sbuf2 = s.sbuf2;
  c.rxQueue = []; c.tx = []; c.txDue = -1; c.rxNext = 0; c.rx1Queue = []; c.tx1 = []; c.tx1Due = -1; c.rx1Next = 0;
  b.lastP1 = s.sfr[0x10]; b.p1Toggles = 0; b.rx1Sent = 0;
  b.xram.set(s.xram); b.psd.set(s.psd); s.data.forEach((p, i) => b.data[i].set(p));
  for (const d of b.dsp) { d.out = []; d.words = []; d.rxValid = false; }
}

/** A booted Snow at its main loop. Each call returns a fresh unit in that state. */
export function unit() {
  const b = new Board(sections());
  hooks(b);
  if (!snapshots.has('snow')) {
    b.run(24e6); // 12 s: the USB controller started, the DSP program loaded (code pages 20-35), main loop
    exchange(b, [0xc0, 0x00], { quiet: 2e6 }); // program change on the global channel: RAM 1 01 into the edit buffer
    b.run(4e6);
    snapshots.set('snow', save(b));
  }
  restore(b, snapshots.get('snow'));
  return b;
}

/** Split MIDI bytes into messages (SysEx whole, channel messages with running status). */
export function messages(bytes) {
  const out = [];
  let cur = null, status = 0, need = 0;
  for (const x of bytes) {
    if (x === 0xf0) { cur = [x]; continue; }
    if (cur) { cur.push(x); if (x === 0xf7) { out.push(Uint8Array.from(cur)); cur = null; } continue; }
    if (x >= 0xf8) continue;
    if (x >= 0x80) { status = x; need = (x & 0xf0) === 0xc0 || (x & 0xf0) === 0xd0 ? 1 : 2; cur = null; out.push([x]); continue; }
    if (!status || !out.length) continue;
    const last = out[out.length - 1];
    if (Array.isArray(last) && last.length <= need && last[0] === status) last.push(x);
    else out.push([status, x]);
  }
  return out.map((m) => Uint8Array.from(m));
}

/**
 * Play bytes into the MIDI In (MIDI speed) and run until the unit has been quiet for `quiet` machine cycles (0.5 us
 * each) after the last byte in or out; returns the messages it sent on its MIDI Out.
 */
export function exchange(b, bytes, { quiet = 600000, max = 400e6, each = null, done = null } = {}) {
  const c = b.cpu;
  c.tx = [];
  c.rx(bytes);
  const end = c.cycles + max;
  let lastActivity = c.cycles, n = 0, seen = 0;
  while (c.cycles < end) {
    b.run(10000);
    if (each && c.tx.length !== n) {
      const ms = messages(c.tx);
      const complete = ms.filter((m) => m[0] !== 0xf0 || m[m.length - 1] === 0xf7);
      for (; seen < complete.length; seen++) each(complete[seen]);
      if (done && done() && c.rxQueue.length === 0) { b.run(40000); break; }
    }
    const busy = c.rxQueue.length > 0 || c.txDue >= 0;
    if (busy || c.tx.length !== n) { lastActivity = c.cycles; n = c.tx.length; continue; }
    if (c.cycles - lastActivity >= quiet) break;
  }
  return messages(c.tx);
}

// ---------------------------------------------------------------- USB (the USB controller's link, UART1)
// USB-MIDI event packets: byte 0 = cable << 4 | code index (CIN), bytes 1-3 MIDI; the controller passes them to the host
// as 4 bytes, the first with bit 8 set (receive 2AA5: IRAM C8-CB, then 2465). Bytes per CIN (table 24F5): 2 -> 2,
// 3 / 4 -> 3, 5 -> 1, 6 -> 2, 7 -> 3, 8-B / E -> 3, C / D -> 2, F -> 1. The host routes by cable (2465): 0 to its MIDI Out,
// 1, 2, 6, 7 to the parser and the DSP, 3 the parser only, 5 the DSP only, 4 the controller's own messages; in the MIDI
// REMOTE play mode (bit 22.4) cable 1 is dropped.
const CIN_BYTES = [0, 0, 2, 3, 3, 1, 2, 3, 3, 3, 3, 3, 2, 2, 3, 1];
export function usbPackets(bytes, cable = 1) {
  const out = [];
  const pk = (cin, b) => { out.push([(cable << 4) | cin, 1], ...[0, 1, 2].map((i) => [b[i] ?? 0, 0])); };
  let i = 0;
  while (i < bytes.length) {
    const x = bytes[i];
    if (x === 0xf0) {
      let j = i;
      const sx = [];
      while (j < bytes.length) { sx.push(bytes[j]); if (bytes[j++] === 0xf7) break; }
      for (let k = 0; k < sx.length; k += 3) {
        const chunk = sx.slice(k, k + 3);
        const end = chunk.includes(0xf7);
        pk(end ? 4 + chunk.length : 4, chunk);
      }
      i = j;
    } else if (x >= 0xf8) { pk(0xf, [x]); i++; } else if (x >= 0x80) {
      const n = (x & 0xf0) === 0xc0 || (x & 0xf0) === 0xd0 ? 2 : 3;
      pk(x >> 4, bytes.slice(i, i + n)); i += n;
    } else i++;
  }
  return out;
}
/** What the host sent to the computer: the MIDI bytes of each cable. */
export function usbStreams(tx1) {
  const cables = new Map();
  for (let i = 0; i < tx1.length; i++) {
    if (!tx1[i][1]) continue;
    const head = tx1[i][0];
    const cable = head >> 4, n = CIN_BYTES[head & 0x0f];
    if (!cables.has(cable)) cables.set(cable, []);
    for (let k = 1; k <= n && i + k < tx1.length; k++) cables.get(cable).push(tx1[i + k][0]);
  }
  return cables;
}
/**
 * Send bytes as USB-MIDI events on a cable (1 = "Virus TI Synth") and run until quiet; returns the messages the host
 * sent to the computer on `outCable` (global 58 Output Sounddump Cable Number, 1 after start-up).
 */
export function usbExchange(b, bytes, { cable = 1, outCable = 1, quiet = 600000, max = 400e6, each = null, done = null } = {}) {
  const c = b.cpu;
  c.tx1 = [];
  c.rx1(usbPackets(Array.from(bytes), cable));
  const end = c.cycles + max;
  let lastActivity = c.cycles, n = 0, seen = 0;
  const msgs = () => messages(usbStreams(c.tx1).get(outCable) || []);
  while (c.cycles < end) {
    b.run(10000);
    if (each && c.tx1.length !== n) {
      const complete = msgs().filter((m) => m[0] !== 0xf0 || m[m.length - 1] === 0xf7);
      for (; seen < complete.length; seen++) each(complete[seen]);
      if (done && done() && c.rx1Queue.length === 0) { b.run(40000); break; }
    }
    const busy = c.rx1Queue.length > 0 || c.tx1Due >= 0;
    if (busy || c.tx1.length !== n) { lastActivity = c.cycles; n = c.tx1.length; continue; }
    if (c.cycles - lastActivity >= quiet) break;
  }
  return msgs();
}

/** cycles a second (machine cycles of 0.5 us) */
export const SECOND = 2e6;
