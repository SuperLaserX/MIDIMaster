// What the Sony DPS-R7 / DPS-D7 / DPS-M7 / DPS-F7 share (docs/devices/sony-dps7.md): the SysEx frame and its 7-bit packing,
// the letters of their display and how their times and levels are written. Read from their own OS and checked against it.

export const MODELS = { d7: 0x11, r7: 0x12, m7: 0x13, f7: 0x14 };

/** Bytes as 7-bit characters, most significant bits first; the last group is cut after the character that ends it. */
export function pack(data) {
  const out = [];
  for (let i = 0; i < data.length; i += 7) {
    const n = Math.min(7, data.length - i);
    let acc = 0, bits = 0;
    for (let k = 0; k < n; k++) { acc = (acc << 8) | data[i + k]; bits += 8; while (bits >= 7) { bits -= 7; out.push((acc >> bits) & 0x7f); acc &= (1 << bits) - 1; } }
    if (bits) out.push((acc << (7 - bits)) & 0x7f);
  }
  return out;
}
export function unpack(chars) {
  const out = new Uint8Array(Math.floor((chars.length * 7) / 8));
  let acc = 0, bits = 0, at = 0;
  for (const c of chars) { acc = (acc << 7) | (c & 0x7f); bits += 7; if (bits >= 8) { bits -= 8; out[at++] = acc >> bits; acc &= (1 << bits) - 1; } }
  return out;
}
export const message = (model, ch, cmd, chars = []) => [0xf0, 0x4c, ch & 15, MODELS[model], cmd, ...chars, 0xf7];
/** {ch, cmd, chars} of a message for or from this model, or null. */
export function frame(raw, model) {
  if (!raw || raw.length < 6 || raw[0] !== 0xf0 || raw[1] !== 0x4c || raw[2] > 15 || raw[3] !== MODELS[model] || raw[raw.length - 1] !== 0xf7) return null;
  return { ch: raw[2], cmd: raw[4], chars: raw.subarray ? raw.subarray(5, raw.length - 1) : raw.slice(5, -1) };
}
export const hex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
export const unhex = (s) => Uint8Array.from(s.match(/../g) || [], (x) => parseInt(x, 16));
export const word = (d, o) => (d[o] << 8) | d[o + 1];
export const setWord = (d, o, v) => { d[o] = (v >> 8) & 0xff; d[o + 1] = v & 0xff; };

// ------------------------------------------------------------------ names
/** Second shapes of the same letters in the display's character ROM. */
const SHAPES = { 0xb9: 'C', 0xba: 'E', 0xbb: 'F', 0xbc: 'G', 0xbd: 'H', 0xbe: 'O', 0xbf: 'P', 0xe2: 'Q', 0xe3: 'R', 0xe4: 'S', 0xe5: 'U', 0xe6: 'a', 0xe7: 'c', 0xe8: 'd', 0xe9: 'n', 0xea: 'o', 0xeb: 'q', 0xec: 's', 0xed: 'u', 0xee: 'y', 0xef: 'z' };
/** Stands for a katakana or graphic character, which only the display's own character ROM can draw. */
export const SIGN = '▯';
export const letter = (c) => SHAPES[c] ?? (c >= 0x20 && c < 0x7f ? String.fromCharCode(c) : c ? SIGN : ' ');
export const nameText = (bytes) => Array.from(bytes, letter).join('');
/** Write a text over a name: characters that did not change, and signs, keep their codes. */
export function setNameText(bytes, text) {
  const old = Uint8Array.from(bytes), was = nameText(old), n = old.length, now = String(text ?? '').slice(0, n).padEnd(n), signs = Array.from(old).filter((c) => letter(c) === SIGN);
  let a = 0; while (a < n && was[a] === now[a]) a++;
  let z = 0; while (z < n - a && was[n - 1 - z] === now[n - 1 - z]) z++;
  let s = 0;
  for (let i = 0; i < n; i++) {
    if (i < a || i >= n - z) { bytes[i] = old[i]; if (letter(bytes[i]) === SIGN) s++; continue; }
    const c = now.charCodeAt(i);
    bytes[i] = now[i] === SIGN ? signs[s++] ?? 0x20 : c >= 0x20 && c < 0x7f ? c : 0x20;
  }
  return bytes;
}
export const tidy = (t) => String(t).replace(/\s+/g, ' ').trim();

// ------------------------------------------------------------------ how the display writes values
const fixed = (num, den, dec) => { const p = 10 ** dec; return (Math.floor((num * p * 2 + den) / (2 * den)) / p).toFixed(dec); };
/** Feet and inches: under 100 feet in 32nds, which the OS takes from tenths of a millimetre by steps of 8 and 7; then in 8ths. */
function feetText(v, fs) {
  const t = Math.round((v * 3400) / fs), far = t >= 304800, den = far ? 8 : 32;
  let n;
  if (far) n = Math.floor((t * 8) / 254 + 0.5); else { const j = (t % 254) - 4; n = 32 * Math.floor(t / 254) + (j < 0 ? 0 : 8 * Math.floor(j / 63) + 1 + Math.min(7, Math.floor((j % 63) / 8))); }
  const feet = Math.floor(n / (12 * den)), inch = Math.floor(n / den) % 12;
  return `${feet ? `${feet}' ` : ''}${feet || inch ? `${inch} ` : ''}${n % den}/${den}"`;
}
/** A time in samples as the display shows it with unit 0 word, 1 msec, 2 m (sound in air, 340 m/s), 3 BPM, 4 feet; fs: samples in
 *  a millisecond (48, the DPS-R7 40). */
export function timeText(v, unit = 1, fs = 48) {
  if (unit === 0) return `${v} word${v > 1 ? 's' : ''}`;
  if (unit === 2) { if (!v) return '0 cm'; const cm = fixed(v * 34, fs, 2); return Number(cm) < 100 ? `${cm} cm` : `${fixed(v * 34, fs * 100, 3)} m`; }
  if (unit === 3) { if (!v) return '♩ = --'; const x = (60000 * fs) / v, p = x >= 1e4 ? 0 : x >= 1000 ? 2 : x >= 100 ? 3 : 4; return `♩ = ${(Math.floor(x * 10 ** p + 0.5) / 10 ** p).toFixed(p)}`; }
  if (unit === 4) return feetText(v, fs);
  return v === 0 ? '0 msec' : `${fixed(v, fs, v < 10 * fs ? 3 : 2)} msec`;
}
/** Samples from a typed time: "250", "0.25 s", "120 bpm", "3 m", "9600 words", 10' 6 1/2"; a bare number is in the unit shown. */
export function parseTime(text, unit = 1, fs = 48) {
  const t = String(text), im = /^\s*(?:(\d+(?:[.,]\d+)?)\s*(?:'|ft|feet)\s*)?(?:(\d+(?:[.,]\d+)?)(?=\s|"|in|$)(?!\s*\/)\s*)?(?:(\d+)\s*\/\s*(\d+))?\s*(?:"|in)?\s*$/i.exec(t), num = (x) => parseFloat(String(x || 0).replace(',', '.'));
  if (im && /['"/]|ft|feet|in\s*$/i.test(t)) return (((num(im[1]) * 12 + num(im[2]) + (im[4] > 0 ? im[3] / im[4] : 0)) * 254) / 3400) * fs;
  const m = /(\d+(?:[.,]\d+)?)\s*([a-z]*)/i.exec(t);
  if (!m) return NaN;
  const n = num(m[1]), u = m[2].toLowerCase() || (/=|♩/.test(t) ? 'bpm' : ['w', 'ms', 'm', 'bpm', 'ft'][unit]);
  if (/^w|^samp/.test(u)) return n;
  if (/^ms|^mil/.test(u)) return n * fs;
  if (/^s/.test(u)) return n * fs * 1000;
  if (/^f/.test(u)) return ((n * 12 * 254) / 3400) * fs;
  if (u === 'cm') return (n * fs) / 34;
  if (/^m/.test(u)) return (n * fs * 100) / 34;
  if (/^b/.test(u)) return n ? (60000 * fs) / n : NaN;
  return n * fs;
}
/** 0-full (2048, the others 1024) as the per cent the display shows. */
export const percent = (v, full = 2048) => (Math.floor(v * (full === 2048 ? 4.882912 : 9.76619)) / 100).toFixed(2);
/** The value whose text is nearest to a number of per cent. */
export function parsePercent(n, full = 2048) {
  let best = 0;
  for (const v of [-1, 0, 1].map((k) => Math.round((n / 100) * full) + k)) if (v >= 0 && v <= full && Math.abs(percent(v, full) - n) < Math.abs(percent(best, full) - n)) best = v;
  return best;
}
