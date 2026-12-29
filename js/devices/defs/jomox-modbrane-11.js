// Jomox Mod.Brane 11: see jomox-brane-common.js.
import { braneDef, MODBRANE } from './jomox-brane-common.js';

export default braneDef({ id: 'jomox-modbrane-11', label: 'Mod.Brane 11', rows: MODBRANE, tones: ['m1.pitch', 'm2.pitch'], note: 38, wide: 60, channel: 'Menu Midi Ch', quiet: 4000,
  coverage: 'Every controller of the Mod.Brane 11, live. Built from the controller table of the maker\'s manual, which prints names and ranges.', dump: 'Menu Bus Send, then the Play button: all presets. Menu Store, then Play: only the preset that plays',
  notes: ['The drum plays on note 38 in Split Mode 1.', 'To take a dump back, the unit must show the menu Midi Ch. It stores each preset it gets.'] });
