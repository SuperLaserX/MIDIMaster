// Roland Atelier AT-300 against its own OS (tests/helpers/atelier-emu.js). Skipped without the OS files or tools/. About five minutes.
import def, { _test as T } from '../js/devices/defs/roland-at300.js';
import { EFFECTS, MIDI_TONES } from '../js/devices/defs/roland-at300-data.js';
import { atelierTests } from './helpers/atelier-emu.js';

await atelierTests({
  file: 'at300.mjs', def, T, EFFECTS, MIDI_TONES, named: 15,
  at: { PART: 0x0c5233ee, SYS: { 0: 0x0c52348c, 4: 0x0c52348e, 5: 0x0c52348f, 6: 0x0c523490 }, RESERVE: 0x0c52340c, FX: 0x0c52341c, DRUM_MAPS: [0x0c51f1fc, 0x0c51f708], EFFECT: 0x0c523430, NAMES: [0x0c3468ec, 0x0c348f9c] },
});
