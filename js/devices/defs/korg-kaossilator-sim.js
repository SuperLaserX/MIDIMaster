// The demo unit: answers as the units' own programs do (tools/korg/kopro), with a short loop of our own in bank A.
import { pack, unpack } from './korg-ms2000.js';
import { MEMORIES, BANKS, MEMORY_SIZE, GLOBAL_SIZE, upTo, initMemory, initGlobal } from './korg-kaossilator-data.js';
import { makeHead, forUnit, dataLength, readHead, toData, HEAD } from './korg-kaossilator-loop.js';

function demoLoop() {
  const n = 24000, x = new Int16Array(n + 1); for (let i = 0; i < n; i++) { const t = i % 6000; x[i] = Math.round(9000 * Math.exp(-t / 900) * Math.sin(2 * Math.PI * (110 + 50 * Math.floor(i / 12000)) * (t / 48000))); } return { head: makeHead(n, 1), data: toData([x]) };
}
export function simulator({ product, programs, version }) {
  return ({ channel = 0 } = {}) => {
    const st = { global: initGlobal(), memories: upTo(MEMORIES).map((i) => { const d = initMemory(); d[0] = Math.floor((i * programs.length) / MEMORIES); d[7] = i; return d; }), loops: [demoLoop(), ...Array(BANKS - 1).fill(null)], out: null, into: null, program: 0, bank: 0, cc: {}, notes: [] };
    st.global[0x20] = channel; const ch = () => st.global[0x20] & 15, say = (fn, ...x) => { const o = [0xf0, 0x42, 0x30 | ch(), 0, 1, product, fn]; for (const b of x) if (typeof b === 'number') o.push(b); else for (const y of b) o.push(y); o.push(0xf7); return Uint8Array.from(o); };
    return {
      state: st,
      handle(b) {
        if (b[0] !== 0xf0) {
          if ((b[0] & 15) !== ch()) return null; const kind = b[0] & 0xf0, on = (n) => (st.global[0x10] >> n) & 1;
          if (kind === 0xb0 && b[1] === 32) st.bank = b[2]; else if (kind === 0xb0 && on(2)) st.cc[b[1]] = b[2]; if (kind === 0x90 && b[2] && on(3)) st.notes.push(b[1]);
          if (kind === 0xc0 && on(1) && st.bank * 128 + b[1] < programs.length) st.program = st.bank * 128 + b[1]; return null;
        }
        if (b[1] === 0x7e && b[3] === 6 && b[4] === 1 && (b[2] === 127 || b[2] === ch())) return [Uint8Array.from([0xf0, 0x7e, ch(), 6, 2, 0x42, product, 1, 0, 0, 0, version, 0, 1, 0xf7])];
        if (b[1] !== 0x42 || b[2] !== (0x30 | ch()) || b[3] || b[4] !== 1 || b[5] !== product || !((st.global[0x10] >> 4) & 1)) return null;
        const fn = b[6], n = b[7];
        if (fn === 0x0e) return [say(0x51, pack(st.global))]; if (fn === 0x1c && n < MEMORIES) return [say(0x4c, n, pack(st.memories[n]))];
        if (fn === 0x1e && n < BANKS) { const l = st.loops[n]; st.out = l; return [say(0x4e, n, pack(l ? l.head : Uint8Array.from([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x70, 0, 0, 127])))]; }
        if (fn === 0x27 && st.out) { const l = st.out; st.out = null; return [say(0x4f, 0, 0, pack(l.data))]; }
        if (fn === 0x51) { const d = unpack(b.slice(7, -1)); if (d.length !== GLOBAL_SIZE) return [say(0x22)]; const done = say(0x21); st.global = d; return [done]; }
        if (fn === 0x4c && n < MEMORIES) { const d = unpack(b.slice(8, -1)); if (d.length !== MEMORY_SIZE) return [say(0x22)]; st.memories[n] = d; return [say(0x21)]; }
        if (fn === 0x4e && n < BANKS) { const head = unpack(b.slice(8, -1)).slice(0, HEAD); if (!readHead(head)) return [say(0x22)]; st.into = { n, head }; return [say(0x27)]; }
        if (fn === 0x4f && st.into?.n === n) { const { head } = st.into, data = unpack(b.slice(9, -1)).slice(0, dataLength(head)); st.into = null; if (data.length !== dataLength(head)) return [say(0x22)]; st.loops[n] = { head: forUnit(head), data }; return [say(0x21)]; }
        return [say(0x22)];
      },
    };
  };
}
