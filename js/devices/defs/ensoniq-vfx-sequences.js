// The sequencer memory of the Ensoniq SD-1 (OS 4.10 from its disk) and the VFX-SD (OS 2.10 from its own), as they dump it: the same
// but for a few controllers and the size, 299008 bytes, or 102400 in a VFX-SD without the memory expansion. The format is
// in ensoniq-places.js; read from the maker's own demo sequences and checked in the emulator (docs/devices/ensoniq-vfx.md).
// A header's own part: 160-182 what follows the tracks (160 the selected track, 172 the effect, packed as in a preset),
// 183 the length of its data (3 bytes), 186-187 the software that made it.
import * as places from './ensoniq-places.js';
import { packedField, presetEffect, setPresetEffect, hangs, safeEffect, NONE } from './ensoniq-vfx-params.js';

export * from './ensoniq-places.js';
const { TRACKS_AT } = places;
/** As the programs: the bank and one of the six soft buttons, from 1. */
export const placeLabel = (n) => `${Math.floor(n / 6)}-${(n % 6) + 1}`;
export const HEADER_SELECTED = 160, HEADER_EFFECT = 169, MADE_BY = 186;
export const { HEADER, splitMemory, joinMemory, memorySize, placeSize, placeBytes, splitPlace } = places.sequencer({
  FRONT: 0, HEADER: 188, TAIL: 21, whole: true, marks: [21, 0xffffd1e0], setLength(h, n) { h[183] = n >> 16; h[184] = n >> 8; h[185] = n; },
});

// the controller events, as the unit sends them when it plays (XCtrl: the number of its MASTER page); B0 the bend's high byte (40h: none)
const CONTROLS = { 0xb0: 'Pitch bend', 0xb1: 'Mod wheel', 0xb2: 'Patch select', 0xb3: 'XCtrl', 0xb4: 'Foot', 0xb5: 'Volume pedal', 0xb6: 'Sustain', 0xb7: 'Sostenuto', 0xb8: 'Timbre', 0xb9: 'Release', 0xba: 'Pressure' };
const CC = { 0xb1: 1, 0xb2: 70, 0xb4: 4, 0xb5: 7, 0xb6: 64, 0xb7: 66, 0xb8: 71, 0xb9: 72 };
export const PRESSURE = 0xba;
const RPN = [['RPN LSB', 100], ['RPN MSB', 101], ['Data entry', 6]];
/** From BBh on the units differ: the SD-1 has two more in front of the VFX-SD's three. */
const more = (M) => (M.member ? [['Bank select', 0], ['Pan', 10], ...RPN] : RPN).map((x, i) => [0xbb + i, ...x]);
/** This module with the controllers of one model. */
export function forModel(M) {
  const names = { ...CONTROLS, ...Object.fromEntries(more(M).map(([t, name]) => [t, name])) };
  return { ...places, placeLabel, HEADER, splitMemory, joinMemory, memorySize, placeSize, placeBytes, splitPlace, PRESSURE,
    CONTROL_CC: { ...CC, ...Object.fromEntries(more(M).map(([t, , cc]) => [t, cc])) }, controlName: (type) => names[type] ?? `Event ${type.toString(16).toUpperCase()}h` };
}

/** A place that a VFX-SD can take: { data, header }, the same object when nothing had to change. An effect setting that hangs it (as
 * in programs) is lowered; sounds it has not (it shows -UNDEFINED-; 239 can stop it) become not used; of an SD-1's sequence, bank select
 * and pan become a wait of their step, and the RPN events take the VFX-SD's numbers. */
export function forVfxsd(M, x) {
  const header = Uint8Array.from(x.header), sound = packedField(TRACKS_AT), effect = presetEffect(header, HEADER_EFFECT);
  let changed = false, data = x.data;
  if (hangs(M, effect, 0)) { setPresetEffect(header, safeEffect(M, effect, 0), HEADER_EFFECT); changed = true; }
  for (let t = 0; t < places.TRACKS; t++) { const f = sound(t, 'program'), n = f.get(header); if (n >= M.programs && n !== NONE) { f.set(header, NONE); changed = true; } }
  if (header[MADE_BY] >= 3) {
    data = Uint8Array.from(data); header[MADE_BY] = M.madeBy[0]; header[MADE_BY + 1] = M.madeBy[1]; changed = true;
    places.eachEvent(data, (i, type) => {
      if (type === 0xbb || type === 0xbc) data.set([0x80, 0xe6, 0, data[i] & 0x7f], i); else if (type >= 0xbd && type <= 0xbf) data[i + 1] = type - 2;
    });
  }
  return changed ? { data, header } : x;
}
