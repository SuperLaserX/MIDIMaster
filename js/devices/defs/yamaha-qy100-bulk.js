// Yamaha QY100: songs, styles, guitar effects and Utility settings over MIDI (SysEx model 5F), from its Data List (2646875.pdf,
// p. 56-57 and table 1-9). The document gives the messages and their addresses, not what is inside a block: the editor keeps the
// blocks as they come. The high address byte has 1x here; the same messages with 0x are in the QY70's format.

export const SEQ = 0x5f;
export const SONGS = 20, STYLES = 64, EFFECTS = 23;
const HEAD = [0xf0, 0x43], MODE = 0x10;
export const KIND = { song: 0x11, style: 0x12, settings: 0x13, list: 0x15, effect: 0x16 };
const NAMES = Object.fromEntries(Object.entries(KIND).map(([k, v]) => [v, k]));

export const enterBulk = () => [...HEAD, 0x10, SEQ, MODE, 0, 0, 1, 0xf7];
export const leaveBulk = () => [...HEAD, 0x10, SEQ, MODE, 0, 0, 0, 0xf7];
export const askStatus = () => [...HEAD, 0x30, SEQ, MODE, 0, 0, 0xf7];
export const ask = (kind, no = 0) => [...HEAD, 0x20, SEQ, KIND[kind], no, 0, 0xf7];

export const isSeq = (raw) => raw?.length > 7 && raw[0] === 0xf0 && raw[1] === 0x43 && raw[3] === SEQ;
/** The bulk mode the unit says it is in: true, false, or null when `raw` is not that answer. */
export const statusOf = (raw) => (isSeq(raw) && raw.length === 9 && (raw[2] & 0xf0) === 0x10 && raw[4] === MODE && !raw[5] && !raw[6] ? raw[7] === 1 : null);
/** Commands that erase songs or styles or start the guitar effects again (08 and 18 in table 1-9). */
export const isClear = (raw) => isSeq(raw) && (raw[2] & 0xf0) === 0x10 && (raw[4] & 0x0f) === 8;
/** A block: { kind, no, track, size, data }, or null (another message, or damaged). `qy70`: it is in the QY70's format. */
export function parseBlock(raw) {
  if (!isSeq(raw) || raw[2] & 0xf0 || raw.length < 12) return null;
  const size = raw[4] * 128 + raw[5], qy70 = raw[6] < 0x10, kind = NAMES[raw[6] | 0x10];
  if (!kind || raw.length !== size + 11) return null;
  if (kind !== 'list' && raw.slice(4, -1).reduce((s, x) => s + x, 0) & 127) return null;
  return { kind, qy70, no: raw[7], track: raw[8], size, data: raw.slice(9, -2) };
}
/** A block message (the simulator and the tests). */
export function blockMessage(kind, no, track, data) {
  const body = [data.length >> 7, data.length & 127, KIND[kind], no, track, ...data];
  return Uint8Array.from([...HEAD, 0, SEQ, ...body, -body.reduce((s, x) => s + x, 0) & 127, 0xf7]);
}
const nn = (v) => String(v + 1).padStart(2, '0');
/** The setups in the unit's order: 18 for guitar, 5 for a microphone (Data List p. 41). */
export const effectName = (no) => (no < 18 ? `G${nn(no)}` : `M${nn(no - 18)}`);
export const placeName = (kind, no) => ({ song: `Song ${nn(no)}`, style: `Style U${nn(no)}`, effect: `Amp setup ${no < EFFECTS ? effectName(no) : no + 1}`, settings: 'Utility settings', list: 'List of songs or styles' })[kind];
