// Deckard's Dream: its messages and program data, OS 2.3.0 (MK2) and 1.5.0 (MK1). docs/devices/black-corporation-deckards-dream.md
//
// A program is 98 bytes: 81 sliders and switches (0-255, the panel's top is 255) and 17 settings. Over USB:
//   F0 00 48 06 01 <command> ... F7   OS 2.x;   F0 01 <command> ... F7   OS 1.x. The commands are the same.
//   00 bank program 98 x [high bit, low 7 bits]   a program, stored in that place; also the answer to 13 bank program
//   15 -> 15 <major> <minor> <patch>   the unit's version
//   30 -> 30 on   microtuning;  31 on   switches it;  32 n -> tuning n as a MIDI Tuning Standard dump;  33 n -> its name
//   11 <16 characters>   opens the page that saves the current tuning
// Command 01 takes an OS: nothing here builds or sends it.

import { fromBase64 } from '../../core/mainlib/format.js';

export const PROGRAM = 98, SLIDERS = 81, SETTINGS_AT = 81, COUNT = 128, FACTORY = 9;
export const BANK_FILE = PROGRAM * COUNT;
export const MK1 = 1, MK2 = 2;
/** The unit connected, as its version answer tells (MK2 until it has answered). */
export const unit = { model: MK2, version: null };
const HEAD = { [MK2]: [0xf0, 0x00, 0x48, 0x06, 0x01], [MK1]: [0xf0, 0x01] };

/** A message in the form of OS 2.x (model 2) or 1.x. */
export const message = (model, command, body = []) => [...(HEAD[model] || HEAD[MK2]), command, ...body, 0xf7];
export const store = (model, bank, number, d) => message(model, 0x00, [bank, number, ...Array.from(d.subarray(0, PROGRAM)).flatMap((b) => [b >> 7, b & 0x7f])]);
export const M = {
  request: (model, bank, number) => message(model, 0x13, [bank, number]),
  hello: (model) => message(model, 0x15),
  tuningState: (model) => message(model, 0x30),
  tuningOn: (model, on) => message(model, 0x31, [on ? 1 : 0]),
  tuningRequest: (model, n) => message(model, 0x32, [n]),
  tuningName: (model, n) => message(model, 0x33, [n]),
  tuningSave: (model, name) => message(model, 0x11, Array.from(String(name).padEnd(16).slice(0, 16), (c) => { const x = c.charCodeAt(0); return x >= 32 && x < 127 ? x : 32; })),
};

const sizes = { 0x00: [2 + 2 * PROGRAM], 0x04: [2], 0x11: [16], 0x13: [2], 0x15: [0, 3], 0x21: [0], 0x30: [0, 1], 0x31: [1], 0x32: [1], 0x35: [1] };
/** {model, command, data} for one of the unit's messages, else null. The short form (F0 01) is Sequential's maker number too, so only a known command of the right length counts. */
export function parse(raw) {
  if (!raw || raw[0] !== 0xf0 || raw[raw.length - 1] !== 0xf7) return null;
  const model = raw[1] === 0x00 && raw[2] === 0x48 && raw[3] === 0x06 && raw[4] === 0x01 ? MK2 : raw[1] === 0x01 ? MK1 : 0;
  if (!model) return null;
  const at = HEAD[model].length; const command = raw[at]; const data = raw.slice(at + 1, raw.length - 1);
  if (command === 0x33 ? data.length < 1 || data.length > 18 : !sizes[command]?.includes(data.length)) return null;
  if (command === 0x00) { if (data[0] > FACTORY || data[1] >= COUNT) return null; for (let i = 2; i < data.length; i += 2) if (data[i] > 1) return null; }
  return { model, command, data };
}
/** {model, bank, number, data} for a program message, else null. */
export function programIn(raw) {
  const m = parse(raw);
  if (m?.command !== 0x00) return null;
  return { model: m.model, bank: m.data[0], number: m.data[1], data: Uint8Array.from({ length: PROGRAM }, (_, i) => (m.data[2 + 2 * i] << 7) | m.data[3 + 2 * i]) };
}

// ------------------------------------------------------------------ controllers
/** Controller -> place in the program, as OS 2.3.0 takes them. OS 1.5.0 has no 10, and 70 / 71 the other way round. */
const RX = [[5, 66], [8, 55], [10, 81], [31, 79], [40, 0], [41, 1], [42, 2], [43, 73], [44, 74], ...Array.from({ length: 19 }, (_, k) => [45 + k, 3 + k]), [65, 22], [66, 23], [67, 30], [68, 31], [69, 32], [70, 75], [71, 76], [72, 33], [73, 34],
  [75, 36], [76, 37], [77, 38], [78, 39], ...Array.from({ length: 6 }, (_, k) => [79 + k, 24 + k]), ...Array.from({ length: 8 }, (_, k) => [85 + k, 40 + k]), [93, 77], [94, 78], ...Array.from({ length: 7 }, (_, k) => [102 + k, 48 + k]), ...Array.from({ length: 10 }, (_, k) => [109 + k, 56 + k]), [119, 35]];
const swap = (cc) => (cc === 70 ? 71 : cc === 71 ? 70 : cc);
export const SUSTAIN_CC = 10, GLIDE_CC = 39, GLIDE = 80, PORTAMENTO_SWITCH = 72;
const mk2 = new Map(RX); const mk1 = new Map(RX.filter(([cc]) => cc !== SUSTAIN_CC).map(([cc, i]) => [swap(cc), i]));
/** Controller -> place, as the unit takes it. */
export const takes = (model) => (model === MK1 ? mk1 : mk2);
const sent = new Map(RX.map(([cc, i]) => [swap(cc), i]));
/** Controller -> place, as the unit's panel sends it: OS 2.3.0 sends its two layer II wave switches the other way round than it takes them. */
export const sends = (model) => (model === MK1 ? mk1 : sent);
const back = { [MK1]: new Map([...mk1].map(([cc, i]) => [i, cc])), [MK2]: new Map([...mk2].map(([cc, i]) => [i, cc])) };
export const ccOf = (model, place) => (back[model] || back[MK2]).get(place);

/** The three-way portamento switch: 0 portamento, 1 off, 2 glissando. */
export const glideOf = (d) => (d[GLIDE] < 0x7f ? 0 : d[PORTAMENTO_SWITCH] < 0x7f ? 2 : 1);
export function setGlide(d, v) { d[GLIDE] = v === 0 ? 0 : 255; d[PORTAMENTO_SWITCH] = v === 2 ? 0 : 255; }
export const GLIDE_SEND = [0, 0x3f, 0x7f];
export const glideFrom = (v) => (v < 43 ? 0 : v < 85 ? 1 : 2);

// ------------------------------------------------------------------ programs
/** A plain sound: a saw in both layers through an open filter. Our own, not the unit's. */
export function initProgram() {
  const d = new Uint8Array(PROGRAM);
  const set = (list) => { for (const [i, v] of list) d[i] = v; };
  for (const o of [0, 30]) set([[o, 100], [o + 1, 0], [o + 2, 0], [o + 3, 0], [o + 4, 0], [o + 5, 0], [o + 6, 200], [o + 7, 40], [o + 8, 0], [o + 9, 0]]);
  set([[10, 0], [11, 128], [12, 80], [13, 255], [14, 0], [15, 0], [16, 128], [17, 255], [18, 80], [19, 255], [24, 0], [25, 128], [26, 80], [27, 255], [28, 0], [29, 0], [40, 128], [41, 255], [42, 80], [43, 255]]);
  for (const o of [20, 44]) set([[o, 0], [o + 1, 100], [o + 2, 0], [o + 3, 0]]);
  set([[48, 202], [49, 202], [50, 254], [51, 128], [52, 255], [53, 255], [54, 255], [55, 128], [56, 128], [57, 255], [58, 255], [59, 255], [60, 255], [61, 255], [62, 128], [63, 128], [64, 128], [65, 128], [66, 0]]);
  for (let i = 67; i <= 71; i++) d[i] = 0;
  setGlide(d, 1);
  set([[73, 255], [74, 0], [75, 0], [76, 255], [77, 128], [78, 128], [79, 128]]);
  d.set([1, 0, 2, 25, 3, 40, 7, 20, 15, 0, 0, 0, 0, 6, 0, 1, 0], SETTINGS_AT);
  return d;
}
/** Every slider and switch as controllers: the whole sound but its settings. */
export function allControllers(d, model, channel) {
  const s = 0xb0 | channel;
  const g = glideOf(d);
  // the glide switch in another position goes first, the wanted one last (the unit ignores a position it already heard)
  return [[s, GLIDE_CC, GLIDE_SEND[(g + 1) % 3]], [s, d[SETTINGS_AT] === 0 ? 126 : 127, 0], [s, 9, d[SETTINGS_AT + 12] === 1 ? 127 : 0],
    ...[...takes(model)].filter(([, i]) => i < SLIDERS).map(([cc, i]) => [s, cc, i >= 73 && i <= 76 ? (d[i] < 0x7f ? 0 : 127) : d[i] >> 1]), [s, GLIDE_CC, GLIDE_SEND[g]]];
}
/** The programs of a bank file from the unit's memory (dd_bank_1.p to dd_bank_9.p, dd_bank_f.p). */
export const bankFile = (bytes) => (bytes?.length === BANK_FILE ? Array.from({ length: COUNT }, (_, i) => Uint8Array.from(bytes.subarray(i * PROGRAM, (i + 1) * PROGRAM))) : null);
export const unpack = (text) => { const d = fromBase64(text); return d.length === PROGRAM ? d : null; };

// ------------------------------------------------------------------ the values in the unit's own scales
const exp = (lo, hi, v) => lo * (hi / lo) ** (Math.min(510, 2 * v) / 511);
export const attackMs = (v, maxSeconds) => exp(1, 1000.045, v) * (maxSeconds * 1000) / 1000.045;
export const decayMs = (v, maxSeconds) => exp(15, 15000.67, v) * (maxSeconds * 1000) / 15000.67;
export const rateHz = (v, minTenths, maxHz) => minTenths / 10 + (exp(0.398, 509.6, v) * (maxHz - minTenths / 10)) / 509.6;
export const glideMs = (v) => exp(62.5, 2000.55, v);
/** Semitones the pitch sliders add; a raw value in, as the unit rounds it. */
export function coarse(raw) { const n = 128 - raw; return Math.abs(n) <= 9 ? 0 : n > 0 ? Math.floor(((n - 10) * 128) / 115) / 21 : Math.trunc(((n + 10) * 128) / 117) / 18; }
export function fine(raw) { const n = 128 - raw; return Math.abs(n) <= 9 ? 0 : n > 0 ? ((n - 10) * 0.45) / 115 : ((n + 10) * 0.55) / 117; }
export const detune = (raw) => (128 - raw) / 127;
