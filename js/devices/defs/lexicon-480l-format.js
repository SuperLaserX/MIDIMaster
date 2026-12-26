// Lexicon 480L (software V4.10, read from its EPROMs and run in an emulator): the program ("setup") and its messages.
// A setup is 144 bytes, words with the high byte first: algorithm, name (12 characters), number of settings + 30, the settings,
// then 10 patches of source, destination and scale. Every number and text here comes from the unit's own tables.
import { ALGORITHMS, TEXTS, RT, ROOM, PRESETS, SOURCES as SRC, NAME_CHARS } from './lexicon-480l-data.js';
export { PRESETS, NAME_CHARS };

export const SIZE = 144, NAME = 12, PATCHES = 10, REGS = 50, WORDS = 16, FIRST_REG = 924, FIRST_CART = 974, NOTE_EVENT = 69, GLOBALS = 11;
const range = (n) => Array.from({ length: n }, (_, i) => i), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const word = (d, at) => d[at] << 8 | d[at + 1];
export const setWord = (d, at, v) => { d[at] = v >> 8 & 255; d[at + 1] = v & 255; };
const table = Object.fromEntries(Object.entries(TEXTS).map(([k, t]) => [k, t.split('|')]));
/** Algorithm number -> { id, name, what, settings: [{ n, label, group, count, kind, start }] } */
export const ALGOS = Object.fromEntries(ALGORITHMS.map(([id, name, what, text]) => [id, { id, name, what, settings: text ? text.split('\n').map((l, n) => {
  const [label, group, count, kind, start] = l.split('~'); return { n, label, group, count: Number(count), kind, start: Number(start) };
}) : [] }]));
export const ALGO_LIST = ALGORITHMS.map((a) => a[0]);
export const algo = (d) => ALGOS[word(d, 0)];
export const settingAt = (s) => WORDS + 2 * s.n;
export const patchAt = (d, i, k) => WORDS + 2 * (algo(d)?.settings.length ?? 0) + 6 * i + 2 * k;

// ------------------------------------------------------------------ the text of a value
const signed = (v) => (v > 0 ? `+${v}` : String(v)), fixed = (v, n) => v.toFixed(n);
const sec = (ms) => `${fixed(ms / 1000, 3)} s`, NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const HALF = ['Unison', 'Minor 2nd', 'Major 2nd', 'Minor 3rd', 'Major 3rd', '4th', 'Tritone', '5th', 'Minor 6th', 'Major 6th', 'Minor 7th', 'Major 7th', 'Octave'];
const cents = (ratio) => { const c = Math.round(1200 * Math.log2(ratio)); return `${c > 0 ? '+' : ''}${c} cents`; };
const decibel = (t) => { t = Math.min(t, 220); if (t <= 0) return 'Off'; const q = t < 121 ? -(145 - t) * 2 : t < 169 ? t - 169 : t < 173 ? 0 : t - 172; return q ? `${q > 0 ? '+' : ''}${fixed(q / 4, 2)} dB` : '0 dB'; };
const setting = (d, n, or) => (d ? word(d, WORDS + 2 * n) : or);
const roomOf = (id, d) => (ROOM[id] || ROOM[2])[clamp(setting(d, 0, 20), 0, 31 + (id > 100 ? 7 : 0) + (id === 104 ? 6 : 0))];
/** RT MID, SPREAD: in the Reverb decay mode they follow SIZE; with "Effects" they do not. */
const free = (id, d) => (id === 104 ? false : setting(d, id === 103 ? 19 : 23, 0) > 9);
const rate = (v) => `${Math.floor(v / 256 * 100)} %`;
const KINDS = {
  n: (v) => String(v), oo: (v) => (v ? 'On' : 'Off'), lr: (v) => (v ? 'Right' : 'Left'), sm: (v) => (v ? 'Two channels' : 'Stereo'), sign: (v) => (v ? 'All positive' : 'Mixed'), n01: (v) => (v ? 'On' : 'Off'),
  'n:ms': (v) => `${v} ms`, 'n:dB': (v) => `${v} dB`, 'nn:dB': (v) => (v ? `-${v} dB` : '0 dB'), 'n:samples': (v) => `${v} samples`,
  ms2: (v) => `${2 * v} ms`, dly: (v) => `${fixed(Math.floor(v * 8.32 + 1e-6) / 100, 2)} ms`,
  dlym: (v, d, s) => KINDS.dly(Math.min(s.count - 1, Math.floor(v * (setting(d, 20, 50) + 50) / 100))),
  mult: (v) => `x ${fixed((v + 50) / 100, 2)}`, pct: (v) => `${signed(v - 99)} %`, times: (v) => (v > 1 ? `${v} times` : 'Once'), voice: (v) => `Voice ${v + 1}`,
  half: (v) => sec(Math.floor(v / 2)), milli: (v) => sec(v), hold: (v) => (v < 40 ? 'No retrigger' : sec(Math.floor(v / 2))), holdm: (v) => (v < 10 ? 'No retrigger' : sec(v)),
  mark: (v, _d, s) => (v ? v >= s.count - 2 ? 'At the end' : sec(Math.floor(v / 2)) : 'At the start'), mark1: (v, _d, s) => (v ? v === s.count - 1 ? 'At the end' : sec(v) : 'At the start'),
  order: (v) => (v === 2715 ? 'Together' : v > 2715 ? `Forward first, by ${sec(Math.floor((v - 2715) / 2))}` : `Reverse first, by ${sec(Math.floor((2715 - v) / 2))}`),
  note: (v) => `${NOTES[v % 12]}${Math.floor(v / 12) - 2}`, decade: (v) => `x ${10 ** v / 100}`, fine16: (v) => `${v}/16`,
  freq: (v, d) => { const f = v * 10 ** (setting(d, 2, 2) - 2); return f >= 1000 ? `${Number(fixed(f / 1000, 3))} kHz` : `${Number(fixed(f, 2))} Hz`; },
  level: (v, d) => { const f = algo(d ?? [0, 0])?.settings.find((s) => s.kind === 'fine'); return decibel(v + (f ? setting(d, f.n, 16) - 16 : 0)); },
  fine: (v) => (v === 16 ? '0' : `${signed(v - 16)} step${Math.abs(v - 16) === 1 ? '' : 's'}`), eqgain: (v) => (v === 24 ? '0 dB' : `${v > 24 ? '+' : ''}${fixed((v - 24) / 2, 1)} dB`),
  speed: (v) => `${Math.floor(v * 1208 / 256)} km/h`,
  time: (v, d) => `${fixed(Math.min(2 * v + 4, doppler(d)) / 10, 1)} s`,
  dist: (v, d) => `${fixed(Math.floor((v + 2) * Math.min(2 * setting(d, 1, 30) + 4, doppler(d)) * 3353 / 20240) / 10, 1)} m`,
  rt: (v, d, _s, id) => { if (v === 64) return 'Infinite'; const t = RT[id > 100 ? 103 : 2][v], ms = free(id, d) ? t : Math.floor(t * roomOf(id, d) / 160); return `${fixed(Math.floor(ms / 10) / 100, 2)} s`; },
  spread: (v, d, _s, id) => String(free(id, d) ? v : Math.floor(v * roomOf(id, d) / 160)),
  wander: (v, d) => { const k = v > 50 ? (v - 50) * 8 + 130 : v > 30 ? (v - 30) * 4 + 50 : v > 10 ? (v - 10) * 2 + 10 : v, us = 21 * Math.min(k, Math.floor((setting(d, 0, 30) + 1) * 1000 / 32)); return us < 10000 ? `${us} us` : `${Math.floor(us / 1000)} ms`; },
  semi: (v) => (v === 12 ? 'No change' : v < 12 ? `${HALF[12 - v]} down` : `${HALF[v - 12]} up`),
  glide: (v) => (v === 256 ? '0 cents' : cents(v > 256 ? v / 256 : 1 - Math.floor((256 - v) / 2) / 256)),
  finep: (v) => (v === 32 ? '0 cents' : cents(1 + (v - 32) / 256)),
  rate, rate768: (v) => (v === 256 ? 'Stopped' : v < 256 ? `-${rate(256 - v)}` : rate(v - 256)), rate1024: (v) => (v === 512 ? 'Stopped' : v < 512 ? `-${rate(512 - v)}` : rate(v - 512)),
};
const doppler = (d) => Math.floor((0xda700 / Math.max(1, setting(d, 0, 20)) | 0) - 0xda7 >> 8);
export function textOf(id, s, v, d = null) {
  if (s.kind.startsWith('t:')) return table[s.kind.slice(2)][v] ?? String(v);
  return KINDS[s.kind](v, d, s, id);
}
/** Kinds whose text depends on other settings. */
export const MOVES = new Set(['dlym', 'level', 'freq', 'time', 'dist', 'rt', 'spread', 'wander']);

// ------------------------------------------------------------------ patches
const SOURCE_NAMES = { 'PATCH OFF': 'Off', 'MOD WL': 'Mod wheel', FOOT: 'Foot pedal', BREATH: 'Breath', 'PORT TM': 'Portamento time', 'DATA ENT': 'Data entry', PORT: 'Portamento switch', 'SOST PED': 'Sostenuto pedal', 'SOFT PED': 'Soft pedal', 'PITCH WL': 'Pitch bend', 'AFTR TCH': 'Aftertouch', 'LST NOTE': 'Last note', 'LAST VEL': 'Last velocity', 'NOTE EVENT': 'Note starts an event', HOLD: 'Hold pedal', 'HOLD 2': 'Hold 2 pedal', TREMELO: 'Tremolo depth', EFFECTS: 'Effects depth', CHORUS: 'Chorus depth', CELESTE: 'Celeste depth', PHASER: 'Phaser depth' };
export const SOURCES = SRC.split('|').map((t) => SOURCE_NAMES[t] || t.replace(/^CTRL /, 'Controller ').replace(/^SW /, 'Switch ').replace(/^([A-Z])([A-Z]+)$/, (_m, a, b) => a + b.toLowerCase()));
const KEYS = { 0: 'Record', 1: 'Capture by hand', 2: 'Check the sample', 3: 'Overdub', 4: 'Play', 5: 'Cue', 6: 'Edit', 7: 'Play from MIDI' };
const pick = (...k) => k.map((n) => [n, KEYS[n]]);
/** What a note can start, for each algorithm: the keys on its LARC pages. */
export const EVENTS = { 11: [[0, 'Play']], 18: [[0, 'Synchronise'], [1, 'Pitch left or stereo from the note'], [2, 'Pitch right from the note']], 30: pick(0, 1, 2, 3, 4, 5), 31: pick(0, 1, 2, 3, 4, 5), 33: pick(0, 1, 2, 3, 4, 5), 34: pick(0, 1, 2, 4, 5),
  38: [...pick(0, 1, 2), [3, 'Play voice 1'], [4, 'Play voice 1 from MIDI'], [5, 'Cue voice 1'], [6, 'Play voice 2'], [7, 'Play voice 2 from MIDI'], [8, 'Cue voice 2']], 40: pick(0, 1, 2, 3, 4, 5, 6, 7), 43: pick(0, 1, 2, 3, 4, 5, 6, 7) };

// ------------------------------------------------------------------ a program
export const nameOf = (d) => String.fromCharCode(...d.slice(2, 14)).replace(/[^\x20-\x7e]/g, ' ').trimEnd();
const legal = (t) => String(t ?? '').toUpperCase().replace(/[_/]/g, '-').split('').map((c) => (NAME_CHARS.includes(c) ? c : ' ')).join('').slice(0, NAME).padEnd(NAME);
export const setName = (d, t) => { [...legal(t)].forEach((c, i) => { d[2 + i] = c.charCodeAt(0); }); };
/** Start values of the editor for an algorithm; the patches are off. */
export function start(id, name = 'INIT') {
  const d = new Uint8Array(SIZE), a = ALGOS[id];
  setWord(d, 0, id); setName(d, name); setWord(d, 14, a.settings.length + 30);
  for (const s of a.settings) setWord(d, settingAt(s), s.start);
  for (const i of range(PATCHES)) { setWord(d, patchAt(d, i, 1), 1); setWord(d, patchAt(d, i, 2), 300); }
  return d;
}
/** The unit sends whatever its memory holds behind the program's own data: those bytes are 0 here. A setup without patches gets empty ones, as in the unit. */
export function tidy(raw) {
  const d = Uint8Array.from(raw), a = algo(d); if (!a) return d;
  const n = a.settings.length;
  if (word(d, 14) !== n + 30) { setWord(d, 14, n + 30); for (const i of range(PATCHES)) { setWord(d, patchAt(d, i, 0), 0); setWord(d, patchAt(d, i, 1), 1); setWord(d, patchAt(d, i, 2), 300); } }
  d.fill(0, WORDS + 2 * n + 6 * PATCHES);
  return d;
}

// ------------------------------------------------------------------ messages
export const MARK = [0x0b, 9, 6, 0x0d, 0x0b, 6, 9, 0x0d], BULK = 4 + 2 * SIZE + 18;
const nib = (v, n) => range(n).map((i) => v >>> 4 * (n - 1 - i) & 15), sum = (b) => b.reduce((a, x) => a + x, 0) & 127, head = (cls, ch, sub) => [0xf0, 6, 1, cls << 4 | ch & 15, sub];
/** at: 'A' or 'B' (the program that plays), or a setup number 0-1023. */
export function setupMessage(d, at, ch = 0) {
  const live = typeof at === 'string', body = [...nib(live ? 0 : at, 3), ...nib(SIZE + 4, 4), ...Array.from(d).flatMap((x) => [x >> 4, x & 15]), ...MARK];
  return [...head(live ? 0 : 1, ch, live ? (at === 'B' ? 0x34 : 0x33) : at >= FIRST_CART ? 0x70 : at >= FIRST_REG ? 0x30 : 0x50), ...body, sum(body), 0xf7];
}
/** Classes 2: one value of a table. sub: 2 globals, 3/4 settings of A/B, 5/6 patches, 7/8 MIDI, 9/10 program map, 11/12 name. */
export const valueMessage = (sub, param, value, ch = 0) => [...head(2, ch, sub), param, ...nib(value & 0xfffff, 5), 0xf7];
export const request = (sub, op, index = 0, ch = 0) => [...head(4, ch, sub), op, ...nib(index, 4).reverse(), 0xf7];
export const askLive = (at, ch) => request(at === 'B' ? 4 : 3, 9, 0, ch), askSetup = (i, ch) => request(0, 7, i, ch), askMap = (at, ch) => request(at === 'B' ? 4 : 3, 0x0a, 0, ch), askGlobals = (ch) => request(0, 9, 0, ch);
export function globalsMessage(words, ch = 0) { const body = [...nib(words.length, 4), ...words.flatMap((v) => nib(v, 4))]; return [...head(0, ch, 0x50), ...body, sum(body), 0xf7]; }
export const loadMessage = (i, at, ch = 0) => [...head(3, ch, at === 'B' ? 8 : 7), 0, ...nib(i, 5), 0xf7];
export function mapMessage(map, at, ch = 0) { const body = [...map].flatMap((v) => nib(v & 0xfff, 3)); return [...head(7, ch, at === 'B' ? 1 : 0), ...body, sum(body), 0xf7]; }
export const isLoaded = (i) => i >= 1 && i <= 210;
export function parse(raw) {
  if (!raw || raw[0] !== 0xf0 || raw[1] !== 6 || raw[2] !== 1 || raw.at(-1) !== 0xf7 || raw.length < 7) return null;
  const cls = raw[3] >> 4, ch = raw[3] & 15, sub = raw[4], b = raw.slice(5, -1), val = (a, n) => { let v = 0; for (let i = 0; i < n; i++) v = v << 4 | b[a + i] & 15; return v; };
  for (const x of b) if (x > 127) return null;
  const m = { cls, ch, sub };
  if (cls < 2) {
    if (!cls && sub === 0x50) { m.kind = 'globals'; const n = val(0, 4); m.ok = n >= 1 && n <= GLOBALS && b.length === 5 + 4 * n && sum(b.slice(0, -1)) === b.at(-1); if (m.ok) m.words = range(n).map((i) => val(4 + 4 * i, 4)); return m; }
    m.kind = cls ? 'stored' : 'live'; m.index = val(0, 3); m.at = sub === 0x34 ? 'B' : 'A';
    const n = val(3, 4) - 4, body = b.slice(0, -1); m.ok = n >= 0 && n <= SIZE && b.length === 7 + 2 * n + 9 && sum(body) === b.at(-1) && MARK.every((x, i) => x === b[7 + 2 * n + i]);
    if (m.kind === 'live' && sub !== 0x33 && sub !== 0x34) m.ok = false;
    if (m.ok) { m.raw = Uint8Array.from(range(n), (i) => val(7 + 2 * i, 2)); if (n === SIZE) m.data = tidy(m.raw); else m.ok = false; }
    return m;
  }
  if (cls === 2) return { ...m, kind: 'value', ok: b.length === 6, param: b[0], value: val(1, 5) };
  if (cls === 3) return { ...m, kind: 'event', ok: b.length === 6, param: b[0], value: val(1, 5) };
  if (cls === 4) return { ...m, kind: 'request', ok: b.length === 5, op: b[0], index: b[1] & 15 | (b[2] & 15) << 4 | (b[3] & 15) << 8 | (b[4] & 15) << 12 };
  if (cls === 7) { m.kind = 'map'; m.at = sub === 1 ? 'B' : 'A'; m.ok = sub < 2 && b.length === 385 && sum(b.slice(0, -1)) === b.at(-1); if (m.ok) m.map = range(128).map((i) => val(3 * i, 3)); return m; }
  return { ...m, kind: 'other', ok: false };
}
/** Messages that the editor never sends: they clear or replace memory without a trace, or the unit takes them for something else. */
export function harmful(raw) {
  const m = parse(raw); if (!m) return raw?.[0] === 0xf0 && raw[1] === 6 && raw[2] === 1 ? 'This message is damaged.' : '';
  if (m.kind === 'event') { if (m.ok && (m.sub === 7 || m.sub === 8) && m.param === 0 && m.value >= 1 && m.value < 1024) return ''; return m.sub === 2 ? 'This message clears, copies or formats memory of the 480L.' : 'This message starts a function of the 480L that the editor does not use.'; }
  if (!m.ok) return m.kind === 'other' ? 'The 480L does not know this message.' : 'This message is damaged.';
  if ((m.kind === 'live' || m.kind === 'stored') && !algo(m.data)) return 'The 480L cannot run this program without its cartridge.';
  if (m.kind === 'stored' && m.index < FIRST_REG) return 'This message aims at a factory program.';
  if (m.kind === 'value' && (m.sub < 2 || m.sub > 12)) return 'The 480L does not know this setting.';
  return '';
}
