// The OB-6's 16 alternative tunings (global Alt Tuning 1-16), written as MIDI Tuning Standard bulk dumps:
// F0 7E <device> 08 01 <tt> <name: 16 characters> 128 x [xx yy zz] <checksum> F7, each key's pitch as the equal-tempered
// note xx plus (yy << 7 | zz) / 16384 of a semitone. As the OB-6 Main OS 1.8.0 takes it (the universal SysEx collector
// 0x9D0BB90C, the receiver 0x9D0BB3EC; run in unicorn by tools/sequential/check_ob6.mjs): the device byte is not
// looked at, nor the checksum; the name goes to 0x8000ACA8, the notes to 0x8000AB28 and the fractions to 0x8000ABA8;
// for tt 1-16 the tuning is written to the flash (0x9D0AACB0: tunings 1-8 at 0xFD000, 9-16 at 0xFE000, 0x200 each) and
// selected as global 14 (Alt Tuning = tt), which sends each key to the voice processor (0x9D0C37B4: words
// (0x512 + 2 key) << 16 | note and (0x513 + 2 key) << 16 | fraction); tt 0 fills the tables without storing or sending
// them, so it has no effect. A tuning dump request (08 00) is read and ignored: the OB-6 never sends its tunings. The
// editor's data is the dump's payload: tt, the name, the 384 bytes (401 bytes).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';

export const TUNING_SIZE = 1 + 16 + 3 * 128;
const NAME_AT = 1, KEYS_AT = 17, NAME_LENGTH = 16, FRACTION = 16384;
const NOTE = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (n) => `${NOTE[n % 12]}${Math.floor(n / 12) - 1}`;
/** Key k's pitch as note * 16384 + fraction. */
export const keyPitch = (d, k) => (d[KEYS_AT + 3 * k] << 14) | (d[KEYS_AT + 3 * k + 1] << 7) | d[KEYS_AT + 3 * k + 2];
export function setKeyPitch(d, k, v) {
  const x = Math.max(0, Math.min(0x1fffff, Math.round(v)));
  d[KEYS_AT + 3 * k] = x >> 14; d[KEYS_AT + 3 * k + 1] = (x >> 7) & 0x7f; d[KEYS_AT + 3 * k + 2] = x & 0x7f;
  return d;
}
const centsOf = (v) => ((v >> 14) * 100) + ((v & 0x3fff) * 100) / FRACTION;
const pitchFromCents = (c) => { const n = Math.floor(c / 100 + 1e-9); return (n << 14) + Math.round((c / 100 - n) * FRACTION); };
const pitchText = (v) => (v === 0x1fffff ? 'G9 +99.99 (no change in MTS)' : `${noteName(v >> 14)} +${(((v & 0x3fff) * 100) / FRACTION).toFixed(2)}`);
function parsePitch(text, cur) {
  const t = String(text).trim();
  const rel = /^([+-]\s*\d+(?:\.\d+)?)\s*(?:c|cents?)?$/i.exec(t); // cents from the shown note
  if (rel) return pitchFromCents((cur >> 14) * 100 + Number(rel[1].replace(/\s/g, '')));
  const m = /^([A-Ga-g])\s*([#b]?)\s*(-?\d+)\s*(?:([+-]\s*\d+(?:\.\d+)?)\s*(?:c|cents?)?)?$/.exec(t);
  if (m) {
    const n = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1].toUpperCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0) + 12 * (Number(m[3]) + 1);
    if (n < 0 || n > 127) return null;
    return pitchFromCents(n * 100 + (m[4] ? Number(m[4].replace(/\s/g, '')) : 0));
  }
  const num = /^(\d+)\s*(?:([+-]\s*\d+(?:\.\d+)?))?$/.exec(t); // a note number with cents
  if (num && Number(num[1]) <= 127) return pitchFromCents(Number(num[1]) * 100 + (num[2] ? Number(num[2].replace(/\s/g, '')) : 0));
  return null;
}
export const tuningName = (d) => String.fromCharCode(...Array.from(d.subarray(NAME_AT, NAME_AT + NAME_LENGTH), (c) => (c >= 32 && c < 127 ? c : 32))).trimEnd();
export function setTuningName(d, text) {
  const t = String(text).padEnd(NAME_LENGTH).slice(0, NAME_LENGTH);
  for (let i = 0; i < NAME_LENGTH; i++) { const c = t.charCodeAt(i); d[NAME_AT + i] = c >= 32 && c < 127 ? c : 32; }
  return d;
}
/** Equal temperament in slot 1 (each key its own note; the OB-6's Normal tuning is named "Equal Temperment"). */
export function tuningInit() {
  const d = new Uint8Array(TUNING_SIZE);
  d[0] = 1;
  setTuningName(d, 'Equal Tempered');
  for (let k = 0; k < 128; k++) setKeyPitch(d, k, k << 14);
  return d;
}
export function tuningFrame(d) {
  const body = [0x7e, 0x00, 0x08, 0x01, ...Array.from(d.subarray(0, TUNING_SIZE), (x) => x & 0x7f)];
  let x = 0;
  for (const b of body) x ^= b;
  return [0xf0, ...body, x & 0x7f, 0xf7];
}
export const isTuning = (raw) => raw?.[0] === 0xf0 && (raw[1] === 0x7e || raw[1] === 0x7f) && raw[3] === 0x08 && raw[4] === 0x01 && raw.length === 5 + TUNING_SIZE + 2 && raw[raw.length - 1] === 0xf7;
export function decodeTuning(raw) {
  const data = Uint8Array.from(raw.slice(5, 5 + TUNING_SIZE));
  return { slot: data[0], data };
}

// Sent twice: the ADSP-SC57x OSes (the Pro 3, the Prophet-5 / 10 Rev4, the Take 5; run in their emulators) collect every
// SysEx data byte into a 32 KB input ring and run their MTS receiver when a countdown set to 400 after the sub-ID runs out,
// but the receiver reads 401 (tt, the name, the 384 key bytes): the last one, key 127's fraction LSB, is what the ring held
// there (0 after start-up, else that byte of an earlier message). The rest of the dump still goes into the ring, and the
// next message only resets the ring's indices, so a second identical dump finds the first one's byte there and is stored
// whole. The OB-6, the Trigon-6 and the Prophet X take all 401 bytes: their editors send a tuning once.
/** The messages that write tuning d: its dump, twice with `twice` (for the OSes above). */
export const tuningMessages = (d, { twice = false } = {}) => (twice ? [tuningFrame(d), tuningFrame(d)] : [tuningFrame(d)]);
/** What one dump leaves on those OSes: the payload as sent, but key 127's last byte `held` (what the input ring held there). */
export function takeTuning(d, held = 0) {
  const s = Uint8Array.from(d.subarray(0, TUNING_SIZE), (x) => x & 0x7f);
  s[TUNING_SIZE - 1] = held & 0x7f;
  return s;
}
const sameMessage = (a, b) => !!a && !!b && a.length === b.length && a.every((x, k) => x === b[k]);
/** The tuning dump msgs[i] as a Branch Library item. With `twice` it sends the dump twice, and a dump right after an
 *  identical one (the editors' .syx files hold each tuning twice) is part of the item before: null. */
export function tuningItem(msgs, i, { twice = false } = {}) {
  const m = msgs[i];
  if (twice && i > 0 && sameMessage(msgs[i - 1], m)) return null;
  const t = decodeTuning(m);
  return { key: String(i), label: `Alt tuning ${t.slot}`, name: tuningName(t.data), object: 'tuning', data: t.data, msgs: twice ? [m, m] : [m] };
}

export const TUNING_PARAMS = [
  { key: 'slot', label: 'Slot', group: 'Slot', offset: 0, size: 1, number: 0, options: Array.from({ length: 16 }, (_, i) => [i + 1, `Tuning ${i + 1}`]),
    help: 'The alternative tuning (1-16) this one replaces on the OB-6. Sending it also selects it as Alt Tuning.', get: (d) => d[0], set: (d, v) => { d[0] = v; } },
  ...Array.from({ length: 128 }, (_, k) => ({
    key: `k${k}`, label: noteName(k), group: 'Alt Tuning', offset: KEYS_AT + 3 * k, size: 3, number: 0x100 + k, min: 0, max: 0x1fffff, control: 'knob', knobScale: 'raw',
    format: pitchText, parse: parsePitch,
    help: `The pitch key ${noteName(k)} (MIDI note ${k}) plays: a note and cents above it, for example "${noteName(k)} +13.69", or "+13.69" to keep the note.`,
    get: (d) => keyPitch(d, k), set: (d, v) => { setKeyPitch(d, k, v); },
  })),
];
export const TUNING_LAYOUT = [
  { group: 'Slot' },
  { group: 'Alt Tuning', wide: true, rows: Array.from({ length: 11 }, (_, o) => ({ label: `Octave ${o - 1}`, keys: TUNING_PARAMS.slice(1 + 12 * o, Math.min(129, 13 + 12 * o)).map((p) => p.key) })) },
];
/** Temperaments as cents from equal temperament, C to B (editor presets, not in the OB-6). */
const TEMPERAMENTS = [
  ['Equal', 'Equal temperament: each key its own note', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
  ['Just (C)', '5-limit just intonation on C', [0, 11.73, 3.91, 15.64, -13.69, -1.96, -9.78, 1.96, 13.69, -15.64, 17.6, -11.73]],
  ['Pythagorean (C)', 'Pure fifths from E flat to G sharp', [0, 13.69, 3.91, -5.87, 7.82, -1.96, 11.73, 1.96, 15.64, 5.87, -3.91, 9.78]],
  ['Meantone (C)', 'Quarter-comma meantone, E flat to G sharp', [0, -23.95, -6.84, 10.26, -13.69, 3.42, -20.53, -3.42, -27.37, -10.26, 6.84, -17.11]],
  ['Werckmeister III', 'Werckmeister III (1691)', [0, -9.78, -7.82, -5.87, -9.78, -1.96, -11.73, -3.91, -7.82, -11.73, -3.91, -7.82]],
];
/** A tuning from 12 offsets (cents from equal temperament per pitch class), keeping the slot. */
export function tuningFromTemperament(cents, base, name) {
  const d = Uint8Array.from(base || tuningInit());
  for (let k = 0; k < 128; k++) setKeyPitch(d, k, pitchFromCents(Math.max(0, k * 100 + cents[k % 12])));
  if (name) setTuningName(d, name);
  return d;
}
export const TUNING_PRESETS = TEMPERAMENTS.map(([label, title, cents]) => [label, title, (base) => tuningFromTemperament(cents, base, label === 'Equal' ? 'Equal Tempered' : label)]);

// Head Library: a tuning is shared as each key's pitch in cents above C-1 (kind 'tuning', as the Yamaha micro tunings
// and the Prophet-T8's temperament)
const TFAMILY = 'oberheim-ob6';
export function tuningToCommon(d) {
  const cents = Array.from({ length: 128 }, (_, k) => Math.round(centsOf(keyPitch(d, k)) * 100) / 100);
  return { model: COMMON_MODEL, kind: 'tuning', name: tuningName(d), cents, extra: { family: TFAMILY, model: TFAMILY, tuning: toBase64(d.subarray(0, TUNING_SIZE)), match: hashBytes(d.subarray(0, TUNING_SIZE)) } };
}
export function tuningFromCommon(c, base) {
  const r = emptyReport();
  const d = Uint8Array.from(base || tuningInit());
  if (c?.extra?.family === TFAMILY && c.extra.tuning) {
    const slot = d[0];
    d.set(fromBase64(c.extra.tuning).subarray(0, TUNING_SIZE));
    if (slot >= 1 && slot <= 16) d[0] = slot; // the slot is where it goes on this OB-6
    r.mapped.push('the whole tuning (same family)');
    return { data: d, report: r };
  }
  if (c?.name) setTuningName(d, c.name);
  if (Array.isArray(c?.cents) && c.cents.length) {
    for (let k = 0; k < 128; k++) {
      const v = Number.isFinite(c.cents[k]) ? c.cents[k] : k * 100;
      setKeyPitch(d, k, pitchFromCents(Math.max(0, Math.min(12799.99, v))));
    }
    r.mapped.push('each key\'s pitch (to 1/16384 of a semitone)');
    if (c.cents.length < 128) r.approximated.push(`keys ${c.cents.length}-127 in equal temperament`);
    return { data: d, report: tidy(r) };
  }
  r.dropped.push('no tuning in the source: equal temperament');
  for (let k = 0; k < 128; k++) setKeyPitch(d, k, k << 14);
  return { data: d, report: r };
}
