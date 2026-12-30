// The loop banks of the Kaossilator Pro and Pro+: what their heads say. Messages, samples and WAV files: korg-kaoss-banks.js.
import { floatToInt16 } from '../../core/wav.js';
import { RATE, HEAD, BEATS, banks, u32, headStart, atRate, toData } from './korg-kaoss-banks.js';
export { RATE, HEAD, LETTERS, BEATS, TURN, DONE, NO, BROWSER_MOST, dataLength, forUnit, toChannels, toData } from './korg-kaoss-banks.js';

export const MAX_FRAMES = 424960;
/** What the 16 bytes say; null for an empty bank. beats: the length it was recorded with; now: the length it plays with. */
export function readHead(d) {
  if (d?.length !== HEAD || !(u32(d, 4) >>> 10)) return null;
  const beats = (n) => 2 ** (n - 4);
  return { frames: u32(d, 4) >>> 10, bpm: ((d[8] << 8) | d[9]) / 10, play: (d[13] << 16) | (d[10] << 8) | d[11], now: beats(d[12] >> 4), beats: beats(d[12] & 15), level: d[15] };
}
/** The head for a loop of `frames` frames that is `beats` beats long. */
export function makeHead(frames, beats) {
  const bpm = Math.max(200, Math.min(3000, Math.round((beats * 60 * RATE * 10) / frames))), k = Math.log2(beats) + 4;
  return Uint8Array.from([...headStart(frames, bpm), (frames >> 8) & 255, frames & 255, k * 0x11, frames >> 16, 255, 127]);
}
/** The unit does not check the length and has no room for more: a longer loop is never sent. */
export const fits = (head) => { const h = readHead(head); return !!h && h.frames <= MAX_FRAMES && h.play <= MAX_FRAMES; };
/** Lengths in beats that a sound of this many frames can have on the unit: 20 to 300 BPM. */
export const beatsFor = (frames) => BEATS.filter((b) => { const t = (b * 60 * RATE) / frames; return t >= 20 && t <= 300; });
export function likelyBeats(frames) { const can = beatsFor(frames), t = (b) => (b * 60 * RATE) / frames; return can.find((b) => t(b) >= 90 && t(b) <= 180) ?? can.at(-1) ?? null; }
export const headText = (h) => (h ? `${h.beats} beat${h.beats === 1 ? '' : 's'}, ${h.bpm.toFixed(1)} BPM, ${(h.frames / RATE).toFixed(2)} s` : 'Empty');

export const { toWav: loopWav, fromWav: wavLoop, readBankHead, readBank, bankMessages, writeBank, pairAt } = banks({ chunk: 'KOlp', what: 'loop bank', fits });
/** Any sound as a loop of `beats` beats. say(0..1): progress. */
export async function soundLoop(sound, beats, say = () => true) {
  const ch = await atRate(sound, say); if (!ch) return null;
  const frames = Math.min(MAX_FRAMES, ch[0].length), more = (x) => { const y = new Float32Array(frames + 1); y.set(x.subarray(0, frames + 1)); return floatToInt16(y); }; // one frame more than it plays
  return { head: makeHead(frames, beats), data: toData(ch.map(more)) };
}
