// The Prophet-5 / Prophet-10 Rev4's alternative tunings (global Alt Tuning 1-63), written as MIDI Tuning Standard bulk
// dumps: F0 7E <device> 08 01 <tt> <name: 16 characters> 128 x [xx yy zz] <checksum> F7 (the OB-6's form and helpers:
// oberheim-ob6-tuning.js). As the Main OS 2.1.0 takes it (its SysEx dispatcher 0x20034C1C, state "g"; run in unicorn by
// tools/sequential/check_p5r4.mjs): the device byte and the checksum are not looked at; tt 0 is ignored (tuning 0 is
// equal temperament, built in); for tt 1-64 the name and keys go into the tuning buffer (0x2003D9C8 / 0x2003D9EC), are
// written to the flash at (tt - 1 + 0x2848) * 0x200 (0x200376BC: 0x509000 on) and tt is set as global 11 (Alt Tuning),
// which loads it; the global's maximum is 63, so a tuning 64 is stored but cannot be selected (the setter puts Alt
// Tuning back to Normal). A tuning dump request (08 00) is read and ignored: the Prophet-5 never sends its tunings. The
// editor's data is the dump's payload: tt, the name, the 384 bytes (401 bytes).
// Its first pass sets the countdown 0x200542E8 to 400 after the sub-ID (0x20034B3A), and its second (0x20034B4C on) reads
// 401 bytes from the SysEx input ring 0x200717BC: key 127's last byte is what the ring held at the dump's byte 404 from
// its 7E (0 after start-up). The rest of the dump still lands in the ring and the next message only resets its indices
// (0x20033D08), so a second identical dump is stored whole: the editor sends each tuning twice (tuningMessages with
// `twice`; checked in the emulator, check_p5r4.mjs part 7).
import { COMMON_MODEL, emptyReport } from '../../core/mainlib/common.js';
import { toBase64, fromBase64 } from '../../core/mainlib/format.js';
import { tidy, hashBytes } from './translate-helpers.js';
import { TUNING_SIZE, TUNING_PARAMS as MTS_PARAMS, TUNING_LAYOUT, TUNING_PRESETS, tuningInit, tuningFrame, isTuning, decodeTuning, tuningName, setTuningName,
  keyPitch, setKeyPitch, tuningMessages, takeTuning, tuningItem } from './oberheim-ob6-tuning.js';

export { TUNING_SIZE, TUNING_LAYOUT, TUNING_PRESETS, tuningInit, tuningFrame, isTuning, decodeTuning, tuningName, setTuningName, keyPitch, setKeyPitch,
  tuningMessages, takeTuning, tuningItem };
export const TUNING_SLOTS = 63;

export const TUNING_PARAMS = [
  { key: 'slot', label: 'Slot', group: 'Slot', offset: 0, size: 1, number: 0, options: Array.from({ length: TUNING_SLOTS }, (_, i) => [i + 1, `Tuning ${i + 1}`]),
    help: 'The alternative tuning (1-63) this one replaces on the Prophet-5. Sending it also selects it as Alt Tuning.', get: (d) => d[0], set: (d, v) => { d[0] = v; } },
  ...MTS_PARAMS.slice(1),
];

// Head Library: a tuning is shared as each key's pitch in cents above C-1 (kind 'tuning')
const TFAMILY = 'seq-prophet5rev4';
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
    if (slot >= 1 && slot <= TUNING_SLOTS) d[0] = slot; // the slot is where it goes on this Prophet-5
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
