// A Deton8 on a pretend serial port: the demo and the tests. It answers as the unit's program R11 does (compared with it in
// tests/twisted-electrons-deton8-emu.test.js). The patterns are made up.
import { FakePort, fakeSerial } from '../../core/link/fake-serial.js';
import * as D from './twisted-electrons-deton8-data.js';

const NEED = { 0x50: 26, 0x51: 2, 0x54: 24, 0x55: 10, 0x70: 2 };
export const demoPatterns = () => D.upTo(D.PATTERNS).map((n) => { const d = D.initPattern(n); for (const i of D.upTo(16)) { if (i % 4 === 0 || (n % 3 === 1 && i === 10)) D.setHit(d, 0, i, 1); if (i % 8 === 4) D.setHit(d, n % 2 ? 3 : 1, i, 1); if (i % 2 === 0 || (n % 4 === 2 && i > 11)) D.setHit(d, 2, i, 1); if ((i * 3 + n) % 7 === 0) D.setHit(d, 4 + n % 3, i, 1); if (n > 3 && i % 8 === 6) D.setHit(d, 7, i, 1); } return d; });
export class FakeDeton8 {
  constructor() { Object.assign(this, { patterns: demoPatterns(), song: Uint8Array.from([2, 0, 1, ...new Array(14).fill(0)]), settings: Uint8Array.of(10, 0, 0), pattern: 0, playing: false, dirty: 0, saves: 0, log: [], buf: [], kit: null }); this.port = new FakePort({ vendorId: D.VENDOR, productId: D.PRODUCT, hear: (b) => this.hear(b) }); }
  say(tag) { return tag === 'CH' ? D.packet('CH', this.song) : D.packet('SE', this.settings); }
  tell(n) { return D.packet('PT', [n, 16, 8, ...this.patterns[n].subarray(0, 16)]); }
  /** One message after another, each when all its bytes are there; what is none is dropped. */
  hear(bytes) {
    const out = [], b = this.buf; b.push(...bytes);
    while (b.length) {
      if (this.kit) { const n = this.kit.length < D.KIT_BYTES ? D.BLOCK : D.INFO; if (b.length < n) break; this.kit.push(...b.splice(0, n)); if (this.kit.length < D.KIT_BYTES) out.push(Uint8Array.of(1)); else if (n === D.INFO) { this.loaded = Uint8Array.from(this.kit); this.kit = null; } continue; }
      if (b.length < (NEED[b[0]] ?? 1)) break; const m = Uint8Array.from(b.splice(0, NEED[b[0]] ?? 1)); this.log.push(m); if (this.quiet?.(m)) continue; out.push(...this.answer(m));
    }
    return this.spoil ? out.map(this.spoil) : out;
  }
  answer(m) {
    const ok = () => D.refused(m) === '', d = m.subarray(6, -1);
    switch (m[0]) {
      case 0x50: if (!ok()) return []; this.patterns[d[0]].set(d.subarray(3)); this.dirty = 1; return [this.tell(d[0])];
      case 0x51: if (m[1] > 15) return []; this.song[0] = 1; this.song[1] = m[1]; if (!this.playing) this.pattern = m[1]; this.dirty = 1; return [this.tell(m[1])];
      case 0x52: this.kit = []; return [Uint8Array.of(1)];
      case 0x53: if (this.dirty) { this.dirty = 0; this.saves++; } return [];
      case 0x54: if (!ok()) return []; this.song.set(d); if (!this.playing) this.pattern = d[1]; this.dirty = 1; return [this.say('CH')];
      case 0x55: if (!ok()) return []; this.settings.set(d); this.dirty = 1; return [this.say('SE')];
      case 0x70: { const n = m[1] === 255 ? this.pattern : m[1]; return n < 16 ? [this.tell(n)] : []; }
      case 0x71: return [this.say('CH')];
      case 0x72: return [this.say('SE')];
      default: return [];
    }
  }
}
export function deton8Serial(unit = new FakeDeton8(), allowed = true) { return Object.assign(fakeSerial({ ports: [unit.port], allowed }), { unit }); }
