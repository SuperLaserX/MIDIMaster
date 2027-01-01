// The demo unit: answers as the unit's own program does (tools/korg/kopro/machine.mjs, unit 'kp3'), with a short loop of our own in bank A.
import { pack, unpack } from './korg-ms2000.js';
import { MEMORIES, BANKS, MEMORY_SIZE, GLOBAL_SIZE, initMemory, initGlobal, setMotion } from './korg-kaosspad-data.js';
import { upTo } from './korg-kaossilator-data.js';
import { loopHead, readHead } from './korg-kaosspad-sample.js';
import { HEAD, dataLength, toData, framesOf } from './korg-kaoss-banks.js';

function demoLoop() {
  const head = loopHead(1200, 1), n = framesOf(head) + 1, x = new Int16Array(n); for (let i = 0; i < n; i++) { const t = i % 6000; x[i] = Math.round(9000 * Math.exp(-t / 900) * Math.sin(2 * Math.PI * (110 + 50 * Math.floor((i % 24000) / 12000)) * (t / 48000))); } return { head, data: toData([x]) };
}
/** A head as the unit gives it back: its own address and bank, and of a loop only as much as tempo and beats say. */
export function asKept(head) { const d = Uint8Array.from(head), h = readHead(d); d.fill(0, 0, 4); d[14] = 255; if (h.loop) { const n = (h.play + h.play / h.beats) * 1024; d.set([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255], 4); } return d; }
export function simulator({ product, programs, version, short = false }) {
  const ID = short ? [product] : [0, 1, product], F = 3 + ID.length, X = F + 1, from = X + (short ? 1 : 2);
  return ({ channel = 0 } = {}) => {
    const st = { global: initGlobal(), memories: upTo(MEMORIES).map((i) => { const d = initMemory(); d[0] = Math.floor((i * programs.length) / MEMORIES); return d; }), banks: [demoLoop(), ...Array(BANKS - 1).fill(null)], out: null, into: null, program: 0, bank: 0, cc: {}, notes: [] };
    setMotion(st.memories[0], upTo(80).map((i) => ({ x: Math.round(64 + 50 * Math.cos(i / 8)), y: Math.round(64 + 50 * Math.sin(i / 8)), touch: true }))); st.memories[0][1] = 1;
    st.global[0x20] = channel; const ch = () => st.global[0x20] & 15, say = (fn, ...x) => { const o = [0xf0, 0x42, 0x30 | ch(), ...ID, fn]; for (const b of x) if (typeof b === 'number') o.push(b); else for (const y of b) o.push(y); o.push(0xf7); return Uint8Array.from(o); };
    return {
      state: st,
      handle(b) {
        if (b[0] !== 0xf0) {
          if ((b[0] & 15) !== ch()) return null; const kind = b[0] & 0xf0, on = (n) => (st.global[0x10] >> n) & 1;
          if (kind === 0xb0 && b[1] === 32) st.bank = b[2]; else if (kind === 0xb0 && on(2)) st.cc[b[1]] = b[2]; if (kind === 0x90 && b[2] && on(3)) st.notes.push(b[1]);
          if (kind === 0xc0 && on(1)) st.program = Math.min(programs.length - 1, st.bank * 128 + b[1]); return null;
        }
        if (b[1] === 0x7e && b[3] === 6 && b[4] === 1 && (b[2] === 127 || b[2] === ch())) return [Uint8Array.from([0xf0, 0x7e, ch(), 6, 2, 0x42, product, short ? 0 : 1, 0, 0, 0, version, 0, 1, 0xf7])];
        if (b[1] !== 0x42 || b[2] !== (0x30 | ch()) || !ID.every((v, i) => b[3 + i] === v) || !((st.global[0x10] >> 4) & 1)) return null;
        const fn = b[F], n = b[X];
        if (fn === 0x0e) return [say(0x51, pack(st.global))]; if (fn === 0x1c && n < MEMORIES) return [say(0x4c, n, pack(st.memories[n]))];
        if (fn === 0x1e && n < BANKS) { const l = st.banks[n]; st.out = l; return [say(0x4e, n, pack(l ? l.head : Uint8Array.from([...Array(14).fill(0), 255, 0])))]; }
        if (fn === 0x27 && st.out) { const l = st.out; st.out = null; return [say(0x4f, 0, ...(short ? [] : [0]), pack(l.data))]; }
        if (fn === 0x51) { const d = unpack(b.slice(X, -1)); if (d.length !== GLOBAL_SIZE) return [say(0x22)]; const done = say(0x21); st.global = d; return [done]; }
        if (fn === 0x4c && n < MEMORIES) { const d = unpack(b.slice(X + 1, -1)).slice(0, MEMORY_SIZE); if (d.length !== MEMORY_SIZE) return [say(0x22)]; st.memories[n] = d; return [say(0x21)]; }
        if (fn === 0x4e && n < BANKS) { const head = unpack(b.slice(X + 1, -1)).slice(0, HEAD); if (!readHead(head)) return [say(0x22)]; st.into = { n, head }; return [say(0x27)]; }
        if (fn === 0x4f && st.into && (short || st.into.n === n)) { const { head, n: bank } = st.into, data = unpack(b.slice(from, -1)).slice(0, dataLength(head)); st.into = null; if (data.length !== dataLength(head)) return [say(0x22)]; const kept = asKept(head); st.banks[bank] = { head: kept, data: data.slice(0, dataLength(kept)) }; return [say(0x21)]; }
        return [say(0x22)];
      },
    };
  };
}
