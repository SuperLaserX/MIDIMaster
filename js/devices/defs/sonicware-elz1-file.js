// Memory (.e1m) and pattern (.e1p) files of the Sonicware ELZ_1 (no DOM). docs/devices/sonicware-elz-1.md has the layout and where it was seen.
// A memory is "LZ1M", its size and a number of chunks: tag, size, then 32-bit values (type, how many values, the values). Older versions of the
// system wrote fewer values in some chunks; a file goes back with as many as it had until one of the newer ones is changed.
//
//   readMemory(bytes) -> data, writeMemory(data) -> bytes; readPattern / writePattern the same; openFile(bytes) -> { memories, patterns }
// The editor's block of a memory has a fixed size: every value at its own place, whatever the types are.
import { TYPES, WAVES, WAVE_LENGTH, defaultsOf, standardWave, wavesOf } from './sonicware-elz1-data.js';

export const NAME_LENGTH = 15, STEPS = 64, VOICES = 6, NONE = 255, TIE = 2;
const no = (why) => { throw new Error(why); }, upTo = (n) => Array.from({ length: n }, (_, i) => i), u8 = (b) => (b instanceof Uint8Array ? b : new Uint8Array(b));
const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength), tagAt = (b, at) => String.fromCharCode(...b.subarray(at, at + 4));
/** The parts of a memory in the order of the file: [key, tag, values it can hold]. m1 to m4 are the modulators of the two FM engines. */
export const PARTS = [['osc', 'OSCR', 17], ['mod', 'OSCM', 9], ['env', 'EVLP', 10], ['filter', 'FLTR', 4], ['fmod', 'FLTM', 9], ['drive', 'EDRV', 4], ['modfx', 'EMOD', 4], ['delay', 'EDLY', 4], ['reverb', 'ERVB', 4], ['arp', 'ARPG', 3], ['voice', 'VCMD', 2]];
export const FM_MODS = ['m1', 'm2', 'm3', 'm4'], SEVERAL = -1, FM_COUNT = { 5: 3, 8: 4 }; // OSCM of type -1 holds a chunk MODS for each: three in the FM mode of the wave memory, four in the FM synth
const SETTINGS = ['OCTV', 'LVL ', 'TNMD', 'MEMT'], NAME = 24, AT = {}, SLOT = {};
let end = 4 + NAME; for (const [key, , n] of [...PARTS, ...FM_MODS.map((k) => [k, 'MODS', 9]), ['set', 'PSTG', 4]]) { AT[key] = end; SLOT[key] = n; end += 4 * (3 + n); }
const WAVE_AT = end; export const MEMORY = WAVE_AT + WAVES * WAVE_LENGTH;
const word = (d, at) => view(d).getInt32(at, true), put = (d, at, v) => view(d).setInt32(at, v, true);

// ------------------------------------------------------------------ the editor's block
/** The type of a part, how many values it has in the file (0 with type 0), and one of its values. */
export const typeOf = (d, part) => word(d, AT[part] + 4), countOf = (d, part) => word(d, AT[part] + 8);
export const value = (d, part, i) => word(d, AT[part] + 12 + 4 * i);
/** Changing a value that an older file does not have adds it, with those before it. */
export function setValue(d, part, i, v) { if (value(d, part, i) === v) return; put(d, AT[part] + 12 + 4 * i, v); const full = part === 'set' ? 4 : (TYPES[part]?.[typeOf(d, part)]?.values.length ?? 0); if (i >= countOf(d, part) && i < full) put(d, AT[part] + 8, full); }
/** Another type starts with its plain values. */
export function setType(d, part, type) {
  if (typeOf(d, part) === type && word(d, AT[part])) return; const list = defaultsOf(part, type); put(d, AT[part], 1); put(d, AT[part] + 4, type); put(d, AT[part] + 8, list.length);
  for (const i of upTo(SLOT[part])) put(d, AT[part] + 12 + 4 * i, list[i] ?? 0);
  if (part === 'osc') { const n = FM_COUNT[type] ?? 0; setType(d, 'mod', n ? SEVERAL : 0); put(d, AT.mod + 8, n); for (const k of FM_MODS) setType(d, k, 0); }
}
export const wave = (d, i) => new Int8Array(d.buffer, d.byteOffset + WAVE_AT + i * WAVE_LENGTH, WAVE_LENGTH);
export const waveOffset = (i, k) => WAVE_AT + i * WAVE_LENGTH + k;
export const nameOf = (d) => { const n = d[3]; return String.fromCharCode(...d.subarray(4, 4 + Math.min(n, NAME))); };
export function putName(d, text) { const s = [...String(text ?? '')].filter((c) => c >= ' ' && c <= '~').join('').slice(0, NAME_LENGTH).trimEnd(); d.fill(0, 4, 4 + NAME); d[3] = s.length; for (const i of upTo(s.length)) d[4 + i] = s.charCodeAt(i); return d; }
export function initMemory(name = 'Init') {
  const d = new Uint8Array(MEMORY); d[0] = 1; putName(d, name); for (const k of FM_MODS) setType(d, k, 0);
  for (const [k] of PARTS) setType(d, k, 0); setType(d, 'osc', 1); for (const [i, v] of [0, 45, 0, 0].entries()) put(d, AT.set + 12 + 4 * i, v); put(d, AT.set, 1); put(d, AT.set + 8, 4);
  for (const i of upTo(WAVES)) wave(d, i).set(standardWave(i)); return d;
}

// ------------------------------------------------------------------ the file
/** The chunks between two places: [{ tag, at, size }]. */
function chunks(b, from, to) { const out = []; for (let at = from; at < to;) { const size = at + 8 <= to ? view(b).getUint32(at + 4, true) : 0; if (size < 8 || size % 4 || at + size > to) no('The file is damaged.'); out.push({ tag: tagAt(b, at), at, size }); at += size; } return out; }
function whole(bytes, tag, what) {
  const b = u8(bytes), head = b.length >= 12 ? tagAt(b, 0) : ''; if (head === 'L22M' || head === 'E2B2') no('This file is from the ELZ_1 play or core. It has another format, which this editor does not read.');
  if (head !== tag) no(`This is not ${what} of the ELZ_1.`); if (view(b).getUint32(4, true) !== b.length) no('The file is damaged: its length is not the one it states.');
  const list = chunks(b, 12, b.length); if (list.length !== view(b).getUint32(8, true)) no('The file is damaged: a part is missing.'); return { b, list };
}
const readName = (b, c, longest) => { const n = word(b, c.at + 12); if (n < 0 || n > longest || 16 + n > c.size) no('The name in this file cannot be read.'); return b.subarray(c.at + 16, c.at + 16 + n); };
function readPart(d, b, key, c) {
  const n = c.size >= 16 ? word(b, c.at + 12) : -1; if (n < 0 || n > SLOT[key] || c.size !== 16 + 4 * n) no(`The part ${c.tag} of this file has a length that is not known.`);
  const type = word(b, c.at + 8), full = defaultsOf(key, type); put(d, AT[key], 1); put(d, AT[key] + 4, type); put(d, AT[key] + 8, n);
  for (const i of upTo(SLOT[key])) put(d, AT[key] + 12 + 4 * i, i < n ? word(b, c.at + 16 + 4 * i) : full[i] ?? 0);
}
export function readMemory(bytes) {
  const { b, list } = whole(bytes, 'LZ1M', 'a memory'), d = initMemory(''), seen = new Set(); for (const [k] of PARTS) put(d, AT[k], 0); setType(d, 'osc', 1); for (const k of ['osc', 'mod', 'set']) put(d, AT[k], 0);
  for (const c of list) {
    if (seen.has(c.tag)) no(`The file holds the part ${c.tag} twice.`); seen.add(c.tag); const part = PARTS.find((p) => p[1] === c.tag);
    if (c.tag === 'PTNM') { const n = readName(b, c, NAME); d[3] = n.length; d.fill(0, 4, 4 + NAME); d.set(n, 4); }
    else if (c.tag === 'OSCM' && word(b, c.at + 8) === SEVERAL) { const all = chunks(b, c.at + 16, c.at + c.size); if (all.length > 4 || all.length !== word(b, c.at + 12) || all.some((x) => x.tag !== 'MODS')) no('The FM modulation of this file cannot be read.'); put(d, AT.mod, 1); put(d, AT.mod + 4, SEVERAL); put(d, AT.mod + 8, all.length); all.forEach((x, i) => readPart(d, b, FM_MODS[i], x)); }
    else if (part) readPart(d, b, part[0], c);
    else if (c.tag === 'PSTG') { const n = word(b, c.at + 12); if (n < 2 || n > 4 || c.size !== 16 + 8 * n) no('The level settings of this file cannot be read.'); put(d, AT.set, 1); put(d, AT.set + 8, n); for (const i of upTo(n)) { if (tagAt(b, c.at + 16 + 8 * i) !== SETTINGS[i]) no('The level settings of this file cannot be read.'); put(d, AT.set + 12 + 4 * i, word(b, c.at + 20 + 8 * i)); } }
    else if (c.tag === 'WVMD') { const n = word(b, c.at + 12); if (n < 0 || n > WAVES || c.size !== 16 + WAVE_LENGTH * n) no('The waves of this file cannot be read.'); d.set(b.subarray(c.at + 16, c.at + c.size), WAVE_AT); d[1] = n; }
    else no(`The file has a part "${c.tag}" that is not known. It may be from a newer version of the system.`);
  }
  for (const [k, tag] of [...PARTS, ['set', 'PSTG']]) if (!seen.has(tag) && !['mod', 'fmod'].includes(k)) no(`The part ${tag} is missing in this file.`);
  if (!seen.has('PTNM')) no('This file has no name.'); if (!TYPES.osc[typeOf(d, 'osc')]) no('The synth engine of this file is not known.');
  if (typeOf(d, 'mod') === SEVERAL && countOf(d, 'mod') !== FM_COUNT[typeOf(d, 'osc')]) no('The modulation of this file does not fit its synth engine.'); if (d[1] && d[1] !== wavesOf(d, value)) no('The waves of this file do not fit its synth engine.'); return d;
}
const words = (...list) => { const b = new Uint8Array(4 * list.length); list.forEach((v, i) => put(b, 4 * i, v)); return b; }, tagged = (tag, ...rest) => { const size = 8 + rest.reduce((n, x) => n + x.length, 0), b = new Uint8Array(size); b.set([...tag].map((c) => c.charCodeAt(0))); put(b, 4, size); let at = 8; for (const x of rest) { b.set(x, at); at += x.length; } return b; };
const nameChunk = (tag, bytes) => { const text = new Uint8Array((bytes.length + 3) & ~3).fill(255); text.set(bytes); return tagged(tag, words(100, bytes.length), text); };
const partChunk = (d, key, tag) => { const n = countOf(d, key); return tagged(tag, words(typeOf(d, key), n, ...upTo(n).map((i) => value(d, key, i)))); };
export function writeMemory(d) {
  const out = [nameChunk('PTNM', d.subarray(4, 4 + d[3]))];
  for (const [key, tag] of PARTS) { if (!word(d, AT[key])) continue; out.push(key === 'mod' && typeOf(d, 'mod') === SEVERAL ? tagged(tag, words(SEVERAL, countOf(d, 'mod')), ...FM_MODS.slice(0, countOf(d, 'mod')).map((k) => partChunk(d, k, 'MODS'))) : partChunk(d, key, tag)); }
  const n = countOf(d, 'set'); out.push(tagged('PSTG', words(0, n), ...upTo(n).map((i) => tagged(SETTINGS[i], words(value(d, 'set', i))).filter((_, k) => k < 4 || k > 7))));
  const w = wavesOf(d, value); if (w) out.push(tagged('WVMD', words(0, w), d.subarray(WAVE_AT, WAVE_AT + w * WAVE_LENGTH))); return tagged('LZ1M', words(out.length), ...out);
}

// ------------------------------------------------------------------ patterns: the name, then steps, gate, step length and 64 steps of six notes
const PAT_NOTES = 4 + NAME + 16; export const PATTERN = PAT_NOTES + STEPS * VOICES * 4, FIELD = { length: 4 + NAME + 4, gate: 4 + NAME + 8, step: 4 + NAME + 12 };
export const field = (d, k) => word(d, FIELD[k]), setField = (d, k, v) => put(d, FIELD[k], v);
export const noteAt = (d, step, voice) => { const at = PAT_NOTES + 4 * (step * VOICES + voice); return { note: d[at], vel: d[at + 1], tie: (d[at + 2] & TIE) > 0 }; };
export const putNote = (d, step, voice, n) => d.set(n ? [n.note, n.vel, n.tie ? TIE : 0, 0] : [NONE, 0, 0, 0], PAT_NOTES + 4 * (step * VOICES + voice));
export function initPattern(name = 'Init') { const d = new Uint8Array(PATTERN); putName(d, name); put(d, 4 + NAME, VOICES); setField(d, 'length', 16); setField(d, 'gate', 50); setField(d, 'step', 9); for (const s of upTo(STEPS)) for (const v of upTo(VOICES)) putNote(d, s, v, null); return d; }
export function readPattern(bytes) {
  const { b, list } = whole(bytes, 'E1SQ', 'a pattern'), [n, s] = list; if (list.length !== 2 || n.tag !== 'SEQN' || s.tag !== 'SEQT' || s.size !== 32 + STEPS * VOICES * 4 || word(b, s.at + 8) !== 0 || word(b, s.at + 12) !== 2 || word(b, s.at + 16) !== VOICES) no('This pattern cannot be read. It may be from a newer version of the system.');
  const d = initPattern(''), name = readName(b, n, NAME); d[3] = name.length; d.set(name, 4); d.set(b.subarray(s.at + 16, s.at + s.size), 4 + NAME); const len = field(d, 'length'); if (len < 1 || len > STEPS) no('The length of this pattern cannot be read.'); return d;
}
export const writePattern = (d) => tagged('E1SQ', words(2), nameChunk('SEQN', d.subarray(4, 4 + d[3])), tagged('SEQT', words(0, 2), d.subarray(4 + NAME)));

// ------------------------------------------------------------------ any file of the unit
/** Every memory and pattern in a file: one of a kind in .e1m and .e1p; a backup (.ebk) holds them one after the other between parts that are passed over. */
export function openFile(bytes) {
  const b = u8(bytes), head = b.length >= 12 ? tagAt(b, 0) : ''; if (head === 'LZ1M') return { memories: [readMemory(b)], patterns: [] }; if (head === 'E1SQ') return { memories: [], patterns: [readPattern(b)] };
  if (head === 'L22M' || head === 'E2B2') readMemory(b); const out = { memories: [], patterns: [] };
  for (let at = 0; at + 12 <= b.length; at++) {
    if (b[at] !== 0x4c && b[at] !== 0x45) continue; const tag = tagAt(b, at); if (tag !== 'LZ1M' && tag !== 'E1SQ') continue; const size = view(b).getUint32(at + 4, true); if (size < 100 || at + size > b.length) continue;
    try { const part = b.subarray(at, at + size); if (tag === 'LZ1M') out.memories.push(readMemory(part)); else out.patterns.push(readPattern(part)); at += size - 1; } catch { /* the letters by chance, or a memory that is not known */ }
  }
  if (!out.memories.length && !out.patterns.length) no('No memory and no pattern of the ELZ_1 was found in this file.'); return out;
}
