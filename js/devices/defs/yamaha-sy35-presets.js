// The SY35's 64 preset voices and 16 preset multis. The SY35 never sends them (AE is empty while one plays, VM is the
// internal memory), so the editor holds what it needs of them, or takes them from the user's own ROMs.
import * as B from './yamaha-sy35-bulk.js';
import { findRecords, firmwarePresets, unpackDiffs } from './firmware-presets.js';

const STEPS = 50, VECTORS = [0x7e, 0x114], END = 0xfe; // a step: time (FEh repeat, FFh end), X, Y
/** The memory without what nothing plays: vector steps after a vector's end as in the initial voice, check bytes set again. */
export function needed(bytes, init) {
  const mem = Uint8Array.from(bytes);
  for (let i = 0; i < 64; i++) {
    const d = mem.subarray(i * B.VOICE_SIZE, (i + 1) * B.VOICE_SIZE);
    for (const at of VECTORS) {
      let n = 0; while (n < STEPS && d[at + 3 * n] < END) n++;
      if (n < STEPS - 1) d.set(init.subarray(at + 3 * (n + 1), at + 3 * STEPS), at + 3 * (n + 1));
    }
    d.set(B.checked(d));
  }
  for (let i = 0; i < 16; i++) { const d = mem.subarray(B.multiAt(i), B.multiAt(i + 1)); d.set(B.checked(d)); }
  return mem;
}
const hex = (s) => Uint8Array.from(s.match(/../g), (x) => parseInt(x, 16));
/** The presets of a set of tables (yamaha-sy35-fw.js). */
export function sy35Presets({ PRESETS, INIT_VOICE }) {
  const shipped = () => {
    const mem = new Uint8Array(B.MEMORY_SIZE);
    mem.set(unpackDiffs(PRESETS.voices.diffs, 64, hex(PRESETS.voices.base)));
    mem.set(unpackDiffs(PRESETS.multis.diffs, 16, hex(PRESETS.multis.base)), B.multiAt(0));
    return mem;
  };
  return firmwarePresets({
    id: 'yamaha-sy35', unit: 'SY35', what: 'preset voices and multis', file: 'its program ROM IC6 (XL401A0, 256 KB)', size: B.MEMORY_SIZE, shipped,
    find: (b) => {
      const own = shipped(), at = findRecords(b, Array.from({ length: 8 }, (_, i) => B.voiceIn(own, i).slice(2, 10)), B.VOICE_SIZE, 2);
      return at < 0 || at + B.MEMORY_SIZE > b.length ? null : b.slice(at, at + B.MEMORY_SIZE);
    },
    needed: (w) => needed(w, hex(INIT_VOICE)),
  });
}
