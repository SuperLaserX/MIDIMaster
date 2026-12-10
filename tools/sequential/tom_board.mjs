// The Sequential Circuits TOM (Model 420) board around the JS Z80 (sixtrak_board.mjs's SciBoard), enough to run its
// OS v1.6 (16 KB at 0000) as the Technical Manual TM420A and the code describe it:
//
//   memory  ROM 0000-3FFF; the 6850 ACIA at 4000-4003 (control / transmit data written at 4000 / 4001, status /
//           receive data read at 4002 / 4003); 6000-7FFF empty (the OS jumps to a test ROM there when it reads 55 AA
//           at 6000: floating here); RAM 8000-9FFF (U145) plus up to three more 8 KB chips at A000 / C000 / E000
//           (Model 871): `ramKB` 8 / 16 / 24 / 32; missing chips float (FF) so the OS's power-up count (07E0) finds
//           them absent.
//   NMI     the ACIA's IRQ through the U149 latch; the handler pulses port 87 bit 5 (0085), which sets the latch and
//           makes a new edge when the ACIA still asks.
//   INT     IM 1 (RST 38h): the 1 ms clock (U136, 4000 T at 4 MHz) latched in U132-13, read as port 81 bit 6 and
//           cleared by a pulse on port 87 bit 6 (00D2); the clock / tape comparator (U128, U132-1, cleared by port
//           87 bit 4): `clockPulse()` gives one edge (24 / 48 / 96 a quarter note, Control 8, External Clock In).
//   panel   the switch driver U119 on port 85 (one column bit 0-5 high), the six key columns read on port 81 D1-D5
//           (TM420A sheet 2: column 01 REVERSE, SELECT C.S., BASS, SNARE, TOM 1; 02 TOM 2, OPEN, CLOSED, CRASH, CLAPS;
//           04 keys 0-4; 08 keys 5-9; 10 <, >, TEMPO up, TEMPO down, START/STOP; 20 FUNCTION up, FUNCTION down, PATT
//           GROUP, SONG GROUP, CONTROL GROUP); D0 the footswitch (pulled up: 1 open); the LEDs and the four digits
//           from the OS's own LED buffer 8266-826B (the 1 ms handler writes column 826B-8266 to port C4 with its
//           column bit on port 84): 8266-8269 the digits (segments a-g on bits 0-6; bit 7 START/STOP, SELECT CART,
//           DP, EXECUTE), 826A function LEDs 1-8, 826B 9-13 (bits 0-4) and PATTERN / SONG / CONTROL (bits 5-7).
//   sounds  U154 on port 82: D0-D3 the low nibble of the sound data bus, D4 low when a cartridge is plugged in, D5
//           high when the LEFT/PHONES jack is used. The wonder chip U143 (ports 86-BE, its registers 0-7 by A3-A5)
//           is modelled for what the OS reads back: registers 2 / 3 (96 / 9E) set the sound address (a word address:
//           bits 15-14 the chip: 11 / 10 the internal ROMs, 01 / 00 the cartridge's two chips), a write to register
//           5 (AE) with a length of 0 steps it one word and puts the odd byte on the data bus (the header reads,
//           08C9); with a length it starts a voice: logged in `voices` (start, length, rate, register 0, pan latch).
//           `sounds` is the 128 KB of sound memory: the internal ROMs first (Tauntek's TOMinbth.bin: 32 KB ROM at
//           C000 then 32 KB at 8000 in word addresses), then a cartridge image (CS6 then CS3) when given.
//
//   const b = new Tom(rom, { sounds, ramKB }); b.boot(); b.send([...]); b.settle(); b.takeSent(); b.display()
//   b.press = KEYS.x or b.held = [...]: panel keys held (as [column bit, data bit])
import { SciBoard } from './sixtrak_board.mjs';

const RDRF = 0x01, TDRE = 0x02, IRQ = 0x80;
const BYTE_T = 1280; // one MIDI byte at 31250 baud, in T-states at 4 MHz
export const MS_T = 4096; // the "1 ms" interrupt: U136 (4040) Q11, 2 MHz / 2048 = 976.6 Hz, at 4 MHz (the tempo tables 2FD8 / 30D8 assume 1.024 ms)

export const TOM = {
  romSize: 0x4000,
  acia: { ctrl: 0x4000, txd: 0x4001, stat: 0x4002, rxd: 0x4003 },
  timer: {},
  // the OS's MIDI input ring: 8000-807F, written by the NMI (pointer 80BC), read by 260B (pointer 80BD)
  rxPending: (b) => (b.mem[0x80bc] - b.mem[0x80bd]) & 0x7f,
};

/** The panel keys as [column bit written to port 85, data bit read on port 81] (TM420A sheet 2). */
export const KEYS = {
  reverse: [0x01, 1], cartridge: [0x01, 2],
  pad: (n) => [[0x01, 3], [0x01, 4], [0x01, 5], [0x02, 1], [0x02, 2], [0x02, 3], [0x02, 4], [0x02, 5]][n], // BASS SNARE TOM1 TOM2 OPEN CLOSED CRASH CLAPS? see PADS
  digit: (n) => (n < 5 ? [0x04, n + 1] : [0x08, n - 4]),
  left: [0x10, 1], right: [0x10, 2], tempoUp: [0x10, 3], tempoDown: [0x10, 4], startStop: [0x10, 5],
  fnUp: [0x20, 1], fnDown: [0x20, 2], pattern: [0x20, 3], song: [0x20, 4], control: [0x20, 5],
};
/** The eight pads by the matrix (sheet 2): BASS S122 (01 D3), SNARE S121 (01 D4), TOM 1 S109 (01 D5), TOM 2 S108
 *  (02 D1), OPEN S107 (02 D2), CLOSED S106 (02 D3), CRASH S105 (02 D4), CLAPS S104 (02 D5). */
export const PADS = ['Bass', 'Snare', 'Tom 1', 'Tom 2', 'Open', 'Closed', 'Crash', 'Claps'];

/** The seven-segment codes of the OS's character table (3320): index -> segments. */
export const SEG_TABLE = 0x3320;
const SEG_CHARS = { 0x3f: '0', 0x06: '1', 0x5b: '2', 0x4f: '3', 0x66: '4', 0x6d: '5', 0x7d: '6', 0x07: '7', 0x7f: '8', 0x6f: '9',
  0x00: ' ', 0x54: 'n', 0x5c: 'o', 0x73: 'P', 0x40: '-', 0x71: 'F', 0x04: 'i', 0x38: 'L', 0x50: 'r', 0x39: 'C', 0x31: 'T',
  0x3e: 'U', 0x79: 'E', 0x5e: 'd', 0x6e: 'y', 0x0f: ']', 0x76: 'H', 0x77: 'A', 0x11: '=' };
/** A digit's segments as text ('?xx' for a code not in the table). */
export const segText = (v) => SEG_CHARS[v & 0x7f] ?? `?${(v & 0x7f).toString(16)}`;

export class Tom extends SciBoard {
  constructor(rom, opts = {}) {
    super(rom, { ...TOM, timer: {} }, opts);
    this.ramKB = opts.ramKB ?? 8;
    this.ramTop = 0x8000 + this.ramKB * 1024;
    this.sounds = new Uint8Array(0x20000);
    if (opts.internal) this.sounds.set(opts.internal.subarray(0, 0x10000), 0);
    this.cart = !!opts.cart;
    if (opts.cart) this.sounds.set(opts.cart.subarray(0, 0x10000), 0x10000);
    this.leftJack = opts.leftJack ?? true;
    this.footswitch = true; // D0: open
    this.press = null; this.held = [];
    this.msLatch = false; this.clockLatch = false; this.msAt = MS_T;
    this.wc = new Uint8Array(8); this.wcAddr = 0; this.wcData = 0; this.voices = []; this.pan = 0; this.filter = 0;
    this.logVoices = true;
  }
  read(a) {
    const A = this.cfg.acia;
    if (a === A.stat) return this.status();
    if (a === A.rxd) { this.sr &= ~RDRF; return this.rdr; }
    if (a >= 0x4000 && a < 0x8000) return 0xff;
    if (a >= this.ramTop) return 0xff;
    return this.mem[a];
  }
  write(a, v) {
    const A = this.cfg.acia;
    if (a === A.ctrl) { this.cr = v; return; }
    if (a === A.txd) { this.sent.push(v); this.sr &= ~TDRE; this.txDoneAt = this.cpu.cycles + BYTE_T; return; }
    if (a < 0x8000 || a >= this.ramTop) { this.note('w', a); return; }
    this.mem[a] = v;
  }
  input(p) {
    if (p === 0x81) {
      const col = this.outs.get(0x85) ?? 0;
      let v = this.footswitch ? 1 : 0;
      for (const k of [this.press, ...this.held]) if (k && (k[0] & col)) v |= 1 << k[1];
      if (this.msLatch) v |= 0x40;
      if (this.clockLatch) v |= 0x80;
      return v;
    }
    if (p === 0x82) return (this.wcData & 0x0f) | (this.cart ? 0 : 0x10) | (this.leftJack ? 0x20 : 0);
    return 0xff;
  }
  output(p, v) {
    this.outs.set(p, v);
    if (p === 0x87) {
      this.nmiOpen = !(v & 0x20);
      if (v & 0x40) this.msLatch = false;
      if (v & 0x10) this.clockLatch = false;
      return;
    }
    if (p === 0x80) { this.pan = v; return; }
    if (p === 0x83) { this.filter = v; return; }
    if ((p & 0xc7) === 0x86) this.wcWrite((p >> 3) & 7, v);
  }
  /** The wonder chip's registers (what the OS's header reads and voice starts need). */
  wcWrite(r, v) {
    this.wc[r] = v;
    if (r === 2 || r === 3) this.wcAddr = this.wc[2] | (this.wc[3] << 8);
    if (r !== 5) return;
    const len = this.wc[4] | (this.wc[5] << 8);
    if (len === 0) {
      this.wcAddr = (this.wcAddr + 1) & 0xffff;
      this.wcData = this.soundByte(this.wcAddr, 1);
      return;
    }
    if (this.logVoices) this.voices.push({ t: this.cpu.cycles, start: this.wcAddr, len, rate: this.wc[1], r0: this.wc[0], r6: this.wc[6], r7: this.wc[7], pan: this.pan, filter: this.filter });
  }
  /** A byte of sound memory: word address w (bits 15-14 the chip), its byte 0 / 1. */
  soundByte(w, half) {
    const chip = 3 - (w >> 14); // 11 -> internal ROM 0 (TOMinbth first half) ... 00 -> the cartridge's second chip
    return this.sounds[chip * 0x8000 + ((w & 0x3fff) << 1) + half];
  }
  run(t) {
    const end = this.cpu.cycles + t;
    const cpu = this.cpu;
    while (cpu.cycles < end) {
      cpu.step();
      if (cpu.cycles >= this.msAt) { this.msLatch = true; this.msAt += MS_T; }
      if (!(this.sr & TDRE) && cpu.cycles >= this.txDoneAt) this.sr |= TDRE;
      if (this.rxq.length && !(this.sr & RDRF) && cpu.cycles >= this.rxAt) { this.rdr = this.rxq.shift(); this.sr |= RDRF; this.rxAt = cpu.cycles + this.byteT; }
      const line = this.nmiOpen && !!(this.status() & IRQ);
      if (line && !this.nmiLine) cpu.nmi();
      this.nmiLine = line;
    }
  }
  /** One edge of CLOCK/TAPE IN. */
  clockPulse() { this.clockLatch = true; }
  /** The Z80's INT line: either latch. */
  get timer() { return this.msLatch || this.clockLatch; }
  set timer(_) {}
  /** Power on: run until the OS has set the ACIA up (control 95h: receive interrupts on) and gone idle. */
  boot(ms = 600) {
    this.run(ms * MS_T);
    this.takeSent();
    return this;
  }
  /** The four digits as text and the LEDs. */
  display() {
    const m = this.mem;
    const digits = [0, 1, 2, 3].map((i) => segText(m[0x8266 + i])).join('');
    const fn = m[0x826a] | ((m[0x826b] & 0x1f) << 8);
    return {
      text: digits,
      raw: [0, 1, 2, 3].map((i) => m[0x8266 + i] & 0x7f),
      fn: fn ? Math.log2(fn & -fn) + 1 : 0,
      group: m[0x826b] & 0x20 ? 'PATTERN' : m[0x826b] & 0x40 ? 'SONG' : m[0x826b] & 0x80 ? 'CONTROL' : '',
      run: !!(m[0x8266] & 0x80), cart: !!(m[0x8267] & 0x80), dp: !!(m[0x8268] & 0x80), execute: !!(m[0x8269] & 0x80),
      blank: m[0x820b] !== 0,
    };
  }
  /** The display as a viewer sees it: sampled n times over n x 2 ms (the OS rewrites the digits and clears and sets
   *  the DP on each pass of its main loop), the text and each lamp as most samples show them. */
  displaySeen(n = 9) {
    const seen = [];
    for (let i = 0; i < n; i++) { this.run(2 * MS_T); seen.push(this.display()); }
    const most = (f) => { const c = new Map(); for (const s of seen) { const k = JSON.stringify(f(s)); c.set(k, (c.get(k) || 0) + 1); } return JSON.parse([...c].sort((a, b) => b[1] - a[1])[0][0]); };
    return { ...seen[n - 1], text: most((s) => s.text), raw: most((s) => s.raw), dp: most((s) => s.dp), execute: most((s) => s.execute) };
  }
  /** A key held for t T-states, then released for t. */
  tap(k, t = 200000) { this.press = k; this.run(t); this.press = null; this.run(t); }
  /** The memory the dump carries: 82DC up to the end pointer at 846C. */
  dumpArea() { const end = this.mem[0x846c] | (this.mem[0x846d] << 8); return this.mem.slice(0x82dc, end); }
}
