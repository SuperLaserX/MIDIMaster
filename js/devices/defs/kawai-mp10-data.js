// Kawai MP10 stage piano: the lists as its display shows them, and the bytes of a setup (640) and of a sound (144). Read from its operating system
// (1.07) and checked by running it: docs/devices/kawai-mp10.md, tests/kawai-mp10-*-emu.test.js.
const upTo = (n) => Array.from({ length: n }, (_, i) => i);

/** 27 sounds, nine for each section, by their stored number. */
export const TONES = ['Concert Grand', 'Studio Grand', 'Mellow Grand', 'Pop Piano', 'BrightPopPiano', 'MellowPopPiano', 'Jazz Grand 1', 'Jazz Grand 2', 'Standard Grand', 'Tine EP 1', 'Tine EP 2', 'Tine EP 3', 'Reed EP 1', 'Reed EP 2', 'Reed EP 3', 'Modern EP', 'Clavi 1', 'Clavi 2', 'Hybrid Strings', 'HybridEnsemble', 'Beautiful Str.', 'Pad 1', 'Pad 2', 'String Pad', 'Vibraphone', 'Harpsichord', 'Choir Ooh/Aah'];
export const SECTIONS = ['PIANO', 'E.PIANO', 'SUB'], PER = 9;
export const REVERBS = ['Hall 1', 'Hall 2', 'Stage 1', 'Stage 2', 'Room 1', 'Room 2', 'Plate'];
/** Time and pre-delay the unit sets with each reverb type. */
export const REVERB_START = [[64, 30], [64, 22], [56, 16], [56, 15], [50, 7], [45, 6], [50, 22]];
/** The reverb time as the unit shows it: up to 8 seconds for halls, 5 for stages, 3 for rooms and plate. */
export function reverbTime(type, v) { const ms = type < 2 ? 300 + (v * 7700) / 128 : type < 4 ? 300 + (v * 4700) / 128 : 300 + (v * 2700) / 127, x = v > 126 ? [8000, 5000, 3000][type < 2 ? 0 : type < 4 ? 1 : 2] : ms; return x < 1000 ? `${Math.round(x)} ms` : `${(x / 1000).toFixed(2)} s`; }
/** Each effect: name, its first setting, parameter 1 and 2 (null: the unit has none), and the three values the unit sets with it. */
const E = (name, first, one, two, ...start) => ({ name, first, one, two, start });
export const EFFECTS = [
  E('Chorus 1', 'Dry/Wet', 'Speed', 'Depth', 64, 6, 112), E('Chorus 2', 'Dry/Wet', 'Speed', 'Depth', 64, 6, 68), E('Flanger 1', 'Dry/Wet', 'Speed', 'Depth', 64, 6, 68), E('Flanger 2', 'Dry/Wet', 'Speed', 'Depth', 64, 6, 64),
  E('Celeste', 'Dry/Wet', 'Speed', 'Depth', 64, 6, 50), E('Ensemble', 'Dry/Wet', 'Speed', 'Depth', 122, 66, 50), E('PingDelay', 'WetLevel', 'DelayTime', 'Feedback', 40, 48, 80), E('TripleDly', 'WetLevel', 'DelayTime', 'Feedback', 30, 72, 64),
  E('FastDelay', 'WetLevel', 'DelayTime', 'Feedback', 40, 64, 80), E('SlowDelay', 'WetLevel', 'DelayTime', 'Feedback', 40, 64, 80), E('A.PanSine', 'Depth', 'Speed', null, 127, 7, 127), E('A.PanSq.1', 'Depth', 'Speed', null, 72, 40, 127),
  E('A.PanSq.2', 'Depth', 'Speed', 'Drive', 72, 40, 18), E('Trem.Sine', 'Depth', 'Speed', null, 45, 40, 127), E('Trem.Sq.1', 'Depth', 'Speed', null, 45, 40, 127), E('Trem.Sq.2', 'Depth', 'Speed', 'Drive', 45, 40, 18), E('Trem.Saw', 'Depth', 'Speed', null, 64, 50, 127),
  E('Phaser 1', 'Dry/Wet', 'Speed', 'Depth', 64, 11, 80), E('Phaser 2', 'Dry/Wet', 'Speed', 'Depth', 64, 11, 96), E('Rotary 1', 'Dry/Wet', 'Speed', 'Accelerate', 127, 0, 79), E('Rotary 2', 'Drive', 'Speed', 'Accelerate', 64, 0, 100),
  E('AutoWah', 'Dry/Wet', 'Sense', null, 127, 110, 127), E('PedalWah', 'Dry/Wet', 'Sense', null, 127, 110, 127), E('Enhancer', 'WetLevel', 'Intensity', null, 127, 64, 127), E('Overdrive', 'Level', 'Drive', null, 32, 64, 127),
];
/** Parameter 1 as the unit shows it. */
export function effectOne(type, v) {
  if (type === 19 || type === 20) return v > 63 ? 'Fast' : 'Slow'; if (type > 20) return String(v); if (type < 6 || type > 9) return `${(v / 10).toFixed(1)} Hz`;
  return `${type === 8 ? Math.min(372, Math.round(v * 2.9335)) : Math.round((v * 743) / 127)} ms`;
}
export const AMPS = ['Jazz Combo', 'TweedDelux', 'Tweed Bass', 'Brit Blues', 'UK Class A', 'TubePreAmp'];
/** Level, drive, EQ low, middle, high the unit sets with each amp. */
export const AMP_START = [[64, 20, 90, 65, 0], [80, 15, 50, 60, 100], [80, 10, 110, 110, 50], [90, 20, 50, 100, 50], [90, 20, 40, 90, 90], [70, 10, 80, 90, 60]];
export const VOICINGS = ['Normal', 'Mellow 1', 'Mellow 2', 'Dynamic', 'Bright 1', 'Bright 2'];
export const STRETCH = ['Off', 'Narrow 2', 'Narrow 1', 'Normal', 'Wide 1', 'Wide 2', 'Wide 3', 'Wide 4', 'Wide 5'];
export const TEMPERAMENTS = ['Equal', 'Pure major', 'Pure minor', 'Pythagorean', 'Meantone', 'Werckmeister', 'Kirnberger', 'System user 1', 'System user 2'];
export const TOUCH = ['Heavy+', 'Heavy', 'Normal', 'Light', 'Light+', 'Off', 'System user 1', 'System user 2'];
export const MID_HZ = [355, 400, 450, 500, 560, 630, 710, 800, 900, 1000, 1100, 1300, 1400, 1600, 1800, 2000, 2200, 2500];
export const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** As the unit counts: 60 is C3. */
export const keyName = (n) => `${NOTES[n % 12]}${Math.floor(n / 12) - 2}`;
/** What the wheel and pedals can move in the three sections. The last six are for E.PIANO; the others then take "EFX". */
export const ASSIGNS = ['Modulation', 'Panpot', 'Expression', 'Damper', 'Sostenuto', 'Soft', 'Resonance', 'Cutoff', 'EFX dry/wet', 'EFX parameter 1', 'EFX parameter 2', 'EFX1 dry/wet', 'EFX1 parameter 1', 'EFX1 parameter 2', 'EFX2 dry/wet', 'EFX2 parameter 1', 'EFX2 parameter 2'];

// ------------------------------------------------------------------ the knobs of a section
/** What a knob can move: its number, name, byte in the section, or in the setup (all). */
const K = (id, name, at, all) => [id, { id, name, at, all }];
export const KNOBS = new Map([
  K(1, 'Reverb type', 24, true), K(116, 'Reverb pre-delay', 26, true), K(2, 'Reverb time', 25, true), K(13, 'Reverb depth', 70), K(4, 'EFX type', 60), K(5, 'EFX dry/wet', 61), K(6, 'EFX parameter 1', 62), K(7, 'EFX parameter 2', 63),
  K(8, 'EFX2 type', 65), K(9, 'EFX2 dry/wet', 66), K(10, 'EFX2 parameter 1', 67), K(11, 'EFX2 parameter 2', 68), K(12, 'Brilliance', 71), K(14, 'String resonance', 24), K(15, 'Damper resonance', 23), K(16, 'Key-off effect', 25), K(17, 'Damper noise', 22), K(18, 'Voicing', 21), K(19, 'Stereo width', 19), K(20, 'Hammer delay', 20), K(68, 'Fall-back noise', 26),
  K(58, 'Amp type', 29), K(60, 'Amp drive', 31), K(59, 'Amp level', 30), K(61, 'Amp EQ low', 32), K(63, 'Amp EQ high', 34), K(62, 'Amp EQ mid', 33), K(66, 'Sweep', 17), K(67, 'Bell', 18), K(64, 'Key-off noise', 26), K(65, 'Key-off delay', 27),
  K(21, 'Fine tune', 35), K(22, 'Stretch tuning', 36), K(23, 'Temperament', 37), K(24, 'Temperament key', 38), K(73, 'Touch', 51), K(25, 'Dynamics', 52), K(26, 'Octave shift', 56), K(70, 'KS damping', 58), K(69, 'KS key', 57),
  K(29, 'Damper pedal', 73), K(74, 'Damper mode', 72), K(30, 'Left pedal', 74), K(75, 'Left pedal does', 27, true), K(31, 'Pitch bend', 78), K(51, 'Bend range', 91), K(32, 'Modulation wheel', 77), K(33, 'Expression pedal', 76), K(35, 'Foot switch', 75),
  K(40, 'Attack', 80), K(41, 'Decay', 81), K(42, 'Sustain', 82), K(43, 'Release', 83), K(44, 'Resonance', 84), K(45, 'Cutoff', 85), K(46, 'Panpot', 89), K(47, 'Volume', 90),
]);
const TAIL = [29, 74, 30, 75, 31, 51, 32, 33, 35, 40, 41, 42, 43, 44, 45, 46, 47], TUNE = [21, 22, 23, 24, 73, 26, 70, 69], REV = [1, 116, 2, 13, 4, 5, 6, 7];
/** What the knobs of each section can move, in the order of the unit. */
export const KNOB_LIST = [[...REV, 18, 19, 14, 15, 16, 17, 20, 68, 12, ...TUNE, ...TAIL], [...REV, 8, 9, 10, 11, 58, 60, 59, 61, 63, 62, ...TUNE, 64, 65, ...TAIL], [...REV, 66, 67, ...TUNE, 25, ...TAIL]];

// ------------------------------------------------------------------ the bytes
export const SETUP = 640, SOUND = 144, SECTION = 132, NAME_LENGTH = 14, MIDI = 446, at = (s) => 50 + SECTION * s;
export const nameOf = (d) => String.fromCharCode(...Array.from(d.slice(0, NAME_LENGTH))).replace(/[^ -~]/g, ' ').trimEnd();
export function putName(d, name) { const s = String(name ?? '').replace(/[^ -~]/g, ' ').slice(0, NAME_LENGTH).padEnd(NAME_LENGTH); for (let i = 0; i < NAME_LENGTH; i++) d[i] = s.charCodeAt(i); return d; }
export const toneOf = (d, b = 0) => d[b + 15] * 128 + d[b + 16], sectionOfTone = (t) => Math.min(2, Math.floor(t / PER));
/** The sound of a section, with its name. */
export function putTone(d, b, t) { d.set([t >> 7, t & 127], b + 15); putName(d.subarray(b, b + NAME_LENGTH), TONES[t] ?? ''); return d; }
/** The unit keeps the present value of what each of the eight knobs moves beside the knobs. */
export function followKnobs(d, b, all) { for (let k = 0; k < 8; k++) { const p = KNOBS.get(d[b + 93 + k]); if (!p) continue; if (!p.all) d[b + 101 + k] = d[b + p.at]; else if (all[p.at] !== undefined) d[b + 101 + k] = all[p.at]; } return d; }

/** Our own start: every section plain, only PIANO plays. */
function section(s, tone = s * PER) {
  const d = new Uint8Array(SECTION).fill(127), put = (o, ...v) => d.set(v, o); putTone(d, 0, tone); d[14] = s ? 0 : 1; put(17, 0, 0, s ? 0 : 90, 1, 0, s ? 0 : 5, s ? 0 : 5, s ? 0 : 5, s ? 0 : 5, s === 1 ? 64 : s ? 0 : 5, s === 1 ? 8 : 0, 0, 0, ...AMP_START[0]);
  put(35, 64, s ? 0 : 3, 0, 0, ...upTo(12).map(() => 64)); put(51, 2, 10, s === 2 ? 70 : 127, 0, 0, 64, 54, 0, 0, 0, ...EFFECTS[0].start, 0, 0, ...EFFECTS[0].start, 1, 20, 64, 0, 1, 1, 1, 1, 1, 1, 1, ...upTo(10).map(() => 64), 100, 2, 1);
  put(93, ...(s === 0 ? [14, 15, 16, 12, 20, 19, 68, 17] : s === 1 ? [5, 6, 13, 45, 58, 60, 61, 63] : [40, 43, 45, 13, 66, 67, 26, 25])); put(109, 100, 0); return d;
}
const REVERB = [4, ...REVERB_START[4]];
export function initSetup() {
  const d = new Uint8Array(SETUP).fill(127); putName(d, 'Init'); d.set([0, 1, 1, 1, 2, 0, 64, 64, 64, 9, ...REVERB, 0, 4, 2, 0, 127, 0, 64, 5, 0], 14); d[43] = 54;
  for (let s = 0; s < 3; s++) { d.set(section(s), at(s)); followKnobs(d, at(s), d); }
  d.set([0, 0, 0, 0, 0, 2, 10, 70, 127, 0, 64, 127, 0, 127, 1, 1, 1, 1, 1, 1, 127, 127, 127, 67, 66, 11, 1, 2, 100, 127, 70, 71, 72, 73, 74, 75, 76, 77, ...upTo(8).map(() => 64)], MIDI);
  for (let i = 0; i < 10; i++) { d.fill(32, 492 + 13 * i, 492 + 13 * i + 12); d[492 + 13 * i + 12] = 0; } return d;
}
export function initSound(tone = 0) { const d = new Uint8Array(SOUND).fill(127); d.set(section(sectionOfTone(tone), tone)); d[14] = 1; d.set(REVERB.slice(0, 2), SECTION); return followKnobs(d, 0, { 24: REVERB[0], 25: REVERB[1], 26: REVERB[2], 27: 0 }); }
/** Reverb type and time of a sound, and the pre-delay of the type: the unit stores none with a sound (byte 134 stays 127). */
export const reverbOf = (d) => { const t = Math.min(6, d[132]); return [t, d[133], REVERB_START[t][1]]; };
/** A sound in its own section of a setup, as the files of one sound (.KM5) have it, and back. */
export function soundAsSetup(x, base = initSetup()) { const d = Uint8Array.from(base), s = sectionOfTone(toneOf(x)); for (let k = 0; k < 3; k++) d[at(k) + 14] = k === s ? 1 : 0; d.set(x.slice(0, SECTION), at(s)); d[at(s) + 14] = 1; d.set(reverbOf(x), 24); d[14] = s; return putName(d, nameOf(x)); }
export function soundOf(setup, s = Math.min(2, setup[14])) { const d = new Uint8Array(SOUND).fill(127); d.set(setup.slice(at(s), at(s) + SECTION)); d.set(setup.slice(24, 26), SECTION); d[14] = 1; return d; }

// ------------------------------------------------------------------ files on the USB memory
//   16 bytes: "hKM", the kind of file as a digit, FF 7F, "MP10", the version; then the data:
//   2 all sounds: 27 x 144. 3 all setups: 156 x 640. 5 one sound: a setup, byte 14 is its section. 6 one setup.
//   4 backup, 0x20000: setups 0-77 at 0, the sounds at 0xC300, setups 78-155 at 0x10000. 1 system settings (not used).
export const HEAD = 16, COUNT = 156, HALF = 78, BLOCK = 0x10000, SOUNDS_AT = 0xc300;
const header = (what) => [0x68, 0x4b, 0x4d, 0x30 + what, 0xff, 0x7f, ...[...'MP10V1.07 '].map((c) => c.charCodeAt(0))];
export function readFile(b) {
  if (!b || b.length <= HEAD || header(0).slice(0, 10).some((x, i) => i !== 3 && b[i] !== x)) return null; const what = b[3] - 0x30;
  const list = (n, size, from) => (b.length >= HEAD + from + n * size ? upTo(n).map((i) => Uint8Array.from(b.subarray(HEAD + from + i * size, HEAD + from + (i + 1) * size))) : null);
  if (what === 6) { const setups = list(1, SETUP, 0); return setups && { what, setups }; } if (what === 5) { const l = list(1, SETUP, 0); return l && l[0][14] < 3 ? { what, sounds: [soundOf(l[0])] } : null; }
  if (what === 2) { const sounds = list(27, SOUND, 0); return sounds && { what, sounds }; } if (what === 3) { const setups = list(COUNT, SETUP, 0); return setups && { what, setups }; }
  if (what === 4) { const sounds = list(27, SOUND, SOUNDS_AT), a = list(HALF, SETUP, 0), z = list(HALF, SETUP, BLOCK); return sounds && a && z && { what, setups: [...a, ...z], sounds }; } return null;
}
export const writeFile = (what, list) => { const size = list[0].length, out = new Uint8Array(HEAD + list.length * size); out.set(header(what)); list.forEach((d, i) => out.set(d, HEAD + i * size)); return out; };
