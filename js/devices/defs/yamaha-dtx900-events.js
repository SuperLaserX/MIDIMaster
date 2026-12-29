// Yamaha DTX900: the stack and alternate list of a kit (block 16 00 00): the notes each source of the pads plays. For each of the 47 sources the first event
// and how many (two bytes of 7 bits each), then 500 events of 8 bytes: step (two bytes), channel, note, gate time in 0.1 s, lowest and highest velocity, 0.
// Events of one step sound together (stack); each new hit plays the next step (alternate).
import { SOURCES } from './yamaha-dtx900-labels.js';

export const SOURCE_COUNT = 47, MAX = 500, HEAD = SOURCE_COUNT * 4, SIZE = HEAD + MAX * 8;
const two = (d, at) => d[at] << 7 | d[at + 1];
const put = (d, at, v) => { d[at] = v >> 7; d[at + 1] = v & 127; };
export const newEvent = (note = 38, step = 0) => ({ step, channel: 9, note, gate: 10, low: 0, high: 127 });
const START = [38, 40, 37, 31, 34, 27, 48, 14, 15, 47, 18, 19, 43, 20, 23, 41, 24, 25, 51, 52, 53, 59, 49, 55, 17, 57, 16, 46, 78, 42, 79, 44, 83, 36, 35, 26, 28, 29, 56, 67, 68, 65, 54, 58, 66, 76, 77];
/** What a new kit plays: one note for each source. */
export const defaultEvents = () => START.map((n) => [newEvent(n)]);

export function eventsOf(d, s) {
  const from = two(d, 4 * s), n = two(d, 4 * s + 2), out = [];
  for (let i = from; i < Math.min(MAX, from + n); i++) { const a = HEAD + 8 * i; out.push({ step: two(d, a), channel: d[a + 2], note: d[a + 3], gate: d[a + 4], low: d[a + 5], high: d[a + 6] }); }
  return out;
}
/** The events of all sources: [[event, ...], ...]. */
export const read = (d) => Array.from({ length: SOURCE_COUNT }, (_, s) => eventsOf(d, s));
/** The block of these events, one source after the other, the steps of each in order. */
export function write(all) {
  const d = new Uint8Array(SIZE);
  let at = 0;
  all.forEach((list, s) => {
    const l = [...list].sort((a, b) => a.step - b.step).slice(0, MAX - at);
    put(d, 4 * s, at); put(d, 4 * s + 2, l.length);
    for (const e of l) { const a = HEAD + 8 * at++; put(d, a, e.step); d[a + 2] = e.channel & 15; d[a + 3] = e.note & 127; d[a + 4] = e.gate & 127; d[a + 5] = e.low & 127; d[a + 6] = e.high & 127; }
  });
  return d;
}
export const total = (all) => all.reduce((n, l) => n + l.length, 0);
/** Map note -> [source names]. */
export function sourcesByNote(all) {
  const out = new Map();
  all?.forEach((l, s) => { for (const e of l) if (!out.get(e.note)?.includes(SOURCES[s])) out.set(e.note, [...(out.get(e.note) ?? []), SOURCES[s]]); });
  return all ? out : null;
}
