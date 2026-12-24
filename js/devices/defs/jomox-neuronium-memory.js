// The JoMoX Resonator Neuronium's memory and its one SysEx message, from its OS 2.01 (PIC17C7xx) and checked against it in an
// emulator (tools/jomox/neuronium.mjs, tests/jomox-neuronium-emu.test.js); docs/devices/jomox-neuronium.md. No DOM here.
//
// The dump is the memory from word 8300 on, 64 000 bytes, low byte of each word first: 101 presets of 312 words, the unit's own
// working memory, the settings. Only presets are ever changed, in a memory the unit itself has just sent.
export const PRESET = 624, PRESETS = 101, NEURONS = 6, BLOCK = 51;
export const MEMORY = 0xfa00, SETTINGS = 0xf9e0, SETTINGS_SIZE = 12;
const u8 = (x) => Uint8Array.from(x);

// ------------------------------------------------------------------ the message: each byte as its top bit and its seven others
export const isOurs = (raw) => raw?.[0] === 0xf0 && raw[1] === 0x31 && raw[2] === 0x7f && raw[3] === 0x64;
/** Bit 4 of the channel byte is an operating system: never a memory. */
export const isDump = (raw) => isOurs(raw) && raw.length === MEMORY * 2 + 6 && !(raw[4] & 0x70);
export function memoryOf(raw) {
  if (!isDump(raw)) return null;
  const d = new Uint8Array(MEMORY);
  for (let i = 0; i < MEMORY; i++) d[i] = (raw[5 + 2 * i] & 1) << 7 | (raw[6 + 2 * i] & 127);
  return d;
}
export function dumpOf(d, channel = 0) {
  const out = new Uint8Array(MEMORY * 2 + 6);
  out.set([0xf0, 0x31, 0x7f, 0x64, channel & 15]);
  for (let i = 0; i < MEMORY; i++) { out[5 + 2 * i] = d[i] >> 7; out[6 + 2 * i] = d[i] & 127; }
  out[out.length - 1] = 0xf7;
  return out;
}

// ------------------------------------------------------------------ what is where
export const three = (i) => String(i).padStart(3, '0');
export const presetFrom = (d, i) => d.slice(i * PRESET, (i + 1) * PRESET);
/** Bytes of preset 100 the unit uses for itself all the time (words FE00-FE0D): the end of its neuron 6. */
export const WORN = { preset: 100, from: 576, to: 604 };

// Names: 12 characters, the first in the high byte of a word.
export const NAME_AT = 612, NAME_LENGTH = 12;
const place = (i) => NAME_AT + (i ^ 1);
export const nameOf = (d) => Array.from({ length: NAME_LENGTH }, (_, i) => { const c = d[place(i)]; return c >= 32 && c < 127 ? String.fromCharCode(c) : ' '; }).join('').trimEnd();
export function writeName(d, text) {
  const t = String(text ?? '');
  for (let i = 0; i < NAME_LENGTH; i++) d[place(i)] = (t.charCodeAt(i) || 32) & 127;
  return d;
}

// ------------------------------------------------------------------ start contents of our own
/** Low and high byte of word w of neuron n's block. */
export const lo = (n, w) => 2 * (n * BLOCK + w);
export const hi = (n, w) => lo(n, w) + 1;
/** The words of a neuron's Net Input and Net FM from neurons 1-6: the unit's own order, neuron 6 stands among the others' FM. */
export const INPUT_AT = [0, 1, 2, 3, 4, 7], FM_AT = [5, 6, 8, 9, 10, 11];
export function initPreset() {
  const d = new Uint8Array(PRESET);
  for (let n = 0; n < NEURONS; n++) {
    for (const k of INPUT_AT) d[lo(n, k)] = 128;
    d[lo(n, 12)] = 200; d[hi(n, 12)] = 48;
    for (let s = 0; s < 16; s++) { d[lo(n, 13 + s)] = 0xaa; d[hi(n, 13 + s)] = 0xaa; }
    for (let w = 29; w < 37; w++) d[lo(n, w)] = d[hi(n, w)] = 128;
    for (let k = 0; k < 8; k++) { const v = [15, 0, 15, 15, 15, 15, 15, 0][k] << 4 | 2; d[hi(n, 37 + k)] = v | (k % 2 ? 0 : 1); d[lo(n, 37 + k)] = v; }
    d[lo(n, 47)] = 253; d[lo(n, 48)] = 100; d[lo(n, 49)] = 254; d[lo(n, 50)] = 60;
  }
  return writeName(d, 'Init');
}
export function initMemory() {
  const d = new Uint8Array(MEMORY), p = initPreset(), s = d.subarray(SETTINGS);
  for (let i = 0; i < PRESETS; i++) d.set(p, i * PRESET);
  s.set([0, 5, 0, 0, 0, 82, 0, 0, 65, 254, 0, 0x0b]);
  return d;
}

// ------------------------------------------------------------------ the editor's copy of the memory, a state per open device
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
const states = new WeakMap();
export function stateOf(x) {
  const key = x?.loadedKeys ?? x?.loaded ?? x;
  if (!states.has(key)) states.set(key, { copy: null, at: 0, before: null, edits: new Map(), waiting: null });
  return states.get(key);
}
export const presetAt = (st, i) => u8(st.edits.get(i) ?? (st.copy ? presetFrom(st.copy, i) : initPreset()));
/** Keep an edit; one that is as the copy holds it is no edit. */
export function keep(st, i, bytes) {
  if (st.copy && same(presetFrom(st.copy, i), bytes)) st.edits.delete(i); else st.edits.set(i, u8(bytes));
}
/** The memory `base` with every change on top. */
export function merged(st, base) {
  const d = u8(base);
  for (const [i, b] of st.edits) d.set(b, i * PRESET);
  return d;
}
/** The unit's memory `base` with another memory's presets: all that ever goes back. */
export function withPresets(base, from) { const d = u8(base); d.set(from.subarray(0, PRESETS * PRESET)); return d; }
/** After a read: edits that say the same as the unit are none. */
export const settle = (st) => { for (const [i, b] of [...st.edits]) keep(st, i, b); };
/** The presets that differ, without the bytes the unit wears out by itself. */
export function differences(a, b) {
  const out = [], plain = (d, i) => { const p = presetFrom(d, i); if (i === WORN.preset) p.fill(0, WORN.from, WORN.to); return p; };
  for (let i = 0; i < PRESETS; i++) if (!same(plain(a, i), plain(b, i))) out.push(three(i));
  return out;
}
export const pendingItems = (st) => [...st.edits].sort((a, b) => a[0] - b[0]).map(([i, b]) => ({ key: i, i, label: `Preset ${three(i)}`, detail: nameOf(b), undo: () => st.edits.delete(i) }));
