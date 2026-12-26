// Boss RC-300: the two files of its drive (ROLAND/DATA/MEMORY.RC3 and SYSTEM.RC3) and the measures and tempo of its loops, as its own OS 1.05 reads, writes and
// works them out (tools/boss/rc/files300.py runs that code; tests/boss-rc300.vectors.json). No checksum. A file is changed in place: what is not known stays.
import * as D from './boss-rc300-data.js';

export const MEMORIES = 99, TRACKS = 3, NAME = 16, RATE = 44100, SYS = 28; // settings 0-27 are the setup
export const MEMORY_FILE = 'DATA/MEMORY.RC3', SYSTEM_FILE = 'DATA/SYSTEM.RC3', HEAD = 32, SIZE = 4 * 187, SYS_SIZE = 4 * SYS;
const TABLE = 11880; // after the memories: what it found out about the files of the loops; it makes this new at every start and after USB
export const MEMORY_SIZE = HEAD + MEMORIES * SIZE + TABLE, SYSTEM_SIZE = HEAD + SYS_SIZE;
const head = (what) => Uint8Array.from(`RC-300   15 # ${what} PARAMETER #`, (c) => c.charCodeAt(0)), MEM_HEAD = head('MEMORY'), SYS_HEAD = head('SYSTEM');

// ---------------------------------------------------------------- values: four bytes each, low byte first. p: the RC-300's own number of a setting; i: which of several (assign, track)
/** The numbers of the settings that the code works with. */
export const ID = { LCD: 4, NAME: 28, TEMPO: 35, SWITCH: 40, TARGET: 41, MIN: 42, MAX: 43, SOURCE: 44, MODE: 45, PLAY: 46, LOOP_SYNC: 52, TEMPO_SYNC: 53, LOOP_TEMPO: 54, MEASURE_MODE: 55, MEASURES: 57, LENGTH: 58, HAS_LOOP: 59, RHYTHM: 62, PATTERN: 63, BEAT: 64, FX_ON: 70, FX_TARGET: 71, FX_GROUP: 72, FX_TYPE: 73, FX_LAST: 119, IN_USE: 3 };
export const place = (p, i = 0) => 4 * (D.VALUES[p][0] + i * (D.VALUES[p][6] ?? 0));
export const get = (d, p, i = 0) => { const a = place(p, i); return d[a] | (d[a + 1] << 8) | (d[a + 2] << 16) | (d[a + 3] << 24); };
export function put(d, p, v, i = 0) { const [, lo, hi] = D.VALUES[p], a = place(p, i), x = Math.max(lo, Math.min(hi, Math.round(v))); for (let n = 0; n < 4; n++) d[a + n] = (x >> (8 * n)) & 255; return d; }
export const nameOf = (d) => Array.from({ length: NAME }, (_, i) => { const c = get(d, ID.NAME, i); return c >= 32 && c < 127 ? String.fromCharCode(c) : ' '; }).join('').trimEnd();
export function setName(d, t) { const s = String(t ?? '').padEnd(NAME); for (let i = 0; i < NAME; i++) { const c = s.charCodeAt(i); put(d, ID.NAME, c >= 32 && c < 127 ? c : 32, i); } return d; }
export function makeMemory(name) { const d = new Uint8Array(SIZE), v = new DataView(d.buffer); D.FIRST.forEach((x, i) => v.setInt32(4 * i, x, true)); return name == null ? d : setName(d, name); }
export function makeSystem() { const d = new Uint8Array(SYS_SIZE); for (let p = 0; p < SYS; p++) put(d, p, D.VALUES[p][3]); return d; }

// ---------------------------------------------------------------- the files
export const decode = (b) => Uint8Array.from(b), encode = decode;
const starts = (b, h) => b.length >= HEAD && h.every((x, i) => b[i] === x);
export const isRc300 = (b) => (starts(b, MEM_HEAD) && b.length >= HEAD + MEMORIES * SIZE) || (starts(b, SYS_HEAD) && b.length >= SYSTEM_SIZE);
export const readAll = (b) => Array.from({ length: MEMORIES }, (_, k) => b.slice(HEAD + k * SIZE, HEAD + (k + 1) * SIZE));
export function writeMemory(b, k, d) { const x = Uint8Array.from(b); x.set(d, HEAD + k * SIZE); return x; }
export function memoryFile(list) { const x = new Uint8Array(MEMORY_SIZE); x.set(MEM_HEAD); list.forEach((d, k) => x.set(d, HEAD + k * SIZE)); return x; }
export const readSystem = (b) => ({ setup: b.slice(HEAD, SYSTEM_SIZE) });
export function writeSystem(b, { setup }) { const x = Uint8Array.from(b); x.set(setup, HEAD); return x; }
export function systemFile(setup) { const x = new Uint8Array(SYSTEM_SIZE); x.set(SYS_HEAD); x.set(setup, HEAD); return x; }

// ---------------------------------------------------------------- loops
export const wavFolder = (k, t) => `WAVE/${String(k + 1).padStart(3, '0')}_${t + 1}`;
export const wavName = (k, t) => `${String(k + 1).padStart(3, '0')}_${t + 1}.WAV`;
export const MIN_FRAMES = 0x10266, MAX_FRAMES = 0x20000000; // a shorter loop counts as 1.5 seconds
const MINUTE = 13230000; // an eighth at 1.0 BPM has this many samples / 10
/** Eighths in a measure of the beat list ("4/4", "7/8"). */
export const eighths = (beat) => { const [n, of] = D.LISTS[D.VALUES[ID.BEAT][4] - 1].split('|')[beat].split('/').map(Number); return of === 4 ? 2 * n : n; };
export const measureLength = (e8, tempo) => Math.floor((MINUTE * e8) / tempo);
export const tempoOf = (e8, samples) => Math.floor((MINUTE * e8) / (samples + 1)) + 1;
const fits = (tempo) => tempo >= 400 && tempo <= 2500;
/** The measures the RC-300 gives a loop of `frames` samples with no tempo to go by: doubled until the tempo is from 80 to 160. */
export function guessMeasures(frames, e8) { const n = Math.max(frames, MIN_FRAMES); let m = 1; for (let x = 2 * Math.floor((MINUTE * e8) / 1599); x <= n; x *= 2) m *= 2; return m; }
/** The same with a tempo (measure: samples in one): the nearest number. */
export function measuresAt(frames, e8, measure) { const m = Math.max(1, Math.round(frames / measure)); return fits(tempoOf(e8, Math.floor(frames / m))) ? m : guessMeasures(frames, e8); }
/** What the file says about a track with a loop of m measures; m = 0: nothing, so the unit works it out itself after USB. null: no such tempo. */
export function loopFacts(frames, e8, m) {
  if (!m) return { [ID.HAS_LOOP]: 0, [ID.LENGTH]: 0, [ID.LOOP_TEMPO]: 1200 };
  const n = Math.max(frames, MIN_FRAMES), tempo = tempoOf(e8, Math.floor(n / m)); return fits(tempo) ? { [ID.HAS_LOOP]: 1, [ID.LENGTH]: n, [ID.LOOP_TEMPO]: tempo, [ID.MEASURE_MODE]: 2, [ID.MEASURES]: m } : null;
}
const FACTS = [ID.LOOP_TEMPO, ID.MEASURE_MODE, ID.MEASURES, ID.LENGTH, ID.HAS_LOOP];
export const setFacts = (d, t, facts) => { for (const [p, v] of Object.entries(facts)) put(d, Number(p), v, t); return d; };
export const factsOf = (d, t) => Object.fromEntries(FACTS.map((p) => [p, get(d, p, t)]));
/** A track without a loop, as the unit leaves it: the number of measures stays, unless it is above 4000. */
export function withoutLoop(d, t) { return setFacts(d, t, { [ID.HAS_LOOP]: 0, [ID.LENGTH]: 0, [ID.LOOP_TEMPO]: 1200, ...(get(d, ID.MEASURES, t) > 4000 ? { [ID.MEASURES]: 0 } : {}) }); }
export const hasLoop = (d, t) => get(d, ID.HAS_LOOP, t) === 1;
/** The track whose loop gives the memory its tempo: the first in Loop mode with a loop that follows the loops or the tempo (6000CCE6h); -1: none. */
export const leader = (d, not = -1) => [0, 1, 2].findIndex((t) => t !== not && hasLoop(d, t) && get(d, ID.PLAY, t) === 0 && (get(d, ID.LOOP_SYNC, t) || get(d, ID.TEMPO_SYNC, t)));
export const syncedLoop = (d, not = -1) => leader(d, not) >= 0;
