// Twisted Electrons AY3 (firmware 4.0 to 4.5): what its MIDI input takes. Read from the maker's source and from the unit's
// own program in an emulator (docs/devices/twisted-electrons-ay3.md, tests/twisted-electrons-ay3*.test.js).
export const NAME = 'AY3', VOICES = 6, PRESETS = 64;
export const upTo = (n) => Array.from({ length: n }, (_, i) => i);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
/** The firmware's own scaling (Arduino map, whole numbers). */
const scale = (x, a, b, c, d) => Math.trunc(((x - a) * (d - c)) / (b - a)) + c;

// ------------------------------------------------------------------ the sound the controllers reach (one byte a value)
export const AT = { speed: 0, depth: 1, detuneMode: 2, detune: 3, glide: 4, envSpeed: 5, noise1: 6, noise2: 7, tune: 8, volume: 14, voice: 20, noise: 26, lfo: 32, env: 38, seq: 44 };
export const SIZE = 50;
/** One value a voice: [place, controller of voice a]. */
const PER_VOICE = [[AT.tune, 12], [AT.volume, 18], [AT.voice, 24], [AT.noise, 30], [AT.lfo, 36], [AT.env, 42], [AT.seq, 48]];
export const CC = { speed: 2, depth: 3, detune: 6, glide: 7, envSpeed: 8, noiseBoth: 9, noise1: 10, noise2: 11 };

/** Detune / chord knob: 0 to 63 detune, then seven chords and the polyphonic mode. */
export const chordOf = (cc) => (cc < 64 ? 0 : scale(cc << 1, 130, 250, 1, 8));
/** Transposition in semitones, -24 to 24; volume 0 to 15; noise period 0 to 31. */
export const tuneOf = (cc) => 100 - scale(cc, 0, 127, 124, 76);
export const volumeOf = (cc) => scale(cc, 0, 127, 0, 15);
/** The middle one of the controller values that give a value (the unit has fewer steps than MIDI). */
const back = (f) => { const m = new Map(); for (let c = 0; c < 128; c++) { if (!m.has(f(c))) m.set(f(c), []); m.get(f(c)).push(c); } return (v) => { const l = m.get(v); return l ? l[l.length >> 1] : undefined; }; };
const ccOfChord = back(chordOf), ccOfTune = back(tuneOf), ccOfVolume = back(volumeOf);

/** The controller and value of one place of the sound. */
export function ccOf(d, at) {
  if (at === AT.speed) return [CC.speed, d[at] & 127];
  if (at === AT.depth) return [CC.depth, d[at] & 127];
  if (at === AT.detuneMode || at === AT.detune) return [CC.detune, d[AT.detuneMode] ? ccOfChord(clamp(d[AT.detuneMode], 1, 8)) : clamp(d[AT.detune], 0, 63)];
  if (at === AT.glide) return [CC.glide, d[at] & 127];
  if (at === AT.envSpeed) return [CC.envSpeed, d[at] & 127];
  if (at === AT.noise1) return [CC.noise1, clamp(d[at], 0, 31) * 4 + 2];
  if (at === AT.noise2) return [CC.noise2, clamp(d[at], 0, 31) * 4 + 2];
  const [base, cc] = PER_VOICE.find(([b]) => at >= b && at < b + VOICES), n = at - base;
  if (base === AT.tune) return [cc + n, ccOfTune(clamp((d[at] << 24) >> 24, -24, 24))];
  if (base === AT.volume) return [cc + n, ccOfVolume(clamp(d[at], 0, 15))];
  return [cc + n, d[at] ? 127 : 0];
}
/** A controller received -> the sound (demo mode, and sounds from a recording). True when it is one of the unit's. */
export function takeCC(d, cc, v) {
  if (cc === CC.speed) d[AT.speed] = v; else if (cc === CC.depth) d[AT.depth] = v; else if (cc === CC.glide) d[AT.glide] = v; else if (cc === CC.envSpeed) d[AT.envSpeed] = v;
  else if (cc === CC.detune) { d[AT.detuneMode] = chordOf(v); if (v < 64) d[AT.detune] = v; else for (const i of upTo(VOICES)) d[AT.tune + i] = 0; }
  else if (cc >= 9 && cc <= 11) { if (cc !== 11) d[AT.noise1] = v >> 2; if (cc !== 10) d[AT.noise2] = v >> 2; }
  else {
    const row = PER_VOICE.find(([, c]) => cc >= c && cc < c + VOICES); if (!row) return false;
    d[row[0] + cc - row[1]] = row[0] === AT.tune ? tuneOf(v) & 255 : row[0] === AT.volume ? volumeOf(v) : v >> 6;
  }
  return true;
}
const msgOf = (d, at, ch) => { const [c, v] = ccOf(d, at); return [0xb0 | (ch & 15), c, v]; };
/** A change: the detune knob sets the transposition of the voices back, so those go again after it. */
export function changeMessages(d, at, ch = 0) {
  if (at !== AT.detuneMode && at !== AT.detune) return msgOf(d, at, ch);
  return [msgOf(d, at, ch), ...upTo(VOICES).map((i) => msgOf(d, AT.tune + i, ch))];
}
/** The whole sound, detune first. */
export const soundMessages = (d, ch = 0) => [AT.detuneMode, ...upTo(SIZE).filter((i) => i !== AT.detuneMode && i !== AT.detune)].map((at) => msgOf(d, at, ch));
/** A plain start: voices a and d, as the unit's own new preset. */
export function initSound() { const d = new Uint8Array(SIZE); d.set([56, 6, 0, 0, 0, 13]); for (const i of upTo(VOICES)) d[AT.volume + i] = i % 3 ? 8 : 12; d[AT.voice] = d[AT.voice + 3] = 1; return d; }

// ------------------------------------------------------------------ settings and other messages
export const HEAD = [0xf0, 0, 0x21, 0x7f, 3], KEEP = 0x7f;
export const SETTINGS_SIZE = 3;
export const initSettings = () => Uint8Array.of(KEEP, KEEP, KEEP); // clock, envelope speed, channel: as they are
/** Settings: the unit keeps what is out of range as it is. Its channel can only be set to 1 (value 0); the board is never sent. */
export const settingsMessage = (d) => [...HEAD, 2, d[2] ? KEEP : 0, KEEP, d[0] & 127, d[1] & 127, 0xf7];
const starts = (b, h) => h.every((x, i) => b[i] === x);
export const isSettings = (b) => b?.length === 11 && starts(b, [...HEAD, 2]) && b[10] === 0xf7;
export const isSafeSettings = (b) => isSettings(b) && [0, KEEP].includes(b[6]) && b[7] === KEEP && (b[8] < 3 || b[8] === KEEP) && (b[9] < 2 || b[9] === KEEP);

export const AYMID = 0x2e, START = 0x4c, STOP = 0x4d, FRAME = 0x4e, REGS = 14;
export const startMessage = () => [0xf0, AYMID, START, 0xf7];
export const stopMessage = () => [0xf0, AYMID, STOP, 0xf7];
/** Register values (Map register -> value) as one song frame: two masks, the top bits, the values. */
export function frameMessage(regs) {
  const mask = [0, 0], top = [0, 0], data = [];
  for (const r of upTo(REGS)) if (regs.has(r)) { const v = regs.get(r), k = r < 7 ? 0 : 1, bit = 1 << (r % 7); mask[k] |= bit; if (v & 128) top[k] |= bit; data.push(v & 127); }
  return [0xf0, AYMID, FRAME, ...mask, ...top, ...data, 0xf7];
}
export function readFrame(b) {
  if (b?.length < 9 || b[1] !== AYMID || b[2] !== FRAME) return null;
  const m = new Map(); let at = 7;
  for (const r of upTo(REGS)) { const k = r < 7 ? 0 : 1, bit = 1 << (r % 7); if (b[3 + k] & bit) { if (at >= b.length - 1) return null; m.set(r, b[at++] | (b[5 + k] & bit ? 128 : 0)); } }
  return at === b.length - 1 && m.size ? m : null;
}
export const isSong = (b) => b?.[0] === 0xf0 && b[1] === AYMID && b.at(-1) === 0xf7 && (b.length === 4 ? [START, STOP].includes(b[2]) : !!readFrame(b));
