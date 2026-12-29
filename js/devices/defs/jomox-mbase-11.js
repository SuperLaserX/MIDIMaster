// Jomox MBase 11 (and MBase 01, which takes the first eight): see jomox-brane-common.js.
import { braneDef, MBASE } from './jomox-brane-common.js';

export default braneDef({ id: 'jomox-mbase-11', label: 'MBase 11', rows: MBASE, tones: ['tune'], note: 36, wide: 24, channel: 'Master Parameter, Midi Ch',
  coverage: 'Every controller of the MBase 11, live. Built from the controller table of the maker\'s manual, which prints names and ranges.', dump: '2nd Function, Sys Dmp: click the value knob. The unit sends the preset that plays',
  notes: ['The kick plays on note 36, or on the whole keyboard in Split Mode 2.', 'The MBase 01 takes tune, pitch, decay, harmonics, pulse, noise, attack and EQ of this list.'] });
