// MFB Tanzmaus (2015, program 1.63): analog drum machine with two sample sounds and 64 patterns. mfb-tanz-def.js has the editor, mfb-tanz-samples.js the
// samples, docs/devices/mfb-tanzmaus.md the facts.
import { MODELS } from './mfb-tanz-data.js';
import { tanz, setup } from './mfb-tanz-def.js';
import { sampleAction } from './mfb-tanz-samples.js';

const { def, T } = tanz(MODELS.maus);
T.sounds.actions.push(sampleAction(MODELS.maus));
export default {
  ...def,
  coverage: 'Edits the sounds live, and all of its 64 patterns with the sounds, flams and LFOs of every step. Sends WAV files into its 32 sample places. The unit sends its patterns only from its panel; the editor stores them directly.',
  unitSetup: setup(MODELS.maus),
  credits: { text: 'The TANZMAUS Sample Tool by MFB (GPL) served to check the messages of the samples. No code was copied. Thanks to its makers.' },
  midiNotes: [
    'Factory notes, channel 1: 36 BD, 37 SD, 38 RS, 39 CP, 40 TT, 41 SP1, 42 its ALT, 43 SP2, 44 its ALT.',
    'Accent 1 is the lowest loudness: softer notes play as loud as it.',
    'Program change 0 to 63 selects a pattern, on the channel of the bass drum. A new pattern starts when the one that plays ends.',
    'The BD Decay knob sends CC 5, the number of Noise decay (a fault of program 1.63). It takes CC 64.',
  ],
};
export const _test = T;
