// Peavey DPM-SP (OS 1.4, 1.47) and SP+ (OS 2.10): messages and data, as the units' own programs do them in an emulator
// (docs/devices/peavey-dpmsp.md).
//
// F0 00 00 1B 02 05 dd cmd sub ... F7, dd = 7F: any unit. Commands 10h to 2Fh have one length byte and 7-bit values; the others
// have the length and the data as nibbles. A dump: the number (two bytes), 0, the data. The answer to it: 10 ee 00, ee = 0: done.
export const HEAD = [0xf0, 0, 0, 0x1b, 2, 5], ANY = 0x7f, EDIT = 0x7f; // (EDIT: the multi in use)
export const KINDS = ['wave', 'tone', 'map', 'preset', 'multi'], COUNT = { wave: 200, tone: 200, map: 128, preset: 128, multi: 16 };
export const SIZE = { wave: 0x40, tone: 0x50, map: 0x20 + 128 * 16, preset: 0x100, multi: 0x60 }, ZONES = 128, ZONE = 16, FIRST_ZONE = 0x20, LAYERS = [0x40, 0xa0], NAME = 14;
export const REMOTE = ['preset', 'map', 'tone', 'wave', 'disk', 'midi', 'utility', 'EXEC', 'INC', 'DEC', 'left', 'right'];
/** The settings with a message each (11 03, one 7-bit value), and those with 14 bits (32 01). */
export const SETTINGS = [1, 2, 3, 4, 5, 6, 7, 8], WORDS = [1, 2], BANK_AT = 12, SETTINGS_SIZE = BANK_AT + NAME;

const nib = (d) => Array.from(d).flatMap((v) => [v >> 4, v & 15]), word = (v) => [(v >> 8) & 255, v & 255];
const long = (cmd, sub, d) => Uint8Array.from([...HEAD, ANY, cmd, sub, ...nib(word(d.length)), ...nib(d), 0xf7]);
const short = (cmd, sub, d) => Uint8Array.from([...HEAD, ANY, cmd, sub, d.length, ...d, 0xf7]);
export const M = { long, short,
  ask: (kind, n) => long(1, KINDS.indexOf(kind), word(n)), dump: (kind, n, data) => long(2, KINDS.indexOf(kind), [...word(n), 0, ...outOf(kind, data)]),
  list: (kind) => short(0x12, 2, [KINDS.indexOf(kind)]), space: () => short(0x12, 1, [0]), merge: (left, right) => long(0x31, 1, [...word(left), ...word(right)]),
  button: (n) => short(0x11, 1, [n]), askBank: () => short(0x11, 2, [0]), bank: (chars) => short(0x11, 2, [1, ...chars]),
  askSetting: (p) => short(0x11, 3, [p, 0]), setting: (p, v) => short(0x11, 3, [p, 1, v]), askWord: (p) => long(0x32, 1, [p, 0]), word: (p, v) => long(0x32, 1, [p, 1, ...word(v)]),
};
export const zonesOf = (d) => Math.min(ZONES, d[0x10] + 1);
/** The effects of OS 2 that a preset carries: the unit sends them, refuses them when they come back, and keeps its own. */
const FX = [[0x57, 0xa0], [0xb7, 0x100]];
export const hasFx = (d) => d.length === SIZE.preset && FX.some(([a, b]) => d.slice(a, b).some((v) => v));
/** The bytes that go to the unit. */
export function outOf(kind, data) {
  const d = Uint8Array.from(data);
  if (kind === 'map') return d.slice(0, FIRST_ZONE + ZONE * zonesOf(d));
  if (kind === 'preset') for (const [a, b] of FX) d.fill(0, a, b);
  return d;
}
const whole = (kind, d) => { if (kind !== 'map') return d.length === SIZE[kind] ? d : null; if (d.length < FIRST_ZONE + ZONE || d.length !== FIRST_ZONE + ZONE * zonesOf(d)) return null; const x = new Uint8Array(SIZE.map); x.set(d); return x; };

export const isOwn = (b) => HEAD.every((v, i) => b[i] === v);
/** A message of the SP -> { kind, ... }, or null: another unit's, not whole, or one that this editor does not know. */
export function parse(b) {
  if (!b || !isOwn(b) || b.at(-1) !== 0xf7 || b.length < 11) return null;
  const cmd = b[7], sub = b[8];
  if (cmd === 0x10) return b.length === 11 ? { kind: 'answer', code: sub } : null;
  if (cmd > 0x10 && cmd < 0x30) {
    const n = b[9], d = b.slice(10, -1); if (d.length !== n) return null;
    if (cmd === 0x12 && n === 1 && d[0] < 5 && (sub === 1 || sub === 2)) return { kind: 'ask', what: sub === 1 ? 'space' : 'list', of: KINDS[d[0]] };
    if (cmd !== 0x11) return null;
    if (sub === 1 && n === 1 && d[0] < REMOTE.length) return { kind: 'button', n: d[0] };
    if (sub === 2) return n === 1 && !d[0] ? { kind: 'ask', what: 'bank' } : n === 1 + NAME && d[0] === 1 ? { kind: 'bank', data: d.slice(1) } : null;
    if (sub === 3 && SETTINGS.includes(d[0])) return n === 2 && !d[1] ? { kind: 'ask', what: 'setting', n: d[0] } : n === 3 && d[1] === 1 ? { kind: 'setting', n: d[0], value: d[2] } : null;
    return null;
  }
  const hex = b.slice(9, -1); if (hex.length < 4 || hex.length % 2 || hex.some((v) => v > 15)) return null;
  const all = Uint8Array.from({ length: hex.length / 2 }, (_, i) => (hex[2 * i] << 4) | hex[2 * i + 1]), d = all.slice(2), at = (i) => (d[i] << 8) | d[i + 1]; if (d.length !== ((all[0] << 8) | all[1])) return null;
  if (cmd === 1 && sub < 5 && d.length === 2) return { kind: 'ask', what: 'item', of: KINDS[sub], n: at(0) };
  if (cmd === 2 && sub < 5 && d.length > 3) { const data = whole(KINDS[sub], d.slice(3)); return data ? { kind: KINDS[sub], n: at(0), data } : null; }
  if (cmd === 4 && sub === 1 && d.length === 25) return { kind: 'space', of: KINDS[d[0]], used: at(6), total: at(21), free: at(23) };
  if (cmd === 4 && sub === 2 && d.length % 16 === 2) return { kind: 'list', of: KINDS[d[0]], items: Array.from({ length: (d.length - 2) / 16 }, (_, i) => ({ n: at(2 + 16 * i), name: text(d.slice(4 + 16 * i, 18 + 16 * i)) })) };
  if (cmd === 0x31 && sub === 1 && d.length === 4) return { kind: 'merge', left: at(0), right: at(2) };
  if (cmd === 0x32 && sub === 1 && WORDS.includes(d[0])) return d.length === 2 && !d[1] ? { kind: 'ask', what: 'word', n: d[0] } : d.length === 4 && d[1] === 1 ? { kind: 'word', n: d[0], value: at(2) } : null;
  return null;
}
export const ERRORS = { 1: 'it does not know this message', 2: 'the message is too short', 3: 'the message is too long', 4: 'nothing has this number', 5: 'it has no such number', 6: 'its memory is full', 8: 'a value is out of range', 9: 'it does not know this setting', 0x0a: 'it is busy', 0x0b: 'a value is not allowed. With OS 1 the resonance must be 0 and a group can have 16 voices at most' };

const text = (d) => String.fromCharCode(...d).replace(/[^ -~]/g, ' ').trimEnd();
export const nameOf = (d) => text(d.slice(0, NAME));
export function setName(d, t) { const s = String(t).replace(/[^ -~]/g, ' ').padEnd(NAME).slice(0, NAME); for (let i = 0; i < NAME; i++) d[i] = s.charCodeAt(i); return d; }
const fresh = (kind, name, l) => { const d = setName(new Uint8Array(SIZE[kind]), name); for (const [at, ...v] of l) d.set(v, at); return d; };
/** New items, with the values that the unit gives its own. */
export const init = {
  wave: () => fresh('wave', 'wave', [[0x32, 0x58, 0x94], [0x36, 0x17, 0x70]]),
  tone: (name = 'Init tone') => fresh('tone', name, [[0x12, 99, 20, 0, 0, 99, 20, 1], [0x1d, 99], [0x2b, 10]]),
  map: (name = 'Init map') => fresh('map', name, [[FIRST_ZONE, 0, 0, 0, 127, 0, 80]]),
  preset: (name = 'Init preset') => fresh('preset', name, [[0x10, ...Array(8).fill(16)], [0x20, 255, 255, 255], [0x27, 60, 49], ...LAYERS.flatMap((o) => [[o + 6, 128, 128, 128], [o + 10, 3], [o + 18, 12, 60]])]),
  multi: (name = 'Init multi') => fresh('multi', name, [[0x12, ...Array(8).fill(16)], [0x32, ...Array(16).fill(127)]]),
  settings: () => { const d = new Uint8Array(SETTINGS_SIZE).fill(0); d[3] = 127; d[10] = 4; d.fill(32, BANK_AT); return d; },
};
/** The settings as bytes: eight values, two words, the name of the bank. */
export function settingInto(d, m) { if (m.kind === 'setting') d[m.n - 1] = m.value; else if (m.kind === 'word') d.set([m.value >> 8, m.value & 255], 6 + 2 * m.n); else if (m.kind === 'bank') d.set(m.data, BANK_AT); return d; }
export const wordOf = (d, p) => (d[6 + 2 * p] << 8) | d[7 + 2 * p];
export const settingsOut = (d) => [...SETTINGS.map((p) => M.setting(p, d[p - 1])), ...WORDS.map((p) => M.word(p, wordOf(d, p))), M.bank(d.slice(BANK_AT, BANK_AT + NAME))];
export const settingsAsk = () => [...SETTINGS.map((p) => M.askSetting(p)), ...WORDS.map((p) => M.askWord(p)), M.askBank()];
/** Same as far as the unit keeps what it is sent. */
// (of a wave: its place, length, rate, direction of the loop and stereo are the unit's own)
export function same(kind, a, b) {
  if (!a || !b) return false; const x = outOf(kind, a), y = outOf(kind, b);
  return x.length === y.length && x.every((v, i) => v === y[i] || (kind === 'wave' && ((i > 0x0f && i < 0x18) || (i > 0x1f && i < 0x24) || (i > 0x2f && i < 0x34) || (i === 0x0e && !((v ^ y[i]) & 0x80)))));
}
