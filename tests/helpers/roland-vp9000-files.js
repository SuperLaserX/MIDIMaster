// What the VP-9000 tests share: random data within the limits of an object, a sample file as the unit saves one, and an empty DOS disk.
import * as D from '../../js/devices/defs/roland-vp9000-data.js';
import { writeParam, paramRange } from '../../js/core/model/memmap.js';

const ctx = { deviceId: 0x10, data: {} }, u8 = (m) => Uint8Array.from(m);
let seed = 11; const rnd = (n) => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return (seed >>> 8) % n; };
export function mixed(o) { const d = o.init(); for (const p of o.params) { if (p.readOnly) continue; const v = p.dynamic ? { ...p, ...p.dynamic(d, ctx) } : p; if (v.hidden) continue; const { min, max } = paramRange(v); writeParam(d, v, v.options ? v.options[rnd(v.options.length)][0] : min + rnd(max - min + 1)); } return d; }

const le = (v, n) => D.range(n, (i) => Math.floor(v / 256 ** i) & 255), T = (t) => [...t].map((c) => c.charCodeAt(0)), chunk = (t, d) => [...T(t), ...le(d.length, 4), ...d, ...(d.length & 1 ? [0] : [])];
/** An encoded sample as the unit saves one (the same chunks as in the emulator test). */
export function encodedWav({ frames = 3000, code = 'LINR', loop = true } = {}) {
  const st = D.initSound().slice(D.S, D.S + 0x2c); st[0x24] = loop ? 1 : 0; const seq = (n, k) => D.range(n, (i) => (i * k + 7) & 255), c = { 'fmt ': [...le(1, 2), ...le(2, 2), ...le(44100, 4), ...le(176400, 4), ...le(4, 2), ...le(16, 2)], vpsc: [2, 1, 1, 1, ...le(frames, 4), ...le(44120, 2), 62, 5, 0, 0, (3 << 3) | 1, 1, ...le(160, 4), ...le(16 * 1900, 4), ...le(4294967284, 4), ...le(1234567, 4)], vmdl: [...T('VP9K'), ...st], vpno: [...le(3, 4), ...le(3, 4), ...le(1, 2), ...le(2, 2), ...le(10, 2), ...le(60, 2), ...le(100, 2)], vpdt: seq(130, 5), LIST: seq(70, 7), rdmd: seq(46, 9), data: seq(frames * 4, 3) }, n = (k) => le(c[k].length, 4);
  c.vpfl = [...T('0101'), ...le(0x20, 4), ...le(0, 4), ...le(0x30, 4), ...n('vpno'), ...n('vpdt'), ...n('LIST'), ...n('rdmd'), ...n('data'), ...n('data'), ...T(code)]; const body = [...T('WAVE'), ...['fmt ', 'vpfl', 'vpsc', 'vmdl', 'vpno', 'vpdt', 'LIST', 'rdmd', 'data'].flatMap((k) => chunk(k, c[k]))]; return u8([...T('RIFF'), ...le(body.length, 4), ...body]);
}
/** An empty DOS disk of a kind, with or without a partition table. */
export function emptyDisk({ bits, clusters, spc, mbr = 0 }) {
  const root = bits === 32 ? 0 : 32, fs1 = Math.ceil(((clusters + 2) * (bits === 12 ? 1.5 : bits / 8)) / 512), res = bits === 32 ? 32 : 1, total = res + 2 * fs1 + root + clusters * spc, b = new Uint8Array((mbr + total) * 512), v = new DataView(b.buffer), o = mbr * 512;
  if (mbr) { b[450] = bits === 32 ? 11 : 6; v.setUint32(454, mbr, true); v.setUint32(458, total, true); b[510] = 0x55; b[511] = 0xaa; } b.set([0xeb, 0x58, 0x90], o); v.setUint16(o + 11, 512, true); b[o + 13] = spc; v.setUint16(o + 14, res, true); b[o + 16] = 2; v.setUint16(o + 17, root * 16, true); if (total < 65536 && bits < 32) v.setUint16(o + 19, total, true); else v.setUint32(o + 32, total, true); b[o + 21] = 0xf8;
  if (bits === 32) { v.setUint32(o + 36, fs1, true); v.setUint32(o + 44, 2, true); v.setUint16(o + 48, 1, true); b[o + 66] = 0x29; b.set(T('NO NAME    FAT32   '), o + 71); v.setUint32(o + 512, 0x41615252, true); v.setUint32(o + 996, 0x61417272, true); v.setUint32(o + 1000, clusters - 1, true); v.setUint32(o + 1020, 0xaa550000, true); } else v.setUint16(o + 22, fs1, true); b[o + 510] = 0x55; b[o + 511] = 0xaa;
  for (let k = 0; k < 2; k++) b.set(bits === 12 ? [0xf8, 255, 255] : bits === 16 ? [0xf8, 255, 255, 255] : [0xf8, 255, 255, 15, 255, 255, 255, 15, 255, 255, 255, 15], o + (res + k * fs1) * 512); return b;
}
