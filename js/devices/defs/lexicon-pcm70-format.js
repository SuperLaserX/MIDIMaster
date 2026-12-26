// Lexicon PCM70 (1985 digital effects processor), software 3.0 and 2.0: the program and its messages. No page or port here; proved with
// both softwares in our emulator (tools/lexicon/pcm70). See docs/devices/lexicon-pcm70.md.
//
// SysEx F0 06 00 <op n> ... F7 (Lexicon, PCM70; n = MIDI channel):
//   0n reg 02 4E <167 bytes, high then low nibble> cs   the program that plays;  1n the same for register reg (0-49)
//   2n pp hi lo      one setting (value = hi x 128 + lo): 0-59 row x 10 + column, 60-69 patch source, 70-79 destination, 80-89 scale, 90-102 name
//   3n 60 reg / 3n 61 reg   request: the program that plays, register reg
// cs = the sum of the nibbles AND 7Fh.
//
// The program, 167 bytes: 0 type (4-14), 1-2 the register it came from, 3-15 name (16: 0), 17-26 / 27-36 / 37-46 source, destination, scale of
// the ten patches, then 60 words (low byte first, signed, 512 = the middle) that each type fills its own way.
import { DELAYS, PREDELAYS, FREQS, LEVELS, LONGEST, LONGEST_PRE, TYPES, PRESETS } from './lexicon-pcm70-data.js';

export { TYPES, PRESETS };
export const SIZE = 167, REGS = 50, NAME = 13, NAME_AT = 3, SRC = 17, DST = 27, SCALE = 37, WORDS = 47, PATCHES = 10;
export const NAME_CHARS = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
export const TYPE_LIST = Object.keys(TYPES).map(Number);
const REVERB = { 7: { base: 5, k: 444, longest: LONGEST.hall, pre: LONGEST_PRE.hall }, 8: { base: 8, k: 388, longest: LONGEST.room, pre: LONGEST_PRE.room }, 9: { base: 8, k: 471, longest: LONGEST.plate, pre: LONGEST_PRE.plate }, 10: { base: 8, k: 388, longest: LONGEST.room, pre: LONGEST_PRE.room }, 14: { base: 8, k: 388, longest: LONGEST.room, pre: LONGEST_PRE.room } };
export const isReverb = (t) => !!REVERB[t];
const atSize = (l, t, d) => l[Math.max(0, Math.min(l.length - 1, word(d, 3) - sizeMin[t]))];
const RHYTHM_MS = { 12: 437, 13: 773 }; // the longest voice delay of the two rhythm types that can run out of memory

export const word = (d, s) => { const v = d[WORDS + 2 * s] | (d[WORDS + 1 + 2 * s] << 8); return v > 32767 ? v - 65536 : v; };
export const setWord = (d, s, v) => { d[WORDS + 2 * s] = v & 255; d[WORDS + 1 + 2 * s] = (v >> 8) & 255; };

// ------------------------------------------------------------------ settings
const plus = (v) => (v > 0 ? `+${v}` : String(v));
const hz = (i) => { const f = FREQS[i]; return f.endsWith('k') ? `${f.slice(0, -1)} kHz` : `${f} Hz`; };
const db = (i) => { const t = LEVELS[i]; return t === 'OFF' ? 'Off' : t === 'FULL' ? 'Full' : `${t.replace('- .', '-0.')} dB`; };
const NOTES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];
const RT = [5, 6, 8, 9, 11, 12, 13, 14, 15, 17, 18, 20, 22, 24, 26, 28, 30, 34, 38, 42, 46, 52, 57, 65, 75, 85, 100, 120, 160, 220, 350, 700];
const sizeWord = (d) => word(d, 3);
const sizeMin = { 7: 488, 8: 493, 9: 491, 10: 493, 14: 493 };
/** Reverb time i of 32: the unit works it out from SIZE. */
function reverbTime(i, d) {
  const t = d[0], r = REVERB[t], s = sizeWord(d) - sizeMin[t], c = Math.floor((s * 10 + (r.base >> 1)) / r.base) + 10, k = Math.floor((r.k * c + 500) / 1000), x = RT[i] * k;
  return x < 498 ? `0.${String(Math.floor((x + 2) / 5)).padStart(2, '0')} s` : x < 4975 ? `${(Math.floor((x + 25) / 50) / 10).toFixed(1)} s` : `${Math.floor((x + 250) / 500)} s`;
}
/** A way to read a word: its lowest and highest value and the text the unit gives it. */
const S = (min, max, text, more = {}) => ({ min, max, text, ...more });
const pct = S(462, 561, (v) => String(v - 462)), pan = S(462, 562, (v) => (v === 512 ? 'Center' : `${Math.abs(v - 512)} ${v < 512 ? 'L' : 'R'}`));
const signed = (w) => S(512 - w, 512 + w, (v) => plus(v - 512), { master: true });
const HC = S(497, 527, (v) => hz(v - 496)), LC = S(497, 527, (v) => hz(v - 497)), RTIME = S(496, 527, (v, d) => reverbTime(v - 496, d)), SLOPE = S(496, 527, (v) => `${plus((v - 512) * 4)} %`);
const percent = (w) => S(512 - w, 512 + w, (v) => `${plus(v - 512)} %`);
const delay = (from, to) => S(from, to, (v) => `${DELAYS[v - from]} ms`);
const sizeOf = (t) => S(sizeMin[t], { 7: 537, 9: 532 }[t] ?? 531, (v) => `${(Math.floor(((v - sizeMin[t] + (t === 7 ? 5 : 8)) * 71) / 10) / 10).toFixed(1)} m`);
const SINGLE = {
  'MIX % WET': ['Mix', S(462, 562, (v) => `${v - 462} % wet`)], 'FX ADJ DB': ['Effect level', S(461, 563, (v) => `${plus(v - 551)} dB`)], 'SOFT KNOB': ['Soft knob', S(448, 575, (v) => String(v - 448))],
  CHORUSING: ['Chorusing', pct], DIFFUSION: ['Diffusion', pct], ATTACK: ['Attack', pct], DEFINITION: ['Definition', pct],
  CHORUS: ['Chorus', S(506, 518, (v) => (v === 506 ? 'Off' : v < 513 ? `${v - 506} voice${v === 507 ? '' : 's'} S` : `${v - 512} voice${v === 513 ? '' : 's'} T`))],
  HC: ['High cut', HC], 'HC L': ['High cut left', HC], 'HC R': ['High cut right', HC], XOVER: ['Crossover', HC], 'RT HC': ['Reverb high cut', S(496, 527, (v) => hz(v - 496))],
  'V1 FDBK %': ['Voice 1 feedback', S(462, 561, (v) => `${v - 462} %`)], 'V2 FDBK %': ['Voice 2 feedback', S(462, 561, (v) => `${v - 462} %`)],
  'V3 FDBK - %': ['Voice 3 feedback', S(462, 561, (v) => `-${v - 462} %`)], 'V6 FDBK + %': ['Voice 6 feedback', S(462, 561, (v) => `+${v - 462} %`)],
  GATE: ['Gate', S(384, 639, (v) => { const n = (v - 384) * 18; return v === 639 ? 'Off' : n < 1000 ? `${n} ms` : `${(Math.floor(n / 10) / 100).toFixed(2)} s`; })],
  'DECAY OPT': ['Decay optimization', S(512, 513, (v) => (v === 513 ? 'On' : 'Off'))], DURATION: ['Duration', S(493, 531, (v) => `${Math.floor(((v - 493) * 240) / 19) + 120} ms`)],
  'RT LOW S': ['Low reverb time', RTIME], 'RT MID S': ['Mid reverb time', RTIME], 'RTL STOP S': ['Low stop time', RTIME], 'RTM STOP S': ['Mid stop time', RTIME],
  'REV TIME S': ['Reverb time', S(496, 528, (v, d) => (v === 528 ? 'Infinite' : reverbTime(v - 496, d)))], 'LO SLOPE %': ['Low slope', SLOPE], 'MD SLOPE %': ['Mid slope', SLOPE],
};
const PITCH = S(475, 549, (v) => { const n = v - 475 + 1; return `${NOTES[n % 12]} ${1 + Math.floor(n / 12)}`; });
/** The voice settings by the name of their master: [label of the master, its reach, label of a voice, the voice]. */
const VOICE = {
  'LVL MST': ['Level, all', signed(35), 'level', S(495, 530, (v) => db(v - 495))], 'PAN MST': ['Pan, all', signed(100), 'pan', pan], 'FDBK MST': ['Feedback, all', signed(194), 'feedback', percent(97)],
  'RESN MST': ['Resonance, all', signed(194), 'resonance', percent(97)], 'LC MST': ['Low cut, all', signed(30), 'low cut', LC], 'HC MST': ['High cut, all', signed(30), 'high cut', HC],
  'PCH MST': ['Pitch, all', S(438, 586, (v) => `${plus(v - 512)} semitones`, { master: true }), 'pitch', PITCH], 'PDL MST': ['Predelay, all', signed(204), 'predelay', S(410, 614, (v) => `${PREDELAYS[v - 410]} ms`)],
  'RATE BPM': ['Rate', S(448, 575, (v) => `${v - 384} BPM`), 'delay', S(500, 524, (v) => `${v - 500}/24 beat`)],
};
const title = (t) => (t[0] + t.slice(1).toLowerCase()).replace('ctrls', 'controls').replace('Refl ', 'Reflection ').replace('freq cut', 'cut');
const REFL = { 4: ['L1', 'L2', 'R1', 'R2'], 6: ['L1', 'L2', 'L3', 'R1', 'R2', 'R3'] };
/** Every setting of type t: {n (its number in a message), slot, name, label, group, min, max, text(v, d), master (slots of its voices), limit(d)}. */
function settingsOf(t) {
  const { rows, voices } = TYPES[t];
  return rows.flatMap((row, r) => {
    const group = title(row[0]);
    if (row.length === 2) return row[1].split('|').map((x) => { const [, c, slot, name] = /^(\d)\/(\d+) (.*)$/.exec(x), [label, s] = SINGLE[name] || (name === 'SIZE M' ? ['Size', sizeOf(t)] : ['Predelay', S(385, 638, (v) => `${2 * (v - 385)} ms`, { limit: (d) => 385 + atSize(REVERB[t].pre, t, d) })]); return { n: r * 10 + Number(c), slot: Number(slot), name, group, label, ...s }; });
    const [, slot, name] = row, refl = isReverb(t), late = refl && name === 'DLY MST', of = Array.from({ length: voices }, (_, i) => slot + 1 + i);
    let [all, m, each, v] = VOICE[name] || ['Delay, all', signed(t === 4 ? 252 : t === 5 ? 315 : 306), 'delay', t === 4 ? delay(386, 638) : t === 5 ? delay(355, 670) : { ...delay(400, 706), limit: (d) => 400 + atSize(REVERB[t].longest, t, d) }];
    if (name === 'RATE BPM' && RHYTHM_MS[t]) v = { ...v, limit: (d) => 500 + Math.min(24, Math.floor((RHYTHM_MS[t] * 24 * (word(d, slot) - 384)) / 60000)) };
    return [{ n: r * 10, slot, name, group, label: all, ...m, ...(m.master ? { voices: of } : {}) },
      ...of.map((s, i) => ({ n: r * 10 + 1 + i, slot: s, name: late ? 'RFL' : row[3], voice: i, group, label: `${refl ? `${REFL[voices][i]} reflection` : `Voice ${i + 1}`} ${each}`, ...v }))];
  });
}
export const SETTINGS = Object.fromEntries(TYPE_LIST.map((t) => [t, settingsOf(t)]));
export const settingOf = (t, n) => SETTINGS[t]?.find((s) => s.n === n) || null;
/** The text of value v of setting s in program d, as the unit reads it: past an end the unit takes the end and shows < or >. */
export function textOf(s, v, d) {
  const top = s.limit ? Math.min(s.max, s.limit(d)) : s.max;
  return v < s.min ? `<${s.text(s.min, d)}` : v > top ? `>${s.text(top, d)}` : s.text(v, d);
}
/** Sets s to v in d as the unit does: the setting of all voices moves each voice by the same step, past its ends too. */
export function setSetting(d, s, v) {
  const by = v - word(d, s.slot);
  setWord(d, s.slot, v);
  for (const x of s.voices || []) setWord(d, x, word(d, x) + by);
}

// ------------------------------------------------------------------ patches
const CTRL = { 1: 'Mod wheel', 2: 'Breath', 4: 'Foot pedal', 5: 'Portamento time', 6: 'Data entry', 7: 'Volume' }, SWITCH = ['Sustain pedal', 'Portamento switch', 'Sostenuto pedal', 'Soft pedal'];
/** What can move a setting. The unit reads past its list from 71 on: never sent. */
export const SOURCES = ['Off', ...Array.from({ length: 32 }, (_, i) => `CC ${i}${CTRL[i] ? ` ${CTRL[i]}` : ''}`), ...Array.from({ length: 32 }, (_, i) => `CC ${64 + i}${SWITCH[i] ? ` ${SWITCH[i]}` : ''}`), 'Pitch wheel', 'Aftertouch', 'Last note', 'Last velocity', 'Soft knob', 'MIDI clock'];
export const scaleOf = (b) => (b > 127 ? b - 256 : b + 1), scaleByte = (v) => (v > 0 ? v - 1 : v & 255);
export const destinations = (t) => (SETTINGS[t] || []).map((s) => [s.n, `${Math.floor(s.n / 10)}.${s.n % 10} ${s.label}`]);

// ------------------------------------------------------------------ name
export const nameOf = (d) => Array.from(d.slice(NAME_AT, NAME_AT + NAME), (c) => (c >= 32 && c < 127 ? String.fromCharCode(c) : ' ')).join('').trimEnd();
export function setName(d, text) {
  const t = String(text ?? '').toUpperCase().replace(/[^A-Z0-9 ]/g, ' ').padEnd(NAME).slice(0, NAME);
  for (let i = 0; i < NAME; i++) d[NAME_AT + i] = t.charCodeAt(i);
  d[NAME_AT + NAME] = 0;
}

// ------------------------------------------------------------------ messages
const head = (op, ch) => [0xf0, 6, 0, (op << 4) | (ch & 15)];
export function dumpMessage(d, reg = null, ch = 0) {
  const n = Array.from(d).flatMap((x) => [x >> 4, x & 15]);
  return [...head(reg === null ? 0 : 1, ch), reg ?? REGS, 2, 0x4e, ...n, n.reduce((a, x) => a + x, 0) & 127, 0xf7];
}
export const settingMessage = (n, v, ch = 0) => [...head(2, ch), n, (v >> 7) & 127, v & 127, 0xf7];
export const requestMessage = (reg = null, ch = 0) => [...head(3, ch), reg === null ? 0x60 : 0x61, reg ?? 0, 0xf7];
/** {kind: 'play' | 'register' | 'setting' | 'request', ch, reg, data, ok, n, v} of a message, or null. */
export function parse(raw) {
  if (!raw || raw[0] !== 0xf0 || raw[1] !== 6 || raw[2] !== 0 || raw.length < 7 || raw.at(-1) !== 0xf7) return null;
  const op = raw[3] >> 4, ch = raw[3] & 15;
  if (op < 2) {
    if (raw.length !== 343) return { kind: op ? 'register' : 'play', ch, reg: raw[4], ok: false };
    const n = Array.from(raw.slice(7, 341)), data = Uint8Array.from({ length: SIZE }, (_, i) => (n[2 * i] << 4) | n[2 * i + 1]);
    return { kind: op ? 'register' : 'play', ch, reg: raw[4], data, ok: n.every((x) => x < 16) && (n.reduce((a, x) => a + x, 0) & 127) === raw[341] };
  }
  if (op === 2 && raw.length === 8) return { kind: 'setting', ch, n: raw[4], v: (raw[5] << 7) | raw[6] };
  if (op === 3 && raw.length === 7) return { kind: 'request', ch, reg: raw[4] === 0x61 ? raw[5] : null };
  return null;
}
const NUMBERS = new Set(Object.values(SETTINGS).flatMap((l) => l.map((s) => s.n)));
/** Why a message must not reach the unit, or ''. */
export function harmful(raw) {
  const m = parse(raw);
  if (!m) return raw?.[0] === 0xf0 && raw[1] === 6 && raw[2] === 0 ? 'The PCM70 does not know this message.' : '';
  if (m.data !== undefined || m.ok === false) {
    if (!m.ok) return 'This program is damaged. The PCM70 would wait with an error until LOAD is pressed.';
    if (m.kind === 'register' && m.reg >= REGS) return 'The PCM70 has no such register.';
    if (!TYPES[m.data[0]]) return m.kind === 'register' && !m.data[0] ? 'This is an empty register: it would clear one on the unit.' : 'The PCM70 stops with this program type.';
  }
  if (m.kind === 'setting') {
    if (m.n < 60 ? !NUMBERS.has(m.n) : m.n > 102) return 'The PCM70 has no such setting.';
    if (m.n >= 60 && m.n < 70 && m.v >= SOURCES.length) return 'The PCM70 has no such patch source.';
  }
  return '';
}

// ------------------------------------------------------------------ a program of our own to start from
const START = { 'MIX % WET': 512, 'FX ADJ DB': 551, 'SOFT KNOB': 448, CHORUSING: 482, DIFFUSION: 522, ATTACK: 512, DEFINITION: 512, CHORUS: 506, HC: 523, 'HC L': 523, 'HC R': 523, XOVER: 501, 'RT HC': 517, GATE: 639, PDELAY: 395, 'DECAY OPT': 512, 'V3 FDBK - %': 492, 'V6 FDBK + %': 492 };
const EACH = { level: (i) => 527 - i, pan: (i) => 512 + (i % 2 ? 30 : -30), feedback: (i) => (i ? 512 : 532), resonance: () => 582, 'low cut': () => 497, 'high cut': () => 527, pitch: (i) => 498 + [0, 4, 7, 12, 16, 19][i] };
const STARTS = new Map();
export function startProgram(t, name = '') {
  let d = STARTS.get(t);
  if (!d) {
    d = new Uint8Array(SIZE); d[0] = t; for (let i = 0; i < 60; i++) setWord(d, i, 512);
    for (const s of SETTINGS[t]) if (s.voice === undefined) setWord(d, s.slot, s.voices ? 512 : START[s.name] ?? Math.round((s.min + s.max) / 2));
    for (const s of SETTINGS[t]) if (s.voice !== undefined) { const f = EACH[Object.keys(EACH).find((k) => s.label.endsWith(k))]; setWord(d, s.slot, f ? f(s.voice) : Math.round(s.min + ((s.voice + 1) * (Math.min(s.max, s.limit?.(d) ?? s.max) - s.min)) / (isReverb(t) ? 14 : 8))); }
    STARTS.set(t, d);
  }
  d = d.slice(); setName(d, name || TYPES[t].name);
  return d;
}
/** d as the unit can take it: a known type, sources and destinations that exist. */
export function tidy(d0) {
  const d = Uint8Array.from({ length: SIZE }, (_, i) => d0?.[i] ?? 0);
  if (!TYPES[d[0]]) return startProgram(4, nameOf(d));
  setName(d, nameOf(d));
  for (let i = 0; i < PATCHES; i++) { if (d[SRC + i] >= SOURCES.length) d[SRC + i] = 0; if (d[DST + i] > 99) d[DST + i] = 0; }
  return d;
}
/** d as a register keeps it: 10 bits of each word, and 512 in the words the effect does not use. A voice past the ends of its scale stays there (the factory
 *  programs do that too, so that a patch brings it in); past 1 or 1023 it goes to that end, where the unit would keep another value (it reads 0 as 512). */
export function forRegister(d0) {
  const d = tidy(d0), used = new Set(SETTINGS[d[0]].map((s) => s.slot));
  for (let i = 0; i < 60; i++) setWord(d, i, used.has(i) ? Math.max(1, Math.min(1023, word(d, i))) : 512);
  return d;
}
