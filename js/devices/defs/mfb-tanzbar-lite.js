// MFB Tanzbär Lite (2015, program 1.3a): analog drum machine with 11 sounds and 64 patterns. mfb-tanz-def.js has the editor, docs/devices/mfb-tanzbar-lite.md the facts.
import { MODELS } from './mfb-tanz-data.js';
import { tanz, setup } from './mfb-tanz-def.js';

const { def, T } = tanz(MODELS.lite);
export default {
  ...def,
  coverage: 'Edits the sounds live, and all of its 64 patterns with the sounds, flams and LFOs of every step. The unit sends its patterns only from its panel; the editor stores them directly.',
  unitSetup: setup(MODELS.lite),
  midiNotes: [
    'Factory notes, channel 1: 36 BD, 37 SD, 38 RS, 39 CP, 40 TT, 41 CO, 42 CB, 43 CL, 44 CY. The hi-hats have no note until MIDI learn.',
    'Accent 1 is the lowest loudness: softer notes play as loud as it.',
    'Program change 0 to 63 selects a pattern, on every channel. A new pattern starts when the one that plays ends.',
    'The volume of the rimshot is a setting of the unit (Snd + RS + Step) and has no MIDI message.',
  ],
};
export const _test = T;
