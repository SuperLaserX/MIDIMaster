// Akai MPC60: its sounds over the MIDI Sample Dump Standard, as OS 2.12 and 2.14 send and take them (run in an emulator:
// tools/akai/mpc60_machine.mjs, check_mpc60.mjs; docs/devices/akai-mpc60.md).
//
// The unit keeps 34 sounds: 0-2 the three of the hi-hat, 3-17 the other pads of bank 1, 18-33 DR01-DR16. A sound in this
// editor is 16 bytes of name (the unit's names do not travel) and its words, 12 bits, always 40 kHz.
//
// What its code does and the editor allows for:
//   - it stores a sound with its highs raised and as loud as fits (akai-mpc60.js makes room for that before sending)
//   - sending a sound out it takes the highs down again and divides by the loudest point. A point past full scale makes
//     the division overflow; the code goes on with the low half of the number it was dividing. Loud, deep sounds arrive with
//     their peaks torn up like that. Those words have 7 low bits of zero, so they can be told; `mend` draws the peaks again.
import { wordAt, putWord } from './akai-sampler-common.js';

export const RATE = 40000, PERIOD = 25000, SOUNDS = 34, HEAD = 16, PACK = 60, PACKET = 127, MAX_WORDS = 0x100000;
const DR = Array.from({ length: 16 }, (_, i) => `DR${String(i + 1).padStart(2, '0')}`), PADS = ['SNR1', 'SNR2', 'BASS', 'TOM1', 'TOM2', 'TOM3', 'TOM4', 'RID1', 'RID2', 'CRS1', 'CRS2', 'PRC1', 'PRC2', 'PRC3', 'PRC4'];
/** The 32 drums of the mixer, and the 34 sounds, as its display names them. */
export const DRUM_NAMES = ['HIHT', ...PADS, ...DR];
export const SOUND_NAMES = ['HIHT-CLSD', 'HIHT-MEDM', 'HIHT-OPEN', ...PADS, ...DR];
/** The note that plays each drum, as the unit comes. */
export const NOTES = [42, 38, 37, 36, 48, 47, 45, 41, 54, 56, 49, 51, 52, 53, 55, 57, ...Array.from({ length: 16 }, (_, i) => 60 + i)];
export const noteOfSound = (n) => (n < 2 ? 42 : n === 2 ? 46 : NOTES[n - 2]);

// ------------------------------------------------------------------ the messages
export const HEADER = 1, DATA = 2, ASK = 3, WAIT = 0x7c, CANCEL = 0x7d, NAK = 0x7e, ACK = 0x7f;
const three = (v) => [v & 127, (v >> 7) & 127, (v >> 14) & 127], at21 = (b, o) => b[o] | (b[o + 1] << 7) | (b[o + 2] << 14);
const sum = (b, to) => { let x = 0; for (let i = 1; i < to; i++) x ^= b[i]; return x & 127; };
/** The kind of a sample dump message, or null. */
export const kindOf = (b) => (b?.[0] === 0xf0 && b[1] === 0x7e && b[b.length - 1] === 0xf7 && ({ [HEADER]: 21, [DATA]: PACKET, [ASK]: 7, [WAIT]: 6, [CANCEL]: 6, [NAK]: 6, [ACK]: 6 }[b[3]] === b.length) ? b[3] : null);
export const goodPacket = (b) => kindOf(b) === DATA && sum(b, 125) === b[125];
export const answerMsg = (kind, n = 0, ch = 0) => Uint8Array.from([0xf0, 0x7e, ch, kind, n & 127, 0xf7]);
export const askMsg = (n, ch = 0) => Uint8Array.from([0xf0, 0x7e, ch, ASK, n & 127, 0, 0xf7]);
/** A dump of `words` (signed, `bits` wide: 8-14) in the header and packets the unit takes. */
export function dumpMsgs(words, n, bits = 14, ch = 0) {
  const out = [Uint8Array.from([0xf0, 0x7e, ch, HEADER, n & 127, 0, bits, ...three(PERIOD), ...three(words.length), 0, 0, 0, 0, 0, 0, 0, 0xf7])], half = 2 ** (bits - 1);
  for (let p = 0, k = 0; p < words.length; p += PACK, k++) {
    const m = new Uint8Array(PACKET); m.set([0xf0, 0x7e, ch, DATA, k & 127]); m[126] = 0xf7;
    for (let i = 0; i < PACK; i++) { const v = ((p + i < words.length ? words[p + i] : 0) + half) * 2 ** (14 - bits); m[5 + 2 * i] = v >> 7; m[6 + 2 * i] = v & 127; }
    m[125] = sum(m, 125); out.push(m);
  }
  return out;
}
export const headerOf = (b) => (kindOf(b) === HEADER ? { n: b[4] | (b[5] << 7), bits: b[6], period: at21(b, 7), length: at21(b, 10) } : null);
/** Header and packets -> the words, 16 bits; null when a packet is missing or damaged. */
export function wordsOfDump(h, packets) {
  const per = Math.ceil(h.bits / 7), each = Math.floor(120 / per), out = new Int16Array(h.length);
  if (packets.length < Math.ceil(h.length / each)) return null;
  for (let p = 0, at = 0; at < h.length; p++) {
    const b = packets[p]; if (!goodPacket(b) || b[4] !== (p & 127)) return null;
    for (let i = 0; i < each && at < h.length; i++) { let v = 0; for (let k = 0; k < 3; k++) v = v * 128 + (k < per ? b[5 + per * i + k] : 0); out[at++] = (v >> 5) - 32768; }
  }
  return out;
}

// ------------------------------------------------------------------ peaks its division lost
const LOUD = 12000;
/** Draws torn peaks again. Returns { f: the sound as floats, peak at most 1, mended: words drawn again }. */
export function mend(w) {
  const n = w.length, f = Float32Array.from(w, (x) => x / 32768), lost = (i) => w[i] % 128 === 0 || w[i] === 32764 || w[i] === -4;
  let mended = 0;
  for (let i = 1; i < n - 1; i++) {
    if (!lost(i)) continue;
    let j = i; while (j + 1 < n && lost(j + 1)) j++;
    const a = w[i - 1], b = j + 1 < n ? w[j + 1] : a, run = j - i + 1, from = i; i = j;
    if (Math.max(Math.abs(a), Math.abs(b)) < LOUD) continue;
    // a curve that leaves and comes back with the slope on either side (none, where they do not agree: noise)
    const s = Math.abs(a) >= Math.abs(b) ? Math.sign(a) : Math.sign(b), L = run + 1, up = s * (a - (from > 1 ? w[from - 2] : a)), down = s * (b - (j + 2 < n ? w[j + 2] : b)), top = 2 * Math.max(0, Math.min(up, down));
    if (run < 3 && Math.min(s * a + up, s * b + down) < 32000) continue; // one word in 32 looks like this by chance: both sides have to point past full scale
    const da = s * Math.min(Math.max(up, 0), top) * L, db = -s * Math.min(Math.max(down, 0), top) * L;
    for (let k = 1; k <= run; k++) {
      const t = k / L, v = (2 * t ** 3 - 3 * t * t + 1) * a + (t ** 3 - 2 * t * t + t) * da + (3 * t * t - 2 * t ** 3) * b + (t ** 3 - t * t) * db;
      f[from + k - 1] = (s * Math.min(65535, Math.max(32767, s * v))) / 32768; mended++;
    }
  }
  if (mended) { let p = 1; for (const x of f) p = Math.max(p, Math.abs(x)); for (let i = 0; i < n; i++) f[i] /= p; }
  return { f, mended };
}
/** What storing a sound and sending it out does to it: a word late, a little of each word on both its neighbours. Undone here. */
export function levelOut(f) {
  const n = f.length, o = new Float32Array(n), at = (i) => f[i] ?? 0; let p = 1;
  for (let i = 0; i < n; i++) { o[i] = 1.0084 * at(i + 1) + 0.061 * at(i + 2) - 0.069 * at(i) + 0.0037 * at(i + 3) + 0.0048 * at(i - 1); p = Math.max(p, Math.abs(o[i])); }
  return p > 1 ? o.map((x) => x / p) : o;
}
/** Its sound as it goes out: the highs raised as the unit does, no louder than full scale, so that taking it cannot overflow. */
export function roomFor(f) {
  let p = 0; for (let i = 0; i <= f.length; i++) p = Math.max(p, Math.abs(f[i] ?? 0), Math.abs((f[i] ?? 0) - 0.6 * (f[i - 1] ?? 0) - 0.06 * (f[i + 1] ?? 0)));
  const k = p ? 0.95 / p : 0; return Int16Array.from(f, (x) => Math.round(x * k * 8191));
}

// ------------------------------------------------------------------ a sound in the editor
const text = (d) => String.fromCharCode(...d.subarray(0, HEAD)).replace(/[^ -~]/g, ' ').trimEnd();
export const nameAt = (d) => text(d);
export const putName = (d, name) => { const s = String(name).padEnd(HEAD); for (let i = 0; i < HEAD; i++) d[i] = s.charCodeAt(i) & 127; return d; };
export const wordCount = (d) => (d.length - HEAD) >> 1, wavePart = (d) => d.subarray(HEAD);
export function fromFloats(f, name) {
  const n = Math.min(f.length, MAX_WORDS), d = putName(new Uint8Array(HEAD + 2 * n), name), w = wavePart(d);
  for (let i = 0; i < n; i++) putWord(w, i, Math.min(4095, Math.max(0, Math.round(2048 + f[i] * 2047))));
  return d;
}
export const toFloats = (d) => { const w = wavePart(d); return Float32Array.from({ length: wordCount(d) }, (_, i) => (wordAt(w, i) - 2048) / 2048); };
export const toInt16 = (d) => { const w = wavePart(d); return Int16Array.from({ length: wordCount(d) }, (_, i) => (wordAt(w, i) - 2048) << 4); };
/** Every whole dump in a list of messages: [{ n, h, msgs, data, mended }]; n: null (the unit always says 0). */
export function soundsIn(msgs, nameOf = () => 'MPC60 SOUND') {
  const out = [];
  for (let i = 0; i < msgs.length; i++) {
    const h = headerOf(msgs[i]); if (!h || !h.length) continue;
    const need = Math.ceil(h.length / Math.floor(120 / Math.ceil(h.bits / 7))), own = [msgs[i]]; let j = i + 1;
    while (j < msgs.length && own.length <= need && !headerOf(msgs[j])) { if (kindOf(msgs[j]) === DATA) own.push(msgs[j]); j++; }
    const w = wordsOfDump(h, own.slice(1)); i = j - 1;
    if (w) { const m = mend(w); out.push({ h, msgs: own, data: fromFloats(levelOut(m.f), nameOf(h, out.length)), mended: m.mended }); }
  }
  return out;
}
