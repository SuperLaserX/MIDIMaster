// The sound banks of Korg's pad units (Kaossilator Pro, Pro+, Kaoss Pad KP3+, KP3): their messages, their samples, and the WAV files that hold them.
//   A bank is read in two steps: its head (16 bytes), then its samples. It is written the same way, and the samples must start within two
//   seconds of the unit's answer to the head. 16 bits, stereo, 48 kHz; high byte first. The WAV file keeps the head in a chunk of its own,
//   so a bank goes back exactly as it was. What the head says differs: banks({ ... }) takes that from the unit.
import { pack, unpack } from './korg-ms2000.js';
import { parseWav, floatToInt16, writeWav } from '../../core/wav.js';
import { resample, peak, normalize } from '../../core/sample/edit.js';

export const RATE = 48000, HEAD = 16, LETTERS = 'ABCD', BEATS = [1, 2, 4, 8, 16];
export const TURN = 0x27, DONE = 0x21, NO = [0x22, 0x28, 0x29];
/** Browsers on Windows drop a longer message without a word. */
export const BROWSER_MOST = 256 * 1024 - 1;
export const u32 = (d, o) => ((d[o] << 24) | (d[o + 1] << 16) | (d[o + 2] << 8) | d[o + 3]) >>> 0;
/** The frames of the sound without the last one, which every bank has more than it plays; 0: an empty bank. */
export const framesOf = (head) => u32(head, 4) >>> 10;
export const dataLength = (head) => 4 * (framesOf(head) + 1);
/** A head as the unit takes it: the unit itself says address 0, but takes a sound only with another one. */
export const forUnit = (head) => { const d = Uint8Array.from(head); d.set([0, 0, 0, 1]); return d; };
/** The first bytes of a head: address, length, tempo. */
export const headStart = (frames, bpm10) => { const n = frames * 1024; return [0, 0, 0, 1, (n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255, bpm10 >> 8, bpm10 & 255]; };

export function toChannels(data) {
  const n = data.length >> 2, l = new Int16Array(n), r = new Int16Array(n);
  for (let i = 0; i < n; i++) { l[i] = (data[4 * i] << 8) | data[4 * i + 1]; r[i] = (data[4 * i + 2] << 8) | data[4 * i + 3]; }
  return [l, r];
}
export function toData([l, r = l]) {
  const d = new Uint8Array(4 * l.length); for (let i = 0; i < l.length; i++) { d[4 * i] = (l[i] >> 8) & 255; d[4 * i + 1] = l[i] & 255; d[4 * i + 2] = (r[i] >> 8) & 255; d[4 * i + 3] = r[i] & 255; } return d;
}
/** The channels of any sound at the rate of the unit; null when stopped. */
export async function atRate(sound, say = () => true) { let ch = sound.channels.slice(0, 2); ch = await resample(ch, sound.rate, RATE, say); if (!ch) return null; return peak(ch) > 1 ? normalize(ch, 0) : ch; }

const tag = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]), wire = (n) => Math.ceil((n * 8) / 7) * 0.35;
const join = (frame, body) => { const out = new Uint8Array(frame.length + body.length); out.set(frame.subarray(0, -1)); out.set(body, frame.length - 1); out[out.length - 1] = 0xf7; return out; };
/**
 * One request and its answer. io: send, waitFor (dumpjob.js startTransfer, fulldump.js run); m: { own(raw) -> its function or null, make(fn, ...bytes) }.
 * Reading leaves the unit waiting for nothing: an empty bank answers with its head alone.
 */
async function talk(io, m, bytes, fns, ms, what) {
  const heard = io.waitFor((raw) => { const f = m.own(raw); return fns.includes(f) || NO.includes(f); }, ms); io.send(bytes); const raw = await heard;
  if (!raw) throw new Error(`The unit did not answer ${what}.`); if (NO.includes(m.own(raw))) throw new Error(`The unit refused ${what}. Stop its loops and leave its function settings, then try again.`); return raw;
}
/** at: where a message has its first byte after the function; numbered: the sound says its bank and has two bytes before it, else one, always 0 (KP3).
 *  F: { chunk: the name of the head in a WAV file, what: 'loop bank', fits(head): the unit has room for it, end(head): the last frame that plays } */
export function banks({ chunk, what, fits, end = (head) => framesOf(head) - 1, at = 7, numbered = true }) {
  const from = at + (numbered ? 2 : 1), lead = (bank) => (numbered ? [bank, 0] : [0]); // where the sound starts, and what stands before it
  function toWav({ head, data }) {
    const ch = toChannels(data), plain = new Uint8Array(writeWav(ch, RATE, { start: 0, end: Math.max(0, end(head)) })), out = new Uint8Array(plain.length + 8 + HEAD), v = new DataView(out.buffer);
    out.set(plain); for (let i = 0; i < 4; i++) out[plain.length + i] = chunk.charCodeAt(i); v.setUint32(plain.length + 4, HEAD, true); out.set(head, plain.length + 8); v.setUint32(4, out.length - 8, true); return out;
  }
  /** The head and samples of a WAV file that this editor wrote, unchanged since; null for any other. */
  function fromWav(bytes) {
    const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes); if (b.length < 44 || tag(b, 0) !== 'RIFF') return null;
    const v = new DataView(b.buffer, b.byteOffset, b.byteLength); let head = null;
    for (let p = 12; p + 8 <= b.length;) { const n = v.getUint32(p + 4, true); if (tag(b, p) === chunk && n === HEAD && p + 8 + n <= b.length) head = b.slice(p + 8, p + 8 + n); p += 8 + n + (n & 1); }
    if (!head || !fits(head)) return null;
    const w = parseWav(b.slice().buffer); if (w.sampleRate !== RATE || w.channels.length !== 2 || 4 * w.channels[0].length !== dataLength(head)) return null;
    return { head, data: toData(w.channels.map(floatToInt16)) };
  }
  async function readBankHead(io, m, bank) {
    const raw = await talk(io, m, m.make(0x1e, bank), [0x4e], 3000, `when asked for ${what} ${LETTERS[bank]}`), d = unpack(raw.subarray(at + 1, -1)).slice(0, HEAD);
    if (raw[at] !== bank || d.length !== HEAD) throw new Error(`The answer about ${what} ${LETTERS[bank]} is damaged.`); return { raw, head: framesOf(d) ? d : null };
  }
  /** -> { head, data, msgs: the messages that write it again } or null for an empty bank. */
  async function readBank(io, m, bank) {
    const { raw, head } = await readBankHead(io, m, bank); if (!head) return null; const n = dataLength(head);
    const got = await talk(io, m, m.make(TURN), [0x4f], 10000 + wire(n), `when asked for the sound of ${what} ${LETTERS[bank]}`), data = unpack(got.subarray(from, -1)).slice(0, n);
    if (data.length !== n) throw new Error(`The sound of ${what} ${LETTERS[bank]} arrived incomplete.`); return { head, data, msgs: [raw, join(m.make(0x4f, ...lead(bank)), got.subarray(from, -1))] };
  }
  const bankMessages = (m, bank, { head, data }) => [m.make(0x4e, bank, ...pack(forUnit(head))), join(m.make(0x4f, ...lead(bank)), pack(data))];
  async function writeBank(io, m, bank, sound) {
    if (!fits(sound.head) || sound.data.length !== dataLength(sound.head)) throw new Error(`This sound does not fit into a ${what}.`);
    const [head, data] = bankMessages(m, bank, sound); // ready before the first goes: the unit waits two seconds only
    await talk(io, m, head, [TURN], 5000, `to take ${what} ${LETTERS[bank]}`); await talk(io, m, data, [DONE], 15000 + wire(sound.data.length), `the sound for ${what} ${LETTERS[bank]}`);
  }
  /** The two messages of a bank in a list: { bank, head } of messages i and i + 1, or null. */
  function pairAt(msgs, i, own) {
    const a = msgs[i], b = msgs[i + 1]; if (own(a) !== 0x4e || !b || own(b) !== 0x4f || (numbered && a[at] !== b[at]) || a[at] > 3) return null;
    const head = unpack(a.subarray(at + 1, -1)).slice(0, HEAD); if (head.length !== HEAD || !fits(head) || Math.floor(((b.length - from - 1) * 7) / 8) < dataLength(head)) return null; return { bank: a[at], head };
  }
  return { toWav, fromWav, readBankHead, readBank, bankMessages, writeBank, pairAt, fits };
}
