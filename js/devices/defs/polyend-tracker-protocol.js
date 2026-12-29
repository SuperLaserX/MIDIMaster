// Polyend Tracker, Tracker Mini, Tracker+: their files. Instrument (.pti): a header, 0x174 bytes of values, CRC-32, then the sample (16 bit,
// mono). Pattern (.mtp): a header, 12 tracks (Mini and Tracker+: 16) of 128 steps of 6 bytes, CRC. Project (project.mt): a header, the song,
// 0x700 bytes of values, names, CRC. All from their own programs, run in tools/polyend/tracker_emu.py and tracker_m7_emu.py. docs/devices/polyend-tracker.md.
import { OLD_VOLUME_A, OLD_VOLUME_B } from './polyend-tracker-data.js';

const TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let i = 0; i < 8; i++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
export const crc32 = (b, from = 0, to = b.length) => { let c = ~0; for (let i = from; i < to; i++) c = TABLE[(c ^ b[i]) & 255] ^ (c >>> 8); return ~c >>> 0; };
const view = (d) => new DataView(d.buffer, d.byteOffset, d.byteLength);
export const u16 = (d, at) => d[at] | d[at + 1] << 8, u32 = (d, at) => view(d).getUint32(at, true), float = (d, at) => view(d).getFloat32(at, true);
export const set16 = (d, at, v) => { d[at] = v & 255; d[at + 1] = v >> 8 & 255; }, set32 = (d, at, v) => view(d).setUint32(at, v, true), setFloat = (d, at, v) => view(d).setFloat32(at, v, true);
export const textAt = (d, at, n) => { let t = ''; for (let i = 0; i < n && d[at + i]; i++) t += String.fromCharCode(d[at + i]); return t; };
/** Text with zeros after it: n bytes, one of them always 0. */
export const setTextAt = (d, at, n, t) => { const x = [...String(t)].filter((c) => c >= ' ' && c <= '~').slice(0, n - 1); for (let i = 0; i < n; i++) d[at + i] = x[i]?.charCodeAt(0) ?? 0; };
const magic = (b, a, c) => b[0] === a.charCodeAt(0) && b[1] === c.charCodeAt(0);

// ------------------------------------------------------------------ instrument
/** An instrument here: the unit's 0x174 bytes, then the CRC of the sample. The sample itself stays in `sounds`: it is no setting. */
export const VALUES = 0x174, INSTRUMENT_SIZE = VALUES + 4, SOUND = VALUES, HEAD = 0x10, DATA = 0x188;
export const I = {
  used: 0, wavetable: 4, name: 5, samples: 0x2c, window: 0x30, windows: 0x34, mode: 0x3c, start: 0x3e, loopStart: 0x40, loopEnd: 0x42, end: 0x44, position: 0x48, automation: 0x4c, lfo: 0xc4,
  cutoff: 0xf4, resonance: 0xf8, filter: 0xfc, filterOn: 0xfd, tune: 0xfe, finetune: 0xff, volume: 0x100, panning: 0x104, delay: 0x106, slices: 0x108, sliceCount: 0x168, slice: 0x169,
  grain: 0x16a, grainPosition: 0x16c, shape: 0x16e, direction: 0x16f, reverb: 0x170, overdrive: 0x171, bits: 0x172, rate: 0x173,
};
/** One of the six automations, and its LFO. */
export const A = { amount: 0, delay: 4, attack: 6, hold: 8, decay: 10, sustain: 12, release: 16, lfo: 18, on: 19 }, L = { shape: 0, speed: 1, amount: 4 };
export const AUTOMATIONS = ['Volume', 'Panning', 'Cutoff', 'Wavetable position', 'Granular position', 'Finetune'], automationAt = (k) => I.automation + 20 * k, lfoAt = (k) => I.lfo + 8 * k;
export const SLICES = 48, MAX_RESONANCE = 4.3, NAME = 32, WAVETABLE = 6, GRANULAR = 7, HALF_RATE = 0xf4;
export function initInstrument() {
  const d = new Uint8Array(INSTRUMENT_SIZE); d[I.used] = 1; set16(d, I.window, 0x800); set16(d, I.loopStart, 1); set16(d, I.loopEnd, 0xfffe); set16(d, I.end, 0xffff);
  for (let k = 0; k < 6; k++) { const a = automationAt(k), l = lfoAt(k); setFloat(d, a, 1); set16(d, a + A.attack, k ? 3000 : 0); setFloat(d, a + A.sustain, 1); set16(d, a + A.release, 1000); d[a + A.on] = k ? 0 : 1; d[l] = 2; setFloat(d, l + L.amount, 0.5); }
  setFloat(d, I.cutoff, 1); d[I.volume] = 50; set16(d, I.panning, 50); set16(d, I.grain, 441); d[I.bits] = 16; return d;
}
/** The samples of the instruments that were opened in this session, by their CRC: Int16Array. */
export const sounds = new Map();
export const lengthOf = (d) => u32(d, I.samples);
export const soundOf = (d) => (lengthOf(d) ? sounds.get(u32(d, SOUND)) ?? null : new Int16Array(0));
const pcmBytes = (pcm) => new Uint8Array(pcm.buffer, pcm.byteOffset, pcm.byteLength);
/** A new sample in an instrument: it plays from its start to its end, without slices. */
export function setSound(d, pcm, { half = false } = {}) {
  const c = crc32(pcmBytes(pcm)); sounds.set(c, pcm); set32(d, SOUND, c); set32(d, I.samples, pcm.length); d[I.wavetable] = 0; if (d[I.mode] === WAVETABLE) d[I.mode] = 0;
  set16(d, I.start, 0); set16(d, I.loopStart, 1); set16(d, I.loopEnd, 0xfffe); set16(d, I.end, 0xffff); d.fill(0, I.slices, I.slice + 1); d[I.rate] = half ? HALF_RATE : 0; set16(d, I.window, 0x800); set32(d, I.windows, 0); set32(d, I.position, 0); return d;
}
/** The steps by which the unit brings the instrument of an older version (byte 8 of the file) to its own. */
const UPGRADES = {
  1: (d) => { if (d[I.mode] > 4) d[I.mode]++; }, 2: (d) => { const a = automationAt(5); setFloat(d, a, 1); set32(d, a + 4, 0x0bb80000); set32(d, a + 8, 0); setFloat(d, a + 12, 1); set32(d, a + 16, 1000); }, 3: (d) => { d[I.reverb] = 0; },
  4: (d) => { d[I.volume] = OLD_VOLUME_A[d[I.volume]] ?? d[I.volume]; }, 5: (d) => { d[I.overdrive] = 0; }, 6: (d) => { d[I.bits] = 16; }, 7: (d) => { d[I.rate] = 0; }, 8: (d) => { d[I.volume] = OLD_VOLUME_B[d[I.volume]] ?? d[I.volume]; },
};
export function readInstrument(b) {
  if (!(b?.length >= DATA) || !magic(b, 'T', 'I') || u16(b, 2) !== 1 || u16(b, 0xc) !== VALUES) return null;
  const d = new Uint8Array(INSTRUMENT_SIZE); d.set(b.subarray(HEAD, HEAD + VALUES)); for (let v = Math.max(1, b[8]); v <= 8; v++) UPGRADES[v](d);
  if (b.length < DATA + 2 * lengthOf(d)) return null; // cut short: the unit would read past the end of the file
  const pcm = new Int16Array(lengthOf(d)); pcmBytes(pcm).set(b.subarray(DATA, DATA + 2 * pcm.length)); // both sides little endian
  const c = crc32(pcmBytes(pcm)); if (pcm.length) sounds.set(c, pcm); set32(d, SOUND, c); return d;
}
/** The file of an instrument, or null when its sample is not here (an instrument from the Head Library, for example). */
export function writeInstrument(d, pcm = soundOf(d)) {
  if (!pcm || pcm.length !== lengthOf(d)) return null; const o = new Uint8Array(DATA + 2 * pcm.length);
  o.set([0x54, 0x49, 1, 0, 1, 9, 2, 1, 9, 9, 9, 9, VALUES & 255, VALUES >> 8]); o.set(d.subarray(0, VALUES), HEAD); o[HEAD] = 1; set32(o, HEAD + VALUES, crc32(o, 0, HEAD + VALUES)); o.set(pcmBytes(pcm), DATA); return o;
}
export const instrumentName = (d) => textAt(d, I.name, NAME), setInstrumentName = (d, t) => { setTextAt(d, I.name, NAME, t); return d; };

// ------------------------------------------------------------------ pattern
export const TRACKS = 12, MORE_TRACKS = 16, STEPS = 128, PATTERN_NAME = 31; // 16 tracks: the Mini and the Tracker+
/** A pattern here: the bytes of the file without its CRC, then what the page shows (track, step, part of the track), then the name (it is in the
 *  file patternsMetadata of the project). */
export const EMPTY = 0xff, FADE = 0xfe, CUT = 0xfd, OFF = 0xfc, FX = [2, 4];
const VIEW = 4 + PATTERN_NAME, bodyOf = (d) => d.length - VIEW;
export const trackAt = (t) => 0x1c + 0x301 * t, patternSize = (tracks) => trackAt(tracks) + VIEW, patternFile = (tracks) => trackAt(tracks) + 4, tracksOf = (d) => Math.floor((bodyOf(d) - 0x1c) / 0x301), shownAt = (tracks) => trackAt(tracks), stepAt = (t, s) => trackAt(t) + 1 + 6 * s;
export const clearStep = (d, t, s) => { const at = stepAt(t, s); d[at] = EMPTY; d.fill(0, at + 1, at + 6); };
export function initPattern(tracks = TRACKS) { const d = new Uint8Array(patternSize(tracks)), n = patternFile(tracks); d.set([0x4b, 0x53, 2, 0, 1, 9, 2, 1, 5, 5, 5, 5, n & 255, n >> 8]); for (let t = 0; t < tracks; t++) { d[trackAt(t)] = 31; for (let s = 0; s < STEPS; s++) clearStep(d, t, s); } return d; }
export const stepUsed = (d, t, s) => { const a = stepAt(t, s); return d[a] !== EMPTY || d[a + 2] !== 0 || d[a + 4] !== 0; };
export const usedSteps = (d, t) => { let n = 0; for (let s = 0; s < STEPS; s++) if (stepUsed(d, t, s)) n++; return n; };
/** Versions 3 and 4 (byte 8) are brought to the unit's own as it does it itself; for older ones it needs the instruments of the project. Tracks that
 *  the file does not have are empty, as long as the first one: a unit with 16 tracks takes the 12 of a Tracker. */
export function readPattern(b, tracks = TRACKS) {
  if (!(b?.length >= trackAt(8)) || !magic(b, 'K', 'S')) return null;
  if (b[8] < 3) throw new Error('This pattern is from an early version of the Tracker. Open and save its project once on the Tracker, then open it here.');
  const size = u16(b, 0xc), has = size === patternFile(tracks) ? tracks : tracks > TRACKS && size === patternFile(TRACKS) ? TRACKS : 8; if (b.length < trackAt(has)) return null;
  const d = new Uint8Array(patternSize(tracks)); d.set(b.subarray(0, trackAt(tracks)));
  if (b[8] === 3) for (let t = 0; t < 8; t++) if (d[trackAt(t)] !== 255) for (let s = 0; s <= Math.min(d[trackAt(t)], STEPS - 1); s++) if (d[stepAt(t, s) + 1] < 48) for (const f of FX) { const a = stepAt(t, s) + f; if (d[a] === 18) d[a + 1] = OLD_VOLUME_B[d[a + 1]] ?? d[a + 1]; } // as the unit: the steps that play, instruments of its own
  for (let t = b[8] <= 4 ? 8 : has; t < tracks; t++) { d[trackAt(t)] = d[trackAt(0)]; for (let s = 0; s < STEPS; s++) clearStep(d, t, s); }
  d.set(initPattern(tracks).subarray(0, 0x1c)); return d;
}
export function writePattern(d) { const n = bodyOf(d), o = new Uint8Array(n + 4); o.set(d.subarray(0, n)); set32(o, n, crc32(o, 0, n)); return o; }
export const shown = (d, k) => d[bodyOf(d) + k], show = (d, k, v) => { d[bodyOf(d) + k] = v; };
export const patternName = (d) => textAt(d, bodyOf(d) + 4, PATTERN_NAME), setPatternName = (d, t) => { setTextAt(d, bodyOf(d) + 4, PATTERN_NAME, t); return d; };
/** patternsMetadata: the names of the patterns, 50 bytes for each number. */
const NAMES_FILE = 0x3210;
export const isNames = (b) => b?.length === NAMES_FILE && textAt(b, 0, 4) === 'PAMD', initNames = () => { const b = new Uint8Array(NAMES_FILE); b.set([0x50, 0x41, 0x4d, 0x44, 1, 0]); set32(b, 8, NAMES_FILE); return b; };
export const nameIn = (b, n) => textAt(b, 0x10 + 50 * n, PATTERN_NAME), setNameIn = (b, n, t) => setTextAt(b, 0x10 + 50 * n, PATTERN_NAME, t);

// ------------------------------------------------------------------ project
const v = (o) => 0x110 + o;
export const PROJECT_SIZE = 0x914, SONG = 0x10, SONG_SLOTS = 255, PATTERNS = 255;
/** The places in the file. */
export const P = {
  pattern: v(4), scale: v(5), layout: v(6), root: v(7), feedback: v(0xa), time: v(0xc), delay: v(0xe), attack: v(0x10), release: v(0x14), threshold: v(0x18), editStep: v(0x1b), mutes: v(0x1c), source: v(0x24), sourceGains: [v(0x25), v(0x28), v(0x26), v(0x27)], monitor: v(0x29), radio: v(0x2c), perfPattern: v(0x32), perfEffect: v(0x42), perfValues: v(0x4e), tempo: v(0xb0), length: v(0xb4),
  perfSlot: v(0x1e5), perfOn: v(0x1f1), line: v(0x1f9), lineMute: v(0x1fa), lineReverb: v(0x1fb), lineReverbMute: v(0x1fc), lineDelay: v(0x1fd), lineDelayMute: v(0x1fe), used: v(0x209), size: v(0x308), damping: v(0x30c), predelay: v(0x310), diffusion: v(0x314), trackNames: v(0x318), midiNames: v(0x4f3),
  volumes: v(0x3c0), reverb: v(0x3c8), delayVolume: v(0x3c9), reverbMute: v(0x3ca), delayMute: v(0x3cb), dryMute: v(0x3cc), dry: v(0x3cd), eq: v(0x3d0), bass: v(0x3e4), space: v(0x3e5), divider: v(0x3e8), antiAliasing: v(0x3e9), limiter: v(0x3ea), sidechain: v(0x3eb), sends: v(0x3ec), midi: v(0x3ed), delayFilter: v(0x4ee), headroom: v(0x4f0), saturation: v(0x4f1), snap: v(0x4f2), synths: v(0x63c),
  path: 0x810, name: 0x831,
};
/** The three synthesizers of the Mini and the Tracker+, 64 bytes each: gain, voices, model, panning, name, sends and macros. */
export const SYNTHS = 3, synthAt = (k) => P.synths + 64 * k, Y = { gain: 0, voices: 4, model: 8, panning: 0xc, name: 0x10, reverb: 0x30, delay: 0x34, macros: 0x38 }, SYNTH_NAME = 32, MODELS = ['ACD', 'FAT', 'VAP', 'WTFM', 'PERC'];
export const MIDI_INSTRUMENTS = 16, midiAt = (k) => P.midi + 16 * k, PROJECT_NAME = 32;
export function readProject(b) {
  if (!(b?.length >= PROJECT_SIZE - 4) || !magic(b, 'M', 'T') || u16(b, 2) !== 0) return null;
  if (b[8] < 0x11 || u16(b, 0xc) !== PROJECT_SIZE) throw new Error('This project is from an earlier version of the Tracker. Open and save it once on the Tracker, then open it here.');
  const d = new Uint8Array(PROJECT_SIZE); d.set(b.subarray(0, PROJECT_SIZE - 4)); return d;
}
export function writeProject(d) { const o = Uint8Array.from(d); set32(o, 0x910, crc32(o, 0, 0x910)); return o; }
export const projectName = (d) => textAt(d, P.path, PROJECT_NAME);
/** Pattern n (from 1) belongs to the project. */
export const usedAt = (n) => P.used + n - 1;
