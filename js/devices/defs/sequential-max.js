// Sequential Circuits MAX (1984): the Six-Trak's voice with a few panel switches and no programming controls (edited
// over MIDI), 100 programs (00-79 ROM presets, 80-99 user programs), the Six-Trak's sequencer in its own RAM
// (MAX_SEQUENCES in sequential-six-trak.js: the Sequences page). The program, its 36 parameters, the
// CCs and the parameter enable are the Six-Trak's (sequential-six-trak.js); the MAX sends product 08 where the
// Six-Trak sends 05 and stores only 80-99 (its receiver at 0x0ED6: pp - 0x50 < 20). From the MAX 5 ROM
// (z:/firmwares/Sequential/Sequential Circuits MAX (5).zip, a Z80 image; re/sequential/max): the same parameter map (0x38BE) and
// widths (0x38E4), ROM presets at 0x2BAA, user programs at 0x4480; docs/devices/sequential-max.md.
import { trakDefinition, MODELS } from './sequential-six-trak.js';

export default trakDefinition(MODELS.max);
