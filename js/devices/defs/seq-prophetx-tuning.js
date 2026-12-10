// The Prophet X / XL's 64 alternative tunings (global Alt. Tunings 2-65, the program's Scale 2-65), written and sent as
// MIDI Tuning Standard bulk dumps: F0 7E <device> 08 01 <tt> <name: 16 characters> 128 x [xx yy zz] <checksum> F7 (the
// OB-6's form and helpers: oberheim-ob6-tuning.js). As its Main OS 2.2.2 does it (run in unicorn by
// tools/sequential/px_emu.py, check_prophetx.mjs; docs/devices/seq-prophetx.md "Alternative tunings"):
//   - taken (0x9D078694, state 0x67 in 0x9D07814C): 7E or 7F, the device byte not read; sub-ID 01 waits for 402 bytes
//     (tt, the name, the 384 key bytes and the checksum, which is not read: no byte is lost); 08 00 (a dump request) is
//     read and not answered. tt 0 is ignored. The name goes into the global tuning buffer up to its first NUL (0x9D07D8C0:
//     a strncpy, the rest 0), the keys as note & 0x7F and a 14-bit fraction (0x9D07D920); tt 1-64 is written to the flash
//     (0x9D042860: tunings 1-8 at 0x5F2000 + 0x200 (tt - 1), 9-16 0x5F3000, 17-24 0x5F7000, 25-32 0x5F8000, 33-40 0x5F9000,
//     41-48 0x5FA000, 49-56 0x5FB000, 57-64 0x5FC000; the name, then the keys as sent) and selected: global 25 (Alt.
//     Tunings) = tt through the global setter 0x9D04C860, which loads it back from the flash (0x9D040D14) and sends each
//     key to the audio processor for every layer whose Scale is Use Global (0x9D07D624). A tt over 64 is not stored, and
//     the setter puts Alt. Tunings back to its default (equal temperament);
//   - sent (0x9D074AF0, from the Global menu only: no MIDI request makes it): F0 7E 01 08 01 tt <name> <keys> 00 F7
//     (device 01, checksum 0), from the global tuning buffer. Send One Scale: the tuning Alt. Tunings selects (none for
//     equal temperament), or with layer A's Scale set to a tuning the buffer under that Scale's number (the buffer holds the
//     global tuning: an OS slip); Send All Scales: tunings 1-64 from the flash, then Alt. Tunings reloaded.
// The tunings are in the flash, not in the OS update (only "Equal Temperment", tuning 1, is built in): the Prophet X ships
// with the 64 of Sequential's Alternate_Tunings_1-64.syx (TUNING_NAMES). The editor's data is the dump's payload: tt, the
// name, the 384 bytes (401 bytes).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { TUNING_SIZE, TUNING_PARAMS as MTS_PARAMS, TUNING_LAYOUT, TUNING_PRESETS, tuningInit, tuningFrame, isTuning, decodeTuning, tuningName, setTuningName,
  keyPitch, setKeyPitch } from './oberheim-ob6-tuning.js';
import { TUNING_NAMES, EQUAL } from './seq-prophetx-data.js';

export { TUNING_SIZE, TUNING_LAYOUT, TUNING_PRESETS, tuningInit, tuningFrame, isTuning, decodeTuning, tuningName, setTuningName, keyPitch, setKeyPitch, TUNING_NAMES, EQUAL };
export const TUNING_SLOTS = 64;
const NAME_AT = 1, NAME_LENGTH = 16;
/** Tuning tt (1-64) as the Prophet X lists it: one higher, with the name of the tuning it ships with there. */
export const tuningLabel = (tt) => `${tt + 1}. ${TUNING_NAMES[tt - 1] ?? ''}`.trimEnd();

export const TUNING_PARAMS = [
  { key: 'slot', label: 'Slot', group: 'Slot', offset: 0, size: 1, number: 0, options: Array.from({ length: TUNING_SLOTS }, (_, i) => [i + 1, tuningLabel(i + 1)]),
    help: 'The alternative tuning this one replaces, as Global > Alt. Tunings lists it (1 is Equal Temperment). The names are those the Prophet X ships with. Sending it also selects it in Alt. Tunings.',
    get: (d) => d[0], set: (d, v) => { d[0] = v; } },
  ...MTS_PARAMS.slice(1),
];

/** The MIDI Tuning Standard dump request (F0 7E 7F 08 00 tt F7): the Prophet X reads it and sends nothing (its tunings come
 *  only from Global > Send One Scale / Send All Scales). */
export const tuningRequest = (tt = 0) => [0xf0, 0x7e, 0x7f, 0x08, 0x00, tt & 0x7f, 0xf7];
export const isTuningRequest = (raw) => raw?.[0] === 0xf0 && (raw[1] === 0x7e || raw[1] === 0x7f) && raw[3] === 0x08 && raw[4] === 0x00 && raw[raw.length - 1] === 0xf7;

/** A tuning dump as the Prophet X keeps it: null when it keeps none (tt 0 ignored; tt over 64 not stored: Alt. Tunings
 *  goes back to equal temperament); else the payload with the name up to its first NUL (the rest 0) and every key byte
 *  7-bit, which is what its flash holds and what Send One Scale / Send All Scales send back. */
export function storedTuning(d) {
  const tt = d[0];
  if (tt < 1 || tt > TUNING_SLOTS) return null;
  const s = Uint8Array.from(d.subarray(0, TUNING_SIZE), (x) => x & 0x7f);
  const z = s.subarray(NAME_AT, NAME_AT + NAME_LENGTH).indexOf(0);
  if (z >= 0) s.fill(0, NAME_AT + z, NAME_AT + NAME_LENGTH);
  return s;
}
/** What the Prophet X sends for a tuning it keeps (0x9D074AF0): device 01, checksum 0. */
export const sentFrame = (d) => [0xf0, 0x7e, 0x01, 0x08, 0x01, ...Array.from(d.subarray(0, TUNING_SIZE), (x) => x & 0x7f), 0x00, 0xf7];

// Head Library: a tuning is shared as each key's pitch in cents above C-1 (kind 'tuning')
const TFAMILY = 'seq-prophetx-tuning';
const FRACTION = 16384;
const centsOf = (v) => ((v >> 14) * 100) + ((v & 0x3fff) * 100) / FRACTION;
const pitchFromCents = (c) => { const n = Math.floor(c / 100 + 1e-9); return (n << 14) + Math.round((c / 100 - n) * FRACTION); };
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
    if (base && slot >= 1 && slot <= TUNING_SLOTS) d[0] = slot; // the slot is where it goes on this Prophet X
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
