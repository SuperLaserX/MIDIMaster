// Alesis Micron (2004, 8-voice analog modelling synthesizer, OS 1.10): alesis-micron-common.js, which the Akai Miniak shares.
import { micronDef } from './alesis-micron-common.js';

const { def, _test } = micronDef({
  unit: 'micron', id: 'alesis-micron', title: 'Micron', setup: ['Setup', 'Setups'], pattern: ['Pattern', 'Patterns'], wheels: ['M1 slider', 'M2 slider'],
  last: { 1: 765, 2: 208, 3: 244, 4: 299 },
  coverage: 'Edits every setting of the Micron\'s programs, live: oscillators, FM, sync, filters, mixer, drive, envelopes, LFOs, sample and hold, modulation, tracking generator, both effects, category and the knobs x, y, z. Setups, patterns (with their notes) and rhythms are edited here and stored on the unit. The settings of the unit itself can only be made on its panel.',
  unitSetup: [
    { name: 'Protect', value: 'off (can store)', where: 'Config button, then the knob', need: 'Store.', more: 'With "on (no storing)" the unit takes nothing that is stored.' },
    { name: 'Pgm change', value: 'on', where: 'Config button, then the knob', need: 'Edit and Play of programs.', more: 'The editor chooses a program by bank select and program change, in program mode.' },
    { name: 'Channel', value: 'as in the editor', where: 'Config button, then the knob', need: 'program changes that play at once.' },
  ],
  notes: [
    'Programs play on the unit\'s channel. In a setup with "Setup mode: multi-channel" part A is on that channel, part B on the next, and so on.',
    'Program 128 h + l is chosen by CC 0 value 0, CC 32 value h, program change l.',
    'Every program setting has an NRPN number: its place in the unit\'s list. The unit sends the same for its knobs.',
    'CC 1 M1 slider, pitch wheel, CC 64 sustain pedal, aftertouch.',
  ],
});
export default def;
export { _test };
