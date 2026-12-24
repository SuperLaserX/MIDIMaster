// Roland SC-33: a Sound Canvas with the program of the Boss DS-330 (boss-dr-synth.js): Single mode with its own tones and
// drum set, Multi mode with 16 GS parts. Read from its ROMs (C1.10 R2.10) and checked by running its own OS
// (tools/roland/gs/machine.mjs, tests/roland-sc33-emu.test.js). Notes: docs/devices/roland-sc33.md.
//
// Its OS takes model 55h only in Single mode with the page Bulk Load on the display (CPU ROM 22D7).
import * as X from './roland-sc33-data.js';
import { TONES, NOTES, VALUES, REVERB_PRESETS, CHORUS_PRESETS, UNITS } from './roland-sc-data.js';
import { tuneText } from './roland-sc-common.js';
import { drSynth } from './boss-dr-synth.js';

const U = UNITS.sc33, tones = TONES[U.tones];
export const data = {
  ...X, TONES: tones, VARIATIONS: tones.map((t) => t.map(([bank]) => bank)), REVERB_PRESETS, CHORUS_PRESETS,
  KITS: U.kits.map(([pc, name, notes]) => ({ pc, name, notes: NOTES[notes] })), KIT_VALUES: U.kits.map((k) => VALUES[k[3]]),
  REVERBS: ['Room 1', 'Room 2', 'Room 3', 'Hall 1', 'Hall 2', 'Plate', 'Delay', 'PanDly'],
  FATS: ['Octave 1', 'Octave 2', 'Detune 1', 'Detune 2'],
  GS_SYSTEM: U.system, GS_DRUM_PART: U.drumPart, GS_PART: U.part,
};
export const DR = drSynth({
  id: 'roland-sc33', name: 'SC-33', data, ident: U.ident, tune: tuneText, applyTone: true, identity: false, levelOff: true,
  gs: { voiceLimit: true, chain: true, receiveBank: true, fallback: false, kitRound: 0 },
  coverage: 'Edits every setting the SC-33 keeps: the 128 tones of Single mode with their LOW and SUB tones, the drum set, the program map, and in Multi mode (GS) the 16 parts, both drum maps, reverb, chorus and master settings. Checked with its own OS in an emulator, not on hardware.',
  noAnswer: 'No answer. The SC-33 sends this only in Single mode with its Bulk Load page on the display.',
  singleNote: 'For Single mode, with the Bulk Load page on the display.',
  unitSetup: [
    { name: 'Page', value: 'Bulk Load', where: 'The page after Dump ALL, in SINGLE Mode', need: 'the Tones, Drum set and Set-up pages.', more: 'Leave it on the display while you edit: on any other page the SC-33 ignores these messages. It shows Receiving... for a moment after a change.' },
    { name: 'Mode (GS)', value: 'MULTI Mode', where: 'Mode page', need: 'sending all parts and the drum maps.', more: 'The MIDI channels, Parts and Effects pages read, and change one value at a time, in both modes.' },
    { name: 'DEVICE No.', value: '17', where: 'DEVICE No. page', need: 'everything.', required: true, more: 'Another number works too: set the same device ID on the Connect page, counted from 0 (17 is 16).' },
    { name: 'GSresetRX', value: 'On', where: 'GSresetRX page', need: 'the Multi mode and Single mode buttons.' },
  ],
});
export const { GS, TONE, DRUM, SETUP, simulate, toneDefault, setupDefault, _test } = DR;
export default DR.def;
