// E-mu UltraProteus: its SysEx messages, as the MIDI reference section of the owner's manual gives them.
//
// F0 18 0C <device ID 0-15> <command> ... F7; a value is 14 bits (signed), low seven bits first:
//   00 n / 01 v n .. s   a preset: version 1, number, 278 values, checksum. 400h + bank asks for the 128 of a bank
//   44 n / 45, 46 n / 47 the same for a hyperpreset (237 values) and a midimap (360 values, 16 to a bank)
//   02 p / 03 p v ...    asks for one parameter / sets parameters. The unit's own master settings are one long 03 each
//   04 t / 05 t ..       user tuning, 128 values of 1/64 semitone; 06 m / 07 m .. program map 0-3, 128 program numbers
//   08                   the master settings, then the midimap in use: two 03 messages
//   0A / 0B              version: 02, three digits; 0C / 0D what the unit holds
//   0E / 0F, 12 / 13, 50 / 51, 52 / 53, 54 / 55, 56 / 57   lists: instruments, presets, hyperpresets, midimaps, effects, filters
// Not said by this manual and assumed: the checksum is the sum of the values' bytes & 7F, as in the maker's other units of the time.
import * as P from './emu-ultraproteus-params.js';

export const CMD = { askPreset: 0, preset: 1, ask: 2, set: 3, askTuning: 4, tuning: 5, askMap: 6, map: 7, askMaster: 8, askVersion: 0x0a, version: 0x0b, askConfig: 0x0c, config: 0x0d, askInstruments: 0x0e, instruments: 0x0f, askPresets: 0x12, presets: 0x13, askHyper: 0x44, hyper: 0x45, askMidimap: 0x46, midimap: 0x47, askHypers: 0x50, hypers: 0x51, askMidimaps: 0x52, midimaps: 0x53, askEffects: 0x54, effects: 0x55, askFilters: 0x56, filters: 0x57 };
/** The three kinds of memory: how one is asked for and sent. */
export const KINDS = { preset: { ask: CMD.askPreset, data: CMD.preset, words: P.WORDS.preset, bank: 128 }, hyper: { ask: CMD.askHyper, data: CMD.hyper, words: P.WORDS.hyper, bank: 128 }, midimap: { ask: CMD.askMidimap, data: CMD.midimap, words: P.WORDS.midimap, bank: 16 } };
export const w14 = (v) => [v & 127, (v >> 7) & 127];
export const n14 = (a, b) => { const v = a | (b << 7); return v > 8191 ? v - 16384 : v; };
export const u14 = (a, b) => a | (b << 7);
export const message = (dev, cmd, ...data) => Uint8Array.from([0xf0, 0x18, 0x0c, dev & 15, cmd, ...data, 0xf7]);
export const isUltra = (m, cmd) => m?.length > 5 && m[0] === 0xf0 && m[1] === 0x18 && m[2] === 0x0c && (cmd === undefined || m[4] === cmd);
export const body = (m) => Uint8Array.from(m.slice(5, m.length - 1));
const sum = (d) => d.reduce((a, b) => a + b, 0) & 127;

/** One stored preset, hyperpreset or midimap. */
export const soundMessage = (kind, dev, n, d) => { const K = KINDS[kind], x = d.subarray(0, 2 * K.words); return message(dev, K.data, 1, ...w14(n), ...x, sum(x)); };
// (the checksum is not looked at: this manual does not say how it is made)
export const isSound = (kind, m) => isUltra(m, KINDS[kind].data) && m.length === 2 * KINDS[kind].words + 10;
export const soundNumber = (m) => n14(m[6], m[7]);
export const soundData = (m) => Uint8Array.from(m.slice(8, m.length - 2));
export const kindOf = (m) => Object.keys(KINDS).find((k) => isSound(k, m)) ?? null;
export const checksumFits = (m) => sum(soundData(m)) === m[m.length - 2];

/** Parameters [number, value] as messages. */
export function setMessages(dev, pairs, each = 32) { const out = []; for (let i = 0; i < pairs.length; i += each) out.push(message(dev, CMD.set, ...pairs.slice(i, i + each).flatMap(([n, v]) => [...w14(n), ...w14(v)]))); return out; }
export const pairsOf = (m) => { const x = body(m), out = []; for (let i = 0; i + 3 < x.length; i += 4) out.push([u14(x[i], x[i + 1]), n14(x[i + 2], x[i + 3])]); return out; };
/** The whole of an edit buffer, value by value. */
export const editMessages = (kind, dev, d) => setMessages(dev, (kind === 'midimap' ? P.mapWords(d) : Array.from({ length: P.WORDS[kind] }, (_, i) => i)).map((i) => [P.BASE[kind] + i, P.word(d, i)]));
export const isSet = (m) => isUltra(m, CMD.set) && m.length >= 10;
const between = (from, to) => (m) => isSet(m) && m.length > 10 && pairsOf(m).every(([n]) => n >= from && n < to);
export const isMasterPart = between(256, 512), isMapPart = between(P.BASE.midimap, P.BASE.midimap + P.WORDS.midimap);
export const masterFrom = (msgs, d = P.initMaster()) => { for (const m of msgs) for (const [n, v] of pairsOf(m)) { const i = P.masterAt(n); if (i !== undefined) P.setWord(d, i, v); } return d; };
export const mapFrom = (msgs, d) => { for (const m of msgs) for (const [n, v] of pairsOf(m)) if (n >= 2048 && n < 2408) P.setWord(d, n - 2048, v); return d; };
/** The master settings; the device ID never goes out, the midimap in use only where asked. */
export const masterMessages = (dev, d, withMap = false) => setMessages(dev, P.MASTER.filter((n) => n !== 274 && (withMap || n !== 320)).map((n) => [n, P.word(d, P.masterAt(n))]));

const isTable = (cmd) => (m, n) => isUltra(m, cmd) && m.length === 263 && (n === undefined || m[5] === n);
export const isTuning = isTable(CMD.tuning), isProgramMap = isTable(CMD.map);
export const tableMessage = (dev, cmd, n, d) => message(dev, cmd, n, ...d.subarray(0, 256));
export const tableData = (m) => Uint8Array.from(m.slice(6, 262));

// ------------------------------------------------------------------ the unit's lists
/** Reads a list: numbers of two bytes, and names up to the 00 that ends them (11 or 12 characters). */
function reader(m) {
  const x = body(m); let i = 0;
  return { n: () => { const v = n14(x[i] ?? 0, x[i + 1] ?? 0); i += 2; return v; }, byte: () => x[i++] ?? 0, s: () => { let e = x.indexOf(0, i); if (e < 0) e = x.length; const v = String.fromCharCode(...x.subarray(i, e)).trim(); i = e + 1; return v; }, more: () => i < x.length };
}
const each = (r, count, fn) => { const out = []; for (let i = 0; i < count && r.more(); i++) out.push(fn()); return out; };
export const readInstruments = (m) => { const r = reader(m); return each(r, r.n(), () => [r.n(), r.s()]); };
export const readFilters = (m) => { const r = reader(m); return each(r, r.n(), () => [r.n(), r.s(), r.n()]); };
export const readNames = (m) => { const r = reader(m); return each(r, r.n(), () => r.s()); };
export const readEffects = (m) => { const r = reader(m), half = () => each(r, r.n(), () => [r.n(), r.s(), each(r, r.n(), () => [r.s(), r.n(), r.n(), r.n()])]); return [half(), half()]; };
export function readConfig(m) {
  const r = reader(m), presets = r.n(), set = () => [r.byte(), r.n()], sets = [set(), set()];
  return { presets, sets, hypers: r.n(), filters: r.n(), maps: r.n(), fxA: r.n(), fxB: r.n() };
}
/** Both lists may come under command 0F (the manual prints it for the preset names too): an instrument starts with its number, whose
 *  second byte is below 32, a name with letters. */
export const isInstrumentList = (m) => isUltra(m, CMD.instruments) && m.length > 10 && m[8] < 32;
export const isNameList = (m, cmd) => isUltra(m, cmd) || (cmd === CMD.presets && isUltra(m, CMD.instruments) && !isInstrumentList(m));
