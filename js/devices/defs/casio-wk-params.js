// Casio WK-3300 / 3800 / 8000, PX-410R / 575R: the settings of the mixer, a part's tone, the drawbar organ, the DSP and the unit, from the
// MIDI Implementation (part V). A page's data is an image of our own (casio-image.js).
import { X } from './casio-wk-codec.js';
import { imageKit, placeOf, put, stored } from './casio-image.js';
import { FEET } from './casio-ctk-data.js';
import { CHORUS, EQ, REVERB, STEPS, TYPES } from './casio-wk-data.js';

export { X };
/** Categories. A stored set is a place in the unit's own numbers, built-in sets first (chapter 40). */
export const CAT = { system: 0, patch: 1, tone: 2, timbre: 3, drum: 4, voice: 5, instrument: 6, wave: 7, waveData: 8, dsp: 9, song: 0x0a, rhythm: 0x0b, registration: 0x0c, organ: 0x0d, smf: 0x10 };
const { Image, ...kit } = imageKit(X);
export const { writeRuns, askAll, writeOne, take, reader } = kit;
export { put, stored };

const range = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i)), list = (...names) => names.map((l, i) => [i, l]), plus = (v) => `${v > 0 ? '+' : ''}${v}`;
const ONOFF = list('Off', 'On'), pan = (v) => (v === 0 ? 'Center' : v < 0 ? `L${-v}` : `R${v}`), cents = (v) => `${plus(Math.round((v * 100) / 128))} cents`, semis = (v) => `${plus(v)} semitones`, octaves = (v) => `${plus(v)} octaves`;
const stepOf = (l, v) => [...l].reverse().find((x) => v >= x[2])[0], choices = (l) => l.map(([v, t]) => [v, t]);
const P = CAT.patch;
/** A setting whose choices are ranges of 0 to 127: read by range, sent as the value the unit itself sends. */
const stepped = (im, param, kind, label, group, x) => { const r = im.run(P, param, 7), l = STEPS[kind]; return im.add(P, param, 7, label, group, { at: r, start: stepOf(l, 64), options: choices(l), get: (d) => stepOf(l, stored(d, r)), set: (d, v) => put(d, r, 0, v), ...x }); };

export function mixer() {
  const im = new Image(), S = { section: 'master' }, add = (id, bits, label, group, x) => im.add(P, id, bits, label, group, { ...S, ...x }), seven = (id, label, group, start = 0, x = {}) => add(id, 7, label, group, { start, ...x });
  seven(8, 'Volume', 'Master', 127); seven(9, 'Pan', 'Master', 0, { centre: 64, format: pan }); add(4, 8, 'Fine tuning', 'Master', { centre: 128, format: cents }); seven(5, 'Coarse tuning', 'Master', 0, { centre: 64, min: -24, max: 24, format: semis });
  add(0x2c, 8, 'Number', 'DSP', { options: DSPS, start: 14, noRandom: true, help: 'The DSP page edits the one chosen here' }); add(0x0b, 1, 'Parts to the DSP', 'DSP', { options: list('As set', 'None') }); add(0x2d, 1, 'Hold', 'DSP', { options: ONOFF }); seven(0x2e, 'Level', 'DSP', 100); seven(0x2f, 'Pan', 'DSP', 0, { centre: 64, format: pan });
  add(0x10, 5, 'Type', 'Chorus', { options: list(...CHORUS), start: 2, macro: [0x11, 0x15] }); [['Level', 64], ['Rate', 3], ['Depth', 19], ['Feedback', 0], ['Tone', 127]].forEach(([t, v], i) => seven(0x11 + i, t, 'Chorus', v)); seven(0x0a, 'To the reverb', 'Chorus');
  add(0x18, 5, 'Type', 'Reverb', { options: list(...REVERB), start: 4, macro: [0x19, 0x1d] }); [['Level', 64], ['Time or feedback', 64], ['Early reflections', 64], ['High damp', 64], ['Tone', 127]].forEach(([t, v], i) => seven(0x19 + i, t, 'Reverb', v));
  add(0x20, 5, 'Type', 'Equalizer', { options: list(...EQ), macro: [0x21, 0x28] }); [['Low', 'l'], ['Mid-low', 'm'], ['Mid-high', 'm'], ['High', 'h']].forEach(([t, k], i) => { stepped(im, 0x21 + 2 * i, k, `${t} frequency`, 'Equalizer', S); stepped(im, 0x22 + 2 * i, 'g', `${t} gain`, 'Equalizer', S); });
  for (const i of range(16)) {
    const x = { section: `p${i}`, block: i }, one = (id, bits, label, group, y) => im.add(P, id, bits, label, group, { ...x, ...y });
    one(0x52, 1, 'On', 'Part', { options: ONOFF, start: 1 }); one(0x50, 14, 'Tone number', 'Part', { control: 'number', max: 4095, noRandom: true, format: (v) => String(v), help: 'The number the unit itself uses. Choose a tone on the unit and read the page to see its number' });
    one(0x53, 4, 'Plays', 'Part', { options: list('Tone', 'Rhythm', 'Drawbar organ', '3', '4') }); one(0x56, 7, 'Volume', 'Part', { start: 127 }); one(0x57, 7, 'Accompaniment volume', 'Part', { start: 127 }); one(0x59, 7, 'Pan', 'Part', { centre: 64, format: pan });
    one(0x51, 3, 'Octave', 'Pitch', { centre: 4, min: -2, max: 2, format: octaves }); one(0x55, 7, 'Coarse tuning', 'Pitch', { centre: 64, min: -24, max: 24, format: semis }); one(0x54, 8, 'Fine tuning', 'Pitch', { centre: 128, format: cents }); one(0x58, 7, 'Bend range', 'Pitch', { max: 24, start: 2, format: (v) => `${v} semitones` });
  }
  im.info = { Part: { envelope: false } }; return im;
}
const three = (n) => String(n).padStart(3, '0');
export const DSPS = [...range(200, (i) => [i, `${three(i)} ${i < 100 ? 'built in' : 'user'}`]), [200, 'Tone\'s own']];
export const DSP_NUMBER = 0x2c, TONE_NUMBER = 0x50;
/** The other settings of a macro: a new type gives them values of the unit's own, so they are asked for. */
export const macroAsks = (im, [a, b]) => im.runs.filter((r) => r.param >= a && r.param <= b && !r.block).map((r) => X.askParam({ cat: P, blocks: [0], param: r.param }));

/** A name of eight characters: two numbers of 32 bits, the first character highest. */
function name(im, param, block) {
  const a = im.run(P, param, 32, block), b = im.run(P, param + 1, 32, block); im.blank(a.offset, 8); const at = (i) => (i < 4 ? a.offset + 3 - i : b.offset + 7 - i);
  return { length: 8, help: '8 characters: letters, digits and signs', get: (d) => String.fromCharCode(...range(8, (i) => d[at(i)] & 127)).replace(/[^ -~]/g, ' ').trimEnd(), set: (d, t) => { const s = String(t ?? '').padEnd(8); range(8, (i) => { d[at(i)] = s.charCodeAt(i) & 127; }); return d; }, send: (d) => writeRuns([a, b], d) };
}
/** The tone of one part. The pages of all parts have the same places. */
export function tone(part) {
  const im = new Image(), off = (id, label, group, x) => one(id, 7, label, group, { centre: 64, ...x }), one = (id, bits, label, group, x) => im.add(P, id, bits, label, group, { block: part, ...x });
  im.nameField = name(im, 0x60, part);
  off(0x66, 'Attack time', 'Sound'); off(0x67, 'Release time', 'Sound'); off(0x68, 'Cutoff', 'Sound'); off(0x69, 'Resonance', 'Sound');
  one(0x7a, 4, 'Waveform', 'Vibrato', { options: list('Triangle', 'Saw up', 'Pulse', 'Sine') }); off(0x7c, 'Rate', 'Vibrato'); off(0x7d, 'Depth', 'Vibrato'); off(0x7b, 'Delay', 'Vibrato'); one(0x7e, 7, 'From modulation', 'Vibrato'); one(0x7f, 7, 'From aftertouch', 'Vibrato');
  one(0x6c, 7, 'Volume', 'Level and pitch', { start: 127 }); off(0x6d, 'Touch sense', 'Level and pitch', { start: 63 }); one(0x65, 3, 'Octave', 'Level and pitch', { centre: 4, min: -2, max: 2 });
  one(0x6b, 7, 'Reverb send', 'Sends', { start: 50 }); one(0x6a, 7, 'Chorus send', 'Sends'); one(0x64, 1, 'DSP', 'Sends', { options: ONOFF });
  one(0x70, 4, 'Moves', 'Modulation button', { options: list('Nothing', 'Vibrato', ...range(8, (i) => `DSP value ${i + 1}`)) }); one(0x74, 7, 'Depth', 'Modulation button', { start: 127 });
  im.info = { Sound: { note: 'Changes of the tone\'s own values. 0 leaves them.', envelope: false } }; return im;
}
export function organ() {
  const im = new Image(), add = (id, bits, label, group, x) => im.add(P, id, bits, label, group, x);
  FEET.forEach((f, i) => add(0x0c, 2, f, 'Drawbars', { block: i, control: 'drawbar', start: i < 3 ? 3 : 0 }));
  add(0x0d, 2, 'Harmonic', 'Percussion', { options: list('Off', 'Second', 'Third', 'Second and third') }); add(0x0e, 7, 'Decay', 'Percussion', { start: 40, format: (v) => `${(v / 10).toFixed(1)} s` }); add(0x0f, 1, 'Click', 'Tone', { options: ONOFF });
  return im;
}

// ---------------------------------------------------------------- the DSP
export const DSP_VALUES = [...range(8, (i) => 0x38 + i), ...range(16, (i) => 0x40 + i)];
export const dspType = (im, d) => TYPES.get(stored(d, im.type));
export function dsp() {
  const im = new Image(); im.nameField = name(im, 0x30, 0); const type = im.type = im.run(P, 0x32, 7);
  im.add(P, 0x32, 7, 'Type', 'DSP', { at: type, start: 20, readOnly: true, noRandom: true, options: [...TYPES.values()].map((t) => [t.id, t.name]) }); im.add(P, 0x33, 7, 'Chorus send', 'DSP', { start: 64 }); im.add(P, 0x34, 7, 'Reverb send', 'DSP', { start: 64 });
  DSP_VALUES.forEach((id, i) => {
    const r = im.run(P, id, 7), of = (d) => dspType(im, d)?.values.get(i);
    im.add(P, id, 7, `Value ${i + 1}`, i < 8 ? 'Values' : 'Inner values', { at: r, start: 64, plain: true, get: (d) => { const v = stored(d, r), l = STEPS[of(d)?.kind]; return l ? stepOf(l, v) : v; }, set: (d, v) => put(d, r, 0, v),
      dynamic: (d) => { const x = of(d), l = STEPS[x?.kind]; return x ? { hidden: false, label: x.label, ...(l ? { options: choices(l) } : x.kind === 'c' ? { format: (v) => plus(v - 64) } : {}) } : { hidden: true }; } });
  });
  im.info = { 'Inner values': { note: 'The unit\'s panel does not show these.' } }; return im;
}

// ---------------------------------------------------------------- settings of the unit
export function setup({ piano }) {
  const im = new Image(), C = CAT.system, add = (id, bits, label, group, x) => im.add(C, id, bits, label, group, x);
  add(0x30, 2, 'Touch response', 'Keyboard', { options: list('Off', 'Type 1', 'Type 2', 'Type 3'), start: 1 }); add(0x31, 7, 'Transpose', 'Keyboard', { centre: 64, min: -24, max: 24, format: semis }); add(0x35, 4, 'Auto harmonize type', 'Keyboard', { options: range(10, (i) => [i, String(i)]) });
  add(0x32, 2, 'Pedal', 'Pedal', { options: list('Sustain', 'Sostenuto', 'Soft', 'Rhythm') }); if (piano) add(0x3b, 7, 'Half-damper depth', 'Pedal', { start: 114 });
  add(0x34, 1, 'Mixer hold', 'Unit', { options: ONOFF }); add(0x33, 4, 'Display contrast', 'Unit', { max: 12, start: 6 });
  add(0x36, 4, 'Keyboard channel', 'MIDI', { options: range(16, (i) => [i, String(i + 1)]) }); im.add(P, 1, 4, 'Channel for the DSP', 'MIDI', { options: range(16, (i) => [i, String(i + 1)]) }); im.add(P, 0, 7, 'Device ID', 'MIDI', { options: range(32, (i) => [i, String(i)]), start: 16 });
  add(0x39, 1, 'Local control', 'MIDI', { options: ONOFF, start: 1 }); add(0x37, 1, 'Chords from MIDI', 'MIDI', { options: ONOFF }); add(0x38, 1, 'Accompaniment to MIDI Out', 'MIDI', { options: ONOFF }); if (piano) add(0x3a, 1, 'Echo', 'MIDI', { options: ONOFF, start: 1 });
  return im;
}
/** Store what a part plays into a user place (command 28H): the part, the category and the unit's own number. */
export const storeMessage = (cat, number, part = 0) => X.setParam({ cat: CAT.system, blocks: [0], param: 0x28 }, part * 2 ** 24 + cat * 2 ** 16 + number, 32);
export { placeOf };
