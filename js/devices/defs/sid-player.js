// A SID tune player of our own: the PSID / RSID file format, a 6502 (6510) with the undocumented opcodes tunes use,
// and as much of a C64 as tunes lean on (the 6510 port's banking, the two CIAs' timers and interrupts, the VIC's raster
// counter and interrupt, small KERNAL entry stubs of our own; no Commodore ROM). It plays a tune into SID register
// writes, frame by frame, for a unit that takes them over MIDI (the TherapSID's ASID mode,
// twisted-electrons-therapsid-asid.js). No tune ships with it: the user loads one.
//
//   parseSid(bytes) -> tune (header, data) | throws
//   createPlayer(tune, { song }) -> { next() -> frame { at (cycles from the start), writes: [[chip, reg, value]...] },
//                                     clock (Hz), period (cycles between calls), song, mode }
//
// A PSID tune with a play address is called as its player driver would: init once (A = the song - 1), then play
// once a frame (50 Hz PAL / 60 Hz NTSC by the vertical blank, or the rate CIA 1's timer A was set to). A PSID tune
// without one, and an RSID tune, run on their own: their interrupts drive them, and a frame ends as each interrupt
// returns (at most every quarter frame, at least once a frame).

export const PAL = { clock: 985248, lines: 312, lineCycles: 63 };
export const NTSC = { clock: 1022727, lines: 263, lineCycles: 65 };

// ------------------------------------------------------------------ the file
const text = (b) => { let s = ''; for (const c of b) { if (!c) break; s += String.fromCharCode(c); } return s.trim(); };
const be16 = (b, o) => (b[o] << 8) | b[o + 1];

/** A .sid file (PSID v1-v4 or RSID): its header and its data. */
export function parseSid(bytes) {
  const b = Uint8Array.from(bytes);
  const magic = String.fromCharCode(...b.subarray(0, 4));
  if (magic !== 'PSID' && magic !== 'RSID') throw new Error('Not a SID tune (a .sid file starts with PSID or RSID).');
  const version = be16(b, 4);
  const offset = be16(b, 6);
  if (version < 1 || version > 4 || offset < 0x76 || offset >= b.length) throw new Error(`An unknown SID file version (${version}).`);
  let load = be16(b, 8);
  let data = b.subarray(offset);
  if (load === 0) { load = data[0] | (data[1] << 8); data = data.subarray(2); }
  const flags = version >= 2 ? be16(b, 0x76) : 0;
  const model = (n) => ['unknown', '6581', '8580', '6581 / 8580'][n & 3];
  const sidAddr = (x) => (x && ((x >= 0x42 && x <= 0x7e) || (x >= 0xe0 && x <= 0xfe)) && !(x & 1) ? 0xd000 | (x << 4) : 0);
  const tune = {
    type: magic, version, load, init: be16(b, 0x0a), play: be16(b, 0x0c),
    songs: Math.max(1, be16(b, 0x0e)), start: Math.max(1, be16(b, 0x10)),
    speed: ((b[0x12] << 24) | (b[0x13] << 16) | (b[0x14] << 8) | b[0x15]) >>> 0,
    name: text(b.subarray(0x16, 0x36)), author: text(b.subarray(0x36, 0x56)), released: text(b.subarray(0x56, 0x76)),
    mus: !!(flags & 1), basic: magic === 'RSID' && !!(flags & 2),
    clock: ['unknown', 'PAL', 'NTSC', 'PAL / NTSC'][(flags >> 2) & 3],
    models: [model(flags >> 4), model(flags >> 6), model(flags >> 8)],
    sid2: version >= 3 ? sidAddr(b[0x7a]) : 0, sid3: version >= 4 ? sidAddr(b[0x7b]) : 0,
    data: Uint8Array.from(data),
  };
  if (tune.start > tune.songs) tune.start = 1;
  if (magic === 'RSID' && tune.init === 0) tune.init = load;
  if (magic === 'PSID' && tune.init === 0) tune.init = load;
  if (load + tune.data.length > 0x10000) throw new Error('The tune does not fit in the C64\'s memory.');
  return tune;
}
/** The tune's song n (1-based) plays by CIA timer rather than the vertical blank (PSID; RSID tunes set their own). */
export const usesCia = (tune, n) => tune.type === 'PSID' && !!((tune.speed >>> Math.min(31, n - 1)) & 1);
export const isNtsc = (tune) => tune.clock === 'NTSC';

// ------------------------------------------------------------------ the 6502
// [mnemonic, addressing mode, cycles] per opcode, the undocumented ones as the NMOS 6510 runs them ('JAM' halts).
const T = `BRK imp 7|ORA izx 6|JAM imp 2|SLO izx 8|NOP zp 3|ORA zp 3|ASL zp 5|SLO zp 5|PHP imp 3|ORA imm 2|ASL acc 2|ANC imm 2|NOP abs 4|ORA abs 4|ASL abs 6|SLO abs 6|
BPL rel 2|ORA izy 5|JAM imp 2|SLO izy 8|NOP zpx 4|ORA zpx 4|ASL zpx 6|SLO zpx 6|CLC imp 2|ORA aby 4|NOP imp 2|SLO aby 7|NOP abx 4|ORA abx 4|ASL abx 7|SLO abx 7|
JSR abs 6|AND izx 6|JAM imp 2|RLA izx 8|BIT zp 3|AND zp 3|ROL zp 5|RLA zp 5|PLP imp 4|AND imm 2|ROL acc 2|ANC imm 2|BIT abs 4|AND abs 4|ROL abs 6|RLA abs 6|
BMI rel 2|AND izy 5|JAM imp 2|RLA izy 8|NOP zpx 4|AND zpx 4|ROL zpx 6|RLA zpx 6|SEC imp 2|AND aby 4|NOP imp 2|RLA aby 7|NOP abx 4|AND abx 4|ROL abx 7|RLA abx 7|
RTI imp 6|EOR izx 6|JAM imp 2|SRE izx 8|NOP zp 3|EOR zp 3|LSR zp 5|SRE zp 5|PHA imp 3|EOR imm 2|LSR acc 2|ALR imm 2|JMP abs 3|EOR abs 4|LSR abs 6|SRE abs 6|
BVC rel 2|EOR izy 5|JAM imp 2|SRE izy 8|NOP zpx 4|EOR zpx 4|LSR zpx 6|SRE zpx 6|CLI imp 2|EOR aby 4|NOP imp 2|SRE aby 7|NOP abx 4|EOR abx 4|LSR abx 7|SRE abx 7|
RTS imp 6|ADC izx 6|JAM imp 2|RRA izx 8|NOP zp 3|ADC zp 3|ROR zp 5|RRA zp 5|PLA imp 4|ADC imm 2|ROR acc 2|ARR imm 2|JMP ind 5|ADC abs 4|ROR abs 6|RRA abs 6|
BVS rel 2|ADC izy 5|JAM imp 2|RRA izy 8|NOP zpx 4|ADC zpx 4|ROR zpx 6|RRA zpx 6|SEI imp 2|ADC aby 4|NOP imp 2|RRA aby 7|NOP abx 4|ADC abx 4|ROR abx 7|RRA abx 7|
NOP imm 2|STA izx 6|NOP imm 2|SAX izx 6|STY zp 3|STA zp 3|STX zp 3|SAX zp 3|DEY imp 2|NOP imm 2|TXA imp 2|XAA imm 2|STY abs 4|STA abs 4|STX abs 4|SAX abs 4|
BCC rel 2|STA izy 6|JAM imp 2|SHA izy 6|STY zpx 4|STA zpx 4|STX zpy 4|SAX zpy 4|TYA imp 2|STA aby 5|TXS imp 2|TAS aby 5|SHY abx 5|STA abx 5|SHX aby 5|SHA aby 5|
LDY imm 2|LDA izx 6|LDX imm 2|LAX izx 6|LDY zp 3|LDA zp 3|LDX zp 3|LAX zp 3|TAY imp 2|LDA imm 2|TAX imp 2|LAX imm 2|LDY abs 4|LDA abs 4|LDX abs 4|LAX abs 4|
BCS rel 2|LDA izy 5|JAM imp 2|LAX izy 5|LDY zpx 4|LDA zpx 4|LDX zpy 4|LAX zpy 4|CLV imp 2|LDA aby 4|TSX imp 2|LAS aby 4|LDY abx 4|LDA abx 4|LDX aby 4|LAX aby 4|
CPY imm 2|CMP izx 6|NOP imm 2|DCP izx 8|CPY zp 3|CMP zp 3|DEC zp 5|DCP zp 5|INY imp 2|CMP imm 2|DEX imp 2|SBX imm 2|CPY abs 4|CMP abs 4|DEC abs 6|DCP abs 6|
BNE rel 2|CMP izy 5|JAM imp 2|DCP izy 8|NOP zpx 4|CMP zpx 4|DEC zpx 6|DCP zpx 6|CLD imp 2|CMP aby 4|NOP imp 2|DCP aby 7|NOP abx 4|CMP abx 4|DEC abx 7|DCP abx 7|
CPX imm 2|SBC izx 6|NOP imm 2|ISC izx 8|CPX zp 3|SBC zp 3|INC zp 5|ISC zp 5|INX imp 2|SBC imm 2|NOP imp 2|SBC imm 2|CPX abs 4|SBC abs 4|INC abs 6|ISC abs 6|
BEQ rel 2|SBC izy 5|JAM imp 2|ISC izy 8|NOP zpx 4|SBC zpx 4|INC zpx 6|ISC zpx 6|SED imp 2|SBC aby 4|NOP imp 2|ISC aby 7|NOP abx 4|SBC abx 4|INC abx 7|ISC abx 7`;
export const OPS = T.split('|').map((s) => { const [m, mode, c] = s.trim().split(' '); return { m, mode, c: Number(c) }; });
// reads that take a cycle more when the index crosses a page
const CROSS = new Set(['ORA', 'AND', 'EOR', 'ADC', 'LDA', 'LDX', 'LDY', 'CMP', 'SBC', 'LAX', 'LAS', 'NOP']);
const C = 1, Z = 2, I = 4, D = 8, B = 0x10, U = 0x20, V = 0x40, N = 0x80;

export class Cpu {
  constructor(bus) { this.bus = bus; this.a = 0; this.x = 0; this.y = 0; this.s = 0xff; this.p = U | I; this.pc = 0; this.jammed = false; }
  rd(a) { return this.bus.read(a & 0xffff); }
  wr(a, v) { this.bus.write(a & 0xffff, v & 0xff); }
  push(v) { this.wr(0x100 | this.s, v); this.s = (this.s - 1) & 0xff; }
  pull() { this.s = (this.s + 1) & 0xff; return this.rd(0x100 | this.s); }
  nz(v) { this.p = (this.p & ~(N | Z)) | (v & N) | (v ? 0 : Z); return v; }
  flag(f, on) { this.p = on ? this.p | f : this.p & ~f; }
  interrupt(vector, brk = false) {
    this.push(this.pc >> 8); this.push(this.pc & 0xff);
    this.push((this.p | U | (brk ? B : 0)) & (brk ? 0xff : ~B));
    this.p |= I;
    this.pc = this.rd(vector) | (this.rd(vector + 1) << 8);
    return 7;
  }
  adc(v) {
    const c = this.p & C;
    if (this.p & D) {
      let lo = (this.a & 0x0f) + (v & 0x0f) + c;
      if (lo > 9) lo += 6;
      let t = lo <= 0x0f ? (lo & 0x0f) + (this.a & 0xf0) + (v & 0xf0) : (lo & 0x0f) + (this.a & 0xf0) + (v & 0xf0) + 0x10;
      this.flag(Z, !((this.a + v + c) & 0xff));
      this.flag(N, t & 0x80);
      this.flag(V, ((this.a ^ t) & 0x80) && !((this.a ^ v) & 0x80));
      if ((t & 0x1f0) > 0x90) t += 0x60;
      this.flag(C, (t & 0xff0) > 0xf0);
      this.a = t & 0xff;
      return;
    }
    const t = this.a + v + c;
    this.flag(V, ~(this.a ^ v) & (this.a ^ t) & 0x80);
    this.flag(C, t > 0xff);
    this.a = this.nz(t & 0xff);
  }
  sbc(v) {
    const borrow = (this.p & C) ? 0 : 1;
    const t = this.a - v - borrow;
    if (this.p & D) {
      let lo = (this.a & 0x0f) - (v & 0x0f) - borrow;
      let r = (lo & 0x10) ? ((lo - 6) & 0x0f) | ((this.a & 0xf0) - (v & 0xf0) - 0x10) : (lo & 0x0f) | ((this.a & 0xf0) - (v & 0xf0));
      if (r & 0x100) r -= 0x60;
      this.flag(C, t >= 0);
      this.nz(t & 0xff);
      this.flag(V, ((this.a ^ t) & 0x80) && ((this.a ^ v) & 0x80));
      this.a = r & 0xff;
      return;
    }
    this.flag(V, (this.a ^ v) & (this.a ^ t) & 0x80);
    this.flag(C, t >= 0);
    this.a = this.nz(t & 0xff);
  }
  cmp(r, v) { const t = r - v; this.flag(C, t >= 0); this.nz(t & 0xff); }
  /** One instruction; returns its cycles. */
  step() {
    if (this.jammed) return 2;
    const op = OPS[this.rd(this.pc)];
    const at = this.pc;
    this.pc = (this.pc + 1) & 0xffff;
    let cyc = op.c, addr = 0, cross = false;
    const byte = () => { const v = this.rd(this.pc); this.pc = (this.pc + 1) & 0xffff; return v; };
    const word = () => { const lo = byte(); return lo | (byte() << 8); };
    switch (op.mode) {
      case 'imm': addr = this.pc; this.pc = (this.pc + 1) & 0xffff; break;
      case 'zp': addr = byte(); break;
      case 'zpx': addr = (byte() + this.x) & 0xff; break;
      case 'zpy': addr = (byte() + this.y) & 0xff; break;
      case 'abs': addr = word(); break;
      case 'abx': { const b0 = word(); addr = (b0 + this.x) & 0xffff; cross = (b0 & 0xff00) !== (addr & 0xff00); break; }
      case 'aby': { const b0 = word(); addr = (b0 + this.y) & 0xffff; cross = (b0 & 0xff00) !== (addr & 0xff00); break; }
      case 'izx': { const z = (byte() + this.x) & 0xff; addr = this.rd(z) | (this.rd((z + 1) & 0xff) << 8); break; }
      case 'izy': { const z = byte(); const b0 = this.rd(z) | (this.rd((z + 1) & 0xff) << 8); addr = (b0 + this.y) & 0xffff; cross = (b0 & 0xff00) !== (addr & 0xff00); break; }
      case 'ind': { const p = word(); addr = this.rd(p) | (this.rd((p & 0xff00) | ((p + 1) & 0xff)) << 8); break; } // the page-wrap bug
      case 'rel': { const o = byte(); addr = (this.pc + (o < 0x80 ? o : o - 0x100)) & 0xffff; break; }
      default: break;
    }
    if (cross && CROSS.has(op.m)) cyc++;
    const M = () => this.rd(addr);
    const branch = (cond) => { if (cond) { cyc += ((this.pc & 0xff00) !== (addr & 0xff00)) ? 2 : 1; this.pc = addr; } };
    // read-modify-write on memory or the accumulator
    const rmw = (f) => { if (op.mode === 'acc') { this.a = f(this.a); return this.a; } const v = M(); this.wr(addr, v); const r = f(v); this.wr(addr, r); return r; };
    const asl = (v) => { this.flag(C, v & 0x80); return this.nz((v << 1) & 0xff); };
    const lsr = (v) => { this.flag(C, v & 1); return this.nz(v >> 1); };
    const rol = (v) => { const r = ((v << 1) | (this.p & C)) & 0xff; this.flag(C, v & 0x80); return this.nz(r); };
    const ror = (v) => { const r = (v >> 1) | ((this.p & C) << 7); this.flag(C, v & 1); return this.nz(r); };
    const hiPlus1 = () => (((addr >> 8) + 1) & 0xff);
    switch (op.m) {
      case 'LDA': this.a = this.nz(M()); break;
      case 'LDX': this.x = this.nz(M()); break;
      case 'LDY': this.y = this.nz(M()); break;
      case 'STA': this.wr(addr, this.a); break;
      case 'STX': this.wr(addr, this.x); break;
      case 'STY': this.wr(addr, this.y); break;
      case 'TAX': this.x = this.nz(this.a); break;
      case 'TAY': this.y = this.nz(this.a); break;
      case 'TXA': this.a = this.nz(this.x); break;
      case 'TYA': this.a = this.nz(this.y); break;
      case 'TSX': this.x = this.nz(this.s); break;
      case 'TXS': this.s = this.x; break;
      case 'PHA': this.push(this.a); break;
      case 'PHP': this.push(this.p | B | U); break;
      case 'PLA': this.a = this.nz(this.pull()); break;
      case 'PLP': this.p = (this.pull() & ~B) | U; break;
      case 'AND': this.a = this.nz(this.a & M()); break;
      case 'ORA': this.a = this.nz(this.a | M()); break;
      case 'EOR': this.a = this.nz(this.a ^ M()); break;
      case 'ADC': this.adc(M()); break;
      case 'SBC': this.sbc(M()); break;
      case 'CMP': this.cmp(this.a, M()); break;
      case 'CPX': this.cmp(this.x, M()); break;
      case 'CPY': this.cmp(this.y, M()); break;
      case 'BIT': { const v = M(); this.flag(Z, !(this.a & v)); this.p = (this.p & ~(N | V)) | (v & (N | V)); break; }
      case 'INC': rmw((v) => this.nz((v + 1) & 0xff)); break;
      case 'DEC': rmw((v) => this.nz((v - 1) & 0xff)); break;
      case 'INX': this.x = this.nz((this.x + 1) & 0xff); break;
      case 'INY': this.y = this.nz((this.y + 1) & 0xff); break;
      case 'DEX': this.x = this.nz((this.x - 1) & 0xff); break;
      case 'DEY': this.y = this.nz((this.y - 1) & 0xff); break;
      case 'ASL': rmw(asl); break;
      case 'LSR': rmw(lsr); break;
      case 'ROL': rmw(rol); break;
      case 'ROR': rmw(ror); break;
      case 'JMP': this.pc = addr; break;
      case 'JSR': { const ret = (this.pc - 1) & 0xffff; this.push(ret >> 8); this.push(ret & 0xff); this.pc = addr; break; }
      case 'RTS': { const lo = this.pull(); this.pc = ((lo | (this.pull() << 8)) + 1) & 0xffff; break; }
      case 'RTI': { this.p = (this.pull() & ~B) | U; const lo = this.pull(); this.pc = lo | (this.pull() << 8); break; }
      case 'BRK': this.pc = (this.pc + 1) & 0xffff; this.interrupt(0xfffe, true); break;
      case 'BPL': branch(!(this.p & N)); break;
      case 'BMI': branch(this.p & N); break;
      case 'BVC': branch(!(this.p & V)); break;
      case 'BVS': branch(this.p & V); break;
      case 'BCC': branch(!(this.p & C)); break;
      case 'BCS': branch(this.p & C); break;
      case 'BNE': branch(!(this.p & Z)); break;
      case 'BEQ': branch(this.p & Z); break;
      case 'CLC': this.p &= ~C; break;
      case 'SEC': this.p |= C; break;
      case 'CLI': this.p &= ~I; break;
      case 'SEI': this.p |= I; break;
      case 'CLD': this.p &= ~D; break;
      case 'SED': this.p |= D; break;
      case 'CLV': this.p &= ~V; break;
      case 'NOP': if (op.mode !== 'imp' && op.mode !== 'imm') M(); break;
      // the undocumented ones
      case 'SLO': { const r = rmw(asl); this.a = this.nz(this.a | r); break; }
      case 'RLA': { const r = rmw(rol); this.a = this.nz(this.a & r); break; }
      case 'SRE': { const r = rmw(lsr); this.a = this.nz(this.a ^ r); break; }
      case 'RRA': { const r = rmw(ror); this.adc(r); break; }
      case 'SAX': this.wr(addr, this.a & this.x); break;
      case 'LAX': { const v = op.mode === 'imm' ? (this.a | 0xee) & M() : M(); this.a = this.x = this.nz(v); break; }
      case 'DCP': { const r = rmw((v) => (v - 1) & 0xff); this.cmp(this.a, r); break; }
      case 'ISC': { const r = rmw((v) => (v + 1) & 0xff); this.sbc(r); break; }
      case 'ANC': this.a = this.nz(this.a & M()); this.flag(C, this.a & 0x80); break;
      case 'ALR': this.a = lsr(this.a & M()); break;
      case 'ARR': { const t = this.a & M(); this.a = this.nz((t >> 1) | ((this.p & C) << 7)); this.flag(C, this.a & 0x40); this.flag(V, ((this.a >> 6) ^ (this.a >> 5)) & 1); break; }
      case 'SBX': { const t = (this.a & this.x) - M(); this.flag(C, t >= 0); this.x = this.nz(t & 0xff); break; }
      case 'XAA': this.a = this.nz((this.a | 0xee) & this.x & M()); break;
      case 'LAS': this.a = this.x = this.s = this.nz(M() & this.s); break;
      case 'SHA': this.wr(addr, this.a & this.x & hiPlus1()); break;
      case 'SHX': this.wr(addr, this.x & hiPlus1()); break;
      case 'SHY': this.wr(addr, this.y & hiPlus1()); break;
      case 'TAS': this.s = this.a & this.x; this.wr(addr, this.s & hiPlus1()); break;
      case 'JAM': this.jammed = true; this.pc = at; break;
      default: break;
    }
    return cyc;
  }
}

// ------------------------------------------------------------------ the C64 around it
class Cia {
  constructor() { this.reset(); }
  reset() {
    this.ta = { latch: 0xffff, counter: 0xffff, run: false, oneShot: false };
    this.tb = { latch: 0xffff, counter: 0xffff, run: false, oneShot: false, countTa: false };
    this.icr = 0; this.mask = 0; this.regs = new Uint8Array(16);
  }
  get line() { return !!(this.icr & this.mask & 0x1f); }
  timer(t, n, bit) {
    let under = 0;
    if (!t.run) return 0;
    let c = t.counter - n;
    while (c < 0) {
      under++;
      this.icr |= bit;
      if (t.oneShot) { t.run = false; c = t.latch; break; }
      c += t.latch + 1;
    }
    t.counter = c;
    return under;
  }
  tick(n) {
    const u = this.timer(this.ta, n, 1);
    if (this.tb.countTa) { if (u) this.timer(this.tb, u, 2); } else this.timer(this.tb, n, 2);
  }
  read(r) {
    switch (r) {
      case 0x0: case 0x1: return 0xff; // no keys, no joystick
      case 0x4: return this.ta.counter & 0xff;
      case 0x5: return this.ta.counter >> 8;
      case 0x6: return this.tb.counter & 0xff;
      case 0x7: return this.tb.counter >> 8;
      case 0xd: { const v = this.icr | (this.line ? 0x80 : 0); this.icr = 0; return v; }
      case 0xe: return (this.regs[0xe] & ~1) | (this.ta.run ? 1 : 0);
      case 0xf: return (this.regs[0xf] & ~1) | (this.tb.run ? 1 : 0);
      default: return this.regs[r];
    }
  }
  write(r, v) {
    this.regs[r] = v;
    const ctl = (t, val) => {
      t.oneShot = !!(val & 8);
      if (val & 0x10) t.counter = t.latch;
      t.run = !!(val & 1);
    };
    switch (r) {
      case 0x4: this.ta.latch = (this.ta.latch & 0xff00) | v; break;
      case 0x5: this.ta.latch = (this.ta.latch & 0xff) | (v << 8); if (!this.ta.run) this.ta.counter = this.ta.latch; break;
      case 0x6: this.tb.latch = (this.tb.latch & 0xff00) | v; break;
      case 0x7: this.tb.latch = (this.tb.latch & 0xff) | (v << 8); if (!this.tb.run) this.tb.counter = this.tb.latch; break;
      case 0xd: if (v & 0x80) this.mask |= v & 0x1f; else this.mask &= ~(v & 0x1f); break;
      case 0xe: ctl(this.ta, v); break;
      case 0xf: ctl(this.tb, v); this.tb.countTa = (v & 0x60) === 0x40; break;
      default: break;
    }
  }
}

/** Our own entry stubs where the KERNAL has its interrupt code (no Commodore ROM). */
function kernalStubs() {
  const k = new Uint8Array(0x2000).fill(0x60); // RTS everywhere else: a call into the KERNAL returns at once
  const put = (addr, bytes) => k.set(bytes, addr - 0xe000);
  put(0xea31, [0x4c, 0x7e, 0xea]); // JMP $EA7E (the handler's end)
  k.fill(0xea, 0xea34 - 0xe000, 0xea7e - 0xe000); // NOPs: a jump into the handler's middle ($EA7B: the keyboard) ends it too
  put(0xea7e, [0xad, 0x0d, 0xdc, 0x68, 0xa8, 0x68, 0xaa, 0x68, 0x40]); // LDA $DC0D; PLA TAY PLA TAX PLA RTI
  put(0xfebc, [0x68, 0xa8, 0x68, 0xaa, 0x68, 0x40]); // the NMI handler's end: PLA TAY PLA TAX PLA RTI
  put(0xfe43, [0x78, 0x6c, 0x18, 0x03]); // NMI: SEI; JMP ($0318)
  put(0xfe47, [0x40]); // RTI
  put(0xfe66, [0x4c, 0x81, 0xea]); // BRK: JMP $EA81
  put(0xff48, [0x48, 0x8a, 0x48, 0x98, 0x48, 0xba, 0xbd, 0x04, 0x01, 0x29, 0x10, 0xf0, 0x03, 0x6c, 0x16, 0x03, 0x6c, 0x14, 0x03]); // IRQ entry
  put(0xfffa, [0x43, 0xfe, 0x00, 0x00, 0x48, 0xff]); // NMI, reset, IRQ vectors
  return k;
}
const KERNAL = kernalStubs();

export class C64 {
  constructor({ ntsc = false, sids = [0xd400], onSid = null } = {}) {
    this.video = ntsc ? NTSC : PAL;
    this.ram = new Uint8Array(0x10000);
    this.cycles = 0;
    this.cia1 = new Cia(); this.cia2 = new Cia();
    this.vic = { regs: new Uint8Array(0x40), compare: 0, status: 0, enable: 0, line: 0 };
    this.sids = sids.filter(Boolean);
    this.sidRegs = this.sids.map(() => new Uint8Array(0x20));
    this.onSid = onSid;
    this.nmiLine = false;
    this.noise = 0x7ffff8;
    this.ram[0] = 0x2f; this.ram[1] = 0x37;
    // the KERNAL's vectors in RAM
    this.ram.set([0x31, 0xea, 0x66, 0xfe, 0x47, 0xfe], 0x314);
    this.cpu = new Cpu(this);
  }
  get port() { return this.ram[1] | ~this.ram[0]; }
  io() { const p = this.port & 7; return (p & 3) !== 0 && (p & 4) !== 0; }
  sidAt(a) {
    // the tune's extra SIDs first (exact 32-byte windows), then the first one with its mirrors over D400-D7FF
    for (let i = 1; i < this.sids.length; i++) if (a >= this.sids[i] && a < this.sids[i] + 0x20) return [i, a - this.sids[i]];
    if (a >= 0xd400 && a < 0xd800) return [0, a & 0x1f];
    return null;
  }
  read(a) {
    if (a >= 0xd000 && a < 0xe000 && this.io()) return this.ioRead(a);
    if (a >= 0xe000 && (this.port & 2)) return KERNAL[a - 0xe000];
    return this.ram[a];
  }
  write(a, v) {
    if (a >= 0xd000 && a < 0xe000 && this.io()) { this.ioWrite(a, v); return; }
    this.ram[a] = v;
  }
  ioRead(a) {
    const s = this.sidAt(a);
    if (s) {
      const [i, r] = s;
      if (r === 0x1b) { this.noise = ((this.noise << 1) | (((this.noise >> 22) ^ (this.noise >> 17)) & 1)) & 0x7fffff; return (this.noise >> 15) & 0xff; } // OSC 3: a noise-like value
      if (r === 0x1c) return 0; // ENV 3
      if (r === 0x19 || r === 0x1a) return 0xff; // paddles
      return this.sidRegs[i][r] ?? 0;
    }
    if (a < 0xd400) {
      const r = a & 0x3f;
      if (r === 0x11) return (this.vic.regs[0x11] & 0x7f) | ((this.vic.line >> 1) & 0x80);
      if (r === 0x12) return this.vic.line & 0xff;
      if (r === 0x19) return this.vic.status | 0x70 | (this.vic.status & this.vic.enable & 0xf ? 0x80 : 0);
      if (r === 0x1a) return this.vic.enable | 0xf0;
      return this.vic.regs[r];
    }
    if (a >= 0xdc00 && a < 0xdd00) return this.cia1.read(a & 0xf);
    if (a >= 0xdd00 && a < 0xde00) return this.cia2.read(a & 0xf);
    return 0;
  }
  ioWrite(a, v) {
    const s = this.sidAt(a);
    if (s) {
      const [i, r] = s;
      this.sidRegs[i][r] = v;
      if (r <= 0x18) this.onSid?.(i, r, v, this.cycles);
      return;
    }
    if (a < 0xd400) {
      const r = a & 0x3f;
      this.vic.regs[r] = v;
      if (r === 0x11) this.vic.compare = (this.vic.compare & 0xff) | ((v & 0x80) << 1);
      if (r === 0x12) this.vic.compare = (this.vic.compare & 0x100) | v;
      if (r === 0x19) this.vic.status &= ~(v & 0xf);
      if (r === 0x1a) this.vic.enable = v & 0xf;
      return;
    }
    if (a >= 0xdc00 && a < 0xdd00) this.cia1.write(a & 0xf, v);
    else if (a >= 0xdd00 && a < 0xde00) this.cia2.write(a & 0xf, v);
  }
  /** Time passes: timers, the raster line, its interrupt. */
  tick(n) {
    const { lines, lineCycles } = this.video;
    const before = Math.floor(this.cycles / lineCycles);
    this.cycles += n;
    const after = Math.floor(this.cycles / lineCycles);
    if (after > before) {
      // the raster interrupt: the compare line among the lines just begun
      const crossed = after - before;
      const dist = (this.vic.compare - ((before + 1) % lines) + lines) % lines;
      if (this.vic.compare < lines && (crossed >= lines || dist < crossed)) this.vic.status |= 1;
      this.vic.line = after % lines;
    }
    this.cia1.tick(n); this.cia2.tick(n);
  }
  get irqLine() { return this.cia1.line || !!(this.vic.status & this.vic.enable & 1); }
}

// ------------------------------------------------------------------ playing a tune
const TRAP = 0x0000; // a return address no tune runs code at (the 6510's own port)
/** The 6510 port's value a PSID tune starts with (the PSID format's rule by where init and play sit). */
function psidBank(tune) {
  const area = (a) => (a >= 0xa000 && a < 0xc000 ? 0x36 : a >= 0xd000 && a < 0xe000 ? 0x34 : a >= 0xe000 ? 0x35 : 0x37);
  const banks = [tune.init, tune.play].filter(Boolean).map(area);
  return banks.includes(0x34) ? 0x34 : banks.includes(0x35) ? 0x35 : banks.includes(0x36) ? 0x36 : 0x37;
}

/**
 * A tune's song made into frames of SID writes. Throws for what it cannot play (MUS data, a BASIC tune).
 * opts: { song (1-based, default the tune's start song), maxInit (cycles the init may take, default 20 M) }
 */
export function createPlayer(tune, { song = tune.start, maxInit = 20000000 } = {}) {
  if (tune.mus) throw new Error('This file holds music data for a separate player (MUS): not playable here.');
  if (tune.basic) throw new Error('This tune runs in C64 BASIC: not playable here.');
  const ntsc = isNtsc(tune);
  const writes = [];
  const m = new C64({ ntsc, sids: [0xd400, tune.sid2, tune.sid3], onSid: (chip, reg, v, at) => writes.push([chip, reg, v, at]) });
  m.ram.set(tune.data, tune.load);
  const cpu = m.cpu;
  const frameCycles = m.video.lines * m.video.lineCycles;
  const irqDriven = tune.type === 'RSID' || !tune.play;
  if (tune.type === 'PSID') m.ram[1] = psidBank(tune);
  // CIA 1 as the KERNAL leaves it: timer A at about 60 Hz with its interrupt on
  m.cia1.write(0x4, 0x25); m.cia1.write(0x5, 0x40); m.cia1.write(0xd, 0x81); m.cia1.write(0xe, 0x11);
  if (!irqDriven) m.cia1.write(0xd, 0x01); // a called player gets no interrupts of its own
  let depth = 0; // interrupt nesting (an interrupt-driven frame ends when it returns to 0)
  let nmiWas = false;
  const service = () => {
    if (m.cia2.line && !nmiWas) { nmiWas = true; depth++; return cpu.interrupt(0xfffa); }
    if (!m.cia2.line) nmiWas = false;
    if (!(cpu.p & I) && m.irqLine) { depth++; return cpu.interrupt(0xfffe); }
    return 0;
  };
  const enter = (pc, a) => {
    cpu.pc = pc; cpu.a = a; cpu.x = 0; cpu.y = 0;
    cpu.push(((TRAP - 1) >> 8) & 0xff); cpu.push((TRAP - 1) & 0xff);
  };
  /** Call code with interrupts off until it returns to TRAP or `cycles` pass; returns whether it returned. */
  const call = (pc, a, cycles) => {
    enter(pc, a);
    cpu.p |= I;
    const end = m.cycles + cycles;
    while (m.cycles < end) {
      if (cpu.pc === TRAP) return true;
      m.tick(cpu.step());
      if (cpu.jammed) throw new Error('The tune stopped the 6510 (a JAM opcode).');
    }
    cpu.s = 0xff; // it did not return: start the next call on a clean stack
    return false;
  };
  // init: a called player's returns first; a tune that runs on its own starts with it, interrupts on, as after SYS
  cpu.s = 0xff;
  if (irqDriven) { enter(tune.init, song - 1); cpu.p &= ~I; }
  else if (!call(tune.init, song - 1, maxInit)) throw new Error('The tune\'s init did not return.');
  const initWrites = writes.splice(0);
  let at = 0;
  const period = () => {
    if (irqDriven) return frameCycles;
    if (!usesCia(tune, song)) return frameCycles;
    return (m.cia1.ta.latch || 0x4025) + 1;
  };
  let first = true;
  const ciaDriven = !irqDriven && usesCia(tune, song);
  /** The next frame: the writes of one play call (or one interrupt), with when it starts (cycles from the start). */
  function next() {
    const out = first ? initWrites.splice(0) : [];
    first = false;
    const start = at;
    if (!irqDriven) {
      const p = period();
      const before = m.cycles;
      call(tune.play, 0, p * 4);
      const used = m.cycles - before;
      if (used < p) m.tick(p - used);
      at += p;
      out.push(...writes.splice(0));
      return { at: start, writes: out.map(([c, r, v]) => [c, r, v]), period: p };
    }
    // on its own: run until an interrupt returns (a quarter frame at the least) or a frame passes
    const from = m.cycles;
    const min = from + (frameCycles >> 2), max = from + frameCycles;
    while (m.cycles < max) {
      let n = 0;
      if (cpu.pc === TRAP) n = 8; // init returned: the main program only waits for interrupts
      else {
        const op = OPS[m.read(cpu.pc)].m;
        n = cpu.step();
        if (op === 'RTI' && depth > 0) { depth--; if (!depth) { m.tick(n); if (m.cycles >= min) break; continue; } }
        if (cpu.jammed) throw new Error('The tune stopped the 6510 (a JAM opcode).');
      }
      m.tick(n);
      const k = service();
      if (k) m.tick(k);
    }
    at += m.cycles - from;
    out.push(...writes.splice(0));
    return { at: start, writes: out.map(([c, r, v]) => [c, r, v]), period: m.cycles - from };
  }
  return {
    next, song, clock: m.video.clock, frameCycles, machine: m,
    mode: irqDriven ? 'interrupts' : ciaDriven ? 'CIA timer' : 'vertical blank',
    get rate() { return m.video.clock / period(); },
  };
}
