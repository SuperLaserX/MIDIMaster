// The SuperNova / Nova family's preset arpeggio patterns (Arp M 011-127, Arp P 000-127): the same tables in every OS of the
// SuperNova II, Nova II, SuperNova and Nova, which do not send them. The editors hold them as differences from an empty
// pattern (novation-supernova2-arp.js), or take them from the user's own OS update or EPROM.
import { findBytes, firmwarePresets, unpackDiffs } from './firmware-presets.js';
import { MONO_RECORDS, POLY_RECORDS } from './novation-supernova2-arp.js';

const RECORD = 130, MONO = 117, POLY = 128;
/** A pattern without steps: mono (highest note, No of steps, then 64 x first held note, nothing), poly (No of steps, 0, zeros). */
export const emptyRecord = (mono) => { const r = new Uint8Array(RECORD); if (mono) { r[0] = 4; r[1] = 16; for (let s = 0; s < 64; s++) r[2 + 2 * s] = 1; } else r[0] = 16; return r; };
const shipped = () => Uint8Array.from([...unpackDiffs(MONO_RECORDS, MONO, emptyRecord(true)), ...unpackDiffs(POLY_RECORDS, POLY, emptyRecord(false))]);

const HEAD = [0x00, 0x20, 0x29, 0x01];
/** The image of a Novation OS update (.mid): packets of groups, 8 14-bit words for 7 words of 16 bits (tools/novation/os_mid.py). Null: not one. */
function osImage(b) {
  const out = [];
  let length = 0;
  for (let i = findBytes(b, Uint8Array.from(HEAD)); i >= 0; i = findBytes(b, Uint8Array.from(HEAD), i + 1)) {
    if (b[i + 5] !== 0x7f) continue;
    let p = i + 10; // after the type and 00 v1 v2
    const w = () => { const v = b[p] | (b[p + 1] << 7); p += 2; return v; };
    if (b[i + 6] === 0x7f) { w(); w(); length = w() + w() * 16384 + (b[p] & 15) * 2 ** 28; continue; }
    if (b[i + 6] !== 0x7e || !length) continue;
    w(); w();
    for (let groups = w(); groups > 0; groups--) {
      let carry = w();
      for (let k = 0; k < 7; k++) { const x = w() << (14 - 2 * k), v = (x | carry) & 0xffff; out.push(v >> 8, v & 255); carry = x >>> 16; }
    }
  }
  return length && out.length >= length ? Uint8Array.from(out.slice(0, length)) : null;
}
export const firmware = firmwarePresets({
  id: 'novation-supernova', unit: 'SuperNova or Nova', what: 'preset arpeggio patterns', file: 'its OS update (the .zip Novation offered) or an EPROM image', size: RECORD * (MONO + POLY), shipped,
  join: (files) => { for (const f of files) if (f.bytes[0] === 0x4d) { const image = osImage(f.bytes); if (image) return image; } return null; },
  find: (b) => {
    const own = shipped(), mono = findBytes(b, own.subarray(0, 2 * RECORD)), poly = findBytes(b, own.subarray(MONO * RECORD, (MONO + 2) * RECORD));
    if (mono < 0 || poly < 0 || poly + POLY * RECORD > b.length) return null;
    return Uint8Array.from([...b.subarray(mono, mono + MONO * RECORD), ...b.subarray(poly, poly + POLY * RECORD)]);
  },
});
/** The record of Arp M n (null: 000-010, which have none) or Arp P n. */
export const patternRecord = (mono, n) => { const i = mono ? n - 11 : MONO + n; return mono && n < 11 ? null : firmware.tables().subarray(i * RECORD, (i + 1) * RECORD); };
