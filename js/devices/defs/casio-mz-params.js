// Casio MZ-2000: the settings of the mixer, a part, a drawbar tone, an effect, an effect macro and the drum sounds, from the MIDI
// Implementation (4.4 to 4.11). A page's data is an image of our own (casio-image.js): the document does not give the unit's memory layout.
import { AREA, X, fxArea, fxTypeOf } from './casio-mz-codec.js';
import { imageKit, put, stored } from './casio-image.js';
import { FEET } from './casio-ctk-data.js';
import { CHORUS, FREQ, LOWPASS, REVERB, TYPES } from './casio-mz-data.js';
import { noteName } from '../../core/music.js';

export { X, put, stored };
export const { Image, writeRuns, askAll, writeOne, take, reader } = imageKit(X, () => 32);
const range = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i)), list = (...names) => names.map((l, i) => [i, l]), plus = (v) => `${v > 0 ? '+' : ''}${v}`;
const ONOFF = list('Off', 'On'), pan = (v) => (v === 0 ? 'Center' : v < 0 ? `L${-v}` : `R${v}`), randomPan = (v) => (v === -64 ? 'Random' : pan(v)), semis = (v) => `${plus(v)} semitones`;
const LINES = list('No DSP', 'DSP 1', 'DSP 1 and 2', 'DSP 2', 'DSP 3', 'DSP 3 and 4', 'DSP 4'), of = (n) => (v) => `${Math.round((v * n) / 127)}`;
const { patch: P, organ: O, mixer: M, drum: D, macro: F } = AREA;
export const partTitle = (i) => `Part ${i + 1}`, dspTitle = (i) => `DSP ${i + 1}`;
const three = (n) => String(n).padStart(3, '0');
export const DRUM_BANKS = { preset: 0x60, user: 0x61 };

export const MACRO = { reverb: [0, [1, 6]], chorus: [7, [8, 14]] };
export function mixer() {
  const im = new Image(), S = { section: 'master' }, patch = (id, bits, label, group, x) => im.add(P, id, bits, label, group, { ...S, ...x }), mix = (id, label, group, start, x) => im.add(M, id, 7, label, group, { ...S, start, ...x });
  patch(16, 16, 'Tuning', 'Sound source', { centre: 1024, min: -1000, max: 1000, format: (v) => `${plus(v / 10)} cents` }); patch(17, 8, 'Key shift', 'Sound source', { centre: 64, min: -24, max: 24, format: semis }); patch(18, 8, 'Volume', 'Sound source', { max: 127, start: 127 }); patch(19, 8, 'Pan', 'Sound source', { centre: 64, min: -63, max: 63, format: pan });
  patch(0, 8, 'Type', 'Reverb', { options: list(...REVERB), start: 4, macro: MACRO.reverb[1] }); patch(1, 8, 'Character', 'Reverb', { options: list(...REVERB.slice(0, 8)), start: 4 }); patch(2, 8, 'Low pass', 'Reverb', { options: list(...LOWPASS) });
  patch(3, 8, 'Level', 'Reverb', { max: 127, start: 64 }); patch(4, 8, 'Time', 'Reverb', { max: 127, start: 64 }); patch(5, 8, 'Delay feedback', 'Reverb', { max: 127, help: 'Works with Delay and Panning delay. From 96 up it is 75%' }); patch(6, 8, 'Pre-delay', 'Reverb', { max: 127, format: (v) => `${v} ms` });
  patch(7, 8, 'Type', 'Chorus', { options: list(...CHORUS), start: 2, macro: MACRO.chorus[1] }); patch(8, 8, 'Low pass', 'Chorus', { options: list(...LOWPASS) }); patch(9, 8, 'Level', 'Chorus', { max: 127, start: 64 }); patch(10, 8, 'Feedback', 'Chorus', { max: 127, start: 8, format: (v) => `${((v * 96.9) / 127).toFixed(1)}%` });
  patch(11, 8, 'Delay', 'Chorus', { max: 127, start: 0x50, format: (v) => `${((v * 23.8) / 127).toFixed(1)} ms` }); patch(12, 8, 'Rate', 'Chorus', { max: 127, start: 3, format: (v) => `${((v * 15.5) / 127).toFixed(2)} Hz` }); patch(13, 8, 'Depth', 'Chorus', { max: 127, start: 19, format: (v) => `${((v + 1) / 3.2).toFixed(1)} ms` }); patch(14, 8, 'To the reverb', 'Chorus', { max: 127 });
  mix(0x0e, 'Level', 'Mixer output', 127); mix(0x0d, 'Pan', 'Mixer output', 0, { centre: 64, format: pan }); mix(0x11, 'Reverb level', 'Mixer output', 64); mix(0x0f, 'Chorus level', 'Mixer output', 64); mix(0x10, 'Chorus to the reverb', 'Mixer output', 0);
  for (const i of range(4)) { const x = { block: i << 7 }, g = `Output of ${dspTitle(i)}`; mix(0x0a, 'Level', g, 100, x); mix(9, 'Pan', g, 0, { ...x, centre: 64, format: pan }); mix(0x0b, 'Chorus send', g, 0, x); mix(0x0c, 'Reverb send', g, 40, x); }
  const strip = (i, x) => {
    const one = (id, bits, label, y) => im.add(M, id, bits, label, x.group, { section: x.section, block: i << 7, ...y });
    one(0x1a, 1, 'Set by', { options: list('Part', 'Each drum sound'), help: 'Each drum sound: line, pan, level and sends come from the Drum sounds page' }); one(0, 3, 'Line', { options: LINES }); one(2, 7, 'Level', { start: 100 }); one(1, 7, 'Pan', { centre: 64, format: pan }); one(3, 7, 'Chorus send'); one(4, 7, 'Reverb send', { start: 40 });
  };
  for (const i of range(32)) {
    const section = `p${i}`, one = (id, bits, label, x) => im.add(P, id, bits, label, 'Sound', { section, block: i, ...x });
    one(24, 5, 'Channel', { options: [...range(16, (c) => [c, String(c + 1)]), [16, 'Off']], start: i & 15 }); one(0x93, 3, 'Plays', { options: list('Tone', 'Drum map 1', 'Drum map 2', 'Drum map 3', 'Drum map 4'), start: (i & 15) === 9 ? 1 : 0 });
    one(0x8d, 8, 'Bank', { options: range(128, (b) => [b, `${three(b)}${{ [DRUM_BANKS.preset]: ' Drawbar organ', [DRUM_BANKS.user]: ' User drawbar organ' }[b] ?? ''}`]), help: 'The bank number of the tone. The names of the tones are not in Casio\'s document' }); one(0x8e, 8, 'Tone', { options: range(128, (n) => [n, three(n)]), help: 'Program number inside the bank' });
    strip(i, { section, group: 'Mixer' });
  }
  const io = (id, bits, label, x) => im.add(M, id, bits, label, 'Audio input', { section: 'input', ...x }); io(0x12, 1, 'Input', { options: list('Stereo', 'Mono') }); io(0x13, 8, 'Threshold', { max: 127 }); strip(32, { section: 'input', group: 'Audio input in the mixer' });
  return im;
}
/** The other settings of a macro: a new type gives them values of the unit's own, so they are asked for. */
export const macroAsks = (im, [a, b]) => askAll({ runs: im.runs.filter((r) => r.cat === P && r.param >= a && r.param <= b && !r.block) }).map((x) => x.bytes);

const SOURCES = [[47, 'Modulation wheel', { lfo1: 10 }], [59, 'Pitch bend', { pitch: 2 }], [71, 'Channel aftertouch'], [83, 'Key aftertouch'], [95, 'Controller 1'], [107, 'Controller 2']];
const RX = [[32, 'Notes'], [27, 'Pitch bend'], [28, 'Channel aftertouch'], [31, 'Key aftertouch'], [29, 'Program change'], [43, 'Bank select'], [44, 'Bank select LSB'], [30, 'Control change'], [35, 'Modulation'], [36, 'Volume'], [37, 'Pan'], [38, 'Expression'], [39, 'Damper pedal'], [41, 'Sostenuto pedal'], [42, 'Soft pedal'], [40, 'Portamento'], [33, 'RPN'], [34, 'NRPN']];
export const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'Bb', 'B'];
/** One part of the sound source. The pages of all parts have the same places. */
export function part(i) {
  const im = new Image(), add = (id, bits, label, group, x) => im.add(P, id, bits, label, group, { block: i, ...x }), seven = (id, label, group, start = 0, x = {}) => add(id, 8, label, group, { max: 127, start, ...x }), off = (id, label, group) => add(id, 8, label, group, { centre: 64, max: 63 });
  off(0x87, 'Cutoff', 'Changes of the tone'); off(0x88, 'Resonance', 'Changes of the tone'); off(0x89, 'Attack time', 'Changes of the tone'); off(0x8a, 'Decay time', 'Changes of the tone'); off(0x8b, 'Release time', 'Changes of the tone'); off(0x85, 'Vibrato rate', 'Changes of the tone'); off(0x86, 'Vibrato depth', 'Changes of the tone'); off(0x8c, 'Vibrato delay', 'Changes of the tone');
  seven(0x7d, 'Level', 'Level and sends', 100); add(0x7e, 8, 'Pan', 'Level and sends', { centre: 64, max: 63, format: randomPan }); seven(0x7f, 'Chorus send', 'Level and sends'); seven(0x80, 'Reverb send', 'Level and sends', 40); seven(0x81, 'Velocity depth', 'Level and sends', 64); seven(0x82, 'Velocity offset', 'Level and sends', 64);
  add(0x7a, 8, 'Key shift', 'Keys and pitch', { centre: 64, min: -24, max: 24, format: semis }); add(0x79, 16, 'Fine tuning', 'Keys and pitch', { centre: 8192, min: -8192, max: 8191, format: (v) => `${plus(Math.round((v * 1000) / 8192) / 10)} cents` }); seven(0x7c, 'Lowest key', 'Keys and pitch', 0, { format: noteName }); seven(0x7b, 'Highest key', 'Keys and pitch', 127, { format: noteName });
  add(0x91, 1, 'Mode', 'Keys and pitch', { options: list('Mono', 'Poly'), start: 1 }); add(0x92, 2, 'Same note again', 'Keys and pitch', { options: list('Stops the first', 'Sounds with the first'), start: 1 }); add(0x8f, 8, 'Tone map', 'Keys and pitch', { options: list('Selected', 'Preset') });
  add(0x94, 2, 'Low frequency', 'Equalizer', { options: list('200 Hz', '400 Hz', '800 Hz', '1600 Hz') }); add(0x95, 4, 'Low gain', 'Equalizer', { centre: 6, max: 6, format: (v) => `${plus(v)} dB` }); add(0x96, 2, 'High frequency', 'Equalizer', { options: list('2 kHz', '4 kHz', '8 kHz', '16 kHz') }); add(0x97, 4, 'High gain', 'Equalizer', { centre: 6, max: 6, format: (v) => `${plus(v)} dB` });
  for (const [at, group, s = {}] of SOURCES) {
    if (at > 90) add(at === 95 ? 0x83 : 0x84, 8, 'Number', group, { max: 95, start: at === 95 ? 16 : 17, control: 'cc' });
    const both = (n) => (v) => plus(Math.round(((v * n) / (v < 0 ? 64 : 63)) * 10) / 10);
    add(at, 8, 'Pitch', group, { centre: 64, min: -24, max: 24, start: s.pitch ?? 0, format: semis }); add(at + 1, 8, 'Cutoff', group, { centre: 64, max: 63, format: (v) => `${both(9600)(v)} cents` }); add(at + 2, 8, 'Level', group, { centre: 64, max: 63, format: (v) => `${both(100)(v)}%` });
    for (const l of [0, 1]) { const b = at + 3 + 4 * l, z = l ? 64 : 0; add(b, 8, `LFO ${l + 1} rate`, group, { centre: 64, max: 63, format: (v) => `${both(10)(v)} Hz` }); seven(b + 1, `LFO ${l + 1} to pitch`, group, l ? z : s.lfo1 ?? 0, { format: (v) => `${of(600)(v)} cents` }); seven(b + 2, `LFO ${l + 1} to cutoff`, group, z, { format: (v) => `${of(2400)(v)} cents` }); seven(b + 3, `LFO ${l + 1} to level`, group, z, { format: (v) => `${of(100)(v)}%` }); }
  }
  const scale = im.run(P, 0x77, 8, i, 12); KEYS.forEach((k, n) => im.add(P, 0x77, 8, k, 'Scale', { at: scale, index: n, centre: 64, max: 63, format: (v) => `${plus(v)} cents` }));
  for (const [id, label] of RX) add(id, 1, label, 'Receives', { options: ONOFF, start: 1 });
  im.info = { 'Changes of the tone': { note: '0 leaves the tone as it is.', envelope: false } }; return im;
}

/** Drawbar positions 0 to 8 as ranges of 0 to 127 (2.3.20.9); a position is sent as the middle of its range, the ends as 0 and 127. */
const BARS = [0, 0x0f, 0x1d, 0x2b, 0x39, 0x48, 0x56, 0x64, 0x72], barOf = (v) => BARS.findLastIndex((b) => v >= b), barValue = (n) => (n <= 0 ? 0 : n >= 8 ? 127 : Math.round((BARS[n] + BARS[n + 1] - 1) / 2));
/** block: 128 + the number of a tone that sounds (0 to 19 built in, from 20 user), or the number of a stored user tone. */
export function organ(block) {
  const im = new Image(), add = (id, bits, label, group, x) => im.add(O, id, bits, label, group, { block, ...x }), off = (id, label, group) => add(id, 7, label, group, { centre: 64 });
  const feet = im.run(O, 8, 8, block, 9); FEET.forEach((f, i) => im.add(O, 8, 8, f, 'Drawbars', { at: feet, index: i, control: 'drawbar', max: 8, start: i < 3 ? 8 : 0, get: (d) => barOf(stored(d, feet, i)), set: (d, v) => put(d, feet, i, barValue(v)) }));
  add(0, 8, 'Volume', 'Tone', { start: 128 }); add(32, 16, 'Waveform', 'Tone', { options: list('Sine', 'Vintage') }); off(9, 'Attack time', 'Tone'); add(10, 1, 'Sustain', 'Tone', { options: ONOFF }); off(11, 'Sustain time', 'Tone'); add(14, 1, 'Click on', 'Tone', { options: ONOFF, start: 1, help: 'Click when a key goes down' }); add(15, 1, 'Click off', 'Tone', { options: ONOFF, start: 1, help: 'Click when a key comes up' });
  add(16, 2, 'Harmonic', 'Percussion', { options: list('Off', 'Second', 'Third', 'Second and third') }); add(17, 2, 'Decay', 'Percussion', { options: list('Standard', 'Slow', 'Fast') }); off(22, 'Fast decay time', 'Percussion'); off(24, 'Slow decay time', 'Percussion'); add(19, 1, 'Soft', 'Percussion', { options: ONOFF }); add(20, 4, 'Soft level', 'Percussion', { start: 6 }); add(21, 4, 'Normal level', 'Percussion', { start: 10 }); add(18, 7, 'Drawbar level with percussion', 'Percussion', { start: 64 });
  im.block = block; return im;
}

// ---------------------------------------------------------------- the effects: 20 places, the settings follow the type
export const FX_PLACES = [...range(16, (i) => `${dspTitle(i >> 2)}, segment ${(i & 3) + 1}`), 'Master', 'System chorus', 'System reverb', 'System noise gate'];
const SEL = { dev: 0x98, type: 0x99, num: 0x9a }, letter = (place) => (place < 16 ? 'D' : 'MCRN'[place - 16]);
export const typesAt = (place) => [[0, 'None'], ...[...TYPES.values()].filter((t) => t.places.includes(letter(place))).map((t) => [t.id, t.name])];
export const presetsOf = (type) => TYPES.get(type)?.presets ?? [[0, '-']];
const SETTINGS = 21, FORMAT = { c: (v) => plus(v - 64), gain: (v) => `${plus(v - 64)} dB`, freq: (v) => `${FREQ[v] ?? v} Hz`, q: (v) => (v / 10).toFixed(1), deg: (v) => `${plus(v - 180)}°` };
const view = (x) => ({ hidden: false, label: x.label, min: x.min, max: x.max, ...(x.choices ? { options: x.choices } : { format: FORMAT[x.kind] }) });
/** The page: type, preset, name, on, and a place for each of the 21 settings a type can have. at(): the place of the effect. */
export function effect(at) {
  const im = new Image(), C = 3; im.typeRun = im.run(C, SEL.type, 16); im.numRun = im.run(C, SEL.num, 16); im.nameField = im.name(C, 0); im.nameRun = im.runs.at(-1);
  im.add(C, SEL.type, 16, 'Type', 'Effect', { at: im.typeRun, start: 1, options: [[0, 'None'], ...[...TYPES.values()].map((t) => [t.id, t.name])], select: true, noRandom: true, dynamic: () => ({ options: typesAt(at()) }) });
  im.add(C, SEL.num, 16, 'Preset', 'Effect', { at: im.numRun, options: range(64, (i) => [i, `Number ${i}`]), select: true, noRandom: true, dynamic: (d) => ({ options: presetsOf(stored(d, im.typeRun)) }) });
  im.add(C, 1, 16, 'State', 'Effect', { options: list('Bypassed', 'On'), start: 1, dynamic: (d) => ({ hidden: !hasSettings(stored(d, im.typeRun)) }) });
  for (const n of range(SETTINGS - 1, (i) => i + 2)) { const f = (d) => TYPES.get(stored(d, im.typeRun))?.settings.find((x) => x.n === n); im.add(C, n, 16, `Setting ${n - 1}`, 'Settings', { max: 360, control: undefined, dynamic: (d) => { const x = f(d); return x ? view(x) : { hidden: true }; } }); }
  im.valueRuns = im.runs.slice(3); return im;
}
const hasSettings = (type) => !!TYPES.get(type)?.settings.length;
/** The messages' side of an effect: its real parameters at a place, for one type. */
const io = new Map();
function fxImage(type, place) {
  const key = 32 * type + place; if (io.has(key)) return io.get(key);
  const im = new Image(), cat = fxArea(type); im.run(P, SEL.type, 16, place); im.run(P, SEL.num, 16, place);
  if (TYPES.has(type)) im.run(cat, 0, 7, place, 16); if (hasSettings(type)) { im.run(cat, 1, 1, place); for (const s of TYPES.get(type).settings) im.run(cat, s.n, s.bits, place); }
  io.set(key, im); return im;
}
const pageRun = (page, r) => (r.param === SEL.type ? page.typeRun : r.param === SEL.num ? page.numRun : r.param === 0 ? page.nameRun : page.valueRuns[r.param - 1]);
const move = (runs, from, to) => { for (const [a, b] of runs) for (let i = 0; i < a.count; i++) put(to, b, i, stored(from, a, i)); return to; };
export const fxType = (page, d) => stored(d, page.typeRun);
const fxOut = (page, d, place) => { const im = fxImage(fxType(page, d), place); return { im, d: move(im.runs.map((r) => [pageRun(page, r), r]), d, im.init()) }; };
/** Load an effect into a place: the memory it comes from (none: the clear of 4.8.3.3), its type, its number. */
export const fxSelect = (type, num, place) => [[SEL.dev, type ? 0x1f00 : 0x2f00], [SEL.type, type], [SEL.num, type ? num : 0]].map(([param, v]) => X.setParam({ cat: P, blocks: [place], param }, v, 16));
export const fxAsks = (type, place) => askAll(fxImage(type, place)).slice(2).map((a) => a.bytes);
export const fxWrite = (page, d, place, { select = true } = {}) => { const x = fxOut(page, d, place); return [...(select ? fxSelect(fxType(page, d), stored(d, page.numRun), place) : []), ...writeRuns(x.im.runs.slice(2), x.d)]; };
export function fxOne(page, p, d, place) { const x = fxOut(page, d, place), r = x.im.runs.find((q) => pageRun(page, q) === p.run); return r ? writeRuns([r], x.d) : []; }
export function fxTake(page, d, raw, place) {
  const m = X.readParam(raw); if (!m) return false; const now = fxType(page, d), type = m.cat === P && m.param === SEL.type && m.blocks[0] === place ? m.values(16)[0] : now, x = fxOut(page, d, place), im = fxImage(type ?? now, place);
  if (!take(x.im, x.d, raw)) return false; move(x.im.runs.map((r) => [r, pageRun(page, r)]), x.d, d); if (im !== x.im) { const e = im.init(); e.fill(32, im.runs[2]?.offset ?? 0, (im.runs[2]?.offset ?? 0) + (im.runs[2]?.count ?? 0)); move(im.runs.slice(2).map((r) => [r, pageRun(page, r)]), e, d); } return true;
}
export async function fxRead(readImage, api, page, place) {
  const none = { ...fxImage(0, place) }, first = await readImage(api, Object.assign(Object.create(Image.prototype), none), 'the effect'), type = stored(first, fxImage(0, place).runs[0]), d = page.init(); put(d, page.typeRun, 0, type); put(d, page.numRun, 0, stored(first, fxImage(0, place).runs[1]));
  if (!TYPES.has(type)) return d; const im = fxImage(type, place), got = await readImage(api, im, 'the effect'); return move(im.runs.map((r) => [r, pageRun(page, r)]), got, d);
}
/** Which effect a message is about: {type, place}, or null. */
export function fxOf(raw) { const m = X.readParam(raw); if (!m) return null; if (m.cat === P && m.param >= SEL.dev && m.param <= SEL.num) return { select: m.param, place: m.blocks[0], value: m.values(16)[0] }; const type = fxTypeOf(m.cat); return type !== null && m.blocks[0] < FX_PLACES.length ? { type, place: m.blocks[0] } : null; }

// ---------------------------------------------------------------- an effect macro: the effects of one DSP and two controls for them
export function macro(dsp) {
  const im = new Image(), at = (n) => (dsp << 7) | n, add = (id, bits, label, group, n = 0, x = {}) => im.add(F, id, bits, label, group, { block: at(n), ...x }); im.nameField = im.name(F, 0, { block: at(0), length: 32 });
  add(1, 1, 'Channels', 'Macro', 0, { options: list('Mono', 'Stereo') }); add(2, 1, 'Size', 'Macro', 0, { options: list('Single', 'Double') }); add(5, 7, 'Chorus send', 'Macro'); add(6, 7, 'Reverb send', 'Macro', 0, { start: 40 });
  const types = range(4, (s) => im.run(F, 3, 16, at(s))), known = [[0, 'None'], ...[...TYPES.values()].map((t) => [t.id, t.name])];
  range(4, (s) => { const g = `Segment ${s + 1}`; im.add(F, 3, 16, 'Type', g, { at: types[s], options: known, start: s ? 0 : 1, noRandom: true, dynamic: () => ({ options: typesAt(0) }) }); add(4, 16, 'Preset', g, s, { options: range(64, (i) => [i, `Number ${i}`]), noRandom: true, dynamic: (d) => ({ options: presetsOf(stored(d, types[s])) }) }); });
  for (const n of [0, 1]) {
    const g = `Control ${n + 1}`, seg = im.run(F, 7, 2, at(n)); im.add(F, 7, 2, 'Segment', g, { at: seg, options: range(4, (i) => [i, String(i + 1)]) });
    add(8, 16, 'Moves', g, n, { max: 65535, control: 'list', options: range(SETTINGS + 1, (i) => [i, i === 0 ? 'Nothing' : i === 1 ? 'On and off' : `Setting ${i}`]), noRandom: true, dynamic: (d) => { const t = TYPES.get(stored(d, types[stored(d, seg)])); return { options: [[0, 'Nothing'], [1, 'On and off'], ...(t?.settings ?? []).map((x) => [x.n, x.label])] }; } });
    add(9, 7, 'Bits of the setting', g, n, { start: 7, max: 16, noRandom: true, help: 'The size of the setting it moves: 7 for 0 to 127, 1 for a switch' }); add(0x0a, 7, 'Value', g, n, { help: `The control change ${76 + 2 * dsp + n} on the global channel moves this too` }); add(0x0b, 7, 'Lowest', g, n); add(0x0c, 7, 'Highest', g, n, { start: 127 }); add(0x0d, 7, 'Starting value', g, n);
  }
  im.dsp = dsp; return im;
}
export const macroSelect = (dsp, num) => X.setParam({ cat: P, blocks: [0], param: 0x9d, index: dsp }, num, 16);

// ---------------------------------------------------------------- drum sounds: eight keys of one map
export const DRUM_KEYS = 8, DRUM_PLACES = range(64, (i) => ({ map: i >> 4, first: (i & 15) * DRUM_KEYS })), drumTitle = ({ map, first }) => `Map ${map + 1}, ${noteName(first)} to ${noteName(first + DRUM_KEYS - 1)}`;
/** at(): the place shown. The mixer has settings for maps 1 and 2 only. */
export function drums({ map, first }, at) {
  const im = new Image(), only = { dynamic: () => ({ hidden: at().map > 1 }) };
  for (const k of range(DRUM_KEYS)) {
    const block = (map << 7) | (first + k), group = `Key ${k + 1}`, note = () => at().first + k, one = (id, bits, label, x) => im.add(D, id, bits, label, group, { block, ...x }), mix = (id, bits, label, x) => { const r = im.run(M, id, bits, map > 1 ? 0 : block); r.none = map > 1; return im.add(M, id, bits, `Mixer ${label}`, group, { at: r, key: `mix_${id}_${k}`, ...only, ...x }); };
    im.params.push({ key: `note_${k}`, label: 'Note', group, offset: 0, size: 1, min: 0, max: 127, readOnly: true, noRandom: true, get: note, set: () => {}, start: 0, format: noteName, run: null });
    one(1, 7, 'Pitch', { start: 60 }); one(2, 7, 'Level', { start: 100 }); one(4, 7, 'Pan', { centre: 64, format: randomPan }); one(5, 7, 'Reverb send', { start: 40 }); one(7, 7, 'Chorus send'); one(3, 7, 'Group', { format: (v) => (v ? String(v) : 'None') }); one(8, 1, 'Note on', { options: ONOFF, start: 1, help: 'Receives note on' }); one(6, 1, 'Note off', { options: ONOFF, help: 'Receives note off' });
    mix(0x1b, 4, 'line', { options: LINES }); mix(6, 7, 'level', { start: 100 }); mix(5, 7, 'pan', { centre: 64, format: pan }); mix(7, 7, 'chorus send'); mix(8, 7, 'reverb send', { start: 40 });
  }
  im.place = { map, first }; im.out = im.runs.filter((r) => !r.none); return im;
}
/** The part of a page's image for one of its keys, and its title. */
export const oneKey = (im, k) => Object.assign(Object.create(im), { out: im.out.filter((r) => (r.block & 127) === im.place.first + k) });
export const keyTitle = ({ map, first }, k) => `Map ${map + 1}, ${noteName(first + k)}`;
