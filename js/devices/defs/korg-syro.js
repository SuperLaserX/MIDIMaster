// SYRO: data as sound, how Korg's volcas take updates, samples and patterns through SYNC IN. The format is that of the volca
// sample SDK Korg published (BSD licence, github.com/korginc/volcasample); this is our own program for it.
//
// Two channels, 44.1 kHz. One cycle of 8 frames carries 3 bits a channel: the phase (two bits) and a large or small amplitude.
// A block: a gap of cycles "1", a start mark ("5"), a cycle that names the channels (0 and 1), then the bits, lowest first:
// A9h, the bytes, an ECC of 3 bytes (256-byte blocks only), CRC-16. 4Eh n ~n: 256 bytes of n (updates only).
const CYCLE = 8, RATE = 44100, BLOCK = 256, SINE = [0, 23169, 32767, 23169, 0, -23169, -32767, -23169];
export const SYRO_RATE = RATE;

// ------------------------------------------------------------------ checks
const CRC = Uint16Array.from({ length: 256 }, (_, b) => { let c = b << 8; for (let i = 0; i < 8; i++) c = c & 0x8000 ? (c << 1) ^ 0x1021 : c << 1; return c; });
export function crc16(d) { let c = 0xffff; for (const b of d) c = (CRC[c >> 8 ^ b] ^ c << 8) & 0xffff; return c; }
/** The NAND flash ECC of a 256-byte block. */
export function ecc(d) {
  let column = 0, even = 0, odd = 0;
  for (let i = 0; i < d.length; i++) {
    let b = d[i], ones = 0, c = 0; for (let k = 0; k < 8; k++) if (b >> k & 1) { ones ^= 1; c ^= k & 1 ? 2 : 1; c ^= k & 2 ? 8 : 4; c ^= k & 4 ? 32 : 16; }
    column ^= c; if (ones) { odd ^= i; even ^= ~i & 255; }
  }
  const mix = (at) => { let v = 0; for (let k = 0; k < 4; k++) v |= (odd >> at - k & 1) << 7 - 2 * k | (even >> at - k & 1) << 6 - 2 * k; return v; };
  return [mix(7), mix(3), (column << 2 | 3) & 255];
}

// ------------------------------------------------------------------ sound -> data
/** The two channels of a 16-bit WAV file, or null. */
function stereo(b) {
  const text = (at, s) => [...s].every((c, i) => b[at + i] === c.charCodeAt(0)); if (!text(0, 'RIFF') || !text(8, 'WAVE')) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength); let at = 12, two = false;
  while (at + 8 < b.length && !text(at, 'data')) { if (text(at, 'fmt ')) two = v.getUint16(at + 10, true) === 2 && v.getUint16(at + 22, true) === 16; at += 8 + v.getUint32(at + 4, true) + (v.getUint32(at + 4, true) & 1); }
  if (!two || at + 8 >= b.length) return null;
  const n = Math.min(b.length - at - 8, v.getUint32(at + 4, true)) >> 2; return { frames: n, get: (i, c) => v.getInt16(at + 8 + 4 * i + 2 * c, true) };
}
/** The blocks SYRO sound holds: [{ header } | { data }], or null when it is no such sound or a check fails. */
export function readSyro(wav) {
  const s = stereo(wav); if (!s) return null;
  const n = Math.floor(s.frames / CYCLE), sym = [new Uint8Array(n), new Uint8Array(n)]; if (n < 3000) return null;
  for (const c of [0, 1]) {
    // each cycle against the gap's: turn and size
    const wave = (i) => { let re = 0, im = 0; for (let k = 0; k < CYCLE; k++) { const x = s.get(i * CYCLE + k, c); re += x * Math.cos(Math.PI * k / 4); im -= x * Math.sin(Math.PI * k / 4); } return [re, im]; };
    const [a, b] = wave(1000), size = Math.hypot(a, b); if (size < 2000) return null;
    for (let i = 0; i < n; i++) { const [re, im] = wave(i), turn = Math.atan2(im * a - re * b, re * a + im * b); sym[c][i] = (Math.round(turn / (Math.PI / 2)) & 3) << 1 | (Math.hypot(re, im) > 0.6 * size ? 1 : 0); }
    // again against the mean shape of each symbol, without the first two frames: a change of phase bends those
    for (let turn = 0; turn < 3; turn++) {
      const mean = new Float64Array(8 * CYCLE), count = new Uint32Array(8);
      for (let i = 1000; i < n; i++) { const v = sym[c][i]; count[v]++; for (let k = 2; k < CYCLE; k++) mean[v * CYCLE + k] += s.get(i * CYCLE + k, c); }
      for (let v = 0; v < 8; v++) for (let k = 0; k < CYCLE; k++) mean[v * CYCLE + k] /= count[v] || 1;
      for (let i = 1000; i < n; i++) { let best = Infinity, at = 0; for (let v = 0; v < 8; v++) if (count[v]) { let e = 0; for (let k = 2; k < CYCLE; k++) e += (s.get(i * CYCLE + k, c) - mean[v * CYCLE + k]) ** 2; if (e < best) { best = e; at = v; } } sym[c][i] = at; }
    }
  }
  const out = []; let gap = 0;
  for (let i = 0; i < n; i++) {
    if (sym[0][i] === 1 && sym[1][i] === 1) { gap++; continue; }
    const start = gap > 14 && sym[0][i] === 5 && sym[1][i] === 5; gap = 0; if (!start || i + 2 >= n) continue;
    const first = sym[0][i + 1] & 1 ? [1, 0] : [0, 1], bit = (k) => { const at = i + 2 + Math.floor(k / 6); return at < n ? sym[first[k % 6 > 2 ? 1 : 0]][at] >> k % 3 & 1 : 0; }, byte = (q) => { let v = 0; for (let k = 0; k < 8; k++) v |= bit(8 * q + k) << k; return v; };
    const take = (len, extra) => { const d = Uint8Array.from({ length: len }, (_, q) => byte(1 + q)); return crc16(d) === (byte(1 + len + extra) | byte(2 + len + extra) << 8) ? d : null; };
    if (byte(0) === 0x4e && (byte(1) ^ byte(2)) === 255) { out.push({ data: new Uint8Array(BLOCK).fill(byte(1)) }); i += 6; continue; }
    if (byte(0) !== 0xa9) return null;
    const data = take(BLOCK, 3), header = data ? null : take(32, 0); if (!header && !data) return null;
    out.push(header ? { header } : { data }); i += header ? 47 : 350;
  }
  return out.length ? out : null;
}
/** The image an update's sound holds (all its data blocks), or null. */
export function syroImage(wav) {
  const l = readSyro(wav); if (!l?.[0]?.header) return null;
  const d = l.filter((x) => x.data), out = new Uint8Array(d.length * BLOCK); d.forEach((x, i) => out.set(x.data, i * BLOCK)); return out;
}

// ------------------------------------------------------------------ data -> sound
/** Sound for a list of steps: { gap: cycles } | { block: bytes (32 or 256) }. Returns 16-bit samples, left and right in turn. */
export function writeSyro(steps) {
  const cycles = steps.reduce((n, x) => n + (x.gap ?? 2 + Math.ceil((1 + x.block.length + (x.block.length === BLOCK ? 3 : 0) + 2) * 8 / 6)), 0), out = new Int16Array(cycles * CYCLE * 2), last = [0, 0]; let at = 0;
  const cycle = (c, v, data) => {
    const phase = v >> 1, size = v & 1 ? 16 : 4, base = at * CYCLE * 2 + c;
    for (let k = 0; k < CYCLE; k++) {
      let x = SINE[(phase * 2 + k) % CYCLE]; if (data && x) { const y = 32767 - Math.abs(x); x = Math.sign(x) * (32767 - Math.trunc(y * y / 32767)); }
      x = Math.trunc(x * size / 24);
      if (!k && at && phase !== last[c] && (last[c] & phase & 1 || (last[c] + 1 & 3) === phase)) { const before = out[base - 2], d = Math.trunc((x - before) / 3); x -= d; out[base - 2] = before + d; }
      out[base + 2 * k] = x;
    }
    last[c] = phase;
  };
  const both = (a, b, data) => { cycle(0, a, data); cycle(1, b, data); at++; };
  for (const x of steps) {
    if (x.gap) { for (let i = 0; i < x.gap; i++) both(1, 1, false); continue; }
    both(5, 5, false);
    for (const c of [0, 1]) if (at > 1) { const o = (at - 1) * CYCLE * 2 + c, l = [out[o - 2], out[o], out[o + 2]], mid = Math.trunc((l[0] + l[1] + l[2]) / 3); [-2, 0, 2].forEach((k, i) => { out[o + k] = Math.trunc((l[i] + mid) / 2); }); }
    both(0, 1, true);
    const crc = crc16(x.block), bytes = [0xa9, ...x.block, ...(x.block.length === BLOCK ? ecc(x.block) : []), crc & 255, crc >> 8];
    let pool = 0, bits = 0, i = 0;
    while (i < bytes.length || bits > 0) { while (bits < 6 && i < bytes.length) { pool |= bytes[i++] << bits; bits += 8; } both(pool & 7, pool >> 3 & 7, true); pool >>= 6; bits -= 6; }
  }
  // the output's low-pass, as Korg's encoder has it
  for (const c of [0, 1]) for (let i = c, z = 0; i < at * CYCLE * 2; i += 2) { z = Math.trunc((out[i] * 0xe000 + z * 0x2000) / 0x10000); out[i] = z; }
  return out.subarray(0, at * CYCLE * 2);
}
/** The same as a stereo WAV file. */
export function syroWav(steps) {
  const pcm = writeSyro(steps), out = new Uint8Array(44 + pcm.length * 2), v = new DataView(out.buffer), text = (at, t) => { for (let i = 0; i < t.length; i++) out[at + i] = t.charCodeAt(i); };
  text(0, 'RIFF'); v.setUint32(4, out.length - 8, true); text(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true); v.setUint32(24, RATE, true); v.setUint32(28, RATE * 4, true); v.setUint16(32, 4, true); v.setUint16(34, 16, true);
  text(36, 'data'); v.setUint32(40, pcm.length * 2, true); for (let i = 0; i < pcm.length; i++) v.setInt16(44 + 2 * i, pcm[i], true); return out;
}
