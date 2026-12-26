// Boss RC-50: the two files of its drive (ROLAND/DATA/PATCH.RC5 and SYSTEM.RC5) as its own OS 1.01 reads and writes them (tools/boss/rc50_vectors.mjs runs that
// code; tests/boss-rc50.vectors.json). No head and no checksum; numbers of two and four bytes have the high byte first.
import * as D from './boss-rc50-data.js';

export const MEMORIES = 99, TRACKS = 3, NAME = 16, RATE = 44100, SYS = 0x2d; // settings 0-2Ch are the setup
export const MEMORY_FILE = 'DATA/PATCH.RC5', SYSTEM_FILE = 'DATA/SYSTEM.RC5', SYS_SIZE = 56, SIZE = 87, MEMORY_SIZE = MEMORIES * SIZE;
export const FLAT = true, MONO = true, TELLS_LENGTH = false; // for boss-rc-drive.js

// ---------------------------------------------------------------- values. p: the RC-50's own number of a setting; i: which of several (phrase, letter)
/** The numbers of the settings that the code works with. */
export const ID = { IN_USE: 0, FIRST: 2, LAST: 3, PRIORITY: 0x29, NAME: 0x2d, LEVEL: 0x2e, TEMPO: 0x3b, PATTERN: 0x3f, BEAT: 0x40, ONE_SHOT: 0x52, TEMPO_SYNC: 0x58, LOOP_TEMPO: 0x59 };
export const place = (p, i = 0) => D.VALUES[p][0] - (p < SYS ? 0 : SYS_SIZE) + i * (D.VALUES[p][6] ?? 0);
/** A value; one outside its limits counts as the first value, as on the unit. */
export function get(d, p, i = 0) { const [, lo, hi, first, size] = D.VALUES[p], a = place(p, i); let v = 0; for (let n = 0; n < size; n++) v = v * 256 + d[a + n]; return v < lo || v > hi ? first : v; }
export function put(d, p, v, i = 0) { const [, lo, hi, , size] = D.VALUES[p], a = place(p, i); let x = Math.max(lo, Math.min(hi, Math.round(v))); for (let n = size - 1; n >= 0; n--) { d[a + n] = x & 255; x = Math.floor(x / 256); } return d; }
const char = (c) => (c >= 32 && c < 127 ? c : 32);
export const nameOf = (d) => String.fromCharCode(...Array.from({ length: NAME }, (_, i) => char(d[place(ID.NAME, i)]))).trimEnd();
export function setName(d, t) { const s = String(t ?? '').padEnd(NAME); for (let i = 0; i < NAME; i++) d[place(ID.NAME, i)] = char(s.charCodeAt(i)); return d; }
function fresh(from, to, size) { const d = new Uint8Array(size); for (let p = from; p < to; p++) for (let i = 0; i < (D.VALUES[p][5] ?? 1); i++) put(d, p, D.VALUES[p][3], i); return d; }
export const makeMemory = (name = 'INIT PATCH') => setName(fresh(SYS, D.VALUES.length, SIZE), name);
export const makeSystem = () => fresh(0, SYS, SYS_SIZE);

// ---------------------------------------------------------------- the files
export const decode = (b) => Uint8Array.from(b), encode = decode;
const inLimits = (d, p, i = 0) => { const [, lo, hi, , size] = D.VALUES[p], a = place(p, i); let v = 0; for (let n = 0; n < size; n++) v = v * 256 + d[a + n]; return v >= lo && v <= hi; };
/** They have no mark of their own: the length, the letters of the names, the tempos. */
export const isRc50 = (b) => (b.length === MEMORY_SIZE ? readAll(b).every((d) => inLimits(d, ID.TEMPO) && Array.from({ length: NAME }, (_, i) => i).every((i) => inLimits(d, ID.NAME, i))) : b.length === SYS_SIZE && inLimits(b, 0x24) && inLimits(b, 0x25));
export const readAll = (b) => Array.from({ length: MEMORIES }, (_, k) => b.slice(k * SIZE, (k + 1) * SIZE));
export function writeMemory(b, k, d) { const x = Uint8Array.from(b); x.set(d, k * SIZE); return x; }
export function memoryFile(list) { const x = new Uint8Array(MEMORY_SIZE); list.forEach((d, k) => x.set(d, k * SIZE)); return x; }
export const readSystem = (b) => ({ setup: Uint8Array.from(b) });
export const writeSystem = (b, { setup }) => Uint8Array.from(setup);

// ---------------------------------------------------------------- loops (phrases)
export const wavFolder = () => 'WAVE';
export const wavName = (k, t) => `${String(k + 1).padStart(3, '0')}_${t + 1}.WAV`;
export const MIN_FRAMES = 0x10200, MAX_FRAMES = 62500000; // 1.5 seconds; its whole memory has 250 MB
const MINUTE = 13230000; // an eighth at 1.0 BPM has this many samples / 10
/** Eighths in a measure of the beat list ("4/4", "7/8"). */
export const eighths = (beat) => { const [n, of] = D.BEATS[beat].split('/').map(Number); return of === 4 ? 2 * n : n; };
export const measureLength = (e8, tempo) => (MINUTE * e8) / tempo;
const tempoOf = (frames, e8, m) => Math.round((MINUTE * e8 * m) / frames), fits = (t) => t >= 400 && t <= 2500;
/** The measures a loop has most likely with no tempo to go by: doubled until the tempo is above 80. */
export function guessMeasures(frames, e8) { let m = 1; while (tempoOf(frames, e8, m) <= 800) m *= 2; return m; }
/** The same with a tempo (measure: samples in one): the nearest number. */
export function measuresAt(frames, e8, measure) { const m = Math.max(1, Math.round(frames / measure)); return fits(tempoOf(frames, e8, m)) ? m : guessMeasures(frames, e8); }
/** The patch keeps one fact about a loop: the tempo it was played at. null: no such tempo. */
export function loopFacts(frames, e8, m) { const t = m ? tempoOf(frames, e8, m) : 0; return fits(t) ? { [ID.LOOP_TEMPO]: t } : null; }
export const setFacts = (d, t, facts) => { for (const [p, v] of Object.entries(facts)) put(d, Number(p), v, t); return d; };
export const factsOf = (d, t) => ({ [ID.LOOP_TEMPO]: get(d, ID.LOOP_TEMPO, t) });
export const withoutLoop = (d, t) => put(d, ID.LOOP_TEMPO, D.VALUES[ID.LOOP_TEMPO][3], t);
/** The measures of a loop at its tempo: a whole number, or with one decimal. */
export function measuresOf(d, t, frames) { const m = frames / measureLength(eighths(get(d, ID.BEAT)), get(d, ID.LOOP_TEMPO, t)), n = Math.round(m); return Math.abs(m - n) < 0.02 * Math.max(1, Math.min(4, n)) && n ? String(n) : m.toFixed(1); }
