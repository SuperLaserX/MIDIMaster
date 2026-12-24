// Boss DS-330 Dr. Synth. Everything was read from its ROM (C1.00 R1.00) and checked by running that ROM's own message handler
// and display routines (tools/boss/ds330_machine.mjs, tests/boss-ds330-emu.test.js). The editor itself: boss-dr-synth.js.
// Notes: docs/devices/boss-ds330.md.
import * as data from './boss-ds330-data.js';
import { drSynth } from './boss-dr-synth.js';

export { toneNo, TONE_BYTES, TONE_SIZE, DRUM_SIZE, SETUP_SIZE, SETTINGS_AT } from './boss-dr-synth.js';
export const DR = drSynth({
  id: 'boss-ds330', name: 'DS-330', data, ident: 'GS Standard  VER=1.20MA1.10',
  applyTone: true, // from the SC-33, whose OS has the same tone code; it could not be tried here (no CPU ROM), and does no harm
  noAnswer: 'No answer. The DS-330 sends this in Single mode, probably only with its Bulk Load page on the display.',
  singleNote: 'For Single mode, best with the Bulk Load page on the display.',
  coverage: 'Edits every setting the DS-330 keeps: the 128 tones of Single mode with their LOW and SUB tones, the drum set, the program map, and in Multi mode (GS) the 16 parts, both drum maps, reverb, chorus and master settings. Checked with its own OS in an emulator, not on hardware.',
  unitSetup: [
    { name: 'Mode', value: 'SINGLE Mode', where: 'Mode page', need: 'the Tones, Drum set and Set-up pages.' },
    { name: 'Page', value: 'Bulk Load', where: 'The Bulk Load page, in SINGLE Mode', need: 'the Tones, Drum set and Set-up pages.', more: 'Its sister, the Roland SC-33, takes these messages only while this page is on the display; the DS-330 most likely does too. Not tried on a unit.' },
    { name: 'Mode (GS)', value: 'MULTI Mode', where: 'Mode page', need: 'sending all parts and the drum maps.', more: 'The MIDI channels, Parts and Effects pages read, and change one value at a time, in both modes.' },
    { name: 'DEVICE No.', value: '17', where: 'DEVICE No. page', need: 'Everything.', required: true, more: 'Another number works too: set the same device ID on the Connect page, counted from 0 (17 is 16).' },
    { name: 'GSresetRX', value: 'On', where: 'GSresetRX page', need: 'the Multi mode and Single mode buttons.' },
  ],
});
export const { GS, TONE, DRUM, SETUP, simulate, toneDefault, toneName, setupDefault, mendTune, tuneText, applySetting, _test } = DR;
export default DR.def;
