// A POD xt for the tests: its own user-interface program (tools/line6/podxt_board.mjs) with a stand-in for the sound processor, which only keeps
// the edit buffer, the memory and the global settings. `available` is false where the program is not on this computer.
import fs from 'node:fs';

const ROOT = new URL('../../', import.meta.url), CODE = new URL('re/triage/podxt/code.bin', ROOT), DATA = new URL('re/triage/t2/PODxt_3_01.xtf.data.bin', ROOT), BOARD = new URL('tools/line6/podxt_board.mjs', ROOT);
export const available = fs.existsSync(CODE) && fs.existsSync(DATA) && fs.existsSync(BOARD);
const MODELS = { 0x0c: [0, 1], 0x4b: [3, 1], 0x3a: [4, 1], 0x58: [5, 1], 0x5b: [6, 1], 0x25: [15, 1], 0x47: [1, 2] };

export async function openUnit(sys = {}) {
  const { Pod } = await import(BOARD.href), img = fs.readFileSync(DATA), names = {};
  for (let a = 0x30000; a < 0x30f20; a += 8) { const p = (img.readUInt32BE(a + 4) & 0xffffff) * 2; if (p + 64 <= img.length) (names[img[a + 1]] ??= {})[img[a + 3]] = Array.from({ length: 32 }, (_, i) => img.readUInt16BE(p + 2 * i) & 127); }
  const st = { bank: Uint8Array.from(img.subarray(0xf0000, 0xf0000 + 384 * 160), (v) => v & 127), sys: { 0x10: 16, 0x1a: 1, ...sys }, log: [], addr: 0 }; st.buf = st.bank.slice(0, 160);
  let m = null; const pending = new Map(), at = (h, l) => (h << 7 | l) * 160;
  const pod = new Pod({
    code: fs.readFileSync(CODE), usb() {},
    dsp(v) {
      if (v === 0xf0) { m = []; return; } if (v !== 0xf7) { m?.push(v); return; } if (!m) return; const c = m, out = (...b) => pod.fromDsp([0xf0, ...b, 0xf7]); m = null; st.log.push(c);
      switch (c[0]) {
        case 0x54: st.buf[32 + c[1]] = c[2]; break; case 0x55: out(0x54, c[1], st.buf[32 + c[1]]); break;
        case 0x56: st.sys[c[1]] = c[2] << 12 | c[3] << 8 | c[4] << 4 | c[5]; break; case 0x57: { const x = st.sys[c[1]] || 0; out(0x56, c[1], (x >> 12) & 15, (x >> 8) & 15, (x >> 4) & 15, x & 15); break; }
        case 0x5c: st.buf.set(c.slice(1, 33)); break; case 0x5d: out(0x5c, ...(c[1] & 0x40 ? st.buf.subarray(0, 32) : st.bank.subarray(at(c[1], c[2]), at(c[1], c[2]) + 32))); break;
        case 0x59: { const [cat, k] = MODELS[c[1]] || [99, 1]; out(0x58, ...(names[cat]?.[st.buf[32 + c[1]] * k] || new Array(32).fill(32))); break; } case 0x5f: out(0x5e, c[1], 0); break;
        case 0x60: st.bank.set(st.buf, at(c[1], c[2])); out(0x50); break; case 0x61: st.buf.set(st.bank.subarray(at(c[1], c[2]), at(c[1], c[2]) + 160)); break;
        case 0x68: out(0x51, 3); break; case 0x6e: st.addr = c.slice(1, 9).reduce((a, x) => a * 16 + x, 0); break;
        case 0x6f: { const o = []; for (let i = 0; i < c[1]; i++) { const w = img.readUInt16BE((st.addr++ * 2) % img.length); o.push(w >> 10, (w >> 4) & 63, w & 15); } out(0x6d, c[1], ...o); break; }
        case 0x71: pending.set(at(c[1], c[2]), c.slice(3)); break; case 0x72: for (const [a, d] of pending) st.bank.set(d, a); pending.clear(); out(0x50); break;
        case 0x73: { const l = at(c[1], c[2]), n = c[3] << 7 | c[4]; if (!n) out(0x74, ...st.bank.subarray(l, l + 160)); for (let i = 0; i < n; i++) { const p = (c[1] << 7 | c[2]) + i; out(0x71, p >> 7, p & 127, ...st.bank.subarray(p * 160, p * 160 + 160)); } out(0x72); break; }
        case 0x74: st.buf.set(c.slice(1, 161)); break; case 0x75: out(0x74, ...st.buf); break; default:
      }
    },
  });
  pod.run(15800000); pod.takeMidi();
  /** Send one message, run the unit, and give the messages that it answers. */
  st.send = (b, cycles = 700000) => { pod.midi(Array.from(b)); pod.run(cycles + b.length * 6000); const r = pod.takeMidi(), out = []; let i = 0; while (i < r.length) { let j = i + 1; if (r[i] === 0xf0) { while (r[j] !== 0xf7 && j < r.length) j++; j++; } else while (j < r.length && r[j] < 128) j++; out.push(Uint8Array.from(r.slice(i, j))); i = j; } return out; };
  st.pod = pod; return st;
}
