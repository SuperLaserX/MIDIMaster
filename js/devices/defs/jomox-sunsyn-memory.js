// The JoMoX SunSyn 2.0's memory and its one SysEx message, from its OS 2.02 (PIC17C7xx) and checked against it in an
// emulator (tools/jomox/sunsyn.mjs, tests/jomox-sunsyn-emu.test.js); docs/devices/jomox-sunsyn.md. No DOM here.
//
// The dump is the memory from word 8500 on, 62 976 bytes, low byte of each word first: 256 singles of 64 words, 128 multis of
// 34, the settings; and between and after them the unit's own working memory, program code included. So only the parts named
// here are ever changed, in a memory the unit itself has just sent.
export const SINGLE = 128, SINGLES = 256, MULTI = 68, MULTIS = 128, VOICES = 8;
export const MEMORY = 0xf600, MULTI_AREA = 0x8000, SETTINGS = 0xf5e0, SETTINGS_SIZE = 20;
const u8 = (x) => Uint8Array.from(x);

// ------------------------------------------------------------------ the message: each byte as its top bit and its seven others
export const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x31 && raw[2] === 0x7f && raw[3] === 0x66;
/** Bits 4 and 5 of the channel byte are an operating system or a wave set: never a memory. */
export const isDump = (raw) => isOurs(raw) && raw.length === MEMORY * 2 + 6 && !(raw[4] & 0x70);
export function memoryOf(raw) {
  if (!isDump(raw)) return null;
  const d = new Uint8Array(MEMORY);
  for (let i = 0; i < MEMORY; i++) d[i] = (raw[5 + 2 * i] & 1) << 7 | (raw[6 + 2 * i] & 127);
  return d;
}
export function dumpOf(d, channel = 0) {
  const out = new Uint8Array(MEMORY * 2 + 6);
  out.set([0xf0, 0x31, 0x7f, 0x66, channel & 15]);
  for (let i = 0; i < MEMORY; i++) { out[5 + 2 * i] = d[i] >> 7; out[6 + 2 * i] = d[i] & 127; }
  out[out.length - 1] = 0xf7;
  return out;
}

// ------------------------------------------------------------------ what is where
const three = (i) => String(i).padStart(3, '0');
export const AREAS = {
  singles: { count: SINGLES, size: SINGLE, at: (i) => i * SINGLE, name: three, word: 'Single' },
  multis: { count: MULTIS, size: MULTI, at: (i) => MULTI_AREA + i * MULTI, name: three, word: 'Multi' },
};
const WHAT = Object.keys(AREAS);
export const partFrom = (d, what, i) => d.slice(AREAS[what].at(i), AREAS[what].at(i) + AREAS[what].size);

// Names: 12 characters, the first in the high byte of a word. 1Eh and 1Fh are the display's own signs.
const SIGNS = { 0x1e: '▲', 0x1f: '▼' }, BACK = { '▲': 0x1e, '▼': 0x1f };
export const NAME_AT = { singles: 0x3a * 2, multis: 0x1c * 2 }, NAME_LENGTH = 12;
const place = (at, i) => at + (i ^ 1);
export const nameChar = (c) => (c >= 32 && c < 127) || c === 0x25b2 || c === 0x25bc;
export const readName = (d, at) => Array.from({ length: NAME_LENGTH }, (_, i) => { const c = d[place(at, i)]; return SIGNS[c] ?? (c >= 32 && c < 127 ? String.fromCharCode(c) : ' '); }).join('').trimEnd();
export function writeName(d, at, text) {
  const t = [...String(text ?? '')];
  for (let i = 0; i < NAME_LENGTH; i++) d[place(at, i)] = BACK[t[i]] ?? (t[i]?.charCodeAt(0) ?? 32) & 127;
  return d;
}
export const nameOf = (what, d) => readName(d, NAME_AT[what]);

// ------------------------------------------------------------------ start contents of our own
/** Words (index: value) into bytes, low byte first. */
export const setWord = (d, w, v) => { d[2 * w] = v & 255; d[2 * w + 1] = v >> 8 & 255; };
export const word = (d, w) => d[2 * w] | d[2 * w + 1] << 8;
export function initSingle() {
  const d = new Uint8Array(SINGLE), w = {
    0: 0x0200, 1: 0x0200, 2: 0x0050, 4: 0x74, 5: 0x74, 6: 0xfe, 0x0c: 0x80, 0x0d: 0x80, 0x0e: 0x20, 0x10: 0x80, 0x11: 0xfe, 0x12: 0x20,
    0x13: 0xa0, 0x18: 0x40, 0x1a: 0xfe, 0x20: 0x2f00, 0x23: 0, 0x24: 0xff7f, 0x2a: 0xffff, 0x2b: 0x200, 0x2c: 0x200, 0x35: 0xfe,
  };
  for (const [i, v] of Object.entries(w)) setWord(d, Number(i), v);
  return writeName(d, NAME_AT.singles, 'Init');
}
export function initMulti() {
  const d = new Uint8Array(MULTI);
  for (let v = 0; v < VOICES; v++) { d[v] = v; d[8 + (v >> 1)] |= v << 4 * (v & 1); d[12 + (v >> 1)] |= v << 4 * (v & 1); d[16 + v] = 0xfe; }
  return writeName(d, NAME_AT.multis, 'Init Multi');
}
export function initMemory() {
  const d = new Uint8Array(MEMORY), s = initSingle(), m = initMulti();
  for (let i = 0; i < SINGLES; i++) d.set(s, AREAS.singles.at(i));
  for (let i = 0; i < MULTIS; i++) d.set(m, AREAS.multis.at(i));
  setWord(d.subarray(SETTINGS), 1, 0xdb00); setWord(d.subarray(SETTINGS), 9, 7);
  return d;
}
const INIT = { singles: initSingle, multis: initMulti };

// ------------------------------------------------------------------ the editor's copy of the memory, a state per open device
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const states = new WeakMap();
export function stateOf(x) {
  const key = x?.loadedKeys ?? x?.loaded ?? x;
  if (!states.has(key)) states.set(key, { copy: null, at: 0, before: null, singles: new Map(), multis: new Map(), waiting: null });
  return states.get(key);
}
export const itemAt = (st, what, i) => u8(st[what].get(i) ?? (st.copy ? partFrom(st.copy, what, i) : INIT[what]()));
/** Keep an edit; one that is as the copy holds it is no edit. */
export function keep(st, what, i, bytes) {
  if (st.copy && same(partFrom(st.copy, what, i), bytes)) st[what].delete(i); else st[what].set(i, u8(bytes));
}
/** The memory `base` with every change on top. */
export function merged(st, base) {
  const d = u8(base);
  for (const what of WHAT) for (const [i, b] of st[what]) d.set(b, AREAS[what].at(i));
  return d;
}
/** The unit's memory `base` with another memory's singles and multis: all that ever goes back. */
export function withSounds(base, from) {
  const d = u8(base);
  for (const what of WHAT) { const a = AREAS[what]; d.set(from.subarray(a.at(0), a.at(a.count)), a.at(0)); }
  return d;
}
export const clearEdits = (st) => { for (const what of WHAT) st[what].clear(); };
/** After a read: edits that say the same as the unit are none. */
export const settle = (st) => { for (const what of WHAT) for (const [i, b] of [...st[what]]) keep(st, what, i, b); };
export function differences(a, b) {
  const out = [];
  for (const what of WHAT) for (let i = 0; i < AREAS[what].count; i++) if (!same(partFrom(a, what, i), partFrom(b, what, i))) out.push(`${AREAS[what].word} ${AREAS[what].name(i)}`);
  return out;
}
export const pendingItems = (st) => WHAT.flatMap((what) => [...st[what]].sort((a, b) => a[0] - b[0]).map(([i, b]) => ({ key: `${what}:${i}`, what, i, label: `${AREAS[what].word} ${AREAS[what].name(i)}`, detail: nameOf(what, b), undo: () => st[what].delete(i) })));
