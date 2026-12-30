// Yamaha SY35 (vector synthesizer, 1992): every value from its own OS V1.00 (H8/500 ROMs XK932A0 and XL401A0), run in tools/yamaha/sy35_emu.mjs: its
// pages give the texts, its -1 / +1 keys the limits and everything that changes along (yamaha-sy35-fw.js). Not checked on an SY35. The definition
// is shared with the SY22: yamaha-sy35-family.js. docs/devices/yamaha-sy35.md.
import * as F from './yamaha-sy35-fw.js';
import { vectorSynth } from './yamaha-sy35-family.js';

const unit = vectorSynth({
  F, U: 'SY35', id: 'yamaha-sy35',
  coverage: 'Edits the SY35\'s voices live (AWM and FM elements, common settings, the two vectors) and its multis (MIDI channels page). Opens the preset voices and multis; reads and stores the internal ones. Not covered: tuning and MIDI settings, cards (not over MIDI). Checked with its own OS in an emulator, not on hardware.',
});
export const { VOICE, MULTI, voiceSlot, firmware, presetVoices, presetMultis, voiceOptions, initVoice, initMulti, readMemory, storeAt, _test } = unit;
export default unit.def;
