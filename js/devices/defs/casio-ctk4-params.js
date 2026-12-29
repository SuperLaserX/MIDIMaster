// Casio CTK-4000 and CTK-4200 families: the settings of the mixer and of a user scale, from the MIDI Implementations (part V). The documents
// do not say how the unit's memory is laid out: a page's data is an image of our own (casio-image.js; docs/devices/casio-ctk-4000.md).
import { X } from './casio-ctk4-codec.js';
import { imageKit, placeOf, put, stored } from './casio-image.js';
import { universal } from './casio-ctk-params.js';

export { X, put, stored, placeOf, universal };
export const CAT = { system: 0x00, patch: 0x02, tone: 0x03, drum: 0x06, instrument: 0x0d, wave: 0x0e, waveData: 0x0f, scale: 0x12, song: 0x20, sequence: 0x21, registration: 0x22, lesson: 0x23, rhythm: 0x24 };

const range = (n, f = (i) => i) => Array.from({ length: n }, (_, i) => f(i)), list = (...names) => names.map((l, i) => [i, l]), plus = (v) => `${v > 0 ? '+' : ''}${v}`;
const ONOFF = list('Off', 'On'), pan = (v) => (v === 0 ? 'Center' : v < 0 ? `L${-v}` : `R${v}`), cents = (half) => (v) => `${plus(Math.round((v * 1000) / half) / 10)} cents`, semis = (v) => `${plus(v)} semitones`;
// 7 bits: -100 to +99 over 128 values (table 33.4), whole numbers as the document writes them
const cents7 = (v) => `${plus(v < 0 ? Math.round((v * 100) / 64) : Math.round((v * 99) / 63))} cents`;

const { Image, ...kit } = imageKit(X, () => 16);
export const { writeRuns, askAll, writeOne, take, reader } = kit;

/** Settings with universal messages of their own; the unit answers no question about them. NONE: not chosen here, never sent. */
const NONE = 255, asIs = (l) => [[NONE, 'As on the unit'], ...l];
const PARTS = ['Main keyboard', 'Layer', 'Split', 'Harmonize', 'Sampled phrase', 'Guide sound', 'Guide voice', 'Metronome', 'Percussion', 'Drums', 'Bass', 'Chord 1', 'Chord 2', 'Chord 3', 'Chord 4', 'Chord 5'];
export const partName = (i) => `${i < 16 ? 'A' : 'B'}${String((i % 16) + 1).padStart(2, '0')}`, partTitle = (i) => `${partName(i)} ${i < 16 ? PARTS[i] : `MIDI ${i - 15}`}`;

/** fineBits: the bits of the master tuning (7 or 10). */
export function mixer({ fineBits }) {
  const im = new Image(), P = CAT.patch, M = { section: 'master' }, seven = (id, label, group, x) => im.add(P, id, 7, label, group, x);
  seven(2, 'Volume', 'Master', { ...M, start: 127 });
  im.add(P, 0, fineBits, 'Tuning', 'Tuning', { ...M, centre: 2 ** (fineBits - 1), format: fineBits === 7 ? cents7 : cents(512) }); seven(1, 'Transpose', 'Tuning', { ...M, centre: 64, min: -24, max: 24, format: semis });
  for (const i of range(32)) {
    const x = { section: `p${i}`, block: i }, group = 'Part';
    im.add(P, 0x68, 1, 'On', group, { ...x, options: ONOFF, start: 1 }); im.add(P, 0x6a, 14, 'Tone number', group, { ...x, control: 'number', noRandom: true, format: (v) => String(v), help: 'The number the unit itself uses, 0 to 16383. Choose a tone on the unit and read the page to see its number' });
    seven(0x6d, 'Volume', group, { ...x, start: 100 }); seven(0x6e, 'Accompaniment volume', group, { ...x, start: 127 }); seven(0x6f, 'Pan', group, { ...x, centre: 64, format: pan });
    seven(0x70, 'Chorus send', 'Effects', x); seven(0x71, 'Reverb send', 'Effects', { ...x, start: 40 });
    seven(0x6c, 'Coarse tuning', 'Pitch', { ...x, centre: 64, min: -24, max: 24, format: semis }); seven(0x6b, 'Fine tuning', 'Pitch', { ...x, centre: 64, format: cents7 });
    im.add(P, 0x72, 7, 'Bend range', 'Pitch', { ...x, max: 24, start: 2, format: (v) => `${v} semitones` }); im.add(P, 0x69, 1, 'Scale tuning', 'Pitch', { ...x, options: ONOFF, start: 1 });
  }
  im.system = [
    ['reverbTime', 'Reverb time', [1, 1], asIs(range(11, (i) => [12 * i, i ? String(i) : 'Off']))],
    ['chorusType', 'Chorus', [2, 0], asIs(range(5, (i) => [i, `Chorus ${i + 1}`]))],
    ['chorusRate', 'Chorus rate', [2, 1], asIs(range(128, (i) => [i, String(i)]))],
  ].map(([key, label, u, options]) => { const p = { key, label, group: 'System effects', section: 'master', offset: im.size++, size: 1, universal: u, options, noRandom: true, start: NONE }; im.params.push(p); return p; });
  im.info = { 'System effects': { note: 'The unit does not send these on request. A reverb time or chorus chosen on its panel shows here.' }, Part: { envelope: false } };
  return im;
}
/** A universal message (the unit sends some when its panel changes such a setting): true when it belongs in the mixer. */
export function takeUniversal(im, d, raw) {
  const b = Array.from(raw); if (b[0] !== 0xf0 || b[1] !== 0x7f || b[3] !== 4) return false;
  if (b[4] === 5 && b.length === 13) {
    const p = im.system.find((q) => q.universal[0] === b[9] && q.universal[1] === b[10]); if (!p) return false;
    d[p.offset] = p.key === 'reverbTime' ? 12 * Math.min(10, Math.floor(b[11] / 12)) : p.key === 'chorusType' ? Math.min(4, b[11]) : b[11]; return true;
  }
  if (b.length !== 8 || ![1, 3, 4].includes(b[4])) return false;
  const r = im.byPlace.get(placeOf(CAT.patch, { 1: 2, 3: 0, 4: 1 }[b[4]])); put(d, r, 0, r.bits === 10 ? ((b[6] << 7) | b[5]) >> 4 : b[6]); return true;
}

// ---------------------------------------------------------------- the four user scales, which are places in the unit's memory
/** Not as signed numbers: those would pass for cents, and Scala files would be read as such. */
const steps = (v) => (v ? `${Math.abs(v)} ${v > 0 ? 'higher' : 'lower'}` : '0');
/** What is typed: "-12", "+12", "12 lower"; null: no number. */
const signed = (t) => { const m = /^\s*([+-]?)\s*(\d+)\s*(higher|lower)?\s*$/i.exec(String(t).replace(/[−–]/g, '-')); return m ? Math.max(-128, Math.min(127, (m[1] === '-' || /lower/i.test(m[3] ?? '') ? -1 : 1) * Number(m[2]))) : null; };
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
export const SCALES = { first: 3, count: 4 };
export function scale() {
  const im = new Image(), run = im.run(CAT.scale, 0, 8, 0, 12);
  NOTES.forEach((n, i) => im.add(CAT.scale, 0, 8, n, 'Notes', { at: run, index: i, centre: 128, format: steps, parse: signed }));
  im.add(CAT.scale, 1, 1, 'A key', 'Mode', { options: list('Relative', 'Absolute'), help: 'The document names this "A Key Mode" and does not say more' });
  im.info = { Notes: { note: 'How far each note is from equal tuning. Casio does not give the unit of the numbers.' } };
  return im;
}
/** User scale i (0 to 3), as messages that write it in the unit's memory. */
export const writeScale = (im, i, d) => im.runs.map((r) => X.setParam({ cat: r.cat, number: SCALES.first + i, param: r.param }, range(r.count, (k) => stored(d, r, k)), r.bits));
