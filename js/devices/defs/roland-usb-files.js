// Files of Roland drum modules on a USB memory: a folder the user chose, with the parts Roland/<model> in it, read and written with a check.
import { findFolder } from '../../core/sample/folder.js';

const low = (s) => s.toLowerCase();
async function entry(dir, name, kind) { for await (const [n, x] of dir.entries()) if (x.kind === kind && low(n) === low(name)) return x; return null; }
/** list(path), read(path), write(path, bytes) from a folder handle; names are found in upper or lower case. A file written is read back and compared. */
export function filesOf(root) {
  const folder = async (parts, create) => { let d = root; for (const n of parts) { const x = await entry(d, n, 'directory'); if (!x && !create) return null; d = x ?? await d.getDirectoryHandle(n, { create: true }); } return d; };
  const cut = (path) => { const p = path.split('/'); return [p.slice(0, -1), p.at(-1)]; };
  return {
    async list(path) { const d = await folder(path ? path.split('/') : [], false), out = []; if (d) for await (const [n, x] of d.entries()) if (!n.startsWith('.') && x.kind === 'file') out.push(n); return out; },
    async read(path) { const [dir, n] = cut(path), d = await folder(dir, false), f = d && await entry(d, n, 'file'); return f ? new Uint8Array(await (await f.getFile()).arrayBuffer()) : null; },
    async write(path, bytes) {
      const [dir, n] = cut(path), d = await folder(dir, true), f = await entry(d, n, 'file') ?? await d.getFileHandle(n, { create: true }), w = await f.createWritable();
      try { await w.write(bytes); await w.close(); } catch (err) { await w.abort?.().catch(() => {}); throw err; }
      const back = new Uint8Array(await (await f.getFile()).arrayBuffer());
      if (back.length !== bytes.length || back.some((b, i) => b !== bytes[i])) throw new Error(`${n}, read back, is not what was written. Write it again before you remove the USB memory.`);
    },
  };
}
/** The files in Roland/<model> of a USB memory (or of a copy of it); null when the folder is not there. */
export async function openRoot(picked, model) { const root = await findFolder(picked, ['Roland', model]); return root ? filesOf(root) : null; }

/** The MD5 sum of bytes (these units end their files with it). */
export function md5(bytes) {
  const n = bytes.length, d = new Uint8Array(((n + 8) >> 6 << 6) + 64), v = new DataView(d.buffer), K = md5.K ??= Array.from({ length: 64 }, (_, i) => Math.floor(Math.abs(Math.sin(i + 1)) * 2 ** 32) | 0);
  const S = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21]; let a = 0x67452301, b = 0xefcdab89 | 0, c = 0x98badcfe | 0, e = 0x10325476;
  d.set(bytes); d[n] = 0x80; v.setUint32(d.length - 8, (n << 3) >>> 0, true); v.setUint32(d.length - 4, Math.floor(n / 2 ** 29), true);
  for (let o = 0; o < d.length; o += 64) {
    let A = a, B = b, C = c, E = e;
    for (let i = 0; i < 64; i++) {
      const r = i >> 4, [f, g] = r === 0 ? [(B & C) | (~B & E), i] : r === 1 ? [(E & B) | (~E & C), (5 * i + 1) & 15] : r === 2 ? [B ^ C ^ E, (3 * i + 5) & 15] : [C ^ (B | ~E), (7 * i) & 15];
      const x = (A + f + K[i] + v.getInt32(o + 4 * g, true)) | 0, s = S[4 * r + (i & 3)]; A = E; E = C; C = B; B = (B + ((x << s) | (x >>> (32 - s)))) | 0;
    }
    a = (a + A) | 0; b = (b + B) | 0; c = (c + C) | 0; e = (e + E) | 0;
  }
  const out = new Uint8Array(16), w = new DataView(out.buffer); [a, b, c, e].forEach((x, i) => w.setInt32(4 * i, x, true)); return out;
}
