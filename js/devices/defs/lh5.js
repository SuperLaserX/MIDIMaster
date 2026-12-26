// Data packed with the method "lh5" of LHA (H. Yoshizaki, H. Okumura's ar002): distances up to 8192, blocks of Huffman codes.
/** The first `size` bytes of packed data, or null when it is damaged. */
export function unpackLh5(d, size) {
  let pos = 0; const bit = () => { const v = d[pos >> 3] >> 7 - (pos & 7) & 1; pos++; return v; }, bits = (n) => { let v = 0; while (n--) v = v << 1 | bit(); return v; };
  /** Code lengths -> a reader of one code; a single number stands for a table with that one code. */
  const table = (lens) => {
    const count = new Uint16Array(17), next = new Uint32Array(18); for (const l of lens) count[l]++; count[0] = 0; let left = 0; for (let l = 1; l < 17; l++) { next[l + 1] = next[l] + count[l] << 1; left += count[l] * 2 ** (16 - l); } if (left !== 65536) throw new Error('codes');
    const codes = new Map(); lens.forEach((l, c) => { if (l) codes.set(l << 17 | next[l]++, c); });
    return () => { let c = 0; for (let l = 1; l < 17; l++) { c = c << 1 | bit(); const x = codes.get(l << 17 | c); if (x !== undefined) return x; } throw new Error('code'); };
  };
  const one = (c) => () => c, small = (most, width, gapAt) => {
    const n = bits(width); if (!n) return one(bits(width)); const lens = new Array(most).fill(0);
    for (let i = 0; i < n;) { let l = bits(3); if (l === 7) while (bit()) l++; lens[i++] = l; if (i === gapAt) i += bits(2); } return table(lens);
  };
  const out = new Uint8Array(size); let o = 0;
  try {
    while (o < size) {
      let left = bits(16); const t = small(19, 5, 3), n = bits(9); let code;
      if (!n) code = one(bits(9)); else { const lens = new Array(510).fill(0); for (let i = 0; i < n;) { const c = t(); if (c > 2) lens[i++] = c - 2; else i += c === 0 ? 1 : c === 1 ? bits(4) + 3 : bits(9) + 20; } code = table(lens); }
      const far = small(14, 4, -1); if (pos > d.length * 8 + 32) return null;
      while (left-- && o < size) { const c = code(); if (c < 256) { out[o++] = c; continue; } const p = far(), from = o - 1 - (p ? (1 << p - 1) + bits(p - 1) : 0); if (from < 0) return null; for (let k = 0; k < c - 253 && o < size; k++, o++) out[o] = out[from + k]; }
    }
  } catch { return null; }
  return out;
}
