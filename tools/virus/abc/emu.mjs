// The Virus A / B / C models run in the 8051 emulator (board.mjs): each model's flash image put together from the
// firmware collection, booted from reset, the factory sounds loaded by the OS's own routines, then saved as a snapshot
// so every check starts from the same unit. exchange() plays MIDI bytes into the host's serial port at MIDI speed and
// returns what the unit sends back (through the DSP stand-in, as the host routes it).
//
// Images (not in git; re/ is local). The OS updates are standard MIDI files; re/virus/old/osupd.py decodes them:
//   first file  -> 00000-3FFFF (host OS, DSP program): re/virus/upd/bin/<os>.bin
//   second file -> 40000-7FFFF (RAM multis 48000, ROM banks C-H 50000-7FFFF): re/virusabc/flash/<os>_second.bin
//     python -I re/virus/old/osupd.py "<update>/OS/second_A_28.mid" re/virusabc/flash/a280_second.bin   (and so on)
// The B and C use the flash dumps of the collection (equal to first + second file byte for byte for the B 4.9 T and
// the C OS second file).
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Board } from './board.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** copy: the OS's own factory loader (the copy loop; its entries for the multis, RAM A and RAM B are 13h, 0Ch, 05h before it). */
export const MODELS = {
  a28: { name: 'Virus A OS 2.8', files: ['re/virus/upd/bin/a280.bin', 're/virusabc/flash/a280_second.bin'], copy: 0x0dca },
  b49: { name: 'Virus B OS 4.9 (T, build 049)', files: ['re/virus/b/flash/Access Virus B (am29f040b_4v9).BIN'], copy: 0x5102 },
  classic: { name: 'Virus Classic OS 4.9 (build 061)', files: ['re/virus/upd/bin/classic061.bin', 're/virusabc/flash/classic_second.bin'], copy: 0x50be },
  c66: { name: 'Virus C OS 6.6', files: ['re/virus/c/flash66/Access Virus C (am29f040b_6v6).BIN'], copy: 0x6c7e },
  rxl: { name: 'Virus Rack XL OS 6.5 (build 079)', files: ['re/virus/upd/bin/rxl079.bin', 're/virusabc/flash/rxl_second.bin'], copy: 0x41af },
  // the Rack Classic update Virus_rackC_OSR210x071_INT: OS/T Version/first_rt_210x071.mid, OS/OSR_second1024.mid
  rackc: { name: 'Virus Rack Classic OS 2.1 (build 071)', files: ['re/virus/upd/bin/rackc_t071.bin', 're/virusabc/flash/rackc_second.bin'], copy: 0x4187 },
};

export const present = (key) => MODELS[key].files.every((f) => existsSync(join(ROOT, f)));

export function flashImage(key) {
  const [first, second] = MODELS[key].files.map((f) => new Uint8Array(readFileSync(join(ROOT, f))));
  const flash = new Uint8Array(0x80000).fill(0xff);
  flash.set(first.subarray(0, 0x80000));
  if (second) flash.set(second.subarray(0x40000, 0x80000), 0x40000);
  return flash;
}

/** Call a routine of the OS (with interrupts running) until it returns. */
export function call(b, addr, limit = 20e6) {
  const c = b.cpu;
  const ret = 0xfffe;
  const sp = c.sfr[0x01];
  c.push(ret & 0xff); c.push(ret >> 8);
  const pc0 = c.pc;
  c.pc = addr;
  const done = b.run(limit, (x) => x.pc === ret && x.sfr[0x01] === sp);
  if (!done) throw new Error(`routine ${addr.toString(16)} did not return`);
  c.pc = pc0;
}

const snapshots = new Map();
function save(b) {
  const c = b.cpu;
  return {
    iram: c.iram.slice(), sfr: c.sfr.slice(), pc: c.pc, cycles: c.cycles, levels: c.levels.slice(), t2: c.t2frac,
    xram: b.xram.slice(), pages: b.pages.map((p) => p.slice()), lcd: { dd: b.lcd.ddram.slice(), addr: b.lcd.addr },
    dsp: { icr: b.dsp.icr, booted: b.dsp.booted }, lastP1: b.lastP1,
  };
}
function restore(b, s) {
  const c = b.cpu;
  c.iram.set(s.iram); c.sfr.set(s.sfr); c.pc = s.pc; c.cycles = s.cycles; c.levels = s.levels.slice(); c.t2frac = s.t2;
  c.rxQueue = []; c.tx = []; c.txDue = -1; c.rxNext = 0;
  b.xram.set(s.xram); s.pages.forEach((p, i) => b.pages[i].set(p));
  b.lcd.ddram.set(s.lcd.dd); b.lcd.addr = s.lcd.addr;
  Object.assign(b.dsp, { icr: s.dsp.icr, booted: s.dsp.booted, out: [], inWords: [], presets: [], midiIn: [], mode: 'idle', rxValid: false });
  b.lastP1 = s.lastP1; b.lcdNib = null;
}

/**
 * A booted unit with the factory sounds in RAM (the OS's own LOAD ... FACTORY-SOUNDS routines: RAM multis from flash
 * 48000, RAM A from 50000, RAM B from 58000), at its main loop. Each call returns a fresh unit in that state.
 */
export function unit(key) {
  const flash = flashImage(key);
  const b = new Board(flash);
  if (!snapshots.has(key)) {
    b.run(24e6); // boot: DSP program, edit buffers and global memory initialised, main loop
    const m = MODELS[key];
    const f8 = b.cpu.sfr[0x78];
    for (const [entry, page] of [[m.copy - 0x13, 9], [m.copy - 0x0c, 0xa], [m.copy - 0x05, 0xb]]) {
      call(b, entry);
      if (!b.pages[page].some((x) => x)) throw new Error(`factory load into page ${page} left it empty`);
    }
    b.cpu.sfr[0x78] = f8;
    b.run(2e6);
    snapshots.set(key, save(b));
  }
  restore(b, snapshots.get(key));
  b.key = key;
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
 * Play bytes into the unit (MIDI speed) and run until it has been quiet for `quiet` machine cycles (1 us each) after
 * the last byte in or out; returns the messages it sent.
 */
export function exchange(b, bytes, { quiet = 300000, max = 200e6, each = null, done = null } = {}) {
  const c = b.cpu;
  c.tx = [];
  c.rx(bytes);
  const end = c.cycles + max;
  let lastActivity = c.cycles, n = 0, seen = 0;
  while (c.cycles < end) {
    b.run(5000);
    if (each && c.tx.length !== n) {
      // hand over each complete message as it arrives; stop once the caller has what it waits for
      const ms = messages(c.tx);
      const complete = ms.filter((m) => m[0] !== 0xf0 || m[m.length - 1] === 0xf7);
      for (; seen < complete.length; seen++) each(complete[seen]);
      if (done && done() && c.rxQueue.length === 0) { b.run(20000); break; }
    }
    const busy = c.rxQueue.length > 0 || c.txDue >= 0 || b.dsp.out.length > 0 || b.dsp.rxValid;
    if (busy || c.tx.length !== n) { lastActivity = c.cycles; n = c.tx.length; continue; }
    if (c.cycles - lastActivity >= quiet) break;
  }
  return messages(c.tx);
}
