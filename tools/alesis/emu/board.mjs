// The board around the 8031 (cpu.mjs) for the Alesis effects units: the EPROM image as code, a 64 KB external bus
// whose RAM, display and DSP registers each unit's model (units.mjs) places, hooks at code addresses, and MIDI through
// the serial port at 31250 baud (12 MHz crystal: one machine cycle = 1 us, one MIDI byte = 320 cycles).
import { I8031 } from './cpu.mjs';

/** An HD44780-style character display (command / data writes), enough to read the text the unit shows. */
export class TextLcd {
  constructor(size = 128) { this.ddram = new Uint8Array(size).fill(0x20); this.addr = 0; this.cg = false; this.cgAddr = 0; this.cgram = new Uint8Array(64); }
  command(v) {
    if (v & 0x80) { this.addr = v & 0x7f; this.cg = false; } else if (v & 0x40) { this.cgAddr = v & 0x3f; this.cg = true; }
    else if (v === 0x01) { this.ddram.fill(0x20); this.addr = 0; this.cg = false; } else if (v === 0x02 || v === 0x03) { this.addr = 0; this.cg = false; }
  }
  data(v) {
    if (this.cg) { this.cgram[this.cgAddr] = v; this.cgAddr = (this.cgAddr + 1) & 0x3f; return; }
    this.ddram[this.addr % this.ddram.length] = v;
    this.addr = (this.addr + 1) & 0x7f;
  }
  text(from = 0, n = 24) { return String.fromCharCode(...this.ddram.subarray(from, from + n)).replace(/[^\x20-\x7e]/g, '?'); }
}

export class Board {
  /**
   * code: the EPROM image (Uint8Array); unit: { xread(board, a) -> byte | undefined, xwrite(board, a, v) -> true when
   * handled, ram: [[from, to], ...] (to exclusive), sfrRead / sfrWrite (optional) }.
   */
  constructor(code, unit) {
    this.image = code;
    this.unit = unit;
    this.xram = new Uint8Array(0x10000);
    this.isRam = new Uint8Array(0x10000);
    for (const [a, b] of unit.ram) this.isRam.fill(1, a, b);
    this.hooks = new Map();
    this.unknown = new Map();
    this.cpu = new I8031({
      // unit.code(board, a): a banked image (the Quadraverb 2 switches 64 KB code banks with a bus write)
      code: unit.code ? (a) => unit.code(this, a) : (a) => (a < code.length ? code[a] : 0xff),
      xread: (a) => {
        if (this.isRam[a]) return this.xram[a];
        const v = unit.xread?.(this, a);
        if (v !== undefined) return v & 0xff;
        this.note('r', a);
        return 0xff;
      },
      xwrite: (a, v) => {
        if (this.isRam[a]) { this.xram[a] = v; return; }
        if (unit.xwrite?.(this, a, v)) return;
        this.note('w', a);
      },
      sfrRead: unit.sfrRead ? (a, rmw) => unit.sfrRead(this, a, rmw) : undefined,
      sfrWrite: unit.sfrWrite ? (a, v) => unit.sfrWrite(this, a, v) : undefined,
    });
    unit.init?.(this);
  }

  note(kind, a) {
    const k = `${kind}${a.toString(16).padStart(4, '0')}@${this.cpu.pc.toString(16)}`;
    this.unknown.set(k, (this.unknown.get(k) || 0) + 1);
  }

  /** Run `cycles` machine cycles (or until stop(cpu) is true). A hook returning true returns from the hooked routine. */
  run(cycles, stop) {
    const c = this.cpu;
    const end = c.cycles + cycles;
    const tick = this.unit.tick;
    while (c.cycles < end) {
      const h = this.hooks.get(c.pc);
      if (h && h(c, this)) { const hi = c.pop(); const lo = c.pop(); c.pc = (hi << 8) | lo; continue; }
      c.step();
      if (tick) tick(this);
      if (stop && stop(c)) return true;
    }
    return false;
  }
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
 * Play bytes into the unit at MIDI speed and run until it has been quiet for `quiet` machine cycles (1 us each) after
 * the last byte in or out (and the unit's busy() says it is idle); returns the messages it sent. paced: the next
 * message comes `quiet` cycles after the last byte went in whatever the unit is doing (as the app's client paces
 * messages: minGap after each), instead of waiting for the unit to be idle.
 */
export function exchange(b, bytes, { quiet = 300000, max = 200e6, each = null, done = null, paced = false } = {}) {
  const c = b.cpu;
  c.tx = [];
  c.rx(bytes);
  const end = c.cycles + max;
  let lastActivity = c.cycles, n = 0, seen = 0;
  while (c.cycles < end) {
    b.run(5000);
    if (each && c.tx.length !== n) {
      const ms = messages(c.tx);
      const complete = ms.filter((m) => m[0] !== 0xf0 || m[m.length - 1] === 0xf7);
      for (; seen < complete.length; seen++) each(complete[seen]);
      if (done && done() && c.rxQueue.length === 0) { b.run(20000); break; }
    }
    const busy = c.rxQueue.length > 0 || (!paced && (c.txDue >= 0 || (b.unit.busy && b.unit.busy(b))));
    if (busy || c.tx.length !== n) { lastActivity = c.cycles; n = c.tx.length; continue; }
    if (c.cycles - lastActivity >= quiet) break;
  }
  return messages(c.tx);
}
