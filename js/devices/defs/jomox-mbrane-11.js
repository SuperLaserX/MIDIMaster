// Jomox M.Brane 11: see jomox-brane-common.js.
import { braneDef, MBRANE, STORE } from './jomox-brane-common.js';

export default braneDef({ id: 'jomox-mbrane-11', label: 'M.Brane 11', rows: MBRANE, tones: ['m1.pitch', 'm2.pitch'], note: 38, wide: 60, channel: 'Master Parameter, Midi Ch', store: STORE,
  coverage: 'Every sound controller of the M.Brane 11, live, and storing the playing sound. Built from the controller tables of the maker\'s manual, which print names and ranges.', dump: '2nd Function, Sys Dmp: click the value knob. The unit sends the preset that plays',
  notes: ['The drum plays on note 38, or on the whole keyboard in Split Mode 2.', 'The editor does not send the soft calibration (controllers 98, 99, 104, 105): it changes how the unit was set at the factory.'] });
