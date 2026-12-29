// Blast Beats (Twisted Electrons, firmware 7.1 for R2 boards): its SysEx messages, the bytes of its kits and the files of its card.
// Everything here is from the unit's own program, run in an emulator (docs/devices/twisted-electrons-blast-beats.md).
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const same = (a, b) => a.length === b.length && a.every((v, i) => v === b[i]);
export const TRACKS = ['BD', 'SD', 'TOM', 'CH', 'OH', 'CY', 'Synth 1', 'Synth 2', 'Synth 3', 'Synth 4'], DRUMS = 6, STEPS = 64, PATTERNS = 16, KITS = 10, VARIATIONS = 4;
export const PATTERN_NAMES = upTo(PATTERNS).map((i) => `Pattern ${i + 1}`), KIT_NAMES = upTo(KITS).map((i) => `Kit ${i + 1}`);

// ------------------------------------------------------------------ SysEx: F0 7D 42 42 command ... F7
const msg = (...b) => Uint8Array.from([0xf0, 0x7d, 0x42, 0x42, ...b, 0xf7]);
export const isOwn = (b) => b?.length >= 6 && b[0] === 0xf0 && b[1] === 0x7d && b[2] === 0x42 && b[3] === 0x42 && b[b.length - 1] === 0xf7;
export const ASK_PATTERN = msg(0x02), ASK_SETTINGS = msg(0x10);
export const drumStep = (track, step, on) => msg(0x04, track, step, on ? 1 : 0), synthStep = (synth, step, on, note) => msg(0x05, synth, step, on ? 1 : 0, note);
export const setSettings = (list) => msg(0x12, list.length, ...list.flat());
const LIVE_LENGTH = 407; // the pattern the unit sends
/** { kind: 'pattern', n, track, page, pages, drums, synths, notes, octaves } | 'play' | 'settings' (list) | 'ask' ... or null. */
export function parse(b) {
  if (!isOwn(b)) return null; const d = b.subarray ? b.subarray(5, b.length - 1) : Uint8Array.from(b).subarray(5, b.length - 1);
  switch (b[4]) {
    case 0x01: return b.length === LIVE_LENGTH && d[0] < PATTERNS ? { kind: 'pattern', n: d[0], track: d[1], page: d[2], pages: [...d.subarray(3, 13)].map((v) => (v & 3) + 1), drums: d.slice(13, 77), synths: d.slice(77, 141), notes: d.slice(141, 397), octaves: [...d.subarray(397, 401)].map((v) => v - 8) } : null;
    case 0x03: return d.length === 10 ? { kind: 'play', at: [...d] } : null;
    case 0x02: return { kind: 'ask', what: 'pattern' };
    case 0x10: return { kind: 'ask', what: 'settings' };
    case 0x04: return d.length >= 3 ? { kind: 'drum', track: d[0], step: d[1], on: d[2] & 1 } : null;
    case 0x05: return d.length >= 4 ? { kind: 'synth', synth: d[0], step: d[1], on: d[2] & 1, note: d[3] } : null;
    case 0x11: case 0x12: { const n = d[0]; if (d.length < 1 + 2 * n) return null; return { kind: b[4] === 0x11 ? 'settings' : 'set', list: upTo(n).map((i) => [d[1 + 2 * i], d[2 + 2 * i]]) }; }
    default: return null;
  }
}

// ------------------------------------------------------------------ settings: [number, limit, the unit's own value after a factory reset]
export const SETTINGS = [
  [0x09, 15, 9], [0x0a, 15, 0], [0x0b, 15, 1], [0x0c, 15, 2], [0x0d, 15, 3], [0x1e, 127, 36], [0x1f, 127, 38], [0x20, 127, 45], [0x21, 127, 42], [0x22, 127, 46], [0x23, 127, 49],
  [0x46, 15, 15], [0x47, 15, 15], [0x48, 15, 15], [0x03, 15, 15], [0x04, 15, 15], [0x05, 15, 15], [0x06, 15, 15], [0x07, 15, 15], [0x12, 15, 15], [0x13, 15, 15],
  [0x08, 1, 1], [0x0f, 1, 0], [0x1d, 1, 1], [0x17, 1, 0], [0x18, 1, 0], [0x19, 1, 0], [0x1a, 1, 0],
];
export const VERSION = SETTINGS.length, SETUP = SETTINGS.length + 2, settingAt = (n) => SETTINGS.findIndex((x) => x[0] === n); // the last two bytes: the firmware, only read
export const initSetup = () => Uint8Array.from([...SETTINGS.map((x) => x[2]), 7, 1]);
export function setupOf(list, base = initSetup()) { const d = Uint8Array.from(base); for (const [n, v] of list) { const i = n < 2 ? VERSION + n : settingAt(n); if (i >= 0) d[i] = i < VERSION ? Math.min(SETTINGS[i][1], v) : v; } return d; }
export const settingPairs = (d) => SETTINGS.map(([n, max], i) => [n, Math.min(max, d[i])]);

// ------------------------------------------------------------------ kits: a kit has 152 bytes, every value 0-15
export const KIT = 152, DRUM_FILE = 40, SYNTH = 28, SYNTH_FILE = 4 * SYNTH, SYNTH_AT = 0x24;
/** The byte of a DRUMn.BB file for a place of the kit, and back (0-23h, then 94h-97h). */
export const drumPlace = (offset) => (offset < 0x24 ? offset : offset - 0x94 + 0x24), kitPlace = (i) => (i < 0x24 ? i : i - 0x24 + 0x94);
/** MIDI controls into the drum kit: place in the file -> control. The unit's own faders send other numbers for some (DRUM_OUT: control -> place). */
export const DRUM_CC = new Map([...upTo(16).map((i) => [i + 1, 0x14 + i]), [0x11, 0x25], [0x12, 0x26], [0x13, 0x24], ...upTo(7).map((i) => [0x14 + i, 0x27 + i]), [0x1b, 0x2f], [0x1c, 0x30], [0x1d, 0x2e], ...upTo(6).map((i) => [0x1e + i, 0x31 + i])]);
export const DRUM_OUT = new Map([...upTo(0x23).map((i) => [0x14 + i, i + 1]), [0x37, 0x24], [0x38, 0x25], [0x39, 0x26]]);
export const SYNTH_CC = 0x14;
const INIT_DRUMS = { 0x01: 15, 0x04: 1, 0x05: 4, 0x06: 6, 0x08: 6, 0x09: 6, 0x0b: 2, 0x0c: 6, 0x0e: 4, 0x0f: 14, 0x11: 7, 0x12: 7, 0x13: 2, 0x15: 5, 0x16: 12, 0x17: 14, 0x18: 11, 0x1b: 6, 0x1c: 6, 0x1d: 1, 0x21: 9, 0x22: 6, 0x23: 5, 0x24: 5, 0x25: 9, 0x26: 7 };
export const initDrums = () => { const d = new Uint8Array(DRUM_FILE); for (const [k, v] of Object.entries(INIT_DRUMS)) d[k] = v; return d; };
/** Operator 4 alone, a sine that fades away. */
export const initSynth = () => { const d = new Uint8Array(SYNTH); d[3] = 0; d[4] = d[9] = d[0x12] = d[0x17] = 1; d[6] = d[0xd] = d[0x14] = 10; d[0x15] = 15; d[0x1b] = 11; d[0x11] = 7; return d; };
/** A synth on its page: its 28 bytes, then which of the four it is. */
export const PART = SYNTH, SOUND = SYNTH + 1, sound = (b, part = 0) => Uint8Array.from([...b.subarray(0, SYNTH), part]);
export const ALGORITHM_FROM = [0, 4, 8, 12, 15], algorithm = (d) => { let i = 4; while (i && d[3] < ALGORITHM_FROM[i]) i--; return i; };
export const nibbles = (b) => Uint8Array.from(b, (v) => Math.min(15, v));

// ------------------------------------------------------------------ a pattern in the editor
// The pattern's three files one after the other, then its part of AUTO.BB with a byte for each step, then its fader movements.
const lane = (() => { let at = 744; return (n = 1) => { const x = at; at += 64 * n; return x; }; })();
export const P = { drumFile: 0, synthFile: 161, nudge: 424, stutter: lane(), bend: lane(), freeze: lane(), lanes: lane(9), routes: lane(7), keys: lane() };
Object.assign(P, { depth: P.keys + 64, tremoloWave: P.keys + 65, vibratoWave: P.keys + 66, tonic: P.keys + 67, scale: P.keys + 68, variation: P.keys + 69, marks: P.keys + 79, scenes: P.keys + 91 });
Object.assign(P, { shown: P.scenes + 2 + 420, scene: P.scenes + 2 + 421, place: P.scenes + 2 + 422, moves: P.scenes + 2 + 423 });
export const MOVES = 1000, PATTERN_SIZE = P.moves + 3 * MOVES; // a movement: place in the kit (0: none), step, value
export const LANES = ['Vibrato rate', 'Tremolo rate', 'Swing', 'Wiggle', 'Kit', 'Phones', 'Mix', 'Vibrato waveform', 'Tremolo waveform'];
/** The order of the seven routes in the file, and the setting that holds the same route. */
export const ROUTES = [['BD', 3], ['SD, CH and OH', 4], ['TOM and CY', 5], ['Synth 1', 6], ['Synth 2', 7], ['Synth 3', 0x12], ['Synth 4', 0x13]];
export const PD = { pages: 128, last: 129, swing: 130, vibrato: 131, tremolo: 132, kit: 133, octaves: 134, lasts: 140, counts: 150, mark: 160 };
export const PS = { notes: P.synthFile, octaves: P.synthFile + 192, second: P.synthFile + 196, tremoloSpeed: P.synthFile + 260, vibratoSpeed: P.synthFile + 261, vibratoDepth: P.synthFile + 262 };
export const bit = (d, at, n) => (d[at] >> n) & 1, putBit = (d, at, n, on) => { d[at] = on ? d[at] | (1 << n) : d[at] & ~(1 << n); };
/** Is track t (0-9) on at a step? Drums and synths 1, 2 in the first 64 bytes, synths 3, 4 in the next. */
const spot = (t) => (t < 8 ? [0, t] : [64, t - 8]);
export const hit = (d, t, i) => bit(d, spot(t)[0] + i, spot(t)[1]), setHit = (d, t, i, on) => putBit(d, spot(t)[0] + i, spot(t)[1], on);
export const second = (d, i) => bit(d, 64 + i, 2), setSecond = (d, i, on) => putBit(d, 64 + i, 2, on);
/** A synth's note at a step, 0-63 (MIDI 36-99): three bytes of a step hold four of them. */
export function note(d, s, i) { const a = d[PS.notes + i], b = d[PS.notes + 64 + i], c = d[PS.notes + 128 + i]; return [a & 63, (a >> 6) | ((b & 15) << 2), (b >> 4) | ((c & 3) << 4), c >> 2][s]; }
export function setNote(d, s, i, v) {
  const n = upTo(4).map((x) => (x === s ? v & 63 : note(d, x, i))), at = PS.notes + i;
  d[at] = n[0] | ((n[1] & 3) << 6); d[at + 64] = (n[1] >> 2) | ((n[2] & 15) << 4); d[at + 128] = (n[2] >> 4) | (n[3] << 2);
}
/** An octave of a track: -1 is stored as 3. (The unit itself writes FFh for a drum's -1 and then reads that as +1.) */
export const octaveAt = (t) => (t < DRUMS ? PD.octaves + t : PS.octaves + t - DRUMS), octave = (d, t) => { const v = d[octaveAt(t)]; return v === 3 ? -1 : v > 3 ? 1 : v; }, setOctave = (d, t, v) => { d[octaveAt(t)] = v < 0 ? 3 : v; };
export const lengthOf = (d, t) => 16 * Math.min(3, d[PD.counts + t]) + Math.min(15, d[PD.lasts + t]) + 1;
export function setLength(d, t, n) { d[PD.counts + t] = (n - 1) >> 4; d[PD.lasts + t] = (n - 1) & 15; if (!t) { d[PD.pages] = d[PD.counts]; d[PD.last] = d[PD.lasts]; } }
/** Delays of the steps, 0-9: tracks 1-5 in the low half, 6-10 in the high half. */
export const nudge = (d, t, i) => { const v = d[P.nudge + 64 * (t % 5) + i]; return t < 5 ? v & 15 : v >> 4; }, setNudge = (d, t, i, v) => { const at = P.nudge + 64 * (t % 5) + i; d[at] = t < 5 ? (d[at] & 0xf0) | v : (d[at] & 15) | (v << 4); };
export function initPattern(n = 0) {
  const d = new Uint8Array(PATTERN_SIZE); for (const t of upTo(10)) { setLength(d, t, 16); setOctave(d, t, t < DRUMS ? 0 : 0); } d[PD.vibrato] = d[PD.tremolo] = 5; d[PD.mark] = 0x28;
  for (const i of upTo(STEPS)) for (const s of upTo(4)) setNote(d, s, i, 24); d.fill(24, PS.second, PS.second + 64); d[PS.tremoloSpeed] = d[PS.vibratoSpeed] = 2; d[PS.vibratoDepth] = 1; d[P.shown] = 1; d[P.place] = n; return d;
}
/** The value of one fader of the kit at a step, or -1; every movement of the pattern. */
export const movesOf = (d) => upTo(MOVES).map((k) => P.moves + 3 * k).filter((at) => d[at]).map((at) => ({ at, fader: d[at], step: d[at + 1], value: d[at + 2] }));
const findMove = (d, fader, step) => { for (let at = PATTERN_SIZE - 3; at >= P.moves; at -= 3) if (d[at] === fader && d[at + 1] === step) return at; return -1; }; // (of two for one step the unit takes the last)
export const move = (d, fader, step) => { const at = findMove(d, fader, step); return at < 0 ? -1 : d[at + 2]; };
export function setMove(d, fader, step, value) {
  let at = findMove(d, fader, step); if (value < 0) { while (at >= 0) { d.fill(0, at, at + 3); at = findMove(d, fader, step); } return true; }
  if (at < 0) { at = P.moves; while (at < PATTERN_SIZE && d[at]) at += 3; if (at >= PATTERN_SIZE) return false; } d[at] = fader; d[at + 1] = step; d[at + 2] = value; return true;
}
/** What the unit sends of its pattern, put into a pattern of the editor. The rest stays: the message does not hold it. */
export function putLive(d, m) {
  for (const i of upTo(STEPS)) { for (const t of upTo(DRUMS)) setHit(d, t, i, (m.drums[i] >> t) & 1); for (const s of upTo(4)) { setHit(d, DRUMS + s, i, (m.synths[i] >> s) & 1); setNote(d, s, i, m.notes[64 * s + i] & 63); } }
  m.pages.forEach((n, t) => { d[PD.counts + t] = n - 1; d[PD.lasts + t] = 15; }); m.octaves.forEach((v, s) => setOctave(d, DRUMS + s, Math.max(-1, Math.min(2, v)))); d[P.place] = m.n; return d;
}
/** The messages that make the unit's pattern `is` into `want` (steps and notes; a note counts where its step is on). */
export function changes(is, want) {
  const out = [];
  for (const i of upTo(STEPS)) { for (const t of upTo(DRUMS)) if (hit(is, t, i) !== hit(want, t, i)) out.push(drumStep(t, i, hit(want, t, i))); for (const s of upTo(4)) { const on = hit(want, DRUMS + s, i); if (on !== hit(is, DRUMS + s, i) || (on && note(is, s, i) !== note(want, s, i))) out.push(synthStep(s, i, on, note(want, s, i))); } }
  return out;
}

// ------------------------------------------------------------------ the files of a song
export const AUTO = 0x8e34, CHAIN = 258, SCENE = 42;
const A = { copy: 0, tricks: 9000, tempo: 12072, chance: 12074, depth1: 12174, marks: 12175, depths: 12367, lanes: 12382, moves: 15966, waves: 18966, waves2: 19990, routes: 20020, keys: 27188, tonics: 27700, variations: 27716, scales: 27876, scenes: 27892 };
/** last: the chain's last place (0: no chain); at: where the unit was in it when it saved. */
export const SONG = { tempo: 0, chance: 2, last: 102, at: 103, chain: 104, size: 360 };
export const PATTERN_FILES = (n) => [`PATD${n + 1}.BB`, `PATS${n + 1}.BB`, `NUDG${n + 1}.BB`], FILE_SIZES = { PATD: 161, PATS: 263, NUDG: 320, AUTO, CHAIN, DRUM: DRUM_FILE, SYNT: SYNTH_FILE };
export const sizeOf = (name) => FILE_SIZES[/^([A-Z]+)\d*\.BB$/i.exec(name)?.[1].toUpperCase()] ?? 0;
/** The scenes of AUTO.BB can be shorter than the unit writes them: a file of the full length is one that this editor knows. */
export const knownAuto = (b) => { if (b?.length !== AUTO) return false; for (const p of upTo(PATTERNS)) for (const k of upTo(10)) if (b[A.scenes + p * 532 + 2 + 53 * k + 12] !== 0xe0) return false; return true; };
export function initAuto() {
  const b = new Uint8Array(AUTO); b[A.tempo] = 120; for (const p of upTo(PATTERNS)) for (const k of upTo(10)) b[A.scenes + p * 532 + 2 + 53 * k + 12] = 0xe0; return b;
}
export const initChain = () => new Uint8Array(CHAIN);
const half = (b, at, i) => (i < 32 ? b[at] & 15 : b[at] >> 4), putHalf = (b, at, i, v) => { b[at] = i < 32 ? (b[at] & 0xf0) | v : (b[at] & 15) | (v << 4); };
const laneAt = (l, n, i) => (l < 7 ? A.lanes + 7 * (32 * n + (i & 31)) + l : A.waves + 2 * (32 * n + (i & 31)) + l - 7);
const sceneAt = (n, k) => A.scenes + 532 * n + 2 + 53 * k, sceneByte = (i) => (i < 2 ? 3 + i : 11 + i); // three bytes, mix, phones, seven bytes, the mark E0h, forty faders
const moveBytes = (b, k, base = A.moves) => [b[base + k], b[base + 1000 + k], b[base + 2000 + k]];
/** Pattern n (0-15) out of the files of a song: { patd, pats, nudg, auto }; a missing one gives the values of an empty pattern. */
export function readPattern(f, n) {
  const d = initPattern(n), put = (b, at, size) => { if (b?.length === size) d.set(b, at); }; put(f.patd, P.drumFile, 161); put(f.pats, P.synthFile, 263); put(f.nudg, P.nudge, 320);
  if (f.patd?.length === 161 && f.patd[PD.mark] < 0x28) { for (const t of upTo(10)) { d[PD.counts + t] = Math.min(3, d[PD.pages]); d[PD.lasts + t] = 15; } d[PD.mark] = 0x28; } const b = f.auto; if (!knownAuto(b)) return d;
  for (const i of upTo(STEPS)) { const at = A.tricks + 3 * (64 * n + i); d[P.stutter + i] = b[at]; d[P.bend + i] = b[at + 1] ? 1 : 0; d[P.freeze + i] = b[at + 2] ? 1 : 0; for (const l of upTo(9)) d[P.lanes + 64 * l + i] = half(b, laneAt(l, n, i), i); for (const r of upTo(7)) d[P.routes + 64 * r + i] = b[A.routes + 7 * (64 * n + i) + r]; d[P.keys + i] = half(b, A.keys + 32 * n + (i & 31), i ^ 32); }
  d[P.depth] = n ? b[A.depths + n - 1] : b[A.depth1]; if (n) { d[P.tremoloWave] = b[A.waves2 + 2 * (n - 1)]; d[P.vibratoWave] = b[A.waves2 + 2 * (n - 1) + 1]; } d[P.tonic] = b[A.tonics + n]; d[P.scale] = b[A.scales + n];
  d.set(b.subarray(A.variations + 10 * n, A.variations + 10 * n + 10), P.variation); d.set(b.subarray(A.marks + 12 * n, A.marks + 12 * n + 12), P.marks); const s = A.scenes + 532 * n; d.set(b.subarray(s, s + 2), P.scenes);
  for (const k of upTo(10)) for (const i of upTo(SCENE)) d[P.scenes + 2 + SCENE * k + i] = b[sceneAt(n, k) + sceneByte(i)];
  let at = P.moves; for (const k of upTo(1000)) { const [fader, page, step] = moveBytes(b, k); if (fader && step >> 4 === n) { d.set([fader, (page >> 4 & 3) << 4 | (step & 15), page & 15], at); at += 3; } } d[P.shown] = d[P.moves] || 1; return d;
}
/** Pattern d as pattern n of a song: the three files whole, and AUTO.BB with the bytes of this pattern replaced. */
export function writePattern(d, n, auto = initAuto()) {
  if (!knownAuto(auto)) throw new Error('The song has an AUTO.BB of another firmware. The editor does not change it.');
  const b = Uint8Array.from(auto), own = movesOf(d), free = upTo(1000).filter((k) => !b[A.moves + k] || b[A.moves + 2000 + k] >> 4 === n);
  if (own.length > free.length) throw new Error(`The song has room for ${MOVES} fader movements in all. This pattern has ${own.length}, and ${free.length} places are free.`);
  for (const i of upTo(STEPS)) { const at = A.tricks + 3 * (64 * n + i); b[at] = d[P.stutter + i]; b[at + 1] = d[P.bend + i]; b[at + 2] = d[P.freeze + i]; for (const l of upTo(9)) putHalf(b, laneAt(l, n, i), i, d[P.lanes + 64 * l + i]); for (const r of upTo(7)) b[A.routes + 7 * (64 * n + i) + r] = d[P.routes + 64 * r + i]; putHalf(b, A.keys + 32 * n + (i & 31), i ^ 32, d[P.keys + i]); }
  if (n) { b[A.depths + n - 1] = d[P.depth]; b[A.waves2 + 2 * (n - 1)] = d[P.tremoloWave]; b[A.waves2 + 2 * (n - 1) + 1] = d[P.vibratoWave]; } else b[A.depth1] = d[P.depth]; b[A.tonics + n] = d[P.tonic]; b[A.scales + n] = d[P.scale];
  b.set(d.subarray(P.variation, P.variation + 10), A.variations + 10 * n); b.set(d.subarray(P.marks, P.marks + 12), A.marks + 12 * n); b.set(d.subarray(P.scenes, P.scenes + 2), A.scenes + 532 * n);
  for (const k of upTo(10)) for (const i of upTo(SCENE)) b[sceneAt(n, k) + sceneByte(i)] = d[P.scenes + 2 + SCENE * k + i];
  for (const k of free) for (const x of upTo(3)) b[A.moves + 1000 * x + k] = 0;
  own.forEach((m, j) => { const k = free[j]; b[A.moves + k] = m.fader; b[A.moves + 1000 + k] = (m.step >> 4) << 4 | m.value; b[A.moves + 2000 + k] = n << 4 | (m.step & 15); });
  b.copyWithin(A.copy, A.moves, A.moves + 3000); // (older programs read the movements here)
  return { patd: d.slice(P.drumFile, P.drumFile + 161), pats: d.slice(P.synthFile, P.synthFile + 263), nudg: d.slice(P.nudge, P.nudge + 320), auto: b };
}
/** Tempo, chances and chain of a song. */
export function readSong(auto, chain) { const d = new Uint8Array(SONG.size), b = knownAuto(auto) ? auto : initAuto(), c = chain?.length === CHAIN ? chain : initChain(); d.set(b.subarray(A.tempo, A.tempo + 2), SONG.tempo); d.set(b.subarray(A.chance, A.chance + 100), SONG.chance); d.set(c, SONG.last); return d; }
export function writeSong(d, auto = initAuto()) {
  if (!knownAuto(auto)) throw new Error('The song has an AUTO.BB of another firmware. The editor does not change it.');
  const b = Uint8Array.from(auto); b.set(d.subarray(SONG.tempo, SONG.tempo + 2), A.tempo); b.set(d.subarray(SONG.chance, SONG.chance + 100), A.chance); return { auto: b, chain: d.slice(SONG.last, SONG.last + CHAIN) };
}
export const tempo = (d) => d[0] | d[1] << 8, setTempo = (d, v) => { d[0] = v & 255; d[1] = v >> 8; };
export const equal = same;
/** The forty faders of a scene after its mix and phones levels, as places in the kit. */
export const SCENE_FADERS = [0x01, 0x09, 0x0f, 0x16, 0x17, 0x18, 0x24, 0x2b, 0x32, 0x39, 0x40, 0x47, 0x4e, 0x55, 0x5c, 0x63, 0x6a, 0x71, 0x78, 0x7f, 0x86, 0x8d, 0x04, 0x0b, 0x13, 0x1d, 0x28, 0x36, 0x3b, 0x44, 0x52, 0x57, 0x60, 0x6e, 0x73, 0x7c, 0x8a, 0x8f, 0x94, 0x08];
