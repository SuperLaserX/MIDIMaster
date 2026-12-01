// The Virus TI Snow host board around the uPSD3212 core (upsd.mjs), enough to run the Snow's host OS (vti_snow.bin of
// the Virus TI Software Suite 5.1.7) from reset and talk MIDI to it: the receiver of the editor's SysEx is the host OS's
// own (the MIDI byte handler, the state machine at 3216 / the request kinds at 3B8D, the store routines 366D / 3696;
// docs/devices/access-virus-snow.md), so this board is the check that stands in for a hardware check.
//
// Memory, from the OS code:
//   code 0000-7FFF   section F000 (common code)
//   code 8000-FFFF   the page the PSD page register (XRAM 02E0, bits 0-6; routine 5471) selects: page p is image
//                    section p (decimal): 1-13 the host banks F001-F013, 20-35 the DSP program F020-F035, 60-61 the USB
//                    controller's code, 64-71 the ROM sounds P064-P071 (read with MOVC: slot address 5AB5, page 40h +
//                    2 x bank + slot / 64); anything else reads FFh (erased flash), except page 3Fh (below)
//   XRAM 0000-7FFF   RAM, with the DSP host ports (HI08) at 0000-0007 / 0100-0107, the PSD registers at 0200-02FF
//                    (page register 02E0) and the panel at 20xx while P3.4 is low (routines 5A0A-5A44, 5AEC)
//   XRAM 8000-FFFF   the data page the same register selects: pages 2-9 the RAM single banks (S002-S009, slot address
//                    5A52: page 2 + 2 x bank + slot / 64, 512 bytes a slot), 0Ah-0Dh the multis' part singles
//                    (S010-S013), 0Eh the multis (S014), 0Fh the remote templates (5EC8: 8000 + 400h x t + 20h x k)
//
// Page 3Fh: the start-up (4CB1) reads code page 3Fh byte 8000 and runs the update code (51A4) unless it is 0. That page
// (section F063) is not in the OS image; the updater writes the image's sections and the unit then starts normally, so
// it reads 0 here.
//
// The DSP is a stand-in (Dsp below): it takes the words the host writes (its program, presets, parameter changes) and
// answers nothing unless asked; it plays no sound. The USB controller (UART1, 9-bit packets) is a stand-in too
// (Usb below): it delivers USB-MIDI events from the computer as the controller's firmware does (4 bytes, the first with
// bit 8 set: cable / code index, then the MIDI bytes) and collects what the host sends to the computer.
import { UPSD3212 } from './upsd.mjs';

export class Dsp {
  constructor(n) { this.n = n; this.icr = 0; this.cvr = 0; this.out = []; this.words = []; this.txb = [0, 0, 0]; this.rxb = [0, 0, 0]; this.rxValid = false; this.log = null; this.midi = []; }
  rxAvailable() { if (!this.rxValid && this.out.length) { const w = this.out.shift(); this.rxb = [(w >> 16) & 0xff, (w >> 8) & 0xff, w & 0xff]; this.rxValid = true; } return this.rxValid; }
  get hreq() { return this.rxAvailable(); }
  read(r) {
    switch (r) {
      case 0: return this.icr;
      case 1: return this.cvr;
      case 2: return (this.rxAvailable() ? 1 : 0) | 0x06; // RXDF, TXDE, TRDY
      case 3: return 0x0f;
      case 5: case 6: case 7: { this.rxAvailable(); const v = this.rxb[r - 5]; if (r === 7) this.rxValid = false; return v; }
      default: return 0xff;
    }
  }
  write(r, v) {
    switch (r) {
      case 0: this.icr = v; return;
      case 1: this.cvr = v; return;
      case 5: case 6: case 7: {
        this.txb[r - 5] = v;
        if (r === 7) {
          const w = (this.txb[0] << 16) | (this.txb[1] << 8) | this.txb[2];
          if (this.words.length < 200000) this.words.push(w);
          if (this.log) this.log(w, this.icr);
        }
        return;
      }
      default:
    }
  }
}

export class Board {
  /** sections: Map of section name ('F000', 'S002', 'P064' ...) -> 32 KB. */
  constructor(sections) {
    this.sections = sections;
    const ff = new Uint8Array(0x8000).fill(0xff);
    this.codePages = Array.from({ length: 128 }, (_, p) => {
      const name = p >= 64 ? `P${String(p).padStart(3, '0')}` : `F${String(p).padStart(3, '0')}`;
      return sections.get(name) || ff;
    });
    const upd = new Uint8Array(0x8000).fill(0xff); upd[0] = 0; this.codePages[0x3f] = upd;
    this.common = sections.get('F000');
    this.xram = new Uint8Array(0x8000);
    this.psd = new Uint8Array(0x100);
    this.data = Array.from({ length: 128 }, (_, p) => { const s = sections.get(`S${String(p).padStart(3, '0')}`); return s ? Uint8Array.from(s) : new Uint8Array(0x8000).fill(0xff); });
    this.dsp = [new Dsp(0), new Dsp(1)];
    this.panel = { reads: 0, writes: [] };
    // the 32 analog inputs the OS scans (144D): multiplexer P4.0-P4.2 x A/D channel 0-3 -> XRAM 1B00 + 4 x mux + channel
    this.adc = new Uint8Array(32).fill(0x80);
    this.hooks = new Map();
    this.log = null; // (kind, addr, value) for I/O the board does not know
    const self = this;
    this.cpu = new UPSD3212({
      code: (a) => (a < 0x8000 ? self.common[a] : self.codePages[self.psd[0xe0] & 0x7f][a & 0x7fff]),
      xread: (a) => self.xread(a),
      xwrite: (a, v) => self.xwrite(a, v),
      sfrRead: (a, rmw, c) => self.sfrRead(a, rmw, c),
      sfrWrite: (a, v, c) => self.sfrWrite(a, v, c),
    });
    // set by the boot code before the OS starts (not in the OS image): UART0 mode 1 with the receiver on, SMOD
    this.cpu.sfr[0x98 - 0x80] = 0x50;
    this.cpu.sfr[0x87 - 0x80] = 0x80;
    // P1.0: the USB controller's handshake for what the host sends it: the host sends a byte only while P1.0 differs from
    // its copy (IRAM bit 2A.3, UART1 transmit 2B4C-2B5C), and the controller toggles P1.0 for each byte it takes
    this.p10 = 0;
    this.lastP1 = 0xff; this.p1Toggles = 0; this.rx1Sent = 0;
    this.cpu.rx1Gate = () => this.p1Toggles >= this.rx1Sent;
    this.cpu.onRx1 = () => { this.rx1Sent++; };
    this.cpu.onTx1 = () => { this.p10 ^= 1; };
  }
  page() { return this.psd[0xe0] & 0x7f; }
  panelSelected() { return !(this.cpu.sfr[0xb0 - 0x80] & 0x10); }
  xread(a) {
    if (a >= 0x8000) return this.data[this.page()][a & 0x7fff];
    if (this.panelSelected() && (a & 0xff00) === 0x2000) { this.panel.reads++; return this.panelRead ? this.panelRead(a) : 0xff; }
    if (a < 0x0200) { if ((a & 0xf8) === 0) return this.dsp[a >> 8].read(a & 7); if (this.log) this.log('r', a); return 0xff; }
    if (a < 0x0300) return this.psd[a & 0xff];
    if (a < 0x0400 && this.log) this.log('r', a);
    return this.xram[a];
  }
  xwrite(a, v) {
    if (a >= 0x8000) { this.data[this.page()][a & 0x7fff] = v; return; }
    if (this.panelSelected() && (a & 0xff00) === 0x2000) { this.panel.writes.push([a, v]); if (this.panel.writes.length > 1000) this.panel.writes.shift(); return; }
    if (a < 0x0200) { if ((a & 0xf8) === 0) this.dsp[a >> 8].write(a & 7, v); else if (this.log) this.log('w', a, v); return; }
    if (a < 0x0300) { this.psd[a & 0xff] = v; return; }
    if (a === 0x0308) {
      // bit 7: the USB controller's reset (1B12, 1B34); once released, its firmware (loaded from the host over I2C,
      // 1E60 / 177B) runs and sends 55h, which the host waits for (1B2E)
      if ((this.xram[a] & 0x80) && !(v & 0x80)) this.cpu.sbuf2 = 0x55;
    } else if (a < 0x0400 && this.log) this.log('w', a, v);
    this.xram[a] = v;
  }
  sfrRead(a, rmw, c) {
    if (rmw) return undefined;
    const latch = c.sfr[a - 0x80];
    if (a === 0x90) return (latch & 0xfe) | (latch & this.p10);
    // the A/D converter (the panel knobs through a multiplexer on P4.0-P4.2, 144D): ACON 97h bit 0 = conversion done,
    // ADAT 96h the value (constant: nobody turns a knob)
    if (a === 0x97) return latch | 0x01;
    if (a === 0x96) return this.adc[(c.sfr[0xc0 - 0x80] & 7) * 4 + ((c.sfr[0x97 - 0x80] >> 2) & 3)];
    // P3.2: the DSP's host request (low while it has a word for the host)
    if (a === 0xb0) return (latch & ~0x04) | (this.dsp[0].hreq ? 0 : 0x04);
    return undefined;
  }
  sfrWrite(a, v) {
    // P1.1: the host toggles it after each byte it takes from the USB controller (UART1 receive 2AA5 -> 2B37); the
    // controller sends its next byte only after that (its flow control: a full MIDI ring leaves P1.1 as it is)
    if (a === 0x90) { if ((v ^ this.lastP1) & 0x02) this.p1Toggles++; this.lastP1 = v; }
  }
  /** Run n machine cycles (or until stop() returns true). */
  run(cycles, stop) {
    const c = this.cpu;
    const end = c.cycles + cycles;
    while (c.cycles < end) {
      // INT0 level triggered (IT0 = 0): IE0 follows the DSP's host request
      if (!(c.sfr[0x08] & 0x01)) { if (this.dsp[0].hreq) c.sfr[0x08] |= 0x02; else c.sfr[0x08] &= ~0x02; }
      const h = this.hooks.get(c.pc);
      if (h && h(c)) { const hi = c.pop(); const lo = c.pop(); c.pc = (hi << 8) | lo; continue; }
      c.step();
      if (stop && stop(c)) return true;
    }
    return false;
  }
}
