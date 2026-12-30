// A Leviasynth on a pretend serial port and MIDI input: the demo and the tests. It answers as ASM's specification 1.2.0 says;
// the program itself is encrypted, so this was never compared with a real one. The sounds are made up here.
import { FakePort, fakeSerial } from '../../core/link/fake-serial.js';
import * as X from './asm-leviasynth-codec.js';
import { set, get, applyCc, spread } from './asm-leviasynth-params.js';
import { initPatch, initMulti, NAME, CATEGORY, MULTI_NAME } from './asm-leviasynth-sound.js';

const NAMES = ['Glass Tide', 'Copper Bass', 'Slow Bloom', 'Night Train', 'Paper Bells', 'Wide Reeds', 'Hollow Keys', 'Pulse Garden'];
export const emptySeq = () => Uint8Array.from([12, 0, 0, 0, 12, 0, 1, 0, 0x41, 0x53, 0x4d, 0]);
export function demoSound(bank, slot) {
  const n = bank * X.SLOTS + slot; const d = initPatch(); NAME.set(d, `${NAMES[n % 8]} ${1 + (n >> 3)}`); CATEGORY.set(d, ['Pad', 'Bass', 'Pad', 'Lead', 'Keys', 'Keys', 'Keys', 'Arp'][n % 8]);
  set(d, 'AlgoSelect', 1 + ((n * 7) % 144)); spread(d, 1 + ((n * 7) % 144)); d[2] = n & 255; d[3] = n >> 8;
  for (let o = 0; o < 8; o++) { set(d, `Op[${o}].initLvl`, o === 0 ? 1024 : 100 * ((n + o) % 8)); set(d, `Op[${o}].Semi`, [0, 12, 0, -12, 7, 0, 24, 0][(n + o) % 8]); set(d, `Op[${o}].Waveform`, (n * o) % 30); }
  set(d, 'Flt1Cutoff', 300 + ((n * 37) % 700)); set(d, 'RvbDW', 200); return d;
}
export function demoMulti(bank, slot) { const n = bank * X.SLOTS + slot; const d = initMulti(); d[2] = n & 255; d[3] = n >> 8; return MULTI_NAME.set(d, `${NAMES[n % 8].split(' ')[0]} and ${NAMES[(n + 3) % 8].split(' ')[0]}`); }

export class FakeLeviasynth {
  constructor({ type = 5 } = {}) {
    Object.assign(this, { type, sounds: new Map(), multis: new Map(), flash: new Map(), log: [], burns: 0, inside: false, coming: null, going: null });
    this.reader = new X.Reader((m) => { const p = X.parse(m); if (p) this.out.push(...this.hear(p)); });
    this.port = new FakePort({ vendorId: 0x0a67, productId: { 5: 0x5023, 6: 0x5123 }[type], cut: 512, hear: (b) => { this.out = []; this.reader.push(b); return this.out; } });
  }
  sound(b, s) { const k = `${b}:${s}`; if (!this.sounds.has(k)) this.sounds.set(k, b < X.LOWER ? Uint8Array.from([...demoSound(b, s), ...emptySeq()]) : demoSound(b, s)); return this.sounds.get(k); }
  multi(b, s) { const k = `${b}:${s}`; if (!this.multis.has(k)) this.multis.set(k, demoMulti(b, s)); return this.multis.get(k); }
  answer(body) { const l = X.messages(Uint8Array.from(body)); if (l.length > 1) { this.going = l; return [l[0]]; } return l; }
  hear({ cmd, data }) {
    const { CMD } = X;
    if (cmd === CMD.ack) { const next = this.going?.[data[0] + 1]; if (!next) this.going = null; return next ? [next] : []; }
    if (cmd === CMD.piece) {
      const [i, n] = data; if (i === 0) this.coming = []; this.coming?.push(...data.slice(2)); const ok = [X.ack(i, n)]; if (i < n - 1) return ok;
      const b = Uint8Array.from(this.coming); this.coming = null; return [...this.hear({ cmd: X.rd16(b, 0), data: b.slice(2) }), ...ok]; // the answer before the last acknowledgment
    }
    this.log.push([cmd, data[0], data[1]]); if (this.quiet?.(cmd, data)) return [];
    const [b, s] = data; const say = (x) => this.answer([(cmd + 1) & 255, 0, ...x]);
    switch (cmd) {
      case CMD.info: return say([120, 0, this.type, 0, 100, 0]);
      case CMD.start: this.inside = true; return say([]);
      case CMD.end: this.inside = false; return say([]);
      case CMD.banks: return say([...Array.from(X.BANK_LIST, (c) => c.charCodeAt(0)), 0]);
      case CMD.read: return this.inside && b < X.BANKS && s < X.SLOTS ? say([b, s, ...this.sound(b, s)]) : [];
      case CMD.readMulti: return this.inside && b < X.MULTI_BANKS && s < X.SLOTS ? say([b, s, ...this.multi(b, s)]) : [];
      case CMD.write: {
        if (!this.inside) return []; const d = data.slice(2, 2 + X.PATCH); const n = b * X.SLOTS + s; d[2] = n & 255; d[3] = n >> 8; if (d[65] < 1 || d[65] > 32) d[65] = 1;
        const seq = data.slice(2 + X.PATCH); this.sounds.set(`${b}:${s}`, b < X.LOWER ? Uint8Array.from([...d, ...(X.seqOk(seq) ? seq : emptySeq())]) : d); return say([b, s]);
      }
      case CMD.writeMulti: { if (!this.inside) return []; const d = data.slice(2); const n = b * X.SLOTS + s; d[2] = n & 255; d[3] = n >> 8; this.multis.set(`${b}:${s}`, d); return say([b, s]); }
      case CMD.burn: this.burns += 1; return say([]);
      default: return [];
    }
  }
}
export const leviaSerial = ({ type = 5, unit = new FakeLeviasynth({ type }), allowed = true } = {}) => Object.assign(fakeSerial({ ports: [unit.port], allowed }), { unit });

/** The MIDI side: controllers and the choice of a sound. A dump is applied and stored where the unit stands, without an answer. */
export function simulate() {
  const st = { bank: 0, slot: 0, edit: demoSound(0, 0), stored: new Map(), heard: [] }; let msb = 0; let pieces = [];
  return {
    state: st,
    handle(raw) {
      const k = raw[0] & 0xf0;
      if (k === 0xb0) { if (raw[1] === 0) msb = raw[2]; else if (raw[1] === 32 && msb === 0) st.bank = raw[2]; else applyCc(st.edit, raw[1], raw[2]); return null; }
      if (k === 0xc0) { st.slot = raw[1]; if (st.bank < X.BANKS) st.edit = demoSound(st.bank, st.slot); return null; }
      const p = raw[0] === 0xf0 ? X.parseDump(raw) : null; if (!p) return null;
      pieces = p.part ? [...pieces, raw] : [raw];
      for (const x of X.joinDumps(pieces)) { const c = X.contentOf(x); if (c?.sound) { st.edit = c.sound; st.stored.set(`${st.bank}:${st.slot}`, c.sound); st.heard.push(get(c.sound, 'AlgoSelect')); } pieces = []; }
      return null;
    },
  };
}
