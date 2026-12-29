// A hapiNES L on a pretend serial port: the demo and the tests. It answers as the unit's program R10 does (compared with it in
// tests/twisted-electrons-hapines-emu.test.js). The patterns are made up.
import { FakePort, fakeSerial } from '../../core/link/fake-serial.js';
import * as H from './twisted-electrons-hapines-data.js';

const { CMD, SET } = H;
export function demoMemory() {
  const m = new Uint8Array(H.MEMORY).fill(255), scale = [0, 3, 5, 7, 10];
  for (const n of H.upTo(H.PATTERNS)) {
    const d = H.initPattern(n), put = (p, i, s) => H.writeStep(d, p, i, { note: 0, octave: 1, slide: 0, rest: 0, end: 0, repeat: 0, ...s });
    for (const i of H.upTo(16)) { if (i % 4 === 0) put(0, i, { note: scale[(n + i / 4) % 5], octave: 1 }); if ((i * 3 + n) % 4 < 2) put(1, i, { note: scale[(i + n) % 5], octave: 2, slide: +(i % 8 === 6) }); if (i % 8 === 2) put(2, i, { note: scale[(i + n * 2) % 5], octave: 3 }); if (i % 4 === 0) put(3, i, { note: i % 8 ? 2 : 0, octave: 0 }); if (i === 14) put(3, i, { note: 6, octave: 0, repeat: 1 }); }
    if (n % 4 === 3) H.setLength(d, 12); for (const p of H.upTo(4)) m.set(d.subarray(p * 32, p * 32 + 32), H.blockAt(n, p));
  }
  const s = H.initSettings(); H.putSetting(s, SET.chainLast, 1); H.putSetting(s, SET.chain + 1, 1); m.set(s, H.SETTINGS_AT); return m;
}
export class FakeHapines {
  constructor({ memory = demoMemory() } = {}) {
    Object.assign(this, { memory: Uint8Array.from(memory), flash: Uint8Array.from(memory), pattern: 0, playing: 0, dirty: 0, log: [], saves: 0, buf: [] });
    this.port = new FakePort({ vendorId: H.VENDOR, productId: H.PRODUCT, hear: (b) => this.hear(b) });
  }
  /** The parser of the unit: at most 40 bytes of data. */
  hear(bytes) {
    const out = [], b = this.buf;
    for (const v of bytes) {
      if (b.length < 3) { if (v === [0x48, 0x4e, 0x4c][b.length]) b.push(v); else b.length = 0; continue; }
      b.push(v); if (b.length < 7) continue; const n = b[5] | b[6] << 8; if (n > 40) { b.length = 0; continue; } if (b.length < n + 8) continue;
      const m = Uint8Array.from(b); b.length = 0; this.log.push(m); let s = 0; for (const x of m.subarray(3, -1)) s += x; if (this.quiet?.(m)) continue;
      const a = (s & 255) === m.at(-1) ? this.answer(m[3], m.slice(7, -1)) : 2; out.push(typeof a === 'number' ? H.frame(0x7f, m[4], [m[3], a]) : H.frame(m[3] | 0x80, m[4], [...a]));
    }
    return this.spoil ? out.map(this.spoil) : out;
  }
  set(i, v) { this.dirty = 1; const o = H.SETTINGS_AT + (i >> 1); this.memory[o] = i & 1 ? (this.memory[o] & 15) | v << 4 : (this.memory[o] & 0xf0) | v; }
  answer(c, d) {
    const len = { 1: 0, 2: 0, 3: 9, 4: 34, 5: 2, 6: 0, 7: 1, 8: 0 }[c]; if (len === undefined) return 4; if (d.length !== len) return 1; const m = this.memory, st = m.subarray(H.SETTINGS_AT, H.SETTINGS_AT + 34);
    switch (c) {
      case CMD.status: return [1, 10, 0, 10, 4, 16, 16, this.pattern, 0, 0, H.stepTime(st), 0, H.setting(st, SET.chainLast), this.playing, this.dirty];
      case CMD.dump: return m;
      case CMD.step: { if (d[0] > 15 || d[1] > 3 || d[2] > 15) return 3; const o = H.blockAt(d[0], d[1]) + d[2]; m[o] = d[3] % 12 << 4 | (d[6] ? 8 : 0) | (d[5] ? 4 : 0) | (!d[1] && d[8] ? 1 : 0); m[o + 16] = (d[4] < 5 ? d[4] : 2) << 5 | Math.min(3, d[7]); this.dirty = 1; return []; }
      case CMD.block: if (d[0] > 15 || d[1] > 3) return 3; m.set(d.subarray(2), H.blockAt(d[0], d[1])); this.dirty = 1; return [];
      case CMD.setting: { let v = Math.min(15, d[1]); if (d[0] === SET.clockOut) v = d[1] === 14 ? 14 : 0; if (d[0] === SET.clockRate || d[0] === SET.midiRate) v = d[1] === 1 ? 1 : 0; if (d[0] >= SET.channel && d[0] < SET.channelsSet) { v = d[1] & 15; this.set(SET.channelsSet, 1); } this.set(d[0], v); return []; }
      case CMD.save: this.flash.set(m); this.dirty = 0; this.saves++; return [];
      case CMD.pattern: if (d[0] > 15) return 3; this.pattern = d[0]; this.set(SET.chainLast, 0); this.set(SET.chain, d[0]); return [];
      default: return [this.pattern, 0, 0, 0, this.playing, 0, 0, this.dirty];
    }
  }
}
export function hapinesSerial(unit = new FakeHapines(), allowed = true) { return Object.assign(fakeSerial({ ports: [unit.port], allowed }), { unit }); }
