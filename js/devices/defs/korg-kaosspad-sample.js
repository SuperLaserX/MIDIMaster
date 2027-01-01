// The sample banks of the Kaoss Pad KP3+ and KP3: what their heads say. Messages, samples and WAV files: korg-kaoss-banks.js.
//   A loop holds one beat more than it plays (the unit goes on into it), and the unit works out its length from tempo and beats alone.
import { floatToInt16 } from '../../core/wav.js';
import { RATE, HEAD, BEATS, banks, framesOf, dataLength, headStart, atRate, toData } from './korg-kaoss-banks.js';

/** The room of one bank: 148000h samples of 16 bits, both channels (KP3+). */
export const MAX_FRAMES = 0x148000 / 2 - 1, PER_BEAT = 60 * RATE * 10; // PER_BEAT / (tempo x 10): the frames of a beat, without the rest, as the unit counts them
/** null for an empty bank. slices: a bit for each of the eight parts of a loop that plays. */
export function readHead(d) {
  if (d?.length !== HEAD || !framesOf(d)) return null; const loop = !!d[13], tempo = (d[8] << 8) | d[9], beats = 2 ** Math.min(4, d[12]);
  return { frames: framesOf(d), loop, bpm: tempo / 10, beats: loop ? beats : 0, play: loop && tempo ? Math.floor(PER_BEAT / tempo) * beats : framesOf(d), mode: d[10] & 3, slices: d[11], level: d[15] & 127 };
}
export const beatFrames = (tempo) => Math.floor(PER_BEAT / tempo);
const isTempo = (t) => t >= 200 && t <= 3000;
/** The unit does not check the length and has no room for more: a longer sample is never sent. */
export const fits = (head) => { const h = readHead(head); return !!h && h.frames <= MAX_FRAMES && head[12] < 5 && head[13] < 2 && head[10] < 4 && (!h.loop || (isTempo(h.bpm * 10) && h.frames >= h.play)); };
export const loopHead = (tempo, beats, mode = 0) => Uint8Array.from([...headStart(beatFrames(tempo) * (beats + 1), tempo), mode, 255, Math.log2(beats), 1, 255, 127]);
export const shotHead = (frames, mode = 2) => Uint8Array.from([...headStart(frames, 1200), mode, 255, 0, 0, 255, 127]);
const tempoOf = (frames, beats) => Math.round((beats * PER_BEAT) / frames);
/** Lengths in beats that a loop of this many frames can have on the unit: 20 to 300 BPM, and room for one beat more. */
export const beatsFor = (frames) => BEATS.filter((b) => { const t = tempoOf(frames, b); return isTempo(t) && beatFrames(t) * (b + 1) <= MAX_FRAMES; });
export function likelyBeats(frames) { const can = beatsFor(frames); return can.find((b) => { const t = tempoOf(frames, b); return t >= 900 && t <= 1800; }) ?? can.at(-1) ?? null; }
export const headText = (h) => (!h ? 'Empty' : h.loop ? `Loop, ${h.beats} beat${h.beats === 1 ? '' : 's'}, ${h.bpm.toFixed(1)} BPM, ${(h.play / RATE).toFixed(2)} s` : `One shot, ${(h.frames / RATE).toFixed(2)} s`);
/** How the button plays it, as the display marks it. A one-shot sample starts at its start in any case. */
export const modeText = (h) => ['1 --', '2 -G', '3 r-', '4 rG'][h.loop ? h.mode : h.mode | 2];

/** The room of the KP3 is in none of its documents. Reviews found 16 beats from 74 BPM up: that and the beat more, and never a longer sound. */
const KP3_FRAMES = beatFrames(740) * 17;
const bankOf = (more) => banks({ chunk: 'KPsm', what: 'sample bank', fits, end: (head) => readHead(head).play - 1, ...more });
export const { toWav, fromWav, readBankHead, readBank, bankMessages, writeBank, pairAt } = bankOf(), shortBanks = bankOf({ at: 5, numbered: false, fits: (head) => fits(head) && framesOf(head) <= KP3_FRAMES }); // shortBanks: the KP3
export { dataLength };
/** Any sound for a bank. beats: a loop of that length; 0: a one-shot sample. mode: 0-3 (loop), 2 or 3 (one shot). */
export async function soundSample(sound, { beats = 0, mode = beats ? 0 : 2 } = {}, say = () => true) {
  const ch = await atRate(sound, say); if (!ch) return null; const n = ch[0].length;
  const head = beats ? loopHead(tempoOf(n, beats), beats, mode) : shotHead(Math.min(MAX_FRAMES, n), mode), frames = framesOf(head) + 1;
  return { head, data: toData(ch.map((x) => floatToInt16(Float32Array.from({ length: frames }, (_, i) => (beats ? x[i % n] : x[i] ?? 0))))) };
}
