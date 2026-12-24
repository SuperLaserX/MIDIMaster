// Akai Miniak (2009, 8-voice analog modelling synthesizer with vocoder): the Alesis Micron's OS with a few other words, and its
// messages (alesis-micron-common.js). A setup is called a multi here, a pattern a sequence.
import { micronDef } from './alesis-micron-common.js';

const { def, _test } = micronDef({
  unit: 'miniak', id: 'akai-miniak', title: 'Miniak', setup: ['Multi', 'Multis'], pattern: ['Sequence', 'Sequences'], wheels: ['M1 wheel', 'M2 wheel'],
  last: { 1: 690, 2: 159, 3: 328, 4: 321 },
  coverage: 'Edits every setting of the Miniak\'s programs, live: oscillators, FM, sync, filters, mixer, drive, envelopes, LFOs, sample and hold, modulation, tracking generator, both effects with the vocoder, category and the knobs x, y, z. Multis, sequences (with their notes) and rhythms are edited here and stored on the unit. The settings of the unit itself can only be made on its panel.',
  unitSetup: [
    { name: 'Protect', value: 'off (can store)', where: 'the unit\'s global settings', need: 'Store.', more: 'With "on (no storing)" the unit takes nothing that is stored.' },
    { name: 'Pgm change', value: 'on', where: 'the unit\'s global settings', need: 'Edit and Play of programs.', more: 'The editor chooses a program by bank select and program change, in program mode.' },
    { name: 'Channel', value: 'as in the editor', where: 'the unit\'s global settings', need: 'program changes that play at once.' },
  ],
  notes: [
    'Programs play on the unit\'s channel. In a multi with a channel for each part, part A is on that channel, part B on the next, and so on.',
    'Program 128 h + l is chosen by CC 0 value 0, CC 32 value h, program change l.',
    'Every program setting has an NRPN number: its place in the unit\'s list. The unit sends the same for its knobs.',
    'CC 1 M1 wheel, pitch wheel, CC 64 sustain pedal, aftertouch.',
  ],
});
export default def;
export { _test };
