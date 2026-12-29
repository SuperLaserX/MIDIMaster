// Casio CTK / WK / AT keyboards: the settings of the mixer, a tone, an organ tone, a DSP and the scale, from the MIDI Implementation (part V).
// The document does not say how the unit's memory is laid out: a page's data here is an image of our own, one place for each documented
// parameter (docs/devices/casio-ctk-6000.md).
import { casioCodec } from './casio-codec.js';
import { imageKit, placeOf, put, stored } from './casio-image.js';
import { FEET, PARTS, PRESETS, STEPS, TYPES } from './casio-ctk-data.js';

/** A message to the unit has 48 bytes at most (chapter 20.3.13): 24 bytes of a set in one packet. */
export const X = casioCodec([0x16, 0x02], { packetSize: 24 });
/** Memory areas: what plays now, and the stored sets. */
export const MEM = { now: 0, store: 2 };
export const CAT = { system: 0x00, patch: 0x02, tone: 0x03, scale: 0x12, dsp: 0x13, song: 0x21, registration: 0x22, rhythm: 0x24, preset: 0x25 };

const range = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i)), list = (...names) => names.map((l, i) => [i, l]), plus = (v) => `${v > 0 ? '+' : ''}${v}`;
const ONOFF = list('Off', 'On'), LINE = list('System chorus', 'DSP'), pan = (v) => (v === 0 ? 'Center' : v < 0 ? `L${-v}` : `R${v}`), cents = (v) => `${plus(Math.round((v * 1000) / 512) / 10)} cents`, semis = (v) => `${plus(v)} semitones`;

const { Image, ...kit } = imageKit(X, (bits) => Math.min(16, Math.floor(22 / Math.ceil(bits / 7))));
export const { writeRuns, askAll, writeOne, take, reader } = kit;
export { put, stored };

// ---------------------------------------------------------------- the mixer
/** Settings with universal messages of their own; the unit answers no question about them. NONE: not chosen here, never sent. */
const NONE = 255, asIs = (l) => [[NONE, 'As on the unit'], ...l];
const effect = (slot, what, v) => [0xf0, 0x7f, 0x7f, 4, 5, 1, 1, 1, 1, slot, what, v, 0xf7];
export const universal = (im, d) => im.system.filter((p) => d[p.offset] !== NONE).map((p) => effect(...p.universal, d[p.offset]));
/** A universal message the unit sends when its panel changes such a setting, or a master setting: true when it belongs there. */
export function takeUniversal(im, d, raw) {
  const b = Array.from(raw); if (b[0] !== 0xf0 || b[1] !== 0x7f || b[3] !== 4) return false;
  if (b[4] === 5 && b.length === 13) { const p = im.system.find((q) => q.universal[0] === b[9] && q.universal[1] === b[10]); if (!p || (p.options && !p.options.some(([v]) => v === b[11]))) return false; d[p.offset] = b[11]; return true; }
  if (b.length !== 8 || ![1, 2].includes(b[4])) return false;
  put(d, im.byPlace.get(placeOf(CAT.patch, b[4] === 1 ? 2 : 3)), 0, b[6]); return true;
}
export function mixer({ big, eq, reverb0 }) {
  const im = new Image(), P = CAT.patch, seven = (id, label, group, x) => im.add(P, id, 7, label, group, x);
  const M = { section: 'master' };
  seven(2, 'Volume', 'Master', { ...M, start: 127 }); seven(3, 'Pan', 'Master', { ...M, centre: 64, format: pan }); im.add(P, 4, 1, 'Goes to', 'Master', { ...M, options: LINE });
  if (eq) im.add(P, 5, 3, 'Equalizer', 'Master', { ...M, options: list('Off', 'Soft', 'Bright', 'Bass boost', 'Powerful') });
  im.add(P, 0, 10, 'Tuning', 'Tuning', { ...M, centre: 512, format: cents }); seven(1, 'Transpose', 'Tuning', { ...M, centre: 64, min: -24, max: 24, format: semis });
  const input = big ? 'External input' : 'Microphone', I = { section: 'master' };
  im.add(P, 0x74, 1, 'On', input, { ...I, options: ONOFF, start: 1 }); seven(0x76, 'Volume', input, { ...I, start: 100 }); seven(0x77, 'Pan', input, { ...I, centre: 64, format: pan }); im.add(P, 0x75, 1, 'Goes to', input, { ...I, options: LINE });
  seven(0x79, 'Chorus or DSP send', input, I); seven(0x78, 'Reverb send', input, I);
  if (big) { seven(0x7a, 'Noise gate threshold', input, { ...I, start: 20 }); seven(0x7b, 'Noise gate release', input, { ...I, start: 64 }); im.add(P, 0x7c, 2, 'Auto level', input, { ...I, options: list('Off', '1', '2', '3') }); seven(0x81, 'Volume', 'Audio from the card', { ...I, start: 127 }); }
  im.add(P, 0x82, 1, 'DSP', 'DSP', { ...I, options: list('In use', 'Off') });
  im.add(P, 0x83, 8, 'DSP number', 'DSP', { ...I, options: dspChoices(), dynamic: (_d, ctx) => ({ options: dspChoices(ctx) }), help: 'Tone\'s own: each tone brings its DSP' });
  im.add(P, 0x7d, 1, 'On', 'DSP output', { ...I, options: ONOFF, start: 1 }); seven(0x7e, 'Volume', 'DSP output', { ...I, start: 100 }); seven(0x7f, 'Pan', 'DSP output', { ...I, centre: 64, format: pan }); seven(0x80, 'Reverb send', 'DSP output', { ...I, start: 32 });
  for (const i of range(32)) {
    const x = { section: `p${i}`, block: i }, group = 'Part';
    im.add(P, 0x68, 1, 'On', group, { ...x, options: ONOFF, start: 1 }); im.add(P, 0x6a, 14, 'Tone number', group, { ...x, control: 'number', noRandom: true, format: (v) => String(v), help: 'The number the unit itself uses, 0 to 16383. Choose a tone on the unit and read the page to see its number' });
    seven(0x6d, 'Volume', group, { ...x, start: 100 }); seven(0x6e, 'Accompaniment volume', group, { ...x, start: 127 }); seven(0x6f, 'Pan', group, { ...x, centre: 64, format: pan });
    im.add(P, 0x73, 1, 'Goes to', 'Effects', { ...x, options: LINE }); seven(0x70, 'Chorus send', 'Effects', x); seven(0x71, 'Reverb send', 'Effects', { ...x, start: 40 });
    im.add(P, 0x6c, 7, 'Coarse tuning', 'Pitch', { ...x, centre: 64, min: -24, max: 24, format: semis }); im.add(P, 0x6b, 10, 'Fine tuning', 'Pitch', { ...x, centre: 512, format: cents });
    im.add(P, 0x72, 7, 'Bend range', 'Pitch', { ...x, max: 24, start: 2, format: (v) => `${v} semitones` }); im.add(P, 0x69, 1, 'Scale tuning', 'Pitch', { ...x, options: ONOFF, start: 1 });
  }
  im.system = [
    ['reverbType', 'Reverb', [1, 0], { options: asIs([...['Room 1', 'Room 2', 'Room 3', 'Room 4', 'Hall 1', 'Hall 2', 'Hall 3', 'Hall 4', 'Stadium 1', 'Stadium 2'].map((t, i) => [i + (reverb0 ? 0 : 1), t]), ...(reverb0 ? [[127, 'Off']] : [])]) }],
    ['reverbTime', 'Reverb time', [1, 1], { options: asIs(range(16, (i) => [8 * i, i ? i === 15 ? '15 (longest)' : String(i) : '0 (shortest)'])) }],
    ['chorusType', 'Chorus', [2, 0], { options: asIs(range(5, (i) => [i + (reverb0 ? 0 : 1), `Chorus ${i + 1}`])) }],
    ['chorusRate', 'Chorus rate', [2, 1], { options: asIs(range(128, (i) => [i, String(i)])) }],
  ].map(([key, label, u, x]) => { const p = { key, label, group: 'System effects', section: 'master', offset: im.size++, size: 1, universal: u, noRandom: true, start: NONE, ...x }; im.params.push(p); return p; });
  im.info = { 'System effects': { note: 'The unit does not send these on request. A reverb or chorus type chosen on its panel shows here.' }, Part: { envelope: false } };
  return im;
}
export const USER_DSP = 100;
export function dspChoices(ctx) {
  const three = (n) => String(n).padStart(3, '0');
  return [[0, 'Tone\'s own'], ...PRESETS.map((p, i) => [i + 1, `${three(i + 1)} ${p.name}`]), ...range(USER_DSP, (i) => { const n = ctx?.names?.dsp?.get?.(`1:${i}`); return [101 + i, `${101 + i} ${n ? String(n).trim() : 'User'}`]; })];
}
export const partName = (i) => `${i < 16 ? 'A' : 'B'}${String((i % 16) + 1).padStart(2, '0')}`, partTitle = (i) => `${partName(i)} ${i < 16 ? PARTS[i] : `MIDI ${i - 15}`}`;

// ---------------------------------------------------------------- tones
export function tone({ mod }) {
  const im = new Image(), T = CAT.tone, off = (id, label, group, x) => im.add(T, id, 7, label, group, { centre: 64, ...x });
  off(8, 'Attack time', 'Sound'); off(9, 'Release time', 'Sound'); off(0x0a, 'Cutoff', 'Sound');
  im.add(T, 0x0b, 7, 'Waveform', 'Vibrato', { options: list('Sine', 'Triangle', 'Saw', 'Square') }); off(0x0d, 'Rate', 'Vibrato'); off(0x0c, 'Depth', 'Vibrato'); off(0x0e, 'Delay', 'Vibrato');
  im.add(T, 0x10, 7, 'Volume', 'Level and pitch', { start: 127 }); off(0x11, 'Touch sense', 'Level and pitch', { start: 63 }); off(0x0f, 'Octave', 'Level and pitch', { min: -2, max: 2 });
  im.add(T, 0x12, 7, 'Reverb send', 'Sends', { start: 40 }); im.add(T, 0x13, 7, 'Chorus send', 'Sends');
  if (mod) { im.add(T, 0x1c, 1, 'Works on', 'Modulation button', { options: list('Vibrato', 'DSP') }); im.add(T, 0x1d, 7, 'Depth', 'Modulation button', { start: 64 }); }
  im.info = { Sound: { note: 'Changes of the tone\'s own values. 0 leaves them.', envelope: false } };
  return im;
}
/** bars: the highest position of a drawbar; clicks: one click setting or two. */
export function organ({ bars, clicks }) {
  const im = new Image(), T = CAT.tone;
  FEET.forEach((f, i) => im.add(T, 0x1e, bars > 3 ? 4 : 2, f, 'Drawbars', { block: i, max: bars, control: 'drawbar', start: i < 3 ? bars : 0 }));
  im.add(T, 0x1f, 2, 'Harmonic', 'Percussion', { options: list('Off', 'Second', 'Third', 'Second and third') }); im.add(T, 0x20, 7, 'Decay', 'Percussion');
  im.add(T, 0x22, 1, 'Type', 'Tone', { options: list('Normal', 'Vintage') });
  if (clicks > 1) { im.add(T, 0x23, 1, 'Key on click', 'Tone', { options: ONOFF }); im.add(T, 0x24, 1, 'Key off click', 'Tone', { options: ONOFF }); } else im.add(T, 0x21, 1, 'Click', 'Tone', { options: ONOFF });
  return im;
}

// ---------------------------------------------------------------- a DSP
const stepOf = (l, v) => [...l].reverse().find((x) => v >= x[2])[0];
const typeOf = (id) => TYPES.find((t) => t.id === id);
export const dspType = (im, d) => typeOf(stored(d, im.dsp.type));
export const setDspType = (im, d, type) => { put(d, im.dsp.type, 0, type.id); range(8).forEach((i) => put(d, im.dsp.values, i, startOf(type.values[i]))); };
/** A start of our own: levels up, choices on the first, the rest in the middle. */
const startOf = (x) => (Array.isArray(x) ? STEPS[x[1]][0][0] : /[Ll]evel/.test(x ?? '') ? 100 : 64);
const shape = (x) => (Array.isArray(x) ? { options: STEPS[x[1]].map(([v, t]) => [v, t]) } : {});
/** buttons: the buttons of the unit that move a DSP setting. */
export function dsp({ buttons }) {
  const im = new Image(), D = CAT.dsp; im.nameField = im.name(D, 0);
  const type = im.run(D, 2, 14), values = im.run(D, 3, 7, 0, 8); im.dsp = { type, values };
  im.add(D, 2, 14, 'Type', 'DSP', { at: type, start: 9, relayout: true, isType: true, options: TYPES.map((t, i) => [t.id, `${String(i + 1).padStart(2, '0')} ${t.name}`]), get: (d) => stored(d, type), set: (d, v) => { if (stored(d, type) !== v && typeOf(v)) setDspType(im, d, typeOf(v)); } });
  im.add(D, 1, 7, 'Reverb send', 'DSP', { start: 40 });
  im.add(D, 4, 1, 'Rotary switch', 'DSP', { options: ONOFF, help: 'The state of the slow / fast switch of a rotary DSP' });
  for (const i of range(8)) {
    im.add(D, 3, 7, `Value ${i + 1}`, 'Settings', { at: values, index: i, start: 64, plain: true,
      get: (d) => { const v = stored(d, values, i), x = dspType(im, d)?.values[i]; return Array.isArray(x) ? stepOf(STEPS[x[1]], v) : v; }, set: (d, v) => put(d, values, i, v),
      dynamic: (d) => { const x = dspType(im, d)?.values[i]; return x ? { hidden: false, label: Array.isArray(x) ? x[0] : x, ...shape(x) } : { hidden: true }; } });
  }
  for (const [block, group] of buttons) {
    const which = im.add(D, 5, 4, 'Moves', group, { block, relayout: true, options: list('Nothing', ...range(8, (i) => `Value ${i + 1}`)), dynamic: (d) => ({ options: [[0, 'Nothing'], ...(dspType(im, d)?.values ?? []).map((x, i) => [i + 1, Array.isArray(x) ? x[0] : x])] }) });
    for (const [id, label] of [[6, 'Value when on'], [7, 'Value when off']]) {
      const run = im.run(D, id, 7, block), x = (d) => dspType(im, d)?.values[stored(d, which.run) - 1];
      im.add(D, id, 7, label, group, { at: run, plain: true, get: (d) => { const v = stored(d, run), s = x(d); return Array.isArray(s) ? stepOf(STEPS[s[1]], v) : v; }, set: (d, v) => put(d, run, 0, v), dynamic: (d) => ({ hidden: !stored(d, which.run), ...shape(x(d)) }) });
    }
  }
  return im;
}

// ---------------------------------------------------------------- the scale
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
/** AT-3 and AT-5: the scale memory, with the switch of each note. */
export function scaleMemory() {
  const im = new Image();
  NOTES.forEach((n, i) => { im.add(CAT.scale, 0, 16, n, 'Tuning', { block: i, centre: 0x8000, min: -512, max: 511, format: cents }); im.add(CAT.scale, 1, 1, n, 'Buttons', { block: i, options: ONOFF }); });
  return im;
}
/** The other models: twelve notes in cents, both ways as one universal message (19.1.9 and its table: 81.92 steps for a cent). */
export const SCALE = { size: 12, params: NOTES.map((n, i) => ({ key: `note${i}`, label: n, group: 'Tuning', offset: i, size: 1, bias: 100, min: -99, max: 99, format: (v) => `${plus(v)} cents` })) };
export const scaleMessage = (d) => [0xf0, 0x7f, 0x7f, 8, 9, 3, 0x7f, 0x7f, ...Array.from(d).flatMap((c) => { const v = Math.max(0, Math.min(16383, Math.round(8192 + (c - 100) * 81.92))); return [v >> 7, v & 127]; }), 0xf7];
export function readScale(raw) {
  const b = Array.from(raw); if (b.length !== 33 || b[0] !== 0xf0 || b[1] !== 0x7f || b[3] !== 8 || b[4] !== 9) return null;
  if (!(b[5] | b[6] | b[7])) return null;
  return Uint8Array.from(range(12, (i) => 100 + Math.max(-99, Math.min(99, Math.round(((b[8 + 2 * i] << 7) + b[9 + 2 * i] - 8192) / 81.92)))));
}
